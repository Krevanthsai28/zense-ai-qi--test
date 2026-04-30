"use client";

import { X, Settings, Upload, Target, FolderTree, FileCode, Wrench, TestTube, FileText, CheckCircle2, Zap, Play, FileTerminal, Brain } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useEffect, useState, useMemo } from "react";
import type { ProjectConfig } from "../types";

interface GenerationProgressProps {
  stage: string;
  percent: number;
  onCancel: () => void;
  config?: ProjectConfig;  // Pass config to determine which steps to show
}

function isCombinedFrameworkRun(config?: ProjectConfig): boolean {
  return config?.mode === "framework" && config?.generationHasTestCases === true;
}

// All possible pipeline stages for Auto Playpilot - using amber color scheme
const ALL_PIPELINE_STAGES = [
  {
    id: "config",
    keys: ["saving", "validating", "config", "settings"],
    percentRange: [0, 10],
    label: "Config",
    fullLabel: "Configuration",
    description: "Saving and validating configuration settings",
    Icon: Settings,
    gradient: "from-amber-500 to-amber-600",
    condition: () => true, // Always show
  },
  {
    id: "knowledge",
    keys: ["querying knowledge base", "kb context", "kb retrieval", "knowledge base", "rag"],
    percentRange: [11, 18],
    label: "Knowledge",
    fullLabel: "Knowledge Base",
    description: "Querying RAG knowledge base for domain context",
    Icon: Brain,
    gradient: "from-purple-500 to-purple-600",
    condition: (config?: ProjectConfig) => config?.kb_enabled === true, // Only if KB enabled
  },
  {
    id: "upload",
    keys: ["uploading", "files", "extracting", "locators", "live"],
    percentRange: [19, 30],
    label: "Extract",
    fullLabel: "Locator Extraction",
    description: "Extracting locators from test case files",
    Icon: Target,
    gradient: "from-amber-600 to-amber-400",
    condition: (config?: ProjectConfig) => config?.mode === "test-script" || isCombinedFrameworkRun(config),
  },
  {
    id: "structure",
    keys: ["creating", "structure", "folder", "project"],
    percentRange: [31, 45],
    label: "Structure",
    fullLabel: "Project Structure",
    description: "Creating folder structure and config files",
    Icon: FolderTree,
    gradient: "from-amber-400 to-amber-500",
    condition: () => true, // Always show
  },
  {
    id: "pages",
    keys: ["generating_utils", "utility", "helpers", "generating_pages", "page", "objects"],
    percentRange: [46, 60],
    label: "Pages",
    fullLabel: "Page Objects",
    description: "Generating utility helpers and page objects",
    Icon: FileCode,
    gradient: "from-amber-500 to-amber-400",
    condition: (config?: ProjectConfig) => config?.testTypes?.includes("Web UI") ?? true, // Only for Web UI
  },
  {
    id: "tests",
    keys: ["generating_tests", "test", "templates", "generating_fixtures", "fixtures"],
    percentRange: [61, 80],
    label: "Tests",
    fullLabel: "Test Generation",
    description: "Creating test templates and fixtures",
    Icon: TestTube,
    gradient: "from-amber-600 to-amber-500",
    condition: (config?: ProjectConfig) => config?.mode === "test-script" || isCombinedFrameworkRun(config),
  },
  {
    id: "pipeline",
    keys: ["generating_pipeline", "ci", "cd", "pipeline"],
    percentRange: [81, 90],
    label: "CI/CD",
    fullLabel: "CI/CD Pipeline",
    description: "Configuring CI/CD pipeline integration",
    Icon: FileTerminal,
    gradient: "from-amber-400 to-amber-500",
    condition: (config?: ProjectConfig) => !!config?.pipeline, // Only if pipeline is selected
  },
  {
    id: "finalize",
    keys: ["generating_docs", "documentation", "validating_framework", "finalizing", "complete"],
    percentRange: [91, 100],
    label: "Finalize",
    fullLabel: "Finalization",
    description: "Generating documentation and finalizing project",
    Icon: FileText,
    gradient: "from-amber-400 to-amber-600",
    condition: () => true, // Always show
  },
];

// Filter and recalculate stages based on config
function getActiveStages(config?: ProjectConfig) {
  const activeStages = ALL_PIPELINE_STAGES.filter(s => s.condition(config));
  
  // Recalculate percent ranges based on active stages
  const rangePerStage = 100 / activeStages.length;
  return activeStages.map((stage, i) => ({
    ...stage,
    percentRange: [
      Math.round(i * rangePerStage),
      Math.round((i + 1) * rangePerStage)
    ] as [number, number],
  }));
}

function getStageIndex(stageKey: string, percent: number, stages: typeof ALL_PIPELINE_STAGES): number {
  const lower = (stageKey || "").toLowerCase();
  
  for (let i = 0; i < stages.length; i++) {
    if (stages[i].keys.some(k => lower.includes(k))) {
      return i;
    }
  }
  
  for (let i = 0; i < stages.length; i++) {
    const [min, max] = stages[i].percentRange;
    if (percent >= min && percent <= max) {
      return i;
    }
  }
  
  if (percent >= 90) return stages.length - 1;
  return 0;
}

export function GenerationProgress({ stage, percent, onCancel, config }: GenerationProgressProps) {
  // Get active stages based on config
  const PIPELINE_STAGES = useMemo(() => getActiveStages(config), [config]);
  
  const targetIndex = getStageIndex(stage, percent, PIPELINE_STAGES);
  const [displayedIndex, setDisplayedIndex] = useState(0);
  const [displayedPercent, setDisplayedPercent] = useState(0);
  const [maxReachedIndex, setMaxReachedIndex] = useState(0);
  const [maxReachedPercent, setMaxReachedPercent] = useState(0);

  // Track max reached index (never go backward in the UI)
  useEffect(() => {
    if (targetIndex > maxReachedIndex) {
      setMaxReachedIndex(targetIndex);
    }
  }, [targetIndex, maxReachedIndex]);

  // Track max reached percent (never go backward in the UI)
  useEffect(() => {
    if (percent > maxReachedPercent) {
      setMaxReachedPercent(percent);
    }
  }, [percent, maxReachedPercent]);

  // Use the higher of target or max reached (prevents going backward)
  const effectiveTargetIndex = Math.max(targetIndex, maxReachedIndex);
  const effectivePercent = Math.max(percent, maxReachedPercent);

  useEffect(() => {
    if (effectiveTargetIndex > displayedIndex) {
      const timer = setTimeout(() => {
        setDisplayedIndex(prev => Math.min(prev + 1, effectiveTargetIndex));
      }, 800);
      return () => clearTimeout(timer);
    }
  }, [effectiveTargetIndex, displayedIndex]);

  useEffect(() => {
    const diff = effectivePercent - displayedPercent;
    if (diff > 1) {
      // Only animate forward, not backward
      const step = Math.min(2, diff);
      const timer = setTimeout(() => {
        setDisplayedPercent(prev => Math.min(prev + step, effectivePercent));
      }, 30);
      return () => clearTimeout(timer);
    } else if (diff > 0) {
      setDisplayedPercent(effectivePercent);
    }
  }, [effectivePercent, displayedPercent]);

  const currentIndex = displayedIndex;
  const currentStage = PIPELINE_STAGES[currentIndex];
  const smoothPercent = Math.round(displayedPercent);

  const stageProgress = useMemo(() => {
    const [min, max] = currentStage.percentRange;
    const range = max - min;
    if (range === 0) return 100;
    return Math.min(100, Math.max(0, ((smoothPercent - min) / range) * 100));
  }, [smoothPercent, currentStage]);

  return (
    <div className="flex flex-col items-center justify-center py-10 px-4 space-y-10 relative min-h-[500px]">
      <div className="relative z-10 flex flex-col items-center space-y-8">
        <div className="relative">
          <div className="absolute inset-0 w-36 h-36 rounded-full border-4 border-transparent border-t-amber-500/40 animate-spin" style={{ animationDuration: '3s' }} />
          
          <svg className="w-36 h-36 -rotate-90" viewBox="0 0 100 100">
            <circle cx="50" cy="50" r="45" fill="none" stroke="currentColor" strokeWidth="2" className="text-muted/30" />
            <circle
              cx="50" cy="50" r="45" fill="none"
              stroke="url(#progressGradientPlaypilot)"
              strokeWidth="3" strokeLinecap="round"
              strokeDasharray={`${smoothPercent * 2.83} 283`}
              className="transition-all duration-700 ease-out"
            />
            <circle
              cx={50 + 45 * Math.cos((smoothPercent / 100) * 2 * Math.PI)}
              cy={50 + 45 * Math.sin((smoothPercent / 100) * 2 * Math.PI)}
              r="4" fill="url(#progressGradientPlaypilot)" className="animate-pulse"
            />
            <defs>
              <linearGradient id="progressGradientPlaypilot" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#f59e0b" />
                <stop offset="100%" stopColor="#d97706" />
              </linearGradient>
            </defs>
          </svg>
          
          <div className="absolute inset-0 flex items-center justify-center">
            <div className={cn("w-20 h-20 rounded-2xl flex items-center justify-center shadow-xl transition-all duration-500 bg-gradient-to-br", currentStage.gradient)}>
              <currentStage.Icon className="w-9 h-9 text-white" />
            </div>
          </div>
        </div>

        <div className="text-center">
          <div className="text-5xl font-bold bg-gradient-to-r from-amber-500 to-amber-600 bg-clip-text text-transparent tabular-nums">
            {smoothPercent}%
          </div>
          <div className="text-sm text-muted-foreground mt-1">completed</div>
        </div>

        <div className="text-center space-y-2 max-w-2xl px-4">
          <h3 className="text-2xl font-semibold text-foreground tracking-tight">{currentStage.fullLabel}</h3>
          <p className="text-base text-muted-foreground leading-relaxed whitespace-nowrap overflow-hidden text-ellipsis">
            {currentStage.description}
          </p>
        </div>
      </div>

      <div className="w-full max-w-3xl relative z-10">
        <div className="flex items-start justify-between gap-1 sm:gap-2">
          {PIPELINE_STAGES.map((s, i) => {
            const isComplete = i < currentIndex;
            const isCurrent = i === currentIndex;
            const isPending = i > currentIndex;
            const { Icon } = s;

            return (
              <div key={s.id} className="flex-1 flex flex-col items-center relative z-10">
                <div className="relative">
                  <div className={cn(
                    "w-12 h-12 sm:w-14 sm:h-14 rounded-xl flex items-center justify-center transition-all duration-500 border-2",
                    isComplete && "bg-card border-amber-500 text-amber-500",
                    isCurrent && "bg-gradient-to-br border-transparent text-white shadow-lg scale-110",
                    isCurrent && s.gradient,
                    isPending && "bg-card border-muted-foreground/20 text-muted-foreground/40"
                  )}>
                    {isComplete ? <CheckCircle2 className="w-6 h-6" /> : <Icon className={cn("w-5 h-5 sm:w-6 sm:h-6", isCurrent && "animate-pulse")} />}
                  </div>
                  {isCurrent && (
                    <div className="absolute -bottom-1 left-1/2 -translate-x-1/2">
                      <div className="w-2 h-2 rounded-full bg-amber-500 animate-bounce" />
                    </div>
                  )}
                </div>
                <span className={cn("mt-3 text-xs font-medium text-center transition-all duration-300",
                  isComplete && "text-amber-500", isCurrent && "text-foreground font-semibold", isPending && "text-muted-foreground/40"
                )}>{s.label}</span>
                {isCurrent && (
                  <div className="w-full mt-2 h-1 bg-muted/50 rounded-full overflow-hidden">
                    <div className={cn("h-full rounded-full transition-all duration-500 bg-gradient-to-r", s.gradient)} style={{ width: `${stageProgress}%` }} />
                  </div>
                )}
              </div>
            );
          })}
        </div>
        <div className="absolute top-6 sm:top-7 left-[8%] right-[8%] h-0.5 bg-muted/30 -z-10" />
        <div className="absolute top-6 sm:top-7 left-[8%] h-0.5 bg-gradient-to-r from-amber-500 to-amber-600 -z-10 transition-all duration-700"
          style={{ width: `${Math.min(84, (currentIndex / (PIPELINE_STAGES.length - 1)) * 84)}%` }} />
      </div>

      <div className="text-center space-y-4 relative z-10">
        <p className="text-sm text-muted-foreground flex items-center justify-center gap-2">
          <Play className="w-4 h-4 text-amber-500" />
          {config?.mode === "test-script"
            ? "Generating Playwright test scripts — typically 30–90 seconds"
            : isCombinedFrameworkRun(config)
              ? "Generating framework and Playwright test scripts — typically 30–90 seconds"
              : "Generating test automation framework — typically 30–90 seconds"}
        </p>
        <Button variant="ghost" size="sm" onClick={onCancel} className="text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-all">
          <X className="w-4 h-4 mr-1.5" /> Cancel
        </Button>
      </div>
    </div>
  );
}
