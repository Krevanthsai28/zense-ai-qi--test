"use client";

import { createContext, useContext, useState, useCallback, useEffect, type ReactNode } from "react";

export interface RiaEvent {
  type: "navigation" | "agent_start" | "agent_complete" | "agent_error" | "pipeline_update" | "info";
  page?: string;
  agent?: string;
  projectId?: string;
  message?: string;
  timestamp: string;
}

/**
 * Presentation mode for ZenRia.
 *
 *  - "docked"  → renders as a split-pane column inside the dashboard shell,
 *                so the main content lays out around it (no overlap with
 *                buttons / dialogs). This is the default on desktop.
 *  - "overlay" → renders as a `position: fixed` panel sliding in from the
 *                right (legacy behaviour, still used on narrow viewports
 *                and as a user preference).
 */
export type RiaMode = "docked" | "overlay";

const MODE_STORAGE_KEY = "zenseai_ria_mode";

interface RiaContextValue {
  /** Whether the RIA sidebar is open */
  isOpen: boolean;
  setIsOpen: (open: boolean) => void;

  /** Docked split-pane vs floating overlay */
  mode: RiaMode;
  setMode: (mode: RiaMode) => void;
  toggleMode: () => void;

  /** Current page/route */
  currentPage: string;
  setCurrentPage: (page: string) => void;

  /** Active project */
  activeProjectId: string;
  setActiveProjectId: (id: string) => void;

  /** Whether RIA has a pending suggestion (shows dot indicator) */
  hasSuggestion: boolean;
  setSuggestion: (msg: string) => void;
  clearSuggestion: () => void;
  suggestionMessage: string;

  /** Event log for active listening */
  events: RiaEvent[];
  pushEvent: (event: Omit<RiaEvent, "timestamp">) => void;
}

const RiaContext = createContext<RiaContextValue | null>(null);

export function RiaProvider({ children }: { children: ReactNode }) {
  const [isOpen, setIsOpen] = useState(false);
  // Default to "overlay" — many agent workspaces (Payments Rail, CaseGeni,
  // DeepSpeci) already host their own chat surfaces, so reserving 420px of
  // permanent docked real estate is hostile to those screens. Users can
  // opt-in to docked mode for screens with spare width; the preference is
  // persisted in localStorage.
  const [mode, setModeState] = useState<RiaMode>("overlay");
  const [currentPage, setCurrentPage] = useState("");
  const [activeProjectId, setActiveProjectId] = useState("");
  const [hasSuggestion, setHasSuggestion] = useState(false);
  const [suggestionMessage, setSuggestionMsg] = useState("");
  const [events, setEvents] = useState<RiaEvent[]>([]);

  // Hydrate mode from localStorage on the client only — avoids SSR/CSR
  // mismatches. Also force overlay on narrow viewports where a 420px
  // docked column would crush the main content. The single cascading
  // render on mount is intentional (one-time hydration), so we silence
  // the react-hooks lint warning here.
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const saved = localStorage.getItem(MODE_STORAGE_KEY) as RiaMode | null;
      if (saved === "docked" || saved === "overlay") {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setModeState(saved);
      }
    } catch { /* ignore */ }
  }, []);

  const setMode = useCallback((next: RiaMode) => {
    setModeState(next);
    try { localStorage.setItem(MODE_STORAGE_KEY, next); } catch { /* ignore */ }
  }, []);

  const toggleMode = useCallback(() => {
    setModeState((prev) => {
      const next: RiaMode = prev === "docked" ? "overlay" : "docked";
      try { localStorage.setItem(MODE_STORAGE_KEY, next); } catch { /* ignore */ }
      return next;
    });
  }, []);

  const setSuggestion = useCallback((msg: string) => {
    setSuggestionMsg(msg);
    setHasSuggestion(true);
  }, []);

  const clearSuggestion = useCallback(() => {
    setHasSuggestion(false);
    setSuggestionMsg("");
  }, []);

  const pushEvent = useCallback((event: Omit<RiaEvent, "timestamp">) => {
    const full: RiaEvent = { ...event, timestamp: new Date().toISOString() };
    setEvents((prev) => [...prev.slice(-50), full]); // Keep last 50 events
  }, []);

  return (
    <RiaContext.Provider
      value={{
        isOpen,
        setIsOpen,
        mode,
        setMode,
        toggleMode,
        currentPage,
        setCurrentPage,
        activeProjectId,
        setActiveProjectId,
        hasSuggestion,
        setSuggestion,
        clearSuggestion,
        suggestionMessage,
        events,
        pushEvent,
      }}
    >
      {children}
    </RiaContext.Provider>
  );
}

export function useRia() {
  const ctx = useContext(RiaContext);
  if (!ctx) throw new Error("useRia must be used within <RiaProvider>");
  return ctx;
}
