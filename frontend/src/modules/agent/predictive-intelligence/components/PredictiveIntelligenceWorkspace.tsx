"use client";

import { useState, useRef, useEffect } from "react";
import { AlertTriangle, RotateCcw, Settings2, Sparkles, ChevronDown } from "lucide-react";
import { AgentLoading } from "@/components/ui/agent-loading";
import { Button } from "@/components/ui/button";
import { LLMProviderModelPicker, getDefaultLLMPickerValue, LLMPickerValue } from "@/components/ui/llm-provider-model-picker";
import { LLMStatusDot } from "@/components/ui/llm-status-dot";
import { LLMConfigWarning } from "@/components/ui/llm-config-warning";
import { usePredictiveIntelligence, FileSet } from "../hooks/use-predictive-intelligence";
import { InputPanel } from "./InputPanel";
import { ReportViewer } from "@/modules/agent/defect-intelligence/components/ReportViewer";
import { getAgentIcon } from "@/modules/agent/agent-icons";

export function PredictiveIntelligenceWorkspace() {
  const { status, result, error, run, reset } = usePredictiveIntelligence();
  const { Icon, gradient } = getAgentIcon("predictive-intelligence");
  const [showSettings, setShowSettings] = useState(false);
  const settingsRef = useRef<HTMLDivElement>(null);
  const [llmPicker, setLlmPicker] = useState<LLMPickerValue>(
    getDefaultLLMPickerValue() ?? { providerId: "", model: "", temperature: 0.3 }
  );

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (settingsRef.current && !settingsRef.current.contains(event.target as Node)) {
        setShowSettings(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const handleAnalyse = (files: FileSet) => {
    run(files, { llm_model: llmPicker.model, llm_temperature: llmPicker.temperature, providerId: llmPicker.providerId });
  };

  return (
    <div className="space-y-6">
      {/* LLM Configuration Warning */}
      <LLMConfigWarning />

      {/* Header */}
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-3 mb-1">
            <div className={`w-10 h-10 rounded-xl bg-gradient-to-br ${gradient} flex items-center justify-center`}>
              <Icon className="w-5 h-5 text-white" />
            </div>
            <h1 className="text-2xl font-semibold">Predictive Intelligence</h1>
          </div>
          <p className="text-sm text-muted-foreground max-w-xl">
            Upload requirements, test cases, and source code to predict pass/fail
            outcomes before execution — using requirement–test–code semantic alignment.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {status === "idle" ? (
            <div className="relative" ref={settingsRef}>
              <Button variant="outline" size="sm" onClick={() => setShowSettings(!showSettings)} className="gap-1.5">
                <LLMStatusDot providerId={llmPicker.providerId} model={llmPicker.model} />
                <span className="hidden sm:inline">{llmPicker.model || "Select model"}</span>
                <ChevronDown className="w-3 h-3" />
              </Button>
              {showSettings && (
                <div className="absolute right-0 top-full mt-2 w-72 rounded-xl border border-border bg-card shadow-lg z-50 p-4 space-y-4">
                  <div className="flex items-center gap-2 pb-2 border-b border-border">
                    <Settings2 className="w-4 h-4 text-muted-foreground" />
                    <span className="text-sm font-medium">AI Settings</span>
                  </div>
                  <LLMProviderModelPicker value={llmPicker} onChange={setLlmPicker} />
                  <p className="text-[10px] text-muted-foreground pt-2 border-t border-border">
                    These settings apply to the prediction analysis in this session.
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

          {(status === "complete" || status === "error") && (
            <Button variant="outline" size="sm" onClick={reset}>
              <RotateCcw className="w-3.5 h-3.5 mr-1.5" />
              New Analysis
            </Button>
          )}
        </div>
      </div>

      {/* ── State machine ── */}

      {status === "idle" && <InputPanel onAnalyse={handleAnalyse} />}

      {status === "running" && (
        <AgentLoading
          message="Predicting test outcomes…"
          subMessage="Cross-referencing requirements, test cases, and source code"
        />
      )}

      {status === "complete" && result && <ReportViewer result={result} reportName="predictive-intelligence" />}

      {status === "error" && (
        <div className="flex flex-col items-center justify-center py-16 space-y-4">
          <div className="w-14 h-14 rounded-full bg-destructive/10 flex items-center justify-center">
            <AlertTriangle className="w-6 h-6 text-destructive" />
          </div>
          <div className="text-center space-y-1">
            <p className="font-medium">Analysis failed</p>
            <p className="text-sm text-muted-foreground max-w-sm">{error}</p>
          </div>
          <Button variant="outline" onClick={reset}>
            Try Again
          </Button>
        </div>
      )}
    </div>
  );
}
