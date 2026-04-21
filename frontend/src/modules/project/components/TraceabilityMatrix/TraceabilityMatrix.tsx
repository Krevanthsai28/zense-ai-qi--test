"use client";

import { useState, useCallback } from "react";
import { 
  Network, 
  Layers, 
  Download, 
  GitMerge, 
  RefreshCw,
  X,
  Info,
  Maximize2,
  Minimize2
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { GraphView, ModuleView, ExportView, SimilarTestsPanel } from "./panels";
import { useTraceabilityData } from "./hooks/useTraceabilityData";
import { useModuleSelection } from "./hooks/useModuleSelection";
import type { TraceabilityView, SimilarTestGroup } from "./types";

interface TraceabilityMatrixProps {
  projectId: string;
  projectName: string;
  onClose?: () => void;
  onSwitchToPipeline?: () => void;
}

const TABS: { id: TraceabilityView | "similar"; label: string; icon: typeof Network }[] = [
  { id: "graph", label: "Graph View", icon: Network },
  { id: "module", label: "Module Selection", icon: Layers },
  { id: "similar", label: "Similar Tests", icon: GitMerge },
  { id: "export", label: "Export Config", icon: Download },
];

export function TraceabilityMatrix({ projectId, projectName, onClose, onSwitchToPipeline }: TraceabilityMatrixProps) {
  const [activeTab, setActiveTab] = useState<TraceabilityView | "similar">("graph");
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showExportFromModule, setShowExportFromModule] = useState(false);

  // Load traceability data
  const {
    data,
    testCases,
    userStories,
    filters,
    updateFilters,
    isLoading,
    refresh,
  } = useTraceabilityData(projectId, projectName);

  // Module selection (for export)
  const moduleSelection = useModuleSelection(testCases);

  // Handle node click from graph
  const handleNodeClick = useCallback((nodeId: string) => {
    console.log("Node clicked:", nodeId);
    // Could be used to show node details in a sidebar
  }, []);

  // Handle export from module view
  const handleExportFromModule = useCallback(() => {
    setShowExportFromModule(true);
    setActiveTab("export");
  }, []);

  // Handle similar test merge
  const handleSimilarMerge = useCallback((group: SimilarTestGroup, action: "merge" | "keep") => {
    console.log(`${action} group ${group.groupId}:`, group.testCaseIds);
    // In a real implementation, this would update the data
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
              setActiveTab(tab.id);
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
            {tab.id === "similar" && testCases.length > 0 && (
              <span className="ml-1 text-xs px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400">
                !
              </span>
            )}
          </button>
        ))}
      </div>

      {/* Content */}
      <div className="flex-1 overflow-hidden">
        {activeTab === "graph" && (
          <GraphView
            data={data}
            filters={filters}
            onUpdateFilters={updateFilters}
            onNodeClick={handleNodeClick}
          />
        )}

        {activeTab === "module" && (
          <ModuleView
            testCases={testCases}
            onSelectionChange={(ids) => console.log("Selected:", ids)}
            onExport={handleExportFromModule}
          />
        )}

        {activeTab === "similar" && (
          <SimilarTestsPanel
            testCases={testCases}
            onMerge={handleSimilarMerge}
            onMergeAll={(groups: SimilarTestGroup[]) => groups.forEach(g => handleSimilarMerge(g, "merge"))}
          />
        )}

        {activeTab === "export" && (
          <ExportView
            selectedTests={showExportFromModule ? moduleSelection.selectedTests : testCases}
            suiteType={moduleSelection.suiteType}
            onBack={showExportFromModule ? () => {
              setActiveTab("module");
              setShowExportFromModule(false);
            } : undefined}
          />
        )}
      </div>

      {/* Empty state overlay */}
      {data.nodes.length === 0 && activeTab === "graph" && (
        <div className="absolute inset-0 flex items-center justify-center bg-background/80 backdrop-blur-sm">
          <div className="text-center max-w-md p-8">
            <div className="w-16 h-16 rounded-full bg-muted flex items-center justify-center mx-auto mb-4">
              <Info className="w-8 h-8 text-muted-foreground" />
            </div>
            <h3 className="text-lg font-semibold mb-2">No Traceability Data Yet</h3>
            <p className="text-sm text-muted-foreground mb-4">
              Run any pipeline capability to start building the traceability graph:
            </p>
            <ul className="text-sm text-muted-foreground text-left space-y-2 mb-6">
              <li className="flex items-center gap-2">
                <span className="w-6 h-6 rounded-full bg-blue-100 text-blue-600 flex items-center justify-center text-xs font-medium">
                  {userStories.length > 0 ? "✓" : "1"}
                </span>
                <span className={userStories.length > 0 ? "text-blue-600" : ""}>
                  <strong>DeepSpeci</strong> → User Stories {userStories.length > 0 && `(${userStories.length})`}
                </span>
              </li>
              <li className="flex items-center gap-2">
                <span className="w-6 h-6 rounded-full bg-green-100 text-green-600 flex items-center justify-center text-xs font-medium">
                  {testCases.length > 0 ? "✓" : "2"}
                </span>
                <span className={testCases.length > 0 ? "text-green-600" : ""}>
                  <strong>CaseGeni</strong> → Test Cases {testCases.length > 0 && `(${testCases.length})`}
                </span>
              </li>
              <li className="flex items-center gap-2">
                <span className="w-6 h-6 rounded-full bg-amber-100 text-amber-600 flex items-center justify-center text-xs font-medium">
                  {data.nodes.filter(n => n.type === "test_script").length > 0 ? "✓" : "3"}
                </span>
                <span className={data.nodes.filter(n => n.type === "test_script").length > 0 ? "text-amber-600" : ""}>
                  <strong>Auto-PlayPilot</strong> → Test Scripts {data.nodes.filter(n => n.type === "test_script").length > 0 && `(${data.nodes.filter(n => n.type === "test_script").length})`}
                </span>
              </li>
            </ul>
            {onSwitchToPipeline && (
              <Button onClick={onSwitchToPipeline}>
                Go to Pipeline
              </Button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
