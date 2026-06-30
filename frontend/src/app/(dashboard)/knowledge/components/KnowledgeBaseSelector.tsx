'use client';

/**
 * Knowledge Base Selector Component
 * Allows users to select from available knowledge bases, grouped by domain
 */

import { useState, useEffect, useRef } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Plus, Database, Trash2, Globe, ChevronDown, Check, Building2 } from 'lucide-react';
import { listProjects, createProject, deleteProject } from '../api';
import type { KnowledgeBase, Domain } from '../types';
import { DOMAIN_LABELS } from '../types';
import { useSector } from '@/modules/sector';

interface KnowledgeBaseSelectorProps {
  selectedKnowledgeBase: string | null;
  onSelectKnowledgeBase: (kbId: string | null) => void;
}

export function KnowledgeBaseSelector({
  selectedKnowledgeBase,
  onSelectKnowledgeBase,
}: KnowledgeBaseSelectorProps) {
  const [knowledgeBases, setKnowledgeBases] = useState<KnowledgeBase[]>([]);
  const [loading, setLoading] = useState(true);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [kbToDelete, setKbToDelete] = useState<KnowledgeBase | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [newKB, setNewKB] = useState({
    externalId: '',
    name: '',
    description: '',
    domain: 'bfsi' as Domain,
  });
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const { sectorConfig } = useSector();

  // Sync new KB domain with active sector whenever it changes
  useEffect(() => {
    setNewKB(prev => ({ ...prev, domain: (sectorConfig?.id || prev.domain) as Domain }));
  }, [sectorConfig]);

  // Close dropdown when clicking outside
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setDropdownOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    loadKnowledgeBases();
  }, []);

  async function loadKnowledgeBases() {
    try {
      setLoading(true);
      const { projects } = await listProjects();
      // Map to KnowledgeBase with domain (fallback to 'other' if not set)
      const kbs = projects.map(p => ({
        ...p,
        domain: (p as KnowledgeBase).domain || 'other' as Domain,
      }));
      setKnowledgeBases(kbs);
      
      // Auto-select Global Knowledge as default
      if (!selectedKnowledgeBase && kbs.length > 0) {
        const globalKB = kbs.find(kb => kb.externalId === 'global');
        onSelectKnowledgeBase(globalKB ? 'global' : kbs[0].externalId);
      }
    } catch (error) {
      console.error('Failed to load knowledge bases:', error);
    } finally {
      setLoading(false);
    }
  }

  async function handleCreateKnowledgeBase() {
    // Validate required fields
    const errors: Record<string, string> = {};
    
    if (!newKB.externalId.trim()) {
      errors.externalId = 'Knowledge Base ID is required';
    } else if (!/^[a-z0-9-]+$/.test(newKB.externalId)) {
      errors.externalId = 'ID can only contain lowercase letters, numbers, and hyphens';
    } else if (newKB.externalId.length > 50) {
      errors.externalId = 'ID cannot exceed 50 characters';
    }
    
    if (!newKB.name.trim()) {
      errors.name = 'Display Name is required';
    } else if (newKB.name.length > 200) {
      errors.name = 'Display Name cannot exceed 200 characters';
    }

    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      return;
    }

    try {
      setCreating(true);
      setCreateError('');
      await createProject({
        externalId: newKB.externalId,
        name: newKB.name,
        description: newKB.description,
        domain: newKB.domain,
      });
      await loadKnowledgeBases();
      onSelectKnowledgeBase(newKB.externalId);
      
      // Show success notification
      toast.success('Knowledge Base created', {
        description: `"${newKB.name}" has been successfully created.`,
        duration: 4000,
      });
      
      setDialogOpen(false);
      setNewKB({ externalId: '', name: '', description: '', domain: (sectorConfig?.id || 'bfsi') as Domain });
      setFieldErrors({});
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : 'Failed to create knowledge base';
      setCreateError(errorMsg);
      console.error('Failed to create knowledge base:', error);
      
      // Show error notification
      toast.error('Failed to create Knowledge Base', {
        description: errorMsg,
        duration: 6000,
      });
    } finally {
      setCreating(false);
    }
  }

  async function handleDeleteKnowledgeBase() {
    if (!kbToDelete) return;

    try {
      setDeleting(true);
      await deleteProject(kbToDelete.externalId);
      await loadKnowledgeBases();
      
      // Show success notification
      toast.success(`Knowledge Base deleted`, {
        description: `"${kbToDelete.name}" has been permanently removed.`,
        duration: 4000,
      });
      
      // If we deleted the currently selected KB, select the appropriate next KB
      if (selectedKnowledgeBase === kbToDelete.externalId) {
        // Re-fetch projects to get the updated list
        const { projects } = await listProjects();
        const kbs = projects.map(p => ({
          ...p,
          domain: (p as KnowledgeBase).domain || 'other' as Domain,
        }));
        
        // Filter by sector if one is active
        let available = kbs;
        if (sectorConfig) {
          available = kbs.filter(kb => 
            sectorConfig.kbDomains.includes(kb.domain || 'other' as Domain)
          );
          
          // Prioritize: exact sector match first, then Global, then don't auto-select other related domains
          const exactMatch = available.find(kb => kb.domain === sectorConfig.id);
          if (exactMatch) {
            onSelectKnowledgeBase(exactMatch.externalId);
            setDeleteDialogOpen(false);
            setKbToDelete(null);
            setDeleting(false);
            return;
          }
          
          const globalMatch = available.find(kb => kb.domain === 'global');
          if (globalMatch) {
            onSelectKnowledgeBase(globalMatch.externalId);
            setDeleteDialogOpen(false);
            setKbToDelete(null);
            setDeleting(false);
            return;
          }
          
          // Don't auto-select related domains, leave as null
          onSelectKnowledgeBase(null);
        } else {
          // No sector filter, select first available
          onSelectKnowledgeBase(available.length > 0 ? available[0].externalId : null);
        }
      }
      setDeleteDialogOpen(false);
      setKbToDelete(null);
    } catch (error) {
      console.error('Failed to delete knowledge base:', error);
      toast.error('Failed to delete Knowledge Base', {
        description: error instanceof Error ? error.message : 'An error occurred while deleting the knowledge base.',
        duration: 6000,
      });
    } finally {
      setDeleting(false);
    }
  }

  function openDeleteDialog(kb: KnowledgeBase, e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    setKbToDelete(kb);
    setDeleteDialogOpen(true);
    setDropdownOpen(false);
  }

  function selectKnowledgeBase(kbId: string) {
    onSelectKnowledgeBase(kbId);
    setDropdownOpen(false);
  }

  const selectedKB = knowledgeBases.find(kb => kb.externalId === selectedKnowledgeBase);

  // Group knowledge bases by domain
  const allGrouped = knowledgeBases.reduce((acc, kb) => {
    const domain = kb.domain || 'other';
    if (!acc[domain]) acc[domain] = [];
    acc[domain].push(kb);
    return acc;
  }, {} as Record<Domain, KnowledgeBase[]>);

  // Filter by sector if one is selected
  const groupedByDomain = sectorConfig
    ? Object.fromEntries(
        Object.entries(allGrouped).filter(
          ([domain]) => sectorConfig.kbDomains.includes(domain)
        )
      ) as Record<Domain, KnowledgeBase[]>
    : allGrouped;

  // Order domains: global first, then the 4 sectors
  const domainOrder: Domain[] = ['global', 'bfsi', 'mcs', 'tmt', 'hls'];
  const sortedDomains = domainOrder.filter(d => groupedByDomain[d]?.length > 0);

  return (
    <div className="flex items-center gap-2">
      {/* Custom Dropdown */}
      <div className="relative" ref={dropdownRef}>
        <Button
          variant="outline"
          role="combobox"
          aria-expanded={dropdownOpen}
          className="w-[420px] justify-between"
          onClick={() => setDropdownOpen(!dropdownOpen)}
          disabled={loading}
        >
          <div className="flex items-center gap-2 min-w-0 overflow-hidden">
            {selectedKB?.externalId === 'global' ? (
              <Globe className="h-4 w-4 text-purple-400 shrink-0" />
            ) : (
              <Database className="h-4 w-4 text-foreground shrink-0" />
            )}
            <span className="truncate">
              {selectedKB?.name || 'Select knowledge base...'}
            </span>
            {selectedKB && selectedKB.externalId !== 'global' && (
              <span className="text-xs text-muted-foreground shrink-0">
                ({selectedKB.domain?.toUpperCase() || 'Other'})
              </span>
            )}
          </div>
          <ChevronDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
        </Button>

        {dropdownOpen && (
          <div className="absolute z-50 mt-1 w-[420px] rounded-md border bg-popover shadow-lg animate-in fade-in-0 zoom-in-95">
            <div className="max-h-[400px] overflow-y-auto p-1">
              {sortedDomains.map((domain) => (
                <div key={domain}>
                  {/* Domain Header */}
                  <div className="flex items-center gap-2 px-2 py-1.5 text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                    {domain === 'global' ? (
                      <Globe className="h-3 w-3 text-purple-400" />
                    ) : (
                      <Building2 className="h-3 w-3" />
                    )}
                    {DOMAIN_LABELS[domain]}
                  </div>
                  
                  {/* Knowledge Bases in this domain */}
                  {groupedByDomain[domain].map((kb) => (
                    <div
                      key={kb.id}
                      className="flex items-center justify-between gap-2 rounded-sm px-2 py-2 hover:bg-muted/50 cursor-pointer group ml-2"
                    >
                      <div 
                        className="flex items-center gap-2 min-w-0 flex-1"
                        onClick={() => selectKnowledgeBase(kb.externalId)}
                      >
                        <div className="flex h-4 w-4 items-center justify-center shrink-0">
                          {selectedKnowledgeBase === kb.externalId ? (
                            <Check className="h-4 w-4 text-primary" />
                          ) : kb.externalId === 'global' ? (
                            <Globe className="h-4 w-4 text-purple-400" />
                          ) : (
                            <Database className="h-3.5 w-3.5 text-muted-foreground" />
                          )}
                        </div>
                        <div className="flex flex-col min-w-0">
                          <span className="font-medium">{kb.name}</span>
                          <span className="text-xs text-muted-foreground">
                            {kb.domain && ['bfsi', 'mcs', 'tmt', 'hls', 'global'].includes(kb.domain) && (
                              <>
                                {DOMAIN_LABELS[kb.domain as Domain] || kb.domain} • 
                              </>
                            )}
                            {kb.itemsCount} items • {kb.connectorsCount} connectors
                          </span>
                        </div>
                      </div>
                      {kb.externalId !== 'global' && (
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 shrink-0 opacity-0 group-hover:opacity-100 text-muted-foreground hover:text-red-400 hover:bg-red-500/10 transition-opacity"
                          onClick={(e) => openDeleteDialog(kb, e)}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      )}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      <Dialog open={dialogOpen} onOpenChange={(open) => {
        setDialogOpen(open);
        if (!open) {
          setCreateError('');
          setFieldErrors({});
        } else if (sectorConfig?.id) {
          // When opening dialog with active sector, set domain to sector ID
          setNewKB(prev => ({
            ...prev,
            domain: sectorConfig.id as Domain,
          }));
        }
      }}>
        <DialogTrigger asChild>
          <Button variant="outline" size="icon" className="border-violet-500/30 hover:bg-violet-500/20 hover:border-violet-500/50 transition-all">
            <Plus className="h-4 w-4" />
          </Button>
        </DialogTrigger>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create Knowledge Base</DialogTitle>
            <DialogDescription>
              {sectorConfig 
                ? `Create a new knowledge base for ${sectorConfig.label}. The domain is auto-set to match your sector.`
                : 'Create a new knowledge base to organize domain-specific knowledge.'
              }
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-4">
            <div className="grid gap-2">
              <Label htmlFor="domain">Domain</Label>
              {sectorConfig ? (
                // Read-only display when sector is active
                <div className="flex items-center gap-2 px-3 py-2 rounded-lg border border-border bg-muted/50">
                  <Building2 className="h-4 w-4 text-muted-foreground" />
                  <span className="text-sm font-medium">{DOMAIN_LABELS[newKB.domain]}</span>
                  <span className="text-xs text-muted-foreground ml-auto">(Auto-set by sector)</span>
                </div>
              ) : (
                // Editable select when no sector active
                <Select
                  value={newKB.domain}
                  onValueChange={(value: Domain) => setNewKB({ ...newKB, domain: value })}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Select domain..." />
                  </SelectTrigger>
                  <SelectContent>
                    {(['bfsi', 'mcs', 'tmt', 'hls'] as Domain[])
                      .map(domain => (
                        <SelectItem key={domain} value={domain}>
                          {DOMAIN_LABELS[domain]}
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
              )}
            </div>
            <div className="grid gap-2">
              <Label htmlFor="externalId">
                Knowledge Base ID <span className="text-destructive">*</span>
              </Label>
              <Input
                id="externalId"
                placeholder="my-knowledge-base"
                value={newKB.externalId}
                onChange={(e) => {
                  setNewKB({ ...newKB, externalId: e.target.value });
                  if (fieldErrors.externalId) setFieldErrors({ ...fieldErrors, externalId: '' });
                }}
                className={fieldErrors.externalId ? 'border-destructive' : ''}
              />
              {fieldErrors.externalId && (
                <p className="text-xs text-destructive">{fieldErrors.externalId}</p>
              )}
              <p className="text-xs text-muted-foreground">Lowercase letters, numbers, and hyphens only (max 50 chars)</p>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="name">
                Display Name <span className="text-destructive">*</span>
              </Label>
              <Input
                id="name"
                placeholder="My Knowledge Base"
                value={newKB.name}
                onChange={(e) => {
                  setNewKB({ ...newKB, name: e.target.value });
                  if (fieldErrors.name) setFieldErrors({ ...fieldErrors, name: '' });
                }}
                className={fieldErrors.name ? 'border-destructive' : ''}
              />
              {fieldErrors.name && (
                <p className="text-xs text-destructive">{fieldErrors.name}</p>
              )}
              <p className="text-xs text-muted-foreground">Max 200 characters</p>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="description">Description (optional)</Label>
              <Textarea
                id="description"
                placeholder="Knowledge base description..."
                value={newKB.description}
                onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) =>
                  setNewKB({ ...newKB, description: e.target.value })
                }
              />
            </div>
          </div>
          {createError && (
            <div className="p-3 rounded-lg bg-red-50 text-red-700 text-sm border border-red-200 dark:bg-red-900/20 dark:text-red-300 dark:border-red-800">
              {createError}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)} className="hover:bg-muted/80 transition-all">
              Cancel
            </Button>
            <Button onClick={handleCreateKnowledgeBase} disabled={creating} className="bg-violet-600 hover:bg-violet-500 text-white transition-all">
              {creating ? 'Creating...' : 'Create Knowledge Base'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <AlertDialog open={deleteDialogOpen} onOpenChange={(open) => {
        setDeleteDialogOpen(open);
        if (!open) setDeleteConfirmText('');
      }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="text-destructive">Delete Knowledge Base</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete <strong>{kbToDelete?.name}</strong>? 
              This will permanently remove all knowledge items, connectors, and traceability data. 
              This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="grid gap-4">
            <p className="text-sm text-muted-foreground">
              Type <strong>"{kbToDelete?.name}"</strong> to confirm deletion:
            </p>
            <Input
              placeholder={kbToDelete?.name}
              value={deleteConfirmText}
              onChange={(e) => setDeleteConfirmText(e.target.value)}
              className="border-destructive/50"
            />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDeleteKnowledgeBase}
              disabled={deleting || deleteConfirmText !== kbToDelete?.name}
              className="bg-red-600 hover:bg-red-500 text-white transition-all disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {deleting ? 'Deleting...' : 'Delete'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

// Backward compatibility - re-export as ProjectSelector
export { KnowledgeBaseSelector as ProjectSelector };
