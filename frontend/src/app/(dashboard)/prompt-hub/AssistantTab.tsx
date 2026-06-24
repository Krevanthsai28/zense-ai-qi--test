'use client';

/**
 * PromptHub Assistant Tab
 *
 * Conversational UI that:
 *  1. Matches user intent → top 3 prompts (keyword/tag matching, no extra LLM call)
 *  2. Collects variables one-at-a-time (chips for select, main input for text)
 *  3. Runs the rendered prompt through llmComplete() with client-side stream simulation
 *  4. Offers Copy / Open-in-Playground / Save-to-KB after completion
 */

import { useState, useRef, useEffect } from 'react';
import {
  Bot, Send, Loader2, Copy, Check, RotateCcw,
  ExternalLink, Database, ChevronRight, ChevronDown, Settings2,
  FileText, Sheet, Maximize2, Minimize2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { PROMPTS, CATEGORY_META, type Prompt, type PromptVariable, type PromptCategory } from './data';
import { complete as llmComplete } from '@/lib/llmClient';
import { ApiRequestError } from '@/lib/apiClient';
import {
  LLMProviderModelPicker,
  getDefaultLLMPickerValue,
  type LLMPickerValue,
} from '@/components/ui/llm-provider-model-picker';
import { toast } from 'sonner';

// ─── Thinking messages (Claude-style cycling progress) ───────────────────────

const THINKING_MESSAGES = [
  { icon: '🧠', text: 'Cooking up a response…' },
  { icon: '🔍', text: 'Scanning prompt context…' },
  { icon: '⚙️', text: 'Aligning test strategies…' },
  { icon: '✍️', text: 'Drafting the output…' },
  { icon: '📐', text: 'Lining up the structure…' },
  { icon: '🔬', text: 'Applying QA reasoning…' },
  { icon: '🧪', text: 'Running through edge cases…' },
  { icon: '💡', text: 'Synthesising insights…' },
  { icon: '📋', text: 'Formatting the result…' },
  { icon: '🚀', text: 'Almost there…' },
];

/**
 * Self-contained thinking indicator — manages its own interval so the parent
 * component doesn't re-render on every tick. Interval auto-clears on unmount.
 */
function ThinkingIndicator() {
  const [idx, setIdx] = useState(0);
  useEffect(() => {
    const timer = setInterval(
      () => setIdx(prev => (prev + 1) % THINKING_MESSAGES.length),
      1800,
    );
    return () => clearInterval(timer);
  }, []);
  return (
    <div className="flex items-center gap-3 py-1">
      <div className="flex gap-1">
        <span className="h-2 w-2 rounded-full bg-primary/60 animate-bounce [animation-delay:0ms]" />
        <span className="h-2 w-2 rounded-full bg-primary/60 animate-bounce [animation-delay:150ms]" />
        <span className="h-2 w-2 rounded-full bg-primary/60 animate-bounce [animation-delay:300ms]" />
      </div>
      <span
        key={idx}
        className="text-sm text-muted-foreground animate-in fade-in slide-in-from-bottom-1 duration-300"
      >
        {THINKING_MESSAGES[idx].icon}{' '}{THINKING_MESSAGES[idx].text}
      </span>
    </div>
  );
}

// ─── Constants ────────────────────────────────────────────────────────────────

const FE_TO_BACKEND_PROVIDER: Record<string, string> = {
  gemini: 'google',
  google: 'google',
  openai: 'openai',
  claude: 'anthropic',
  anthropic: 'anthropic',
  'azure-foundry': 'azure-foundry',
};

const API_BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL || 'http://localhost:3001/api';
const TOKEN_STORAGE_KEY = 'zenseai_api_token';

function kbAuthHeaders(extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = { ...extra };
  if (typeof window !== 'undefined') {
    try {
      const stored = window.localStorage.getItem(TOKEN_STORAGE_KEY);
      if (stored) headers['Authorization'] = `Bearer ${stored}`;
    } catch { /* ignore */ }
  }
  if (!headers['Authorization'] && process.env.NEXT_PUBLIC_API_TOKEN) {
    headers['Authorization'] = `Bearer ${process.env.NEXT_PUBLIC_API_TOKEN}`;
  }
  return headers;
}

function kbProxyUrl(upstreamPath: string): string {
  const stripped = upstreamPath.replace(/^\/api\//, '');
  return `${API_BASE_URL}/kb/proxy/${stripped}`;
}

// ─── Types ────────────────────────────────────────────────────────────────────

type AssistantState =
  | 'idle'
  | 'matching'
  | 'narrowing'
  | 'suggesting'
  | 'ide_advisory'       // showing IDE guidance card before collecting vars
  | 'collecting_vars'
  | 'paste_input'
  | 'adding_context'
  | 'running'
  | 'done'
  | 'save_prompt_naming';

type MessageType = 'text' | 'prompt_cards' | 'category_chips' | 'variable_ask' | 'context_ask' | 'save_prompt_ask' | 'result' | 'error' | 'ide_advisory';

interface VariableAsk {
  variable: PromptVariable;
  varIndex: number;
  totalVars: number;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  type: MessageType;
  promptCards?: Prompt[];
  categoryChips?: Array<{ category: PromptCategory; count: number }>;
  variableAsk?: VariableAsk;
  streaming?: boolean;
  /** True when content is a rendered prompt template (not LLM output) */
  isTemplate?: boolean;
}

interface KBProject {
  id: string;
  name: string;
  description: string | null;
  items_count: number;
}

// ─── Props ────────────────────────────────────────────────────────────────────

interface AssistantTabProps {
  /** Called when user clicks "Open in Playground" — switches tab + sets prompt */
  onOpenInPlayground: (prompt: Prompt, variables: Record<string, string>) => void;
  kbProjects: KBProject[];
}

// ─── Paste-required prompt detection ────────────────────────────────────────
// Prompts that need real code / test data pasted in to be useful.

const PASTE_PATTERNS = [
  /code i provide|code you provide|paste.*code|paste.*test|paste.*data|paste.*log/i,
  /\[paste your|\[insert your|\[add your/i,
  /review the (following|test|code|script)/i,
  /analyze the (following|failure|log|result)/i,
  /migrate.*existing|convert.*existing/i,
];

function requiresPaste(prompt: Prompt): boolean {
  return PASTE_PATTERNS.some(re => re.test(prompt.template));
}

/**
 * Prompts that produce the most value when run INSIDE an IDE (VS Code Copilot,
 * Cursor, Windsurf, etc.) against a real project — as opposed to a generic
 * guide the chat can generate on its own.
 *
 * These prompts are framework-migration category prompts — they CAN produce a
 * generic guide in chat, but for migrating ACTUAL code the user needs their IDE.
 */
const IDE_CATEGORIES: PromptCategory[] = ['framework-migration'];

function requiresIDE(prompt: Prompt): boolean {
  return IDE_CATEGORIES.includes(prompt.category);
}

// ─── Intent Matching ──────────────────────────────────────────────────────────

type AnalyseResult =
  | { mode: 'categories'; chips: Array<{ category: PromptCategory; count: number }> }
  | { mode: 'prompts'; matches: Prompt[] }
  | { mode: 'no_match' };

/**
 * Ask the configured LLM to pick the most relevant prompts from the library
 * for the user's natural-language query. The library index (id, title, description,
 * category) is serialised into the system message — the LLM replies with a JSON
 * array of prompt ids ranked by relevance.
 *
 * Falls back to keyword matching when no LLM is configured.
 */
async function llmAnalyseQuery(
  query: string,
  prompts: Prompt[],
  llmPicker: LLMPickerValue,
): Promise<AnalyseResult> {
  const providerCode = FE_TO_BACKEND_PROVIDER[llmPicker.providerId];

  // ── Fallback: no LLM configured — use simple keyword matching ──────────────
  if (!providerCode || !llmPicker.model) {
    return keywordFallback(query, prompts);
  }

  // Build a compact index: id | title | description | category
  const index = prompts
    .map(p => `${p.id} | ${p.title} | ${p.description} | ${p.category}`)
    .join('\n');

  const systemPrompt = `You are a QA prompt-library assistant. Given a user query, identify the most relevant prompts from the library below.

LIBRARY (format: id | title | description | category):
${index}

Rules:
1. Return ONLY a valid JSON object — no prose, no markdown fences.
2. If the query is clearly about one topic, return: {"mode":"prompts","ids":["id1","id2"]} with up to 5 best matches ranked by relevance.
3. If the query is vague or covers multiple unrelated areas, return: {"mode":"categories","categories":["cat1","cat2"]} listing only the relevant category slugs.
4. If nothing matches, return: {"mode":"no_match"}.`;

  try {
    const result = await llmComplete({
      providerCode,
      model: llmPicker.model,
      temperature: 0,
      maxTokens: 256,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: query },
      ],
    });

    const raw = (result.content || '').trim();
    // Strip accidental markdown fences if the LLM added them
    const jsonStr = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
    const parsed = JSON.parse(jsonStr) as {
      mode: 'prompts' | 'categories' | 'no_match';
      ids?: string[];
      categories?: string[];
    };

    if (parsed.mode === 'no_match') return { mode: 'no_match' };

    if (parsed.mode === 'prompts' && Array.isArray(parsed.ids)) {
      const byId = new Map(prompts.map(p => [p.id, p]));
      const matches = (parsed.ids as string[])
        .map(id => byId.get(id))
        .filter((p): p is Prompt => p !== undefined)
        .slice(0, 5);
      return matches.length > 0 ? { mode: 'prompts', matches } : { mode: 'no_match' };
    }

    if (parsed.mode === 'categories' && Array.isArray(parsed.categories)) {
      const catSet = new Set(parsed.categories as string[]);
      const chips = (parsed.categories as string[])
        .filter(c => catSet.has(c))
        .map(cat => ({
          category: cat as PromptCategory,
          count: prompts.filter(p => p.category === cat).length,
        }))
        .filter(c => c.count > 0);
      return chips.length > 0 ? { mode: 'categories', chips } : { mode: 'no_match' };
    }

    return { mode: 'no_match' };
  } catch {
    // LLM call failed — fall back gracefully to keyword matching
    return keywordFallback(query, prompts);
  }
}

/** Simple keyword fallback used when no LLM is configured or LLM call fails. */
function keywordFallback(query: string, prompts: Prompt[]): AnalyseResult {
  const q = query.toLowerCase().trim();
  const stopWords = new Set([
    'which', 'what', 'how', 'why', 'when', 'where', 'who', 'can', 'could', 'would',
    'should', 'will', 'does', 'did', 'the', 'for', 'and', 'but', 'not', 'are', 'was',
    'were', 'have', 'has', 'had', 'this', 'that', 'with', 'from', 'into', 'your',
    'our', 'its', 'best', 'good', 'right', 'use', 'used', 'using', 'prompt', 'prompts',
    'template', 'templates', 'help', 'find', 'give', 'show', 'generate', 'create',
    'write', 'need', 'want', 'like', 'make', 'get', 'any', 'some', 'all', 'one',
  ]);
  const aliases: Record<string, string[]> = {
    'test plan': ['test-strategy'], 'test strategy': ['test-strategy'], migrate: ['framework-migration'],
    migration: ['framework-migration'], selenium: ['framework-migration'], playwright: ['framework-migration'],
    cypress: ['framework-migration'], bdd: ['bdd-scenarios'], gherkin: ['bdd-scenarios'],
    cucumber: ['bdd-scenarios'], security: ['security'], owasp: ['security'],
    performance: ['performance'], 'load test': ['performance'], jmeter: ['performance'],
    k6: ['performance'], 'api test': ['api-testing'], 'rest api': ['api-testing'],
    postman: ['api-testing'], endpoint: ['api-testing'], 'test data': ['test-data'],
    accessibility: ['accessibility'], wcag: ['accessibility'], a11y: ['accessibility'],
    'ci/cd': ['ci-cd'], 'github actions': ['ci-cd'], jenkins: ['ci-cd'], pipeline: ['ci-cd'],
    defect: ['defect-analysis'], bug: ['defect-analysis'], 'root cause': ['defect-analysis'],
    visual: ['visual-regression'], screenshot: ['visual-regression'],
    contract: ['contract-testing'], pact: ['contract-testing'],
    'code review': ['code-review'], review: ['code-review'],
    document: ['documentation'], docs: ['documentation'],
  };

  const boosted = new Set<string>();
  for (const [alias, cats] of Object.entries(aliases)) {
    if (q.includes(alias)) cats.forEach(c => boosted.add(c));
  }

  const tokens = q.split(/\s+/).filter(t => t.length >= 3 && !stopWords.has(t));

  const scored = prompts.map(p => {
    let score = 0;
    const pTitle = p.title.toLowerCase();
    const pDesc = p.description.toLowerCase();
    if (pTitle === q) score += 20;
    if (pTitle.includes(q)) score += 10;
    tokens.forEach(t => {
      if (pTitle.includes(t)) score += 3;
      if (pDesc.includes(t)) score += 2;
      if (p.tags.some(tag => tag.includes(t))) score += 2;
      if (p.category.includes(t)) score += 1;
    });
    if (boosted.has(p.category)) score += 5;
    return { prompt: p, score };
  }).filter(x => x.score > 0).sort((a, b) => b.score - a.score);

  if (scored.length === 0) return { mode: 'no_match' };

  // Pin to specific category if aliases are clear
  if (boosted.size >= 1 && boosted.size <= 2) {
    const matches = scored.filter(x => boosted.has(x.prompt.category)).slice(0, 5).map(x => x.prompt);
    return { mode: 'prompts', matches: matches.length > 0 ? matches : scored.slice(0, 5).map(x => x.prompt) };
  }

  const catCounts = new Map<PromptCategory, number>();
  for (const { prompt: p } of scored) catCounts.set(p.category, (catCounts.get(p.category) ?? 0) + 1);
  const isShort = q.split(/\s+/).length <= 2 && q.length <= 12;
  if (catCounts.size >= 3 || (isShort && catCounts.size >= 2)) {
    const chips = [...catCounts.entries()].sort((a, b) => b[1] - a[1])
      .map(([category, count]) => ({ category, count }));
    return { mode: 'categories', chips };
  }

  return { mode: 'prompts', matches: scored.slice(0, 5).map(x => x.prompt) };
}

// ─── Welcome message ──────────────────────────────────────────────────────────

const WELCOME: ChatMessage = {
  id: 'welcome',
  role: 'assistant',
  content:
    "Hi! I'm your PromptHub assistant. Tell me what you need — like **\"write BDD scenarios for a login flow\"** or **\"security testing for an API\"** — and I'll find the right prompt template and guide you through it.",
  type: 'text',
};

// ─── AssistantTab ─────────────────────────────────────────────────────────────

export function AssistantTab({ onOpenInPlayground, kbProjects }: AssistantTabProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([WELCOME]);
  const [input, setInput] = useState('');
  const [state, setState] = useState<AssistantState>('idle');
  const [selectedPrompt, setSelectedPrompt] = useState<Prompt | null>(null);
  const [variableValues, setVariableValues] = useState<Record<string, string>>({});
  const [currentVarIndex, setCurrentVarIndex] = useState(0);
  const [llmPicker, setLlmPicker] = useState<LLMPickerValue>(
    () => getDefaultLLMPickerValue() || { providerId: '', model: '', temperature: 0.3 },
  );
  const [selectedKbProject, setSelectedKbProject] = useState('');
  const [kbRetrievedContent, setKbRetrievedContent] = useState('');
  const [kbStatus, setKbStatus] = useState('');
  const [kbLoading, setKbLoading] = useState(false);
  const [copiedResult, setCopiedResult] = useState(false);
  const [additionalContext, setAdditionalContext] = useState('');
  const [promptWasModified, setPromptWasModified] = useState(false);
  const [saveNameInput, setSaveNameInput] = useState('');

  // Toolbar popover state
  const [showLLMPanel, setShowLLMPanel] = useState(false);
  const [showKBPanel, setShowKBPanel] = useState(false);
  const llmPanelRef = useRef<HTMLDivElement>(null);
  const kbPanelRef = useRef<HTMLDivElement>(null);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  // Close toolbar popovers on outside click
  useEffect(() => {
    if (!showLLMPanel && !showKBPanel) return;
    const handler = (e: MouseEvent) => {
      if (showLLMPanel && llmPanelRef.current && !llmPanelRef.current.contains(e.target as Node)) {
        setShowLLMPanel(false);
      }
      if (showKBPanel && kbPanelRef.current && !kbPanelRef.current.contains(e.target as Node)) {
        setShowKBPanel(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [showLLMPanel, showKBPanel]);

  // ─── Message helpers ───────────────────────────────────────────────────────

  function addMessage(msg: Omit<ChatMessage, 'id'>): string {
    const id = `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setMessages(prev => [...prev, { id, ...msg }]);
    return id;
  }

  function updateMessage(id: string, updates: Partial<ChatMessage>) {
    setMessages(prev => prev.map(m => (m.id === id ? { ...m, ...updates } : m)));
  }

  // ─── KB context ───────────────────────────────────────────────────────────

  async function fetchKBContext(promptText: string): Promise<string> {
    if (!selectedKbProject) return '';
    setKbLoading(true);
    try {
      const res = await fetch(kbProxyUrl('/api/search'), {
        method: 'POST',
        headers: kbAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          query: promptText.slice(0, 500),
          project_id: selectedKbProject,
          search_mode: 'hybrid',
          limit: 5,
          include_global: false,
          filters: { min_score: 0.3 },
        }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data.items?.length > 0) {
          const context = (data.items as Array<{ title: string; content: string }>)
            .map((item, i) => `[${i + 1}] ${item.title}\n${item.content}`)
            .join('\n\n---\n\n');
          setKbRetrievedContent(context);
          setKbStatus(`✓ ${data.items.length} sources`);
          return context;
        }
        setKbStatus('No context found');
      }
    } catch {
      setKbStatus('KB not reachable');
    } finally {
      setKbLoading(false);
    }
    return '';
  }

  // ─── Build final prompt ───────────────────────────────────────────────────

  function buildFinalPrompt(
    prompt: Prompt,
    vars: Record<string, string>,
    kbContext: string,
    extraContext?: string,
  ): string {
    let text = prompt.template;
    prompt.variables.forEach(v => {
      text = text.replaceAll(`{{${v.key}}}`, vars[v.key] || v.default || `[${v.label}]`);
    });
    if (extraContext?.trim()) {
      text += `\n\n---\n\n**Additional context / constraints provided by user:**\n${extraContext.trim()}`;
    }
    if (kbContext) {
      const projectName =
        kbProjects.find(p => p.id === selectedKbProject)?.name || selectedKbProject;
      text =
        `## Knowledge Base Context (from: ${projectName})\n\nUse the following project-specific context to ground your response:\n\n${kbContext}\n\n---\n\n## Prompt\n\n${text}`;
    }
    return text;
  }

  // ─── LLM execution ───────────────────────────────────────────────────────

  async function runPrompt(prompt: Prompt, vars: Record<string, string>) {
    const providerCode = FE_TO_BACKEND_PROVIDER[llmPicker.providerId];
    if (!providerCode) {
      addMessage({
        role: 'assistant',
        content:
          '⚠️ No LLM configured. Please select a provider in the **AI Settings** panel on the right.',
        type: 'error',
      });
      setState('done');
      return;
    }

    setState('running');

    const kbContext = kbRetrievedContent || (await fetchKBContext(prompt.template.slice(0, 500)));
    const finalPrompt = buildFinalPrompt(prompt, vars, kbContext, additionalContext);

    const streamingId = addMessage({
      role: 'assistant',
      content: '',
      type: 'result',
      streaming: true,
    });

    try {
      const result = await llmComplete({
        providerCode,
        model: llmPicker.model,
        temperature: llmPicker.temperature,
        maxTokens: 4096,
        messages: [
          {
            role: 'system',
            content:
              'You are an expert QA engineering assistant. Provide detailed, actionable, production-ready responses formatted in markdown.',
          },
          { role: 'user', content: finalPrompt },
        ],
      });

      // Client-side stream simulation — reveal 8 chars at a time
      const full = result.content || 'No response received.';
      const CHUNK = 8;
      let displayed = '';
      for (let i = 0; i < full.length; i += CHUNK) {
        displayed += full.slice(i, i + CHUNK);
        updateMessage(streamingId, { content: displayed, streaming: true });
        // eslint-disable-next-line no-await-in-loop
        await new Promise<void>(r => setTimeout(r, 12));
      }
      updateMessage(streamingId, { content: full, streaming: false });
      // After done — if prompt was modified, offer save to My Prompts
      if (promptWasModified) {
        addMessage({
          role: 'assistant',
          content: 'You added extra context that changed this prompt. Want to **save it as a custom prompt** in My Prompts for later reuse?',
          type: 'save_prompt_ask',
        });
      }
      setState('done');
    } catch (err) {
      const msg =
        err instanceof ApiRequestError
          ? err.message
          : err instanceof Error
            ? err.message
            : String(err);
      updateMessage(streamingId, { content: `❌ ${msg}`, type: 'error', streaming: false });
      setState('done');
    }
  }

  // ─── Variable collection ─────────────────────────────────────────────────

  function askNextVariable(prompt: Prompt, vars: Record<string, string>, idx: number) {
    if (idx >= prompt.variables.length) {
      const summary = prompt.variables.length > 0
        ? prompt.variables.map(v => `• **${v.label}**: ${vars[v.key] || v.default || '(default)'}`).join('\n') + '\n\n'
        : '';

      if (requiresPaste(prompt)) {
        // Prompt needs real code / data — ask the user to paste it
        addMessage({
          role: 'assistant',
          content: `${summary}This prompt needs your **actual code or test data** to work properly. Paste it below and I'll run the analysis — or click **Open in Playground** to use it there instead.`,
          type: 'context_ask',
        });
        setState('paste_input');
      } else {
        // All vars collected — ask for optional extra context before running
        addMessage({
          role: 'assistant',
          content: `${summary}Before I run this, is there any **extra context, constraints, or focus areas** you'd like to add? *(e.g. "focus on mobile", "BFSI compliance required", "limit to smoke tests")* — or press **Enter to skip** and run now.`,
          type: 'context_ask',
        });
        setState('adding_context');
      }
      return;
    }
    const variable = prompt.variables[idx];
    addMessage({
      role: 'assistant',
      content: variable.label,
      type: 'variable_ask',
      variableAsk: { variable, varIndex: idx, totalVars: prompt.variables.length },
    });
    setState('collecting_vars');
  }

  function answerVariable(value: string) {
    if (!selectedPrompt) return;
    const variable = selectedPrompt.variables[currentVarIndex];
    const displayValue = value.trim() || variable.default || '(skipped)';
    addMessage({ role: 'user', content: displayValue, type: 'text' });
    const newVars = { ...variableValues, [variable.key]: value.trim() || variable.default || '' };
    setVariableValues(newVars);
    const nextIdx = currentVarIndex + 1;
    setCurrentVarIndex(nextIdx);
    askNextVariable(selectedPrompt, newVars, nextIdx);
  }

  // ─── Prompt selection ─────────────────────────────────────────────────────

  function selectPrompt(prompt: Prompt) {
    setSelectedPrompt(prompt);
    const defaults: Record<string, string> = {};
    prompt.variables.forEach(v => { defaults[v.key] = v.default || ''; });
    setVariableValues(defaults);
    setCurrentVarIndex(0);
    setKbRetrievedContent('');
    setKbStatus('');

    addMessage({ role: 'user', content: `Use: **${prompt.title}**`, type: 'text' });
    addMessage({
      role: 'assistant',
      content: `Great choice! **${prompt.title}**\n\n${prompt.description}`,
      type: 'text',
    });

    // IDE-advisory prompts: show a choice card before collecting variables
    if (requiresIDE(prompt)) {
      addMessage({
        role: 'assistant',
        content: prompt.title,
        type: 'ide_advisory',
      });
      setState('ide_advisory');
      return;
    }

    if (prompt.variables.length === 0) {
      addMessage({
        role: 'assistant',
        content: 'This prompt has no variables — running it now...',
        type: 'text',
      });
      runPrompt(prompt, defaults);
    } else {
      addMessage({
        role: 'assistant',
        content: `I'll need a few details to customise this. ${prompt.variables.length} question${prompt.variables.length > 1 ? 's' : ''} to go:`,
        type: 'text',
      });
      askNextVariable(prompt, defaults, 0);
    }
  }

  // ─── Send handler ─────────────────────────────────────────────────────────

  async function handleSend() {
    const text = input.trim();
    if (!text && state !== 'adding_context') return; // allow empty only for skip
    if (state === 'running') return;
    setInput('');

    if (state === 'collecting_vars') {
      answerVariable(text);
      return;
    }

    if (state === 'paste_input') {
      if (!text) return; // paste is required — don't allow empty skip
      addMessage({ role: 'user', content: `\`\`\`\n${text}\n\`\`\``, type: 'text' });
      setAdditionalContext(text);
      setPromptWasModified(true);
      addMessage({ role: 'assistant', content: 'Got it — running the analysis against your code/data now...', type: 'text' });
      if (selectedPrompt) runPrompt(selectedPrompt, variableValues);
      return;
    }

    if (state === 'adding_context') {
      const hasExtra = text.length > 0;
      if (hasExtra) {
        addMessage({ role: 'user', content: text, type: 'text' });
        setAdditionalContext(text);
        setPromptWasModified(true);
        addMessage({ role: 'assistant', content: 'Got it — adding your context to the prompt. Running now...', type: 'text' });
      } else {
        addMessage({ role: 'user', content: '*(no extra context)*', type: 'text' });
        setAdditionalContext('');
        setPromptWasModified(false);
        addMessage({ role: 'assistant', content: 'Running the prompt now...', type: 'text' });
      }
      if (selectedPrompt) runPrompt(selectedPrompt, variableValues);
      return;
    }

    if (state === 'save_prompt_naming') {
      // User typed the name for their custom prompt
      const name = text.trim();
      if (name && selectedPrompt) {
        saveAsCustomPrompt(name);
      } else {
        addMessage({ role: 'assistant', content: 'No problem — skipped saving.', type: 'text' });
        setState('done');
      }
      return;
    }

    addMessage({ role: 'user', content: text, type: 'text' });
    setState('matching');

    const analysis = await llmAnalyseQuery(text, PROMPTS, llmPicker);

    if (analysis.mode === 'no_match') {
      addMessage({
        role: 'assistant',
        content:
          "I couldn't find a matching prompt for that. Try describing your testing need differently, e.g. **\"API security testing\"** or **\"BDD scenarios for checkout\"**.",
        type: 'text',
      });
      setState('idle');
      return;
    }

    if (analysis.mode === 'categories') {
      setState('narrowing');
      addMessage({
        role: 'assistant',
        content: `I found prompts across **${analysis.chips.length} areas**. Which one fits what you need?`,
        type: 'category_chips',
        categoryChips: analysis.chips,
      });
      return;
    }

    setState('suggesting');
    addMessage({
      role: 'assistant',
      content: `Found ${analysis.matches.length} matching prompt${analysis.matches.length > 1 ? 's' : ''} for you:`,
      type: 'prompt_cards',
      promptCards: analysis.matches,
    });
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      // Allow empty Enter to skip optional context step only
      if (state === 'adding_context') {
        handleSend();
      } else if (input.trim()) {
        handleSend();
      }
      // paste_input: require content — Shift+Enter for new lines, plain Enter does nothing when empty
    }
  }

  // ─── Category drill-down ──────────────────────────────────────────────────

  function handleCategoryPick(category: PromptCategory) {
    const meta = CATEGORY_META[category];
    addMessage({ role: 'user', content: `${meta.icon} ${meta.label}`, type: 'text' });
    const inCat = PROMPTS.filter(p => p.category === category);
    setState('suggesting');
    addMessage({
      role: 'assistant',
      content: `Here are all **${inCat.length}** prompts in ${meta.icon} **${meta.label}**:`,
      type: 'prompt_cards',
      promptCards: inCat,
    });
  }

  // ─── IDE advisory: continue as generic guide ──────────────────────────────

  function continueAsGenericGuide() {
    if (!selectedPrompt) return;
    addMessage({ role: 'user', content: 'Generate generic guide', type: 'text' });
    if (selectedPrompt.variables.length === 0) {
      addMessage({ role: 'assistant', content: 'Running the generic guide now…', type: 'text' });
      runPrompt(selectedPrompt, variableValues);
    } else {
      addMessage({
        role: 'assistant',
        content: `I'll need a few details to customise this. ${selectedPrompt.variables.length} question${selectedPrompt.variables.length > 1 ? 's' : ''} to go:`,
        type: 'text',
      });
      askNextVariable(selectedPrompt, variableValues, 0);
    }
  }

  // ─── Post-result actions ──────────────────────────────────────────────────

  function resetConversation() {
    setMessages([WELCOME]);
    setState('idle');
    setSelectedPrompt(null);
    setVariableValues({});
    setCurrentVarIndex(0);
    setKbRetrievedContent('');
    setKbStatus('');
    setAdditionalContext('');
    setPromptWasModified(false);
    setSaveNameInput('');
    inputRef.current?.focus();
  }

  async function copyResult() {
    const resultMsg = [...messages].reverse().find(m => m.type === 'result' && !m.streaming);
    if (!resultMsg) return;
    await navigator.clipboard.writeText(resultMsg.content);
    setCopiedResult(true);
    toast.success('Copied to clipboard');
    setTimeout(() => setCopiedResult(false), 2000);
  }

  // ─── Export helpers ───────────────────────────────────────────────────────

  function getResultText(): string {
    return [...messages].reverse().find(m => m.type === 'result' && !m.streaming)?.content ?? '';
  }

  function exportToDoc() {
    const text = getResultText();
    if (!text) return;
    const title = selectedPrompt?.title ?? 'PromptHub Output';
    // Convert plain markdown to Word-compatible HTML
    const html = markdownToWordHtml(text, title);
    const blob = new Blob(['\uFEFF', html], { type: 'application/msword' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${slugify(title)}.doc`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success('Downloaded as .doc');
  }

  function exportToCsv() {
    const text = getResultText();
    if (!text) return;
    const title = selectedPrompt?.title ?? 'PromptHub Output';
    const csv = markdownToCsv(text, title);
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${slugify(title)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success('Downloaded as .csv — open with Excel');
  }

  // ─── Save as Custom Prompt ────────────────────────────────────────────────

  function saveAsCustomPrompt(name: string) {
    if (!selectedPrompt) return;
    // Build the template with extra context baked in
    let template = selectedPrompt.template;
    if (additionalContext.trim()) {
      template += `\n\n---\n\n**Additional context / constraints:**\n${additionalContext.trim()}`;
    }
    const cp = {
      id: `custom-${Date.now()}`,
      name,
      basedOn: selectedPrompt.title,
      category: selectedPrompt.category,
      template,
      variables: variableValues,
      savedAt: new Date().toISOString(),
    };
    try {
      const stored = localStorage.getItem('zenseai_custom_prompts');
      const existing = stored ? JSON.parse(stored) : [];
      localStorage.setItem('zenseai_custom_prompts', JSON.stringify([...existing, cp]));
      addMessage({
        role: 'assistant',
        content: `✅ Saved **"${name}"** to My Prompts. You can find and reuse it anytime from the **My Prompts** tab.`,
        type: 'text',
      });
      toast.success(`Saved "${name}" to My Prompts`);
    } catch {
      toast.error('Could not save — localStorage unavailable');
    }
    setSaveNameInput('');
    setState('done');
  }

  async function saveToKB() {
    const resultMsg = [...messages].reverse().find(m => m.type === 'result' && !m.streaming);
    if (!resultMsg || !selectedPrompt) return;
    try {
      const res = await fetch(kbProxyUrl('/api/documents'), {
        method: 'POST',
        headers: kbAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          title: `${selectedPrompt.title} — ${new Date().toLocaleDateString()}`,
          content: resultMsg.content,
          project_id: selectedKbProject || undefined,
          metadata: { source: 'prompthub-assistant', prompt_id: selectedPrompt.id },
        }),
      });
      if (res.ok) {
        toast.success('Saved to Knowledge Base');
      } else {
        toast.error('Failed to save — check KB service');
      }
    } catch {
      toast.error('KB not reachable');
    }
  }

  // ─── Derived state ────────────────────────────────────────────────────────

  const hasResult = messages.some(m => m.type === 'result' && !m.streaming);
  const isRunning = state === 'running';
  const activeVarAsk = state === 'collecting_vars'
    ? [...messages].reverse().find(m => m.type === 'variable_ask')
    : null;
  const isAddingContext = state === 'adding_context';
  const isPasteInput = state === 'paste_input';
  const isSaveNaming = state === 'save_prompt_naming';
  // The result shown in the right panel: prefer the streaming one so the panel
  // updates live; fall back to the last completed result.
  const activeResult =
    [...messages].reverse().find(m => m.type === 'result' && m.streaming) ||
    [...messages].reverse().find(m => m.type === 'result' && !m.streaming);

  const [resultExpanded, setResultExpanded] = useState(false);

  // ─── Render ───────────────────────────────────────────────────────────────

  return (
    <div className="flex-1 grid grid-cols-12 min-h-0 overflow-hidden">

      {/* ══ LEFT: Chat column (7/12) — hidden when result is expanded ════ */}
      <div className={`${resultExpanded ? 'hidden' : 'col-span-12 lg:col-span-7'} flex flex-col min-h-0 border-r`}>

        {/* Settings toolbar */}
        <div className="shrink-0 border-b bg-muted/5">
          {/* Top row: LLM + KB inline selectors */}
          <div className="flex items-stretch min-h-0 divide-x">

            {/* ── LLM selector ── */}
            <div className="relative flex-1 min-w-0">
              <button
                type="button"
                onClick={() => { setShowLLMPanel(v => !v); setShowKBPanel(false); }}
                className="w-full flex items-center gap-2 px-3 py-2 hover:bg-muted/40 transition-colors text-left"
              >
                <Settings2 className="h-3.5 w-3.5 text-violet-500 shrink-0" />
                <div className="flex-1 min-w-0">
                  <p className="text-[10px] text-muted-foreground leading-none mb-0.5">LLM Model</p>
                  <p className="text-xs font-medium truncate leading-none">
                    {llmPicker.model
                      ? llmPicker.model.split('/').pop() || llmPicker.model
                      : <span className="text-muted-foreground italic">Not configured</span>}
                  </p>
                </div>
                <ChevronDown className={`h-3 w-3 text-muted-foreground shrink-0 transition-transform ${showLLMPanel ? 'rotate-180' : ''}`} />
              </button>
              {showLLMPanel && (
                <div
                  ref={llmPanelRef}
                  className="absolute top-full left-0 right-0 z-50 border-x border-b rounded-b-xl bg-card shadow-lg p-3 max-h-[420px] overflow-y-auto"
                >
                  <LLMProviderModelPicker value={llmPicker} onChange={v => { setLlmPicker(v); }} />
                </div>
              )}
            </div>

            {/* ── KB selector ── */}
            <div className="relative flex-1 min-w-0">
              <button
                type="button"
                onClick={() => { setShowKBPanel(v => !v); setShowLLMPanel(false); }}
                className="w-full flex items-center gap-2 px-3 py-2 hover:bg-muted/40 transition-colors text-left"
              >
                <Database className={`h-3.5 w-3.5 shrink-0 ${selectedKbProject ? 'text-emerald-500' : 'text-teal-500'}`} />
                <div className="flex-1 min-w-0">
                  <p className="text-[10px] text-muted-foreground leading-none mb-0.5">Knowledge Base</p>
                  <p className={`text-xs font-medium truncate leading-none ${selectedKbProject ? 'text-emerald-600' : ''}`}>
                    {selectedKbProject
                      ? kbProjects.find(p => p.id === selectedKbProject)?.name || 'Selected'
                      : <span className="text-muted-foreground italic">None (generic)</span>}
                  </p>
                </div>
                <ChevronDown className={`h-3 w-3 text-muted-foreground shrink-0 transition-transform ${showKBPanel ? 'rotate-180' : ''}`} />
              </button>
              {showKBPanel && (
                <div
                  ref={kbPanelRef}
                  className="absolute top-full left-0 right-0 z-50 border-x border-b rounded-b-xl bg-card shadow-lg p-3"
                >
                  <div className="space-y-1">
                    {/* None option */}
                    <button
                      type="button"
                      onClick={() => { setSelectedKbProject(''); setKbRetrievedContent(''); setKbStatus(''); setShowKBPanel(false); }}
                      className={`w-full text-left px-3 py-2 rounded-lg text-xs transition-colors ${!selectedKbProject ? 'bg-foreground text-background font-medium' : 'hover:bg-muted'}`}
                    >
                      None (generic)
                    </button>
                    {kbProjects.map(p => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => { setSelectedKbProject(p.id); setKbRetrievedContent(''); setKbStatus(''); setShowKBPanel(false); }}
                        className={`w-full text-left px-3 py-2 rounded-lg text-xs transition-colors flex items-center justify-between ${selectedKbProject === p.id ? 'bg-foreground text-background font-medium' : 'hover:bg-muted'}`}
                      >
                        <span className="truncate">{p.name}</span>
                        {p.items_count > 0 && <span className="text-[10px] opacity-60 ml-2 shrink-0">{p.items_count} items</span>}
                      </button>
                    ))}
                    {kbProjects.length === 0 && (
                      <p className="text-[10px] text-muted-foreground px-3 py-2">
                        Start the Knowledge Base service to enable grounding.
                      </p>
                    )}
                  </div>
                  {kbLoading && (
                    <p className="text-[10px] text-blue-600 mt-2 flex items-center gap-1">
                      <Loader2 className="h-3 w-3 animate-spin" /> Fetching context…
                    </p>
                  )}
                  {!kbLoading && kbStatus && (
                    <p className={`text-[10px] mt-2 font-medium ${kbStatus.startsWith('✓') ? 'text-emerald-600' : 'text-muted-foreground'}`}>
                      {kbStatus}
                    </p>
                  )}
                </div>
              )}
            </div>

            {/* ── New chat ── */}
            {state !== 'idle' && (
              <button
                type="button"
                onClick={resetConversation}
                className="flex items-center gap-1.5 px-3 py-2 text-xs text-muted-foreground hover:bg-muted/40 transition-colors shrink-0"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">New chat</span>
              </button>
            )}
          </div>
        </div>

        {/* Messages */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {messages.map(msg => (
            <MessageBubble
              key={msg.id}
              msg={msg}
              onSelectPrompt={selectPrompt}
              onAnswerVariable={answerVariable}
              onCategoryPick={handleCategoryPick}
              onIdeAdvisoryChoice={(choice) => {
                if (choice === 'generic') {
                  continueAsGenericGuide();
                } else {
                  // Render the prompt template (with variables filled) and put it
                  // directly in the result panel — no LLM run needed.
                  if (selectedPrompt) {
                    const rendered = buildFinalPrompt(selectedPrompt, variableValues, '', '');
                    addMessage({
                      role: 'assistant',
                      content: rendered,
                      type: 'result',
                      streaming: false,
                      isTemplate: true,
                    });
                  }
                  addMessage({
                    role: 'assistant',
                    content: [
                      '## How to use this prompt in your IDE',
                      '',
                      'The rendered prompt is now in the **result panel →**. Copy it, then follow the steps for your IDE:',
                      '',
                      '### VS Code Copilot (Agent mode)',
                      '1. Open your test project in VS Code',
                      '2. Open Copilot Chat (`Ctrl+Alt+I` / `Cmd+Alt+I`) and switch to **Agent** mode',
                      '3. Paste the prompt — Copilot Agent will read your source files and convert them automatically',
                      '',
                      '### Cursor',
                      '1. Open your project and press `Ctrl+L` to open AI chat',
                      '2. Paste the prompt and type `@codebase` or `@<your test folder>` so Cursor can access your files',
                      '',
                      '### Windsurf',
                      '1. Open Cascade (`Ctrl+L`) in your project',
                      '2. Paste the prompt — Cascade reads your workspace automatically',
                      '',
                      '> **Tip:** Use the **Copy** button at the top of the result panel to grab the full prompt.',
                    ].join('\n'),
                    type: 'text',
                  });
                  setState('done');
                }
              }}
              onAnswerSavePrompt={(choice) => {
                if (choice === 'yes') {
                  addMessage({
                    role: 'assistant',
                    content: 'What would you like to call this prompt? Type a name below:',
                    type: 'text',
                  });
                  setState('save_prompt_naming');
                } else {
                  addMessage({ role: 'assistant', content: 'No problem — skipped saving.', type: 'text' });
                  setState('done');
                }
              }}
            />
          ))}
          <div ref={messagesEndRef} />
        </div>

        {/* Paste-input shortcut bar */}
        {isPasteInput && selectedPrompt && (
          <div className="px-4 py-2 border-t flex items-center gap-2 shrink-0 bg-amber-500/5">
            <span className="text-[11px] text-amber-700 font-medium flex-1">
              📎 Paste your code or test data in the box below, or use the Playground for a larger editor.
            </span>
            <Button
              size="sm"
              variant="outline"
              className="gap-1.5 h-7 text-xs shrink-0"
              onClick={() => onOpenInPlayground(selectedPrompt, variableValues)}
            >
              <ExternalLink className="h-3 w-3" /> Open in Playground
            </Button>
          </div>
        )}

        {/* Input area */}
        <div className="shrink-0 border-t p-3">
          <div className="flex gap-2 items-end">
            <Textarea
              ref={inputRef}
              value={input}
              onChange={e => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder={
                isSaveNaming
                  ? 'Type a name for your custom prompt...'
                  : isPasteInput
                    ? 'Paste your code or test data here... (Shift+Enter for new lines, Enter to send)'
                    : isAddingContext
                      ? 'Add extra context... or press Enter to skip'
                      : activeVarAsk?.variableAsk
                        ? `Enter ${activeVarAsk.variableAsk.variable.label.toLowerCase()}...`
                        : 'Describe what you need, e.g. "BDD scenarios for login"...'
              }
              className={`flex-1 resize-none text-sm min-h-[40px] ${isPasteInput ? 'min-h-[120px] max-h-[300px] font-mono text-xs' : 'max-h-[120px]'}`}
              rows={isPasteInput ? 6 : 1}
              disabled={isRunning}
            />
            <Button
              onClick={handleSend}
              disabled={(!input.trim() && !isAddingContext) || isRunning}
              size="icon"
              className="shrink-0 h-10 w-10"
            >
              {isRunning
                ? <Loader2 className="h-4 w-4 animate-spin" />
                : <Send className="h-4 w-4" />}
            </Button>
          </div>
          <p className="text-[10px] text-muted-foreground mt-1.5">
            {isPasteInput
              ? 'Shift+Enter for new lines · Enter to run · or use Open in Playground above'
              : isAddingContext
                ? 'Enter to skip · Shift+Enter for new line'
                : 'Enter to send · Shift+Enter for new line'}
          </p>
        </div>
      </div>

      {/* ══ RIGHT: Result panel — 5/12 normally, full-width when expanded ═ */}
      <div className={`${resultExpanded ? 'col-span-12' : 'col-span-12 lg:col-span-5'} min-h-0 flex flex-col overflow-hidden bg-muted/10`}>
        {activeResult ? (
          <ResultPane
            result={activeResult}
            prompt={selectedPrompt}
            variableValues={variableValues}
            onCopy={copyResult}
            onOpenInPlayground={selectedPrompt ? () => onOpenInPlayground(selectedPrompt, variableValues) : undefined}
            onExportDoc={exportToDoc}
            onExportCsv={exportToCsv}
            onSaveToKB={selectedKbProject ? saveToKB : undefined}
            copiedResult={copiedResult}
            expanded={resultExpanded}
            onToggleExpand={() => setResultExpanded(v => !v)}
          />
        ) : (
          <ResultPanelPlaceholder isRunning={isRunning} />
        )}
      </div>
    </div>
  );
}

// ─── Export utilities ─────────────────────────────────────────────────────────

function slugify(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
}

/**
 * Convert a plain-markdown string to a minimal Word-compatible HTML document.
 * Word can open `.doc` files that contain HTML with the correct MIME type.
 */
function markdownToWordHtml(md: string, title: string): string {
  let body = md
    // Headings
    .replace(/^### (.+)$/gm, '<h3>$1</h3>')
    .replace(/^## (.+)$/gm, '<h2>$1</h2>')
    .replace(/^# (.+)$/gm, '<h1>$1</h1>')
    // Bold
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    // Italic
    .replace(/\*(.+?)\*/g, '<em>$1</em>')
    // Inline code
    .replace(/`([^`]+)`/g, '<code style="font-family:Courier New;background:#f0f0f0;padding:1px 4px">$1</code>')
    // Horizontal rule
    .replace(/^---$/gm, '<hr/>')
    // Unordered list items
    .replace(/^[-*] (.+)$/gm, '<li>$1</li>')
    // Ordered list items
    .replace(/^\d+\. (.+)$/gm, '<li>$1</li>')
    // Markdown tables → HTML table
    .replace(/(\|.+\|\n)+/g, (table) => {
      const rows = table.trim().split('\n').filter(r => !/^\|[-: |]+\|$/.test(r));
      const html = rows.map((row, i) => {
        const cells = row.split('|').slice(1, -1).map(c => c.trim());
        const tag = i === 0 ? 'th' : 'td';
        return `<tr>${cells.map(c => `<${tag} style="border:1px solid #ccc;padding:4px 8px">${c}</${tag}>`).join('')}</tr>`;
      }).join('');
      return `<table style="border-collapse:collapse;width:100%;margin:8px 0">${html}</table>`;
    })
    // Blank lines → paragraph breaks
    .replace(/\n{2,}/g, '</p><p>')
    // Remaining single newlines
    .replace(/\n/g, '<br/>');

  // Wrap consecutive <li> in <ul>
  body = body.replace(/(<li>.*?<\/li>(\s*<br\/>)?)+/gs, match =>
    `<ul style="margin:4px 0 4px 20px">${match.replace(/<br\/>/g, '')}</ul>`,
  );

  return `
<html xmlns:o="urn:schemas-microsoft-com:office:office"
      xmlns:w="urn:schemas-microsoft-com:office:word"
      xmlns="http://www.w3.org/TR/REC-html40">
<head>
  <meta charset="UTF-8"/>
  <title>${title}</title>
  <!--[if gte mso 9]>
  <xml><w:WordDocument><w:View>Print</w:View><w:Zoom>100</w:Zoom></w:WordDocument></xml>
  <![endif]-->
  <style>
    body { font-family: Calibri, Arial, sans-serif; font-size: 11pt; line-height: 1.6; margin: 2cm; }
    h1 { font-size: 18pt; color: #1a1a2e; } h2 { font-size: 14pt; } h3 { font-size: 12pt; }
    code { font-family: Courier New; font-size: 10pt; }
    table { border-collapse: collapse; width: 100%; }
    th { background: #f0f0f0; font-weight: bold; }
  </style>
</head>
<body><p>${body}</p></body>
</html>`.trim();
}

/**
 * Extract markdown tables from content and return as CSV rows.
 * If no tables are found, returns the entire content as a single-column CSV.
 */
function markdownToCsv(md: string, title: string): string {
  const tableRegex = /(\|.+\|\n)+/g;
  const tables = md.match(tableRegex);

  if (tables && tables.length > 0) {
    return tables.map((table, tIdx) => {
      const rows = table.trim().split('\n').filter(r => !/^\|[-: |]+\|$/.test(r));
      const csvRows = rows.map(row =>
        row.split('|').slice(1, -1)
          .map(c => `"${c.trim().replace(/"/g, '""')}"`)
          .join(','),
      );
      return (tIdx > 0 ? '\n' : '') + csvRows.join('\n');
    }).join('\n');
  }

  // No tables — export full text as a two-column CSV: Section, Content
  const rows: string[] = [`"Section","Content"`];
  let currentSection = title;
  for (const line of md.split('\n')) {
    const heading = line.match(/^#{1,3} (.+)$/);
    if (heading) { currentSection = heading[1]; continue; }
    const trimmed = line.trim();
    if (trimmed) {
      rows.push(`"${currentSection.replace(/"/g, '""')}","${trimmed.replace(/"/g, '""')}"`);
    }
  }
  return rows.join('\n');
}

// ─── ResultPanelPlaceholder ───────────────────────────────────────────────────

function ResultPanelPlaceholder({ isRunning }: { isRunning: boolean }) {
  return (
    <div className="flex-1 flex flex-col items-center justify-center p-8 text-center gap-4">
      {isRunning ? (
        <>
          <ThinkingIndicator />
          <p className="text-xs text-muted-foreground mt-2">Your result will appear here…</p>
        </>
      ) : (
        <>
          <div className="h-14 w-14 rounded-2xl bg-gradient-to-br from-amber-500/20 to-orange-500/20 flex items-center justify-center">
            <FileText className="h-7 w-7 text-amber-500/60" />
          </div>
          <div>
            <p className="text-sm font-medium text-muted-foreground">Output will appear here</p>
            <p className="text-xs text-muted-foreground/60 mt-1">
              Select a prompt on the left and run it to see the result
            </p>
          </div>
        </>
      )}
    </div>
  );
}

// ─── ResultPane ───────────────────────────────────────────────────────────────

function ResultPane({
  result,
  prompt,
  variableValues,
  onCopy,
  onOpenInPlayground,
  onExportDoc,
  onExportCsv,
  onSaveToKB,
  copiedResult,
  expanded,
  onToggleExpand,
}: {
  result: ChatMessage;
  prompt: Prompt | null;
  variableValues: Record<string, string>;
  onCopy: () => void;
  onOpenInPlayground?: () => void;
  onExportDoc: () => void;
  onExportCsv: () => void;
  onSaveToKB?: () => void;
  copiedResult: boolean;
  expanded: boolean;
  onToggleExpand: () => void;
}) {
  const isTemplate = result.isTemplate === true;

  return (
    <div className="flex flex-col min-h-0 h-full">
      {/* Toolbar */}
      <div className="shrink-0 border-b px-4 py-2 flex items-center gap-2 bg-card">
        {prompt && (
          <span className="text-xs font-semibold truncate flex-1 text-muted-foreground">
            {isTemplate ? '📋' : (CATEGORY_META[prompt.category]?.icon ?? '')}{' '}{prompt.title}
          </span>
        )}
        {!prompt && <span className="flex-1 text-xs text-muted-foreground">{isTemplate ? '📋 Prompt Template' : 'Result'}</span>}
        {isTemplate && (
          <span className="text-[10px] text-blue-600 font-medium shrink-0">Copy → paste in IDE</span>
        )}
        {result.streaming && (
          <span className="text-[10px] text-amber-600 flex items-center gap-1 shrink-0">
            <Loader2 className="h-3 w-3 animate-spin" /> Generating…
          </span>
        )}
        <div className="flex items-center gap-1 shrink-0">
          <Button size="sm" variant="ghost" className="h-7 gap-1 text-xs" onClick={onCopy}>
            {copiedResult ? <Check className="h-3.5 w-3.5 text-green-500" /> : <Copy className="h-3.5 w-3.5" />}
          </Button>
          <Button size="sm" variant="ghost" className="h-7 gap-1 text-xs" onClick={onExportDoc} title="Export .doc">
            <FileText className="h-3.5 w-3.5" />
          </Button>
          <Button size="sm" variant="ghost" className="h-7 gap-1 text-xs" onClick={onExportCsv} title="Export .csv">
            <Sheet className="h-3.5 w-3.5" />
          </Button>
          {onOpenInPlayground && (
            <Button size="sm" variant="ghost" className="h-7 gap-1 text-xs" onClick={onOpenInPlayground} title="Open in Playground">
              <ExternalLink className="h-3.5 w-3.5" />
            </Button>
          )}
          {onSaveToKB && (
            <Button size="sm" variant="ghost" className="h-7 gap-1 text-xs" onClick={onSaveToKB} title="Save to KB">
              <Database className="h-3.5 w-3.5" />
            </Button>
          )}
          <Button
            size="sm"
            variant="ghost"
            className="h-7 gap-1 text-xs"
            onClick={onToggleExpand}
            title={expanded ? 'Collapse' : 'Expand'}
          >
            {expanded
              ? <Minimize2 className="h-3.5 w-3.5" />
              : <Maximize2 className="h-3.5 w-3.5" />}
          </Button>
        </div>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto p-5">
        {result.streaming && !result.content ? (
          <ThinkingIndicator />
        ) : (
          <pre className="whitespace-pre-wrap text-sm leading-relaxed font-sans">
            {result.content}
            {result.streaming && (
              <span className="inline-block w-1.5 h-4 bg-foreground/70 ml-0.5 animate-pulse align-middle" />
            )}
          </pre>
        )}
      </div>
    </div>
  );
}

// ─── SidebarSection ───────────────────────────────────────────────────────────

function SidebarSection({
  icon,
  iconBg,
  title,
  defaultOpen = false,
  children,
}: {
  icon: React.ReactNode;
  iconBg: string;
  title: string;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="border-b">
      <button
        onClick={() => setOpen(o => !o)}
        className="w-full flex items-center justify-between gap-2 px-3 py-2.5 text-left hover:bg-muted/40 transition-colors"
      >
        <div className="flex items-center gap-2 min-w-0">
          <div className={`w-6 h-6 rounded-md flex items-center justify-center shrink-0 ${iconBg}`}>
            {icon}
          </div>
          <span className="text-xs font-semibold truncate">{title}</span>
        </div>
        <ChevronDown
          className={`h-3.5 w-3.5 text-muted-foreground transition-transform duration-200 shrink-0 ${open ? 'rotate-180' : ''}`}
        />
      </button>
      <div
        className={`grid transition-all duration-200 ease-in-out ${open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'}`}
      >
        <div className="overflow-hidden">
          <div className="px-3 pb-3 pt-1">
            {children}
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── MessageBubble ────────────────────────────────────────────────────────────

interface MessageBubbleProps {
  msg: ChatMessage;
  onSelectPrompt: (prompt: Prompt) => void;
  onAnswerVariable: (value: string) => void;
  onAnswerSavePrompt: (choice: 'yes' | 'no') => void;
  onCategoryPick: (category: PromptCategory) => void;
  onIdeAdvisoryChoice: (choice: 'generic' | 'ide') => void;
}

function MessageBubble({ msg, onSelectPrompt, onAnswerVariable, onAnswerSavePrompt, onCategoryPick, onIdeAdvisoryChoice }: MessageBubbleProps) {
  if (msg.role === 'user') {
    return (
      <div className="flex justify-end">
        <div className="max-w-[75%] bg-foreground text-background rounded-2xl rounded-tr-sm px-4 py-2.5 text-sm">
          <SimpleMarkdown text={msg.content} />
        </div>
      </div>
    );
  }

  return (
    <div className="flex gap-3 items-start">
      {/* Bot avatar */}
      <div className="shrink-0 h-7 w-7 rounded-full bg-gradient-to-br from-amber-500 to-orange-600 flex items-center justify-center mt-0.5">
        <Bot className="h-4 w-4 text-white" />
      </div>

      <div className="flex-1 min-w-0 space-y-3">

        {/* Plain text / error */}
        {(msg.type === 'text' || msg.type === 'error') && (
          <div className={`text-sm leading-relaxed ${msg.type === 'error' ? 'text-red-600' : ''}`}>
            <SimpleMarkdown text={msg.content} />
          </div>
        )}

        {/* LLM result — compact badge; full output is in the right panel */}
        {msg.type === 'result' && (
          <div className="rounded-xl border bg-muted/20 px-4 py-2.5 flex items-center gap-2">
            {msg.streaming && !msg.content ? (
              <ThinkingIndicator />
            ) : msg.streaming ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin text-amber-500 shrink-0" />
                <span className="text-xs text-muted-foreground">Generating — see result panel →</span>
              </>
            ) : (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                <span className="text-xs text-muted-foreground">Output ready — see result panel →</span>
              </>
            )}
          </div>
        )}

        {/* IDE advisory card */}
        {msg.type === 'ide_advisory' && (
          <div className="rounded-xl border border-amber-200 bg-amber-50/60 dark:bg-amber-900/10 dark:border-amber-800/40 p-4 space-y-3">
            <div className="flex items-start gap-2">
              <span className="text-lg shrink-0">🖥️</span>
              <div>
                <p className="text-sm font-semibold text-amber-900 dark:text-amber-200">
                  This prompt works best inside your IDE
                </p>
                <p className="text-xs text-amber-800/80 dark:text-amber-300/70 mt-1 leading-relaxed">
                  <strong>Migrating actual code</strong> (e.g. your Selenium test suite) requires access
                  to your real project files. The chat can generate a <em>generic migration guide</em>, but
                  to convert your specific tests you'll need to use this prompt in
                  VS&nbsp;Code&nbsp;Copilot, Cursor, or Windsurf — where the LLM can read your source files directly.
                </p>
              </div>
            </div>
            <div className="flex flex-col sm:flex-row gap-2">
              <button
                onClick={() => onIdeAdvisoryChoice('ide')}
                className="flex-1 flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold transition-colors"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Show me how to use this in my IDE
              </button>
              <button
                onClick={() => onIdeAdvisoryChoice('generic')}
                className="flex-1 flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg border border-amber-300 dark:border-amber-700 hover:bg-amber-100/50 dark:hover:bg-amber-900/20 text-amber-800 dark:text-amber-300 text-xs font-medium transition-colors"
              >
                Generate generic guide anyway
              </button>
            </div>
          </div>
        )}

        {/* Category chips — drill-down for broad queries */}
        {msg.type === 'category_chips' && msg.categoryChips && (
          <div className="space-y-2">
            {msg.content && (
              <p className="text-sm text-muted-foreground">{msg.content}</p>
            )}
            <div className="flex flex-wrap gap-2">
              {msg.categoryChips.map(({ category, count }) => {
                const meta = CATEGORY_META[category];
                return (
                  <button
                    key={category}
                    onClick={() => onCategoryPick(category)}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-medium transition-all hover:shadow-sm hover:scale-[1.03] ${meta.color}`}
                  >
                    <span>{meta.icon}</span>
                    <span>{meta.label}</span>
                    <span className="opacity-60">({count})</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Matched prompt cards */}
        {msg.type === 'prompt_cards' && (
          <div className="space-y-2">
            {msg.content && (
              <p className="text-sm text-muted-foreground">{msg.content}</p>
            )}
            <div className="space-y-2 max-h-[420px] overflow-y-auto pr-1">
            {msg.promptCards?.map(p => {
              const meta = CATEGORY_META[p.category];
              return (
                <div
                  key={p.id}
                  className="border rounded-xl p-3 hover:border-foreground/30 hover:shadow-sm transition-all"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-0.5 flex-wrap">
                        <span className="text-sm">{meta.icon}</span>
                        <span className="font-semibold text-sm truncate">{p.title}</span>
                        <span className={`px-2 py-0.5 rounded text-[10px] font-medium border shrink-0 ${meta.color}`}>
                          {meta.label}
                        </span>
                      </div>
                      <p className="text-xs text-muted-foreground line-clamp-2">{p.description}</p>
                      <div className="flex items-center gap-2 mt-1 flex-wrap">
                        {p.variables.length > 0 && (
                          <span className="text-[10px] text-muted-foreground">
                            {p.variables.length} variable{p.variables.length > 1 ? 's' : ''} to fill
                          </span>
                        )}
                        {requiresPaste(p) && (
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-medium bg-amber-500/10 text-amber-600 border border-amber-200">
                            📎 Needs code/data
                          </span>
                        )}
                        {requiresIDE(p) && (
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-medium bg-blue-500/10 text-blue-600 border border-blue-200">
                            🖥️ Best in IDE
                          </span>
                        )}
                      </div>
                    </div>
                    <Button
                      size="sm"
                      className="shrink-0 h-8 text-xs gap-1"
                      onClick={() => onSelectPrompt(p)}
                    >
                      Use This <ChevronRight className="h-3 w-3" />
                    </Button>
                  </div>
                </div>
              );
            })}
            </div>
          </div>
        )}

        {/* Variable ask */}
        {msg.type === 'variable_ask' && msg.variableAsk && (
          <div className="space-y-2.5">
            <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
              <span>
                Variable {msg.variableAsk.varIndex + 1} of {msg.variableAsk.totalVars}
              </span>
            </div>
            <p className="text-sm font-medium">{msg.variableAsk.variable.label}</p>
            {/* Select → chips */}
            {msg.variableAsk.variable.type === 'select' &&
              msg.variableAsk.variable.options && (
                <div className="flex flex-wrap gap-1.5">
                  {msg.variableAsk.variable.options.map(opt => (
                    <button
                      key={opt}
                      onClick={() => onAnswerVariable(opt)}
                      className={`px-3 py-1 rounded-full text-xs border transition-all hover:bg-foreground hover:text-background ${
                        msg.variableAsk!.variable.default === opt
                          ? 'border-foreground/60 bg-foreground/10 font-medium'
                          : 'border-border'
                      }`}
                    >
                      {opt}
                      {msg.variableAsk!.variable.default === opt && (
                        <span className="ml-1 text-[9px] opacity-60">(default)</span>
                      )}
                    </button>
                  ))}
                </div>
              )}
            {/* Text → hint to use main input */}
            {msg.variableAsk.variable.type === 'text' && (
              <p className="text-xs text-muted-foreground italic">
                Type your answer in the input below
                {msg.variableAsk.variable.default
                  ? ` or press Enter to use default: "${msg.variableAsk.variable.default}"`
                  : ''}
              </p>
            )}
          </div>
        )}

        {/* Context ask — extra input before run */}
        {msg.type === 'context_ask' && (
          <div className="space-y-2">
            <div className="text-sm leading-relaxed"><SimpleMarkdown text={msg.content} /></div>
            <p className="text-[10px] text-muted-foreground italic">Type below or press Enter to skip →</p>
          </div>
        )}

        {/* Save prompt ask — yes/no chips */}
        {msg.type === 'save_prompt_ask' && (
          <div className="space-y-2.5">
            <div className="text-sm leading-relaxed"><SimpleMarkdown text={msg.content} /></div>
            <div className="flex gap-2">
              <button
                onClick={() => onAnswerSavePrompt('yes')}
                className="px-3 py-1 rounded-full text-xs border border-emerald-400 text-emerald-700 bg-emerald-50 hover:bg-emerald-100 transition-all font-medium"
              >
                ✅ Yes, save it
              </button>
              <button
                onClick={() => onAnswerSavePrompt('no')}
                className="px-3 py-1 rounded-full text-xs border border-border hover:bg-muted transition-all"
              >
                Skip
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ─── SimpleMarkdown ───────────────────────────────────────────────────────────

/** Minimal renderer: **bold**, *italic*, `code` inline. Line breaks become <p> gaps. */
function SimpleMarkdown({ text }: { text: string }) {
  const lines = text.split('\n');
  return (
    <div className="space-y-0.5">
      {lines.map((line, i) => {
        if (line === '') return <div key={i} className="h-1" />;

        // Bold: **...**
        const parts: React.ReactNode[] = [];
        const re = /\*\*(.+?)\*\*/g;
        let last = 0;
        let match: RegExpExecArray | null;
        // eslint-disable-next-line no-cond-assign
        while ((match = re.exec(line)) !== null) {
          if (match.index > last) parts.push(line.slice(last, match.index));
          parts.push(<strong key={match.index}>{match[1]}</strong>);
          last = match.index + match[0].length;
        }
        if (last < line.length) parts.push(line.slice(last));

        return <p key={i}>{parts.length > 0 ? parts : line}</p>;
      })}
    </div>
  );
}
