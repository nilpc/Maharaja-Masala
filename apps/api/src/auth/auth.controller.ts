import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Req,
  Res,
  UseGuards,
} from "@nestjs/common";
import { ApiCookieAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import type { Request, Response } from "express";
import { CurrentUser } from "../common/decorators/current-user.decorator";
import type { ShopUserRow } from "../common/database.service";
import { AuthGuard } from "../common/guards/auth.guard";
import { AuthService } from "./auth.service";
import { EmailStartDto, EmailVerifyDto, GoogleLoginDto } from "./dto/auth.dto";

@ApiTags("Auth")
@Controller("api")
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Get("session")
  @ApiOperation({ summary: "Return current session, auth mode flags, and Google nonce" })
  getSession(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.auth.getSession(req, res);
  }

  @Post("activity")
  @HttpCode(200)
  @UseGuards(AuthGuard)
  @ApiCookieAuth("shop")
  @ApiOperation({ summary: "Refresh privileged session activity heartbeat" })
  activity() {
    return { ok: true };
  }

  @Post("logout")
  @HttpCode(200)
  @ApiOperation({ summary: "End current session and clear cookie" })
  logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.auth.logout(req, res);
  }

  @Post("logout-all")
  @HttpCode(200)
  @UseGuards(AuthGuard)
  @ApiCookieAuth("shop")
  @ApiOperation({ summary: "Sign out on all devices" })
  logoutAll(
    @CurrentUser() user: ShopUserRow,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.auth.logoutAll(user, res);
  }

  @Post("email/start")
  @HttpCode(200)
  @ApiOperation({ summary: "Send a 6-digit email OTP sign-in code" })
  startEmail(@Body() dto: EmailStartDto) {
    return this.auth.startEmailOtp(dto.email);
  }

  @Post("email/verify")
  @HttpCode(200)
  @ApiOperation({ summary: "Verify email OTP code and create session" })
  verifyEmail(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() dto: EmailVerifyDto,
  ) {
    return this.auth.verifyEmailOtp(req, res, dto.email, dto.code);
  }

  @Post("google")
  @HttpCode(200)
  @ApiOperation({ summary: "Verify Google ID token with nonce and create session" })
  google(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() dto: GoogleLoginDto,
  ) {
    return this.auth.loginWithGoogle(req, res, dto.credential);
  }
}
