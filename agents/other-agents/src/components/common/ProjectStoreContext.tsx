"use client";

import React, { createContext, useContext, useEffect, useMemo, useState, ReactNode } from "react";

export type ProjectArtifactType = "Requirement";

export interface RequirementArtifactVersion {
  version: string;
  importedAt: string;
  updatedDate: string;
  title: string;
  description: string;
  status?: string;
}

export interface RequirementArtifact {
  artifactId: string;
  artifactType: ProjectArtifactType;
  title: string;
  description: string;
  source: string; // e.g. "Jira"
  sourceId?: string; // e.g. Jira issue key
  version: string;
  createdDate: string;
  updatedDate: string;
  importedAt?: string;
  status?: string;

  versionHistory?: RequirementArtifactVersion[];
}

export interface ProjectStoreState {
  requirements: RequirementArtifact[];
}

export interface ProjectStoreContextValue {
  projectStore: ProjectStoreState;
  ingestRequirements: (requirements: RequirementArtifact[]) => void;
  clearRequirements: () => void;
}

function nextVersion(current: string | undefined): string {
  if (!current) return 'v1.0';
  const match = /^v(\d+)\.(\d+)$/.exec(current.trim());
  if (!match) return 'v1.0';
  const major = Number(match[1]);
  const minor = Number(match[2]);
  if (!Number.isFinite(major) || !Number.isFinite(minor)) return 'v1.0';
  return `v${major}.${minor + 1}`;
}

const defaultState: ProjectStoreState = {
  requirements: [],
};

const STORAGE_KEY = "zensaiq.projectStore.v1";

const ProjectStoreContext = createContext<ProjectStoreContextValue | undefined>(undefined);

export function ProjectStoreProvider({ children }: { children: ReactNode }) {
  const [projectStore, setProjectStore] = useState<ProjectStoreState>(() => {
    if (typeof window === "undefined") return defaultState;
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return defaultState;
      const parsed = JSON.parse(raw) as ProjectStoreState;
      return {
        ...defaultState,
        ...parsed,
        requirements: Array.isArray(parsed.requirements) ? parsed.requirements : [],
      };
    } catch {
      return defaultState;
    }
  });

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(projectStore));
    } catch {
      // ignore
    }
  }, [projectStore]);

  const ingestRequirements = (requirements: RequirementArtifact[]) => {
    setProjectStore((prev) => {
      // Dedupe key: prefer sourceId when present (e.g. Jira key), else artifactId
      const keyOf = (r: RequirementArtifact) => r.sourceId || r.artifactId;

      const byKey = new Map(prev.requirements.map((r) => [keyOf(r), r] as const));

      for (const incoming of requirements) {
        const key = keyOf(incoming);
        const existing = byKey.get(key);

        if (!existing) {
          byKey.set(key, incoming);
          continue;
        }

        // Update existing artifact (no duplicates) + preserve version history
        const importedAt = incoming.importedAt || new Date().toISOString();
        const history: RequirementArtifactVersion[] = Array.isArray(existing.versionHistory)
          ? [...existing.versionHistory]
          : [];

        history.push({
          version: existing.version || 'v1.0',
          importedAt: importedAt,
          updatedDate: existing.updatedDate,
          title: existing.title,
          description: existing.description,
          status: existing.status,
        });

        const updated: RequirementArtifact = {
          ...existing,
          ...incoming,
          artifactId: existing.artifactId,
          sourceId: existing.sourceId || incoming.sourceId || existing.artifactId,
          version: nextVersion(existing.version),
          importedAt,
          versionHistory: history,
        };

        byKey.set(key, updated);
      }

      const merged = Array.from(byKey.values()).sort((a, b) => {
        const t1 = new Date(a.updatedDate || a.importedAt || 0).getTime();
        const t2 = new Date(b.updatedDate || b.importedAt || 0).getTime();
        return t2 - t1;
      });

      return {
        ...prev,
        requirements: merged,
      };
    });
  };

  const clearRequirements = () => {
    setProjectStore((prev) => ({ ...prev, requirements: [] }));
  };

  const value = useMemo<ProjectStoreContextValue>(
    () => ({
      projectStore,
      ingestRequirements,
      clearRequirements,
    }),
    [projectStore]
  );

  return <ProjectStoreContext.Provider value={value}>{children}</ProjectStoreContext.Provider>;
}

export function useProjectStore(): ProjectStoreContextValue {
  const ctx = useContext(ProjectStoreContext);
  if (!ctx) {
    throw new Error("useProjectStore must be used within a ProjectStoreProvider");
  }
  return ctx;
}
