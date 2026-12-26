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
import {
  ApiCookieAuth,
  ApiHeader,
  ApiOperation,
  ApiTags,
} from "@nestjs/swagger";
import type { Request, Response } from "express";
import { CurrentUser } from "../common/decorators/current-user.decorator";
import type { ShopUserRow } from "../common/database.service";
import {
  AuthGuard,
  CronGuard,
  SellerGuard,
} from "../common/guards/auth.guard";
import { PdfService } from "../common/pdf.service";
import {
  CreateGuestOrderDto,
  CreateOrderDto,
  OrderVersionDto,
  PreferencesDto,
  ProfileDto,
  RespondQuoteDto,
  SellerCallActionDto,
  SellerOrderUpdateDto,
} from "./dto/orders.dto";
import { OrdersService } from "./orders.service";

@ApiTags("Orders")
@Controller("api")
export class OrdersController {
  constructor(
    private readonly orders: OrdersService,
    private readonly pdf: PdfService,
  ) {}

  @Get("preferences")
  @UseGuards(AuthGuard)
  @ApiCookieAuth("shop")
  @ApiOperation({ summary: "Get buyer saved items, addresses, and email opt-in" })
  preferences(@CurrentUser() user: ShopUserRow) {
    return this.orders.getPreferences(user);
  }

  @Post("preferences")
  @HttpCode(200)
  @UseGuards(AuthGuard)
  @ApiCookieAuth("shop")
  @ApiOperation({ summary: "Update buyer wishlist, saved addresses, or email preference" })
  savePreferences(
    @CurrentUser() user: ShopUserRow,
    @Body() dto: PreferencesDto,
  ) {
    return this.orders.savePreferences(user, dto);
  }

  @Get("notifications")
  @UseGuards(AuthGuard)
  @ApiCookieAuth("shop")
  @ApiOperation({ summary: "List recent buyer order notifications" })
  notifications(@CurrentUser() user: ShopUserRow) {
    return this.orders.notifications(user);
  }

  @Post("profile")
  @HttpCode(200)
  @UseGuards(AuthGuard)
  @ApiCookieAuth("shop")
  @ApiOperation({ summary: "Save buyer default contact and delivery address" })
  saveProfile(@CurrentUser() user: ShopUserRow, @Body() dto: ProfileDto) {
    return this.orders.saveProfile(user, dto);
  }

  @Get("orders")
  @UseGuards(AuthGuard)
  @ApiCookieAuth("shop")
  @ApiOperation({ summary: "List buyer order requests and quotes" })
  listOrders(
    @CurrentUser() user: ShopUserRow,
    @Query() query: Record<string, any>,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.orders.listBuyerOrders(user, res, query);
  }

  @Post("orders")
  @UseGuards(AuthGuard)
  @ApiCookieAuth("shop")
  @ApiOperation({ summary: "Submit an idempotent order request" })
  async createOrder(
    @CurrentUser() user: ShopUserRow,
    @Body() dto: CreateOrderDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const out = await this.orders.createOrder(user, dto);
    res.status(out.created ? 201 : 200);
    return { id: out.id };
  }

  @Post("orders/guest")
  @ApiOperation({ summary: "Submit a mobile-first guest order request (auto-creates saved customer account)" })
  async createGuestOrder(
    @Body() dto: CreateGuestOrderDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const out = await this.orders.createGuestOrder(req, res, dto);
    res.status(out.created ? 201 : 200);
    return out;
  }

  @Post("orders/cancel")
  @HttpCode(200)
  @UseGuards(AuthGuard)
  @ApiCookieAuth("shop")
  @ApiOperation({ summary: "Request cancellation on an active order" })
  cancel(@CurrentUser() user: ShopUserRow, @Body() dto: OrderVersionDto) {
    return this.orders.cancelOrder(user, dto);
  }

  @Post("orders/accept")
  @HttpCode(200)
  @UseGuards(AuthGuard)
  @ApiCookieAuth("shop")
  @ApiOperation({ summary: "Accept a priced, unexpired quote as Cash on Delivery" })
  accept(@CurrentUser() user: ShopUserRow, @Body() dto: OrderVersionDto) {
    return this.orders.acceptQuote(user, dto);
  }

  @Post("orders/respond")
  @HttpCode(200)
  @UseGuards(AuthGuard)
  @ApiCookieAuth("shop")
  @ApiOperation({ summary: "Decline a quote or request a revision" })
  respond(@CurrentUser() user: ShopUserRow, @Body() dto: RespondQuoteDto) {
    return this.orders.respondQuote(user, dto);
  }

  @Get("orders/:id/invoice")
  @UseGuards(AuthGuard)
  @ApiCookieAuth("shop")
  @ApiOperation({ summary: "Stream PDF quote, confirmation, or COD receipt" })
  async invoice(
    @CurrentUser() user: ShopUserRow,
    @Param("id") id: string,
    @Query() query: Record<string, any>,
    @Res() res: Response,
  ) {
    const o = await this.orders.getInvoice(user, id, query);
    this.pdf.renderInvoicePdf(res, o);
  }

  @Get("orders/:id/handover")
  @UseGuards(AuthGuard)
  @ApiCookieAuth("shop")
  @ApiOperation({ summary: "Retrieve active 6-digit delivery handover code" })
  handover(@CurrentUser() user: ShopUserRow, @Param("id") id: string) {
    return this.orders.getHandoverCode(user, id);
  }

  @Get("changes")
  @UseGuards(AuthGuard)
  @ApiCookieAuth("shop")
  @ApiOperation({ summary: "Poll lightweight order change stamp for buyer, seller, or partner" })
  changes(
    @CurrentUser() user: ShopUserRow,
    @Query("scope") scope?: string,
  ) {
    return this.orders.changes(user, scope);
  }

  @Get("seller/orders")
  @UseGuards(SellerGuard)
  @ApiCookieAuth("shop")
  @ApiOperation({ summary: "Search seller orders with optional summary metrics" })
  sellerOrders(
    @Query() query: Record<string, any>,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.orders.listSellerOrders(res, query);
  }

  @Post("seller/orders")
  @HttpCode(200)
  @UseGuards(SellerGuard)
  @ApiCookieAuth("shop")
  @ApiOperation({ summary: "Issue quote, approve cancellation, or update internal order note" })
  updateSellerOrder(
    @CurrentUser() user: ShopUserRow,
    @Body() dto: SellerOrderUpdateDto,
  ) {
    return this.orders.updateSellerOrder(user, dto);
  }

  @Post("seller/call-action")
  @HttpCode(200)
  @UseGuards(SellerGuard)
  @ApiCookieAuth("shop")
  @ApiOperation({ summary: "Hybrid phone-managed seller order action (confirm, dispatch, deliver, or decline unserviceable)" })
  callAction(
    @CurrentUser() user: ShopUserRow,
    @Body() dto: SellerCallActionDto,
  ) {
    return this.orders.sellerCallAction(user, dto);
  }

  @Post("seller/retry")
  @HttpCode(200)
  @UseGuards(SellerGuard)
  @ApiCookieAuth("shop")
  @ApiOperation({ summary: "Retry sending a failed order notification email" })
  retry(@Body() dto: OrderVersionDto) {
    return this.orders.retryNotification(dto);
  }

  @Get("seller/notifications")
  @UseGuards(SellerGuard)
  @ApiCookieAuth("shop")
  @ApiOperation({ summary: "List recent seller order and enquiry events" })
  sellerNotifications() {
    return this.orders.sellerNotifications();
  }

  @Post("internal/cron")
  @HttpCode(200)
  @UseGuards(CronGuard)
  @ApiHeader({ name: "X-Cron-Secret", required: true })
  @ApiOperation({ summary: "Trigger quote-expiry reminders and mail retry sweep (Cloudflare Cron)" })
  cron() {
    return this.orders.runCron();
  }
}
