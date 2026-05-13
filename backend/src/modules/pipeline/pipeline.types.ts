import type { PipelineStatus } from "../../generated/prisma/client.js";
import type { PipelineDTO, PipelineAgentDTO } from "../project/project.types.js";

export type { PipelineDTO, PipelineAgentDTO };

export interface PipelineAgentInput {
  agentCode: string;
  position: number;
  configured?: boolean | undefined;
  config?: Record<string, unknown> | undefined;
}

export interface CreatePipelineInput {
  name: string;
  description?: string | undefined;
  status?: PipelineStatus | undefined;
  humanInLoop?: boolean | undefined;
  agents?: PipelineAgentInput[] | undefined;
}

export interface UpdatePipelineInput {
  name?: string | undefined;
  description?: string | null | undefined;
  status?: PipelineStatus | undefined;
  humanInLoop?: boolean | undefined;
  /** When provided, fully replaces the pipeline's agent list. */
  agents?: PipelineAgentInput[] | undefined;
}
