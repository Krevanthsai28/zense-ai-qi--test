"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Sparkles,
  PenLine,
  FileText,
  Loader2,
  CheckCircle2,
  XCircle,
  MinusCircle,
  AlertTriangle,
  Play,
  Eye,
  X,
  FileJson,
  FileCode,
  ScrollText,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { fetchWithRefresh } from "@/lib/agentClient";

interface ExecutionTotals {
  total?: number;
  passed?: number;
  failed?: number;
  skipped?: number;
  flaky?: number;
}

interface UpstreamExecutionData {
  configId?: string;
  executionId?: string;
  framework?: string;
  browser?: string;
  status?: string;
  totals?: ExecutionTotals;
  startedAt?: number;
  finishedAt?: number;
  durationMs?: number;
  reportUrl?: string;
  logUrl?: string;
  summaryUrl?: string;
}

interface PipelineInputPanelProps {
  upstream: UpstreamExecutionData;
  onAnalyse: (files: File[]) => void;
  onUseManualInput: () => void;
  disabled?: boolean;
}

async function fetchAsFile(url: string, fileName: string, mime: string): Promise<File> {
  // Artifacts are served by the backend agent proxy (auth-protected), so the
  // session cookie must be sent and a 401 should silently refresh + retry.
  const res = await fetchWithRefresh(url, { credentials: "include" });
  if (!res.ok) throw new Error(`Failed to fetch ${fileName} (${res.status})`);
  const blob = await res.blob();
  return new File([blob], fileName, { type: mime });
}

/**
 * Build a CSV File from the upstream execution's normalized summary.json.
 * This is the AUTHORITATIVE test list and avoids feeding the Defect
 * Intelligence parser a giant Cucumber/Playwright HTML report (most of
 * which is bundled JS the LLM hallucinates counts from). One row per
 * test with stable columns the table-column counter recognizes.
 */
async function buildSummaryCsv(summaryUrl: string, executionId: string): Promise<File> {
  const res = await fetchWithRefresh(summaryUrl, { credentials: "include" });
  if (!res.ok) throw new Error(`Failed to fetch summary.json (${res.status})`);
  const summary = (await res.json()) as {
    tests?: Array<{
      file?: string | null;
      title?: string;
      status?: string;
      durationMs?: number;
      error?: string | null;
    }>;
  };
  const tests = Array.isArray(summary.tests) ? summary.tests : [];
  const esc = (v: unknown) => {
    const s = v == null ? "" : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = ["Test,File,Status,DurationMs,Error"];
  for (const t of tests) {
    lines.push(
      [t.title ?? "", t.file ?? "", t.status ?? "", t.durationMs ?? 0, t.error ?? ""]
        .map(esc)
        .join(","),
    );
  }
  const csv = lines.join("\n");
  return new File([csv], `execution_summary_${executionId}.csv`, { type: "text/csv" });
}

function formatDuration(ms?: number): string {
  if (!ms || ms < 0) return "—";
  const s = Math.floor(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const rs = s % 60;
  return `${m}m ${rs}s`;
}

export function PipelineInputPanel({
  upstream,
  onAnalyse,
  onUseManualInput,
  disabled,
}: PipelineInputPanelProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Currently-previewed artifact (eye-icon click). `content === null` means
  // we're still fetching; once populated the modal renders the body.
  const [preview, setPreview] = useState<{
    title: string;
    mime: string;
    content: string | null;
    error: string | null;
  } | null>(null);

  const totals = upstream.totals ?? {};
  const total = totals.total ?? 0;
  const passed = totals.passed ?? 0;
  const failed = totals.failed ?? 0;
  const skipped = totals.skipped ?? 0;
  const flaky = totals.flaky ?? 0;

  // Source artifacts shown as cards — order reflects what we send to DI.
  // summary.json is the AUTHORITATIVE input; HTML is supplementary; log
  // is optional. Each gets a description + eye-icon preview.
  type Artifact = { key: string; title: string; description: string; url: string; mime: string; icon: React.ReactNode };
  const artifacts = useMemo<Artifact[]>(() => {
    const out: Artifact[] = [];
    if (upstream.summaryUrl) {
      out.push({
        key: "summary",
        title: "execution_summary.json",
        description: "Normalized per-test results (status, duration, errors). Primary input for analysis.",
        url: upstream.summaryUrl,
        mime: "application/json",
        icon: <FileJson className="w-4 h-4 text-emerald-600" />,
      });
    }
    if (upstream.reportUrl) {
      out.push({
        key: "report",
        title: "execution_report.html",
        description: "Full HTML report from the test runner (Cucumber / Playwright). Supplementary context.",
        url: upstream.reportUrl,
        mime: "text/html",
        icon: <FileCode className="w-4 h-4 text-sky-600" />,
      });
    }
    if (upstream.logUrl) {
      out.push({
        key: "log",
        title: "execution.log",
        description: "Raw stdout/stderr from the test run. Useful for stack traces and timing.",
        url: upstream.logUrl,
        mime: "text/plain",
        icon: <ScrollText className="w-4 h-4 text-amber-600" />,
      });
    }
    return out;
  }, [upstream.summaryUrl, upstream.reportUrl, upstream.logUrl]);

  const openPreview = async (a: Artifact) => {
    // For HTML reports, we point the iframe directly at the artifact URL
    // so relative asset paths + embedded scripts resolve correctly. No
    // need to fetch the body ourselves.
    if (a.mime === "text/html") {
      setPreview({ title: a.title, mime: a.mime, content: a.url, error: null });
      return;
    }
    setPreview({ title: a.title, mime: a.mime, content: null, error: null });
    try {
      const res = await fetchWithRefresh(a.url, { credentials: "include" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      let text = await res.text();
      // Pretty-print JSON for readability.
      if (a.mime.includes("json")) {
        try { text = JSON.stringify(JSON.parse(text), null, 2); } catch { /* keep raw */ }
      }
      setPreview({ title: a.title, mime: a.mime, content: text, error: null });
    } catch (err) {
      setPreview({ title: a.title, mime: a.mime, content: null, error: err instanceof Error ? err.message : "Failed to load" });
    }
  };

  // Close on Escape.
  useEffect(() => {
    if (!preview) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setPreview(null); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [preview]);

  const handleAnalyse = async () => {
    if (!upstream.reportUrl && !upstream.summaryUrl) {
      setError("No execution report available from upstream Test Execution.");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const files: File[] = [];
      // Prefer the structured summary.json converted to CSV — it's the
      // authoritative test list and the Defect Intelligence parser handles
      // CSV columns deterministically (no LLM hallucination from the
      // 900 KB Cucumber HTML, most of which is bundled JS).
      if (upstream.summaryUrl) {
        try {
          const csvFile = await buildSummaryCsv(upstream.summaryUrl, upstream.executionId ?? "latest");
          files.push(csvFile);
        } catch {
          // Fall through to HTML if summary is unavailable.
        }
      }
      // Include the HTML report only as a supplementary artifact if we
      // could not build the CSV (otherwise it confuses the counter).
      if (files.length === 0 && upstream.reportUrl) {
        const reportFile = await fetchAsFile(
          upstream.reportUrl,
          `execution_report_${upstream.executionId ?? "latest"}.html`,
          "text/html",
        );
        files.push(reportFile);
      }
      if (upstream.logUrl) {
        try {
          const logFile = await fetchAsFile(
            upstream.logUrl,
            `execution_${upstream.executionId ?? "latest"}.log.csv`,
            "text/csv",
          );
          files.push(logFile);
        } catch {
          // log is supplementary; ignore failure
        }
      }
      onAnalyse(files);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to fetch execution artifacts");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Pipeline Source Banner */}
      <div className="flex items-start justify-between gap-3 p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-lg bg-emerald-100 dark:bg-emerald-900/50 flex items-center justify-center shrink-0">
            <Sparkles className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
          </div>
          <div>
            <p className="font-medium text-emerald-800 dark:text-emerald-200">
              Execution Report from Auto-PlayPilot
            </p>
            <p className="text-sm text-emerald-600 dark:text-emerald-400">
              {upstream.framework ? <>Framework <strong>{upstream.framework}</strong> · </> : null}
              {upstream.browser ? <>Browser <strong>{upstream.browser}</strong> · </> : null}
              Run <code className="px-1 rounded bg-emerald-100 dark:bg-emerald-900/40">{upstream.executionId ?? "—"}</code>
            </p>
          </div>
        </div>
        <Button variant="outline" size="sm" onClick={onUseManualInput} className="gap-2 shrink-0">
          <PenLine className="w-4 h-4" />
          Use Manual Upload
        </Button>
      </div>

      {/* Stat cards */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <StatCard label="Total" value={total} icon={<FileText className="w-4 h-4" />} tone="muted" />
        <StatCard label="Passed" value={passed} icon={<CheckCircle2 className="w-4 h-4" />} tone="green" />
        <StatCard label="Failed" value={failed} icon={<XCircle className="w-4 h-4" />} tone="red" />
        <StatCard label="Skipped" value={skipped} icon={<MinusCircle className="w-4 h-4" />} tone="muted" />
        <StatCard label="Flaky" value={flaky} icon={<AlertTriangle className="w-4 h-4" />} tone="amber" />
      </div>

      {/* Source artifacts — each fetched & forwarded to DI on Analyse */}
      <div className="rounded-xl border border-border bg-card p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="text-sm font-medium">Source Artifacts</p>
            <p className="text-xs text-muted-foreground mt-0.5">
              {artifacts.length} file{artifacts.length === 1 ? "" : "s"} will be sent to Defect Intelligence
            </p>
          </div>
          <div className="flex items-center gap-3 text-xs text-muted-foreground">
            <span>Status: <span className="text-foreground font-medium">{upstream.status ?? "—"}</span></span>
            <span>Duration: <span className="text-foreground font-medium">{formatDuration(upstream.durationMs)}</span></span>
          </div>
        </div>

        {artifacts.length === 0 ? (
          <div className="text-sm text-muted-foreground border border-dashed rounded-lg p-4 text-center">
            No upstream artifacts available yet.
          </div>
        ) : (
          <ul className="space-y-2">
            {artifacts.map((a) => (
              <li
                key={a.key}
                className="flex items-center gap-3 p-3 rounded-lg border border-border bg-background hover:bg-muted/40 transition-colors"
              >
                <div className="w-9 h-9 rounded-md bg-muted flex items-center justify-center shrink-0">
                  {a.icon}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-mono truncate">{a.title}</p>
                  <p className="text-xs text-muted-foreground truncate">{a.description}</p>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  className="gap-1.5 shrink-0"
                  onClick={() => openPreview(a)}
                  title="Preview content"
                >
                  <Eye className="w-4 h-4" />
                  <span className="hidden sm:inline">Preview</span>
                </Button>
                <a
                  href={a.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs text-primary hover:underline shrink-0"
                  title="Open in new tab"
                >
                  Open ↗
                </a>
              </li>
            ))}
          </ul>
        )}

        {error && (
          <div className="text-sm text-destructive bg-destructive/10 border border-destructive/20 rounded-md px-3 py-2">
            {error}
          </div>
        )}

        <Button
          onClick={handleAnalyse}
          disabled={disabled || loading || (!upstream.reportUrl && !upstream.summaryUrl)}
          size="lg"
          className="w-full gap-2 text-base font-medium h-12"
        >
          {loading ? <Loader2 className="w-5 h-5 animate-spin" /> : <Play className="w-5 h-5" />}
          {loading ? "Loading artifacts…" : "Analyse Execution Report"}
        </Button>
      </div>

      {/* Inline artifact preview modal — eye-icon click opens this. */}
      {preview && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setPreview(null)}
        >
          <div
            className="bg-card border border-border rounded-xl shadow-2xl max-w-5xl w-full max-h-[85vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 px-4 py-2.5 border-b bg-muted/40">
              <div className="flex items-center gap-2 min-w-0">
                <FileText className="w-4 h-4 text-muted-foreground shrink-0" />
                <span className="text-sm font-mono truncate">{preview.title}</span>
                <span className="text-xs text-muted-foreground shrink-0">({preview.mime})</span>
              </div>
              <button
                type="button"
                onClick={() => setPreview(null)}
                className="p-1 rounded hover:bg-muted text-muted-foreground hover:text-foreground"
                aria-label="Close preview"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-auto bg-[#1e1e1e]">
              {preview.error ? (
                <div className="p-6 text-sm text-destructive">{preview.error}</div>
              ) : preview.content === null ? (
                <div className="flex items-center justify-center py-16 text-muted-foreground">
                  <Loader2 className="w-5 h-5 animate-spin mr-2" />
                  Loading…
                </div>
              ) : preview.mime === "text/html" ? (
                // Load the report by URL so its relative assets + scripts
                // resolve. `allow-scripts` is required for Cucumber and
                // Playwright HTML reports to render.
                <iframe
                  title={preview.title}
                  src={preview.content}
                  sandbox="allow-scripts allow-same-origin"
                  className="w-full h-[70vh] bg-white"
                />
              ) : (
                <pre className="p-4 text-xs text-slate-200 whitespace-pre-wrap break-words font-mono leading-relaxed">
                  {preview.content}
                </pre>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function StatCard({
  label,
  value,
  icon,
  tone,
}: {
  label: string;
  value: number;
  icon: React.ReactNode;
  tone: "green" | "red" | "amber" | "muted";
}) {
  const toneClass =
    tone === "green"
      ? "text-emerald-600 dark:text-emerald-400"
      : tone === "red"
        ? "text-red-600 dark:text-red-400"
        : tone === "amber"
          ? "text-amber-600 dark:text-amber-400"
          : "text-muted-foreground";
  return (
    <div className="rounded-lg border border-border bg-card p-3">
      <div className={`flex items-center gap-1.5 text-xs ${toneClass}`}>
        {icon}
        <span>{label}</span>
      </div>
      <div className="text-2xl font-semibold mt-1">{value}</div>
    </div>
  );
}
