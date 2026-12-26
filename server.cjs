// Thin shim delegating to the compiled NestJS 12 API in apps/api/dist.
// Keeps existing tooling (demo.cjs, orders.test.cjs, legacy scripts) compatible.
const fs = require("node:fs");
const { Pool } = require("pg");
const { build } = require("./apps/api/dist/bootstrap.js");

module.exports = { build };

if (require.main === module) {
  if (fs.existsSync(".env")) process.loadEnvFile();
  const db = process.env.DATABASE_URL
    ? new Pool({
        connectionString: process.env.DATABASE_URL,
        max: 5,
        connectionTimeoutMillis: 7000,
      })
    : null;
  db?.on("error", () => console.error("Database connection interrupted"));
  build({ db })
    .then(async (app) => {
      const port = Number(process.env.PORT || 3000);
      const host = process.env.HOST || "127.0.0.1";
      await app.listen(port, host);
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
    })
    .catch((e) => {
      console.error(
        "Cannot start store. Check database and account configuration.",
        e?.code || e?.message || "",
      );
      process.exitCode = 1;
    });
}
