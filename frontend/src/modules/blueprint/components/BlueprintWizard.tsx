"use client";

import { useState, useEffect, useCallback } from "react";
import Image from "next/image";
import {
  FileCode2, Check, ChevronRight, ChevronLeft, Copy, Download, Loader2,
  Eye, Server, Layout, Database, Layers, Sparkles, Package, X, FileText,
  ChevronDown, BarChart3, Code, FileArchive,
} from "lucide-react";
import {
  getConfiguredLLMProviders,
  type ConfiguredProvider,
} from "@/modules/integrations/services/integration.service";
import { getAgentIcon } from "@/modules/agent/agent-icons";
import zensarLogo from "@/assets/zensar_logo_wht.png";
import { cn } from "@/lib/utils";
import type { BlueprintRequest, BlueprintResponse, BlueprintFile, DepthLevel } from "@/modules/blueprint/types";
import { DEFAULT_BLUEPRINT_REQUEST } from "@/modules/blueprint/types";
import {
  fetchAgentInventory,
  generateBlueprint,
  copyToClipboard,
  downloadMarkdown,
  downloadPackage,
  downloadSingleFile,
} from "@/modules/blueprint/services/blueprint.service";

const AGENT_LABELS: Record<string, string> = {
  deepspeci: "DeepSpeci",
  casegeni: "CaseGeni",
  "auto-playpilot": "Auto-PlayPilot",
  "secure-xi": "Secure-Xi",
  "perf-xi": "Perf-Xi",
  "accessibility-intelligence": "Accessibility",
  "game-xi": "Game-Xi",
  knowledge: "Knowledge Base",
  "defect-intelligence": "Defect Intelligence",
  "predictive-intelligence": "Predictive Intelligence",
  "test-optimization": "Test Optimization",
  "knowledge-graph": "Knowledge Graph",
};

const DEPTH_INFO: Record<DepthLevel, { label: string; desc: string; icon: string }> = {
  lite: { label: "Lite", desc: "Entry points & configs (~30k tokens)", icon: "⚡" },
  standard: { label: "Standard", desc: "Services, rules, components (~80k tokens)", icon: "📦" },
  full: { label: "Full", desc: "Every file, no truncation (~200k+)", icon: "🔬" },
};

const STEPS = ["Select Agents", "Options", "Generate", "Package"];

export default function BlueprintWizard() {
  const [step, setStep] = useState(0);
  const [inventory, setInventory] = useState<Record<string, { id: string; configFiles: string[]; ruleFiles: string[] }>>({});
  const [request, setRequest] = useState<BlueprintRequest>(DEFAULT_BLUEPRINT_REQUEST);
  const [result, setResult] = useState<BlueprintResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [viewingFile, setViewingFile] = useState<BlueprintFile | null>(null);
  const [llmProviders, setLlmProviders] = useState<ConfiguredProvider[]>([]);
  const [selectedProvider, setSelectedProvider] = useState("");
  const [selectedModel, setSelectedModel] = useState("");

  useEffect(() => {
    fetchAgentInventory().then((inv) => {
      setInventory(inv);
    });
    const providers = getConfiguredLLMProviders();
    setLlmProviders(providers);
    if (providers.length > 0) {
      setSelectedProvider(providers[0].providerId);
      setSelectedModel(providers[0].defaultModel);
    }
  }, []);

  const toggleAgent = useCallback((id: string) => {
    setRequest((r) => ({
      ...r,
      agents: r.agents.includes(id) ? r.agents.filter((a) => a !== id) : [...r.agents, id],
    }));
  }, []);

  const handleGenerate = async () => {
    setLoading(true);
    try {
      let req = { ...request };
      if (req.polishWithLLM) {
        const provider = llmProviders.find((p) => p.providerId === selectedProvider);
        if (provider) {
          // Raw keys no longer flow through the browser — the blueprint BFF
          // resolves credentials server-side via the backend's stored config.
          req = { ...req, llmProvider: provider.providerId, llmModel: selectedModel, llmEndpoint: provider.endpoint };
        } else {
          req = { ...req, polishWithLLM: false };
        }
      }
      const res = await generateBlueprint(req);
      setResult(res);
      setStep(3);
    } finally {
      setLoading(false);
    }
  };

  const handleCopyFile = (file: BlueprintFile) => {
    copyToClipboard(file.content);
    setCopiedId(file.id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  return (
    <div className="mx-auto max-w-5xl space-y-8 p-6">
      {/* Header */}
      <div>
        <h1 className="flex items-center gap-3 text-2xl font-bold">
          <FileCode2 className="h-7 w-7 text-violet-500" />
          Blueprint Generator
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Generate prompt packages from the live codebase to recreate or extend this application.
        </p>
      </div>

      {/* Stepper */}
      <div className="flex items-center gap-2">
        {STEPS.map((label, i) => (
          <div key={label} className="flex items-center gap-2">
            <button
              onClick={() => i <= (result ? 3 : 2) && setStep(i)}
              className={cn(
                "flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-medium transition-colors",
                step === i ? "bg-violet-600 text-white"
                  : i < step ? "bg-violet-100 text-violet-700 dark:bg-violet-900/30 dark:text-violet-300"
                  : "bg-muted text-muted-foreground"
              )}
            >
              {i < step ? <Check className="h-3 w-3" /> : <span>{i + 1}</span>}
              {label}
            </button>
            {i < STEPS.length - 1 && <ChevronRight className="h-4 w-4 text-muted-foreground" />}
          </div>
        ))}
      </div>

      {/* ── Step 0: Agent Selection ── */}
      {step === 0 && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold">Select Agents</h2>
            <button
              onClick={() => setRequest((r) => ({ ...r, agents: r.agents.length === Object.keys(inventory).length ? [] : Object.keys(inventory) }))}
              className="text-xs text-violet-600 hover:underline"
            >
              {request.agents.length === Object.keys(inventory).length ? "Deselect All" : "Select All"}
            </button>
          </div>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
            {Object.keys(inventory).map((id) => {
              const selected = request.agents.includes(id);
              const info = inventory[id];
              const { Icon: AgentIcon, gradient, iconColor, solidBg } = getAgentIcon(id);
              return (
                <button key={id} onClick={() => toggleAgent(id)}
                  className={cn(
                    "group relative flex flex-col gap-3 rounded-xl border-2 p-5 text-left transition-all",
                    selected
                      ? "border-primary bg-primary/5 ring-2 ring-primary/30 shadow-md"
                      : "border-border bg-card hover:border-primary/50 hover:shadow-lg"
                  )}
                >
                  {/* Selected badge */}
                  {selected && (
                    <div className="absolute top-3 right-3">
                      <span className="flex h-5 w-5 items-center justify-center rounded-full bg-primary text-white">
                        <Check className="h-3 w-3" />
                      </span>
                    </div>
                  )}
                  {/* Agent Icon — matches QI Foundry AgentCard style */}
                  <div className={cn(
                    "flex h-14 w-14 items-center justify-center rounded-xl bg-gradient-to-br shadow-sm transition-transform group-hover:scale-105",
                    gradient
                  )}>
                    <AgentIcon className="h-7 w-7 text-white" />
                  </div>
                  <div>
                    <div className="text-sm font-semibold text-foreground">{AGENT_LABELS[id] ?? id}</div>
                    <div className="text-[11px] text-muted-foreground mt-0.5">
                      {info?.configFiles?.length ?? 0} configs · {info?.ruleFiles?.length ?? 0} rules
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
          <div className="flex justify-end">
            <button onClick={() => setStep(1)} disabled={request.agents.length === 0}
              className="flex items-center gap-2 rounded-lg bg-violet-600 px-5 py-2 text-sm font-medium text-white hover:bg-violet-700 disabled:opacity-40">
              Next <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* ── Step 1: Options ── */}
      {step === 1 && (
        <div className="space-y-6">
          <h2 className="text-lg font-semibold">Depth & Options</h2>

          {/* Export Mode Toggle */}
          <div>
            <label className="mb-2 block text-xs font-semibold uppercase tracking-wider text-muted-foreground">Export Mode</label>
            <div className="grid grid-cols-2 gap-3">
              <button onClick={() => setRequest((r) => ({ ...r, exportMode: 'prompt' }))}
                className={cn("flex items-center gap-3 rounded-xl border-2 p-4 text-left transition-all",
                  request.exportMode === 'prompt' ? "border-violet-500 bg-violet-50 dark:bg-violet-900/20 ring-2 ring-violet-300" : "border-border hover:border-violet-300"
                )}
              >
                <FileText className={cn("h-6 w-6", request.exportMode === 'prompt' ? "text-violet-600" : "text-muted-foreground")} />
                <div>
                  <div className="text-sm font-semibold">📝 Prompt Package</div>
                  <div className="text-[11px] text-muted-foreground">LLM-ready prompts describing how to build each agent. For feeding to AI to recreate.</div>
                </div>
                {request.exportMode === 'prompt' && <Check className="ml-auto h-4 w-4 text-violet-600" />}
              </button>
              <button onClick={() => setRequest((r) => ({ ...r, exportMode: 'code' }))}
                className={cn("flex items-center gap-3 rounded-xl border-2 p-4 text-left transition-all",
                  request.exportMode === 'code' ? "border-emerald-500 bg-emerald-50 dark:bg-emerald-900/20 ring-2 ring-emerald-300" : "border-border hover:border-emerald-300"
                )}
              >
                <Code className={cn("h-6 w-6", request.exportMode === 'code' ? "text-emerald-600" : "text-muted-foreground")} />
                <div>
                  <div className="text-sm font-semibold">📦 Full Agent Pack</div>
                  <div className="text-[11px] text-muted-foreground">Export actual source code — frontend routes, modules, backend APIs, configs. A portable code bundle.</div>
                </div>
                {request.exportMode === 'code' && <Check className="ml-auto h-4 w-4 text-emerald-600" />}
              </button>
            </div>
          </div>

          {/* Depth — only for prompt mode */}
          {request.exportMode === 'prompt' && (
          <div>
            <h3 className="text-sm font-medium mb-2">Depth</h3>
            <div className="grid grid-cols-3 gap-3">
            {(["lite", "standard", "full"] as const).map((d) => (
              <button key={d} onClick={() => setRequest((r) => ({ ...r, depth: d }))}
                className={cn("flex flex-col gap-1 rounded-xl border p-4 text-left transition-all",
                  request.depth === d ? "border-violet-500 bg-violet-50 dark:bg-violet-900/20" : "border-border hover:border-violet-300"
                )}
              >
                <span className="text-lg">{DEPTH_INFO[d].icon}</span>
                <span className="text-sm font-semibold">{DEPTH_INFO[d].label}</span>
                <span className="text-[11px] text-muted-foreground">{DEPTH_INFO[d].desc}</span>
              </button>
            ))}
            </div>
          </div>
          )}

          {/* Include toggles — visible in both modes */}
          <div>
            {request.exportMode === 'code' && (
              <p className="text-xs text-muted-foreground mb-3">Select which layers to include in the code export:</p>
            )}
            <div className="grid grid-cols-2 gap-3">
            {([
              { key: "includeUI" as const, label: "UI Components & Design", icon: Layout },
              { key: "includeBackend" as const, label: "Backend Code", icon: Server },
              { key: "includeInfra" as const, label: "Infrastructure", icon: Layers },
              { key: "includeDataModels" as const, label: "Data Models & Deps", icon: Database },
            ]).map(({ key, label, icon: Icon }) => (
              <button key={key} onClick={() => setRequest((r) => ({ ...r, [key]: !r[key] }))}
                className={cn("flex items-center gap-3 rounded-xl border p-4 transition-all",
                  request[key] ? "border-violet-500 bg-violet-50 dark:bg-violet-900/20" : "border-border hover:border-violet-300"
                )}
              >
                <Icon className={cn("h-5 w-5", request[key] ? "text-violet-600" : "text-muted-foreground")} />
                <span className="text-sm font-medium">{label}</span>
                {request[key] && <Check className="ml-auto h-4 w-4 text-violet-600" />}
              </button>
            ))}
            </div>
          </div>

          {/* LLM Polish — only for prompt mode */}
          {request.exportMode === 'prompt' && (
          <button onClick={() => setRequest((r) => ({ ...r, polishWithLLM: !r.polishWithLLM }))}
            className={cn("flex w-full items-center gap-3 rounded-xl border p-4 transition-all",
              request.polishWithLLM ? "border-amber-500 bg-amber-50 dark:bg-amber-900/20" : "border-border hover:border-amber-300"
            )}
          >
            <Sparkles className={cn("h-5 w-5", request.polishWithLLM ? "text-amber-600" : "text-muted-foreground")} />
            <div className="text-left">
              <span className="text-sm font-medium">Polish with LLM</span>
              <p className="text-[11px] text-muted-foreground">
                Each module prompt polished individually by your LLM.
                {llmProviders.length === 0 && <span className="ml-1 text-red-500">⚠ No LLM configured.</span>}
              </p>
            </div>
            {request.polishWithLLM && <Check className="ml-auto h-4 w-4 text-amber-600" />}
          </button>
          )}

          {request.polishWithLLM && request.exportMode === 'prompt' && llmProviders.length > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50/50 dark:bg-amber-900/10 p-4 space-y-3">
              <div className="text-sm font-medium">Select Provider & Model</div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-muted-foreground">Provider</label>
                  <select value={selectedProvider}
                    onChange={(e) => { setSelectedProvider(e.target.value); const p = llmProviders.find((x) => x.providerId === e.target.value); if (p) setSelectedModel(p.defaultModel); }}
                    className="w-full rounded-lg border bg-background px-3 py-2 text-sm"
                  >
                    {llmProviders.map((p) => <option key={p.providerId} value={p.providerId}>{p.providerName}</option>)}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-muted-foreground">Model</label>
                  <select value={selectedModel} onChange={(e) => setSelectedModel(e.target.value)}
                    className="w-full rounded-lg border bg-background px-3 py-2 text-sm"
                  >
                    {(llmProviders.find((p) => p.providerId === selectedProvider)?.availableModels ?? []).map((m) => <option key={m} value={m}>{m}</option>)}
                  </select>
                </div>
              </div>
            </div>
          )}

          <div className="flex justify-between">
            <button onClick={() => setStep(0)} className="flex items-center gap-2 rounded-lg border px-5 py-2 text-sm hover:bg-muted">
              <ChevronLeft className="h-4 w-4" /> Back
            </button>
            <button onClick={() => setStep(2)} className="flex items-center gap-2 rounded-lg bg-violet-600 px-5 py-2 text-sm font-medium text-white hover:bg-violet-700">
              Next <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* ── Step 2: Review & Generate ── */}
      {step === 2 && (
        <div className="space-y-6">
          <h2 className="text-lg font-semibold">Review & Generate</h2>

          <div className="rounded-xl border bg-muted/30 p-6 space-y-3">
            <div className="text-sm"><strong>Export Mode:</strong> {request.exportMode === 'code' ? '📦 Full Agent Pack (source code)' : '📝 Prompt Package (LLM-ready)'}</div>
            <div className="text-sm"><strong>Agents:</strong> {request.agents.map((a) => AGENT_LABELS[a] ?? a).join(", ")}</div>
            {request.exportMode === 'prompt' && <div className="text-sm"><strong>Depth:</strong> {DEPTH_INFO[request.depth].label}</div>}
            <div className="text-sm">
              <strong>Include:</strong>{" "}
              {[request.includeUI && "UI & Design", request.includeBackend && "Backend", request.includeInfra && "Infra", request.includeDataModels && "Data"].filter(Boolean).join(", ")}
            </div>
            <div className="text-sm">
              <strong>LLM Polish:</strong> {request.exportMode === 'code' ? 'N/A (raw code export)' : request.polishWithLLM ? `✨ Yes — ${selectedProvider} / ${selectedModel}` : "No — raw code"}
            </div>
            <div className="text-sm text-muted-foreground">
              <Package className="mr-1 inline h-4 w-4" />
              Output: Separate prompt files per module (one per agent + shared modules)
            </div>
          </div>

          <div className="flex justify-between">
            <button onClick={() => setStep(1)} className="flex items-center gap-2 rounded-lg border px-5 py-2 text-sm hover:bg-muted">
              <ChevronLeft className="h-4 w-4" /> Back
            </button>
            <button onClick={handleGenerate} disabled={loading}
              className="flex items-center gap-2 rounded-lg bg-violet-600 px-5 py-2 text-sm font-medium text-white hover:bg-violet-700 disabled:opacity-60"
            >
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : request.exportMode === 'code' ? <Code className="h-4 w-4" /> : <Package className="h-4 w-4" />}
              {loading ? (request.exportMode === 'code' ? "Exporting Code..." : "Generating Package...") : (request.exportMode === 'code' ? "Export Agent Pack" : "Generate Blueprint Package")}
            </button>
          </div>
        </div>
      )}

      {/* ── Step 3: Package — File List ── */}
      {step === 3 && result && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold">{request.exportMode === 'code' ? 'Agent Code Pack' : 'Blueprint Package'}</h2>
            <div className="flex items-center gap-3 text-sm text-muted-foreground">
              <span>{result.files.length} files</span>
              <span>·</span>
              <span>~{result.totalTokens.toLocaleString()} total tokens</span>
            </div>
          </div>

          {/* File List */}
          <div className="space-y-2">
            {result.files.map((file) => (
              <div key={file.id}
                className="flex items-center justify-between rounded-xl border bg-card p-4 transition-colors hover:bg-muted/30"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <FileText className="h-5 w-5 shrink-0 text-violet-500" />
                  <div className="min-w-0">
                    <div className="text-sm font-medium truncate">{file.title}</div>
                    <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
                      <span>{file.id}</span>
                      <span>·</span>
                      <span>{file.fileCount} source files</span>
                      <span>·</span>
                      <span>~{file.tokenEstimate.toLocaleString()} tokens</span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0 ml-3">
                  {/* View */}
                  <button onClick={() => setViewingFile(file)} title="View content" aria-label="View file content"
                    className="rounded-lg p-2 text-muted-foreground hover:bg-violet-100 hover:text-violet-700 dark:hover:bg-violet-900/50 transition-colors"
                  >
                    <Eye className="h-4 w-4" />
                  </button>
                  {/* Copy */}
                  <button onClick={() => handleCopyFile(file)} title="Copy to clipboard" aria-label="Copy file to clipboard"
                    className="rounded-lg p-2 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
                  >
                    {copiedId === file.id ? <Check className="h-4 w-4 text-green-600" /> : <Copy className="h-4 w-4" />}
                  </button>
                  {/* Download single */}
                  <button onClick={() => downloadSingleFile(file)} title="Download .md" aria-label="Download file as markdown"
                    className="rounded-lg p-2 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
                  >
                    <Download className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          {/* ── Cost & LLM Estimation ── */}
          <CostEstimation totalTokens={result.totalTokens} />

          {/* Actions */}
          <div className="flex justify-between pt-2">
            <button onClick={() => setStep(2)} className="flex items-center gap-2 rounded-lg border px-5 py-2 text-sm hover:bg-muted">
              <ChevronLeft className="h-4 w-4" /> Regenerate
            </button>
            <button onClick={() => downloadPackage(result.files, request.exportMode === 'code' ? 'agent-code-pack.md' : 'blueprint-package.md')}
              className="flex items-center gap-2 rounded-lg bg-violet-600 px-5 py-2 text-sm font-medium text-white hover:bg-violet-700"
            >
              <Download className="h-4 w-4" /> {request.exportMode === 'code' ? 'Download Code Pack' : 'Download All as Package'}
            </button>
          </div>
        </div>
      )}

      {/* ── File Viewer Modal ── */}
      {viewingFile && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm" onClick={() => setViewingFile(null)}>
          <div className="relative mx-4 flex max-h-[85vh] w-full max-w-4xl flex-col rounded-2xl border bg-card shadow-2xl" onClick={(e) => e.stopPropagation()}>
            {/* Modal Header */}
            <div className="flex items-center justify-between border-b px-6 py-4">
              <div>
                <h3 className="text-base font-semibold">{viewingFile.title}</h3>
                <p className="text-[11px] text-muted-foreground">
                  {viewingFile.id} · {viewingFile.fileCount} source files · ~{viewingFile.tokenEstimate.toLocaleString()} tokens
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button onClick={() => handleCopyFile(viewingFile)}
                  className="flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs hover:bg-muted"
                >
                  {copiedId === viewingFile.id ? <Check className="h-3.5 w-3.5 text-green-600" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedId === viewingFile.id ? "Copied" : "Copy"}
                </button>
                <button onClick={() => downloadSingleFile(viewingFile)}
                  className="flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs hover:bg-muted"
                >
                  <Download className="h-3.5 w-3.5" /> Download
                </button>
                <button onClick={() => setViewingFile(null)} className="rounded-lg p-1.5 hover:bg-muted">
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>
            {/* Modal Body */}
            <div className="flex-1 overflow-auto p-6">
              <pre className="whitespace-pre-wrap text-xs leading-relaxed font-mono">{viewingFile.content}</pre>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* ── Cost & LLM Estimation Panel ── */

const LLM_PRICING: { name: string; inputPer1M: number; outputPer1M: number; contextWindow: string; recommended: boolean; note: string }[] = [
  { name: "Claude Opus 4", inputPer1M: 15, outputPer1M: 75, contextWindow: "200K", recommended: true, note: "Best for complex full-stack code generation" },
  { name: "Claude Sonnet 4", inputPer1M: 3, outputPer1M: 15, contextWindow: "200K", recommended: true, note: "Great balance of quality and cost" },
  { name: "GPT-4o", inputPer1M: 2.5, outputPer1M: 10, contextWindow: "128K", recommended: false, note: "Good for smaller modules" },
  { name: "Gemini 2.5 Pro", inputPer1M: 1.25, outputPer1M: 10, contextWindow: "1M", recommended: true, note: "Largest context — can handle full package in one go" },
  { name: "Gemini 2.5 Flash", inputPer1M: 0.15, outputPer1M: 0.60, contextWindow: "1M", recommended: false, note: "Cheapest option, good for lite depth" },
  { name: "DeepSeek V3", inputPer1M: 0.27, outputPer1M: 1.10, contextWindow: "128K", recommended: false, note: "Budget-friendly, decent code quality" },
];

function CostEstimation({ totalTokens }: { totalTokens: number }) {
  // Assume ~3x output tokens for code generation from prompt
  const outputMultiplier = 3;
  const estimatedOutputTokens = totalTokens * outputMultiplier;

  return (
    <div className="rounded-xl border bg-gradient-to-br from-slate-50 to-slate-100 dark:from-slate-900/50 dark:to-slate-800/50 p-5 space-y-4">
      <div className="flex items-center gap-2">
        <BarChart3 className="h-5 w-5 text-violet-500" />
        <h3 className="text-sm font-semibold">Implementation Cost Estimate</h3>
      </div>

      <div className="grid grid-cols-3 gap-4">
        <div className="rounded-lg border bg-card p-3 text-center">
          <div className="text-lg font-bold text-violet-600">{totalTokens.toLocaleString()}</div>
          <div className="text-[11px] text-muted-foreground">Input Tokens (prompt)</div>
        </div>
        <div className="rounded-lg border bg-card p-3 text-center">
          <div className="text-lg font-bold text-emerald-600">~{estimatedOutputTokens.toLocaleString()}</div>
          <div className="text-[11px] text-muted-foreground">Est. Output Tokens (3× code gen)</div>
        </div>
        <div className="rounded-lg border bg-card p-3 text-center">
          <div className="text-lg font-bold text-amber-600">~{(totalTokens + estimatedOutputTokens).toLocaleString()}</div>
          <div className="text-[11px] text-muted-foreground">Total Token Usage</div>
        </div>
      </div>

      <div className="text-xs text-muted-foreground">
        💡 <strong>Tip:</strong> Feed each prompt file separately to the LLM as individual conversations.
        Start with <em>Architecture</em>, then <em>UI Design System</em>, then agent modules one by one.
      </div>

      {/* LLM Comparison Table */}
      <div className="overflow-hidden rounded-lg border">
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b bg-muted/50">
              <th className="px-3 py-2 text-left font-medium">LLM Model</th>
              <th className="px-3 py-2 text-left font-medium">Context</th>
              <th className="px-3 py-2 text-right font-medium">Est. Cost</th>
              <th className="px-3 py-2 text-left font-medium">Best For</th>
            </tr>
          </thead>
          <tbody>
            {LLM_PRICING.map((llm) => {
              const inputCost = (totalTokens / 1_000_000) * llm.inputPer1M;
              const outputCost = (estimatedOutputTokens / 1_000_000) * llm.outputPer1M;
              const totalCost = inputCost + outputCost;
              return (
                <tr key={llm.name} className={cn("border-b last:border-0", llm.recommended && "bg-violet-50/50 dark:bg-violet-900/10")}>
                  <td className="px-3 py-2 font-medium">
                    {llm.name}
                    {llm.recommended && <span className="ml-1.5 rounded bg-violet-100 px-1.5 py-0.5 text-[10px] font-semibold text-violet-700 dark:bg-violet-800 dark:text-violet-300">Recommended</span>}
                  </td>
                  <td className="px-3 py-2 text-muted-foreground">{llm.contextWindow}</td>
                  <td className="px-3 py-2 text-right font-mono font-semibold">
                    ${totalCost < 0.01 ? totalCost.toFixed(4) : totalCost.toFixed(2)}
                  </td>
                  <td className="px-3 py-2 text-muted-foreground">{llm.note}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <p className="text-[10px] text-muted-foreground">
        * Costs are estimates based on published API pricing. Actual usage depends on number of iterations, retries, and conversation turns.
        Output estimate assumes ~3× input tokens for code generation.
      </p>
    </div>
  );
}
