"use client";

import {
  X,
  Settings,
  BarChart3,
  FileText,
  CheckCircle2,
  Gauge,
  FileSearch,
  Lightbulb,
  Sliders,
  Code2,
  Package,
  Download,
  Layers,
  TrendingUp,
  Activity,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useEffect, useState, useMemo } from "react";
import type { PerfXiMode, PerfXiProgress } from "../types";

interface ProgressDisplayProps {
  progress: PerfXiProgress;
  mode?: PerfXiMode;
  onCancel?: () => void;
}

// ─── Workload stages (greenfield & brownfield) ────────────────────────────────
const WORKLOAD_STAGES = [
  {
    id: "setup",
    keys: ["starting", "initializing", "setup", "configuration", "init", "reading", "parsing"],
    percentRange: [0, 16] as [number, number],
    label: "Initialize",
    fullLabel: "Initializing Analysis",
    description: "Reading input documents and configuring the analysis pipeline",
    Icon: Settings,
    gradient: "from-pink-500 to-pink-600",
  },
  {
    id: "extract",
    keys: ["extract", "classify", "detect", "identify", "layer", "chunk"],
    percentRange: [17, 35] as [number, number],
    label: "Extract",
    fullLabel: "Extracting Patterns",
    description: "Running LLM extraction engine on workload characteristics",
    Icon: FileSearch,
    gradient: "from-pink-600 to-pink-400",
  },
  {
    id: "workload",
    keys: ["workload", "pattern", "map", "profile", "model", "scenario"],
    percentRange: [36, 55] as [number, number],
    label: "Workload",
    fullLabel: "Workload Modelling",
    description: "Mapping traffic patterns and building workload models",
    Icon: BarChart3,
    gradient: "from-pink-400 to-pink-500",
  },
  {
    id: "strategy",
    keys: ["strategy", "test", "planning", "threshold", "target", "sla"],
    percentRange: [56, 75] as [number, number],
    label: "Strategy",
    fullLabel: "Test Strategy",
    description: "Generating test strategy, thresholds and SLA targets",
    Icon: Layers,
    gradient: "from-pink-500 to-pink-400",
  },
  {
    id: "analyze",
    keys: ["analyz", "bottleneck", "gap", "anomaly", "insight", "comparison"],
    percentRange: [76, 90] as [number, number],
    label: "Analyze",
    fullLabel: "Analysis & Insights",
    description: "Identifying gaps, bottlenecks and performance insights",
    Icon: TrendingUp,
    gradient: "from-pink-600 to-pink-500",
  },
  {
    id: "report",
    keys: ["report", "summary", "complete", "final", "done", "output"],
    percentRange: [91, 100] as [number, number],
    label: "Report",
    fullLabel: "Report Generation",
    description: "Compiling final workload report and recommendations",
    Icon: FileText,
    gradient: "from-pink-400 to-pink-600",
  },
];

// ─── Script automation stages ─────────────────────────────────────────────────
const SCRIPT_STAGES = [
  {
    id: "parse",
    keys: ["starting", "initializing", "reading", "parsing", "input", "setup"],
    percentRange: [0, 15] as [number, number],
    label: "Parse",
    fullLabel: "Parsing Requirements",
    description: "Reading test journey description and application structure",
    Icon: FileSearch,
    gradient: "from-pink-500 to-pink-600",
  },
  {
    id: "logic",
    keys: ["logic", "scenario", "planning", "generating logic", "test flow", "agent 1"],
    percentRange: [16, 40] as [number, number],
    label: "Logic",
    fullLabel: "Generating Test Logic",
    description: "Agent 1 — building test scenarios and user journey flows",
    Icon: Lightbulb,
    gradient: "from-pink-600 to-pink-400",
  },
  {
    id: "param",
    keys: ["param", "bundle", "data", "variable", "dataset", "agent 2", "review"],
    percentRange: [41, 60] as [number, number],
    label: "Parametrize",
    fullLabel: "Parametrizing & Bundling",
    description: "Agent 2 — injecting parameters, data sets and think times",
    Icon: Sliders,
    gradient: "from-pink-400 to-pink-500",
  },
  {
    id: "codegen",
    keys: ["code", "script", "generat", "writing", "agent 3", "jmeter", "k6", "locust", "gatling"],
    percentRange: [61, 80] as [number, number],
    label: "Generate",
    fullLabel: "Generating Script Code",
    description: "Agent 3 — writing ready-to-run performance test script files",
    Icon: Code2,
    gradient: "from-pink-500 to-pink-400",
  },
  {
    id: "package",
    keys: ["packag", "zip", "bundle", "compress", "finaliz"],
    percentRange: [81, 95] as [number, number],
    label: "Package",
    fullLabel: "Packaging Files",
    description: "Bundling all generated scripts and assets into a downloadable zip",
    Icon: Package,
    gradient: "from-pink-600 to-pink-500",
  },
  {
    id: "ready",
    keys: ["complete", "done", "ready", "download", "final", "success"],
    percentRange: [96, 100] as [number, number],
    label: "Ready",
    fullLabel: "Scripts Ready",
    description: "Your performance test scripts are packaged and ready to download",
    Icon: Download,
    gradient: "from-pink-400 to-pink-600",
  },
];

type Stage = typeof WORKLOAD_STAGES[number];

function getStageIndex(stages: Stage[], stageKey: string, percent: number): number {
  const lower = (stageKey || "").toLowerCase();

  for (let i = 0; i < stages.length; i++) {
    if (stages[i].keys.some((k) => lower.includes(k))) return i;
  }
  for (let i = 0; i < stages.length; i++) {
    const [min, max] = stages[i].percentRange;
    if (percent >= min && percent <= max) return i;
  }
  if (percent >= 90) return stages.length - 1;
  return 0;
}

export function ProgressDisplay({ progress, mode, onCancel }: ProgressDisplayProps) {
  const stages = mode === "script-automation" ? SCRIPT_STAGES : WORKLOAD_STAGES;

  const targetIndex = getStageIndex(stages, progress.stage, progress.percent);
  const [displayedIndex, setDisplayedIndex] = useState(0);
  const [displayedPercent, setDisplayedPercent] = useState(0);

  useEffect(() => {
    if (targetIndex > displayedIndex) {
      const timer = setTimeout(() => {
        setDisplayedIndex((prev) => Math.min(prev + 1, targetIndex));
      }, 800);
      return () => clearTimeout(timer);
    }
    // never go backwards — stages are one-directional
  }, [targetIndex, displayedIndex]);

  useEffect(() => {
    const diff = progress.percent - displayedPercent;
    if (diff > 1) {
      const step = Math.min(2, diff);
      const timer = setTimeout(() => {
        setDisplayedPercent((prev) => prev + step);
      }, 30);
      return () => clearTimeout(timer);
    } else if (diff > 0) {
      setDisplayedPercent(progress.percent);
    }
    // never animate backwards — only advance forward
  }, [progress.percent, displayedPercent]);

  const currentIndex = displayedIndex;
  const currentStage = stages[currentIndex];
  const smoothPercent = Math.round(displayedPercent);

  const stageProgress = useMemo(() => {
    const [min, max] = currentStage.percentRange;
    const range = max - min;
    if (range === 0) return 100;
    return Math.min(100, Math.max(0, ((smoothPercent - min) / range) * 100));
  }, [smoothPercent, currentStage]);

  const footerText =
    mode === "script-automation"
      ? "Generating performance test scripts — download will be ready on completion"
      : "Analysing workload — duration depends on input size";

  return (
    <div className="flex flex-col items-center justify-center py-10 px-4 space-y-10 relative min-h-[500px]">
      {/* Circular progress indicator */}
      <div className="relative z-10 flex flex-col items-center space-y-8">
        <div className="relative">
          <div
            className="absolute inset-0 w-36 h-36 rounded-full border-4 border-transparent border-t-pink-500/40 animate-spin"
            style={{ animationDuration: "3s" }}
          />
          <svg className="w-36 h-36 -rotate-90" viewBox="0 0 100 100">
            <circle cx="50" cy="50" r="45" fill="none" stroke="currentColor" strokeWidth="2" className="text-muted/30" />
            <circle
              cx="50" cy="50" r="45" fill="none"
              stroke="url(#progressGradientPerf)"
              strokeWidth="3" strokeLinecap="round"
              strokeDasharray={`${smoothPercent * 2.83} 283`}
            />
            <circle
              cx={50 + 45 * Math.cos((smoothPercent / 100) * 2 * Math.PI)}
              cy={50 + 45 * Math.sin((smoothPercent / 100) * 2 * Math.PI)}
              r="4" fill="url(#progressGradientPerf)" className="animate-pulse"
            />
            <defs>
              <linearGradient id="progressGradientPerf" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#ec4899" />
                <stop offset="100%" stopColor="#db2777" />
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
          <div className="text-5xl font-bold bg-gradient-to-r from-pink-500 to-pink-600 bg-clip-text text-transparent tabular-nums">
            {smoothPercent}%
          </div>
          <div className="text-sm text-muted-foreground mt-1">completed</div>
        </div>

        <div className="text-center space-y-2 max-w-2xl px-4">
          <h3 className="text-2xl font-semibold text-foreground tracking-tight">{currentStage.fullLabel}</h3>
          <p className="text-base text-muted-foreground leading-relaxed whitespace-nowrap overflow-hidden text-ellipsis">
            {progress.stage || currentStage.description}
          </p>
        </div>
      </div>

      {/* Stage pipeline tracker */}
      <div className="w-full max-w-3xl relative z-10">
        <div className="flex items-start justify-between gap-1 sm:gap-2">
          {stages.map((s, i) => {
            const isComplete = i < currentIndex;
            const isCurrent = i === currentIndex;
            const isPending = i > currentIndex;
            const { Icon } = s;

            return (
              <div key={s.id} className="flex-1 flex flex-col items-center relative z-10">
                <div className="relative">
                  <div className={cn(
                    "w-12 h-12 sm:w-14 sm:h-14 rounded-xl flex items-center justify-center transition-all duration-500 border-2",
                    isComplete && "bg-card border-pink-500 text-pink-500",
                    isCurrent && "bg-gradient-to-br border-transparent text-white shadow-lg scale-110",
                    isCurrent && s.gradient,
                    isPending && "bg-card border-muted-foreground/20 text-muted-foreground/40",
                  )}>
                    {isComplete
                      ? <CheckCircle2 className="w-6 h-6" />
                      : <Icon className={cn("w-5 h-5 sm:w-6 sm:h-6", isCurrent && "animate-pulse")} />}
                  </div>
                  {isCurrent && (
                    <div className="absolute -bottom-1 left-1/2 -translate-x-1/2">
                      <div className="w-2 h-2 rounded-full bg-pink-500 animate-bounce" />
                    </div>
                  )}
                </div>
                <span className={cn(
                  "mt-3 text-xs font-medium text-center transition-all duration-300",
                  isComplete && "text-pink-500",
                  isCurrent && "text-foreground font-semibold",
                  isPending && "text-muted-foreground/40",
                )}>
                  {s.label}
                </span>
                {isCurrent && (
                  <div className="w-full mt-2 h-1 bg-muted/50 rounded-full overflow-hidden">
                    <div
                      className={cn("h-full rounded-full transition-all duration-500 bg-gradient-to-r", s.gradient)}
                      style={{ width: `${stageProgress}%` }}
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>
        <div className="absolute top-6 sm:top-7 left-[8%] right-[8%] h-0.5 bg-muted/30 -z-10" />
        <div
          className="absolute top-6 sm:top-7 left-[8%] h-0.5 bg-gradient-to-r from-pink-500 to-pink-600 -z-10 transition-all duration-700"
          style={{ width: `${Math.min(84, (currentIndex / (stages.length - 1)) * 84)}%` }}
        />
      </div>

      {/* Footer */}
      <div className="text-center space-y-4 relative z-10">
        <p className="text-sm text-muted-foreground flex items-center justify-center gap-2">
          {mode === "script-automation"
            ? <Activity className="w-4 h-4 text-pink-500" />
            : <Gauge className="w-4 h-4 text-pink-500" />}
          {footerText}
        </p>
        {onCancel && (
          <Button
            variant="ghost"
            size="sm"
            onClick={onCancel}
            className="text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-all"
          >
            <X className="w-4 h-4 mr-1.5" /> Cancel
          </Button>
        )}
      </div>
    </div>
  );
}
