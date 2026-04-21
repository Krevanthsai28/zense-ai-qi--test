"use client";

import { AlertTriangle, RotateCcw } from "lucide-react";
import { AgentLoading } from "@/components/ui/agent-loading";
import { Button } from "@/components/ui/button";
import { useKnowledgeGraph } from "../hooks/use-knowledge-graph";
import { InputPanel } from "./InputPanel";
import { ReportViewer } from "@/modules/agent/defect-intelligence/components/ReportViewer";
import { getAgentIcon } from "@/modules/agent/agent-icons";

export function KnowledgeGraphWorkspace() {
  const { status, result, error, run, reset } = useKnowledgeGraph();
  const { Icon, gradient } = getAgentIcon("knowledge-graph");

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-3 mb-1">
            <div className={`w-10 h-10 rounded-xl bg-gradient-to-br ${gradient} flex items-center justify-center`}>
              <Icon className="w-5 h-5 text-white" />
            </div>
            <h1 className="text-2xl font-semibold">Knowledge Graph</h1>
          </div>
          <p className="text-sm text-muted-foreground max-w-xl">
            Transform Confluence pages and design documents into structured concept
            maps, relationship graphs, flow diagrams, and knowledge gap analysis.
          </p>
        </div>

        {(status === "complete" || status === "error") && (
          <Button variant="outline" size="sm" onClick={reset}>
            <RotateCcw className="w-3.5 h-3.5 mr-1.5" />
            New Analysis
          </Button>
        )}
      </div>

      {status === "idle" && <InputPanel onGenerate={run} />}

      {status === "running" && (
        <AgentLoading
          message="Building knowledge graph…"
          subMessage="Extracting concepts, mapping relationships, and generating visual diagrams"
        />
      )}

      {status === "complete" && result && (
        <ReportViewer result={result} reportName="knowledge-graph" />
      )}

      {status === "error" && (
        <div className="flex flex-col items-center justify-center py-16 space-y-4">
          <div className="w-14 h-14 rounded-full bg-destructive/10 flex items-center justify-center">
            <AlertTriangle className="w-6 h-6 text-destructive" />
          </div>
          <div className="text-center space-y-1">
            <p className="font-medium">Generation failed</p>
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
