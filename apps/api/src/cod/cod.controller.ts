import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Req,
  UseGuards,
} from "@nestjs/common";
import { ApiCookieAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import type { Request } from "express";
import { CurrentUser } from "../common/decorators/current-user.decorator";
import type { ShopUserRow } from "../common/database.service";
import { AuthGuard, SellerGuard } from "../common/guards/auth.guard";
import { CodService } from "./cod.service";
import {
  OrderMessageDto,
  RecordPaymentDto,
  RemoveDeviceDto,
  RequestApprovalCodeDto,
  RescheduleDto,
  ScheduleDecisionDto,
} from "./dto/cod.dto";

@ApiTags("COD & Devices")
@ApiCookieAuth("shop")
@Controller("api")
export class CodController {
  constructor(private readonly cod: CodService) {}

  @Get("devices")
  @UseGuards(AuthGuard)
  @ApiOperation({ summary: "List active signed-in device sessions" })
  devices(@CurrentUser() user: ShopUserRow, @Req() req: Request) {
    return this.cod.listDevices(user, req);
  }

  @Post("devices/remove")
  @HttpCode(200)
  @UseGuards(AuthGuard)
  @ApiOperation({ summary: "Revoke another signed-in device session" })
  removeDevice(
    @CurrentUser() user: ShopUserRow,
    @Req() req: Request,
    @Body() dto: RemoveDeviceDto,
  ) {
    return this.cod.removeDevice(user, req, dto.id);
  }

  @Post("orders/message")
  @HttpCode(200)
  @UseGuards(AuthGuard)
  @ApiOperation({ summary: "Post a buyer message on an active quote" })
  buyerMessage(
    @CurrentUser() user: ShopUserRow,
    @Body() dto: OrderMessageDto,
  ) {
    return this.cod.postMessage(user, dto, false);
  }

  @Post("orders/reschedule")
  @HttpCode(200)
  @UseGuards(AuthGuard)
  @ApiOperation({ summary: "Request a different delivery window" })
  reschedule(@CurrentUser() user: ShopUserRow, @Body() dto: RescheduleDto) {
    return this.cod.reschedule(user, dto);
  }

  @Post("seller/message")
  @HttpCode(200)
  @UseGuards(SellerGuard)
  @ApiOperation({ summary: "Post a seller reply on an active quote" })
  sellerMessage(
    @CurrentUser() user: ShopUserRow,
    @Body() dto: OrderMessageDto,
  ) {
    return this.cod.postMessage(user, dto, true);
  }

  @Post("seller/schedule")
  @HttpCode(200)
  @UseGuards(SellerGuard)
  @ApiOperation({ summary: "Approve or decline a buyer reschedule request" })
  schedule(
    @CurrentUser() user: ShopUserRow,
    @Body() dto: ScheduleDecisionDto,
  ) {
    return this.cod.decideSchedule(user, dto);
  }

  @Post("seller/approval")
  @HttpCode(200)
  @UseGuards(SellerGuard)
  @ApiOperation({ summary: "Email a 5-minute 2FA approval code to the seller" })
  approval(
    @CurrentUser() user: ShopUserRow,
    @Req() req: Request,
    @Body() dto: RequestApprovalCodeDto,
  ) {
    return this.cod.requestApprovalCode(user, req, dto);
  }

  @Post("seller/payment")
  @HttpCode(200)
  @UseGuards(SellerGuard)
  @ApiOperation({ summary: "Record COD settlement, refund approval, or refund completion" })
  payment(
    @CurrentUser() user: ShopUserRow,
    @Req() req: Request,
    @Body() dto: RecordPaymentDto,
  ) {
    return this.cod.recordPayment(user, req, dto);
  }
}
