"use client";

import { useState } from "react";
import {
  Radar, Target, ScanLine, Globe, Bug, Package, Search,
  Shield, Zap, FileText, ListChecks, Info, AlertTriangle, ExternalLink,
  Lock, CheckCircle2,
  ChevronDown,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { isSecurityToolConfigured } from "@/modules/integrations/services/integration.service";
import type { SecurityToolId } from "@/modules/integrations/services/integration.service";
import type { SecureXiAgentId, SecureXiAgentDef } from "../types";
import { SECUREXI_AGENTS } from "../types";
import { ToolDetectionPanel } from "./ToolDetectionPanel";
import type { LucideIcon } from "lucide-react";

const AGENT_ICONS: Record<SecureXiAgentId, LucideIcon> = {
  asset_discovery: Radar,
  threat_modeling: Target,
  sast_dast_orchestration: ScanLine,
  api_vulnerability_testing: Globe,
  fuzzing_pentest_automation: Bug,
  dependency_cve_analysis: Package,
  recon: Search,
    sso_auth_executor: Lock,
    authenticated_api_testing: CheckCircle2,
  zap_scan: Zap,
  burp_scan: Shield,
  api_fuzz: Bug,
  findings_analysis: ListChecks,
  security_strategy: FileText,
  remediation_dashboarding: ListChecks,
};

// ─── Dependency helpers ───────────────────────────────────────────────────────

/** Check if all dependencies of an agent are currently selected. */
function depsAreMet(agent: SecureXiAgentDef, selected: SecureXiAgentId[]): boolean {
  if (!agent.dependsOn || agent.dependsOn.length === 0) return true;
  return agent.dependsOn.every((dep) => selected.includes(dep));
}

/** When selecting an agent, also select any missing dependencies. */
function withDependencies(id: SecureXiAgentId, current: SecureXiAgentId[]): SecureXiAgentId[] {
  const added = new Set(current);
  const addWithDeps = (agentId: SecureXiAgentId) => {
    added.add(agentId);
    const def = SECUREXI_AGENTS.find((a) => a.id === agentId);
    if (def?.dependsOn) {
      for (const dep of def.dependsOn) {
        if (!added.has(dep)) addWithDeps(dep);
      }
    }
  };
  addWithDeps(id);
  return Array.from(added);
}

/** When deselecting an agent, also deselect agents that depend on it. */
function withoutDependents(id: SecureXiAgentId, current: SecureXiAgentId[]): SecureXiAgentId[] {
  const removed = new Set<SecureXiAgentId>([id]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const agentId of current) {
      if (removed.has(agentId)) continue;
      const def = SECUREXI_AGENTS.find((a) => a.id === agentId);
      if (def?.dependsOn?.some((dep) => removed.has(dep))) {
        removed.add(agentId);
        changed = true;
      }
    }
  }
  return current.filter((a) => !removed.has(a));
}

// ─── Components ───────────────────────────────────────────────────────────────

interface AgentSelectorProps {
  selected: SecureXiAgentId[];
  onChange: (selected: SecureXiAgentId[]) => void;
  onContinue: () => void;
  onLoadSample: () => void;
  /** Called when the SSO quick-start email is confirmed, so the workspace can pre-fill credentials */
  onSsoInit?: (email: string) => void;
}

function IntegrationBadge({ toolId }: { toolId: "owasp-zap" | "burp-suite" | "nuclei" }) {
  const configured = isSecurityToolConfigured(toolId);
  return configured ? (
    <Badge variant="secondary" className="text-[10px] bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400 gap-0.5">
      Configured
    </Badge>
  ) : (
    <Badge variant="secondary" className="text-[10px] bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400 gap-0.5">
      <AlertTriangle className="w-2.5 h-2.5" />
      Not Configured
    </Badge>
  );
}

function AgentCard({
  agent,
  isSelected,
  disabled,
  disabledReason,
  onToggle,
}: {
  agent: SecureXiAgentDef;
  isSelected: boolean;
  disabled?: boolean;
  disabledReason?: string;
  onToggle: () => void;
}) {
  const Icon = AGENT_ICONS[agent.id];

  return (
    <button
      type="button"
      onClick={disabled ? undefined : onToggle}
      disabled={disabled}
      className={`text-left rounded-xl border-2 p-4 transition-all ${
        disabled
          ? "opacity-50 cursor-not-allowed border-border"
          : isSelected
          ? "border-red-500 bg-red-50/40 dark:bg-red-950/20"
          : "border-border hover:border-red-300 dark:hover:border-red-800"
      }`}
    >
      <div className="flex items-start gap-3">
        {/* Checkbox */}
        <div
          className={`mt-0.5 flex-shrink-0 w-5 h-5 rounded border-2 flex items-center justify-center transition-colors ${
            isSelected
              ? "bg-red-500 border-red-500"
              : "border-muted-foreground/40"
          }`}
        >
          {isSelected && (
            <svg className="w-3 h-3 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
            </svg>
          )}
        </div>

        <div className="flex-1 min-w-0 space-y-1.5">
          <div className="flex items-center gap-2 flex-wrap">
            <div className="w-7 h-7 rounded-lg bg-red-100 dark:bg-red-900/30 flex items-center justify-center">
              <Icon className="w-3.5 h-3.5 text-red-600 dark:text-red-400" />
            </div>
            <h3 className="text-sm font-semibold">{agent.label}</h3>
            {agent.requiresIntegration && (
              <IntegrationBadge toolId={agent.requiresIntegration} />
            )}
          </div>

          <p className="text-xs text-muted-foreground leading-relaxed">
            {agent.description}
          </p>

          <div className="flex items-center gap-3 text-[10px] text-muted-foreground">
            <span className="bg-muted rounded px-1.5 py-0.5">{agent.estimatedTime}</span>
            <span className="capitalize bg-muted rounded px-1.5 py-0.5">{agent.category}</span>
          </div>

          {disabled && disabledReason && (
            <p className="text-[10px] text-amber-600 dark:text-amber-400 mt-1">{disabledReason}</p>
          )}
        </div>
      </div>
    </button>
  );
}

export function AgentSelector({
  selected,
  onChange,
  onContinue,
  onLoadSample,
  onSsoInit,
}: AgentSelectorProps) {
  // SSO quick-start state
  const [ssoEnabled, setSsoEnabled] = useState(false);
  const [ssoEmail, setSsoEmail] = useState("");

  /** The full chain of agents needed for SSO authenticated testing */
  const SSO_AGENT_CHAIN: SecureXiAgentId[] = [
    "api_vulnerability_testing",
    "recon",
    "sso_auth_executor",
    "authenticated_api_testing",
  ];

  const handleSsoToggle = () => {
    const next = !ssoEnabled;
    setSsoEnabled(next);
    if (next) {
      // Auto-select the SSO agent chain, preserving existing selections
      let updated = [...selected];
      for (const id of SSO_AGENT_CHAIN) {
        updated = withDependencies(id, updated);
      }
      onChange(updated);
    } else {
      // Deselect SSO-specific agents (keep others)
      let updated = selected;
      for (const id of ["sso_auth_executor", "authenticated_api_testing"] as SecureXiAgentId[]) {
        updated = withoutDependents(id, updated);
      }
      onChange(updated);
      setSsoEmail("");
    }
  };

  const handleSsoEmailConfirm = () => {
    if (ssoEmail.trim() && onSsoInit) {
      onSsoInit(ssoEmail.trim());
    }
  };

  const toggle = (id: SecureXiAgentId) => {
    if (selected.includes(id)) {
      onChange(withoutDependents(id, selected));
    } else {
      onChange(withDependencies(id, selected));
    }
  };

  const advisoryAgents = SECUREXI_AGENTS.filter((a) => a.category === "advisory");
  const executionAgents = SECUREXI_AGENTS.filter((a) => a.category === "execution");
  const manualStrategyAgents = SECUREXI_AGENTS.filter(
    (a) => a.category === "strategy" && !a.auto,
  );

  // Execution agents are visible when their parent (api_vulnerability_testing) is selected OR SSO quick-start is on
  const showExecution = selected.includes("api_vulnerability_testing") || ssoEnabled;

  // Collect unique tool IDs required by currently selected execution agents
  const requiredTools = Array.from(
    new Set(
      selected
        .map((id) => SECUREXI_AGENTS.find((a) => a.id === id)?.requiresIntegration)
        .filter((t): t is SecurityToolId => !!t),
    ),
  );

  const selectAllAdvisory = () => {
    const ids = advisoryAgents.map((a) => a.id);
    const merged = new Set([...selected, ...ids]);
    onChange(Array.from(merged));
  };

  const selectAllExecution = () => {
    const ids = executionAgents.filter((a) => depsAreMet(a, selected)).map((a) => a.id);
    const merged = new Set([...selected, ...ids]);
    onChange(Array.from(merged));
  };

  // Check integration blockers
  const unconfiguredTools = selected
    .map((id) => SECUREXI_AGENTS.find((a) => a.id === id))
    .filter((a) => a?.requiresIntegration && !isSecurityToolConfigured(a.requiresIntegration!))
    .map((a) => a!);

  const hasIntegrationBlocker = unconfiguredTools.length > 0;

  // Auto agents info
  const hasExecution = selected.some(
    (id) => SECUREXI_AGENTS.find((a) => a.id === id)?.category === "execution",
  );
  const nonAutoCount = selected.filter(
    (id) => !SECUREXI_AGENTS.find((a) => a.id === id)?.auto,
  ).length;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold">Select security agents</h2>
          <p className="text-sm text-muted-foreground mt-0.5">
            Choose individual agents to run. Advisory agents analyse; execution agents actively scan.
          </p>
        </div>
        <Button variant="ghost" size="sm" onClick={onLoadSample}>
          Load Sample
        </Button>
      </div>

      {/* SSO Quick Start */}
      <div className={cn(
        "rounded-xl border p-4 space-y-3 transition-colors",
        ssoEnabled
          ? "border-blue-400 dark:border-blue-600 bg-blue-50/40 dark:bg-blue-950/20"
          : "border-border bg-card"
      )}>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-lg bg-blue-100 dark:bg-blue-900/30 flex items-center justify-center">
              <Lock className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
            </div>
            <div>
              <p className="text-sm font-semibold">SSO / Authenticated Testing</p>
              <p className="text-[11px] text-muted-foreground">
                Auto-selects the agents needed to test protected endpoints via OAuth, OIDC, SAML, or Basic Auth.
              </p>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={ssoEnabled}
            onClick={handleSsoToggle}
            className={cn(
              "relative inline-flex h-5 w-9 flex-shrink-0 items-center rounded-full transition-colors focus:outline-none",
              ssoEnabled ? "bg-blue-500" : "bg-muted-foreground/30"
            )}
          >
            <span
              className={cn(
                "inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform",
                ssoEnabled ? "translate-x-4" : "translate-x-1"
              )}
            />
          </button>
        </div>

        {ssoEnabled && (
          <div className="space-y-2 pt-1">
            <Label htmlFor="sso-quick-email" className="text-xs">
              SSO Username / Email
            </Label>
            <div className="flex gap-2">
              <Input
                id="sso-quick-email"
                type="email"
                placeholder="testuser@example.com"
                value={ssoEmail}
                onChange={(e) => setSsoEmail(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") { e.preventDefault(); handleSsoEmailConfirm(); }
                }}
                className="h-8 text-sm"
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-8 text-xs whitespace-nowrap"
                onClick={handleSsoEmailConfirm}
                disabled={!ssoEmail.trim()}
              >
                Apply
              </Button>
            </div>
            <p className="text-[10px] text-blue-600 dark:text-blue-400 flex items-center gap-1">
              <Info className="w-3 h-3 flex-shrink-0" />
              Adds: API Testing → Recon → SSO Auth Executor → Authenticated API Testing
            </p>
          </div>
        )}
      </div>

      {/* Advisory Agents */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">
            Advisory Agents
          </h3>
          <Button variant="ghost" size="sm" className="text-xs" onClick={selectAllAdvisory}>
            Select All
          </Button>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {advisoryAgents.map((agent) => {
            const met = depsAreMet(agent, selected);
            const depLabels = agent.dependsOn
              ?.filter((d) => !selected.includes(d))
              .map((d) => SECUREXI_AGENTS.find((a) => a.id === d)?.label ?? d);
            return (
              <AgentCard
                key={agent.id}
                agent={agent}
                isSelected={selected.includes(agent.id)}
                disabled={!met}
                disabledReason={!met ? `Requires: ${depLabels?.join(", ")}` : undefined}
                onToggle={() => toggle(agent.id)}
              />
            );
          })}
        </div>
      </div>

      {/* Execution Agents — shown only when api_vulnerability_testing is selected */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">
            Execution Agents (Live Scanning)
          </h3>
          {showExecution && (
            <Button variant="ghost" size="sm" className="text-xs" onClick={selectAllExecution}>
              Select All
            </Button>
          )}
        </div>
        {showExecution ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {executionAgents.map((agent) => (
              <AgentCard
                key={agent.id}
                agent={agent}
                isSelected={selected.includes(agent.id)}
                onToggle={() => toggle(agent.id)}
              />
            ))}
          </div>
        ) : (
          <div className="flex items-center gap-2 p-3.5 rounded-lg border border-dashed border-muted-foreground/30 text-xs text-muted-foreground">
            <ChevronDown className="w-3.5 h-3.5" />
            <span>Select <strong>API & Endpoint Vulnerability Testing</strong> above to unlock live scanning tools (ZAP, Burp Suite, API Fuzzing).</span>
          </div>
        )}
        {/* Tool detection panel — visible when execution agents with tool deps are selected */}
        {showExecution && requiredTools.length > 0 && (
          <ToolDetectionPanel
            requiredTools={requiredTools}
            onConfigured={() => {
              // Trigger a re-render so IntegrationBadge updates
              onChange([...selected]);
            }}
          />
        )}      </div>

      {/* Strategy (optional manual selection) */}
      {manualStrategyAgents.length > 0 && (
        <div className="space-y-3">
          <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">
            Strategy & Reporting
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {manualStrategyAgents.map((agent) => (
              <AgentCard
                key={agent.id}
                agent={agent}
                isSelected={selected.includes(agent.id)}
                onToggle={() => toggle(agent.id)}
              />
            ))}
          </div>
        </div>
      )}

      {/* Auto agents info */}
      <div className="flex items-start gap-2.5 p-3.5 rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50/50 dark:bg-blue-950/20 text-xs text-blue-700 dark:text-blue-300">
        <Info className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" />
        <div className="space-y-1">
          {hasExecution && (
            <p><strong>Findings Analysis</strong> will run automatically to deduplicate and correlate scan results.</p>
          )}
          {nonAutoCount >= 2 && (
            <p><strong>Remediation Dashboarding</strong> runs automatically when 2+ agents are selected.</p>
          )}
          {!hasExecution && nonAutoCount < 2 && (
            <p>Select at least one agent to continue. Auto agents are added based on your selection.</p>
          )}
        </div>
      </div>

      {/* Integration warnings */}
      {unconfiguredTools.length > 0 && (
        <div className="rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50/50 dark:bg-amber-950/20 p-3.5 space-y-2">
          {unconfiguredTools.map((agent) => (
            <div key={agent.id} className="flex items-center justify-between text-xs text-amber-700 dark:text-amber-400">
              <span className="flex items-center gap-2">
                <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0" />
                <strong>{agent.label}</strong> requires {agent.requiresIntegration === "owasp-zap" ? "OWASP ZAP" : "Burp Suite"} to be configured.
              </span>
              <a
                href="/integrations"
                className="flex items-center gap-1 font-medium hover:underline"
              >
                Go to Integrations <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          ))}
        </div>
      )}

      <Button
        size="lg"
        className="w-full bg-red-600 hover:bg-red-700 text-white"
        disabled={selected.length === 0 || hasIntegrationBlocker}
        onClick={onContinue}
      >
        Continue to Configuration
      </Button>

      {selected.length === 0 && (
        <p className="text-xs text-center text-muted-foreground">
          Select at least one agent to continue
        </p>
      )}
      {selected.length > 0 && hasIntegrationBlocker && (
        <p className="text-xs text-center text-amber-600">
          Configure required integrations or deselect blocked agents to continue
        </p>
      )}
    </div>
  );
}
