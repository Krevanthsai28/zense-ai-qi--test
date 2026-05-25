"use client";

/**
 * Framework Health card — surfaces the LLM-driven review of an EXISTING test
 * framework: standardization, best-practice, dead-code, duplication and
 * anti-pattern findings, plus a per-axis scorecard and cross-file insights.
 *
 * Each finding offers two actions:
 *   - Copy: copy the suggested replacement to the clipboard (zero-risk).
 *   - Apply: backend performs a verbatim string replacement in the project.
 *
 * The bulk "Apply selected" action batches checked fixes and reports
 * per-fix status (applied / skipped / error).
 */

import { useMemo, useState } from "react";
import { ShieldCheck, AlertTriangle, AlertOctagon, Info, Copy, Check, Wrench, Loader2, ChevronDown, ChevronUp, TrendingUp, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { FrameworkReview, FrameworkFinding, FindingCategory, ApplyFix, ApplyFixesResponse } from "../types";
import { applyFixes } from "../services/auto-playpilot.service";

interface Props {
  review: FrameworkReview;
  configId?: string;
  /** Original (pre-fix) scorecard, used to show "improved from X → Y" deltas after Apply. */
  originalScorecard?: FrameworkReview["scorecard"];
  /** Notify parent of an Apply result so it can update Updated-files + scorecard live. */
  onApplied?: (response: ApplyFixesResponse) => void;
}

const CATEGORY_LABEL: Record<FindingCategory, string> = {
  "standardization": "Standardization",
  "best-practice": "Best practice",
  "unused-code": "Unused code",
  "duplication": "Duplication",
  "anti-pattern": "Anti-pattern",
  "maintainability": "Maintainability",
};

const SEVERITY_STYLES = {
  critical: { dot: "bg-rose-500", text: "text-rose-700 dark:text-rose-300", icon: AlertOctagon, ring: "ring-rose-200 dark:ring-rose-900/50" },
  warning:  { dot: "bg-amber-500", text: "text-amber-700 dark:text-amber-300", icon: AlertTriangle, ring: "ring-amber-200 dark:ring-amber-900/50" },
  info:     { dot: "bg-sky-500", text: "text-sky-700 dark:text-sky-300", icon: Info, ring: "ring-sky-200 dark:ring-sky-900/50" },
} as const;

const GRADE_STYLES: Record<string, string> = {
  A: "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-400",
  B: "bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-400",
  C: "bg-yellow-100 text-yellow-700 dark:bg-yellow-900/40 dark:text-yellow-400",
  D: "bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-400",
};

export function FrameworkHealth({ review, configId, originalScorecard, onApplied }: Props) {
  const [activeCategory, setActiveCategory] = useState<FindingCategory | "all">("all");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [applying, setApplying] = useState(false);
  const [applyResult, setApplyResult] = useState<ApplyFixesResponse | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [cardOpen, setCardOpen] = useState(true);

  const findings = review.findings ?? [];
  const counts = useMemo(() => {
    const c: Record<string, number> = { critical: 0, warning: 0, info: 0 };
    for (const f of findings) c[f.severity] = (c[f.severity] || 0) + 1;
    return c;
  }, [findings]);

  const categoryCounts = useMemo(() => {
    const c: Partial<Record<FindingCategory, number>> = {};
    for (const f of findings) c[f.category] = (c[f.category] || 0) + 1;
    return c;
  }, [findings]);

  const visible = useMemo(
    () => (activeCategory === "all" ? findings : findings.filter((f) => f.category === activeCategory)),
    [findings, activeCategory],
  );

  const applicableFixes = useMemo(
    () => findings.filter((f) => f.currentCode && f.suggestedCode),
    [findings],
  );

  // Group by file for sticky-header layout.
  const groupedByFile = useMemo(() => {
    const m = new Map<string, FrameworkFinding[]>();
    for (const f of visible) {
      const list = m.get(f.file) ?? [];
      list.push(f);
      m.set(f.file, list);
    }
    return Array.from(m.entries());
  }, [visible]);

  const toggleSelect = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleExpand = (id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(id);
      setTimeout(() => setCopied(null), 1500);
    } catch {
      // ignore
    }
  };

  // ── Prompt builders ────────────────────────────────────────
  // Build a self-contained prompt the user can paste into ChatGPT / Claude /
  // Cursor / their IDE LLM to perform a fix that's too complex / cross-file
  // for our auto-apply pipeline (which only does verbatim string replaces).
  const PROMPT_HEADER =
    "You are an expert test automation engineer. Apply the following improvement to my repository while preserving existing style and conventions. " +
    "Make the smallest viable change, do not refactor unrelated code, and return a unified diff or per-file replacement blocks.";

  const promptForFinding = (f: FrameworkFinding): string => {
    const lines = [
      PROMPT_HEADER,
      "",
      `## Issue: ${f.title}`,
      `- File: \`${f.file}\`${typeof f.line === "number" ? ` (around line ${f.line})` : ""}`,
      `- Severity: ${f.severity}`,
      `- Category: ${CATEGORY_LABEL[f.category]}`,
      `- Effort: ${f.effort}`,
      "",
      "### Why it matters",
      f.rationale,
      "",
      "### Suggested fix",
      f.suggestion,
    ];
    if (f.currentCode) {
      lines.push("", "### Current code", "```", f.currentCode, "```");
    }
    if (f.suggestedCode) {
      lines.push("", "### Proposed replacement (starting point)", "```", f.suggestedCode, "```");
    }
    lines.push(
      "",
      "### Acceptance criteria",
      "- Update the file(s) listed above only.",
      "- Keep imports, exports, and public API identical unless the suggestion says otherwise.",
      "- Do not introduce new dependencies.",
    );
    return lines.join("\n");
  };

  const promptForInsight = (insight: { title: string; files: string[]; suggestion: string }): string => {
    return [
      PROMPT_HEADER,
      "",
      `## Cross-file refactor: ${insight.title}`,
      "",
      "### Affected files",
      ...insight.files.map((f) => `- \`${f}\``),
      "",
      "### Recommendation",
      insight.suggestion,
      "",
      "### Acceptance criteria",
      "- Touch only the files listed above (and any new shared module you introduce).",
      "- Preserve existing behavior of all tests.",
      "- Return a unified diff or per-file replacement blocks.",
    ].join("\n");
  };

  // Non-fixable findings = those without a verbatim replacement we can apply.
  const manualFindings = useMemo(
    () => findings.filter((f) => !(f.currentCode && f.suggestedCode)),
    [findings],
  );

  const promptForAllManual = (): string => {
    const blocks: string[] = [PROMPT_HEADER, ""];
    if (manualFindings.length > 0) {
      blocks.push(`## ${manualFindings.length} improvement${manualFindings.length === 1 ? "" : "s"} to apply`);
      manualFindings.forEach((f, i) => {
        blocks.push(
          "",
          `### ${i + 1}. ${f.title}  \u2014  \`${f.file}\`${typeof f.line === "number" ? ` (\u2248 line ${f.line})` : ""}`,
          `**Severity:** ${f.severity} \u00b7 **Category:** ${CATEGORY_LABEL[f.category]} \u00b7 **Effort:** ${f.effort}`,
          "",
          f.rationale,
          "",
          `*Suggestion:* ${f.suggestion}`,
        );
        if (f.currentCode) blocks.push("", "```", f.currentCode, "```");
      });
    }
    if (review.crossFileInsights && review.crossFileInsights.length > 0) {
      blocks.push("", `## ${review.crossFileInsights.length} cross-file refactor${review.crossFileInsights.length === 1 ? "" : "s"}`);
      review.crossFileInsights.forEach((insight, i) => {
        blocks.push(
          "",
          `### ${i + 1}. ${insight.title}`,
          "",
          "**Files:** " + insight.files.map((f) => `\`${f}\``).join(", "),
          "",
          insight.suggestion,
        );
      });
    }
    blocks.push(
      "",
      "---",
      "### Acceptance criteria",
      "- Make the smallest viable change for each item.",
      "- Preserve existing test behavior and code style.",
      "- Return a unified diff or per-file replacement blocks.",
    );
    return blocks.join("\n");
  };

  const buildFixesFromIds = (ids: string[]): ApplyFix[] =>
    findings
      .filter((f) => ids.includes(f.id) && f.currentCode && f.suggestedCode)
      .map((f) => ({
        id: f.id,
        file: f.file,
        currentCode: f.currentCode!,
        suggestedCode: f.suggestedCode!,
      }));

  const handleApplySelected = async () => {
    if (!configId || selected.size === 0) return;
    const fixes = buildFixesFromIds(Array.from(selected));
    if (fixes.length === 0) return;
    setApplying(true);
    setApplyResult(null);
    try {
      const result = await applyFixes(configId, fixes);
      setApplyResult(result);
      if (result.applied > 0) {
        onApplied?.(result);
        // Clear selection of successfully-applied items
        const appliedIds = new Set(result.results.filter((r) => r.status === "applied").map((r) => r.id));
        setSelected((prev) => {
          const next = new Set(prev);
          for (const id of appliedIds) if (id) next.delete(id);
          return next;
        });
      }
    } catch (err) {
      setApplyResult({
        success: false,
        applied: 0,
        skipped: 0,
        errored: fixes.length,
        results: fixes.map((f) => ({ id: f.id, file: f.file, status: "error" as const, reason: (err as Error).message })),
      });
    } finally {
      setApplying(false);
    }
  };

  const handleApplyOne = async (finding: FrameworkFinding) => {
    if (!configId || !finding.currentCode || !finding.suggestedCode) return;
    setApplying(true);
    try {
      const result = await applyFixes(configId, [{
        id: finding.id, file: finding.file,
        currentCode: finding.currentCode, suggestedCode: finding.suggestedCode,
      }]);
      setApplyResult(result);
      if (result.applied > 0) onApplied?.(result);
    } catch (err) {
      setApplyResult({
        success: false, applied: 0, skipped: 0, errored: 1,
        results: [{ id: finding.id, file: finding.file, status: "error", reason: (err as Error).message }],
      });
    } finally {
      setApplying(false);
    }
  };

  const sc = review.scorecard;
  const grade = (sc?.grade ?? "C") as keyof typeof GRADE_STYLES;
  const overallDelta = originalScorecard && sc ? sc.overall - originalScorecard.overall : 0;
  const gradeImproved = Boolean(originalScorecard && sc && originalScorecard.grade !== sc.grade);

  return (
    <div className="rounded-2xl border-l-4 border-l-indigo-500 border border-border bg-card overflow-hidden">
      {/* Header / scorecard */}
      <div className="p-5 md:p-6 space-y-5 bg-gradient-to-br from-indigo-50/60 via-white to-transparent dark:from-indigo-950/20 dark:via-slate-900/40">
        <button
          type="button"
          onClick={() => setCardOpen((o) => !o)}
          aria-expanded={cardOpen}
          className="w-full flex items-start gap-4 text-left group"
        >
          <div className="w-12 h-12 rounded-xl bg-indigo-100 dark:bg-indigo-900/40 ring-1 ring-indigo-200 dark:ring-indigo-800/50 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-6 h-6 text-indigo-600 dark:text-indigo-400" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-lg font-semibold">Framework Health</h3>
              <Badge variant="outline" className="border-indigo-300 text-indigo-700 dark:border-indigo-700 dark:text-indigo-300 text-[10px]">
                Review of your existing repo
              </Badge>
              {!cardOpen && (
                <>
                  {(counts.critical ?? 0) > 0 && (
                    <Badge variant="outline" className="text-[10px] border-rose-300 text-rose-700 dark:border-rose-700 dark:text-rose-300">
                      {counts.critical} critical
                    </Badge>
                  )}
                  {(counts.warning ?? 0) > 0 && (
                    <Badge variant="outline" className="text-[10px] border-amber-300 text-amber-700 dark:border-amber-700 dark:text-amber-300">
                      {counts.warning} warnings
                    </Badge>
                  )}
                  {(counts.info ?? 0) > 0 && (
                    <Badge variant="outline" className="text-[10px] border-sky-300 text-sky-700 dark:border-sky-700 dark:text-sky-300">
                      {counts.info} info
                    </Badge>
                  )}
                </>
              )}
            </div>
            <p className="text-sm text-muted-foreground mt-1">{review.summary}</p>
          </div>
          <div className="flex flex-col items-center shrink-0">
            <div className={cn("w-16 h-16 rounded-full flex items-center justify-center text-2xl font-bold", GRADE_STYLES[grade] ?? GRADE_STYLES.C)}>
              {grade}
            </div>
            {gradeImproved && originalScorecard && (
              <div className="mt-1 text-[10px] font-medium text-emerald-700 dark:text-emerald-300 flex items-center gap-0.5">
                <TrendingUp className="w-3 h-3" /> {originalScorecard.grade} → {grade}
              </div>
            )}
          </div>
          <div className="shrink-0 mt-1 text-muted-foreground group-hover:text-foreground transition-colors">
            {cardOpen ? <ChevronUp className="w-5 h-5" /> : <ChevronDown className="w-5 h-5" />}
          </div>
        </button>

        {cardOpen && overallDelta > 0 && originalScorecard && (
          <div className="rounded-lg border border-emerald-200 dark:border-emerald-900/50 bg-emerald-50/60 dark:bg-emerald-950/30 px-3 py-2 flex items-center gap-2 text-xs">
            <TrendingUp className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <span className="font-semibold text-emerald-800 dark:text-emerald-200">
              Score improved {originalScorecard.overall} → {sc!.overall} (+{overallDelta})
            </span>
            <span className="text-emerald-700/70 dark:text-emerald-300/70">after applying fixes</span>
          </div>
        )}

        {/* Scorecard bars */}
        {cardOpen && sc && (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {[
              { label: "Standardization", value: sc.standardization },
              { label: "Best practices",  value: sc.bestPractices },
              { label: "Dead code",       value: sc.deadCode },
              { label: "Duplication",     value: sc.duplication },
            ].map((axis) => (
              <div key={axis.label} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-muted-foreground">{axis.label}</span>
                  <span className="font-semibold tabular-nums">{axis.value}</span>
                </div>
                <div className="h-1.5 rounded-full bg-muted overflow-hidden">
                  <div
                    className={cn(
                      "h-full rounded-full",
                      axis.value >= 80 ? "bg-emerald-500" :
                      axis.value >= 60 ? "bg-blue-500" :
                      axis.value >= 40 ? "bg-amber-500" : "bg-rose-500",
                    )}
                    style={{ width: `${Math.max(0, Math.min(100, axis.value))}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Severity tiles */}
        {cardOpen && (
          <div className="grid grid-cols-3 gap-2">
            <SeverityTile label="Critical" value={counts.critical ?? 0} tone="critical" />
            <SeverityTile label="Warnings" value={counts.warning ?? 0} tone="warning" />
            <SeverityTile label="Info" value={counts.info ?? 0} tone="info" />
          </div>
        )}
      </div>

      {cardOpen && (
      <>
      {/* Filter chips + bulk action */}
      <div className="px-5 md:px-6 pt-4 pb-3 flex flex-wrap items-center gap-2 border-t border-border">
        <button
          onClick={() => setActiveCategory("all")}
          className={cn(
            "px-2.5 py-1 rounded-full text-xs font-medium transition",
            activeCategory === "all" ? "bg-indigo-600 text-white" : "bg-muted text-muted-foreground hover:bg-muted/80",
          )}
        >
          All ({findings.length})
        </button>
        {(Object.keys(CATEGORY_LABEL) as FindingCategory[]).map((cat) => (
          <button
            key={cat}
            onClick={() => setActiveCategory(cat)}
            disabled={!categoryCounts[cat]}
            className={cn(
              "px-2.5 py-1 rounded-full text-xs font-medium transition disabled:opacity-40 disabled:cursor-not-allowed",
              activeCategory === cat ? "bg-indigo-600 text-white" : "bg-muted text-muted-foreground hover:bg-muted/80",
            )}
          >
            {CATEGORY_LABEL[cat]} ({categoryCounts[cat] ?? 0})
          </button>
        ))}
        <div className="ml-auto flex items-center gap-2">
          <span className="text-[11px] text-muted-foreground">
            {selected.size} of {applicableFixes.length} auto-fixable selected
          </span>
          <Button
            size="sm"
            variant="outline"
            disabled={manualFindings.length === 0 && (review.crossFileInsights?.length ?? 0) === 0}
            onClick={() => handleCopy("__all_manual_prompt__", promptForAllManual())}
            title="Copy a ready-to-paste prompt for an external LLM (ChatGPT / Claude / Cursor) covering every finding we can't auto-apply"
            className="h-8"
          >
            {copied === "__all_manual_prompt__" ? <Check className="w-3.5 h-3.5 mr-1.5" /> : <Sparkles className="w-3.5 h-3.5 mr-1.5" />}
            Copy as prompt
          </Button>
          <Button
            size="sm"
            variant="default"
            disabled={!configId || applying || selected.size === 0}
            onClick={handleApplySelected}
            className="h-8 bg-indigo-600 hover:bg-indigo-700"
          >
            {applying ? <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" /> : <Wrench className="w-3.5 h-3.5 mr-1.5" />}
            Apply selected
          </Button>
        </div>
      </div>

      {/* Apply result toast */}
      {applyResult && (
        <div className="mx-5 md:mx-6 mb-3 rounded-lg border border-border bg-muted/30 px-3 py-2 text-xs">
          <span className="font-semibold">
            {applyResult.applied} applied
            {applyResult.skipped > 0 && `, ${applyResult.skipped} skipped`}
            {applyResult.errored > 0 && `, ${applyResult.errored} failed`}
          </span>
          {applyResult.skipped > 0 && (
            <span className="text-muted-foreground ml-2">
              · Skipped fixes typically mean the file changed since the review was generated.
            </span>
          )}
        </div>
      )}

      {/* Findings — grouped by file */}
      <div className="px-5 md:px-6 pb-5 space-y-3">
        {groupedByFile.length === 0 ? (
          <div className="text-sm text-muted-foreground italic py-6 text-center">
            No findings in this category.
          </div>
        ) : (
          groupedByFile.map(([file, fs]) => (
            <div key={file} className="rounded-xl border border-border bg-card">
              <div className="px-3 py-2 border-b border-border bg-muted/30 flex items-center justify-between">
                <div className="font-mono text-xs truncate">{file}</div>
                <Badge variant="outline" className="text-[10px]">{fs.length}</Badge>
              </div>
              <ul className="divide-y divide-border">
                {fs.map((f) => {
                  const sev = SEVERITY_STYLES[f.severity];
                  const SeverityIcon = sev.icon;
                  const isExpanded = expanded.has(f.id);
                  const hasFix = Boolean(f.currentCode && f.suggestedCode);
                  return (
                    <li key={f.id} className="px-3 py-2.5">
                      <div className="flex items-start gap-2">
                        {hasFix && (
                          <input
                            type="checkbox"
                            className="mt-1 accent-indigo-600"
                            checked={selected.has(f.id)}
                            onChange={() => toggleSelect(f.id)}
                            aria-label={`Select fix ${f.id}`}
                          />
                        )}
                        <SeverityIcon className={cn("w-4 h-4 mt-0.5 shrink-0", sev.text)} />
                        <div className="min-w-0 flex-1">
                          <button
                            onClick={() => toggleExpand(f.id)}
                            className="flex items-center gap-2 text-left w-full hover:opacity-80"
                          >
                            <span className="text-sm font-medium truncate">{f.title}</span>
                            <Badge variant="secondary" className="text-[10px] shrink-0">
                              {CATEGORY_LABEL[f.category]}
                            </Badge>
                            <Badge variant="outline" className="text-[10px] shrink-0">
                              {f.effort}
                            </Badge>
                            {typeof f.confidence === "number" && (
                              <Badge variant="outline" className={cn("text-[10px] shrink-0", f.confidence >= 80 ? "border-emerald-300 text-emerald-700" : "border-amber-300 text-amber-700")}>
                                {f.confidence}%
                              </Badge>
                            )}
                            {isExpanded ? <ChevronUp className="w-3.5 h-3.5 ml-auto" /> : <ChevronDown className="w-3.5 h-3.5 ml-auto" />}
                          </button>
                          {/* For manual-fix findings, surface the recommended fix
                              inline (collapsed view) so the user immediately sees
                              what to do for this gap in the CURRENT framework. */}
                          {!isExpanded && !hasFix && f.suggestion && (
                            <div className="mt-1.5 rounded-md border border-amber-200/60 dark:border-amber-900/40 bg-amber-50/40 dark:bg-amber-950/20 px-2.5 py-1.5">
                              <div className="flex items-center gap-1.5 mb-0.5">
                                <Wrench className="w-3 h-3 text-amber-700 dark:text-amber-300" />
                                <span className="text-[10px] font-semibold uppercase tracking-wider text-amber-700 dark:text-amber-300">
                                  Recommended fix
                                </span>
                              </div>
                              <p className="text-xs text-foreground/90 whitespace-pre-wrap">{f.suggestion}</p>
                            </div>
                          )}
                          {isExpanded && (
                            <div className="mt-2 space-y-2">
                              <p className="text-xs text-muted-foreground">{f.rationale}</p>
                              <p className="text-xs"><span className="font-semibold">Suggestion: </span>{f.suggestion}</p>
                              {!hasFix && (
                                <div className="flex items-center gap-2 pt-0.5">
                                  <Badge variant="outline" className="text-[10px] border-amber-300 text-amber-700 dark:border-amber-700 dark:text-amber-300">
                                    Manual fix
                                  </Badge>
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() => handleCopy(`prompt:${f.id}`, promptForFinding(f))}
                                    className="h-6 px-2 text-[10px]"
                                    title="Copy a ready-to-paste prompt for ChatGPT / Claude / Cursor"
                                  >
                                    {copied === `prompt:${f.id}` ? <Check className="w-3 h-3 mr-1" /> : <Sparkles className="w-3 h-3 mr-1" />}
                                    Copy as prompt
                                  </Button>
                                </div>
                              )}
                              {hasFix && (
                                <div className="space-y-1.5">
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
                                          onClick={() => handleCopy(f.id, f.suggestedCode!)}
                                          className="hover:text-emerald-900 dark:hover:text-emerald-100"
                                          title="Copy"
                                        >
                                          {copied === f.id ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                                        </button>
                                        {configId && (
                                          <Button
                                            size="sm"
                                            variant="ghost"
                                            disabled={applying}
                                            onClick={() => handleApplyOne(f)}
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
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))
        )}
      </div>

      {/* Cross-file insights */}
      {review.crossFileInsights && review.crossFileInsights.length > 0 && (
        <div className="px-5 md:px-6 pb-5 space-y-2">
          <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
            <Info className="w-3.5 h-3.5" /> Cross-file insights
          </h4>
          <ul className="space-y-2">
            {review.crossFileInsights.map((insight, i) => {
              const insightKey = `insight:${i}`;
              return (
                <li key={i} className="rounded-lg border border-amber-200/60 dark:border-amber-900/40 bg-amber-50/40 dark:bg-amber-950/20 p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="text-sm font-medium">{insight.title}</div>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => handleCopy(insightKey, promptForInsight(insight))}
                      className="h-6 px-2 text-[10px] shrink-0"
                      title="Copy a ready-to-paste prompt for ChatGPT / Claude / Cursor"
                    >
                      {copied === insightKey ? <Check className="w-3 h-3 mr-1" /> : <Sparkles className="w-3 h-3 mr-1" />}
                      Copy as prompt
                    </Button>
                  </div>
                  <div className="mt-1 flex flex-wrap gap-1">
                    {insight.files.map((f, j) => (
                      <span key={j} className="px-1.5 py-0.5 rounded-md bg-amber-100 dark:bg-amber-900/40 text-[10px] font-mono">
                        {f}
                      </span>
                    ))}
                  </div>
                  <p className="mt-1.5 text-xs text-muted-foreground">{insight.suggestion}</p>
                </li>
              );
            })}
          </ul>
        </div>
      )}
      </>
      )}
    </div>
  );
}

function SeverityTile({ label, value, tone }: { label: string; value: number; tone: "critical" | "warning" | "info" }) {
  const styles = {
    critical: "bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-900/50 text-rose-700 dark:text-rose-300",
    warning:  "bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-900/50 text-amber-700 dark:text-amber-300",
    info:     "bg-sky-50 dark:bg-sky-950/30 border-sky-200 dark:border-sky-900/50 text-sky-700 dark:text-sky-300",
  } as const;
  return (
    <div className={cn("rounded-lg border px-3 py-2", styles[tone])}>
      <div className="text-[10px] uppercase tracking-wider opacity-80">{label}</div>
      <div className="text-xl font-bold tabular-nums">{value}</div>
    </div>
  );
}
