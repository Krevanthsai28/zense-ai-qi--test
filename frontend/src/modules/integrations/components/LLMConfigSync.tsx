"use client";

import { useEffect } from "react";
import { loadLLMConfigsFromDB } from "../services/integration.service";

/**
 * Invisible component that hydrates the masked LLM-config display cache
 * (`zenseai_llm_integrations`) from the Node backend on app startup. The
 * backend is the single source of truth for tenant LLM configurations.
 */
export function LLMConfigSync() {
  useEffect(() => {
    loadLLMConfigsFromDB().catch(() => {
      // Backend offline — UI falls back to whatever's already cached locally.
    });
  }, []);

  return null;
}
