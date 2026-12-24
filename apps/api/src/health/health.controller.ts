import { Controller, Get, Header } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { AppConfigService } from "../common/config.service";
import { DatabaseService } from "../common/database.service";

const STATIC_PATHS = [
  "/",
  "/products",
  "/products/ground-spices",
  "/products/whole-spices",
  "/products/dry-chillies",
  "/products/besan-flours",
  "/products/turmeric",
  "/products/turmeric-10",
  "/products/chilli",
  "/products/chilli-10",
  "/products/cumin",
  "/products/cumin-20",
  "/products/guntur",
  "/products/seeds",
  "/products/methi",
  "/products/mouri",
  "/products/sasya",
  "/products/teja-100g",
  "/products/teja",
  "/products/besan",
  "/recipes",
  "/our-story",
  "/guide",
  "/quality",
  "/bulk",
  "/contact",
  "/faq",
  "/terms",
  "/privacy",
  "/shipping",
];

@ApiTags("System")
@Controller()
export class HealthController {
  constructor(
    private readonly config: AppConfigService,
    private readonly db: DatabaseService,
  ) {}

  @Get("health")
  @ApiOperation({ summary: "Liveness and database readiness probe" })
  async health() {
    let database = "disabled";
    if (this.db.enabled) {
      await this.db.one("SELECT 1 AS ok");
      database = "ok";
    }
    return {
      status: "ok",
      service: "maharaja-masala-api",
      database,
    };
  }

  @Get("robots.txt")
  @Header("Content-Type", "text/plain; charset=utf-8")
  robots() {
    return `User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /account\nDisallow: /admin\nDisallow: /deliveries\nDisallow: /delivery-team\nSitemap: ${this.config.origin}/sitemap.xml\n`;
  }

  @Get("sitemap.xml")
  @Header("Content-Type", "application/xml; charset=utf-8")
  sitemap() {
    const urls = STATIC_PATHS.map(
      (p) => `  <url><loc>${this.config.origin}${p}</loc></url>`,
    ).join("\n");
    return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
  }
}
