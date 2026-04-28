"use client";

import { useState, useCallback, useRef, useEffect } from "react";
import { RotateCcw, Accessibility, Sparkles, ChevronDown, Settings2, FileText, Brain, Database } from "lucide-react";
import { Button } from "@/components/ui/button";
import { LLMProviderModelPicker, getDefaultLLMPickerValue, LLMPickerValue } from "@/components/ui/llm-provider-model-picker";
import { LLMStatusDot } from "@/components/ui/llm-status-dot";
import { LLMConfigWarning } from "@/components/ui/llm-config-warning";
import { KnowledgeBaseMultiSelect } from "@/components/knowledge";
import { useSector } from "@/modules/sector";
import { useAccessibilityAudit } from "../hooks/use-accessibility-audit";
import { StepperBar } from "./StepperBar";
import { ConfigPanel } from "./ConfigPanel";
import { AuthPanel } from "./AuthPanel";
import { ReviewPanel } from "./ReviewPanel";
import { ProgressDisplay } from "./ProgressDisplay";
import { AuditDashboard } from "./AuditDashboard";
import { getAgentIcon } from "../../agent-icons";
import { fetchKBProjects, createKBProject, bulkSaveKBItems } from "../services/accessibility.service";
import { SharedSaveToKBPanel } from "@/components/knowledge/SharedSaveToKBPanel";
import { cn } from "@/lib/utils";
import type { AccessibilityInput, WizardStep } from "../types";
import { DEFAULT_INPUT } from "../types";

const SAMPLE_INPUT: AccessibilityInput = {
  websiteUrl: "https://www.saucedemo.com",
  projectName: "Sauce Demo Accessibility Audit",
  wcagLevel: "wcag2aa",
  scanMode: "crawl",
  includeBestPractices: true,
  pagePaths: [],
  crawlDepth: 2,
  auth: { type: "none" },
  customHeaders: {},
  waitTime: 1500,
  viewportWidth: 1280,
  viewportHeight: 720,
};

export function AccessibilityWorkspace() {
  const { sectorConfig } = useSector();
  const { status, progress, report, error, run, cancel, reset: resetAudit } = useAccessibilityAudit();
  const { Icon, gradient } = getAgentIcon("accessibility-intelligence");

  // Wizard state
  const [step, setStep] = useState<WizardStep>("config");
  const [form, setForm] = useState<AccessibilityInput>(DEFAULT_INPUT);
  
  // LLM config state using shared picker
  const [showSettings, setShowSettings] = useState(false);
  const [llmPicker, setLlmPicker] = useState<LLMPickerValue>(
    getDefaultLLMPickerValue() ?? { providerId: "", model: "", temperature: 0.3 }
  );
  const settingsRef = useRef<HTMLDivElement>(null);
  
  // Knowledge Base state
  const [showKnowledgePanel, setShowKnowledgePanel] = useState(false);
  const [selectedKBIds, setSelectedKBIds] = useState<string[]>([]);
  const [showSaveToKB, setShowSaveToKB] = useState(false);
  const knowledgeRef = useRef<HTMLDivElement>(null);

  // Close popovers when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (settingsRef.current && !settingsRef.current.contains(event.target as Node)) {
        setShowSettings(false);
      }
      if (knowledgeRef.current && !knowledgeRef.current.contains(event.target as Node)) {
        setShowKnowledgePanel(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const resetAll = useCallback(() => {
    resetAudit();
    setStep("config");
    setForm(DEFAULT_INPUT);
  }, [resetAudit]);

  const handleLoadSample = useCallback(() => {
    setForm(SAMPLE_INPUT);
  }, []);

  const handleRun = useCallback(() => {
    setStep("results");
    // Merge LLM config into form before running
    run({
      ...form,
      llm_provider: llmPicker.providerId,
      llm_model: llmPicker.model,
      llm_temperature: llmPicker.temperature,
      kb_project_ids: selectedKBIds,
    });
  }, [form, llmPicker, run, selectedKBIds]);

  const handleStepperNavigate = useCallback(
    (target: WizardStep) => {
      if (status === "running") return;
      setStep(target);
    },
    [status]
  );

  return (
    <div className="space-y-6">
      {/* LLM Configuration Warning */}
      <LLMConfigWarning />

      {/* Header */}
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-3 mb-1">
            <div className={`w-10 h-10 rounded-xl bg-gradient-to-br ${gradient} flex items-center justify-center`}>
              <Accessibility className="w-5 h-5 text-white" />
            </div>
            <h1 className="text-2xl font-semibold">Accessibility Intelligence</h1>
          </div>
          <p className="text-sm text-muted-foreground max-w-xl">
            WCAG compliance auditing powered by axe-core. Scan websites for accessibility
            issues and get actionable remediation recommendations.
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
            {showKnowledgePanel && (
              <div className="absolute left-0 top-full mt-2 w-[420px] rounded-xl border border-border bg-card shadow-lg z-50 p-4 space-y-3">
                <div className="flex items-center gap-2 pb-2 border-b border-border">
                  <Brain className="w-4 h-4 text-purple-500" />
                  <span className="text-sm font-medium">Knowledge Settings</span>
                </div>
                <KnowledgeBaseMultiSelect
                  selectedIds={selectedKBIds}
                  onChange={setSelectedKBIds}
                  fetchProjects={fetchKBProjects}
                  filterDomains={sectorConfig?.kbDomains}
                  disabled={status === "running"}
                />
                <p className="text-[10px] text-muted-foreground pt-2 border-t border-border">
                  Select knowledge bases to augment accessibility analysis with domain-specific guidelines.
                </p>
              </div>
            )}
          </div>

          {/* LLM Settings: editable dropdown on idle, read-only label otherwise */}
          {status === "idle" ? (
            <div className="relative" ref={settingsRef}>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setShowSettings(!showSettings);
                  if (showKnowledgePanel) setShowKnowledgePanel(false);
                }}
                className="gap-1.5"
              >
                <LLMStatusDot providerId={llmPicker.providerId} model={llmPicker.model} />
                <span className="hidden sm:inline">{llmPicker.model || "Select model"}</span>
                <ChevronDown className="w-3 h-3" />
              </Button>

              {/* Settings Popover */}
              {showSettings && (
                <div className="absolute right-0 top-full mt-2 w-72 rounded-xl border border-border bg-card shadow-lg z-50 p-4 space-y-4">
                  <div className="flex items-center gap-2 pb-2 border-b border-border">
                    <Settings2 className="w-4 h-4 text-muted-foreground" />
                    <span className="text-sm font-medium">AI Settings</span>
                  </div>

                  {/* LLM Provider + Model + Temperature */}
                  <LLMProviderModelPicker
                    value={llmPicker}
                    onChange={setLlmPicker}
                  />

                  <p className="text-[10px] text-muted-foreground pt-2 border-t border-border">
                    These settings apply to the accessibility analysis in this session.
                  </p>
                </div>
              )}
            </div>
          ) : (
            <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-border bg-muted/50 text-sm text-muted-foreground">
              <Sparkles className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{llmPicker.model || "No model"}</span>
            </div>
          )}

          {/* Load Sample - only on config step */}
          {step === "config" && status === "idle" && (
            <Button
              variant="outline"
              size="sm"
              onClick={handleLoadSample}
              className="gap-1.5"
            >
              <FileText className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Load Sample</span>
            </Button>
          )}

          {/* Start Over - when not in idle config state */}
          {status === "complete" && report && (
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
          {(status === "complete" || status === "error" || step !== "config") && (
            <Button
              variant="outline"
              size="sm"
              onClick={resetAll}
            >
              <RotateCcw className="w-4 h-4 mr-2" />
              Start Over
            </Button>
          )}
        </div>
      </div>

      {/* Main Content */}
      <div className="bg-card border border-border rounded-xl p-6">
        {/* Stepper */}
        {step !== "results" && (
          <StepperBar
            currentStep={step}
            onNavigate={handleStepperNavigate}
            disabled={status === "running"}
          />
        )}

        {/* Step Content */}
        {step === "config" && (
          <ConfigPanel
            form={form}
            onChange={setForm}
            onContinue={() => setStep("auth")}
          />
        )}

        {step === "auth" && (
          <AuthPanel
            form={form}
            onChange={setForm}
            onBack={() => setStep("config")}
            onContinue={() => setStep("review")}
          />
        )}

        {step === "review" && (
          <ReviewPanel
            form={form}
            onBack={() => setStep("auth")}
            onRun={handleRun}
            isRunning={status === "running"}
          />
        )}

        {step === "results" && (
          <>
            {status === "running" && (
              <ProgressDisplay status={status} progress={progress} error={error} onCancel={cancel} />
            )}
            {status === "error" && (
              <ProgressDisplay status={status} progress={progress} error={error} onCancel={resetAll} />
            )}
            {status === "complete" && report && (
              <>
                <AuditDashboard report={report} onReset={resetAll} />
                {showSaveToKB && (
                  <SharedSaveToKBPanel
                    items={[{
                      title: "Accessibility Audit Report",
                      content: JSON.stringify(report, null, 2),
                      content_type: "accessibility_issue",
                      external_id: `audit-${Date.now()}`,
                    }]}
                    agentSource="accessibility"
                    providerId={llmPicker.providerId}
                    itemLabel="audit findings"
                    fetchProjects={fetchKBProjects}
                    createProject={createKBProject}
                    bulkSave={bulkSaveKBItems}
                    onClose={() => setShowSaveToKB(false)}
                    filterDomains={sectorConfig?.kbDomains}
                  />
                )}
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
