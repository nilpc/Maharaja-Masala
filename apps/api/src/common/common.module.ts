import { Global, Module } from "@nestjs/common";
import { DatabaseService } from "./database.service";
import { MailService } from "./mail.service";
import { PdfService } from "./pdf.service";
import { StorageService } from "./storage.service";

@Global()
@Module({
  providers: [
    DatabaseService,
    StorageService,
    MailService,
    PdfService,
  ],
  exports: [
    DatabaseService,
    StorageService,
    MailService,
    PdfService,
  ],
})
export class CommonModule {}
