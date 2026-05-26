"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { TraceabilityNode, TestSuiteType, AutomationFramework } from "../types";

export interface TestPack {
  id: string;
  name: string;
  tcIds: string[];
  suiteType: TestSuiteType;
  framework: AutomationFramework;
  createdAt: string;
  updatedAt: string;
}

const STORAGE_KEY = (projectId: string) => `zenseai_test_packs_${projectId}`;

function loadPacks(projectId: string): TestPack[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY(projectId));
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function savePacks(projectId: string, packs: TestPack[]): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEY(projectId), JSON.stringify(packs));
  } catch (err) {
    console.error("Failed to save packs", err);
  }
}

export interface UsePackBuilderResult {
  // Current pack-in-progress
  packName: string;
  setPackName: (n: string) => void;
  suiteType: TestSuiteType;
  setSuiteType: (s: TestSuiteType) => void;
  framework: AutomationFramework;
  setFramework: (f: AutomationFramework) => void;
  selectedTcIds: string[];
  selectedTcs: TraceabilityNode[];
  isSelected: (id: string) => boolean;
  toggle: (id: string) => void;
  toggleMany: (ids: string[]) => void;
  addTcIds: (ids: string[]) => void;
  selectAll: (ids: string[]) => void;
  clear: () => void;
  // Coverage summary
  coverage: PackCoverage;
  // Persisted packs
  savedPacks: TestPack[];
  savePack: () => TestPack;
  loadPack: (id: string) => void;
  deletePack: (id: string) => void;
}

export interface PackCoverage {
  tcCount: number;
  storyCount: number;
  acCount: number;
  automatedCount: number;
  automatedPct: number;
  byModule: Record<string, number>;
  byPriority: Record<string, number>;
  byLayer: Record<string, number>;
}

function computeCoverage(selected: TraceabilityNode[], allNodes: TraceabilityNode[]): PackCoverage {
  const storyIds = new Set<string>();
  const acIds = new Set<string>();
  let automated = 0;
  const byModule: Record<string, number> = {};
  const byPriority: Record<string, number> = {};
  const byLayer: Record<string, number> = {};

  // Look up script-having TCs by examining edge map externally; here we approximate via metadata.testCaseId
  const tcsWithScripts = new Set<string>();
  allNodes.forEach((n) => {
    if (n.type === "test_script") {
      // Scripts don't carry tcId directly here; coverage uses "is automated" heuristic from selection.
      // The WorkspacePanel knows the edges, but for sidebar we approximate using node ids.
    }
  });

  selected.forEach((tc) => {
    if (tc.metadata.storyId) storyIds.add(tc.metadata.storyId);
    if (tc.metadata.acId) acIds.add(tc.metadata.acId);
    if (tc.metadata.automationHint || tcsWithScripts.has(tc.id)) automated++;
    const mod = tc.metadata.module || "Unspecified";
    const pri = tc.metadata.priority || "Unspecified";
    const layer = tc.metadata.layer || "Unspecified";
    byModule[mod] = (byModule[mod] || 0) + 1;
    byPriority[pri] = (byPriority[pri] || 0) + 1;
    byLayer[layer] = (byLayer[layer] || 0) + 1;
  });

  return {
    tcCount: selected.length,
    storyCount: storyIds.size,
    acCount: acIds.size,
    automatedCount: automated,
    automatedPct: selected.length ? Math.round((automated / selected.length) * 100) : 0,
    byModule,
    byPriority,
    byLayer,
  };
}

export function usePackBuilder(projectId: string, allNodes: TraceabilityNode[]): UsePackBuilderResult {
  const [packName, setPackName] = useState<string>("Untitled Pack");
  const [suiteType, setSuiteType] = useState<TestSuiteType>("regression");
  const [framework, setFramework] = useState<AutomationFramework>("playwright");
  const [selectedIdSet, setSelectedIdSet] = useState<Set<string>>(new Set());
  const [savedPacks, setSavedPacks] = useState<TestPack[]>([]);

  useEffect(() => {
    setSavedPacks(loadPacks(projectId));
  }, [projectId]);

  const selectedTcIds = useMemo(() => Array.from(selectedIdSet), [selectedIdSet]);

  const selectedTcs = useMemo(
    () => allNodes.filter((n) => n.type === "test_case" && selectedIdSet.has(n.id)),
    [allNodes, selectedIdSet],
  );

  const isSelected = useCallback((id: string) => selectedIdSet.has(id), [selectedIdSet]);

  const toggle = useCallback((id: string) => {
    setSelectedIdSet((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const toggleMany = useCallback((ids: string[]) => {
    setSelectedIdSet((prev) => {
      const next = new Set(prev);
      const allIn = ids.every((id) => next.has(id));
      if (allIn) ids.forEach((id) => next.delete(id));
      else ids.forEach((id) => next.add(id));
      return next;
    });
  }, []);

  const addTcIds = useCallback((ids: string[]) => {
    setSelectedIdSet((prev) => {
      const next = new Set(prev);
      ids.forEach((id) => next.add(id));
      return next;
    });
  }, []);

  const selectAll = useCallback((ids: string[]) => {
    setSelectedIdSet(new Set(ids));
  }, []);

  const clear = useCallback(() => setSelectedIdSet(new Set()), []);

  const coverage = useMemo(() => computeCoverage(selectedTcs, allNodes), [selectedTcs, allNodes]);

  const savePack = useCallback((): TestPack => {
    const now = new Date().toISOString();
    const pack: TestPack = {
      id: `pack_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      name: packName,
      tcIds: selectedTcIds,
      suiteType,
      framework,
      createdAt: now,
      updatedAt: now,
    };
    const next = [pack, ...savedPacks];
    setSavedPacks(next);
    savePacks(projectId, next);
    return pack;
  }, [packName, selectedTcIds, suiteType, framework, savedPacks, projectId]);

  const loadPack = useCallback((id: string) => {
    const p = savedPacks.find((x) => x.id === id);
    if (!p) return;
    setPackName(p.name);
    setSuiteType(p.suiteType);
    setFramework(p.framework);
    setSelectedIdSet(new Set(p.tcIds));
  }, [savedPacks]);

  const deletePack = useCallback((id: string) => {
    const next = savedPacks.filter((p) => p.id !== id);
    setSavedPacks(next);
    savePacks(projectId, next);
  }, [savedPacks, projectId]);

  return {
    packName, setPackName,
    suiteType, setSuiteType,
    framework, setFramework,
    selectedTcIds, selectedTcs,
    isSelected, toggle, toggleMany, addTcIds, selectAll, clear,
    coverage,
    savedPacks, savePack, loadPack, deletePack,
  };
}
