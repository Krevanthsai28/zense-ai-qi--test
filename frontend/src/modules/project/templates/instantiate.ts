/**
 * Template instantiation — turns a PipelineTemplate into a real Project + Pipeline.
 */

import type { PipelineTemplate } from "./catalog";
import type { Project, PipelineAgent } from "../types";
import { saveProject, createPipeline } from "../services/project.service";
import { logActivity } from "../services/activity.service";
import { saveAgentOutput } from "../services/pipeline-data.service";
import { agents as AGENT_REGISTRY } from "@/modules/agent/types";
import type { SectorId } from "@/modules/sector/types";

export interface InstantiateTemplateInput {
  template: PipelineTemplate;
  projectName: string;
  projectDescription?: string;
  sectorId?: SectorId | null;
  /** When true, seed the template's sample requirements as DeepSpeci input. */
  seedSampleRequirements?: boolean;
}

export interface InstantiateTemplateResult {
  projectId: string;
  pipelineId: string;
}

/**
 * Materialise a template into a draft Project with a single Pipeline.
 * - Creates the Project
 * - Creates the Pipeline with the template's agent ordering + per-agent config
 * - Optionally seeds DeepSpeci with the sample requirements text
 */
export function instantiateTemplate(
  input: InstantiateTemplateInput,
): InstantiateTemplateResult {
  const { template, projectName, projectDescription, sectorId, seedSampleRequirements } = input;

  // 1. Create the project
  const projectId = `proj-${Date.now()}`;
  const now = new Date().toISOString();
  const project: Project = {
    id: projectId,
    name: projectName.trim(),
    description: (projectDescription ?? template.description).trim(),
    status: "draft",
    createdAt: now,
    updatedAt: now,
    pipelineCount: 1,
    pipelines: [],
    humanInLoop: true,
    sectorId: sectorId ?? undefined,
  };
  saveProject(project);

  // 2. Build the pipeline agents using the registry for canonical name/description
  const pipelineAgents: PipelineAgent[] = template.agents.map((tplAgent, idx) => {
    const meta = AGENT_REGISTRY.find((a) => a.id === tplAgent.agentId);
    return {
      id: `${tplAgent.agentId}-${Date.now()}-${idx}`,
      agentId: tplAgent.agentId,
      name: meta?.name ?? tplAgent.agentId,
      description: meta?.description ?? "",
      order: idx,
      configured: Boolean(tplAgent.config),
      config: tplAgent.config,
    };
  });

  const pipeline = createPipeline(projectId, {
    name: `${template.name} — Pipeline`,
    description: template.tagline,
    agents: pipelineAgents,
  });

  if (!pipeline) {
    throw new Error("Failed to create pipeline from template");
  }

  // 3. Seed DeepSpeci with sample requirements if requested
  if (seedSampleRequirements && template.sampleRequirements) {
    const hasDeepSpeci = template.agents.some((a) => a.agentId === "deepspeci");
    if (hasDeepSpeci) {
      try {
        saveAgentOutput(
          projectId,
          "deepspeci",
          { text: template.sampleRequirements, source: "template-sample" },
          false,
        );
      } catch {
        // Non-fatal — user can still paste their own requirements.
      }
    }
  }

  // 4. Log activity
  logActivity(projectId, {
    type: "project_created",
    description: `Project "${projectName}" created from template "${template.name}"`,
  });

  return { projectId, pipelineId: pipeline.id };
}
