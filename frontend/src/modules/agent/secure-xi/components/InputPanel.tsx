"use client";

import { useState } from "react";
import { Plus, X, ChevronDown, ChevronRight, Info, AlertTriangle } from "lucide-react";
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
import type {
  SecureXiInput,
  ArtifactType,
  DataClassification,
  BusinessCriticality,
  DeploymentEnv,
  CapabilityId,
} from "../types";

interface InputPanelProps {
  form: SecureXiInput;
  onChange: (form: SecureXiInput) => void;
  selectedCapabilities: CapabilityId[];
  onBack: () => void;
  onContinue: () => void;
}

function TagInput({
  label,
  placeholder,
  values,
  onChange,
}: {
  label: string;
  placeholder: string;
  values: string[];
  onChange: (v: string[]) => void;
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

export function InputPanel({
  form,
  onChange,
  selectedCapabilities,
  onBack,
  onContinue,
}: InputPanelProps) {
  const [showAdvanced, setShowAdvanced] = useState(false);

  const set = <K extends keyof SecureXiInput>(key: K, value: SecureXiInput[K]) =>
    onChange({ ...form, [key]: value });

  const setTech = <K extends keyof SecureXiInput["tech_stack"]>(key: K, value: string[]) =>
    onChange({ ...form, tech_stack: { ...form.tech_stack, [key]: value } });

  const setSec = <K extends keyof SecureXiInput["security_context"]>(
    key: K,
    value: SecureXiInput["security_context"][K],
  ) => onChange({ ...form, security_context: { ...form.security_context, [key]: value } });

  const canContinue = form.summary.trim().length > 0 && form.application_name.trim().length > 0;

  const has = (id: CapabilityId) => selectedCapabilities.includes(id);

  // Contextual warnings
  const warnings: string[] = [];
  if (has("asset-discovery") && form.api_inventory.length === 0) {
    warnings.push("No API endpoints provided — Asset Discovery will have limited scope.");
  }
  if (has("sast-dast") && form.tech_stack.languages.length === 0) {
    warnings.push("No languages specified — SAST will use generic rulesets only.");
  }
  if (has("threat-modeling") && form.tech_stack.auth.length === 0) {
    warnings.push("No auth mechanisms — Threat Modeling will flag authentication as undefined.");
  }
  if (
    form.security_context.internet_exposed &&
    ["confidential", "restricted"].includes(form.security_context.data_classification)
  ) {
    warnings.push("Internet-exposed + confidential data triggers elevated threat analysis and pen-test recommendations.");
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold">Configure your application details</h2>
        <p className="text-sm text-muted-foreground mt-0.5">
          Fields marked * are required. Highlighted sections are most relevant to your selected capabilities.
        </p>
      </div>

      {/* Application Info */}
      <SectionCard title="Application Info" relevance={["All capabilities"]}>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <Label htmlFor="app-name">Application Name *</Label>
            <Input
              id="app-name"
              placeholder="e.g. PaymentsAPI"
              value={form.application_name}
              onChange={(e) => set("application_name", e.target.value)}
            />
          </div>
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
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="summary">Feature Summary *</Label>
          <Input
            id="summary"
            placeholder="e.g. Implement OAuth 2.0 login for Payments API"
            value={form.summary}
            onChange={(e) => set("summary", e.target.value)}
          />
          <p className="text-[10px] text-muted-foreground">
            Describe what the feature does — the more specific, the better the security analysis.
          </p>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="description">Description</Label>
          <textarea
            id="description"
            rows={3}
            placeholder="Detailed description of the feature or system…"
            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/50 resize-none"
            value={form.description}
            onChange={(e) => set("description", e.target.value)}
          />
        </div>

        <TagInput
          label="Acceptance Criteria"
          placeholder="Add a criterion and press Enter"
          values={form.acceptance_criteria}
          onChange={(v) => set("acceptance_criteria", v)}
        />
      </SectionCard>

      {/* Services & APIs */}
      <SectionCard
        title="Services & API Inventory"
        relevance={[
          ...(has("asset-discovery") ? ["Asset Discovery"] : []),
          ...(has("threat-modeling") ? ["Threat Modeling"] : []),
        ]}
      >
        <TagInput
          label="Services"
          placeholder="e.g. AuthService"
          values={form.services}
          onChange={(v) => set("services", v)}
        />
        <TagInput
          label="API Endpoints"
          placeholder="e.g. /v1/auth/login"
          values={form.api_inventory}
          onChange={(v) => set("api_inventory", v)}
        />
        <TagInput
          label="Tags"
          placeholder="e.g. pci, internet-exposed"
          values={form.tags}
          onChange={(v) => set("tags", v)}
        />
        <p className="text-[10px] text-muted-foreground flex items-center gap-1">
          <Info className="w-3 h-3" />
          Endpoints define your attack surface. Each endpoint is tested for BOLA, injection, auth bypass.
        </p>
      </SectionCard>

      {/* Tech Stack */}
      <SectionCard
        title="Tech Stack"
        relevance={[
          ...(has("sast-dast") ? ["SAST/DAST"] : []),
          ...(has("security-strategy") ? ["Strategy"] : []),
        ]}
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

      {/* Security Context */}
      <SectionCard
        title="Security Context"
        relevance={[
          ...(has("threat-modeling") ? ["Threat Modeling"] : []),
          "All capabilities",
        ]}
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

      {/* Advanced Settings */}
      <button
        type="button"
        onClick={() => setShowAdvanced(!showAdvanced)}
        className="flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors"
      >
        {showAdvanced ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
        Advanced Settings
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

      {/* Actions */}
      <div className="flex items-center justify-between">
        <Button variant="outline" onClick={onBack}>
          Back
        </Button>
        <Button
          className="bg-red-600 hover:bg-red-700 text-white"
          disabled={!canContinue}
          onClick={onContinue}
        >
          Review & Run
        </Button>
      </div>

      {!canContinue && (
        <p className="text-xs text-center text-muted-foreground">
          Application name and feature summary are required
        </p>
      )}
    </div>
  );
}
