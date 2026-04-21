"use client";

import { Check } from "lucide-react";
import type { WizardStep } from "../types";

interface StepperBarProps {
  currentStep: WizardStep;
  onNavigate: (step: WizardStep) => void;
  disabled?: boolean;
}

const STEPS: { id: WizardStep; label: string }[] = [
  { id: "config", label: "Configuration" },
  { id: "auth", label: "Authentication" },
  { id: "review", label: "Review" },
  { id: "results", label: "Results" },
];

export function StepperBar({ currentStep, onNavigate, disabled }: StepperBarProps) {
  const currentIndex = STEPS.findIndex((s) => s.id === currentStep);

  return (
    <nav aria-label="Audit wizard progress" className="mb-8">
      <ol className="flex items-center justify-between">
        {STEPS.map((step, index) => {
          const isComplete = index < currentIndex;
          const isCurrent = step.id === currentStep;
          const isClickable = !disabled && index <= currentIndex;

          return (
            <li key={step.id} className="flex-1 relative">
              {/* Connector line */}
              {index > 0 && (
                <div
                  className={`absolute left-0 right-1/2 top-4 h-0.5 -translate-y-1/2 ${
                    index <= currentIndex ? "bg-orange-500" : "bg-muted"
                  }`}
                />
              )}
              {index < STEPS.length - 1 && (
                <div
                  className={`absolute left-1/2 right-0 top-4 h-0.5 -translate-y-1/2 ${
                    index < currentIndex ? "bg-orange-500" : "bg-muted"
                  }`}
                />
              )}

              <button
                type="button"
                onClick={() => isClickable && onNavigate(step.id)}
                disabled={!isClickable}
                className={`relative flex flex-col items-center gap-2 w-full ${
                  isClickable ? "cursor-pointer" : "cursor-default"
                }`}
              >
                <span
                  className={`flex items-center justify-center w-8 h-8 rounded-full border-2 z-10 transition-colors ${
                    isComplete
                      ? "bg-orange-500 border-orange-500 text-white"
                      : isCurrent
                      ? "bg-background border-orange-500 text-orange-500"
                      : "bg-background border-muted text-muted-foreground"
                  }`}
                >
                  {isComplete ? (
                    <Check className="w-4 h-4" />
                  ) : (
                    <span className="text-sm font-medium">{index + 1}</span>
                  )}
                </span>
                <span
                  className={`text-xs font-medium ${
                    isCurrent ? "text-orange-500" : isComplete ? "text-foreground" : "text-muted-foreground"
                  }`}
                >
                  {step.label}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
