"use client";

import { useEffect } from "react";
import { refreshLLMCache } from "../services/integration.service";

/**
 * Invisible component that populates the in-memory LLM config cache from
 * the Common Backend API on app startup.  Mount this once in the root
 * layout — it triggers the one-time localStorage → backend migration and
 * then fetches the authoritative config from PostgreSQL.
 */
export function LLMConfigSync() {
  useEffect(() => {
    refreshLLMCache().catch(() => {
      // Backend offline — UI shows "no providers" until next refresh.
    });
  }, []);

  return null;
}
