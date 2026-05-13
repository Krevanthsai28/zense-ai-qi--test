import type { Request, Response, NextFunction, RequestHandler } from "express";
import { ZodError, type ZodTypeAny } from "zod";
import { BadRequestError } from "../core/errors/index.js";

type Source = "body" | "params" | "query";

export function validate(schema: ZodTypeAny, source: Source = "body"): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction) => {
    try {
      const parsed = schema.parse(req[source]);
      // Mutate the request so downstream handlers see the parsed/coerced value.
      // For `query`/`params`, Express assigns getters in v5; copy keys instead.
      if (source === "body") {
        req.body = parsed;
      } else {
        Object.assign(req[source], parsed);
      }
      next();
    } catch (err) {
      if (err instanceof ZodError) {
        const message = err.issues
          .map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`)
          .join("; ");
        return next(new BadRequestError(`Validation failed — ${message}`));
      }
      next(err);
    }
  };
}
