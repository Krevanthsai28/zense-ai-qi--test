'use client';

/**
 * QI PromptHub — Curated Prompt Library with Playground, Ratings, Community
 * Includes Knowledge Base grounding: user selects a KB project to inject context into prompts.
 */

import { useState, useMemo, useEffect } from 'react';
import {
  MessageSquareCode, Search, Download, Copy, Check, Sparkles, X,
  Star, Play, Users, Package, Send, Loader2, PenLine, Bookmark, Trash2, Database,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { PROMPTS, CATEGORY_META, type Prompt, type PromptCategory } from './data';
import { getLLMConfigForProvider } from '@/modules/integrations/services/integration.service';
import { LLMProviderModelPicker, getDefaultLLMPickerValue, type LLMPickerValue } from '@/components/ui/llm-provider-model-picker';
import { toast } from 'sonner';

const KB_URL = process.env.NEXT_PUBLIC_KNOWLEDGE_URL || 'http://localhost:8009';

// ─── LLM Prompt Formatting Profiles ─────────────────────────────────────────────
// Keyed by provider ID from integrations page (openai, gemini, claude, llama, mistral, cohere, azure-foundry)

interface LLMFormatProfile {
  icon: string;
  description: string;
  formatPrompt: (prompt: string, title: string) => string;
  tips: string[];
}

const GENERIC_PROFILE: LLMFormatProfile = {
  icon: '🌐',
  description: 'Standard format — works across all models',
  formatPrompt: (prompt) => prompt,
  tips: ['Works with any model', 'No model-specific optimizations'],
};

const LLM_FORMAT_PROFILES: Record<string, LLMFormatProfile> = {
  openai: {
    icon: '🟢',
    description: 'OpenAI GPT — system/user roles, concise directives',
    formatPrompt: (prompt, title) => `# System Role\nYou are an expert QA engineering assistant specializing in ${title.toLowerCase()}. Follow instructions precisely and provide actionable, production-ready output.\n\n# Task\n${prompt}\n\n# Output Requirements\n- Use markdown formatting with headers and bullet points\n- Be specific and actionable (no vague suggestions)\n- Include code snippets where applicable\n- Prioritize practical implementation over theory`,
    tips: [
      'Uses System/User role separation',
      'GPT responds well to "You are an expert..." framing',
      'Concise directives work better than verbose instructions',
      'Use numbered steps for sequential tasks',
    ],
  },
  gemini: {
    icon: '🔵',
    description: 'Google Gemini — handles long context, multi-part prompts',
    formatPrompt: (prompt, title) => `**Objective:** ${title}\n\n**Context & Instructions:**\n${prompt}\n\n**Expected Output Format:**\n- Comprehensive markdown response\n- Include tables, diagrams (mermaid), and code blocks where helpful\n- Organize with clear H2/H3 headings\n- Provide rationale for each recommendation\n\n**Quality Criteria:**\n- Production-ready and immediately actionable\n- Domain-specific best practices applied\n- Include edge cases and error scenarios`,
    tips: [
      'Excels at multi-modal and long-context tasks',
      'Handles verbose, detailed prompts very well',
      'Good at generating structured data (JSON, tables)',
      'Supports grounding with Google Search',
    ],
  },
  claude: {
    icon: '🟣',
    description: 'Anthropic Claude — uses XML tags, explicit instructions',
    formatPrompt: (prompt, title) => `<task>\n${title}\n</task>\n\n<instructions>\n${prompt}\n</instructions>\n\n<output_format>\nProvide your response in well-structured markdown with clear sections and actionable details.\n</output_format>\n\n<guidelines>\n- Be thorough and specific\n- Include concrete examples where applicable\n- Use tables for comparative data\n- Flag any assumptions made\n</guidelines>`,
    tips: [
      'Uses XML tags for clear section boundaries',
      'Claude excels at following structured instructions',
      'Add <thinking> tag if you want chain-of-thought reasoning',
      'Supports very long contexts (200K tokens)',
    ],
  },
  llama: {
    icon: '🦙',
    description: 'Meta Llama — direct, simple structure, avoid nesting',
    formatPrompt: (prompt, title) => `### Instruction\n\nYou are a QA engineering expert. Complete the following task.\n\n### Task: ${title}\n\n${prompt}\n\n### Rules\n- Be specific and detailed\n- Use markdown formatting\n- Include examples\n- No hallucinated tool names or libraries\n\n### Response`,
    tips: [
      'Keep structure flat — avoid deeply nested instructions',
      'Direct, imperative language works best',
      'Simpler prompts yield better results than complex ones',
      'Works well with ### section markers',
    ],
  },
  mistral: {
    icon: '🟠',
    description: 'Mistral AI — code-focused, structured, function-oriented',
    formatPrompt: (prompt, title) => `[INST]\nTask: ${title}\n\n${prompt}\n\nProvide a comprehensive, well-structured response in markdown format.\nInclude code examples with proper syntax highlighting.\nBe precise and avoid unnecessary verbosity.\n[/INST]`,
    tips: [
      'Uses [INST] markers for instruction blocks',
      'Excellent for code generation tasks',
      'Prefers concise, well-bounded instructions',
      'Good at structured output (JSON, YAML)',
    ],
  },
  cohere: {
    icon: '🔶',
    description: 'Cohere Command — retrieval-augmented, enterprise-focused',
    formatPrompt: (prompt, title) => `## Task\n${title}\n\n## Instructions\n${prompt}\n\n## Output Format\nProvide a detailed, well-organized response in markdown.\nUse bullet points and headers for clarity.\nInclude actionable recommendations with rationale.`,
    tips: [
      'Excellent at retrieval-augmented generation',
      'Good with structured enterprise content',
      'Supports preamble for persona setting',
      'Works well with document-grounded queries',
    ],
  },
  'azure-foundry': {
    icon: '☁️',
    description: 'Azure AI Foundry — same as OpenAI format (GPT/Claude/Llama hosted)',
    formatPrompt: (prompt, title) => `# System Role\nYou are an expert QA engineering assistant specializing in ${title.toLowerCase()}. Follow instructions precisely and provide actionable, production-ready output.\n\n# Task\n${prompt}\n\n# Output Requirements\n- Use markdown formatting with headers and bullet points\n- Be specific and actionable (no vague suggestions)\n- Include code snippets where applicable\n- Prioritize practical implementation over theory`,
    tips: [
      'Uses same format as OpenAI (hosted behind Azure endpoint)',
      'Supports multiple model families (GPT, Claude, Llama)',
      'Enterprise-grade with built-in content safety',
      'Use system message for persona/role setting',
    ],
  },
};

// ─── Types ──────────────────────────────────────────────────────────────────────

interface RatingData { prompt_id: string; avg_rating: number; total_ratings: number; user_rating?: number | null; }
interface PromptStats { prompt_id: string; usage_count: number; avg_rating: number; total_ratings: number; }
interface CommunityPromptData {
  id: string; title: string; description: string; category: string; tags: string[];
  variables: any[]; template: string; difficulty: string; model_hint?: string | null;
  author_name: string; status: string; avg_rating: number; usage_count: number; created_at: string;
}

// ─── Sector Packs ───────────────────────────────────────────────────────────────

const SECTOR_PACKS = [
  { id: 'bfsi', label: 'BFSI Pack', icon: '🏦', description: 'Banking, insurance, compliance-focused prompts', filter: (p: Prompt) => p.tags.some(t => t.includes('bfsi')) || p.variables.some(v => v.options?.some(o => o.toLowerCase().includes('bfsi') || o.toLowerCase().includes('banking'))) },
  { id: 'healthcare', label: 'Healthcare Pack', icon: '🏥', description: 'HIPAA, patient data, clinical testing', filter: (p: Prompt) => p.tags.some(t => t.includes('health')) || p.variables.some(v => v.options?.some(o => o.toLowerCase().includes('health') || o.toLowerCase().includes('hipaa'))) },
  { id: 'migration', label: 'Migration Pack', icon: '🔄', description: 'All framework migration prompts', filter: (p: Prompt) => p.category === 'framework-migration' },
  { id: 'security', label: 'Security Pack', icon: '🔒', description: 'OWASP, penetration testing, compliance', filter: (p: Prompt) => p.category === 'security' || p.tags.some(t => t.includes('security')) },
  { id: 'automation', label: 'Automation Pack', icon: '🤖', description: 'CI/CD, framework design, code review', filter: (p: Prompt) => ['ci-cd', 'code-review', 'documentation'].includes(p.category) },
];

// ─── Component ──────────────────────────────────────────────────────────────────

export default function PromptHubPage() {
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<PromptCategory | 'all'>('all');
  const [selectedPrompt, setSelectedPrompt] = useState<Prompt | null>(null);
  const [variableValues, setVariableValues] = useState<Record<string, string>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<string>('library');

  // LLM config — uses same picker as all other agent screens
  const [llmPicker, setLlmPicker] = useState<LLMPickerValue>(() => getDefaultLLMPickerValue() || { providerId: '', model: '', temperature: 0.3 });

  // Ratings & stats
  const [ratings, setRatings] = useState<Record<string, RatingData>>({});
  const [stats, setStats] = useState<Record<string, PromptStats>>({});

  // Playground
  const [playgroundOutput, setPlaygroundOutput] = useState('');
  const [playgroundLoading, setPlaygroundLoading] = useState(false);

  // Knowledge Base grounding
  interface KBProject { id: string; name: string; description: string | null; items_count: number; }
  const [kbProjects, setKbProjects] = useState<KBProject[]>([]);
  const [selectedKbProject, setSelectedKbProject] = useState<string>('');
  const [kbRetrievedContent, setKbRetrievedContent] = useState<string>(''); // actual KB context injected into prompt
  const [kbStatus, setKbStatus] = useState<string>(''); // status badge text
  const [kbLoading, setKbLoading] = useState(false);

  // Community
  const [communityPrompts, setCommunityPrompts] = useState<CommunityPromptData[]>([]);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newPrompt, setNewPrompt] = useState({ title: '', description: '', category: 'test-strategy', template: '', difficulty: 'intermediate' });

  // Custom/Saved prompts
  interface CustomPrompt { id: string; name: string; basedOn: string; category: PromptCategory; template: string; variables: Record<string, string>; savedAt: string; }
  const [customPrompts, setCustomPrompts] = useState<CustomPrompt[]>([]);
  const [editMode, setEditMode] = useState(false);
  const [editedTemplate, setEditedTemplate] = useState('');
  const [showSaveDialog, setShowSaveDialog] = useState(false);
  const [savePromptName, setSavePromptName] = useState('');

  // Load custom prompts from localStorage
  useEffect(() => {
    try {
      const stored = localStorage.getItem('zenseai_custom_prompts');
      if (stored) setCustomPrompts(JSON.parse(stored));
    } catch { /* ignore */ }
  }, []);

  function saveCustomPrompt() {
    if (!savePromptName.trim()) { toast.error('Please provide a name for your prompt'); return; }
    if (!selectedPrompt) return;
    const cp: CustomPrompt = {
      id: `custom-${Date.now()}`,
      name: savePromptName.trim(),
      basedOn: selectedPrompt.title,
      category: selectedPrompt.category,
      template: editedTemplate,
      variables: { ...variableValues },
      savedAt: new Date().toISOString(),
    };
    const updated = [...customPrompts, cp];
    setCustomPrompts(updated);
    localStorage.setItem('zenseai_custom_prompts', JSON.stringify(updated));
    setShowSaveDialog(false);
    setSavePromptName('');
    setEditMode(false);
    toast.success(`Saved as "${cp.name}"`);
  }

  function deleteCustomPrompt(id: string) {
    const updated = customPrompts.filter(p => p.id !== id);
    setCustomPrompts(updated);
    localStorage.setItem('zenseai_custom_prompts', JSON.stringify(updated));
    toast.success('Custom prompt deleted');
  }

  // Load ratings & stats & KB projects on mount
  useEffect(() => {
    fetchRatings();
    fetchStats();
    fetchCommunityPrompts();
    fetchKBProjects();
  }, []);

  async function fetchKBProjects() {
    try {
      const res = await fetch(`${KB_URL}/api/projects?limit=50`);
      if (res.ok) {
        const data = await res.json();
        setKbProjects(data.projects || []);
      }
    } catch { /* KB not available */ }
  }

  async function fetchKBContext(promptText: string) {
    if (!selectedKbProject) { setKbRetrievedContent(''); setKbStatus(''); return; }
    setKbLoading(true);
    try {
      const res = await fetch(`${KB_URL}/api/search`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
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
        if (data.items && data.items.length > 0) {
          const context = data.items.map((item: any, i: number) => `[${i + 1}] ${item.title}\n${item.content}`).join('\n\n---\n\n');
          setKbRetrievedContent(context);
          setKbStatus(`✓ ${data.items.length} sources retrieved`);
        } else {
          setKbRetrievedContent('');
          setKbStatus('No relevant context found');
        }
      } else {
        setKbRetrievedContent(''); setKbStatus('KB search failed');
      }
    } catch {
      setKbRetrievedContent(''); setKbStatus('KB not reachable');
    } finally {
      setKbLoading(false);
    }
  }

  // Auto-fetch KB context when project changes or prompt variables change
  useEffect(() => {
    if (selectedKbProject && selectedPrompt) {
      const basePrompt = selectedPrompt.template.slice(0, 500);
      fetchKBContext(basePrompt);
    } else {
      setKbRetrievedContent('');
      setKbStatus('');
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedKbProject, selectedPrompt?.id]);

  async function fetchRatings() {
    try {
      const res = await fetch(`${KB_URL}/api/prompt-hub/ratings?user_id=default`);
      if (res.ok) {
        const data: RatingData[] = await res.json();
        const map: Record<string, RatingData> = {};
        data.forEach(r => { map[r.prompt_id] = r; });
        setRatings(map);
      }
    } catch { /* KB not available */ }
  }

  async function fetchStats() {
    try {
      const res = await fetch(`${KB_URL}/api/prompt-hub/stats`);
      if (res.ok) {
        const data: PromptStats[] = await res.json();
        const map: Record<string, PromptStats> = {};
        data.forEach(s => { map[s.prompt_id] = s; });
        setStats(map);
      }
    } catch { /* graceful */ }
  }

  async function fetchCommunityPrompts() {
    try {
      const res = await fetch(`${KB_URL}/api/prompt-hub/community`);
      if (res.ok) setCommunityPrompts(await res.json());
    } catch { /* graceful */ }
  }

  async function ratePrompt(promptId: string, rating: number) {
    try {
      const res = await fetch(`${KB_URL}/api/prompt-hub/rate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt_id: promptId, rating, user_id: 'default' }),
      });
      if (res.ok) {
        const data: RatingData = await res.json();
        setRatings(prev => ({ ...prev, [promptId]: data }));
        toast.success(`Rated ${rating} star${rating > 1 ? 's' : ''}`);
      }
    } catch { toast.error('Rating failed — KB not reachable'); }
  }

  async function trackUsage(promptId: string, action: string) {
    try {
      await fetch(`${KB_URL}/api/prompt-hub/usage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt_id: promptId, action, user_id: 'default', variables: variableValues }),
      });
    } catch { /* fire-and-forget */ }
  }

  const filteredPrompts = useMemo(() => {
    return PROMPTS.filter(p => {
      if (selectedCategory !== 'all' && p.category !== selectedCategory) return false;
      if (search) {
        const q = search.toLowerCase();
        return p.title.toLowerCase().includes(q) || p.description.toLowerCase().includes(q) || p.tags.some(t => t.includes(q));
      }
      return true;
    });
  }, [search, selectedCategory]);

  const categories = Object.entries(CATEGORY_META) as [PromptCategory, typeof CATEGORY_META[PromptCategory]][];

  function openPrompt(prompt: Prompt) {
    setSelectedPrompt(prompt);
    const defaults: Record<string, string> = {};
    prompt.variables.forEach(v => { defaults[v.key] = v.default || ''; });
    setVariableValues(defaults);
    setPlaygroundOutput('');
    setEditMode(false);
    setEditedTemplate('');
  }

  function getRenderedPrompt(forProvider?: string): string {
    if (!selectedPrompt) return '';
    let text = selectedPrompt.template;
    selectedPrompt.variables.forEach(v => {
      text = text.replaceAll(`{{${v.key}}}`, variableValues[v.key] || v.default || `[${v.label}]`);
    });
    const pid = forProvider || llmPicker.providerId;
    const profile = LLM_FORMAT_PROFILES[pid];
    if (pid && profile) {
      text = profile.formatPrompt(text, selectedPrompt.title);
    }
    // Inject Knowledge Base context if available
    if (kbRetrievedContent) {
      const projectName = kbProjects.find(p => p.id === selectedKbProject)?.name || selectedKbProject;
      text = `## Knowledge Base Context (from: ${projectName})\n\nUse the following project-specific context to ground your response:\n\n${kbRetrievedContent}\n\n---\n\n## Prompt\n\n${text}`;
    }
    return text;
  }

  async function copyPrompt(prompt?: Prompt) {
    const text = prompt ? (() => {
      let t = prompt.template;
      prompt.variables.forEach(v => { t = t.replaceAll(`{{${v.key}}}`, v.default || `[${v.label}]`); });
      return t;
    })() : getRenderedPrompt();
    await navigator.clipboard.writeText(text);
    setCopiedId(prompt?.id || selectedPrompt?.id || null);
    toast.success('Prompt copied to clipboard');
    trackUsage(prompt?.id || selectedPrompt?.id || '', 'copy');
    setTimeout(() => setCopiedId(null), 2000);
  }

  function downloadPrompt(format: 'md' | 'txt' | 'json' = 'md') {
    const text = getRenderedPrompt();
    let content: string, mimeType: string, ext: string;
    if (format === 'json') {
      content = JSON.stringify({ id: selectedPrompt?.id, title: selectedPrompt?.title, category: selectedPrompt?.category, variables: variableValues, prompt: text, modelHint: selectedPrompt?.modelHint || null, generatedAt: new Date().toISOString() }, null, 2);
      mimeType = 'application/json'; ext = 'json';
    } else { content = text; mimeType = format === 'md' ? 'text/markdown' : 'text/plain'; ext = format; }
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = `${selectedPrompt?.id || 'prompt'}.${ext}`; a.click();
    URL.revokeObjectURL(url);
    trackUsage(selectedPrompt?.id || '', `download_${ext}`);
    toast.success(`Downloaded as .${ext}`);
  }

  function downloadPack(packId: string) {
    const pack = SECTOR_PACKS.find(p => p.id === packId);
    if (!pack) return;
    const prompts = PROMPTS.filter(pack.filter);
    const content = prompts.map(p => {
      let text = p.template;
      p.variables.forEach(v => { text = text.replaceAll(`{{${v.key}}}`, v.default || `[${v.label}]`); });
      return `# ${p.title}\n\n${p.description}\n\n---\n\n${text}`;
    }).join('\n\n\n═══════════════════════════════════════════\n\n\n');
    const blob = new Blob([content], { type: 'text/markdown' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = `qi-prompthub-${packId}-pack.md`; a.click();
    URL.revokeObjectURL(url);
    toast.success(`${pack.label} downloaded (${prompts.length} prompts)`);
  }

  // Playground — test prompt against the selected configured LLM
  async function runPlayground() {
    if (!selectedPrompt) return;

    const config = getLLMConfigForProvider(llmPicker.providerId);
    if (!config) {
      setPlaygroundOutput('⚠️ No LLM provider configured.\n\nGo to Integrations → LLM Providers to connect at least one provider, then try again.');
      return;
    }

    const providerId = llmPicker.providerId;
    // Override model with picker selection
    config.model = llmPicker.model;

    setPlaygroundLoading(true);
    setPlaygroundOutput('');
    trackUsage(selectedPrompt.id, `playground_${providerId}`);

    try {
      const prompt = getRenderedPrompt();
      const temperature = llmPicker.temperature;
      let apiUrl: string, headers: Record<string, string>, body: any;

      if (providerId === 'claude') {
        apiUrl = 'https://api.anthropic.com/v1/messages';
        headers = { 'Content-Type': 'application/json', 'x-api-key': config.apiKey, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' };
        body = { model: config.model, max_tokens: 4096, temperature, messages: [{ role: 'user', content: prompt }] };
      } else if (providerId === 'gemini') {
        apiUrl = 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions';
        headers = { 'Content-Type': 'application/json', 'Authorization': `Bearer ${config.apiKey}` };
        body = { model: config.model, messages: [{ role: 'user', content: prompt }], max_tokens: 4096, temperature };
      } else if (providerId === 'azure-foundry') {
        // Clean the endpoint: strip trailing slashes and known path suffixes
        let base = (config.endpoint || '').split('?')[0].replace(/\/+$/, '');
        const suffixes = ['/anthropic/v1/messages', '/models/chat/completions', '/openai/responses', '/openai/v1/chat/completions', '/openai/v1', '/chat/completions'];
        for (const suffix of suffixes) {
          if (base.endsWith(suffix)) { base = base.slice(0, -suffix.length).replace(/\/+$/, ''); }
        }

        if (base.includes('cognitiveservices.azure.com')) {
          apiUrl = `${base}/openai/deployments/${config.model}/chat/completions?api-version=2024-12-01-preview`;
          headers = { 'Content-Type': 'application/json', 'api-key': config.apiKey };
          body = { messages: [{ role: 'system', content: 'You are an expert QA engineering assistant.' }, { role: 'user', content: prompt }], max_completion_tokens: 4096, temperature };
        } else {
          apiUrl = `${base}/openai/v1/chat/completions`;
          headers = { 'Content-Type': 'application/json', 'api-key': config.apiKey };
          body = { model: config.model, messages: [{ role: 'system', content: 'You are an expert QA engineering assistant.' }, { role: 'user', content: prompt }], max_completion_tokens: 4096, temperature };
        }
      } else {
        // OpenAI, Llama (via OpenAI-compatible), Mistral, Cohere
        const baseUrl = providerId === 'mistral' ? 'https://api.mistral.ai/v1' : providerId === 'cohere' ? 'https://api.cohere.com/v2' : 'https://api.openai.com/v1';
        apiUrl = `${baseUrl}/chat/completions`;
        headers = { 'Content-Type': 'application/json', 'Authorization': `Bearer ${config.apiKey}` };
        body = { model: config.model, messages: [{ role: 'system', content: 'You are an expert QA engineering assistant.' }, { role: 'user', content: prompt }], max_completion_tokens: 4096, temperature };
      }

      const res = await fetch(apiUrl, { method: 'POST', headers, body: JSON.stringify(body) });

      if (!res.ok) { setPlaygroundOutput(`❌ LLM Error (${res.status}):\n${await res.text()}`); return; }
      const data = await res.json();

      const content = providerId === 'claude'
        ? data.content?.[0]?.text
        : data.choices?.[0]?.message?.content;
      setPlaygroundOutput(content || 'No response received.');
    } catch (err: any) {
      setPlaygroundOutput(`❌ Error: ${err.message}`);
    } finally {
      setPlaygroundLoading(false);
    }
  }

  // Community prompt submission
  async function submitCommunityPrompt() {
    if (!newPrompt.title || !newPrompt.template) { toast.error('Title and template required'); return; }
    try {
      const res = await fetch(`${KB_URL}/api/prompt-hub/community`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...newPrompt, tags: [], variables: [], author_id: 'default', author_name: 'QI User' }),
      });
      if (res.ok) {
        toast.success('Prompt submitted!');
        setShowCreateForm(false);
        setNewPrompt({ title: '', description: '', category: 'test-strategy', template: '', difficulty: 'intermediate' });
        fetchCommunityPrompts();
      } else { toast.error('Submission failed'); }
    } catch { toast.error('KB not reachable'); }
  }

  // Star rating component
  function StarRating({ promptId, size = 'sm' }: { promptId: string; size?: 'sm' | 'md' }) {
    const rd = ratings[promptId];
    const userRating = rd?.user_rating || 0;
    const avg = rd?.avg_rating || 0;
    const s = size === 'sm' ? 'h-3 w-3' : 'h-4 w-4';
    return (
      <div className="flex items-center gap-0.5">
        {[1, 2, 3, 4, 5].map(i => (
          <button key={i} onClick={e => { e.stopPropagation(); ratePrompt(promptId, i); }} className="hover:scale-125 transition-transform">
            <Star className={`${s} ${i <= (userRating || Math.round(avg)) ? 'fill-amber-400 text-amber-400' : 'text-gray-300'}`} />
          </button>
        ))}
        {rd && <span className="text-[10px] text-muted-foreground ml-1">{avg}</span>}
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="px-6 py-4 border-b">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-gradient-to-br from-amber-500 to-orange-600 shadow-lg shadow-orange-500/25">
              <MessageSquareCode className="h-6 w-6 text-white" />
            </div>
            <div>
              <h2 className="text-2xl font-bold">QI PromptHub</h2>
              <p className="text-sm text-muted-foreground mt-0.5">Curated, production-ready prompts for QA engineering</p>
            </div>
          </div>
          <div className="flex items-center gap-3 text-xs text-muted-foreground">
            <Sparkles className="h-4 w-4" />
            {PROMPTS.length} prompts · {categories.length} categories
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="px-6 pt-3">
        <Tabs value={activeTab} onValueChange={setActiveTab}>
          <TabsList className="grid grid-cols-4 w-full max-w-lg">
            <TabsTrigger value="library" className="gap-1.5 text-xs"><Search className="h-3.5 w-3.5" /> Library</TabsTrigger>
            <TabsTrigger value="my-prompts" className="gap-1.5 text-xs"><Bookmark className="h-3.5 w-3.5" /> My Prompts{customPrompts.length > 0 && ` (${customPrompts.length})`}</TabsTrigger>
            <TabsTrigger value="community" className="gap-1.5 text-xs"><Users className="h-3.5 w-3.5" /> Community</TabsTrigger>
            <TabsTrigger value="packs" className="gap-1.5 text-xs"><Package className="h-3.5 w-3.5" /> Sector Packs</TabsTrigger>
          </TabsList>
        </Tabs>
      </div>

      {/* Content */}
      <div className="flex-1 flex overflow-hidden">
        {/* ════════════════ Library Tab ════════════════ */}
        {activeTab === 'library' && !selectedPrompt && (
          <div className="flex-1 flex overflow-hidden">
            {/* Left: Category sidebar */}
            <div className="w-[220px] shrink-0 border-r overflow-y-auto bg-muted/10">
              <div className="p-3">
                <div className="relative mb-3">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                  <Input placeholder="Search..." value={search} onChange={e => setSearch(e.target.value)} className="pl-8 h-8 text-xs" />
                </div>
                <nav className="space-y-0.5">
                  <button onClick={() => setSelectedCategory('all')} className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs font-medium transition-colors ${selectedCategory === 'all' ? 'bg-foreground text-background' : 'text-muted-foreground hover:bg-muted hover:text-foreground'}`}>
                    <span>All Prompts</span>
                    <span className="text-[10px] opacity-70">{PROMPTS.length}</span>
                  </button>
                  {categories.map(([key, meta]) => {
                    const count = PROMPTS.filter(p => p.category === key).length;
                    return (
                      <button key={key} onClick={() => setSelectedCategory(key)} className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs font-medium transition-colors ${selectedCategory === key ? 'bg-foreground text-background' : 'text-muted-foreground hover:bg-muted hover:text-foreground'}`}>
                        <span className="flex items-center gap-2 truncate">
                          <span className="text-sm">{meta.icon}</span>
                          <span className="truncate">{meta.label}</span>
                        </span>
                        <span className="text-[10px] opacity-70 ml-1">{count}</span>
                      </button>
                    );
                  })}
                </nav>
              </div>
            </div>

            {/* Right: Prompt grid */}
            <div className="flex-1 overflow-y-auto p-4">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-sm font-semibold text-muted-foreground">
                  {selectedCategory === 'all' ? 'All Prompts' : CATEGORY_META[selectedCategory].icon + ' ' + CATEGORY_META[selectedCategory].label}
                  <span className="ml-2 text-[11px] font-normal">({filteredPrompts.length})</span>
                </h3>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                {filteredPrompts.map(prompt => {
                  const meta = CATEGORY_META[prompt.category];
                  const st = stats[prompt.id];
                  return (
                    <div key={prompt.id} onClick={() => openPrompt(prompt)} className="p-4 rounded-xl border cursor-pointer transition-all hover:shadow-md hover:border-foreground/20 hover:scale-[1.01]">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 mb-1">
                            <span className="text-base">{meta.icon}</span>
                            <h3 className="font-semibold text-sm truncate">{prompt.title}</h3>
                          </div>
                          <p className="text-xs text-muted-foreground line-clamp-2">{prompt.description}</p>
                          <div className="flex items-center gap-2 mt-2 flex-wrap">
                            <span className={`px-2 py-0.5 rounded text-[10px] font-medium border ${meta.color}`}>{meta.label}</span>
                            <span className={`px-2 py-0.5 rounded text-[10px] font-medium ${prompt.difficulty === 'beginner' ? 'bg-green-100 text-green-700' : prompt.difficulty === 'intermediate' ? 'bg-yellow-100 text-yellow-700' : 'bg-red-100 text-red-700'}`}>{prompt.difficulty}</span>
                            {st && st.usage_count > 0 && <span className="text-[10px] text-muted-foreground">📊 {st.usage_count}</span>}
                          </div>
                          <div className="mt-2"><StarRating promptId={prompt.id} /></div>
                        </div>
                        <Button size="icon" variant="ghost" className="shrink-0 h-8 w-8" onClick={e => { e.stopPropagation(); copyPrompt(prompt); }}>
                          {copiedId === prompt.id ? <Check className="h-3.5 w-3.5 text-green-500" /> : <Copy className="h-3.5 w-3.5" />}
                        </Button>
                      </div>
                    </div>
                  );
                })}
                {filteredPrompts.length === 0 && <div className="col-span-full text-center text-muted-foreground text-sm py-12">No prompts match your search.</div>}
              </div>
            </div>
          </div>
        )}

        {/* ════════════════ Prompt Detail — Full Page View ════════════════ */}
        {activeTab === 'library' && selectedPrompt && (
          <div className="flex-1 flex flex-col overflow-hidden">
            {/* Top bar */}
            <div className="px-5 py-3 border-b flex items-center justify-between bg-muted/20 shrink-0">
              <div className="flex items-center gap-3">
                <Button size="sm" variant="ghost" className="gap-1.5 text-xs" onClick={() => setSelectedPrompt(null)}>
                  ← Back to Library
                </Button>
                <div className="h-4 w-px bg-border" />
                <span className="text-base">{CATEGORY_META[selectedPrompt.category].icon}</span>
                <h3 className="font-semibold text-sm">{selectedPrompt.title}</h3>
                <StarRating promptId={selectedPrompt.id} size="md" />
              </div>
              <div className="flex items-center gap-2">
                <Button onClick={() => { setEditMode(!editMode); if (!editMode) setEditedTemplate(getRenderedPrompt()); }} size="sm" variant={editMode ? 'default' : 'outline'} className="gap-1.5 h-8 text-xs">
                  <PenLine className="h-3.5 w-3.5" /> {editMode ? 'Editing' : 'Edit & Save'}
                </Button>
                <Button onClick={() => copyPrompt()} size="sm" variant="outline" className="gap-1.5 h-8 text-xs">
                  {copiedId === selectedPrompt.id ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />} Copy
                </Button>
                <Button onClick={() => downloadPrompt('md')} variant="outline" size="sm" className="gap-1 h-8 text-xs"><Download className="h-3.5 w-3.5" />.md</Button>
                <Button onClick={() => downloadPrompt('json')} variant="outline" size="sm" className="gap-1 h-8 text-xs"><Download className="h-3.5 w-3.5" />.json</Button>
              </div>
            </div>

            {/* Main content: controls on left strip, prompt takes the rest */}
            <div className="flex-1 min-h-0 flex overflow-hidden">
              {/* Left: Controls strip */}
              <div className="w-[280px] shrink-0 border-r overflow-y-auto bg-muted/10">
                {/* Variables */}
                {selectedPrompt.variables.length > 0 && (
                  <div className="p-4 border-b">
                    <h4 className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mb-3">Variables</h4>
                    <div className="space-y-2.5">
                      {selectedPrompt.variables.map(v => (
                        <div key={v.key}>
                          <label className="text-[11px] font-medium text-muted-foreground mb-1 block">{v.label}</label>
                          {v.type === 'select' ? (
                            <select className="w-full h-8 rounded-md border bg-background px-2 text-xs" value={variableValues[v.key] || ''} onChange={e => setVariableValues(prev => ({ ...prev, [v.key]: e.target.value }))}>
                              {v.options?.map(opt => <option key={opt} value={opt}>{opt}</option>)}
                            </select>
                          ) : (
                            <Input className="w-full h-8 text-xs" value={variableValues[v.key] || ''} onChange={e => setVariableValues(prev => ({ ...prev, [v.key]: e.target.value }))} />
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Knowledge Base Grounding */}
                <div className="p-4 border-b">
                  <h4 className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mb-3 flex items-center gap-1.5">
                    <Database className="h-3 w-3" /> Knowledge Base
                  </h4>
                  <select
                    className="w-full h-8 rounded-md border bg-background px-2 text-xs"
                    value={selectedKbProject}
                    onChange={e => { setSelectedKbProject(e.target.value); setKbRetrievedContent(''); setKbStatus(''); }}
                  >
                    <option value="">None (generic prompt)</option>
                    {kbProjects.map(p => (
                      <option key={p.id} value={p.id}>{p.name}{p.items_count ? ` (${p.items_count} items)` : ''}</option>
                    ))}
                  </select>
                  {selectedKbProject && (
                    <p className="text-[10px] text-muted-foreground mt-2 leading-relaxed">
                      🧠 The prompt will be automatically updated with relevant context from this KB.
                    </p>
                  )}
                  {kbLoading && (
                    <p className="text-[10px] text-blue-600 mt-1 flex items-center gap-1"><Loader2 className="h-3 w-3 animate-spin" /> Fetching context...</p>
                  )}
                  {!kbLoading && kbStatus && (
                    <p className={`text-[10px] mt-1 font-medium ${kbStatus.startsWith('✓') ? 'text-emerald-600' : 'text-muted-foreground'}`}>{kbStatus}</p>
                  )}
                  {kbProjects.length === 0 && (
                    <p className="text-[10px] text-muted-foreground mt-2">No KB projects found. Start the Knowledge Base service (port 8009) and ingest data.</p>
                  )}
                </div>

                {/* AI Settings — same picker as all agent screens */}
                <div className="p-4 border-b">
                  <h4 className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mb-3">AI Settings</h4>
                  <LLMProviderModelPicker value={llmPicker} onChange={setLlmPicker} />
                  {llmPicker.providerId && LLM_FORMAT_PROFILES[llmPicker.providerId] && (
                    <p className="text-[10px] text-muted-foreground mt-3 pt-2 border-t leading-relaxed">
                      ✨ Prompt auto-optimized for {LLM_FORMAT_PROFILES[llmPicker.providerId].description}
                    </p>
                  )}
                </div>

                {/* Playground trigger */}
                <div className="p-4">
                  <Button className="w-full gap-2" size="sm" onClick={runPlayground} disabled={playgroundLoading || !llmPicker.providerId}>
                    {playgroundLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
                    Test with {llmPicker.model || 'LLM'}
                  </Button>
                  {selectedPrompt.modelHint && <p className="text-[10px] text-muted-foreground mt-2">💡 Hint: {selectedPrompt.modelHint}</p>}
                </div>
              </div>

              {/* Right: Prompt output — takes all remaining space */}
              <div className="flex-1 min-w-0 flex flex-col overflow-hidden">
                {/* Prompt preview — hero area */}
                <div className="flex-1 min-h-0 overflow-y-auto bg-white dark:bg-gray-950">
                  <div className="sticky top-0 z-10 flex items-center justify-between px-6 py-2.5 border-b bg-white/90 dark:bg-gray-950/90 backdrop-blur-sm">
                    <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
                      {editMode ? '✏️ Edit Mode — modify and save as your own' : LLM_FORMAT_PROFILES[llmPicker.providerId] ? `Optimized for ${llmPicker.model}` : 'Rendered Prompt'}
                    </span>
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] text-muted-foreground">{(editMode ? editedTemplate : getRenderedPrompt()).length.toLocaleString()} chars</span>
                      {editMode && (
                        <Button size="sm" className="gap-1.5 h-7 text-xs" onClick={() => { setShowSaveDialog(true); setSavePromptName(''); }}>
                          <Bookmark className="h-3 w-3" /> Save as Custom
                        </Button>
                      )}
                    </div>
                  </div>
                  {editMode ? (
                    <Textarea
                      className="w-full h-full min-h-[400px] border-0 rounded-none resize-none font-mono text-sm leading-[1.8] p-6 focus-visible:ring-0 focus-visible:ring-offset-0"
                      value={editedTemplate}
                      onChange={e => setEditedTemplate(e.target.value)}
                    />
                  ) : (
                    <pre className="whitespace-pre-wrap text-sm leading-[1.8] font-mono text-foreground/90 p-6 selection:bg-orange-200 dark:selection:bg-orange-800/40">
                      {getRenderedPrompt()}
                    </pre>
                  )}
                </div>

                {/* Save dialog overlay */}
                {showSaveDialog && (
                  <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm">
                    <div className="bg-background border rounded-xl shadow-2xl p-6 w-full max-w-md mx-4 space-y-4">
                      <div className="flex items-center gap-2">
                        <Bookmark className="h-5 w-5 text-orange-500" />
                        <h3 className="font-semibold text-lg">Save Custom Prompt</h3>
                      </div>
                      <p className="text-sm text-muted-foreground">Give your customized prompt a name so you can find it later in "My Prompts".</p>
                      <div>
                        <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Prompt Name *</label>
                        <Input
                          autoFocus
                          placeholder="e.g., My BFSI Regression Strategy"
                          value={savePromptName}
                          onChange={e => setSavePromptName(e.target.value)}
                          onKeyDown={e => { if (e.key === 'Enter') saveCustomPrompt(); }}
                        />
                      </div>
                      <p className="text-[11px] text-muted-foreground">Based on: <span className="font-medium">{selectedPrompt?.title}</span></p>
                      <div className="flex justify-end gap-2 pt-2">
                        <Button variant="outline" size="sm" onClick={() => setShowSaveDialog(false)}>Cancel</Button>
                        <Button size="sm" onClick={saveCustomPrompt} disabled={!savePromptName.trim()}>Save Prompt</Button>
                      </div>
                    </div>
                  </div>
                )}

                {/* Playground output (below prompt, collapsible) */}
                {(playgroundOutput || playgroundLoading) && (
                  <div className="shrink-0 border-t max-h-[40%] overflow-y-auto bg-gradient-to-br from-emerald-50/50 to-teal-50/50 dark:from-emerald-950/10 dark:to-teal-950/10">
                    <div className="sticky top-0 z-10 flex items-center gap-2 px-6 py-2.5 border-b bg-emerald-50/90 dark:bg-emerald-950/40 backdrop-blur-sm">
                      <Sparkles className="h-3.5 w-3.5 text-emerald-600" />
                      <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 uppercase tracking-wider">LLM Response</span>
                    </div>
                    <div className="p-6">
                      {playgroundLoading ? (
                        <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Generating response...</div>
                      ) : (
                        <pre className="whitespace-pre-wrap text-sm leading-[1.7] font-mono">{playgroundOutput}</pre>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ════════════════ My Prompts Tab ════════════════ */}
        {activeTab === 'my-prompts' && (
          <div className="flex-1 overflow-y-auto p-6">
            <div className="flex items-center justify-between mb-6">
              <div>
                <h3 className="text-lg font-semibold">My Custom Prompts</h3>
                <p className="text-sm text-muted-foreground">Prompts you&apos;ve edited and saved for quick access</p>
              </div>
            </div>

            {customPrompts.length === 0 ? (
              <div className="text-center py-16 text-muted-foreground">
                <Bookmark className="h-12 w-12 mx-auto mb-3 opacity-40" />
                <p className="text-sm">No custom prompts saved yet.</p>
                <p className="text-xs mt-1">Open any prompt from the Library, click <strong>Edit & Save</strong>, customize it, and save with a name.</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {customPrompts.map(cp => {
                  const meta = CATEGORY_META[cp.category] || { icon: '📝', label: cp.category, color: 'bg-gray-100 text-gray-600 border-gray-200' };
                  return (
                    <div key={cp.id} className="p-4 rounded-xl border hover:shadow-md transition-all">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 mb-1">
                            <span>{meta.icon}</span>
                            <h4 className="font-semibold text-sm truncate">{cp.name}</h4>
                          </div>
                          <p className="text-[11px] text-muted-foreground">Based on: {cp.basedOn}</p>
                          <div className="flex items-center gap-2 mt-2">
                            <span className={`px-2 py-0.5 rounded text-[10px] font-medium border ${meta.color}`}>{meta.label}</span>
                            <span className="text-[10px] text-muted-foreground">Saved {new Date(cp.savedAt).toLocaleDateString()}</span>
                          </div>
                        </div>
                        <div className="flex items-center gap-1">
                          <Button size="icon" variant="ghost" className="h-8 w-8" onClick={async () => { await navigator.clipboard.writeText(cp.template); toast.success('Copied!'); }}>
                            <Copy className="h-3.5 w-3.5" />
                          </Button>
                          <Button size="icon" variant="ghost" className="h-8 w-8 text-red-500 hover:text-red-600 hover:bg-red-50" onClick={() => deleteCustomPrompt(cp.id)}>
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </div>
                      <pre className="mt-3 p-3 rounded-lg bg-muted/50 text-[11px] font-mono leading-relaxed line-clamp-4 overflow-hidden">{cp.template.slice(0, 300)}{cp.template.length > 300 ? '...' : ''}</pre>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* ════════════════ Community Tab ════════════════ */}
        {activeTab === 'community' && (
          <div className="flex-1 overflow-y-auto p-6">
            <div className="flex items-center justify-between mb-6">
              <div>
                <h3 className="text-lg font-semibold">Community Prompts</h3>
                <p className="text-sm text-muted-foreground">User-contributed prompts shared with the team</p>
              </div>
              <Button onClick={() => setShowCreateForm(!showCreateForm)} className="gap-2">
                <Send className="h-4 w-4" /> Submit Prompt
              </Button>
            </div>

            {showCreateForm && (
              <div className="mb-6 p-4 border rounded-xl bg-muted/30 space-y-3">
                <h4 className="font-medium text-sm">Submit a New Prompt</h4>
                <Input placeholder="Prompt title" value={newPrompt.title} onChange={e => setNewPrompt(p => ({ ...p, title: e.target.value }))} />
                <Input placeholder="Short description" value={newPrompt.description} onChange={e => setNewPrompt(p => ({ ...p, description: e.target.value }))} />
                <div className="flex gap-2">
                  <select className="h-9 rounded-md border bg-background px-3 text-sm flex-1" value={newPrompt.category} onChange={e => setNewPrompt(p => ({ ...p, category: e.target.value }))}>
                    {categories.map(([k, m]) => <option key={k} value={k}>{m.icon} {m.label}</option>)}
                  </select>
                  <select className="h-9 rounded-md border bg-background px-3 text-sm" value={newPrompt.difficulty} onChange={e => setNewPrompt(p => ({ ...p, difficulty: e.target.value }))}>
                    <option value="beginner">Beginner</option>
                    <option value="intermediate">Intermediate</option>
                    <option value="advanced">Advanced</option>
                  </select>
                </div>
                <Textarea placeholder="Prompt template (use {{VARIABLE_NAME}} for placeholders)" rows={8} value={newPrompt.template} onChange={e => setNewPrompt(p => ({ ...p, template: e.target.value }))} className="font-mono text-xs" />
                <div className="flex gap-2 justify-end">
                  <Button variant="outline" size="sm" onClick={() => setShowCreateForm(false)}>Cancel</Button>
                  <Button size="sm" onClick={submitCommunityPrompt}>Submit</Button>
                </div>
              </div>
            )}

            <div className="grid gap-3">
              {communityPrompts.length === 0 && !showCreateForm && (
                <div className="text-center py-16 text-muted-foreground">
                  <Users className="h-12 w-12 mx-auto mb-3 opacity-40" />
                  <p className="text-sm">No community prompts yet.</p>
                  <p className="text-xs mt-1">Be the first to contribute!</p>
                </div>
              )}
              {communityPrompts.map(cp => {
                const meta = CATEGORY_META[cp.category as PromptCategory] || { icon: '📝', label: cp.category, color: 'bg-gray-100 text-gray-600 border-gray-200' };
                return (
                  <div key={cp.id} className="p-4 rounded-xl border hover:shadow-md transition-all">
                    <div className="flex items-start justify-between">
                      <div>
                        <div className="flex items-center gap-2 mb-1">
                          <span>{meta.icon}</span>
                          <h4 className="font-semibold text-sm">{cp.title}</h4>
                          <span className={`px-2 py-0.5 rounded text-[10px] font-medium border ${meta.color}`}>{meta.label}</span>
                        </div>
                        <p className="text-xs text-muted-foreground">{cp.description}</p>
                        <div className="flex items-center gap-3 mt-2 text-[10px] text-muted-foreground">
                          <span>by {cp.author_name}</span>
                          <span>📊 {cp.usage_count} uses</span>
                          <span>⭐ {cp.avg_rating.toFixed(1)}</span>
                        </div>
                      </div>
                      <Button size="sm" variant="outline" onClick={async () => { await navigator.clipboard.writeText(cp.template); toast.success('Copied!'); }}>
                        <Copy className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* ════════════════ Sector Packs Tab ════════════════ */}
        {activeTab === 'packs' && (
          <div className="flex-1 overflow-y-auto p-6">
            <div className="mb-6">
              <h3 className="text-lg font-semibold">Sector-Specific Packs</h3>
              <p className="text-sm text-muted-foreground">Download curated prompt bundles for your domain</p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {SECTOR_PACKS.map(pack => {
                const count = PROMPTS.filter(pack.filter).length;
                return (
                  <div key={pack.id} className="p-6 rounded-xl border hover:shadow-lg transition-all bg-gradient-to-br from-muted/30 to-background">
                    <div className="flex items-center gap-3 mb-3">
                      <span className="text-3xl">{pack.icon}</span>
                      <div>
                        <h4 className="font-semibold">{pack.label}</h4>
                        <p className="text-xs text-muted-foreground">{pack.description}</p>
                      </div>
                    </div>
                    <div className="flex items-center justify-between mt-4">
                      <span className="text-xs text-muted-foreground">{count} prompt{count !== 1 ? 's' : ''}</span>
                      <Button size="sm" className="gap-2" onClick={() => downloadPack(pack.id)} disabled={count === 0}>
                        <Download className="h-3.5 w-3.5" /> Download Pack
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
