import { Controller, Get, Query, Res, UseGuards } from "@nestjs/common";
import { ApiCookieAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import type { Response } from "express";
import { check } from "../common/errors";
import { SellerGuard } from "../common/guards/auth.guard";
import { PdfService } from "../common/pdf.service";
import { ReportsService } from "./reports.service";

@ApiTags("Reports")
@ApiCookieAuth("shop")
@Controller("api/seller/reports")
export class ReportsController {
  constructor(
    private readonly reports: ReportsService,
    private readonly pdf: PdfService,
  ) {}

  @Get()
  @UseGuards(SellerGuard)
  @ApiOperation({ summary: "Generate business reports as JSON, Excel (8 sheets), or PDF" })
  async get(
    @Query() query: Record<string, any>,
    @Res() res: Response,
  ): Promise<void> {
    const format = String(query.format || "json");
    check(["json", "xlsx", "pdf"].includes(format), "Choose Excel or PDF.");
    const report = await this.reports.buildReport(query);
    if (format === "json") {
      res.json(report);
      return;
    }
    const filename = `maharaja-${report.from || "start"}-${report.to || "latest"}.${format}`;
    if (format === "pdf") {
      res.attachment(filename);
      this.pdf.renderReportPdf(report, res);
      return;
    }
    const bytes = await this.pdf.buildExcelWorkbook(report);
    res.attachment(filename).send(bytes);
  }
}
