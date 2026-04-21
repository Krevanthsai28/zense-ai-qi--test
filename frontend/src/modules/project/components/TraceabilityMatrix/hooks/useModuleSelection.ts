import { useState, useCallback, useMemo } from "react";
import type { 
  TraceabilityNode, 
  ModuleTree, 
  ModuleNode,
  TestSelectionCriteria,
  TestSelectionResult,
  TestSuiteType 
} from "../types";
import { 
  extractModuleTree, 
  getModuleTestCaseIds,
  toggleModuleExpanded,
  getModuleCoverage 
} from "../utils/moduleExtractor";

/**
 * Hook to manage module-based test selection
 */
export function useModuleSelection(testCases: TraceabilityNode[]) {
  const [selectedModuleIds, setSelectedModuleIds] = useState<Set<string>>(new Set());
  const [selectedTestIds, setSelectedTestIds] = useState<Set<string>>(new Set());
  const [suiteType, setSuiteType] = useState<TestSuiteType>("smoke");
  const [priorities, setPriorities] = useState<string[]>(["P1", "P2"]);

  // Build module tree
  const moduleTree = useMemo(() => extractModuleTree(testCases), [testCases]);

  // Track expanded state separately
  const [expandedModules, setExpandedModules] = useState<Set<string>>(new Set());

  // Toggle module expansion
  const toggleExpanded = useCallback((moduleId: string) => {
    setExpandedModules(prev => {
      const next = new Set(prev);
      if (next.has(moduleId)) {
        next.delete(moduleId);
      } else {
        next.add(moduleId);
      }
      return next;
    });
  }, []);

  // Select/deselect a module
  const toggleModule = useCallback((moduleId: string, modules: ModuleNode[]) => {
    // Find the module
    const findModule = (mods: ModuleNode[], id: string): ModuleNode | undefined => {
      for (const m of mods) {
        if (m.id === id) return m;
        if (m.children) {
          const found = findModule(m.children, id);
          if (found) return found;
        }
      }
      return undefined;
    };

    const module = findModule(modules, moduleId);
    if (!module) return;

    const testIds = getModuleTestCaseIds(module);
    
    setSelectedTestIds(prev => {
      const next = new Set(prev);
      const allSelected = testIds.every(id => prev.has(id));
      
      if (allSelected) {
        // Deselect all
        testIds.forEach(id => next.delete(id));
      } else {
        // Select all
        testIds.forEach(id => next.add(id));
      }
      return next;
    });

    // Update module selection state
    setSelectedModuleIds(prev => {
      const next = new Set(prev);
      if (prev.has(moduleId)) {
        next.delete(moduleId);
      } else {
        next.add(moduleId);
      }
      return next;
    });
  }, []);

  // Select/deselect individual test
  const toggleTest = useCallback((testId: string) => {
    setSelectedTestIds(prev => {
      const next = new Set(prev);
      if (next.has(testId)) {
        next.delete(testId);
      } else {
        next.add(testId);
      }
      return next;
    });
  }, []);

  // Select all tests
  const selectAll = useCallback(() => {
    setSelectedTestIds(new Set(testCases.map(tc => tc.id)));
  }, [testCases]);

  // Clear selection
  const clearSelection = useCallback(() => {
    setSelectedTestIds(new Set());
    setSelectedModuleIds(new Set());
  }, []);

  // Filter by priorities
  const filterByPriority = useCallback((newPriorities: string[]) => {
    setPriorities(newPriorities);
    
    // Update selection based on priority
    const filtered = testCases.filter(tc => 
      !tc.metadata?.priority || newPriorities.includes(tc.metadata.priority)
    );
    setSelectedTestIds(new Set(filtered.map(tc => tc.id)));
  }, [testCases]);

  // Get selected test cases
  const selectedTests = useMemo(() => 
    testCases.filter(tc => selectedTestIds.has(tc.id)),
    [testCases, selectedTestIds]
  );

  // Calculate coverage
  const coverage = useMemo(() => 
    getModuleCoverage(moduleTree.modules, selectedTestIds),
    [moduleTree.modules, selectedTestIds]
  );

  // Estimated duration (rough estimate: 30 seconds per test)
  const estimatedDuration = useMemo(() => 
    selectedTests.length * 30,
    [selectedTests]
  );

  // Build selection result
  const selectionResult: TestSelectionResult = useMemo(() => {
    const userStoriesCovered = new Set<string>();
    const acceptanceCriteriaCovered = new Set<string>();

    selectedTests.forEach(tc => {
      // Extract story ID from metadata or tags
      const storyTag = tc.metadata?.tags?.find(t => t.startsWith("US-"));
      if (storyTag) userStoriesCovered.add(storyTag);
    });

    return {
      selectedTests,
      totalCount: selectedTests.length,
      estimatedDuration,
      coverageReport: {
        moduleCoverage: Object.fromEntries(
          Object.entries(coverage).map(([k, v]) => [k, v.percentage])
        ),
        requirementsCovered: [],
        userStoriesCovered: Array.from(userStoriesCovered),
        acceptanceCriteriaCovered: Array.from(acceptanceCriteriaCovered),
      },
    };
  }, [selectedTests, estimatedDuration, coverage]);

  return {
    moduleTree,
    expandedModules,
    selectedModuleIds,
    selectedTestIds,
    selectedTests,
    suiteType,
    priorities,
    coverage,
    selectionResult,
    estimatedDuration,
    toggleExpanded,
    toggleModule,
    toggleTest,
    selectAll,
    clearSelection,
    setSuiteType,
    setPriorities,
    filterByPriority,
  };
}
