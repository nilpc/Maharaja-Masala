import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from "@nestjs/common";
import { ApiCookieAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import type { Request, Response } from "express";
import { CurrentUser } from "../common/decorators/current-user.decorator";
import type { ShopUserRow } from "../common/database.service";
import { PartnerGuard, SellerGuard } from "../common/guards/auth.guard";
import { DeliveryService } from "./delivery.service";
import {
  DisablePartnerDto,
  PartnerAvailabilityDto,
  SavePartnerDto,
  UpdateDeliveryDto,
} from "./dto/delivery.dto";

@ApiTags("Delivery")
@ApiCookieAuth("shop")
@Controller("api")
export class DeliveryController {
  constructor(private readonly delivery: DeliveryService) {}

  @Get("partner/notifications")
  @UseGuards(PartnerGuard)
  @ApiOperation({ summary: "Recent delivery assignment updates for the partner" })
  partnerNotifications(@CurrentUser() user: ShopUserRow) {
    return this.delivery.partnerNotifications(user);
  }

  @Get("partner/deliveries")
  @UseGuards(PartnerGuard)
  @ApiOperation({ summary: "List assigned deliveries for the signed-in partner" })
  partnerDeliveries(
    @CurrentUser() user: ShopUserRow,
    @Query() query: Record<string, any>,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.delivery.partnerDeliveries(user, res, query);
  }

  @Post("partner/deliveries")
  @HttpCode(200)
  @UseGuards(PartnerGuard)
  @ApiOperation({ summary: "Advance a delivery job as the assigned partner" })
  updatePartnerDelivery(
    @CurrentUser() user: ShopUserRow,
    @Req() req: Request,
    @Body() dto: UpdateDeliveryDto,
  ) {
    return this.delivery.updateDelivery(user, req, dto, user.id);
  }

  @Get("partner/availability")
  @UseGuards(PartnerGuard)
  @ApiOperation({ summary: "Read delivery partner availability" })
  getAvailability(@CurrentUser() user: ShopUserRow) {
    return this.delivery.getAvailability(user);
  }

  @Post("partner/availability")
  @HttpCode(200)
  @UseGuards(PartnerGuard)
  @ApiOperation({ summary: "Toggle delivery partner availability" })
  setAvailability(
    @CurrentUser() user: ShopUserRow,
    @Body() dto: PartnerAvailabilityDto,
  ) {
    return this.delivery.setAvailability(user, dto.available);
  }

  @Get("seller/delivery-partners")
  @UseGuards(SellerGuard)
  @ApiOperation({ summary: "List all delivery partners" })
  listPartners() {
    return this.delivery.listPartners();
  }

  @Post("seller/delivery-partners")
  @HttpCode(200)
  @UseGuards(SellerGuard)
  @ApiOperation({ summary: "Approve or update a verified Google account as delivery partner" })
  savePartner(
    @CurrentUser() user: ShopUserRow,
    @Body() dto: SavePartnerDto,
  ) {
    return this.delivery.savePartner(user, dto);
  }

  @Post("seller/delivery-partners/disable")
  @HttpCode(200)
  @UseGuards(SellerGuard)
  @ApiOperation({ summary: "Disable an active delivery partner" })
  disablePartner(
    @CurrentUser() user: ShopUserRow,
    @Body() dto: DisablePartnerDto,
  ) {
    return this.delivery.disablePartner(user, dto.id);
  }

  @Post("seller/manual-delivery")
  @HttpCode(200)
  @UseGuards(SellerGuard)
  @ApiOperation({ summary: "Assign, reassign, approve exception, or receive return as seller" })
  sellerDelivery(
    @CurrentUser() user: ShopUserRow,
    @Req() req: Request,
    @Body() dto: UpdateDeliveryDto,
  ) {
    return this.delivery.updateDelivery(user, req, dto, null);
  }

  @Get("seller/performance")
  @UseGuards(SellerGuard)
  @ApiOperation({ summary: "COD collections and delivery counts per partner" })
  performance() {
    return this.delivery.performance();
  }
}
