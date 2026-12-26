import { Injectable } from "@nestjs/common";
import { createHash, createHmac } from "node:crypto";
import { AppConfigService } from "./config.service";

function hmac(key: string | Buffer, data: string): Buffer {
  return createHmac("sha256", key).update(data).digest();
}

function sha256Hex(data: Buffer | string): string {
  return createHash("sha256").update(data).digest("hex");
}

@Injectable()
export class StorageService {
  constructor(private readonly config: AppConfigService) {}

  get hasR2(): boolean {
    return Boolean(this.config.r2);
  }

  private signHeaders(
    method: "PUT" | "GET",
    key: string,
    body: Buffer,
    contentType?: string,
  ): { url: string; headers: Record<string, string> } {
    const r2 = this.config.r2!;
    const encodedKey = key
      .split("/")
      .map((s) => encodeURIComponent(s))
      .join("/");
    const url = `${r2.endpoint}/${r2.bucket}/${encodedKey}`;
    const parsed = new URL(url);
    const now = new Date();
    const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
    const dateStamp = amzDate.slice(0, 8);
    const payloadHash = sha256Hex(body);
    const headers: Record<string, string> = {
      host: parsed.host,
      "x-amz-content-sha256": payloadHash,
      "x-amz-date": amzDate,
    };
    if (contentType) headers["content-type"] = contentType;
    const sortedKeys = Object.keys(headers).sort();
    const canonicalHeaders = sortedKeys
      .map((k) => `${k}:${headers[k]}\n`)
      .join("");
    const signedHeaders = sortedKeys.join(";");
    const canonicalRequest = [
      method,
      parsed.pathname,
      "",
      canonicalHeaders,
      signedHeaders,
      payloadHash,
    ].join("\n");
    const scope = `${dateStamp}/auto/s3/aws4_request`;
    const stringToSign = [
      "AWS4-HMAC-SHA256",
      amzDate,
      scope,
      sha256Hex(canonicalRequest),
    ].join("\n");
    const kDate = hmac("AWS4" + r2.secretAccessKey, dateStamp);
    const kRegion = hmac(kDate, "auto");
    const kService = hmac(kRegion, "s3");
    const kSigning = hmac(kService, "aws4_request");
    const signature = createHmac("sha256", kSigning)
      .update(stringToSign)
      .digest("hex");
    headers["authorization"] =
      `AWS4-HMAC-SHA256 Credential=${r2.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
    return { url, headers };
  }

  async putObject(key: string, body: Buffer, mime: string): Promise<string | null> {
    if (!this.config.r2) return null;
    const { url, headers } = this.signHeaders("PUT", key, body, mime);
    const res = await fetch(url, {
      method: "PUT",
      headers,
      body: new Uint8Array(body),
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) throw new Error(`R2 upload failed (${res.status})`);
    return this.config.r2.publicUrl
      ? `${this.config.r2.publicUrl}/${key}`
      : null;
  }

  async getObject(key: string): Promise<Buffer | null> {
    if (!this.config.r2) return null;
    const { url, headers } = this.signHeaders("GET", key, Buffer.alloc(0));
    const res = await fetch(url, {
      method: "GET",
      headers,
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) return null;
    return Buffer.from(await res.arrayBuffer());
  }
}
