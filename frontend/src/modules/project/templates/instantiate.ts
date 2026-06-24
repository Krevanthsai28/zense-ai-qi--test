/**
 * Template instantiation — turns a PipelineTemplate into a real Project + Pipeline.
 */

import type { PipelineTemplate } from "./catalog";
import { createProjectAsync, createPipelineAsync } from "../services/project.service";
import { logActivity } from "../services/activity.service";
import { saveAgentOutput } from "../services/pipeline-data.service";
import { resolveAgentConfig } from "../data/default-agent-configs";
import type { SectorId } from "@/modules/sector/types";

/**
 * Map an agent code to its normalised "capability key" for flow matching.
 * Variants of the same agent (e.g. auto-playpilot:* sub-modes) collapse to a
 * single key so the resulting flow descriptor doesn't repeat itself.
 */
function capabilityKey(agentId: string): string {
  const base = agentId.split(":")[0];
  if (base === "auto-playpilot") return "automation";
  return base;
}

/**
 * Curated descriptors for common agent compositions. Evaluated in order — the
 * first rule whose required capabilities are ALL present (and forbidden
 * capabilities all absent) wins. Keep the longest / most specific flows first.
 */
const FLOW_DESCRIPTORS: Array<{
  requires: string[];
  forbids?: string[];
  label: string;
}> = [
  // ── Full automation chains (no independent agents like Secure-Xi / Perf-Xi
  //    in the chain — those run independently and live in their own templates)
  {
    requires: ["deepspeci", "casegeni", "datageni", "automation", "defect-intelligence"],
    label: "Full-Lifecycle QA Automation",
  },
  {
    requires: ["deepspeci", "casegeni", "datageni", "automation"],
    label: "Data-Driven Test Automation",
  },
  {
    requires: ["deepspeci", "casegeni", "automation", "defect-intelligence"],
    label: "End-to-End Automation with Defect Triage",
  },
  {
    requires: ["deepspeci", "casegeni", "automation"],
    label: "Requirements-to-Automation Flow",
  },
  {
    requires: ["casegeni", "datageni", "automation"],
    label: "Data-Driven Test Generation",
  },
  {
    requires: ["casegeni", "automation"],
    label: "Test Case Automation",
  },
  // ── Security / performance chains (no Auto-PlayPilot — those agents
  //    scan the live app directly and don't consume automation output)
  {
    requires: ["deepspeci", "casegeni", "secure-xi"],
    forbids: ["automation"],
    label: "Security-Hardened Test Coverage",
  },
  {
    requires: ["deepspeci", "casegeni", "perf-xi"],
    forbids: ["automation"],
    label: "Performance-Aware Test Coverage",
  },
  {
    requires: ["deepspeci", "casegeni"],
    forbids: ["automation", "secure-xi", "perf-xi"],
    label: "Requirements to Test Cases",
  },
  // ── Payments Rail QE flows ───────────────────────────────────────
  {
    requires: ["deepspeci", "payments-rail", "casegeni"],
    forbids: ["automation"],
    label: "Payment Rail Scenarios to Test Cases",
  },
  {
    requires: ["deepspeci", "payments-rail"],
    forbids: ["casegeni", "automation"],
    label: "Payment Rail Scenario Coverage",
  },
  {
    requires: ["payments-rail"],
    forbids: ["deepspeci", "casegeni"],
    label: "Payment Rail Scenarios (Standalone)",
  },
  // ── Specialised single-purpose flows ─────────────────────────────
  { requires: ["secure-xi"], label: "Security Assessment" },
  { requires: ["accessibility"], label: "Accessibility Audit" },
  { requires: ["perf-xi"], label: "Performance Benchmark" },
  { requires: ["game-xi"], label: "Game Quality Audit" },
  { requires: ["ria"], label: "Requirement Intelligence Analysis" },
  { requires: ["defect-intelligence"], label: "Defect Intelligence Triage" },
  { requires: ["predictive-intelligence"], label: "Predictive QA Insights" },
];

/**
 * Build a meaningful pipeline name from a template's agent composition.
 * Matches the agent set against curated flow descriptors and produces a name
 * like `Loan Origination QA — Requirements-to-Automation Flow`. Falls back to
 * just the template name when no curated descriptor matches.
 */
export function buildPipelineNameFromTemplate(template: PipelineTemplate): string {
  if (!template.agents.length) return template.name;

  const capabilities = new Set(template.agents.map((a) => capabilityKey(a.agentId)));

  const descriptor = FLOW_DESCRIPTORS.find((rule) => {
    if (!rule.requires.every((cap) => capabilities.has(cap))) return false;
    if (rule.forbids && rule.forbids.some((cap) => capabilities.has(cap))) return false;
    return true;
  });

  if (!descriptor) return template.name;
  // Avoid duplicating the descriptor if the template name already includes it.
  if (template.name.toLowerCase().includes(descriptor.label.toLowerCase())) {
    return template.name;
  }
  return `${template.name} — ${descriptor.label}`;
}

export interface InstantiateTemplateInput {
  template: PipelineTemplate;
  projectName: string;
  projectDescription?: string;
  sectorId?: SectorId | null;
  /** When true, seed the template's sample requirements as DeepSpeci input. */
  seedSampleRequirements?: boolean;
  /**
   * Extra per-agent config to merge on top of template defaults.
   * Key is the agentId (e.g. "deepspeci"). Used by Demo Pack creation to
   * inject KB preselection, seed text, and Jira target settings.
   */
  perAgentConfig?: Record<string, Record<string, unknown>>;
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
  const { template, projectName, projectDescription, sectorId, seedSampleRequirements, perAgentConfig } = input;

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
    name: buildPipelineNameFromTemplate(template),
    description: template.tagline,
    agents: template.agents.map((tplAgent, idx) => {
      const { config, configured } = resolveAgentConfig(tplAgent.agentId, tplAgent.config);
      const extra = perAgentConfig?.[tplAgent.agentId] ?? {};
      return {
        agentId: tplAgent.agentId,
        order: idx,
        configured: configured || Object.keys(extra).length > 0,
        config: { ...config, ...extra },
      };
    }),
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

/**
 * Create just a pipeline (no new project) from a template inside an existing
 * project. Used by the "Use Template" button on the project overview page.
 */
export async function instantiatePipelineFromTemplate(
  projectId: string,
  template: PipelineTemplate,
  options: { seedSampleRequirements?: boolean } = {},
): Promise<{ pipelineId: string }> {
  const pipeline = await createPipelineAsync(projectId, {
    name: buildPipelineNameFromTemplate(template),
    description: template.tagline,
    agents: template.agents.map((tplAgent, idx) => {
      const { config, configured } = resolveAgentConfig(tplAgent.agentId, tplAgent.config);
      return {
        agentId: tplAgent.agentId,
        order: idx,
        configured,
        config,
      };
    }),
  });

  if (options.seedSampleRequirements && template.sampleRequirements) {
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
        // Non-fatal
      }
    }
  }

  logActivity(projectId, {
    type: "pipeline_created",
    pipelineId: pipeline.id,
    pipelineName: pipeline.name,
    description: `Pipeline "${pipeline.name}" created from template "${template.name}"`,
  });

  return { pipelineId: pipeline.id };
}
