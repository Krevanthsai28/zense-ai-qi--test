'use client';

import { useState, useEffect } from 'react';
import {
  BarChart, Bar,
  XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid,
} from 'recharts';
import { TestTube, CheckCircle, TrendingUp, Layers, Loader2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { StatCard } from './StatCard';
import { ChartCard } from './ChartCard';
import { parseCaseGeniOutput, type CaseGeniMetrics } from '@/modules/project/services/agent-analytics.service';
import { getProjectPipelineData } from '@/modules/project/services/pipeline-data.service';

const COLORS = ['#8b5cf6', '#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#ec4899', '#06b6d4'];

interface Props { projectId: string; }

export function CaseGeniAnalytics({ projectId }: Props) {
  const [m, setM] = useState<CaseGeniMetrics | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    const pd = getProjectPipelineData(projectId);
    setM(parseCaseGeniOutput(pd?.outputs?.["casegeni"]?.data));
    setLoading(false);
  }, [projectId]);

  if (loading) return <div className="flex justify-center py-20"><Loader2 className="h-6 w-6 animate-spin text-violet-500" /></div>;
  if (!m) return <Empty />;

  const priorityData = Object.entries(m.byPriority).map(([name, value]) => ({ name, value }));
  const typeData = Object.entries(m.byType).map(([name, value]) => ({ name: name.replace(/_/g, ' '), value }));
  const layerData = Object.entries(m.byLayer).map(([name, value]) => ({ name, value }));

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <StatCard label="Test Cases" value={m.totalTestCases} icon={<TestTube className="h-5 w-5" />} />
        <StatCard label="Automation Ready" value={m.automationReady} description={`${m.totalTestCases > 0 ? Math.round((m.automationReady / m.totalTestCases) * 100) : 0}% of total`} icon={<CheckCircle className="h-5 w-5" />} />
        <StatCard label="Traceability" value={`${Math.round(m.traceabilityCoverage)}%`} icon={<Layers className="h-5 w-5" />} />
        <StatCard label="Quality Score" value={`${Math.round(m.overallQualityScore * 10)}%`} icon={<TrendingUp className="h-5 w-5" />} />
      </div>

      {m.optimizationReduction > 0 && (
        <ChartCard title="Test Optimization">
          <div className="flex items-center gap-8 py-3">
            <div>
              <p className="text-xs text-muted-foreground">Reduction</p>
              <p className="text-2xl font-bold text-green-600">{Math.round(m.optimizationReduction)}%</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Release Readiness</p>
              <Badge className={m.releaseReadiness === 'Excellent' || m.releaseReadiness === 'Good' ? 'bg-green-600/10 text-green-700' : 'bg-amber-500/10 text-amber-700'}>{m.releaseReadiness}</Badge>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Review Quality</p>
              <div className="flex gap-2 mt-1">
                <Badge className="bg-green-600/10 text-green-700 text-xs">E: {m.reviewQuality.excellent}</Badge>
                <Badge className="bg-blue-500/10 text-blue-700 text-xs">G: {m.reviewQuality.good}</Badge>
                <Badge className="bg-amber-500/10 text-amber-700 text-xs">A: {m.reviewQuality.acceptable}</Badge>
                <Badge className="bg-red-500/10 text-red-500 text-xs">P: {m.reviewQuality.poor}</Badge>
              </div>
            </div>
          </div>
        </ChartCard>
      )}

      {/* Distribution breakdown — compact horizontal bars */}
      <div className="grid md:grid-cols-2 gap-6">
        {/* Priority + Scenario Type as side-by-side mini bar lists */}
        {(priorityData.length > 0 || typeData.length > 0) && (
          <div className="rounded-xl border bg-card shadow-sm overflow-hidden">
            <div className="grid grid-cols-2 divide-x">
              {/* Priority */}
              <div className="p-4 space-y-2.5">
                <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Priority</p>
                {priorityData.map((d, i) => {
                  const max = Math.max(...priorityData.map(x => x.value), 1);
                  return (
                    <div key={d.name} className="space-y-0.5">
                      <div className="flex justify-between text-xs">
                        <span className="text-muted-foreground">{d.name}</span>
                        <span className="font-semibold tabular-nums">{d.value}</span>
                      </div>
                      <div className="h-1.5 rounded-full bg-muted/30 overflow-hidden">
                        <div className="h-full rounded-full transition-all duration-700" style={{ width: `${(d.value / max) * 100}%`, background: COLORS[i % COLORS.length] }} />
                      </div>
                    </div>
                  );
                })}
              </div>
              {/* Scenario Type */}
              <div className="p-4 space-y-2.5">
                <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Scenario Type</p>
                {typeData.map((d, i) => {
                  const max = Math.max(...typeData.map(x => x.value), 1);
                  return (
                    <div key={d.name} className="space-y-0.5">
                      <div className="flex justify-between text-xs">
                        <span className="text-muted-foreground">{d.name}</span>
                        <span className="font-semibold tabular-nums">{d.value}</span>
                      </div>
                      <div className="h-1.5 rounded-full bg-muted/30 overflow-hidden">
                        <div className="h-full rounded-full transition-all duration-700" style={{ width: `${(d.value / max) * 100}%`, background: COLORS[(i + 2) % COLORS.length] }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* Test Layer bar chart */}
        {layerData.length > 0 && (
          <ChartCard title="By Test Layer">
            <ResponsiveContainer width="100%" height={Math.max(140, layerData.length * 34)}>
              <BarChart data={layerData} layout="vertical">
                <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                <XAxis type="number" tick={{ fontSize: 11 }} allowDecimals={false} />
                <YAxis type="category" dataKey="name" width={80} tick={{ fontSize: 11 }} />
                <Tooltip />
                <Bar dataKey="value" fill="#3b82f6" radius={[0, 4, 4, 0]} name="Tests" />
              </BarChart>
            </ResponsiveContainer>
          </ChartCard>
        )}
      </div>
    </div>
  );
}

function Empty() {
  return (
    <div className="text-center py-16 text-muted-foreground">
      <TestTube className="h-10 w-10 mx-auto mb-3 opacity-50" />
      <p>No CaseGeni data found for this project.</p>
      <p className="text-sm mt-1">Run CaseGeni to see test generation analytics.</p>
    </div>
  );
}
