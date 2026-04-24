'use client';

import { useState, useEffect } from 'react';
import {
  BarChart, Bar, PieChart, Pie, Cell,
  XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid,
} from 'recharts';
import { Gauge, Zap, Clock, Server, Loader2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { StatCard } from './StatCard';
import { ChartCard } from './ChartCard';
import {
  parsePerfXiOutput, parseGameXiOutput, parseDefectOutput, parsePlayPilotOutput,
  type PerfXiMetrics, type GameXiMetrics, type DefectMetrics, type PlayPilotMetrics,
} from '@/modules/project/services/agent-analytics.service';
import { getProjectPipelineData } from '@/modules/project/services/pipeline-data.service';

const COLORS = ['#8b5cf6', '#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#ec4899', '#06b6d4'];
const SEV_COLORS: Record<string, string> = { critical: '#dc2626', high: '#f97316', medium: '#f59e0b', low: '#3b82f6', info: '#6b7280' };

interface Props { projectId: string; }

// ── Perf-Xi ───────────────────────────────────────────────────────

export function PerfXiAnalytics({ projectId }: Props) {
  const [m, setM] = useState<PerfXiMetrics | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    const pd = getProjectPipelineData(projectId);
    setM(parsePerfXiOutput(pd?.outputs?.["perf-xi"]?.data));
    setLoading(false);
  }, [projectId]);

  if (loading) return <Loading />;
  if (!m) return <Empty icon={<Gauge className="h-10 w-10" />} agent="Perf-Xi" />;

  const scenarioData = Object.entries(m.scenarioTypes).map(([name, value]) => ({ name, value }));
  const qaData = m.qualityAssessments.map(q => ({
    name: q.category.replace(/_/g, ' '),
    quality: q.quality,
    fill: q.quality === 'GREEN' ? '#10b981' : q.quality === 'AMBER' ? '#f59e0b' : '#ef4444',
  }));

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <StatCard label="Mode" value={m.mode.toUpperCase()} icon={<Gauge className="h-5 w-5" />} />
        <StatCard label="Scenarios" value={m.totalScenarios} icon={<Server className="h-5 w-5" />} />
        <StatCard label="Peak TPS" value={m.peakTps || '—'} icon={<Zap className="h-5 w-5" />} />
        <StatCard label="Max Concurrent" value={m.concurrentUsers || '—'} icon={<Clock className="h-5 w-5" />} />
      </div>
      <div className="grid md:grid-cols-2 gap-6">
        {scenarioData.length > 0 && (
          <ChartCard title="Scenarios by Type">
            <ResponsiveContainer width="100%" height={220}>
              <PieChart>
                <Pie data={scenarioData} cx="50%" cy="50%" innerRadius={45} outerRadius={80} paddingAngle={2} dataKey="value" label={({ name, value }) => `${name}: ${value}`}>
                  {scenarioData.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
                </Pie>
                <Tooltip />
              </PieChart>
            </ResponsiveContainer>
          </ChartCard>
        )}
        {qaData.length > 0 && (
          <ChartCard title="Quality Assessment">
            <div className="space-y-2 py-2">
              {qaData.map((q, i) => (
                <div key={i} className="flex items-center justify-between">
                  <span className="text-sm">{q.name}</span>
                  <Badge style={{ backgroundColor: q.fill + '20', color: q.fill }} className="text-xs font-medium">{q.quality}</Badge>
                </div>
              ))}
            </div>
          </ChartCard>
        )}
      </div>
    </div>
  );
}

// ── Game-Xi ───────────────────────────────────────────────────────

export function GameXiAnalytics({ projectId }: Props) {
  const [m, setM] = useState<GameXiMetrics | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    const pd = getProjectPipelineData(projectId);
    setM(parseGameXiOutput(pd?.outputs?.["game-xi"]?.data));
    setLoading(false);
  }, [projectId]);

  if (loading) return <Loading />;
  if (!m) return <Empty icon={<Zap className="h-10 w-10" />} agent="Game-Xi" />;

  const sevData = Object.entries(m.bySeverity).filter(([, v]) => v > 0).map(([name, value]) => ({ name, value, fill: SEV_COLORS[name] || '#6b7280' }));
  const catData = Object.entries(m.byCategory).map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <StatCard label="Edge Cases" value={m.totalScenarios} icon={<Zap className="h-5 w-5" />} />
        <StatCard label="Risk Level" value={m.overallRisk.toUpperCase()} icon={<Gauge className="h-5 w-5" />} />
        <StatCard label="Pass Rate" value={`${Math.round(m.testExecution.passRate)}%`} icon={<Clock className="h-5 w-5" />} />
        <StatCard label="Compliance" value={`${m.complianceSummary.rulesPassed}/${m.complianceSummary.totalRules}`} description={m.complianceSummary.p0Violations > 0 ? `${m.complianceSummary.p0Violations} P0 violations` : 'No P0 violations'} icon={<Server className="h-5 w-5" />} />
      </div>
      <div className="grid md:grid-cols-2 gap-6">
        {sevData.length > 0 && (
          <ChartCard title="By Severity">
            <ResponsiveContainer width="100%" height={220}>
              <PieChart>
                <Pie data={sevData} cx="50%" cy="50%" innerRadius={45} outerRadius={80} paddingAngle={3} dataKey="value" label={({ name, value }) => `${name}: ${value}`}>
                  {sevData.map((e, i) => <Cell key={i} fill={e.fill} />)}
                </Pie>
                <Tooltip />
              </PieChart>
            </ResponsiveContainer>
          </ChartCard>
        )}
        {catData.length > 0 && (
          <ChartCard title="By Category">
            <ResponsiveContainer width="100%" height={220}>
              <BarChart data={catData} layout="vertical">
                <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                <XAxis type="number" tick={{ fontSize: 11 }} allowDecimals={false} />
                <YAxis type="category" dataKey="name" tick={{ fontSize: 10 }} width={100} />
                <Tooltip />
                <Bar dataKey="value" fill="#ec4899" radius={[0, 4, 4, 0]} name="Scenarios" />
              </BarChart>
            </ResponsiveContainer>
          </ChartCard>
        )}
      </div>
    </div>
  );
}

// ── Defect Intelligence ───────────────────────────────────────────

export function DefectAnalytics({ projectId }: Props) {
  const [m, setM] = useState<DefectMetrics | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    const pd = getProjectPipelineData(projectId);
    setM(parseDefectOutput(pd?.outputs?.["defect-intelligence"]?.data));
    setLoading(false);
  }, [projectId]);

  if (loading) return <Loading />;
  if (!m) return <Empty icon={<Server className="h-10 w-10" />} agent="Defect Intelligence" />;

  const execData = [
    { name: 'Passed', value: m.passed, fill: '#10b981' },
    { name: 'Failed', value: m.failed, fill: '#ef4444' },
    { name: 'Blocked', value: m.blocked, fill: '#6b7280' },
  ].filter(d => d.value > 0);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <StatCard label="Total Cases" value={m.totalCases} icon={<Server className="h-5 w-5" />} />
        <StatCard label="Pass Rate" value={`${Math.round(m.passRate)}%`} icon={<Clock className="h-5 w-5" />} />
        <StatCard label="Failed" value={m.failed} icon={<Zap className="h-5 w-5" />} />
        <StatCard label="Root Causes" value={m.rootCauses.length} icon={<Gauge className="h-5 w-5" />} />
      </div>
      <div className="grid md:grid-cols-2 gap-6">
        {execData.length > 0 && (
          <ChartCard title="Execution Summary">
            <ResponsiveContainer width="100%" height={220}>
              <PieChart>
                <Pie data={execData} cx="50%" cy="50%" innerRadius={50} outerRadius={85} paddingAngle={3} dataKey="value" label={({ name, value }) => `${name}: ${value}`}>
                  {execData.map((e, i) => <Cell key={i} fill={e.fill} />)}
                </Pie>
                <Tooltip />
              </PieChart>
            </ResponsiveContainer>
          </ChartCard>
        )}
        {m.topFailureCategories.length > 0 && (
          <ChartCard title="Top Failure Categories">
            <ResponsiveContainer width="100%" height={220}>
              <BarChart data={m.topFailureCategories.slice(0, 8)} layout="vertical">
                <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                <XAxis type="number" tick={{ fontSize: 11 }} allowDecimals={false} />
                <YAxis type="category" dataKey="category" tick={{ fontSize: 10 }} width={120} />
                <Tooltip />
                <Bar dataKey="count" fill="#ef4444" radius={[0, 4, 4, 0]} name="Failures" />
              </BarChart>
            </ResponsiveContainer>
          </ChartCard>
        )}
      </div>
      {m.rootCauses.length > 0 && (
        <ChartCard title="Root Cause Analysis">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-muted-foreground">
                  <th className="pb-2 font-medium">Root Cause</th>
                  <th className="pb-2 font-medium">Count</th>
                  <th className="pb-2 font-medium">Impact</th>
                </tr>
              </thead>
              <tbody>
                {m.rootCauses.slice(0, 10).map((rc, i) => (
                  <tr key={i} className="border-b last:border-0">
                    <td className="py-1.5">{rc.rootCause}</td>
                    <td className="py-1.5">{rc.count}</td>
                    <td className="py-1.5">
                      <Badge className={
                        rc.impactLevel === 'critical' || rc.impactLevel === 'high'
                          ? 'bg-red-500/10 text-red-500 text-xs'
                          : 'bg-amber-500/10 text-amber-700 text-xs'
                      }>{rc.impactLevel}</Badge>
                    </td>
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

// ── Auto-PlayPilot ────────────────────────────────────────────────

export function PlayPilotAnalytics({ projectId }: Props) {
  const [m, setM] = useState<PlayPilotMetrics | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    const pd = getProjectPipelineData(projectId);
    setM(parsePlayPilotOutput(pd?.outputs?.["auto-playpilot"]?.data));
    setLoading(false);
  }, [projectId]);

  if (loading) return <Loading />;
  if (!m) return <Empty icon={<Server className="h-10 w-10" />} agent="Auto-PlayPilot" />;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <StatCard label="Files Created" value={m.filesCreated} icon={<Server className="h-5 w-5" />} />
        <StatCard label="Framework" value={m.framework} icon={<Zap className="h-5 w-5" />} />
        <StatCard label="Language" value={m.language} icon={<Clock className="h-5 w-5" />} />
        <StatCard label="Validation" value={m.validationMaxScore > 0 ? `${Math.round((m.validationScore / m.validationMaxScore) * 100)}%` : '—'} icon={<Gauge className="h-5 w-5" />} />
      </div>
      {m.validationChecks.length > 0 && (
        <ChartCard title="Validation Checks">
          <div className="space-y-2 py-2">
            {m.validationChecks.map((c, i) => (
              <div key={i} className="flex items-center justify-between">
                <span className="text-sm">{c.name}</span>
                <div className="flex items-center gap-2">
                  <div className="w-24 h-2 bg-muted rounded-full overflow-hidden">
                    <div className={`h-full rounded-full ${c.passed ? 'bg-green-500' : 'bg-red-500'}`} style={{ width: `${c.maxScore > 0 ? (c.score / c.maxScore) * 100 : 0}%` }} />
                  </div>
                  <span className="text-xs text-muted-foreground w-12 text-right">{c.score}/{c.maxScore}</span>
                </div>
              </div>
            ))}
          </div>
        </ChartCard>
      )}
    </div>
  );
}

// ── Shared ────────────────────────────────────────────────────────

function Loading() {
  return <div className="flex justify-center py-20"><Loader2 className="h-6 w-6 animate-spin text-violet-500" /></div>;
}

function Empty({ icon, agent }: { icon: React.ReactNode; agent: string }) {
  return (
    <div className="text-center py-16 text-muted-foreground">
      <div className="mx-auto mb-3 opacity-50 w-fit">{icon}</div>
      <p>No {agent} data found for this project.</p>
      <p className="text-sm mt-1">Run {agent} to see analytics.</p>
    </div>
  );
}
