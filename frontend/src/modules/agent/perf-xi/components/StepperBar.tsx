"use client";

import { Check } from "lucide-react";

export type PerfXiStep = "mode" | "subflow" | "configure" | "review" | "results";

interface StepperBarProps {
  current: PerfXiStep;
  showSubflow: boolean;
  /** Show a "Review" step between Configure and Results (used for script automation) */
  showReview?: boolean;
  onNavigate?: (step: PerfXiStep) => void;
}

export function StepperBar({ current, showSubflow, showReview, onNavigate }: StepperBarProps) {
  const steps: Array<{ id: PerfXiStep; label: string }> = showSubflow
    ? [
        { id: "mode",      label: "Mode" },
        { id: "subflow",   label: "Workload Type" },
        { id: "configure", label: "Configure" },
        { id: "results",   label: "Results" },
      ]
    : showReview
    ? [
        { id: "mode",      label: "Mode" },
        { id: "configure", label: "Input" },
        { id: "review",    label: "Review" },
        { id: "results",   label: "Output" },
      ]
    : [
        { id: "mode",      label: "Mode" },
        { id: "configure", label: "Configure" },
        { id: "results",   label: "Results" },
      ];

  const order = steps.map((s) => s.id);
  const currentIdx = order.indexOf(current);

  return (
    <nav className="flex items-center gap-2">
      {steps.map((step, i) => {
        const isCompleted = i < currentIdx;
        const isCurrent   = step.id === current;
        const canClick    = isCompleted && onNavigate && current !== "results";

        return (
          <div key={step.id} className="flex items-center gap-2">
            {i > 0 && (
              <div
                className={`w-8 h-px ${isCompleted ? "bg-pink-500" : "bg-border"}`}
              />
            )}
            <button
              type="button"
              disabled={!canClick}
              onClick={() => canClick && onNavigate(step.id)}
              className={`flex items-center gap-1.5 text-xs font-medium transition-colors ${
                canClick ? "cursor-pointer hover:text-pink-600" : "cursor-default"
              } ${
                isCurrent
                  ? "text-pink-600 dark:text-pink-400"
                  : isCompleted
                  ? "text-pink-500"
                  : "text-muted-foreground"
              }`}
            >
              <span
                className={`flex items-center justify-center w-5 h-5 rounded-full text-[10px] font-bold ${
                  isCompleted
                    ? "bg-pink-500 text-white"
                    : isCurrent
                    ? "border-2 border-pink-500 text-pink-600 dark:text-pink-400"
                    : "border border-border text-muted-foreground"
                }`}
              >
                {isCompleted ? <Check className="w-3 h-3" /> : i + 1}
              </span>
              <span className="hidden sm:inline">{step.label}</span>
            </button>
          </div>
        );
      })}
    </nav>
  );
}
