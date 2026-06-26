"use client";

import { useMemo, useState } from "react";
import { ChevronDown, ChevronRight, AlertCircle, Download, FileJson, FileSpreadsheet } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import type { ImpactedTestCase, GeneratedTestCase } from "../types";

interface TestCaseTreePanelProps {
  existingTestCases: ImpactedTestCase[];
  generatedTestCases: GeneratedTestCase[];
}

interface TreeNode {
  nodeKey: string;
  testCaseId: string;
  title: string;
  summary?: string;
  type: "existing" | "generated";
  data: ImpactedTestCase | GeneratedTestCase;
  priority: string;
  impactLevel?: string;
}

interface PriorityGroup {
  key: string;
  label: string;
  nodes: TreeNode[];
}

const PRIORITY_ORDER = ["Mandatory", "High", "Medium", "Low", "Exclusions"] as const;

export function TestCaseTreePanel({
  existingTestCases,
  generatedTestCases,
}: TestCaseTreePanelProps) {
  const [expandedNodes, setExpandedNodes] = useState<Set<string>>(
    new Set([
      "existing",
      "generated",
      "existing:priority:Mandatory",
      "existing:priority:High",
      "existing:priority:Medium",
      "existing:priority:Low",
      "existing:priority:Exclusions",
      "existing:priority:Unspecified",
      "generated:priority:Mandatory",
      "generated:priority:High",
      "generated:priority:Medium",
      "generated:priority:Low",
      "generated:priority:Exclusions",
      "generated:priority:Unspecified",
    ])
  );
  const [selectedNodeKeys, setSelectedNodeKeys] = useState<Set<string>>(new Set());
  const [expandedDetails, setExpandedDetails] = useState<Set<string>>(new Set());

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
    nodeKey: `existing:${tc.test_case_id}`,
    testCaseId: tc.test_case_id,
    title: tc.test_case_title,
    summary: tc.test_case_summary || tc.test_case_scenario || tc.test_case_description || tc.impact_reason,
    type: "existing",
    data: tc,
    priority: tc.priority,
    impactLevel: tc.impact_level,
  }));

  const generatedNodes: TreeNode[] = generatedTestCases.map((tc) => ({
    nodeKey: `generated:${tc.test_case_id}`,
    testCaseId: tc.test_case_id,
    title: tc.test_case_title,
    summary: tc.description || tc.expected_result,
    type: "generated",
    data: tc,
    priority: tc.priority,
  }));

  const toPriorityGroups = (prefix: "existing" | "generated", nodes: TreeNode[]): PriorityGroup[] => {
    const byPriority = new Map<string, TreeNode[]>();
    for (const node of nodes) {
      const key = node.priority || "Unspecified";
      byPriority.set(key, [...(byPriority.get(key) ?? []), node]);
    }

    return Array.from(byPriority.entries())
      .sort((a, b) => {
        const indexA = PRIORITY_ORDER.indexOf(a[0] as (typeof PRIORITY_ORDER)[number]);
        const indexB = PRIORITY_ORDER.indexOf(b[0] as (typeof PRIORITY_ORDER)[number]);
        const orderA = indexA === -1 ? 999 : indexA;
        const orderB = indexB === -1 ? 999 : indexB;
        if (orderA !== orderB) return orderA - orderB;
        return a[0].localeCompare(b[0]);
      })
      .map(([priority, groupedNodes]) => ({
        key: `${prefix}:priority:${priority}`,
        label: priority,
        nodes: groupedNodes,
      }));
  };

  const existingGroups = useMemo(() => toPriorityGroups("existing", existingNodes), [existingNodes]);
  const generatedGroups = useMemo(() => toPriorityGroups("generated", generatedNodes), [generatedNodes]);

  const getSelectionState = (nodeKeys: string[]): boolean | "indeterminate" => {
    if (nodeKeys.length === 0) return false;
    let selectedCount = 0;
    for (const nodeKey of nodeKeys) {
      if (selectedNodeKeys.has(nodeKey)) selectedCount += 1;
    }
    if (selectedCount === 0) return false;
    if (selectedCount === nodeKeys.length) return true;
    return "indeterminate";
  };

  const toggleSelectionForNode = (nodeKey: string, checked: boolean) => {
    setSelectedNodeKeys((prev) => {
      const next = new Set(prev);
      if (checked) {
        next.add(nodeKey);
      } else {
        next.delete(nodeKey);
      }
      return next;
    });
  };

  const toggleSelectionForMany = (nodeKeys: string[], checked: boolean) => {
    setSelectedNodeKeys((prev) => {
      const next = new Set(prev);
      for (const nodeKey of nodeKeys) {
        if (checked) {
          next.add(nodeKey);
        } else {
          next.delete(nodeKey);
        }
      }
      return next;
    });
  };

  const toggleDetailExpanded = (nodeKey: string) => {
    setExpandedDetails((prev) => {
      const next = new Set(prev);
      if (next.has(nodeKey)) {
        next.delete(nodeKey);
      } else {
        next.add(nodeKey);
      }
      return next;
    });
  };

  const exportToCSV = () => {
    const rows: (string | number | boolean | null)[][] = [
      ["Test Case ID", "Title", "Priority", "Type", "Impact Level", "Summary", "Preconditions", "Test Data", "Steps", "Expected Result"],
    ];

    const allNodes = [...existingNodes, ...generatedNodes];
    for (const node of allNodes) {
      if (selectedNodeKeys.has(node.nodeKey)) {
        const isExisting = node.type === "existing";
        const data = node.data as any;
        rows.push([
          node.testCaseId,
          node.title || "",
          node.priority || "",
          node.type,
          isExisting ? (node as any).impactLevel || "" : "",
          node.summary || "",
          isExisting
            ? (data.linked_system_operation_ids || []).join("; ") || ""
            : (data.preconditions || []).join("; ") || "",
          isExisting ? "" : (data.test_data || []).join("; ") || "",
          isExisting ? "" : (data.acceptance_criteria || []).join("; ") || "",
          isExisting ? "" : data.expected_result || "",
        ]);
      }
    }

    const csv = rows.map((row) => row.map((cell) => `"${String(cell || "").replace(/"/g, '""')}"`).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `tree-view-export-${new Date().getTime()}.csv`;
    a.click();
    window.URL.revokeObjectURL(url);
  };

  const exportToJSON = () => {
    const allNodes = [...existingNodes, ...generatedNodes];
    const exported = allNodes
      .filter((node) => selectedNodeKeys.has(node.nodeKey))
      .map((node) => ({
        testCaseId: node.testCaseId,
        title: node.title,
        priority: node.priority,
        type: node.type,
        impactLevel: node.type === "existing" ? (node as any).impactLevel : undefined,
        summary: node.summary,
        fullData: node.data,
      }));

    const json = JSON.stringify(exported, null, 2);
    const blob = new Blob([json], { type: "application/json" });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `tree-view-export-${new Date().getTime()}.json`;
    a.click();
    window.URL.revokeObjectURL(url);
  };

  const DetailPanel = ({ node }: { node: TreeNode }) => {
    const isExisting = node.type === "existing";
    const data = node.data as any;
    const isExpanded = expandedDetails.has(node.nodeKey);

    if (!isExpanded) return null;

    const details: { label: string; value: string[] | string | undefined }[] = isExisting
      ? [
          { label: "Linked Requirement", value: data.linked_requirement_title },
          { label: "Impact Reason", value: data.impact_reason },
          { label: "Coverage Type", value: data.coverage_type },
          { label: "User Stories", value: data.linked_user_story_ids },
          { label: "Defects", value: data.linked_defect_ids },
          { label: "Business Rules", value: data.linked_business_rules },
        ]
      : [
          { label: "Description", value: data.description },
          { label: "Preconditions", value: data.preconditions },
          { label: "Test Data", value: data.test_data },
          { label: "Test Steps", value: data.acceptance_criteria },
          { label: "Expected Result", value: data.expected_result },
          { label: "Generated By", value: data.generated_by },
        ];

    return (
      <div
        className="bg-muted/40 border-l-2 border-muted rounded-md p-3 mt-1 space-y-2 text-xs"
        style={{ marginLeft: "45px" }}
      >
        {details.map(
          ({ label, value }) =>
            value && (
              <div key={label} className="space-y-1">
                <p className="font-semibold text-muted-foreground">{label}:</p>
                {Array.isArray(value) ? (
                  <ul className="list-disc list-inside text-foreground space-y-0.5">
                    {value.map((item, idx) => (
                      <li key={idx} className="truncate">
                        {item}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-foreground break-words">{value}</p>
                )}
              </div>
            )
        )}
      </div>
    );
  };

  const TreeNodeComponent = ({ node, depth = 0 }: { node: TreeNode; depth?: number }) => {
    const isExpanded = expandedNodes.has(node.nodeKey);
    const isExisting = node.type === "existing";
    const existingTestCase = node.data as ImpactedTestCase;
    const nodeSelected = selectedNodeKeys.has(node.nodeKey);
    const detailsExpanded = expandedDetails.has(node.nodeKey);

    return (
      <div key={node.nodeKey} className="space-y-0">
        <div
          className={cn(
            "flex items-center gap-2 py-2 px-3 rounded-lg hover:bg-muted/50 transition-colors",
            isExisting
              ? "bg-green-50/50 dark:bg-green-900/10 border-l-2 border-green-500"
              : "bg-blue-50/50 dark:bg-blue-900/10 border-l-2 border-blue-500"
          )}
          style={{ marginLeft: `${depth * 24}px` }}
        >
          <div className="w-4" />

          <Checkbox
            checked={nodeSelected}
            onCheckedChange={(checked) => toggleSelectionForNode(node.nodeKey, checked === true)}
            aria-label={`Select ${node.testCaseId}`}
          />

          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium text-foreground">{node.title || node.testCaseId}</p>
            {node.summary && <p className="text-xs text-muted-foreground truncate">{node.summary}</p>}
          </div>

          <Badge
            variant="outline"
            className={cn(
              "flex-shrink-0 text-xs",
              isExisting ? "border-green-500/50 text-green-700" : "border-blue-500/50 text-blue-700"
            )}
          >
            {isExisting ? "Impacted" : "Generated"}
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

          <button
            onClick={() => toggleDetailExpanded(node.nodeKey)}
            className="flex-shrink-0 hover:bg-muted/50 rounded px-1 py-1 text-muted-foreground hover:text-foreground"
            type="button"
            aria-label={`${detailsExpanded ? "Hide" : "Show"} details`}
          >
            {detailsExpanded ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
          </button>
        </div>

        <DetailPanel node={node} />
      </div>
    );
  };

  const renderPriorityGroup = ({ group, depth = 1 }: { group: PriorityGroup; depth?: number }) => {
    const isExpanded = expandedNodes.has(group.key);
    const groupNodeKeys = group.nodes.map((node) => node.nodeKey);
    const groupSelection = getSelectionState(groupNodeKeys);

    return (
      <div key={group.key} className="space-y-1">
        <div
          className="flex items-center gap-2 rounded-lg border border-border/60 bg-muted/30 px-3 py-2"
          style={{ marginLeft: `${depth * 12}px` }}
        >
          <button
            onClick={() => toggleNode(group.key)}
            className="flex-shrink-0 hover:bg-muted rounded"
            type="button"
          >
            {isExpanded ? (
              <ChevronDown className="w-4 h-4" />
            ) : (
              <ChevronRight className="w-4 h-4" />
            )}
          </button>

          <Checkbox
            checked={groupSelection}
            onCheckedChange={(checked) => toggleSelectionForMany(groupNodeKeys, checked === true)}
            aria-label={`Select ${group.label} test cases`}
          />

          <p className="text-sm font-medium">{group.label}</p>
          <Badge variant="outline" className="font-mono text-xs">
            {group.nodes.length}
          </Badge>
        </div>

        {isExpanded && (
          <div className="space-y-1">
            {group.nodes.map((node) => (
              <TreeNodeComponent key={node.nodeKey} node={node} depth={depth + 1} />
            ))}
          </div>
        )}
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
        {/* Impacted Test Cases Group */}
        <Card className="shadow-sm">
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between">
              <div className="space-y-1 flex-1">
                <CardTitle className="text-base">Impacted Test Cases</CardTitle>
                <CardDescription>Test cases impacted by the change</CardDescription>
              </div>
              <div className="flex items-center gap-2">
                <Badge variant="outline" className="font-mono">
                  {existingNodes.length}
                </Badge>
                {existingNodes.length > 0 && selectedNodeKeys.size > 0 && (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button size="sm" variant="outline" className="gap-1.5">
                        <Download className="w-3.5 h-3.5" />
                        Export
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-40">
                      <DropdownMenuItem onClick={exportToCSV} className="gap-2">
                        <FileSpreadsheet className="w-4 h-4" />
                        Export as CSV
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem onClick={exportToJSON} className="gap-2">
                        <FileJson className="w-4 h-4" />
                        Export as JSON
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </div>
            </div>
          </CardHeader>
          <CardContent>
            {existingNodes.length === 0 ? (
              <p className="text-sm text-muted-foreground">No existing test cases found.</p>
            ) : (
              <div className="space-y-2">
                <div className="flex items-center justify-between rounded-lg border border-border/60 bg-muted/20 px-3 py-2">
                  <div className="flex items-center gap-2">
                    <Checkbox
                      checked={getSelectionState(existingNodes.map((n) => n.nodeKey))}
                      onCheckedChange={(checked) => toggleSelectionForMany(existingNodes.map((n) => n.nodeKey), checked === true)}
                      aria-label="Select all existing test cases"
                    />
                    <p className="text-sm font-medium">Select all existing</p>
                  </div>
                  <Badge variant="outline" className="font-mono text-xs">
                    {Array.from(selectedNodeKeys).filter((key) => key.startsWith("existing:")).length}/{existingNodes.length}
                  </Badge>
                </div>
                {existingGroups.map((group) => renderPriorityGroup({ group, depth: 1 }))}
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
              <div className="flex items-center gap-2">
                <Badge variant="outline" className="font-mono">
                  {generatedNodes.length}
                </Badge>
                {generatedNodes.length > 0 && selectedNodeKeys.size > 0 && (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button size="sm" variant="outline" className="gap-1.5">
                        <Download className="w-3.5 h-3.5" />
                        Export
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-40">
                      <DropdownMenuItem onClick={exportToCSV} className="gap-2">
                        <FileSpreadsheet className="w-4 h-4" />
                        Export as CSV
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem onClick={exportToJSON} className="gap-2">
                        <FileJson className="w-4 h-4" />
                        Export as JSON
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </div>
            </div>
          </CardHeader>
          <CardContent>
            {generatedNodes.length === 0 ? (
              <p className="text-sm text-muted-foreground">No new test cases generated.</p>
            ) : (
              <div className="space-y-2">
                <div className="flex items-center justify-between rounded-lg border border-border/60 bg-muted/20 px-3 py-2">
                  <div className="flex items-center gap-2">
                    <Checkbox
                      checked={getSelectionState(generatedNodes.map((n) => n.nodeKey))}
                      onCheckedChange={(checked) => toggleSelectionForMany(generatedNodes.map((n) => n.nodeKey), checked === true)}
                      aria-label="Select all generated test cases"
                    />
                    <p className="text-sm font-medium">Select all generated</p>
                  </div>
                  <Badge variant="outline" className="font-mono text-xs">
                    {Array.from(selectedNodeKeys).filter((key) => key.startsWith("generated:")).length}/{generatedNodes.length}
                  </Badge>
                </div>
                {generatedGroups.map((group) => renderPriorityGroup({ group, depth: 1 }))}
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
