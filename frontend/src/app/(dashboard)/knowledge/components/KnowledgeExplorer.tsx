'use client';

/**
 * Knowledge Explorer Component
 * 
 * Search and browse knowledge items with filters.
 */

import { useState, useCallback, useEffect, useMemo } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Separator } from '@/components/ui/separator';
import {
  Search,
  Filter,
  FileText,
  TestTube,
  Bug,
  BookOpen,
  Code,
  Shield,
  Gauge,
  Accessibility,
  ExternalLink,
  Sparkles,
  Lightbulb,
  TrendingUp,
  Loader2,
  X,
  RotateCcw,
  Trash2,
  ThumbsUp,
  ThumbsDown,
  ChevronDown,
  ChevronRight,
  Layers,
} from 'lucide-react';
import { searchContent, listItems, deleteItem, deleteItemsByFile, submitFeedback } from '../api';
import type { KnowledgeItem, ContentType, AgentSource, SearchMode } from '../types';

type ExplorerContentFilter = ContentType | 'all' | 'enterprise_doc';

// Quick search suggestions based on project type
const quickSearchSuggestions = [
  { label: 'Test Standards', query: 'test case standards best practices', icon: TestTube },
  { label: 'Security Guidelines', query: 'security OWASP vulnerability testing', icon: Shield },
  { label: 'Accessibility', query: 'WCAG accessibility guidelines', icon: Accessibility },
  { label: 'Quality Gates', query: 'quality gates thresholds scoring', icon: TrendingUp },
  { label: 'API Testing', query: 'API testing validation endpoints', icon: Code },
  { label: 'Performance', query: 'performance testing load baseline', icon: Gauge },
];

// Content types for Global Knowledge (standards, templates, etc.)
const globalContentTypes = [
  { value: 'all', label: 'All Types' },
  { value: 'standard', label: 'Standards' },
  { value: 'template', label: 'Templates' },
  { value: 'documentation', label: 'Documentation' },
  { value: 'test_scenario', label: 'Test Scenarios' },
  { value: 'test_data', label: 'Test Data' },
];

// Content types for regular projects (requirements, test cases, etc.)
const projectContentTypes = [
  { value: 'all', label: 'All Types' },
  { value: 'enterprise_doc', label: 'BRD / Enterprise Docs' },
  { value: 'requirement', label: 'Requirements' },
  { value: 'user_story', label: 'User Stories' },
  { value: 'acceptance_criteria', label: 'Acceptance Criteria' },
  { value: 'test_case', label: 'Test Cases' },
  { value: 'bug', label: 'Bugs' },
  { value: 'business_capability', label: 'Business Capabilities' },
  { value: 'business_process', label: 'Business Processes' },
  { value: 'business_rule', label: 'Business Rules' },
  { value: 'entity', label: 'Entities' },
  { value: 'state', label: 'States' },
  { value: 'role', label: 'Roles' },
  { value: 'system_operation', label: 'System Operations' },
  { value: 'api', label: 'APIs' },
  { value: 'configuration', label: 'Configurations' },
  { value: 'documentation', label: 'Documentation' },
  { value: 'code', label: 'Code' },
  { value: 'security_finding', label: 'Security Findings' },
  { value: 'performance_metric', label: 'Performance Metrics' },
  { value: 'accessibility_issue', label: 'Accessibility Issues' },
];

interface KnowledgeExplorerProps {
  projectId: string;
}

const contentTypeIcons: Record<ContentType, React.ReactNode> = {
  requirement: <FileText className="h-4 w-4" />,
  user_story: <FileText className="h-4 w-4 text-blue-400" />,
  acceptance_criteria: <Lightbulb className="h-4 w-4 text-indigo-400" />,
  test_case: <TestTube className="h-4 w-4 text-green-400" />,
  bug: <Bug className="h-4 w-4 text-red-400" />,
  business_capability: <Sparkles className="h-4 w-4 text-violet-400" />,
  business_process: <TrendingUp className="h-4 w-4 text-violet-300" />,
  business_rule: <Shield className="h-4 w-4 text-rose-400" />,
  entity: <BookOpen className="h-4 w-4 text-teal-400" />,
  state: <Gauge className="h-4 w-4 text-emerald-400" />,
  role: <FileText className="h-4 w-4 text-slate-400" />,
  system_operation: <Code className="h-4 w-4 text-blue-400" />,
  api: <ExternalLink className="h-4 w-4 text-sky-400" />,
  configuration: <Filter className="h-4 w-4 text-amber-400" />,
  documentation: <BookOpen className="h-4 w-4 text-yellow-400" />,
  code: <Code className="h-4 w-4 text-purple-400" />,
  security_finding: <Shield className="h-4 w-4 text-orange-400" />,
  performance_metric: <Gauge className="h-4 w-4 text-cyan-400" />,
  accessibility_issue: <Accessibility className="h-4 w-4 text-pink-400" />,
  // Global Knowledge types
  standard: <BookOpen className="h-4 w-4 text-blue-400" />,
  template: <FileText className="h-4 w-4 text-green-400" />,
  test_scenario: <TestTube className="h-4 w-4 text-purple-400" />,
  test_data: <Code className="h-4 w-4 text-cyan-400" />,
};

const agentSourceColors: Record<AgentSource, string> = {
  deepspeci: 'bg-blue-500/20 text-blue-400',
  casegeni: 'bg-green-500/20 text-green-400',
  secure_xi: 'bg-orange-500/20 text-orange-400',
  perf_xi: 'bg-cyan-500/20 text-cyan-400',
  game_xi: 'bg-purple-500/20 text-purple-400',
  auto_playpilot: 'bg-yellow-500/20 text-yellow-400',
  accessibility: 'bg-pink-500/20 text-pink-400',
  external: 'bg-gray-500/20 text-gray-400',
  manual: 'bg-indigo-500/20 text-indigo-400',
};

// ── Grouped file model + helpers ─────────────────────────────────────────────

interface GroupedKnowledgeFile {
  /** Stable group key */
  key: string;
  /** Original filename (from metadata) or item title */
  fileName: string;
  /** Total chunks stored for this file (from metadata) */
  totalChunks: number;
  /** Chunks present in the current list/search response */
  loadedChunks: number;
  contentType: ContentType;
  agentSource: AgentSource;
  /** Highest similarity score across loaded chunks */
  bestScore?: number;
  items: KnowledgeItem[];
}

function metaStr(item: KnowledgeItem, key: string): string | undefined {
  const v = (item.metadata as Record<string, unknown>)?.[key];
  return typeof v === 'string' ? v : undefined;
}

function metaNum(item: KnowledgeItem, key: string): number | undefined {
  const v = (item.metadata as Record<string, unknown>)?.[key];
  return typeof v === 'number' ? v : undefined;
}

function stringMeta(item: KnowledgeItem, key: string): string {
  const value = (item.metadata as Record<string, unknown>)?.[key];
  return typeof value === 'string' ? value : '';
}

const ENTERPRISE_DOC_HINT_PATTERNS: RegExp[] = [
  /\bbrd\b/i,
  /\bbusiness\s+requirements?\b/i,
  /\bfunctional\s+spec(?:ification)?\b/i,
  /\bfrd\b/i,
  /\bsrs\b/i,
  /\bprd\b/i,
  /\bsolution\s+design\b/i,
  /\btechnical\s+spec(?:ification)?\b/i,
  /\bhld\b/i,
  /\blld\b/i,
  /\barchitecture\s+design\b/i,
  /\bprocess\s+flow\b/i,
  /\bworkflow\b/i,
];

function isEnterpriseDocumentItem(item: KnowledgeItem): boolean {
  const hintBlob = [
    item.title,
    item.externalId,
    stringMeta(item, 'documentType'),
    stringMeta(item, 'doc_type'),
    stringMeta(item, 'type'),
    stringMeta(item, 'source_file'),
    stringMeta(item, 'file_name'),
    stringMeta(item, 'doc_name'),
    stringMeta(item, 'page_title'),
    stringMeta(item, 'parentFile'),
  ]
    .filter(Boolean)
    .join(' | ');

  if (ENTERPRISE_DOC_HINT_PATTERNS.some((pattern) => pattern.test(hintBlob))) {
    return true;
  }

  if (item.contentType === 'documentation' || item.contentType === 'requirement') {
    const contentHead = (item.content ?? '').slice(0, 2400);
    return /(business\s+capabilit(?:y|ies)|business\s+rule(?:s)?|requirements?|scope|functional|solution|architecture|spec(?:ification)?)/i.test(
      contentHead,
    );
  }

  return false;
}

function filterItemsByExplorerType(items: KnowledgeItem[], filter: ExplorerContentFilter): KnowledgeItem[] {
  if (filter === 'all') return items;
  if (filter === 'enterprise_doc') return items.filter(isEnterpriseDocumentItem);
  return items.filter((item) => item.contentType === filter);
}

/**
 * Group flat chunk list into per-file cards.
 * Items that carry parentFile + totalChunks > 1 metadata are grouped;
 * everything else becomes its own individual card.
 */
function groupChunks(items: KnowledgeItem[]): GroupedKnowledgeFile[] {
  const map = new Map<string, GroupedKnowledgeFile>();

  for (const item of items) {
    const parentFile = metaStr(item, 'parentFile');
    const totalChunks = metaNum(item, 'totalChunks');
    const isChunked = !!parentFile && !!totalChunks && totalChunks > 1;

    const fileName = parentFile ?? item.title;
    const key = isChunked
      ? `file__${parentFile}__${item.agentSource}__${item.contentType}`
      : `item__${item.id}`;

    const existing = map.get(key);
    if (!existing) {
      map.set(key, {
        key,
        fileName,
        totalChunks: totalChunks ?? 1,
        loadedChunks: 1,
        contentType: item.contentType,
        agentSource: item.agentSource,
        bestScore: item.similarityScore,
        items: [item],
      });
    } else {
      existing.loadedChunks += 1;
      existing.items.push(item);
      if (item.similarityScore !== undefined) {
        existing.bestScore = Math.max(existing.bestScore ?? 0, item.similarityScore);
      }
    }
  }

  for (const g of map.values()) {
    if (g.items.length > 1) {
      g.items.sort(
        (a, b) => (metaNum(a, 'chunkIndex') ?? 0) - (metaNum(b, 'chunkIndex') ?? 0),
      );
    }
  }

  return Array.from(map.values());
}

export function KnowledgeExplorer({ projectId }: KnowledgeExplorerProps) {
  const [query, setQuery] = useState('');
  const [searchMode, setSearchMode] = useState<SearchMode>('hybrid');
  const [contentTypeFilter, setContentTypeFilter] = useState<ExplorerContentFilter>('all');
  const [results, setResults] = useState<KnowledgeItem[]>([]);
  const [recentItems, setRecentItems] = useState<KnowledgeItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [initialLoading, setInitialLoading] = useState(true);
  const [searched, setSearched] = useState(false);

  // Reset filter when project changes
  useEffect(() => {
    setContentTypeFilter('all');
    setSearched(false);
    setQuery('');
    setResults([]);
  }, [projectId]);

  const loadRecentItems = useCallback(async () => {
    try {
      setInitialLoading(true);
      const response = await listItems(projectId, {
        limit: contentTypeFilter === 'enterprise_doc' ? 200 : 15,
      });
      setRecentItems(filterItemsByExplorerType(response.items, contentTypeFilter));
    } catch (error) {
      console.error('Failed to load recent items:', error);
      setRecentItems([]);
    } finally {
      setInitialLoading(false);
    }
  }, [contentTypeFilter, projectId]);

  // Load recent/sample items on mount
  useEffect(() => {
    loadRecentItems();
  }, [loadRecentItems]);

  const handleSearch = useCallback(async (searchQuery?: string) => {
    const q = searchQuery || query;
    if (!q.trim()) return;

    try {
      setLoading(true);
      if (searchQuery) setQuery(searchQuery);
      const response = await searchContent({
        query: q,
        projectId,
        searchMode,
        limit: contentTypeFilter === 'enterprise_doc' ? 200 : 50,
        filters: contentTypeFilter !== 'all' && contentTypeFilter !== 'enterprise_doc'
          ? { contentType: [contentTypeFilter] }
          : undefined,
      });
      setResults(filterItemsByExplorerType(response.items, contentTypeFilter));
      setSearched(true);
    } catch (error) {
      console.error('Search failed:', error);
    } finally {
      setLoading(false);
    }
  }, [query, projectId, searchMode, contentTypeFilter]);

  const handleReset = useCallback(() => {
    setQuery('');
    setSearched(false);
    setResults([]);
  }, []);

  const groupedRecentItems = useMemo(() => groupChunks(recentItems), [recentItems]);
  const groupedResults = useMemo(() => groupChunks(results), [results]);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
      {/* Search Panel */}
      <Card className="lg:col-span-1">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Search className="h-5 w-5" />
            Search
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <div className="relative">
              <Input
                placeholder="Search knowledge base..."
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
                className="pr-8"
              />
              {query && (
                <button
                  onClick={() => setQuery('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
            <div className="flex gap-2">
              <Button 
                className="flex-1 bg-violet-600 hover:bg-violet-500 text-white transition-all" 
                onClick={() => handleSearch()}
                disabled={loading || !query.trim()}
              >
                {loading ? 'Searching...' : 'Search'}
              </Button>
              {searched && (
                <Button 
                  variant="outline"
                  onClick={handleReset}
                  title="Reset search"
                  className="border-violet-500/30 hover:bg-violet-500/20 hover:border-violet-500/50 transition-all"
                >
                  <RotateCcw className="h-4 w-4" />
                </Button>
              )}
            </div>
          </div>

          <Separator />

          <div className="space-y-4">
            <div className="flex items-center gap-2 text-sm font-medium">
              <Filter className="h-4 w-4" />
              Filters
            </div>

            <div className="space-y-2">
              <label className="text-xs text-muted-foreground">Search Mode</label>
              <Select
                value={searchMode}
                onValueChange={(v) => setSearchMode(v as SearchMode)}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="hybrid">
                    <div className="flex items-center gap-2">
                      <Sparkles className="h-4 w-4" />
                      Hybrid (Vector + Keyword)
                    </div>
                  </SelectItem>
                  <SelectItem value="vector">Vector Similarity</SelectItem>
                  <SelectItem value="keyword">Keyword Match</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <label className="text-xs text-muted-foreground">Content Type</label>
              <Select
                value={contentTypeFilter}
                onValueChange={(v) => setContentTypeFilter(v as ExplorerContentFilter)}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(projectId === 'global' ? globalContentTypes : projectContentTypes).map((type) => (
                    <SelectItem key={type.value} value={type.value}>
                      {type.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Results Panel */}
      <Card className="lg:col-span-3">
        <CardHeader className="flex flex-row items-center justify-between space-y-0">
          <CardTitle>
            {searched
            ? `Results (${groupedResults.length} file${groupedResults.length !== 1 ? 's' : ''})`
            : 'Knowledge Items'}
          </CardTitle>
          {searched && (
            <Button 
              variant="ghost" 
              size="sm"
              onClick={handleReset}
              className="gap-2 text-violet-300 hover:text-violet-100 hover:bg-violet-500/20 transition-all"
            >
              <RotateCcw className="h-4 w-4" />
              Clear Search
            </Button>
          )}
        </CardHeader>
        <CardContent>
          {!searched ? (
            <div className="space-y-6">
              {/* Quick Search Suggestions */}
              <div>
                <div className="flex items-center gap-2 text-sm font-medium mb-3">
                  <Lightbulb className="h-4 w-4 text-amber-400" />
                  Quick Search
                </div>
                <div className="flex flex-wrap gap-2">
                  {quickSearchSuggestions.map((suggestion) => (
                    <Button
                      key={suggestion.label}
                      variant="outline"
                      size="sm"
                      className="gap-2 border-violet-500/30 hover:bg-violet-500/20 hover:border-violet-500/50 hover:text-violet-200 transition-all"
                      onClick={() => handleSearch(suggestion.query)}
                      disabled={loading}
                    >
                      <suggestion.icon className="h-3 w-3 text-violet-400" />
                      {suggestion.label}
                    </Button>
                  ))}
                </div>
              </div>

              <Separator />

              {/* Recent/Sample Items */}
              <div>
                <div className="flex items-center gap-2 text-sm font-medium mb-3">
                  <TrendingUp className="h-4 w-4 text-violet-400" />
                  {recentItems.length > 0 ? 'Browse Knowledge' : 'Getting Started'}
                </div>
                
                {initialLoading ? (
                  <div className="flex items-center justify-center py-8">
                    <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
                    <span className="ml-2 text-muted-foreground">Loading knowledge...</span>
                  </div>
                ) : recentItems.length > 0 ? (
                  <ScrollArea className="h-[450px]">
                    <div className="space-y-3">
                      {groupedRecentItems.map((group) => (
                        <GroupedKnowledgeFileCard key={group.key} group={group} projectId={projectId} onDelete={loadRecentItems} />
                      ))}
                    </div>
                  </ScrollArea>
                ) : (
                  <div className="text-center py-8 text-muted-foreground bg-muted/30 rounded-lg">
                    <BookOpen className="h-10 w-10 mx-auto mb-3 opacity-50" />
                    <p className="font-medium">No knowledge items yet</p>
                    <p className="text-sm mt-1">
                      Use the quick search above or add data via connectors
                    </p>
                  </div>
                )}
              </div>
            </div>
          ) : results.length === 0 ? (
            <div className="text-center py-12 text-muted-foreground">
              <FileText className="h-12 w-12 mx-auto mb-4 opacity-50" />
              <p>No results found for "{query}"</p>
              <Button
                variant="outline"
                className="mt-4 gap-2 border-violet-500/30 hover:bg-violet-500/20 hover:border-violet-500/50 transition-all"
                onClick={handleReset}
              >
                <RotateCcw className="h-4 w-4" />
                Back to Browse
              </Button>
            </div>
          ) : (
            <ScrollArea className="h-[600px]">
              <div className="space-y-4">
                {groupedResults.map((group) => (
                  <GroupedKnowledgeFileCard key={group.key} group={group} projectId={projectId} onDelete={loadRecentItems} searchQuery={query} />
                ))}
              </div>
            </ScrollArea>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

// ── Grouped file card ─────────────────────────────────────────────────────────

function GroupedKnowledgeFileCard({
  group,
  projectId,
  onDelete,
  searchQuery,
}: {
  group: GroupedKnowledgeFile;
  projectId: string;
  onDelete?: () => void;
  searchQuery?: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [feedback, setFeedback] = useState<'up' | 'down' | null>(null);

  const isChunked = group.totalChunks > 1;
  const isPartialLoad = group.loadedChunks < group.totalChunks;

  const handleDeleteAll = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const chunkLabel = isChunked ? ` (${group.totalChunks} chunks)` : '';
    if (!confirm(`Delete "${group.fileName}"${chunkLabel}? This cannot be undone.`)) return;
    setDeleting(true);
    try {
      if (isChunked) {
        await deleteItemsByFile(projectId, group.fileName);
      } else {
        await deleteItem(projectId, group.items[0].id);
      }
      onDelete?.();
    } catch (err) {
      console.error('Failed to delete items:', err);
    } finally {
      setDeleting(false);
    }
  };

  // Single-item feedback (only shown for non-chunked items)
  const handleFeedback = async (e: React.MouseEvent, isPositive: boolean) => {
    e.stopPropagation();
    const newFeedback = isPositive ? 'up' : 'down';
    if (feedback === newFeedback) return;
    try {
      await submitFeedback({
        itemId: group.items[0].id,
        projectId,
        query: searchQuery || group.fileName,
        isPositive,
      });
      setFeedback(newFeedback);
    } catch (err) {
      console.error('Failed to submit feedback:', err);
    }
  };

  return (
    <div className="border rounded-lg overflow-hidden hover:border-violet-500/50 transition-all">
      {/* File header row */}
      <div
        className="flex items-center justify-between gap-4 p-4 cursor-pointer hover:bg-violet-500/5 transition-all"
        onClick={() => setExpanded(!expanded)}
      >
        <div className="flex items-center gap-3 flex-1 min-w-0">
          {isChunked ? (
            expanded
              ? <ChevronDown className="h-4 w-4 shrink-0 text-violet-400" />
              : <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
          ) : (
            <div className="w-4" />
          )}
          <div className="shrink-0">
            {contentTypeIcons[group.contentType] || <FileText className="h-4 w-4" />}
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h4 className="font-medium truncate">{group.fileName}</h4>
              {group.bestScore !== undefined && (
                <Badge variant="outline" className="text-xs shrink-0">
                  {Math.round(group.bestScore * 100)}% match
                </Badge>
              )}
            </div>
            <div className="flex items-center gap-2 mt-1 flex-wrap">
              <Badge className={agentSourceColors[group.agentSource]}>
                {group.agentSource}
              </Badge>
              <Badge variant="secondary">{group.contentType}</Badge>
              {isChunked && (
                <span className="flex items-center gap-1 text-xs text-muted-foreground">
                  <Layers className="h-3 w-3" />
                  {searchQuery && isPartialLoad
                    ? `${group.loadedChunks} of ${group.totalChunks} chunks matched`
                    : `${group.totalChunks} chunks`}
                </span>
              )}
            </div>
          </div>
        </div>
        <Button
          variant="ghost"
          size="icon"
          className="text-muted-foreground hover:text-destructive shrink-0"
          onClick={handleDeleteAll}
          disabled={deleting}
          title={isChunked ? `Delete all chunks for this file` : 'Delete'}
        >
          {deleting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
        </Button>
      </div>

      {/* Expanded chunk list */}
      {expanded && isChunked && (
        <div className="border-t divide-y">
          {group.items.map((item, idx) => (
            <ChunkRow
              key={item.id}
              item={item}
              projectId={projectId}
              index={metaNum(item, 'chunkIndex') ?? idx}
              searchQuery={searchQuery}
              onDelete={onDelete}
            />
          ))}
          {isPartialLoad && (
            <p className="px-4 py-2 text-xs text-muted-foreground text-center">
              Showing {group.loadedChunks} of {group.totalChunks} chunks
              {searchQuery ? ' (matched)' : ' (loaded)'} ·{' '}
              {group.totalChunks - group.loadedChunks} not shown
            </p>
          )}
        </div>
      )}

      {/* Single-item expanded content + feedback */}
      {expanded && !isChunked && (
        <div className="border-t px-4 py-4 space-y-3">
          <pre className="text-sm text-muted-foreground whitespace-pre-wrap font-sans">
            {group.items[0]?.content}
          </pre>
          <div className="flex items-center gap-2 pt-3 border-t">
            <span className="text-xs text-muted-foreground">Was this helpful?</span>
            <Button
              variant={feedback === 'up' ? 'default' : 'outline'}
              size="sm"
              className={`h-7 gap-1 ${feedback === 'up' ? 'bg-green-600 hover:bg-green-700 text-white' : ''}`}
              onClick={(e) => handleFeedback(e, true)}
            >
              <ThumbsUp className="h-3 w-3" />
              <span className="text-xs">Helpful</span>
            </Button>
            <Button
              variant={feedback === 'down' ? 'default' : 'outline'}
              size="sm"
              className={`h-7 gap-1 ${feedback === 'down' ? 'bg-red-600 hover:bg-red-700 text-white' : ''}`}
              onClick={(e) => handleFeedback(e, false)}
            >
              <ThumbsDown className="h-3 w-3" />
              <span className="text-xs">Not relevant</span>
            </Button>
            {feedback && (
              <span className="text-xs text-muted-foreground ml-2">Thanks for your feedback!</span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// ── Individual chunk row (shown inside expanded file card) ────────────────────

function ChunkRow({
  item,
  projectId,
  index,
  searchQuery,
  onDelete,
}: {
  item: KnowledgeItem;
  projectId: string;
  index: number;
  searchQuery?: string;
  onDelete?: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [feedback, setFeedback] = useState<'up' | 'down' | null>(null);

  const handleDelete = async (e: React.MouseEvent) => {
    e.stopPropagation();
    setDeleting(true);
    try {
      await deleteItem(projectId, item.id);
      onDelete?.();
    } catch (err) {
      console.error('Failed to delete chunk:', err);
    } finally {
      setDeleting(false);
    }
  };

  const handleFeedback = async (e: React.MouseEvent, isPositive: boolean) => {
    e.stopPropagation();
    if (feedback === (isPositive ? 'up' : 'down')) return;
    try {
      await submitFeedback({
        itemId: item.id,
        projectId,
        query: searchQuery || item.title,
        isPositive,
      });
      setFeedback(isPositive ? 'up' : 'down');
    } catch (err) {
      console.error('Failed to submit feedback:', err);
    }
  };

  return (
    <div
      className="px-4 py-3 cursor-pointer hover:bg-muted/50 transition-all"
      onClick={() => setExpanded(!expanded)}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 flex-1 min-w-0">
          {expanded
            ? <ChevronDown className="h-3 w-3 shrink-0 text-muted-foreground" />
            : <ChevronRight className="h-3 w-3 shrink-0 text-muted-foreground" />}
          <span className="text-xs text-muted-foreground shrink-0">Chunk {index + 1}</span>
          <span className="text-xs text-foreground/80 truncate flex-1">
            {item.content.slice(0, 120)}…
          </span>
          {item.similarityScore !== undefined && (
            <Badge variant="outline" className="text-[10px] shrink-0">
              {Math.round(item.similarityScore * 100)}%
            </Badge>
          )}
        </div>
        <Button
          variant="ghost"
          size="icon"
          className="h-6 w-6 text-muted-foreground/60 hover:text-destructive shrink-0"
          onClick={handleDelete}
          disabled={deleting}
          title="Delete this chunk"
        >
          {deleting ? <Loader2 className="h-3 w-3 animate-spin" /> : <Trash2 className="h-3 w-3" />}
        </Button>
      </div>

      {expanded && (
        <div className="mt-3 pt-3 border-t space-y-3 ml-5">
          <pre className="text-xs text-muted-foreground whitespace-pre-wrap font-sans leading-relaxed">
            {item.content}
          </pre>
          {searchQuery && (
            <div className="flex items-center gap-2">
              <span className="text-xs text-muted-foreground">Helpful?</span>
              <Button
                variant={feedback === 'up' ? 'default' : 'outline'}
                size="sm"
                className={`h-6 gap-1 text-[10px] ${feedback === 'up' ? 'bg-green-600 text-white' : ''}`}
                onClick={(e) => handleFeedback(e, true)}
              >
                <ThumbsUp className="h-2.5 w-2.5" />
                Yes
              </Button>
              <Button
                variant={feedback === 'down' ? 'default' : 'outline'}
                size="sm"
                className={`h-6 gap-1 text-[10px] ${feedback === 'down' ? 'bg-red-600 text-white' : ''}`}
                onClick={(e) => handleFeedback(e, false)}
              >
                <ThumbsDown className="h-2.5 w-2.5" />
                No
              </Button>
              {feedback && <span className="text-[10px] text-muted-foreground">Thanks!</span>}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

