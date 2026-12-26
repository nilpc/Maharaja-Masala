import { Injectable } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import type { Response } from "express";
import { ENQUIRY_CATEGORIES, ENQUIRY_STAGES } from "@maharaja/shared";
import { DatabaseService, type ShopUserRow } from "../common/database.service";
import { check, cleanText, emailOf, isId, likePattern } from "../common/errors";
import type { CreateEnquiryDto, UpdateEnquiryDto } from "./dto/enquiries.dto";

@Injectable()
export class EnquiriesService {
  constructor(private readonly db: DatabaseService) {}

  async create(dto: CreateEnquiryDto): Promise<{ id: string; created: boolean }> {
    check(this.db.enabled, "Enquiries are temporarily unavailable.", 503);
    const source =
      dto.category === "Distribution" &&
      ["Wholesale", "Contact"].includes(dto.source)
        ? "Distributor"
        : dto.source;
    const name = typeof dto.name === "string" ? dto.name.trim() : "";
    const city = typeof dto.city === "string" ? dto.city.trim() : "";
    const message = typeof dto.message === "string" ? dto.message.trim() : "";
    const email = emailOf(dto.email);
    check(
      isId(dto.requestId) &&
        ["Contact", "Distributor", "Wholesale"].includes(source) &&
        (ENQUIRY_CATEGORIES as readonly string[]).includes(dto.category) &&
        (source !== "Distributor" || dto.category === "Distribution") &&
        name.length >= 2 &&
        name.length <= 80 &&
        city.length >= 2 &&
        city.length <= 100 &&
        message.length >= 5 &&
        message.length <= 600 &&
        ![name, city, message].some((v) => v.includes("\0")),
      "Check your name, city and message.",
    );
    const values = [dto.requestId, source, dto.category, name, city, email, message];
    const result = await this.db.one<{ id: string }>(
      "INSERT INTO shop_enquiries (request_id,source,category,name,city,email,message,id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(request_id) DO NOTHING RETURNING id",
      [...values, randomUUID()],
    );
    if (result) return { id: result.id, created: true };
    const previous = await this.db.one<{ id: string }>(
      "SELECT id FROM shop_enquiries WHERE request_id=$1 AND source=$2 AND category=$3 AND name=$4 AND city=$5 AND email=$6 AND message=$7",
      values,
    );
    check(previous, "This enquiry changed. Please submit it again.", 409);
    return { id: previous.id, created: false };
  }

  async list(res: Response, query: Record<string, any>) {
    const pageOffset = Number(query.offset ?? 0);
    check(
      Number.isSafeInteger(pageOffset) &&
        pageOffset >= 0 &&
        pageOffset <= 10000000,
      "Invalid enquiries page.",
    );
    const records = await this.db.paged(
      res,
      "SELECT count(*) OVER() AS result_count,id,source,category,name,city,email,message,created,stage,memo,to_char(followup,'YYYY-MM-DD') AS followup FROM shop_enquiries WHERE lower(name||email||city||message||source||stage||category) LIKE $2 ESCAPE '\\' ORDER BY created DESC,id DESC LIMIT 26 OFFSET $1",
      [pageOffset, likePattern(query.q)],
      0,
      25,
    );
    return { enquiries: records.slice(0, 25), more: records.length > 25 };
  }

  update(actor: ShopUserRow, dto: UpdateEnquiryDto) {
    return this.db.runTx(actor.id, "/seller/enquiries", dto.id, async () => {
      check(
        isId(dto.id) &&
          (ENQUIRY_STAGES as readonly string[]).includes(dto.stage) &&
          (!dto.followup || /^\d{4}-\d\d-\d\d$/.test(dto.followup)),
      );
      const saved = await this.db.one<{ id: string }>(
        "UPDATE shop_enquiries SET stage=$2,memo=$3,followup=$4 WHERE id=$1 RETURNING id",
        [dto.id, dto.stage, cleanText(dto.memo, 1000), dto.followup || null],
      );
      check(saved);
      return saved;
    });
  }
}
