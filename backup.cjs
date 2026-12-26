// Private maintenance CLI. Use a dedicated connection for the entire transaction.
const fs = require("node:fs/promises");
const {
  randomBytes,
  createCipheriv,
  createDecipheriv,
} = require("node:crypto");
const { gzipSync, gunzipSync } = require("node:zlib");
const { runMigrations: migrate } = require("./apps/api/dist/common/database.service.js");
const tables = [
  "shop_customers",
  "shop_delivery_partners",
  "shop_catalog",
  "shop_settings",
  "shop_orders",
  "shop_updates",
  "shop_enquiries",
  "shop_audit",
];
const format = "maharaja-business-v1";
async function transaction(db, command, fn) {
  await db.query(command);
  try {
    const result = await fn();
    await db.query("COMMIT");
    return result;
  } catch (err) {
    await db.query("ROLLBACK");
    throw err;
  }
}
function checkKey(key) {
  if (!Buffer.isBuffer(key) || key.length !== 32)
    throw Error("Provide a separate 32-byte BACKUP_KEY in base64.");
}
async function snapshot(db, key) {
  checkKey(key);
  const data = await transaction(
    db,
    "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY",
    async () => {
      const records = {};
      for (const table of tables) {
        const { rows } = await db.query(
          "SELECT row_to_json(r)::text AS data FROM " + table + " r",
        );
        records[table] = rows.map((r) => r.data);
      }
      return { format, at: new Date().toISOString(), records };
    },
  );
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const body = Buffer.concat([
    cipher.update(gzipSync(JSON.stringify(data))),
    cipher.final(),
  ]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]);
}
async function restore(db, key, archive) {
  checkKey(key);
  const cipher = createDecipheriv("aes-256-gcm", key, archive.subarray(0, 12));
  cipher.setAuthTag(archive.subarray(12, 28));
  const {
    records,
    format: version,
    at,
  } = JSON.parse(
    gunzipSync(
      Buffer.concat([cipher.update(archive.subarray(28)), cipher.final()]),
    ),
  );
  if (version !== format) throw Error("Unsupported backup format");
  return transaction(db, "BEGIN", async () => {
    await db.query("SET LOCAL search_path TO public");
    const { rows } = await db.query(
      "SELECT 1 FROM information_schema.tables WHERE table_schema='public' LIMIT 1",
    );
    if (rows.length) throw Error("Restore requires an empty database schema");
    await migrate(db);
    await db.query("DELETE FROM shop_settings");
    await db.query("DELETE FROM shop_catalog");
    for (const table of tables) {
      const entries = records[table];
      for (let i = 0; i < entries.length; i += 200) {
        await db.query(
          "INSERT INTO " +
            table +
            " SELECT * FROM json_populate_recordset(NULL::" +
            table +
            ",$1::json)",
          ["[" + entries.slice(i, i + 200).join(",") + "]"],
        );
      }
      const result = await db.query("SELECT count(*) AS n FROM " + table);
      if (Number(result.rows[0].n) !== entries.length)
        throw Error("Restore row count mismatch");
    }
    for (const [table, column] of [
      ["shop_catalog", "position"],
      ["shop_audit", "id"],
    ])
      await db.query(
        "SELECT setval(pg_get_serial_sequence('" +
          table +
          "','" +
          column +
          "'),coalesce(max(" +
          column +
          "),0)+1,false) FROM " +
          table,
      );
    await db.query(
      "UPDATE shop_orders SET challenge=NULL,valid_until=NULL,tries=0 WHERE challenge IS NOT NULL",
    );
    await db.query(
      "UPDATE shop_updates SET delivery='Skipped' WHERE delivery<>'Sent'",
    );
    return at;
  });
}
async function main() {
  const [cmd, path] = process.argv.slice(2);
  if (!["backup", "restore"].includes(cmd) || !path)
    throw Error("Specify backup or restore and an archive path");
  const connectionString =
    cmd === "backup"
      ? process.env.DATABASE_URL
      : process.env.RESTORE_DATABASE_URL;
  if (
    !connectionString ||
    (cmd === "restore" && connectionString === process.env.DATABASE_URL)
  )
    throw Error("A separate restore target is required");
  const key = Buffer.from(process.env.BACKUP_KEY || "", "base64");
  checkKey(key);
  const client = new (require("pg").Client)({ connectionString });
  await client.connect();
  try {
    if (cmd === "backup") {
      const data = await snapshot(client, key);
      await fs.writeFile(path, data, { mode: 0o600, flag: "wx" });
      console.log("Encrypted business backup saved.");
    } else
      console.log(
        "Restored snapshot from",
        await restore(client, key, await fs.readFile(path)),
      );
  } finally {
    await client.end();
  }
}
if (require.main === module)
  main().catch((e) => {
    console.error(
      "Maintenance failed.",
      e.code || "Check configuration, archive key and empty restore target.",
    );
    process.exitCode = 1;
  });
module.exports = { snapshot, restore };
