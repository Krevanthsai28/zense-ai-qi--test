"use client";

import { X, FileText, BookOpen, CheckSquare, Code, ListChecks, Copy, Check, Activity, PackagePlus, PackageCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { TraceabilityNode, TraceabilityNodeType } from "../types";
import { useState } from "react";

interface NodeDetailPanelProps {
  node: TraceabilityNode | null;
  onClose: () => void;
  displayRunId?: string;
  /** Show "View Impact" button — when set the callback receives the current node. */
  onImpact?: (node: TraceabilityNode) => void;
  /** Show "Add to Pack" button (only for test_case nodes). */
  onAddToPack?: (node: TraceabilityNode) => void;
  /** Whether the current node is already in the active pack (controls button label). */
  isInPack?: boolean;
}

const NODE_ICONS: Record<TraceabilityNodeType, typeof FileText> = {
  requirement: FileText,
  user_story: BookOpen,
  acceptance_criteria: ListChecks,
  test_case: CheckSquare,
  test_script: Code,
};

const NODE_COLORS: Record<TraceabilityNodeType, { bg: string; border: string; text: string }> = {
  requirement: {
    bg: "bg-purple-50 dark:bg-purple-950/40",
    border: "border-purple-200 dark:border-purple-800",
    text: "text-purple-700 dark:text-purple-300",
  },
  user_story: {
    bg: "bg-blue-50 dark:bg-blue-950/40",
    border: "border-blue-200 dark:border-blue-800",
    text: "text-blue-700 dark:text-blue-300",
  },
  acceptance_criteria: {
    bg: "bg-cyan-50 dark:bg-cyan-950/40",
    border: "border-cyan-200 dark:border-cyan-800",
    text: "text-cyan-700 dark:text-cyan-300",
  },
  test_case: {
    bg: "bg-green-50 dark:bg-green-950/40",
    border: "border-green-200 dark:border-green-800",
    text: "text-green-700 dark:text-green-300",
  },
  test_script: {
    bg: "bg-amber-50 dark:bg-amber-950/40",
    border: "border-amber-200 dark:border-amber-800",
    text: "text-amber-700 dark:text-amber-300",
  },
};

const NODE_LABELS: Record<TraceabilityNodeType, string> = {
  requirement: "Project / Requirement",
  user_story: "User Story",
  acceptance_criteria: "Acceptance Criteria",
  test_case: "Test Case",
  test_script: "Test Script",
};

export function NodeDetailPanel({ node, onClose, displayRunId, onImpact, onAddToPack, isInPack }: NodeDetailPanelProps) {
  const [copied, setCopied] = useState(false);

  if (!node) return null;

  const Icon = NODE_ICONS[node.type];
  const colors = NODE_COLORS[node.type];
  const typeLabel = NODE_LABELS[node.type];

  const handleCopy = () => {
    const text = JSON.stringify(node, null, 2);
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="absolute right-4 top-4 bottom-4 w-96 bg-card border border-border rounded-xl shadow-xl z-50 flex flex-col overflow-hidden">
      {/* Header */}
      <div className={cn("flex items-center justify-between p-4 border-b", colors.bg, colors.border)}>
        <div className="flex items-center gap-3">
          <div className={cn("p-2 rounded-lg", colors.bg)}>
            <Icon className={cn("w-5 h-5", colors.text)} />
          </div>
          <div>
            <p className={cn("text-xs font-medium uppercase tracking-wide", colors.text)}>{typeLabel}</p>
            <h3 className="font-semibold text-foreground">{node.label}</h3>
          </div>
        </div>
        <Button variant="ghost" size="icon" onClick={onClose}>
          <X className="w-4 h-4" />
        </Button>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {/* ID */}
        <div>
          <p className="text-xs font-medium text-muted-foreground mb-1">Node ID</p>
          <p className="text-sm font-mono bg-muted/50 px-2 py-1 rounded">{node.id}</p>
        </div>

        {/* Description (for acceptance criteria) */}
        {node.description && (
          <div>
            <p className="text-xs font-medium text-muted-foreground mb-1">Description</p>
            <p className="text-sm text-foreground">{node.description}</p>
          </div>
        )}

        {/* Pipeline Run */}
        <div>
          <p className="text-xs font-medium text-muted-foreground mb-1">Pipeline Run</p>
          <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-violet-100 text-violet-700 dark:bg-violet-900/30 dark:text-violet-400 text-xs font-mono">
            {displayRunId || node.pipelineRunId}
          </span>
        </div>

        {/* Timestamp */}
        <div>
          <p className="text-xs font-medium text-muted-foreground mb-1">Created</p>
          <p className="text-sm text-foreground">
            {new Date(node.timestamp).toLocaleString()}
          </p>
        </div>

        {/* Metadata */}
        {node.metadata && (
          <>
            {/* Quality Score */}
            {node.metadata.qualityScore !== undefined && (
              <div>
                <p className="text-xs font-medium text-muted-foreground mb-1">Quality Score</p>
                <div className="flex items-center gap-2">
                  <div className="flex-1 h-2 bg-muted rounded-full overflow-hidden">
                    <div 
                      className={cn(
                        "h-full rounded-full",
                        node.metadata.qualityScore >= 80 ? "bg-green-500" :
                        node.metadata.qualityScore >= 60 ? "bg-yellow-500" : "bg-red-500"
                      )}
                      style={{ width: `${node.metadata.qualityScore}%` }}
                    />
                  </div>
                  <span className="text-sm font-medium">{node.metadata.qualityScore}%</span>
                </div>
              </div>
            )}

            {/* Module */}
            {node.metadata.module && (
              <div>
                <p className="text-xs font-medium text-muted-foreground mb-1">Module</p>
                <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-muted text-foreground text-sm">
                  {node.metadata.module}
                </span>
              </div>
            )}

            {/* Submodule */}
            {node.metadata.submodule && (
              <div>
                <p className="text-xs font-medium text-muted-foreground mb-1">Submodule</p>
                <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-muted text-foreground text-sm">
                  {node.metadata.submodule}
                </span>
              </div>
            )}

            {/* Priority */}
            {node.metadata.priority && (
              <div>
                <p className="text-xs font-medium text-muted-foreground mb-1">Priority</p>
                <span className={cn(
                  "inline-flex items-center px-2 py-0.5 rounded-md text-sm font-medium",
                  node.metadata.priority === "High" || node.metadata.priority === "Critical"
                    ? "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400"
                    : node.metadata.priority === "Medium"
                    ? "bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400"
                    : "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400"
                )}>
                  {node.metadata.priority}
                </span>
              </div>
            )}

            {/* Layer */}
            {node.metadata.layer && (
              <div>
                <p className="text-xs font-medium text-muted-foreground mb-1">Test Layer</p>
                <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-muted text-foreground text-sm">
                  {node.metadata.layer}
                </span>
              </div>
            )}

            {/* Tags */}
            {node.metadata.tags && node.metadata.tags.length > 0 && (
              <div>
                <p className="text-xs font-medium text-muted-foreground mb-1">Tags</p>
                <div className="flex flex-wrap gap-1">
                  {node.metadata.tags.map((tag, idx) => (
                    <span key={idx} className="inline-flex items-center px-2 py-0.5 rounded-full bg-primary/10 text-primary text-xs">
                      {tag}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {/* Acceptance Criteria */}
            {node.metadata.acceptanceCriteria && node.metadata.acceptanceCriteria.length > 0 && (
              <div>
                <p className="text-xs font-medium text-muted-foreground mb-1">Acceptance Criteria</p>
                <ul className="space-y-1">
                  {node.metadata.acceptanceCriteria.map((ac, idx) => (
                    <li key={idx} className="text-sm text-foreground flex items-start gap-2">
                      <span className="text-xs font-medium text-muted-foreground mt-0.5">AC{idx + 1}</span>
                      <span>{ac}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Steps */}
            {node.metadata.steps && node.metadata.steps.length > 0 && (
              <div>
                <p className="text-xs font-medium text-muted-foreground mb-1">Test Steps</p>
                <ol className="space-y-1 list-decimal list-inside">
                  {node.metadata.steps.map((step, idx) => (
                    <li key={idx} className="text-sm text-foreground">{step}</li>
                  ))}
                </ol>
              </div>
            )}

            {/* Expected Result */}
            {node.metadata.expectedResult && (
              <div>
                <p className="text-xs font-medium text-muted-foreground mb-1">Expected Result</p>
                <p className="text-sm text-foreground">{node.metadata.expectedResult}</p>
              </div>
            )}

            {/* Preconditions */}
            {node.metadata.preconditions && node.metadata.preconditions.length > 0 && (
              <div>
                <p className="text-xs font-medium text-muted-foreground mb-1">Preconditions</p>
                <ul className="space-y-1 list-disc list-inside">
                  {node.metadata.preconditions.map((pc, idx) => (
                    <li key={idx} className="text-sm text-foreground">{pc}</li>
                  ))}
                </ul>
              </div>
            )}

            {/* Framework (for test scripts) */}
            {node.metadata.framework && (
              <div>
                <p className="text-xs font-medium text-muted-foreground mb-1">Framework</p>
                <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400 text-sm font-medium">
                  {node.metadata.framework}
                </span>
              </div>
            )}
          </>
        )}
      </div>

      {/* Footer */}
      <div className="flex items-center justify-between gap-2 p-3 border-t border-border bg-muted/30">
        <Button variant="ghost" size="sm" onClick={handleCopy} className="gap-2">
          {copied ? <Check className="w-4 h-4 text-green-500" /> : <Copy className="w-4 h-4" />}
          {copied ? "Copied!" : "Copy JSON"}
        </Button>
        <div className="flex items-center gap-1">
          {onImpact && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => onImpact(node)}
              className="gap-1.5"
              title="Show downstream impact"
            >
              <Activity className="w-3.5 h-3.5" />
              Impact
            </Button>
          )}
          {onAddToPack && node.type === "test_case" && (
            <Button
              variant={isInPack ? "secondary" : "default"}
              size="sm"
              onClick={() => onAddToPack(node)}
              className="gap-1.5"
              title={isInPack ? "Already in pack — click to add again is a no-op" : "Add this TC to the active pack"}
              disabled={isInPack}
            >
              {isInPack ? <PackageCheck className="w-3.5 h-3.5" /> : <PackagePlus className="w-3.5 h-3.5" />}
              {isInPack ? "In pack" : "Add to Pack"}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
