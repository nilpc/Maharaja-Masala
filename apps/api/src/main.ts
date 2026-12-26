import fs from "node:fs";
import { Pool } from "pg";
import { build } from "./bootstrap";

async function main() {
  if (fs.existsSync(".env")) {
    process.loadEnvFile?.();
  }
  const db = process.env.DATABASE_URL
    ? new Pool({
        connectionString: process.env.DATABASE_URL,
        max: 5,
        connectionTimeoutMillis: 7000,
      })
    : null;
  db?.on("error", () => console.error("Database connection interrupted"));

  const app = await build({ db });
  const port = Number(process.env.PORT || 4000);
  const host = process.env.HOST || "127.0.0.1";
  await app.listen(port, host);
  console.log(`Maharaja Masala NestJS API listening on http://${host}:${port}`);

  let closing = false;
  const shutdown = async () => {
    if (closing) return;
    closing = true;
    try {
      await app.close();
      await db?.end();
    } finally {
      process.exit(0);
    }
  };
  process.once("SIGTERM", shutdown);
  process.once("SIGINT", shutdown);
}

main().catch((e) => {
  console.error(
    "Cannot start API. Check database and account configuration.",
    e?.code || e?.message || "",
  );
  process.exitCode = 1;
});
