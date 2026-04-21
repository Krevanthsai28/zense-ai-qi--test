"use client";

import { useState } from "react";
import { ChevronDown, ChevronUp, TrendingUp, AlertCircle, ClipboardCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { DeepSpecResult, GateResult, GateResults, QualityStatus, DomainRouting } from "../types";

interface QualityGateDashboardProps {
  result: DeepSpecResult;
}

const GATE_LABELS: Record<string, string> = {
  gate_1_6cs: "6Cs Quality",
  gate_2_regulatory: "Regulatory",
  gate_3_moscow: "MoSCoW",
  gate_4_okr: "OKR Alignment",
  gate_5_feasibility: "Feasibility",
  gate_6_security: "Security",
  gate_7_duplicate: "Duplicates",
  gate_8_test_readiness: "Test Readiness",
  gate_9_risk: "Risk",
};

const STATUS_BADGE: Record<QualityStatus, { label: string; className: string }> = {
  green: { label: "Green", className: "bg-green-100 text-green-700" },
  amber: { label: "Amber", className: "bg-amber-100 text-amber-700" },
  red:   { label: "Red",   className: "bg-red-100 text-red-600" },
};

function scoreBadge(score: number, pass: boolean) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold",
        pass ? "bg-green-100 text-green-700" : "bg-red-100 text-red-600",
      )}
    >
      {score}
      <span className="font-normal opacity-70">/100</span>
    </span>
  );
}

function DeltaBadge({ delta }: { delta: number }) {
  // Clamp to non-negative: refinement should never show regression
  const displayDelta = Math.max(0, delta);
  if (displayDelta === 0) return <span className="text-xs text-muted-foreground">—</span>;
  return (
    <span className="text-xs font-semibold text-green-600">
      +{displayDelta.toFixed(1)}
    </span>
  );
}

function GateDetailPanel({ gateId, gate, reasoning }: { gateId: string; gate: GateResult; reasoning?: string }) {
  return (
    <div className="px-4 pb-3 pt-2 border-t border-border bg-muted/30 space-y-3">
      {/* Reasoning from structured API */}
      {reasoning && (
        <div className="rounded-lg bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800 p-3">
          <p className="text-xs font-semibold text-blue-700 dark:text-blue-300 mb-1">Gate Reasoning</p>
          <p className="text-xs text-blue-800 dark:text-blue-200 leading-relaxed">{reasoning}</p>
        </div>
      )}

      {/* Why gate failed — issues with suggestions */}
      {!gate.pass && (gate.issues?.length ?? 0) > 0 && (
        <div className="rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800 p-3">
          <p className="text-xs font-semibold text-red-700 dark:text-red-300 mb-1.5">Why This Gate Failed</p>
          <ul className="space-y-1">
            {gate.issues!.map((issue, i) => (
              <li key={i} className="text-xs text-red-800 dark:text-red-200 flex items-start gap-1.5">
                <span className="text-red-500 mt-0.5 shrink-0">✗</span>
                <span>{issue}</span>
              </li>
            ))}
          </ul>
          {(gate.suggestions?.length ?? 0) > 0 && (
            <div className="mt-2 pt-2 border-t border-red-200 dark:border-red-800">
              <p className="text-[10px] font-semibold text-red-600 dark:text-red-400 uppercase tracking-wide mb-1">Suggestions</p>
              {gate.suggestions!.map((sug, i) => (
                <p key={i} className="text-xs text-red-700 dark:text-red-300">→ {sug}</p>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Confidence indicator */}
      {gate.confidence != null && gate.confidence < 1.0 && (
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <span>Confidence:</span>
          <div className="w-16 h-1.5 bg-muted rounded-full overflow-hidden">
            <div
              className={cn(
                "h-full rounded-full",
                gate.confidence >= 0.8 ? "bg-green-500" : gate.confidence >= 0.5 ? "bg-yellow-500" : "bg-red-500"
              )}
              style={{ width: `${Math.round(gate.confidence * 100)}%` }}
            />
          </div>
          <span>{Math.round(gate.confidence * 100)}%</span>
        </div>
      )}

      {/* 6Cs dimensions */}
      {gate.dimensions && (
        <div>
          <p className="text-xs font-semibold text-muted-foreground mb-2 uppercase tracking-wide">
            6C Dimensions
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {Object.entries(gate.dimensions).map(([dim, score]) => (
              <div key={dim} className="flex items-center justify-between rounded bg-card border px-3 py-1.5">
                <span className="text-xs capitalize text-muted-foreground">{dim}</span>
                <span className={cn("text-xs font-semibold", score >= 80 ? "text-green-600" : score >= 60 ? "text-yellow-600" : "text-red-600")}>
                  {score}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Regulatory / generic checks */}
      {gate.checks && gate.checks.length > 0 && (
        <div>
          <p className="text-xs font-semibold text-muted-foreground mb-2 uppercase tracking-wide">
            Checks
            {gate.skipped_checks != null && gate.skipped_checks > 0 && (
              <span className="ml-2 font-normal text-slate-400">
                ({gate.skipped_checks} not applicable to content)
              </span>
            )}
          </p>
          <ul className="space-y-1">
            {gate.checks.map((c, i) => (
              <li key={i} className="flex items-center gap-2 text-xs">
                <span className={cn(
                  c.applicable === false ? "text-slate-400" :
                  c.status === "pass" ? "text-green-500" : "text-red-500"
                )}>
                  {c.applicable === false ? "○" : c.status === "pass" ? "✓" : "✗"}
                </span>
                <span className={c.applicable === false ? "text-slate-400 line-through" : ""}>
                  {c.check}
                </span>
                {c.evidence && c.applicable !== false && (
                  <span className="text-muted-foreground ml-1">({c.evidence})</span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Security categories */}
      {gate.categories && (
        <div>
          <p className="text-xs font-semibold text-muted-foreground mb-2 uppercase tracking-wide">
            Security Categories
          </p>
          <div className="space-y-2">
            {Object.entries(gate.categories).map(([cat, items]) =>
              items.length > 0 ? (
                <div key={cat}>
                  <p className="text-xs font-medium capitalize mb-1">
                    {cat.replace(/_/g, " ")}
                  </p>
                  {items.map((item, i) => (
                    <p key={i} className="text-xs text-muted-foreground ml-2">• {item}</p>
                  ))}
                </div>
              ) : null,
            )}
          </div>
        </div>
      )}

      {/* Duplicates */}
      {gate.duplicates && gate.duplicates.length > 0 && (
        <div>
          <p className="text-xs font-semibold text-muted-foreground mb-2 uppercase tracking-wide">
            Detected Duplicates
          </p>
          <ul className="space-y-1">
            {gate.duplicates.map((d, i) => (
              <li key={i} className="text-xs text-muted-foreground">
                <span className="font-mono">{d.story_id}</span> is duplicate of{" "}
                <span className="font-mono">{d.duplicate_of}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Per-story risk */}
      {gate.per_story && gate.per_story.length > 0 && (
        <div>
          <p className="text-xs font-semibold text-muted-foreground mb-2 uppercase tracking-wide">
            Per-Story Risk
          </p>
          <ul className="space-y-1">
            {gate.per_story.map((s, i) => (
              <li key={i} className="flex items-center gap-2 text-xs">
                <span className="font-mono">{s.story_id}</span>
                <Badge
                  variant={s.risk_level === "High" ? "destructive" : "secondary"}
                  className="text-[10px]"
                >
                  {s.risk_level}
                </Badge>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function GateRow({
  gateId,
  label,
  preGate,
  postGate,
  delta,
  isBlocking,
  gateStatus,
  reasoning,
  applicability,
}: {
  gateId: string;
  label: string;
  preGate?: GateResult;
  postGate?: GateResult;
  delta: number;
  isBlocking: boolean;
  gateStatus?: QualityStatus;
  reasoning?: string;
  applicability?: "required" | "optional" | "skip";
}) {
  const [expanded, setExpanded] = useState(false);
  const hasDetail = (postGate && (
    postGate.dimensions ||
    (postGate.checks?.length ?? 0) > 0 ||
    postGate.categories ||
    (postGate.duplicates?.length ?? 0) > 0 ||
    (postGate.per_story?.length ?? 0) > 0
  )) || !!reasoning;

  return (
    <>
      <tr
        className={cn(
          "border-b border-border transition-colors",
          isBlocking ? "bg-red-50" : "hover:bg-muted/30",
          hasDetail && "cursor-pointer",
        )}
        onClick={() => hasDetail && setExpanded((v) => !v)}
      >
        <td className="py-3 px-4">
          <div className="flex items-center gap-2">
            {hasDetail && (
              expanded
                ? <ChevronUp className="w-3 h-3 text-muted-foreground" />
                : <ChevronDown className="w-3 h-3 text-muted-foreground" />
            )}
            <span className="text-sm font-medium">{label}</span>
            {isBlocking && (
              <Badge variant="destructive" className="text-[10px]">Blocking</Badge>
            )}
            {applicability === "optional" && (
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400 font-medium">
                Optional
              </span>
            )}
          </div>
        </td>
        <td className="py-3 px-4 text-center">
          {preGate ? scoreBadge(preGate.score, preGate.pass) : <span className="text-muted-foreground text-xs">—</span>}
        </td>
        <td className="py-3 px-4 text-center">
          {postGate ? scoreBadge(postGate.score, postGate.pass) : <span className="text-muted-foreground text-xs">—</span>}
        </td>
        <td className="py-3 px-4 text-center">
          <DeltaBadge delta={delta} />
        </td>
        <td className="py-3 px-4 text-center">
          {gateStatus ? (
            <span className={cn("inline-flex px-2 py-0.5 rounded-full text-xs font-semibold", STATUS_BADGE[gateStatus].className)}>
              {STATUS_BADGE[gateStatus].label}
            </span>
          ) : postGate ? (
            <span className={cn("text-xs font-semibold", postGate.pass ? "text-green-600" : "text-red-600")}>
              {postGate.pass ? "Pass" : "Fail"}
            </span>
          ) : "—"}
        </td>
      </tr>
      {expanded && hasDetail && postGate && (
        <tr>
          <td colSpan={5} className="p-0">
            <GateDetailPanel gateId={gateId} gate={postGate} reasoning={reasoning} />
          </td>
        </tr>
      )}
    </>
  );
}

export function QualityGateDashboard({ result }: QualityGateDashboardProps) {
  const { pre_gate_results, post_gate_results, gate_comparison, gates, traceability } = result;

  const postGates = post_gate_results?.gate_results ?? {};
  const preGates = pre_gate_results?.gate_results ?? {};
  const blocking = new Set(post_gate_results?.blocking_gates ?? []);

  const gateIds = Object.keys(GATE_LABELS) as Array<keyof typeof GATE_LABELS>;

  const deltaMap = Object.fromEntries(
    (gate_comparison ?? []).map((g) => [g.gate_id, g.delta]),
  );

  // Build status & reasoning maps from the structured gates[] response
  const gateStatusMap = Object.fromEntries(
    (gates ?? []).map((g) => [g.name, g.status]),
  );
  const reasoningMap = Object.fromEntries(
    (gates ?? []).filter((g) => g.reasoning).map((g) => [g.name, g.reasoning]),
  );

  // Domain routing info
  const domainRouting: DomainRouting | undefined = traceability?.domain_routing;
  const gateApplicability = domainRouting?.gate_applicability ?? {};
  const skippedGates = new Set(domainRouting?.skipped_gates ?? []);

  // Filter out skipped gates from display
  const visibleGateIds = gateIds.filter((gid) => !skippedGates.has(gid));

  return (
    <div className="space-y-3">
      {/* Domain routing banner */}
      {domainRouting?.domain && (
        <div className="flex items-center gap-3 text-xs bg-blue-50 dark:bg-blue-950/20 border border-blue-200 dark:border-blue-800 rounded-lg px-4 py-2">
          <span className="font-semibold text-blue-700 dark:text-blue-300">Domain:</span>
          <span className="text-blue-800 dark:text-blue-200">{domainRouting.domain}</span>
          {skippedGates.size > 0 && (
            <span className="text-blue-600 dark:text-blue-400">
              ({skippedGates.size} gate{skippedGates.size > 1 ? "s" : ""} skipped for this domain)
            </span>
          )}
        </div>
      )}

      {/* Summary row */}
      {post_gate_results && (
        <div className="flex items-center gap-4 text-sm">
          <span className="font-medium">
            {post_gate_results.gates_passed}/{post_gate_results.gates_total} gates passed
          </span>
          {blocking.size > 0 && (
            <Badge variant="destructive">{blocking.size} blocking</Badge>
          )}
        </div>
      )}

      {/* Table */}
      <div className="rounded-xl border border-border overflow-hidden">
        <table className="w-full text-sm">
          <thead>
            <tr className="bg-muted/50 border-b border-border">
              <th className="py-2.5 px-4 text-left text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                Gate
              </th>
              <th className="py-2.5 px-4 text-center text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                Pre
              </th>
              <th className="py-2.5 px-4 text-center text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                Post
              </th>
              <th className="py-2.5 px-4 text-center text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                Delta
              </th>
              <th className="py-2.5 px-4 text-center text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                Status
              </th>
            </tr>
          </thead>
          <tbody>
            {visibleGateIds.map((gateId) => {
              const label = GATE_LABELS[gateId];
              return (
                <GateRow
                  key={gateId}
                  gateId={gateId}
                  label={label}
                  preGate={preGates[gateId as keyof typeof preGates]}
                  postGate={postGates[gateId as keyof typeof postGates]}
                  delta={deltaMap[gateId] ?? 0}
                  isBlocking={blocking.has(gateId)}
                  gateStatus={gateStatusMap[gateId] ?? gateStatusMap[label]}
                  reasoning={reasoningMap[gateId] ?? reasoningMap[label]}
                  applicability={gateApplicability[gateId]}
                />
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Traceability — improvements, remaining issues, golden checklist reasoning */}
      {traceability && (
        (traceability.improvements?.length ?? 0) > 0 ||
        (traceability.issues?.length ?? 0) > 0 ||
        (traceability.golden_checklist_reasoning?.length ?? 0) > 0
      ) && (
        <div className="space-y-3">
          <h4 className="text-sm font-semibold flex items-center gap-2">
            <ClipboardCheck className="w-4 h-4 text-muted-foreground" />
            Traceability
          </h4>

          {(traceability!.improvements?.length ?? 0) > 0 && (
            <div className="rounded-xl border border-green-200 bg-green-50 dark:bg-green-950/20 dark:border-green-800 p-4 space-y-2">
              <div className="flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-green-600 dark:text-green-400" />
                <p className="text-sm font-semibold text-green-800 dark:text-green-200">
                  Improvements ({traceability!.improvements.length})
                </p>
              </div>
              <ul className="space-y-1">
                {traceability!.improvements.map((item, i) => (
                  <li key={i} className="text-xs text-green-700 dark:text-green-300 flex gap-2">
                    <span className="text-green-500 mt-0.5">+</span>{item}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {(traceability!.issues?.length ?? 0) > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 dark:bg-amber-950/20 dark:border-amber-800 p-4 space-y-2">
              <div className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                <p className="text-sm font-semibold text-amber-800 dark:text-amber-200">
                  Remaining Issues ({traceability!.issues.length})
                </p>
              </div>
              <ul className="space-y-1">
                {traceability!.issues.map((item, i) => (
                  <li key={i} className="text-xs text-amber-700 dark:text-amber-300 flex gap-2">
                    <span className="text-amber-500 mt-0.5">•</span>
                    {typeof item === "string"
                      ? item
                      : `[${(item as { gate?: string; gate_id?: string }).gate ?? (item as { gate_id?: string }).gate_id ?? ""}] ${(item as { issue?: string; description?: string }).issue ?? (item as { description?: string }).description ?? JSON.stringify(item)}`}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {(traceability!.golden_checklist_reasoning?.length ?? 0) > 0 && (
            <div className="rounded-xl border border-purple-200 bg-purple-50 dark:bg-purple-950/20 dark:border-purple-800 p-4 space-y-2">
              <div className="flex items-center gap-2 justify-between">
                <div className="flex items-center gap-2">
                  <ClipboardCheck className="w-4 h-4 text-purple-600 dark:text-purple-400" />
                  <p className="text-sm font-semibold text-purple-800 dark:text-purple-200">Golden Checklist Reasoning</p>
                </div>
                {!!traceability!.golden_checklist_adjustment && traceability!.golden_checklist_adjustment !== 0 && (
                  <span className={cn(
                    "text-xs font-semibold px-2 py-0.5 rounded-full",
                    traceability!.golden_checklist_adjustment > 0 ? "bg-green-100 text-green-700" : "bg-red-100 text-red-600"
                  )}>
                    {traceability!.golden_checklist_adjustment > 0 ? "+" : ""}{traceability!.golden_checklist_adjustment.toFixed(1)} adjustment
                  </span>
                )}
              </div>
              <ul className="space-y-1">
                {traceability!.golden_checklist_reasoning.map((item, i) => (
                  <li key={i} className="text-xs text-purple-700 dark:text-purple-300 flex gap-2">
                    <span className="text-purple-500 mt-0.5">•</span>{item}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
