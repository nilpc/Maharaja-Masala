import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Allow, IsOptional } from "class-validator";

export class PreferencesDto {
  @ApiPropertyOptional({ type: "array", items: { type: "object" } })
  @IsOptional()
  @Allow()
  addresses?: unknown;

  @ApiPropertyOptional({ type: "array", items: { type: "string" } })
  @IsOptional()
  @Allow()
  saved?: unknown;

  @ApiPropertyOptional()
  @IsOptional()
  @Allow()
  emailUpdates?: unknown;
}

export class ProfileDto {
  @ApiProperty()
  @Allow()
  name: unknown;

  @ApiProperty()
  @Allow()
  phone: unknown;

  @ApiProperty()
  @Allow()
  street: unknown;

  @ApiProperty()
  @Allow()
  city: unknown;

  @ApiProperty()
  @Allow()
  pin: unknown;
}

export class CreateOrderDto extends ProfileDto {
  @ApiProperty()
  @Allow()
  requestId: unknown;

  @ApiProperty()
  @Allow()
  email: unknown;

  @ApiProperty({ type: "array", items: { type: "object" } })
  @Allow()
  items: unknown;
}

export class OrderVersionDto {
  @ApiProperty()
  @Allow()
  id: unknown;

  @ApiProperty()
  @Allow()
  revision: unknown;
}

export class RespondQuoteDto extends OrderVersionDto {
  @ApiProperty({ enum: ["Decline", "Revise"] })
  @Allow()
  decision: unknown;

  @ApiPropertyOptional()
  @IsOptional()
  @Allow()
  note?: unknown;
}

export class SellerOrderUpdateDto extends OrderVersionDto {
  @ApiProperty()
  @Allow()
  status: unknown;

  @ApiProperty({ nullable: true })
  @Allow()
  price: unknown;

  @ApiProperty()
  @Allow()
  tracking: unknown;

  @ApiProperty()
  @Allow()
  internal_note: unknown;

  @ApiPropertyOptional()
  @IsOptional()
  @Allow()
  decision?: unknown;

  @ApiPropertyOptional()
  @IsOptional()
  @Allow()
  from?: unknown;

  @ApiPropertyOptional()
  @IsOptional()
  @Allow()
  to?: unknown;

  @ApiPropertyOptional()
  @IsOptional()
  @Allow()
  quote?: unknown;

  @ApiPropertyOptional()
  @IsOptional()
  @Allow()
  stockChecked?: unknown;
}

export class CreateGuestOrderDto extends ProfileDto {
  @ApiProperty()
  @Allow()
  requestId: unknown;

  @ApiProperty({ type: "array", items: { type: "object" } })
  @Allow()
  items: unknown;
}

export class SellerCallActionDto extends OrderVersionDto {
  @ApiProperty({
    enum: [
      "declineUnserviceable",
      "confirmByCall",
      "dispatchByCall",
      "deliverByCall",
    ],
  })
  @Allow()
  action: unknown;

  @ApiPropertyOptional()
  @IsOptional()
  @Allow()
  note?: unknown;

  @ApiPropertyOptional()
  @IsOptional()
  @Allow()
  price?: unknown;

  @ApiPropertyOptional()
  @IsOptional()
  @Allow()
  tracking?: unknown;
}

