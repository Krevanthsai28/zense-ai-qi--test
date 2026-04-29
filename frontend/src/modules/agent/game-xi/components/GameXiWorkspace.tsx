"use client";

import { useState, useRef, useEffect } from "react";
import {
  RotateCcw,
  Settings2,
  Sparkles,
  ChevronDown,
  AlertTriangle,
  Brain,
  Database,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { LLMProviderModelPicker, getDefaultLLMPickerValue, LLMPickerValue } from "@/components/ui/llm-provider-model-picker";
import { LLMStatusDot } from "@/components/ui/llm-status-dot";
import { LLMConfigWarning } from "@/components/ui/llm-config-warning";
import { KnowledgeBaseMultiSelect } from "@/components/knowledge";
import { useSector } from "@/modules/sector";
import { useGameXi } from "../hooks/use-game-xi";
import { InputPanel } from "./InputPanel";
import { ProgressDisplay } from "./ProgressDisplay";
import { ResultsDashboard } from "./ResultsDashboard";
import { getAgentIcon } from "../../agent-icons";
import { SharedSaveToKBPanel } from "@/components/knowledge/SharedSaveToKBPanel";
import { fetchKBProjects, createKBProject, bulkSaveKBItems } from "../services/game-xi.service";
import { cn } from "@/lib/utils";
import type { GameXiInput } from "../types";

export function GameXiWorkspace() {
  const { sectorConfig } = useSector();
  const { status, progress, result, error, run, cancel, reset } = useGameXi();
  const { Icon, gradient } = getAgentIcon("game-xi");
  const [showSettings, setShowSettings] = useState(false);
  const settingsRef = useRef<HTMLDivElement>(null);
  
  // Knowledge Base state
  const [showKnowledgePanel, setShowKnowledgePanel] = useState(false);
  const [selectedKBIds, setSelectedKBIds] = useState<string[]>([]);
  const knowledgeRef = useRef<HTMLDivElement>(null);

  // LLM configuration using shared picker
  const [llmPicker, setLlmPicker] = useState<LLMPickerValue>(
    getDefaultLLMPickerValue() ?? { providerId: "", model: "", temperature: 0.3 }
  );
  const [showSaveToKB, setShowSaveToKB] = useState(false);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        settingsRef.current &&
        !settingsRef.current.contains(event.target as Node)
      ) {
        setShowSettings(false);
      }
      if (
        knowledgeRef.current &&
        !knowledgeRef.current.contains(event.target as Node)
      ) {
        setShowKnowledgePanel(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const handleRun = (input: GameXiInput) => {
    run(input, { model: llmPicker.model, temperature: llmPicker.temperature, providerId: llmPicker.providerId, kbProjectIds: selectedKBIds });
  };

  return (
    <div className="space-y-6">
      {/* LLM Configuration Warning */}
      <LLMConfigWarning />

      {/* Header */}
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-3 mb-1">
            <div
              className={`w-10 h-10 rounded-xl bg-gradient-to-br ${gradient} flex items-center justify-center`}
            >
              <Icon className="w-5 h-5 text-white" />
            </div>
            <h1 className="text-2xl font-semibold">Game-Xi</h1>
          </div>
          <p className="text-sm text-muted-foreground max-w-xl">
            AI-powered game accessibility validation against Xbox Accessibility
            Guidelines (XAG), Game Accessibility Guidelines (GAG), and IARC/ESA
            metadata standards. Generates test cases and scores compliance risks.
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
                  Select knowledge bases to augment game accessibility validation with domain guidelines.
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
                    These settings apply to all AI-powered validation in this session.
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
          {(status === "complete" || status === "error" || status === "cancelled") && (
            <Button variant="outline" size="sm" onClick={reset}>
              <RotateCcw className="w-3.5 h-3.5 mr-1.5" />
              New Validation
            </Button>
          )}
        </div>
      </div>

      {/* State-based content */}
      {status === "idle" && <InputPanel onRun={handleRun} />}

      {status === "running" && (
        <ProgressDisplay
          stage={progress.stage}
          percent={progress.percent}
          detail={progress.detail}
          onCancel={cancel}
        />
      )}

      {status === "complete" && result && (
        <>
          {/* Save to KB Panel — above the report, same as DeepSpeci */}
          {showSaveToKB && (
            <SharedSaveToKBPanel
              items={(result.violations ?? []).map((v: Record<string, unknown>) => ({
                title: (v.rule_title as string) || (v.rule_id as string) || "Validation Finding",
                content: JSON.stringify(v, null, 2),
                content_type: "game_scenario",
                external_id: v.rule_id as string,
              }))}
              agentSource="game-xi"
              providerId={llmPicker.providerId}
              itemLabel="validation findings"
              fetchProjects={fetchKBProjects}
              createProject={createKBProject}
              bulkSave={bulkSaveKBItems}
              onClose={() => setShowSaveToKB(false)}
              filterDomains={sectorConfig?.kbDomains}
            />
          )}
          <ResultsDashboard result={result} />
        </>
      )}

      {status === "cancelled" && (
        <div className="rounded-xl border border-border bg-card p-8 text-center">
          <p className="text-muted-foreground">Validation cancelled.</p>
          <Button variant="outline" size="sm" className="mt-4" onClick={reset}>
            Start Over
          </Button>
        </div>
      )}

      {status === "error" && (
        <div className="rounded-xl border border-destructive/50 bg-destructive/5 p-8 text-center">
          <AlertTriangle className="w-8 h-8 text-destructive mx-auto mb-3" />
          <p className="font-medium text-destructive">Validation Failed</p>
          <p className="text-sm text-muted-foreground mt-1 max-w-md mx-auto">
            {error}
          </p>
          <Button variant="outline" size="sm" className="mt-4" onClick={reset}>
            Try Again
          </Button>
        </div>
      )}
    </div>
  );
}
