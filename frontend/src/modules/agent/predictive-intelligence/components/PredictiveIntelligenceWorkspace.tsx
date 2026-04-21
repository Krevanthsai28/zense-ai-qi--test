"use client";

import { AlertTriangle, RotateCcw } from "lucide-react";
import { AgentLoading } from "@/components/ui/agent-loading";
import { Button } from "@/components/ui/button";
import { usePredictiveIntelligence } from "../hooks/use-predictive-intelligence";
import { InputPanel } from "./InputPanel";
import { ReportViewer } from "@/modules/agent/defect-intelligence/components/ReportViewer";
import { getAgentIcon } from "@/modules/agent/agent-icons";

export function PredictiveIntelligenceWorkspace() {
  const { status, result, error, run, reset } = usePredictiveIntelligence();
  const { Icon, gradient } = getAgentIcon("predictive-intelligence");

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-3 mb-1">
            <div className={`w-10 h-10 rounded-xl bg-gradient-to-br ${gradient} flex items-center justify-center`}>
              <Icon className="w-5 h-5 text-white" />
            </div>
            <h1 className="text-2xl font-semibold">Predictive Intelligence</h1>
          </div>
          <p className="text-sm text-muted-foreground max-w-xl">
            Upload requirements, test cases, and source code to predict pass/fail
            outcomes before execution — using requirement–test–code semantic alignment.
          </p>
        </div>

        {(status === "complete" || status === "error") && (
          <Button variant="outline" size="sm" onClick={reset}>
            <RotateCcw className="w-3.5 h-3.5 mr-1.5" />
            New Analysis
          </Button>
        )}
      </div>

      {/* ── State machine ── */}

      {status === "idle" && <InputPanel onAnalyse={run} />}

      {status === "running" && (
        <AgentLoading
          message="Predicting test outcomes…"
          subMessage="Cross-referencing requirements, test cases, and source code"
        />
      )}

      {status === "complete" && result && <ReportViewer result={result} reportName="predictive-intelligence" />}

      {status === "error" && (
        <div className="flex flex-col items-center justify-center py-16 space-y-4">
          <div className="w-14 h-14 rounded-full bg-destructive/10 flex items-center justify-center">
            <AlertTriangle className="w-6 h-6 text-destructive" />
          </div>
          <div className="text-center space-y-1">
            <p className="font-medium">Analysis failed</p>
            <p className="text-sm text-muted-foreground max-w-sm">{error}</p>
          </div>
          <Button variant="outline" onClick={reset}>
            Try Again
          </Button>
        </div>
      )}
    </div>
  );
}
