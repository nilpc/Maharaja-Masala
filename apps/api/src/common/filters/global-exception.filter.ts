import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
} from "@nestjs/common";
import type { Request, Response } from "express";

@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse<Response>();
    const req = ctx.getRequest<Request>();
    if (res.headersSent) return;

    const err = exception as any;
    if (err?.type === "entity.parse.failed" || err?.type === "entity.too.large") {
      const status = err.status || 400;
      res.status(status).json({
        message:
          status === 413
            ? "Request too large. Reduce the upload size."
            : "Invalid JSON request.",
      });
      return;
    }

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const body = exception.getResponse() as any;
      const rawMessage =
        typeof body === "string"
          ? body
          : Array.isArray(body?.message)
            ? body.message[0]
            : body?.message || exception.message;
      res.status(status).json({
        message:
          status === 404 && rawMessage?.startsWith("Cannot ")
            ? "Not found."
            : String(rawMessage || "Request failed."),
      });
      return;
    }

    if (["40001", "40P01", "55P03", "23505"].includes(err?.code)) {
      res.status(409).json({
        message:
          "Another update is in progress. Refresh the latest record before retrying.",
      });
      return;
    }

    if (
      ["08006", "08003", "ECONNRESET", "ETIMEDOUT", "57P01"].includes(err?.code)
    ) {
      res.status(503).json({
        message:
          "Connection interrupted. Check the latest order and cash records before retrying.",
      });
      return;
    }

    console.error(
      JSON.stringify({
        event: "api_error",
        path: req?.path,
        code: err?.code || "unknown",
      }),
    );

    const status = err?.clientStatus || err?.status || 500;
    res.status(status).json({
      message: err?.clientStatus
        ? err.message
        : "Unable to complete this request. Please try again.",
    });
  }
}
