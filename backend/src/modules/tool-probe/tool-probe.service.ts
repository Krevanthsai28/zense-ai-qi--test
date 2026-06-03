/**
 * Tool Probe Service
 *
 * Detects security tools (OWASP ZAP, Burp Suite, Nuclei) AND system
 * prerequisites (Podman, Python 3.10+, Node.js 18+, Tesseract OCR).
 * Supports both local developer machines and deployed server environments.
 *
 * Container runtime preference: Podman first (Podman Desktop), Docker as fallback.
 *
 * Security guardrails:
 *  - All install/launch commands are HARDCODED arrays — no user input is
 *    ever interpolated into a shell command.
 *  - Only allowlisted tool IDs are accepted.
 *  - Auto-install is only permitted when NODE_ENV !== "production".
 *  - Processes are spawned with `spawn(cmd, args)`, never via `exec("string")`.
 */

import { spawn, execFile } from "node:child_process";
import { promisify } from "node:util";
import { EventEmitter } from "node:events";

const execFileAsync = promisify(execFile);

// ── Types ─────────────────────────────────────────────────────────────────────

export type SecurityToolId = "owasp-zap" | "burp-suite" | "nuclei";
/** Legacy alias kept for backward compatibility with existing route validation. */
export type ToolId = SecurityToolId;

export type PrereqId = "podman" | "python" | "nodejs" | "tesseract";
export type OsType = "darwin" | "linux" | "win32" | "unknown";
export type ToolStatus = "running" | "stopped" | "not_installed";
export type ContainerRuntime = "podman" | "docker" | null;
export type InstallMethod = "podman" | "docker" | "brew" | "apt" | "dnf" | "snap" | "winget" | "go" | null;
export type Environment = "local" | "deployed";

export interface SecurityToolProbeStatus {
  toolId: SecurityToolId;
  status: ToolStatus;
  /** Detected or default URL where the tool's HTTP API listens. */
  url: string | null;
  version: string | null;
  /** Whether this tool can attempt an auto-launch/install from the backend. */
  autoInstallable: boolean;
  /** Which install/launch method will be used. */
  installMethod: InstallMethod;
  /** For commercial/unsupported tools, instructions to show the user. */
  manualNote: string | null;
}

export interface SystemPrerequisiteStatus {
  id: PrereqId;
  label: string;
  available: boolean;
  version: string | null;
  meetsMinVersion: boolean;
  minVersion: string | null;
  /** Human-readable install command for the detected OS. */
  installHint: string | null;
}

export interface ProbeAllResult {
  os: OsType;
  environment: Environment;
  containerRuntime: ContainerRuntime;
  tools: Record<SecurityToolId, SecurityToolProbeStatus>;
}

export interface SystemPrerequisitesResult {
  os: OsType;
  environment: Environment;
  prerequisites: SystemPrerequisiteStatus[];
  allMet: boolean;
}

// ── Constants ─────────────────────────────────────────────────────────────────

const ALLOWED_TOOL_IDS = new Set<SecurityToolId>(["owasp-zap", "burp-suite", "nuclei"]);

export const TOOL_PORTS: Record<SecurityToolId, number | null> = {
  "owasp-zap": 8080,
  "burp-suite": 1337,
  "nuclei": null,
};

export const TOOL_DEFAULT_URLS: Record<SecurityToolId, string | null> = {
  "owasp-zap": "http://localhost:8080",
  "burp-suite": "http://localhost:1337",
  "nuclei": null,
};

/** ZAP launch command — runtime placeholder replaced at call time.
 *  api.addrs.addr.name=.* allows the Podman NAT gateway IP (10.88.x.x) to reach
 *  the ZAP API, not just 127.0.0.1 (the default). Without this, every probe
 *  request from the backend is rejected with "not permitted".
 */
const ZAP_CONTAINER_ARGS = [
  "run", "-d",
  "--name", "zap-daemon",
  "--rm",
  "-p", "8080:8080",
  "ghcr.io/zaproxy/zaproxy:stable",
  "zap.sh",
  "-daemon",
  "-host", "0.0.0.0",
  "-port", "8080",
  "-config", "api.disablekey=true",
  "-config", "api.addrs.addr(0).name=.*",
  "-config", "api.addrs.addr(0).enabled=true",
] as const;

/** Nuclei install commands per OS (no container required). */
const NUCLEI_INSTALL: Partial<Record<OsType, readonly string[]>> = {
  darwin: ["brew", "install", "nuclei"],
  linux:  ["go", "install", "-v", "github.com/projectdiscovery/nuclei/v3/cmd/nuclei@latest"],
  win32:  ["winget", "install", "--id", "ProjectDiscovery.Nuclei", "-e"],
};

// ── Version helpers ───────────────────────────────────────────────────────────

function parseVersion(v: string): [number, number, number] {
  const parts = v.replace(/^v/, "").split(".").map(Number);
  return [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0];
}

function meetsMin(version: string, min: string): boolean {
  const [ma, mi, pa] = parseVersion(version);
  const [mma, mmi, mpa] = parseVersion(min);
  if (ma !== mma) return ma > mma;
  if (mi !== mmi) return mi > mmi;
  return pa >= mpa;
}

// ── OS / Environment ──────────────────────────────────────────────────────────

function getOs(): OsType {
  const p = process.platform;
  if (p === "darwin" || p === "linux" || p === "win32") return p;
  return "unknown";
}

function getEnvironment(): Environment {
  return (process.env["DEPLOYMENT_MODE"] ?? "local") === "deployed" ? "deployed" : "local";
}

// ── Container runtime detection ───────────────────────────────────────────────

async function detectContainerRuntime(): Promise<ContainerRuntime> {
  // Prefer Podman (Podman Desktop)
  try {
    await execFileAsync("podman", ["info", "--format", "json"], { timeout: 4000 });
    return "podman";
  } catch { /* try next */ }
  // Fall back to Docker
  try {
    await execFileAsync("docker", ["info", "--format", "{{.ServerVersion}}"], { timeout: 4000 });
    return "docker";
  } catch { /* none available */ }
  return null;
}

async function isZapContainerRunning(runtime: ContainerRuntime): Promise<boolean> {
  if (!runtime) return false;
  try {
    const { stdout } = await execFileAsync(runtime, [
      "ps", "--filter", "name=zap-daemon", "--format", "{{.Names}}",
    ], { timeout: 5000 });
    return stdout.trim().includes("zap-daemon");
  } catch {
    return false;
  }
}

/** Remove a stopped/crashed zap-daemon container so a fresh one can be started. */
async function removeStaleZapContainer(runtime: ContainerRuntime): Promise<void> {
  if (!runtime) return;
  try {
    // `ps -a` lists all containers including stopped ones
    const { stdout } = await execFileAsync(runtime, [
      "ps", "-a", "--filter", "name=zap-daemon", "--format", "{{.Names}}",
    ], { timeout: 5000 });
    if (stdout.trim().includes("zap-daemon")) {
      await execFileAsync(runtime, ["rm", "-f", "zap-daemon"], { timeout: 8000 });
    }
  } catch { /* ignore — best effort */ }
}

// ── HTTP port probe ───────────────────────────────────────────────────────────

async function isHttpPortOpen(url: string): Promise<boolean> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    const res = await fetch(url, { signal: controller.signal, redirect: "manual" });
    clearTimeout(timer);
    return res.status < 600;
  } catch {
    return false;
  }
}

// ── Security tool probes ──────────────────────────────────────────────────────

async function probeZap(): Promise<Pick<SecurityToolProbeStatus, "status" | "version">> {
  // Try HTTP first (works for native installs and Docker with proper networking)
  const httpRunning = await isHttpPortOpen("http://localhost:8080");
  if (httpRunning) return { status: "running", version: null };

  // Fallback: check container runtime — handles Podman on macOS where the NAT
  // gateway IP (10.88.x.x) is blocked by ZAP's API allowlist, so the HTTP
  // probe fails even though the container is running fine.
  const runtime = await detectContainerRuntime();
  const containerRunning = await isZapContainerRunning(runtime);
  return { status: containerRunning ? "running" : "stopped", version: null };
}

async function probeBurp(): Promise<Pick<SecurityToolProbeStatus, "status" | "version">> {
  const running = await isHttpPortOpen("http://localhost:1337/v0.1/check");
  return { status: running ? "running" : "stopped", version: null };
}

async function probeNuclei(): Promise<Pick<SecurityToolProbeStatus, "status" | "version">> {
  // Candidate binary names / absolute paths to check in order.
  // Absolute paths handle daemon environments (PM2, systemd, launchd) where
  // /opt/homebrew/bin (macOS) or /usr/local/bin (Linux) may not be on PATH.
  const candidates =
    process.platform === "win32"
      ? ["nuclei.exe", "C:\\ProgramData\\chocolatey\\bin\\nuclei.exe"]
      : [
          "nuclei",
          "/opt/homebrew/bin/nuclei",   // macOS (Apple Silicon / Homebrew)
          "/usr/local/bin/nuclei",       // macOS (Intel) / Linux
          "/usr/bin/nuclei",             // Linux (apt/dnf package)
          `${process.env["HOME"] ?? ""}/go/bin/nuclei`, // go install
        ];

  for (const cmd of candidates) {
    try {
      const { stdout } = await execFileAsync(cmd, ["-version"], { timeout: 4000 });
      const m = stdout.match(/Nuclei Engine Version:\s*v?([\d.]+)/i);
      const version = m?.[1] ?? stdout.split("\n")[0]?.trim() ?? "installed";
      return { status: "running", version };
    } catch { /* try next candidate */ }
  }
  return { status: "not_installed", version: null };
}

// ── Prerequisite probes ───────────────────────────────────────────────────────

async function detectPodman(): Promise<{ available: boolean; version: string | null }> {
  try {
    const { stdout } = await execFileAsync("podman", ["--version"], { timeout: 4000 });
    const m = stdout.match(/podman version\s+([\d.]+)/i);
    return { available: true, version: m?.[1] ?? stdout.trim() };
  } catch {
    return { available: false, version: null };
  }
}

async function detectPython(): Promise<{ available: boolean; version: string | null }> {
  const candidates =
    process.platform === "win32"
      ? ["python", "python3"]
      : [
          "python3", "python",
          "/opt/homebrew/bin/python3",
          "/usr/local/bin/python3",
          "/usr/bin/python3",
        ];
  for (const cmd of candidates) {
    try {
      const { stdout } = await execFileAsync(cmd, ["--version"], { timeout: 4000 });
      const m = (stdout + "").match(/Python\s+([\d.]+)/i);
      if (m?.[1]) return { available: true, version: m[1] };
    } catch { /* try next */ }
  }
  return { available: false, version: null };
}

async function detectNodeJs(): Promise<{ available: boolean; version: string | null }> {
  try {
    const { stdout } = await execFileAsync("node", ["--version"], { timeout: 4000 });
    const m = stdout.trim().match(/^v?([\d.]+)/);
    return { available: true, version: m?.[1] ?? stdout.trim() };
  } catch {
    return { available: false, version: null };
  }
}

async function detectTesseract(): Promise<{ available: boolean; version: string | null }> {
  const candidates =
    process.platform === "win32"
      ? ["tesseract"]
      : [
          "tesseract",
          "/opt/homebrew/bin/tesseract",
          "/usr/local/bin/tesseract",
          "/usr/bin/tesseract",
        ];
  for (const cmd of candidates) {
    try {
      // Tesseract prints version to stderr on some platforms
      const result = await execFileAsync(cmd, ["--version"], {
        timeout: 4000,
      }).catch((e: NodeJS.ErrnoException & { stdout?: string; stderr?: string }) => ({
        stdout: e.stdout ?? "",
        stderr: e.stderr ?? "",
      }));
      const raw = (result.stdout ?? "") + (result.stderr ?? "");
      const m = raw.match(/tesseract\s+([\d.]+)/i);
      if (m || raw.toLowerCase().includes("tesseract")) {
        return { available: true, version: m?.[1] ?? "installed" };
      }
    } catch { /* try next */ }
  }
  return { available: false, version: null };
}

function prereqInstallHint(id: PrereqId, os: OsType): string | null {
  const hints: Record<PrereqId, Partial<Record<OsType, string>>> = {
    podman: {
      darwin: "brew install podman && podman machine init && podman machine start",
      linux:  "sudo apt-get install -y podman  # or: sudo dnf install -y podman",
      win32:  "Download Podman Desktop from https://podman-desktop.io",
    },
    python: {
      darwin: "brew install python@3.12",
      linux:  "sudo apt-get install -y python3.12  # or use pyenv",
      win32:  "winget install Python.Python.3.12  # or https://www.python.org/downloads/",
    },
    nodejs: {
      darwin: "brew install node@20",
      linux:  "curl -fsSL https://deb.nodesource.com/setup_20.x | sudo bash - && sudo apt-get install -y nodejs",
      win32:  "winget install OpenJS.NodeJS.LTS  # or https://nodejs.org",
    },
    tesseract: {
      darwin: "brew install tesseract",
      linux:  "sudo apt-get install -y tesseract-ocr",
      win32:  "winget install UB-Mannheim.TesseractOCR  # or https://github.com/UB-Mannheim/tesseract",
    },
  };
  return hints[id][os] ?? null;
}

// ── Public API ────────────────────────────────────────────────────────────────

/** Probe all three security scanning tools. */
export async function probeAll(): Promise<ProbeAllResult> {
  const os = getOs();
  const env = getEnvironment();

  const [containerRuntime, zapProbe, burpProbe, nucleiProbe] = await Promise.all([
    detectContainerRuntime(),
    probeZap(),
    probeBurp(),
    probeNuclei(),
  ]);

  // In deployed mode disable auto-install — use proper provisioning instead.
  const canAutoInstall = env === "local";

  const tools: Record<SecurityToolId, SecurityToolProbeStatus> = {
    "owasp-zap": {
      toolId: "owasp-zap",
      ...zapProbe,
      url: zapProbe.status === "running" ? TOOL_DEFAULT_URLS["owasp-zap"] : null,
      autoInstallable: canAutoInstall && containerRuntime !== null,
      installMethod: containerRuntime ?? null,
      manualNote:
        containerRuntime === null
          ? "Install Podman Desktop (https://podman-desktop.io) or Docker Desktop to enable one-click ZAP setup, then re-check."
          : null,
    },
    "burp-suite": {
      toolId: "burp-suite",
      ...burpProbe,
      url: burpProbe.status === "running" ? TOOL_DEFAULT_URLS["burp-suite"] : null,
      autoInstallable: false,
      installMethod: null,
      manualNote:
        "Burp Suite Professional is a commercial tool. Launch Burp Suite and enable the REST API on port 1337: Extender → BApp Store → REST API.",
    },
    "nuclei": {
      toolId: "nuclei",
      ...nucleiProbe,
      url: null,
      autoInstallable: canAutoInstall && nucleiProbe.status !== "running" && !!NUCLEI_INSTALL[os],
      installMethod:
        nucleiProbe.status !== "running"
          ? ({ darwin: "brew", linux: "go", win32: "winget" } as Partial<Record<OsType, InstallMethod>>)[os] ?? null
          : null,
      manualNote: null,
    },
  };

  return { os, environment: env, containerRuntime, tools };
}

/** Check that all system prerequisites meet minimum version requirements. */
export async function checkSystemPrerequisites(): Promise<SystemPrerequisitesResult> {
  const os = getOs();
  const env = getEnvironment();

  const [podmanInfo, pythonInfo, nodeInfo, tesseractInfo] = await Promise.all([
    detectPodman(),
    detectPython(),
    detectNodeJs(),
    detectTesseract(),
  ]);

  const MIN_VERSIONS: Record<PrereqId, string | null> = {
    podman:    "4.0.0",
    python:    "3.10.0",
    nodejs:    "18.0.0",
    tesseract: "4.0.0",
  };

  const LABELS: Record<PrereqId, string> = {
    podman:    "Podman Desktop",
    python:    "Python 3.10+",
    nodejs:    "Node.js 18+",
    tesseract: "Tesseract OCR",
  };

  const raw: Array<{ id: PrereqId; available: boolean; version: string | null }> = [
    { id: "podman",    ...podmanInfo },
    { id: "python",    ...pythonInfo },
    { id: "nodejs",    ...nodeInfo },
    { id: "tesseract", ...tesseractInfo },
  ];

  const prerequisites: SystemPrerequisiteStatus[] = raw.map(({ id, available, version }) => {
    const min = MIN_VERSIONS[id];
    const meets = available && !!version && !!min ? meetsMin(version, min) : available;
    return {
      id,
      label: LABELS[id],
      available,
      version,
      meetsMinVersion: meets,
      minVersion: min,
      installHint: !available ? prereqInstallHint(id, os) : null,
    };
  });

  return {
    os,
    environment: env,
    prerequisites,
    allMet: prerequisites.every((p) => p.meetsMinVersion),
  };
}

// ── Install / launch tool ─────────────────────────────────────────────────────

/**
 * Run the allowlisted launch/install command for a security tool.
 * Streams stdout/stderr lines through the returned EventEmitter.
 *
 * Events:
 *  `data`  — string line of output
 *  `exit`  — { code, success, error? }
 */
export function installTool(toolId: SecurityToolId): EventEmitter {
  const emitter = new EventEmitter();

  setImmediate(async () => {
    if (!ALLOWED_TOOL_IDS.has(toolId)) {
      emitter.emit("exit", { code: 1, success: false, error: "Unknown tool ID" });
      return;
    }

    if (process.env["NODE_ENV"] === "production") {
      emitter.emit("exit", { code: 1, success: false, error: "Auto-install not permitted in production" });
      return;
    }

    const os = getOs();

    if (toolId === "owasp-zap") {
      const runtime = await detectContainerRuntime();
      if (!runtime) {
        emitter.emit("exit", {
          code: 1,
          success: false,
          error: "No container runtime found. Install Podman Desktop from https://podman-desktop.io",
        });
        return;
      }

      const already = await isZapContainerRunning(runtime);
      if (already) {
        emitter.emit("data", "ZAP daemon container is already running.");
        emitter.emit("exit", { code: 0, success: true });
        return;
      }

      // Remove any stopped/crashed container occupying the name before re-launching
      await removeStaleZapContainer(runtime);
      runCommand([runtime, ...ZAP_CONTAINER_ARGS], emitter);
    } else if (toolId === "nuclei") {
      const cmd = NUCLEI_INSTALL[os];
      if (!cmd || cmd.length === 0) {
        emitter.emit("exit", {
          code: 1,
          success: false,
          error: `No auto-install available for nuclei on ${os}`,
        });
        return;
      }
      runCommand([...cmd], emitter);
    } else {
      emitter.emit("exit", { code: 1, success: false, error: "No auto-install available for this tool" });
    }
  });

  return emitter;
}

// ── Shared spawn helper ───────────────────────────────────────────────────────

function runCommand(cmdArr: readonly string[], emitter: EventEmitter): void {
  const [cmd, ...args] = cmdArr;
  if (!cmd) {
    emitter.emit("exit", { code: 1, success: false, error: "Empty command" });
    return;
  }
  emitter.emit("data", `Running: ${cmd} ${args.join(" ")}`);

  const child = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"] as const });

  child.stdout.on("data", (buf: Buffer) => {
    String(buf).split("\n").filter(Boolean).forEach((line) => emitter.emit("data", line));
  });
  child.stderr.on("data", (buf: Buffer) => {
    String(buf).split("\n").filter(Boolean).forEach((line) => emitter.emit("data", line));
  });
  child.on("close", (code) => {
    emitter.emit("exit", { code: code ?? 1, success: code === 0 });
  });
  child.on("error", (err) => {
    emitter.emit("data", `Error: ${err.message}`);
    emitter.emit("exit", { code: 1, success: false, error: err.message });
  });
}
