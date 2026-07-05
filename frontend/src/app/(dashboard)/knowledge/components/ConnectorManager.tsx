'use client';

/**
 * Connector Manager Component
 * 
 * Manage data source connectors (Jira, Confluence, GitHub, etc.)
 */

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Skeleton } from '@/components/ui/skeleton';
import { toast } from 'sonner';
import {
  Plus,
  RefreshCw,
  Trash2,
  Play,
  CheckCircle,
  XCircle,
  Clock,
  AlertCircle,
  Upload,
  Globe,
  FileText,
  Database,
  Pencil,
  X,
  Loader2,
  Sparkles,
  Settings2,
  ChevronDown,
} from 'lucide-react';
import { getConnectedSources } from '@/modules/integrations/services/integration.service';
import {
  listConnectors,
  createConnector,
  updateConnector,
  syncConnector,
  deleteConnector,
  testConnection,
  fetchJiraProjects,
  fetchJiraSprints,
  fetchConfluenceSpaces,
  fetchConfluencePages,
  uploadFile,
  crawlUrls,
} from '../api';
import { LLMProviderModelPicker, getDefaultLLMPickerValue, type LLMPickerValue } from '@/components/ui/llm-provider-model-picker';
import { LLMStatusDot } from '@/components/ui/llm-status-dot';
import { Switch } from '@/components/ui/switch';
import type { Connector, ConnectorType, SyncStatus } from '../types';

// Connector type icons and colors
const connectorConfig: Record<ConnectorType, { icon: string; label: string; color: string }> = {
  jira: { icon: '🎫', label: 'Jira', color: 'bg-blue-500/20 text-blue-400' },
  confluence: { icon: '📄', label: 'Confluence', color: 'bg-green-500/20 text-green-400' },
  github: { icon: '🐙', label: 'GitHub', color: 'bg-purple-500/20 text-purple-400' },
  azure_search: { icon: '☁️', label: 'Azure AI Search', color: 'bg-sky-500/20 text-sky-400' },
  file_upload: { icon: '📁', label: 'File Upload', color: 'bg-yellow-500/20 text-yellow-400' },
  url_crawl: { icon: '🌐', label: 'URL Crawl', color: 'bg-cyan-500/20 text-cyan-400' },
  agent_output: { icon: '🤖', label: 'Agent Output', color: 'bg-pink-500/20 text-pink-400' },
};

const statusConfig: Record<SyncStatus, { icon: React.ReactNode; label: string; color: string }> = {
  pending: { icon: <Clock className="h-4 w-4" />, label: 'Pending', color: 'text-gray-400' },
  in_progress: { icon: <RefreshCw className="h-4 w-4 animate-spin" />, label: 'Syncing', color: 'text-blue-400' },
  completed: { icon: <CheckCircle className="h-4 w-4" />, label: 'Synced', color: 'text-green-400' },
  failed: { icon: <XCircle className="h-4 w-4" />, label: 'Failed', color: 'text-red-400' },
  partial: { icon: <AlertCircle className="h-4 w-4" />, label: 'Partial', color: 'text-yellow-400' },
};

interface ConnectorManagerProps {
  projectId: string;
}

export function ConnectorManager({ projectId }: ConnectorManagerProps) {
  const [connectors, setConnectors] = useState<Connector[]>([]);
  const [loading, setLoading] = useState(true);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<'connectors' | 'upload' | 'crawl'>('connectors');

  const loadConnectors = useCallback(async () => {
    try {
      setLoading(true);
      const data = await listConnectors(projectId);
      setConnectors(data);
    } catch (error) {
      console.error('Failed to load connectors:', error);
      toast.error('Failed to load connectors', { description: 'Knowledge service may be unavailable.' });
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    loadConnectors();
  }, [loadConnectors]);

  return (
    <div className="space-y-6">
      <Tabs value={activeTab} onValueChange={(v: string) => setActiveTab(v as 'connectors' | 'upload' | 'crawl')}>
        <div className="flex items-center justify-between">
          <TabsList>
            <TabsTrigger value="connectors" className="data-[state=active]:bg-violet-600 data-[state=active]:text-white hover:bg-violet-500/20 transition-all">Connectors</TabsTrigger>
            <TabsTrigger value="upload" className="data-[state=active]:bg-violet-600 data-[state=active]:text-white hover:bg-violet-500/20 transition-all">
              <Upload className="h-4 w-4 mr-2" />
              Upload
            </TabsTrigger>
            <TabsTrigger value="crawl" className="data-[state=active]:bg-violet-600 data-[state=active]:text-white hover:bg-violet-500/20 transition-all">
              <Globe className="h-4 w-4 mr-2" />
              Crawl URLs
            </TabsTrigger>
          </TabsList>

          {activeTab === 'connectors' && (
            <div className="flex items-center gap-2">
              <Button variant="outline" size="icon" onClick={loadConnectors} className="border-violet-500/30 hover:bg-violet-500/20 hover:border-violet-500/50 transition-all">
                <RefreshCw className="h-4 w-4" />
              </Button>
              <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
                <DialogTrigger asChild>
                  <Button className="bg-violet-600 hover:bg-violet-500 text-white transition-all">
                    <Plus className="h-4 w-4 mr-2" />
                    Add Connector
                  </Button>
                </DialogTrigger>
                <AddConnectorDialog
                  projectId={projectId}
                  onCreated={() => {
                    setDialogOpen(false);
                    loadConnectors();
                  }}
                />
              </Dialog>
            </div>
          )}
        </div>

        <TabsContent value="connectors" className="mt-6">
          {loading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {[...Array(3)].map((_, i) => (
                <Skeleton key={i} className="h-40" />
              ))}
            </div>
          ) : connectors.length === 0 ? (
            <Card>
              <CardContent className="py-12 text-center text-muted-foreground">
                <Plus className="h-12 w-12 mx-auto mb-4 opacity-50" />
                <p className="text-lg font-medium">No Connectors</p>
                <p className="text-sm">Add a connector to sync data from external sources</p>
              </CardContent>
            </Card>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {connectors.map((connector) => (
                <ConnectorCard
                  key={connector.id}
                  connector={connector}
                  projectId={projectId}
                  onChanged={loadConnectors}
                  onSync={() => {
                    toast.info('Syncing connector...', { description: connector.name });
                    syncConnector(connector.id)
                      .then(() => { toast.success('Sync complete', { description: connector.name }); loadConnectors(); })
                      .catch(() => toast.error('Sync failed', { description: connector.name }));
                  }}
                  onDelete={() => {
                    deleteConnector(connector.id)
                      .then(() => { toast.success('Connector deleted', { description: connector.name }); loadConnectors(); })
                      .catch(() => toast.error('Failed to delete connector'));
                  }}
                />
              ))}
            </div>
          )}
        </TabsContent>

        <TabsContent value="upload" className="mt-6">
          <FileUploadPanel projectId={projectId} />
        </TabsContent>

        <TabsContent value="crawl" className="mt-6">
          <URLCrawlPanel projectId={projectId} />
        </TabsContent>
      </Tabs>
    </div>
  );
}

function ConnectorCard({
  connector,
  projectId,
  onSync,
  onDelete,
  onChanged,
}: {
  connector: Connector;
  projectId: string;
  onSync: () => void;
  onDelete: () => void;
  onChanged: () => void;
}) {
  const [editOpen, setEditOpen] = useState(false);
  const [renderedAt] = useState(() => Date.now());
  const config = connectorConfig[connector.connectorType];
  const status = connector.syncStatus ? statusConfig[connector.syncStatus] : null;
  const itemsCount = connector.itemsCount ?? 0;
  const isAzure = connector.connectorType === 'azure_search';
  const itemLabel = isAzure ? 'Indexed docs' : 'Documents';
  // Azure Search indexes are already chunked at index time — each indexed
  // document is itself a retrieval unit. For other connectors, estimate
  // ~4 chunks per document.
  const chunkLabel = isAzure ? 'Retrieval units' : 'Context chunks';
  const chunkValue = (() => {
    if (itemsCount <= 0) return '—';
    if (isAzure) return itemsCount.toLocaleString();
    return `~${(itemsCount * 4).toLocaleString()}`;
  })();

  // Human-friendly relative time for last sync
  const lastSyncRelative = (() => {
    if (!connector.lastSync) return null;
    const then = new Date(connector.lastSync).getTime();
    const diffMs = renderedAt - then;
    const mins = Math.floor(diffMs / 60_000);
    if (mins < 1) return 'Just now';
    if (mins < 60) return `${mins} min ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs} hr ago`;
    const days = Math.floor(hrs / 24);
    if (days < 30) return `${days} d ago`;
    return new Date(connector.lastSync).toLocaleDateString();
  })();

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="text-2xl">{config.icon}</span>
            <div>
              <CardTitle className="text-base">{connector.name}</CardTitle>
              <Badge className={config.color}>{config.label}</Badge>
            </div>
          </div>
          <Badge variant={connector.enabled ? 'default' : 'secondary'}>
            {connector.enabled ? 'Active' : 'Disabled'}
          </Badge>
        </div>
      </CardHeader>
      <CardContent>
        <div className="space-y-3">
          {/* Stats strip */}
          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-lg border border-violet-500/20 bg-violet-500/5 p-2.5">
              <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wide text-muted-foreground">
                <FileText className="h-3 w-3 text-violet-400" />
                {itemLabel}
              </div>
              <div className="mt-0.5 text-lg font-semibold text-foreground">
                {itemsCount.toLocaleString()}
              </div>
            </div>
            <div className="rounded-lg border border-sky-500/20 bg-sky-500/5 p-2.5">
              <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wide text-muted-foreground">
                <Database className="h-3 w-3 text-sky-400" />
                {chunkLabel}
              </div>
              <div className="mt-0.5 text-lg font-semibold text-foreground">
                {chunkValue}
              </div>
            </div>
          </div>

          {status && (
            <div className={`flex items-center gap-2 text-sm ${status.color}`}>
              {status.icon}
              <span>{status.label}</span>
              {lastSyncRelative && (
                <span className="ml-auto text-xs text-muted-foreground">
                  {lastSyncRelative}
                </span>
              )}
            </div>
          )}
          {!status && lastSyncRelative && (
            <p className="text-xs text-muted-foreground">Last sync: {lastSyncRelative}</p>
          )}

          <div className="flex items-center gap-2 pt-1">
            <Button variant="outline" size="sm" onClick={onSync} className="border-violet-500/30 hover:bg-violet-500/20 hover:border-violet-500/50 transition-all">
              <Play className="h-3 w-3 mr-1" />
              Sync
            </Button>
            <Dialog open={editOpen} onOpenChange={setEditOpen}>
              <DialogTrigger asChild>
                <Button variant="outline" size="sm" className="border-violet-500/30 hover:bg-violet-500/20 hover:border-violet-500/50 transition-all">
                  <Pencil className="h-3 w-3 mr-1" />
                  Edit
                </Button>
              </DialogTrigger>
              <ConnectorFormDialog
                projectId={projectId}
                existing={connector}
                onSaved={() => {
                  setEditOpen(false);
                  onChanged();
                }}
              />
            </Dialog>
            <Button variant="ghost" size="sm" onClick={onDelete} className="text-red-400 hover:text-red-300 hover:bg-red-500/20 transition-all">
              <Trash2 className="h-3 w-3" />
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

function AddConnectorDialog({
  projectId,
  onCreated,
}: {
  projectId: string;
  onCreated: () => void;
}) {
  return (
    <ConnectorFormDialog
      projectId={projectId}
      existing={null}
      onSaved={onCreated}
    />
  );
}

function ConnectorFormDialog({
  projectId,
  existing,
  onSaved,
}: {
  projectId: string;
  existing: Connector | null;
  onSaved: () => void;
}) {
  const isEdit = existing !== null;
  const [connectorType, setConnectorType] = useState<ConnectorType>(
    existing?.connectorType ?? 'jira',
  );
  const [name, setName] = useState(existing?.name ?? '');
  // Pre-fill credentials from existing connector. Secret fields come back
  // masked (e.g. "••••abcd") so the user sees the placeholder and can choose
  // to either rotate it or leave the masked value untouched.
  const initialCredentials = useMemo<Record<string, string>>(() => {
    if (!existing?.credentials) return {};
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(existing.credentials)) {
      if (typeof v === 'string') out[k] = v;
    }
    return out;
  }, [existing]);
  const [credentials, setCredentials] = useState<Record<string, string>>(initialCredentials);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ success: boolean; message: string } | null>(null);
  const [saving, setSaving] = useState(false);
  // JIRA specific state
  const [loadingIntegrations, setLoadingIntegrations] = useState(false);
  const [jiraIntegrations, setJiraIntegrations] = useState<Array<{ id: string; providerName: string; email: string; baseUrl: string; sourceConfigId: string }>>([]);
  const [selectedIntegrationId, setSelectedIntegrationId] = useState<string>('');
  const [loadingProjects, setLoadingProjects] = useState(false);
  const [jiraProjects, setJiraProjects] = useState<Array<{ key: string; name: string }>>([]);
  const [selectedProjectKey, setSelectedProjectKey] = useState<string>('');
  const [loadingSprints, setLoadingSprints] = useState(false);
  const [jiraSprints, setJiraSprints] = useState<Array<{ id: string; name: string; state: string }>>([]);
  const [sprintSelectionMode, setSprintSelectionMode] = useState<'all' | 'selected'>('all');
  const [selectedSprintIds, setSelectedSprintIds] = useState<string[]>([]);
  const [loadingConfluenceSpaces, setLoadingConfluenceSpaces] = useState(false);
  const [confluenceSpaces, setConfluenceSpaces] = useState<Array<{ id: string; key: string; name: string }>>([]);
  const [selectedConfluenceSpaceId, setSelectedConfluenceSpaceId] = useState<string>('');
  const [loadingConfluencePages, setLoadingConfluencePages] = useState(false);
  const [confluencePages, setConfluencePages] = useState<Array<{ id: string; title: string }>>([]);
  const [selectedConfluencePageIds, setSelectedConfluencePageIds] = useState<string[]>([]);
  
  // Load Atlassian integrations on mount
  useEffect(() => {
    if ((connectorType === 'jira' || connectorType === 'confluence') && !isEdit) {
      (async () => {
        try {
          setLoadingIntegrations(true);
          const sources = await getConnectedSources();
          const jiraIntegs = sources
            .filter((item) => item.id === 'jira' && Boolean(item.email) && Boolean(item.baseUrl) && Boolean(item.sourceConfigId))
            .map((item) => ({
              id: item.sourceConfigId!,
              providerName: item.name,
              email: item.email,
              baseUrl: item.baseUrl || '',
              sourceConfigId: item.sourceConfigId!,
            }));
          setJiraIntegrations(jiraIntegs);
        } catch (error) {
          console.error('Failed to load Atlassian integrations:', error);
          toast.error('Failed to load Atlassian integrations');
        } finally {
          setLoadingIntegrations(false);
        }
      })();
    }
  }, [connectorType, isEdit]);

  // Auto-select the first configured Atlassian integration (UI field removed)
  useEffect(() => {
    if ((connectorType !== 'jira' && connectorType !== 'confluence') || isEdit) return;
    if (!selectedIntegrationId && jiraIntegrations.length > 0) {
      setSelectedIntegrationId(jiraIntegrations[0].id);
    }
  }, [connectorType, isEdit, selectedIntegrationId, jiraIntegrations]);

  // Fetch Confluence spaces when integration is selected
  useEffect(() => {
    if (connectorType !== 'confluence' || !selectedIntegrationId) return;
    (async () => {
      try {
        setLoadingConfluenceSpaces(true);
        const selectedIntegration = jiraIntegrations.find((item) => item.id === selectedIntegrationId);
        if (!selectedIntegration) {
          setConfluenceSpaces([]);
          setSelectedConfluenceSpaceId('');
          return;
        }
        const spaces = await fetchConfluenceSpaces(selectedIntegration.sourceConfigId);
        setConfluenceSpaces(spaces);
        setSelectedConfluenceSpaceId(spaces.length > 0 ? spaces[0].id : '');
      } catch (error) {
        console.error('Failed to fetch Confluence spaces:', error);
        toast.error('Failed to fetch Confluence spaces');
        setConfluenceSpaces([]);
        setSelectedConfluenceSpaceId('');
      } finally {
        setLoadingConfluenceSpaces(false);
      }
    })();
  }, [connectorType, selectedIntegrationId, jiraIntegrations]);

  // Fetch Confluence pages when space changes
  useEffect(() => {
    if (connectorType !== 'confluence' || !selectedIntegrationId || !selectedConfluenceSpaceId) return;
    (async () => {
      try {
        setLoadingConfluencePages(true);
        const selectedIntegration = jiraIntegrations.find((item) => item.id === selectedIntegrationId);
        const selectedSpace = confluenceSpaces.find((space) => space.id === selectedConfluenceSpaceId);
        if (!selectedIntegration || !selectedSpace) {
          setConfluencePages([]);
          setSelectedConfluencePageIds([]);
          return;
        }
        const pages = await fetchConfluencePages({
          sourceConfigId: selectedIntegration.sourceConfigId,
          spaceId: selectedSpace.id,
          spaceKey: selectedSpace.key,
        });
        setConfluencePages(pages);
        setSelectedConfluencePageIds([]);
      } catch (error) {
        console.error('Failed to fetch Confluence pages:', error);
        toast.error('Failed to fetch Confluence pages');
        setConfluencePages([]);
        setSelectedConfluencePageIds([]);
      } finally {
        setLoadingConfluencePages(false);
      }
    })();
  }, [connectorType, selectedIntegrationId, selectedConfluenceSpaceId, jiraIntegrations, confluenceSpaces]);
  
  // Fetch JIRA spaces when integration is selected
  useEffect(() => {
    if (selectedIntegrationId && connectorType === 'jira') {
      (async () => {
        try {
          setLoadingProjects(true);
          const selectedIntegration = jiraIntegrations.find((item) => item.id === selectedIntegrationId);
          if (!selectedIntegration) {
            setJiraProjects([]);
            return;
          }
          const projects = await fetchJiraProjects(selectedIntegration.sourceConfigId);
          setJiraProjects(projects.map(p => ({ key: p.key, name: `${p.name} (${p.key})` })));
          setSelectedProjectKey('');
          setJiraSprints([]);
          setSelectedSprintIds([]);
        } catch (error) {
          console.error('Failed to fetch JIRA spaces:', error);
          toast.error('Failed to fetch JIRA spaces');
        } finally {
          setLoadingProjects(false);
        }
      })();
    }
  }, [selectedIntegrationId, connectorType, jiraIntegrations]);

  useEffect(() => {
    if (!selectedIntegrationId || connectorType !== 'jira' || !selectedProjectKey) {
      return;
    }

    (async () => {
      try {
        setLoadingSprints(true);
        const selectedIntegration = jiraIntegrations.find((item) => item.id === selectedIntegrationId);
        if (!selectedIntegration) {
          setJiraSprints([]);
          setSelectedSprintIds([]);
          return;
        }

        const sprints = await fetchJiraSprints(selectedIntegration.sourceConfigId, selectedProjectKey);

        setJiraSprints(sprints);
        setSelectedSprintIds([]);
      } catch (error) {
        console.error('Failed to fetch JIRA sprints:', error);
        toast.error('Failed to fetch JIRA sprints');
        setJiraSprints([]);
        setSelectedSprintIds([]);
      } finally {
        setLoadingSprints(false);
      }
    })();
  }, [selectedIntegrationId, connectorType, selectedProjectKey, jiraIntegrations]);

  const credentialFields: Record<ConnectorType, string[]> = {
    jira: ['server', 'email', 'apiToken'],
    confluence: ['server', 'email', 'apiToken'],
    github: ['token', 'baseUrl'],
    azure_search: ['endpoint', 'admin_key', 'index_name'],
    file_upload: [],
    url_crawl: [],
    agent_output: [],
  };

  const connectorNamePlaceholders: Record<ConnectorType, string> = {
    jira: 'My Jira Space',
    confluence: 'Confluence Space',
    github: 'GitHub Repository',
    azure_search: 'Azure AI Search Index',
    file_upload: 'Uploaded Documents',
    url_crawl: 'Website Crawl Source',
    agent_output: 'Agent Output Feed',
  };

  async function handleTest() {
    try {
      setTesting(true);
      setTestResult(null);
      const result = await testConnection(connectorType, credentials);
      setTestResult(result);
    } catch (error) {
      setTestResult({ success: false, message: String(error) });
    } finally {
      setTesting(false);
    }
  }

  async function handleSave() {
    try {
      setSaving(true);
      if (isEdit && existing) {
        // Only send credentials the user changed. Skip masked values (they
        // contain "•" placeholders from the backend) and skip values that
        // match what we initially loaded — those weren't edited.
        const changedCreds: Record<string, string> = {};
        for (const [k, v] of Object.entries(credentials)) {
          if (!v) continue;
          if (v.includes('\u2022')) continue; // masked, unchanged
          if (v === initialCredentials[k]) continue;
          changedCreds[k] = v;
        }
        await updateConnector(existing.id, {
          name,
          credentials: Object.keys(changedCreds).length > 0 ? changedCreds : undefined,
        });
        toast.success('Connector updated', { description: name });
      } else {
        // For JIRA/Confluence, use Integration details; for others, use manual credentials
        if (connectorType === 'jira') {
          const selectedIntegration = jiraIntegrations.find((item) => item.id === selectedIntegrationId);
          if (!selectedIntegration) {
            throw new Error('No JIRA integration configured');
          }
          if (!selectedProjectKey) {
            throw new Error('Please select a JIRA space');
          }
          await createConnector({
            projectId,
            connectorType,
            name,
            credentials: {
              server: selectedIntegration.baseUrl,
              email: selectedIntegration.email,
            },
            filters: {
              projectKeys: [selectedProjectKey],
              sprintIds: sprintSelectionMode === 'all' ? ['all'] : selectedSprintIds,
            },
          });
        } else if (connectorType === 'confluence') {
          const selectedIntegration = jiraIntegrations.find((item) => item.id === selectedIntegrationId);
          if (!selectedIntegration) {
            throw new Error('No Atlassian integration configured');
          }
          const selectedSpace = confluenceSpaces.find((space) => space.id === selectedConfluenceSpaceId);
          if (!selectedSpace) {
            throw new Error('Please select a Confluence space');
          }
          if (selectedConfluencePageIds.length === 0) {
            throw new Error('Please select one or more Confluence pages');
          }

          await createConnector({
            projectId,
            connectorType,
            name,
            credentials: {
              server: selectedIntegration.baseUrl,
              email: selectedIntegration.email,
            },
            filters: {
              spaceKeys: [selectedSpace.key],
              pageIds: selectedConfluencePageIds,
            },
          });
        } else {
          await createConnector({
            projectId,
            connectorType,
            name,
            credentials,
          });
        }
        toast.success('Connector created', { description: `${name || connectorType} added successfully.` });
      }
      onSaved();
    } catch (error) {
      console.error('Failed to save connector:', error);
      toast.error(isEdit ? 'Failed to update connector' : 'Failed to create connector', {
        description: error instanceof Error ? error.message : 'Please try again.',
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <DialogContent className="max-w-md">
      <DialogHeader>
        <DialogTitle>{isEdit ? 'Edit Connector' : 'Add Connector'}</DialogTitle>
        <DialogDescription>
          {isEdit
            ? 'Update the connector name or rotate credentials. Leave credential fields blank to keep existing values.'
            : 'Connect an external data source to sync into the knowledge base.'}
        </DialogDescription>
      </DialogHeader>

      <div className="grid gap-4 py-4">
        <div className="grid gap-2">
          <Label>Connector Type</Label>
          <Select
            value={connectorType}
            onValueChange={(v) => {
              setConnectorType(v as ConnectorType);
              setCredentials({});
              setSelectedProjectKey('');
              setJiraSprints([]);
              setSelectedSprintIds([]);
              setSprintSelectionMode('all');
              setConfluenceSpaces([]);
              setSelectedConfluenceSpaceId('');
              setConfluencePages([]);
              setSelectedConfluencePageIds([]);
              setTestResult(null);
            }}
            disabled={isEdit}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Object.entries(connectorConfig).map(([type, config]) => (
                <SelectItem key={type} value={type}>
                  <span className="flex items-center gap-2">
                    <span>{config.icon}</span>
                    <span>{config.label}</span>
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="grid gap-2">
          <Label>Name</Label>
          <Input
            placeholder={connectorNamePlaceholders[connectorType]}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </div>

        {/* JIRA-specific UI: Project Selection */}
        {connectorType === 'jira' && !isEdit && (
          <>
            {loadingIntegrations ? (
              <div className="flex items-center justify-center p-8">
                <Loader2 className="h-4 w-4 animate-spin text-gray-400" />
              </div>
            ) : jiraIntegrations.length === 0 ? (
              <div className="text-sm text-gray-500 p-2 border border-dashed rounded">
                No JIRA integrations found. Please configure one in Integration settings.
              </div>
            ) : selectedIntegrationId ? (
              <div className="grid gap-2">
                <Label>JIRA Space</Label>
                {loadingProjects ? (
                  <div className="flex items-center justify-center p-8">
                    <Loader2 className="h-4 w-4 animate-spin text-gray-400" />
                  </div>
                ) : jiraProjects.length === 0 ? (
                  <div className="text-sm text-gray-500 p-2 border border-dashed rounded">
                    No projects available for this integration.
                  </div>
                ) : (
                  <Select value={selectedProjectKey} onValueChange={setSelectedProjectKey}>
                    <SelectTrigger>
                      <SelectValue placeholder="Select a JIRA space..." />
                    </SelectTrigger>
                    <SelectContent>
                      {jiraProjects.map((project) => (
                        <SelectItem key={project.key} value={project.key}>
                          {project.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              </div>
            ) : null}

            {selectedIntegrationId && selectedProjectKey ? (
              <div className="grid gap-2">
                <Label>Sprint Scope</Label>
                <Select value={sprintSelectionMode} onValueChange={(v) => setSprintSelectionMode(v as 'all' | 'selected')}>
                  <SelectTrigger>
                    <SelectValue placeholder="Select sprint scope..." />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Sprints</SelectItem>
                    <SelectItem value="selected">Choose Specific Sprints</SelectItem>
                  </SelectContent>
                </Select>

                {sprintSelectionMode === 'selected' && (
                  <>
                    {loadingSprints ? (
                      <div className="flex items-center justify-center p-8">
                        <Loader2 className="h-4 w-4 animate-spin text-gray-400" />
                      </div>
                    ) : jiraSprints.length === 0 ? (
                      <div className="text-sm text-gray-500 p-2 border border-dashed rounded">
                        No sprints available for this project.
                      </div>
                    ) : (
                      <select
                        multiple
                        value={selectedSprintIds}
                        onChange={(e) => {
                          const values = Array.from(e.target.selectedOptions).map((option) => option.value);
                          setSelectedSprintIds(values);
                        }}
                        className="min-h-[140px] w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                      >
                        {jiraSprints.map((sprint) => (
                          <option key={sprint.id} value={sprint.id}>
                            {sprint.name} ({sprint.state})
                          </option>
                        ))}
                      </select>
                    )}
                    <p className="text-xs text-gray-500">Hold Command (⌘) to select multiple sprints.</p>
                  </>
                )}
              </div>
            ) : null}

            {jiraIntegrations.length > 0 && (
              <div className="text-xs text-gray-500">
                Using your configured JIRA integration.
              </div>
            )}
          </>
        )}

        {/* Confluence-specific UI: Page Selection */}
        {connectorType === 'confluence' && !isEdit && (
          <>
            {loadingIntegrations ? (
              <div className="flex items-center justify-center p-8">
                <Loader2 className="h-4 w-4 animate-spin text-gray-400" />
              </div>
            ) : jiraIntegrations.length === 0 ? (
              <div className="text-sm text-gray-500 p-2 border border-dashed rounded">
                No Atlassian integrations found. Please configure one in Integration settings.
              </div>
            ) : (
              <>
                <div className="grid gap-2">
                  <Label>Confluence Space</Label>
                  {loadingConfluenceSpaces ? (
                    <div className="flex items-center justify-center p-8">
                      <Loader2 className="h-4 w-4 animate-spin text-gray-400" />
                    </div>
                  ) : confluenceSpaces.length === 0 ? (
                    <div className="text-sm text-gray-500 p-2 border border-dashed rounded">
                      No Confluence spaces available for this integration.
                    </div>
                  ) : (
                    <Select value={selectedConfluenceSpaceId} onValueChange={(v) => setSelectedConfluenceSpaceId(v)}>
                      <SelectTrigger>
                        <SelectValue placeholder="Select a Confluence space..." />
                      </SelectTrigger>
                      <SelectContent>
                        {confluenceSpaces.map((space) => (
                          <SelectItem key={space.id} value={space.id}>
                            {space.name} ({space.key})
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                </div>

                {selectedConfluenceSpaceId && (
                  <div className="grid gap-2">
                    <Label>Confluence Pages</Label>
                    {loadingConfluencePages ? (
                      <div className="flex items-center justify-center p-8">
                        <Loader2 className="h-4 w-4 animate-spin text-gray-400" />
                      </div>
                    ) : confluencePages.length === 0 ? (
                      <div className="text-sm text-gray-500 p-2 border border-dashed rounded">
                        No pages available in this space.
                      </div>
                    ) : (
                      <select
                        multiple
                        value={selectedConfluencePageIds}
                        onChange={(e) => {
                          const values = Array.from(e.target.selectedOptions).map((option) => option.value);
                          setSelectedConfluencePageIds(values);
                        }}
                        className="min-h-[160px] w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                      >
                        {confluencePages.map((page) => (
                          <option key={page.id} value={page.id}>
                            {page.title}
                          </option>
                        ))}
                      </select>
                    )}
                    <p className="text-xs text-gray-500">
                      Hold Command (⌘) to select multiple pages.
                    </p>
                  </div>
                )}
              </>
            )}

            {jiraIntegrations.length > 0 && (
              <div className="text-xs text-gray-500">
                Using your configured Atlassian integration.
              </div>
            )}
          </>
        )}

        {/* Non-JIRA/Confluence or edit mode: Show credential fields */}
        {((connectorType !== 'jira' && connectorType !== 'confluence') || isEdit) &&
          credentialFields[connectorType].map((field) => (
            <div key={field} className="grid gap-2">
              <Label className="capitalize">{field.replace(/_/g, ' ').replace(/([A-Z])/g, ' $1').trim()}</Label>
              <Input
                type={field.includes('token') || field.includes('Token') || field.toLowerCase().includes('key') ? 'password' : 'text'}
                placeholder={isEdit ? 'Leave blank to keep existing' : `Enter ${field}`}
                value={credentials[field] || ''}
                onChange={(e) =>
                  setCredentials({ ...credentials, [field]: e.target.value })
                }
              />
            </div>
          ))}

        {testResult && (
          <div
            className={`p-3 rounded text-sm ${
              testResult.success
                ? 'bg-green-500/20 text-green-400'
                : 'bg-red-500/20 text-red-400'
            }`}
          >
            {testResult.success ? (
              <CheckCircle className="h-4 w-4 inline mr-2" />
            ) : (
              <XCircle className="h-4 w-4 inline mr-2" />
            )}
            {testResult.message}
          </div>
        )}
      </div>

      <DialogFooter>
        {/* Test button only for non-JIRA/Confluence or edit mode */}
        {((connectorType !== 'jira' && connectorType !== 'confluence') || isEdit) && (
          <Button
            variant="outline"
            onClick={handleTest}
            disabled={testing || Object.keys(credentials).length === 0}
            className="border-violet-500/30 hover:bg-violet-500/20 hover:border-violet-500/50 transition-all"
          >
            {testing ? 'Testing...' : 'Test Connection'}
          </Button>
        )}
        <Button onClick={handleSave} disabled={saving || !name || ((connectorType === 'jira' || connectorType === 'confluence') && !isEdit && !selectedIntegrationId) || (connectorType === 'jira' && !isEdit && !selectedProjectKey) || (connectorType === 'jira' && !isEdit && sprintSelectionMode === 'selected' && selectedSprintIds.length === 0) || (connectorType === 'confluence' && !isEdit && (!selectedConfluenceSpaceId || selectedConfluencePageIds.length === 0))} className="bg-violet-600 hover:bg-violet-500 text-white transition-all">
          {saving ? (isEdit ? 'Saving...' : 'Creating...') : (isEdit ? 'Save' : 'Create')}
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}

function FileUploadPanel({ projectId }: { projectId: string }) {
  const [files, setFiles] = useState<File[]>([]);
  const [uploading, setUploading] = useState(false);
  const [results, setResults] = useState<{ file: string; success: boolean; message: string }[]>([]);

  // Document Understanding Model — same picker used in CaseGeni / DeepSpeci.
  // useLlmExtraction is ON by default when at least one provider is configured.
  const defaultPicker = getDefaultLLMPickerValue();
  const [useLlmExtraction, setUseLlmExtraction] = useState<boolean>(!!defaultPicker);
  const [llmPicker, setLlmPicker] = useState<LLMPickerValue>(
    defaultPicker ?? { providerId: '', model: '', temperature: 1 },
  );
  const [showLlmSettings, setShowLlmSettings] = useState(false);
  const [isPaymentsDomain, setIsPaymentsDomain] = useState(false);
  const settingsRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (settingsRef.current && !settingsRef.current.contains(e.target as Node)) {
        setShowLlmSettings(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  async function handleUpload() {
    if (files.length === 0) return;

    setUploading(true);
    const newResults: typeof results = [];

    const useLlm = useLlmExtraction && !!llmPicker.providerId && !!llmPicker.model;

    for (const file of files) {
      try {
        const result = await uploadFile(projectId, file, {
          ...(useLlm ? {
            documentLlmProvider: llmPicker.providerId,
            documentLlmModel: llmPicker.model,
            extractionMode: 'llm-assisted' as const,
          } : { extractionMode: 'native' as const }),
          documentDomain: isPaymentsDomain ? 'payments' : 'general',
        });
        let msg = `Indexed ${result.chunksStored} chunk${result.chunksStored !== 1 ? 's' : ''} for search`;
        if (result.chunksSkipped > 0) msg += ` (${result.chunksSkipped} duplicate${result.chunksSkipped !== 1 ? 's' : ''} skipped)`;
        if (result.documentLlmModel) msg += ` · LLM: ${result.documentLlmModel}`;
        newResults.push({ file: file.name, success: true, message: msg });
      } catch (error) {
        newResults.push({ file: file.name, success: false, message: error instanceof Error ? error.message : String(error) });
      }
    }
    setFiles([]);

    setResults(newResults);
    setUploading(false);

    const successCount = newResults.filter(r => r.success).length;
    const failCount = newResults.filter(r => !r.success).length;
    if (failCount > 0 && successCount === 0) {
      toast.error('Upload failed', { description: newResults.find(r => !r.success)?.message });
    } else if (failCount > 0) {
      toast.warning(`${successCount} uploaded, ${failCount} failed`, { description: 'Check results below for details.' });
    } else {
      toast.success(`${successCount} file${successCount !== 1 ? 's' : ''} uploaded`, { description: 'Documents chunked and indexed for search.' });
    }
  }

  return (
    <Card className="overflow-hidden">
      <CardHeader className="pb-3">
        <div className="flex items-start gap-3">
          <div className="p-2 rounded-lg bg-violet-500/10 shrink-0 mt-0.5">
            <Upload className="h-5 w-5 text-violet-400" />
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center justify-between gap-3">
              <CardTitle>Upload Files</CardTitle>
              <div className="flex items-center gap-2 shrink-0">
                <label
                  className="text-xs text-muted-foreground cursor-pointer select-none"
                  title="Enable for Payments & Banking BRDs (ISO 20022, ACH, DebiCheck). Leave OFF for all other document types."
                  onClick={() => setIsPaymentsDomain((v) => !v)}
                >
                  Payments
                </label>
                <Switch
                  checked={isPaymentsDomain}
                  onCheckedChange={setIsPaymentsDomain}
                  aria-label="Enable payments domain chunking"
                />
                <label className="text-xs text-muted-foreground cursor-pointer select-none" onClick={() => { setUseLlmExtraction((v) => { if (v) setShowLlmSettings(false); return !v; }); }}>
                  AI Understanding
                </label>
                <Switch
                  checked={useLlmExtraction}
                  onCheckedChange={(v) => { setUseLlmExtraction(v); if (!v) setShowLlmSettings(false); }}
                  aria-label="Enable AI document understanding"
                />
                {useLlmExtraction && (
                  <div className="relative" ref={settingsRef}>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setShowLlmSettings((v) => !v)}
                      className="gap-1.5"
                    >
                      <LLMStatusDot providerId={llmPicker.providerId} model={llmPicker.model} />
                      <span className="hidden sm:inline text-xs">{llmPicker.model || 'Select model'}</span>
                      <ChevronDown className="w-3 h-3" />
                    </Button>
                    {showLlmSettings && (
                      <div className="absolute right-0 top-full mt-2 w-72 rounded-xl border border-border bg-card shadow-lg z-50 p-4 space-y-4">
                        <div className="flex items-center gap-2 pb-2 border-b border-border">
                          <Settings2 className="w-4 h-4 text-muted-foreground" />
                          <span className="text-sm font-medium">AI Settings</span>
                        </div>
                        <LLMProviderModelPicker value={llmPicker} onChange={setLlmPicker} includeEvalModels />
                        <p className="text-[10px] text-muted-foreground pt-2 border-t border-border">
                          LLM will clean and structure extracted text before chunking.
                        </p>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
            <CardDescription className="mt-1">
              Chunk and index documents for semantic search in the Knowledge Base.
            </CardDescription>
            <div className="flex flex-wrap gap-1.5 mt-2">
              {['PDF', 'DOCX', 'XLSX', 'PPTX', 'MD', 'TXT', 'CSV'].map((fmt) => (
                <span key={fmt} className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-medium bg-muted text-muted-foreground border border-border">
                  {fmt}
                </span>
              ))}
            </div>
          </div>
        </div>
      </CardHeader>

      <CardContent className="space-y-5">

        {/* Drop zone */}
        <div
          className={`relative rounded-xl border-2 border-dashed transition-all duration-200 cursor-pointer group ${
            files.length > 0
              ? 'border-violet-500/50 bg-violet-500/5'
              : 'border-border hover:border-violet-500/40 hover:bg-violet-500/5'
          }`}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            setFiles((prev) => [...prev, ...Array.from(e.dataTransfer.files)]);
          }}
          onClick={() => document.getElementById('kb-file-input')?.click()}
        >
          <div className="flex flex-col items-center justify-center gap-2 py-10 px-4 text-center">
            <div className={`p-3 rounded-full transition-colors ${
              files.length > 0 ? 'bg-violet-500/20' : 'bg-muted group-hover:bg-violet-500/10'
            }`}>
              <Upload className={`h-6 w-6 transition-colors ${
                files.length > 0 ? 'text-violet-400' : 'text-muted-foreground group-hover:text-violet-400'
              }`} />
            </div>
            <div>
              <p className="text-sm font-medium">
                {files.length > 0
                  ? `${files.length} file${files.length !== 1 ? 's' : ''} ready`
                  : 'Drop files here'}
              </p>
              <p className="text-xs text-muted-foreground mt-0.5">
                {files.length > 0
                  ? 'Drop more to add, or click to browse'
                  : 'or click to browse your computer'}
              </p>
            </div>
          </div>
          <input
            id="kb-file-input"
            type="file"
            multiple
            className="hidden"
            onChange={(e) => setFiles((prev) => [...prev, ...Array.from(e.target.files || [])])}
          />
        </div>

        {/* File queue */}
        {files.length > 0 && (
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
                {files.length} file{files.length !== 1 ? 's' : ''} queued
              </p>
              <button
                onClick={() => setFiles([])}
                className="text-xs text-muted-foreground hover:text-destructive transition-colors"
              >
                Clear all
              </button>
            </div>

            <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
              {files.map((file, i) => (
                <div
                  key={i}
                  className="flex items-center gap-3 p-2.5 rounded-lg bg-muted/50 border border-border/50 group/item"
                >
                  <div className="p-1.5 rounded-md bg-background shrink-0">
                    <FileTypeIcon file={file} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm truncate font-medium">{file.name}</p>
                    <p className="text-xs text-muted-foreground">{formatFileSize(file.size)}</p>
                  </div>
                  <button
                    onClick={(e) => { e.stopPropagation(); setFiles((prev) => prev.filter((_, j) => j !== i)); }}
                    className="opacity-0 group-hover/item:opacity-100 transition-opacity p-1 rounded hover:bg-destructive/10 hover:text-destructive text-muted-foreground"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>

            <Button
              onClick={handleUpload}
              disabled={uploading}
              className="w-full bg-violet-600 hover:bg-violet-500 text-white gap-2 transition-all"
            >
              {uploading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Processing {files.length > 1 ? `${files.length} files` : 'file'}…
                </>
              ) : (
                <>
                  <Upload className="h-4 w-4" />
                  Upload {files.length} file{files.length !== 1 ? 's' : ''}
                </>
              )}
            </Button>
          </div>
        )}

        {/* Results */}
        {results.length > 0 && (
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">Results</p>
              <button
                onClick={() => setResults([])}
                className="text-xs text-muted-foreground hover:text-foreground transition-colors"
              >
                Dismiss
              </button>
            </div>
            <div className="space-y-1.5">
              {results.map((result, i) => (
                <div
                  key={i}
                  className={`flex items-start gap-3 p-3 rounded-lg text-sm border ${
                    result.success
                      ? 'bg-green-500/10 border-green-500/20'
                      : 'bg-red-500/10 border-red-500/20'
                  }`}
                >
                  <div className="shrink-0 mt-0.5">
                    {result.success
                      ? <CheckCircle className="h-4 w-4 text-green-400" />
                      : <XCircle className="h-4 w-4 text-red-400" />}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className={`font-medium truncate ${
                      result.success ? 'text-green-300' : 'text-red-300'
                    }`}>{result.file}</p>
                    <p className="text-xs text-muted-foreground mt-0.5">{result.message}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

      </CardContent>
    </Card>
  );
}

// ── File upload helpers ───────────────────────────────────────────────────────

function FileTypeIcon({ file }: { file: File }) {
  const ext = file.name.split('.').pop()?.toLowerCase();
  switch (ext) {
    case 'pdf':   return <FileText className="h-4 w-4 text-red-400" />;
    case 'docx':
    case 'doc':   return <FileText className="h-4 w-4 text-blue-400" />;
    case 'xlsx':
    case 'xls':
    case 'csv':   return <FileText className="h-4 w-4 text-green-400" />;
    case 'pptx':
    case 'ppt':   return <FileText className="h-4 w-4 text-orange-400" />;
    case 'md':    return <FileText className="h-4 w-4 text-violet-400" />;
    default:      return <FileText className="h-4 w-4 text-muted-foreground" />;
  }
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function URLCrawlPanel({ projectId }: { projectId: string }) {
  const [urls, setUrls] = useState('');
  const [maxDepth, setMaxDepth] = useState(1);
  const [maxPages, setMaxPages] = useState(10);
  const [crawling, setCrawling] = useState(false);
  const [result, setResult] = useState<{
    success: boolean;
    itemsCrawled: number;
    itemsStored: number;
    itemsSkipped: number;
    totalChunks: number;
  } | null>(null);

  async function handleCrawl() {
    const urlList = urls.split('\n').map(u => u.trim()).filter(Boolean);
    if (urlList.length === 0) return;

    setCrawling(true);
    try {
      const res = await crawlUrls(projectId, urlList, { maxDepth, maxPages });
      setResult(res);
      if (res.itemsStored === 0 && res.itemsCrawled > 0) {
        toast.info('Crawl completed', {
          description: 'Pages were crawled, but no new content was inserted because matching chunks already existed.',
        });
      } else {
        let description = `Stored ${res.itemsStored} chunk${res.itemsStored !== 1 ? 's' : ''} in the knowledge base.`;
        if (res.itemsSkipped > 0) {
          description += ` ${res.itemsSkipped} duplicate chunk${res.itemsSkipped !== 1 ? 's' : ''} skipped.`;
        }
        toast.success('Crawl completed', { description });
      }
    } catch (error) {
      console.error('Crawl failed:', error);
      toast.error('Crawl failed', {
        description: error instanceof Error ? error.message : 'Unable to crawl the provided URLs.',
      });
    } finally {
      setCrawling(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Crawl URLs</CardTitle>
        <CardDescription>
          Extract content from web pages and add to the knowledge base.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-2">
          <Label>URLs (one per line)</Label>
          <textarea
            className="min-h-[100px] w-full rounded-md border bg-background px-3 py-2 text-sm"
            placeholder="https://docs.example.com/api&#10;https://wiki.example.com/overview"
            value={urls}
            onChange={(e) => setUrls(e.target.value)}
          />
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div className="grid gap-2">
            <Label>Max Depth</Label>
            <Input
              type="number"
              min={0}
              max={5}
              value={maxDepth}
              onChange={(e) => setMaxDepth(Number(e.target.value))}
            />
          </div>
          <div className="grid gap-2">
            <Label>Max Pages</Label>
            <Input
              type="number"
              min={1}
              max={100}
              value={maxPages}
              onChange={(e) => setMaxPages(Number(e.target.value))}
            />
          </div>
        </div>

        <Button onClick={handleCrawl} disabled={crawling} className="bg-violet-600 hover:bg-violet-500 text-white transition-all">
          {crawling ? 'Crawling...' : 'Start Crawl'}
        </Button>

        {result && (
          <div className="p-3 rounded bg-green-500/20 text-green-400">
            <CheckCircle className="h-4 w-4 inline mr-2" />
            Crawled {result.itemsCrawled} page{result.itemsCrawled !== 1 ? 's' : ''}, stored {result.itemsStored} chunk{result.itemsStored !== 1 ? 's' : ''}
            {result.itemsSkipped > 0 ? `, skipped ${result.itemsSkipped} duplicate chunk${result.itemsSkipped !== 1 ? 's' : ''}` : ''}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
