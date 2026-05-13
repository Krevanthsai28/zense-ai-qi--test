'use client';

import { useState, useEffect, useMemo } from 'react';
import {
  BarChart3, Database, Bot, Gauge, Shield, Zap,
  Timer, Heart, FileSearch, Gamepad2, Bug, PlayCircle,
  ChevronRight, Loader2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { cn } from '@/lib/utils';

import { AgentUsageAnalytics } from './AgentUsageAnalytics';

import { ExecutiveSummary } from './ExecutiveSummary';
import { DeepSpeciAnalytics } from './DeepSpeciAnalytics';
import { CaseGeniAnalytics } from './CaseGeniAnalytics';
import { SecurityAnalytics } from './SecurityAnalytics';
import { PerfXiAnalytics, GameXiAnalytics, DefectAnalytics, PlayPilotAnalytics } from './AgentSpecificAnalytics';
import { KBHealthAnalytics } from './KBHealthAnalytics';
import { PipelineEfficiencyAnalytics } from './PipelineEfficiencyAnalytics';
import { getProjectsAsync, getProjects, getProject } from '@/modules/project/services/project.service';
import { getProjectPipelineData, hydrateProjectFromBackendAsync } from '@/modules/project/services/pipeline-data.service';
import { useSector } from '@/modules/sector';

type Tab =
  | 'overview'
  | 'kb' | 'kb-health'
  | 'agents' | 'projects' | 'pipeline-efficiency'
  | 'deepspeci' | 'casegeni' | 'security' | 'perfxi' | 'gamexi' | 'defect' | 'playpilot';

// Map analytics tab ID → pipeline agent ID(s)
const tabToAgentId: Record<string, string[]> = {
  deepspeci:  ['deepspeci'],
  casegeni:   ['casegeni'],
  security:   ['secure-xi'],
  perfxi:     ['perf-xi'],
  gamexi:     ['game-xi'],
  defect:     ['defect-intelligence'],
  playpilot:  ['auto-playpilot'],
};

type TabDef = { id: Tab; label: string; icon: React.ReactNode };

type TabGroup = {
  label: string;
  icon: React.ReactNode;
  color: string;
  tabs: TabDef[];
};

const allAgentTabs: TabDef[] = [
  { id: 'deepspeci', label: 'DeepSpeci', icon: <FileSearch className="h-4 w-4" /> },
  { id: 'casegeni', label: 'CaseGeni', icon: <BarChart3 className="h-4 w-4" /> },
  { id: 'security', label: 'Secure-Xi', icon: <Shield className="h-4 w-4" /> },
  { id: 'perfxi', label: 'Perf-Xi', icon: <Zap className="h-4 w-4" /> },
  { id: 'gamexi', label: 'Game-Xi', icon: <Gamepad2 className="h-4 w-4" /> },
  { id: 'defect', label: 'Defect Intel', icon: <Bug className="h-4 w-4" /> },
  { id: 'playpilot', label: 'PlayPilot', icon: <PlayCircle className="h-4 w-4" /> },
];

const staticTabGroups: TabGroup[] = [
  {
    label: 'Overview',
    icon: <Gauge className="h-4 w-4" />,
    color: 'violet',
    tabs: [
      { id: 'overview', label: 'Executive Summary', icon: <Gauge className="h-4 w-4" /> },
    ],
  },
  {
    label: 'Platform',
    icon: <Database className="h-4 w-4" />,
    color: 'blue',
    tabs: [
      { id: 'kb-health', label: 'KB Health', icon: <Heart className="h-4 w-4" /> },
      { id: 'agents', label: 'Agent Usage', icon: <Bot className="h-4 w-4" /> },
      { id: 'pipeline-efficiency', label: 'Pipeline', icon: <Timer className="h-4 w-4" /> },
    ],
  },
];

const needsProject = new Set<Tab>(['kb', 'kb-health', 'overview', 'deepspeci', 'casegeni', 'security', 'perfxi', 'gamexi', 'defect', 'playpilot', 'pipeline-efficiency']);

interface ProjectOption { id: string; name: string; }

export function AnalyticsDashboard() {
  const [activeTab, setActiveTab] = useState<Tab>('overview');
  const [projects, setProjects] = useState<ProjectOption[]>([]);
  const [selectedProject, setSelectedProject] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const { sector } = useSector();

  // Load projects from backend and hydrate pipeline data cache
  useEffect(() => {
    if (typeof window === 'undefined') return;
    let cancelled = false;
    async function load() {
      setLoading(true);
      try {
        const list = sector ? await getProjectsAsync(sector) : [];
        if (cancelled) return;

        // Mirror to localStorage so downstream analytics services find data
        try {
          const existing = JSON.parse(localStorage.getItem('zenseai_projects') || '[]') as { id: string }[];
          const otherProjects = existing.filter((e) => !list.some((p) => p.id === e.id));
          localStorage.setItem('zenseai_projects', JSON.stringify([...otherProjects, ...list]));
        } catch { /* ignore */ }

        const opts = list.map((p) => ({ id: p.id, name: p.name }));
        setProjects(opts);
        const firstId = opts.length > 0 ? opts[0].id : '';
        setSelectedProject(firstId);

        // Hydrate pipeline data for all projects so analytics have full picture
        await Promise.all(list.map((p) => hydrateProjectFromBackendAsync(p.id)));
      } catch {
        // Backend offline — fall back to localStorage
        const list = getProjects();
        const sectorFiltered = sector
          ? list.filter((p) => p.sectorId === sector)
          : list;
        const opts = sectorFiltered.map((p) => ({ id: p.id, name: p.name }));
        setProjects(opts);
        if (opts.length > 0) setSelectedProject(opts[0].id);
        else setSelectedProject('');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    load();
    return () => { cancelled = true; };
  }, [sector]);

  // Compute which agent tabs to show based on the selected project's pipelines + actual data
  const filteredAgentTabs = useMemo<TabDef[]>(() => {
    if (!selectedProject) return [];

    // 1. Collect agent IDs configured in the project's pipelines
    const project = getProject(selectedProject);
    const configuredAgentIds = new Set<string>();
    if (project?.pipelines) {
      for (const pip of project.pipelines) {
        for (const agent of pip.agents) {
          configuredAgentIds.add(agent.agentId);
        }
      }
    }

    // 2. Also check which agents have actual output data (covers agents run without pipeline config)
    const pd = getProjectPipelineData(selectedProject);
    if (pd) {
      for (const agentId of Object.keys(pd.outputs)) {
        configuredAgentIds.add(agentId);
      }
      if (pd.runHistory) {
        for (const agentId of Object.keys(pd.runHistory)) {
          configuredAgentIds.add(agentId);
        }
      }
    }

    if (configuredAgentIds.size === 0) return [];

    // 3. Filter the agent tabs to only those whose mapped agentId is in the set
    return allAgentTabs.filter((tab) => {
      const mappedIds = tabToAgentId[tab.id];
      return mappedIds?.some((id) => configuredAgentIds.has(id));
    });
    // loading dep ensures re-evaluation after backend hydration populates the cache
  }, [selectedProject, loading]);

  // Build dynamic tab groups
  const tabGroups = useMemo<TabGroup[]>(() => {
    const groups = [...staticTabGroups];
    if (filteredAgentTabs.length > 0) {
      groups.push({
        label: 'Agents',
        icon: <Bot className="h-4 w-4" />,
        color: 'emerald',
        tabs: filteredAgentTabs,
      });
    }
    return groups;
  }, [filteredAgentTabs]);

  // Which group does the active tab belong to?
  const activeGroup = useMemo(
    () => tabGroups.find((g) => g.tabs.some((t) => t.id === activeTab)),
    [activeTab, tabGroups],
  );

  // If active tab got removed (e.g. switched project), fall back to overview
  useEffect(() => {
    const allTabIds = tabGroups.flatMap((g) => g.tabs.map((t) => t.id));
    if (!allTabIds.includes(activeTab)) {
      setActiveTab('overview');
    }
  }, [tabGroups, activeTab]);

  const groupColors: Record<string, { bg: string; activeBg: string; text: string; border: string; dot: string }> = {
    violet: { bg: 'bg-violet-500/5', activeBg: 'bg-violet-600', text: 'text-violet-700 dark:text-violet-300', border: 'border-violet-500/20', dot: 'bg-violet-500' },
    blue:   { bg: 'bg-blue-500/5',   activeBg: 'bg-blue-600',   text: 'text-blue-700 dark:text-blue-300',     border: 'border-blue-500/20',   dot: 'bg-blue-500'   },
    emerald:{ bg: 'bg-emerald-500/5', activeBg: 'bg-emerald-600',text: 'text-emerald-700 dark:text-emerald-300',border: 'border-emerald-500/20',dot: 'bg-emerald-500' },
  };

  if (loading) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-3">
            <div className="h-9 w-9 rounded-lg bg-gradient-to-br from-purple-500 to-purple-600 flex items-center justify-center shadow-sm">
              <BarChart3 className="h-5 w-5 text-white" />
            </div>
            Insights360
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Loading quality intelligence data...
          </p>
        </div>
        <div className="flex items-center justify-center py-20">
          <Loader2 className="h-6 w-6 animate-spin text-violet-500" />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-3">
            <div className="h-9 w-9 rounded-lg bg-gradient-to-br from-purple-500 to-purple-600 flex items-center justify-center shadow-sm">
              <BarChart3 className="h-5 w-5 text-white" />
            </div>
            Insights360
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Comprehensive quality intelligence across all agents and pipelines.
          </p>
        </div>

        {/* Project selector */}
        {needsProject.has(activeTab) && projects.length > 0 && (
          <Select value={selectedProject} onValueChange={setSelectedProject}>
            <SelectTrigger className="w-[240px]">
              <SelectValue placeholder="Select project" />
            </SelectTrigger>
            <SelectContent>
              {projects.map((p) => (
                <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </div>

      {/* ── Navigation ──────────────────────────────────────────────── */}
      <div className="rounded-xl border bg-card shadow-sm overflow-hidden">
        {/* Group selector row */}
        <div className="flex border-b">
          {tabGroups.map((group) => {
            const colors = groupColors[group.color];
            const isActive = activeGroup === group;
            return (
              <button
                key={group.label}
                onClick={() => setActiveTab(group.tabs[0].id)}
                className={cn(
                  'flex items-center gap-2 px-5 py-3 text-sm font-medium transition-colors relative',
                  isActive
                    ? `${colors.text} ${colors.bg}`
                    : 'text-muted-foreground hover:text-foreground hover:bg-muted/50',
                )}
              >
                {group.icon}
                {group.label}
                {isActive && (
                  <span className={cn('absolute bottom-0 left-0 right-0 h-0.5', colors.activeBg)} />
                )}
              </button>
            );
          })}
        </div>

        {/* Sub-tabs for active group */}
        {activeGroup && activeGroup.tabs.length > 1 && (
          <div className="flex items-center gap-1 px-4 py-2 bg-muted/30 overflow-x-auto">
            {activeGroup.tabs.map((tab) => {
              const colors = groupColors[activeGroup.color];
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  className={cn(
                    'flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-all whitespace-nowrap',
                    isActive
                      ? `${colors.activeBg} text-white shadow-sm`
                      : 'text-muted-foreground hover:text-foreground hover:bg-background/80',
                  )}
                >
                  {tab.icon}
                  {tab.label}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* ── Breadcrumb hint ─────────────────────────────────────────── */}
      <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <span>Analytics</span>
        <ChevronRight className="h-3 w-3" />
        <span className={groupColors[activeGroup?.color ?? 'violet'].text}>
          {activeGroup?.label}
        </span>
        {activeGroup && activeGroup.tabs.length > 1 && (
          <>
            <ChevronRight className="h-3 w-3" />
            <span className="text-foreground font-medium">
              {activeGroup.tabs.find((t) => t.id === activeTab)?.label}
            </span>
          </>
        )}
      </div>

      {/* ── Tab content ─────────────────────────────────────────────── */}
      <div className="min-h-[400px]">
        {activeTab === 'overview' && <ExecutiveSummary projectId={selectedProject} />}
        {activeTab === 'kb-health' && (
          selectedProject
            ? <KBHealthAnalytics projectId={selectedProject} />
            : <NoProject />
        )}
        {activeTab === 'agents' && <AgentUsageAnalytics />}
        {activeTab === 'pipeline-efficiency' && <PipelineEfficiencyAnalytics projectId={selectedProject} />}
        {activeTab === 'deepspeci' && <DeepSpeciAnalytics projectId={selectedProject} />}
        {activeTab === 'casegeni' && <CaseGeniAnalytics projectId={selectedProject} />}
        {activeTab === 'security' && <SecurityAnalytics projectId={selectedProject} />}
        {activeTab === 'perfxi' && <PerfXiAnalytics projectId={selectedProject} />}
        {activeTab === 'gamexi' && <GameXiAnalytics projectId={selectedProject} />}
        {activeTab === 'defect' && <DefectAnalytics projectId={selectedProject} />}
        {activeTab === 'playpilot' && <PlayPilotAnalytics projectId={selectedProject} />}
      </div>
    </div>
  );
}

function NoProject() {
  return (
    <div className="text-center py-16 text-muted-foreground">
      <Database className="h-10 w-10 mx-auto mb-3 opacity-50" />
      <p>No projects found. Create a project first.</p>
    </div>
  );
}
