"use client";

import { FileSearch, Shield, Layers, Sparkles, CheckCircle2, X, Zap } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useEffect, useState, useMemo } from "react";

interface CompareProgressProps {
  stage:    string;
  percent:  number;
  onCancel: () => void;
}

const PIPELINE_STAGES = [
  {
    id: "extract",
    keys: ["extracting", "extract", "reading"],
    label: "Extract",
    fullLabel: "Text Extraction",
    description: "Reading PDF text & structure",
    Icon: FileSearch,
    gradient: "from-fuchsia-500 to-fuchsia-600",
  },
  {
    id: "exclude",
    keys: ["exclusion", "applying", "masking"],
    label: "Exclude",
    fullLabel: "Smart Exclusions",
    description: "Applying exclusion rules to mask dynamic content",
    Icon: Shield,
    gradient: "from-rose-500 to-rose-600",
  },
  {
    id: "diff",
    keys: ["diff", "comparing", "table", "computing"],
    label: "Diff",
    fullLabel: "Diff Analysis",
    description: "Computing text & table diff between documents",
    Icon: Layers,
    gradient: "from-violet-500 to-violet-600",
  },
  {
    id: "ai",
    keys: ["ai", "llm", "analysis", "assembling", "narrat"],
    label: "AI Analysis",
    fullLabel: "AI Narration",
    description: "Generating AI semantic summary of changes",
    Icon: Sparkles,
    gradient: "from-amber-500 to-amber-600",
  },
  {
    id: "report",
    keys: ["complete", "report", "finaliz"],
    label: "Report",
    fullLabel: "Final Report",
    description: "Building the final comparison report",
    Icon: CheckCircle2,
    gradient: "from-emerald-500 to-emerald-600",
  },
];

const CIRCUMFERENCE = 2 * Math.PI * 45;
const PDF_GRADIENT_ID = "pdf-cmp-progress-gradient";

function getStageIndex(stage: string, percent: number): number {
  const lower = (stage || "").toLowerCase();
  for (let i = 0; i < PIPELINE_STAGES.length; i++) {
    if (PIPELINE_STAGES[i].keys.some((k) => lower.includes(k))) return i;
  }
  return Math.min(
    Math.floor((percent / 100) * PIPELINE_STAGES.length),
    PIPELINE_STAGES.length - 1,
  );
}

export function CompareProgressDisplay({ stage, percent, onCancel }: CompareProgressProps) {
  const targetIdx = getStageIndex(stage, percent);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [smoothPct, setSmoothPct]   = useState(0);

  // Animate stage index forward one at a time
  useEffect(() => {
    if (targetIdx > currentIdx) {
      const t = setTimeout(() => setCurrentIdx((p) => Math.min(p + 1, targetIdx)), 700);
      return () => clearTimeout(t);
    } else if (targetIdx < currentIdx) {
      setCurrentIdx(targetIdx);
    }
  }, [targetIdx, currentIdx]);

  // Smooth percent counter
  useEffect(() => {
    const diff = percent - smoothPct;
    if (Math.abs(diff) > 0.5) {
      const t = setTimeout(
        () => setSmoothPct((p) => p + (diff > 0 ? Math.min(2, diff) : Math.max(-2, diff))),
        16,
      );
      return () => clearTimeout(t);
    }
  }, [percent, smoothPct]);

  const currentStage = PIPELINE_STAGES[currentIdx];

  const stageProgress = useMemo(() => {
    const rangePerStage = 100 / PIPELINE_STAGES.length;
    const stageMin = currentIdx * rangePerStage;
    const range = rangePerStage;
    return Math.min(100, Math.max(0, ((smoothPct - stageMin) / range) * 100));
  }, [smoothPct, currentIdx]);

  const displayPct = Math.round(smoothPct);

  return (
    <div className="flex flex-col items-center justify-center py-10 px-4 space-y-10 min-h-[520px]">

      {/* Central ring + icon */}
      <div className="flex flex-col items-center space-y-6">
        <div className="relative">
          {/* Spinning accent ring */}
          <div
            className="absolute inset-0 w-36 h-36 rounded-full border-4 border-transparent border-t-fuchsia-500/40 animate-spin"
            style={{ animationDuration: "3s" }}
          />
          {/* SVG progress arc */}
          <svg className="w-36 h-36 -rotate-90" viewBox="0 0 100 100">
            <circle cx="50" cy="50" r="45" fill="none" stroke="currentColor" strokeWidth="2" className="text-muted/30" />
            <circle
              cx="50" cy="50" r="45"
              fill="none"
              stroke={`url(#${PDF_GRADIENT_ID})`}
              strokeWidth="3"
              strokeLinecap="round"
              strokeDasharray={`${(smoothPct / 100) * CIRCUMFERENCE} ${CIRCUMFERENCE}`}
            />
            {smoothPct > 0 && (
              <circle
                cx={50 + 45 * Math.cos((smoothPct / 100) * 2 * Math.PI)}
                cy={50 + 45 * Math.sin((smoothPct / 100) * 2 * Math.PI)}
                r="4"
                fill={`url(#${PDF_GRADIENT_ID})`}
                className="animate-pulse"
              />
            )}
            <defs>
              <linearGradient id={PDF_GRADIENT_ID} x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#d946ef" />
                <stop offset="100%" stopColor="#e11d48" />
              </linearGradient>
            </defs>
          </svg>
          {/* Center stage icon */}
          <div className="absolute inset-0 flex items-center justify-center">
            <div className={cn(
              "w-20 h-20 rounded-2xl flex items-center justify-center shadow-xl transition-all duration-500 bg-gradient-to-br",
              currentStage.gradient,
            )}>
              <currentStage.Icon className="w-9 h-9 text-white animate-pulse" />
            </div>
          </div>
        </div>

        {/* Percentage */}
        <div className="text-center">
          <div className="text-5xl font-bold bg-gradient-to-r from-fuchsia-500 to-rose-600 bg-clip-text text-transparent tabular-nums">
            {displayPct}%
          </div>
          <div className="text-sm text-muted-foreground mt-1">completed</div>
        </div>

        {/* Stage name + description */}
        <div className="text-center space-y-1.5 max-w-sm">
          <h3 className="text-2xl font-semibold text-foreground tracking-tight">
            {currentStage.fullLabel}
          </h3>
          <p className="text-base text-muted-foreground leading-relaxed">
            {stage || currentStage.description}
          </p>
        </div>
      </div>

      {/* Stage pipeline row */}
      <div className="w-full max-w-2xl relative">
        <div className="flex items-start justify-between gap-1">
          {PIPELINE_STAGES.map((s, i) => {
            const isDone    = i < currentIdx;
            const isActive  = i === currentIdx;
            const isPending = i > currentIdx;
            const { Icon } = s;
            return (
              <div key={s.id} className="flex-1 flex flex-col items-center relative z-10">
                <div className="relative">
                  <div className={cn(
                    "w-12 h-12 rounded-xl flex items-center justify-center transition-all duration-500 border-2",
                    isDone    && "bg-card border-fuchsia-500 text-fuchsia-500",
                    isActive  && `bg-gradient-to-br ${s.gradient} border-transparent text-white shadow-lg scale-110`,
                    isPending && "bg-card border-muted-foreground/20 text-muted-foreground/40",
                  )}>
                    {isDone
                      ? <CheckCircle2 className="w-5 h-5" />
                      : <Icon className={cn("w-5 h-5", isActive && "animate-pulse")} />}
                  </div>
                  {isActive && (
                    <div className="absolute -bottom-1 left-1/2 -translate-x-1/2">
                      <div className="w-2 h-2 rounded-full bg-fuchsia-500 animate-bounce" />
                    </div>
                  )}
                </div>
                <span className={cn(
                  "mt-3 text-xs font-medium text-center transition-all duration-300",
                  isDone    && "text-fuchsia-500",
                  isActive  && "text-foreground font-semibold",
                  isPending && "text-muted-foreground/40",
                )}>
                  {s.label}
                </span>
                {isActive && (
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
        {/* Background connector */}
        <div className="absolute top-6 left-[8%] right-[8%] h-0.5 bg-muted/30 -z-10" />
        {/* Filled connector */}
        <div
          className="absolute top-6 left-[8%] h-0.5 bg-gradient-to-r from-fuchsia-500 to-rose-600 -z-10 transition-all duration-700"
          style={{ width: `${Math.min(84, (currentIdx / (PIPELINE_STAGES.length - 1)) * 84)}%` }}
        />
      </div>

      {/* Footer */}
      <div className="text-center space-y-4">
        <p className="text-sm text-muted-foreground flex items-center justify-center gap-2">
          <Zap className="w-4 h-4 text-amber-500" />
          Processing typically takes 15–60 seconds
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
