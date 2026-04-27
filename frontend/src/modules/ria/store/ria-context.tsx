"use client";

import { createContext, useContext, useState, useCallback, type ReactNode } from "react";

export interface RiaEvent {
  type: "navigation" | "agent_start" | "agent_complete" | "agent_error" | "pipeline_update" | "info";
  page?: string;
  agent?: string;
  projectId?: string;
  message?: string;
  timestamp: string;
}

interface RiaContextValue {
  /** Whether the RIA sidebar is open */
  isOpen: boolean;
  setIsOpen: (open: boolean) => void;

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
  const [currentPage, setCurrentPage] = useState("");
  const [activeProjectId, setActiveProjectId] = useState("");
  const [hasSuggestion, setHasSuggestion] = useState(false);
  const [suggestionMessage, setSuggestionMsg] = useState("");
  const [events, setEvents] = useState<RiaEvent[]>([]);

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
