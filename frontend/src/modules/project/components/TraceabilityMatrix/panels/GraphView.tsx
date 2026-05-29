"use client";

import { useCallback, useMemo, useState } from "react";
import {
  ReactFlow,
  Controls,
  MiniMap,
  Background,
  BackgroundVariant,
  useNodesState,
  useEdgesState,
  type Node,
  type Edge,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { 
  Search, 
  Filter, 
  RotateCcw, 
  ZoomIn, 
  Layers,
  FileText,
  BookOpen,
  CheckSquare,
  Code,
  Eye,
  EyeOff,
  ListChecks,
  ChevronDown,
  ChevronRight,
  FolderOpen,
  Folder,
  X
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { formatDisplayRunId } from "@/modules/project/services/pipeline-data.service";
import { nodeTypes } from "../nodes/TraceabilityNodes";
import { 
  getLayoutedElements, 
  toFlowNodes, 
  toFlowEdges,
  findConnectedNodes 
} from "../utils/graphLayout";
import { NodeDetailPanel } from "./NodeDetailPanel";
import { ImpactDialog } from "../components/ImpactDialog";
import type { 
  ProjectTraceability, 
  TraceabilityFilters,
  TraceabilityNodeType,
  TraceabilityNode,
  FlowNodeData,
  PipelineRunSummary 
} from "../types";

interface GraphViewProps {
  data: ProjectTraceability;
  filters: TraceabilityFilters;
  onUpdateFilters: (updates: Partial<TraceabilityFilters>) => void;
  /** Optional callback when a node is clicked (in addition to internal selection). */
  onNodeClick?: (nodeId: string) => void;
  /** Add a TC to the active pack. When provided, the NodeDetailPanel surfaces an "Add to Pack" button for test_case nodes. */
  onAddToPack?: (nodeId: string) => void;
  /** Whether a TC id is currently in the active pack (controls button state). */
  isInPack?: (nodeId: string) => boolean;
}

const NODE_TYPE_CONFIG: { 
  type: TraceabilityNodeType; 
  label: string; 
  Icon: typeof FileText;
  color: string;
}[] = [
  { type: "requirement", label: "Project", Icon: FileText, color: "text-purple-500" },
  { type: "user_story", label: "User Stories", Icon: BookOpen, color: "text-blue-500" },
  { type: "acceptance_criteria", label: "Acceptance Criteria", Icon: ListChecks, color: "text-cyan-500" },
  { type: "test_case", label: "Test Cases", Icon: CheckSquare, color: "text-green-500" },
  { type: "test_script", label: "Test Scripts", Icon: Code, color: "text-amber-500" },
];

export function GraphView({ data, filters, onUpdateFilters, onNodeClick, onAddToPack, isInPack }: GraphViewProps) {
  const [searchQuery, setSearchQuery] = useState(filters.searchQuery);
  const [highlightedNodes, setHighlightedNodes] = useState<Set<string>>(new Set());
  const [showFilters, setShowFilters] = useState(false);
  const [selectedNode, setSelectedNode] = useState<TraceabilityNode | null>(null);
  const [collapsedRuns, setCollapsedRuns] = useState<Set<string>>(new Set());
  const [impactNode, setImpactNode] = useState<TraceabilityNode | null>(null);

  // Convert data to React Flow format and apply layout
  const { initialNodes, initialEdges } = useMemo(() => {
    // Filter out nodes from collapsed pipeline runs
    const visibleNodes = data.nodes.filter(
      node => !collapsedRuns.has(node.pipelineRunId) || node.type === 'requirement'
    );
    const visibleNodeIds = new Set(visibleNodes.map(n => n.id));
    const visibleEdges = data.edges.filter(
      e => visibleNodeIds.has(e.source) && visibleNodeIds.has(e.target)
    );
    
    const flowNodes = toFlowNodes(visibleNodes);
    // Enrich flow nodes with display run IDs
    const runCodeMap = new Map(data.pipelineRuns.map(r => [r.pipelineRunId, r.runCode]));
    for (const fn of flowNodes) {
      const rc = runCodeMap.get(fn.data.pipelineRunId);
      if (rc) fn.data.displayRunId = formatDisplayRunId(data.projectName, rc);
    }
    const flowEdges = toFlowEdges(visibleEdges);
    const { nodes: layoutedNodes, edges: layoutedEdges } = getLayoutedElements(
      flowNodes,
      flowEdges,
      { direction: "TB", nodeSpacing: 80, rankSpacing: 150 }
    );
    return { initialNodes: layoutedNodes, initialEdges: layoutedEdges };
  }, [data.nodes, data.edges, collapsedRuns]);

  const [nodes, setNodes, onNodesChange] = useNodesState(initialNodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(initialEdges);

  // Handle search
  const handleSearch = useCallback(() => {
    onUpdateFilters({ searchQuery });
  }, [searchQuery, onUpdateFilters]);

  // Handle node type toggle
  const toggleNodeType = useCallback((type: TraceabilityNodeType) => {
    const current = filters.nodeTypes;
    const updated = current.includes(type)
      ? current.filter(t => t !== type)
      : [...current, type];
    onUpdateFilters({ nodeTypes: updated });
  }, [filters.nodeTypes, onUpdateFilters]);

  // Handle pipeline run toggle
  const togglePipelineRun = useCallback((runId: string) => {
    const current = filters.pipelineRunIds;
    const updated = current.includes(runId)
      ? current.filter(r => r !== runId)
      : [...current, runId];
    onUpdateFilters({ pipelineRunIds: updated });
  }, [filters.pipelineRunIds, onUpdateFilters]);

  // Handle node click - highlight connected path and show detail panel
  const handleNodeClick = useCallback((event: React.MouseEvent, node: Node<FlowNodeData>) => {
    const connected = findConnectedNodes(node.id, data.edges, "both");
    setHighlightedNodes(connected);
    
    // Find the original TraceabilityNode for the detail panel
    const traceNode = data.nodes.find(n => n.id === node.id);
    setSelectedNode(traceNode || null);
    
    // Update node data to show highlighting
    setNodes(nds => nds.map(n => ({
      ...n,
      data: {
        ...n.data,
        isHighlighted: connected.has(n.id),
      },
    })));

    onNodeClick?.(node.id);
  }, [data.edges, data.nodes, setNodes, onNodeClick]);

  // Close detail panel
  const closeDetailPanel = useCallback(() => {
    setSelectedNode(null);
  }, []);

  // Toggle pipeline run collapse
  const toggleRunCollapse = useCallback((runId: string) => {
    setCollapsedRuns(prev => {
      const next = new Set(prev);
      if (next.has(runId)) {
        next.delete(runId);
      } else {
        next.add(runId);
      }
      return next;
    });
  }, []);

  // Clear highlight
  const clearHighlight = useCallback(() => {
    setHighlightedNodes(new Set());
    setSelectedNode(null);
    setNodes(nds => nds.map(n => ({
      ...n,
      data: {
        ...n.data,
        isHighlighted: false,
      },
    })));
  }, [setNodes]);

  // Reset layout
  const resetLayout = useCallback(() => {
    const resetFlowNodes = toFlowNodes(data.nodes);
    const rcMap = new Map(data.pipelineRuns.map(r => [r.pipelineRunId, r.runCode]));
    for (const fn of resetFlowNodes) {
      const rc = rcMap.get(fn.data.pipelineRunId);
      if (rc) fn.data.displayRunId = formatDisplayRunId(data.projectName, rc);
    }
    const { nodes: layoutedNodes, edges: layoutedEdges } = getLayoutedElements(
      resetFlowNodes,
      toFlowEdges(data.edges),
      { direction: "TB", nodeSpacing: 80, rankSpacing: 150 }
    );
    setNodes(layoutedNodes);
    setEdges(layoutedEdges);
    clearHighlight();
  }, [data.nodes, data.edges, setNodes, setEdges, clearHighlight]);

  // Count nodes by type
  const nodeCounts = useMemo(() => {
    const counts: Record<TraceabilityNodeType, number> = {
      requirement: 0,
      user_story: 0,
      acceptance_criteria: 0,
      test_case: 0,
      test_script: 0,
    };
    data.nodes.forEach(n => counts[n.type]++);
    return counts;
  }, [data.nodes]);

  return (
    <div className="flex flex-col h-full">
      {/* Toolbar */}
      <div className="flex items-center gap-3 p-4 border-b border-border bg-card">
        {/* Search */}
        <div className="relative flex-1 max-w-md">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <input
            type="text"
            placeholder="Search nodes..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleSearch()}
            className="w-full pl-9 pr-4 py-2 text-sm rounded-lg border border-border bg-background focus:outline-none focus:ring-2 focus:ring-primary/20"
          />
        </div>

        {/* Filter toggle */}
        <Button
          variant={showFilters ? "secondary" : "outline"}
          size="sm"
          onClick={() => setShowFilters(!showFilters)}
          className="gap-2"
        >
          <Filter className="w-4 h-4" />
          Filters
        </Button>

        {/* Reset layout */}
        <Button variant="outline" size="sm" onClick={resetLayout} className="gap-2">
          <RotateCcw className="w-4 h-4" />
          Reset
        </Button>

        {/* Clear highlight */}
        {highlightedNodes.size > 0 && (
          <Button variant="ghost" size="sm" onClick={clearHighlight} className="gap-2">
            <EyeOff className="w-4 h-4" />
            Clear Path
          </Button>
        )}

        {/* Stats */}
        <div className="ml-auto flex items-center gap-4 text-sm text-muted-foreground">
          <span>{data.nodes.length} nodes</span>
          <span>{data.edges.length} edges</span>
        </div>
      </div>

      {/* Active filter chips */}
      {(() => {
        const hiddenTypes = NODE_TYPE_CONFIG.filter(c => !filters.nodeTypes.includes(c.type));
        const collapsedRunIds = Array.from(collapsedRuns);
        const hasFilters = filters.searchQuery.length > 0 || hiddenTypes.length > 0 || collapsedRunIds.length > 0;
        if (!hasFilters) return null;
        return (
          <div className="flex flex-wrap items-center gap-2 px-4 py-2 border-b border-border bg-muted/20">
            <span className="text-xs font-medium text-muted-foreground">Active filters:</span>
            {filters.searchQuery.length > 0 && (
              <button
                onClick={() => { setSearchQuery(""); onUpdateFilters({ searchQuery: "" }); }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs bg-primary/10 text-primary hover:bg-primary/20 transition-colors"
              >
                <Search className="w-3 h-3" />
                <span>“{filters.searchQuery}”</span>
                <X className="w-3 h-3" />
              </button>
            )}
            {hiddenTypes.map(({ type, label }) => (
              <button
                key={type}
                onClick={() => toggleNodeType(type)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400 hover:bg-amber-200 dark:hover:bg-amber-900/50 transition-colors"
                title="Hidden node type — click to show"
              >
                <EyeOff className="w-3 h-3" />
                <span>{label} hidden</span>
                <X className="w-3 h-3" />
              </button>
            ))}
            {collapsedRunIds.map(runId => {
              const run = data.pipelineRuns.find(r => r.runId === runId);
              return (
                <button
                  key={runId}
                  onClick={() => {
                    setCollapsedRuns(prev => {
                      const next = new Set(prev);
                      next.delete(runId);
                      return next;
                    });
                  }}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300 hover:bg-slate-300 dark:hover:bg-slate-700 transition-colors"
                >
                  <Folder className="w-3 h-3" />
                  <span>Run {run ? new Date(run.timestamp).toLocaleDateString() : runId.slice(0, 6)} collapsed</span>
                  <X className="w-3 h-3" />
                </button>
              );
            })}
            <button
              onClick={() => {
                setSearchQuery("");
                setCollapsedRuns(new Set());
                onUpdateFilters({
                  searchQuery: "",
                  nodeTypes: NODE_TYPE_CONFIG.map(c => c.type),
                });
              }}
              className="ml-1 text-xs text-muted-foreground hover:text-foreground underline underline-offset-2"
            >
              Clear all
            </button>
          </div>
        );
      })()}

      {/* Filters panel */}
      {showFilters && (
        <div className="p-4 border-b border-border bg-muted/30 space-y-4">
          {/* Node types */}
          <div>
            <p className="text-xs font-medium text-muted-foreground mb-2">Show Node Types</p>
            <div className="flex flex-wrap gap-2">
              {NODE_TYPE_CONFIG.map(({ type, label, Icon, color }) => (
                <button
                  key={type}
                  onClick={() => toggleNodeType(type)}
                  className={cn(
                    "inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium transition-colors",
                    filters.nodeTypes.includes(type)
                      ? "bg-primary text-primary-foreground"
                      : "bg-card border border-border text-muted-foreground hover:bg-muted"
                  )}
                >
                  <Icon className={cn("w-4 h-4", filters.nodeTypes.includes(type) ? "text-primary-foreground" : color)} />
                  {label}
                  <span className="ml-1 text-xs opacity-70">({nodeCounts[type]})</span>
                </button>
              ))}
            </div>
          </div>

          {/* Pipeline runs */}
          {data.pipelineRuns.length > 0 && (
            <div>
              <p className="text-xs font-medium text-muted-foreground mb-2">Pipeline Runs (click to filter, use icons to collapse/expand)</p>
              <div className="flex flex-wrap gap-2">
                {data.pipelineRuns.map(run => (
                  <div key={run.runId} className="flex items-center gap-1">
                    <button
                      onClick={() => toggleRunCollapse(run.runId)}
                      className={cn(
                        "p-1 rounded transition-colors",
                        collapsedRuns.has(run.runId)
                          ? "bg-muted text-muted-foreground"
                          : "bg-violet-100 dark:bg-violet-900/30 text-violet-700 dark:text-violet-400"
                      )}
                      title={collapsedRuns.has(run.runId) ? "Expand nodes from this run" : "Collapse nodes from this run"}
                    >
                      {collapsedRuns.has(run.runId) ? (
                        <Folder className="w-3.5 h-3.5" />
                      ) : (
                        <FolderOpen className="w-3.5 h-3.5" />
                      )}
                    </button>
                    <button
                      onClick={() => togglePipelineRun(run.runId)}
                      className={cn(
                        "inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-mono transition-colors",
                        filters.pipelineRunIds.length === 0 || filters.pipelineRunIds.includes(run.runId)
                          ? "bg-violet-100 text-violet-700 dark:bg-violet-900/30 dark:text-violet-400"
                          : "bg-muted text-muted-foreground line-through opacity-50"
                      )}
                    >
                      {run.runCode ? formatDisplayRunId(data.projectName, run.runCode) : run.pipelineRunId}
                      <span className="text-xs opacity-70">({run.nodeCount})</span>
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Graph */}
      <div className="flex-1 min-h-[500px] relative">
        {data.nodes.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-center">
            <Layers className="w-12 h-12 text-muted-foreground/30 mb-4" />
            <h3 className="text-lg font-medium text-foreground">No traceability data yet</h3>
            <p className="text-sm text-muted-foreground mt-1 max-w-md">
              Run pipeline capabilities (DeepSpeci, CaseGeni, Auto-PlayPilot) to generate
              user stories, test cases, and test scripts that will appear here.
            </p>
          </div>
        ) : (
          <>
            <ReactFlow
              nodes={nodes}
              edges={edges}
              onNodesChange={onNodesChange}
              onEdgesChange={onEdgesChange}
              onNodeClick={handleNodeClick}
              onPaneClick={closeDetailPanel}
              nodeTypes={nodeTypes}
              fitView
              fitViewOptions={{ padding: 0.2 }}
              proOptions={{ hideAttribution: true }}
            >
              <Controls />
              <MiniMap 
                nodeStrokeWidth={3}
                pannable
                zoomable
                className="!bg-card !border-border"
              />
              <Background variant={BackgroundVariant.Dots} gap={16} size={1} />
            </ReactFlow>
            
            {/* Node Detail Panel */}
            <NodeDetailPanel
              node={selectedNode}
              onClose={closeDetailPanel}
              displayRunId={
                selectedNode
                  ? (() => {
                      const run = data.pipelineRuns.find(r => r.pipelineRunId === selectedNode.pipelineRunId);
                      return run?.runCode ? formatDisplayRunId(data.projectName, run.runCode) : undefined;
                    })()
                  : undefined
              }
              onImpact={(n) => setImpactNode(n)}
              onAddToPack={onAddToPack ? (n) => onAddToPack(n.id) : undefined}
              isInPack={selectedNode && isInPack ? isInPack(selectedNode.id) : false}
            />

            {/* Impact dialog */}
            <ImpactDialog
              open={!!impactNode}
              onClose={() => setImpactNode(null)}
              node={impactNode}
              data={data}
              onJumpToNode={(id) => {
                const target = data.nodes.find(n => n.id === id);
                if (target) {
                  setSelectedNode(target);
                  setImpactNode(null);
                  onNodeClick?.(id);
                }
              }}
            />
          </>
        )}
      </div>

      {/* Legend */}
      <div className="flex items-center gap-6 p-3 border-t border-border bg-muted/30 text-xs">
        <span className="text-muted-foreground font-medium">Legend:</span>
        {NODE_TYPE_CONFIG.map(({ type, label, Icon, color }) => (
          <div key={type} className="flex items-center gap-1.5">
            <Icon className={cn("w-3.5 h-3.5", color)} />
            <span className="text-muted-foreground">{label}</span>
          </div>
        ))}
        <div className="ml-4 flex items-center gap-4">
          <div className="flex items-center gap-1.5">
            <div className="w-8 h-0.5 bg-blue-500" />
            <span className="text-muted-foreground">generates</span>
          </div>
          <div className="flex items-center gap-1.5">
            <div className="w-8 h-0.5 bg-purple-500" />
            <span className="text-muted-foreground">refines</span>
          </div>
          <div className="flex items-center gap-1.5">
            <div className="w-8 h-0.5 bg-cyan-500" />
            <span className="text-muted-foreground">covers</span>
          </div>
          <div className="flex items-center gap-1.5">
            <div className="w-8 h-0.5 bg-green-500" />
            <span className="text-muted-foreground">maps_to</span>
          </div>
          <div className="flex items-center gap-1.5">
            <div className="w-8 h-0.5 bg-amber-500" />
            <span className="text-muted-foreground">implements</span>
          </div>
        </div>
      </div>
    </div>
  );
}
