import type { TraceabilityNode, ModuleNode, ModuleTree } from "../types";

/**
 * Extract module tree from test cases
 */
export function extractModuleTree(testCases: TraceabilityNode[]): ModuleTree {
  const moduleMap = new Map<string, ModuleNode>();
  
  testCases.forEach(tc => {
    const module = tc.metadata?.module || "Uncategorized";
    const submodule = tc.metadata?.submodule;
    
    // Ensure parent module exists
    if (!moduleMap.has(module)) {
      moduleMap.set(module, {
        id: `mod-${module.toLowerCase().replace(/\s+/g, "-")}`,
        name: module,
        testCaseIds: [],
        children: [],
        expanded: false,
      });
    }
    
    const parentModule = moduleMap.get(module)!;
    
    if (submodule) {
      // Find or create submodule
      let sub = parentModule.children?.find(c => c.name === submodule);
      if (!sub) {
        sub = {
          id: `mod-${module.toLowerCase().replace(/\s+/g, "-")}-${submodule.toLowerCase().replace(/\s+/g, "-")}`,
          name: submodule,
          testCaseIds: [],
          expanded: false,
        };
        parentModule.children = parentModule.children || [];
        parentModule.children.push(sub);
      }
      sub.testCaseIds.push(tc.id);
    } else {
      parentModule.testCaseIds.push(tc.id);
    }
  });
  
  // Sort modules alphabetically, but keep "Uncategorized" at end
  const modules = Array.from(moduleMap.values()).sort((a, b) => {
    if (a.name === "Uncategorized") return 1;
    if (b.name === "Uncategorized") return -1;
    return a.name.localeCompare(b.name);
  });
  
  // Sort children alphabetically
  modules.forEach(m => {
    if (m.children) {
      m.children.sort((a, b) => a.name.localeCompare(b.name));
    }
  });
  
  return {
    modules,
    totalTestCases: testCases.length,
  };
}

/**
 * Get all test case IDs in a module (including children)
 */
export function getModuleTestCaseIds(module: ModuleNode): string[] {
  const ids = [...module.testCaseIds];
  module.children?.forEach(child => {
    ids.push(...getModuleTestCaseIds(child));
  });
  return ids;
}

/**
 * Count total test cases in a module (including children)
 */
export function countModuleTestCases(module: ModuleNode): number {
  let count = module.testCaseIds.length;
  module.children?.forEach(child => {
    count += countModuleTestCases(child);
  });
  return count;
}

/**
 * Find module by ID
 */
export function findModuleById(
  modules: ModuleNode[],
  id: string
): ModuleNode | undefined {
  for (const module of modules) {
    if (module.id === id) return module;
    if (module.children) {
      const found = findModuleById(module.children, id);
      if (found) return found;
    }
  }
  return undefined;
}

/**
 * Toggle module expansion
 */
export function toggleModuleExpanded(
  modules: ModuleNode[],
  id: string
): ModuleNode[] {
  return modules.map(module => {
    if (module.id === id) {
      return { ...module, expanded: !module.expanded };
    }
    if (module.children) {
      return { ...module, children: toggleModuleExpanded(module.children, id) };
    }
    return module;
  });
}

/**
 * Get selected module IDs based on selected test cases
 */
export function getSelectedModules(
  modules: ModuleNode[],
  selectedTestIds: Set<string>
): { fullySelected: Set<string>; partiallySelected: Set<string> } {
  const fullySelected = new Set<string>();
  const partiallySelected = new Set<string>();
  
  function checkModule(module: ModuleNode): { full: boolean; partial: boolean } {
    const allIds = getModuleTestCaseIds(module);
    const selectedCount = allIds.filter(id => selectedTestIds.has(id)).length;
    
    if (selectedCount === allIds.length && allIds.length > 0) {
      fullySelected.add(module.id);
      return { full: true, partial: false };
    } else if (selectedCount > 0) {
      partiallySelected.add(module.id);
      return { full: false, partial: true };
    }
    return { full: false, partial: false };
  }
  
  modules.forEach(module => {
    checkModule(module);
    module.children?.forEach(child => checkModule(child));
  });
  
  return { fullySelected, partiallySelected };
}

/**
 * Filter test cases by module
 */
export function filterTestCasesByModule(
  testCases: TraceabilityNode[],
  moduleIds: string[],
  modules: ModuleNode[]
): TraceabilityNode[] {
  // Get all test case IDs from selected modules
  const selectedTestIds = new Set<string>();
  
  moduleIds.forEach(moduleId => {
    const module = findModuleById(modules, moduleId);
    if (module) {
      getModuleTestCaseIds(module).forEach(id => selectedTestIds.add(id));
    }
  });
  
  return testCases.filter(tc => selectedTestIds.has(tc.id));
}

/**
 * Get module coverage statistics
 */
export function getModuleCoverage(
  modules: ModuleNode[],
  selectedTestIds: Set<string>
): Record<string, { total: number; selected: number; percentage: number }> {
  const coverage: Record<string, { total: number; selected: number; percentage: number }> = {};
  
  modules.forEach(module => {
    const allIds = getModuleTestCaseIds(module);
    const selectedCount = allIds.filter(id => selectedTestIds.has(id)).length;
    coverage[module.name] = {
      total: allIds.length,
      selected: selectedCount,
      percentage: allIds.length > 0 ? Math.round((selectedCount / allIds.length) * 100) : 0,
    };
  });
  
  return coverage;
}
