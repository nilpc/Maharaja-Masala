import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import {
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  Min,
  MinLength,
} from "class-validator";
import { DELIVERY_ACTIONS, DISPATCH_PHONE_RE } from "@maharaja/shared";

export class PartnerAvailabilityDto {
  @ApiProperty()
  @IsBoolean()
  available: boolean;
}

export class SavePartnerDto {
  @ApiProperty({ example: "partner@gmail.com" })
  @IsEmail({}, { message: "Enter a valid email address." })
  @MaxLength(254)
  email: string;

  @ApiProperty({ example: "Barak Dispatch" })
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  name: string;

  @ApiProperty({ example: "+919000000002" })
  @IsString()
  @Matches(DISPATCH_PHONE_RE, {
    message: "Enter a name and an approved business dispatch number.",
  })
  businessPhone: string;
}

export class DisablePartnerDto {
  @ApiProperty()
  @IsUUID("4", { message: "Invalid delivery partner." })
  id: string;
}

export class UpdateDeliveryDto {
  @ApiProperty()
  @IsUUID("4")
  id: string;

  @ApiProperty()
  @IsInt()
  @Min(0)
  revision: number;

  @ApiProperty({ enum: DELIVERY_ACTIONS })
  @IsIn(DELIVERY_ACTIONS, { message: "Invalid delivery action." })
  action: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  partnerAccount?: string;

  @ApiPropertyOptional({ enum: ["Standard", "Urgent"] })
  @IsOptional()
  @IsIn(["Standard", "Urgent"])
  priority?: "Standard" | "Urgent";

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  reference?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  url?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  note?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  reason?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  from?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  to?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber()
  cash?: number;

  @ApiPropertyOptional({ enum: ["COD"] })
  @IsOptional()
  @IsString()
  method?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  recipient?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  otp?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  early?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  approval?: string;
}
