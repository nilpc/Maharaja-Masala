import { Global, Module } from "@nestjs/common";
import {
  AuthGuard,
  CronGuard,
  PartnerGuard,
  SellerGuard,
} from "../common/guards/auth.guard";
import { AuthController } from "./auth.controller";
import { AuthService } from "./auth.service";

@Global()
@Module({
  controllers: [AuthController],
  providers: [AuthService, AuthGuard, SellerGuard, PartnerGuard, CronGuard],
  exports: [AuthService, AuthGuard, SellerGuard, PartnerGuard, CronGuard],
})
export class AuthModule {}
