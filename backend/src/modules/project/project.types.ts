import type {
  ProjectStatus,
  PipelineStatus,
} from "../../generated/prisma/client.js";

// ─── Project DTOs ─────────────────────────────────────────

export interface ProjectSummaryDTO {
  id: string;
  name: string;
  description: string | null;
  status: ProjectStatus;
  humanInLoop: boolean;
  sectorId: string;
  sectorCode: string;
  sectorName: string;
  ownerId: string | null;
  pipelineCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface PipelineAgentDTO {
  id: string;
  agentId: string;     // backend UUID
  agentCode: string;   // kebab-case slug — primary identifier in frontend
  agentName: string;
  position: number;
  configured: boolean;
  config: Record<string, unknown> | null;
}

export interface PipelineDTO {
  id: string;
  projectId: string;
  name: string;
  description: string | null;
  status: PipelineStatus;
  humanInLoop: boolean;
  agents: PipelineAgentDTO[];
  createdAt: string;
  updatedAt: string;
}

export interface ProjectDetailDTO extends ProjectSummaryDTO {
  pipelines: PipelineDTO[];
}

// ─── Input shapes ─────────────────────────────────────────

export interface ListProjectsParams {
  sectorId: string;
  page: number;
  pageSize: number;
}

export interface CreateProjectInput {
  sectorId: string;
  name: string;
  description?: string | undefined;
  status?: ProjectStatus | undefined;
  humanInLoop?: boolean | undefined;
  ownerId?: string | undefined;
}

export interface UpdateProjectInput {
  name?: string | undefined;
  description?: string | null | undefined;
  status?: ProjectStatus | undefined;
  humanInLoop?: boolean | undefined;
  ownerId?: string | null | undefined;
  // sectorId is intentionally NOT updatable — moving a project across sectors
  // would change visibility scope; require explicit re-creation if needed.
}
