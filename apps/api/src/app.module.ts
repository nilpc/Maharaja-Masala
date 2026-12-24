import { DynamicModule, Global, Module } from "@nestjs/common";
import { OAuth2Client } from "google-auth-library";
import { AuthModule } from "./auth/auth.module";
import { CatalogModule } from "./catalog/catalog.module";
import { CodModule } from "./cod/cod.module";
import { CommonModule } from "./common/common.module";
import { AppConfigService } from "./common/config.service";
import {
  defaultSendCode,
  defaultSendUpdate,
} from "./common/mail.service";
import {
  DB_POOL,
  GOOGLE_CLIENT,
  MAIL_DELIVER,
  MAIL_NOTIFY,
  type DbLike,
  type DeliverCodeFn,
  type GoogleVerifier,
  type NotifyOrderFn,
} from "./common/tokens";
import { DeliveryModule } from "./delivery/delivery.module";
import { EnquiriesModule } from "./enquiries/enquiries.module";
import { HealthModule } from "./health/health.module";
import { OrdersModule } from "./orders/orders.module";
import { ReportsModule } from "./reports/reports.module";

export interface AppModuleOptions {
  db?: DbLike | null;
  env?: Record<string, string | undefined>;
  deliver?: DeliverCodeFn;
  notify?: NotifyOrderFn;
  google?: GoogleVerifier;
  config?: AppConfigService;
}

@Global()
@Module({})
export class AppModule {
  static register(opts: AppModuleOptions = {}): DynamicModule {
    const env = opts.env ?? process.env;
    const config =
      opts.config ??
      new AppConfigService({
        env,
        hasDb: Boolean(opts.db),
      });

    return {
      module: AppModule,
      global: true,
      imports: [
        CommonModule,
        AuthModule,
        CatalogModule,
        OrdersModule,
        DeliveryModule,
        CodModule,
        EnquiriesModule,
        ReportsModule,
        HealthModule,
      ],
      providers: [
        { provide: AppConfigService, useValue: config },
        { provide: DB_POOL, useValue: opts.db ?? null },
        { provide: MAIL_DELIVER, useValue: opts.deliver ?? defaultSendCode },
        { provide: MAIL_NOTIFY, useValue: opts.notify ?? defaultSendUpdate },
        {
          provide: GOOGLE_CLIENT,
          useValue: opts.google ?? new OAuth2Client(),
        },
      ],
      exports: [
        AppConfigService,
        DB_POOL,
        MAIL_DELIVER,
        MAIL_NOTIFY,
        GOOGLE_CLIENT,
      ],
    };
  }
}
