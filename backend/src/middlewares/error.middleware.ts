import type { Request, Response, NextFunction } from "express";
import { AppError } from "../core/errors/index.js";
import { logger } from "../core/logger/index.js";

export function errorMiddleware(
  err: Error,
  _req: Request,
  res: Response,
  _next: NextFunction,
): void {
  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      success: false,
      message: err.message,
    });
    return;
  }

  logger.error("Unhandled error", { message: err.message, stack: err.stack });

  res.status(500).json({
    success: false,
    message: "Internal server error",
  });
}
