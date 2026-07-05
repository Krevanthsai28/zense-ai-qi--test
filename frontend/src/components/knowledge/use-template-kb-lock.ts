"use client";

import { useState, useEffect } from "react";
import { getProjectAsync } from "@/modules/project/services/project.service";
import { apiClient } from "@/lib/apiClient";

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

        try {
          const connectors = await apiClient.request<Array<{ id: string; name: string; enabled: boolean }>>(
            "/kb/proxy/connectors/global",
          );
          const match = connectors.find(
            c => c.name.toLowerCase().includes(requiredConnectorName.toLowerCase()) && c.enabled
          );
          if (match) {
            const connId = `connector::${match.id}`;
            // Lock both the Global KB project (parent) and the specific connector
            // so the KB list shows Global selected with Guidewire ticked beneath it.
            setKbPreSelectedIds(["global", connId]);
            setKbLockedIds(["global", connId]);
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
