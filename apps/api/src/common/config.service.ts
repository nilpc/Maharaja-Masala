import { Injectable } from "@nestjs/common";
import type { CookieOptions } from "express";

export interface AppConfigOptions {
  env: Record<string, string | undefined>;
  hasDb: boolean;
}

@Injectable()
export class AppConfigService {
  readonly env: Record<string, string | undefined>;
  readonly prod: boolean;
  readonly origin: string;
  readonly key: string;
  readonly clientId: string;
  readonly otp: boolean;
  readonly sellerGoogleSub: string;
  readonly cookieOptions: CookieOptions;
  readonly enableSwagger: boolean;
  readonly cronSecret: string;
  readonly r2: {
    endpoint: string;
    bucket: string;
    accessKeyId: string;
    secretAccessKey: string;
    publicUrl: string;
  } | null;

  constructor(opts: AppConfigOptions) {
    this.env = opts.env;
    this.prod = opts.env.NODE_ENV === "production";
    this.origin = opts.env.APP_ORIGIN || "http://localhost:3000";
    this.key = opts.env.AUTH_SECRET || "";
    this.clientId = opts.env.GOOGLE_CLIENT_ID || "";
    this.sellerGoogleSub = opts.env.SELLER_GOOGLE_SUB || "";
    this.otp = Boolean(
      opts.hasDb &&
        this.key.length >= 32 &&
        opts.env.RESEND_API_KEY &&
        opts.env.EMAIL_FROM,
    );
    this.cookieOptions = {
      httpOnly: true,
      secure: this.prod || this.origin.startsWith("https:"),
      sameSite: "lax",
      path: "/api",
    };
    this.enableSwagger =
      !this.prod || opts.env.ENABLE_SWAGGER === "true";
    this.cronSecret = opts.env.CRON_SECRET || "";

    if (
      opts.env.R2_ENDPOINT &&
      opts.env.R2_BUCKET &&
      opts.env.R2_ACCESS_KEY_ID &&
      opts.env.R2_SECRET_ACCESS_KEY
    ) {
      this.r2 = {
        endpoint: opts.env.R2_ENDPOINT.replace(/\/+$/, ""),
        bucket: opts.env.R2_BUCKET,
        accessKeyId: opts.env.R2_ACCESS_KEY_ID,
        secretAccessKey: opts.env.R2_SECRET_ACCESS_KEY,
        publicUrl: (opts.env.R2_PUBLIC_URL || "").replace(/\/+$/, ""),
      };
    } else {
      this.r2 = null;
    }

    if (this.prod) {
      let validOrigin = false;
      try {
        validOrigin =
          this.origin.startsWith("https://") &&
          new URL(this.origin).origin === this.origin;
      } catch {
        validOrigin = false;
      }
      if (
        !opts.hasDb ||
        !this.otp ||
        !this.clientId ||
        !this.sellerGoogleSub ||
        !validOrigin
      ) {
        throw new Error(
          "Production requires PostgreSQL, verified mail, AUTH_SECRET, Google client ID and HTTPS APP_ORIGIN",
        );
      }
    }
  }
}
