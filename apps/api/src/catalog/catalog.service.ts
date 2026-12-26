import { Injectable } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import type { Response } from "express";
import {
  INDIAN_PIN_RE,
  PRODUCT_CATEGORIES,
  SEED_PRODUCTS,
  type CatalogProduct,
} from "@maharaja/shared";
import { DatabaseService, type ShopUserRow } from "../common/database.service";
import { check, cleanText, likePattern, parseOffset } from "../common/errors";
import { StorageService } from "../common/storage.service";
import type { SaveCatalogItemDto } from "./dto/catalog.dto";

@Injectable()
export class CatalogService {
  constructor(
    private readonly db: DatabaseService,
    private readonly storage: StorageService,
  ) {}

  async list(includeHidden = false): Promise<CatalogProduct[]> {
    if (!this.db.enabled) {
      return SEED_PRODUCTS.map((p) => ({
        ...p,
        image: null,
        featured: ["turmeric", "seeds", "teja"].includes(p.id),
      }));
    }
    const rows = await this.db.rows<{
      id: string;
      data: Record<string, any>;
      version: number;
      uploaded: boolean;
    }>(
      "SELECT id,data,version,photo IS NOT NULL AS uploaded FROM shop_catalog WHERE $1 OR COALESCE(data->>'hidden','false')='false' ORDER BY position",
      [includeHidden],
    );
    return rows.map(({ data, id, uploaded, version }) => ({
      ...(data as any),
      id,
      version,
      image: uploaded ? `/api/image/${id}?v=${version}` : null,
    }));
  }

  async getImage(
    id: string,
    isSeller: boolean,
  ): Promise<{ mime: string; buffer: Buffer }> {
    check(this.db.enabled, "Photo unavailable", 404);
    const p = await this.db.one<{ mime: string; photo: Buffer }>(
      "SELECT mime,photo FROM shop_catalog WHERE id=$1 AND ($2::boolean OR COALESCE(data->>'hidden','false')='false')",
      [id, isSeller],
    );
    check(p?.photo, "Photo unavailable", 404);
    return { mime: p.mime, buffer: Buffer.from(p.photo) };
  }

  async checkCoverage(pin: unknown): Promise<{ covered: boolean }> {
    check(
      typeof pin === "string" && INDIAN_PIN_RE.test(pin),
      "Enter a six-digit PIN.",
    );
    check(
      this.db.enabled,
      "Delivery coverage check is temporarily unavailable.",
      503,
    );
    const p = await this.db.one<{ pins: string }>(
      "SELECT pins FROM shop_settings WHERE id=1",
    );
    return { covered: (p?.pins || "").split(",").includes(pin) };
  }

  async saveItem(actor: ShopUserRow, dto: SaveCatalogItemDto) {
    return this.db.runTx(actor.id, "/seller/catalog", dto.id || "", async () => {
      const id = dto.id || randomUUID();
      const data: Record<string, any> = {
        name: cleanText(dto.name, 80, 2),
        category: cleanText(dto.category),
        size: cleanText(dto.size, 60, 1),
        description: cleanText(dto.description, 650, 3),
        ingredients: cleanText(dto.ingredients || "", 400),
        storage: cleanText(dto.storage || "", 350),
        ...(typeof dto.group === "string" && dto.group.trim()
          ? { group: cleanText(dto.group, 60, 1) }
          : {}),
        featured: dto.featured === true,
        hidden: dto.hidden === true,
        archived: dto.archived === true,
      };
      check(
        (PRODUCT_CATEGORIES as readonly string[]).includes(data.category),
        "Check the text length and remove special characters.",
      );
      if (data.archived) data.hidden = true;

      let photo: Buffer | null = null;
      let mime: string | null = null;
      if (dto.image) {
        const match =
          /^data:image\/(png|webp|jpeg);base64,([A-Za-z0-9+/=]+)$/.exec(
            dto.image,
          );
        check(match, "Use a JPEG, PNG or WebP.");
        photo = Buffer.from(match[2], "base64");
        mime = "image/" + match[1];
        const validMagic =
          match[1] === "png"
            ? photo.toString("hex", 0, 8) === "89504e470d0a1a0a"
            : match[1] === "jpeg"
              ? photo.toString("hex", 0, 3) === "ffd8ff"
              : photo.length >= 12 &&
                photo.toString("ascii", 0, 4) === "RIFF" &&
                photo.toString("ascii", 8, 12) === "WEBP";
        check(
          photo.length <= 1000000 && validMagic,
          "Use a valid image under 1 MB.",
        );
      }
      check(dto.id || photo, "Add a product photo.");

      // Optional Cloudflare R2 mirror when configured (keeps DB bytea fallback for tests/local)
      if (photo && mime && this.storage.hasR2) {
        await this.storage.putObject(`catalog/${id}`, photo, mime).catch(() => {});
      }

      const saved = dto.id
        ? await this.db.one<{ id: string }>(
            "UPDATE shop_catalog SET data=$2, photo=COALESCE($3,photo),mime=COALESCE($4,mime),version=version+1 WHERE id=$1 AND version=$5 RETURNING id",
            [id, JSON.stringify(data), photo, mime, dto.version],
          )
        : await this.db.one<{ id: string }>(
            "INSERT INTO shop_catalog(id,data,photo,mime) VALUES($1,$2,$3,$4) RETURNING id",
            [id, JSON.stringify(data), photo, mime],
          );
      check(saved, "Refresh the catalog before editing.", 409);
      return saved;
    });
  }

  async overview() {
    const metrics = await this.db.rows(
      "SELECT status,count(*) AS count, sum(CASE WHEN status IN ('Confirmed','Dispatched','Delivered','Closed') THEN price ELSE 0 END) AS value FROM shop_orders GROUP BY status",
    );
    const summary = await this.db.one(
      `SELECT count(*) FILTER(WHERE manual_shipment->>'status'='Delivery attempt failed') failed,count(*) FILTER(WHERE status='Confirmed' AND delivery_partner IS NULL) unassigned,count(*) FILTER(WHERE cancellation='Requested') cancellations,(SELECT count(*) FROM shop_enquiries WHERE stage='New') enquiries,(SELECT count(*) FROM shop_updates WHERE delivery='Failed') mail,(SELECT pins FROM shop_settings WHERE id=1) pins FROM shop_orders`,
    );
    return { metrics, summary };
  }

  async saveCoverage(actor: ShopUserRow, rawPins: string) {
    return this.db.runTx(actor.id, "/seller/coverage", "", async () => {
      const pins = cleanText(rawPins, 10000)
        .split(/[\s,]+/)
        .filter(Boolean);
      check(
        pins.every((x) => INDIAN_PIN_RE.test(x)),
        "Check each PIN code.",
      );
      await this.db.rows("UPDATE shop_settings SET pins=$1 WHERE id=1", [
        pins.join(","),
      ]);
      return { ok: true };
    });
  }

  customers(res: Response, query: Record<string, any>) {
    return this.db.paged(
      res,
      "SELECT count(*) OVER() AS result_count,c.email,c.profile->>'name' AS name,c.profile->>'city' AS city,count(o.id) AS orders,max(o.created) AS latest FROM shop_customers c JOIN shop_orders o ON c.id=o.customer WHERE lower(c.email||c.profile::text) LIKE $1 ESCAPE '\\' GROUP BY c.id ORDER BY max(o.created) DESC,c.id LIMIT 50 OFFSET $2",
      [likePattern(query.q), parseOffset(query.offset)],
    );
  }

  audit(res: Response, query: Record<string, any>) {
    return this.db.paged(
      res,
      "SELECT count(*) OVER() AS result_count,a.action,a.created,a.target,c.email FROM shop_audit a LEFT JOIN shop_customers c ON a.actor=c.id ORDER BY a.id DESC LIMIT 50 OFFSET $1",
      [parseOffset(query.offset)],
      0,
    );
  }
}
