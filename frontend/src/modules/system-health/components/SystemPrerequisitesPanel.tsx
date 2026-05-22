"use client";

import { useState, useCallback } from "react";
import {
  CheckCircle2,
  XCircle,
  AlertTriangle,
  RefreshCw,
  Loader2,
  Terminal,
  Copy,
  Server,
  Laptop,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { apiGet } from "@/lib/apiClient";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

// ── Types ─────────────────────────────────────────────────────────────────────

type PrereqId = "podman" | "python" | "nodejs" | "tesseract";

interface SystemPrerequisiteStatus {
  id: PrereqId;
  label: string;
  available: boolean;
  version: string | null;
  meetsMinVersion: boolean;
  minVersion: string | null;
  installHint: string | null;
}

interface SystemPrerequisitesResult {
  os: "darwin" | "linux" | "win32" | "unknown";
  environment: "local" | "deployed";
  prerequisites: SystemPrerequisiteStatus[];
  allMet: boolean;
}

// ── Icon map per tool ─────────────────────────────────────────────────────────

const PREREQ_ICONS: Record<PrereqId, string> = {
  podman:    "🐳",
  python:    "🐍",
  nodejs:    "⬡",
  tesseract: "🔍",
};

const OS_LABELS: Record<string, string> = {
  darwin:  "macOS",
  linux:   "Linux",
  win32:   "Windows",
  unknown: "Unknown OS",
};

// ── Sub-components ─────────────────────────────────────────────────────────────

function PrereqRow({ item }: { item: SystemPrerequisiteStatus }) {
  const handleCopy = useCallback(() => {
    if (!item.installHint) return;
    navigator.clipboard.writeText(item.installHint).then(() =>
      toast.success("Copied install command"),
    );
  }, [item.installHint]);

  return (
    <div
      className={cn(
        "rounded-lg border p-3.5 space-y-2",
        item.meetsMinVersion
          ? "border-green-200 dark:border-green-800 bg-green-50/20 dark:bg-green-950/10"
          : item.available
          ? "border-amber-200 dark:border-amber-800 bg-amber-50/20 dark:bg-amber-950/10"
          : "border-border bg-muted/20",
      )}
    >
      {/* Header row */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2">
          <span className="text-base leading-none">{PREREQ_ICONS[item.id]}</span>
          <span className="text-sm font-semibold">{item.label}</span>
          {item.minVersion && (
            <span className="text-[10px] text-muted-foreground">
              (min {item.minVersion})
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {item.version && (
            <Badge
              variant="secondary"
              className="text-[10px] font-mono"
            >
              v{item.version}
            </Badge>
          )}
          {item.meetsMinVersion ? (
            <span className="flex items-center gap-1 text-[11px] font-medium text-green-600 dark:text-green-400">
              <CheckCircle2 className="w-3.5 h-3.5" />
              Ready
            </span>
          ) : item.available ? (
            <span className="flex items-center gap-1 text-[11px] font-medium text-amber-600 dark:text-amber-400">
              <AlertTriangle className="w-3.5 h-3.5" />
              Version too old
            </span>
          ) : (
            <span className="flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
              <XCircle className="w-3.5 h-3.5" />
              Not found
            </span>
          )}
        </div>
      </div>

      {/* Install hint */}
      {item.installHint && (
        <div className="flex items-center gap-2">
          <code className="flex-1 text-[11px] font-mono bg-zinc-900 text-zinc-100 dark:bg-zinc-800 px-2.5 py-1.5 rounded overflow-x-auto whitespace-nowrap">
            {item.installHint}
          </code>
          <button
            type="button"
            onClick={handleCopy}
            title="Copy command"
            className="shrink-0 p-1.5 rounded hover:bg-muted transition-colors"
          >
            <Copy className="w-3.5 h-3.5 text-muted-foreground" />
          </button>
        </div>
      )}
    </div>
  );
}

// ── Main component ─────────────────────────────────────────────────────────────

export function SystemPrerequisitesPanel() {
  const [result, setResult] = useState<SystemPrerequisitesResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const runCheck = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiGet<SystemPrerequisitesResult>("/tools/prerequisites");
      setResult(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Check failed");
    } finally {
      setLoading(false);
    }
  }, []);

  const missing = result?.prerequisites.filter((p) => !p.meetsMinVersion) ?? [];
  const ready   = result?.prerequisites.filter((p) => p.meetsMinVersion) ?? [];

  return (
    <div className="space-y-4">
      {/* Description + action */}
      <div className="flex items-start justify-between gap-4">
        <p className="text-sm text-muted-foreground">
          Verifies that all platform prerequisites meet minimum version requirements on the{" "}
          <strong>backend server</strong>. Required for running agent services locally or in
          a deployment.
        </p>
        <Button
          variant="outline"
          size="sm"
          onClick={runCheck}
          disabled={loading}
          className="shrink-0 gap-1.5"
        >
          {loading ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <RefreshCw className="w-3.5 h-3.5" />
          )}
          {result ? "Re-check" : "Run Check"}
        </Button>
      </div>

      {error && (
        <p className="text-sm text-destructive flex items-center gap-1.5">
          <XCircle className="w-4 h-4 shrink-0" />
          {error}
        </p>
      )}

      {/* Summary banner */}
      {result && (
        <div
          className={cn(
            "flex items-center justify-between gap-3 rounded-lg border px-4 py-3",
            result.allMet
              ? "border-green-300 dark:border-green-700 bg-green-50/40 dark:bg-green-950/20"
              : "border-amber-300 dark:border-amber-700 bg-amber-50/40 dark:bg-amber-950/20",
          )}
        >
          <div className="flex items-center gap-2.5 text-sm">
            {result.environment === "local" ? (
              <Laptop className="w-4 h-4 text-muted-foreground shrink-0" />
            ) : (
              <Server className="w-4 h-4 text-muted-foreground shrink-0" />
            )}
            <span>
              <strong>{OS_LABELS[result.os] ?? result.os}</strong>
              {" · "}
              {result.environment === "deployed" ? "Deployed server" : "Local machine"}
            </span>
          </div>
          <div className="flex items-center gap-2 text-xs font-medium shrink-0">
            {result.allMet ? (
              <span className="text-green-600 dark:text-green-400 flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5" />
                All {result.prerequisites.length} prerequisites met
              </span>
            ) : (
              <span className="text-amber-600 dark:text-amber-400 flex items-center gap-1">
                <AlertTriangle className="w-3.5 h-3.5" />
                {missing.length} of {result.prerequisites.length} need attention
              </span>
            )}
          </div>
        </div>
      )}

      {/* Ready tools */}
      {ready.length > 0 && (
        <div className="space-y-2">
          {result && missing.length > 0 && (
            <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              Installed
            </p>
          )}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            {ready.map((item) => (
              <PrereqRow key={item.id} item={item} />
            ))}
          </div>
        </div>
      )}

      {/* Missing / outdated tools */}
      {missing.length > 0 && (
        <div className="space-y-2">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-amber-600 dark:text-amber-400 flex items-center gap-1.5">
            <AlertTriangle className="w-3 h-3" />
            Action required
          </p>
          <div className="space-y-2">
            {missing.map((item) => (
              <PrereqRow key={item.id} item={item} />
            ))}
          </div>
        </div>
      )}

      {/* Not yet run */}
      {!result && !loading && (
        <div className="flex items-center gap-2.5 p-4 rounded-lg border border-dashed text-sm text-muted-foreground">
          <Terminal className="w-4 h-4 shrink-0" />
          <span>
            Click <strong>Run Check</strong> to verify Python 3.10+, Node.js 18+, Podman Desktop,
            and Tesseract OCR on the backend server.
          </span>
        </div>
      )}
    </div>
  );
}
