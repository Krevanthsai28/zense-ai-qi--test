"use client";

import { useState, useRef, useEffect, useCallback } from "react";
import {
  X, Send, Sparkles, RotateCcw, Loader2, ThumbsUp, ThumbsDown,
  MessageSquare, Check, Copy, Download, Search, Zap, Clock,
  ChevronDown, Database, Brain, BookOpen, ExternalLink, AlertTriangle, Settings,
} from "lucide-react";
import { saveFeedback, updateFeedbackCorrection, getRecentCorrections } from "../services/ria-feedback.service";
import { buildProjectContext } from "../services/ria-project-context.service";
import { isRiaConfigured, getRiaConfigErrors, getRiaConfig } from "../services/ria-config.service";
import { cn } from "@/lib/utils";
import { RiaMarkdown } from "./RiaMarkdown";
import { useRia } from "../store/ria-context";
import { useSector } from "@/modules/sector";
import {
  streamRiaChat,
  type RiaChatMessage,
  type RiaRAGMetadata,
  type RiaRAGSource,
  type RAGMode,
} from "../services/ria.service";
import { RiaIcon } from "./RiaIcon";

/* ── Local-storage keys ─────────────────────────────────────────────────── */
const CHAT_STORAGE_KEY = "zenseai_ria_chat";
const RAG_MODE_KEY = "zenseai_ria_rag_mode";

function loadPersistedMessages(): RiaChatMessage[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(CHAT_STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch { return []; }
}

function persistMessages(msgs: RiaChatMessage[]) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(CHAT_STORAGE_KEY, JSON.stringify(msgs.slice(-100)));
  } catch { /* quota exceeded */ }
}

function loadRAGMode(): RAGMode {
  if (typeof window === "undefined") return "balanced";
  return (localStorage.getItem(RAG_MODE_KEY) as RAGMode) || "balanced";
}

/* ── Helpers ─────────────────────────────────────────────────────────────── */
function relativeTime(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diff / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

function exportChat(messages: RiaChatMessage[]) {
  const md = messages
    .map((m) => `### ${m.role === "user" ? "You" : "ZenRia"}\n${m.content}\n`)
    .join("\n---\n\n");
  const blob = new Blob([`# ZenRia Chat Export\n\n${md}`], { type: "text/markdown" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `ria-chat-${new Date().toISOString().slice(0, 10)}.md`;
  a.click();
  URL.revokeObjectURL(url);
}

/* ── Sector-aware color tokens ──────────────────────────────────────────── */
const SECTOR_THEME = {
  bfsi: {
    gradient: "from-emerald-500 via-teal-500 to-emerald-600",
    hoverGradient: "from-emerald-400 via-teal-400 to-emerald-500",
    glowGradient: "from-emerald-400 to-teal-400",
    borderRing: "border-emerald-400/40",
    shadow: "shadow-[0_8px_30px_rgba(16,185,129,0.45)]",
    shadowHover: "hover:shadow-[0_8px_40px_rgba(16,185,129,0.65)]",
    headerBg: "from-emerald-600/10 to-teal-600/10",
    sparkleColor: "text-emerald-500",
    cursorColor: "bg-emerald-500",
    focusRing: "focus:ring-emerald-500/40 focus:border-emerald-500/40",
    sendBg: "bg-emerald-600 hover:bg-emerald-500",
    userBubble: "bg-emerald-600",
    accent: "emerald",
  },
  mcs: {
    gradient: "from-amber-500 via-orange-500 to-amber-600",
    hoverGradient: "from-amber-400 via-orange-400 to-amber-500",
    glowGradient: "from-amber-400 to-orange-400",
    borderRing: "border-amber-400/40",
    shadow: "shadow-[0_8px_30px_rgba(245,158,11,0.45)]",
    shadowHover: "hover:shadow-[0_8px_40px_rgba(245,158,11,0.65)]",
    headerBg: "from-amber-600/10 to-orange-600/10",
    sparkleColor: "text-amber-500",
    cursorColor: "bg-amber-500",
    focusRing: "focus:ring-amber-500/40 focus:border-amber-500/40",
    sendBg: "bg-amber-600 hover:bg-amber-500",
    userBubble: "bg-amber-600",
    accent: "amber",
  },
  hls: {
    gradient: "from-rose-500 via-pink-500 to-rose-600",
    hoverGradient: "from-rose-400 via-pink-400 to-rose-500",
    glowGradient: "from-rose-400 to-pink-400",
    borderRing: "border-rose-400/40",
    shadow: "shadow-[0_8px_30px_rgba(244,63,94,0.45)]",
    shadowHover: "hover:shadow-[0_8px_40px_rgba(244,63,94,0.65)]",
    headerBg: "from-rose-600/10 to-pink-600/10",
    sparkleColor: "text-rose-500",
    cursorColor: "bg-rose-500",
    focusRing: "focus:ring-rose-500/40 focus:border-rose-500/40",
    sendBg: "bg-rose-600 hover:bg-rose-500",
    userBubble: "bg-rose-600",
    accent: "rose",
  },
  tmt: {
    gradient: "from-violet-500 via-purple-500 to-violet-600",
    hoverGradient: "from-violet-400 via-purple-400 to-violet-500",
    glowGradient: "from-violet-400 to-purple-400",
    borderRing: "border-violet-400/40",
    shadow: "shadow-[0_8px_30px_rgba(124,58,237,0.45)]",
    shadowHover: "hover:shadow-[0_8px_40px_rgba(124,58,237,0.65)]",
    headerBg: "from-violet-600/10 to-purple-600/10",
    sparkleColor: "text-violet-500",
    cursorColor: "bg-violet-500",
    focusRing: "focus:ring-violet-500/40 focus:border-violet-500/40",
    sendBg: "bg-violet-600 hover:bg-violet-500",
    userBubble: "bg-violet-600",
    accent: "violet",
  },
} as const;

type RiaTheme = {
  gradient: string;
  hoverGradient: string;
  glowGradient: string;
  borderRing: string;
  shadow: string;
  shadowHover: string;
  headerBg: string;
  sparkleColor: string;
  cursorColor: string;
  focusRing: string;
  sendBg: string;
  userBubble: string;
  accent: string;
};
const DEFAULT_THEME: RiaTheme = {
  gradient: "from-blue-500 via-indigo-500 to-blue-600",
  hoverGradient: "from-blue-400 via-indigo-400 to-blue-500",
  glowGradient: "from-blue-400 to-indigo-400",
  borderRing: "border-blue-400/40",
  shadow: "shadow-[0_8px_30px_rgba(59,130,246,0.45)]",
  shadowHover: "hover:shadow-[0_8px_40px_rgba(59,130,246,0.65)]",
  headerBg: "from-blue-600/10 to-indigo-600/10",
  sparkleColor: "text-blue-500",
  cursorColor: "bg-blue-500",
  focusRing: "focus:ring-blue-500/40 focus:border-blue-500/40",
  sendBg: "bg-blue-600 hover:bg-blue-500",
  userBubble: "bg-blue-600",
  accent: "blue",
};

/* ── Sector-specific quick suggestions ──────────────────────────────────── */
const SECTOR_SUGGESTIONS: Record<string, { label: string; prompt: string }[]> = {
  bfsi: [
    { label: "🏦 Banking test scenarios", prompt: "What are the key test scenarios for a fund transfer feature in a banking app?" },
    { label: "💳 Payment gateway testing", prompt: "Help me create test cases for payment gateway integration with PCI-DSS compliance" },
    { label: "🔒 KYC compliance checks", prompt: "What security and compliance test cases should I cover for a KYC onboarding flow?" },
    { label: "📊 Insurance claim workflow", prompt: "Suggest test cases for an insurance claim processing workflow" },
  ],
  mcs: [
    { label: "🛒 E-commerce checkout", prompt: "What are the critical test cases for an e-commerce checkout and payment flow?" },
    { label: "📦 Supply chain tracking", prompt: "Help me design test scenarios for a supply chain order tracking system" },
    { label: "🍔 Food delivery flow", prompt: "What test cases should I cover for a food delivery app from order to delivery?" },
    { label: "🏭 Inventory management", prompt: "Suggest test scenarios for real-time inventory management across warehouses" },
  ],
  hls: [
    { label: "🏥 Patient portal testing", prompt: "What are the key test scenarios for a patient portal with appointment booking?" },
    { label: "💊 Prescription workflow", prompt: "Help me create test cases for an e-prescription and pharmacy fulfillment flow" },
    { label: "📋 EHR integration tests", prompt: "What test cases should I cover for EHR/EMR data integration and HL7 FHIR compliance?" },
    { label: "🩺 Telemedicine session", prompt: "Suggest test scenarios for a telemedicine video consultation platform" },
  ],
  tmt: [
    { label: "📱 SaaS platform testing", prompt: "What are the key test scenarios for a multi-tenant SaaS platform?" },
    { label: "🎥 Streaming quality tests", prompt: "Help me design test cases for a video streaming service with adaptive bitrate" },
    { label: "📡 Telecom billing flow", prompt: "What test scenarios should I cover for a telecom billing and subscription system?" },
    { label: "🎮 Game leaderboard tests", prompt: "Suggest test cases for a real-time gaming leaderboard and matchmaking service" },
  ],
};

const AGENT_SUGGESTIONS: Record<string, { label: string; prompt: string }[]> = {
  "DeepSpeci": [
    { label: "📝 Explain results", prompt: "Explain the DeepSpeci requirement analysis results for this project" },
    { label: "📊 Quality gates", prompt: "What quality gates did my requirements pass or fail?" },
    { label: "✏️ Improve stories", prompt: "How can I improve my user stories based on DeepSpeci feedback?" },
  ],
  "CaseGeni": [
    { label: "🧪 Review test cases", prompt: "Summarize the test cases CaseGeni generated for this project" },
    { label: "📈 Coverage gaps", prompt: "Are there any coverage gaps in the generated test cases?" },
    { label: "🔄 Regenerate tips", prompt: "How can I get better test case results from CaseGeni?" },
  ],
  "Auto-PlayPilot": [
    { label: "▶️ Test results", prompt: "What were the Auto-PlayPilot test execution results?" },
    { label: "🐛 Failed tests", prompt: "Which automated tests failed and why?" },
    { label: "📜 View scripts", prompt: "Explain the Playwright scripts that were generated" },
  ],
  "Secure-Xi": [
    { label: "🔐 Vulnerabilities", prompt: "What security vulnerabilities did Secure-Xi find?" },
    { label: "📋 OWASP coverage", prompt: "How does this project score against OWASP Top 10?" },
    { label: "🛡️ Fix suggestions", prompt: "What remediation steps should I take for the security findings?" },
  ],
  "Perf-Xi": [
    { label: "⚡ Performance results", prompt: "Summarize the Perf-Xi performance test results" },
    { label: "🔥 Bottlenecks", prompt: "What are the main performance bottlenecks found?" },
    { label: "📊 Load test config", prompt: "What load test configuration was used?" },
  ],
  "Accessibility": [
    { label: "♿ WCAG results", prompt: "What accessibility violations were found?" },
    { label: "🏷️ Severity breakdown", prompt: "Break down the accessibility issues by severity" },
    { label: "🔧 Fix priorities", prompt: "Which accessibility fixes should I prioritize?" },
  ],
};

const DEFAULT_SUGGESTIONS = [
  { label: "🚀 Getting started", prompt: "How do I get started with ZenseAI.QI? Walk me through the pipeline." },
  { label: "🤖 Available agents", prompt: "What agents are available and what does each one do?" },
  { label: "⚙️ Configure LLM", prompt: "How do I configure the LLM provider on the Integrations page?" },
];

/* ── RAG Mode Labels ────────────────────────────────────────────────────── */
const RAG_MODE_CONFIG: Record<RAGMode, { label: string; icon: typeof Zap; desc: string }> = {
  fast: { label: "Fast", icon: Zap, desc: "Skip deep search — minimal latency" },
  balanced: { label: "Balanced", icon: Brain, desc: "Smart search with query rewriting" },
  thorough: { label: "Thorough", icon: Database, desc: "Multi-hop search with re-ranking" },
};

/* ── Dynamic Thinking Phases ────────────────────────────────────────────── */
const THINKING_PHASES = [
  { icon: Brain, label: "Classifying intent…", durationMs: 1200 },
  { icon: Search, label: "Searching knowledge base…", durationMs: 2500 },
  { icon: Database, label: "Re-ranking sources…", durationMs: 2000 },
  { icon: Zap, label: "Generating response…", durationMs: Infinity },
];

// ═══════════════════════════════════════════════════════════════════════════
// RAG Source Citation Card
// ═══════════════════════════════════════════════════════════════════════════

function RAGSourceCard({ source, index }: { source: RiaRAGSource; index: number }) {
  const [expanded, setExpanded] = useState(false);
  const score = Math.round(source.relevance_score * 100);
  const scoreColor = score >= 70 ? "text-emerald-600 bg-emerald-500/10" : score >= 50 ? "text-amber-600 bg-amber-500/10" : "text-red-500 bg-red-500/10";

  return (
    <button
      onClick={() => setExpanded(!expanded)}
      className="w-full text-left p-2 rounded-lg border bg-background/50 hover:bg-muted/50 transition-colors"
    >
      <div className="flex items-center gap-2">
        <span className="text-[10px] font-mono text-muted-foreground w-4">[{index}]</span>
        <BookOpen className="w-3 h-3 text-muted-foreground flex-shrink-0" />
        <span className="text-[11px] font-medium truncate flex-1">{source.title}</span>
        <span className={cn("text-[9px] font-medium px-1.5 py-0.5 rounded-full", scoreColor)}>
          {score}%
        </span>
      </div>
      <div className="flex items-center gap-2 mt-1 ml-6">
        <span className="text-[9px] text-muted-foreground/70 bg-muted px-1.5 py-0.5 rounded">
          {source.agent_source}
        </span>
        {source.content_type && (
          <span className="text-[9px] text-muted-foreground/70 bg-muted px-1.5 py-0.5 rounded">
            {source.content_type}
          </span>
        )}
      </div>
      {expanded && (
        <p className="text-[10px] text-muted-foreground mt-2 ml-6 leading-relaxed">
          {source.snippet}
        </p>
      )}
    </button>
  );
}

// ═══════════════════════════════════════════════════════════════════════════
// RAG Metadata Banner (shown above assistant message)
// ═══════════════════════════════════════════════════════════════════════════

function RAGMetaBanner({ meta }: { meta: RiaRAGMetadata }) {
  const [showSources, setShowSources] = useState(false);
  const hasSources = meta.sources.length > 0;

  return (
    <div className="ml-9 mb-1 space-y-1">
      {/* Pipeline stats line */}
      <div className="flex items-center gap-2 flex-wrap">
        <span className="text-[9px] text-muted-foreground/60 flex items-center gap-1">
          <Brain className="w-2.5 h-2.5" />
          {meta.intent}
        </span>
        {meta.rewritten_query && (
          <span className="text-[9px] text-muted-foreground/60 flex items-center gap-1">
            <Search className="w-2.5 h-2.5" />
            &ldquo;{meta.rewritten_query.slice(0, 50)}{meta.rewritten_query.length > 50 ? "…" : ""}&rdquo;
          </span>
        )}
        <span className="text-[9px] text-muted-foreground/40">
          {meta.pipeline_ms.toFixed(0)}ms · {meta.stages.length} stages
        </span>
        {hasSources && (
          <button
            onClick={() => setShowSources(!showSources)}
            className="text-[9px] text-blue-500 hover:text-blue-600 flex items-center gap-0.5 transition-colors"
          >
            <Database className="w-2.5 h-2.5" />
            {meta.sources.length} source{meta.sources.length !== 1 ? "s" : ""}
            <ChevronDown className={cn("w-2.5 h-2.5 transition-transform", showSources && "rotate-180")} />
          </button>
        )}
      </div>

      {/* Expandable sources */}
      {showSources && hasSources && (
        <div className="space-y-1 pt-1">
          {meta.sources.map((s, i) => (
            <RAGSourceCard key={`${s.title}-${i}`} source={s} index={i + 1} />
          ))}
        </div>
      )}
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════
// RAG Mode Selector
// ═══════════════════════════════════════════════════════════════════════════

function RAGModeSelector({
  mode,
  onChange,
  theme,
}: {
  mode: RAGMode;
  onChange: (m: RAGMode) => void;
  theme: RiaTheme;
}) {
  const [open, setOpen] = useState(false);
  const cfg = RAG_MODE_CONFIG[mode];
  const Icon = cfg.icon;

  return (
    <div className="relative">
      <button
        onClick={() => setOpen(!open)}
        className="flex items-center gap-1 text-[10px] text-muted-foreground hover:text-foreground px-1.5 py-0.5 rounded-md hover:bg-muted transition-colors"
        title="RAG retrieval mode"
      >
        <Icon className="w-3 h-3" />
        {cfg.label}
        <ChevronDown className={cn("w-2.5 h-2.5 transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} />
          <div className="absolute bottom-full left-0 mb-1 z-20 w-52 rounded-lg border bg-background shadow-lg p-1">
            {(["fast", "balanced", "thorough"] as RAGMode[]).map((m) => {
              const c = RAG_MODE_CONFIG[m];
              const MIcon = c.icon;
              return (
                <button
                  key={m}
                  onClick={() => { onChange(m); setOpen(false); }}
                  className={cn(
                    "w-full flex items-start gap-2 px-2.5 py-2 rounded-md text-left transition-colors",
                    m === mode ? "bg-muted" : "hover:bg-muted/50",
                  )}
                >
                  <MIcon className={cn("w-3.5 h-3.5 mt-0.5 flex-shrink-0", m === mode && theme.sparkleColor)} />
                  <div>
                    <div className={cn("text-[11px] font-medium", m === mode && "text-foreground")}>
                      {c.label}
                    </div>
                    <div className="text-[9px] text-muted-foreground">{c.desc}</div>
                  </div>
                </button>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════
// RiaSidebar
// ═══════════════════════════════════════════════════════════════════════════

export function RiaSidebar() {
  const {
    isOpen, setIsOpen, currentPage, activeProjectId,
    hasSuggestion, clearSuggestion,
  } = useRia();
  const { sector } = useSector();
  const theme = sector ? SECTOR_THEME[sector] : DEFAULT_THEME;

  const effectiveProjectId = activeProjectId || (() => {
    if (typeof window === "undefined") return "";
    try {
      const ctx = sessionStorage.getItem("pipelineContext");
      if (ctx) return JSON.parse(ctx).projectId || "";
    } catch { /* ignore */ }
    return "";
  })();

  // ── State ────────────────────────────────────────────────────────────────
  const [messages, setMessages] = useState<RiaChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamingText, setStreamingText] = useState("");
  const [thinkingPhase, setThinkingPhase] = useState(0);
  const [ragMode, setRagMode] = useState<RAGMode>("balanced");
  const [hasMounted, setHasMounted] = useState(false);
  const [riaReady, setRiaReady] = useState(true); // assume configured to avoid flash
  const [pendingRAGMeta, setPendingRAGMeta] = useState<RiaRAGMetadata | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  // Hydrate from localStorage after mount (avoids hydration mismatch)
  useEffect(() => {
    setMessages(loadPersistedMessages());
    setRagMode(loadRAGMode());
    setRiaReady(isRiaConfigured());
    setHasMounted(true);
  }, []);

  // Re-check config when it changes (e.g. saved in Settings) or sidebar opens
  useEffect(() => {
    if (!hasMounted) return;
    const refresh = () => {
      const ready = isRiaConfigured();
      setRiaReady(ready);
      // If just became configured and only the "not configured" message exists, reset messages
      if (ready && messages.length === 1 && messages[0].role === "assistant" && messages[0].content.includes("need to be configured")) {
        setMessages([]);
      }
    };
    window.addEventListener("ria-config-changed", refresh);
    return () => window.removeEventListener("ria-config-changed", refresh);
  }, [hasMounted, messages]);

  // Re-check config when sidebar opens
  useEffect(() => {
    if (hasMounted && isOpen) {
      const ready = isRiaConfigured();
      if (ready !== riaReady) {
        setRiaReady(ready);
        if (ready && messages.length === 1 && messages[0].role === "assistant" && messages[0].content.includes("need to be configured")) {
          setMessages([]);
        }
      }
    }
  }, [isOpen, hasMounted]);

  // Persist messages (only after hydration to avoid overwriting with [])
  useEffect(() => { if (hasMounted && messages.length > 0) persistMessages(messages); }, [messages, hasMounted]);

  // Persist RAG mode
  useEffect(() => { localStorage.setItem(RAG_MODE_KEY, ragMode); }, [ragMode]);

  // Auto-scroll
  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [messages, streamingText]);

  // Focus input when opened
  useEffect(() => {
    if (isOpen && inputRef.current) setTimeout(() => inputRef.current?.focus(), 300);
  }, [isOpen]);

  // Keyboard shortcut: ⌘⇧K
  useEffect(() => {
    function handleGlobalKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setIsOpen(!isOpen);
      }
    }
    window.addEventListener("keydown", handleGlobalKey);
    return () => window.removeEventListener("keydown", handleGlobalKey);
  }, [isOpen, setIsOpen]);

  // Smart suggestions
  const agentSuggestions = (() => {
    for (const [agentName, chips] of Object.entries(AGENT_SUGGESTIONS)) {
      if (currentPage.startsWith(agentName)) return chips;
    }
    return null;
  })();
  const suggestions = agentSuggestions
    || (sector ? SECTOR_SUGGESTIONS[sector] || DEFAULT_SUGGESTIONS : DEFAULT_SUGGESTIONS);
  const showSuggestions = messages.length <= 1 && !isStreaming;

  // Reset on sector change
  const prevSectorRef = useRef(sector);
  useEffect(() => {
    if (prevSectorRef.current !== sector) {
      prevSectorRef.current = sector;
      setMessages([]);
      setStreamingText("");
    }
  }, [sector]);

  // Welcome message (only after mount so riaReady reflects real config)
  useEffect(() => {
    if (!hasMounted || !isOpen || messages.length > 0) return;
    if (!riaReady) {
      setMessages([{
        role: "assistant",
        content: `Hey! 👋 I'm **ZenRia**. Before we can chat, I need to be configured with an LLM provider and Knowledge Base.\n\nPlease head to **[Settings](/settings)** to set up my LLM model and KB domains, then come back — I'll be ready to help! 🚀`,
        timestamp: new Date().toISOString(),
      }]);
    } else {
      const sectorNames: Record<string, string> = {
        bfsi: "Banking, Financial Services & Insurance",
        mcs: "Manufacturing, Consumer & Services",
        hls: "Healthcare & Life Sciences",
        tmt: "Technology, Media & Telecom",
      };
      const sectorGreeting = sector
        ? ` I see you're working in **${sectorNames[sector]}** — I've got some domain-specific ideas for you below!`
        : "";
      setMessages([{
        role: "assistant",
        content: `Hey! 👋 I'm ZenRia, your QA companion here at ZenseAI.QI. I can help you understand agents, review results, troubleshoot issues, or walk you through anything on the platform.${sectorGreeting} What can I help with?`,
        timestamp: new Date().toISOString(),
      }]);
    }
  }, [hasMounted, isOpen, messages.length, sector, riaReady]);

  // Dynamic thinking phase timer
  useEffect(() => {
    if (!isStreaming || streamingText) { setThinkingPhase(0); return; }
    setThinkingPhase(0);
    const timers: ReturnType<typeof setTimeout>[] = [];
    let elapsed = 0;
    for (let i = 0; i < THINKING_PHASES.length - 1; i++) {
      elapsed += THINKING_PHASES[i].durationMs;
      timers.push(setTimeout(() => setThinkingPhase(i + 1), elapsed));
    }
    return () => timers.forEach(clearTimeout);
  }, [isStreaming, streamingText]);

  // ── Core send ────────────────────────────────────────────────────────────
  const doSend = useCallback(async (text: string) => {
    const userMsg: RiaChatMessage = {
      role: "user",
      content: text,
      timestamp: new Date().toISOString(),
    };

    setMessages((prev) => [...prev, userMsg]);
    setInput("");
    setIsStreaming(true);
    setStreamingText("");
    setPendingRAGMeta(null);

    if (inputRef.current) inputRef.current.style.height = "40px";

    const history = [...messages, userMsg].map((m) => ({ role: m.role, content: m.content }));

    let accumulated = "";
    let ragMeta: RiaRAGMetadata | null = null;

    const corrections = getRecentCorrections(3);
    const enrichedMessage = corrections
      ? `${text}\n\n[SYSTEM CONTEXT — user feedback from past sessions:${corrections}]`
      : text;

    const riaCfg = getRiaConfig();
    await streamRiaChat(
      {
        message: enrichedMessage,
        history: history.slice(-20),
        pageContext: currentPage,
        projectId: effectiveProjectId || undefined,
        projectContext: effectiveProjectId ? buildProjectContext(effectiveProjectId) : undefined,
        ragMode,
        kbDomains: riaCfg?.kbDomains,
        model: riaCfg?.model,
        lightModel: riaCfg?.lightModel,
      },
      (chunk) => {
        accumulated += chunk;
        setStreamingText(accumulated);
      },
      () => {
        setMessages((prev) => [
          ...prev,
          {
            role: "assistant",
            content: accumulated,
            timestamp: new Date().toISOString(),
            ragMeta: ragMeta || undefined,
          },
        ]);
        setStreamingText("");
        setIsStreaming(false);
        setPendingRAGMeta(null);
      },
      (error) => {
        setMessages((prev) => [
          ...prev,
          { role: "assistant", content: error, timestamp: new Date().toISOString() },
        ]);
        setStreamingText("");
        setIsStreaming(false);
        setPendingRAGMeta(null);
      },
      (meta) => {
        ragMeta = meta;
        setPendingRAGMeta(meta);
      },
    );
  }, [messages, currentPage, effectiveProjectId, ragMode]);

  const handleSend = useCallback(() => {
    const text = input.trim();
    if (!text || isStreaming) return;
    doSend(text);
  }, [input, isStreaming, doSend]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); handleSend(); }
  };

  const handleClearChat = () => {
    setMessages([]);
    setStreamingText("");
    localStorage.removeItem(CHAT_STORAGE_KEY);
  };

  const handleOpen = () => { setIsOpen(true); clearSuggestion(); };

  const ThinkIcon = THINKING_PHASES[thinkingPhase]?.icon || Loader2;
  const thinkLabel = THINKING_PHASES[thinkingPhase]?.label || "Thinking…";

  return (
    <>
      {/* ── Floating Trigger Button ─────────────────────────────────── */}
      {!isOpen && (
        <div className="fixed bottom-6 right-6 z-50 flex flex-col items-end gap-2">
          <button
            onClick={handleOpen}
            className={cn(
              "relative group w-16 h-16 rounded-2xl",
              `bg-gradient-to-br ${theme.gradient}`,
              theme.shadow, theme.shadowHover,
              "flex items-center justify-center",
              "transition-all duration-300 hover:scale-110 hover:brightness-110 cursor-pointer",
            )}
            title="Ask ZenRia (⌘⇧K)"
          >
            <span className={cn("absolute inset-0 rounded-2xl bg-gradient-to-br opacity-0 group-hover:opacity-30 blur-md transition-opacity duration-500", theme.glowGradient)} />
            <span className={cn("absolute inset-[-3px] rounded-2xl border-2 animate-pulse", theme.borderRing)} />
            <div className="relative flex flex-col items-center justify-center gap-1">
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" className="drop-shadow-md">
                {/* Sparkle top-right */}
                <path d="M18 2l.8 2.2L21 5l-2.2.8L18 8l-.8-2.2L15 5l2.2-.8z" fill="white" opacity="0.85"/>
                {/* Brain/head circle */}
                <circle cx="12" cy="13" r="7.5" fill="white" opacity="0.15" stroke="white" strokeWidth="1.5"/>
                {/* Neural paths */}
                <path d="M9 11.5c0-1.1.9-2 2-2h2c1.1 0 2 .9 2 2v1c0 1.1-.9 2-2 2h-2c-1.1 0-2-.9-2-2v-1z" fill="white" opacity="0.3"/>
                <circle cx="10.5" cy="12" r="0.8" fill="white"/>
                <circle cx="13.5" cy="12" r="0.8" fill="white"/>
                <path d="M10.5 14.5c.4.6 1 .8 1.5.8s1.1-.2 1.5-.8" stroke="white" strokeWidth="1" strokeLinecap="round" fill="none"/>
                {/* Sparkle bottom-left */}
                <path d="M5 17l.5 1.5L7 19l-1.5.5L5 21l-.5-1.5L3 19l1.5-.5z" fill="white" opacity="0.6"/>
              </svg>
              <span className="text-[9px] font-extrabold text-white tracking-wide leading-none" style={{ textShadow: "0 1px 2px rgba(0,0,0,0.3)" }}>ZenRia</span>
            </div>
            {hasSuggestion && (
              <span className="absolute -top-1 -right-1 flex items-center justify-center">
                <span className="absolute w-5 h-5 bg-emerald-400 rounded-full animate-ping opacity-50" />
                <span className="relative w-4 h-4 bg-emerald-400 rounded-full border-2 border-white" />
              </span>
            )}
          </button>
        </div>
      )}

      {/* ── Sidebar Panel ───────────────────────────────────────────── */}
      <div
        className={cn(
          "fixed top-0 right-0 z-50 h-full w-[420px] max-w-[90vw]",
          "bg-background border-l shadow-2xl flex flex-col",
          "transition-transform duration-300 ease-out",
          isOpen ? "translate-x-0" : "translate-x-full",
        )}
      >
        {/* Header */}
        <div className={cn("flex items-center justify-between px-4 py-3 border-b bg-gradient-to-r", theme.headerBg)}>
          <div className="flex items-center gap-3">
            <div className={cn("w-9 h-9 rounded-xl bg-gradient-to-br flex items-center justify-center shadow-md", theme.gradient)}>
              <RiaIcon size={24} />
            </div>
            <div>
              <h3 className="text-sm font-semibold flex items-center gap-1.5">
                ZenRia
                <Sparkles className={cn("w-3.5 h-3.5", theme.sparkleColor)} />
              </h3>
              <p className="text-[11px] text-muted-foreground">Dynamic RAG · QA Intelligence</p>
            </div>
          </div>
          <div className="flex items-center gap-1">
            <button onClick={() => exportChat(messages)} className={cn("p-1.5 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted transition-colors", messages.length <= 1 && "hidden")} title="Export chat">
              <Download className="w-4 h-4" />
            </button>
            <button onClick={handleClearChat} className="p-1.5 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted transition-colors" title="Clear chat">
              <RotateCcw className="w-4 h-4" />
            </button>
            <button onClick={() => setIsOpen(false)} className="p-1.5 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted transition-colors" title="Close (⌘⇧K)">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Context bar */}
        {currentPage && (
          <div className="px-4 py-1.5 border-b bg-muted/30 text-[11px] text-muted-foreground">
            📍 {currentPage}
          </div>
        )}

        {/* ZenRia config warning */}
        {hasMounted && !riaReady && (
          <div className="mx-4 mt-3 flex items-start gap-2.5 p-3 rounded-lg border border-amber-200 bg-amber-50/80 dark:border-amber-800 dark:bg-amber-950/30">
            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 mt-0.5 shrink-0" />
            <div className="text-xs">
              <p className="font-medium text-amber-700 dark:text-amber-300">ZenRia is not configured</p>
              <p className="text-amber-600 dark:text-amber-400 mt-0.5">
                {getRiaConfigErrors()[0] || "Configure LLM and KB in Settings."}
              </p>
              <a href="/settings" className="inline-flex items-center gap-1 mt-1.5 text-amber-700 dark:text-amber-300 font-medium hover:underline">
                <Settings className="w-3 h-3" />
                Go to Settings
              </a>
            </div>
          </div>
        )}

        {/* Messages */}
        <div ref={scrollRef} className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
          {messages.map((msg, i) => (
            <div key={`${i}-${msg.timestamp}`}>
              {/* RAG metadata banner for assistant messages */}
              {msg.role === "assistant" && msg.ragMeta && msg.ragMeta.sources.length > 0 && (
                <RAGMetaBanner meta={msg.ragMeta} />
              )}
              <MessageBubble
                index={i}
                message={msg}
                theme={theme}
                messages={messages}
                setMessages={setMessages}
                pageContext={currentPage}
              />
            </div>
          ))}

          {/* Quick suggestion chips */}
          {showSuggestions && riaReady && (
            <div className="space-y-2 pt-1">
              <p className="text-[11px] text-muted-foreground font-medium uppercase tracking-wide">
                {agentSuggestions ? "Ask about this agent" : "Try asking"}
              </p>
              <div className="flex flex-wrap gap-2">
                {suggestions.map((s, i) => (
                  <button
                    key={i}
                    onClick={() => doSend(s.prompt)}
                    className={cn(
                      "text-xs px-3 py-2 rounded-xl border",
                      "bg-background hover:bg-muted/80",
                      "text-foreground/80 hover:text-foreground",
                      "transition-all duration-200 hover:scale-[1.02] text-left leading-snug",
                    )}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Streaming: RAG meta banner for in-progress message */}
          {isStreaming && pendingRAGMeta && pendingRAGMeta.sources.length > 0 && streamingText && (
            <RAGMetaBanner meta={pendingRAGMeta} />
          )}

          {/* Streaming response */}
          {isStreaming && streamingText && (
            <div className="flex gap-2.5">
              <div className={cn("w-7 h-7 rounded-lg bg-gradient-to-br flex items-center justify-center flex-shrink-0 mt-0.5", theme.gradient)}>
                <RiaIcon size={16} />
              </div>
              <div className="bg-muted rounded-2xl rounded-tl-sm px-3.5 py-2.5 max-w-[85%]">
                <RiaMarkdown content={streamingText} />
                <span className={cn("inline-block w-1.5 h-4 animate-pulse ml-0.5", theme.cursorColor)} />
              </div>
            </div>
          )}

          {/* Thinking indicator */}
          {isStreaming && !streamingText && (
            <div className="flex gap-2.5">
              <div className={cn("w-7 h-7 rounded-lg bg-gradient-to-br flex items-center justify-center flex-shrink-0 mt-0.5", theme.gradient)}>
                <RiaIcon size={16} />
              </div>
              <div className="bg-muted rounded-2xl rounded-tl-sm px-4 py-3">
                <div className="flex items-center gap-2">
                  <ThinkIcon className={cn("w-3.5 h-3.5 animate-spin", theme.sparkleColor)} />
                  <span className="text-xs text-muted-foreground">{thinkLabel}</span>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Input area with RAG mode selector */}
        <div className="border-t px-4 py-3 bg-background">
          <div className="flex items-end gap-2">
            <textarea
              ref={inputRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder={riaReady ? "Ask ZenRia anything… (⌘⇧K)" : "Configure ZenRia in Settings first…"}
              disabled={!riaReady}
              rows={1}
              className={cn(
                "flex-1 resize-none rounded-xl border bg-muted/50 px-3.5 py-2.5",
                !riaReady && "opacity-50 cursor-not-allowed",
                "text-sm placeholder:text-muted-foreground/60",
                "focus:outline-none focus:ring-2", theme.focusRing,
                "max-h-[120px] min-h-[40px]",
              )}
              style={{ height: "40px" }}
              onInput={(e) => {
                const target = e.target as HTMLTextAreaElement;
                target.style.height = "40px";
                target.style.height = Math.min(target.scrollHeight, 120) + "px";
              }}
            />
            <button
              onClick={handleSend}
              disabled={!input.trim() || isStreaming || !riaReady}
              className={cn(
                "w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0",
                "transition-all duration-200",
                input.trim() && !isStreaming
                  ? cn(theme.sendBg, "text-white shadow-sm")
                  : "bg-muted text-muted-foreground cursor-not-allowed",
              )}
            >
              <Send className="w-4 h-4" />
            </button>
          </div>
          <div className="flex items-center justify-between mt-1.5">
            <RAGModeSelector mode={ragMode} onChange={setRagMode} theme={theme} />
            <p className="text-[10px] text-muted-foreground">
              ZenRia uses AI — always verify critical information
            </p>
          </div>
        </div>
      </div>

      {/* Backdrop on mobile */}
      {isOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/20 backdrop-blur-sm md:hidden"
          onClick={() => setIsOpen(false)}
        />
      )}
    </>
  );
}

// ═══════════════════════════════════════════════════════════════════════════
// Message Bubble — with copy, timestamps, feedback
// ═══════════════════════════════════════════════════════════════════════════

function MessageBubble({
  index, message, theme, messages, setMessages, pageContext,
}: {
  index: number;
  message: RiaChatMessage;
  theme: RiaTheme;
  messages: RiaChatMessage[];
  setMessages: React.Dispatch<React.SetStateAction<RiaChatMessage[]>>;
  pageContext: string;
}) {
  const isUser = message.role === "user";
  const [showCorrection, setShowCorrection] = useState(false);
  const [correctionText, setCorrectionText] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [copied, setCopied] = useState(false);

  const prevUserMsg = !isUser
    ? [...messages].slice(0, index).reverse().find((m) => m.role === "user")
    : null;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(message.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch { /* ignore */ }
  };

  const handleFeedback = (rating: "positive" | "negative") => {
    const fb = saveFeedback(rating, prevUserMsg?.content || "", message.content, undefined, pageContext);
    setMessages((prev) =>
      prev.map((m, i) => (i === index ? { ...m, feedbackId: fb.id, feedbackRating: rating } : m)),
    );
    if (rating === "negative") setShowCorrection(true);
  };

  const handleSubmitCorrection = () => {
    if (message.feedbackId && correctionText.trim()) {
      updateFeedbackCorrection(message.feedbackId, correctionText);
      setSubmitted(true);
      setTimeout(() => { setShowCorrection(false); setSubmitted(false); }, 1500);
    }
  };

  return (
    <div className={cn("flex gap-2.5", isUser ? "flex-row-reverse" : "")}>
      {!isUser && (
        <div className={cn("w-7 h-7 rounded-lg bg-gradient-to-br flex items-center justify-center flex-shrink-0 mt-0.5", theme.gradient)}>
          <RiaIcon size={16} />
        </div>
      )}
      <div className="max-w-[85%] space-y-1">
        <div
          className={cn(
            "rounded-2xl px-3.5 py-2.5 group relative",
            isUser
              ? cn(theme.userBubble, "text-white rounded-tr-sm")
              : "bg-muted text-foreground rounded-tl-sm",
          )}
        >
          {isUser ? (
            <p className="text-sm whitespace-pre-wrap leading-relaxed">{message.content}</p>
          ) : (
            <RiaMarkdown content={message.content} />
          )}
          {!isUser && (
            <button
              onClick={handleCopy}
              className="absolute top-2 right-2 p-1 rounded-md opacity-0 group-hover:opacity-100 text-muted-foreground hover:text-foreground hover:bg-background/50 transition-all"
              title="Copy response"
            >
              {copied ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
            </button>
          )}
        </div>

        {/* Timestamp + feedback */}
        <div className="flex items-center gap-1.5 pl-1">
          {message.timestamp && (
            <span className="text-[10px] text-muted-foreground/50 flex items-center gap-0.5">
              <Clock className="w-2.5 h-2.5" />
              {relativeTime(message.timestamp)}
            </span>
          )}
          {!isUser && (
            <>
              {!message.feedbackRating ? (
                <>
                  <span className="text-muted-foreground/20">·</span>
                  <button onClick={() => handleFeedback("positive")} className="p-1 rounded-md text-muted-foreground/50 hover:text-emerald-500 hover:bg-emerald-500/10 transition-colors" title="Helpful">
                    <ThumbsUp className="w-3 h-3" />
                  </button>
                  <button onClick={() => handleFeedback("negative")} className="p-1 rounded-md text-muted-foreground/50 hover:text-red-500 hover:bg-red-500/10 transition-colors" title="Not helpful">
                    <ThumbsDown className="w-3 h-3" />
                  </button>
                </>
              ) : (
                <>
                  <span className="text-muted-foreground/20">·</span>
                  <span className={cn(
                    "text-[10px] flex items-center gap-1 px-1.5 py-0.5 rounded-full",
                    message.feedbackRating === "positive" ? "text-emerald-600 bg-emerald-500/10" : "text-red-500 bg-red-500/10",
                  )}>
                    {message.feedbackRating === "positive"
                      ? <><ThumbsUp className="w-2.5 h-2.5" /> Helpful</>
                      : <><ThumbsDown className="w-2.5 h-2.5" /> Not helpful</>}
                  </span>
                </>
              )}
            </>
          )}
        </div>

        {/* Correction input */}
        {showCorrection && !submitted && (
          <div className="mt-1 p-2.5 rounded-xl border bg-background space-y-2">
            <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
              <MessageSquare className="w-3 h-3" />
              How should I have responded?
            </div>
            <textarea
              value={correctionText}
              onChange={(e) => setCorrectionText(e.target.value)}
              placeholder="Tell ZenRia what the correct answer should be..."
              rows={2}
              className="w-full text-xs resize-none rounded-lg border bg-muted/30 px-2.5 py-2 focus:outline-none focus:ring-1 focus:ring-primary/30"
            />
            <div className="flex justify-end gap-2">
              <button onClick={() => setShowCorrection(false)} className="text-[10px] text-muted-foreground hover:text-foreground px-2 py-1 rounded-md hover:bg-muted transition-colors">
                Skip
              </button>
              <button
                onClick={handleSubmitCorrection}
                disabled={!correctionText.trim()}
                className={cn(
                  "text-[10px] font-medium px-2.5 py-1 rounded-md transition-colors flex items-center gap-1",
                  correctionText.trim() ? cn(theme.sendBg, "text-white") : "bg-muted text-muted-foreground cursor-not-allowed",
                )}
              >
                <Check className="w-2.5 h-2.5" /> Submit
              </button>
            </div>
          </div>
        )}
        {submitted && (
          <div className="mt-1 text-[10px] text-emerald-600 flex items-center gap-1 px-2">
            <Check className="w-3 h-3" /> Thanks! I&apos;ll remember this.
          </div>
        )}
      </div>
    </div>
  );
}
