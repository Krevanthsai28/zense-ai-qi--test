'use client';

import { useState, useEffect } from 'react';
import {
  AreaChart, Area, BarChart, Bar,
  XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid,
} from 'recharts';
import {
  FolderKanban, GitBranch, Play, Clock, Loader2,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { StatCard } from './StatCard';
import { ChartCard } from './ChartCard';
import {
  getProjectSummaries,
  getPipelineRunSummaries,
  type ProjectSummary,
  type PipelineRunSummary,
} from '@/modules/project/services/analytics.service';
import { formatDisplayRunId } from '@/modules/project/services/pipeline-data.service';

function formatDuration(ms: number): string {
  const sec = Math.round(ms / 1000);
  if (sec < 60) return `${sec}s`;
  const min = Math.floor(sec / 60);
  const rem = sec % 60;
  return rem > 0 ? `${min}m ${rem}s` : `${min}m`;
}

export function ProjectPipelineAnalytics() {
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [runs, setRuns] = useState<PipelineRunSummary[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    setProjects(getProjectSummaries());
    setRuns(getPipelineRunSummaries());
    setLoading(false);
  }, []);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="h-6 w-6 animate-spin text-violet-500" />
      </div>
    );
  }

  const totalProjects = projects.length;
  const totalRuns = runs.length;
  const completedRuns = runs.filter((r) => r.status === 'completed');
  const avgDuration =
    completedRuns.filter((r) => r.durationMs).length > 0
      ? completedRuns.reduce((s, r) => s + (r.durationMs || 0), 0) /
        completedRuns.filter((r) => r.durationMs).length
      : 0;
  const totalAgentExecs = projects.reduce((s, p) => s + p.totalAgentExecutions, 0);

  // Pipeline runs over time (group by day)
  const runsPerDay: Record<string, number> = {};
  for (const run of runs) {
    const day = run.startedAt.slice(0, 10);
    runsPerDay[day] = (runsPerDay[day] || 0) + 1;
  }
  const runsOverTime = Object.entries(runsPerDay)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, count]) => ({ date, count }));

  // Agent executions per project (bar chart)
  const projectBarData = projects
    .filter((p) => p.totalAgentExecutions > 0)
    .map((p) => ({
      name: p.name.length > 20 ? p.name.slice(0, 18) + '…' : p.name,
      runs: p.totalRuns,
      agents: p.totalAgentExecutions,
    }));

  if (totalProjects === 0) {
    return (
      <div className="text-center py-16 text-muted-foreground">
        <FolderKanban className="h-10 w-10 mx-auto mb-3 opacity-50" />
        <p>No projects found.</p>
        <p className="text-sm mt-1">Create a project to see pipeline analytics.</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Stat cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <StatCard
          label="Projects"
          value={totalProjects}
          icon={<FolderKanban className="h-5 w-5" />}
        />
        <StatCard
          label="Pipeline Runs"
          value={totalRuns}
          icon={<GitBranch className="h-5 w-5" />}
        />
        <StatCard
          label="Agent Executions"
          value={totalAgentExecs}
          icon={<Play className="h-5 w-5" />}
        />
        <StatCard
          label="Avg Duration"
          value={avgDuration > 0 ? formatDuration(avgDuration) : '—'}
          icon={<Clock className="h-5 w-5" />}
        />
      </div>

      {/* Pipeline runs over time */}
      {runsOverTime.length > 1 && (
        <ChartCard title="Pipeline Runs Over Time" description="Number of pipeline executions per day">
          <ResponsiveContainer width="100%" height={250}>
            <AreaChart data={runsOverTime}>
              <defs>
                <linearGradient id="runGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.3} />
                  <stop offset="95%" stopColor="#3b82f6" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
              <XAxis dataKey="date" tick={{ fontSize: 11 }} tickFormatter={(v) => v.slice(5)} />
              <YAxis tick={{ fontSize: 11 }} allowDecimals={false} />
              <Tooltip />
              <Area
                type="monotone"
                dataKey="count"
                stroke="#3b82f6"
                fillOpacity={1}
                fill="url(#runGrad)"
                name="Runs"
              />
            </AreaChart>
          </ResponsiveContainer>
        </ChartCard>
      )}

      {/* Per-project breakdown */}
      {projectBarData.length > 0 && (
        <ChartCard title="Activity Per Project" description="Pipeline runs and agent executions by project">
          <ResponsiveContainer width="100%" height={Math.max(200, projectBarData.length * 45)}>
            <BarChart data={projectBarData} layout="vertical">
              <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
              <XAxis type="number" tick={{ fontSize: 11 }} />
              <YAxis type="category" dataKey="name" tick={{ fontSize: 11 }} width={140} />
              <Tooltip />
              <Bar dataKey="runs" fill="#8b5cf6" radius={[0, 4, 4, 0]} name="Pipeline Runs" />
              <Bar dataKey="agents" fill="#3b82f6" radius={[0, 4, 4, 0]} name="Agent Executions" />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>
      )}

      {/* Recent pipeline runs table */}
      <ChartCard title="Recent Pipeline Runs" description="Last 15 pipeline executions">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left text-muted-foreground">
                <th className="pb-2 font-medium">Run ID</th>
                <th className="pb-2 font-medium">Project</th>
                <th className="pb-2 font-medium">Started</th>
                <th className="pb-2 font-medium">Duration</th>
                <th className="pb-2 font-medium">Agents</th>
                <th className="pb-2 font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {runs.slice(0, 15).map((run) => (
                <tr key={`${run.projectId}-${run.pipelineRunId}`} className="border-b last:border-0 hover:bg-muted/30">
                  <td className="py-2 font-mono text-xs">{formatDisplayRunId(run.projectName, run.runCode || run.pipelineRunId)}</td>
                  <td className="py-2 text-muted-foreground">{run.projectName}</td>
                  <td className="py-2 text-muted-foreground text-xs">
                    {new Date(run.startedAt).toLocaleString()}
                  </td>
                  <td className="py-2 text-muted-foreground text-xs">
                    {run.durationMs ? formatDuration(run.durationMs) : '—'}
                  </td>
                  <td className="py-2">{run.agentCount}</td>
                  <td className="py-2">
                    {run.status === 'completed' ? (
                      <Badge className="bg-green-600/10 text-green-700 text-xs">Completed</Badge>
                    ) : (
                      <Badge className="bg-amber-500/10 text-amber-700 text-xs">In Progress</Badge>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </ChartCard>

      {/* Projects table */}
      <ChartCard title="Projects Overview">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left text-muted-foreground">
                <th className="pb-2 font-medium">Project</th>
                <th className="pb-2 font-medium">Status</th>
                <th className="pb-2 font-medium">Pipelines</th>
                <th className="pb-2 font-medium">Runs</th>
                <th className="pb-2 font-medium">Agent Execs</th>
                <th className="pb-2 font-medium">Last Activity</th>
              </tr>
            </thead>
            <tbody>
              {projects.map((p) => (
                <tr key={p.id} className="border-b last:border-0 hover:bg-muted/30">
                  <td className="py-2 font-medium">{p.name}</td>
                  <td className="py-2">
                    <Badge variant="secondary" className="text-xs capitalize">{p.status}</Badge>
                  </td>
                  <td className="py-2">{p.pipelineCount}</td>
                  <td className="py-2">{p.totalRuns}</td>
                  <td className="py-2">{p.totalAgentExecutions}</td>
                  <td className="py-2 text-xs text-muted-foreground">
                    {p.lastExecution
                      ? new Date(p.lastExecution).toLocaleDateString()
                      : '—'}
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
