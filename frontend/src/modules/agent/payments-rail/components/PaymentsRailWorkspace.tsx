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
  Download,
  FileSpreadsheet,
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
import ExcelJS from "exceljs";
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
  KBChunk,
  PaymentsRailBackendConfig,
  PaymentsRailResult,
  RailConfidence,
  ScenarioCategory,
  SourceBasis,
  TestScenario,
  UploadResponse,
  UserStoryOut,
} from "../types";

/** A user story together with the scenarios generated for it. */
type StoryGroup = {
  story: UserStoryOut;
  scenarios: TestScenario[];
};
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

/** Safe lookup — older scenarios or upstream LLM output may use a category
 * value outside the 5 known keys (or omit it entirely). Falling back to a
 * neutral slate badge prevents `undefined.cls` runtime crashes. */
const DEFAULT_CATEGORY_STYLE = {
  label: "Other",
  cls: "bg-slate-100 text-slate-700 dark:bg-slate-800/40 dark:text-slate-300",
};
function styleForCategory(cat: ScenarioCategory | string | undefined) {
  if (cat && (CATEGORY_STYLES as Record<string, { label: string; cls: string }>)[cat]) {
    return (CATEGORY_STYLES as Record<string, { label: string; cls: string }>)[cat];
  }
  return DEFAULT_CATEGORY_STYLE;
}

/** Defensive cleanup for acceptance-criteria lists.
 *
 * If an upstream parsing failure delivers a single AC string containing
 * multiple AC<n>: items (e.g. because the LLM JSON cleaner collapsed two
 * stories into one string), split it back into individual bullets so the
 * UI / downloads degrade gracefully instead of rendering a wall of text.
 *
 * Also trims obviously bogus content (raw JSON markers) and de-duplicates.
 */
function normalizeAcceptanceCriteria(raw: string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item !== "string") continue;
    // Drop anything that looks like the next story's raw JSON leaked in.
    const cleaned = item
      .replace(/"\s*\]\s*\}\s*,?\s*\{[^]*$/g, "") // strip "]},{..." tail
      .trim();
    if (!cleaned) continue;
    // Split on AC<n>: boundaries when multiple are concatenated.
    const parts = cleaned
      .split(/(?=\bAC\d+\s*:)/i)
      .map((p) => p.trim())
      .filter(Boolean);
    for (const p of parts) {
      // Skip pure header markers like "ACCEPTANCE CRITERIA" alone.
      if (/^acceptance\s+criteria$/i.test(p)) continue;
      if (seen.has(p)) continue;
      seen.add(p);
      out.push(p);
    }
  }
  return out;
}
const CATEGORY_ORDER: ScenarioCategory[] = [
  "happy_path", "negative", "boundary", "regulatory", "operational",
];

const REGION_LABELS: Record<string, string> = { SA: "SA", US: "US" };

/** Sample story prompts shown in the empty state — kept region-specific so
 *  the suggested briefs always align with the currently selected region. */
const REGION_SAMPLES: Record<string, string[]> = {
  SA: [
    "R50,000 cross-border EFT to Namibia",
    "PayShap retail send capped at R3,000",
    "Same-day EFT batch credit of R250,000 to multiple SA beneficiaries",
    "RTC high-value transfer of R5m with sanctions screening",
  ],
  US: [
    "FedNow instant transfer at $400k cap",
    "Same-day ACH payroll batch of $250k",
    "FedWire high-value wire of $5m with OFAC screening",
    "RTP retail send of $5,000 between consumer accounts",
  ],
};

/** Cues that strongly signal a region; used to warn the user when the prompt
 *  is region-specific but doesn't match the currently selected region. */
const REGION_CUES: Record<string, RegExp> = {
  SA: /\b(zar|rand|south\s*africa|namibia|payshap|sarb|fica|finsurv|sadc|nad)\b|(?<![a-z])r\s?\d/i,
  US: /\b(usd|dollar|dollars|united\s*states|fednow|fedwire|fed\s*wire|ach|rtp|zelle|ofac|us\s+treasury|federal\s+reserve)\b|\$\s?\d/i,
};

/** Return the region the prompt is clearly written for, or null if neutral. */
function detectPromptRegion(text: string): string | null {
  const hits = (Object.keys(REGION_CUES) as Array<keyof typeof REGION_CUES>).filter(
    (r) => REGION_CUES[r].test(text),
  );
  return hits.length === 1 ? (hits[0] as string) : null;
}

/** Friendly progress messages keyed by backend stage name. */
const STAGE_MESSAGES: Record<string, string> = {
  deepspeci:        "Refining requirements with DeepSpeci…",
  deepspeci_done:   "DeepSpeci stories ready",
  casegeni:         "Generating generic test cases with CaseGeni…",
  casegeni_done:    "CaseGeni test cases ready",
  context_gathered: "Analysing your brief…",
  story_drafted:    "Drafting the user story…",
  scenarios_generated: "Building test scenarios…",
  kb_retrieved:     "Pulling knowledge base context…",
  enriching:        "Cooking up the details with DeepSpeci and CaseGeni agents…",
  enriched:         "Polishing Given / When / Then…",
  gap_analysis:     "Comparing against your existing tests…",
};

/** Stages where the backend's `detail` already contains dynamic info
 * (counts) and is preferred over the static stage message. */
const STAGES_USING_DETAIL = new Set([
  "deepspeci_done",
  "casegeni_done",
  "context_gathered",
  "scenarios_generated",
  "kb_retrieved",
  "gap_analysis",
]);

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
  const { sector, sectorConfig } = useSector();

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
            "Hey there! I'm the **Payments Rail QE** assistant. Here's how I work:\n\n" +
            "1. You provide a scenario as input.\n" +
            "2. I generate User Stories with Acceptance Criteria using the Payments Knowledge Base (via DeepSpeci).\n" +
            "3. The Acceptance Criteria are converted into Test Scenarios covering Positive, Negative, Boundary, Regulatory, etc. (via CaseGeni).\n\n" +
            "Try a brief like *\"" + (REGION_SAMPLES[selectedRegion]?.[0] ?? "R50,000 cross-border EFT to Namibia") + "\"* to get started.",
        });
        return;
      }
      // Guard against region mismatch — e.g. user typed a SA-specific brief
      // (Namibia / R-amount) while the US region is selected.
      const promptRegion = detectPromptRegion(text);
      if (promptRegion && promptRegion !== selectedRegion) {
        appendTurn({
          id: makeId(),
          role: "assistant",
          content:
            `Your brief looks **${promptRegion}-specific**, but the active region is **${selectedRegion}**. ` +
            `Switch the region to **${promptRegion}** in the toolbar above and re-send, ` +
            `or rephrase the brief for **${selectedRegion}** ` +
            `(e.g. \"${REGION_SAMPLES[selectedRegion]?.[0] ?? "a regional payment flow"}\").`,
        });
        return;
      }
      void runGenerate(text);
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
          // For stages whose detail contains live counts (e.g. "DeepSpeci
          // returned 3 user story(ies)") we prefer the backend detail.
          const preferDetail = STAGES_USING_DETAIL.has(stage) && !!detail;
          const msg = preferDetail
            ? detail!
            : (STAGE_MESSAGES[stage] ?? detail ?? "Working…");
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
    chatController?.abort();
    setChatController(null);
    setTurns([]);
    setInput("");
    setAttachments([]);
    setResult(null);
    setError(null);
    setProgress(null);
    setBusy(false);
    // Collapse the artifact pane so the chat column reappears — otherwise
    // the chat is left hidden behind the (now empty) expanded results view.
    setArtifactExpanded(false);
  };

  // Changing the active sector swaps the entire domain context (rails,
  // KB filters, sample prompts), so the in-flight chat is no longer
  // meaningful — wipe it and return to the empty/new-chat state.
  // Skip the very first mount so we don't clear on initial sector hydration.
  const lastSectorRef = useRef<typeof sector | null>(null);
  useEffect(() => {
    if (lastSectorRef.current === null) {
      lastSectorRef.current = sector;
      return;
    }
    if (lastSectorRef.current !== sector) {
      lastSectorRef.current = sector;
      onReset();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sector]);

  // ─── Scenarios grouped by parent user story ────────────────────────────
  const scenarioGroups = useMemo<StoryGroup[] | null>(() => {
    if (!result) return null;
    const stories =
      result.user_stories && result.user_stories.length > 0
        ? result.user_stories
        : [result.user_story];

    const byStoryId = new Map<string, TestScenario[]>();
    const unassigned: TestScenario[] = [];
    for (const s of result.scenarios) {
      const key = s.upstream_story_id;
      if (key) {
        if (!byStoryId.has(key)) byStoryId.set(key, []);
        byStoryId.get(key)!.push(s);
      } else {
        unassigned.push(s);
      }
    }

    const groups: StoryGroup[] = stories.map((st) => ({
      story: st,
      scenarios: byStoryId.get(st.id) ?? [],
    }));

    // Fallback: when upstream is disabled the scenarios carry no
    // `upstream_story_id`. Single-story → put everything there.
    // Multi-story → expose orphans under a synthetic "General" group so they
    // remain visible instead of silently dumping all of them on story #1.
    if (groups.length === 1 && groups[0].scenarios.length === 0) {
      groups[0].scenarios = result.scenarios;
    } else if (unassigned.length > 0) {
      groups.push({
        story: {
          id: "__unassigned__",
          title: "General / cross-cutting scenarios",
          as_a: "payments operations specialist",
          i_want: "to cover scenarios that apply across all stories",
          so_that: "every regulatory and operational concern is exercised",
          acceptance_criteria: [],
        } as UserStoryOut,
        scenarios: unassigned,
      });
    }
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
              <EmptyState
                region={selectedRegion}
                onPickSample={(sample) => {
                  setInput(sample);
                }}
              />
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
              {/* Context strip — at-a-glance status of what will be sent */}
              <ComposerContextStrip
                region={selectedRegion}
                rails={selectedRails}
                kbCount={kbProjectIds.length}
                attachmentCount={attachments.length}
                onOpenKB={() => setShowKnowledge(true)}
                onOpenAttach={() => setShowSettings(true)}
              />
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
              <div className="mx-auto mt-1.5 flex max-w-3xl flex-wrap items-center gap-x-3 gap-y-0.5 px-1 text-[10px] text-muted-foreground">
                <span><kbd className="rounded border bg-muted px-1 font-mono text-[10px]">Enter</kbd> to send</span>
                <span><kbd className="rounded border bg-muted px-1 font-mono text-[10px]">Shift</kbd>+<kbd className="rounded border bg-muted px-1 font-mono text-[10px]">Enter</kbd> new line</span>
                <span>Attach .xlsx / .csv for gap analysis</span>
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

function EmptyState({
  region,
  onPickSample,
}: {
  region: string;
  onPickSample: (sample: string) => void;
}) {
  const samples = REGION_SAMPLES[region] ?? REGION_SAMPLES.SA;
  return (
    <div className="mx-auto max-w-2xl py-16 text-center">
      <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-gradient-to-br from-sky-500 to-indigo-500 text-white">
        <Banknote className="h-6 w-6" />
      </div>
      <h2 className="text-xl font-semibold">Describe a payment flow to test</h2>
      <p className="mt-2 text-sm text-muted-foreground">How this works:</p>
      <ol className="mx-auto mt-3 max-w-xl space-y-1.5 text-left text-sm text-muted-foreground">
        <li>
          <span className="mr-2 inline-flex h-5 w-5 items-center justify-center rounded-full bg-sky-100 text-[11px] font-semibold text-sky-700 dark:bg-sky-900/40 dark:text-sky-300">1</span>
          You provide a scenario as input.
        </li>
        <li>
          <span className="mr-2 inline-flex h-5 w-5 items-center justify-center rounded-full bg-sky-100 text-[11px] font-semibold text-sky-700 dark:bg-sky-900/40 dark:text-sky-300">2</span>
          The system generates <b>User Stories</b> with <b>Acceptance Criteria</b> using the Payments Knowledge Base (via <b>DeepSpeci</b>).
        </li>
        <li>
          <span className="mr-2 inline-flex h-5 w-5 items-center justify-center rounded-full bg-sky-100 text-[11px] font-semibold text-sky-700 dark:bg-sky-900/40 dark:text-sky-300">3</span>
          The Acceptance Criteria are converted into <b>Test Scenarios</b> covering Positive, Negative, Boundary, Regulatory, etc. (via <b>CaseGeni</b>).
        </li>
      </ol>
      <p className="mt-5 text-xs text-muted-foreground">
        Sample briefs for the <b>{REGION_LABELS[region] ?? region}</b> region — click to use:
      </p>
      <div className="mt-2 flex flex-wrap justify-center gap-2 text-xs">
        {samples.map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => onPickSample(s)}
            className="rounded-full border border-border bg-card px-3 py-1 text-muted-foreground transition hover:border-sky-400 hover:bg-sky-50 hover:text-sky-700 dark:hover:bg-sky-900/20 dark:hover:text-sky-300"
          >
            {s}
          </button>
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
  groups: StoryGroup[];
  expanded: boolean;
  onToggleExpand: () => void;
}) {
  const storyCount = groups.length;
  const scenarioCount = result.scenarios.length;
  return (
    <div className={cn("space-y-4", !expanded && "mx-auto max-w-3xl")}>
      {/* Header: title + download + expand */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-muted-foreground">Session output</h2>
        <div className="flex items-center gap-2">
          <DownloadMenu result={result} groups={groups} />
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
      </div>

      {/* Session stats — 2×2 quick view */}
      <SessionStatsCard
        storyCount={storyCount}
        scenarioCount={scenarioCount}
        railCount={result.detected_context.rails.length}
        gapStats={result.gap_analysis?.stats}
      />

      {/* Coverage breakdown */}
      <CoverageBars scenarios={result.scenarios} />

      {/* Knowledge Base Context (if used) */}
      {result.kb_chunks && result.kb_chunks.length > 0 && (
        <KnowledgeContextSection chunks={result.kb_chunks} />
      )}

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

      {/* Per-story sections (collapsible, first one open) */}
      {groups.map((g, idx) => (
        <StorySection key={g.story.id ?? idx} group={g} index={idx} defaultOpen={idx === 0} />
      ))}
    </div>
  );
}

/** Collapsible card containing one user story and all of its scenarios. */
function StorySection({
  group,
  index,
  defaultOpen,
}: {
  group: StoryGroup;
  index: number;
  defaultOpen: boolean;
}) {
  const { story, scenarios } = group;
  // Group this story's scenarios by category for visual organisation.
  // Unknown categories (e.g., from offline fallback output) bucket into
  // an `other` group so they remain visible.
  const byCat: Record<string, TestScenario[]> = {
    happy_path: [], negative: [], boundary: [], regulatory: [], operational: [],
  };
  for (const s of scenarios) {
    const key = (s.category as string) && byCat[s.category as string] !== undefined
      ? (s.category as string)
      : "other";
    if (!byCat[key]) byCat[key] = [];
    byCat[key].push(s);
  }
  const categoryKeys: string[] = [
    ...CATEGORY_ORDER,
    ...Object.keys(byCat).filter((k) => !CATEGORY_ORDER.includes(k as ScenarioCategory)),
  ];

  return (
    <details className="group rounded-xl border bg-card shadow-sm" open={defaultOpen}>
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 border-b px-4 py-3">
        <div className="min-w-0 flex-1">
          <div className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
            User Story {index + 1} · {story.id}
          </div>
          <h3 className="mt-0.5 truncate text-sm font-semibold">{story.title}</h3>
        </div>
        <span className="shrink-0 rounded-full bg-sky-100 px-2 py-0.5 text-[11px] font-medium text-sky-700 dark:bg-sky-900/30 dark:text-sky-300">
          {scenarios.length} scenario{scenarios.length === 1 ? "" : "s"}
        </span>
        <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground transition group-open:rotate-90" />
      </summary>

      <div className="space-y-3 p-4">
        {/* Story body */}
        <div className="space-y-1 rounded-lg border bg-muted/30 p-3 text-xs">
          <div><span className="text-muted-foreground">As a </span><span className="font-medium">{story.as_a}</span></div>
          <div><span className="text-muted-foreground">I want </span><span className="font-medium">{story.i_want}</span></div>
          <div><span className="text-muted-foreground">So that </span><span className="font-medium">{story.so_that}</span></div>
          {story.acceptance_criteria.length > 0 && (
            <div className="pt-1">
              <div className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">Acceptance criteria</div>
              <ul className="mt-1 list-inside list-disc space-y-0.5">
                {normalizeAcceptanceCriteria(story.acceptance_criteria).map((c, i) => (
                  <li key={i}>{c}</li>
                ))}
              </ul>
            </div>
          )}
        </div>

        {/* Scenarios for this story, grouped by category */}
        {scenarios.length === 0 ? (
          <div className="rounded-md border border-dashed bg-muted/20 px-3 py-4 text-center text-xs text-muted-foreground">
            No scenarios generated for this story.
          </div>
        ) : (
          categoryKeys.map((cat) =>
            !byCat[cat] || byCat[cat].length === 0 ? null : (
              <div key={cat} className="rounded-lg border bg-background">
                <div className="flex items-center gap-2 border-b px-3 py-1.5">
                  <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-medium", styleForCategory(cat).cls)}>
                    {styleForCategory(cat).label}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {byCat[cat].length} scenario{byCat[cat].length === 1 ? "" : "s"}
                  </span>
                </div>
                <div className="divide-y">
                  {byCat[cat].map((s) => (
                    <details key={s.scenario_id} className="group/sc p-3">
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
                        <ChevronRight className="h-4 w-4 text-muted-foreground transition group-open/sc:rotate-90" />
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
          )
        )}
      </div>
    </details>
  );
}

/** Dropdown with Word / Excel export buttons. */
function DownloadMenu({ result, groups }: { result: PaymentsRailResult; groups: StoryGroup[] }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, [open]);

  const stamp = new Date().toISOString().slice(0, 10);

  const handlers = {
    storiesWord: () => {
      downloadStoriesWord(groups, result, `payments-rail-stories-${stamp}.doc`);
      setOpen(false);
    },
    storiesExcel: () => {
      downloadStoriesExcel(groups, result, `payments-rail-stories-${stamp}.xlsx`);
      setOpen(false);
    },
    scenariosWord: () => {
      downloadScenariosWord(groups, result, `payments-rail-scenarios-${stamp}.doc`);
      setOpen(false);
    },
    scenariosExcel: () => {
      downloadScenariosExcel(groups, result, `payments-rail-scenarios-${stamp}.xlsx`);
      setOpen(false);
    },
  };

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex h-7 items-center gap-1 rounded-md border bg-background px-2 text-xs text-muted-foreground transition hover:bg-muted hover:text-foreground"
        title="Download user stories or scenarios"
      >
        <Download className="h-3.5 w-3.5" />
        <span>Download</span>
        <ChevronDown className="h-3 w-3" />
      </button>
      {open && (
        <div className="absolute right-0 z-30 mt-1 w-64 overflow-hidden rounded-md border bg-popover shadow-lg">
          <div className="border-b bg-muted/50 px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
            User Stories &amp; AC
          </div>
          <button
            type="button"
            onClick={handlers.storiesWord}
            className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs hover:bg-muted"
          >
            <FileText className="h-3.5 w-3.5 text-sky-600" />
            <span>Word document (.doc)</span>
          </button>
          <button
            type="button"
            onClick={handlers.storiesExcel}
            className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs hover:bg-muted"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600" />
            <span>Excel sheet (.xlsx)</span>
          </button>
          <div className="border-y bg-muted/50 px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
            Test Scenarios
          </div>
          <button
            type="button"
            onClick={handlers.scenariosWord}
            className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs hover:bg-muted"
          >
            <FileText className="h-3.5 w-3.5 text-sky-600" />
            <span>Word document (.doc)</span>
          </button>
          <button
            type="button"
            onClick={handlers.scenariosExcel}
            className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs hover:bg-muted"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600" />
            <span>Excel sheet (.xlsx)</span>
          </button>
        </div>
      )}
    </div>
  );
}

// ─── Download helpers ────────────────────────────────────────────────────────

function _esc(s: string | null | undefined): string {
  return String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function _wrapWordHtml(title: string, body: string): string {
  return `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">
<head><meta charset="utf-8"><title>${_esc(title)}</title></head>
<body style="font-family:Calibri,Arial,sans-serif;font-size:12px;">
${body}
</body></html>`;
}

function _contextHeaderHtml(result: PaymentsRailResult): string {
  return `<p><b>Rails:</b> ${_esc(result.detected_context.rails.join(", "))} ·
     <b>Regions:</b> ${_esc(result.detected_context.regions.join(", "))} ·
     <b>Compliance:</b> ${_esc(result.detected_context.compliance_packs.join(", "))}</p>`;
}

/** Build a stories-only Word doc and trigger download. */
function downloadStoriesWord(groups: StoryGroup[], result: PaymentsRailResult, filename: string) {
  const sections = groups
    .map((g, idx) => {
      const acList = normalizeAcceptanceCriteria(g.story.acceptance_criteria);
      const acHtml = acList.length
        ? `<ul>${acList.map((c) => `<li>${_esc(c)}</li>`).join("")}</ul>`
        : "<p><i>No acceptance criteria.</i></p>";
      return `
        <h2 style="margin-top:24px;">User Story ${idx + 1} — ${_esc(g.story.id)}: ${_esc(g.story.title)}</h2>
        <p><b>As a</b> ${_esc(g.story.as_a)}<br/><b>I want</b> ${_esc(g.story.i_want)}<br/><b>So that</b> ${_esc(g.story.so_that)}</p>
        <p><b>Acceptance criteria</b></p>
        ${acHtml}`;
    })
    .join("");

  const body = `<h1>Payments Rail QE — User Stories</h1>${_contextHeaderHtml(result)}${sections}`;
  const blob = new Blob(["\ufeff", _wrapWordHtml("Payments Rail QE — User Stories", body)], {
    type: "application/msword",
  });
  triggerDownload(blob, filename);
}

/** Build a scenarios-only Word doc and trigger download. */
function downloadScenariosWord(groups: StoryGroup[], result: PaymentsRailResult, filename: string) {
  const sections = groups
    .map((g, idx) => {
      const scenariosHtml = g.scenarios
        .map(
          (s) => `
            <div style="margin:8px 0;padding:8px;border:1px solid #ddd;border-radius:4px;">
              <div style="font-size:10px;color:#666;">${_esc(s.scenario_id)} · ${_esc(s.rail)} · ${_esc(s.region)} · ${_esc(styleForCategory(s.category).label)}</div>
              <div style="font-weight:600;margin-top:2px;">${_esc(s.title)}</div>
              <div style="margin-top:6px;font-size:12px;">
                <div><b>Given</b> ${_esc(s.given)}</div>
                <div><b>When</b> ${_esc(s.when)}</div>
                <div><b>Then</b> ${_esc(s.then)}</div>
                ${s.rule_references.length ? `<div style="margin-top:4px;font-size:11px;color:#444;"><b>Rules:</b> ${_esc(s.rule_references.join(", "))}</div>` : ""}
              </div>
            </div>`,
        )
        .join("");
      return `
        <h2 style="margin-top:24px;">Story ${idx + 1} — ${_esc(g.story.id)}: ${_esc(g.story.title)}</h2>
        <p style="font-size:11px;color:#555;">${g.scenarios.length} scenario(s)</p>
        ${scenariosHtml || "<p><i>No scenarios generated.</i></p>"}`;
    })
    .join("");

  const body = `<h1>Payments Rail QE — Test Scenarios</h1>${_contextHeaderHtml(result)}${sections}`;
  const blob = new Blob(["\ufeff", _wrapWordHtml("Payments Rail QE — Test Scenarios", body)], {
    type: "application/msword",
  });
  triggerDownload(blob, filename);
}

/** Build a stories-only xlsx workbook and trigger download. */
async function downloadStoriesExcel(groups: StoryGroup[], result: PaymentsRailResult, filename: string) {
  const wb = new ExcelJS.Workbook();

  const storyRows = groups.map((g, idx) => ({
    "#": idx + 1,
    "Story ID": g.story.id,
    Title: g.story.title,
    "As a": g.story.as_a,
    "I want": g.story.i_want,
    "So that": g.story.so_that,
    "Acceptance criteria": normalizeAcceptanceCriteria(g.story.acceptance_criteria).join("\n"),
  }));
  const storiesSheet = wb.addWorksheet("User Stories");
  if (storyRows.length > 0) {
    storiesSheet.columns = Object.keys(storyRows[0]).map((k) => ({ header: k, key: k }));
    storiesSheet.addRows(storyRows);
  }

  const ctx = result.detected_context;
  const ctxRows = [
    { Field: "Rails", Value: ctx.rails.join(", ") },
    { Field: "Regions", Value: ctx.regions.join(", ") },
    { Field: "Message formats", Value: ctx.message_formats.join(", ") },
    { Field: "Compliance packs", Value: ctx.compliance_packs.join(", ") },
    { Field: "Total user stories", Value: groups.length },
  ];
  const ctxSheet = wb.addWorksheet("Context");
  ctxSheet.columns = [
    { header: "Field", key: "Field" },
    { header: "Value", key: "Value" },
  ];
  ctxSheet.addRows(ctxRows);

  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  triggerDownload(blob, filename);
}

/** Build a scenarios-only xlsx workbook and trigger download. */
async function downloadScenariosExcel(groups: StoryGroup[], result: PaymentsRailResult, filename: string) {
  const wb = new ExcelJS.Workbook();

  const scenarioRows: Record<string, unknown>[] = [];
  for (const g of groups) {
    for (const s of g.scenarios) {
      scenarioRows.push({
        "Story ID": g.story.id,
        "Story Title": g.story.title,
        "Scenario ID": s.scenario_id,
        Title: s.title,
        Category: styleForCategory(s.category).label,
        Rail: s.rail,
        Region: s.region,
        Given: s.given,
        When: s.when,
        Then: s.then,
        "Rule References": s.rule_references.join(", "),
        Tags: s.tags.join(", "),
        "Rail Confidence": s.rail_confidence ?? "",
        "Source Basis": (s.source_basis ?? []).join(", "),
        "Upstream Test Case": s.upstream_test_case_id ?? "",
        Warnings: (s.warnings ?? []).join("; "),
      });
    }
  }
  const scenariosSheet = wb.addWorksheet("Scenarios");
  if (scenarioRows.length > 0) {
    scenariosSheet.columns = Object.keys(scenarioRows[0]).map((k) => ({ header: k, key: k }));
    scenariosSheet.addRows(scenarioRows);
  }

  const ctx = result.detected_context;
  const ctxRows = [
    { Field: "Rails", Value: ctx.rails.join(", ") },
    { Field: "Regions", Value: ctx.regions.join(", ") },
    { Field: "Message formats", Value: ctx.message_formats.join(", ") },
    { Field: "Compliance packs", Value: ctx.compliance_packs.join(", ") },
    { Field: "Total scenarios", Value: result.scenarios.length },
  ];
  const ctxSheet = wb.addWorksheet("Context");
  ctxSheet.columns = [
    { header: "Field", key: "Field" },
    { header: "Value", key: "Value" },
  ];
  ctxSheet.addRows(ctxRows);

  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  triggerDownload(blob, filename);
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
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

// ─── Context strip above composer ───────────────────────────────────────────

function KnowledgeContextSection({ chunks }: { chunks: KBChunk[] }) {
  const [isOpen, setIsOpen] = useState(false);

  if (!chunks || chunks.length === 0) return null;

  return (
    <div className="rounded-xl border bg-card shadow-sm">
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        className="flex w-full items-center justify-between px-4 py-3 text-left transition hover:bg-muted/50"
      >
        <div className="flex items-center gap-2">
          <Brain className="h-4 w-4 text-purple-500" />
          <span className="text-sm font-medium">Knowledge Base Context Used</span>
          <span className="rounded-full bg-purple-100 px-2 py-0.5 text-xs text-purple-700 dark:bg-purple-900/30 dark:text-purple-300">
            {chunks.length} chunk{chunks.length === 1 ? "" : "s"}
          </span>
        </div>
        <ChevronRight
          className={cn("h-4 w-4 text-muted-foreground transition-transform", isOpen && "rotate-90")}
        />
      </button>

      {isOpen && (
        <div className="space-y-2 border-t px-4 py-3">
          {chunks.map((chunk, idx) => (
            <div
              key={idx}
              className="rounded-lg border bg-muted/30 p-3 text-xs"
            >
              <div className="mb-1.5 flex items-center gap-2 text-[10px] text-muted-foreground">
                <span className="rounded bg-sky-100 px-1.5 py-0.5 font-mono dark:bg-sky-900/30">
                  {chunk.project_id}
                </span>
                {chunk.source && (
                  <>
                    <span>·</span>
                    <span className="truncate">{chunk.source}</span>
                  </>
                )}
                {typeof chunk.score === "number" && (
                  <>
                    <span>·</span>
                    <span className="font-medium">
                      {(chunk.score * 100).toFixed(0)}% relevance
                    </span>
                  </>
                )}
              </div>
              <div className="leading-relaxed text-foreground/90">
                {chunk.chunk.length > 400
                  ? chunk.chunk.slice(0, 400) + "…"
                  : chunk.chunk}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function ComposerContextStrip({
  region,
  rails,
  kbCount,
  attachmentCount,
  onOpenKB,
  onOpenAttach,
}: {
  region: string;
  rails: string[];
  kbCount: number;
  attachmentCount: number;
  onOpenKB: () => void;
  onOpenAttach: () => void;
}) {
  return (
    <div className="mb-2 flex flex-wrap items-center gap-1.5 text-[11px]">
      {/* Region · Rails (read-only) */}
      <span
        className="inline-flex h-6 items-center gap-1 rounded-full border border-sky-200 bg-gradient-to-r from-sky-50 to-indigo-50 px-2 leading-none text-sky-900 dark:border-sky-900/40 dark:from-sky-900/30 dark:to-indigo-900/30 dark:text-sky-100"
        title={`Region ${region} · Rails: ${rails.join(", ") || "none"}`}
      >
        <span className="h-1.5 w-1.5 rounded-full bg-sky-500" />
        <Globe className="h-3 w-3" />
        <span className="font-medium">{REGION_LABELS[region] ?? region}</span>
        <span className="opacity-60">·</span>
        <span>{rails.length === 0 ? "no rail" : rails.join(", ")}</span>
      </span>

      {/* Knowledge */}
      <button
        type="button"
        onClick={onOpenKB}
        title={kbCount > 0 ? `${kbCount} knowledge base${kbCount === 1 ? "" : "s"} selected` : "No knowledge base selected"}
        className="inline-flex h-6 items-center gap-1 rounded-full border border-sky-200 bg-gradient-to-r from-sky-50 to-indigo-50 px-2 text-[11px] leading-none text-sky-900 transition hover:from-sky-100 hover:to-indigo-100 dark:border-sky-900/40 dark:from-sky-900/30 dark:to-indigo-900/30 dark:text-sky-100 dark:hover:from-sky-900/50 dark:hover:to-indigo-900/50"
      >
        <span className={cn("h-1.5 w-1.5 rounded-full", kbCount > 0 ? "bg-emerald-500" : "bg-slate-400")} />
        <Sparkles className="h-3 w-3" />
        <span className="font-medium">
          KB · {kbCount > 0 ? `${kbCount} source${kbCount === 1 ? "" : "s"}` : "off"}
        </span>
      </button>

      {/* Attachments */}
      <button
        type="button"
        onClick={onOpenAttach}
        title={attachmentCount > 0 ? `${attachmentCount} attachment${attachmentCount === 1 ? "" : "s"}` : "No attachments"}
        className="inline-flex h-6 items-center gap-1 rounded-full border border-sky-200 bg-gradient-to-r from-sky-50 to-indigo-50 px-2 text-[11px] leading-none text-sky-900 transition hover:from-sky-100 hover:to-indigo-100 dark:border-sky-900/40 dark:from-sky-900/30 dark:to-indigo-900/30 dark:text-sky-100 dark:hover:from-sky-900/50 dark:hover:to-indigo-900/50"
      >
        <span className={cn("h-1.5 w-1.5 rounded-full", attachmentCount > 0 ? "bg-emerald-500" : "bg-slate-400")} />
        <FileText className="h-3 w-3" />
        <span className="font-medium">
          {attachmentCount > 0 ? `${attachmentCount} file${attachmentCount === 1 ? "" : "s"}` : "No files"}
        </span>
      </button>
    </div>
  );
}

// ─── Session stats card ─────────────────────────────────────────────────────

function SessionStatsCard({
  storyCount,
  scenarioCount,
  railCount,
  gapStats,
}: {
  storyCount: number;
  scenarioCount: number;
  railCount: number;
  gapStats?: GapAnalysis["stats"];
}) {
  const gapsTotal = gapStats
    ? gapStats.duplicate_count + gapStats.new_coverage_count + gapStats.uncovered_count
    : null;
  return (
    <div className="grid grid-cols-2 gap-2 rounded-xl border bg-card p-3 shadow-sm sm:grid-cols-4">
      <StatTile label="User stories" value={storyCount} accent="text-sky-700 dark:text-sky-400" />
      <StatTile label="Test scenarios" value={scenarioCount} accent="text-emerald-700 dark:text-emerald-400" />
      <StatTile
        label="Gap items"
        value={gapsTotal ?? 0}
        accent="text-amber-700 dark:text-amber-400"
        hint={gapStats ? `${gapStats.duplicate_count} dup · ${gapStats.new_coverage_count} new · ${gapStats.uncovered_count} unc` : "no upload to compare"}
      />
      <StatTile label="Rails in scope" value={railCount} accent="text-violet-700 dark:text-violet-400" />
    </div>
  );
}

function StatTile({
  label,
  value,
  accent,
  hint,
}: {
  label: string;
  value: number;
  accent: string;
  hint?: string;
}) {
  return (
    <div className="rounded-lg border bg-background px-3 py-2">
      <div className={cn("font-mono text-xl font-semibold", accent)}>{value}</div>
      <div className="text-[11px] font-medium text-muted-foreground">{label}</div>
      {hint && <div className="mt-0.5 text-[10px] text-muted-foreground/80">{hint}</div>}
    </div>
  );
}

// ─── Scenario coverage bars ─────────────────────────────────────────────────

function CoverageBars({ scenarios }: { scenarios: TestScenario[] }) {
  const counts: Record<string, number> = {};
  for (const s of scenarios) {
    const key = (s.category as string) ?? "other";
    counts[key] = (counts[key] ?? 0) + 1;
  }
  const total = scenarios.length;
  if (total === 0) return null;

  const orderedKeys: string[] = [
    ...CATEGORY_ORDER,
    ...Object.keys(counts).filter((k) => !CATEGORY_ORDER.includes(k as ScenarioCategory)),
  ];

  // Tailwind palette per category (background of bar fill).
  const fillFor = (cat: string): string => {
    switch (cat) {
      case "happy_path": return "bg-emerald-500";
      case "negative":   return "bg-rose-500";
      case "boundary":   return "bg-amber-500";
      case "regulatory": return "bg-violet-500";
      case "operational":return "bg-sky-500";
      default:           return "bg-slate-400";
    }
  };

  return (
    <div className="rounded-xl border bg-card p-3 shadow-sm">
      <div className="mb-2 flex items-center justify-between">
        <div className="text-xs font-semibold text-muted-foreground">Scenario coverage</div>
        <div className="text-[10px] text-muted-foreground">{total} total</div>
      </div>
      <div className="space-y-1.5">
        {orderedKeys.map((cat) => {
          const n = counts[cat] ?? 0;
          if (n === 0) return null;
          const pct = total > 0 ? Math.round((n / total) * 100) : 0;
          return (
            <div key={cat} className="flex items-center gap-2 text-[11px]">
              <div className="w-24 shrink-0 text-muted-foreground">{styleForCategory(cat).label}</div>
              <div className="relative h-2 flex-1 overflow-hidden rounded-full bg-muted">
                <div
                  className={cn("absolute inset-y-0 left-0 rounded-full", fillFor(cat))}
                  style={{ width: `${pct}%` }}
                />
              </div>
              <div className="w-12 shrink-0 text-right font-mono text-muted-foreground">
                {n} · {pct}%
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
