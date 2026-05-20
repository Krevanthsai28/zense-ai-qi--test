"use client";

/**
 * Locator Health card — when we reuse an existing Page Object we also
 * validate ALL of its locators against the live page snapshot captured via
 * MCP. Stale/ambiguous locators are surfaced with a suggested replacement
 * and the same Copy / Apply ergonomics as the Framework Health card.
 *
 * Hidden entirely when there is nothing to report.
 */

import { useMemo, useState } from "react";
import { Target, AlertTriangle, Copy, Check, Loader2, ChevronDown, ChevronUp } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { POMValidation, POMLocatorFinding, ApplyFix, ApplyFixesResponse } from "../types";
import { applyFixes } from "../services/auto-playpilot.service";

interface Props {
  validations: POMValidation[];
  configId?: string;
  /** Notify parent of an Apply result so it can update Updated-files live. */
  onApplied?: (response: ApplyFixesResponse) => void;
}

export function LocatorHealth({ validations, configId, onApplied }: Props) {
  const issuesOnly = useMemo(
    () => validations.filter((v) => (v.findings ?? []).length > 0),
    [validations],
  );
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [applying, setApplying] = useState(false);
  const [applyResult, setApplyResult] = useState<ApplyFixesResponse | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());

  if (issuesOnly.length === 0) return null;

  const totalStale = issuesOnly.reduce((s, v) => s + (v.staleCount || 0), 0);
  const totalAmbiguous = issuesOnly.reduce((s, v) => s + (v.ambiguousCount || 0), 0);
  const totalLocators = issuesOnly.reduce((s, v) => s + (v.totalLocators || 0), 0);

  const toggleSelect = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleCollapse = (pomFile: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(pomFile)) next.delete(pomFile);
      else next.add(pomFile);
      return next;
    });
  };

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(id);
      setTimeout(() => setCopied(null), 1500);
    } catch {}
  };

  const collectFixes = (ids: string[]): ApplyFix[] => {
    const out: ApplyFix[] = [];
    for (const v of issuesOnly) {
      for (const f of v.findings ?? []) {
        if (ids.includes(f.id) && f.currentCode && f.suggestedCode) {
          out.push({ id: f.id, file: v.pomFile, currentCode: f.currentCode, suggestedCode: f.suggestedCode });
        }
      }
    }
    return out;
  };

  const handleApplyOne = async (pomFile: string, f: POMLocatorFinding) => {
    if (!configId || !f.currentCode || !f.suggestedCode) return;
    setApplying(true);
    try {
      const result = await applyFixes(configId, [{
        id: f.id, file: pomFile, currentCode: f.currentCode, suggestedCode: f.suggestedCode,
      }]);
      setApplyResult(result);
      if (result.applied > 0) onApplied?.(result);
    } catch (err) {
      setApplyResult({
        success: false, applied: 0, skipped: 0, errored: 1,
        results: [{ id: f.id, file: pomFile, status: "error", reason: (err as Error).message }],
      });
    } finally {
      setApplying(false);
    }
  };

  const handleApplySelected = async () => {
    if (!configId || selected.size === 0) return;
    const fixes = collectFixes(Array.from(selected));
    if (fixes.length === 0) return;
    setApplying(true);
    setApplyResult(null);
    try {
      const result = await applyFixes(configId, fixes);
      setApplyResult(result);
      if (result.applied > 0) {
        onApplied?.(result);
        const appliedIds = new Set(result.results.filter((r) => r.status === "applied").map((r) => r.id));
        setSelected((prev) => {
          const next = new Set(prev);
          for (const id of appliedIds) if (id) next.delete(id);
          return next;
        });
      }
    } catch (err) {
      setApplyResult({
        success: false, applied: 0, skipped: 0, errored: fixes.length,
        results: fixes.map((f) => ({ id: f.id, file: f.file, status: "error" as const, reason: (err as Error).message })),
      });
    } finally {
      setApplying(false);
    }
  };

  const applicableCount = issuesOnly.reduce(
    (s, v) => s + (v.findings ?? []).filter((f) => f.currentCode && f.suggestedCode).length,
    0,
  );

  return (
    <div className="rounded-2xl border-l-4 border-l-sky-500 border border-border bg-card overflow-hidden">
      <div className="p-5 md:p-6 space-y-4 bg-gradient-to-br from-sky-50/60 via-white to-transparent dark:from-sky-950/20 dark:via-slate-900/40">
        <div className="flex items-start gap-4">
          <div className="w-12 h-12 rounded-xl bg-sky-100 dark:bg-sky-900/40 ring-1 ring-sky-200 dark:ring-sky-800/50 flex items-center justify-center shrink-0">
            <Target className="w-6 h-6 text-sky-600 dark:text-sky-400" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <h3 className="text-lg font-semibold">Locator Health</h3>
              <Badge variant="outline" className="border-sky-300 text-sky-700 dark:border-sky-700 dark:text-sky-300 text-[10px]">
                Reused POMs validated against live pages
              </Badge>
            </div>
            <p className="text-sm text-muted-foreground mt-1">
              {totalStale} stale · {totalAmbiguous} ambiguous · across {issuesOnly.length} Page Object{issuesOnly.length === 1 ? "" : "s"}
              {totalLocators > 0 && ` (${totalLocators} locator${totalLocators === 1 ? "" : "s"} scanned)`}
            </p>
          </div>
          <Button
            size="sm"
            variant="default"
            disabled={!configId || applying || selected.size === 0}
            onClick={handleApplySelected}
            className="h-8 bg-sky-600 hover:bg-sky-700 shrink-0"
          >
            {applying ? <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" /> : <AlertTriangle className="w-3.5 h-3.5 mr-1.5" />}
            Apply selected ({selected.size}/{applicableCount})
          </Button>
        </div>

        {applyResult && (
          <div className="rounded-lg border border-border bg-muted/30 px-3 py-2 text-xs">
            <span className="font-semibold">
              {applyResult.applied} applied
              {applyResult.skipped > 0 && `, ${applyResult.skipped} skipped`}
              {applyResult.errored > 0 && `, ${applyResult.errored} failed`}
            </span>
          </div>
        )}
      </div>

      <div className="px-5 md:px-6 pb-5 space-y-3">
        {issuesOnly.map((v) => {
          const isCollapsed = collapsed.has(v.pomFile);
          return (
            <div key={v.pomFile} className="rounded-xl border border-border bg-card">
              <button
                onClick={() => toggleCollapse(v.pomFile)}
                className="w-full px-3 py-2 border-b border-border bg-muted/30 flex items-center justify-between text-left hover:bg-muted/50"
              >
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold truncate">{v.className}</div>
                  <div className="font-mono text-[11px] text-muted-foreground truncate">{v.pomFile}</div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {v.staleCount > 0 && (
                    <Badge variant="outline" className="border-rose-300 text-rose-700 dark:border-rose-700 dark:text-rose-300 text-[10px]">
                      {v.staleCount} stale
                    </Badge>
                  )}
                  {v.ambiguousCount > 0 && (
                    <Badge variant="outline" className="border-amber-300 text-amber-700 dark:border-amber-700 dark:text-amber-300 text-[10px]">
                      {v.ambiguousCount} ambiguous
                    </Badge>
                  )}
                  {isCollapsed ? <ChevronDown className="w-4 h-4" /> : <ChevronUp className="w-4 h-4" />}
                </div>
              </button>
              {!isCollapsed && (
                <ul className="divide-y divide-border">
                  {(v.findings ?? []).map((f) => {
                    const hasFix = Boolean(f.currentCode && f.suggestedCode);
                    return (
                      <li key={f.id} className="px-3 py-2.5">
                        <div className="flex items-start gap-2">
                          {hasFix && (
                            <input
                              type="checkbox"
                              className="mt-1 accent-sky-600"
                              checked={selected.has(f.id)}
                              onChange={() => toggleSelect(f.id)}
                              aria-label={`Select locator fix ${f.id}`}
                            />
                          )}
                          <div className="min-w-0 flex-1 space-y-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-sm font-medium">
                                {f.memberName ?? "Locator"}
                              </span>
                              <Badge variant="outline" className={cn("text-[10px]", f.status === "stale" ? "border-rose-300 text-rose-700" : "border-amber-300 text-amber-700")}>
                                {f.status}
                              </Badge>
                              <Badge variant="outline" className={cn("text-[10px]", f.confidence >= 80 ? "border-emerald-300 text-emerald-700" : "border-amber-300 text-amber-700")}>
                                {f.confidence}%
                              </Badge>
                            </div>
                            <p className="text-xs text-muted-foreground">{f.rationale}</p>
                            <div className="rounded-md border border-rose-200 dark:border-rose-900/50 bg-rose-50/50 dark:bg-rose-950/20">
                              <div className="px-2 py-1 text-[10px] uppercase tracking-wider text-rose-700 dark:text-rose-300 border-b border-rose-200 dark:border-rose-900/50">
                                Current
                              </div>
                              <pre className="px-3 py-2 text-[11px] font-mono whitespace-pre-wrap break-all overflow-x-auto">{f.currentCode}</pre>
                            </div>
                            <div className="rounded-md border border-emerald-200 dark:border-emerald-900/50 bg-emerald-50/50 dark:bg-emerald-950/20">
                              <div className="px-2 py-1 text-[10px] uppercase tracking-wider text-emerald-700 dark:text-emerald-300 border-b border-emerald-200 dark:border-emerald-900/50 flex items-center justify-between">
                                <span>Suggested</span>
                                <div className="flex items-center gap-1">
                                  <button
                                    onClick={() => handleCopy(f.id, f.suggestedCode)}
                                    className="hover:text-emerald-900 dark:hover:text-emerald-100"
                                    title="Copy"
                                  >
                                    {copied === f.id ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                                  </button>
                                  {configId && hasFix && (
                                    <Button
                                      size="sm"
                                      variant="ghost"
                                      disabled={applying}
                                      onClick={() => handleApplyOne(v.pomFile, f)}
                                      className="h-5 px-1.5 text-[10px]"
                                    >
                                      Apply
                                    </Button>
                                  )}
                                </div>
                              </div>
                              <pre className="px-3 py-2 text-[11px] font-mono whitespace-pre-wrap break-all overflow-x-auto">{f.suggestedCode}</pre>
                            </div>
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
