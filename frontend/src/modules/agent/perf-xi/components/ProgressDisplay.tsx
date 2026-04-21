"use client";

import { X, Settings, FileCode, Play, BarChart3, Bug, FileText, CheckCircle2, Zap, Gauge } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useEffect, useState, useMemo } from "react";
import type { PerfXiProgress } from "../types";

interface ProgressDisplayProps {
  progress: PerfXiProgress;
  onCancel?: () => void;
}

// Pipeline stages for Perf-Xi - using pink color scheme
const PIPELINE_STAGES = [
  {
    id: "setup",
    keys: ["starting", "initializing", "setup", "configuration", "init"],
    percentRange: [0, 15],
    label: "Setup",
    fullLabel: "Initializing Test",
    description: "Setting up performance test environment",
    Icon: Settings,
    gradient: "from-pink-500 to-pink-600",
  },
  {
    id: "script",
    keys: ["script", "generating", "preparing", "jmeter", "k6", "locust"],
    percentRange: [16, 30],
    label: "Script",
    fullLabel: "Script Generation",
    description: "Generating performance test scripts",
    Icon: FileCode,
    gradient: "from-pink-600 to-pink-400",
  },
  {
    id: "execute",
    keys: ["executing", "running", "test", "load", "stress", "benchmark"],
    percentRange: [31, 55],
    label: "Execute",
    fullLabel: "Test Execution",
    description: "Running load and stress tests",
    Icon: Play,
    gradient: "from-pink-400 to-pink-500",
  },
  {
    id: "collect",
    keys: ["collecting", "metrics", "data", "monitoring", "sampling"],
    percentRange: [56, 70],
    label: "Collect",
    fullLabel: "Metrics Collection",
    description: "Collecting performance metrics and data",
    Icon: BarChart3,
    gradient: "from-pink-500 to-pink-400",
  },
  {
    id: "analyze",
    keys: ["analyzing", "bottleneck", "anomaly", "threshold", "regression"],
    percentRange: [71, 85],
    label: "Analyze",
    fullLabel: "Performance Analysis",
    description: "Analyzing bottlenecks and anomalies",
    Icon: Bug,
    gradient: "from-pink-600 to-pink-500",
  },
  {
    id: "report",
    keys: ["report", "generating", "summary", "complete", "final", "done"],
    percentRange: [86, 100],
    label: "Report",
    fullLabel: "Report Generation",
    description: "Generating performance test report",
    Icon: FileText,
    gradient: "from-pink-400 to-pink-600",
  },
];

function getStageIndex(stageKey: string, percent: number): number {
  const lower = (stageKey || "").toLowerCase();
  
  for (let i = 0; i < PIPELINE_STAGES.length; i++) {
    if (PIPELINE_STAGES[i].keys.some(k => lower.includes(k))) {
      return i;
    }
  }
  
  for (let i = 0; i < PIPELINE_STAGES.length; i++) {
    const [min, max] = PIPELINE_STAGES[i].percentRange;
    if (percent >= min && percent <= max) {
      return i;
    }
  }
  
  if (percent >= 90) return PIPELINE_STAGES.length - 1;
  return 0;
}

export function ProgressDisplay({ progress, onCancel }: ProgressDisplayProps) {
  const targetIndex = getStageIndex(progress.stage, progress.percent);
  const [displayedIndex, setDisplayedIndex] = useState(0);
  const [displayedPercent, setDisplayedPercent] = useState(0);

  useEffect(() => {
    if (targetIndex > displayedIndex) {
      const timer = setTimeout(() => {
        setDisplayedIndex(prev => Math.min(prev + 1, targetIndex));
      }, 800);
      return () => clearTimeout(timer);
    } else if (targetIndex < displayedIndex) {
      setDisplayedIndex(targetIndex);
    }
  }, [targetIndex, displayedIndex]);

  useEffect(() => {
    const diff = progress.percent - displayedPercent;
    if (Math.abs(diff) > 1) {
      const step = diff > 0 ? Math.min(2, diff) : Math.max(-2, diff);
      const timer = setTimeout(() => {
        setDisplayedPercent(prev => prev + step);
      }, 30);
      return () => clearTimeout(timer);
    } else {
      setDisplayedPercent(progress.percent);
    }
  }, [progress.percent, displayedPercent]);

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
          <div className="absolute inset-0 w-36 h-36 rounded-full border-4 border-transparent border-t-pink-500/40 animate-spin" style={{ animationDuration: '3s' }} />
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
                    isComplete && "bg-card border-pink-500 text-pink-500",
                    isCurrent && "bg-gradient-to-br border-transparent text-white shadow-lg scale-110",
                    isCurrent && s.gradient,
                    isPending && "bg-card border-muted-foreground/20 text-muted-foreground/40"
                  )}>
                    {isComplete ? <CheckCircle2 className="w-6 h-6" /> : <Icon className={cn("w-5 h-5 sm:w-6 sm:h-6", isCurrent && "animate-pulse")} />}
                  </div>
                  {isCurrent && (
                    <div className="absolute -bottom-1 left-1/2 -translate-x-1/2">
                      <div className="w-2 h-2 rounded-full bg-pink-500 animate-bounce" />
                    </div>
                  )}
                </div>
                <span className={cn("mt-3 text-xs font-medium text-center transition-all duration-300",
                  isComplete && "text-pink-500", isCurrent && "text-foreground font-semibold", isPending && "text-muted-foreground/40"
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
        <div className="absolute top-6 sm:top-7 left-[8%] h-0.5 bg-gradient-to-r from-pink-500 to-pink-600 -z-10 transition-all duration-700"
          style={{ width: `${Math.min(84, (currentIndex / (PIPELINE_STAGES.length - 1)) * 84)}%` }} />
      </div>

      {/* Execution Log */}
      {progress.log.length > 0 && (
        <div className="w-full max-w-2xl relative z-10">
          <div className="rounded-lg bg-muted/30 border border-border p-3 max-h-32 overflow-auto">
            <ul className="space-y-1 text-xs font-mono text-muted-foreground">
              {progress.log.slice(-5).map((line, i) => (
                <li key={i} className="flex items-start gap-2">
                  <span className="text-pink-500">›</span>
                  <span className="break-all">{line}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      <div className="text-center space-y-4 relative z-10">
        <p className="text-sm text-muted-foreground flex items-center justify-center gap-2">
          <Gauge className="w-4 h-4 text-pink-500" />
          Running performance tests — duration depends on workload
        </p>
        {onCancel && (
          <Button variant="ghost" size="sm" onClick={onCancel} className="text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-all">
            <X className="w-4 h-4 mr-1.5" /> Cancel
          </Button>
        )}
      </div>
    </div>
  );
}
