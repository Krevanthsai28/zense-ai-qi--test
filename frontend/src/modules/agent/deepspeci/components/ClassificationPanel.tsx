"use client";

import { useState } from "react";
import { ChevronDown, ChevronUp, Layers, CheckCircle2, XCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { ClassificationResult } from "../types";

interface ClassificationPanelProps {
  classification?: ClassificationResult;
  domain?: string;
}

const GATE_LABELS: Record<string, string> = {
  gate_1_6cs: "6Cs Quality",
  gate_2_regulatory: "Regulatory Compliance",
  gate_3_moscow: "Business Value (MoSCoW)",
  gate_4_okr: "OKR Alignment",
  gate_5_feasibility: "Technical Feasibility",
  gate_6_security: "Security & Privacy",
  gate_7_duplicate: "Duplicate Elimination",
  gate_8_test_readiness: "Test Readiness",
  gate_9_risk: "Risk Assessment",
};

export function ClassificationPanel({ classification, domain }: ClassificationPanelProps) {
  const [expanded, setExpanded] = useState(false);

  if (!classification) return null;

  const { primary_domains, secondary_domains, selected_gates, rejected_gates, reasoning, confidence } = classification;

  return (
    <div className="rounded-xl border border-border bg-card overflow-hidden">
      {/* Header */}
      <button
        type="button"
        className="w-full flex items-center justify-between px-4 py-3 hover:bg-muted/30 transition-colors"
        onClick={() => setExpanded((v) => !v)}
      >
        <div className="flex items-center gap-2">
          <Layers className="w-4 h-4 text-indigo-500" />
          <span className="text-sm font-semibold">Classification Engine (Gate)</span>
          <Badge variant="outline" className="text-[10px] ml-1">
            {selected_gates.length} selected / {rejected_gates.length} skipped
          </Badge>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-xs text-muted-foreground">
            Confidence: {(confidence * 100).toFixed(0)}%
          </span>
          {expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        </div>
      </button>

      {expanded && (
        <div className="px-4 pb-4 space-y-4 border-t border-border">
          {/* Domain concerns */}
          <div className="pt-3 space-y-2">
            <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
              Detected Concerns
            </p>
            <div className="flex flex-wrap gap-2">
              {primary_domains.map((d) => (
                <Badge key={d} className="bg-indigo-100 text-indigo-700 dark:bg-indigo-900/30 dark:text-indigo-300">
                  {d}
                </Badge>
              ))}
              {secondary_domains.map((d) => (
                <Badge key={d} variant="outline" className="text-slate-600 dark:text-slate-400">
                  {d}
                </Badge>
              ))}
            </div>
            {domain && (
              <p className="text-xs text-muted-foreground">
                Industry domain: <span className="font-medium">{domain}</span>
              </p>
            )}
          </div>

          {/* Gate routing table */}
          <div className="space-y-2">
            <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
              Gate Routing Decisions
            </p>
            <div className="space-y-1.5">
              {selected_gates.map((gateId) => {
                const gateName = GATE_LABELS[gateId] || gateId;
                const reason = reasoning[gateName] || reasoning[gateId] || "";
                return (
                  <div key={gateId} className="flex items-start gap-2 text-xs rounded-lg bg-green-50 dark:bg-green-950/20 border border-green-200 dark:border-green-800 px-3 py-2">
                    <CheckCircle2 className="w-3.5 h-3.5 text-green-600 mt-0.5 shrink-0" />
                    <div>
                      <span className="font-medium text-green-800 dark:text-green-200">{gateName}</span>
                      {reason && (
                        <p className="text-green-600 dark:text-green-400 mt-0.5">{reason}</p>
                      )}
                    </div>
                  </div>
                );
              })}
              {rejected_gates.map((gateId) => {
                const gateName = GATE_LABELS[gateId] || gateId;
                const reason = reasoning[gateName] || reasoning[gateId] || "";
                return (
                  <div key={gateId} className="flex items-start gap-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900/20 border border-slate-200 dark:border-slate-800 px-3 py-2">
                    <XCircle className="w-3.5 h-3.5 text-slate-400 mt-0.5 shrink-0" />
                    <div>
                      <span className="font-medium text-slate-500 dark:text-slate-400">{gateName}</span>
                      {reason && (
                        <p className="text-slate-400 dark:text-slate-500 mt-0.5">{reason}</p>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
