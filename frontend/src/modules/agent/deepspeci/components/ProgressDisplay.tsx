"use client";

import { X, FileSearch, Layers, Sparkles, CheckCircle2, Shield, RefreshCw, Target, Zap, Brain } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useEffect, useState, useMemo } from "react";

interface ProgressDisplayProps {
  stage: string;
  percent: number;
  onCancel: () => void;
  kbEnabled?: boolean;
}

// Pipeline stages with icons and descriptions - using DeepSpeci blue color scheme
// These stages match the actual DeepSpeci backend process flow
const ALL_PIPELINE_STAGES = [
  {
    id: "classify",
    keys: ["classifying", "detecting domain", "embeddings", "generating embeddings"],
    percentRange: [0, 25],
    label: "Classify",
    fullLabel: "Document Classification",
    description: "Classifying document & detecting domain",
    Icon: FileSearch,
    gradient: "from-blue-500 to-blue-600",
    iconBg: "bg-blue-500",
    requiresKB: false,
  },
  {
    id: "knowledge",
    keys: ["querying knowledge base", "kb context", "kb retrieval", "knowledge base"],
    percentRange: [26, 36],
    label: "Knowledge",
    fullLabel: "Knowledge Base",
    description: "Querying RAG knowledge base for domain context",
    Icon: Brain,
    gradient: "from-purple-500 to-purple-600",
    iconBg: "bg-purple-500",
    requiresKB: true,
  },
  {
    id: "extract",
    keys: ["retrieving context", "extracting features", "extracting capabilities"],
    percentRange: [37, 45],
    label: "Extract",
    fullLabel: "Feature Extraction",
    description: "Extracting features & capabilities",
    Icon: Layers,
    gradient: "from-blue-600 to-blue-400",
    iconBg: "bg-blue-600",
    requiresKB: false,
  },
  {
    id: "generate",
    keys: ["generating user stories", "parsing existing", "structuring stories"],
    percentRange: [46, 60],
    label: "Generate",
    fullLabel: "Story Generation",
    description: "Generating & structuring user stories",
    Icon: Sparkles,
    gradient: "from-blue-400 to-blue-500",
    iconBg: "bg-blue-400",
    requiresKB: false,
  },
  {
    id: "validate",
    keys: ["nlp pre-processing", "nlp preprocessing", "quality checks", "running quality gates", "pre-refinement", "quality gates"],
    percentRange: [61, 80],
    label: "Validate",
    fullLabel: "Quality Validation",
    description: "Running NLP checks & quality gates",
    Icon: Shield,
    gradient: "from-blue-500 to-blue-400",
    iconBg: "bg-blue-500",
    requiresKB: false,
  },
  {
    id: "refine",
    keys: ["refining stories", "refining", "critique", "gate compliance threshold"],
    percentRange: [81, 94],
    label: "Refine",
    fullLabel: "Story Refinement",
    description: "Refining stories & acceptance criteria",
    Icon: RefreshCw,
    gradient: "from-blue-600 to-blue-500",
    iconBg: "bg-blue-600",
    requiresKB: false,
  },
  {
    id: "finalize",
    keys: ["evaluating quality", "quality threshold", "max attempts", "retry", "threshold met", "complete"],
    percentRange: [95, 100],
    label: "Finalize",
    fullLabel: "Finalization",
    description: "Evaluating final quality score",
    Icon: Target,
    gradient: "from-blue-400 to-blue-600",
    iconBg: "bg-blue-400",
    requiresKB: false,
  },
];

function getActiveStages(kbEnabled: boolean) {
  const active = ALL_PIPELINE_STAGES.filter(s => !s.requiresKB || kbEnabled);
  const rangePerStage = 100 / active.length;
  return active.map((stage, i) => ({
    ...stage,
    percentRange: [
      Math.round(i * rangePerStage),
      Math.round((i + 1) * rangePerStage),
    ] as [number, number],
  }));
}

function getStageIndex(stageKey: string, percent: number, stages: ReturnType<typeof getActiveStages>): number {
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

export function ProgressDisplay({ stage, percent, onCancel, kbEnabled = false }: ProgressDisplayProps) {
  const PIPELINE_STAGES = useMemo(() => getActiveStages(kbEnabled), [kbEnabled]);
  const targetIndex = getStageIndex(stage, percent, PIPELINE_STAGES);
  const [displayedIndex, setDisplayedIndex] = useState(0);
  const [displayedPercent, setDisplayedPercent] = useState(0);
  const [pulsePhase, setPulsePhase] = useState(0);

  // Smooth stage transitions - don't jump stages, animate through them
  useEffect(() => {
    if (targetIndex > displayedIndex) {
      // Animate forward one stage at a time with delay
      const timer = setTimeout(() => {
        setDisplayedIndex(prev => Math.min(prev + 1, targetIndex));
      }, 800); // 800ms per stage transition
      return () => clearTimeout(timer);
    } else if (targetIndex < displayedIndex) {
      setDisplayedIndex(targetIndex);
    }
  }, [targetIndex, displayedIndex]);

  // Smooth percent animation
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

  // Smooth pulse animation
  useEffect(() => {
    const interval = setInterval(() => {
      setPulsePhase((p) => (p + 1) % 100);
    }, 50);
    return () => clearInterval(interval);
  }, []);

  // Calculate progress through current stage
  const stageProgress = useMemo(() => {
    const [min, max] = currentStage.percentRange;
    const range = max - min;
    if (range === 0) return 100;
    return Math.min(100, Math.max(0, ((smoothPercent - min) / range) * 100));
  }, [smoothPercent, currentStage]);

  return (
    <div className="flex flex-col items-center justify-center py-10 px-4 space-y-10 relative min-h-[500px]">

      {/* Main content */}
      <div className="relative z-10 flex flex-col items-center space-y-8">
        
        {/* Large animated icon with percentage */}
        <div className="relative">
         <div className="absolute inset-0 w-36 h-36 rounded-full border-4 border-transparent border-t-blue-500/40 animate-spin" style={{ animationDuration: '3s' }} />
          {/* Outer rotating ring */}
          <svg className="w-36 h-36 -rotate-90" viewBox="0 0 100 100">
            {/* Background circle */}
            <circle cx="50" cy="50" r="45" fill="none" stroke="currentColor" strokeWidth="2" className="text-muted/30" />
            {/* Progress arc */}
            <circle
              cx="50"
              cy="50"
              r="45"
              fill="none"
              stroke="url(#progressGradient)"
              strokeWidth="3"
              strokeLinecap="round"
              strokeDasharray={`${smoothPercent * 2.83} 283`}
            />
            {/* Animated glow dot at progress end */}
            <circle
              cx={50 + 45 * Math.cos((smoothPercent / 100) * 2 * Math.PI)}
              cy={50 + 45 * Math.sin((smoothPercent / 100) * 2 * Math.PI)}
              r="4"
              fill="url(#progressGradient)"
              className="animate-pulse"
            />
            <defs>
              <linearGradient id="progressGradient" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#3b82f6" />
                <stop offset="100%" stopColor="#2563eb" />
              </linearGradient>
            </defs>
          </svg>
          
          {/* Center icon */}
          <div className="absolute inset-0 flex items-center justify-center">
            <div className={cn(
              "w-20 h-20 rounded-2xl flex items-center justify-center shadow-xl transition-all duration-500",
              "bg-gradient-to-br",
              currentStage.gradient
            )}>
              <currentStage.Icon className="w-9 h-9 text-white" />
            </div>
          </div>
        </div>

        {/* Percentage display */}
        <div className="text-center">
          <div className="text-5xl font-bold bg-gradient-to-r from-blue-500 to-blue-600 bg-clip-text text-transparent tabular-nums">
            {smoothPercent}%
          </div>
          <div className="text-sm text-muted-foreground mt-1">completed</div>
        </div>

        {/* Current stage info */}
        <div className="text-center space-y-2 max-w-2xl px-4">
          <h3 className="text-2xl font-semibold text-foreground tracking-tight">
            {currentStage.fullLabel}
          </h3>
          <p className="text-base text-muted-foreground leading-relaxed whitespace-nowrap overflow-hidden text-ellipsis">
            {stage || currentStage.description}
          </p>
        </div>
      </div>

      {/* Pipeline steps - horizontal on desktop, compact on mobile */}
      <div className="w-full max-w-3xl relative z-10">
        <div className="flex items-start justify-between gap-1 sm:gap-2">
          {PIPELINE_STAGES.map((s, i) => {
            const isComplete = i < currentIndex;
            const isCurrent = i === currentIndex;
            const isPending = i > currentIndex;
            const { Icon } = s;

            return (
              <div key={s.id} className="flex-1 flex flex-col items-center relative z-10">
                {/* Step node */}
                <div className="relative">
                  <div
                    className={cn(
                      "w-12 h-12 sm:w-14 sm:h-14 rounded-xl flex items-center justify-center transition-all duration-500 border-2",
                      isComplete && "bg-card border-blue-500 text-blue-500",
                      isCurrent && "bg-gradient-to-br border-transparent text-white shadow-lg scale-110",
                      isCurrent && s.gradient,
                      isPending && "bg-card border-muted-foreground/20 text-muted-foreground/40"
                    )}
                  >
                    {isComplete ? (
                      <CheckCircle2 className="w-6 h-6" />
                    ) : (
                      <Icon className={cn("w-5 h-5 sm:w-6 sm:h-6", isCurrent && "animate-pulse")} />
                    )}
                  </div>
                  
                  {/* Active indicator */}
                  {isCurrent && (
                    <div className="absolute -bottom-1 left-1/2 -translate-x-1/2">
                      <div className="w-2 h-2 rounded-full bg-blue-500 animate-bounce" />
                    </div>
                  )}
                </div>

                {/* Step label */}
                <span
                  className={cn(
                    "mt-3 text-xs font-medium text-center transition-all duration-300",
                    isComplete && "text-blue-500",
                    isCurrent && "text-foreground font-semibold",
                    isPending && "text-muted-foreground/40"
                  )}
                >
                  {s.label}
                </span>

                {/* Progress bar under current step */}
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

        {/* Connection lines - positioned behind step nodes */}
        <div className="absolute top-6 sm:top-7 left-[8%] right-[8%] h-0.5 bg-muted/30 -z-10" />
        <div 
          className="absolute top-6 sm:top-7 left-[8%] h-0.5 bg-gradient-to-r from-blue-500 to-blue-600 -z-10 transition-all duration-700"
          style={{ width: `${Math.min(84, (currentIndex / (PIPELINE_STAGES.length - 1)) * 84)}%` }}
        />
      </div>

      {/* Footer info */}
      <div className="text-center space-y-4 relative z-10">
        <p className="text-sm text-muted-foreground flex items-center justify-center gap-2">
          <Zap className="w-4 h-4 text-amber-500" />
          Processing typically takes 30–120 seconds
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

      {/* Animations */}
      <style jsx global>{`
        @keyframes bounce-subtle {
          0%, 100% { transform: translateY(0); }
          50% { transform: translateY(-4px); }
        }
      `}</style>
    </div>
  );
}

