"use client";

import { useState } from "react";
import { ChevronDown, ChevronRight, AlertCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import type { ImpactedTestCase, GeneratedTestCase } from "../types";

interface TestCaseTreePanelProps {
  existingTestCases: ImpactedTestCase[];
  generatedTestCases: GeneratedTestCase[];
}

interface TreeNode {
  id: string;
  label: string;
  type: "existing" | "generated";
  data: ImpactedTestCase | GeneratedTestCase;
  priority: string;
  impactLevel?: string;
}

export function TestCaseTreePanel({
  existingTestCases,
  generatedTestCases,
}: TestCaseTreePanelProps) {
  const [expandedNodes, setExpandedNodes] = useState<Set<string>>(
    new Set(["existing", "generated"])
  );

  const toggleNode = (id: string) => {
    const newExpanded = new Set(expandedNodes);
    if (newExpanded.has(id)) {
      newExpanded.delete(id);
    } else {
      newExpanded.add(id);
    }
    setExpandedNodes(newExpanded);
  };

  const existingNodes: TreeNode[] = existingTestCases.map((tc) => ({
    id: tc.test_case_id,
    label: tc.test_case_title,
    type: "existing",
    data: tc,
    priority: tc.priority,
    impactLevel: tc.impact_level,
  }));

  const generatedNodes: TreeNode[] = generatedTestCases.map((tc) => ({
    id: tc.test_case_id,
    label: tc.test_case_title,
    type: "generated",
    data: tc,
    priority: tc.priority,
  }));

  const TreeNodeComponent = ({ node, depth = 0 }: { node: TreeNode; depth?: number }) => {
    const isLeaf = true;
    const isExpanded = expandedNodes.has(node.id);
    const isExisting = node.type === "existing";
    const existingTestCase = node.data as ImpactedTestCase;
    const generatedTestCase = node.data as GeneratedTestCase;

    return (
      <div key={node.id}>
        <div
          className={cn(
            "flex items-center gap-2 py-2 px-3 rounded-lg hover:bg-muted/50 transition-colors cursor-pointer",
            isExisting
              ? "bg-green-50/50 dark:bg-green-900/10 border-l-2 border-green-500"
              : "bg-blue-50/50 dark:bg-blue-900/10 border-l-2 border-blue-500"
          )}
          style={{ marginLeft: `${depth * 24}px` }}
        >
          {!isLeaf ? (
            <button
              onClick={() => toggleNode(node.id)}
              className="flex-shrink-0 hover:bg-muted rounded"
            >
              {isExpanded ? (
                <ChevronDown className="w-4 h-4" />
              ) : (
                <ChevronRight className="w-4 h-4" />
              )}
            </button>
          ) : (
            <div className="w-4" />
          )}

          <Badge
            className={cn(
              "flex-shrink-0 font-mono text-xs",
              isExisting
                ? "bg-green-200 text-green-900 dark:bg-green-800 dark:text-green-100"
                : "bg-blue-200 text-blue-900 dark:bg-blue-800 dark:text-blue-100"
            )}
          >
            {node.priority}
          </Badge>

          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium text-foreground truncate">{node.label}</p>
          </div>

          <Badge
            variant="outline"
            className={cn(
              "flex-shrink-0 text-xs",
              isExisting ? "border-green-500/50 text-green-700" : "border-blue-500/50 text-blue-700"
            )}
          >
            {isExisting ? "Existing" : "Generated"}
          </Badge>

          {isExisting && existingTestCase.impact_level && (
            <Badge
              variant="secondary"
              className={cn(
                "flex-shrink-0 text-xs",
                existingTestCase.impact_level === "High"
                  ? "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400"
                  : existingTestCase.impact_level === "Medium"
                    ? "bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400"
                    : "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400"
              )}
            >
              {existingTestCase.impact_level}
            </Badge>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex items-start gap-2 rounded-xl border border-primary/20 bg-gradient-to-r from-primary/5 via-background to-cyan-500/5 p-4 text-foreground">
        <AlertCircle className="w-5 h-5 mt-0.5 flex-shrink-0" />
        <p className="text-sm text-muted-foreground">
          <span className="font-semibold">Green nodes:</span> Existing test cases affected by the change.{" "}
          <span className="font-semibold">Blue nodes:</span> Newly generated test cases to cover gaps.
        </p>
      </div>

      <div className="space-y-3">
        {/* Existing Test Cases Group */}
        <Card className="shadow-sm">
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between">
              <div className="space-y-1 flex-1">
                <CardTitle className="text-base">Existing Test Cases</CardTitle>
                <CardDescription>Test cases impacted by the change</CardDescription>
              </div>
              <Badge variant="outline" className="font-mono">
                {existingNodes.length}
              </Badge>
            </div>
          </CardHeader>
          <CardContent>
            {existingNodes.length === 0 ? (
              <p className="text-sm text-muted-foreground">No existing test cases found.</p>
            ) : (
              <div className="space-y-1">
                {existingNodes.map((node) => (
                  <TreeNodeComponent key={node.id} node={node} depth={1} />
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Generated Test Cases Group */}
        <Card className="shadow-sm">
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between">
              <div className="space-y-1 flex-1">
                <CardTitle className="text-base">Generated Test Cases</CardTitle>
                <CardDescription>New test cases to cover identified gaps</CardDescription>
              </div>
              <Badge variant="outline" className="font-mono">
                {generatedNodes.length}
              </Badge>
            </div>
          </CardHeader>
          <CardContent>
            {generatedNodes.length === 0 ? (
              <p className="text-sm text-muted-foreground">No new test cases generated.</p>
            ) : (
              <div className="space-y-1">
                {generatedNodes.map((node) => (
                  <TreeNodeComponent key={node.id} node={node} depth={1} />
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Summary */}
      <Card className="bg-gradient-to-r from-blue-50 to-green-50 dark:from-blue-900/20 dark:to-green-900/20 border-blue-200/50 dark:border-blue-800/50">
        <CardContent className="pt-6">
          <div className="grid grid-cols-3 gap-4 text-center">
            <div>
              <p className="text-2xl font-bold text-green-600">
                {existingNodes.length}
              </p>
              <p className="text-xs text-muted-foreground mt-1">Existing Tests</p>
            </div>
            <div>
              <p className="text-2xl font-bold text-blue-600">{generatedNodes.length}</p>
              <p className="text-xs text-muted-foreground mt-1">New Tests</p>
            </div>
            <div>
              <p className="text-2xl font-bold text-purple-600">
                {existingNodes.length + generatedNodes.length}
              </p>
              <p className="text-xs text-muted-foreground mt-1">Total Coverage</p>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
