"use client";

import { useEffect } from "react";
import { loadLLMConfigsFromDB } from "../services/integration.service";

/**
 * Invisible component that syncs LLM configurations from the
 * Knowledge Base PostgreSQL DB into localStorage on app startup.
 * This ensures all agent screens see the latest LLM provider configs
 * even if they were saved from another browser/session.
 */
export function LLMConfigSync() {
  useEffect(() => {
    loadLLMConfigsFromDB().catch(() => {
      // KB offline — silently fall back to localStorage
    });
  }, []);

  return null;
}
