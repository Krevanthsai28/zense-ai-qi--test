export type DepthLevel = "lite" | "standard" | "full";

export interface AgentFileMap {
  /** Agent ID */
  id: string;
  name: string;
  /** Files available for this agent, grouped by category */
  configFiles: string[];
  typeFiles: string[];
  serviceFiles: string[];
  ruleFiles: string[];
  promptFiles: string[];
  backendEntry: string | null;
}

export interface BlueprintRequest {
  agents: string[];
  sectors: string[];
  depth: DepthLevel;
  /** Export mode: 'prompt' generates LLM-ready prompts, 'code' exports actual source code */
  exportMode: 'prompt' | 'code';
  includeUI: boolean;
  includeBackend: boolean;
  includeInfra: boolean;
  includeDataModels: boolean;
  /** Optional: polish raw code dump into a narrative prompt via LLM */
  polishWithLLM: boolean;
  /** LLM API key (passed from frontend localStorage, not stored server-side) */
  llmApiKey?: string;
  /** LLM provider ID */
  llmProvider?: string;
  /** Specific model to use */
  llmModel?: string;
  /** Azure Foundry endpoint */
  llmEndpoint?: string;
}

export interface BlueprintResponse {
  /** Package of separate prompt files */
  files: BlueprintFile[];
  totalTokens: number;
}

export interface SourceFile {
  /** Relative path e.g. "agents/deepspeci/backend/main.py" */
  path: string;
  content: string;
}

export interface BlueprintFile {
  /** e.g. "01-architecture", "02-ui-design-system", "03-agent-deepspeci" */
  id: string;
  /** Human-readable title */
  title: string;
  /** The markdown prompt content */
  content: string;
  tokenEstimate: number;
  /** Number of source files included */
  fileCount: number;
  /** Raw source files for code export mode (used for ZIP download) */
  sourceFiles?: SourceFile[];
}

export const DEFAULT_BLUEPRINT_REQUEST: BlueprintRequest = {
  agents: [],
  sectors: ["bfsi", "mcs", "hls", "tmt"],
  depth: "standard",
  exportMode: "prompt",
  includeUI: true,
  includeBackend: true,
  includeInfra: true,
  includeDataModels: true,
  polishWithLLM: false,
};
