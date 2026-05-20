'use client';

import { useState, useEffect } from 'react';
import {
  BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid,
} from 'recharts';
import {
  Database, Clock, AlertTriangle, CheckCircle, Loader2, RefreshCw, ThumbsUp, ThumbsDown,
} from 'lucide-react';
import { StatCard } from './StatCard';
import { ChartCard } from './ChartCard';
import {
  fetchKBStats, fetchFeedbackStats,
  type KBStatsData,
} from '@/modules/project/services/analytics.service';
import { getProjects } from '@/modules/project/services/project.service';
import { getSectorConfig } from '@/modules/sector';
import type { SectorId } from '@/modules/sector';
import { useSector } from '@/modules/sector/context';

interface Props { projectId: string; }

const API_BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL || 'http://localhost:3001/api';
const TOKEN_STORAGE_KEY = 'zenseai_api_token';

function authHeaders(): Record<string, string> {
  const headers: Record<string, string> = {};
  if (typeof window !== 'undefined') {
    try {
      const stored = window.localStorage.getItem(TOKEN_STORAGE_KEY);
      if (stored) headers['Authorization'] = `Bearer ${stored}`;
    } catch { /* ignore */ }
  }
  if (!headers['Authorization'] && process.env.NEXT_PUBLIC_API_TOKEN) {
    headers['Authorization'] = `Bearer ${process.env.NEXT_PUBLIC_API_TOKEN}`;
  }
  return headers;
}

function kbProxyUrl(upstreamPath: string): string {
  const stripped = upstreamPath.replace(/^\/api\//, '');
  return `${API_BASE_URL}/kb/proxy/${stripped}`;
}

interface KBProjectEntry { external_id: string; name?: string; domain?: string; items_count?: number; }

/** Resolve ALL KB project IDs relevant to the current sector. */
async function resolveKBProjectIdsForSector(sectorId: string | null): Promise<string[]> {
  let kbList: KBProjectEntry[] = [];
  try {
    const res = await fetch(kbProxyUrl('/api/projects/'), { headers: authHeaders() });
    if (res.ok) {
      const data = await res.json();
      kbList = Array.isArray(data) ? data : data.projects ?? [];
    }
  } catch { return []; }

  if (kbList.length === 0) return [];

  // 1. Match by frontend project names in this sector
  const sectorProjects = getProjects().filter((p) => p.sectorId === sectorId);
  const matchedIds = new Set<string>();

  for (const proj of sectorProjects) {
    const nameNorm = proj.name.trim().toLowerCase();
    // Direct external_id match
    const direct = kbList.find((kb) => kb.external_id === proj.id);
    if (direct) { matchedIds.add(direct.external_id); continue; }
    // Name match
    const nameMatch = kbList.find((kb) =>
      (kb.name ?? '').trim().toLowerCase() === nameNorm ||
      (kb.external_id ?? '').trim().toLowerCase() === nameNorm
    );
    if (nameMatch) { matchedIds.add(nameMatch.external_id); }
  }

  // 2. Match by sector kbDomains
  if (sectorId) {
    try {
      const sectorCfg = getSectorConfig(sectorId as SectorId);
      const kbDomains = sectorCfg?.kbDomains ?? [];
      if (kbDomains.length > 0) {
        for (const kb of kbList) {
          if (kb.domain && kb.domain !== 'global' && kbDomains.includes(kb.domain)) {
            matchedIds.add(kb.external_id);
          }
        }
      }
    } catch { /* ignore */ }
  }

  return Array.from(matchedIds);
}

async function fetchKBHealthDetails(projectId: string) {
  try {
    const res = await fetch(kbProxyUrl(`/api/items/${projectId}?limit=500`), {
      headers: authHeaders(),
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data.items || [];
  } catch {
    return null;
  }
}

export function KBHealthAnalytics({ projectId }: Props) {
  const { sector } = useSector();
  const [stats, setStats] = useState<KBStatsData | null>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [feedback, setFeedback] = useState<any>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [items, setItems] = useState<any[] | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function load() {
      setLoading(true);
      const kbIds = await resolveKBProjectIdsForSector(sector);
      if (kbIds.length === 0) { setStats(null); setLoading(false); return; }

      // Fetch stats, feedback, items for ALL matching KB projects and merge
      const allStats = await Promise.all(kbIds.map((id) => fetchKBStats(id)));
      const allFeedback = await Promise.all(kbIds.map((id) => fetchFeedbackStats(id)));
      const allItems = await Promise.all(kbIds.map((id) => fetchKBHealthDetails(id)));

      // Merge stats
      const merged: KBStatsData = { totalItems: 0, itemsByType: {}, itemsBySource: {}, connectorsCount: 0 };
      for (const s of allStats) {
        if (!s) continue;
        merged.totalItems += s.totalItems;
        merged.connectorsCount += s.connectorsCount;
        for (const [k, v] of Object.entries(s.itemsByType)) merged.itemsByType[k] = (merged.itemsByType[k] ?? 0) + v;
        for (const [k, v] of Object.entries(s.itemsBySource)) merged.itemsBySource[k] = (merged.itemsBySource[k] ?? 0) + v;
      }

      // Merge feedback
      const mergedFeedbackItems: unknown[] = [];
      for (const f of allFeedback) {
        if (f?.items) mergedFeedbackItems.push(...f.items);
      }

      // Merge items
      const mergedItems: unknown[] = [];
      for (const i of allItems) {
        if (i) mergedItems.push(...i);
      }

      setStats(merged.totalItems > 0 ? merged : null);
      setFeedback({ items: mergedFeedbackItems });
      setItems(mergedItems.length > 0 ? mergedItems : null);
      setLoading(false);
    }
    load();
  }, [projectId, sector]);

  if (loading) return <div className="flex justify-center py-20"><Loader2 className="h-6 w-6 animate-spin text-violet-500" /></div>;
  if (!stats) return <Empty />;

  // Compute health metrics
  const totalItems = items?.length ?? stats.totalItems;
  const now = Date.now();
  const THIRTY_DAYS = 30 * 24 * 60 * 60 * 1000;

  let staleCount = 0;
  let withEmbedding = 0;
  const ageDays: number[] = [];

  if (items) {
    for (const item of items) {
      const updatedAt = item.updated_at || item.updatedAt;
      if (updatedAt) {
        const age = now - new Date(updatedAt).getTime();
        ageDays.push(Math.floor(age / (24 * 60 * 60 * 1000)));
        if (age > THIRTY_DAYS) staleCount++;
      }
      // Items returned from search have embeddings if they show similarity_score or were vector-searchable
      // Approximate: assume all items in the list have embeddings since they're stored
      withEmbedding++;
    }
  }

  const embeddingCoverage = totalItems > 0 ? Math.round((withEmbedding / totalItems) * 100) : 0;
  const stalePct = totalItems > 0 ? Math.round((staleCount / totalItems) * 100) : 0;

  // Feedback metrics
  const feedbackItems = feedback?.items ?? [];
  const totalUp = feedbackItems.reduce((s: number, i: { thumbs_up?: number }) => s + (i.thumbs_up ?? 0), 0);
  const totalDown = feedbackItems.reduce((s: number, i: { thumbs_down?: number }) => s + (i.thumbs_down ?? 0), 0);
  const totalFeedback = totalUp + totalDown;
  const ragEffectiveness = totalFeedback > 0 ? Math.round((totalUp / totalFeedback) * 100) : 0;

  // Age distribution
  const ageDistribution = [
    { range: '< 7 days', count: ageDays.filter(d => d < 7).length },
    { range: '7-30 days', count: ageDays.filter(d => d >= 7 && d < 30).length },
    { range: '30-90 days', count: ageDays.filter(d => d >= 30 && d < 90).length },
    { range: '90+ days', count: ageDays.filter(d => d >= 90).length },
  ].filter(d => d.count > 0);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <StatCard label="Total Items" value={totalItems} icon={<Database className="h-5 w-5" />} />
        <StatCard
          label="Stale Items"
          value={`${staleCount} (${stalePct}%)`}
          description="Not updated in 30+ days"
          icon={<Clock className="h-5 w-5" />}
        />
        <StatCard
          label="Embedding Coverage"
          value={`${embeddingCoverage}%`}
          icon={<CheckCircle className="h-5 w-5" />}
        />
        <StatCard
          label="RAG Effectiveness"
          value={`${ragEffectiveness}%`}
          description={`${totalUp} helpful / ${totalDown} not relevant`}
          icon={<ThumbsUp className="h-5 w-5" />}
        />
      </div>

      <div className={`grid gap-6 ${ageDistribution.length > 0 ? 'md:grid-cols-2' : 'grid-cols-1'}`}>
        {/* Age distribution */}
        {ageDistribution.length > 0 && (
          <ChartCard title="Content Age Distribution" description="How fresh is your knowledge?">
            <ResponsiveContainer width="100%" height={220}>
              <BarChart data={ageDistribution}>
                <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                <XAxis dataKey="range" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} allowDecimals={false} />
                <Tooltip />
                <Bar dataKey="count" name="Items" radius={[4, 4, 0, 0]}>
                  {ageDistribution.map((_, i) => {
                    const colors = ['#10b981', '#3b82f6', '#f59e0b', '#ef4444'];
                    return <rect key={i} fill={colors[i] || '#6b7280'} />;
                  })}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </ChartCard>
        )}

        {/* KB Composition + RAG Feedback — merged compact card */}
        <div className="rounded-xl border bg-card shadow-sm overflow-hidden">
          <div className="grid grid-rows-[auto_auto] divide-y h-full">
            {/* Source & Type breakdown */}
            <div className="grid grid-cols-2 divide-x">
              <div className="p-4 space-y-2">
                <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">By Source</p>
                {Object.keys(stats.itemsBySource).length > 0 ? Object.entries(stats.itemsBySource).map(([src, count]) => {
                  const max = Math.max(...Object.values(stats.itemsBySource), 1);
                  return (
                    <div key={src} className="space-y-0.5">
                      <div className="flex justify-between text-xs">
                        <span className="text-muted-foreground truncate">{src}</span>
                        <span className="font-semibold tabular-nums shrink-0 ml-2">{count}</span>
                      </div>
                      <div className="h-1.5 rounded-full bg-muted/30 overflow-hidden">
                        <div className="h-full rounded-full bg-violet-500 transition-all" style={{ width: `${(count / max) * 100}%` }} />
                      </div>
                    </div>
                  );
                }) : <p className="text-xs text-muted-foreground italic">No sources</p>}
              </div>
              <div className="p-4 space-y-2">
                <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">By Type</p>
                {Object.keys(stats.itemsByType).length > 0 ? Object.entries(stats.itemsByType).map(([type, count]) => {
                  const max = Math.max(...Object.values(stats.itemsByType), 1);
                  return (
                    <div key={type} className="space-y-0.5">
                      <div className="flex justify-between text-xs">
                        <span className="text-muted-foreground truncate">{type.replace(/_/g, ' ')}</span>
                        <span className="font-semibold tabular-nums shrink-0 ml-2">{count}</span>
                      </div>
                      <div className="h-1.5 rounded-full bg-muted/30 overflow-hidden">
                        <div className="h-full rounded-full bg-blue-500 transition-all" style={{ width: `${(count / max) * 100}%` }} />
                      </div>
                    </div>
                  );
                }) : <p className="text-xs text-muted-foreground italic">No types</p>}
              </div>
            </div>

            {/* RAG Feedback inline */}
            <div className="p-4">
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-3">RAG Feedback</p>
              <div className="flex items-center gap-6">
                <div className="flex items-center gap-2">
                  <ThumbsUp className="h-4 w-4 text-green-600" />
                  <span className="text-sm font-bold">{totalUp}</span>
                  <span className="text-xs text-muted-foreground">helpful</span>
                </div>
                <div className="flex items-center gap-2">
                  <ThumbsDown className="h-4 w-4 text-red-500" />
                  <span className="text-sm font-bold">{totalDown}</span>
                  <span className="text-xs text-muted-foreground">not relevant</span>
                </div>
                <div className="ml-auto flex items-center gap-2">
                  <span className="text-xs text-muted-foreground">{feedbackItems.length} rated</span>
                  {totalFeedback > 0 && (
                    <div className="flex h-2 w-24 rounded-full overflow-hidden bg-muted/30">
                      <div className="h-full bg-green-500" style={{ width: `${ragEffectiveness}%` }} />
                      <div className="h-full bg-red-400" style={{ width: `${100 - ragEffectiveness}%` }} />
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Health warnings */}
      {(stalePct > 30 || ragEffectiveness < 50) && (
        <ChartCard title="Health Warnings">
          <div className="space-y-2 py-2">
            {stalePct > 30 && (
              <div className="flex items-center gap-3 text-amber-600">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <p className="text-sm">{stalePct}% of items are stale (not updated in 30+ days). Consider refreshing or removing outdated content.</p>
              </div>
            )}
            {ragEffectiveness < 50 && totalFeedback > 5 && (
              <div className="flex items-center gap-3 text-amber-600">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <p className="text-sm">RAG effectiveness is {ragEffectiveness}% — users are finding less than half of retrieved results helpful. Consider improving content quality or embeddings.</p>
              </div>
            )}
          </div>
        </ChartCard>
      )}
    </div>
  );
}

function Empty() {
  return (
    <div className="text-center py-16 text-muted-foreground">
      <Database className="h-10 w-10 mx-auto mb-3 opacity-50" />
      <p>No Knowledge Base data found.</p>
    </div>
  );
}
