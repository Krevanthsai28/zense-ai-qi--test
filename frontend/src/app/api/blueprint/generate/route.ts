import { NextRequest, NextResponse } from "next/server";
import fs from "fs/promises";
import path from "path";
import type { BlueprintRequest, BlueprintFile } from "@/modules/blueprint/types";

/**
 * POST /api/blueprint/generate
 * Generates a PACKAGE of separate prompt files — one per module.
 */

const ROOT = path.resolve(process.cwd(), "..");
const FRONTEND = process.cwd();
const SRC = path.join(FRONTEND, "src");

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
};

const AGENT_NAMES: Record<string, string> = {
  deepspeci: "DeepSpeci",
  casegeni: "CaseGeni",
  "auto-playpilot": "Auto-PlayPilot",
  "secure-xi": "Secure-Xi",
  "perf-xi": "Perf-Xi",
  "accessibility-intelligence": "Accessibility Intelligence",
  "game-xi": "Game-Xi",
  knowledge: "Knowledge Base",
  "defect-intelligence": "Defect Intelligence",
  "predictive-intelligence": "Predictive Intelligence",
  "test-optimization": "Test Optimization",
  "knowledge-graph": "Knowledge Graph",
};

/* ── helpers ── */

async function readSafe(filePath: string): Promise<string | null> {
  try { return await fs.readFile(filePath, "utf-8"); } catch { return null; }
}

async function readDir(dir: string, exts?: string[]): Promise<{ rel: string; content: string }[]> {
  const out: { rel: string; content: string }[] = [];
  try {
    const entries = await fs.readdir(dir, { withFileTypes: true, recursive: true });
    for (const e of entries) {
      if (!e.isFile() || e.name.startsWith(".") || e.name === ".DS_Store") continue;
      if (exts && !exts.some((x) => e.name.endsWith(x))) continue;
      const full = path.join(e.parentPath ?? dir, e.name);
      const content = await readSafe(full);
      if (content) out.push({ rel: path.relative(ROOT, full), content });
    }
  } catch { /* dir not found */ }
  return out;
}

function trunc(content: string, max: number): string {
  const lines = content.split("\n");
  if (lines.length <= max) return content;
  return lines.slice(0, max).join("\n") + `\n... (${lines.length - max} more lines)`;
}

function tok(text: string): number { return Math.ceil(text.length / 3.5); }

/** Remove sector-related imports, hooks, and JSX from file content */
function stripSectorRefs(content: string): string {
  return content
    .split("\n")
    .filter((line) => {
      const l = line.trim();
      // Remove sector imports
      if (l.includes("from") && (l.includes("/sector") || l.includes("useSector") || l.includes("SECTORS") || l.includes("SECTOR_ICONS") || l.includes("SectorProvider") || l.includes("SectorLanding"))) return false;
      // Remove useSector hook calls
      if (l.includes("useSector(") || l.includes("const { sector") || l.includes("const { clearSector")) return false;
      // Remove SectorProvider wrapper JSX
      if (l.includes("<SectorProvider") || l.includes("</SectorProvider")) return false;
      // Remove SectorLanding references
      if (l.includes("<SectorLanding") || l.includes("SectorLanding")) return false;
      // Remove sectorConfig lines
      if (l.includes("sectorConfig") && !l.includes("//")) return false;
      return true;
    })
    .join("\n");
}

function fileBlock(label: string, relPath: string, content: string, lang: string, max: number) {
  return `### ${label}\n> \`${relPath}\`\n\`\`\`${lang}\n${trunc(content, max)}\n\`\`\`\n`;
}

/* ── route ── */

export async function POST(request: NextRequest) {
  const body: BlueprintRequest = await request.json();
  const { agents, depth, includeUI, includeBackend, includeInfra, includeDataModels, exportMode } = body;

  // ━━━ CODE EXPORT MODE ━━━
  if (exportMode === 'code') {
    return handleCodeExport(agents, includeUI, includeBackend, includeInfra, includeDataModels);
  }

  // ━━━ PROMPT MODE (existing behavior) ━━━
  const max = depth === "lite" ? 60 : depth === "standard" ? 200 : 999999;

  const files: BlueprintFile[] = [];
  let fileCounter = 0;
  const idx = () => String(++fileCounter).padStart(2, "0");

  /* ━━━ 1. Architecture & Project Structure ━━━ */
  {
    const parts: string[] = [];
    let fc = 0;
    parts.push(`# Architecture & Project Structure\n`);
    parts.push(`> Auto-generated from live codebase · ${new Date().toISOString().slice(0, 10)} · Depth: ${depth}\n`);

    const projConfigs: [string, string, string][] = [
      ["package.json", "json", "Package.json (dependencies & scripts)"],
      ["next.config.ts", "ts", "Next.js Config"],
      ["tsconfig.json", "json", "TypeScript Config"],
      ["postcss.config.mjs", "js", "PostCSS Config"],
      ["eslint.config.mjs", "js", "ESLint Config"],
    ];
    for (const [file, lang, label] of projConfigs) {
      const c = await readSafe(path.join(FRONTEND, file));
      if (c) { parts.push(fileBlock(label, `frontend/${file}`, c, lang, max)); fc++; }
    }

    const srcConfigs: [string, string, string][] = [
      ["constants/navigation.ts", "ts", "Navigation Constants"],
      ["app/layout.tsx", "tsx", "Root Layout"],
      ["app/(dashboard)/layout.tsx", "tsx", "Dashboard Layout Route"],
    ];
    for (const [file, lang, label] of srcConfigs) {
      let c = await readSafe(path.join(SRC, file));
      if (c) { c = stripSectorRefs(c); parts.push(fileBlock(label, `frontend/src/${file}`, c, lang, max)); fc++; }
    }

    const content = parts.join("\n");
    files.push({ id: `${idx()}-architecture`, title: "Architecture & Project Structure", content, tokenEstimate: tok(content), fileCount: fc });
  }

  /* ━━━ 2. UI Design System — EVERY component, FULL content ━━━ */
  if (includeUI) {
    const parts: string[] = [];
    let fc = 0;
    parts.push(`# UI Design System\n`);
    parts.push(`> **Complete** UI component library, design tokens, sizes, colors, spacing.\n`);
    parts.push(`> All components are captured in full — nothing truncated.\n`);

    // globals.css — NEVER truncate (design tokens)
    const css = await readSafe(path.join(SRC, "app/globals.css"));
    if (css) { parts.push(fileBlock("Global CSS — design tokens, CSS variables, font sizes, colors, spacing", "frontend/src/app/globals.css", css, "css", 999999)); fc++; }

    // Tailwind / utility
    const utils = await readSafe(path.join(SRC, "lib/utils.ts"));
    if (utils) { parts.push(fileBlock("cn() utility (clsx + tailwind-merge)", "frontend/src/lib/utils.ts", utils, "ts", 999999)); fc++; }

    // ALL ui primitives — FULL, no truncation
    const uiFiles = await readDir(path.join(SRC, "components/ui"), [".tsx", ".ts"]);
    for (const f of uiFiles) {
      const name = path.basename(f.rel, path.extname(f.rel));
      const lang = f.rel.endsWith(".tsx") ? "tsx" : "ts";
      parts.push(fileBlock(`UI Primitive: ${name} (sizes, variants, styles)`, f.rel, f.content, lang, 999999));
      fc++;
    }

    // Layout components — FULL, with sector references stripped
    const layoutFiles = await readDir(path.join(SRC, "components/layout"), [".tsx"]);
    for (const f of layoutFiles) {
      const cleaned = stripSectorRefs(f.content);
      parts.push(fileBlock(`Layout: ${path.basename(f.rel)} (dimensions, breakpoints, responsive)`, f.rel, cleaned, "tsx", 999999));
      fc++;
    }

    const content = parts.join("\n");
    files.push({ id: `${idx()}-ui-design-system`, title: "UI Design System & Components", content, tokenEstimate: tok(content), fileCount: fc });
  }

  /* ━━━ 3. Sector System — SKIPPED (sector landing + homepage are excluded) ━━━ */

  /* ━━━ 4. Project & Pipeline Module ━━━ */
  if (includeDataModels) {
    const projFiles = await readDir(path.join(SRC, "modules/project"), [".ts", ".tsx"]);
    if (projFiles.length > 0) {
      const parts: string[] = [`# Project & Pipeline Module\n`];
      for (const f of projFiles) {
        const lang = f.rel.endsWith(".tsx") ? "tsx" : "ts";
        parts.push(fileBlock(path.basename(f.rel), f.rel, stripSectorRefs(f.content), lang, max));
      }
      const content = parts.join("\n");
      files.push({ id: `${idx()}-project-pipeline`, title: "Project & Pipeline", content, tokenEstimate: tok(content), fileCount: projFiles.length });
    }
  }

  /* ━━━ 5. Integrations Module ━━━ */
  {
    const intFiles = await readDir(path.join(SRC, "modules/integrations"), [".ts", ".tsx"]);
    if (intFiles.length > 0) {
      const parts: string[] = [`# Integrations Module (LLM keys, providers)\n`];
      for (const f of intFiles) {
        const lang = f.rel.endsWith(".tsx") ? "tsx" : "ts";
        parts.push(fileBlock(path.basename(f.rel), f.rel, f.content, lang, max));
      }
      const content = parts.join("\n");
      files.push({ id: `${idx()}-integrations`, title: "Integrations Module", content, tokenEstimate: tok(content), fileCount: intFiles.length });
    }
  }

  /* ━━━ 6. Per-Agent Modules (separate file each) ━━━ */
  for (const agentId of agents) {
    const dirName = AGENT_DIRS[agentId];
    if (!dirName) continue;
    const name = AGENT_NAMES[agentId] ?? agentId;
    const agentRoot = path.join(ROOT, "agents", dirName);
    const frontendModule = path.join(SRC, "modules/agent", agentId);

    const parts: string[] = [];
    let fc = 0;
    parts.push(`# Agent: ${name}\n`);

    // ── Frontend: ALL files ──
    if (includeUI) {
      const feFiles = await readDir(frontendModule, [".ts", ".tsx"]);
      if (feFiles.length > 0) {
        parts.push(`## Frontend Module\n`);
        for (const f of feFiles) {
          const lang = f.rel.endsWith(".tsx") ? "tsx" : "ts";
          parts.push(fileBlock(path.basename(f.rel), f.rel, stripSectorRefs(f.content), lang, max));
          fc++;
        }
      }

      // Route pages
      const routeFiles = await readDir(path.join(SRC, "app/(dashboard)/agents", agentId), [".tsx", ".ts"]);
      for (const f of routeFiles) {
        parts.push(fileBlock(`Route: ${path.basename(f.rel)}`, f.rel, stripSectorRefs(f.content), "tsx", max));
        fc++;
      }
    }

    // ── Backend: entry, config, rules, agents, graph, llm, routes ──
    if (includeBackend) {
      for (const entry of ["backend/main.py", "main.py", "api_server.py", "server.js", "app.py"]) {
        const c = await readSafe(path.join(agentRoot, entry));
        if (c) {
          parts.push(fileBlock("Backend Entry", `agents/${dirName}/${entry}`, c, entry.endsWith(".py") ? "python" : "javascript", max));
          fc++; break;
        }
      }

      const scanDirs: [string, string[], string][] = [
        ["config", [".yaml", ".yml", ".json", ".py", ".js", ".ts"], "Config"],
        ["rules", [".yaml", ".yml", ".json"], "Rules"],
        ["agents", [".py", ".yaml"], "Agent Def"],
        ["graph", [".py"], "Graph"],
        ["llm", [".py", ".js"], "LLM"],
        ["backend", [".py"], "Backend"],
        ["src", [".py", ".js", ".ts"], "Source"],
      ];
      for (const [sub, exts, label] of scanDirs) {
        const sf = await readDir(path.join(agentRoot, sub), exts);
        for (const f of sf) {
          const lang = f.rel.endsWith(".py") ? "python" : f.rel.endsWith(".yaml") || f.rel.endsWith(".yml") ? "yaml" : f.rel.endsWith(".json") ? "json" : "javascript";
          parts.push(fileBlock(`${label}: ${path.basename(f.rel)}`, f.rel, f.content, lang, max));
          fc++;
        }
      }
    }

    // ── Dependencies ──
    if (includeDataModels) {
      const reqs = await readSafe(path.join(agentRoot, "requirements.txt"));
      const pkg = await readSafe(path.join(agentRoot, "package.json"));
      if (reqs) { parts.push(fileBlock("Dependencies", `agents/${dirName}/requirements.txt`, reqs, "text", 999999)); fc++; }
      if (pkg) { parts.push(fileBlock("Package.json", `agents/${dirName}/package.json`, pkg, "json", max)); fc++; }
    }

    if (fc > 0) {
      const content = parts.join("\n");
      files.push({ id: `${idx()}-agent-${agentId}`, title: `Agent: ${name}`, content, tokenEstimate: tok(content), fileCount: fc });
    }
  }

  /* ━━━ 7. Infrastructure ━━━ */
  if (includeInfra) {
    const parts: string[] = [`# Infrastructure & DevOps\n`];
    let fc = 0;
    const infraFiles: [string, string, string][] = [
      ["podman-compose.yml", "yaml", "Podman Compose"],
      ["Makefile", "makefile", "Makefile"],
      ["dev.sh", "bash", "Dev Script"],
      ["install.sh", "bash", "Install Script"],
      ["kill.sh", "bash", "Kill Script"],
    ];
    for (const [file, lang, label] of infraFiles) {
      const c = await readSafe(path.join(ROOT, file));
      if (c) { parts.push(fileBlock(label, file, c, lang, max)); fc++; }
    }
    const kbCompose = await readSafe(path.join(ROOT, "agents/knowledge/podman-compose.yml"));
    if (kbCompose) { parts.push(fileBlock("Knowledge DB Podman", "agents/knowledge/podman-compose.yml", kbCompose, "yaml", max)); fc++; }
    const envEx = await readSafe(path.join(ROOT, "agents/.env.example"));
    if (envEx) { parts.push(fileBlock("Environment Variables Template", "agents/.env.example", envEx, "bash", 999999)); fc++; }

    const content = parts.join("\n");
    files.push({ id: `${idx()}-infrastructure`, title: "Infrastructure & DevOps", content, tokenEstimate: tok(content), fileCount: fc });
  }

  /* ━━━ 8. Other Frontend Modules ━━━ */
  if (includeUI) {
    for (const mod of ["analytics", "settings", "auth"]) {
      const mf = await readDir(path.join(SRC, "modules", mod), [".ts", ".tsx"]);
      if (mf.length === 0) continue;
      const parts: string[] = [`# Module: ${mod.charAt(0).toUpperCase() + mod.slice(1)}\n`];
      for (const f of mf) {
        const lang = f.rel.endsWith(".tsx") ? "tsx" : "ts";
        parts.push(fileBlock(path.basename(f.rel), f.rel, f.content, lang, max));
      }
      const content = parts.join("\n");
      files.push({ id: `${idx()}-module-${mod}`, title: `Module: ${mod.charAt(0).toUpperCase() + mod.slice(1)}`, content, tokenEstimate: tok(content), fileCount: mf.length });
    }
  }

  /* ━━━ Optional: LLM polish each file individually ━━━ */
  if (body.polishWithLLM && body.llmApiKey) {
    for (let i = 0; i < files.length; i++) {
      try {
        files[i].content = await polishWithLLM(files[i].content, body.llmApiKey, body.llmProvider, body.llmModel, body.llmEndpoint);
        files[i].tokenEstimate = tok(files[i].content);
      } catch (err) {
        files[i].content = `<!-- LLM polish failed: ${err instanceof Error ? err.message : "unknown"} -->\n\n` + files[i].content;
      }
    }
  }

  const totalTokens = files.reduce((sum, f) => sum + f.tokenEstimate, 0);
  return NextResponse.json({ files, totalTokens });
}

/* ── Code Export Handler ── */

async function handleCodeExport(agents: string[], includeUI: boolean, includeBackend: boolean, includeInfra: boolean, includeDataModels: boolean) {
  const files: BlueprintFile[] = [];
  let fileCounter = 0;
  const idx = () => String(++fileCounter).padStart(2, "0");

  const CODE_EXTS = [".ts", ".tsx", ".js", ".jsx", ".py", ".yaml", ".yml", ".json", ".css", ".html", ".md", ".sh", ".sql", ".env.example"];

  interface SrcFile { path: string; content: string; }

  function codeBlock(relPath: string, content: string): string {
    const ext = path.extname(relPath).replace(".", "");
    const langMap: Record<string, string> = { ts: "typescript", tsx: "tsx", js: "javascript", jsx: "jsx", py: "python", yaml: "yaml", yml: "yaml", json: "json", css: "css", html: "html", sh: "bash", sql: "sql", md: "markdown" };
    const lang = langMap[ext] || ext;
    return `// FILE: ${relPath}\n\`\`\`${lang}\n${content}\n\`\`\`\n`;
  }

  // ── Per-Agent: export actual source code ──
  for (const agentId of agents) {
    const dirName = AGENT_DIRS[agentId];
    if (!dirName) continue;
    const name = AGENT_NAMES[agentId] ?? agentId;
    const agentRoot = path.join(ROOT, "agents", dirName);

    const parts: string[] = [];
    const srcs: SrcFile[] = [];
    let fc = 0;
    parts.push(`# ${name} — Full Source Code\n`);
    parts.push(`> Agent: ${agentId} | Directory: agents/${dirName}\n`);
    parts.push(`> Exported: ${new Date().toISOString().slice(0, 10)}\n`);

    // ── Frontend: module + route pages ──
    if (includeUI) {
      // Module files (services, types, components)
      const moduleDir = path.join(SRC, "modules/agent", agentId);
      const moduleFiles = await readDir(moduleDir, [".ts", ".tsx"]);
      if (moduleFiles.length > 0) {
        parts.push(`\n## Frontend Module (src/modules/agent/${agentId}/)\n`);
        for (const f of moduleFiles) {
          const c = stripSectorRefs(f.content);
          parts.push(codeBlock(f.rel, c));
          srcs.push({ path: f.rel, content: c });
          fc++;
        }
      }

      // Route pages
      const routeDir = path.join(SRC, "app/(dashboard)/agents", agentId);
      const routeFiles = await readDir(routeDir, [".tsx", ".ts"]);
      if (routeFiles.length > 0) {
        parts.push(`\n## Frontend Route Pages\n`);
        for (const f of routeFiles) {
          const c = stripSectorRefs(f.content);
          parts.push(codeBlock(f.rel, c));
          srcs.push({ path: f.rel, content: c });
          fc++;
        }
      }

      // Check for standalone dashboard routes (non-agents/ path)
      const dashRoutes = [agentId];
      // Some agents have kebab-case routes
      for (const slug of dashRoutes) {
        const altRouteDir = path.join(SRC, "app/(dashboard)", slug);
        const altFiles = await readDir(altRouteDir, [".tsx", ".ts"]);
        if (altFiles.length > 0) {
          parts.push(`\n## Frontend Route (${slug}/)\n`);
          for (const f of altFiles) {
            const c = stripSectorRefs(f.content);
            parts.push(codeBlock(f.rel, c));
            srcs.push({ path: f.rel, content: c });
            fc++;
          }
        }
      }
    }

    // ── Backend: full source code ──
    if (includeBackend) {
      const backendDirs = ["backend", "src", "config", "rules", "agents", "graph", "llm", "tools", "schemas", "api", "core", "pipeline", "connectors"];
      for (const sub of backendDirs) {
        const subFiles = await readDir(path.join(agentRoot, sub), CODE_EXTS);
        if (subFiles.length > 0) {
          parts.push(`\n## Backend: ${sub}/\n`);
          for (const f of subFiles) {
            parts.push(codeBlock(f.rel, f.content));
            srcs.push({ path: f.rel, content: f.content });
            fc++;
          }
        }
      }

      // Root-level backend files
      for (const rootFile of ["main.py", "api_server.py", "server.js", "app.py"]) {
        const c = await readSafe(path.join(agentRoot, rootFile));
        if (c) {
          const p = `agents/${dirName}/${rootFile}`;
          parts.push(codeBlock(p, c));
          srcs.push({ path: p, content: c });
          fc++;
        }
      }
    }

    // ── Dependencies & Config ──
    if (includeDataModels) {
      const depFiles = ["requirements.txt", "package.json", "tsconfig.json", "Dockerfile", "docker-compose.yml", ".env.example"];
      for (const df of depFiles) {
        const c = await readSafe(path.join(agentRoot, df));
        if (c) {
          const p = `agents/${dirName}/${df}`;
          parts.push(codeBlock(p, c));
          srcs.push({ path: p, content: c });
          fc++;
        }
      }
    }

    if (fc > 0) {
      const content = parts.join("\n");
      files.push({ id: `${idx()}-${agentId}`, title: `${name} (${fc} files)`, content, tokenEstimate: tok(content), fileCount: fc, sourceFiles: srcs });
    }
  }

  // ── Shared Frontend (UI components, utils, layout) — if UI is included ──
  if (includeUI) {
    const parts: string[] = [];
    const srcs: SrcFile[] = [];
    let fc = 0;
    parts.push(`# Shared Frontend — UI Components & Layout\n`);

    // globals.css
    const css = await readSafe(path.join(SRC, "app/globals.css"));
    if (css) { parts.push(codeBlock("frontend/src/app/globals.css", css)); srcs.push({ path: "frontend/src/app/globals.css", content: css }); fc++; }

    // utils
    const utils = await readSafe(path.join(SRC, "lib/utils.ts"));
    if (utils) { parts.push(codeBlock("frontend/src/lib/utils.ts", utils)); srcs.push({ path: "frontend/src/lib/utils.ts", content: utils }); fc++; }

    // UI primitives
    const uiFiles = await readDir(path.join(SRC, "components/ui"), [".tsx", ".ts"]);
    for (const f of uiFiles) { parts.push(codeBlock(f.rel, f.content)); srcs.push({ path: f.rel, content: f.content }); fc++; }

    // Layout components
    const layoutFiles = await readDir(path.join(SRC, "components/layout"), [".tsx"]);
    for (const f of layoutFiles) { const c = stripSectorRefs(f.content); parts.push(codeBlock(f.rel, c)); srcs.push({ path: f.rel, content: c }); fc++; }

    // Navigation, root layout
    for (const cf of ["constants/navigation.ts", "app/layout.tsx", "app/(dashboard)/layout.tsx"]) {
      let c = await readSafe(path.join(SRC, cf));
      if (c) { c = stripSectorRefs(c); const p = `frontend/src/${cf}`; parts.push(codeBlock(p, c)); srcs.push({ path: p, content: c }); fc++; }
    }

    // Project config
    for (const pf of ["package.json", "next.config.ts", "tsconfig.json", "postcss.config.mjs"]) {
      const c = await readSafe(path.join(FRONTEND, pf));
      if (c) { const p = `frontend/${pf}`; parts.push(codeBlock(p, c)); srcs.push({ path: p, content: c }); fc++; }
    }

    if (fc > 0) {
      const content = parts.join("\n");
      files.push({ id: `${idx()}-shared-frontend`, title: `Shared Frontend (${fc} files)`, content, tokenEstimate: tok(content), fileCount: fc, sourceFiles: srcs });
    }
  }

  // ── Shared Modules (integrations, project/pipeline) ──
  if (includeDataModels) {
    for (const mod of ["integrations", "project"]) {
      const mf = await readDir(path.join(SRC, "modules", mod), [".ts", ".tsx"]);
      if (mf.length > 0) {
        const parts: string[] = [`# Shared Module: ${mod}\n`];
        const srcs: SrcFile[] = [];
        for (const f of mf) { const c = stripSectorRefs(f.content); parts.push(codeBlock(f.rel, c)); srcs.push({ path: f.rel, content: c }); }
        const content = parts.join("\n");
        files.push({ id: `${idx()}-module-${mod}`, title: `Module: ${mod} (${mf.length} files)`, content, tokenEstimate: tok(content), fileCount: mf.length, sourceFiles: srcs });
      }
    }
  }

  // ── Infrastructure — generate agent-specific scripts ──
  if (includeInfra) {
    const parts: string[] = [`# Infrastructure & DevOps (generated for selected agents)\n`];
    const srcs: SrcFile[] = [];
    let fc = 0;

    // Agent metadata for script generation
    interface AgentMeta { dir: string; name: string; port: number; stack: "python-uvicorn" | "python-direct" | "node-npm" | "node-npm-start"; entry?: string; subdir?: string; needsPodman?: boolean; }
    const META: Record<string, AgentMeta> = {
      deepspeci:       { dir: "deepspeci",     name: "DeepSpeci",       port: 8000, stack: "python-direct",  entry: "backend/main.py" },
      casegeni:        { dir: "casegeni",      name: "CaseGeni",        port: 8001, stack: "python-uvicorn", entry: "backend.main:app" },
      "auto-playpilot":{ dir: "auto-playpilot", name: "Auto-PlayPilot", port: 8002, stack: "node-npm", subdir: "autopilot-ui" },
      "secure-xi":     { dir: "secure-xi",     name: "Secure-Xi",       port: 8004, stack: "python-uvicorn", entry: "api_server:app" },
      "accessibility-intelligence": { dir: "Accessibility", name: "Accessibility", port: 8005, stack: "node-npm-start" },
      "game-xi":       { dir: "game-xi",       name: "Game-Xi",         port: 8006, stack: "python-uvicorn", entry: "backend.main:app" },
      "perf-xi":       { dir: "perf-xi",       name: "Perf-Xi",         port: 8008, stack: "python-uvicorn", entry: "api_server:app" },
      knowledge:       { dir: "knowledge",     name: "Knowledge Base",   port: 8009, stack: "python-uvicorn", entry: "main:app", needsPodman: true },
      "defect-intelligence":     { dir: "defect-intelligence",     name: "Defect Intelligence",     port: 8011, stack: "python-uvicorn", entry: "backend.main:app" },
      "predictive-intelligence": { dir: "other-agents",            name: "Other Agents (Predictive/TestOpt/KnowledgeGraph)", port: 8003, stack: "node-npm" },
      "test-optimization":       { dir: "other-agents",            name: "Other Agents", port: 8003, stack: "node-npm" },
      "knowledge-graph":         { dir: "other-agents",            name: "Other Agents", port: 8003, stack: "node-npm" },
    };

    // Deduplicate by dir (other-agents maps to multiple agent IDs)
    const seen = new Set<string>();
    const selectedMeta: AgentMeta[] = [];
    for (const id of agents) {
      const m = META[id];
      if (!m || seen.has(m.dir)) continue;
      seen.add(m.dir);
      selectedMeta.push(m);
    }

    // ── Generate install.sh ──
    const installLines = [
      '#!/usr/bin/env bash',
      'set -e',
      '',
      'ROOT="$(cd "$(dirname "$0")" && pwd)"',
      'AGENTS="$ROOT/agents"',
      '',
      'if [[ "$OSTYPE" == "msys" || "$OSTYPE" == "cygwin" || "$OSTYPE" == "win32" ]]; then',
      '  SYS_PY="python"; PIP="pip"',
      'else',
      '  SYS_PY="$(command -v python3 || command -v python)"; PIP=".venv/bin/pip"',
      'fi',
      '',
      'echo ""',
      'echo "========================================"',
      'echo "  ZenseAI.QI — Install Dependencies"',
      'echo "========================================"',
      'echo ""',
      '',
      '# Frontend',
      'echo "▶ [frontend] Installing Node dependencies..."',
      'cd "$ROOT/frontend" && npm install --silent',
      'echo "  ✓ [frontend] done"',
      'cd "$ROOT"',
      '',
    ];
    for (const m of selectedMeta) {
      const agentPath = m.subdir ? `$AGENTS/${m.dir}/${m.subdir}` : `$AGENTS/${m.dir}`;
      if (m.stack.startsWith("python")) {
        installLines.push(`# ${m.name} (Python — port ${m.port})`);
        installLines.push(`echo "▶ [${m.dir}] Installing Python dependencies..."`);
        installLines.push(`cd "$AGENTS/${m.dir}"`);
        installLines.push('if [[ "$OSTYPE" != "msys" && "$OSTYPE" != "cygwin" && "$OSTYPE" != "win32" ]]; then');
        installLines.push('  [ ! -d ".venv" ] && $SYS_PY -m venv .venv && echo "  Created .venv"');
        installLines.push('  .venv/bin/pip install --quiet --upgrade pip');
        installLines.push('  .venv/bin/pip install --quiet -r requirements.txt');
        installLines.push('else');
        installLines.push('  $PIP install --quiet -r requirements.txt');
        installLines.push('fi');
        installLines.push(`echo "  ✓ [${m.dir}] done"`);
        installLines.push('cd "$ROOT"');
        installLines.push('');
      } else {
        installLines.push(`# ${m.name} (Node — port ${m.port})`);
        installLines.push(`echo "▶ [${m.dir}] Installing Node dependencies..."`);
        installLines.push(`cd "${agentPath}" && npm install --silent`);
        installLines.push(`echo "  ✓ [${m.dir}] done"`);
        installLines.push('cd "$ROOT"');
        installLines.push('');
      }
    }
    installLines.push('echo ""');
    installLines.push('echo "  ✓ All dependencies installed."');
    const installSh = installLines.join('\n');
    parts.push(codeBlock("install.sh", installSh));
    srcs.push({ path: "install.sh", content: installSh });
    fc++;

    // ── Generate dev.sh ──
    const devLines = [
      '#!/usr/bin/env bash',
      '',
      'ROOT="$(cd "$(dirname "$0")" && pwd)"',
      'AGENTS="$ROOT/agents"',
      '',
      'if [[ "$OSTYPE" == "msys" || "$OSTYPE" == "cygwin" || "$OSTYPE" == "win32" ]]; then',
      '  PY="python"; UVICORN="uvicorn"',
      'else',
      '  PY=".venv/bin/python3"; UVICORN=".venv/bin/uvicorn"',
      'fi',
      '',
      'echo ""',
      'echo "========================================"',
      'echo "  ZenseAI.QI — Starting Services"',
      'echo "========================================"',
      'echo ""',
      `echo "  Frontend${' '.repeat(22)}→ http://localhost:3000"`,
    ];
    for (const m of selectedMeta) {
      const pad = ' '.repeat(Math.max(1, 30 - m.name.length));
      devLines.push(`echo "  ${m.name}${pad}→ http://localhost:${m.port}"`);
    }
    devLines.push('echo ""');
    devLines.push('echo "  Press Ctrl+C to stop all services."');
    devLines.push('echo "========================================"');
    devLines.push('echo ""');
    devLines.push('');
    devLines.push('cleanup() { echo ""; echo "Stopping all services..."; kill 0; exit 0; }');
    devLines.push('trap cleanup SIGINT SIGTERM');
    devLines.push('');
    devLines.push('# Frontend');
    devLines.push('cd "$ROOT/frontend"');
    devLines.push('npm run dev 2>&1 | sed \'s/^/[frontend]      /\' &');
    devLines.push('');

    for (const m of selectedMeta) {
      const label = m.dir.padEnd(15);
      const agentPath = m.subdir ? `$AGENTS/${m.dir}/${m.subdir}` : `$AGENTS/${m.dir}`;
      devLines.push(`# ${m.name} (port ${m.port})`);
      devLines.push(`cd "${agentPath}"`);
      if (m.needsPodman) {
        devLines.push('if command -v podman &>/dev/null; then');
        devLines.push(`  bash "$AGENTS/${m.dir}/podman-setup.sh" start 2>&1 | sed 's/^/[${label}]/' || true`);
        devLines.push(`  $UVICORN ${m.entry} --host 0.0.0.0 --port ${m.port} --reload 2>&1 | sed 's/^/[${label}]/' &`);
        devLines.push('else');
        devLines.push(`  echo "[${label}] ⚠ Podman not found — ${m.name} skipped."`);
        devLines.push('fi');
      } else if (m.stack === "python-direct") {
        devLines.push(`$PY ${m.entry} 2>&1 | sed 's/^/[${label}]/' &`);
      } else if (m.stack === "python-uvicorn") {
        devLines.push(`$UVICORN ${m.entry} --host 0.0.0.0 --port ${m.port} --reload 2>&1 | sed 's/^/[${label}]/' &`);
      } else if (m.stack === "node-npm-start") {
        devLines.push(`npm start 2>&1 | sed 's/^/[${label}]/' &`);
      } else {
        if (m.port !== 3000) {
          devLines.push(`PORT=${m.port} npm run dev 2>&1 | sed 's/^/[${label}]/' &`);
        } else {
          devLines.push(`npm run dev 2>&1 | sed 's/^/[${label}]/' &`);
        }
      }
      devLines.push('');
    }
    devLines.push('wait');
    const devSh = devLines.join('\n');
    parts.push(codeBlock("dev.sh", devSh));
    srcs.push({ path: "dev.sh", content: devSh });
    fc++;

    // ── Generate kill.sh ──
    const killSh = [
      '#!/usr/bin/env bash',
      '# Kill all ZenseAI.QI services',
      'echo "Stopping all ZenseAI.QI services..."',
      'pkill -f "next dev" 2>/dev/null || true',
      'pkill -f "uvicorn" 2>/dev/null || true',
      'pkill -f "node.*server" 2>/dev/null || true',
      'echo "  ✓ All services stopped."',
    ].join('\n');
    parts.push(codeBlock("kill.sh", killSh));
    srcs.push({ path: "kill.sh", content: killSh });
    fc++;

    // ── .env.example (copy as-is) ──
    const envEx = await readSafe(path.join(ROOT, "agents/.env.example"));
    if (envEx) { parts.push(codeBlock("agents/.env.example", envEx)); srcs.push({ path: "agents/.env.example", content: envEx }); fc++; }

    // ── docker-compose.yml — only if knowledge agent is selected ──
    if (agents.includes("knowledge")) {
      const dc = await readSafe(path.join(ROOT, "agents/knowledge/docker-compose.yml"));
      if (dc) { parts.push(codeBlock("agents/knowledge/docker-compose.yml", dc)); srcs.push({ path: "agents/knowledge/docker-compose.yml", content: dc }); fc++; }
    }

    // ── Generate manifest.json ──
    const manifest = JSON.stringify({
      name: "ZenseAI.QI — Agent Code Pack",
      exportDate: new Date().toISOString().slice(0, 10),
      agents: selectedMeta.map(m => ({ id: m.dir, name: m.name, port: m.port, stack: m.stack })),
      instructions: "Run: chmod +x install.sh dev.sh kill.sh && ./install.sh && ./dev.sh"
    }, null, 2);
    parts.push(codeBlock("manifest.json", manifest));
    srcs.push({ path: "manifest.json", content: manifest });
    fc++;

    const content = parts.join("\n");
    files.push({ id: `${idx()}-infrastructure`, title: `Infrastructure (${fc} files)`, content, tokenEstimate: tok(content), fileCount: fc, sourceFiles: srcs });
  }

  const totalTokens = files.reduce((sum, f) => sum + f.tokenEstimate, 0);
  return NextResponse.json({ files, totalTokens });
}

/* ── LLM Polishing ── */

const POLISH_SYSTEM_PROMPT = `You are a technical documentation expert. Transform this raw blueprint module into a polished prompt:
1. Keep ALL code snippets exactly intact — do not modify or summarize code
2. Add explanations: what each file does, design decisions, component dimensions/sizes
3. Note UI specifics: Tailwind classes, px/rem sizes, color tokens, spacing, responsive breakpoints
4. Add a "Recreation Checklist" at the end
Output in markdown.`;

async function polishWithLLM(raw: string, apiKey: string, provider?: string, model?: string, endpoint?: string): Promise<string> {
  if (provider === "azure-foundry" || provider === "azure_foundry") {
    if (!endpoint) throw new Error("Azure Foundry requires an endpoint");
    const url = `${endpoint.replace(/\/$/, "")}/openai/deployments/${model ?? "gpt-4o"}/chat/completions?api-version=2024-12-01-preview`;
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "api-key": apiKey },
      body: JSON.stringify({ messages: [{ role: "system", content: POLISH_SYSTEM_PROMPT }, { role: "user", content: raw }], model: model ?? "gpt-4o", temperature: 0.3, max_tokens: 16384 }),
    });
    const d = await res.json();
    return d?.choices?.[0]?.message?.content ?? raw;
  }
  if (!provider || provider === "gemini" || provider === "google") {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model ?? "gemini-2.5-flash"}:generateContent?key=${apiKey}`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ system_instruction: { parts: [{ text: POLISH_SYSTEM_PROMPT }] }, contents: [{ parts: [{ text: raw }] }], generationConfig: { temperature: 0.3, maxOutputTokens: 65536 } }),
    });
    const d = await res.json();
    return d?.candidates?.[0]?.content?.parts?.[0]?.text ?? raw;
  }
  if (provider === "openai" || provider === "azure-openai") {
    const res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({ model: model ?? "gpt-4o", messages: [{ role: "system", content: POLISH_SYSTEM_PROMPT }, { role: "user", content: raw }], temperature: 0.3, max_tokens: 16384 }),
    });
    const d = await res.json();
    return d?.choices?.[0]?.message?.content ?? raw;
  }
  if (provider === "anthropic" || provider === "claude") {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-api-key": apiKey, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({ model: model ?? "claude-sonnet-4-20250514", max_tokens: 16384, system: POLISH_SYSTEM_PROMPT, messages: [{ role: "user", content: raw }], temperature: 0.3 }),
    });
    const d = await res.json();
    return d?.content?.[0]?.text ?? raw;
  }
  return raw;
}
