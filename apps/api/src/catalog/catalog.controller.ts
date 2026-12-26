import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from "@nestjs/common";
import { ApiCookieAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import type { Request, Response } from "express";
import { AuthService } from "../auth/auth.service";
import { CurrentUser } from "../common/decorators/current-user.decorator";
import type { ShopUserRow } from "../common/database.service";
import { SellerGuard } from "../common/guards/auth.guard";
import { CatalogService } from "./catalog.service";
import { SaveCatalogItemDto } from "./dto/catalog.dto";

@ApiTags("Catalog & Admin")
@Controller("api")
export class CatalogController {
  constructor(
    private readonly catalog: CatalogService,
    private readonly auth: AuthService,
  ) {}

  @Get("catalog")
  @ApiOperation({ summary: "List visible products for shoppers" })
  list() {
    return this.catalog.list(false);
  }

  @Get("image/:id")
  @ApiOperation({ summary: "Serve uploaded product image (hidden images require seller)" })
  async image(
    @Param("id") id: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const isSeller = this.auth.isSeller(await this.auth.who(req));
    const { mime, buffer } = await this.catalog.getImage(id, isSeller);
    res
      .type(mime)
      .set({
        "Cache-Control": "private,max-age=86400",
        "X-Content-Type-Options": "nosniff",
      })
      .send(buffer);
  }

  @Get("seller/catalog")
  @UseGuards(SellerGuard)
  @ApiCookieAuth("shop")
  @ApiOperation({ summary: "List all catalog SKUs including hidden and archived" })
  sellerCatalog() {
    return this.catalog.list(true);
  }

  @Post("seller/catalog")
  @HttpCode(200)
  @UseGuards(SellerGuard)
  @ApiCookieAuth("shop")
  @ApiOperation({ summary: "Create or update a catalog SKU with optional photo upload" })
  saveItem(
    @CurrentUser() user: ShopUserRow,
    @Body() dto: SaveCatalogItemDto,
  ) {
    return this.catalog.saveItem(user, dto);
  }

  @Get("seller/overview")
  @UseGuards(SellerGuard)
  @ApiCookieAuth("shop")
  @ApiOperation({ summary: "Fetch seller dashboard metrics and attention counters" })
  overview() {
    return this.catalog.overview();
  }

  @Get("seller/customers")
  @UseGuards(SellerGuard)
  @ApiCookieAuth("shop")
  @ApiOperation({ summary: "List customers with order counts" })
  customers(
    @Query() query: Record<string, any>,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.catalog.customers(res, query);
  }

  @Get("seller/audit")
  @UseGuards(SellerGuard)
  @ApiCookieAuth("shop")
  @ApiOperation({ summary: "List immutable administrative audit records" })
  audit(
    @Query() query: Record<string, any>,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.catalog.audit(res, query);
  }
}
