'use client';

/**
 * Coverage Dashboard Component
 * 
 * Visualizes coverage metrics and gaps.
 */

import { useState, useEffect } from 'react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Skeleton } from '@/components/ui/skeleton';
import {
  BarChart3,
  RefreshCw,
  AlertTriangle,
  CheckCircle,
  XCircle,
  FileText,
  TestTube,
  TrendingUp,
} from 'lucide-react';
import { getCoverageMetrics, getCoverageGaps, getProjectStats } from '../api';
import type { CoverageMetrics, CoverageGaps, ProjectStats } from '../types';

interface CoverageDashboardProps {
  projectId: string;
}

export function CoverageDashboard({ projectId }: CoverageDashboardProps) {
  const [metrics, setMetrics] = useState<CoverageMetrics | null>(null);
  const [gaps, setGaps] = useState<CoverageGaps | null>(null);
  const [stats, setStats] = useState<ProjectStats | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    loadData();
  }, [projectId]);

  async function loadData() {
    try {
      setLoading(true);
      const [metricsData, gapsData, statsData] = await Promise.all([
        getCoverageMetrics(projectId),
        getCoverageGaps(projectId),
        getProjectStats(projectId),
      ]);
      setMetrics(metricsData);
      setGaps(gapsData);
      setStats(statsData);
    } catch (error) {
      console.error('Failed to load coverage data:', error);
    } finally {
      setLoading(false);
    }
  }

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-6 gap-4">
          {[...Array(6)].map((_, i) => (
            <Skeleton key={i} className="h-32" />
          ))}
        </div>
        <Skeleton className="h-64" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Summary Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-6 gap-4">
        <MetricCard
          title="Chunks"
          value={stats?.totalItems || 0}
          icon={<BarChart3 className="h-5 w-5" />}
          color="purple"
        />
        <MetricCard
          title="Documentation"
          value={stats?.itemsByType?.documentation || 0}
          icon={<FileText className="h-5 w-5" />}
          color="blue"
        />
        <MetricCard
          title="Requirements"
          value={metrics?.totalRequirements || 0}
          icon={<FileText className="h-5 w-5" />}
          color="blue"
        />
        <MetricCard
          title="User Stories"
          value={metrics?.totalStories || 0}
          icon={<FileText className="h-5 w-5" />}
          color="purple"
        />
        <MetricCard
          title="Test Cases"
          value={metrics?.totalTestCases || 0}
          icon={<TestTube className="h-5 w-5" />}
          color="green"
        />
        <MetricCard
          title="Coverage Gaps"
          value={gaps?.totalGaps || 0}
          icon={<AlertTriangle className="h-5 w-5" />}
          color={gaps?.totalGaps ? 'red' : 'green'}
        />
      </div>

      {/* Coverage Progress */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <TrendingUp className="h-5 w-5" />
              Requirements Coverage
            </CardTitle>
            <CardDescription>
              {metrics?.coveredRequirements || 0} of {metrics?.totalRequirements || 0} requirements have user stories
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-3xl font-bold">
                  {metrics?.requirementsCoveragePct.toFixed(1) || 0}%
                </span>
                <Badge
                  variant={
                    (metrics?.requirementsCoveragePct || 0) >= 80
                      ? 'default'
                      : (metrics?.requirementsCoveragePct || 0) >= 50
                      ? 'secondary'
                      : 'destructive'
                  }
                >
                  {(metrics?.requirementsCoveragePct || 0) >= 80
                    ? 'Good'
                    : (metrics?.requirementsCoveragePct || 0) >= 50
                    ? 'Moderate'
                    : 'Low'}
                </Badge>
              </div>
              <Progress
                value={metrics?.requirementsCoveragePct || 0}
                className="h-3"
              />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <TestTube className="h-5 w-5" />
              Test Coverage
            </CardTitle>
            <CardDescription>
              {metrics?.storiesWithTests || 0} of {metrics?.totalStories || 0} stories have test cases
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-3xl font-bold">
                  {metrics?.storiesCoveragePct.toFixed(1) || 0}%
                </span>
                <Badge
                  variant={
                    (metrics?.storiesCoveragePct || 0) >= 80
                      ? 'default'
                      : (metrics?.storiesCoveragePct || 0) >= 50
                      ? 'secondary'
                      : 'destructive'
                  }
                >
                  {(metrics?.storiesCoveragePct || 0) >= 80
                    ? 'Good'
                    : (metrics?.storiesCoveragePct || 0) >= 50
                    ? 'Moderate'
                    : 'Low'}
                </Badge>
              </div>
              <Progress
                value={metrics?.storiesCoveragePct || 0}
                className="h-3"
              />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Gaps */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="flex items-center gap-2">
                <AlertTriangle className="h-5 w-5 text-yellow-500" />
                Coverage Gaps
              </CardTitle>
              <CardDescription>
                Items that need attention
              </CardDescription>
            </div>
            <Button variant="outline" size="icon" onClick={loadData}>
              <RefreshCw className="h-4 w-4" />
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          {!gaps || gaps.totalGaps === 0 ? (
            <div className="text-center py-8 text-muted-foreground">
              <CheckCircle className="h-12 w-12 mx-auto mb-4 text-green-500" />
              <p className="text-lg font-medium">No Coverage Gaps!</p>
              <p className="text-sm">All items are properly linked</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <GapList
                title="Requirements Without Stories"
                items={gaps.requirementsWithoutStories}
                icon={<FileText className="h-4 w-4" />}
                emptyText="All requirements have stories"
              />
              <GapList
                title="Stories Without Tests"
                items={gaps.storiesWithoutTests}
                icon={<TestTube className="h-4 w-4" />}
                emptyText="All stories have tests"
              />
              <GapList
                title="Orphan Test Cases"
                items={gaps.orphanTestCases}
                icon={<XCircle className="h-4 w-4" />}
                emptyText="No orphan tests"
              />
            </div>
          )}
        </CardContent>
      </Card>

      {/* Items by Type/Source */}
      {stats && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <Card>
            <CardHeader>
              <CardTitle>Items by Type</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="space-y-3">
                {Object.entries(stats.itemsByType || {}).map(([type, count]) => (
                  <div key={type} className="flex items-center justify-between">
                    <span className="capitalize">{type.replace('_', ' ')}</span>
                    <Badge variant="secondary">{count}</Badge>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Items by Source</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="space-y-3">
                {Object.entries(stats.itemsBySource || {}).map(([source, count]) => (
                  <div key={source} className="flex items-center justify-between">
                    <span className="capitalize">{source.replace('_', ' ')}</span>
                    <Badge variant="secondary">{count}</Badge>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}

function MetricCard({
  title,
  value,
  icon,
  color,
}: {
  title: string;
  value: number;
  icon: React.ReactNode;
  color: string;
}) {
  const colorClasses = {
    blue: 'bg-blue-500/20 text-blue-400',
    purple: 'bg-purple-500/20 text-purple-400',
    green: 'bg-green-500/20 text-green-400',
    red: 'bg-red-500/20 text-red-400',
  };

  return (
    <Card>
      <CardContent className="pt-6">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm text-muted-foreground">{title}</p>
            <p className="text-3xl font-bold">{value}</p>
          </div>
          <div className={`p-3 rounded-full ${colorClasses[color as keyof typeof colorClasses]}`}>
            {icon}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

function GapList({
  title,
  items,
  icon,
  emptyText,
}: {
  title: string;
  items: string[];
  icon: React.ReactNode;
  emptyText: string;
}) {
  return (
    <div>
      <h4 className="font-medium flex items-center gap-2 mb-3">
        {icon}
        {title}
        <Badge variant="destructive" className="ml-auto">
          {items.length}
        </Badge>
      </h4>
      {items.length === 0 ? (
        <p className="text-sm text-muted-foreground">{emptyText}</p>
      ) : (
        <ScrollArea className="h-[200px]">
          <ul className="space-y-2">
            {items.map((item, index) => (
              <li
                key={`${item}-${index}`}
                className="text-sm p-2 bg-muted rounded flex items-center gap-2"
              >
                <XCircle className="h-3 w-3 text-red-400" />
                {item}
              </li>
            ))}
          </ul>
        </ScrollArea>
      )}
    </div>
  );
}
