'use client';

/**
 * KnowledgeBaseMultiSelect - Shared multi-select list for Knowledge Bases
 * 
 * Shows all available KBs with checkboxes, grouped by domain.
 * Can be used by any agent that integrates with the Knowledge Base system.
 */

import { useState, useEffect } from 'react';
import { 
  Database, 
  Check, 
  Globe,
  Building2,
  Loader2,
  Link2,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { apiClient } from '@/lib/apiClient';

// Domain labels - restricted to 4 sectors only
const DOMAIN_LABELS: Record<string, string> = {
  global: 'Global Standards',
  bfsi: 'BFSI (Banking, Financial Services & Insurance)',
  mcs: 'MCS (Manufacturing, Consumer & Services)',
  tmt: 'TMT (Technology, Media & Telecom)',
  hls: 'HLS (Healthcare & Life Sciences)',
};

export interface KnowledgeBase {
  id: string;
  external_id?: string;
  name: string;
  description?: string;
  domain?: string;
  document_count?: number;
}

interface KBConnector {
  id: string;
  connector_type: string;
  name: string;
  enabled: boolean;
  sync_status?: string;
  items_count?: number;
}

export interface SelectedConnectorInfo {
  id: string;
  name: string;
  connector_type: string;
}

const CONNECTOR_TYPE_LABELS: Record<string, string> = {
  jira: 'Jira',
  confluence: 'Confluence',
  github: 'GitHub',
  azure_search: 'Azure AI Search',
  file_upload: 'File Upload',
  url_crawl: 'URL Crawl',
  agent_output: 'Agent Output',
};

interface KnowledgeBaseMultiSelectProps {
  /** Currently selected KB IDs */
  selectedIds: string[];
  /** Callback when selection changes */
  onChange: (ids: string[]) => void;
  /** Fired whenever the selected connector metadata changes (for required_kb_connector detection) */
  onConnectorsChange?: (connectors: SelectedConnectorInfo[]) => void;
  /** Whether the component is disabled */
  disabled?: boolean;
  /** IDs that cannot be deselected (template-locked) */
  lockedIds?: string[];
  /** Additional CSS classes */
  className?: string;
  /** Function to fetch KB projects - allows each agent to use its own service */
  fetchProjects: () => Promise<KnowledgeBase[]>;
  /** Whether to show the "Global Standards" pseudo-KB */
  showGlobal?: boolean;
  /** Only show KBs whose domain is in this list (e.g. sector kbDomains). Empty/undefined = show all */
  filterDomains?: string[];
}

export function KnowledgeBaseMultiSelect({
  selectedIds,
  onChange,
  onConnectorsChange,
  disabled = false,
  lockedIds = [],
  className,
  fetchProjects,
  showGlobal = true,
  filterDomains,
}: KnowledgeBaseMultiSelectProps) {
  const [knowledgeBases, setKnowledgeBases] = useState<KnowledgeBase[]>([]);
  const [connectorsByKB, setConnectorsByKB] = useState<Record<string, KBConnector[]>>({});
  const [loading, setLoading] = useState(true);

  const kbKey = (kb: KnowledgeBase): string => kb.external_id || kb.id;

  const fetchConnectorsForKB = async (projectId: string): Promise<KBConnector[]> => {
    try {
      const data = await apiClient.request<unknown>(
        `/kb/proxy/connectors/${encodeURIComponent(projectId)}`,
      );
      return Array.isArray(data) ? (data as KBConnector[]) : [];
    } catch {
      return [];
    }
  };

  useEffect(() => {
    setLoading(true);
    fetchProjects()
      .then(async (kbs) => {
        if (filterDomains && filterDomains.length > 0) {
          kbs = kbs.filter(kb => {
            const d = (kb.domain || 'other').toLowerCase();
            return filterDomains.some(fd => fd.toLowerCase() === d);
          });
        }
        if (showGlobal) {
          const hasGlobal = kbs.some(
            kb => kb.id === 'global' || (kb as unknown as Record<string, unknown>).external_id === 'global' || kb.domain === 'global'
          );
          if (!hasGlobal) {
            kbs.unshift({
              id: 'global',
              name: 'Global Standards',
              description: 'Cross-industry standards, guidelines, and best practices',
              domain: 'global',
              document_count: 0,
            });
          }
        }
        // Fetch connectors for each KB in parallel
        const entries = await Promise.all(
          kbs.map(async (kb) => {
            const key = kbKey(kb);
            const conns = await fetchConnectorsForKB(key);
            return [key, conns] as const;
          })
        );
        setConnectorsByKB(Object.fromEntries(entries));
        setKnowledgeBases(kbs);
      })
      .catch((err) => {
        console.warn('[KB] Failed to fetch projects:', err);
        if (showGlobal) {
          setKnowledgeBases([{
            id: 'global',
            name: 'Global Standards',
            description: 'Cross-industry standards, guidelines, and best practices',
            domain: 'global',
            document_count: 0,
          }]);
        }
      })
      .finally(() => setLoading(false));
  }, [fetchProjects, showGlobal, filterDomains]);

  const notifyConnectorsChange = (nextIds: string[]) => {
    if (!onConnectorsChange) return;
    const allConns = Object.values(connectorsByKB).flat();
    const selected = nextIds
      .filter(id => id.startsWith('connector::'))
      .map(id => {
        const uuid = id.replace('connector::', '');
        const c = allConns.find(c => c.id === uuid);
        return c ? { id: uuid, name: c.name, connector_type: c.connector_type } : null;
      })
      .filter((c): c is SelectedConnectorInfo => c !== null);
    onConnectorsChange(selected);
  };

  const toggleSelection = (id: string) => {
    if (disabled) return;
    if (lockedIds.includes(id)) return;
    const nextIds = selectedIds.includes(id)
      ? selectedIds.filter(x => x !== id)
      : [...selectedIds, id];
    onChange(nextIds);
    notifyConnectorsChange(nextIds);
  };

  // Group KBs by domain
  const groupedByDomain = knowledgeBases.reduce((acc, kb) => {
    const domain = kb.domain || 'other';
    if (!acc[domain]) acc[domain] = [];
    acc[domain].push(kb);
    return acc;
  }, {} as Record<string, KnowledgeBase[]>);

  // Order domains: global first, then the 4 sectors, then any custom/unknown domains
  const domainOrder = ['global', 'bfsi', 'mcs', 'tmt', 'hls'];
  const knownDomains = domainOrder.filter(d => groupedByDomain[d]?.length > 0);
  const extraDomains = Object.keys(groupedByDomain).filter(d => !domainOrder.includes(d) && groupedByDomain[d]?.length > 0).sort();
  const sortedDomains = [...knownDomains, ...extraDomains];

  if (loading) {
    return (
      <div className="flex items-center justify-center py-4">
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        <span className="ml-2 text-sm text-muted-foreground">Loading...</span>
      </div>
    );
  }

  return (
    <div className={cn("space-y-1", className)}>
      {/* Scrollable list container */}
      <div className="max-h-[280px] overflow-y-auto -mx-1 px-1 scrollbar-thin scrollbar-thumb-muted scrollbar-track-transparent">
        {sortedDomains.map((domain, domainIdx) => (
          <div key={domain} className={cn(domainIdx > 0 && "mt-3")}>
            {/* Domain Header - sticky */}
            <div className="flex items-center gap-1.5 px-2 py-1.5 text-[10px] font-semibold text-muted-foreground uppercase tracking-wider sticky top-0 bg-card/95 backdrop-blur-sm z-10 border-b border-border/50 -mx-1">
              {domain === 'global' ? (
                <Globe className="h-3 w-3 text-purple-500" />
              ) : (
                <Building2 className="h-3 w-3" />
              )}
              <span>{DOMAIN_LABELS[domain] || domain}</span>
              <span className="ml-auto text-[9px] opacity-60">
                {groupedByDomain[domain].length}
              </span>
            </div>

            {/* KBs in this domain */}
            <div className="space-y-0.5 pt-1">
              {groupedByDomain[domain].map((kb) => {
                const key = kbKey(kb);
                const isSelected = selectedIds.includes(key);
                const isGlobal = key === 'global';
                
                return (
                  <div key={key} className="space-y-0.5">
                    <div
                      onClick={() => toggleSelection(key)}
                      className={cn(
                        "group flex items-center gap-2 rounded-md px-2 py-1.5 cursor-pointer transition-all",
                        isSelected 
                          ? isGlobal 
                            ? "bg-purple-500/15 hover:bg-purple-500/20" 
                            : "bg-primary/10 hover:bg-primary/15"
                          : "hover:bg-muted/80",
                        (disabled || lockedIds.includes(key)) && "opacity-50 cursor-not-allowed",
                      )}
                    >
                      {/* Checkbox */}
                      <div className={cn(
                        "flex h-4 w-4 shrink-0 items-center justify-center rounded border-2 transition-all",
                        isSelected
                          ? isGlobal
                            ? "bg-purple-500 border-purple-500"
                            : "bg-primary border-primary"
                          : "border-muted-foreground/40 group-hover:border-muted-foreground"
                      )}>
                        {isSelected && <Check className="h-3 w-3 text-white" strokeWidth={3} />}
                      </div>

                      {/* Icon */}
                      {isGlobal ? (
                        <Globe className={cn(
                          "h-4 w-4 shrink-0 transition-colors",
                          isSelected ? "text-purple-400" : "text-purple-500/60 group-hover:text-purple-500"
                        )} />
                      ) : (
                        <Database className={cn(
                          "h-3.5 w-3.5 shrink-0 transition-colors",
                          isSelected ? "text-primary" : "text-muted-foreground/70 group-hover:text-muted-foreground"
                        )} />
                      )}

                      {/* Name & Description */}
                      <div className="flex-1 min-w-0">
                        <div className={cn(
                          "text-sm font-medium leading-snug transition-colors",
                          isSelected 
                            ? isGlobal ? "text-purple-300" : "text-foreground"
                            : "text-muted-foreground group-hover:text-foreground"
                        )}>
                          {kb.name}
                        </div>
                        {kb.description && (
                          <div className="text-[10px] text-muted-foreground/70 line-clamp-2">
                            {kb.description}
                          </div>
                        )}
                      </div>

                      {/* Document count badge */}
                      {(kb.document_count ?? 0) > 0 && (
                        <div className="text-[9px] text-muted-foreground/60 bg-muted/50 px-1.5 py-0.5 rounded">
                          {kb.document_count}
                        </div>
                      )}
                    </div>

                    {/* Connectors under this KB — selectable sub-items */}
                    {(connectorsByKB[key] || []).filter(c => c.enabled).map((connector) => {
                      const connId = `connector::${connector.id}`;
                      const isConnSelected = selectedIds.includes(connId);
                      const isConnLocked = lockedIds.includes(connId);
                      return (
                        <div
                          key={connId}
                          onClick={(e) => { e.stopPropagation(); toggleSelection(connId); }}
                          className={cn(
                            "group flex items-center gap-2 rounded-md ml-6 pl-2 pr-2 py-1 cursor-pointer transition-all",
                            isConnSelected ? "bg-blue-500/10 hover:bg-blue-500/15" : "hover:bg-muted/60",
                            (disabled || isConnLocked) && "opacity-50 cursor-not-allowed",
                          )}
                        >
                          <div className={cn(
                            "flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded border-2 transition-all",
                            isConnSelected ? "bg-blue-500 border-blue-500" : "border-muted-foreground/35 group-hover:border-muted-foreground"
                          )}>
                            {isConnSelected && <Check className="h-2.5 w-2.5 text-white" strokeWidth={3} />}
                          </div>
                          <Link2 className={cn(
                            "h-3 w-3 shrink-0",
                            isConnSelected ? "text-blue-400" : "text-muted-foreground/50 group-hover:text-muted-foreground"
                          )} />
                          <div className="flex-1 min-w-0">
                            <span className={cn(
                              "text-[11px] font-medium leading-snug",
                              isConnSelected ? "text-blue-300" : "text-muted-foreground/80 group-hover:text-foreground"
                            )}>
                              {connector.name}
                            </span>
                            <span className="text-[10px] text-muted-foreground/50 ml-1.5">
                              ({CONNECTOR_TYPE_LABELS[connector.connector_type] || connector.connector_type})
                            </span>
                          </div>
                          {(connector.items_count ?? 0) > 0 && (
                            <span className="text-[9px] text-muted-foreground/50 tabular-nums">
                              {connector.items_count?.toLocaleString()} docs
                            </span>
                          )}
                        </div>
                      );
                    })}

                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      {/* Selection summary */}
      <div className="flex items-center justify-between pt-2 mt-2 border-t border-border/50">
        <span className="text-xs text-muted-foreground">
          {selectedIds.length === 0 ? "None selected" : `${selectedIds.length} selected`}
        </span>
        {selectedIds.length > 0 && (
          <button
            onClick={() => !disabled && onChange([])}
            className="text-[10px] text-muted-foreground hover:text-foreground transition-colors"
            disabled={disabled}
          >
            Clear All
          </button>
        )}
      </div>
    </div>
  );
}
