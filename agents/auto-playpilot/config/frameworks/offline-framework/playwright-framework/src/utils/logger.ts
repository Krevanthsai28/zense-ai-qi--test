import winston from "winston";
import path from "path";
import fs from "fs";

// Ensure logs directory exists
const LOG_DIR = path.resolve(process.cwd(), "logs");
if (!fs.existsSync(LOG_DIR)) {
  fs.mkdirSync(LOG_DIR, { recursive: true });
}

const customFormat = winston.format.printf(({ level, message, timestamp, label }) => {
  return `${timestamp} [${label || "FRAMEWORK"}] ${level.toUpperCase()}: ${message}`;
});

const logger = winston.createLogger({
  level: "debug",
  format: winston.format.combine(
    winston.format.timestamp({ format: "YYYY-MM-DD HH:mm:ss.SSS" }),
    winston.format.errors({ stack: true }),
    customFormat
  ),
  transports: [
    // Console — coloured and concise
    new winston.transports.Console({
      format: winston.format.combine(
        winston.format.colorize(),
        winston.format.timestamp({ format: "HH:mm:ss.SSS" }),
        customFormat
      ),
    }),
    // File — full debug log, rotates by run
    new winston.transports.File({
      filename: path.join(LOG_DIR, "automation.log"),
      maxsize: 10 * 1024 * 1024, // 10 MB
      maxFiles: 5,
    }),
    // File — errors only
    new winston.transports.File({
      filename: path.join(LOG_DIR, "errors.log"),
      level: "error",
      maxsize: 5 * 1024 * 1024,
      maxFiles: 3,
    }),
  ],
});

/**
 * Creates a child logger scoped to a specific label (page/class name).
 *
 * Usage:
 * ```ts
 * const log = createLogger("LoginPage");
 * log.info("Entering username");
 * ```
 */
export function createLogger(label: string): winston.Logger {
  return logger.child({ label });
}

export default logger;
