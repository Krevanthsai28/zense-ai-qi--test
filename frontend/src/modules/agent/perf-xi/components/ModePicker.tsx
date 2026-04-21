"use client";

import { Activity, FileCode2 } from "lucide-react";
import type { PerfXiMode } from "../types";

interface ModePickerProps {
  onSelect: (mode: PerfXiMode) => void;
}

const MODES: Array<{
  id: PerfXiMode;
  title: string;
  description: string;
  bullets: string[];
  Icon: typeof Activity;
}> = [
  {
    id: "workload",
    title: "Workload Modeling",
    description:
      "Build a predictive workload model from a BRD (Greenfield) or analyse real traffic from APM/log files (Brownfield).",
    bullets: [
      "Extract user journeys, NFRs, transactions",
      "TPS bands, concurrency, peak/idle hours",
      "Test scenarios, load shape, persona model",
    ],
    Icon: Activity,
  },
  {
    id: "script-automation",
    title: "Script Automation",
    description:
      "Convert a journey definition (web app capture, API spec or UI flow) into a tool-specific performance script bundle.",
    bullets: [
      "JMeter, k6, Gatling, Locust output",
      "Script logic preview + approval step",
      "Generated files + ZIP download",
    ],
    Icon: FileCode2,
  },
];

export function ModePicker({ onSelect }: ModePickerProps) {
  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold">Choose what you want to do</h2>
        <p className="text-sm text-muted-foreground">
          Perf-Xi covers two distinct workflows. Pick one to continue.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {MODES.map(({ id, title, description, bullets, Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => onSelect(id)}
            className="text-left rounded-xl border bg-card p-5 transition-all hover:border-pink-500/50 hover:shadow-md focus:outline-none focus:ring-2 focus:ring-pink-500/50"
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-lg bg-gradient-to-br from-pink-500 to-pink-600 flex items-center justify-center shrink-0">
                <Icon className="w-5 h-5 text-white" />
              </div>
              <div className="flex-1">
                <h3 className="font-semibold text-base">{title}</h3>
                <p className="text-sm text-muted-foreground mt-1">{description}</p>
                <ul className="mt-3 space-y-1">
                  {bullets.map((b) => (
                    <li key={b} className="text-xs text-muted-foreground flex items-start gap-1.5">
                      <span className="text-pink-500 mt-0.5">•</span>
                      <span>{b}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}
