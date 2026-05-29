"use client";

import { memo } from "react";
import { Handle, Position } from "@xyflow/react";
import { FileText, BookOpen, CheckSquare, Code, ChevronRight, ListChecks } from "lucide-react";
import { cn } from "@/lib/utils";
import { OverlayPills } from "../components/OverlayPills";
import type { FlowNodeData, TraceabilityNodeType } from "../types";

const NODE_ICONS: Record<TraceabilityNodeType, typeof FileText> = {
  requirement: FileText,
  user_story: BookOpen,
  acceptance_criteria: ListChecks,
  test_case: CheckSquare,
  test_script: Code,
};

const NODE_COLORS: Record<TraceabilityNodeType, { bg: string; border: string; text: string; iconBg: string }> = {
  requirement: {
    bg: "bg-purple-50 dark:bg-purple-950/40",
    border: "border-purple-200 dark:border-purple-800",
    text: "text-purple-700 dark:text-purple-300",
    iconBg: "bg-purple-100 dark:bg-purple-900/50",
  },
  user_story: {
    bg: "bg-blue-50 dark:bg-blue-950/40",
    border: "border-blue-200 dark:border-blue-800",
    text: "text-blue-700 dark:text-blue-300",
    iconBg: "bg-blue-100 dark:bg-blue-900/50",
  },
  acceptance_criteria: {
    bg: "bg-cyan-50 dark:bg-cyan-950/40",
    border: "border-cyan-200 dark:border-cyan-800",
    text: "text-cyan-700 dark:text-cyan-300",
    iconBg: "bg-cyan-100 dark:bg-cyan-900/50",
  },
  test_case: {
    bg: "bg-green-50 dark:bg-green-950/40",
    border: "border-green-200 dark:border-green-800",
    text: "text-green-700 dark:text-green-300",
    iconBg: "bg-green-100 dark:bg-green-900/50",
  },
  test_script: {
    bg: "bg-amber-50 dark:bg-amber-950/40",
    border: "border-amber-200 dark:border-amber-800",
    text: "text-amber-700 dark:text-amber-300",
    iconBg: "bg-amber-100 dark:bg-amber-900/50",
  },
};

const NODE_LABELS: Record<TraceabilityNodeType, string> = {
  requirement: "REQ",
  user_story: "US",
  acceptance_criteria: "AC",
  test_case: "TC",
  test_script: "TS",
};

interface TraceabilityNodeProps {
  data: FlowNodeData;
  selected?: boolean;
}

function RequirementNode({ data, selected }: TraceabilityNodeProps) {
  const colors = NODE_COLORS[data.type];
  const Icon = NODE_ICONS[data.type];
  const label = NODE_LABELS[data.type];

  return (
    <div
      className={cn(
        "min-w-[180px] max-w-[240px] rounded-xl border-2 p-3 shadow-sm transition-all duration-200",
        colors.bg,
        colors.border,
        selected && "ring-2 ring-primary ring-offset-2",
        data.isHighlighted && "ring-2 ring-amber-400 ring-offset-1"
      )}
    >
      {/* Input handle */}
      <Handle
        type="target"
        position={Position.Top}
        className="!w-3 !h-3 !bg-muted-foreground/50 !border-2 !border-background"
      />

      {/* Header */}
      <div className="flex items-start gap-2">
        <div className={cn("p-1.5 rounded-lg shrink-0", colors.iconBg)}>
          <Icon className={cn("w-4 h-4", colors.text)} />
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5">
            <span className={cn("text-[10px] font-bold uppercase tracking-wide", colors.text)}>
              {label}
            </span>
            {data.metadata?.qualityScore !== undefined && (
              <span className={cn(
                "text-[10px] px-1.5 py-0.5 rounded-full font-medium",
                data.metadata.qualityScore >= 80 
                  ? "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400"
                  : data.metadata.qualityScore >= 60
                  ? "bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400"
                  : "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400"
              )}>
                {data.metadata.qualityScore}%
              </span>
            )}
          </div>
          <p className="text-xs font-medium text-foreground line-clamp-2 mt-0.5">
            {data.label}
          </p>
        </div>
      </div>

      {/* Metadata tags */}
      {(data.metadata?.module || data.metadata?.priority || data.metadata?.layer) && (
        <div className="flex flex-wrap gap-1 mt-2">
          {data.metadata.module && (
            <span className="text-[9px] px-1.5 py-0.5 rounded bg-muted/50 text-muted-foreground">
              {data.metadata.module}
            </span>
          )}
          {data.metadata.priority && (
            <span className={cn(
              "text-[9px] px-1.5 py-0.5 rounded font-medium",
              data.metadata.priority === "P1" ? "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400" :
              data.metadata.priority === "P2" ? "bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-400" :
              "bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-400"
            )}>
              {data.metadata.priority}
            </span>
          )}
          {data.metadata.layer && (
            <span className="text-[9px] px-1.5 py-0.5 rounded bg-primary/10 text-primary">
              {data.metadata.layer}
            </span>
          )}
        </div>
      )}

      {/* Overlay pills (defects / security / a11y / perf / approval) */}
      {(data.metadata?.overlays || data.metadata?.approvalState || data.metadata?.edited) && (
        <div className="mt-1.5">
          <OverlayPills
            overlays={data.metadata.overlays}
            approvalState={data.metadata.approvalState}
            edited={data.metadata.edited}
            size="xs"
          />
        </div>
      )}

      {/* Pipeline run indicator */}
      <div className="flex items-center justify-between mt-2 pt-2 border-t border-border/50">
        <span className="text-[9px] text-muted-foreground font-mono">
          {data.displayRunId || data.pipelineRunId}
        </span>
        <ChevronRight className="w-3 h-3 text-muted-foreground/50" />
      </div>

      {/* Output handle */}
      <Handle
        type="source"
        position={Position.Bottom}
        className="!w-3 !h-3 !bg-muted-foreground/50 !border-2 !border-background"
      />
    </div>
  );
}

export const RequirementNodeMemo = memo(RequirementNode);
export const UserStoryNodeMemo = memo(RequirementNode);
export const AcceptanceCriteriaNodeMemo = memo(RequirementNode);
export const TestCaseNodeMemo = memo(RequirementNode);
export const TestScriptNodeMemo = memo(RequirementNode);

export const nodeTypes = {
  requirement: RequirementNodeMemo,
  user_story: UserStoryNodeMemo,
  acceptance_criteria: AcceptanceCriteriaNodeMemo,
  test_case: TestCaseNodeMemo,
  test_script: TestScriptNodeMemo,
};
