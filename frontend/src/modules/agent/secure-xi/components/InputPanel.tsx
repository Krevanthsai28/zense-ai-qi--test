"use client";

import { useState, useMemo, useCallback } from "react";
import { Plus, X, ChevronDown, ChevronRight, Info, AlertTriangle, ExternalLink, PenLine, FileUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import type {
  SecureXiInput,
  ArtifactType,
  DataClassification,
  BusinessCriticality,
  DeploymentEnv,
  SecureXiAgentId,
  InputFieldKey,
  SsoCredentials,
} from "../types";
import { SECUREXI_AGENTS, getRequiredFields } from "../types";
import { FileImportSection } from "./FileImportSection";
import { ScannerConfigPanel } from "./ScannerConfigPanel";

interface InputPanelProps {
  form: SecureXiInput;
  onChange: (form: SecureXiInput) => void;
  selectedAgents: SecureXiAgentId[];
  onBack: () => void;
  onContinue: () => void;
}

function TagInput({
  label,
  placeholder,
  values,
  onChange,
  error,
}: {
  label: string;
  placeholder: string;
  values: string[];
  onChange: (v: string[]) => void;
  error?: string;
}) {
  const [draft, setDraft] = useState("");

  const add = () => {
    const trimmed = draft.trim();
    if (trimmed && !values.includes(trimmed)) {
      onChange([...values, trimmed]);
    }
    setDraft("");
  };

  const remove = (i: number) => onChange(values.filter((_, idx) => idx !== i));

  return (
    <div className="space-y-1.5">
      <Label>{label}</Label>
      <div className="flex gap-2">
        <Input
          value={draft}
          placeholder={placeholder}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add();
            }
          }}
          className={error ? "border-destructive" : ""}
        />
        <Button type="button" variant="outline" size="sm" onClick={add}>
          <Plus className="w-3.5 h-3.5" />
        </Button>
      </div>
      {values.length > 0 && (
        <div className="flex flex-wrap gap-1.5 mt-1.5">
          {values.map((v, i) => (
            <span
              key={i}
              className="inline-flex items-center gap-1 text-xs bg-muted rounded-full px-2.5 py-0.5"
            >
              {v}
              <button type="button" onClick={() => remove(i)} className="transition-colors">
                <X className="w-3 h-3 text-muted-foreground hover:text-destructive" />
              </button>
            </span>
          ))}
        </div>
      )}
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}

function RelevanceBadge({ labels }: { labels: string[] }) {
  return (
    <span className="text-[10px] text-red-600 dark:text-red-400 font-medium">
      Used by: {labels.join(", ")}
    </span>
  );
}

function SectionCard({
  title,
  relevance,
  children,
}: {
  title: string;
  relevance?: string[];
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-xl border border-border bg-card p-5 space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">
          {title}
        </h3>
        {relevance && relevance.length > 0 && <RelevanceBadge labels={relevance} />}
      </div>
      {children}
    </div>
  );
}

type SourceMode = "manual" | "import";

export function InputPanel({
  form,
  onChange,
  selectedAgents,
  onBack,
  onContinue,
}: InputPanelProps) {
  const [sourceMode, setSourceMode] = useState<SourceMode>("manual");
  const [importApplied, setImportApplied] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [touched, setTouched] = useState<Set<string>>(new Set());

  /** Merge imported data into the current form (non-destructive: only overwrites non-empty fields) */
  const handleImportApply = useCallback((data: Partial<SecureXiInput>) => {
    const merged = { ...form };
    for (const [key, value] of Object.entries(data)) {
      if (value === undefined || value === null) continue;
      if (typeof value === "string" && !value.trim()) continue;
      if (Array.isArray(value) && value.length === 0) continue;

      if (key === "tech_stack" && typeof value === "object") {
        const ts = value as SecureXiInput["tech_stack"];
        merged.tech_stack = {
          languages: ts.languages?.length ? ts.languages : merged.tech_stack.languages,
          frameworks: ts.frameworks?.length ? ts.frameworks : merged.tech_stack.frameworks,
          infra: ts.infra?.length ? ts.infra : merged.tech_stack.infra,
          auth: ts.auth?.length ? ts.auth : merged.tech_stack.auth,
        };
      } else if (key === "security_context" && typeof value === "object") {
        merged.security_context = { ...merged.security_context, ...(value as SecureXiInput["security_context"]) };
      } else {
        (merged as Record<string, unknown>)[key] = value;
      }
    }
    onChange(merged);
    setImportApplied(true);
    setSourceMode("manual"); // Switch to manual view to show filled fields
  }, [form, onChange]);

  const markTouched = (field: string) =>
    setTouched((prev) => new Set([...prev, field]));

  const set = <K extends keyof SecureXiInput>(key: K, value: SecureXiInput[K]) =>
    onChange({ ...form, [key]: value });

  const setTech = <K extends keyof SecureXiInput["tech_stack"]>(key: K, value: string[]) =>
    onChange({ ...form, tech_stack: { ...form.tech_stack, [key]: value } });

  const setSec = <K extends keyof SecureXiInput["security_context"]>(
    key: K,
    value: SecureXiInput["security_context"][K],
  ) => onChange({ ...form, security_context: { ...form.security_context, [key]: value } });

  // Compute which fields are needed
  const requiredFields = useMemo(() => getRequiredFields(selectedAgents), [selectedAgents]);
  const has = (field: InputFieldKey) => requiredFields.has(field);

  // Agent label helpers
  const agentLabels = (ids: SecureXiAgentId[]) =>
    ids
      .filter((id) => selectedAgents.includes(id))
      .map((id) => SECUREXI_AGENTS.find((a) => a.id === id)?.label ?? id);

  // Check if any execution agent is selected
  const hasExecution = selectedAgents.some(
    (id) => SECUREXI_AGENTS.find((a) => a.id === id)?.category === "execution",
  );

  // ── Validation ──────────────────────────────────────────────────────────────
  const errors: Record<string, string> = {};

  if (!form.application_name.trim()) {
    errors.application_name = "Application name is required";
  }

  if ((has("app_url") || hasExecution) && !form.app_url?.trim()) {
    errors.app_url = "Target URL is required for execution and API testing agents";
  } else if (form.app_url?.trim()) {
    try {
      new URL(form.app_url);
    } catch {
      errors.app_url = "Must be a valid URL (e.g. https://api.example.com)";
    }
  }

  if (
    selectedAgents.includes("api_vulnerability_testing") &&
    form.api_inventory.length === 0
  ) {
    errors.api_inventory = "At least one API endpoint is required for API Vulnerability Testing";
  }

  if (selectedAgents.includes("security_strategy") && !form.description.trim()) {
    errors.description = "Description is required for Security Strategy";
  }

  const hasBlockingErrors =
    !!errors.application_name || !!errors.app_url || !!errors.api_inventory;

  // ── Contextual warnings ─────────────────────────────────────────────────────
  const warnings: string[] = [];
  if (has("api_inventory") && form.api_inventory.length === 0 && !errors.api_inventory) {
    warnings.push("No API endpoints provided — asset discovery and testing will have limited scope.");
  }
  if (has("tech_stack") && selectedAgents.includes("sast_dast_orchestration") && form.tech_stack.languages.length === 0) {
    warnings.push("No languages specified — SAST will use generic rulesets only.");
  }
  if (has("tech_stack") && selectedAgents.includes("threat_modeling") && form.tech_stack.auth.length === 0) {
    warnings.push("No auth mechanisms — Threat Modeling will flag authentication as undefined.");
  }
  if (
    form.security_context.internet_exposed &&
    ["confidential", "restricted"].includes(form.security_context.data_classification)
  ) {
    warnings.push("Internet-exposed + confidential data triggers elevated threat analysis.");
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold">Configure your application details</h2>
        <p className="text-sm text-muted-foreground mt-0.5">
          Fill in manually, import a JSON file, or upload a document to auto-populate fields.
        </p>
      </div>

      {/* Source mode toggle */}
      <div className="flex gap-2">
        <Button
          variant={sourceMode === "manual" ? "default" : "outline"}
          size="sm"
          className={sourceMode === "manual" ? "bg-red-600 hover:bg-red-700 text-white" : ""}
          onClick={() => setSourceMode("manual")}
        >
          <PenLine className="w-3.5 h-3.5 mr-1.5" />
          Manual Entry
        </Button>
        <Button
          variant={sourceMode === "import" ? "default" : "outline"}
          size="sm"
          className={sourceMode === "import" ? "bg-red-600 hover:bg-red-700 text-white" : ""}
          onClick={() => setSourceMode("import")}
        >
          <FileUp className="w-3.5 h-3.5 mr-1.5" />
          Import File
        </Button>
        {importApplied && sourceMode === "manual" && (
          <span className="flex items-center gap-1 text-xs text-green-600 dark:text-green-400 ml-2">
            <Info className="w-3 h-3" />
            Fields populated from imported file — review and adjust below
          </span>
        )}
      </div>

      {/* File import section */}
      {sourceMode === "import" && (
        <FileImportSection selectedAgents={selectedAgents} onApply={handleImportApply} />
      )}

      {/* Manual entry fields — always shown in manual mode, hidden in import mode */}
      {sourceMode === "manual" && (
      <>

      {/* Application Info — always shown */}
      <SectionCard title="Application Info" relevance={["All agents"]}>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <Label htmlFor="app-name">Application Name *</Label>
            <Input
              id="app-name"
              placeholder="e.g. PaymentsAPI"
              value={form.application_name}
              onChange={(e) => set("application_name", e.target.value)}
              onBlur={() => markTouched("application_name")}
              className={touched.has("application_name") && errors.application_name ? "border-destructive" : ""}
            />
            {touched.has("application_name") && errors.application_name && (
              <p className="text-xs text-destructive">{errors.application_name}</p>
            )}
          </div>
          {has("artifact_type") && (
            <div className="space-y-1.5">
              <Label htmlFor="artifact-type">Artifact Type</Label>
              <Select
                value={form.artifact_type}
                onValueChange={(v) => set("artifact_type", v as ArtifactType)}
              >
                <SelectTrigger id="artifact-type">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="api">API</SelectItem>
                  <SelectItem value="web_app">Web App</SelectItem>
                  <SelectItem value="mobile_app">Mobile App</SelectItem>
                  <SelectItem value="microservice">Microservice</SelectItem>
                  <SelectItem value="data_pipeline">Data Pipeline</SelectItem>
                  <SelectItem value="unknown">Unknown</SelectItem>
                </SelectContent>
              </Select>
            </div>
          )}
        </div>

        {has("summary") && (
          <div className="space-y-1.5">
            <Label htmlFor="summary">Feature Summary</Label>
            <Input
              id="summary"
              placeholder="e.g. Implement OAuth 2.0 login for Payments API"
              value={form.summary}
              onChange={(e) => set("summary", e.target.value)}
            />
          </div>
        )}

        {has("description") && (
          <div className="space-y-1.5">
            <Label htmlFor="description">
              Description {selectedAgents.includes("security_strategy") ? "*" : ""}
            </Label>
            <textarea
              id="description"
              rows={3}
              placeholder="Detailed description of the feature or system…"
              className={`w-full rounded-lg border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/50 resize-none ${
                touched.has("description") && errors.description ? "border-destructive" : "border-border"
              }`}
              value={form.description}
              onChange={(e) => set("description", e.target.value)}
              onBlur={() => markTouched("description")}
            />
            {touched.has("description") && errors.description && (
              <p className="text-xs text-destructive">{errors.description}</p>
            )}
          </div>
        )}

        {has("acceptance_criteria") && (
          <TagInput
            label="Acceptance Criteria"
            placeholder="Add a criterion and press Enter"
            values={form.acceptance_criteria}
            onChange={(v) => set("acceptance_criteria", v)}
          />
        )}
      </SectionCard>

      {/* Target URL — for execution agents and API testing */}
      {(has("app_url") || hasExecution) && (
        <SectionCard
          title="Target URL"
          relevance={agentLabels([
            "api_vulnerability_testing", "fuzzing_pentest_automation",
            "recon", "zap_scan", "burp_scan", "api_fuzz",
            "sso_auth_executor", "authenticated_api_testing",
          ])}
        >
          <div className="space-y-1.5">
            <Label htmlFor="app-url">Application URL *</Label>
            <Input
              id="app-url"
              type="url"
              placeholder="https://api.example.com"
              value={form.app_url ?? ""}
              onChange={(e) => set("app_url", e.target.value)}
              onBlur={() => markTouched("app_url")}
              className={touched.has("app_url") && errors.app_url ? "border-destructive" : ""}
            />
            {touched.has("app_url") && errors.app_url && (
              <p className="text-xs text-destructive">{errors.app_url}</p>
            )}
            <p className="text-[10px] text-muted-foreground flex items-center gap-1">
              <Info className="w-3 h-3" />
              The base URL of the application to scan. Execution agents will probe this URL.
            </p>
          </div>
        </SectionCard>
      )}

      {/* Authentication — SSO credentials for authenticated testing */}
      {(has("app_url") || hasExecution) && (
        <SectionCard
          title="Authentication"
          relevance={agentLabels(["sso_auth_executor", "authenticated_api_testing"])}
        >
          <div className="space-y-3">
            {/* SSO toggle */}
            <div className="flex items-center justify-between p-3 rounded-lg border border-border bg-muted/30">
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  role="switch"
                  aria-checked={form.sso_credentials?.enabled ?? false}
                  onClick={() =>
                    set("sso_credentials", {
                      ...(form.sso_credentials ?? { enabled: false }),
                      enabled: !(form.sso_credentials?.enabled ?? false),
                    })
                  }
                  className={cn(
                    "relative inline-flex h-5 w-9 items-center rounded-full transition-colors focus:outline-none",
                    form.sso_credentials?.enabled ? "bg-blue-500" : "bg-muted-foreground/30"
                  )}
                >
                  <span
                    className={cn(
                      "inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform",
                      form.sso_credentials?.enabled ? "translate-x-4" : "translate-x-1"
                    )}
                  />
                </button>
                <span className="text-sm font-medium">Enable SSO / Authenticated Testing</span>
              </div>
              <span
                className={cn(
                  "text-[10px] font-medium px-1.5 py-0.5 rounded",
                  form.sso_credentials?.enabled
                    ? "bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300"
                    : "bg-muted text-muted-foreground"
                )}
              >
                {form.sso_credentials?.enabled ? "Enabled" : "Disabled"}
              </span>
            </div>

            {/* SSO credential fields — shown when toggle is on */}
            {form.sso_credentials?.enabled && (
              <div className="space-y-3 p-4 rounded-lg bg-blue-50/30 dark:bg-blue-950/20 border border-blue-200/50 dark:border-blue-800/50">
                <p className="text-xs text-blue-700 dark:text-blue-300 font-medium flex items-center gap-1.5">
                  <Info className="w-3 h-3 flex-shrink-0" />
                  Credentials used to authenticate and test protected endpoints
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="idp-type">IdP Type</Label>
                    <Select
                      value={form.sso_credentials?.idp_type ?? "oauth2"}
                      onValueChange={(v) =>
                        set("sso_credentials", {
                          ...(form.sso_credentials ?? { enabled: true }),
                          idp_type: v as SsoCredentials["idp_type"],
                        })
                      }
                    >
                      <SelectTrigger id="idp-type">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="oauth2">OAuth 2.0 (Auto-detect)</SelectItem>
                        <SelectItem value="oauth2_password_grant">OAuth 2.0 (Password Grant)</SelectItem>
                        <SelectItem value="oauth2_implicit">OAuth 2.0 (Implicit Flow)</SelectItem>
                        <SelectItem value="oidc">OpenID Connect (OIDC)</SelectItem>
                        <SelectItem value="saml2">SAML 2.0</SelectItem>
                        <SelectItem value="basic_auth">HTTP Basic Auth</SelectItem>
                        <SelectItem value="auth0">Auth0</SelectItem>
                        <SelectItem value="okta">Okta</SelectItem>
                        <SelectItem value="keycloak">Keycloak</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="idp-username">Username</Label>
                    <Input
                      id="idp-username"
                      type="email"
                      placeholder="test@example.com"
                      value={form.sso_credentials?.username ?? ""}
                      onChange={(e) =>
                        set("sso_credentials", {
                          ...(form.sso_credentials ?? { enabled: true }),
                          username: e.target.value,
                        })
                      }
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="idp-password">Password</Label>
                    <Input
                      id="idp-password"
                      type="password"
                      placeholder="••••••••"
                      value={form.sso_credentials?.password ?? ""}
                      onChange={(e) =>
                        set("sso_credentials", {
                          ...(form.sso_credentials ?? { enabled: true }),
                          password: e.target.value,
                        })
                      }
                    />
                  </div>
                  {["oauth2_password_grant", "oauth2_implicit", "oidc", "auth0", "okta", "keycloak"].includes(
                    form.sso_credentials?.idp_type ?? ""
                  ) && (
                    <>
                      <div className="space-y-1.5">
                        <Label htmlFor="oauth-url">OAuth/OIDC Authorize URL</Label>
                        <Input
                          id="oauth-url"
                          type="url"
                          placeholder="https://idp.example.com/oauth/authorize"
                          value={form.sso_credentials?.oauth_authorize_url ?? ""}
                          onChange={(e) =>
                            set("sso_credentials", {
                              ...(form.sso_credentials ?? { enabled: true }),
                              oauth_authorize_url: e.target.value,
                            })
                          }
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="token-url">Token Endpoint URL</Label>
                        <Input
                          id="token-url"
                          type="url"
                          placeholder="https://idp.example.com/oauth/token"
                          value={form.sso_credentials?.token_url ?? ""}
                          onChange={(e) =>
                            set("sso_credentials", {
                              ...(form.sso_credentials ?? { enabled: true }),
                              token_url: e.target.value,
                            })
                          }
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="client-id">Client ID</Label>
                        <Input
                          id="client-id"
                          placeholder="abc123xyz"
                          value={form.sso_credentials?.client_id ?? ""}
                          onChange={(e) =>
                            set("sso_credentials", {
                              ...(form.sso_credentials ?? { enabled: true }),
                              client_id: e.target.value,
                            })
                          }
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="client-secret">Client Secret</Label>
                        <Input
                          id="client-secret"
                          type="password"
                          placeholder="••••••••"
                          value={form.sso_credentials?.client_secret ?? ""}
                          onChange={(e) =>
                            set("sso_credentials", {
                              ...(form.sso_credentials ?? { enabled: true }),
                              client_secret: e.target.value,
                            })
                          }
                        />
                      </div>
                    </>
                  )}
                </div>
                <p className="text-[10px] text-blue-600 dark:text-blue-400 flex items-start gap-1">
                  <Info className="w-3 h-3 mt-0.5 flex-shrink-0" />
                  Credentials are encrypted in transit and at rest. Used only for authentication testing.
                </p>
              </div>
            )}

            {!form.sso_credentials?.enabled && (
              <p className="text-[10px] text-muted-foreground flex items-center gap-1">
                <Info className="w-3 h-3" />
                Enable to test authenticated API endpoints using OAuth / SAML / Basic Auth credentials.
              </p>
            )}
          </div>
        </SectionCard>
      )}

      {/* Per-agent Scanner Configuration */}
      {hasExecution && (
        <ScannerConfigPanel
          selectedAgents={selectedAgents}
          scanMode={form.scan_mode}
          onChange={(sm) => set("scan_mode", sm)}
        />
      )}

      {/* Services & APIs */}
      {(has("services") || has("api_inventory") || has("tags")) && (
        <SectionCard
          title="Services & API Inventory"
          relevance={agentLabels([
            "asset_discovery", "threat_modeling", "api_vulnerability_testing", "api_fuzz",
          ])}
        >
          {has("services") && (
            <TagInput
              label="Services"
              placeholder="e.g. AuthService"
              values={form.services}
              onChange={(v) => set("services", v)}
            />
          )}
          {has("api_inventory") && (
            <TagInput
              label="API Endpoints"
              placeholder="e.g. /v1/auth/login"
              values={form.api_inventory}
              onChange={(v) => set("api_inventory", v)}
              error={touched.has("api_inventory") ? errors.api_inventory : undefined}
            />
          )}
          {has("tags") && (
            <TagInput
              label="Labels / Tags"
              placeholder="e.g. pci, internet-exposed"
              values={form.tags}
              onChange={(v) => set("tags", v)}
            />
          )}
          <p className="text-[10px] text-muted-foreground flex items-center gap-1">
            <Info className="w-3 h-3" />
            Endpoints define your attack surface. Each endpoint is tested for OWASP API Top 10.
          </p>
        </SectionCard>
      )}

      {/* Tech Stack */}
      {has("tech_stack") && (
        <SectionCard
          title="Tech Stack"
          relevance={agentLabels([
            "threat_modeling", "sast_dast_orchestration", "dependency_cve_analysis", "security_strategy",
          ])}
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <TagInput
              label="Languages"
              placeholder="e.g. python"
              values={form.tech_stack.languages}
              onChange={(v) => setTech("languages", v)}
            />
            <TagInput
              label="Frameworks"
              placeholder="e.g. fastapi"
              values={form.tech_stack.frameworks}
              onChange={(v) => setTech("frameworks", v)}
            />
            <TagInput
              label="Infrastructure"
              placeholder="e.g. kubernetes"
              values={form.tech_stack.infra}
              onChange={(v) => setTech("infra", v)}
            />
            <TagInput
              label="Auth Mechanisms"
              placeholder="e.g. oauth2"
              values={form.tech_stack.auth}
              onChange={(v) => setTech("auth", v)}
            />
          </div>
          <p className="text-[10px] text-muted-foreground flex items-center gap-1">
            <Info className="w-3 h-3" />
            SAST rulesets are auto-selected from languages (e.g. Python → python_secure_coding).
          </p>
        </SectionCard>
      )}

      {/* Security Context — always shown */}
      {has("security_context") && (
        <SectionCard
          title="Security Context"
          relevance={["All agents"]}
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label>Data Classification</Label>
              <Select
                value={form.security_context.data_classification}
                onValueChange={(v) => setSec("data_classification", v as DataClassification)}
              >
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="public">Public</SelectItem>
                  <SelectItem value="internal">Internal</SelectItem>
                  <SelectItem value="confidential">Confidential</SelectItem>
                  <SelectItem value="restricted">Restricted</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Business Criticality</Label>
              <Select
                value={form.security_context.business_criticality}
                onValueChange={(v) => setSec("business_criticality", v as BusinessCriticality)}
              >
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="low">Low</SelectItem>
                  <SelectItem value="medium">Medium</SelectItem>
                  <SelectItem value="high">High</SelectItem>
                  <SelectItem value="critical">Critical</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Deployment Environment</Label>
              <Select
                value={form.security_context.deployment_env}
                onValueChange={(v) => setSec("deployment_env", v as DeploymentEnv)}
              >
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="dev">Development</SelectItem>
                  <SelectItem value="staging">Staging</SelectItem>
                  <SelectItem value="production">Production</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Internet Exposed</Label>
              <div className="flex items-center gap-3 h-10">
                <button
                  type="button"
                  role="switch"
                  aria-checked={form.security_context.internet_exposed}
                  onClick={() => setSec("internet_exposed", !form.security_context.internet_exposed)}
                  className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors focus:outline-none ${
                    form.security_context.internet_exposed ? "bg-red-500" : "bg-muted-foreground/30"
                  }`}
                >
                  <span
                    className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${
                      form.security_context.internet_exposed ? "translate-x-4" : "translate-x-1"
                    }`}
                  />
                </button>
                <span className="text-sm text-muted-foreground">
                  {form.security_context.internet_exposed ? "Yes — publicly accessible" : "No — internal only"}
                </span>
              </div>
            </div>
          </div>
        </SectionCard>
      )}

      {/* Advanced Settings — Jira/GitHub Placeholders */}
      <button
        type="button"
        onClick={() => setShowAdvanced(!showAdvanced)}
        className="flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors"
      >
        {showAdvanced ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
        Advanced Settings & Source Import
      </button>
      {showAdvanced && (
        <div className="rounded-xl border border-border bg-card p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="space-y-1.5">
              <Label>Source Type</Label>
              <Input
                placeholder="e.g. custom, jira"
                value={form.source_type ?? ""}
                onChange={(e) => set("source_type", e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Project Key</Label>
              <Input
                placeholder="e.g. PAYMENTS"
                value={form.project ?? ""}
                onChange={(e) => set("project", e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Issue Key</Label>
              <Input
                placeholder="e.g. PAY-100"
                value={form.issue_key ?? ""}
                onChange={(e) => set("issue_key", e.target.value)}
              />
            </div>
          </div>

          {/* Jira/GitHub placeholder banners */}
          <div className="space-y-2">
            <div className="flex items-center justify-between p-3 rounded-lg border border-dashed border-muted-foreground/30 bg-muted/20">
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <Info className="w-3.5 h-3.5" />
                <span>Import from <strong>Jira</strong> — Configure in Integrations first</span>
              </div>
              <a href="/integrations" className="text-xs text-primary hover:underline flex items-center gap-1">
                Integrations <ExternalLink className="w-3 h-3" />
              </a>
            </div>
            <div className="flex items-center justify-between p-3 rounded-lg border border-dashed border-muted-foreground/30 bg-muted/20">
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <Info className="w-3.5 h-3.5" />
                <span>Import from <strong>GitHub</strong> — Configure in Integrations first</span>
              </div>
              <a href="/integrations" className="text-xs text-primary hover:underline flex items-center gap-1">
                Integrations <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          </div>
        </div>
      )}

      {/* Contextual warnings */}
      {warnings.length > 0 && (
        <div className="rounded-lg border border-yellow-200 dark:border-yellow-800 bg-yellow-50/50 dark:bg-yellow-950/20 p-3.5 space-y-2">
          {warnings.map((w, i) => (
            <p key={i} className="flex items-start gap-2 text-xs text-yellow-700 dark:text-yellow-400">
              <AlertTriangle className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" />
              {w}
            </p>
          ))}
        </div>
      )}

      </>
      )}
      {/* end sourceMode === "manual" */}

      {/* Actions — always visible */}
      <div className="flex items-center justify-between">
        <Button variant="outline" onClick={onBack}>
          Back
        </Button>
        {sourceMode === "manual" && (
          <Button
            className="bg-red-600 hover:bg-red-700 text-white"
            disabled={hasBlockingErrors}
            onClick={() => {
              // Touch all fields to show errors
              setTouched(new Set(["application_name", "app_url", "api_inventory", "description"]));
              if (!hasBlockingErrors) onContinue();
            }}
          >
            Review & Run
          </Button>
        )}
      </div>

      {sourceMode === "manual" && hasBlockingErrors && (
        <p className="text-xs text-center text-muted-foreground">
          Fix validation errors above to continue
        </p>
      )}
    </div>
  );
}
