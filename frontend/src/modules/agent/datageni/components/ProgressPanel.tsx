"use client";

/**
 * DataGeni progress display — visually consistent with DeepSpeci/CaseGeni
 * ProgressDisplay components, but cyan-themed and using DataGeni's actual
 * pipeline stages (load → schema → packs → generate → validate → export).
 */
import { useEffect, useMemo, useState } from "react";
import {
  Brain,
  CheckCircle2,
  Database,
  FileSearch,
  ShieldCheck,
  Sparkles,
  X,
  Zap,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface ProgressPanelProps {
  stage: string;
  percent: number;
  detail?: string;
  useLLM: boolean;
  onCancel: () => void;
}

const ALL_STAGES = [
  {
    id: "load",
    keys: ["load", "starting", "received"],
    label: "Load",
    fullLabel: "Input Loading",
    description: "Reading test cases & inputs",
    Icon: FileSearch,
    gradient: "from-cyan-500 to-cyan-600",
  },
  {
    id: "infer",
    keys: ["infer", "schema", "llm schema"],
    label: "Schema",
    fullLabel: "Schema Inference",
    description: "Inferring entities & fields from inputs",
    Icon: Brain,
    gradient: "from-sky-500 to-cyan-500",
  },
  {
    id: "compliance",
    keys: ["compliance", "pack"],
    label: "Packs",
    fullLabel: "Compliance Packs",
    description: "Resolving regulatory packs (PII / PCI / PHI)",
    Icon: ShieldCheck,
    gradient: "from-cyan-600 to-cyan-400",
  },
  {
    id: "generate",
    keys: ["generate", "generating", "row"],
    label: "Generate",
    fullLabel: "Row Generation",
    description: "Generating synthetic rows per entity",
    Icon: Sparkles,
    gradient: "from-cyan-500 to-cyan-400",
  },
  {
    id: "validate",
    keys: ["validate", "validating"],
    label: "Validate",
    fullLabel: "Compliance Validation",
    description: "Scanning rows for PII/PCI leakage",
    Icon: CheckCircle2,
    gradient: "from-cyan-600 to-cyan-500",
  },
  {
    id: "export",
    keys: ["export", "exporting", "complete", "done"],
    label: "Export",
    fullLabel: "Export Bundles",
    description: "Building JSON / CSV / Excel bundles",
    Icon: Database,
    gradient: "from-cyan-400 to-cyan-600",
  },
];

function getStageIndex(stageKey: string, percent: number): number {
  const lower = (stageKey || "").toLowerCase();
  for (let i = 0; i < ALL_STAGES.length; i++) {
    if (ALL_STAGES[i].keys.some((k) => lower.includes(k))) return i;
  }
  if (percent >= 92) return 5;
  if (percent >= 80) return 4;
  if (percent >= 55) return 3;
  if (percent >= 35) return 2;
  if (percent >= 15) return 1;
  return 0;
}

export function ProgressPanel({ stage, percent, detail, useLLM, onCancel }: ProgressPanelProps) {
  void useLLM;
  const PIPELINE_STAGES = ALL_STAGES;
  const targetIndex = useMemo(() => getStageIndex(stage, percent), [stage, percent]);
  const [displayedIndex, setDisplayedIndex] = useState(0);
  const [displayedPercent, setDisplayedPercent] = useState(0);

  useEffect(() => {
    if (targetIndex > displayedIndex) {
      const timer = setTimeout(() => {
        setDisplayedIndex((prev) => Math.min(prev + 1, targetIndex));
      }, 600);
      return () => clearTimeout(timer);
    } else if (targetIndex < displayedIndex) {
      setDisplayedIndex(targetIndex);
    }
  }, [targetIndex, displayedIndex]);

  useEffect(() => {
    const diff = percent - displayedPercent;
    if (Math.abs(diff) > 1) {
      const step = diff > 0 ? Math.min(2, diff) : Math.max(-2, diff);
      const timer = setTimeout(() => {
        setDisplayedPercent((prev) => prev + step);
      }, 30);
      return () => clearTimeout(timer);
    } else {
      setDisplayedPercent(percent);
    }
  }, [percent, displayedPercent]);

  const currentIndex = displayedIndex;
  const currentStage = PIPELINE_STAGES[currentIndex];
  const smoothPercent = Math.round(displayedPercent);

  const stageProgress = useMemo(() => {
    const rangePer = 100 / PIPELINE_STAGES.length;
    const min = currentIndex * rangePer;
    const max = (currentIndex + 1) * rangePer;
    const range = max - min;
    if (range === 0) return 100;
    return Math.min(100, Math.max(0, ((smoothPercent - min) / range) * 100));
  }, [smoothPercent, currentIndex, PIPELINE_STAGES.length]);

  return (
    <div className="flex flex-col items-center justify-center py-10 px-4 space-y-10 relative min-h-[500px] bg-card border border-border rounded-xl">
      <div className="relative z-10 flex flex-col items-center space-y-8">
        {/* Animated ring + center icon */}
        <div className="relative">
          <div
            className="absolute inset-0 w-36 h-36 rounded-full border-4 border-transparent border-t-cyan-500/40 animate-spin"
            style={{ animationDuration: "3s" }}
          />
          <svg className="w-36 h-36 -rotate-90" viewBox="0 0 100 100">
            <circle
              cx="50"
              cy="50"
              r="45"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              className="text-muted/30"
            />
            <circle
              cx="50"
              cy="50"
              r="45"
              fill="none"
              stroke="url(#progressGradientDatageni)"
              strokeWidth="3"
              strokeLinecap="round"
              strokeDasharray={`${smoothPercent * 2.83} 283`}
            />
            <circle
              cx={50 + 45 * Math.cos((smoothPercent / 100) * 2 * Math.PI)}
              cy={50 + 45 * Math.sin((smoothPercent / 100) * 2 * Math.PI)}
              r="4"
              fill="url(#progressGradientDatageni)"
              className="animate-pulse"
            />
            <defs>
              <linearGradient id="progressGradientDatageni" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#06b6d4" />
                <stop offset="100%" stopColor="#0891b2" />
              </linearGradient>
            </defs>
          </svg>
          <div className="absolute inset-0 flex items-center justify-center">
            <div
              className={cn(
                "w-20 h-20 rounded-2xl flex items-center justify-center shadow-xl transition-all duration-500 bg-gradient-to-br",
                currentStage.gradient,
              )}
            >
              <currentStage.Icon className="w-9 h-9 text-white" />
            </div>
          </div>
        </div>

        <div className="text-center">
          <div className="text-5xl font-bold bg-gradient-to-r from-cyan-500 to-cyan-700 bg-clip-text text-transparent tabular-nums">
            {smoothPercent}%
          </div>
          <div className="text-sm text-muted-foreground mt-1">completed</div>
        </div>

        <div className="text-center space-y-2 max-w-2xl px-4">
          <h3 className="text-2xl font-semibold text-foreground tracking-tight">
            {currentStage.fullLabel}
          </h3>
          <p className="text-base text-muted-foreground leading-relaxed whitespace-nowrap overflow-hidden text-ellipsis">
            {detail || stage || currentStage.description}
          </p>
        </div>
      </div>

      {/* Stepper */}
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
                  <div
                    className={cn(
                      "w-12 h-12 sm:w-14 sm:h-14 rounded-xl flex items-center justify-center transition-all duration-500 border-2",
                      isComplete && "bg-card border-cyan-500 text-cyan-500",
                      isCurrent && "bg-gradient-to-br border-transparent text-white shadow-lg scale-110",
                      isCurrent && s.gradient,
                      isPending && "bg-card border-muted-foreground/20 text-muted-foreground/40",
                    )}
                  >
                    {isComplete ? (
                      <CheckCircle2 className="w-6 h-6" />
                    ) : (
                      <Icon className={cn("w-5 h-5 sm:w-6 sm:h-6", isCurrent && "animate-pulse")} />
                    )}
                  </div>
                  {isCurrent && (
                    <div className="absolute -bottom-1 left-1/2 -translate-x-1/2">
                      <div className="w-2 h-2 rounded-full bg-cyan-500 animate-bounce" />
                    </div>
                  )}
                </div>
                <span
                  className={cn(
                    "mt-3 text-xs font-medium text-center transition-all duration-300",
                    isComplete && "text-cyan-500",
                    isCurrent && "text-foreground font-semibold",
                    isPending && "text-muted-foreground/40",
                  )}
                >
                  {s.label}
                </span>
                {isCurrent && (
                  <div className="w-full mt-2 h-1 bg-muted/50 rounded-full overflow-hidden">
                    <div
                      className={cn(
                        "h-full rounded-full transition-all duration-500 bg-gradient-to-r",
                        s.gradient,
                      )}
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
          className="absolute top-6 sm:top-7 left-[8%] h-0.5 bg-gradient-to-r from-cyan-500 to-cyan-600 -z-10 transition-all duration-700"
          style={{ width: `${Math.min(84, (currentIndex / (PIPELINE_STAGES.length - 1)) * 84)}%` }}
        />
      </div>

      <div className="text-center space-y-4 relative z-10">
        <p className="text-sm text-muted-foreground flex items-center justify-center gap-2">
          <Zap className="w-4 h-4 text-amber-500" />
          Processing typically takes 20–60 seconds
        </p>
        <Button
          variant="ghost"
          size="sm"
          onClick={onCancel}
          className="text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-all"
        >
          <X className="w-4 h-4 mr-1.5" />
          Cancel
        </Button>
      </div>
    </div>
  );
}
