import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  MinLength,
} from "class-validator";
import { PRODUCT_CATEGORIES } from "@maharaja/shared";

export class SaveCatalogItemDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  id?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(60)
  group?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(1)
  version?: number;

  @ApiProperty({ example: "Turmeric Powder" })
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  name: string;

  @ApiProperty({ enum: PRODUCT_CATEGORIES })
  @IsIn(PRODUCT_CATEGORIES)
  category: string;

  @ApiProperty({ example: "100 g" })
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  size: string;

  @ApiProperty()
  @IsString()
  @MinLength(3)
  @MaxLength(650)
  description: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(400)
  ingredients?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(350)
  storage?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  featured?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  hidden?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  archived?: boolean;

  @ApiPropertyOptional({ description: "Data URI (PNG/JPEG/WebP, max 1 MB)" })
  @IsOptional()
  @IsString()
  image?: string | null;
}

export class SaveCoverageDto {
  @ApiProperty({ example: "788001, 788005" })
  @IsString()
  @MaxLength(10000)
  pins: string;
}
