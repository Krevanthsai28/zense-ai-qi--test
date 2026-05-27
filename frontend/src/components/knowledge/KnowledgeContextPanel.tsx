'use client';

/**
 * KnowledgeContextPanel - Embeddable Knowledge Base panel for agent workspaces
 * 
 * Shows relevant knowledge items that can inform agent analysis.
 * Can be embedded in DeepSpeci, CaseGeni, and other agent UIs.
 * 
 * Features:
 * - Knowledge Base selector for standalone mode (when no kbId provided)
 * - Semantic search across stored knowledge
 * - Filter by content type and agent source
 */

import { useState, useEffect } from 'react';
import { 
  Brain, 
  Search, 
  FileText, 
  TestTube, 
  Shield, 
  Gauge,
  ChevronRight,
  ChevronDown,
  ExternalLink,
  Loader2,
  AlertCircle,
  RefreshCw,
  Database,
  Plus
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { ScrollArea } from '@/components/ui/scroll-area';
import { 
  Collapsible, 
  CollapsibleContent, 
  CollapsibleTrigger 
} from '@/components/ui/collapsible';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { cn } from '@/lib/utils';

// ── Types ─────────────────────────────────────────────────────────────────

interface KnowledgeItem {
  id: string;
  title: string;
  content: string;
  contentType: string;
  agentSource: string;
  score?: number;
  externalUrl?: string;
  metadata?: Record<string, unknown>;
}

interface KnowledgeBase {
  id: string;
  externalId: string;
  name: string;
  description?: string;
  domain?: string;
}

interface KBConnector {
  id: string;
  connector_type: string;
  name: string;
  enabled: boolean;
  sync_status?: string;
}

interface KnowledgeContextPanelProps {
  /** Knowledge Base ID to filter knowledge (if provided, skips KB selector) */
  projectId?: string;
  /** Agent source to prioritize (e.g., 'deepspeci', 'casegeni') */
  agentSource?: string;
  /** Content types to show (e.g., ['requirement', 'test_case']) */
  contentTypes?: string[];
  /** Initial search query */
  initialQuery?: string;
  /** Callback when user selects an item */
  onSelectItem?: (item: KnowledgeItem) => void;
  /** Callback when knowledge base changes */
  onProjectChange?: (kbId: string) => void;
  /** CSS class name */
  className?: string;
  /** Whether panel is collapsed by default */
  defaultCollapsed?: boolean;
}

// ── Content Type Icons ────────────────────────────────────────────────────

const contentTypeIcons: Record<string, React.ReactNode> = {
  requirement: <FileText className="h-4 w-4 text-blue-400" />,
  user_story: <FileText className="h-4 w-4 text-blue-400" />,
  test_case: <TestTube className="h-4 w-4 text-green-400" />,
  test_scenario: <TestTube className="h-4 w-4 text-green-400" />,
  security_finding: <Shield className="h-4 w-4 text-red-400" />,
  vulnerability: <Shield className="h-4 w-4 text-red-400" />,
  performance_baseline: <Gauge className="h-4 w-4 text-orange-400" />,
  documentation: <FileText className="h-4 w-4 text-gray-400" />,
};

const agentSourceColors: Record<string, string> = {
  deepspeci: 'bg-purple-500/20 text-purple-400',
  casegeni: 'bg-green-500/20 text-green-400',
  secure_xi: 'bg-red-500/20 text-red-400',
  perf_xi: 'bg-orange-500/20 text-orange-400',
  game_xi: 'bg-cyan-500/20 text-cyan-400',
  accessibility: 'bg-blue-500/20 text-blue-400',
  manual: 'bg-gray-500/20 text-gray-400',
};

// ── Knowledge Base API ────────────────────────────────────────────────────
// All KB calls go through the backend proxy at /api/kb/proxy. The backend
// injects the tenant's embedding integration server-side.

const API_BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL || 'http://localhost:3001/api';
const TOKEN_STORAGE_KEY = 'zenseai_api_token';

function authHeaders(extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json', ...extra };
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

async function fetchKnowledgeBases(): Promise<KnowledgeBase[]> {
  try {
    const response = await fetch(kbProxyUrl('/api/projects/'), {
      headers: authHeaders(),
    });

    if (!response.ok) {
      throw new Error('Failed to fetch knowledge bases');
    }

    const data = await response.json();
    
    // API returns { projects: [...], total: number }
    const kbs = data.projects || data || [];
    
    // Transform snake_case to camelCase
    return kbs.map((p: Record<string, unknown>) => ({
      id: p.id,
      externalId: p.external_id,
      name: p.name,
      description: p.description,
      domain: p.domain,
    }));
  } catch (err) {
    console.error('Failed to fetch Knowledge Bases:', err);
    return [];
  }
}

async function fetchKBConnectors(projectId: string): Promise<KBConnector[]> {
  try {
    const response = await fetch(kbProxyUrl(`/api/connectors/${projectId}`), {
      headers: authHeaders(),
    });
    if (!response.ok) return [];
    const data = await response.json();
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

async function searchKnowledge(
  projectId: string,
  query: string,
  contentTypes?: string[],
  limit: number = 10
): Promise<KnowledgeItem[]> {
  // Build the search request body (POST /api/search)
  const requestBody = {
    query,
    project_id: projectId,
    limit,
    search_mode: 'hybrid',
    ...(contentTypes?.length && { content_types: contentTypes }),
  };

  const response = await fetch(kbProxyUrl('/api/search'), {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify(requestBody),
  });

  if (!response.ok) {
    const errorText = await response.text();
    console.error('Search API error:', response.status, errorText);
    throw new Error('Failed to search knowledge base');
  }

  const data = await response.json();
  
  // Transform snake_case to camelCase
  // API returns { items: [...], total_count: number }
  return (data.items || []).map((item: Record<string, unknown>) => ({
    id: item.id,
    title: item.title,
    content: item.content,
    contentType: item.content_type,
    agentSource: item.agent_source,
    score: item.score,
    externalUrl: item.external_url,
    metadata: item.metadata,
  }));
}

async function getRecentItems(
  projectId: string,
  agentSource?: string,
  limit: number = 10
): Promise<KnowledgeItem[]> {
  // Use the retrieve endpoint to get items from a project
  // This does a vector similarity search with a generic query
  const requestBody = {
    query: '*',  // Generic query to get all items
    project_id: projectId,
    limit,
    include_global: false,
    filters: {
      ...(agentSource && { agent_source: agentSource }),
    },
  };

  try {
    const response = await fetch(kbProxyUrl('/api/retrieve'), {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify(requestBody),
    });

    if (!response.ok) {
      // If retrieve fails, return empty - project may have no items
      console.warn('Retrieve API returned:', response.status);
      return [];
    }

    const data = await response.json();
    
    return (data.items || []).map((item: Record<string, unknown>) => ({
      id: item.id,
      title: item.title,
      content: item.content,
      contentType: item.content_type,
      agentSource: item.agent_source,
      score: item.similarity,
      externalUrl: item.external_url,
      metadata: item.metadata,
    }));
  } catch (err) {
    console.error('Failed to fetch recent items:', err);
    return [];
  }
}

// ── Component ─────────────────────────────────────────────────────────────

export function KnowledgeContextPanel({
  projectId: externalProjectId,
  agentSource,
  contentTypes,
  initialQuery = '',
  onSelectItem,
  onProjectChange,
  className,
  defaultCollapsed = false,
}: KnowledgeContextPanelProps) {
  const [isOpen, setIsOpen] = useState(!defaultCollapsed);
  const [query, setQuery] = useState(initialQuery);
  const [items, setItems] = useState<KnowledgeItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  
  // Knowledge Base selection state (for standalone mode)
  const [knowledgeBases, setKnowledgeBases] = useState<KnowledgeBase[]>([]);
  const [selectedTargetId, setSelectedTargetId] = useState<string | null>(
    externalProjectId ? `project::${externalProjectId}` : null
  );
  const [connectorsByKB, setConnectorsByKB] = useState<Record<string, KBConnector[]>>({});
  const [loadingKBs, setLoadingKBs] = useState(false);

  const connectorTypeLabels: Record<string, string> = {
    jira: 'Jira',
    confluence: 'Confluence',
    github: 'GitHub',
    azure_search: 'Azure AI Search',
    file_upload: 'File Upload',
    url_crawl: 'URL Crawl',
    agent_output: 'Agent Output',
  };

  const makeProjectOptionValue = (projectId: string) => `project::${projectId}`;
  const makeConnectorOptionValue = (projectId: string, connectorId: string) =>
    `connector::${projectId}::${connectorId}`;

  const resolveProjectId = (selection: string | null | undefined): string | null => {
    if (!selection) return null;
    if (selection.startsWith('project::')) return selection.slice('project::'.length);
    if (selection.startsWith('connector::')) {
      const parts = selection.split('::');
      return parts[1] || null;
    }
    return selection;
  };

  // Use external projectId if provided, otherwise use selected
  const activeKBId = externalProjectId || resolveProjectId(selectedTargetId);

  // Load available knowledge bases on mount (for standalone mode)
  useEffect(() => {
    if (!externalProjectId) {
      setLoadingKBs(true);
      fetchKnowledgeBases()
        .then(async (kbs: KnowledgeBase[]) => {
          setKnowledgeBases(kbs);

          const connectorEntries = await Promise.all(
            kbs.map(async (kb) => {
              const connectors = await fetchKBConnectors(kb.externalId);
              return [kb.externalId, connectors] as const;
            })
          );
          setConnectorsByKB(Object.fromEntries(connectorEntries));

          if (!selectedTargetId && kbs.length > 0) {
            setSelectedTargetId(makeProjectOptionValue(kbs[0].externalId));
          }
        })
        .finally(() => setLoadingKBs(false));
    }
  }, [externalProjectId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Load items when knowledge base changes
  useEffect(() => {
    if (!activeKBId) return;

    const loadItems = async () => {
      setLoading(true);
      setError(null);
      try {
        const results = query
          ? await searchKnowledge(activeKBId, query, contentTypes)
          : await getRecentItems(activeKBId, agentSource);
        setItems(results);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load knowledge');
      } finally {
        setLoading(false);
      }
    };

    loadItems();
  }, [activeKBId, agentSource, contentTypes, query]);

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    // Query change triggers useEffect
  };

  const handleSelectItem = (item: KnowledgeItem) => {
    setSelectedId(item.id);
    onSelectItem?.(item);
  };

  const handleRefresh = async () => {
    if (!activeKBId) return;
    setLoading(true);
    setError(null);
    try {
      const results = query
        ? await searchKnowledge(activeKBId, query, contentTypes)
        : await getRecentItems(activeKBId, agentSource);
      setItems(results);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load knowledge');
    } finally {
      setLoading(false);
    }
  };

  const handleKBChange = (value: string) => {
    setSelectedTargetId(value);
    const projectId = resolveProjectId(value);
    if (projectId) onProjectChange?.(projectId);
    setItems([]); // Clear items when changing KB
  };

  // Get selected KB name for display
  const selectedKB = knowledgeBases.find((kb: KnowledgeBase) => kb.externalId === activeKBId);

  return (
    <Collapsible open={isOpen} onOpenChange={setIsOpen} className={className}>
      <CollapsibleTrigger asChild>
        <Button
          variant="ghost"
          className="w-full justify-between p-3 h-auto hover:bg-purple-500/10"
        >
          <div className="flex items-center gap-2">
            <Brain className="h-4 w-4 text-purple-400" />
            <span className="font-medium">Knowledge Context</span>
            {activeKBId && (
              <Badge 
                variant="outline" 
                className={cn(
                  "ml-1 text-xs",
                  activeKBId === 'global' && "bg-purple-500/10 text-purple-400 border-purple-500/30"
                )}
              >
                {activeKBId === 'global' 
                  ? 'Global' 
                  : (selectedKB?.name || externalProjectId || activeKBId)}
              </Badge>
            )}
            {items.length > 0 && (
              <Badge variant="secondary" className="ml-1">
                {items.length}
              </Badge>
            )}
          </div>
          {isOpen ? (
            <ChevronDown className="h-4 w-4" />
          ) : (
            <ChevronRight className="h-4 w-4" />
          )}
        </Button>
      </CollapsibleTrigger>

      <CollapsibleContent>
        <div className="p-3 pt-0 space-y-3">
          {/* Knowledge Base Selector (only in standalone mode) */}
          {!externalProjectId && (
            <div className="space-y-2">
              <label className="text-xs font-medium text-muted-foreground flex items-center gap-1">
                <Database className="h-3 w-3" />
                Select Knowledge Base
              </label>
              {loadingKBs ? (
                <div className="flex items-center gap-2 text-sm text-muted-foreground p-2">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Loading knowledge bases...
                </div>
              ) : knowledgeBases.length === 0 ? (
                <div className="p-3 border border-dashed rounded-lg text-center">
                  <p className="text-sm text-muted-foreground mb-2">
                    No Knowledge Bases found
                  </p>
                  <a
                    href="/knowledge"
                    className="inline-flex items-center gap-1 text-sm text-primary hover:underline"
                  >
                    <Plus className="h-3 w-3" />
                    Create a Knowledge Base
                  </a>
                </div>
              ) : (
                <Select value={selectedTargetId || ''} onValueChange={handleKBChange}>
                  <SelectTrigger className="h-9">
                    <SelectValue placeholder="Select a knowledge base..." />
                  </SelectTrigger>
                  <SelectContent>
                    {/* Global Knowledge option */}
                    <SelectItem value="global">
                      <div className="flex items-center gap-2">
                        <Brain className="h-3 w-3 text-purple-400" />
                        <span>Global Knowledge</span>
                        <Badge variant="outline" className="text-[10px] ml-1 bg-purple-500/10 text-purple-400 border-purple-500/30">
                          Standards & Guidelines
                        </Badge>
                      </div>
                    </SelectItem>
                    <div className="h-px bg-border my-1" />
                    {knowledgeBases.map((kb: KnowledgeBase) => (
                      <div key={`${kb.externalId}-group`}>
                        <SelectItem value={makeProjectOptionValue(kb.externalId)}>
                          <div className="flex items-center gap-2">
                            <Database className="h-3 w-3 text-muted-foreground" />
                            <span>{kb.name}</span>
                            {kb.domain && (
                              <Badge variant="outline" className="text-[10px] ml-1">
                                {kb.domain}
                              </Badge>
                            )}
                          </div>
                        </SelectItem>
                        {(connectorsByKB[kb.externalId] || [])
                          .filter((connector) => connector.enabled)
                          .map((connector) => (
                            <SelectItem
                              key={`${kb.externalId}-connector-${connector.id}`}
                              value={makeConnectorOptionValue(kb.externalId, connector.id)}
                            >
                              <div className="flex items-center gap-2 pl-4">
                                <span className="text-muted-foreground">↳</span>
                                <span>{kb.name}</span>
                                <span className="text-xs text-muted-foreground">
                                  • {connectorTypeLabels[connector.connector_type] || connector.connector_type}
                                </span>
                                <span className="text-xs text-muted-foreground">({connector.name})</span>
                                {connector.sync_status && (
                                  <span className="text-xs text-muted-foreground">[{connector.sync_status}]</span>
                                )}
                              </div>
                            </SelectItem>
                          ))}
                      </div>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>
          )}

          {/* Search (only show if KB selected) */}
          {activeKBId && (
            <form onSubmit={handleSearch} className="flex gap-2">
              <div className="relative flex-1">
                <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input
                  placeholder="Search knowledge..."
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  className="pl-8 h-9"
                />
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-9 w-9"
                onClick={handleRefresh}
                disabled={loading}
              >
                <RefreshCw className={cn("h-4 w-4", loading && "animate-spin")} />
              </Button>
            </form>
          )}

          {/* Content */}
          {!activeKBId ? (
            <div className="text-center py-6 text-muted-foreground text-sm">
              Select a knowledge base to view content
            </div>
          ) : error ? (
            <div className="flex items-center gap-2 text-sm text-red-400 p-2">
              <AlertCircle className="h-4 w-4" />
              {error}
            </div>
          ) : loading ? (
            <div className="flex items-center justify-center py-8">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          ) : items.length === 0 ? (
            <div className="text-center py-6 text-muted-foreground text-sm">
              {query ? 'No matching knowledge found' : 'No knowledge items yet'}
            </div>
          ) : (
            <ScrollArea className="h-[300px]">
              <div className="space-y-2 pr-3">
                {items.map((item) => (
                  <button
                    key={item.id}
                    onClick={() => handleSelectItem(item)}
                    className={cn(
                      "w-full text-left p-3 rounded-lg border transition-colors",
                      "hover:bg-accent/50",
                      selectedId === item.id
                        ? "border-purple-500 bg-purple-500/10"
                        : "border-border"
                    )}
                  >
                    <div className="flex items-start gap-2">
                      {contentTypeIcons[item.contentType] || (
                        <FileText className="h-4 w-4 text-gray-400" />
                      )}
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-medium text-sm truncate">
                            {item.title}
                          </span>
                          {item.score && (
                            <Badge variant="outline" className="text-xs">
                              {Math.round(item.score * 100)}%
                            </Badge>
                          )}
                        </div>
                        <p className="text-xs text-muted-foreground line-clamp-2 mt-1">
                          {item.content}
                        </p>
                        <div className="flex items-center gap-2 mt-2">
                          <Badge
                            variant="secondary"
                            className={cn(
                              "text-xs",
                              agentSourceColors[item.agentSource] || agentSourceColors.manual
                            )}
                          >
                            {item.agentSource}
                          </Badge>
                          <Badge variant="outline" className="text-xs">
                            {item.contentType.replace(/_/g, ' ')}
                          </Badge>
                          {item.externalUrl && (
                            <a
                              href={item.externalUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={(e) => e.stopPropagation()}
                              className="ml-auto"
                            >
                              <ExternalLink className="h-3 w-3 text-muted-foreground hover:text-foreground" />
                            </a>
                          )}
                        </div>
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </ScrollArea>
          )}

          {/* View All Link */}
          <div className="pt-2 border-t">
            <a
              href="/knowledge"
              className="flex items-center justify-center gap-1 text-sm text-muted-foreground hover:text-foreground transition-colors"
            >
              Open Knowledge Base
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}
