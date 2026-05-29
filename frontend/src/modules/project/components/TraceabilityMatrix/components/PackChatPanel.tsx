"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Send, Sparkles, Plus, Eraser, Bot, User, History, Check, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import type { UsePackChatResult } from "../hooks/usePackChat";
import { PACK_CHAT_SUGGESTIONS } from "../hooks/usePackChat";
import type { PackQueryResult } from "../services/packQuery.service";
import type { TraceabilityNode } from "../types";

interface PackChatPanelProps {
  chat: UsePackChatResult;
  variant?: "compact" | "hero";
  /** All TC nodes in the project (for resolving chip labels). */
  testCases?: TraceabilityNode[];
  /** Currently-in-pack TC ids — controls chip state. */
  packTcIds?: string[];
  /** Add a single TC to the pack (used by inline chips). */
  onAddOne?: (tcId: string) => void;
  /** Remove a single TC from the pack (used by inline chips toggle). */
  onRemoveOne?: (tcId: string) => void;
  /** Past queries to surface in a history dropdown. */
  history?: string[];
  /** Called when a query is submitted (to record in history). */
  onSubmitQuery?: (query: string) => void;
  /** Clear all stored history. */
  onClearHistory?: () => void;
}

export function PackChatPanel({
  chat,
  variant = "compact",
  testCases = [],
  packTcIds = [],
  onAddOne,
  onRemoveOne,
  history = [],
  onSubmitQuery,
  onClearHistory,
}: PackChatPanelProps) {
  const isHero = variant === "hero";
  const [draft, setDraft] = useState("");
  const [showHistory, setShowHistory] = useState(false);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const tcLookup = useMemo(() => {
    const map = new Map<string, TraceabilityNode>();
    testCases.forEach((tc) => map.set(tc.id, tc));
    return map;
  }, [testCases]);

  const packIdSet = useMemo(() => new Set(packTcIds), [packTcIds]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [chat.messages.length, chat.isThinking]);

  const submit = async (text: string) => {
    setDraft("");
    setShowHistory(false);
    onSubmitQuery?.(text);
    await chat.send(text);
  };

  const handleAdd = (result: PackQueryResult) => {
    if (!result.matchedTcIds.length) {
      toast.info("No test cases to add.");
      return;
    }
    // Snapshot which ids are actually new (for undo).
    const newIds = result.matchedTcIds.filter((id) => !packIdSet.has(id));
    chat.addToPack(result);
    if (newIds.length === 0) {
      toast.info("All matching test cases are already in the pack.");
      return;
    }
    toast.success(
      `Added ${newIds.length} test case${newIds.length === 1 ? "" : "s"} to pack.`,
      onRemoveOne
        ? {
            action: {
              label: "Undo",
              onClick: () => {
                newIds.forEach((id) => onRemoveOne(id));
                toast.message(`Removed ${newIds.length} test case${newIds.length === 1 ? "" : "s"} from pack.`);
              },
            },
          }
        : undefined,
    );
  };

  return (
    <div className={cn("flex flex-col", isHero ? "h-full" : "") }>
      <div
        ref={scrollRef}
        className={cn(
          "overflow-y-auto pr-1",
          isHero ? "flex-1 space-y-2.5" : "max-h-[280px] space-y-2",
        )}
      >
        {chat.messages.map((m) => (
          <div
            key={m.id}
            className={cn(
              "flex gap-2 text-xs",
              m.role === "user" ? "justify-end" : "justify-start",
            )}
          >
            {m.role === "assistant" && (
              <div className="shrink-0 w-6 h-6 rounded-full bg-primary/10 flex items-center justify-center text-primary">
                <Bot className="w-3.5 h-3.5" />
              </div>
            )}
            <div
              className={cn(
                "rounded-lg px-2.5 py-1.5 leading-relaxed",
                isHero ? "max-w-[80%]" : "max-w-[230px]",
                m.role === "user"
                  ? "bg-primary text-primary-foreground"
                  : "bg-muted/60 text-foreground",
              )}
            >
              <div className="whitespace-pre-wrap break-words">{m.text}</div>
              {m.result && m.result.matchedTcIds.length > 0 && (
                <>
                  {/* Inline TC chips (first 8) */}
                  {testCases.length > 0 && (
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {m.result.matchedTcIds.slice(0, 8).map((tcId) => {
                        const tc = tcLookup.get(tcId);
                        const inPack = packIdSet.has(tcId);
                        const label = tc?.label ?? tcId;
                        const trimmedLabel = label.length > 32 ? label.slice(0, 32) + "…" : label;
                        return (
                          <button
                            key={tcId}
                            onClick={() => {
                              if (inPack) onRemoveOne?.(tcId);
                              else onAddOne?.(tcId);
                            }}
                            disabled={inPack ? !onRemoveOne : !onAddOne}
                            title={inPack ? `${tcId} — click to remove` : `${tcId} — click to add`}
                            className={cn(
                              "inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded border transition-colors",
                              inPack
                                ? "bg-emerald-50 dark:bg-emerald-900/30 border-emerald-200 dark:border-emerald-700 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-100 dark:hover:bg-emerald-900/50"
                                : "bg-background border-border text-foreground hover:bg-muted",
                              "disabled:opacity-50 disabled:cursor-not-allowed",
                            )}
                          >
                            {inPack ? <Check className="w-2.5 h-2.5" /> : <Plus className="w-2.5 h-2.5" />}
                            <span className="font-mono">{tcId}</span>
                            <span className="opacity-70 hidden sm:inline">· {trimmedLabel}</span>
                          </button>
                        );
                      })}
                      {m.result.matchedTcIds.length > 8 && (
                        <span className="text-[10px] text-muted-foreground self-center">
                          +{m.result.matchedTcIds.length - 8} more
                        </span>
                      )}
                    </div>
                  )}
                  <button
                    onClick={() => handleAdd(m.result!)}
                    className="mt-1.5 inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded bg-background text-foreground hover:bg-background/80 border border-border"
                  >
                    <Plus className="w-3 h-3" />
                    Add all {m.result.matchedTcIds.length} to pack
                  </button>
                </>
              )}
            </div>
            {m.role === "user" && (
              <div className="shrink-0 w-6 h-6 rounded-full bg-muted flex items-center justify-center text-muted-foreground">
                <User className="w-3.5 h-3.5" />
              </div>
            )}
          </div>
        ))}
        {chat.isThinking && (
          <div className="flex gap-2 text-xs">
            <div className="shrink-0 w-6 h-6 rounded-full bg-primary/10 flex items-center justify-center text-primary">
              <Bot className="w-3.5 h-3.5" />
            </div>
            <div className="rounded-lg px-2.5 py-1.5 bg-muted/60 text-muted-foreground italic">
              Searching…
            </div>
          </div>
        )}
      </div>

      {chat.messages.length <= 1 && (
        <div className={cn("mt-2", isHero ? "grid grid-cols-2 gap-1.5" : "space-y-1")}>
          {!isHero && (
            <div className="text-[10px] uppercase tracking-wide text-muted-foreground flex items-center gap-1">
              <Sparkles className="w-3 h-3" /> Try
            </div>
          )}
          {isHero && (
            <div className="col-span-2 text-[10px] uppercase tracking-wide text-muted-foreground flex items-center gap-1 mb-0.5">
              <Sparkles className="w-3 h-3" /> Try
            </div>
          )}
          {PACK_CHAT_SUGGESTIONS.map((s) => (
            <button
              key={s}
              onClick={() => submit(s)}
              className={cn(
                "text-left rounded border border-border bg-background/40 hover:bg-muted/40 transition-colors",
                isHero ? "text-xs px-2 py-1.5" : "block w-full text-[11px] px-2 py-1",
              )}
            >
              {s}
            </button>
          ))}
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (draft.trim()) submit(draft.trim());
        }}
        className={cn("relative flex items-center gap-1", isHero ? "mt-2 pt-2 border-t border-border/60" : "mt-2")}
      >
        <div className="relative flex-1">
          <Input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onFocus={() => { if (draft.length === 0 && history.length > 0) setShowHistory(true); }}
            onBlur={() => { window.setTimeout(() => setShowHistory(false), 150); }}
            placeholder="e.g. smoke pack for checkout"
            className={cn(isHero ? "h-11 text-sm" : "h-8 text-xs")}
          />
          {showHistory && history.length > 0 && (
            <div className="absolute bottom-full left-0 right-0 mb-1 rounded-lg border border-border bg-background shadow-lg z-50 max-h-60 overflow-y-auto">
              <div className="flex items-center justify-between px-2.5 py-1.5 border-b border-border">
                <span className="text-[10px] uppercase tracking-wide text-muted-foreground flex items-center gap-1">
                  <History className="w-3 h-3" /> Recent queries
                </span>
                {onClearHistory && (
                  <button
                    onMouseDown={(e) => { e.preventDefault(); onClearHistory(); setShowHistory(false); }}
                    className="text-[10px] text-muted-foreground hover:text-foreground inline-flex items-center gap-1"
                  >
                    <X className="w-3 h-3" /> Clear
                  </button>
                )}
              </div>
              {history.map((q, i) => (
                <button
                  key={`${i}_${q}`}
                  type="button"
                  onMouseDown={(e) => { e.preventDefault(); submit(q); }}
                  className="w-full text-left text-xs px-2.5 py-1.5 hover:bg-muted/60 transition-colors truncate"
                  title={q}
                >
                  {q}
                </button>
              ))}
            </div>
          )}
        </div>
        {history.length > 0 && (
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className={cn("shrink-0", isHero ? "h-11 w-11" : "h-8 w-8")}
            onMouseDown={(e) => { e.preventDefault(); setShowHistory((v) => !v); }}
            title="Recent queries"
          >
            <History className={cn(isHero ? "w-4 h-4" : "w-3.5 h-3.5")} />
          </Button>
        )}
        <Button
          type="submit"
          size="icon"
          className={cn("shrink-0", isHero ? "h-11 w-11" : "h-8 w-8")}
          disabled={!draft.trim() || chat.isThinking}
        >
          <Send className={cn(isHero ? "w-4 h-4" : "w-3.5 h-3.5")} />
        </Button>
        <Button
          type="button"
          size="icon"
          variant="ghost"
          className={cn("shrink-0", isHero ? "h-11 w-11" : "h-8 w-8")}
          onClick={chat.clear}
          title="Clear chat"
        >
          <Eraser className={cn(isHero ? "w-4 h-4" : "w-3.5 h-3.5")} />
        </Button>
      </form>
    </div>
  );
}
