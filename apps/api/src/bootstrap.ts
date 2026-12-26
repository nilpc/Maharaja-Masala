import "reflect-metadata";
import fs from "node:fs";
import path from "node:path";
import cookieParser from "cookie-parser";
import express, { type NextFunction, type Request, type Response } from "express";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { ValidationPipe } from "@nestjs/common";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import { AppModule, type AppModuleOptions } from "./app.module";
import { AuthService } from "./auth/auth.service";
import { CatalogService } from "./catalog/catalog.service";
import { createCompression } from "./common/compression.middleware";
import { AppConfigService } from "./common/config.service";
import { DatabaseService, runMigrations } from "./common/database.service";
import { AppException, hash } from "./common/errors";
import { GlobalExceptionFilter } from "./common/filters/global-exception.filter";
import { createRateLimit } from "./common/rate-limit";

function findLegacyRoot(): string | null {
  const candidates = [
    path.resolve(process.cwd()),
    path.resolve(__dirname, "../../../.."),
    path.resolve(__dirname, "../../.."),
  ];
  for (const dir of candidates) {
    if (
      fs.existsSync(path.join(dir, "public", "index.html")) &&
      fs.existsSync(path.join(dir, "pages.cjs"))
    ) {
      return dir;
    }
  }
  return null;
}

export async function build(
  opts: AppModuleOptions = {},
): Promise<NestExpressApplication> {
  const env = opts.env ?? process.env;
  const config = new AppConfigService({
    env,
    hasDb: Boolean(opts.db),
  });
  if (opts.db) {
    await runMigrations(opts.db);
  }

  const app = await NestFactory.create<NestExpressApplication>(
    AppModule.register({ ...opts, env, config }),
    { logger: false, bodyParser: false },
  );

  const expressApp = app.getHttpAdapter().getInstance();
  expressApp.disable("x-powered-by");

  if (env.TRUST_PROXY_HOPS) {
    const hops = Number(env.TRUST_PROXY_HOPS);
    if (!Number.isInteger(hops) || hops < 0) {
      throw new Error("Invalid proxy count");
    }
    expressApp.set("trust proxy", hops);
  }

  const authService = app.get(AuthService);
  const dbService = app.get(DatabaseService);
  const catalogService = app.get(CatalogService);

  // Global security headers + HSTS in production (relaxed CSP only for Swagger UI docs)
  app.use((req: Request, res: Response, next: NextFunction) => {
    const isDocs =
      config.enableSwagger &&
      (req.path === "/api/docs" || req.path.startsWith("/api/docs/"));
    res.set({
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
      "Referrer-Policy": "strict-origin-when-cross-origin",
      "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
      "Content-Security-Policy": isDocs
        ? "default-src 'self'; img-src 'self' data: https:; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; font-src 'self' data:"
        : "default-src 'self'; base-uri 'self'; form-action 'self'; object-src 'none'; frame-ancestors 'none'; img-src 'self' data: https://*.googleusercontent.com; script-src 'self' https://accounts.google.com; frame-src https://accounts.google.com; connect-src 'self' https://accounts.google.com; style-src 'self' 'unsafe-inline' https://accounts.google.com",
    });
    if (config.prod) {
      res.set("Strict-Transport-Security", "max-age=31536000");
    }
    next();
  });

  app.use(createCompression());

  // API middleware: no-store, CSRF Origin check, cookie parsing, scoped body limits, DB & IP rate limits
  const parseCookies = cookieParser();
  const catalogJson = express.json({ limit: "1450kb" });
  const defaultJson = express.json({ limit: "32kb" });
  const coverageLimiter = createRateLimit(60);

  const postLimiters: Record<string, ReturnType<typeof createRateLimit>> = {
    "/email/start": createRateLimit(8),
    "/enquiries": createRateLimit(12),
    "/email/verify": createRateLimit(40),
    "/google": createRateLimit(40),
    "/activity": createRateLimit(40),
    "/orders": createRateLimit(60),
    "/orders/cancel": createRateLimit(20),
    "/orders/accept": createRateLimit(20),
    "/orders/message": createRateLimit(20),
    "/orders/reschedule": createRateLimit(20),
    "/seller/retry": createRateLimit(20),
    "/orders/respond": createRateLimit(30),
    "/preferences": createRateLimit(30),
    "/profile": createRateLimit(30),
    "/logout-all": createRateLimit(30),
    "/devices/remove": createRateLimit(30),
  };

  expressApp.use("/api", (req: Request, res: Response, next: NextFunction) => {
    if (req.path === "/docs" || req.path.startsWith("/docs/") || req.path === "/docs-json" || req.path === "/docs-yaml") {
      return next();
    }
    res.set("Cache-Control", "no-store");
    const isCron = req.method === "POST" && req.path === "/internal/cron";
    if (
      req.method === "POST" &&
      !isCron &&
      (!req.is("application/json") || req.headers.origin !== config.origin)
    ) {
      res
        .status(403)
        .json({ message: "Open the configured store address to continue." });
      return;
    }

    parseCookies(req, res, async (cookieErr?: unknown) => {
      if (cookieErr) return next(cookieErr);
      try {
        if (req.method === "POST" && req.path === "/seller/catalog") {
          const user = await authService.required(req);
          if (!authService.isSeller(user)) {
            res.status(403).json({ message: "Seller access required." });
            return;
          }
          catalogJson(req, res, (err) => {
            if (err) {
              const status = (err as any).status || 400;
              res.status(status).json({
                message:
                  status === 413
                    ? "Request too large. Reduce the upload size."
                    : "Invalid JSON request.",
              });
              return;
            }
            next();
          });
          return;
        }
        defaultJson(req, res, async (err) => {
          if (err) {
            const status = (err as any).status || 400;
            res.status(status).json({
              message:
                status === 413
                  ? "Request too large. Reduce the upload size."
                  : "Invalid JSON request.",
            });
            return;
          }
          if (req.method === "POST" && !isCron) {
            if (
              !req.body ||
              typeof req.body !== "object" ||
              Array.isArray(req.body)
            ) {
              res.status(400).json({ message: "Expected a JSON object." });
              return;
            }
          }
          if (dbService.enabled && req.method === "POST") {
            if (/^\/(email|google|enquiries)/.test(req.path)) {
              try {
                const k = hash((req.ip || "") + "|" + req.path);
                const x = await dbService.one<{ hits: number }>(
                  "INSERT INTO shop_limits VALUES($1,1,now()+interval '15 minutes') ON CONFLICT(bucket) DO UPDATE SET hits=CASE WHEN shop_limits.until_at<=now() THEN 1 ELSE shop_limits.hits+1 END,until_at=CASE WHEN shop_limits.until_at<=now() THEN EXCLUDED.until_at ELSE shop_limits.until_at END RETURNING hits",
                  [k],
                );
                const max =
                  req.path === "/email/start"
                    ? 8
                    : req.path === "/enquiries"
                      ? 12
                      : 40;
                if (x && x.hits > max) {
                  res
                    .status(429)
                    .json({ message: "Too many attempts. Please wait." });
                  return;
                }
              } catch (dbErr) {
                return next(dbErr);
              }
            }
          }
          if (req.method === "GET" && req.path === "/coverage") {
            return coverageLimiter(req, res, next);
          }
          const routeLimiter =
            req.method === "POST" ? postLimiters[req.path] : undefined;
          if (routeLimiter) {
            return routeLimiter(req, res, next);
          }
          next();
        });
      } catch (authErr) {
        const status =
          authErr instanceof AppException ? authErr.getStatus() : 500;
        const body =
          authErr instanceof AppException
            ? (authErr.getResponse() as { message: string })
            : { message: "Unable to complete this request. Please try again." };
        res.status(status).json(body);
      }
    });
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: false,
      exceptionFactory: (errors) => {
        for (const err of errors) {
          const msg = err.constraints
            ? Object.values(err.constraints)[0]
            : undefined;
          if (msg) return new AppException(msg, 400);
        }
        return new AppException("Check your request details.", 400);
      },
    }),
  );

  app.useGlobalFilters(new GlobalExceptionFilter());

  if (config.enableSwagger) {
    const swaggerConfig = new DocumentBuilder()
      .setTitle("Maharaja Masala API")
      .setDescription(
        "NestJS 12 REST API for Maharaja Masala storefront, buyer quotes, COD delivery verification, enquiries, and business reporting.",
      )
      .setVersion("2.0.0")
      .addCookieAuth("shop")
      .addApiKey(
        { type: "apiKey", name: "X-Cron-Secret", in: "header" },
        "cron-secret",
      )
      .build();
    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup("api/docs", app, document, {
      swaggerOptions: { persistAuthorization: true },
    });
  }

  // Optional legacy storefront fallback for existing v1 integration tests & standalone single-server mode
  const legacyRoot =
    env.SERVE_LEGACY_PUBLIC === "false" ? null : findLegacyRoot();
  if (legacyRoot) {
    const { mountPages, computeAssetVersion } = require(
      path.join(legacyRoot, "pages.cjs"),
    );
    const publicDir = path.join(legacyRoot, "public");
    const assetVersion = computeAssetVersion(publicDir);
    const opsAdapter = { catalog: () => catalogService.list(false) };
    const oneAdapter = (sql: string, params?: unknown[]) =>
      dbService.one(sql, params);
    mountPages(
      expressApp,
      opsAdapter,
      config.origin,
      config.prod,
      oneAdapter,
      opts.db ?? null,
      assetVersion,
    );
    expressApp.use((req: Request, res: Response, next: NextFunction) => {
      if (
        req.method === "GET" &&
        req.query.v === assetVersion &&
        /\.(?:js|css|webp|woff2|mp4|svg)$/.test(req.path)
      ) {
        res.set("Cache-Control", "public, max-age=31536000, immutable");
      }
      next();
    });
    expressApp.use(
      express.static(publicDir, {
        index: "index.html",
        setHeaders: (res: Response, file: string) => {
          if (res.getHeader("Cache-Control")) return;
          if (/\.(webp|woff2|mp4|svg)$/.test(file)) {
            res.set(
              "Cache-Control",
              "public, max-age=3600, stale-while-revalidate=86400",
            );
          } else if (/\.(js|css)$/.test(file)) {
            res.set("Cache-Control", "public, max-age=0, must-revalidate");
          }
        },
      }),
    );
  }

  await app.init();
  return app;
}
