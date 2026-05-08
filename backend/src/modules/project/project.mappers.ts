import type {
  Project,
  Pipeline,
  PipelineAgent,
  Agent,
  Sector,
} from "../../generated/prisma/client.js";
import type {
  ProjectDetailDTO,
  ProjectSummaryDTO,
  PipelineDTO,
  PipelineAgentDTO,
} from "./project.types.js";

type ProjectWithSummary = Project & {
  sector: Sector;
  _count?: { pipelines: number };
};

export function toProjectSummary(row: ProjectWithSummary): ProjectSummaryDTO {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    status: row.status,
    humanInLoop: row.humanInLoop,
    sectorId: row.sectorId,
    sectorCode: row.sector.code,
    sectorName: row.sector.name,
    ownerId: row.ownerId,
    pipelineCount: row._count?.pipelines ?? 0,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toPipelineAgent(row: PipelineAgent & { agent: Agent }): PipelineAgentDTO {
  return {
    id: row.id,
    agentId: row.agentId,
    agentCode: row.agentCode ?? row.agent.code, // prefer stored sub-path code
    agentName: row.agent.name,
    position: row.position,
    configured: row.configured,
    config: (row.config as Record<string, unknown> | null) ?? null,
  };
}

export function toPipeline(
  row: Pipeline & { agents: (PipelineAgent & { agent: Agent })[] },
): PipelineDTO {
  return {
    id: row.id,
    projectId: row.projectId,
    name: row.name,
    description: row.description,
    status: row.status,
    humanInLoop: row.humanInLoop,
    agents: row.agents.map(toPipelineAgent),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function toProjectDetail(
  row: Project & {
    sector: Sector;
    pipelines: (Pipeline & { agents: (PipelineAgent & { agent: Agent })[] })[];
  },
): ProjectDetailDTO {
  return {
    ...toProjectSummary({ ...row, _count: { pipelines: row.pipelines.length } }),
    pipelines: row.pipelines.map(toPipeline),
  };
}
