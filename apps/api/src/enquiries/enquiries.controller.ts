import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Query,
  Res,
  UseGuards,
} from "@nestjs/common";
import { ApiCookieAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import type { Response } from "express";
import { CurrentUser } from "../common/decorators/current-user.decorator";
import type { ShopUserRow } from "../common/database.service";
import { SellerGuard } from "../common/guards/auth.guard";
import { CreateEnquiryDto, UpdateEnquiryDto } from "./dto/enquiries.dto";
import { EnquiriesService } from "./enquiries.service";

@ApiTags("Enquiries")
@Controller("api")
export class EnquiriesController {
  constructor(private readonly enquiries: EnquiriesService) {}

  @Post("enquiries")
  @ApiOperation({ summary: "Submit a public contact, wholesale, or distributor enquiry" })
  async create(
    @Body() dto: CreateEnquiryDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const out = await this.enquiries.create(dto);
    res.status(out.created ? 201 : 200);
    return { id: out.id };
  }

  @Get("seller/enquiries")
  @UseGuards(SellerGuard)
  @ApiCookieAuth("shop")
  @ApiOperation({ summary: "List and search seller enquiries" })
  list(
    @Query() query: Record<string, any>,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.enquiries.list(res, query);
  }

  @Post("seller/enquiries")
  @HttpCode(200)
  @UseGuards(SellerGuard)
  @ApiCookieAuth("shop")
  @ApiOperation({ summary: "Update enquiry CRM stage, follow-up date, and private notes" })
  update(@CurrentUser() user: ShopUserRow, @Body() dto: UpdateEnquiryDto) {
    return this.enquiries.update(user, dto);
  }
}
