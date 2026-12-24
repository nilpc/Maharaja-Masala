import { Inject, Injectable, Optional } from "@nestjs/common";
import { AsyncLocalStorage } from "node:async_hooks";
import fs from "node:fs";
import path from "node:path";
import type { Response } from "express";
import { SEED_PRODUCTS } from "@maharaja/shared";
import { DB_POOL, type DbClient, type DbLike } from "./tokens";

export interface TxContext {
  client: DbClient;
  after: Array<() => Promise<unknown>>;
}

export interface ShopUserRow {
  id: string;
  email: string;
  google_sub: string | null;
  profile: Record<string, any>;
  preferences: Record<string, any>;
  via_google?: boolean;
  seen?: string | Date;
  started?: string | Date;
}

function findRootSqlFile(name: string): string {
  const candidates = [
    path.resolve(process.cwd(), name),
    path.resolve(__dirname, "../../../../", name),
    path.resolve(__dirname, "../../../", name),
  ];
  const found = candidates.find((p) => fs.existsSync(p));
  if (!found) {
    throw new Error(`Missing SQL migration file: ${name}`);
  }
  return found;
}

export async function runMigrations(db: DbLike): Promise<void> {
  await db.query(
    "CREATE TABLE IF NOT EXISTS shop_migrations(version integer PRIMARY KEY, applied timestamptz DEFAULT now())",
  );
  for (const [idx, file] of [
    "schema.sql",
    "operations.sql",
    "cod.sql",
  ].entries()) {
    const exists = (
      await db.query("SELECT version FROM shop_migrations WHERE version=$1", [
        idx + 1,
      ])
    ).rows.length;
    if (exists) continue;
    const raw = fs.readFileSync(findRootSqlFile(file), "utf8");
    for (const stmt of raw.split(";")) {
      if (stmt.trim()) await db.query(stmt);
    }
    if (idx === 1) {
      for (const p of SEED_PRODUCTS) {
        const { featured, ...rest } = p;
        await db.query(
          "INSERT INTO shop_catalog(id,data) VALUES($1,$2) ON CONFLICT DO NOTHING",
          [
            p.id,
            JSON.stringify({
              ...rest,
              featured: ["turmeric", "seeds", "teja"].includes(p.id),
            }),
          ],
        );
      }
    }
    await db.query(
      "INSERT INTO shop_migrations(version) VALUES($1) ON CONFLICT DO NOTHING",
      [idx + 1],
    );
  }
  const hasV4 = (
    await db.query("SELECT version FROM shop_migrations WHERE version=4")
  ).rows.length;
  if (!hasV4) {
    for (const p of SEED_PRODUCTS) {
      const { featured, ...rest } = p;
      await db.query(
        "INSERT INTO shop_catalog(id,data) VALUES($1,$2) ON CONFLICT DO NOTHING",
        [
          p.id,
          JSON.stringify({
            ...rest,
            featured: ["turmeric", "seeds", "teja"].includes(p.id),
          }),
        ],
      );
    }
    for (const p of SEED_PRODUCTS.filter((x) =>
      ["turmeric", "chilli", "cumin"].includes(x.id),
    )) {
      await db.query(
        "UPDATE shop_catalog SET data = data || $2::jsonb WHERE id=$1 AND version=1",
        [
          p.id,
          JSON.stringify({
            size: p.size,
            description: p.description,
            ...(p.group ? { group: p.group } : {}),
          }),
        ],
      );
    }
    await db.query(
      "UPDATE shop_catalog SET data = data || '{\"hidden\":true,\"archived\":true}'::jsonb WHERE id IN ('teja-yellow','teja-green','dry-chilli','mix')",
    );
    await db.query(
      "INSERT INTO shop_migrations(version) VALUES(4) ON CONFLICT DO NOTHING",
    );
  }
}

@Injectable()
export class DatabaseService {
  private readonly context = new AsyncLocalStorage<TxContext>();
  private dispatchHook:
    | ((id: string, revision: number) => Promise<unknown>)
    | null = null;

  constructor(@Optional() @Inject(DB_POOL) readonly db: DbLike | null) {}

  get enabled(): boolean {
    return Boolean(this.db);
  }

  setDispatchHook(
    fn: (id: string, revision: number) => Promise<unknown>,
  ): void {
    this.dispatchHook = fn;
  }

  async migrate(): Promise<void> {
    if (!this.db) return;
    await runMigrations(this.db);
  }

  async rows<T = Record<string, any>>(
    sql: string,
    params: unknown[] = [],
  ): Promise<T[]> {
    const target = this.context.getStore()?.client ?? this.db;
    if (!target) {
      throw new Error("Database is not configured.");
    }
    return (await target.query<T>(sql, params)).rows;
  }

  async one<T = Record<string, any>>(
    sql: string,
    params: unknown[] = [],
  ): Promise<T | undefined> {
    return (await this.rows<T>(sql, params))[0];
  }

  async paged<T extends { result_count?: unknown }>(
    res: Response,
    sql: string,
    params: unknown[],
    slot = 1,
    size = 50,
  ): Promise<Array<Omit<T, "result_count">>> {
    const local = [...params];
    const fetchPage = () => this.rows<T>(sql, local);
    let records = await fetchPage();
    if (!records.length && Number(local[slot]) > 0) {
      local[slot] = 0;
      records = await fetchPage();
      const last =
        Math.max(
          0,
          Math.ceil(Number(records[0]?.result_count || 0) / size) - 1,
        ) * size;
      if (last) {
        local[slot] = last;
        records = await fetchPage();
      }
    }
    res.set("X-Total-Count", String(records[0]?.result_count || 0));
    res.set("X-Page-Offset", String(local[slot]));
    return records.map(({ result_count: _ignored, ...row }) => row);
  }

  private async withTransaction<T>(
    fn: (client: DbClient) => Promise<T>,
  ): Promise<T> {
    if (!this.db) {
      throw new Error("Database is not configured.");
    }
    if (this.db.transaction) {
      return this.db.transaction(fn);
    }
    if (!this.db.connect) {
      return fn(this.db);
    }
    const client = await this.db.connect();
    try {
      await client.query("BEGIN");
      const out = await fn(client);
      await client.query("COMMIT");
      return out;
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      throw err;
    } finally {
      client.release?.();
    }
  }

  async runTx<T = any>(
    actorId: string,
    label: string,
    targetId: string,
    fn: () => Promise<T>,
  ): Promise<T> {
    const after: Array<() => Promise<unknown>> = [];
    const data: any = await this.withTransaction((client) =>
      this.context.run({ client, after }, async () => {
        const result: any = await fn();
        if (result?.rejection) return result;
        if (!result) throw new Error("Missing response");
        await client.query(
          "INSERT INTO shop_audit(actor,action,target) VALUES($1,$2,$3)",
          [
            actorId,
            label.slice(0, 150),
            String(result.id || targetId || "").slice(0, 80),
          ],
        );
        return result;
      }),
    );
    if (data?.rejection) throw data.rejection;
    for (const send of after) {
      await send();
    }
    return data;
  }

  async change<T extends { id: string; revision: number; event?: string | null }>(
    sql: string,
    params: unknown[],
  ): Promise<T | undefined> {
    const wrapped = `WITH ${sql.startsWith("placed AS") ? sql : "changed AS (" + sql + ")"}, queued AS (
      INSERT INTO shop_updates(order_id,revision,event,price,tracking,delivery_details)
      SELECT id,revision,event,price,tracking,to_jsonb(changed)->'delivery_details' FROM changed WHERE event IS NOT NULL RETURNING revision)
      SELECT id,revision,event FROM changed`;
    const result = await this.one<T>(wrapped, params);
    const store = this.context.getStore();
    if (result?.event && store && this.dispatchHook) {
      const hook = this.dispatchHook;
      store.after.push(async () => {
        try {
          await hook(result.id, result.revision);
        } catch {
          console.error("Order email pending");
        }
      });
    }
    return result;
  }
}
