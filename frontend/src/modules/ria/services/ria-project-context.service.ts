/**
 * RIA Project Context Service
 * Reads the active project's data from localStorage and builds
 * a compact context string for RIA to understand project state.
 */

import { getProject } from "@/modules/project/services/project.service";
import {
  getProjectPipelineData,
  type AgentOutput,
} from "@/modules/project/services/pipeline-data.service";

const AGENT_NAMES: Record<string, string> = {
  deepspeci: "DeepSpeci",
  casegeni: "CaseGeni",
  "auto-playpilot": "Auto-PlayPilot",
  "secure-xi": "Secure-Xi",
  "perf-xi": "Perf-Xi",
  "accessibility-intelligence": "Accessibility Intelligence",
  "defect-intelligence": "Defect Intelligence",
  "predictive-intelligence": "Predictive Intelligence",
  "test-optimization": "Test Optimization",
  "knowledge-graph": "Knowledge Graph",
  "game-xi": "Game-Xi",
};

/** Max characters for any single agent output summary */
const MAX_OUTPUT_CHARS = 1500;

/**
 * Build a compact project context string for the RIA system prompt.
 * Returns empty string if no project or no data.
 */
export function buildProjectContext(projectId: string): string {
  if (!projectId || typeof window === "undefined") return "";

  const project = getProject(projectId);
  if (!project) return "";

  const parts: string[] = [];

  // Project header
  parts.push(`## Active Project: "${project.name}"`);
  parts.push(`- Status: ${project.status}`);
  parts.push(`- Created: ${project.createdAt}`);
  if (project.description) parts.push(`- Description: ${project.description}`);
  if (project.sectorId) parts.push(`- Sector: ${project.sectorId.toUpperCase()}`);

  // Pipelines
  const pipelines = project.pipelines ?? [];
  if (pipelines.length > 0) {
    parts.push(`- Pipelines: ${pipelines.length}`);
    for (const pip of pipelines) {
      const agentList = pip.agents.map((a) => a.name).join(" → ");
      parts.push(`  • "${pip.name}" (${pip.status}): ${agentList}`);
    }
  }

  // Pipeline execution data — agent outputs
  const pipelineData = getProjectPipelineData(projectId);
  if (pipelineData) {
    // Current pipeline run
    if (pipelineData.currentPipelineRunId) {
      const currentRun = pipelineData.pipelineRuns?.find(
        (r) => r.pipelineRunId === pipelineData.currentPipelineRunId,
      );
      if (currentRun) {
        parts.push(`\n### Current Pipeline Run: ${currentRun.pipelineRunId}`);
        parts.push(`- Status: ${currentRun.status}`);
        parts.push(`- Started: ${currentRun.startedAt}`);
        if (currentRun.completedAt) parts.push(`- Completed: ${currentRun.completedAt}`);
      }
    }

    // Agent outputs
    const outputs = pipelineData.outputs;
    if (outputs && Object.keys(outputs).length > 0) {
      parts.push(`\n### Agent Results:`);
      for (const [agentId, output] of Object.entries(outputs)) {
        const agentName = AGENT_NAMES[agentId] || agentId;
        parts.push(`\n#### ${agentName} (ran: ${output.timestamp})`);
        parts.push(summarizeAgentOutput(agentId, output));
      }
    }

    // Run history summary
    const history = pipelineData.runHistory;
    if (history) {
      const totalRuns = Object.values(history).reduce((sum, h) => sum + h.runs.length, 0);
      if (totalRuns > 0) {
        parts.push(`\n### Run History: ${totalRuns} total agent executions across all runs`);
      }
    }
  }

  return parts.join("\n");
}

/**
 * Summarize an agent's output data into readable text.
 * Each agent stores different data shapes.
 */
function summarizeAgentOutput(agentId: string, output: AgentOutput): string {
  const data = output.data as Record<string, unknown>;
  if (!data) return "(no output data)";

  try {
    switch (agentId) {
      case "deepspeci":
        return summarizeDeepSpeci(data);
      case "casegeni":
        return summarizeCaseGeni(data);
      case "auto-playpilot":
        return summarizeAutoPlayPilot(data);
      case "secure-xi":
        return summarizeSecureXi(data);
      case "perf-xi":
        return summarizePerfXi(data);
      case "accessibility-intelligence":
        return summarizeAccessibility(data);
      default:
        return truncate(JSON.stringify(data, null, 2), MAX_OUTPUT_CHARS);
    }
  } catch {
    return truncate(JSON.stringify(data), MAX_OUTPUT_CHARS);
  }
}

function summarizeDeepSpeci(data: Record<string, unknown>): string {
  const parts: string[] = [];

  // Common DeepSpeci output fields
  if (data.summary) parts.push(`Summary: ${truncate(String(data.summary), 500)}`);
  if (data.requirements && Array.isArray(data.requirements)) {
    parts.push(`Requirements found: ${data.requirements.length}`);
    for (const req of (data.requirements as Array<Record<string, unknown>>).slice(0, 10)) {
      const title = req.title || req.name || req.id || "Untitled";
      const desc = req.description || req.content || "";
      parts.push(`  • ${title}: ${truncate(String(desc), 150)}`);
    }
    if (data.requirements.length > 10) parts.push(`  ... and ${data.requirements.length - 10} more`);
  }
  if (data.gaps && Array.isArray(data.gaps)) {
    parts.push(`Gaps identified: ${data.gaps.length}`);
    for (const gap of (data.gaps as string[]).slice(0, 5)) {
      parts.push(`  ⚠ ${truncate(String(gap), 120)}`);
    }
  }
  if (data.assumptions && Array.isArray(data.assumptions)) {
    parts.push(`Assumptions: ${data.assumptions.length}`);
  }
  if (data.risks && Array.isArray(data.risks)) {
    parts.push(`Risks: ${data.risks.length}`);
  }
  // Fallback: include full content if structured fields missing
  if (data.content && parts.length <= 1) {
    parts.push(truncate(String(data.content), MAX_OUTPUT_CHARS));
  }
  // Handle markdown/text result format
  if (data.result && typeof data.result === "string" && parts.length <= 1) {
    parts.push(truncate(data.result, MAX_OUTPUT_CHARS));
  }

  return parts.length > 0 ? parts.join("\n") : truncate(JSON.stringify(data), MAX_OUTPUT_CHARS);
}

function summarizeCaseGeni(data: Record<string, unknown>): string {
  const parts: string[] = [];
  if (data.session_id) parts.push(`Session: ${data.session_id}`);
  if (data.test_cases && Array.isArray(data.test_cases)) {
    parts.push(`Test cases generated: ${data.test_cases.length}`);
    for (const tc of (data.test_cases as Array<Record<string, unknown>>).slice(0, 8)) {
      const name = tc.title || tc.name || tc.id || "Untitled";
      const type = tc.type || tc.category || "";
      parts.push(`  • ${name}${type ? ` [${type}]` : ""}`);
    }
    if (data.test_cases.length > 8) parts.push(`  ... and ${data.test_cases.length - 8} more`);
  }
  if (data.result && typeof data.result === "string") {
    parts.push(truncate(data.result, MAX_OUTPUT_CHARS));
  }
  return parts.length > 0 ? parts.join("\n") : truncate(JSON.stringify(data), MAX_OUTPUT_CHARS);
}

function summarizeAutoPlayPilot(data: Record<string, unknown>): string {
  const parts: string[] = [];
  if (data.projectName) parts.push(`Project: ${data.projectName}`);
  if (data.status) parts.push(`Status: ${data.status}`);
  if (data.tests && Array.isArray(data.tests)) {
    const passed = (data.tests as Array<Record<string, unknown>>).filter((t) => t.status === "passed").length;
    const failed = (data.tests as Array<Record<string, unknown>>).filter((t) => t.status === "failed").length;
    parts.push(`Tests: ${data.tests.length} total, ${passed} passed, ${failed} failed`);
  }
  if (data.result && typeof data.result === "string") {
    parts.push(truncate(data.result, MAX_OUTPUT_CHARS));
  }
  return parts.length > 0 ? parts.join("\n") : truncate(JSON.stringify(data), MAX_OUTPUT_CHARS);
}

function summarizeSecureXi(data: Record<string, unknown>): string {
  const parts: string[] = [];
  if (data.vulnerabilities && Array.isArray(data.vulnerabilities)) {
    parts.push(`Vulnerabilities found: ${data.vulnerabilities.length}`);
    for (const v of (data.vulnerabilities as Array<Record<string, unknown>>).slice(0, 5)) {
      parts.push(`  • [${v.severity || "unknown"}] ${v.title || v.name || "Untitled"}`);
    }
  }
  if (data.summary) parts.push(truncate(String(data.summary), 500));
  if (data.result && typeof data.result === "string") {
    parts.push(truncate(data.result, MAX_OUTPUT_CHARS));
  }
  return parts.length > 0 ? parts.join("\n") : truncate(JSON.stringify(data), MAX_OUTPUT_CHARS);
}

function summarizePerfXi(data: Record<string, unknown>): string {
  const parts: string[] = [];
  if (data.summary) parts.push(truncate(String(data.summary), 500));
  if (data.metrics && typeof data.metrics === "object") {
    parts.push(`Metrics: ${truncate(JSON.stringify(data.metrics), 400)}`);
  }
  if (data.result && typeof data.result === "string") {
    parts.push(truncate(data.result, MAX_OUTPUT_CHARS));
  }
  return parts.length > 0 ? parts.join("\n") : truncate(JSON.stringify(data), MAX_OUTPUT_CHARS);
}

function summarizeAccessibility(data: Record<string, unknown>): string {
  const parts: string[] = [];
  if (data.violations && Array.isArray(data.violations)) {
    parts.push(`WCAG violations: ${data.violations.length}`);
    for (const v of (data.violations as Array<Record<string, unknown>>).slice(0, 5)) {
      parts.push(`  • [${v.impact || "unknown"}] ${v.id || v.description || "issue"}`);
    }
  }
  if (data.summary) parts.push(truncate(String(data.summary), 500));
  if (data.result && typeof data.result === "string") {
    parts.push(truncate(data.result, MAX_OUTPUT_CHARS));
  }
  return parts.length > 0 ? parts.join("\n") : truncate(JSON.stringify(data), MAX_OUTPUT_CHARS);
}

function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  return text.slice(0, max) + "\n... (truncated)";
}
