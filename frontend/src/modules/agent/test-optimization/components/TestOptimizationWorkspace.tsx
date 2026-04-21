"use client";

import { AlertTriangle, RotateCcw } from "lucide-react";
import { AgentLoading } from "@/components/ui/agent-loading";
import { Button } from "@/components/ui/button";
import { useTestOptimization } from "../hooks/use-test-optimization";
import { InputPanel } from "./InputPanel";
import { ReportViewer } from "@/modules/agent/defect-intelligence/components/ReportViewer";
import { getAgentIcon } from "@/modules/agent/agent-icons";

export function TestOptimizationWorkspace() {
  const { status, result, error, run, reset } = useTestOptimization();
  const { Icon, gradient } = getAgentIcon("test-optimization");

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-3 mb-1">
            <div className={`w-10 h-10 rounded-xl bg-gradient-to-br ${gradient} flex items-center justify-center`}>
              <Icon className="w-5 h-5 text-white" />
            </div>
            <h1 className="text-2xl font-semibold">Test Optimization</h1>
          </div>
          <p className="text-sm text-muted-foreground max-w-xl">
            Upload your existing test suite to detect redundancy, merge duplicates,
            fix traceability gaps, and maximise coverage with AI-driven analysis.
          </p>
        </div>

        {(status === "complete" || status === "error") && (
          <Button variant="outline" size="sm" onClick={reset}>
            <RotateCcw className="w-3.5 h-3.5 mr-1.5" />
            New Analysis
          </Button>
        )}
      </div>

      {status === "idle" && <InputPanel onOptimise={run} />}

      {status === "running" && (
        <AgentLoading
          message="Optimising test suite…"
          subMessage="Detecting redundancy, merging duplicates, and analysing coverage gaps"
        />
      )}

      {status === "complete" && result && (
        <ReportViewer result={result} reportName="test-optimization" />
      )}

      {status === "error" && (
        <div className="flex flex-col items-center justify-center py-16 space-y-4">
          <div className="w-14 h-14 rounded-full bg-destructive/10 flex items-center justify-center">
            <AlertTriangle className="w-6 h-6 text-destructive" />
          </div>
          <div className="text-center space-y-1">
            <p className="font-medium">Optimisation failed</p>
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
