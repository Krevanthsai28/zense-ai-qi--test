"use client";

import { Sprout, Building2, ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { WorkloadFlow } from "../types";

interface WorkloadFlowPickerProps {
  onSelect: (flow: WorkloadFlow) => void;
  onBack: () => void;
}

const FLOWS: Array<{
  id: WorkloadFlow;
  title: string;
  description: string;
  bullets: string[];
  Icon: typeof Sprout;
}> = [
  {
    id: "greenfield",
    title: "Greenfield",
    description:
      "No production traffic yet. Upload a BRD and let the LLM-driven pipeline derive the predictive workload model.",
    bullets: [
      "BRD ingestion + ChromaDB vector store",
      "Extracts journeys, NFRs, transactions",
      "Workload model + test strategy + explainability",
    ],
    Icon: Sprout,
  },
  {
    id: "brownfield",
    title: "Brownfield",
    description:
      "Live system available. Connect an APM tool or upload traffic logs and we will fit a workload model from real data.",
    bullets: [
      "APM connectors: Elastic, Datadog, Splunk",
      "CSV / JSON / log file upload",
      "Hourly TPS, peak hour, persona clusters",
    ],
    Icon: Building2,
  },
];

export function WorkloadFlowPicker({ onSelect, onBack }: WorkloadFlowPickerProps) {
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold">Workload Modeling</h2>
          <p className="text-sm text-muted-foreground">
            Pick the mode that matches what you have available.
          </p>
        </div>
        <Button variant="ghost" size="sm" onClick={onBack}>
          <ArrowLeft className="w-3.5 h-3.5 mr-1.5" />
          Back
        </Button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {FLOWS.map(({ id, title, description, bullets, Icon }) => (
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
