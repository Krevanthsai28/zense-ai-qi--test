"use client";

import { useState, useCallback, useEffect, useRef } from "react";
import { AlertTriangle, RotateCcw, Settings2, Sparkles, Brain, ChevronDown, Database } from "lucide-react";
import { Button } from "@/components/ui/button";
import { LLMProviderModelPicker, getDefaultLLMPickerValue } from "@/components/ui/llm-provider-model-picker";
import { LLMStatusDot } from "@/components/ui/llm-status-dot";
import type { LLMPickerValue } from "@/components/ui/llm-provider-model-picker";
import { KnowledgeBaseMultiSelect, KnowledgePopover, useTemplateKBLock } from "@/components/knowledge";
import { useSector } from "@/modules/sector";
import { usePipelineContext } from "@/modules/project/hooks/use-pipeline-context";
import { useSecureXi } from "../hooks/use-secure-xi";
import { StepperBar } from "./StepperBar";
import { AgentSelector } from "./AgentSelector";
import { InputPanel } from "./InputPanel";
import { ReviewConfirm } from "./ReviewConfirm";
import { ProgressDisplay } from "./ProgressDisplay";
import { AnalysisReport } from "./AnalysisReport";
import { getAgentIcon } from "../../agent-icons";
import { fetchKBProjects, createKBProject, bulkSaveKBItems } from "../services/secure-xi.service";
import { SharedSaveToKBPanel } from "@/components/knowledge/SharedSaveToKBPanel";
import { cn } from "@/lib/utils";
import type { SecureXiAgentId, SecureXiInput, WizardStep, RemediationItem } from "../types";
import { resolveAgents } from "../types";

const DEFAULT_INPUT: SecureXiInput = {
  summary: "",
  description: "",
  acceptance_criteria: [],
  artifact_type: "api",
  application_name: "",
  app_url: "",
  services: [],
  api_inventory: [],
  tags: [],
  tech_stack: { languages: [], frameworks: [], infra: [], auth: [] },
  security_context: {
    data_classification: "internal",
    internet_exposed: false,
    business_criticality: "medium",
    deployment_env: "production",
  },
  sso_credentials: {
    enabled: false,
  },
  scan_mode: {
    dry_run: true,
    per_agent: {},
  },
};

const SAMPLE_INPUT: SecureXiInput = {
  source_type: "custom",
  project: "PAYMENTS",
  summary: "Implement OAuth 2.0 login for Payments API with MFA support",
  description:
    "As a customer, I need to authenticate using OAuth 2.0 so that I can securely access the Payments API. The system must enforce MFA for admin roles and rate-limit login attempts.",
  acceptance_criteria: [
    "OAuth 2.0 tokens expire after 15 minutes",
    "MFA is required for admin accounts",
    "Failed login attempts are rate-limited to 5 per minute",
    "All auth events are logged to audit trail",
  ],
  artifact_type: "api",
  application_name: "PaymentsAPI",
  app_url: "https://api.payments.example.com",
  services: ["AuthService", "PaymentService", "NotificationService"],
  api_inventory: ["/v1/auth/login", "/v1/auth/refresh", "/v1/transfer", "/v1/admin/users"],
  tags: ["pci", "internet-exposed", "oauth2"],
  tech_stack: {
    languages: ["python", "typescript"],
    frameworks: ["fastapi", "react"],
    infra: ["kubernetes", "aws"],
    auth: ["oauth2", "jwt", "mfa"],
  },
  security_context: {
    data_classification: "confidential",
    internet_exposed: true,
    business_criticality: "critical",
    deployment_env: "production",
  },
  sso_credentials: {
    enabled: true,
    idp_type: "auth0",
    username: "testuser@payments.example.com",
    password: "TestPassword123!",
    oauth_authorize_url: "https://payments.auth0.com/authorize",
    token_url: "https://payments.auth0.com/oauth/token",
    client_id: "xyz789abc",
    scope: "openid profile email api",
  },
  scan_mode: {
    dry_run: false,
  },
};

const SAMPLE_AGENTS: SecureXiAgentId[] = [
  "asset_discovery",
  "threat_modeling",
  "sast_dast_orchestration",
  "api_vulnerability_testing",
  "dependency_cve_analysis",
  "security_strategy",
];

export function SecureXiWorkspace() {
  const { sectorConfig } = useSector();
  const { status, progress, result, error, run, reset: resetAnalysis } = useSecureXi();
  const { Icon, gradient } = getAgentIcon("secure-xi");
  const { context: pipelineContext } = usePipelineContext();

  // Wizard state
  const [step, setStep] = useState<WizardStep>("agents");
  const [selectedAgents, setSelectedAgents] = useState<SecureXiAgentId[]>([]);
  const [form, setForm] = useState<SecureXiInput>(DEFAULT_INPUT);

  // LLM picker — start empty, seed from configured providers on mount (matches DeepSpeci pattern)
  const [llmPicker, setLlmPicker] = useState<LLMPickerValue>({ providerId: "", model: "", temperature: 1.0 });
  const [showSettings, setShowSettings] = useState(false);
  const settingsRef = useRef<HTMLDivElement>(null);

  // Knowledge Base state
  const [showKnowledgePanel, setShowKnowledgePanel] = useState(false);
  const [selectedKBIds, setSelectedKBIds] = useState<string[]>([]);
  const [showSaveToKB, setShowSaveToKB] = useState(false);
  const knowledgeRef = useRef<HTMLDivElement>(null);
  const { kbLockedByTemplate, kbLockedIds, kbPreSelectedIds } = useTemplateKBLock("secure-xi", pipelineContext);

  // Apply template KB pre-selection
  useEffect(() => {
    if (kbPreSelectedIds.length > 0 && selectedKBIds.length === 0) {
      setSelectedKBIds(kbPreSelectedIds);
    }
  }, [kbPreSelectedIds]); // eslint-disable-line react-hooks/exhaustive-deps

  // Seed LLM defaults on mount (avoids flash from hardcoded fallback)
  useEffect(() => {
    if (!llmPicker.providerId) {
      const defaults = getDefaultLLMPickerValue();
      if (defaults) setLlmPicker(defaults);
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Close popovers on outside click
  useEffect(() => {
    if (!showSettings && !showKnowledgePanel) return;
    const handler = (e: MouseEvent) => {
      const target = e.target as Element;
      if (
        showSettings &&
        settingsRef.current &&
        !settingsRef.current.contains(target) &&
        !target?.closest?.("[data-radix-popper-content-wrapper]")
      ) {
        setShowSettings(false);
      }
      if (
        showKnowledgePanel &&
        knowledgeRef.current &&
        !knowledgeRef.current.contains(target) &&
        !target?.closest?.("[data-radix-popper-content-wrapper]")
      ) {
        setShowKnowledgePanel(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [showSettings, showKnowledgePanel]);

  const resetAll = useCallback(() => {
    resetAnalysis();
    setStep("agents");
    setSelectedAgents([]);
    setForm(DEFAULT_INPUT);
  }, [resetAnalysis]);

  const handleLoadSample = useCallback(() => {
    setSelectedAgents(SAMPLE_AGENTS);
    setForm(SAMPLE_INPUT);
    setStep("review");
  }, []);

  const handleRun = useCallback(() => {
    const agents = resolveAgents(selectedAgents);
    setStep("results");
    run(form, agents, { model: llmPicker.model, temperature: llmPicker.temperature, kbProjectIds: selectedKBIds });
  }, [form, selectedAgents, run, llmPicker, selectedKBIds]);

  const handleStepperNavigate = useCallback(
    (target: WizardStep) => {
      if (status === "running") return;
      setStep(target);
    },
    [status],
  );

  // Determine the effective stepper step
  const stepperStep: WizardStep =
    status === "running" || status === "complete" || status === "error" ? "results" : step;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-3 mb-1">
            <div
              className={`w-10 h-10 rounded-xl bg-gradient-to-br ${gradient} flex items-center justify-center`}
            >
              <Icon className="w-5 h-5 text-white" />
            </div>
            <h1 className="text-2xl font-semibold">Secure-Xi</h1>
          </div>
          <p className="text-sm text-muted-foreground max-w-xl">
            AI-powered security analysis — select agents, configure inputs, and get actionable findings.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {/* Knowledge Base Settings */}
          <div className="relative" ref={knowledgeRef}>
            <Button
              variant={showKnowledgePanel ? "secondary" : "outline"}
              size="sm"
              onClick={() => {
                setShowKnowledgePanel(!showKnowledgePanel);
                if (showSettings) setShowSettings(false);
              }}
              className={cn(
                "gap-1.5 group/kb",
                selectedKBIds.length > 0 && "border-purple-500/50 hover:border-purple-400"
              )}
              disabled={status === "running"}
            >
              <Brain className={cn(
                "w-3.5 h-3.5 transition-colors",
                showKnowledgePanel
                  ? "text-purple-300"
                  : selectedKBIds.length > 0
                    ? "text-purple-500 group-hover/kb:text-purple-300"
                    : "text-muted-foreground group-hover/kb:text-foreground"
              )} />
              <span className="hidden sm:inline">Knowledge</span>
              {selectedKBIds.length > 0 && (
                <span className="ml-1 px-1.5 py-0.5 text-xs bg-purple-500 group-hover/kb:bg-purple-400 text-white rounded-full transition-colors">
                  {selectedKBIds.length}
                </span>
              )}
              <ChevronDown className={cn("w-3 h-3 transition-transform", showKnowledgePanel && "rotate-180")} />
            </Button>

            {/* Knowledge Settings Popover */}
            <KnowledgePopover
              open={showKnowledgePanel}
              onClose={() => setShowKnowledgePanel(false)}
              anchorRef={knowledgeRef}
            >
              <div className="flex items-center gap-2 pb-2 border-b border-border">
                <Brain className="w-4 h-4 text-purple-500" />
                <span className="text-sm font-medium">Knowledge Settings</span>
              </div>
              <KnowledgeBaseMultiSelect
                selectedIds={selectedKBIds}
                onChange={(ids) => {
                  const merged = [...new Set([...kbLockedIds, ...ids])];
                  setSelectedKBIds(merged);
                }}
                fetchProjects={fetchKBProjects}
                filterDomains={sectorConfig?.kbDomains}
                disabled={status === "running"}
                lockedIds={kbLockedIds}
              />
              {kbLockedByTemplate && (
                <p className="text-[10px] text-amber-600 dark:text-amber-400 pt-1">
                  Guidewire connector locked by template.
                </p>
              )}
              <p className="text-[10px] text-muted-foreground pt-2 border-t border-border">
                Select knowledge bases to augment security analysis with domain-specific frameworks.
              </p>
            </KnowledgePopover>
          </div>

          {/* LLM Settings popover */}
          {status === "idle" ? (
            <div className="relative" ref={settingsRef}>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setShowSettings((v) => !v);
                  if (showKnowledgePanel) setShowKnowledgePanel(false);
                }}
                className="gap-1.5"
              >
                <LLMStatusDot providerId={llmPicker.providerId} model={llmPicker.model} />
                <span className="hidden sm:inline">{llmPicker.model || "Select model"}</span>
                <ChevronDown className="w-3 h-3" />
              </Button>
              {showSettings && (
                <div className="absolute right-0 top-full mt-2 z-50 w-72 rounded-xl border border-border bg-card shadow-lg p-4 space-y-4">
                  <div className="flex items-center gap-2 pb-2 border-b border-border">
                    <Settings2 className="w-4 h-4 text-muted-foreground" />
                    <span className="text-sm font-medium">AI Settings</span>
                  </div>
                  <LLMProviderModelPicker value={llmPicker} onChange={setLlmPicker} />
                  <p className="text-[10px] text-muted-foreground pt-2 border-t border-border">
                    These settings apply to all AI-powered analysis in this session.
                  </p>
                </div>
              )}
            </div>
          ) : status !== "complete" && status !== "error" ? (
            <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-border bg-muted/50 text-sm text-muted-foreground">
              <Sparkles className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{llmPicker.model || "No model"}</span>
            </div>
          ) : null}

          {status === "complete" && result && (
            <Button
              variant={showSaveToKB ? "secondary" : "outline"}
              size="sm"
              onClick={() => setShowSaveToKB(!showSaveToKB)}
              className="gap-1.5"
            >
              <Database className="w-3.5 h-3.5" />
              {showSaveToKB ? "Hide KB Panel" : "Save to KB"}
            </Button>
          )}
          {(status === "complete" || status === "error") && (
            <Button variant="outline" size="sm" onClick={resetAll}>
              <RotateCcw className="w-3.5 h-3.5 mr-1.5" />
              New Analysis
            </Button>
          )}
        </div>
      </div>

      {/* Stepper */}
      <StepperBar current={stepperStep} onNavigate={handleStepperNavigate} />

      {/* Step 1: Agent Selection */}
      {step === "agents" && status === "idle" && (
        <AgentSelector
          selected={selectedAgents}
          onChange={setSelectedAgents}
          onContinue={() => setStep("configure")}
          onLoadSample={handleLoadSample}
          onSsoInit={(email) => {
            setForm((prev) => ({
              ...prev,
              sso_credentials: {
                ...prev.sso_credentials,
                enabled: true,
                username: email,
              },
            }));
          }}
        />
      )}

      {/* Step 2: Configure Inputs */}
      {step === "configure" && status === "idle" && (
        <InputPanel
          form={form}
          onChange={setForm}
          selectedAgents={selectedAgents}
          onBack={() => setStep("agents")}
          onContinue={() => setStep("review")}
        />
      )}

      {/* Step 3: Review & Run */}
      {step === "review" && status === "idle" && (
        <ReviewConfirm
          form={form}
          selectedAgents={selectedAgents}
          onNavigate={setStep}
          onRun={handleRun}
        />
      )}

      {/* Step 4: Running */}
      {step === "results" && status === "running" && (
        <ProgressDisplay stage={progress.stage} percent={progress.percent} />
      )}

      {/* Step 4: Results */}
      {step === "results" && status === "complete" && result && (
        <>
          {showSaveToKB && (
            <SharedSaveToKBPanel
              items={(result.remediation_backlog ?? []).map((item: RemediationItem) => ({
                title: item.title || "Security Finding",
                content: JSON.stringify(item, null, 2),
                content_type: "security_finding",
                external_id: item.finding_id,
              }))}
              agentSource="secure-xi"
              providerId={llmPicker.providerId}
              itemLabel="security findings"
              fetchProjects={fetchKBProjects}
              createProject={createKBProject}
              bulkSave={bulkSaveKBItems}
              onClose={() => setShowSaveToKB(false)}
              filterDomains={sectorConfig?.kbDomains}
            />
          )}
          <AnalysisReport report={result} selectedAgents={selectedAgents} />
        </>
      )}

      {/* Step 4: Error */}
      {step === "results" && status === "error" && (
        <div className="flex flex-col items-center justify-center py-16 space-y-4">
          <div className="w-14 h-14 rounded-full bg-destructive/10 flex items-center justify-center">
            <AlertTriangle className="w-6 h-6 text-destructive" />
          </div>
          <div className="text-center space-y-1">
            <p className="font-medium">Security analysis failed</p>
            <p className="text-sm text-muted-foreground max-w-sm">{error}</p>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => { resetAnalysis(); setStep("review"); }}>
              Back to Review
            </Button>
            <Button variant="outline" onClick={resetAll}>
              Start Over
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
