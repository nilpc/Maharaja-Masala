import { ApiProperty } from "@nestjs/swagger";
import { IsEmail, IsString, Matches, MaxLength } from "class-validator";

export class EmailStartDto {
  @ApiProperty({ example: "buyer@example.com" })
  @IsEmail({}, { message: "Enter a valid email address." })
  @MaxLength(254, { message: "Enter a valid email address." })
  email: string;
}

export class EmailVerifyDto {
  @ApiProperty({ example: "buyer@example.com" })
  @IsEmail({}, { message: "Enter a valid email address." })
  @MaxLength(254, { message: "Enter a valid email address." })
  email: string;

  @ApiProperty({ example: "123456" })
  @IsString({ message: "Enter all six digits." })
  @Matches(/^\d{6}$/, { message: "Enter all six digits." })
  code: string;
}

export class GoogleLoginDto {
  @ApiProperty({ description: "Google Identity Services ID token" })
  @IsString({ message: "Google verification failed. Reload or use an email code." })
  credential: string;
}
