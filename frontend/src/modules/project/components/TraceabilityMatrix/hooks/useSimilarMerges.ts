"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { SimilarTestGroup } from "../types";

export type SimilarDecision = "merge" | "keep";

export interface SimilarMergeRecord {
  /** Survivor TC id (canonical, kept). */
  canonicalId: string;
  /** Sibling TC ids that were merged into the canonical (or kept separate). */
  siblingIds: string[];
  /** Decision taken. */
  decision: SimilarDecision;
  /** ISO timestamp. */
  decidedAt: string;
}

export interface UseSimilarMergesResult {
  /** All persisted decisions, keyed by canonicalId. */
  records: Record<string, SimilarMergeRecord>;
  /** TC ids that were merged away (hidden from coverage/pack). */
  hiddenTcIds: Set<string>;
  /** Resolve canonical id for any TC id (returns the same id if not merged). */
  resolveCanonical: (tcId: string) => string;
  /** Whether a given group has a recorded decision. */
  isHandled: (group: SimilarTestGroup) => SimilarDecision | null;
  /** Apply a decision for a group. */
  decide: (group: SimilarTestGroup, decision: SimilarDecision) => void;
  /** Undo the recorded decision for a group. */
  undo: (group: SimilarTestGroup) => void;
  /** Clear every recorded decision. */
  clearAll: () => void;
}

const STORAGE_KEY = (projectId: string) => `zenseai_similar_merges_${projectId}`;

function loadRecords(projectId: string): Record<string, SimilarMergeRecord> {
  if (typeof window === "undefined") return {};
  try {
    const raw = localStorage.getItem(STORAGE_KEY(projectId));
    return raw ? (JSON.parse(raw) as Record<string, SimilarMergeRecord>) : {};
  } catch {
    return {};
  }
}

function persistRecords(projectId: string, records: Record<string, SimilarMergeRecord>): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEY(projectId), JSON.stringify(records));
  } catch (err) {
    console.error("Failed to persist similar-merge records", err);
  }
}

/** Pick the canonical (survivor) TC id from a similarity group. First id wins. */
export function groupCanonicalId(group: SimilarTestGroup): string {
  return group.testCaseIds[0];
}

export function useSimilarMerges(projectId: string): UseSimilarMergesResult {
  const [records, setRecords] = useState<Record<string, SimilarMergeRecord>>({});

  useEffect(() => {
    setRecords(loadRecords(projectId));
  }, [projectId]);

  const save = useCallback(
    (next: Record<string, SimilarMergeRecord>) => {
      setRecords(next);
      persistRecords(projectId, next);
    },
    [projectId],
  );

  const hiddenTcIds = useMemo(() => {
    const hidden = new Set<string>();
    Object.values(records).forEach((rec) => {
      if (rec.decision === "merge") {
        rec.siblingIds.forEach((id) => hidden.add(id));
      }
    });
    return hidden;
  }, [records]);

  const canonicalMap = useMemo(() => {
    const map = new Map<string, string>();
    Object.values(records).forEach((rec) => {
      if (rec.decision === "merge") {
        rec.siblingIds.forEach((id) => map.set(id, rec.canonicalId));
      }
    });
    return map;
  }, [records]);

  const resolveCanonical = useCallback(
    (tcId: string) => canonicalMap.get(tcId) ?? tcId,
    [canonicalMap],
  );

  const isHandled = useCallback(
    (group: SimilarTestGroup): SimilarDecision | null => {
      const canonical = groupCanonicalId(group);
      const rec = records[canonical];
      if (!rec) return null;
      // Same canonical and same sibling set → handled.
      const siblings = group.testCaseIds.slice(1);
      const recSet = new Set(rec.siblingIds);
      if (siblings.length === recSet.size && siblings.every((id) => recSet.has(id))) {
        return rec.decision;
      }
      return null;
    },
    [records],
  );

  const decide = useCallback(
    (group: SimilarTestGroup, decision: SimilarDecision) => {
      const canonical = groupCanonicalId(group);
      const next: Record<string, SimilarMergeRecord> = {
        ...records,
        [canonical]: {
          canonicalId: canonical,
          siblingIds: group.testCaseIds.slice(1),
          decision,
          decidedAt: new Date().toISOString(),
        },
      };
      save(next);
    },
    [records, save],
  );

  const undo = useCallback(
    (group: SimilarTestGroup) => {
      const canonical = groupCanonicalId(group);
      if (!records[canonical]) return;
      const next = { ...records };
      delete next[canonical];
      save(next);
    },
    [records, save],
  );

  const clearAll = useCallback(() => {
    save({});
  }, [save]);

  return { records, hiddenTcIds, resolveCanonical, isHandled, decide, undo, clearAll };
}
