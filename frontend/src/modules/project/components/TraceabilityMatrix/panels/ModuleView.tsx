"use client";

import { useState, useMemo } from "react";
import { 
  ChevronRight, 
  ChevronDown, 
  Folder,
  FolderOpen,
  CheckSquare,
  Square,
  MinusSquare,
  Search,
  Clock,
  Layers,
  PackagePlus,
  PackageCheck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useModuleSelection } from "../hooks/useModuleSelection";
import type { TraceabilityNode, ModuleNode, TestSuiteType } from "../types";
import { OverlayPills } from "../components/OverlayPills";

interface ModuleViewProps {
  testCases: TraceabilityNode[];
  onExport?: () => void;
  /** Push the currently-selected (in tree) TC ids into the active pack. */
  onAddToPack?: (ids: string[]) => void;
  /** TC ids already in the active pack — used to render in-pack badges. */
  packTcIds?: string[];
}

const SUITE_TYPES: { value: TestSuiteType; label: string; description: string }[] = [
  { value: "smoke", label: "Smoke", description: "Critical path tests" },
  { value: "sanity", label: "Sanity", description: "Quick validation" },
  { value: "regression", label: "Regression", description: "Full suite" },
  { value: "integration", label: "Integration", description: "Component integration" },
  { value: "e2e", label: "E2E", description: "End-to-end flows" },
];

const PRIORITIES = [
  { value: "P1", label: "P1 - Critical", color: "text-red-600 bg-red-100" },
  { value: "P2", label: "P2 - High", color: "text-orange-600 bg-orange-100" },
  { value: "P3", label: "P3 - Medium", color: "text-yellow-600 bg-yellow-100" },
  { value: "P4", label: "P4 - Low", color: "text-gray-600 bg-gray-100" },
];

function formatDuration(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  if (mins < 60) return secs > 0 ? `${mins}m ${secs}s` : `${mins}m`;
  const hours = Math.floor(mins / 60);
  const remainingMins = mins % 60;
  return `${hours}h ${remainingMins}m`;
}

export function ModuleView({ testCases, onExport, onAddToPack, packTcIds = [] }: ModuleViewProps) {
  const [searchQuery, setSearchQuery] = useState("");

  const packIdSet = useMemo(() => new Set(packTcIds), [packTcIds]);

  const {
    moduleTree,
    expandedModules,
    selectedModuleIds,
    selectedTestIds,
    selectedTests,
    suiteType,
    priorities,
    coverage,
    estimatedDuration,
    toggleExpanded,
    toggleModule,
    toggleTest,
    selectAll,
    clearSelection,
    setSuiteType,
    setPriorities,
  } = useModuleSelection(testCases);

  // Filter test cases by search
  const filteredTestCases = useMemo(() => {
    if (!searchQuery) return testCases;
    const query = searchQuery.toLowerCase();
    return testCases.filter(tc =>
      tc.label.toLowerCase().includes(query) ||
      tc.id.toLowerCase().includes(query) ||
      tc.metadata?.module?.toLowerCase().includes(query)
    );
  }, [testCases, searchQuery]);

  // Check if a module is fully/partially selected
  const getModuleSelectionState = (module: ModuleNode): "full" | "partial" | "none" => {
    const allIds = getModuleTestCaseIds(module);
    const selectedCount = allIds.filter(id => selectedTestIds.has(id)).length;
    if (selectedCount === allIds.length && allIds.length > 0) return "full";
    if (selectedCount > 0) return "partial";
    return "none";
  };

  // Get all test case IDs in a module (recursive)
  function getModuleTestCaseIds(module: ModuleNode): string[] {
    const ids = [...module.testCaseIds];
    module.children?.forEach(child => {
      ids.push(...getModuleTestCaseIds(child));
    });
    return ids;
  }

  // Count tests in module
  function countModuleTests(module: ModuleNode): number {
    let count = module.testCaseIds.length;
    module.children?.forEach(child => {
      count += countModuleTests(child);
    });
    return count;
  }

  // Render module tree node
  const renderModuleNode = (module: ModuleNode, depth: number = 0) => {
    const isExpanded = expandedModules.has(module.id);
    const hasChildren = (module.children?.length ?? 0) > 0;
    const testCount = countModuleTests(module);
    const selectionState = getModuleSelectionState(module);

    return (
      <div key={module.id}>
        <div
          className={cn(
            "flex items-center gap-2 py-2 px-3 hover:bg-muted/50 cursor-pointer transition-colors rounded-lg",
            selectionState === "full" && "bg-primary/10"
          )}
          style={{ paddingLeft: `${depth * 16 + 12}px` }}
        >
          {/* Expand/collapse */}
          {hasChildren ? (
            <button
              onClick={(e) => {
                e.stopPropagation();
                toggleExpanded(module.id);
              }}
              className="p-0.5 hover:bg-muted rounded"
            >
              {isExpanded ? (
                <ChevronDown className="w-4 h-4 text-muted-foreground" />
              ) : (
                <ChevronRight className="w-4 h-4 text-muted-foreground" />
              )}
            </button>
          ) : (
            <span className="w-5" />
          )}

          {/* Checkbox */}
          <button
            onClick={() => toggleModule(module.id, moduleTree.modules)}
            className="shrink-0"
          >
            {selectionState === "full" ? (
              <CheckSquare className="w-4 h-4 text-primary" />
            ) : selectionState === "partial" ? (
              <MinusSquare className="w-4 h-4 text-primary/60" />
            ) : (
              <Square className="w-4 h-4 text-muted-foreground" />
            )}
          </button>

          {/* Folder icon */}
          {isExpanded ? (
            <FolderOpen className="w-4 h-4 text-amber-500" />
          ) : (
            <Folder className="w-4 h-4 text-amber-500" />
          )}

          {/* Name and count */}
          <span className="flex-1 text-sm font-medium truncate">{module.name}</span>
          <span className="text-xs text-muted-foreground">({testCount})</span>
        </div>

        {/* Children */}
        {isExpanded && module.children?.map(child => renderModuleNode(child, depth + 1))}

        {/* Direct test cases (if expanded and has tests) */}
        {isExpanded && module.testCaseIds.length > 0 && (
          <div className="space-y-1 py-1">
            {module.testCaseIds.slice(0, 10).map(tcId => {
              const tc = testCases.find(t => t.id === tcId);
              if (!tc) return null;
              const isSelected = selectedTestIds.has(tcId);

              return (
                <div
                  key={tcId}
                  className={cn(
                    "flex items-center gap-2 py-1.5 px-3 hover:bg-muted/50 cursor-pointer transition-colors rounded-lg text-sm",
                    isSelected && "bg-primary/5"
                  )}
                  style={{ paddingLeft: `${(depth + 1) * 16 + 28}px` }}
                  onClick={() => toggleTest(tcId)}
                >
                  {isSelected ? (
                    <CheckSquare className="w-3.5 h-3.5 text-primary shrink-0" />
                  ) : (
                    <Square className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                  )}
                  <span className="font-mono text-xs text-muted-foreground shrink-0">{tc.id}</span>
                  <span className="truncate text-muted-foreground">{tc.label}</span>
                  {(tc.metadata?.overlays || tc.metadata?.approvalState) && (
                    <OverlayPills
                      overlays={tc.metadata.overlays}
                      approvalState={tc.metadata.approvalState}
                      edited={tc.metadata.edited}
                      size="xs"
                      className="shrink-0"
                    />
                  )}
                  {tc.metadata?.priority && (
                    <span className={cn(
                      "ml-auto text-xs px-1.5 py-0.5 rounded shrink-0",
                      tc.metadata.priority === "P1" ? "bg-red-100 text-red-700" :
                      tc.metadata.priority === "P2" ? "bg-orange-100 text-orange-700" :
                      "bg-gray-100 text-gray-700"
                    )}>
                      {tc.metadata.priority}
                    </span>
                  )}
                </div>
              );
            })}
            {module.testCaseIds.length > 10 && (
              <div 
                className="text-xs text-muted-foreground pl-12 py-1"
                style={{ paddingLeft: `${(depth + 1) * 16 + 28}px` }}
              >
                ... and {module.testCaseIds.length - 10} more
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="flex h-full">
      {/* Left panel - Module tree */}
      <div className="w-80 border-r border-border flex flex-col">
        {/* Search */}
        <div className="p-3 border-b border-border">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <input
              type="text"
              placeholder="Search modules..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-4 py-2 text-sm rounded-lg border border-border bg-background focus:outline-none focus:ring-2 focus:ring-primary/20"
            />
          </div>
        </div>

        {/* Module tree */}
        <div className="flex-1 overflow-y-auto p-2">
          {moduleTree.modules.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-full text-center p-4">
              <Layers className="w-10 h-10 text-muted-foreground/30 mb-3" />
              <p className="text-sm text-muted-foreground">No test cases found</p>
              <p className="text-xs text-muted-foreground/70 mt-1">
                Run CaseGeni to generate test cases
              </p>
            </div>
          ) : (
            moduleTree.modules.map(module => renderModuleNode(module))
          )}
        </div>

        {/* Actions */}
        <div className="p-3 border-t border-border space-y-2">
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={selectAll} className="flex-1">
              Select All
            </Button>
            <Button variant="outline" size="sm" onClick={clearSelection} className="flex-1">
              Clear
            </Button>
          </div>
        </div>
      </div>

      {/* Right panel - Selection details & filters */}
      <div className="flex-1 flex flex-col">
        {/* Filters */}
        <div className="p-4 border-b border-border space-y-4">
          {/* Suite type */}
          <div>
            <label className="text-xs font-medium text-muted-foreground mb-2 block">
              Test Suite Type
            </label>
            <div className="flex flex-wrap gap-2">
              {SUITE_TYPES.map(type => (
                <button
                  key={type.value}
                  onClick={() => setSuiteType(type.value)}
                  className={cn(
                    "px-3 py-1.5 rounded-lg text-sm font-medium transition-colors",
                    suiteType === type.value
                      ? "bg-primary text-primary-foreground"
                      : "bg-muted text-muted-foreground hover:bg-muted/80"
                  )}
                  title={type.description}
                >
                  {type.label}
                </button>
              ))}
            </div>
          </div>

          {/* Priority filter */}
          <div>
            <label className="text-xs font-medium text-muted-foreground mb-2 block">
              Priority Filter
            </label>
            <div className="flex flex-wrap gap-2">
              {PRIORITIES.map(p => (
                <button
                  key={p.value}
                  onClick={() => {
                    const newPriorities = priorities.includes(p.value)
                      ? priorities.filter(pr => pr !== p.value)
                      : [...priorities, p.value];
                    setPriorities(newPriorities);
                  }}
                  className={cn(
                    "px-3 py-1.5 rounded-lg text-sm font-medium transition-colors",
                    priorities.includes(p.value)
                      ? p.color
                      : "bg-muted/50 text-muted-foreground/50"
                  )}
                >
                  {p.value}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Summary */}
        <div className="p-4 border-b border-border">
          <div className="grid grid-cols-3 gap-4">
            <div className="rounded-xl border border-border bg-card p-4 text-center">
              <p className="text-3xl font-bold text-primary">{selectedTests.length}</p>
              <p className="text-xs text-muted-foreground mt-1">Tests Selected</p>
            </div>
            <div className="rounded-xl border border-border bg-card p-4 text-center">
              <p className="text-3xl font-bold text-foreground">
                <Clock className="w-5 h-5 inline-block mr-1 opacity-50" />
                {formatDuration(estimatedDuration)}
              </p>
              <p className="text-xs text-muted-foreground mt-1">Est. Duration</p>
            </div>
            <div className="rounded-xl border border-border bg-card p-4 text-center">
              <p className="text-3xl font-bold text-green-600">
                {Object.keys(coverage).length > 0 
                  ? Math.round(
                      Object.values(coverage).reduce((sum, c) => sum + c.percentage, 0) / 
                      Object.keys(coverage).length
                    )
                  : 0}%
              </p>
              <p className="text-xs text-muted-foreground mt-1">Avg Module Coverage</p>
            </div>
          </div>
        </div>

        {/* Selected tests list */}
        <div className="flex-1 overflow-y-auto p-4">
          <h4 className="text-sm font-medium mb-3">
            Selected Tests ({selectedTests.length})
          </h4>
          
          {selectedTests.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground">
              <p className="text-sm">No tests selected</p>
              <p className="text-xs mt-1">Select modules or tests from the left panel</p>
            </div>
          ) : (
            <div className="space-y-2">
              {selectedTests.slice(0, 50).map(tc => (
                <div
                  key={tc.id}
                  className="flex items-center gap-3 p-3 rounded-lg border border-border bg-card hover:bg-muted/50 transition-colors"
                >
                  <button
                    onClick={() => toggleTest(tc.id)}
                    className="shrink-0"
                  >
                    <CheckSquare className="w-4 h-4 text-primary" />
                  </button>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium truncate">{tc.label}</p>
                    <div className="flex items-center gap-2 mt-0.5">
                      <span className="text-xs font-mono text-muted-foreground">{tc.id}</span>
                      {tc.metadata?.module && (
                        <span className="text-xs text-muted-foreground">• {tc.metadata.module}</span>
                      )}
                      {(tc.metadata?.overlays || tc.metadata?.approvalState) && (
                        <OverlayPills
                          overlays={tc.metadata.overlays}
                          approvalState={tc.metadata.approvalState}
                          edited={tc.metadata.edited}
                          size="xs"
                        />
                      )}
                      {packIdSet.has(tc.id) && (
                        <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400 font-medium uppercase">
                          <PackageCheck className="w-3 h-3" />
                          In pack
                        </span>
                      )}
                    </div>
                  </div>
                  {tc.metadata?.priority && (
                    <span className={cn(
                      "text-xs px-2 py-0.5 rounded shrink-0",
                      tc.metadata.priority === "P1" ? "bg-red-100 text-red-700" :
                      tc.metadata.priority === "P2" ? "bg-orange-100 text-orange-700" :
                      tc.metadata.priority === "P3" ? "bg-yellow-100 text-yellow-700" :
                      "bg-gray-100 text-gray-700"
                    )}>
                      {tc.metadata.priority}
                    </span>
                  )}
                </div>
              ))}
              {selectedTests.length > 50 && (
                <p className="text-center text-xs text-muted-foreground py-2">
                  ... and {selectedTests.length - 50} more tests
                </p>
              )}
            </div>
          )}
        </div>

        {/* Export button */}
        <div className="p-4 border-t border-border space-y-2">
          {onAddToPack && (
            <Button
              variant="outline"
              onClick={() => onAddToPack(Array.from(selectedTestIds))}
              disabled={selectedTests.length === 0}
              className="w-full gap-2"
            >
              <PackagePlus className="w-4 h-4" />
              Add {selectedTests.length} to Pack
            </Button>
          )}
          <Button
            onClick={onExport}
            disabled={selectedTests.length === 0}
            className="w-full"
          >
            Export {selectedTests.length} Test{selectedTests.length !== 1 ? "s" : ""} to Automation Config
          </Button>
        </div>
      </div>
    </div>
  );
}
