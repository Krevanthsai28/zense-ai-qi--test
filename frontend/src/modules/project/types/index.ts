export interface Project {
  id: string;
  name: string;
  description?: string;
  status: "active" | "archived" | "draft";
  createdAt: string;
  updatedAt: string;
  pipelineCount: number;
  lastExecution?: string;
  owner?: string;
  pipelines?: Pipeline[];
  humanInLoop?: boolean;
  /** Sector this project belongs to */
  sectorId?: string;
}

export interface ProjectsFilter {
  search?: string;
  status?: Project["status"] | "all";
}

export interface PipelineAgent {
  id: string;
  agentId: string;
  name: string;
  description: string;
  order: number;
  configured: boolean;
  config?: Record<string, unknown>;
}

export interface Pipeline {
  id: string;
  name: string;
  description?: string;
  agents: PipelineAgent[];
  status: "draft" | "active" | "archived";
  createdAt: string;
  updatedAt: string;
  humanInLoop?: boolean;
}

export interface AvailableAgent {
  id: string;
  name: string;
  description: string;
  route: string;
  category: "generation" | "analysis" | "execution" | "optimization";
}

export interface ProjectActivity {
  id: string;
  type:
    | "project_created"
    | "project_updated"
    | "pipeline_created"
    | "pipeline_updated"
    | "pipeline_run_started"
    | "pipeline_run_completed"
    | "agent_executed"
    | "agent_validated";
  pipelineId?: string;
  pipelineName?: string;
  agentId?: string;
  agentName?: string;
  description: string;
  timestamp: string;
}
