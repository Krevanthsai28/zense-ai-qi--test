'use client';

import { useState, useEffect } from 'react';
import {
  BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid,
  Legend,
} from 'recharts';
import { FileText, CheckCircle, TrendingUp, Loader2, Target } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { StatCard } from './StatCard';
import { ChartCard } from './ChartCard';
import {
  parseDeepSpeciOutput,
  type DeepSpeciMetrics,
} from '@/modules/project/services/agent-analytics.service';
import { getProjectPipelineData } from '@/modules/project/services/pipeline-data.service';

interface Props { projectId: string; }

export function DeepSpeciAnalytics({ projectId }: Props) {
  const [metrics, setMetrics] = useState<DeepSpeciMetrics | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    const pd = getProjectPipelineData(projectId);
    const data = pd?.outputs?.["deepspeci"]?.data;
    setMetrics(parseDeepSpeciOutput(data));
    setLoading(false);
  }, [projectId]);

  if (loading) return <div className="flex justify-center py-20"><Loader2 className="h-6 w-6 animate-spin text-violet-500" /></div>;
  if (!metrics) return <EmptyState />;

  const gateData = metrics.gateResults.map(g => {
    // If score > maxScore, the backend already sent a percentage or 0-100 value
    const pct = g.score > g.maxScore
      ? Math.min(100, Math.round(g.score))
      : Math.round((g.score / g.maxScore) * 100);
    return {
      name: g.name.replace(/_/g, ' ').replace(/gate/i, '').trim(),
      score: pct,
      fill: g.passed ? '#10b981' : '#ef4444',
    };
  });

  const storyScores = metrics.storyQualities.slice(0, 15).map(s => ({
    name: s.title || s.id,
    pre: Math.min(100, Math.round(s.preScore <= 10 ? s.preScore * 10 : s.preScore)),
    post: Math.min(100, Math.round(s.postScore <= 10 ? s.postScore * 10 : s.postScore)),
  }));

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <StatCard label="User Stories" value={metrics.totalStories} icon={<FileText className="h-5 w-5" />} />
        <StatCard label="Acceptance Criteria" value={metrics.totalACs} description={`Avg ${metrics.avgACsPerStory} per story`} icon={<CheckCircle className="h-5 w-5" />} />
        <StatCard label="Quality Score" value={`${Math.min(100, Math.round(metrics.overallQualityScore <= 10 ? metrics.overallQualityScore * 10 : metrics.overallQualityScore))}%`} icon={<Target className="h-5 w-5" />} />
        <StatCard label="Improvement" value={`+${Math.round(metrics.improvementPct)}%`} description={`${Math.round(metrics.totalTimeSeconds)}s processing`} icon={<TrendingUp className="h-5 w-5" />} />
      </div>

      {/* Refinement & LLM Score — merged view */}
      {metrics.refinement && (
        <div className="rounded-xl border bg-card shadow-sm overflow-hidden">
          <div className="px-5 py-3 border-b bg-gradient-to-r from-violet-600/10 via-purple-500/5 to-transparent">
            <h3 className="text-sm font-semibold">Refinement & Scoring</h3>
          </div>
          <div className="p-5">
            {/* Score progression bar */}
            <div className="flex items-center gap-4 mb-5">
              <div className="flex-1">
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <span className="text-muted-foreground">Pre-Refinement</span>
                  <span className="font-semibold text-amber-600">{metrics.llmPreScore.toFixed(1)}</span>
                </div>
                <div className="h-2.5 rounded-full bg-muted/30 overflow-hidden">
                  <div className="h-full rounded-full bg-amber-500 transition-all duration-1000" style={{ width: `${Math.min(100, metrics.llmPreScore * 10)}%` }} />
                </div>
              </div>
              <div className="flex flex-col items-center shrink-0">
                <TrendingUp className="h-4 w-4 text-violet-500" />
                <span className="text-xs font-bold text-violet-600 mt-0.5">+{metrics.improvementPct.toFixed(1)}%</span>
              </div>
              <div className="flex-1">
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <span className="text-muted-foreground">Post-Refinement</span>
                  <span className="font-semibold text-green-600">{metrics.llmPostScore.toFixed(1)}</span>
                </div>
                <div className="h-2.5 rounded-full bg-muted/30 overflow-hidden">
                  <div className="h-full rounded-full bg-green-500 transition-all duration-1000" style={{ width: `${Math.min(100, metrics.llmPostScore * 10)}%` }} />
                </div>
              </div>
            </div>

            {/* Metrics row */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              <div className="rounded-lg bg-muted/20 px-3 py-2.5 text-center">
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-medium">Target</p>
                <p className="text-lg font-bold mt-0.5">{metrics.refinement.targetThreshold}</p>
              </div>
              <div className="rounded-lg bg-muted/20 px-3 py-2.5 text-center">
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-medium">Achieved</p>
                <p className={`text-lg font-bold mt-0.5 ${metrics.refinement.thresholdMet ? 'text-green-600' : 'text-amber-600'}`}>
                  {metrics.refinement.achievedScore}
                </p>
              </div>
              <div className="rounded-lg bg-muted/20 px-3 py-2.5 text-center">
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-medium">Attempts</p>
                <p className="text-lg font-bold mt-0.5">{metrics.refinement.attemptsMade}<span className="text-xs text-muted-foreground font-normal"> / {metrics.refinement.maxAttempts}</span></p>
              </div>
              <div className="rounded-lg bg-muted/20 px-3 py-2.5 text-center">
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-medium">Status</p>
                <Badge className={`mt-1 ${metrics.refinement.thresholdMet ? 'bg-green-600/10 text-green-700' : 'bg-amber-500/10 text-amber-700'}`}>
                  {metrics.refinement.thresholdMet ? '✓ Met' : '⚠ Below'}
                </Badge>
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="grid md:grid-cols-2 gap-6">
        {/* Gate compliance */}
        {gateData.length > 0 && (
          <ChartCard title="Quality Gate Compliance" description="Post-refinement gate scores (%)">
            <ResponsiveContainer width="100%" height={Math.max(200, gateData.length * 36)}>
              <BarChart data={gateData} layout="vertical">
                <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                <XAxis type="number" domain={[0, 100]} tick={{ fontSize: 11 }} />
                <YAxis type="category" dataKey="name" tick={{ fontSize: 10 }} width={100} />
                <Tooltip formatter={(v) => `${v}%`} />
                <Bar dataKey="score" radius={[0, 4, 4, 0]} name="Score %">
                  {gateData.map((entry, i) => (
                    <rect key={i} fill={entry.fill} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </ChartCard>
        )}

        {/* Pre vs post scores */}
        {storyScores.length > 0 && (
          <ChartCard title="Story Quality: Before vs After" description="Refinement improvement per story (%)">
            <ResponsiveContainer width="100%" height={Math.max(200, storyScores.length * 32)}>
              <BarChart data={storyScores} layout="vertical">
                <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                <XAxis type="number" domain={[0, 100]} tick={{ fontSize: 11 }} />
                <YAxis type="category" dataKey="name" tick={{ fontSize: 9 }} width={120} />
                <Tooltip formatter={(v) => `${v}%`} />
                <Bar dataKey="pre" fill="#f59e0b" name="Before" radius={[0, 4, 4, 0]} />
                <Bar dataKey="post" fill="#10b981" name="After" radius={[0, 4, 4, 0]} />
                <Legend />
              </BarChart>
            </ResponsiveContainer>
          </ChartCard>
        )}
      </div>

      {/* INVEST compliance */}
      {metrics.investCompliance.length > 0 && (
        <ChartCard title="INVEST Compliance" description="Score per INVEST dimension for each story">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-muted-foreground">
                  <th className="pb-2 font-medium">Story</th>
                  {['I', 'N', 'V', 'E', 'S', 'T'].map(d => (
                    <th key={d} className="pb-2 font-medium text-center">{d}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {metrics.investCompliance.slice(0, 15).map((ic, i) => (
                  <tr key={i} className="border-b last:border-0">
                    <td className="py-1.5 font-mono text-xs">{ic.story}</td>
                    {['I', 'N', 'V', 'E', 'S', 'T'].map(dim => {
                      const v = ic.scores[dim] ?? ic.scores[dim.toLowerCase()] ?? 0;
                      return (
                        <td key={dim} className="py-1.5 text-center">
                          <span className={`inline-block w-6 h-6 rounded text-xs leading-6 font-medium ${
                            v >= 8 ? 'bg-green-500/10 text-green-700' :
                            v >= 5 ? 'bg-amber-500/10 text-amber-700' :
                            'bg-red-500/10 text-red-500'
                          }`}>{v}</span>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </ChartCard>
      )}

    </div>
  );
}

function EmptyState() {
  return (
    <div className="text-center py-16 text-muted-foreground">
      <FileText className="h-10 w-10 mx-auto mb-3 opacity-50" />
      <p>No DeepSpeci data found for this project.</p>
      <p className="text-sm mt-1">Run DeepSpeci to see requirements analytics.</p>
    </div>
  );
}
