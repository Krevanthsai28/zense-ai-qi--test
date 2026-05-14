"use client";

import { useMemo } from "react";
import {
  Brain,
  CheckCircle2,
  Database,
  FileSearch,
  ShieldCheck,
  Sparkles,
  X,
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

export function ProgressPanel({ stage, percent, detail, useLLM, onCancel }: ProgressPanelProps) {
  const stages = useMemo(
    () => [
      { id: "load", label: "Load", icon: FileSearch, threshold: 5 },
      { id: "infer", label: useLLM ? "LLM Schema" : "Schema", icon: Brain, threshold: 15 },
      { id: "compliance", label: "Packs", icon: ShieldCheck, threshold: 45 },
      { id: "generate", label: "Generate", icon: Sparkles, threshold: 55 },
      { id: "validate", label: "Validate", icon: CheckCircle2, threshold: 80 },
      { id: "export", label: "Export", icon: Database, threshold: 92 },
    ],
    [useLLM],
  );

  const activeIndex = useMemo(() => {
    let idx = 0;
    for (let i = 0; i < stages.length; i++) {
      if (percent >= stages[i].threshold) idx = i;
    }
    // Match by stage key when present
    const byKey = stages.findIndex((s) => s.id === stage);
    if (byKey >= 0) return byKey;
    return idx;
  }, [percent, stages, stage]);

  const safe = Math.min(100, Math.max(0, Math.round(percent)));

  return (
    <div className="bg-card border border-border rounded-xl p-8">
      <div className="flex flex-col items-center justify-center space-y-8 min-h-[360px]">
        {/* Ring */}
        <div className="relative">
          <svg className="w-32 h-32 -rotate-90" viewBox="0 0 100 100">
            <circle
              cx="50"
              cy="50"
              r="45"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              className="text-muted/40"
            />
            <circle
              cx="50"
              cy="50"
              r="45"
              fill="none"
              stroke="url(#dataGeniProgressGradient)"
              strokeWidth="3"
              strokeLinecap="round"
              strokeDasharray={`${safe * 2.83} 283`}
              className="transition-all duration-500 ease-out"
            />
            <defs>
              <linearGradient id="dataGeniProgressGradient" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#06b6d4" />
                <stop offset="100%" stopColor="#0891b2" />
              </linearGradient>
            </defs>
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <Database className="w-8 h-8 text-cyan-500 animate-pulse" />
            <span className="text-xl font-bold text-foreground mt-1">{safe}%</span>
          </div>
          <div
            className="absolute inset-0 w-32 h-32 rounded-full border-4 border-transparent border-t-cyan-500/40 animate-spin"
            style={{ animationDuration: "3s" }}
          />
        </div>

        {/* Label */}
        <div className="text-center space-y-1">
          <p className="text-sm font-semibold text-foreground">
            {detail ?? stages[activeIndex]?.label ?? "Generating test data…"}
          </p>
          <p className="text-xs text-muted-foreground">
            Step {Math.min(activeIndex + 1, stages.length)} of {stages.length}
          </p>
        </div>

        {/* Stepper */}
        <div className="w-full max-w-2xl flex items-center justify-between gap-2">
          {stages.map((s, i) => {
            const StageIcon = s.icon;
            const done = i < activeIndex;
            const active = i === activeIndex;
            return (
              <div key={s.id} className="flex flex-col items-center flex-1 min-w-0">
                <div
                  className={cn(
                    "w-10 h-10 rounded-full flex items-center justify-center border-2 transition-all",
                    done && "bg-emerald-500 border-emerald-500 text-white",
                    active &&
                      "bg-cyan-500 border-cyan-500 text-white shadow-lg shadow-cyan-500/30 animate-pulse",
                    !done && !active && "bg-muted/40 border-border text-muted-foreground",
                  )}
                >
                  {done ? <CheckCircle2 className="w-5 h-5" /> : <StageIcon className="w-4 h-4" />}
                </div>
                <p
                  className={cn(
                    "text-[11px] mt-2 text-center truncate w-full",
                    active && "font-semibold text-foreground",
                    done && "text-muted-foreground",
                    !done && !active && "text-muted-foreground/70",
                  )}
                >
                  {s.label}
                </p>
              </div>
            );
          })}
        </div>

        {/* Bar */}
        <div className="w-full max-w-2xl">
          <div className="h-1.5 rounded-full bg-muted overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-cyan-500 to-cyan-700 transition-all duration-500 ease-out"
              style={{ width: `${safe}%` }}
            />
          </div>
        </div>

        <Button variant="outline" size="sm" onClick={onCancel} className="gap-2">
          <X className="w-4 h-4" />
          Cancel
        </Button>
      </div>
    </div>
  );
}
