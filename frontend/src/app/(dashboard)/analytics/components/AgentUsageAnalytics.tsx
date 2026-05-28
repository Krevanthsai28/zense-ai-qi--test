'use client';

import { useState, useEffect } from 'react';
import {
  BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid,
} from 'recharts';
import { Bot, Play, Clock, CheckCircle, Loader2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { StatCard } from './StatCard';
import { ChartCard } from './ChartCard';
import {
  getAgentExecutionSummaries,
  type AgentExecSummary,
} from '@/modules/project/services/analytics.service';
import { formatDisplayRunId } from '@/modules/project/services/pipeline-data.service';
import { useSector } from '@/modules/sector/context';
import { getProjects } from '@/modules/project/services/project.service';

const AGENT_COLORS: Record<string, string> = {
  deepspeci: '#8b5cf6',
  casegeni: '#3b82f6',
  'auto-playpilot': '#10b981',
  'secure-xi': '#ef4444',
  'perf-xi': '#f59e0b',
  'game-xi': '#ec4899',
  accessibility: '#06b6d4',
  'defect-intelligence': '#f97316',
  'predictive-intelligence': '#84cc16',
  'test-optimization': '#6366f1',
  'knowledge-graph': '#14b8a6',
};

export function AgentUsageAnalytics() {
  const { sector } = useSector();
  const [summaries, setSummaries] = useState<AgentExecSummary[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    const sectorProjectIds = getProjects()
      .filter((p) => p.sectorId === sector)
      .map((p) => p.id);
    const data = getAgentExecutionSummaries(sectorProjectIds);
    setSummaries(data);
    setLoading(false);
  }, [sector]);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="h-6 w-6 animate-spin text-violet-500" />
      </div>
    );
  }

  const totalRuns = summaries.reduce((s, a) => s + a.totalRuns, 0);
  const totalValidated = summaries.reduce(
    (s, a) => s + a.recentRuns.filter((r) => r.validated).length,
    0,
  );
  const uniqueAgents = summaries.length;

  // Bar chart data
  const barData = summaries.map((s) => ({
    name: s.agentName,
    runs: s.totalRuns,
    fill: AGENT_COLORS[s.agentId] || '#8b5cf6',
  }));

  // All recent runs across agents, sorted by time
  const allRecentRuns = summaries
    .flatMap((s) => s.recentRuns.map((r) => ({ ...r, agentName: s.agentName, agentId: s.agentId })))
    .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
    .slice(0, 20);

  if (totalRuns === 0) {
    return (
      <div className="text-center py-16 text-muted-foreground">
        <Bot className="h-10 w-10 mx-auto mb-3 opacity-50" />
        <p>No agent executions yet.</p>
        <p className="text-sm mt-1">Run an agent from a project pipeline to see usage analytics.</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Stat cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <StatCard
          label="Total Executions"
          value={totalRuns}
          icon={<Play className="h-5 w-5" />}
        />
        <StatCard
          label="Active Agents"
          value={uniqueAgents}
          icon={<Bot className="h-5 w-5" />}
        />
        <StatCard
          label="Validated Runs"
          value={totalValidated}
          icon={<CheckCircle className="h-5 w-5" />}
        />
        <StatCard
          label="Validation Rate"
          value={totalRuns > 0 ? `${Math.round((totalValidated / totalRuns) * 100)}%` : '0%'}
          icon={<Clock className="h-5 w-5" />}
        />
      </div>

      {/* Executions per agent */}
      <ChartCard title="Executions Per Agent" description="Total runs by agent">
        <ResponsiveContainer width="100%" height={300}>
          <BarChart data={barData}>
            <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
            <XAxis dataKey="name" tick={{ fontSize: 11 }} angle={-20} textAnchor="end" height={60} />
            <YAxis tick={{ fontSize: 11 }} allowDecimals={false} />
            <Tooltip />
            <Bar dataKey="runs" name="Runs" radius={[4, 4, 0, 0]}>
              {barData.map((entry, i) => (
                <rect key={i} fill={entry.fill} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </ChartCard>

      {/* Recent executions table */}
      <ChartCard title="Recent Executions" description="Last 20 agent runs across all projects">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left text-muted-foreground">
                <th className="pb-2 font-medium">Agent</th>
                <th className="pb-2 font-medium">Project</th>
                <th className="pb-2 font-medium">Pipeline</th>
                <th className="pb-2 font-medium">Time</th>
                <th className="pb-2 font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {allRecentRuns.map((run, idx) => (
                <tr key={`${run.runId}-${idx}`} className="border-b last:border-0 hover:bg-muted/30">
                  <td className="py-2">
                    <span
                      className="inline-block w-2 h-2 rounded-full mr-2"
                      style={{ backgroundColor: AGENT_COLORS[run.agentId] || '#8b5cf6' }}
                    />
                    {run.agentName}
                  </td>
                  <td className="py-2 text-muted-foreground">{run.projectName}</td>
                  <td className="py-2 text-muted-foreground">{run.pipelineRunCode ? formatDisplayRunId(run.projectName, run.pipelineRunCode) : '—'}</td>
                  <td className="py-2 text-muted-foreground text-xs">
                    {new Date(run.timestamp).toLocaleString()}
                  </td>
                  <td className="py-2">
                    {run.validated ? (
                      <Badge className="bg-green-600/10 text-green-700 text-xs">Validated</Badge>
                    ) : (
                      <Badge variant="secondary" className="text-xs">Completed</Badge>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </ChartCard>
    </div>
  );
}
