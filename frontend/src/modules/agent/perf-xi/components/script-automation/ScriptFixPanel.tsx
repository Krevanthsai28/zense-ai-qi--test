"use client";

import { AlertTriangle, CheckCircle2, ChevronDown, ChevronUp, Download, Info, Loader2, Package, Square, Wrench } from "lucide-react";
import { useState } from "react";
import { resolveDownloadUrl } from "../../services/perf-xi.service";
import type { ScriptAutomationResult, ScriptFixResult, ScriptFixSeverity, ScriptFixStatus } from "../../types";

interface ScriptFixPanelProps {
  onAnalyse: (errorLogs: string, envConfig: string, jmxContent?: string) => void;
  onCancel?: () => void;
  fixStatus: ScriptFixStatus;
  fixError: string | null;
  fixResult: ScriptFixResult | null;
  latestResult?: ScriptAutomationResult | null;
}

const SEVERITY_STYLES: Record<ScriptFixSeverity, { badge: string; card: string; icon: React.ReactNode }> = {
  ERROR: {
    badge: "bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-400 border border-red-300/60",
    card: "border-red-300/50 bg-red-50/30 dark:bg-red-950/10",
    icon: <AlertTriangle className="w-4 h-4 text-red-500 shrink-0" />,
  },
  WARNING: {
    badge: "bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-400 border border-amber-300/60",
    card: "border-amber-300/50 bg-amber-50/30 dark:bg-amber-950/10",
    icon: <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />,
  },
  INFO: {
    badge: "bg-blue-100 text-blue-700 dark:bg-blue-950/40 dark:text-blue-400 border border-blue-300/60",
    card: "border-blue-300/50 bg-blue-50/30 dark:bg-blue-950/10",
    icon: <Info className="w-4 h-4 text-blue-500 shrink-0" />,
  },
};

export function ScriptFixPanel({
  onAnalyse,
  onCancel,
  fixStatus,
  fixError,
  fixResult,
  latestResult,
}: ScriptFixPanelProps) {
  const [errorLogs, setErrorLogs] = useState("");
  const [envConfig, setEnvConfig] = useState("");
  const [jmxContent, setJmxContent] = useState("");
  const [envOpen, setEnvOpen] = useState(false);
  const [scriptOpen, setScriptOpen] = useState(false);

  const canSubmit =
    errorLogs.trim().length >= 20 && fixStatus !== "running";

  const severity = fixResult?.rootCauseSeverity ?? "ERROR";
  const severityStyles = SEVERITY_STYLES[severity];

  return (
    <div className="space-y-4 pt-2">
      {/* ── Error log input ── */}
      <div className="space-y-1.5">
        <label className="text-sm font-medium">
          Execution error logs <span className="text-red-500">*</span>
        </label>
        <textarea
          value={errorLogs}
          onChange={(e) => setErrorLogs(e.target.value)}
          placeholder="Paste the full error output from your JMeter / k6 / Gatling / Locust run here…"
          rows={7}
          disabled={fixStatus === "running"}
          className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm font-mono placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-pink-500/40 disabled:opacity-50 resize-y"
        />
        <p className="text-xs text-muted-foreground">
          Minimum 20 characters required. Include stack traces, connection errors, assertion failures, etc.
        </p>
      </div>

      {/* ── Optional env config (collapsible) ── */}
      <div className="rounded-lg border">
        <button
          type="button"
          onClick={() => setEnvOpen((v) => !v)}
          className="w-full flex items-center justify-between px-4 py-2.5 text-sm font-medium hover:bg-muted/40 transition-colors rounded-lg"
        >
          <span>Environment configuration / notes <span className="text-muted-foreground font-normal">(optional)</span></span>
          {envOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        </button>
        {envOpen && (
          <div className="px-4 pb-4 pt-1">
            <textarea
              value={envConfig}
              onChange={(e) => setEnvConfig(e.target.value)}
              placeholder="e.g. base URL changed to https://staging.example.com, SSL disabled, auth token expired…"
              rows={4}
              disabled={fixStatus === "running"}
              className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-pink-500/40 disabled:opacity-50 resize-y"
            />
          </div>
        )}
      </div>

      {/* ── Optional raw script (collapsible) ── */}
      <div className="rounded-lg border">
        <button
          type="button"
          onClick={() => setScriptOpen((v) => !v)}
          className="w-full flex items-center justify-between px-4 py-2.5 text-sm font-medium hover:bg-muted/40 transition-colors rounded-lg"
        >
          <span>Paste raw script content <span className="text-muted-foreground font-normal">(optional — extra context for the AI)</span></span>
          {scriptOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        </button>
        {scriptOpen && (
          <div className="px-4 pb-4 pt-1">
            <textarea
              value={jmxContent}
              onChange={(e) => setJmxContent(e.target.value)}
              placeholder="Paste your current JMX / k6 script here if you want the AI to analyse it directly…"
              rows={8}
              disabled={fixStatus === "running"}
              className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm font-mono placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-pink-500/40 disabled:opacity-50 resize-y"
            />
          </div>
        )}
      </div>

      {/* ── Action row: Analyse & Fix + Stop ── */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={!canSubmit}
          onClick={() => onAnalyse(errorLogs, envConfig, jmxContent || undefined)}
          className="inline-flex items-center gap-2 rounded-lg bg-pink-600 hover:bg-pink-700 disabled:opacity-50 disabled:cursor-not-allowed text-white px-5 py-2.5 text-sm font-medium transition-colors"
        >
          {fixStatus === "running" ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              Analysing error logs…
            </>
          ) : (
            <>
              <Wrench className="w-4 h-4" />
              Analyse &amp; Fix
            </>
          )}
        </button>

        {fixStatus === "running" && onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex items-center gap-1.5 rounded-lg border border-red-300 hover:bg-red-50 dark:hover:bg-red-950/20 text-red-600 px-4 py-2.5 text-sm font-medium transition-colors"
          >
            <Square className="w-3.5 h-3.5 fill-current" />
            Stop
          </button>
        )}
      </div>

      {/* ── Error state ── */}
      {fixStatus === "error" && fixError && (
        <div className="rounded-xl border border-red-300/50 bg-red-50/30 dark:bg-red-950/10 p-4 flex items-start gap-3">
          <AlertTriangle className="w-4 h-4 text-red-500 shrink-0 mt-0.5" />
          <div>
            <p className="text-sm font-medium text-red-700 dark:text-red-400">Fix failed</p>
            <p className="text-xs text-muted-foreground mt-1">{fixError}</p>
          </div>
        </div>
      )}

      {/* ── Results ── */}
      {fixStatus === "complete" && fixResult && (
        <div className="space-y-4 animate-in fade-in slide-in-from-bottom-2 duration-300">
          {/* Root cause card */}
          <div className={`rounded-xl border p-4 space-y-2 ${severityStyles.card}`}>
            <div className="flex items-center gap-2">
              {severityStyles.icon}
              <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Root Cause
              </span>
              <span className={`ml-auto text-[10px] font-bold px-2 py-0.5 rounded-full ${severityStyles.badge}`}>
                {severity}
              </span>
            </div>
            <p className="text-sm leading-relaxed">{fixResult.rootCause}</p>
            <p className="text-xs text-muted-foreground">
              Fix round: <span className="font-mono">{fixResult.round}</span> ·{" "}
              Generated: {new Date(fixResult.generatedAt).toLocaleString()}
            </p>
          </div>

          {/* Fix applied list */}
          {fixResult.fixApplied.length > 0 && (
            <div className="rounded-xl border bg-card p-4 space-y-2">
              <div className="flex items-center gap-2 mb-1">
                <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                <h4 className="text-sm font-semibold">Fix Applied</h4>
              </div>
              <ul className="space-y-1.5">
                {fixResult.fixApplied.map((item, idx) => (
                  <li key={idx} className="flex items-start gap-2 text-sm">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0 mt-0.5" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Compact download strip — no duplicate file table since the main panel above is updated */}
          <div className="rounded-xl border bg-card px-5 py-3 flex items-center justify-between gap-4 flex-wrap">
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
              <span>
                Script regenerated above —{" "}
                <span className="font-mono text-foreground">{fixResult.round}</span>
              </span>
            </div>
            <div className="flex gap-2 flex-wrap">
              {fixResult.logicJsonUrl && (
                <a
                  href={resolveDownloadUrl(fixResult.logicJsonUrl)}
                  download
                  className="inline-flex items-center gap-1.5 rounded-lg border border-pink-500/40 hover:bg-pink-50/40 dark:hover:bg-pink-950/20 text-pink-600 px-3 py-1.5 text-xs font-medium transition-colors"
                >
                  <Download className="w-3.5 h-3.5" />
                  Fixed Logic JSON
                </a>
              )}
              {fixResult.zipUrl && (
                <a
                  href={resolveDownloadUrl(fixResult.zipUrl)}
                  download
                  className="inline-flex items-center gap-1.5 rounded-lg bg-pink-600 hover:bg-pink-700 text-white px-3 py-1.5 text-xs font-medium transition-colors"
                >
                  <Package className="w-3.5 h-3.5" />
                  Download Fixed ZIP
                </a>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
