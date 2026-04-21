"use client";

import { X, Shield, Search, AlertTriangle, Bug, Lock, FileWarning, CheckCircle2, Zap, Target } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useEffect, useState, useMemo } from "react";

interface ProgressDisplayProps {
  stage: string;
  percent: number;
  onCancel?: () => void;
}

// Pipeline stages matching Secure-Xi backend flow - using red color scheme
const PIPELINE_STAGES = [
  {
    id: "discovery",
    keys: ["discovering", "asset", "mapping", "attack surface"],
    percentRange: [0, 15],
    label: "Discover",
    fullLabel: "Asset Discovery",
    description: "Discovering assets & mapping attack surface",
    Icon: Search,
    gradient: "from-red-500 to-red-600",
    iconBg: "bg-red-500",
  },
  {
    id: "threat",
    keys: ["threat", "stride", "modeling"],
    percentRange: [16, 30],
    label: "Threat",
    fullLabel: "Threat Modeling",
    description: "Running STRIDE threat modeling",
    Icon: AlertTriangle,
    gradient: "from-red-600 to-red-400",
    iconBg: "bg-red-600",
  },
  {
    id: "scanning",
    keys: ["sast", "dast", "scan", "orchestrat"],
    percentRange: [31, 50],
    label: "Scan",
    fullLabel: "Security Scanning",
    description: "Orchestrating SAST/DAST scans",
    Icon: Shield,
    gradient: "from-red-400 to-red-500",
    iconBg: "bg-red-400",
  },
  {
    id: "testing",
    keys: ["api", "testing", "fuzzing", "pen test", "vulnerability"],
    percentRange: [51, 70],
    label: "Test",
    fullLabel: "Security Testing",
    description: "API testing & fuzzing scenarios",
    Icon: Bug,
    gradient: "from-red-500 to-red-400",
    iconBg: "bg-red-500",
  },
  {
    id: "analysis",
    keys: ["cve", "dependencies", "analys", "strategy"],
    percentRange: [71, 85],
    label: "Analyze",
    fullLabel: "CVE Analysis",
    description: "Analyzing dependencies for CVEs",
    Icon: FileWarning,
    gradient: "from-red-600 to-red-500",
    iconBg: "bg-red-600",
  },
  {
    id: "finalize",
    keys: ["remediation", "backlog", "complete", "final", "report"],
    percentRange: [86, 100],
    label: "Finalize",
    fullLabel: "Finalization",
    description: "Building remediation backlog & report",
    Icon: Target,
    gradient: "from-red-400 to-red-600",
    iconBg: "bg-red-400",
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

export function ProgressDisplay({ stage, percent, onCancel }: ProgressDisplayProps) {
  const targetIndex = getStageIndex(stage, percent);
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
    const diff = percent - displayedPercent;
    if (Math.abs(diff) > 1) {
      const step = diff > 0 ? Math.min(2, diff) : Math.max(-2, diff);
      const timer = setTimeout(() => {
        setDisplayedPercent(prev => prev + step);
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
    const [min, max] = currentStage.percentRange;
    const range = max - min;
    if (range === 0) return 100;
    return Math.min(100, Math.max(0, ((smoothPercent - min) / range) * 100));
  }, [smoothPercent, currentStage]);

  return (
    <div className="flex flex-col items-center justify-center py-10 px-4 space-y-10 relative min-h-[500px]">
      <div className="relative z-10 flex flex-col items-center space-y-8">
        <div className="relative">
          <div className="absolute inset-0 w-36 h-36 rounded-full border-4 border-transparent border-t-red-500/40 animate-spin" style={{ animationDuration: '3s' }} />
          <svg className="w-36 h-36 -rotate-90" viewBox="0 0 100 100">
            <circle cx="50" cy="50" r="45" fill="none" stroke="currentColor" strokeWidth="2" className="text-muted/30" />
            <circle
              cx="50" cy="50" r="45" fill="none"
              stroke="url(#progressGradientSecure)"
              strokeWidth="3" strokeLinecap="round"
              strokeDasharray={`${smoothPercent * 2.83} 283`}
            />
            <circle
              cx={50 + 45 * Math.cos((smoothPercent / 100) * 2 * Math.PI)}
              cy={50 + 45 * Math.sin((smoothPercent / 100) * 2 * Math.PI)}
              r="4" fill="url(#progressGradientSecure)" className="animate-pulse"
            />
            <defs>
              <linearGradient id="progressGradientSecure" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#ef4444" />
                <stop offset="100%" stopColor="#dc2626" />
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
          <div className="text-5xl font-bold bg-gradient-to-r from-red-500 to-red-600 bg-clip-text text-transparent tabular-nums">
            {smoothPercent}%
          </div>
          <div className="text-sm text-muted-foreground mt-1">completed</div>
        </div>

        <div className="text-center space-y-2 max-w-2xl px-4">
          <h3 className="text-2xl font-semibold text-foreground tracking-tight">{currentStage.fullLabel}</h3>
          <p className="text-base text-muted-foreground leading-relaxed whitespace-nowrap overflow-hidden text-ellipsis">
            {stage || currentStage.description}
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
                    isComplete && "bg-card border-red-500 text-red-500",
                    isCurrent && "bg-gradient-to-br border-transparent text-white shadow-lg scale-110",
                    isCurrent && s.gradient,
                    isPending && "bg-card border-muted-foreground/20 text-muted-foreground/40"
                  )}>
                    {isComplete ? <CheckCircle2 className="w-6 h-6" /> : <Icon className={cn("w-5 h-5 sm:w-6 sm:h-6", isCurrent && "animate-pulse")} />}
                  </div>
                  {isCurrent && (
                    <div className="absolute -bottom-1 left-1/2 -translate-x-1/2">
                      <div className="w-2 h-2 rounded-full bg-red-500 animate-bounce" />
                    </div>
                  )}
                </div>
                <span className={cn("mt-3 text-xs font-medium text-center transition-all duration-300",
                  isComplete && "text-red-500", isCurrent && "text-foreground font-semibold", isPending && "text-muted-foreground/40"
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
        <div className="absolute top-6 sm:top-7 left-[8%] h-0.5 bg-gradient-to-r from-red-500 to-red-600 -z-10 transition-all duration-700"
          style={{ width: `${Math.min(84, (currentIndex / (PIPELINE_STAGES.length - 1)) * 84)}%` }} />
      </div>

      <div className="text-center space-y-4 relative z-10">
        <p className="text-sm text-muted-foreground flex items-center justify-center gap-2">
          <Zap className="w-4 h-4 text-amber-500" />
          Running 8 security agents — typically takes 2–3 minutes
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
