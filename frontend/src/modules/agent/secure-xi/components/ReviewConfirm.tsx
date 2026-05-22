"use client";

import { Check, X, Info, AlertTriangle, ShieldAlert, Edit2, ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { hasLLMConfigured } from "@/modules/integrations/services/integration.service";
import { isSecurityToolConfigured } from "@/modules/integrations/services/integration.service";
import type { SecureXiInput, SecureXiAgentId, WizardStep } from "../types";
import { SECUREXI_AGENTS, resolveAgents } from "../types";

interface ReviewConfirmProps {
  form: SecureXiInput;
  selectedAgents: SecureXiAgentId[];
  onNavigate: (step: WizardStep) => void;
  onRun: () => void;
}

function ReviewCard({
  title,
  onEdit,
  children,
}: {
  title: string;
  onEdit: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-xl border border-border bg-card overflow-hidden">
      <div className="flex items-center justify-between px-4 py-3 bg-muted/30 border-b border-border">
        <h3 className="text-sm font-semibold">{title}</h3>
        <button
          type="button"
          onClick={onEdit}
          className="flex items-center gap-1 text-xs text-muted-foreground hover:text-red-600 transition-colors"
        >
          <Edit2 className="w-3 h-3" />
          Edit
        </button>
      </div>
      <div className="px-4 py-3 text-sm space-y-1.5">{children}</div>
    </div>
  );
}

function ValidationItem({
  ok,
  info,
  children,
}: {
  ok?: boolean;
  info?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-start gap-2 text-xs">
      {ok !== undefined ? (
        ok ? (
          <Check className="w-3.5 h-3.5 mt-0.5 text-green-500 flex-shrink-0" />
        ) : (
          <X className="w-3.5 h-3.5 mt-0.5 text-destructive flex-shrink-0" />
        )
      ) : (
        <Info className="w-3.5 h-3.5 mt-0.5 text-blue-500 flex-shrink-0" />
      )}
      <span className={ok === false ? "text-destructive" : info ? "text-blue-700 dark:text-blue-400" : "text-muted-foreground"}>
        {children}
      </span>
    </div>
  );
}

export function ReviewConfirm({
  form,
  selectedAgents,
  onNavigate,
  onRun,
}: ReviewConfirmProps) {
  const finalAgents = resolveAgents(selectedAgents);
  const llmConfigured = hasLLMConfigured();

  // Group selected agents by category
  const advisory = selectedAgents.filter((id) => SECUREXI_AGENTS.find((a) => a.id === id)?.category === "advisory");
  const execution = selectedAgents.filter((id) => SECUREXI_AGENTS.find((a) => a.id === id)?.category === "execution");
  const strategy = selectedAgents.filter((id) => SECUREXI_AGENTS.find((a) => a.id === id)?.category === "strategy" && !SECUREXI_AGENTS.find((a) => a.id === id)?.auto);
  const autoAgents = finalAgents.filter((id) => !selectedAgents.includes(id as SecureXiAgentId));

  // Integration checks
  const integrationIssues = selectedAgents
    .map((id) => SECUREXI_AGENTS.find((a) => a.id === id))
    .filter((a) => a?.requiresIntegration && !isSecurityToolConfigured(a.requiresIntegration!))
    .map((a) => a!);

  const hasBlockers =
    !llmConfigured ||
    !form.application_name.trim() ||
    integrationIssues.length > 0;

  // Build SAST ruleset hint from languages
  const sastRulesets: string[] = [];
  if (form.tech_stack.languages.some((l) => ["python", "fastapi", "django"].includes(l.toLowerCase()))) {
    sastRulesets.push("python_secure_coding");
  }
  if (form.tech_stack.languages.some((l) => ["javascript", "typescript", "node", "react"].includes(l.toLowerCase()))) {
    sastRulesets.push("js_ts_secure_coding");
  }
  if (form.tech_stack.languages.some((l) => ["java", "kotlin", "spring"].includes(l.toLowerCase()))) {
    sastRulesets.push("jvm_secure_coding");
  }
  if (sastRulesets.length === 0 && selectedAgents.includes("sast_dast_orchestration")) {
    sastRulesets.push("generic_secure_coding");
  }

  const getLabel = (id: string) => SECUREXI_AGENTS.find((a) => a.id === id)?.label ?? id;

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-lg font-semibold">Review your configuration</h2>
        <p className="text-sm text-muted-foreground mt-0.5">
          Verify everything looks correct before running the analysis.
        </p>
      </div>

      {/* Selected Agents */}
      <ReviewCard title="Selected Agents" onEdit={() => onNavigate("agents")}>
        <div className="space-y-3">
          {advisory.length > 0 && (
            <div className="space-y-1">
              <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Advisory</p>
              {advisory.map((id) => (
                <div key={id} className="flex items-center gap-2">
                  <Check className="w-3.5 h-3.5 text-green-500" />
                  <span className="text-sm">{getLabel(id)}</span>
                </div>
              ))}
            </div>
          )}
          {execution.length > 0 && (
            <div className="space-y-1">
              <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Execution</p>
              {execution.map((id) => {
                const agent = SECUREXI_AGENTS.find((a) => a.id === id);
                const configured = agent?.requiresIntegration ? isSecurityToolConfigured(agent.requiresIntegration) : true;
                return (
                  <div key={id} className="flex items-center gap-2">
                    {configured ? (
                      <Check className="w-3.5 h-3.5 text-green-500" />
                    ) : (
                      <X className="w-3.5 h-3.5 text-destructive" />
                    )}
                    <span className="text-sm">{getLabel(id)}</span>
                    {!configured && (
                      <Badge variant="destructive" className="text-[10px]">Integration required</Badge>
                    )}
                  </div>
                );
              })}
            </div>
          )}
          {strategy.length > 0 && (
            <div className="space-y-1">
              <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Strategy</p>
              {strategy.map((id) => (
                <div key={id} className="flex items-center gap-2">
                  <Check className="w-3.5 h-3.5 text-green-500" />
                  <span className="text-sm">{getLabel(id)}</span>
                </div>
              ))}
            </div>
          )}
          {autoAgents.length > 0 && (
            <div className="space-y-1">
              <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Auto-added</p>
              {autoAgents.map((id) => (
                <div key={id} className="flex items-center gap-2 text-muted-foreground">
                  <Check className="w-3.5 h-3.5" />
                  <span className="text-sm">{getLabel(id)}</span>
                  <Badge variant="secondary" className="text-[10px]">auto</Badge>
                </div>
              ))}
            </div>
          )}
          <div className="pt-2 border-t border-border text-xs text-muted-foreground">
            {finalAgents.length} agents will run
          </div>
        </div>
      </ReviewCard>

      {/* Application */}
      <ReviewCard title="Application" onEdit={() => onNavigate("configure")}>
        <div className="grid grid-cols-2 gap-x-6 gap-y-1">
          <p><span className="text-muted-foreground">Name:</span> {form.application_name}</p>
          <p><span className="text-muted-foreground">Type:</span> {form.artifact_type.replace("_", " ")}</p>
        </div>
        {form.app_url && (
          <p className="text-muted-foreground mt-1">URL: <span className="text-foreground font-mono text-xs">{form.app_url}</span></p>
        )}
        {form.summary && (
          <p className="text-muted-foreground mt-1">Summary: <span className="text-foreground">{form.summary}</span></p>
        )}
        {form.acceptance_criteria.length > 0 && (
          <p className="text-muted-foreground">{form.acceptance_criteria.length} acceptance criteria defined</p>
        )}
      </ReviewCard>

      {/* Services & APIs */}
      {(form.services.length > 0 || form.api_inventory.length > 0 || form.tags.length > 0) && (
        <ReviewCard title="Services & APIs" onEdit={() => onNavigate("configure")}>
          {form.services.length > 0 && (
            <p><span className="text-muted-foreground">Services:</span> {form.services.join(", ")}</p>
          )}
          {form.api_inventory.length > 0 && (
            <p><span className="text-muted-foreground">Endpoints:</span> {form.api_inventory.join(", ")}</p>
          )}
          {form.tags.length > 0 && (
            <p><span className="text-muted-foreground">Tags:</span> {form.tags.join(", ")}</p>
          )}
        </ReviewCard>
      )}

      {/* Tech Stack */}
      {(form.tech_stack.languages.length > 0 || form.tech_stack.frameworks.length > 0) && (
        <ReviewCard title="Tech Stack" onEdit={() => onNavigate("configure")}>
          <div className="flex flex-wrap gap-x-6 gap-y-1">
            {form.tech_stack.languages.length > 0 && (
              <p><span className="text-muted-foreground">Languages:</span> {form.tech_stack.languages.join(", ")}</p>
            )}
            {form.tech_stack.frameworks.length > 0 && (
              <p><span className="text-muted-foreground">Frameworks:</span> {form.tech_stack.frameworks.join(", ")}</p>
            )}
            {form.tech_stack.infra.length > 0 && (
              <p><span className="text-muted-foreground">Infra:</span> {form.tech_stack.infra.join(", ")}</p>
            )}
            {form.tech_stack.auth.length > 0 && (
              <p><span className="text-muted-foreground">Auth:</span> {form.tech_stack.auth.join(", ")}</p>
            )}
          </div>
        </ReviewCard>
      )}

      {/* Security Context */}
      <ReviewCard title="Security Context" onEdit={() => onNavigate("configure")}>
        <div className="grid grid-cols-2 gap-x-6 gap-y-1">
          <p><span className="text-muted-foreground">Classification:</span> <span className="capitalize">{form.security_context.data_classification}</span></p>
          <p><span className="text-muted-foreground">Criticality:</span> <span className="capitalize">{form.security_context.business_criticality}</span></p>
          <p><span className="text-muted-foreground">Environment:</span> <span className="capitalize">{form.security_context.deployment_env}</span></p>
          <p>
            <span className="text-muted-foreground">Internet Exposed:</span>{" "}
            {form.security_context.internet_exposed ? (
              <span className="text-red-600 dark:text-red-400 font-medium">Yes</span>
            ) : (
              "No"
            )}
          </p>
        </div>
      </ReviewCard>

      {/* Validation */}
      <div className="rounded-xl border border-border bg-card p-4 space-y-2">
        <h3 className="text-sm font-semibold mb-2">Pre-flight Check</h3>
        <ValidationItem ok={!!form.application_name.trim()}>
          Application name provided
        </ValidationItem>
        <ValidationItem ok={llmConfigured}>
          {llmConfigured
            ? "LLM provider configured"
            : "No LLM provider configured — go to Integrations"}
        </ValidationItem>
        {integrationIssues.length > 0 && integrationIssues.map((agent) => (
          <ValidationItem key={agent.id} ok={false}>
            {agent.label} requires {agent.requiresIntegration === "owasp-zap" ? "OWASP ZAP" : "Burp Suite"} —{" "}
            <a href="/integrations" className="underline inline-flex items-center gap-0.5">
              Configure <ExternalLink className="w-3 h-3" />
            </a>
          </ValidationItem>
        ))}
        {integrationIssues.length === 0 && execution.length > 0 && (
          <ValidationItem ok={true}>All required scan tools configured</ValidationItem>
        )}
        {form.api_inventory.length > 0 && (
          <ValidationItem info>
            {form.api_inventory.length} API endpoint{form.api_inventory.length > 1 ? "s" : ""} will be tested for OWASP API Top 10
          </ValidationItem>
        )}
        {sastRulesets.length > 0 && selectedAgents.includes("sast_dast_orchestration") && (
          <ValidationItem info>
            SAST rulesets: {sastRulesets.join(", ")}
          </ValidationItem>
        )}
      </div>

      {/* Actions */}
      <div className="flex items-center justify-between pt-2">
        <Button variant="outline" onClick={() => onNavigate("configure")}>
          Back
        </Button>
        <Button
          size="lg"
          className="bg-red-600 hover:bg-red-700 text-white px-8"
          disabled={hasBlockers}
          onClick={onRun}
        >
          <ShieldAlert className="w-4 h-4 mr-2" />
          Run Security Analysis
        </Button>
      </div>
    </div>
  );
}
