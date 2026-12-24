import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import {
  IsEmail,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
} from "class-validator";
import {
  ENQUIRY_CATEGORIES,
  ENQUIRY_SOURCES,
  ENQUIRY_STAGES,
} from "@maharaja/shared";

export class CreateEnquiryDto {
  @ApiProperty()
  @IsUUID("4", { message: "Check your name, city and message." })
  requestId: string;

  @ApiProperty({ enum: ENQUIRY_SOURCES })
  @IsIn(ENQUIRY_SOURCES, { message: "Check your name, city and message." })
  source: string;

  @ApiProperty({ enum: ENQUIRY_CATEGORIES })
  @IsIn(ENQUIRY_CATEGORIES, { message: "Check your name, city and message." })
  category: string;

  @ApiProperty({ example: "Meadow Foods" })
  @IsString()
  @MinLength(2, { message: "Check your name, city and message." })
  @MaxLength(80, { message: "Check your name, city and message." })
  name: string;

  @ApiProperty({ example: "Karimganj" })
  @IsString()
  @MinLength(2, { message: "Check your name, city and message." })
  @MaxLength(100, { message: "Check your name, city and message." })
  city: string;

  @ApiProperty({ example: "buyer@example.com" })
  @IsEmail({}, { message: "Enter a valid email address." })
  @MaxLength(254, { message: "Enter a valid email address." })
  email: string;

  @ApiProperty()
  @IsString()
  @MinLength(5, { message: "Check your name, city and message." })
  @MaxLength(600, { message: "Check your name, city and message." })
  message: string;
}

export class UpdateEnquiryDto {
  @ApiProperty()
  @IsUUID("4")
  id: string;

  @ApiProperty({ enum: ENQUIRY_STAGES })
  @IsIn(ENQUIRY_STAGES)
  stage: string;

  @ApiProperty()
  @IsString()
  @MaxLength(1000)
  memo: string;

  @ApiPropertyOptional({ example: "2027-01-10" })
  @IsOptional()
  @IsString()
  followup?: string | null;
}
