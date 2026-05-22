"use client";

import { useState, useCallback } from "react";
import {
  CheckCircle2,
  XCircle,
  AlertTriangle,
  RefreshCw,
  Download,
  Zap,
  Info,
  Loader2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { apiGet, apiPost } from "@/lib/apiClient";
import {
  autoConfigureSecurityTool,
  isSecurityToolConfigured,
} from "@/modules/integrations/services/integration.service";
import type { SecurityToolId } from "@/modules/integrations/services/integration.service";
import { cn } from "@/lib/utils";

// ── Types ─────────────────────────────────────────────────────────────────────

type ToolStatus = "running" | "stopped" | "not_installed";
type InstallMethod = "podman" | "docker" | "brew" | "snap" | "apt" | "dnf" | "winget" | "go" | null;
type ContainerRuntime = "podman" | "docker" | null;

interface ToolProbeStatus {
  toolId: SecurityToolId;
  status: ToolStatus;
  url: string | null;
  version: string | null;
  autoInstallable: boolean;
  installMethod: InstallMethod;
  manualNote: string | null;
}

interface ProbeAllResult {
  os: "darwin" | "linux" | "win32" | "unknown";
  environment: "local" | "deployed";
  containerRuntime: ContainerRuntime;
  tools: Record<SecurityToolId, ToolProbeStatus>;
}

// Tools that actually need external integration (recon is built-in)
const TOOL_LABELS: Record<SecurityToolId, string> = {
  "owasp-zap": "OWASP ZAP",
  "burp-suite": "Burp Suite",
  "nuclei": "Nuclei",
};

const INSTALL_METHOD_LABELS: Record<NonNullable<InstallMethod>, string> = {
  podman: "via Podman",
  docker: "via Docker",
  brew:   "via Homebrew",
  apt:    "via apt",
  dnf:    "via dnf",
  snap:   "via Snap",
  winget: "via Winget",
  go:     "via go install",
};

// ── Sub-components ─────────────────────────────────────────────────────────────

function StatusBadge({ status }: { status: ToolStatus }) {
  if (status === "running") {
    return (
      <span className="flex items-center gap-1 text-[11px] font-medium text-green-600 dark:text-green-400">
        <CheckCircle2 className="w-3.5 h-3.5" />
        Running
      </span>
    );
  }
  if (status === "stopped") {
    return (
      <span className="flex items-center gap-1 text-[11px] font-medium text-amber-600 dark:text-amber-400">
        <AlertTriangle className="w-3.5 h-3.5" />
        Not Running
      </span>
    );
  }
  return (
    <span className="flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
      <XCircle className="w-3.5 h-3.5" />
      Not Installed
    </span>
  );
}

// ── Main component ─────────────────────────────────────────────────────────────

interface ToolDetectionPanelProps {
  /** Tool IDs that require detection (derived from selected execution agents). */
  requiredTools: SecurityToolId[];
  /** Called after successfully auto-configuring a tool so parent can re-check. */
  onConfigured?: (toolId: SecurityToolId, url: string) => void;
}

export function ToolDetectionPanel({ requiredTools, onConfigured }: ToolDetectionPanelProps) {
  const [probeResult, setProbeResult] = useState<ProbeAllResult | null>(null);
  const [isProbing, setIsProbing] = useState(false);
  const [probeError, setProbeError] = useState<string | null>(null);
  const [installing, setInstalling] = useState<SecurityToolId | null>(null);
  const [installLog, setInstallLog] = useState<string[]>([]);
  const [installDone, setInstallDone] = useState<{ toolId: SecurityToolId; success: boolean } | null>(null);
  const [configured, setConfigured] = useState<Set<SecurityToolId>>(new Set());

  const probe = useCallback(async () => {
    setIsProbing(true);
    setProbeError(null);
    try {
      const result = await apiGet<ProbeAllResult>("/tools/probe");
      setProbeResult(result);
      // Auto-configure tools that are running and not yet configured
      for (const toolId of requiredTools) {
        const info = result.tools[toolId];
        if (info?.status === "running" && info.url && !isSecurityToolConfigured(toolId)) {
          autoConfigureSecurityTool(toolId, info.url);
          setConfigured((prev) => new Set([...prev, toolId]));
          onConfigured?.(toolId, info.url);
        }
      }
    } catch (err) {
      setProbeError(err instanceof Error ? err.message : "Detection failed");
    } finally {
      setIsProbing(false);
    }
  }, [requiredTools, onConfigured]);

  const handleAutoConfig = useCallback(
    (toolId: SecurityToolId, url: string) => {
      autoConfigureSecurityTool(toolId, url);
      setConfigured((prev) => new Set([...prev, toolId]));
      onConfigured?.(toolId, url);
    },
    [onConfigured],
  );

  const handleInstall = useCallback(
    async (toolId: SecurityToolId) => {
      setInstalling(toolId);
      setInstallLog([]);
      setInstallDone(null);

      try {
        // SSE-based streaming install
        const baseUrl =
          process.env["NEXT_PUBLIC_API_BASE_URL"] ?? "http://localhost:3001/api";
        const token =
          typeof window !== "undefined"
            ? (localStorage.getItem("zenseai_api_token") ?? "")
            : "";

        const es = new EventSource(`${baseUrl}/tools/install/${toolId}`, {
          // EventSource doesn't support custom headers; use withCredentials
          withCredentials: false,
        });

        // NOTE: For auth we POST first (SSE over POST not natively supported),
        // fall back to a fetch-based streaming approach.
        es.close();

        // Fetch-based SSE (POST supports auth headers)
        const resp = await fetch(`${baseUrl}/tools/install/${toolId}`, {
          method: "POST",
          headers: {
            Authorization: token ? `Bearer ${token}` : "",
            Accept: "text/event-stream",
          },
        });

        if (!resp.ok || !resp.body) {
          const msg = await resp.text();
          setInstallLog(["Install request failed: " + msg]);
          setInstallDone({ toolId, success: false });
          setInstalling(null);
          return;
        }

        const reader = resp.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          const lines = buffer.split("\n");
          buffer = lines.pop() ?? "";
          for (const line of lines) {
            if (!line.startsWith("data:")) continue;
            const raw = line.slice(5).trim();
            try {
              const payload = JSON.parse(raw);
              if (payload.line) {
                setInstallLog((prev) => [...prev, payload.line as string]);
              }
              if (payload.done) {
                setInstallDone({ toolId, success: Boolean(payload.success) });
                setInstalling(null);
                // Re-probe to pick up newly running tool
                if (payload.success) setTimeout(() => probe(), 2000);
              }
            } catch {
              // non-JSON data line, ignore
            }
          }
        }
      } catch (err) {
        setInstallLog((prev) => [
          ...prev,
          `Error: ${err instanceof Error ? err.message : String(err)}`,
        ]);
        setInstallDone({ toolId, success: false });
        setInstalling(null);
      }
    },
    [probe],
  );

  if (requiredTools.length === 0) return null;

  return (
    <div className="rounded-xl border border-border bg-card p-4 space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="w-6 h-6 rounded-md bg-red-100 dark:bg-red-900/30 flex items-center justify-center">
            <Zap className="w-3.5 h-3.5 text-red-600 dark:text-red-400" />
          </div>
          <div>
            <h4 className="text-sm font-semibold">Local Tool Detection</h4>
            <p className="text-[11px] text-muted-foreground">
              Check whether required tools are running on your machine
            </p>
          </div>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={probe}
          disabled={isProbing}
          className="gap-1.5 text-xs"
        >
          {isProbing ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <RefreshCw className="w-3.5 h-3.5" />
          )}
          {probeResult ? "Re-check" : "Check Status"}
        </Button>
      </div>

      {/* Error */}
      {probeError && (
        <p className="text-xs text-destructive flex items-center gap-1.5">
          <XCircle className="w-3.5 h-3.5 flex-shrink-0" />
          {probeError}
        </p>
      )}

      {/* Probe result — tool rows */}
      {probeResult && (
        <div className="space-y-2">
          {requiredTools.map((toolId) => {
            const info = probeResult.tools[toolId];
            if (!info) return null;

            const alreadyConfigured = isSecurityToolConfigured(toolId) || configured.has(toolId);
            const isInstalling = installing === toolId;

            return (
              <div
                key={toolId}
                className={cn(
                  "rounded-lg border p-3 space-y-2 text-xs",
                  info.status === "running"
                    ? "border-green-200 dark:border-green-800 bg-green-50/30 dark:bg-green-950/20"
                    : "border-border bg-muted/30",
                )}
              >
                {/* Row: tool name + status + action */}
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold">{TOOL_LABELS[toolId]}</span>
                    <StatusBadge status={info.status} />
                    {info.version && (
                      <span className="text-[10px] text-muted-foreground">v{info.version}</span>
                    )}
                    {alreadyConfigured && (
                      <span className="text-[10px] text-green-600 dark:text-green-400 font-medium">
                        ✓ Integration configured
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5">
                    {/* Auto-configure button — shown when running but not yet configured */}
                    {info.status === "running" && info.url && !alreadyConfigured && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-7 text-[11px] gap-1 border-green-300 text-green-700 hover:bg-green-50 dark:border-green-700 dark:text-green-400"
                        onClick={() => handleAutoConfig(toolId, info.url!)}
                      >
                        <CheckCircle2 className="w-3 h-3" />
                        Auto-configure
                      </Button>
                    )}

                    {/* Install button — shown when auto-installable and not running */}
                    {info.status !== "running" && info.autoInstallable && info.installMethod && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-7 text-[11px] gap-1 border-red-300 text-red-600 hover:bg-red-50 dark:border-red-700 dark:text-red-400"
                        onClick={() => handleInstall(toolId)}
                        disabled={isInstalling}
                      >
                        {isInstalling ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <Download className="w-3 h-3" />
                        )}
                        {isInstalling
                          ? "Installing…"
                          : `Install ${info.installMethod ? INSTALL_METHOD_LABELS[info.installMethod] : ""}`}
                      </Button>
                    )}
                  </div>
                </div>

                {/* Detected URL */}
                {info.status === "running" && info.url && (
                  <p className="text-[11px] text-muted-foreground">
                    Detected at:{" "}
                    <code className="font-mono bg-muted px-1 py-0.5 rounded">{info.url}</code>
                  </p>
                )}

                {/* Manual note for Burp / unsupported tools */}
                {info.manualNote && info.status !== "running" && (
                  <div className="flex items-start gap-1.5 text-[11px] text-muted-foreground">
                    <Info className="w-3 h-3 mt-0.5 flex-shrink-0" />
                    <span>{info.manualNote}</span>
                  </div>
                )}
              </div>
            );
          })}

          {/* Install log */}
          {installLog.length > 0 && (
            <div className="rounded-lg bg-zinc-900 text-zinc-100 p-3 text-[11px] font-mono space-y-0.5 max-h-36 overflow-y-auto">
              {installLog.map((line, i) => (
                <div key={i}>{line}</div>
              ))}
              {installing && (
                <div className="flex items-center gap-1.5 text-zinc-400">
                  <Loader2 className="w-3 h-3 animate-spin" />
                  Running…
                </div>
              )}
            </div>
          )}

          {/* Install outcome */}
          {installDone && (
            <p
              className={cn(
                "text-xs flex items-center gap-1.5",
                installDone.success ? "text-green-600 dark:text-green-400" : "text-destructive",
              )}
            >
              {installDone.success ? (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  {TOOL_LABELS[installDone.toolId]} installed successfully. Re-checking…
                </>
              ) : (
                <>
                  <XCircle className="w-3.5 h-3.5" />
                  Installation failed. See log above for details.
                </>
              )}
            </p>
          )}

          {/* OS info footer */}
          <p className="text-[10px] text-muted-foreground">
            Detected OS: <strong>{probeResult.os}</strong>
            {" · "}
            {probeResult.containerRuntime === "podman"
              ? "Podman Desktop available"
              : probeResult.containerRuntime === "docker"
              ? "Docker available (Podman preferred)"
              : "No container runtime — install Podman Desktop for ZAP"}
            {probeResult.environment === "deployed" && " · deployed mode"}
          </p>
        </div>
      )}

      {/* No probe yet — info hint */}
      {!probeResult && !isProbing && (
        <div className="flex items-start gap-2 text-xs text-muted-foreground">
          <Info className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" />
          <span>
            Click <strong>Check Status</strong> to detect whether{" "}
            {requiredTools.map((t) => TOOL_LABELS[t]).join(", ")} are running locally.
            If found, the integration URL will be auto-populated.
          </span>
        </div>
      )}
    </div>
  );
}
