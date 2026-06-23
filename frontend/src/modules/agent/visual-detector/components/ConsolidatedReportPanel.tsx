"use client";

import { useEffect, useState } from "react";
import {
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Eye,
  Code2,
  Accessibility,
  Layers,
  Palette,
  FileText,
  Sparkles,
  ArrowRight,
  TrendingUp,
  Gauge,
  Clock,
  Monitor,
  Smartphone,
  Cloud,
  Loader2,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { agentProxy, agentProxyUrl } from "@/lib/agentClient";
import type { AIAnalysis, RunSummary } from "../types";

// Backend proxy URL for binary assets the browser loads directly (`<img>`).
// Data calls go through `agentProxy`; the frontend never hits the agent (:8013).
function agentUrl(path: string): string {
  return agentProxyUrl("visual-detector", `api${path}`);
}

// ── Comparison shape (matches VisualEyesPanel's fetch) ───────────────────────

interface ComparisonSnapshot {
  matchLevel: string;
  result: {
    matchPercentage: number;
    changedPixels: number;
    totalPixels: number;
    status: "pass" | "warn" | "fail";
  };
}

// ── Props ────────────────────────────────────────────────────────────────────

export type ConsolidatedNavTarget =
  | "analysis"
  | "neural"
  | "report"
  | { tab: "analysis"; subTab: string };

export interface ConsolidatedReportPanelProps {
  runId: string;
  summary?: RunSummary | null;
  analysis?: AIAnalysis | null;
  label?: string;
  targetUrl?: string;
  deviceProfile?: "desktop" | "mobile";
  mobileMode?: string;
  cloudDeviceId?: string;
  createdAt?: string;
  onNavigate: (target: ConsolidatedNavTarget) => void;
}

function severityRank(s: string | undefined): number {
  const map: Record<string, number> = { critical: 0, high: 1, medium: 2, low: 3 };
  return map[(s ?? "").toLowerCase()] ?? 4;
}

function priorityRank(p: string | undefined): number {
  const map: Record<string, number> = { high: 0, medium: 1, low: 2 };
  return map[(p ?? "").toLowerCase()] ?? 3;
}

function scoreClass(score: number): string {
  if (score >= 80) return "text-green-600";
  if (score >= 60) return "text-yellow-600";
  return "text-red-600";
}

function formatDuration(ms: number | undefined): string {
  if (!ms) return "—";
  if (ms < 1000) return `${ms}ms`;
  if (ms < 60000) return `${(ms / 1000).toFixed(1)}s`;
  return `${Math.floor(ms / 60000)}m ${Math.round((ms % 60000) / 1000)}s`;
}

function formatTimestamp(iso: string | undefined): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString();
  } catch {
    return iso;
  }
}

function hostnameOf(url: string | undefined): string {
  if (!url) return "—";
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

function SeverityDot({ severity }: { severity: string | undefined }) {
  const s = (severity ?? "").toLowerCase();
  const color =
    s === "critical" || s === "high"
      ? "bg-red-500"
      : s === "medium"
        ? "bg-yellow-500"
        : "bg-green-500";
  return <div className={cn("w-2 h-2 rounded-full shrink-0", color)} />;
}

// ── Main Component ───────────────────────────────────────────────────────────

export function ConsolidatedReportPanel({
  runId,
  summary,
  analysis,
  label,
  targetUrl,
  deviceProfile,
  mobileMode,
  cloudDeviceId,
  createdAt,
  onNavigate,
}: ConsolidatedReportPanelProps) {
  const [comparison, setComparison] = useState<ComparisonSnapshot | null>(null);
  const [layoutCompare, setLayoutCompare] = useState<ComparisonSnapshot | null>(null);
  const [contentCompare, setContentCompare] = useState<ComparisonSnapshot | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    async function loadAll() {
      setLoading(true);
      const fetchLevel = async (level: "strict" | "layout" | "content") => {
        try {
          return await agentProxy<ComparisonSnapshot>(
            "visual-detector",
            `api/comparison/${runId}`,
            { method: "POST", body: { matchLevel: level, ignoreRegions: null } },
          );
        } catch {
          return null;
        }
      };
      const [strict, layout, content] = await Promise.all([
        fetchLevel("strict"),
        fetchLevel("layout"),
        fetchLevel("content"),
      ]);
      if (cancelled) return;
      setComparison(strict);
      setLayoutCompare(layout);
      setContentCompare(content);
      setLoading(false);
    }
    loadAll();
    return () => {
      cancelled = true;
    };
  }, [runId]);

  const fidelity =
    typeof analysis?.narration?.overallFidelity === "number"
      ? analysis.narration.overallFidelity
      : null;
  const complianceScore =
    typeof analysis?.compliance?.overallScore === "number"
      ? analysis.compliance.overallScore
      : null;
  const a11yScore =
    typeof analysis?.accessibility?.overallScore === "number"
      ? analysis.accessibility.overallScore
      : null;
  const pixelMatch = comparison?.result?.matchPercentage ?? null;

  const deviations = (analysis?.narration?.deviations ?? [])
    .slice()
    .sort((a, b) => severityRank(a.severity) - severityRank(b.severity))
    .slice(0, 5);
  const a11yIssues = (analysis?.accessibility?.issues ?? [])
    .slice()
    .sort((a, b) => severityRank(a.severity) - severityRank(b.severity))
    .slice(0, 5);
  const cssFixes = (analysis?.cssFixes?.fixes ?? [])
    .slice()
    .sort((a, b) => priorityRank(a.priority) - priorityRank(b.priority))
    .slice(0, 5);

  const recommendations = (analysis?.compliance?.recommendations ?? []).slice(0, 5);

  const expUrl = agentUrl(`/comparison/${runId}/image/expected`);
  const actUrl = agentUrl(`/comparison/${runId}/image/actual`);

  const DeviceIcon =
    deviceProfile === "mobile"
      ? mobileMode === "cloud-device"
        ? Cloud
        : Smartphone
      : Monitor;
  const deviceLabel =
    deviceProfile === "mobile"
      ? mobileMode === "cloud-device" && cloudDeviceId
        ? cloudDeviceId
            .replace(/-/g, " ")
            .replace(/\b\w/g, (c) => c.toUpperCase())
        : "Mobile (responsive)"
      : "Desktop";

  const playwrightFailed =
    (summary?.failed ?? 0) > 0 || summary?.result === "FAILED" || summary?.result === "ERROR";

  return (
    <div className="space-y-4">
      {/* ── Automation Test Execution Report Overview ───────────────────── */}
      <div className="rounded-xl border overflow-hidden">
        <div className="bg-gradient-to-r from-slate-700 via-slate-800 to-slate-900 px-5 py-3.5">
          <div className="flex items-start justify-between gap-4 flex-wrap">
            <div className="flex items-center gap-3">
              <FileText className="w-5 h-5 text-white" />
              <div>
                <p className="text-[11px] uppercase tracking-wide text-white/70 font-semibold">
                  Automation Test Execution
                </p>
                <p className="text-lg font-bold text-white leading-tight">
                  Report Overview
                </p>
              </div>
            </div>
            <div className="flex flex-col gap-0.5 text-right">
              <span className="text-xs text-white/90 font-medium">
                {label || "Untitled run"}
              </span>
              <span className="text-[11px] text-white/60">
                Run <span className="font-mono">{runId.slice(0, 8)}</span> ·{" "}
                {formatTimestamp(createdAt)}
              </span>
            </div>
          </div>
        </div>

        {/* 4 big stat tiles */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-px bg-border">
          <BigStatTile
            icon={FileText}
            label="Total Tests"
            value={String(summary?.totalTests ?? 0)}
            tone="neutral"
          />
          <BigStatTile
            icon={CheckCircle2}
            label="Passed"
            value={String(summary?.passed ?? 0)}
            tone="pass"
          />
          <BigStatTile
            icon={XCircle}
            label="Failed"
            value={String(summary?.failed ?? 0)}
            tone={(summary?.failed ?? 0) > 0 ? "fail" : "neutral"}
          />
          <BigStatTile
            icon={Clock}
            label="Duration"
            value={formatDuration(summary?.durationMs)}
            tone="neutral"
          />
        </div>

        {/* Meta strip: device + target + open report link */}
        <div className="px-4 py-2.5 border-t bg-muted/30 flex items-center gap-4 text-xs flex-wrap">
          <div className="flex items-center gap-1.5">
            <DeviceIcon className="w-3.5 h-3.5 text-muted-foreground" />
            <span className="font-medium">{deviceLabel}</span>
          </div>
          {targetUrl && (
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-muted-foreground">Target:</span>
              <span className="font-mono truncate max-w-[320px]" title={targetUrl}>
                {hostnameOf(targetUrl)}
              </span>
            </div>
          )}
          <Badge
            variant="outline"
            className={cn(
              "text-[11px] font-semibold",
              playwrightFailed
                ? "border-red-500 text-red-600"
                : "border-green-500 text-green-600",
            )}
          >
            {summary?.result ?? "—"}
          </Badge>
          <div className="ml-auto">
            <NavLink onClick={() => onNavigate("report")}>
              Open full Playwright report
            </NavLink>
          </div>
        </div>
      </div>

      {/* ── AI Analysis Scores ──────────────────────────────────────────── */}
      <div className="rounded-xl border overflow-hidden">
        <div className="px-5 py-2.5 border-b bg-muted/30 flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-muted-foreground" />
          <p className="text-[11px] uppercase tracking-wide text-muted-foreground font-semibold">
            AI Analysis Scores
          </p>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-px bg-border">
          <KpiCard
            icon={Eye}
            label="Visual Fidelity"
            value={fidelity != null ? `${fidelity}` : "—"}
            unit="/100"
            tone={fidelity != null ? toneOf(fidelity) : "neutral"}
          />
          <KpiCard
            icon={Gauge}
            label="Pixel Match"
            value={pixelMatch != null ? `${pixelMatch}` : loading ? "…" : "—"}
            unit="%"
            tone={pixelMatch != null ? toneOf(pixelMatch) : "neutral"}
          />
          <KpiCard
            icon={Sparkles}
            label="Compliance"
            value={complianceScore != null ? `${complianceScore}` : "—"}
            unit={analysis?.compliance?.grade ? ` · ${analysis.compliance.grade}` : "/100"}
            tone={complianceScore != null ? toneOf(complianceScore) : "neutral"}
          />
          <KpiCard
            icon={Accessibility}
            label="Accessibility"
            value={a11yScore != null ? `${a11yScore}` : "—"}
            unit={analysis?.accessibility?.level ? ` · ${analysis.accessibility.level}` : "/100"}
            tone={a11yScore != null ? toneOf(a11yScore) : "neutral"}
          />
        </div>

        <div className="px-4 py-3 border-t bg-card grid grid-cols-2 md:grid-cols-4 gap-3">
          <HeadlineStat
            label="Deviations"
            count={analysis?.narration?.deviationCount ?? deviations.length}
            highlight={
              (analysis?.narration?.deviations ?? []).filter(
                (d) => d.severity === "high",
              ).length
            }
            highlightLabel="high"
          />
          <HeadlineStat
            label="CSS Fixes"
            count={(analysis?.cssFixes?.fixes ?? []).length}
            highlight={
              (analysis?.cssFixes?.fixes ?? []).filter(
                (f) => (f.priority ?? "").toLowerCase() === "high",
              ).length
            }
            highlightLabel="high"
          />
          <HeadlineStat
            label="A11y Issues"
            count={(analysis?.accessibility?.issues ?? []).length}
            highlight={
              (analysis?.accessibility?.issues ?? []).filter(
                (i) => i.severity === "critical" || i.severity === "high",
              ).length
            }
            highlightLabel="critical"
          />
          <HeadlineStat
            label="Token Drift"
            count={
              (analysis?.designTokens?.summary?.totalTokens ?? 0) -
              (analysis?.designTokens?.summary?.matchedTokens ?? 0)
            }
            highlight={undefined}
            highlightLabel={
              analysis?.designTokens?.summary?.driftSeverity
                ? `severity: ${analysis.designTokens.summary.driftSeverity}`
                : undefined
            }
          />
        </div>
      </div>

      {/* ── Visual Snapshot ────────────────────────────────────────────── */}
      <SectionCard
        title="Visual Snapshot"
        icon={Eye}
        action={
          <NavLink onClick={() => onNavigate("neural")}>
            View full comparison
          </NavLink>
        }
      >
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <Thumbnail src={expUrl} label="Expected (Figma)" tone="blue" />
          <Thumbnail src={actUrl} label="Actual (Live)" tone="orange" />
          <div className="rounded-lg border bg-muted/30 p-3 flex flex-col justify-center gap-2">
            <p className="text-[11px] uppercase tracking-wide text-muted-foreground font-semibold">
              Match scores
            </p>
            <MatchScoreRow
              label="Strict"
              comparison={comparison}
              loading={loading}
            />
            <MatchScoreRow
              label="Layout"
              comparison={layoutCompare}
              loading={loading}
            />
            <MatchScoreRow
              label="Content"
              comparison={contentCompare}
              loading={loading}
            />
            {comparison && (
              <p className="text-[11px] text-muted-foreground pt-1 border-t">
                {comparison.result.changedPixels.toLocaleString()} /{" "}
                {comparison.result.totalPixels.toLocaleString()} px changed
              </p>
            )}
          </div>
        </div>
      </SectionCard>

      {/* ── Top Issues ─────────────────────────────────────────────────── */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <SectionCard
          title="Top Deviations"
          icon={AlertTriangle}
          action={
            (analysis?.narration?.deviations ?? []).length > 5 ? (
              <NavLink
                onClick={() => onNavigate({ tab: "analysis", subTab: "narration" })}
              >
                +{(analysis?.narration?.deviations ?? []).length - 5} more
              </NavLink>
            ) : (
              <NavLink
                onClick={() => onNavigate({ tab: "analysis", subTab: "narration" })}
              >
                Details
              </NavLink>
            )
          }
        >
          {deviations.length === 0 ? (
            <EmptyState label="No design deviations detected" />
          ) : (
            <ul className="space-y-2">
              {deviations.map((d, i) => (
                <li
                  key={i}
                  className="flex items-start gap-2 text-xs border-b last:border-0 pb-2 last:pb-0"
                >
                  <SeverityDot severity={d.severity} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-semibold truncate text-foreground">{d.element}</span>
                      <Badge variant="outline" className="text-[11px] font-semibold px-1.5 py-0.5">
                        {d.category}
                      </Badge>
                    </div>
                    <p className="text-foreground/70 line-clamp-2 mt-0.5">
                      {d.description}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </SectionCard>

        <SectionCard
          title="Top A11y Issues"
          icon={Accessibility}
          action={
            (analysis?.accessibility?.issues ?? []).length > 5 ? (
              <NavLink
                onClick={() =>
                  onNavigate({ tab: "analysis", subTab: "accessibility" })
                }
              >
                +{(analysis?.accessibility?.issues ?? []).length - 5} more
              </NavLink>
            ) : (
              <NavLink
                onClick={() =>
                  onNavigate({ tab: "analysis", subTab: "accessibility" })
                }
              >
                Details
              </NavLink>
            )
          }
        >
          {a11yIssues.length === 0 ? (
            <EmptyState label="No accessibility issues found" />
          ) : (
            <ul className="space-y-2">
              {a11yIssues.map((issue, i) => (
                <li
                  key={i}
                  className="flex items-start gap-2 text-xs border-b last:border-0 pb-2 last:pb-0"
                >
                  <SeverityDot severity={issue.severity} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <Badge
                        variant="outline"
                        className="text-[11px] font-mono font-semibold px-1.5 py-0.5"
                      >
                        {issue.criterion}
                      </Badge>
                      <Badge
                        variant={
                          issue.severity === "critical" ? "destructive" : "secondary"
                        }
                        className="text-[11px] font-semibold px-1.5 py-0.5"
                      >
                        {issue.severity}
                      </Badge>
                    </div>
                    <p className="font-semibold mt-0.5 line-clamp-2 text-foreground">
                      {issue.description}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </SectionCard>

        <SectionCard
          title="Top CSS Fixes"
          icon={Code2}
          action={
            (analysis?.cssFixes?.fixes ?? []).length > 5 ? (
              <NavLink onClick={() => onNavigate({ tab: "analysis", subTab: "css" })}>
                +{(analysis?.cssFixes?.fixes ?? []).length - 5} more
              </NavLink>
            ) : (
              <NavLink onClick={() => onNavigate({ tab: "analysis", subTab: "css" })}>
                Details
              </NavLink>
            )
          }
        >
          {cssFixes.length === 0 ? (
            <EmptyState label="No CSS fixes suggested" />
          ) : (
            <ul className="space-y-2">
              {cssFixes.map((fix, i) => (
                <li
                  key={i}
                  className="flex items-start gap-2 text-xs border-b last:border-0 pb-2 last:pb-0"
                >
                  <SeverityDot severity={fix.priority} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-semibold truncate text-foreground">{fix.element}</span>
                      {fix.priority && (
                        <Badge
                          variant={
                            fix.priority === "high" ? "destructive" : "secondary"
                          }
                          className="text-[11px] font-semibold px-1.5 py-0.5"
                        >
                          {fix.priority}
                        </Badge>
                      )}
                    </div>
                    <p className="text-foreground/70 line-clamp-2 mt-0.5">
                      {fix.description || fix.explanation || fix.suggestedCss}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </SectionCard>
      </div>

      {/* ── Token Drift + Component Match (side by side) ───────────────── */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {analysis?.designTokens && (
          <SectionCard
            title="Design Token Drift"
            icon={Palette}
            action={
              <NavLink
                onClick={() => onNavigate({ tab: "analysis", subTab: "tokens" })}
              >
                Details
              </NavLink>
            }
          >
            <TokenDriftSummary tokens={analysis.designTokens} />
          </SectionCard>
        )}

        {analysis?.components && (
          <SectionCard
            title="Component Match"
            icon={Layers}
            action={
              <NavLink
                onClick={() => onNavigate({ tab: "analysis", subTab: "components" })}
              >
                Details
              </NavLink>
            }
          >
            <ComponentMatchSummary components={analysis.components} />
          </SectionCard>
        )}
      </div>

      {/* ── Action Items ───────────────────────────────────────────────── */}
      {recommendations.length > 0 && (
        <SectionCard title="Recommended Actions" icon={TrendingUp}>
          <ol className="space-y-2 text-xs">
            {recommendations.map((rec, i) => (
              <li key={i} className="flex items-start gap-2">
                <span className="w-5 h-5 rounded-full bg-primary/10 text-primary text-[11px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                  {i + 1}
                </span>
                <span className="leading-relaxed">
                  {typeof rec === "string" ? rec : rec.detail || rec.rule}
                </span>
              </li>
            ))}
          </ol>
        </SectionCard>
      )}
    </div>
  );
}

// ── Sub-components ───────────────────────────────────────────────────────────

function toneOf(score: number): "pass" | "warn" | "fail" {
  if (score >= 80) return "pass";
  if (score >= 60) return "warn";
  return "fail";
}

function KpiCard({
  icon: Icon,
  label,
  value,
  unit,
  tone,
}: {
  icon: typeof Eye;
  label: string;
  value: string;
  unit?: string;
  tone: "pass" | "warn" | "fail" | "neutral";
}) {
  const toneClass =
    tone === "pass"
      ? "text-green-600"
      : tone === "warn"
        ? "text-yellow-600"
        : tone === "fail"
          ? "text-red-600"
          : "text-muted-foreground";
  return (
    <div className="bg-card px-4 py-3 flex items-start gap-3">
      <Icon className={cn("w-4 h-4 mt-0.5", toneClass)} />
      <div className="min-w-0">
        <p className="text-[11px] uppercase tracking-wide text-muted-foreground font-semibold">
          {label}
        </p>
        <p className="text-xl font-bold leading-tight mt-0.5">
          <span className={toneClass}>{value}</span>
          {unit && (
            <span className="text-xs text-muted-foreground font-normal ml-0.5">
              {unit}
            </span>
          )}
        </p>
      </div>
    </div>
  );
}

function HeadlineStat({
  label,
  count,
  highlight,
  highlightLabel,
}: {
  label: string;
  count: number;
  highlight?: number;
  highlightLabel?: string;
}) {
  return (
    <div className="flex flex-col">
      <p className="text-[11px] uppercase tracking-wide text-muted-foreground font-semibold">
        {label}
      </p>
      <div className="flex items-baseline gap-1.5 mt-0.5">
        <span className="text-lg font-bold">{count}</span>
        {highlight != null && highlight > 0 && highlightLabel && (
          <span className="text-[11px] text-red-600 font-medium">
            {highlight} {highlightLabel}
          </span>
        )}
        {highlight == null && highlightLabel && (
          <span className="text-[11px] text-muted-foreground">{highlightLabel}</span>
        )}
      </div>
    </div>
  );
}

function SectionCard({
  title,
  icon: Icon,
  action,
  children,
}: {
  title: string;
  icon: typeof Eye;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-xl border bg-card overflow-hidden">
      <div className="flex items-center justify-between px-4 py-2.5 border-b bg-muted/30">
        <div className="flex items-center gap-2">
          <Icon className="w-4 h-4 text-foreground/70" />
          <h3 className="text-sm font-bold">{title}</h3>
        </div>
        {action}
      </div>
      <div className="p-4">{children}</div>
    </div>
  );
}

function NavLink({
  onClick,
  children,
}: {
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      className="flex items-center gap-1 text-sm font-semibold text-primary hover:text-primary/80 transition-colors"
    >
      {children}
      <ArrowRight className="w-3.5 h-3.5" />
    </button>
  );
}

function Thumbnail({
  src,
  label,
  tone,
}: {
  src: string;
  label: string;
  tone: "blue" | "orange";
}) {
  const badgeColor =
    tone === "blue" ? "bg-blue-600 text-white" : "bg-orange-600 text-white";
  return (
    <div className="relative rounded-lg border bg-muted/30 overflow-hidden">
      <div className="absolute top-2 left-2 z-10">
        <Badge className={cn("text-[11px] border-0", badgeColor)}>{label}</Badge>
      </div>
      <img
        src={src}
        alt={label}
        className="w-full h-32 object-cover object-top"
        draggable={false}
      />
    </div>
  );
}

function MatchScoreRow({
  label,
  comparison,
  loading,
}: {
  label: string;
  comparison: ComparisonSnapshot | null;
  loading: boolean;
}) {
  if (loading) {
    return (
      <div className="flex items-center justify-between text-xs">
        <span className="text-muted-foreground">{label}</span>
        <Loader2 className="w-3 h-3 animate-spin text-muted-foreground" />
      </div>
    );
  }
  if (!comparison) {
    return (
      <div className="flex items-center justify-between text-xs">
        <span className="text-muted-foreground">{label}</span>
        <span className="text-muted-foreground">—</span>
      </div>
    );
  }
  const pct = comparison.result.matchPercentage;
  const status = comparison.result.status;
  return (
    <div className="flex items-center justify-between text-xs">
      <span className="text-muted-foreground">{label}</span>
      <span className="flex items-center gap-1.5">
        {status === "pass" ? (
          <CheckCircle2 className="w-3 h-3 text-green-600" />
        ) : status === "warn" ? (
          <AlertTriangle className="w-3 h-3 text-yellow-600" />
        ) : (
          <XCircle className="w-3 h-3 text-red-600" />
        )}
        <span className={cn("font-bold tabular-nums", scoreClass(pct))}>
          {pct}%
        </span>
      </span>
    </div>
  );
}

function EmptyState({ label }: { label: string }) {
  return (
    <div className="flex items-center justify-center py-6 text-xs text-muted-foreground">
      <CheckCircle2 className="w-4 h-4 mr-2 text-green-500" />
      {label}
    </div>
  );
}

function TokenDriftSummary({
  tokens,
}: {
  tokens: NonNullable<AIAnalysis["designTokens"]>;
}) {
  const summary = tokens.summary;
  const coverage = summary?.tokenCoverage ?? 0;
  const drift = summary?.driftSeverity ?? "unknown";
  const categories: Array<{ key: keyof typeof tokens.tokens; label: string }> = [
    { key: "colors", label: "Colors" },
    { key: "typography", label: "Type" },
    { key: "spacing", label: "Spacing" },
    { key: "borders", label: "Borders" },
    { key: "shadows", label: "Shadows" },
  ];

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-xs text-muted-foreground">Token coverage</p>
          <p className={cn("text-2xl font-bold tabular-nums", scoreClass(coverage))}>
            {coverage}%
          </p>
        </div>
        <div className="text-right">
          <p className="text-xs text-muted-foreground">Drift</p>
          <Badge
            variant={drift === "none" ? "default" : "destructive"}
            className="mt-0.5"
          >
            {drift}
          </Badge>
        </div>
      </div>
      <div className="h-2 bg-muted rounded-full overflow-hidden">
        <div
          className={cn(
            "h-full rounded-full transition-all",
            coverage >= 80
              ? "bg-green-500"
              : coverage >= 60
                ? "bg-yellow-500"
                : "bg-red-500",
          )}
          style={{ width: `${coverage}%` }}
        />
      </div>
      <div className="flex flex-wrap gap-1.5">
        {categories.map(({ key, label }) => {
          const items = Array.isArray(tokens.tokens?.[key]) ? tokens.tokens[key] : [];
          if (items.length === 0) return null;
          const matched = items.filter(
            (t) => t.match === true || t.status === "match",
          ).length;
          return (
            <Badge
              key={key}
              variant="outline"
              className="text-[11px] font-mono"
              title={`${matched}/${items.length} matched`}
            >
              {label} {matched}/{items.length}
            </Badge>
          );
        })}
      </div>
    </div>
  );
}

function ComponentMatchSummary({
  components,
}: {
  components: NonNullable<AIAnalysis["components"]>;
}) {
  const score = components.overallComponentScore ?? 0;
  const total = components.totalComponents ?? 0;
  const matched = components.matchedCount ?? 0;
  const partial = components.partialCount ?? 0;
  const missing = components.missingCount ?? 0;
  const extra = components.extraCount ?? Math.max(0, total - matched - partial - missing);

  const chips: Array<{ label: string; count: number; tone: string }> = [
    { label: "Matched", count: matched, tone: "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400" },
    { label: "Partial", count: partial, tone: "bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400" },
    { label: "Missing", count: missing, tone: "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400" },
    { label: "Extra", count: extra, tone: "bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400" },
  ];

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-xs text-muted-foreground">Component score</p>
          <p className={cn("text-2xl font-bold tabular-nums", scoreClass(score))}>
            {score}
          </p>
        </div>
        <div className="text-right">
          <p className="text-xs text-muted-foreground">Total tracked</p>
          <p className="text-2xl font-bold tabular-nums">{total}</p>
        </div>
      </div>
      <div className="grid grid-cols-4 gap-2">
        {chips.map((c) => (
          <div
            key={c.label}
            className={cn("rounded-md px-2 py-1.5 text-center", c.tone)}
          >
            <p className="text-base font-bold leading-none">{c.count}</p>
            <p className="text-[11px] mt-0.5">{c.label}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

function BigStatTile({
  icon: Icon,
  label,
  value,
  tone,
}: {
  icon: typeof Eye;
  label: string;
  value: string;
  tone: "pass" | "fail" | "neutral";
}) {
  const valueTone =
    tone === "pass"
      ? "text-green-600"
      : tone === "fail"
        ? "text-red-600"
        : "text-foreground";
  const iconBg =
    tone === "pass"
      ? "bg-green-50 text-green-600 dark:bg-green-900/20 dark:text-green-400"
      : tone === "fail"
        ? "bg-red-50 text-red-600 dark:bg-red-900/20 dark:text-red-400"
        : "bg-muted text-muted-foreground";
  return (
    <div className="bg-card px-5 py-4 flex items-center gap-3">
      <div className={cn("w-10 h-10 rounded-lg flex items-center justify-center shrink-0", iconBg)}>
        <Icon className="w-5 h-5" />
      </div>
      <div className="min-w-0">
        <p className="text-[11px] uppercase tracking-wide text-muted-foreground font-semibold">
          {label}
        </p>
        <p className={cn("text-2xl font-bold leading-tight mt-0.5 tabular-nums", valueTone)}>
          {value}
        </p>
      </div>
    </div>
  );
}
