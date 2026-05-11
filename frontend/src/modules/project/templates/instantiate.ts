/**
 * Template instantiation — turns a PipelineTemplate into a real Project + Pipeline.
 */

import type { PipelineTemplate } from "./catalog";
import { createProjectAsync, createPipelineAsync } from "../services/project.service";
import { logActivity } from "../services/activity.service";
import { saveAgentOutput } from "../services/pipeline-data.service";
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
 * - Creates the Project (backend)
 * - Creates the Pipeline with the template's agent ordering + per-agent config (backend)
 * - Optionally seeds DeepSpeci with the sample requirements text
 */
export async function instantiateTemplate(
  input: InstantiateTemplateInput,
): Promise<InstantiateTemplateResult> {
  const { template, projectName, projectDescription, sectorId, seedSampleRequirements } = input;

  if (!sectorId) {
    throw new Error("A sector is required to create a project from a template");
  }

  // 1. Create the project (backend persists & returns the canonical record)
  const project = await createProjectAsync({
    name: projectName.trim(),
    description: (projectDescription ?? template.description).trim(),
    status: "draft",
    humanInLoop: true,
    sectorId,
  });

  // 2. Create the pipeline with the template's agent ordering + per-agent config.
  //    The backend hydrates each row's name/description from the agent registry.
  const pipeline = await createPipelineAsync(project.id, {
    name: `${template.name} — Pipeline`,
    description: template.tagline,
    agents: template.agents.map((tplAgent, idx) => ({
      agentId: tplAgent.agentId,
      order: idx,
      configured: Boolean(tplAgent.config),
      config: tplAgent.config,
    })),
  });

  // 3. Seed DeepSpeci with sample requirements if requested
  if (seedSampleRequirements && template.sampleRequirements) {
    const hasDeepSpeci = template.agents.some((a) => a.agentId === "deepspeci");
    if (hasDeepSpeci) {
      try {
        saveAgentOutput(
          project.id,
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
  logActivity(project.id, {
    type: "project_created",
    description: `Project "${projectName}" created from template "${template.name}"`,
  });

  return { projectId: project.id, pipelineId: pipeline.id };
}
