"use client";

import { Search, Zap, Shield, Bug, Lock, CheckCircle2, Info, Activity } from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import type { SecureXiAgentId, ScanMode, AgentScanConfig } from "../types";
import { SECUREXI_AGENTS } from "../types";
import type { LucideIcon } from "lucide-react";

// ─── Per-agent config definitions ────────────────────────────────────────────

type SelectField = {
  type: "select";
  key: keyof AgentScanConfig;
  label: string;
  options: { value: string; label: string }[];
  description?: string;
};

type ToggleField = {
  type: "toggle";
  key: keyof AgentScanConfig;
  label: string;
  description?: string;
};

type ConfigField = SelectField | ToggleField;

interface AgentConfigDef {
  fields: ConfigField[];
}

const AGENT_CONFIG_DEFS: Partial<Record<SecureXiAgentId, AgentConfigDef>> = {
  recon: {
    fields: [
      {
        type: "select",
        key: "probe_type",
        label: "Probe Type",
        options: [
          { value: "passive", label: "Passive — ping only (safe)" },
          { value: "active", label: "Active — DNS enum + port scan" },
        ],
        description: "Passive performs only HTTP pings. Active adds DNS enumeration and port probing.",
      },
    ],
  },
  zap_scan: {
    fields: [
      {
        type: "select",
        key: "spider_depth",
        label: "Spider Depth",
        options: [1, 2, 3, 4, 5].map((n) => ({
          value: String(n),
          label: n === 1 ? "1 — Shallow" : n === 3 ? "3 — Default" : n === 5 ? "5 — Deep" : String(n),
        })),
        description: "How many link levels deep the ZAP spider crawls.",
      },
      {
        type: "toggle",
        key: "active_scan",
        label: "Active Scan",
        description: "Performs active vulnerability probing. May trigger WAF alerts.",
      },
    ],
  },
  burp_scan: {
    fields: [
      {
        type: "select",
        key: "scan_type",
        label: "Scan Type",
        options: [
          { value: "passive", label: "Passive only" },
          { value: "active", label: "Active only" },
          { value: "both", label: "Passive + Active" },
        ],
      },
    ],
  },
  api_fuzz: {
    fields: [
      {
        type: "select",
        key: "intensity",
        label: "Fuzzing Intensity",
        options: [
          { value: "low", label: "Low — fast, fewer payloads" },
          { value: "medium", label: "Medium — balanced (default)" },
          { value: "high", label: "High — thorough, slower" },
        ],
        description: "Higher intensity sends more payload variants. Increases scan duration.",
      },
    ],
  },
  sso_auth_executor: { fields: [] },
  authenticated_api_testing: { fields: [] },
};

const SCANNER_ICONS: Partial<Record<SecureXiAgentId, LucideIcon>> = {
  recon: Search,
  zap_scan: Zap,
  burp_scan: Shield,
  api_fuzz: Bug,
  sso_auth_executor: Lock,
  authenticated_api_testing: CheckCircle2,
};

const SCANNER_AGENT_ORDER = [
  "recon",
  "sso_auth_executor",
  "authenticated_api_testing",
  "zap_scan",
  "burp_scan",
  "api_fuzz",
] as SecureXiAgentId[];

const DEFAULT_CONFIG: AgentScanConfig = { mode: "dry_run" };

// ─── Component ────────────────────────────────────────────────────────────────

interface ScannerConfigPanelProps {
  selectedAgents: SecureXiAgentId[];
  scanMode: ScanMode | undefined;
  onChange: (mode: ScanMode) => void;
}

export function ScannerConfigPanel({ selectedAgents, scanMode, onChange }: ScannerConfigPanelProps) {
  const activeAgents = SCANNER_AGENT_ORDER.filter((id) => selectedAgents.includes(id));

  if (activeAgents.length === 0) return null;

  const getConfig = (id: SecureXiAgentId): AgentScanConfig =>
    (scanMode?.per_agent?.[id] as AgentScanConfig | undefined) ?? DEFAULT_CONFIG;

  const updateConfig = (id: SecureXiAgentId, patch: Partial<AgentScanConfig>) => {
    const updated = { ...getConfig(id), ...patch };
    const newPerAgent = { ...(scanMode?.per_agent ?? {}), [id]: updated };
    // Global dry_run is true only if every agent is in dry_run mode
    const globalDryRun = activeAgents.every((aid) =>
      (newPerAgent[aid] as AgentScanConfig | undefined)?.mode !== "live"
    );
    onChange({
      ...(scanMode ?? { dry_run: true }),
      dry_run: globalDryRun,
      per_agent: newPerAgent,
    });
  };

  return (
    <div className="rounded-xl border border-border bg-card p-5 space-y-5">
      {/* Header */}
      <div className="flex items-start justify-between">
        <div>
          <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">
            Scanner Configuration
          </h3>
          <p className="text-xs text-muted-foreground mt-0.5">
            Set scan mode and options per execution agent. Live Mode performs real probes.
          </p>
        </div>
        <span className="text-[10px] text-red-600 dark:text-red-400 font-medium text-right max-w-[45%]">
          Used by:{" "}
          {activeAgents
            .map((id) => SECUREXI_AGENTS.find((a) => a.id === id)?.label ?? id)
            .join(", ")}
        </span>
      </div>

      {/* Per-agent cards */}
      <div className="space-y-3">
        {activeAgents.map((agentId) => {
          const def = AGENT_CONFIG_DEFS[agentId];
          const agentDef = SECUREXI_AGENTS.find((a) => a.id === agentId);
          const config = getConfig(agentId);
          const isLive = config.mode === "live";
          const Icon = SCANNER_ICONS[agentId] ?? Activity;

          return (
            <div
              key={agentId}
              className={cn(
                "rounded-lg border-2 p-4 space-y-4 transition-all",
                isLive
                  ? "border-orange-300 dark:border-orange-700 bg-orange-50/30 dark:bg-orange-950/20"
                  : "border-border bg-muted/10"
              )}
            >
              {/* Agent name row */}
              <div className="flex items-center gap-2.5">
                <div
                  className={cn(
                    "w-7 h-7 rounded-lg flex items-center justify-center flex-shrink-0",
                    isLive
                      ? "bg-orange-100 dark:bg-orange-900/40"
                      : "bg-red-100 dark:bg-red-900/30"
                  )}
                >
                  <Icon
                    className={cn(
                      "w-3.5 h-3.5",
                      isLive
                        ? "text-orange-600 dark:text-orange-400"
                        : "text-red-600 dark:text-red-400"
                    )}
                  />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold truncate">{agentDef?.label ?? agentId}</p>
                  <p className="text-[10px] text-muted-foreground">{agentDef?.estimatedTime}</p>
                </div>
                {isLive && (
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-orange-100 text-orange-700 dark:bg-orange-900/40 dark:text-orange-300 tracking-wide">
                    LIVE
                  </span>
                )}
              </div>

              {/* Scan Mode radio */}
              <div className="space-y-2">
                <Label className="text-xs text-muted-foreground uppercase tracking-wide">Scan Mode</Label>
                <div className="grid grid-cols-2 gap-2">
                  {/* Dry Run button — disabled when Live Mode is active */}
                  <button
                    type="button"
                    onClick={() => updateConfig(agentId, { mode: "dry_run" })}
                    disabled={isLive}
                    aria-pressed={!isLive}
                    className={cn(
                      "relative flex flex-col items-start rounded-lg border-2 px-3 py-2.5 text-left transition-all",
                      !isLive
                        ? "border-primary/70 bg-primary/5"
                        : "border-border bg-muted/20 opacity-40 cursor-not-allowed"
                    )}
                  >
                    {/* Radio dot */}
                    <div className="flex items-center gap-2 mb-1">
                      <div
                        className={cn(
                          "w-3.5 h-3.5 rounded-full border-2 flex items-center justify-center transition-colors",
                          !isLive ? "border-primary bg-primary" : "border-muted-foreground/30"
                        )}
                      >
                        {!isLive && <div className="w-1.5 h-1.5 rounded-full bg-white" />}
                      </div>
                      <span
                        className={cn(
                          "text-sm font-semibold",
                          !isLive ? "text-primary" : "text-muted-foreground"
                        )}
                      >
                        Dry Run
                      </span>
                    </div>
                    <span className="text-[10px] text-muted-foreground pl-5">
                      Synthetic · No probes
                    </span>
                  </button>

                  {/* Live Mode button — toggles off back to dry_run when already live */}
                  <button
                    type="button"
                    onClick={() => updateConfig(agentId, { mode: isLive ? "dry_run" : "live" })}
                    aria-pressed={isLive}
                    className={cn(
                      "relative flex flex-col items-start rounded-lg border-2 px-3 py-2.5 text-left transition-all",
                      isLive
                        ? "border-orange-500 bg-orange-50/60 dark:bg-orange-950/30"
                        : "border-border bg-background hover:border-orange-400/50"
                    )}
                  >
                    <div className="flex items-center gap-2 mb-1">
                      <div
                        className={cn(
                          "w-3.5 h-3.5 rounded-full border-2 flex items-center justify-center transition-colors",
                          isLive ? "border-orange-500 bg-orange-500" : "border-muted-foreground/30"
                        )}
                      >
                        {isLive && <div className="w-1.5 h-1.5 rounded-full bg-white" />}
                      </div>
                      <span
                        className={cn(
                          "text-sm font-semibold",
                          isLive ? "text-orange-600 dark:text-orange-400" : "text-foreground"
                        )}
                      >
                        Live Mode
                      </span>
                    </div>
                    <span className="text-[10px] text-muted-foreground pl-5">
                      Real probes · Active
                    </span>
                  </button>
                </div>
              </div>

              {/* Agent-specific options — only shown in Live Mode */}
              {isLive && def && def.fields.length > 0 && (
                <div className="space-y-3 pt-1 border-t border-orange-200/50 dark:border-orange-800/30">
                  <p className="text-[10px] font-medium text-orange-700 dark:text-orange-400 uppercase tracking-wide pt-1">
                    Live scan options
                  </p>
                  {def.fields.map((field) => (
                    <div key={field.key as string} className="space-y-1.5">
                      {field.type === "select" && (
                        <>
                          <Label className="text-xs">{field.label}</Label>
                          <Select
                            value={String(config[field.key as keyof AgentScanConfig] ?? "")}
                            onValueChange={(v) =>
                              updateConfig(agentId, {
                                [field.key]: field.key === "spider_depth" ? Number(v) : v,
                              })
                            }
                          >
                            <SelectTrigger className="h-8 text-xs">
                              <SelectValue placeholder="Select…" />
                            </SelectTrigger>
                            <SelectContent>
                              {field.options.map((opt) => (
                                <SelectItem key={opt.value} value={opt.value} className="text-xs">
                                  {opt.label}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          {field.description && (
                            <p className="text-[10px] text-muted-foreground flex items-start gap-1">
                              <Info className="w-3 h-3 mt-0.5 flex-shrink-0" />
                              {field.description}
                            </p>
                          )}
                        </>
                      )}
                      {field.type === "toggle" && (
                        <div className="flex items-center justify-between py-0.5">
                          <div className="space-y-0.5">
                            <p className="text-xs font-medium">{field.label}</p>
                            {field.description && (
                              <p className="text-[10px] text-muted-foreground">{field.description}</p>
                            )}
                          </div>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={Boolean(config[field.key as keyof AgentScanConfig])}
                            onClick={() =>
                              updateConfig(agentId, {
                                [field.key]: !config[field.key as keyof AgentScanConfig],
                              })
                            }
                            className={cn(
                              "relative inline-flex h-5 w-9 items-center rounded-full transition-colors focus:outline-none flex-shrink-0",
                              config[field.key as keyof AgentScanConfig]
                                ? "bg-orange-500"
                                : "bg-muted-foreground/30"
                            )}
                          >
                            <span
                              className={cn(
                                "inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform",
                                config[field.key as keyof AgentScanConfig]
                                  ? "translate-x-4"
                                  : "translate-x-1"
                              )}
                            />
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {/* Dry run info callout */}
              {!isLive && (
                <div className="flex items-start gap-1.5 text-[10px] text-muted-foreground bg-muted/40 rounded-md px-2.5 py-2">
                  <Info className="w-3 h-3 mt-0.5 flex-shrink-0" />
                  <span>
                    Dry run generates synthetic findings — no real probes or network requests are made.
                    Switch to <strong>Live Mode</strong> to perform actual scans.
                  </span>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Global live-mode warning */}
      {!activeAgents.every((id) => getConfig(id).mode === "dry_run") && (
        <div className="flex items-start gap-2 p-3 rounded-lg border border-orange-200 dark:border-orange-800 bg-orange-50/50 dark:bg-orange-950/20 text-xs text-orange-700 dark:text-orange-400">
          <Info className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" />
          <span>
            One or more agents are in <strong>Live Mode</strong>. Real HTTP probes will be sent to the
            target URL. Ensure you have authorisation to test this application.
          </span>
        </div>
      )}
    </div>
  );
}
