import { CanActivate, ExecutionContext, Injectable } from "@nestjs/common";
import { AuthService } from "../../auth/auth.service";
import { AppConfigService } from "../config.service";
import { check, safeEqual } from "../errors";

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly auth: AuthService) {}
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest();
    await this.auth.required(req);
    return true;
  }
}

@Injectable()
export class SellerGuard implements CanActivate {
  constructor(private readonly auth: AuthService) {}
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest();
    await this.auth.requireSeller(req);
    return true;
  }
}

@Injectable()
export class PartnerGuard implements CanActivate {
  constructor(private readonly auth: AuthService) {}
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest();
    await this.auth.requirePartner(req);
    return true;
  }
}

@Injectable()
export class CronGuard implements CanActivate {
  constructor(private readonly config: AppConfigService) {}
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest();
    const secret = this.config.cronSecret;
    const provided = String(req.headers["x-cron-secret"] || "");
    check(secret.length >= 16 && safeEqual(provided, secret), "Unauthorized.", 401);
    return true;
  }
}
