'use client';

import { useState, useEffect, useMemo } from 'react';
import {
  RadarChart, Radar, PolarGrid, PolarAngleAxis, PolarRadiusAxis,
  ResponsiveContainer,
} from 'recharts';
import {
  Loader2, Coins, Zap, Clock, Activity, Play,
  CheckCircle, XCircle, FileText,
} from 'lucide-react';
import { StatCard } from './StatCard';
import {
  computeQIScore,
  type QIScoreBreakdown,
} from '@/modules/project/services/agent-analytics.service';
import { getProjectPipelineData, type PipelineData } from '@/modules/project/services/pipeline-data.service';
import { getProject } from '@/modules/project/services/project.service';
import { getConnectedLLMs } from '@/modules/integrations/services/integration.service';

// ── Token / cost estimation ──────────────────────────────────────
// Rough heuristic: 1 token ≈ 4 chars. Input estimated as 60% of output size.
const CHARS_PER_TOKEN = 4;
const INPUT_OUTPUT_RATIO = 0.6;

// Pricing per 1M tokens by model pattern
interface ModelPricing { inputPer1M: number; outputPer1M: number; label: string; }

const MODEL_PRICING: [RegExp, ModelPricing][] = [
  // OpenAI
  [/gpt-4o-mini/i, { inputPer1M: 0.15, outputPer1M: 0.60, label: 'GPT-4o Mini' }],
  [/gpt-4o/i, { inputPer1M: 2.50, outputPer1M: 10.00, label: 'GPT-4o' }],
  [/gpt-4\.1/i, { inputPer1M: 2.00, outputPer1M: 8.00, label: 'GPT-4.1' }],
  [/gpt-4-turbo/i, { inputPer1M: 10.00, outputPer1M: 30.00, label: 'GPT-4 Turbo' }],
  [/gpt-4/i, { inputPer1M: 30.00, outputPer1M: 60.00, label: 'GPT-4' }],
  [/gpt-3\.5/i, { inputPer1M: 0.50, outputPer1M: 1.50, label: 'GPT-3.5' }],
  [/o3-mini/i, { inputPer1M: 1.10, outputPer1M: 4.40, label: 'o3-mini' }],
  [/o3/i, { inputPer1M: 10.00, outputPer1M: 40.00, label: 'o3' }],
  [/o1-mini/i, { inputPer1M: 3.00, outputPer1M: 12.00, label: 'o1-mini' }],
  [/o1/i, { inputPer1M: 15.00, outputPer1M: 60.00, label: 'o1' }],
  // Google
  [/gemini-2\.5-flash/i, { inputPer1M: 0.15, outputPer1M: 0.60, label: 'Gemini 2.5 Flash' }],
  [/gemini-2\.5-pro/i, { inputPer1M: 1.25, outputPer1M: 10.00, label: 'Gemini 2.5 Pro' }],
  [/gemini-2\.0-flash/i, { inputPer1M: 0.10, outputPer1M: 0.40, label: 'Gemini 2.0 Flash' }],
  [/gemini-1\.5-flash/i, { inputPer1M: 0.075, outputPer1M: 0.30, label: 'Gemini 1.5 Flash' }],
  [/gemini-1\.5-pro/i, { inputPer1M: 1.25, outputPer1M: 5.00, label: 'Gemini 1.5 Pro' }],
  [/gemini/i, { inputPer1M: 0.15, outputPer1M: 0.60, label: 'Gemini' }],
  // Anthropic
  [/claude-3\.5-sonnet|claude-sonnet-4/i, { inputPer1M: 3.00, outputPer1M: 15.00, label: 'Claude Sonnet' }],
  [/claude-3\.5-haiku|claude-haiku/i, { inputPer1M: 0.80, outputPer1M: 4.00, label: 'Claude Haiku' }],
  [/claude-3-opus|claude-opus/i, { inputPer1M: 15.00, outputPer1M: 75.00, label: 'Claude Opus' }],
  [/claude/i, { inputPer1M: 3.00, outputPer1M: 15.00, label: 'Claude' }],
  // Local / open-source
  [/llama|mistral|ollama|local/i, { inputPer1M: 0, outputPer1M: 0, label: 'Local (free)' }],
];

const DEFAULT_PRICING: ModelPricing = { inputPer1M: 2.50, outputPer1M: 10.00, label: 'Unknown model' };

function getPricingForModel(model: string): ModelPricing {
  for (const [pattern, pricing] of MODEL_PRICING) {
    if (pattern.test(model)) return pricing;
  }
  return DEFAULT_PRICING;
}

interface TokenEstimate {
  outputTokens: number;
  inputTokens: number;
  totalTokens: number;
  estimatedCost: number;
}

function estimateTokens(data: unknown, pricing: ModelPricing): TokenEstimate {
  const json = typeof data === 'string' ? data : JSON.stringify(data ?? {});
  const outputTokens = Math.ceil(json.length / CHARS_PER_TOKEN);
  const inputTokens = Math.ceil(outputTokens * INPUT_OUTPUT_RATIO);
  const totalTokens = inputTokens + outputTokens;
  const estimatedCost =
    (inputTokens / 1_000_000) * pricing.inputPer1M +
    (outputTokens / 1_000_000) * pricing.outputPer1M;
  return { outputTokens, inputTokens, totalTokens, estimatedCost };
}

// ── Agent helpers ────────────────────────────────────────────────

const AGENT_NAMES: Record<string, string> = {
  deepspeci: 'DeepSpeci', casegeni: 'CaseGeni', 'auto-playpilot': 'Auto-PlayPilot',
  'secure-xi': 'Secure-Xi', 'perf-xi': 'Perf-Xi', 'game-xi': 'Game-Xi',
  accessibility: 'Accessibility', 'defect-intelligence': 'Defect Intel',
  'predictive-intelligence': 'Predictive', 'test-optimization': 'Test Opt',
  'knowledge-graph': 'Knowledge Graph',
};

const AGENT_COLORS: Record<string, string> = {
  deepspeci: '#8b5cf6', casegeni: '#3b82f6', 'auto-playpilot': '#10b981',
  'secure-xi': '#ef4444', 'perf-xi': '#f59e0b', 'game-xi': '#ec4899',
  accessibility: '#06b6d4', 'defect-intelligence': '#f97316',
  'predictive-intelligence': '#84cc16', 'test-optimization': '#a855f7',
  'knowledge-graph': '#14b8a6',
};

function agentName(id: string): string { return AGENT_NAMES[id] || id; }
function agentColor(id: string): string { return AGENT_COLORS[id] || '#6b7280'; }

// ── Per-agent summary ────────────────────────────────────────────

interface AgentRunSummary {
  agentId: string;
  name: string;
  color: string;
  runCount: number;
  lastRun: string;
  validated: boolean;
  tokens: TokenEstimate;
  highlight: string;
}

function buildAgentSummaries(pd: PipelineData, pricing: ModelPricing): AgentRunSummary[] {
  const summaries: AgentRunSummary[] = [];

  for (const [agentId, output] of Object.entries(pd.outputs)) {
    const history = pd.runHistory?.[agentId];
    const runCount = history?.runs?.length ?? 1;
    const singleTokens = estimateTokens(output.data, pricing);
    const tokens: TokenEstimate = {
      outputTokens: singleTokens.outputTokens * runCount,
      inputTokens: singleTokens.inputTokens * runCount,
      totalTokens: singleTokens.totalTokens * runCount,
      estimatedCost: singleTokens.estimatedCost * runCount,
    };

    summaries.push({
      agentId,
      name: agentName(agentId),
      color: agentColor(agentId),
      runCount,
      lastRun: output.timestamp,
      validated: output.validated ?? false,
      tokens,
      highlight: getHighlight(agentId, output.data),
    });
  }

  return summaries.sort((a, b) => new Date(b.lastRun).getTime() - new Date(a.lastRun).getTime());
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function getHighlight(agentId: string, data: any): string {
  if (!data) return '—';
  try {
    switch (agentId) {
      case 'deepspeci': {
        const stories = data.user_stories?.length ?? 0;
        const score = data.overall_quality_score ?? data.overall_score ?? 0;
        return `${stories} stories · Quality ${score}/10`;
      }
      case 'casegeni': {
        const cases = data.test_cases?.length ?? 0;
        return `${cases} test cases generated`;
      }
      case 'auto-playpilot': {
        const files = data.filesCreated?.length ?? data.files?.length ?? 0;
        return files > 0 ? `${files} test scripts` : 'Scripts generated';
      }
      case 'secure-xi': {
        const vulns = data.vulnerabilities?.length ?? data.findings?.length ?? 0;
        return `${vulns} security findings`;
      }
      case 'perf-xi': {
        const scenarios = data.scenarios?.length ?? data.test_scenarios?.length ?? 0;
        return `${scenarios} perf scenarios`;
      }
      case 'game-xi': {
        const rules = data.rules?.length ?? data.edge_cases?.length ?? 0;
        return `${rules} edge-case rules`;
      }
      case 'defect-intelligence': {
        const predictions = data.predictions?.length ?? data.defects?.length ?? 0;
        return `${predictions} defect predictions`;
      }
      default: return 'Completed';
    }
  } catch { return 'Completed'; }
}

// ── Format helpers ───────────────────────────────────────────────

function scoreColor(score: number): string {
  if (score >= 80) return 'text-green-600';
  if (score >= 60) return 'text-amber-600';
  return 'text-red-500';
}

function scoreBg(score: number): string {
  if (score >= 80) return 'bg-green-500';
  if (score >= 60) return 'bg-amber-500';
  return 'bg-red-500';
}

function formatDuration(ms: number): string {
  const sec = Math.round(ms / 1000);
  if (sec < 60) return `${sec}s`;
  const min = Math.floor(sec / 60);
  const rem = sec % 60;
  return rem > 0 ? `${min}m ${rem}s` : `${min}m`;
}

function formatTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

function formatCost(usd: number): string {
  if (usd < 0.01) return '<$0.01';
  return `$${usd.toFixed(2)}`;
}

// ── Component ────────────────────────────────────────────────────

interface Props { projectId: string; }

export function ExecutiveSummary({ projectId }: Props) {
  const [loading, setLoading] = useState(true);
  const [pd, setPd] = useState<PipelineData | null>(null);
  const [qi, setQI] = useState<QIScoreBreakdown | null>(null);

  useEffect(() => {
    setLoading(true);
    setPd(getProjectPipelineData(projectId));
    setQI(computeQIScore(projectId));
    setLoading(false);
  }, [projectId]);

  const project = useMemo(() => getProject(projectId), [projectId]);

  // Get configured LLM model for dynamic pricing. Pricing only needs the
  // model NAME — we deliberately read the masked-display list (no raw keys).
  const { pricing, modelLabel } = useMemo(() => {
    const llms = getConnectedLLMs();
    const firstModel = llms.find((l) => l.models?.[0])?.models?.[0] ?? '';
    const p = getPricingForModel(firstModel);
    return { pricing: p, modelLabel: p.label, modelName: firstModel };
  }, []);

  const agentSummaries = useMemo(() => pd ? buildAgentSummaries(pd, pricing) : [], [pd, pricing]);

  const totalTokens = useMemo(() => agentSummaries.reduce((s, a) => s + a.tokens.totalTokens, 0), [agentSummaries]);
  const totalCost = useMemo(() => agentSummaries.reduce((s, a) => s + a.tokens.estimatedCost, 0), [agentSummaries]);
  const totalRuns = useMemo(() => agentSummaries.reduce((s, a) => s + a.runCount, 0), [agentSummaries]);

  // Compute total agent processing time from saved _elapsedMs (frontend-measured)
  // or backend-reported total_time_seconds.
  const totalProcessingMs = useMemo(() => {
    let total = 0;
    for (const [, output] of Object.entries(pd?.outputs ?? {})) {
      const d = output?.data as Record<string, unknown> | undefined;
      if (!d) continue;
      // Prefer frontend-measured _elapsedMs, fall back to backend total_time_seconds
      const elapsed = d._elapsedMs as number | undefined;
      if (elapsed && elapsed > 0) { total += elapsed; continue; }
      const backendSec = (d.total_time_seconds ?? d.totalTimeSeconds) as number | undefined;
      if (backendSec && backendSec > 0) total += backendSec * 1000;
    }
    return total;
  }, [pd]);

  if (loading) {
    return <div className="flex justify-center py-20"><Loader2 className="h-6 w-6 animate-spin text-violet-500" /></div>;
  }

  if (!pd || agentSummaries.length === 0) {
    return (
      <div className="text-center py-16 text-muted-foreground">
        <Activity className="h-10 w-10 mx-auto mb-3 opacity-50" />
        <p className="font-medium">No agent data yet</p>
        <p className="text-sm mt-1">Run agents from a pipeline to see the overview.</p>
      </div>
    );
  }

  // Only show dimensions that have data (score > 0) in radar + score breakdown
  const allDimensions = qi ? [
    { dimension: 'Requirements', score: qi.requirements },
    { dimension: 'Testing', score: qi.testing },
    { dimension: 'Security', score: qi.security },
    { dimension: 'Performance', score: qi.performance },
    { dimension: 'Coverage', score: qi.coverage },
    { dimension: 'Accessibility', score: qi.accessibility },
  ] : [];
  const radarData = allDimensions.filter((d) => d.score > 0);
  const scoreDimensions = allDimensions.filter((d) => d.score > 0);

  return (
    <div className="space-y-6">
      {project && (
        <p className="text-sm text-muted-foreground">
          Showing analytics for <span className="font-medium text-foreground">{project.name}</span>
        </p>
      )}

      {/* Hero stats */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
        <StatCard label="Agents Ran" value={agentSummaries.length} icon={<Activity className="h-5 w-5" />} />
        <StatCard label="Total Runs" value={totalRuns} icon={<Play className="h-5 w-5" />} />
        <StatCard label="Est. Tokens" value={formatTokens(totalTokens)} icon={<Zap className="h-5 w-5" />} />
        <StatCard label="Est. Cost" value={formatCost(totalCost)} icon={<Coins className="h-5 w-5" />} />
        <StatCard label="Processing Time" value={totalProcessingMs > 0 ? formatDuration(totalProcessingMs) : '—'} icon={<Clock className="h-5 w-5" />} />
      </div>

      {/* ── Quality Intelligence Score ────────────────────────────── */}
      {qi && qi.overall > 0 && (
        <div className="rounded-xl border bg-card shadow-sm overflow-hidden">
          {/* Gradient header */}
          <div className="relative px-6 py-5 bg-gradient-to-r from-violet-600/10 via-purple-500/5 to-transparent border-b">
            <h3 className="text-sm font-semibold flex items-center gap-2">
              <Activity className="h-4 w-4 text-violet-500" />
              Quality Intelligence Score
            </h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              Composite quality score based on {scoreDimensions.length} active dimension{scoreDimensions.length !== 1 ? 's' : ''}
            </p>
          </div>

          <div className="p-6">
            <div className="grid md:grid-cols-[280px_1fr] gap-8 items-center">
              {/* Left: Score ring */}
              <div className="flex flex-col items-center">
                <div className="relative">
                  <svg viewBox="0 0 180 180" className="w-44 h-44">
                    {/* Outer decorative ring */}
                    <circle cx="90" cy="90" r="86" fill="none" stroke="currentColor" strokeWidth="1" className="text-border/30" />
                    {/* Background track */}
                    <circle cx="90" cy="90" r="72" fill="none" strokeWidth="14" className="stroke-muted/20" />
                    {/* Score arc */}
                    <circle
                      cx="90" cy="90" r="72" fill="none"
                      strokeWidth="14" strokeLinecap="round"
                      stroke={qi.overall >= 80 ? '#22c55e' : qi.overall >= 60 ? '#f59e0b' : '#ef4444'}
                      strokeDasharray={`${(qi.overall / 100) * 2 * Math.PI * 72} ${2 * Math.PI * 72}`}
                      transform="rotate(-90 90 90)"
                      style={{ transition: 'stroke-dasharray 1.2s ease-out' }}
                    />
                    {/* Inner ring */}
                    <circle cx="90" cy="90" r="58" fill="none" stroke="currentColor" strokeWidth="1" className="text-border/20" />
                    {/* Score number */}
                    <text x="90" y="82" textAnchor="middle" className={`font-bold fill-current ${scoreColor(qi.overall)}`} fontSize="42">{qi.overall}</text>
                    <text x="90" y="105" textAnchor="middle" className="fill-muted-foreground" fontSize="12">out of 100</text>
                  </svg>
                </div>
                {/* Grade badge */}
                <div className={`mt-2 px-4 py-1 rounded-full text-xs font-semibold ${
                  qi.overall >= 80 ? 'bg-green-500/10 text-green-700 dark:text-green-400' :
                  qi.overall >= 60 ? 'bg-amber-500/10 text-amber-700 dark:text-amber-400' :
                  'bg-red-500/10 text-red-700 dark:text-red-400'
                }`}>
                  {qi.overall >= 90 ? 'Excellent' : qi.overall >= 80 ? 'Good' : qi.overall >= 60 ? 'Needs Improvement' : 'Critical'}
                </div>
              </div>

              {/* Right: Dimension bars + Radar */}
              <div className="grid md:grid-cols-2 gap-6">
                {/* Dimension bars */}
                <div className="space-y-3">
                  <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Dimensions</p>
                  {scoreDimensions.map(({ dimension, score }) => (
                    <div key={dimension} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-muted-foreground">{dimension}</span>
                        <span className={`font-semibold tabular-nums ${scoreColor(score)}`}>{score}</span>
                      </div>
                      <div className="h-2 rounded-full bg-muted/30 overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all duration-1000 ease-out ${
                            score >= 80 ? 'bg-green-500' : score >= 60 ? 'bg-amber-500' : 'bg-red-500'
                          }`}
                          style={{ width: `${score}%` }}
                        />
                      </div>
                    </div>
                  ))}
                  {scoreDimensions.length === 0 && (
                    <p className="text-xs text-muted-foreground italic">No agent data yet</p>
                  )}
                </div>

                {/* Radar chart */}
                {radarData.length >= 3 && (
                  <div>
                    <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-1">Radar</p>
                    <ResponsiveContainer width="100%" height={200}>
                      <RadarChart cx="50%" cy="50%" outerRadius="72%" data={radarData}>
                        <PolarGrid className="stroke-border/50" />
                        <PolarAngleAxis dataKey="dimension" tick={{ fontSize: 10 }} />
                        <PolarRadiusAxis angle={30} domain={[0, 100]} tick={false} axisLine={false} />
                        <Radar name="Score" dataKey="score" stroke="#8b5cf6" fill="#8b5cf6" fillOpacity={0.25} strokeWidth={2} />
                      </RadarChart>
                    </ResponsiveContainer>
                  </div>
                )}
                {/* If < 3 dimensions, radar doesn't make sense — show a simpler view */}
                {radarData.length > 0 && radarData.length < 3 && (
                  <div className="flex items-center justify-center">
                    <div className="text-center space-y-3">
                      <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Score Summary</p>
                      {scoreDimensions.map(({ dimension, score }) => (
                        <div key={dimension} className="flex flex-col items-center">
                          <span className={`text-3xl font-bold ${scoreColor(score)}`}>{score}</span>
                          <span className="text-xs text-muted-foreground">{dimension}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── Agent Summary Table ──────────────────────────────────── */}
      <div className="rounded-xl border bg-card shadow-sm overflow-hidden">
        <div className="px-5 py-3 border-b bg-muted/30">
          <h3 className="text-sm font-semibold flex items-center gap-2">
            <FileText className="h-4 w-4 text-muted-foreground" />
            Agent Summary
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b text-muted-foreground">
                <th className="text-left font-medium px-4 py-2.5">Agent</th>
                <th className="text-left font-medium px-4 py-2.5">Status</th>
                <th className="text-left font-medium px-4 py-2.5">Highlight</th>
                <th className="text-right font-medium px-4 py-2.5">Runs</th>
                <th className="text-right font-medium px-4 py-2.5">Last Run</th>
              </tr>
            </thead>
            <tbody>
              {agentSummaries.map((a) => (
                <tr key={a.agentId} className="border-b last:border-0 hover:bg-muted/20 transition-colors">
                  <td className="px-4 py-2.5">
                    <div className="flex items-center gap-2">
                      <span className="h-2 w-2 rounded-full shrink-0" style={{ background: a.color }} />
                      <span className="font-medium">{a.name}</span>
                    </div>
                  </td>
                  <td className="px-4 py-2.5">
                    {a.validated
                      ? <span className="inline-flex items-center gap-1 text-green-600"><CheckCircle className="h-3.5 w-3.5" /> Validated</span>
                      : <span className="inline-flex items-center gap-1 text-muted-foreground"><XCircle className="h-3.5 w-3.5" /> Pending</span>}
                  </td>
                  <td className="px-4 py-2.5 text-muted-foreground max-w-[200px] truncate">{a.highlight}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums font-medium">{a.runCount}</td>
                  <td className="px-4 py-2.5 text-right text-muted-foreground">{new Date(a.lastRun).toLocaleDateString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <p className="text-[10px] text-muted-foreground text-center">
        Token & cost estimates based on <span className="font-medium">{modelLabel}</span> pricing. Actual usage may vary.
      </p>
    </div>
  );
}
