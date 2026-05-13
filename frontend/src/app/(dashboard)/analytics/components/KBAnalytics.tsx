'use client';

import { useState, useEffect } from 'react';
import {
  AreaChart, Area, BarChart, Bar, PieChart, Pie, Cell,
  XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, Legend,
} from 'recharts';
import { Database, FileText, Bot, ThumbsUp, ThumbsDown, Loader2 } from 'lucide-react';
import { StatCard } from './StatCard';
import { ChartCard } from './ChartCard';
import {
  fetchKBStats, fetchKBGrowth, fetchFeedbackStats,
  type KBStatsData, type KBGrowthPoint,
} from '@/modules/project/services/analytics.service';

const COLORS = [
  '#8b5cf6', '#3b82f6', '#10b981', '#f59e0b', '#ef4444',
  '#ec4899', '#06b6d4', '#84cc16', '#f97316', '#6366f1',
];

interface KBAnalyticsProps {
  projectId: string;
}

export function KBAnalytics({ projectId }: KBAnalyticsProps) {
  const [stats, setStats] = useState<KBStatsData | null>(null);
  const [growth, setGrowth] = useState<KBGrowthPoint[]>([]);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [feedback, setFeedback] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function load() {
      setLoading(true);
      const [s, g, f] = await Promise.all([
        fetchKBStats(projectId),
        fetchKBGrowth(projectId),
        fetchFeedbackStats(projectId),
      ]);
      setStats(s);
      setGrowth(g);
      setFeedback(f);
      setLoading(false);
    }
    if (projectId) load();
  }, [projectId]);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="h-6 w-6 animate-spin text-violet-500" />
        <span className="ml-2 text-muted-foreground">Loading KB analytics...</span>
      </div>
    );
  }

  if (!stats) {
    return (
      <div className="text-center py-16 text-muted-foreground">
        <Database className="h-10 w-10 mx-auto mb-3 opacity-50" />
        <p>No knowledge base data found for this project.</p>
        <p className="text-sm mt-1">Save some items from an agent to see analytics.</p>
      </div>
    );
  }

  const typeData = Object.entries(stats.itemsByType).map(([name, value]) => ({
    name: name.replace(/_/g, ' '),
    value,
  }));

  const sourceData = Object.entries(stats.itemsBySource).map(([name, value]) => ({
    name,
    value,
  }));

  const totalUp = feedback?.items?.reduce((s: number, i: { thumbs_up: number }) => s + (i.thumbs_up ?? 0), 0) ?? 0;
  const totalDown = feedback?.items?.reduce((s: number, i: { thumbs_down: number }) => s + (i.thumbs_down ?? 0), 0) ?? 0;

  return (
    <div className="space-y-6">
      {/* Stat cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <StatCard
          label="Total Items"
          value={stats.totalItems}
          icon={<Database className="h-5 w-5" />}
        />
        <StatCard
          label="Content Types"
          value={Object.keys(stats.itemsByType).length}
          icon={<FileText className="h-5 w-5" />}
        />
        <StatCard
          label="Agent Sources"
          value={Object.keys(stats.itemsBySource).length}
          icon={<Bot className="h-5 w-5" />}
        />
        <StatCard
          label="Connectors"
          value={stats.connectorsCount}
          icon={<Database className="h-5 w-5" />}
        />
      </div>

      {/* Growth chart */}
      {growth.length > 0 && (
        <ChartCard title="KB Growth Over Time" description="Cumulative items added per day">
          <ResponsiveContainer width="100%" height={280}>
            <AreaChart data={growth}>
              <defs>
                <linearGradient id="growthGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#8b5cf6" stopOpacity={0.3} />
                  <stop offset="95%" stopColor="#8b5cf6" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
              <XAxis dataKey="date" tick={{ fontSize: 11 }} tickFormatter={(v) => v.slice(5)} />
              <YAxis tick={{ fontSize: 11 }} />
              <Tooltip />
              <Area
                type="monotone"
                dataKey="cumulative"
                stroke="#8b5cf6"
                fillOpacity={1}
                fill="url(#growthGrad)"
                name="Total Items"
              />
              <Area
                type="monotone"
                dataKey="count"
                stroke="#3b82f6"
                fill="none"
                strokeDasharray="4 4"
                name="New Items"
              />
            </AreaChart>
          </ResponsiveContainer>
        </ChartCard>
      )}

      <div className="grid md:grid-cols-2 gap-6">
        {/* Items by type donut */}
        {typeData.length > 0 && (
          <ChartCard title="Items by Content Type">
            <ResponsiveContainer width="100%" height={280}>
              <PieChart>
                <Pie
                  data={typeData}
                  cx="50%"
                  cy="50%"
                  innerRadius={60}
                  outerRadius={100}
                  paddingAngle={2}
                  dataKey="value"
                  label={({ name, percent }) => `${name} (${((percent ?? 0) * 100).toFixed(0)}%)`}
                >
                  {typeData.map((_, i) => (
                    <Cell key={i} fill={COLORS[i % COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip />
              </PieChart>
            </ResponsiveContainer>
          </ChartCard>
        )}

        {/* Items by agent source */}
        {sourceData.length > 0 && (
          <ChartCard title="Items by Agent Source">
            <ResponsiveContainer width="100%" height={280}>
              <BarChart data={sourceData} layout="vertical">
                <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                <XAxis type="number" tick={{ fontSize: 11 }} />
                <YAxis type="category" dataKey="name" tick={{ fontSize: 11 }} width={100} />
                <Tooltip />
                <Bar dataKey="value" fill="#8b5cf6" radius={[0, 4, 4, 0]} name="Items" />
              </BarChart>
            </ResponsiveContainer>
          </ChartCard>
        )}
      </div>

      {/* Feedback summary */}
      {(totalUp > 0 || totalDown > 0) && (
        <ChartCard title="RAG Feedback Summary" description="User feedback on retrieved knowledge items">
          <div className="flex items-center gap-8 py-4">
            <div className="flex items-center gap-3">
              <div className="rounded-full bg-green-500/10 p-3">
                <ThumbsUp className="h-6 w-6 text-green-600" />
              </div>
              <div>
                <p className="text-2xl font-bold">{totalUp}</p>
                <p className="text-xs text-muted-foreground">Helpful</p>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <div className="rounded-full bg-red-500/10 p-3">
                <ThumbsDown className="h-6 w-6 text-red-500" />
              </div>
              <div>
                <p className="text-2xl font-bold">{totalDown}</p>
                <p className="text-xs text-muted-foreground">Not relevant</p>
              </div>
            </div>
            <div className="ml-auto text-right">
              <p className="text-2xl font-bold">{feedback?.items?.length ?? 0}</p>
              <p className="text-xs text-muted-foreground">Items with feedback</p>
            </div>
          </div>
        </ChartCard>
      )}
    </div>
  );
}
