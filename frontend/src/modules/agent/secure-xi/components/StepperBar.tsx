"use client";

import { Check } from "lucide-react";
import type { WizardStep } from "../types";

const STEPS: Array<{ id: WizardStep; label: string }> = [
  { id: "capabilities", label: "Select Capabilities" },
  { id: "configure", label: "Configure" },
  { id: "review", label: "Review & Run" },
  { id: "results", label: "Results" },
];

const STEP_ORDER: WizardStep[] = ["capabilities", "configure", "review", "results"];

interface StepperBarProps {
  current: WizardStep;
  onNavigate?: (step: WizardStep) => void;
}

export function StepperBar({ current, onNavigate }: StepperBarProps) {
  const currentIdx = STEP_ORDER.indexOf(current);

  return (
    <nav className="flex items-center gap-2">
      {STEPS.map((step, i) => {
        const isCompleted = i < currentIdx;
        const isCurrent = step.id === current;
        const canClick = isCompleted && onNavigate && current !== "results";

        return (
          <div key={step.id} className="flex items-center gap-2">
            {i > 0 && (
              <div
                className={`w-8 h-px ${
                  isCompleted ? "bg-red-500" : "bg-border"
                }`}
              />
            )}
            <button
              type="button"
              disabled={!canClick}
              onClick={() => canClick && onNavigate(step.id)}
              className={`flex items-center gap-1.5 text-xs font-medium transition-colors ${
                canClick ? "cursor-pointer hover:text-red-600" : "cursor-default"
              } ${
                isCurrent
                  ? "text-red-600 dark:text-red-400"
                  : isCompleted
                  ? "text-red-500"
                  : "text-muted-foreground"
              }`}
            >
              <span
                className={`flex items-center justify-center w-5 h-5 rounded-full text-[10px] font-bold ${
                  isCompleted
                    ? "bg-red-500 text-white"
                    : isCurrent
                    ? "border-2 border-red-500 text-red-600 dark:text-red-400"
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
