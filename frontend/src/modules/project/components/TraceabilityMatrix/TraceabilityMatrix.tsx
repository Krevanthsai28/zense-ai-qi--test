"use client";

import { useState, useCallback, useMemo } from "react";
import { 
  Network, 
  Layers, 
  Download, 
  GitMerge, 
  RefreshCw,
  X,
  Maximize2,
  Minimize2,
  FileText,
  CheckSquare,
  Code2,
  ArrowRight,
  Sparkles,
  Check,
  LayoutGrid,
  Gauge,
  GitCompare,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { GraphView, ModuleView, ExportView, SimilarTestsPanel, WorkspacePanel, CoveragePanel } from "./panels";
import { RunDiffDialog } from "./components/RunDiffDialog";
import { useTraceabilityData } from "./hooks/useTraceabilityData";
import { useModuleSelection } from "./hooks/useModuleSelection";
import { usePackBuilder } from "./hooks/usePackBuilder";
import { useSimilarMerges } from "./hooks/useSimilarMerges";
import { findSimilarTestCases } from "./utils/testSimilarity";
import type { TraceabilityView, SimilarTestGroup } from "./types";

interface TraceabilityMatrixProps {
  projectId: string;
  projectName: string;
  onClose?: () => void;
  onSwitchToPipeline?: () => void;
}

const TABS: { id: TraceabilityView | "similar"; label: string; icon: typeof Network }[] = [
  { id: "workspace", label: "Workspace", icon: LayoutGrid },
  { id: "coverage", label: "Coverage", icon: Gauge },
  { id: "graph", label: "Graph View", icon: Network },
  { id: "module", label: "Module Selection", icon: Layers },
  { id: "similar", label: "Similar Tests", icon: GitMerge },
  { id: "export", label: "Export Config", icon: Download },
];

export function TraceabilityMatrix({ projectId, projectName, onClose, onSwitchToPipeline }: TraceabilityMatrixProps) {
  const tabStorageKey = `zenseai_traceability_active_tab_${projectId}`;
  const [activeTab, setActiveTab] = useState<TraceabilityView | "similar">(() => {
    if (typeof window === "undefined") return "workspace";
    const stored = window.localStorage.getItem(tabStorageKey);
    if (stored && ["workspace", "coverage", "graph", "module", "similar", "export"].includes(stored)) {
      return stored as TraceabilityView | "similar";
    }
    return "workspace";
  });

  // Persist tab changes
  const setActiveTabPersisted = useCallback(
    (tab: TraceabilityView | "similar") => {
      setActiveTab(tab);
      if (typeof window !== "undefined") {
        try {
          window.localStorage.setItem(tabStorageKey, tab);
        } catch {
          // ignore quota errors
        }
      }
    },
    [tabStorageKey],
  );
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showExportFromModule, setShowExportFromModule] = useState(false);
  const [showRunDiff, setShowRunDiff] = useState(false);

  // Load traceability data
  const {
    data,
    testCases,
    userStories,
    configuredAgents,
    filters,
    updateFilters,
    isLoading,
    refresh,
  } = useTraceabilityData(projectId, projectName);

  // Hoisted pack builder — shared across Workspace, Module View, and Graph
  const pack = usePackBuilder(projectId, data.nodes);

  // Similar test groups — used for the tab badge so users see pending count up front.
  const similarMerges = useSimilarMerges(projectId);
  const similarPendingCount = useMemo(() => {
    if (testCases.length === 0) return 0;
    const groups = findSimilarTestCases(testCases, 0.75);
    return groups.filter((g) => !similarMerges.isHandled(g)).length;
  }, [testCases, similarMerges]);

  // Module selection (for export)
  const moduleSelection = useModuleSelection(testCases);

  // Handle export from module view
  const handleExportFromModule = useCallback(() => {
    setShowExportFromModule(true);
    setActiveTabPersisted("export");
  }, [setActiveTabPersisted]);

  // Handle similar test merge — panel persists via useSimilarMerges; this is just a hook for future side-effects.
  const handleSimilarDecision = useCallback((_group: SimilarTestGroup, _action: "merge" | "keep") => {
    // Decision is persisted in useSimilarMerges hook; refresh underlying data isn't needed today.
  }, []);

  // Toggle fullscreen
  const toggleFullscreen = useCallback(() => {
    setIsFullscreen(prev => !prev);
  }, []);

  // Stats for header
  const stats = {
    userStories: userStories.length,
    testCases: testCases.length,
    pipelineRuns: data.pipelineRuns.length,
  };

  return (
    <div className={cn(
      "flex flex-col bg-background border border-border rounded-xl overflow-hidden",
      isFullscreen 
        ? "fixed inset-4 z-50 shadow-2xl" 
        : "h-[calc(100vh-200px)] min-h-[600px]"
    )}>
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-border bg-card">
        <div className="flex items-center gap-3">
          <div className="p-2 rounded-lg bg-primary/10">
            <Network className="w-5 h-5 text-primary" />
          </div>
          <div>
            <h2 className="font-semibold">Traceability Matrix</h2>
            <p className="text-xs text-muted-foreground">
              {stats.userStories} stories • {stats.testCases} test cases • {stats.pipelineRuns} runs
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {/* Compare runs */}
          {data.pipelineRuns.length >= 2 && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => setShowRunDiff(true)}
              className="gap-1.5 h-8"
            >
              <GitCompare className="w-3.5 h-3.5" />
              Compare Runs
            </Button>
          )}

          {/* Refresh */}
          <Button
            variant="ghost"
            size="icon"
            onClick={refresh}
            className={cn(isLoading && "animate-spin")}
          >
            <RefreshCw className="w-4 h-4" />
          </Button>

          {/* Fullscreen toggle */}
          <Button variant="ghost" size="icon" onClick={toggleFullscreen}>
            {isFullscreen ? (
              <Minimize2 className="w-4 h-4" />
            ) : (
              <Maximize2 className="w-4 h-4" />
            )}
          </Button>

          {/* Close */}
          {onClose && (
            <Button variant="ghost" size="icon" onClick={onClose}>
              <X className="w-4 h-4" />
            </Button>
          )}
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-1 px-4 py-2 border-b border-border bg-muted/30">
        {TABS.map(tab => (
          <button
            key={tab.id}
            onClick={() => {
              setActiveTabPersisted(tab.id);
              setShowExportFromModule(false);
            }}
            className={cn(
              "flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-colors",
              activeTab === tab.id
                ? "bg-card border border-border shadow-sm text-foreground"
                : "text-muted-foreground hover:text-foreground hover:bg-muted/50"
            )}
          >
            <tab.icon className="w-4 h-4" />
            {tab.label}
            {tab.id === "similar" && similarPendingCount > 0 && (
              <span className="ml-1 text-xs px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400 min-w-[20px] text-center font-semibold">
                {similarPendingCount}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* Content */}
      <div className="flex-1 overflow-hidden">
        {activeTab === "workspace" && (
          <WorkspacePanel
            data={data}
            configuredAgents={configuredAgents}
            projectId={projectId}
            projectName={projectName}
            pack={pack}
            onGoToExport={() => setActiveTabPersisted("export")}
          />
        )}

        {activeTab === "coverage" && (
          <CoveragePanel
            data={data}
            onJumpToNode={(nodeId) => {
              setActiveTabPersisted("graph");
              // GraphView keeps its own selection; the user can click the node there. Future: pan-to-node.
              void nodeId;
            }}
          />
        )}

        {activeTab === "graph" && (
          <GraphView
            data={data}
            filters={filters}
            onUpdateFilters={updateFilters}
            onAddToPack={(nodeId) => {
              if (pack.isSelected(nodeId)) return;
              pack.toggle(nodeId);
              toast.success("Added to pack", {
                action: { label: "Undo", onClick: () => pack.toggle(nodeId) },
              });
            }}
            isInPack={(nodeId) => pack.isSelected(nodeId)}
          />
        )}

        {activeTab === "module" && (
          <ModuleView
            testCases={testCases}
            onExport={handleExportFromModule}
            onAddToPack={(ids) => {
              const newOnes = ids.filter((id) => !pack.isSelected(id));
              if (newOnes.length === 0) {
                toast.info("All selected tests are already in the pack");
                return;
              }
              pack.addTcIds(newOnes);
              toast.success(`Added ${newOnes.length} test${newOnes.length === 1 ? "" : "s"} to pack`, {
                action: { label: "Undo", onClick: () => newOnes.forEach((id) => pack.toggle(id)) },
              });
            }}
            packTcIds={pack.selectedTcIds}
          />
        )}

        {activeTab === "similar" && (
          <SimilarTestsPanel
            testCases={testCases}
            projectId={projectId}
            onDecision={handleSimilarDecision}
          />
        )}

        {activeTab === "export" && (
          <ExportView
            selectedTests={showExportFromModule ? moduleSelection.selectedTests : testCases}
            suiteType={moduleSelection.suiteType}
            onBack={showExportFromModule ? () => {
              setActiveTabPersisted("module");
              setShowExportFromModule(false);
            } : undefined}
          />
        )}
      </div>

      {/* Run diff dialog */}
      <RunDiffDialog
        open={showRunDiff}
        onClose={() => setShowRunDiff(false)}
        data={data}
      />

      {/* Empty state overlay */}
      {data.nodes.length === 0 && activeTab === "graph" && (
        <div className="absolute inset-0 flex items-center justify-center bg-gradient-to-br from-background/95 to-muted/40 backdrop-blur-sm">
          <div className="relative w-full max-w-2xl p-8 mx-4">
            {/* Decorative gradient orb */}
            <div className="absolute -top-20 -left-20 w-64 h-64 rounded-full bg-gradient-to-br from-blue-500/10 to-purple-500/10 blur-3xl pointer-events-none" />
            <div className="absolute -bottom-20 -right-20 w-64 h-64 rounded-full bg-gradient-to-br from-amber-500/10 to-pink-500/10 blur-3xl pointer-events-none" />

            <div className="relative rounded-2xl border border-border/60 bg-card/80 backdrop-blur-md shadow-2xl overflow-hidden">
              {/* Header */}
              <div className="px-8 pt-8 pb-6 text-center border-b border-border/60 bg-gradient-to-b from-muted/30 to-transparent">
                <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-gradient-to-br from-blue-500 via-purple-500 to-pink-500 shadow-lg mb-4">
                  <Network className="w-8 h-8 text-white" />
                </div>
                <h3 className="text-xl font-bold text-foreground mb-1.5">
                  Build Your Traceability Graph
                </h3>
                <p className="text-sm text-muted-foreground max-w-md mx-auto">
                  Run the pipeline to map requirements through user stories, test cases, and automation scripts.
                </p>
              </div>

              {/* Step indicators */}
              <div className="px-8 py-6">
                {(() => {
                  const scriptCount = data.nodes.filter((n) => n.type === "test_script").length;
                  const steps = [
                    {
                      num: 1,
                      agent: "DeepSpeci",
                      target: "User Stories",
                      Icon: FileText,
                      color: "blue",
                      gradient: "from-blue-500 to-cyan-500",
                      count: userStories.length,
                      done: userStories.length > 0,
                    },
                    {
                      num: 2,
                      agent: "CaseGeni",
                      target: "Test Cases",
                      Icon: CheckSquare,
                      color: "emerald",
                      gradient: "from-emerald-500 to-green-500",
                      count: testCases.length,
                      done: testCases.length > 0,
                    },
                    {
                      num: 3,
                      agent: "Auto-PlayPilot",
                      target: "Test Scripts",
                      Icon: Code2,
                      color: "amber",
                      gradient: "from-amber-500 to-orange-500",
                      count: scriptCount,
                      done: scriptCount > 0,
                    },
                  ];

                  return (
                    <div className="flex items-stretch justify-between gap-2">
                      {steps.map((step, idx) => (
                        <div key={step.agent} className="flex items-stretch gap-2 flex-1">
                          <div
                            className={cn(
                              "flex-1 rounded-xl border-2 p-4 transition-all",
                              step.done
                                ? "border-emerald-300 bg-emerald-50/60 dark:border-emerald-800 dark:bg-emerald-950/30"
                                : "border-border bg-muted/30",
                            )}
                          >
                            <div className="flex items-center justify-between mb-2">
                              <div
                                className={cn(
                                  "inline-flex items-center justify-center w-9 h-9 rounded-lg bg-gradient-to-br shadow-md",
                                  step.gradient,
                                )}
                              >
                                <step.Icon className="w-[18px] h-[18px] text-white" strokeWidth={2.5} />
                              </div>
                              <div
                                className={cn(
                                  "inline-flex items-center justify-center w-6 h-6 rounded-full text-xs font-semibold",
                                  step.done
                                    ? "bg-emerald-500 text-white"
                                    : "bg-muted text-muted-foreground border border-border",
                                )}
                              >
                                {step.done ? <Check className="w-3.5 h-3.5" strokeWidth={3} /> : step.num}
                              </div>
                            </div>
                            <p className="text-sm font-semibold text-foreground leading-tight">
                              {step.agent}
                            </p>
                            <p className="text-xs text-muted-foreground mt-0.5">
                              → {step.target}
                            </p>
                            {step.done && (
                              <p className="text-xs font-medium text-emerald-600 dark:text-emerald-400 mt-2">
                                {step.count} created
                              </p>
                            )}
                          </div>
                          {idx < steps.length - 1 && (
                            <div className="flex items-center">
                              <ArrowRight
                                className={cn(
                                  "w-4 h-4 transition-colors",
                                  step.done ? "text-emerald-500" : "text-muted-foreground/40",
                                )}
                              />
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  );
                })()}
              </div>

              {/* CTA */}
              {onSwitchToPipeline && (
                <div className="px-8 pb-8 flex flex-col items-center gap-2">
                  <Button onClick={onSwitchToPipeline} size="lg" className="gap-2 shadow-md">
                    <Sparkles className="w-4 h-4" />
                    Go to Pipeline
                  </Button>
                  <p className="text-xs text-muted-foreground">
                    The graph updates automatically as agents complete
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
