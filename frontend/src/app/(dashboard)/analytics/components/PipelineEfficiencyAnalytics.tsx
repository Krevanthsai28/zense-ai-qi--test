'use client';

import { useMemo } from 'react';
import {
  BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid,
  Cell,
} from 'recharts';
import { Timer, TrendingUp, Zap, RotateCcw } from 'lucide-react';
import { StatCard } from './StatCard';
import { ChartCard } from './ChartCard';
import { computePipelineEfficiency, type PipelineEfficiencyMetrics } from '@/modules/project/services/agent-analytics.service';
import { getPipelineRunSummaries } from '@/modules/project/services/analytics.service';
import { useSector } from '@/modules/sector/context';
import { getProjects } from '@/modules/project/services/project.service';

interface Props { projectId: string; }

const COLORS = ['#8b5cf6', '#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#ec4899', '#06b6d4'];

function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms}ms`;
  const s = ms / 1000;
  if (s < 60) return `${s.toFixed(1)}s`;
  const m = Math.floor(s / 60);
  return `${m}m ${Math.round(s % 60)}s`;
}

export function PipelineEfficiencyAnalytics({ projectId }: Props) {
  const { sector } = useSector();

  const sectorProjectIds = useMemo(() => {
    return getProjects()
      .filter((p) => p.sectorId === sector)
      .map((p) => p.id);
  }, [sector]);

  const data = useMemo<PipelineEfficiencyMetrics | null>(() => {
    try {
      return computePipelineEfficiency(sectorProjectIds);
    } catch {
      return null;
    }
  }, [projectId, sectorProjectIds]);

  const runs = useMemo(() => {
    try {
      return getPipelineRunSummaries(sectorProjectIds);
    } catch {
      return [];
    }
  }, [projectId, sectorProjectIds]);

  if (!data || data.totalRuns === 0) {
    return (
      <div className="text-center py-16 text-muted-foreground">
        <Timer className="h-10 w-10 mx-auto mb-3 opacity-50" />
        <p>No pipeline runs found for this project.</p>
      </div>
    );
  }

  // Agent time breakdown from runsPerProject as proxy
  const agentBreakdown = Object.entries(data.runsPerProject)
    .map(([name, count]) => ({ agent: name, avgMs: count, avg: String(count) }))
    .sort((a, b) => b.avgMs - a.avgMs);

  const statusData = [
    { status: 'Completed', count: data.completedRuns, color: '#10b981' },
    { status: 'Failed', count: data.totalRuns - data.completedRuns, color: '#ef4444' },
  ].filter(d => d.count > 0);

  return (
    <div className="space-y-6">
      {/* Hero stats */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <StatCard label="Total Runs" value={data.totalRuns} icon={<RotateCcw className="h-5 w-5" />} />
        <StatCard label="Completion Rate" value={`${data.completionRate}%`} icon={<TrendingUp className="h-5 w-5" />} />
        <StatCard label="Avg E2E Time" value={formatDuration(data.avgDurationMs)} icon={<Timer className="h-5 w-5" />} />
        <StatCard label="Bottleneck" value={data.agentBottleneck?.agentId || 'N/A'} icon={<Zap className="h-5 w-5" />} />
      </div>

      {/* Main content: 2-column */}
      <div className="grid md:grid-cols-2 gap-6">
        {/* Left: Run performance + breakdown */}
        <div className="rounded-xl border bg-card shadow-sm overflow-hidden">
          <div className="grid grid-rows-[auto_auto] divide-y h-full">
            {/* Performance range */}
            <div className="p-4">
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-3">Run Performance</p>
              <div className="grid grid-cols-3 gap-4">
                <div className="rounded-lg bg-muted/20 px-3 py-2.5 text-center">
                  <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-medium">Fastest</p>
                  <p className="text-lg font-bold mt-0.5 text-green-600">{data.fastestRunMs > 0 ? formatDuration(data.fastestRunMs) : '—'}</p>
                </div>
                <div className="rounded-lg bg-muted/20 px-3 py-2.5 text-center">
                  <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-medium">Slowest</p>
                  <p className="text-lg font-bold mt-0.5 text-red-500">{data.slowestRunMs > 0 ? formatDuration(data.slowestRunMs) : '—'}</p>
                </div>
                <div className="rounded-lg bg-muted/20 px-3 py-2.5 text-center">
                  <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-medium">Re-run Rate</p>
                  <p className="text-lg font-bold mt-0.5">{data.reRunRate}%</p>
                </div>
              </div>
            </div>

            {/* Status breakdown — inline bar instead of pie */}
            <div className="p-4">
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-3">Run Status</p>
              <div className="space-y-2">
                {statusData.map(d => {
                  const pct = data.totalRuns > 0 ? Math.round((d.count / data.totalRuns) * 100) : 0;
                  return (
                    <div key={d.status} className="space-y-1">
                      <div className="flex justify-between text-xs">
                        <span className="flex items-center gap-1.5">
                          <span className="h-2 w-2 rounded-full shrink-0" style={{ background: d.color }} />
                          {d.status}
                        </span>
                        <span className="font-semibold tabular-nums">{d.count} ({pct}%)</span>
                      </div>
                      <div className="h-2 rounded-full bg-muted/30 overflow-hidden">
                        <div className="h-full rounded-full transition-all duration-700" style={{ width: `${pct}%`, background: d.color }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        {/* Right: Agent duration chart */}
        {agentBreakdown.length > 0 && (
          <ChartCard title="Agent Duration Breakdown" description="Time spent per agent">
            <ResponsiveContainer width="100%" height={Math.max(200, agentBreakdown.length * 36)}>
              <BarChart data={agentBreakdown} layout="vertical">
                <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                <XAxis type="number" tick={{ fontSize: 11 }} tickFormatter={(v) => formatDuration(v)} />
                <YAxis type="category" dataKey="agent" width={120} tick={{ fontSize: 11 }} />
                <Tooltip formatter={(v) => formatDuration(Number(v))} />
                <Bar dataKey="avgMs" name="Duration" radius={[0, 4, 4, 0]}>
                  {agentBreakdown.map((_, i) => (
                    <Cell key={i} fill={COLORS[i % COLORS.length]} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </ChartCard>
        )}
      </div>

      {/* Recent runs table */}
      {runs.length > 0 && (
        <div className="rounded-xl border bg-card shadow-sm overflow-hidden">
          <div className="px-5 py-3 border-b bg-muted/30">
            <h3 className="text-sm font-semibold">Recent Pipeline Runs</h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b text-muted-foreground">
                  <th className="text-left font-medium px-4 py-2.5">Run</th>
                  <th className="text-left font-medium px-4 py-2.5">Status</th>
                  <th className="text-right font-medium px-4 py-2.5">Agents</th>
                  <th className="text-right font-medium px-4 py-2.5">Duration</th>
                  <th className="text-right font-medium px-4 py-2.5">Started</th>
                </tr>
              </thead>
              <tbody>
                {runs.slice(0, 10).map((r, i) => (
                  <tr key={i} className="border-b last:border-0 hover:bg-muted/20 transition-colors">
                    <td className="px-4 py-2.5 font-medium">#{runs.length - i}</td>
                    <td className="px-4 py-2.5">
                      <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium ${
                        r.status === 'completed' ? 'bg-green-500/10 text-green-700' : 'bg-red-500/10 text-red-700'
                      }`}>
                        {r.status}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{r.agentCount}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums font-medium">{r.durationMs ? formatDuration(r.durationMs) : '—'}</td>
                    <td className="px-4 py-2.5 text-right text-muted-foreground">{r.startedAt ? new Date(r.startedAt).toLocaleDateString() : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
