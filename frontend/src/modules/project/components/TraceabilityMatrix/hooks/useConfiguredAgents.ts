import { useMemo } from "react";
import type { PipelineData } from "@/modules/project/services/pipeline-data.service";

/**
 * Configured quality agents derived from merged pipeline data.
 * "Configured" = the agent has produced at least one output for this project.
 */
export interface ConfiguredAgents {
  deepspeci: boolean;
  casegeni: boolean;
  autoPlaypilot: boolean;
  defectIntelligence: boolean;
  predictiveIntelligence: boolean;
  testOptimization: boolean;
  knowledgeGraph: boolean;
  secureXi: boolean;
  accessibility: boolean;
  perfXi: boolean;
  gameXi: boolean;
  ria: boolean;
}

export function emptyConfiguredAgents(): ConfiguredAgents {
  return {
    deepspeci: false,
    casegeni: false,
    autoPlaypilot: false,
    defectIntelligence: false,
    predictiveIntelligence: false,
    testOptimization: false,
    knowledgeGraph: false,
    secureXi: false,
    accessibility: false,
    perfXi: false,
    gameXi: false,
    ria: false,
  };
}

const AGENT_KEY_MAP: Record<string, keyof ConfiguredAgents> = {
  deepspeci: "deepspeci",
  casegeni: "casegeni",
  "auto-playpilot": "autoPlaypilot",
  "defect-intelligence": "defectIntelligence",
  "predictive-intelligence": "predictiveIntelligence",
  "test-optimization": "testOptimization",
  "knowledge-graph": "knowledgeGraph",
  "secure-xi": "secureXi",
  accessibility: "accessibility",
  "perf-xi": "perfXi",
  "game-xi": "gameXi",
  ria: "ria",
};

/**
 * Detect which agents are configured (have output) from merged pipeline data.
 */
export function detectConfiguredAgents(pipelineData: PipelineData | undefined): ConfiguredAgents {
  const result = emptyConfiguredAgents();
  if (!pipelineData) return result;

  Object.keys(pipelineData.outputs).forEach((agentId) => {
    const base = agentId.split(":")[0];
    const key = AGENT_KEY_MAP[base];
    if (key) result[key] = true;
  });

  return result;
}

export function useConfiguredAgents(pipelineData: PipelineData | undefined): ConfiguredAgents {
  return useMemo(() => detectConfiguredAgents(pipelineData), [pipelineData]);
}
