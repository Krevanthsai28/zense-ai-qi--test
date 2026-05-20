import { NextResponse } from "next/server";
import fs from "fs/promises";
import path from "path";

/**
 * GET /api/blueprint/agents
 * Returns inventory of agents and their available config/rule/prompt files.
 */

const ROOT = path.resolve(process.cwd(), "..");

/** Agent directory mapping — agent ID → backend directory name */
const AGENT_DIRS: Record<string, string> = {
  deepspeci: "deepspeci",
  casegeni: "casegeni",
  "auto-playpilot": "auto-playpilot",
  "secure-xi": "secure-xi",
  "perf-xi": "perf-xi",
  "accessibility-intelligence": "Accessibility",
  "game-xi": "game-xi",
  knowledge: "knowledge",
  "defect-intelligence": "other-agents",
  "predictive-intelligence": "other-agents",
  "test-optimization": "other-agents",
  "knowledge-graph": "other-agents",
  "visual-detector": "visual-detector",
};

async function listFilesRecursive(dir: string, base = ""): Promise<string[]> {
  const results: string[] = [];
  try {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      const rel = path.join(base, entry.name);
      if (entry.name.startsWith(".") || entry.name === "node_modules" || entry.name === "__pycache__" || entry.name === ".venv") continue;
      if (entry.isDirectory()) {
        results.push(...await listFilesRecursive(path.join(dir, entry.name), rel));
      } else {
        results.push(rel);
      }
    }
  } catch {
    // directory doesn't exist
  }
  return results;
}

async function safeListDir(dir: string): Promise<string[]> {
  try {
    const entries = await fs.readdir(dir);
    return entries.filter((e) => !e.startsWith("."));
  } catch {
    return [];
  }
}

export async function GET() {
  const agents: Record<string, {
    id: string;
    backendDir: string;
    configFiles: string[];
    ruleFiles: string[];
    promptFiles: string[];
    frontendTypes: string[];
    frontendServices: string[];
    backendEntry: string | null;
  }> = {};

  for (const [agentId, dirName] of Object.entries(AGENT_DIRS)) {
    const agentRoot = path.join(ROOT, "agents", dirName);
    const frontendModule = path.join(process.cwd(), "src/modules/agent", agentId);

    // Backend config files
    const configFiles = await listFilesRecursive(path.join(agentRoot, "config"));
    
    // Rule files — game-xi has rules/, deepspeci has agents/ with quality gates
    const ruleFiles = [
      ...await listFilesRecursive(path.join(agentRoot, "rules")),
      ...await listFilesRecursive(path.join(agentRoot, "agents")),
      ...await listFilesRecursive(path.join(agentRoot, "graph")),
    ];
    
    // Prompt / agent files
    const promptFiles = [
      ...(await listFilesRecursive(path.join(agentRoot, "llm"))),
      ...(await listFilesRecursive(path.join(agentRoot, "tools"))),
    ];

    // Backend entry point
    let backendEntry: string | null = null;
    for (const candidate of ["backend/main.py", "main.py", "api_server.py", "server.js", "src/server.js"]) {
      try {
        await fs.access(path.join(agentRoot, candidate));
        backendEntry = candidate;
        break;
      } catch { /* not found */ }
    }

    // Frontend types and services
    const frontendTypes = await safeListDir(path.join(frontendModule, "types"));
    const frontendServices = await safeListDir(path.join(frontendModule, "services"));

    agents[agentId] = {
      id: agentId,
      backendDir: dirName,
      configFiles,
      ruleFiles,
      promptFiles,
      frontendTypes,
      frontendServices,
      backendEntry,
    };
  }

  return NextResponse.json({ agents });
}
