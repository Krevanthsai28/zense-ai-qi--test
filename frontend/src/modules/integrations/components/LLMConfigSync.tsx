"use client";

import { useEffect } from "react";
import { loadLLMConfigsFromDB, syncLLMConfigsToDB } from "../services/integration.service";

/**
 * Invisible component that syncs LLM configurations between
 * localStorage and the Knowledge Base PostgreSQL DB on app startup.
 *
 * Strategy:
 * 1. Try to load from DB → if DB has configs, merge them into localStorage.
 * 2. If DB is empty (or KB was offline when user first configured),
 *    push whatever is in localStorage up to the DB so the KB service
 *    knows which Azure / Google provider to use for embeddings.
 */
export function LLMConfigSync() {
  useEffect(() => {
    (async () => {
      try {
        const dbHadData = await loadLLMConfigsFromDB();
        if (!dbHadData) {
          // DB is empty — push localStorage configs up so the KB service
          // can use the correct embedding provider (e.g. Azure Foundry).
          await syncLLMConfigsToDB();
        }
      } catch {
        // KB offline — silently fall back to localStorage only
      }
    })();
  }, []);

  return null;
}
