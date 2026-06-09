"use client";

import { CheckCircle2, ChevronDown, ChevronUp, Download, FileCode, FileJson, Package, Wrench } from "lucide-react";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { resolveDownloadUrl } from "../../services/perf-xi.service";
import type { ScriptAutomationResult, ScriptFixResult, ScriptFixStatus, ScriptLogicPreview } from "../../types";
import { ScriptFixPanel } from "./ScriptFixPanel";

interface ScriptResultsProps {
  result: ScriptAutomationResult;
  scriptLogic?: ScriptLogicPreview | null;
  onAnalyseAndFix?: (errorLogs: string, envConfig: string, jmxContent?: string) => void;
  onCancelFix?: () => void;
  fixStatus?: ScriptFixStatus;
  fixError?: string | null;
  fixResult?: ScriptFixResult | null;
}

export function ScriptResults({
  result,
  onAnalyseAndFix,
  onCancelFix,
  fixStatus = "idle",
  fixError = null,
  fixResult = null,
}: ScriptResultsProps) {
  const [fixOpen, setFixOpen] = useState(false);
  return (
    <div className="space-y-4">
      {/* Summary header */}
      <div className="rounded-xl border bg-card p-5">
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <CheckCircle2 className="w-4 h-4 text-emerald-500" />
              <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
                Bundle generated
              </span>
            </div>
            <h2 className="text-lg font-semibold">{result.project_name}</h2>
            <p className="text-sm text-muted-foreground">
              Journey <span className="font-mono">{result.journey_id}</span> · {result.round} ·{" "}
              <Badge variant="outline" className="text-[10px]">
                {result.input_kind}
              </Badge>{" "}
              <Badge variant="outline" className="text-[10px] uppercase">
                {result.tool}
              </Badge>
            </p>
          </div>

          {/* Download buttons */}
          <div className="flex flex-wrap gap-2">
            {result.logic_json_url && (
              <a
                href={resolveDownloadUrl(result.logic_json_url)}
                download
                className="inline-flex items-center gap-2 rounded-lg border border-pink-500/40 hover:bg-pink-50/40 dark:hover:bg-pink-950/20 text-pink-600 px-4 py-2 text-sm font-medium transition-colors"
              >
                <FileJson className="w-4 h-4" />
                Download Logic JSON
              </a>
            )}
            {result.zip_url && (
              <a
                href={resolveDownloadUrl(result.zip_url)}
                download
                className="inline-flex items-center gap-2 rounded-lg bg-pink-600 hover:bg-pink-700 text-white px-4 py-2 text-sm font-medium transition-colors"
              >
                <Package className="w-4 h-4" />
                Download Scripts ZIP
              </a>
            )}
          </div>
        </div>
      </div>

      {/* Generated files list */}
      <div className="rounded-xl border bg-card overflow-hidden">
        <div className="px-5 py-3 border-b bg-muted/30 flex items-center gap-2">
          <FileCode className="w-4 h-4 text-pink-500" />
          <h3 className="text-sm font-semibold">Generated script files</h3>
          <span className="text-xs text-muted-foreground">({result.files.length})</span>
        </div>
        <ul className="divide-y">
          {result.files.map((f) => (
            <li
              key={f.filename}
              className="px-5 py-3 flex items-center justify-between gap-4"
            >
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium truncate font-mono">{f.filename}</p>
                {f.description && (
                  <p className="text-xs text-muted-foreground">{f.description}</p>
                )}
              </div>
              <div className="text-xs text-muted-foreground shrink-0">
                {(f.size / 1024).toFixed(1)} KB
              </div>
              <a
                href={resolveDownloadUrl(f.download_url)}
                download
                className="inline-flex items-center gap-1 text-xs text-pink-600 hover:underline shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                Download
              </a>
            </li>
          ))}
        </ul>
      </div>

      {/* Logic JSON download note */}
      {result.logic_json_url && (
        <p className="text-xs text-muted-foreground text-center">
          The Agent 2 script logic JSON (the approved transaction traversal document) is also
          available via the "Download Logic JSON" button above.
        </p>
      )}

      {/* ── Fix Script accordion ── */}
      {onAnalyseAndFix && (
        <div className="rounded-xl border overflow-hidden">
          <button
            type="button"
            onClick={() => setFixOpen((v) => !v)}
            className="w-full flex items-center gap-3 px-5 py-3.5 hover:bg-muted/40 transition-colors text-left"
          >
            <Wrench className="w-4 h-4 text-pink-500 shrink-0" />
            <span className="text-sm font-semibold flex-1">Fix Script</span>
            <span className="text-xs text-muted-foreground mr-2">
              Got execution errors? Let AI diagnose and regenerate.
            </span>
            {fixOpen ? (
              <ChevronUp className="w-4 h-4 text-muted-foreground shrink-0" />
            ) : (
              <ChevronDown className="w-4 h-4 text-muted-foreground shrink-0" />
            )}
          </button>
          {fixOpen && (
            <div className="px-5 pb-5 border-t">
              <ScriptFixPanel
                onAnalyse={onAnalyseAndFix}
                onCancel={onCancelFix}
                fixStatus={fixStatus}
                fixError={fixError}
                fixResult={fixResult}
                latestResult={result}
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
