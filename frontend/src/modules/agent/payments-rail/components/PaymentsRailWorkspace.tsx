"use client";

/**
 * Payments Rail QE — Conversation Workspace
 *
 * Chat-first UX:
 *   • The user describes a payment flow in natural language.
 *   • First turn triggers /generate/stream → user story + scenarios appear
 *     in the right artifact pane and a summary lands in the chat.
 *   • Subsequent turns call /chat/stream and patch scenarios in place.
 *
 * All controls (regions, rails, LLM, Knowledge, attachments) sit in a slim
 * toolbar above the chat so the conversation stays the focal point.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Banknote,
  Brain,
  ChevronDown,
  ChevronRight,
  FileText,
  Globe,
  Loader2,
  Maximize2,
  Minimize2,
  Plus,
  Settings2,
  Sparkles,
  Trash2,
  Upload,
  XCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useSector } from "@/modules/sector";
import { KnowledgeBaseMultiSelect } from "@/components/knowledge/KnowledgeBaseMultiSelect";
import {
  LLMProviderModelPicker,
  getDefaultLLMPickerValue,
  type LLMPickerValue,
} from "@/components/ui/llm-provider-model-picker";
import { getConfiguredLLMProviders } from "@/modules/integrations/services/integration.service";
import { LLMStatusDot } from "@/components/ui/llm-status-dot";
import { getAgentIcon } from "../../agent-icons";
import type {
  AttachmentRef,
  ChatTranscriptMessage,
  GapAnalysis,
  PaymentsRailBackendConfig,
  PaymentsRailResult,
  RailConfidence,
  ScenarioCategory,
  SourceBasis,
  TestScenario,
  UploadResponse,
} from "../types";
import {
  cancelGenerate,
  checkPaymentsRailHealth,
  deleteAttachment,
  fetchKBProjects,
  fetchPaymentsRailConfig,
  streamChat,
  streamGenerate,
  uploadAttachment,
} from "../services/payments-rail.service";

const CATEGORY_STYLES: Record<ScenarioCategory, { label: string; cls: string }> = {
  happy_path: { label: "Happy Path", cls: "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300" },
  negative:   { label: "Negative",   cls: "bg-rose-100 text-rose-700 dark:bg-rose-900/30 dark:text-rose-300" },
  boundary:   { label: "Boundary",   cls: "bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300" },
  regulatory: { label: "Regulatory", cls: "bg-violet-100 text-violet-700 dark:bg-violet-900/30 dark:text-violet-300" },
  operational:{ label: "Operational",cls: "bg-sky-100 text-sky-700 dark:bg-sky-900/30 dark:text-sky-300" },
};

const REGION_LABELS: Record<string, string> = { SA: "SA", US: "US" };

/** Friendly progress messages keyed by backend stage name. */
const STAGE_MESSAGES: Record<string, string> = {
  context_gathered: "Analysing your brief…",
  story_drafted:    "Drafting the user story…",
  scenarios_generated: "Building test scenarios…",
  kb_retrieved:     "Pulling knowledge base context…",
  enriching:        "Cooking up the details with AI…",
  enriched:         "Polishing Given / When / Then…",
  gap_analysis:     "Comparing against your existing tests…",
};

interface ChatTurn {
  id: string;
  role: "user" | "assistant";
  content: string;
  /** Optional inline summary card for an assistant turn. */
  summary?: {
    storyTitle?: string;
    scenarioCount?: number;
    gapStats?: GapAnalysis["stats"];
  };
  busy?: boolean;
}

export function PaymentsRailWorkspace() {
  const icon = getAgentIcon("payments-rail");
  const { sectorConfig } = useSector();

  // ─── Service state ─────────────────────────────────────────────────────
  const [healthy, setHealthy] = useState<boolean | null>(null);
  const [config, setConfig] = useState<PaymentsRailBackendConfig | null>(null);

  // ─── Toolbar inputs ────────────────────────────────────────────────────
  // Regions are single-select — they drive the rail list, so mixing two
  // regions would produce an incoherent set of rails.
  const [selectedRegion, setSelectedRegion] = useState<string>("SA");
  const selectedRegions = useMemo(() => [selectedRegion], [selectedRegion]);
  const [selectedRails, setSelectedRails] = useState<string[]>(["EFT"]);
  // Lazy initializer so we read localStorage only on first render. Returns
  // an empty shape during SSR/no-providers; the mount effect re-resolves it.
  const [llmPicker, setLlmPickerRaw] = useState<LLMPickerValue>(
    () => getDefaultLLMPickerValue() ?? { providerId: "", model: "", temperature: 0.3 },
  );
  // Always keep `providerId` populated so the health hook actually runs.
  // The shared picker resolves `currentProvider = providers[0]` for display
  // purposes but does NOT propagate that fallback back through onChange.
  const setLlmPicker = (next: LLMPickerValue) => {
    if (!next.providerId) {
      const providers = getConfiguredLLMProviders();
      if (providers.length > 0) {
        next = {
          ...next,
          providerId: providers[0].providerId,
          model: next.model || providers[0].defaultModel,
        };
      }
    }
    setLlmPickerRaw(next);
  };
  const useLLM = Boolean(llmPicker.providerId && llmPicker.model);
  const [kbProjectIds, setKbProjectIds] = useState<string[]>([]);
  const [showKnowledge, setShowKnowledge] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showLLM, setShowLLM] = useState(false);
  const knowledgePanelRef = useRef<HTMLDivElement | null>(null);
  const settingsPanelRef = useRef<HTMLDivElement | null>(null);
  const llmPanelRef = useRef<HTMLDivElement | null>(null);

  // ─── Attachments ───────────────────────────────────────────────────────
  const [attachments, setAttachments] = useState<UploadResponse[]>([]);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // ─── Conversation state ────────────────────────────────────────────────
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [generateController, setGenerateController] = useState<AbortController | null>(null);
  const [chatController, setChatController] = useState<AbortController | null>(null);
  const [taskId, setTaskId] = useState<string | null>(null);

  // ─── Result state ──────────────────────────────────────────────────────
  const [result, setResult] = useState<PaymentsRailResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [artifactExpanded, setArtifactExpanded] = useState(false);

  const scrollRef = useRef<HTMLDivElement | null>(null);

  // ─── Effects ───────────────────────────────────────────────────────────
  useEffect(() => {
    checkPaymentsRailHealth().then(setHealthy);
    fetchPaymentsRailConfig().then(setConfig);
    // On client mount, backfill from localStorage. During SSR/hydration the
    // initializer ran with no providers; this is our chance to recover.
    if (!llmPicker.providerId) {
      const def = getDefaultLLMPickerValue();
      if (def) setLlmPickerRaw(def);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [turns, busy]);

  useEffect(() => {
    if (!showKnowledge && !showSettings && !showLLM) return;
    const onClick = (e: MouseEvent) => {
      if (showKnowledge && knowledgePanelRef.current && !knowledgePanelRef.current.contains(e.target as Node)) {
        setShowKnowledge(false);
      }
      if (showSettings && settingsPanelRef.current && !settingsPanelRef.current.contains(e.target as Node)) {
        setShowSettings(false);
      }
      if (showLLM && llmPanelRef.current && !llmPanelRef.current.contains(e.target as Node)) {
        setShowLLM(false);
      }
    };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, [showKnowledge, showSettings, showLLM]);

  const allRegions = config?.regions ?? ["SA", "US"];

  // Rails available given the currently-selected regions. If no regions are
  // selected (edge case) or the map is missing, fall back to the full union.
  const availableRails = useMemo<string[]>(() => {
    const railsByRegion = config?.rails_by_region ?? {};
    if (!selectedRegions.length || !Object.keys(railsByRegion).length) {
      return config?.rails ?? ["EFT", "RTC", "FedNow", "ACH", "SWIFT"];
    }
    const set = new Set<string>();
    for (const r of selectedRegions) {
      for (const rail of railsByRegion[r] ?? []) set.add(rail);
    }
    return Array.from(set).sort();
  }, [selectedRegions, config?.rails_by_region, config?.rails]);

  // Prune any rail selection that no longer matches the chosen regions.
  useEffect(() => {
    setSelectedRails((prev) => {
      const filtered = prev.filter((r) => availableRails.includes(r));
      if (filtered.length === prev.length) return prev;
      // Default to first available rail if nothing remains.
      if (filtered.length === 0 && availableRails.length > 0) return [availableRails[0]];
      return filtered;
    });
  }, [availableRails]);

  const toggle = (list: string[], value: string, setter: (v: string[]) => void) => {
    if (list.includes(value)) setter(list.filter((v) => v !== value));
    else setter([...list, value]);
  };

  // ─── Upload ────────────────────────────────────────────────────────────
  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploadError(null);
    setUploading(true);
    try {
      for (const f of Array.from(files)) {
        const res = await uploadAttachment(f);
        setAttachments((prev) => [...prev, res]);
      }
    } catch (err) {
      setUploadError((err as Error).message);
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const removeAttachment = async (uploadId: string) => {
    setAttachments((prev) => prev.filter((a) => a.upload_id !== uploadId));
    await deleteAttachment(uploadId);
  };

  // ─── Helpers ───────────────────────────────────────────────────────────
  const makeId = () => `t_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

  const appendTurn = (turn: ChatTurn) => setTurns((prev) => [...prev, turn]);

  const updateTurn = (id: string, patch: Partial<ChatTurn>) =>
    setTurns((prev) => prev.map((t) => (t.id === id ? { ...t, ...patch } : t)));

  // ─── Send ──────────────────────────────────────────────────────────────
  const isCasualMessage = (msg: string): boolean => {
    const lower = msg.toLowerCase().replace(/[^a-z\s]/g, "").trim();
    const greetings = [
      "hi", "hello", "hey", "howdy", "sup", "yo", "hola",
      "good morning", "good afternoon", "good evening",
      "thanks", "thank you", "thx", "cheers",
      "help", "what can you do", "who are you",
    ];
    return greetings.some((g) => lower === g || lower.startsWith(g + " "));
  };

  const onSend = () => {
    const text = input.trim();
    if (!text || busy) return;

    setError(null);
    setInput("");
    const userTurn: ChatTurn = { id: makeId(), role: "user", content: text };
    appendTurn(userTurn);

    if (!result) {
      if (isCasualMessage(text)) {
        appendTurn({
          id: makeId(),
          role: "assistant",
          content:
            "Hey there! I'm the **Payments Rail QE** assistant. " +
            "Describe a payment flow you'd like to test — for example:\n\n" +
            '> *"EFT credit transfer with KYC and sanctions screening"*\n\n' +
            "I'll generate a full set of test scenarios (happy path, negative, boundary, regulatory, and operational) for the rails and regions you've selected.",
        });
      } else {
        void runGenerate(text);
      }
    } else {
      void runChat(text);
    }
  };

  const onCancel = () => {
    generateController?.abort();
    chatController?.abort();
    if (taskId) void cancelGenerate(taskId);
    setBusy(false);
    setProgress(null);
  };

  // ─── First-turn generation ─────────────────────────────────────────────
  const runGenerate = async (prompt: string) => {
    setBusy(true);
    setProgress("Detecting context...");
    const assistantId = makeId();
    appendTurn({
      id: assistantId,
      role: "assistant",
      content: "Generating scenarios from your brief...",
      busy: true,
    });

    const attachmentRefs: AttachmentRef[] = attachments.map((a) => ({
      upload_id: a.upload_id,
      kind: "existing_test_cases",
    }));

    const ctrl = streamGenerate(
      {
        prompt,
        rails: selectedRails,
        regions: selectedRegions,
        messageFormats: [],
        compliancePacks: [],
        maxScenarios: 20,
        useLLM,
        llmProvider: llmPicker.providerId || undefined,
        llmModel: llmPicker.model || undefined,
        llmTemperature: llmPicker.temperature,
        kbProjectIds,
        attachments: attachmentRefs,
      },
      {
        onStarted: (id) => setTaskId(id),
        onProgress: (stage, _percent, detail) => {
          const msg = STAGE_MESSAGES[stage] ?? detail ?? "Working…";
          setProgress(msg);
          updateTurn(assistantId, { content: msg });
        },
        onComplete: (res) => {
          setResult(res);
          setBusy(false);
          setProgress(null);
          const ctx = res.detected_context;
          updateTurn(assistantId, {
            busy: false,
            content: [
              `Generated **${res.scenarios.length} scenarios** for **${res.user_story.title}**.`,
              `Detected rails: ${ctx.rails.join(", ") || "—"} · regions: ${ctx.regions.map((r: string) => REGION_LABELS[r] ?? r).join(", ") || "—"}.`,
              ctx.compliance_packs.length
                ? `Compliance packs in scope: ${ctx.compliance_packs.join(", ")}.`
                : "",
              res.gap_analysis
                ? `Gap vs. uploads — ${res.gap_analysis.stats.duplicate_count} duplicate, ${res.gap_analysis.stats.new_coverage_count} new, ${res.gap_analysis.stats.uncovered_count} uncovered.`
                : "",
              "Tell me what to refine — e.g. *“add a same-day ACH boundary at $25k”*, *“rewrite PR-SC-003 for a corporate tier”*, or *“cover OFAC blocking”*.",
            ]
              .filter(Boolean)
              .join("\n\n"),
            summary: {
              storyTitle: res.user_story.title,
              scenarioCount: res.scenarios.length,
              gapStats: res.gap_analysis?.stats,
            },
          });
        },
        onError: (detail) => {
          setError(detail);
          setBusy(false);
          setProgress(null);
          updateTurn(assistantId, {
            busy: false,
            content: `⚠️ Generation failed: ${detail}`,
          });
        },
        onCancelled: () => {
          setBusy(false);
          setProgress(null);
          updateTurn(assistantId, { busy: false, content: "Cancelled." });
        },
      },
    );
    setGenerateController(ctrl);
  };

  // ─── Subsequent turns ──────────────────────────────────────────────────
  const runChat = async (prompt: string) => {
    if (!result) return;
    setBusy(true);
    setProgress("Thinking...");
    const assistantId = makeId();
    appendTurn({ id: assistantId, role: "assistant", content: "Thinking…", busy: true });

    const transcript: ChatTranscriptMessage[] = [
      ...turns
        .filter((t) => !t.busy)
        .map((t) => ({ role: t.role, content: t.content }) as ChatTranscriptMessage),
      { role: "user", content: prompt },
    ];

    const ctrl = streamChat(
      {
        transcript,
        currentScenarios: result.scenarios,
        userStory: result.user_story,
        detectedContext: result.detected_context,
        uploadIds: attachments.map((a) => a.upload_id),
        kbProjectIds,
        useLLM: true,
        llmProvider: llmPicker.providerId || undefined,
        llmModel: llmPicker.model || undefined,
        llmTemperature: llmPicker.temperature,
      },
      {
        onProgress: (_s, _p, d) => {
          const msg = d ?? "Thinking…";
          setProgress(msg);
          updateTurn(assistantId, { content: msg });
        },
        onComplete: (chatResult) => {
          // Apply patches
          if (chatResult.scenario_patches?.length || chatResult.story_patch) {
            setResult((prev) => {
              if (!prev) return prev;
              let next = [...prev.scenarios];
              for (const patch of chatResult.scenario_patches ?? []) {
                if (patch.action === "remove") {
                  next = next.filter((s) => s.scenario_id !== patch.scenario_id);
                } else if (patch.action === "update" && patch.scenario) {
                  const idx = next.findIndex((s) => s.scenario_id === patch.scenario_id);
                  if (idx >= 0) next[idx] = patch.scenario;
                  else next.push(patch.scenario);
                } else if (patch.action === "add" && patch.scenario) {
                  next.push(patch.scenario);
                }
              }
              return {
                ...prev,
                scenarios: next,
                user_story: chatResult.story_patch ?? prev.user_story,
              };
            });
          }
          updateTurn(assistantId, {
            busy: false,
            content: chatResult.assistant_message || "Done.",
          });
          setBusy(false);
          setProgress(null);
        },
        onError: (detail) => {
          setError(detail);
          updateTurn(assistantId, { busy: false, content: `⚠️ ${detail}` });
          setBusy(false);
          setProgress(null);
        },
        onCancelled: () => {
          updateTurn(assistantId, { busy: false, content: "Cancelled." });
          setBusy(false);
          setProgress(null);
        },
      },
    );
    setChatController(ctrl);
  };

  // ─── Reset ─────────────────────────────────────────────────────────────
  const onReset = () => {
    setTurns([]);
    setResult(null);
    setError(null);
    setProgress(null);
  };

  // ─── Scenarios grouped ─────────────────────────────────────────────────
  const scenarioGroups = useMemo(() => {
    if (!result) return null;
    const groups: Record<ScenarioCategory, TestScenario[]> = {
      happy_path: [], negative: [], boundary: [], regulatory: [], operational: [],
    };
    for (const s of result.scenarios) groups[s.category].push(s);
    return groups;
  }, [result]);

  // ─── Render ────────────────────────────────────────────────────────────
  return (
    <div className="flex h-[calc(100vh-4rem)] flex-col">
      {/* Header */}
      <div className="flex items-center justify-between gap-4 border-b bg-card px-6 py-3">
        <div className="flex items-center gap-3">
          <div className={cn("flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br text-white shadow", icon.gradient)}>
            <Banknote className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-lg font-semibold">Payments Rail QE</h1>
            <p className="text-xs text-muted-foreground">
              Rail-aware Given/When/Then with SARB / FinSurv / OFAC / Reg E guardrails
            </p>
          </div>
          {turns.length > 0 && (
            <button
              type="button"
              onClick={onReset}
              title="New chat"
              className="ml-1 flex h-7 items-center gap-1 rounded-md border bg-background px-2 text-xs text-muted-foreground transition hover:bg-muted hover:text-foreground"
            >
              <Plus className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">New chat</span>
            </button>
          )}
        </div>
        <div className="flex items-center gap-2 text-xs">
          <span className={cn("inline-block h-2 w-2 rounded-full",
            healthy === null ? "bg-slate-400" : healthy ? "bg-emerald-500" : "bg-rose-500")} />
          <span className="text-muted-foreground">
            {healthy === null ? "Checking..." : healthy ? "Service online" : "Service offline"}
          </span>
        </div>
      </div>

      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-2 border-b bg-muted/40 px-6 py-2 text-xs">
        {/* Region — single-select */}
        <div className="flex items-center gap-1">
          <Globe className="h-3 w-3 text-muted-foreground" />
          {allRegions.map((r) => (
            <button key={r} type="button"
              onClick={() => setSelectedRegion(r)}
              disabled={busy}
              className={cn("rounded-full border px-2 py-0.5 transition",
                selectedRegion === r
                  ? "border-sky-500 bg-sky-100 text-sky-700 dark:bg-sky-900/30 dark:text-sky-300"
                  : "border-border bg-background text-muted-foreground hover:bg-muted")}>
              {REGION_LABELS[r] ?? r}
            </button>
          ))}
        </div>
        <div className="h-4 w-px bg-border" />
        {/* Rails — filtered by selected regions */}
        <div className="flex items-center gap-1">
          <span className="text-muted-foreground">Rails:</span>
          {availableRails.length === 0 ? (
            <span className="italic text-muted-foreground">Select a region first</span>
          ) : (
            availableRails.map((r) => (
              <button key={r} type="button"
                onClick={() => toggle(selectedRails, r, setSelectedRails)}
                disabled={busy}
                className={cn("rounded-full border px-2 py-0.5 transition",
                  selectedRails.includes(r)
                    ? "border-sky-500 bg-sky-100 text-sky-700 dark:bg-sky-900/30 dark:text-sky-300"
                    : "border-border bg-background text-muted-foreground hover:bg-muted")}>
                {r}
              </button>
            ))
          )}
        </div>
        <div className="ml-auto flex items-center gap-2">
          {/* LLM picker popover */}
          <div className="relative" ref={llmPanelRef}>
            <Button variant="outline" size="sm" onClick={() => setShowLLM((v) => !v)}
              disabled={busy} className="h-7 gap-1 text-xs">
              <LLMStatusDot providerId={llmPicker.providerId} model={llmPicker.model} />
              <span className="hidden sm:inline">{llmPicker.model || "Select model"}</span>
              <ChevronDown className={cn("h-3 w-3 transition", showLLM && "rotate-180")} />
            </Button>
            {showLLM && (
              <div className="absolute right-0 top-full z-50 mt-2 w-72 rounded-xl border border-border bg-card p-4 shadow-lg">
                <div className="mb-3 flex items-center gap-2 border-b pb-2 text-sm font-medium">
                  <Settings2 className="h-4 w-4 text-muted-foreground" /> AI Settings
                </div>
                <LLMProviderModelPicker value={llmPicker} onChange={setLlmPicker} />
                <p className="mt-3 border-t pt-2 text-[10px] text-muted-foreground">
                  Used to enrich scenarios and drive chat refinement.
                </p>
              </div>
            )}
          </div>
          {/* KB popover */}
          <div className="relative" ref={knowledgePanelRef}>
            <Button variant="outline" size="sm" onClick={() => setShowKnowledge((v) => !v)}
              disabled={busy} className="h-7 gap-1 text-xs">
              <Brain className="h-3 w-3 text-purple-500" />
              Knowledge
              {kbProjectIds.length > 0 && (
                <span className="rounded-full bg-purple-500 px-1.5 text-[10px] text-white">{kbProjectIds.length}</span>
              )}
              <ChevronDown className={cn("h-3 w-3 transition", showKnowledge && "rotate-180")} />
            </Button>
            {showKnowledge && (
              <div className="absolute right-0 top-full z-50 mt-2 w-[420px] space-y-2 rounded-xl border border-border bg-card p-3 shadow-lg">
                <div className="flex items-center gap-2 border-b pb-2 text-sm font-medium">
                  <Brain className="h-4 w-4 text-purple-500" /> Knowledge Bases
                </div>
                <KnowledgeBaseMultiSelect
                  selectedIds={kbProjectIds}
                  onChange={setKbProjectIds}
                  fetchProjects={fetchKBProjects}
                  filterDomains={sectorConfig?.kbDomains}
                  disabled={busy}
                />
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Body: Chat (left) + Artifacts (right) */}
      <div className="grid min-h-0 flex-1 grid-cols-12 gap-0">
        {/* CHAT */}
        <div className={cn("col-span-12 flex min-h-0 flex-col border-r", artifactExpanded ? "hidden" : "lg:col-span-7")}>
          <div ref={scrollRef} className="flex-1 overflow-y-auto px-6 py-6">
            {turns.length === 0 ? (
              <EmptyState />
            ) : (
              <div className="mx-auto max-w-3xl space-y-4">
                {turns.map((t) => (
                  <ChatBubble key={t.id} turn={t} />
                ))}
              </div>
            )}
          </div>

          {/* Composer */}
          <div className="shrink-0 border-t bg-card px-6 py-3">
            <div className="mx-auto max-w-3xl">
              <div className="relative rounded-2xl border bg-background focus-within:ring-2 focus-within:ring-sky-500">
                <textarea
                  value={input}
                  onChange={(e) => {
                    setInput(e.target.value);
                    e.target.style.height = "auto";
                    e.target.style.height = `${Math.min(e.target.scrollHeight, 160)}px`;
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); onSend(); }
                  }}
                  rows={2}
                  disabled={busy}
                  placeholder={
                    result
                      ? "Refine — e.g. 'rewrite PR-SC-003 for a corporate tier'"
                      : "Describe the payment flow to test..."
                  }
                  className="w-full resize-none rounded-2xl bg-transparent px-4 pt-2.5 pb-10 text-sm leading-relaxed focus:outline-none"
                />
                {/* Bottom toolbar inside the textarea box */}
                <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between">
                  <div className="flex items-center gap-1">
                    {/* + attach */}
                    <div className="relative" ref={settingsPanelRef}>
                      <button
                        type="button"
                        onClick={() => setShowSettings((v) => !v)}
                        disabled={busy}
                        title={attachments.length ? `${attachments.length} attachment(s)` : "Attach existing test cases"}
                        className="flex h-7 w-7 items-center justify-center rounded-lg text-muted-foreground transition hover:bg-muted disabled:opacity-50"
                      >
                        <Plus className="h-4 w-4" />
                      </button>
                      {attachments.length > 0 && (
                        <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-sky-500 px-1 text-[10px] font-medium text-white">
                          {attachments.length}
                        </span>
                      )}
                      {showSettings && (
                        <div className="absolute bottom-full left-0 z-50 mb-2 w-[360px] space-y-2 rounded-xl border border-border bg-card p-3 shadow-lg">
                          <div className="flex items-center gap-2 border-b pb-2 text-sm font-medium">
                            <Settings2 className="h-4 w-4" /> Existing test cases
                          </div>
                          <div
                            onDragOver={(e) => { e.preventDefault(); }}
                            onDrop={(e) => { e.preventDefault(); void handleFiles(e.dataTransfer.files); }}
                            onClick={() => fileInputRef.current?.click()}
                            className="flex cursor-pointer items-center justify-center gap-2 rounded-md border-2 border-dashed border-border py-3 text-xs text-muted-foreground transition hover:border-sky-500"
                          >
                            {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                            <span>{uploading ? "Uploading..." : "Drop CSV / JSON / XLSX"}</span>
                            <input ref={fileInputRef} type="file" multiple accept=".csv,.json,.xlsx"
                              className="hidden" onChange={(e) => void handleFiles(e.target.files)} />
                          </div>
                          {attachments.length > 0 && (
                            <div className="space-y-1">
                              {attachments.map((a) => (
                                <div key={a.upload_id} className="flex items-center gap-2 rounded-md border bg-muted/40 px-2 py-1 text-xs">
                                  <FileText className="h-3 w-3 text-muted-foreground" />
                                  <span className="flex-1 truncate font-medium">{a.filename}</span>
                                  <span className="text-muted-foreground">{a.test_case_count} TC</span>
                                  <button type="button" onClick={() => void removeAttachment(a.upload_id)}
                                    className="text-rose-600 hover:text-rose-700">
                                    <Trash2 className="h-3 w-3" />
                                  </button>
                                </div>
                              ))}
                            </div>
                          )}
                          {uploadError && (
                            <div className="text-xs text-rose-600">{uploadError}</div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    {busy && (
                      <button type="button" onClick={onCancel}
                        className="flex h-7 w-7 items-center justify-center rounded-lg bg-destructive text-destructive-foreground transition hover:bg-destructive/90">
                        <XCircle className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
            {error && (
              <div className="mx-auto mt-2 max-w-3xl rounded-md border border-rose-500/40 bg-rose-50 px-3 py-1.5 text-xs text-rose-700 dark:bg-rose-900/20 dark:text-rose-300">
                {error}
              </div>
            )}
          </div>
        </div>

        {/* ARTIFACTS */}
        <div className={cn("col-span-12 min-h-0 overflow-y-auto bg-muted/20 px-6 py-6", artifactExpanded ? "lg:col-span-12" : "lg:col-span-5")}>
          {!result ? (
            <ArtifactPlaceholder />
          ) : (
            <ArtifactPane
              result={result}
              groups={scenarioGroups!}
              expanded={artifactExpanded}
              onToggleExpand={() => setArtifactExpanded((v) => !v)}
            />
          )}
        </div>
      </div>
    </div>
  );
}

// ─── Sub-components ──────────────────────────────────────────────────────────

function EmptyState() {
  return (
    <div className="mx-auto max-w-2xl py-20 text-center">
      <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-gradient-to-br from-sky-500 to-indigo-500 text-white">
        <Banknote className="h-6 w-6" />
      </div>
      <h2 className="text-xl font-semibold">Describe a payment flow to test</h2>
      <p className="mt-2 text-sm text-muted-foreground">
        I&rsquo;ll generate a user story plus Given/When/Then scenarios grounded in
        the active region rules and any Knowledge Bases you select. After that
        we can iterate — add edge cases, refine scenarios, or run gap analysis
        against your existing test packs.
      </p>
      <div className="mt-6 flex flex-wrap justify-center gap-2 text-xs">
        {[
          "R50,000 cross-border EFT to Namibia",
          "Same-day ACH payroll batch of $250k",
          "PayShap retail send capped at R3,000",
          "FedNow instant transfer at $400k cap",
        ].map((s) => (
          <span key={s} className="rounded-full border border-border bg-card px-3 py-1 text-muted-foreground">
            {s}
          </span>
        ))}
      </div>
    </div>
  );
}

function ChatBubble({ turn }: { turn: ChatTurn }) {
  if (turn.role === "user") {
    return (
      <div className="flex justify-end">
        <div className="max-w-[80%] rounded-2xl bg-sky-600 px-4 py-2 text-sm text-white shadow-sm">
          {turn.content}
        </div>
      </div>
    );
  }
  return (
    <div className="flex justify-start">
      <div className="max-w-[88%] space-y-2 rounded-2xl bg-card px-4 py-3 text-sm shadow-sm">
        {turn.busy ? (
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="h-3 w-3 animate-spin" />
            <span>{turn.content}</span>
          </div>
        ) : (
          <div className="whitespace-pre-wrap leading-relaxed">{turn.content}</div>
        )}
        {turn.summary?.gapStats && (
          <div className="mt-2 grid grid-cols-3 gap-2 rounded-md border bg-muted/40 p-2 text-[11px]">
            <Stat label="Duplicates" value={turn.summary.gapStats.duplicate_count} cls="text-amber-700" />
            <Stat label="New" value={turn.summary.gapStats.new_coverage_count} cls="text-emerald-700" />
            <Stat label="Uncovered" value={turn.summary.gapStats.uncovered_count} cls="text-rose-700" />
          </div>
        )}
      </div>
    </div>
  );
}

function Stat({ label, value, cls }: { label: string; value: number; cls: string }) {
  return (
    <div className="text-center">
      <div className={cn("text-base font-semibold", cls)}>{value}</div>
      <div className="text-muted-foreground">{label}</div>
    </div>
  );
}

function ArtifactPlaceholder() {
  return (
    <div className="flex h-full items-center justify-center text-center text-xs text-muted-foreground">
      <div>
        <Sparkles className="mx-auto mb-2 h-6 w-6 text-muted-foreground/50" />
        Story and scenarios will appear here once you describe the flow.
      </div>
    </div>
  );
}

function ArtifactPane({
  result,
  groups,
  expanded,
  onToggleExpand,
}: {
  result: PaymentsRailResult;
  groups: Record<ScenarioCategory, TestScenario[]>;
  expanded: boolean;
  onToggleExpand: () => void;
}) {
  return (
    <div className={cn("space-y-4", expanded && "mx-auto max-w-5xl")}>
      {/* Expand / collapse toggle */}
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold text-muted-foreground">
          {result.scenarios.length} scenario{result.scenarios.length === 1 ? "" : "s"} generated
        </h2>
        <button
          type="button"
          onClick={onToggleExpand}
          title={expanded ? "Collapse to side panel" : "Expand to full view"}
          className="flex h-7 items-center gap-1 rounded-md border bg-background px-2 text-xs text-muted-foreground transition hover:bg-muted hover:text-foreground"
        >
          {expanded ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
          <span>{expanded ? "Collapse" : "Expand"}</span>
        </button>
      </div>

      {/* User story */}
      <div className="rounded-xl border bg-card p-4 shadow-sm">
        <div className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
          User Story · {result.user_story.id}
        </div>
        <h3 className="mt-0.5 text-base font-semibold">{result.user_story.title}</h3>
        <div className="mt-2 space-y-1 text-xs">
          <div><span className="text-muted-foreground">As a </span><span className="font-medium">{result.user_story.as_a}</span></div>
          <div><span className="text-muted-foreground">I want </span><span className="font-medium">{result.user_story.i_want}</span></div>
          <div><span className="text-muted-foreground">So that </span><span className="font-medium">{result.user_story.so_that}</span></div>
        </div>
        {result.user_story.acceptance_criteria.length > 0 && (
          <ul className="mt-2 list-inside list-disc space-y-0.5 text-xs">
            {result.user_story.acceptance_criteria.map((c, i) => (<li key={i}>{c}</li>))}
          </ul>
        )}
      </div>

      {/* Context chips */}
      <div className="flex flex-wrap items-center gap-1 rounded-xl border bg-card px-3 py-2 text-[11px] shadow-sm">
        <span className="font-medium text-muted-foreground">Detected:</span>
        {result.detected_context.rails.map((r) => (
          <span key={`rl-${r}`} className="rounded-full bg-sky-100 px-2 py-0.5 text-sky-700 dark:bg-sky-900/30 dark:text-sky-300">{r}</span>
        ))}
        {result.detected_context.regions.map((r) => (
          <span key={`rg-${r}`} className="rounded-full bg-slate-100 px-2 py-0.5 text-slate-700 dark:bg-slate-800 dark:text-slate-300">{REGION_LABELS[r] ?? r}</span>
        ))}
        {result.detected_context.compliance_packs.map((p) => (
          <span key={`cp-${p}`} className="rounded-full bg-violet-100 px-2 py-0.5 text-violet-700 dark:bg-violet-900/30 dark:text-violet-300">{p}</span>
        ))}
        {result.detected_context.message_formats.map((m) => (
          <span key={`mf-${m}`} className="rounded-full bg-amber-100 px-2 py-0.5 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300">{m}</span>
        ))}
      </div>

      {/* Gap analysis */}
      {result.gap_analysis && <GapAnalysisPanel gap={result.gap_analysis} />}

      {/* Scenarios */}
      {(Object.keys(groups) as ScenarioCategory[]).map((cat) =>
        groups[cat].length === 0 ? null : (
          <div key={cat} className="rounded-xl border bg-card shadow-sm">
            <div className="flex items-center justify-between border-b px-4 py-2">
              <div className="flex items-center gap-2">
                <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-medium", CATEGORY_STYLES[cat].cls)}>
                  {CATEGORY_STYLES[cat].label}
                </span>
                <span className="text-xs text-muted-foreground">
                  {groups[cat].length} scenario{groups[cat].length === 1 ? "" : "s"}
                </span>
              </div>
            </div>
            <div className="divide-y">
              {groups[cat].map((s) => (
                <details key={s.scenario_id} className="group p-3">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                        {s.scenario_id} · {s.rail} · {s.region}
                      </div>
                      <div className="mt-0.5 truncate text-sm font-medium">{s.title}</div>
                      <div className="mt-1 flex flex-wrap items-center gap-1">
                        <ConfidenceBadge confidence={s.rail_confidence} />
                        <SourceBasisBadges basis={s.source_basis} />
                      </div>
                    </div>
                    <ChevronRight className="h-4 w-4 text-muted-foreground transition group-open:rotate-90" />
                  </summary>
                  <div className="mt-2 space-y-1.5 text-xs">
                    <div><span className="font-semibold text-sky-700 dark:text-sky-400">Given </span>{s.given}</div>
                    <div><span className="font-semibold text-amber-700 dark:text-amber-400">When </span>{s.when}</div>
                    <div><span className="font-semibold text-emerald-700 dark:text-emerald-400">Then </span>{s.then}</div>
                    {s.rule_references.length > 0 && (
                      <div className="pt-1 text-[11px] text-muted-foreground">
                        <span className="font-medium">Rules: </span>{s.rule_references.join(", ")}
                      </div>
                    )}
                    {s.warnings && s.warnings.length > 0 && (
                      <div className="rounded-md border border-amber-500/40 bg-amber-50 px-2 py-1 text-[11px] text-amber-700 dark:bg-amber-900/20 dark:text-amber-300">
                        <span className="font-medium">Guardrail notes:</span>
                        <ul className="ml-3 list-disc">
                          {s.warnings.map((w, i) => (<li key={i}>{w}</li>))}
                        </ul>
                      </div>
                    )}
                  </div>
                </details>
              ))}
            </div>
          </div>
        ),
      )}
    </div>
  );
}

function GapAnalysisPanel({ gap }: { gap: GapAnalysis }) {
  const { stats } = gap;
  return (
    <details className="group rounded-xl border bg-card shadow-sm" open>
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 border-b px-4 py-2">
        <div className="flex items-center gap-2 text-sm font-medium">
          <FileText className="h-4 w-4 text-sky-500" /> Gap analysis
        </div>
        <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
          <span>{stats.duplicate_count} dup · {stats.new_coverage_count} new · {stats.uncovered_count} uncovered</span>
          <ChevronRight className="h-4 w-4 transition group-open:rotate-90" />
        </div>
      </summary>
      <div className="space-y-3 p-3 text-xs">
        <Section title={`Duplicates (${gap.duplicates.length})`} accent="text-amber-700 dark:text-amber-400">
          {gap.duplicates.length === 0 ? <Muted>No overlap detected.</Muted> : (
            <ul className="space-y-1">
              {gap.duplicates.map((d, i) => (
                <li key={i} className="rounded border border-amber-200 bg-amber-50/40 p-1.5 dark:border-amber-900/40 dark:bg-amber-900/10">
                  <div className="font-medium">{d.generated_title}</div>
                  <div className="text-muted-foreground">↔ {d.existing_title} · {(d.similarity * 100).toFixed(0)}%</div>
                </li>
              ))}
            </ul>
          )}
        </Section>
        <Section title={`New coverage (${gap.new_coverage.length})`} accent="text-emerald-700 dark:text-emerald-400">
          {gap.new_coverage.length === 0 ? <Muted>No new scenarios.</Muted> : (
            <ul className="space-y-0.5">
              {gap.new_coverage.map((n) => (
                <li key={n.scenario_id}>
                  <span className="font-mono text-[10px] text-muted-foreground">{n.scenario_id}</span> · {n.title}
                </li>
              ))}
            </ul>
          )}
        </Section>
        <Section title={`Uncovered existing (${gap.uncovered_existing.length})`} accent="text-rose-700 dark:text-rose-400">
          {gap.uncovered_existing.length === 0 ? <Muted>All uploads covered.</Muted> : (
            <ul className="space-y-0.5">
              {gap.uncovered_existing.map((u, i) => (
                <li key={i}>
                  <span className="font-medium">{u.title}</span>
                  {u.source_row != null && <span className="text-muted-foreground"> · row {u.source_row}</span>}
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>
    </details>
  );
}

function Section({ title, accent, children }: { title: string; accent: string; children: React.ReactNode }) {
  return (
    <div>
      <div className={cn("mb-1 text-[10px] font-medium uppercase tracking-wider", accent)}>{title}</div>
      {children}
    </div>
  );
}

function Muted({ children }: { children: React.ReactNode }) {
  return <div className="text-muted-foreground">{children}</div>;
}

function ConfidenceBadge({ confidence }: { confidence?: RailConfidence }) {
  if (!confidence) return null;
  const cls =
    confidence === "Confirmed" ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300"
    : confidence === "Inferred" ? "bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300"
    : "bg-rose-100 text-rose-700 dark:bg-rose-900/30 dark:text-rose-300";
  return (
    <span className={cn("rounded-full px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide", cls)} title="Rail confidence">
      Rail · {confidence}
    </span>
  );
}

function SourceBasisBadges({ basis }: { basis?: SourceBasis[] }) {
  if (!basis || basis.length === 0) return null;
  const palette: Record<SourceBasis, string> = {
    "User input": "bg-sky-100 text-sky-700 dark:bg-sky-900/30 dark:text-sky-300",
    "Static RAG": "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300",
    "Dynamic RAG": "bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-300",
    Attachment: "bg-indigo-100 text-indigo-700 dark:bg-indigo-900/30 dark:text-indigo-300",
  };
  return (
    <>
      {basis.map((b) => (
        <span key={b} className={cn("rounded-full px-2 py-0.5 text-[10px] font-medium", palette[b])} title="Source basis">
          {b}
        </span>
      ))}
    </>
  );
}
