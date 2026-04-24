'use client';

import { useState, useEffect } from 'react';
import {
  BarChart, Bar, PieChart, Pie, Cell,
  XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid,
} from 'recharts';
import { Shield, AlertTriangle, Bug, Eye, Loader2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { StatCard } from './StatCard';
import { ChartCard } from './ChartCard';
import { parseSecureXiOutput, type SecureXiMetrics } from '@/modules/project/services/agent-analytics.service';
import { getProjectPipelineData } from '@/modules/project/services/pipeline-data.service';

const SEV_COLORS: Record<string, string> = { critical: '#dc2626', high: '#f97316', medium: '#f59e0b', low: '#3b82f6', info: '#6b7280' };

interface Props { projectId: string; }

export function SecurityAnalytics({ projectId }: Props) {
  const [m, setM] = useState<SecureXiMetrics | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    const pd = getProjectPipelineData(projectId);
    setM(parseSecureXiOutput(pd?.outputs?.["secure-xi"]?.data));
    setLoading(false);
  }, [projectId]);

  if (loading) return <div className="flex justify-center py-20"><Loader2 className="h-6 w-6 animate-spin text-violet-500" /></div>;
  if (!m) return <Empty />;

  const sevData = Object.entries(m.bySeverity).filter(([, v]) => v > 0).map(([name, value]) => ({ name, value, fill: SEV_COLORS[name] || '#6b7280' }));
  const catData = Object.entries(m.byCategory).map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value).slice(0, 10);

  const riskColor = m.riskLevel === 'critical' || m.riskLevel === 'high' ? 'text-red-500' : m.riskLevel === 'medium' ? 'text-amber-600' : 'text-green-600';

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <StatCard label="Vulnerabilities" value={m.totalVulnerabilities} icon={<Bug className="h-5 w-5" />} />
        <StatCard label="Risk Score" value={m.overallRiskScore} icon={<AlertTriangle className="h-5 w-5" />} />
        <StatCard label="Risk Level" value={m.riskLevel.toUpperCase()} className={riskColor} icon={<Shield className="h-5 w-5" />} />
        <StatCard label="Needs Review" value={m.needsHumanReview} icon={<Eye className="h-5 w-5" />} />
      </div>

      <div className="grid md:grid-cols-2 gap-6">
        {sevData.length > 0 && (
          <ChartCard title="Vulnerabilities by Severity">
            <ResponsiveContainer width="100%" height={260}>
              <PieChart>
                <Pie data={sevData} cx="50%" cy="50%" innerRadius={55} outerRadius={95} paddingAngle={3} dataKey="value" label={({ name, value }) => `${name}: ${value}`}>
                  {sevData.map((entry, i) => <Cell key={i} fill={entry.fill} />)}
                </Pie>
                <Tooltip />
              </PieChart>
            </ResponsiveContainer>
          </ChartCard>
        )}

        {catData.length > 0 && (
          <ChartCard title="By Category" description="Top vulnerability categories">
            <ResponsiveContainer width="100%" height={260}>
              <BarChart data={catData} layout="vertical">
                <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                <XAxis type="number" tick={{ fontSize: 11 }} allowDecimals={false} />
                <YAxis type="category" dataKey="name" tick={{ fontSize: 10 }} width={140} />
                <Tooltip />
                <Bar dataKey="value" fill="#ef4444" radius={[0, 4, 4, 0]} name="Findings" />
              </BarChart>
            </ResponsiveContainer>
          </ChartCard>
        )}
      </div>

      {m.cwes.length > 0 && (
        <ChartCard title="CWE References">
          <div className="flex flex-wrap gap-2 py-2">
            {m.cwes.map(c => <Badge key={c} variant="secondary" className="text-xs">{c}</Badge>)}
          </div>
        </ChartCard>
      )}
    </div>
  );
}

function Empty() {
  return (
    <div className="text-center py-16 text-muted-foreground">
      <Shield className="h-10 w-10 mx-auto mb-3 opacity-50" />
      <p>No Secure-Xi data found for this project.</p>
      <p className="text-sm mt-1">Run Secure-Xi to see security posture analytics.</p>
    </div>
  );
}
