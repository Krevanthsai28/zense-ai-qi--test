"use client";

import { useState, useEffect } from "react";
import { getProjectAsync } from "@/modules/project/services/project.service";

interface PipelineContextLike {
  projectId: string;
  pipelineId?: string;
}

interface TemplateLockResult {
  /** Whether the KB connector is locked by template */
  kbLockedByTemplate: boolean;
  /** IDs that are locked and cannot be deselected */
  kbLockedIds: string[];
  /** IDs that should be pre-selected (locked connector) */
  kbPreSelectedIds: string[];
  /** The required connector display name, when the template specifies one. */
  requiredKBConnectorName: string | null;
  /** Resolved connector IDs (bare, no "connector::" prefix) for the required connector. */
  resolvedConnectorIds: string[];
}

/**
 * Hook that resolves a template-required KB connector by name.
 * Reads the pipeline agent config, and if `requiredKBConnector` is set,
 * fetches the connector list and resolves the matching connector ID.
 */
export function useTemplateKBLock(
  agentId: string,
  pipelineContext: PipelineContextLike | null | undefined,
): TemplateLockResult {
  const [kbLockedByTemplate, setKbLockedByTemplate] = useState(false);
  const [kbLockedIds, setKbLockedIds] = useState<string[]>([]);
  const [kbPreSelectedIds, setKbPreSelectedIds] = useState<string[]>([]);
  const [requiredKBConnectorName, setRequiredKBConnectorName] = useState<string | null>(null);
  const [resolvedConnectorIds, setResolvedConnectorIds] = useState<string[]>([]);

  useEffect(() => {
    if (!pipelineContext?.projectId) return;

    const resolve = async () => {
      const project = await getProjectAsync(pipelineContext.projectId);
      if (!project) return;

      const pipeline = pipelineContext.pipelineId
        ? project.pipelines?.find(p => p.id === pipelineContext.pipelineId) ?? project.pipelines?.[0]
        : project.pipelines?.[0];
      const agentEntry = pipeline?.agents?.find(a => a.agentId === agentId);
      const agentConfig = agentEntry?.config as Record<string, unknown> | undefined;

      if (agentConfig?.kb_enabled && agentConfig.requiredKBConnector) {
        const requiredConnectorName = agentConfig.requiredKBConnector as string;
        setRequiredKBConnectorName(requiredConnectorName);

        const API_BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:3001/api";
        const token = typeof window !== "undefined" ? window.localStorage.getItem("zenseai_api_token") : null;
        const headers: Record<string, string> = {};
        if (token) headers.Authorization = `Bearer ${token}`;
        if (!headers.Authorization && process.env.NEXT_PUBLIC_API_TOKEN) {
          headers.Authorization = `Bearer ${process.env.NEXT_PUBLIC_API_TOKEN}`;
        }

        try {
          const r = await fetch(`${API_BASE_URL}/kb/proxy/connectors/global`, { headers });
          const connectors: Array<{ id: string; name: string; enabled: boolean }> = r.ok ? await r.json() : [];
          const match = connectors.find(
            c => c.name.toLowerCase().includes(requiredConnectorName.toLowerCase()) && c.enabled
          );
          if (match) {
            const connId = `connector::${match.id}`;
            setKbPreSelectedIds([connId]);
            setKbLockedIds([connId]);
            setResolvedConnectorIds([match.id]);
            setKbLockedByTemplate(true);
          } else {
            setKbLockedByTemplate(true);
          }
        } catch {
          setKbLockedByTemplate(true);
        }
      }
    };

    resolve();
  }, [pipelineContext?.projectId, pipelineContext?.pipelineId, agentId]);

  return { kbLockedByTemplate, kbLockedIds, kbPreSelectedIds, requiredKBConnectorName, resolvedConnectorIds };
}
