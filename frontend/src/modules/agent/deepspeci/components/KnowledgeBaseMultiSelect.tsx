'use client';

/**
 * KnowledgeBaseMultiSelect - Clean multi-select list for Knowledge Bases
 * Shows all available KBs with checkboxes, grouped by domain
 */

import { useState, useEffect } from 'react';
import { 
  Database, 
  Check, 
  Globe,
  Building2,
  Loader2,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { fetchKBProjects } from '../services/deepspeci.service';
import type { KnowledgeBase } from '../types';

// Domain labels
const DOMAIN_LABELS: Record<string, string> = {
  global: 'Global Standards',
  bfsi: 'BFSI',
  healthcare: 'Healthcare',
  retail: 'Retail',
  tmt: 'TMT',
  manufacturing: 'Manufacturing',
  energy: 'Energy & Utilities',
  government: 'Government',
  other: 'Other',
};

interface KnowledgeBaseMultiSelectProps {
  selectedIds: string[];
  onChange: (ids: string[]) => void;
  disabled?: boolean;
  className?: string;
}

export function KnowledgeBaseMultiSelect({
  selectedIds,
  onChange,
  disabled = false,
  className,
}: KnowledgeBaseMultiSelectProps) {
  const [knowledgeBases, setKnowledgeBases] = useState<KnowledgeBase[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Fetch knowledge bases
  useEffect(() => {
    setLoading(true);
    setError(null);
    
    fetchKBProjects()
      .then((kbs) => {
        console.log('[KB] Fetched projects:', kbs?.length || 0, kbs);
        
        if (!kbs || kbs.length === 0) {
          // Fallback to global only
          setKnowledgeBases([{
            id: 'global',
            name: 'Global Standards',
            description: 'Cross-industry standards, guidelines, and best practices',
            domain: 'global',
            document_count: 0,
          }]);
          return;
        }
        
        // Add "Global" as a pseudo-KB if not already in the list
        const hasGlobal = kbs.some(kb => kb.id === 'global');
        if (!hasGlobal) {
          kbs.unshift({
            id: 'global',
            name: 'Global Standards',
            description: 'Cross-industry standards, guidelines, and best practices',
            domain: 'global',
            document_count: 0,
          });
        }
        setKnowledgeBases(kbs);
      })
      .catch((err) => {
        console.error('[KB] Failed to fetch projects:', err);
        setError('Failed to load knowledge bases');
        // Fallback to global
        setKnowledgeBases([{
          id: 'global',
          name: 'Global Standards',
          description: 'Cross-industry standards, guidelines, and best practices',
          domain: 'global',
          document_count: 0,
        }]);
      })
      .finally(() => setLoading(false));
  }, []);

  const toggleSelection = (kbId: string) => {
    if (disabled) return;
    
    if (selectedIds.includes(kbId)) {
      onChange(selectedIds.filter(id => id !== kbId));
    } else {
      onChange([...selectedIds, kbId]);
    }
  };

  // Group KBs by domain
  const groupedByDomain = knowledgeBases.reduce((acc, kb) => {
    const domain = kb.domain || 'other';
    if (!acc[domain]) acc[domain] = [];
    acc[domain].push(kb);
    return acc;
  }, {} as Record<string, KnowledgeBase[]>);

  // Order domains
  const domainOrder = ['global', 'bfsi', 'healthcare', 'retail', 'tmt', 'manufacturing', 'energy', 'government', 'other'];
  const sortedDomains = domainOrder.filter(d => groupedByDomain[d]?.length > 0);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-4">
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        <span className="ml-2 text-sm text-muted-foreground">Loading knowledge bases...</span>
      </div>
    );
  }
  
  if (error) {
    return (
      <div className="text-xs text-amber-600 dark:text-amber-400 py-2">
        ⚠️ {error} - showing Global only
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
              const isSelected = selectedIds.includes(kb.id);
              const isGlobal = kb.id === 'global';
              
              return (
                <div
                  key={kb.id}
                  onClick={() => toggleSelection(kb.id)}
                  className={cn(
                    "group flex items-center gap-2 rounded-md px-2 py-1.5 cursor-pointer transition-all",
                    isSelected 
                      ? isGlobal 
                        ? "bg-purple-500/15 hover:bg-purple-500/20" 
                        : "bg-primary/10 hover:bg-primary/15"
                      : "hover:bg-muted/80",
                    disabled && "opacity-50 cursor-not-allowed",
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
                      "text-sm font-medium truncate transition-colors",
                      isSelected 
                        ? isGlobal ? "text-purple-300" : "text-foreground"
                        : "text-muted-foreground group-hover:text-foreground"
                    )}>
                      {kb.name}
                    </div>
                    {kb.description && (
                      <div className="text-[10px] text-muted-foreground/70 truncate">
                        {kb.description}
                      </div>
                    )}
                  </div>

                  {/* Doc count badge */}
                  {kb.document_count > 0 && (
                    <span className={cn(
                      "text-[10px] px-1.5 py-0.5 rounded-full shrink-0 transition-colors",
                      isSelected
                        ? isGlobal 
                          ? "bg-purple-500/20 text-purple-300"
                          : "bg-primary/20 text-primary"
                        : "bg-muted text-muted-foreground"
                    )}>
                      {kb.document_count}
                    </span>
                  )}
                </div>
              );
            })}
            </div>
          </div>
        ))}
      </div>
      
      {knowledgeBases.length === 0 && !loading && (
        <div className="text-center py-4 text-sm text-muted-foreground">
          No knowledge bases available
        </div>
      )}
    </div>
  );
}
