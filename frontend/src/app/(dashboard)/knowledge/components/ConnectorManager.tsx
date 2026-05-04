'use client';

/**
 * Connector Manager Component
 * 
 * Manage data source connectors (Jira, Confluence, GitHub, etc.)
 */

import { useState, useEffect, useCallback } from 'react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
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
import { ScrollArea } from '@/components/ui/scroll-area';
import { Skeleton } from '@/components/ui/skeleton';
import { toast } from 'sonner';
import { FilePathInput, FilePathModeToggle } from '@/components/ui/file-path-input';
import {
  Plus,
  RefreshCw,
  Trash2,
  Play,
  CheckCircle,
  X,
  XCircle,
  Clock,
  AlertCircle,
  Upload,
  Globe,
} from 'lucide-react';
import {
  listConnectors,
  createConnector,
  syncConnector,
  deleteConnector,
  testConnection,
  uploadFile,
  uploadFilePath,
  crawlUrls,
} from '../api';
import type { Connector, ConnectorType, SyncStatus, CreateConnectorRequest } from '../types';

// Connector type icons and colors
const connectorConfig: Record<ConnectorType, { icon: string; label: string; color: string }> = {
  jira: { icon: '🎫', label: 'Jira', color: 'bg-blue-500/20 text-blue-400' },
  confluence: { icon: '📄', label: 'Confluence', color: 'bg-green-500/20 text-green-400' },
  github: { icon: '🐙', label: 'GitHub', color: 'bg-purple-500/20 text-purple-400' },
  file_upload: { icon: '📁', label: 'File Upload', color: 'bg-yellow-500/20 text-yellow-400' },
  url_crawl: { icon: '🌐', label: 'URL Crawl', color: 'bg-cyan-500/20 text-cyan-400' },
  agent_output: { icon: '🤖', label: 'Agent Output', color: 'bg-pink-500/20 text-pink-400' },
};

const statusConfig: Record<SyncStatus, { icon: React.ReactNode; label: string; color: string }> = {
  pending: { icon: <Clock className="h-4 w-4" />, label: 'Pending', color: 'text-gray-400' },
  in_progress: { icon: <RefreshCw className="h-4 w-4 animate-spin" />, label: 'Syncing', color: 'text-blue-400' },
  completed: { icon: <CheckCircle className="h-4 w-4" />, label: 'Completed', color: 'text-green-400' },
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
  onSync,
  onDelete,
}: {
  connector: Connector;
  onSync: () => void;
  onDelete: () => void;
}) {
  const config = connectorConfig[connector.connectorType];
  const status = connector.syncStatus ? statusConfig[connector.syncStatus] : null;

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
          {status && (
            <div className={`flex items-center gap-2 text-sm ${status.color}`}>
              {status.icon}
              <span>{status.label}</span>
            </div>
          )}
          {connector.lastSync && (
            <p className="text-xs text-muted-foreground">
              Last sync: {new Date(connector.lastSync).toLocaleString()}
            </p>
          )}
          <div className="flex items-center gap-2 pt-2">
            <Button variant="outline" size="sm" onClick={onSync} className="border-violet-500/30 hover:bg-violet-500/20 hover:border-violet-500/50 transition-all">
              <Play className="h-3 w-3 mr-1" />
              Sync
            </Button>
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
  const [connectorType, setConnectorType] = useState<ConnectorType>('jira');
  const [name, setName] = useState('');
  const [credentials, setCredentials] = useState<Record<string, string>>({});
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ success: boolean; message: string } | null>(null);
  const [creating, setCreating] = useState(false);

  const credentialFields: Record<ConnectorType, string[]> = {
    jira: ['server', 'email', 'apiToken'],
    confluence: ['server', 'email', 'apiToken'],
    github: ['token', 'baseUrl'],
    file_upload: [],
    url_crawl: [],
    agent_output: [],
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

  async function handleCreate() {
    try {
      setCreating(true);
      await createConnector({
        projectId,
        connectorType,
        name,
        credentials,
      });
      toast.success('Connector created', { description: `${name || connectorType} added successfully.` });
      onCreated();
    } catch (error) {
      console.error('Failed to create connector:', error);
      toast.error('Failed to create connector', { description: error instanceof Error ? error.message : 'Please try again.' });
    } finally {
      setCreating(false);
    }
  }

  return (
    <DialogContent className="max-w-md">
      <DialogHeader>
        <DialogTitle>Add Connector</DialogTitle>
        <DialogDescription>
          Connect an external data source to sync into the knowledge base.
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
              setTestResult(null);
            }}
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
            placeholder="My Jira Project"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </div>

        {credentialFields[connectorType].map((field) => (
          <div key={field} className="grid gap-2">
            <Label className="capitalize">{field.replace(/([A-Z])/g, ' $1').trim()}</Label>
            <Input
              type={field.includes('token') || field.includes('Token') ? 'password' : 'text'}
              placeholder={`Enter ${field}`}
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
        <Button variant="outline" onClick={handleTest} disabled={testing} className="border-violet-500/30 hover:bg-violet-500/20 hover:border-violet-500/50 transition-all">
          {testing ? 'Testing...' : 'Test Connection'}
        </Button>
        <Button onClick={handleCreate} disabled={creating || !name} className="bg-violet-600 hover:bg-violet-500 text-white transition-all">
          {creating ? 'Creating...' : 'Create'}
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}

function FileUploadPanel({ projectId }: { projectId: string }) {
  const [files, setFiles] = useState<File[]>([]);
  const [filePaths, setFilePaths] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [results, setResults] = useState<{ file: string; success: boolean; message: string }[]>([]);
  const [filePathMode, setFilePathMode] = useState(false);

  async function handleUpload() {
    if (filePathMode ? filePaths.length === 0 : files.length === 0) return;

    setUploading(true);
    const newResults: typeof results = [];

    if (filePathMode) {
      // Use proxy BFF for each file path
      for (const p of filePaths) {
        try {
          const result = await uploadFilePath(projectId, p);
          const fileName = p.split('/').pop() || p;
          const chunks = (result as any).chunksStored ?? 0;
          const skipped = (result as any).chunksSkipped ?? 0;
          let msg = `Indexed ${chunks} chunk${chunks !== 1 ? 's' : ''} for search`;
          if (skipped > 0) msg += ` (${skipped} duplicate${skipped !== 1 ? 's' : ''} skipped)`;
          newResults.push({ file: fileName, success: true, message: msg });
        } catch (error) {
          newResults.push({ file: p.split('/').pop() || p, success: false, message: error instanceof Error ? error.message : String(error) });
        }
      }
      setFilePaths([]);
    } else {
      for (const file of files) {
        try {
          const result = await uploadFile(projectId, file);
          let msg = `Indexed ${result.chunksStored} chunk${result.chunksStored !== 1 ? 's' : ''} for search`;
          if (result.chunksSkipped > 0) msg += ` (${result.chunksSkipped} duplicate${result.chunksSkipped !== 1 ? 's' : ''} skipped)`;
          newResults.push({ file: file.name, success: true, message: msg });
        } catch (error) {
          newResults.push({ file: file.name, success: false, message: error instanceof Error ? error.message : String(error) });
        }
      }
      setFiles([]);
    }

    setResults(newResults);
    setUploading(false);

    // Show summary toast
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
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <div>
            <CardTitle>Upload Files</CardTitle>
            <CardDescription>
              Upload documents to extract and index into the knowledge base.
              Supports PDF, DOCX, Excel, Markdown, and text files.
            </CardDescription>
          </div>
          <FilePathModeToggle enabled={filePathMode} onToggle={setFilePathMode} />
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {filePathMode ? (
          <div className="space-y-3">
            <FilePathInput
              onPathCollected={(p) => setFilePaths((prev) => [...prev, p])}
              placeholder="/path/to/document.pdf"
            />
          </div>
        ) : (
          <div
            className="border-2 border-dashed rounded-lg p-8 text-center cursor-pointer hover:border-primary/50 transition-colors"
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              setFiles([...files, ...Array.from(e.dataTransfer.files)]);
            }}
            onClick={() => document.getElementById('file-input')?.click()}
          >
            <Upload className="h-10 w-10 mx-auto text-muted-foreground mb-4" />
            <p>Drag & drop files here, or click to browse</p>
            <input
              id="file-input"
              type="file"
              multiple
              className="hidden"
              onChange={(e) => setFiles([...files, ...Array.from(e.target.files || [])])}
            />
          </div>
        )}

        {(filePathMode ? filePaths.length > 0 : files.length > 0) && (
          <div className="space-y-2">
            <Label>Selected Files ({filePathMode ? filePaths.length : files.length})</Label>
            <ul className="space-y-1">
              {filePathMode
                ? filePaths.map((p, i) => (
                    <li key={i} className="text-sm text-muted-foreground flex items-center justify-between">
                      <span>{p.split('/').pop()}</span>
                      <button type="button" onClick={() => setFilePaths((prev) => prev.filter((_, j) => j !== i))} className="text-xs text-muted-foreground hover:text-destructive">
                        <X className="w-3 h-3" />
                      </button>
                    </li>
                  ))
                : files.map((file, i) => (
                    <li key={i} className="text-sm text-muted-foreground">
                      {file.name} ({(file.size / 1024).toFixed(1)} KB)
                    </li>
                  ))}
            </ul>
            <Button onClick={handleUpload} disabled={uploading} className="bg-violet-600 hover:bg-violet-500 text-white transition-all">
              {uploading ? 'Uploading...' : 'Upload All'}
            </Button>
          </div>
        )}

        {results.length > 0 && (
          <div className="space-y-2">
            <Label>Results</Label>
            {results.map((result, i) => (
              <div
                key={i}
                className={`p-2 rounded text-sm ${
                  result.success ? 'bg-green-500/20' : 'bg-red-500/20'
                }`}
              >
                {result.file}: {result.message}
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function URLCrawlPanel({ projectId }: { projectId: string }) {
  const [urls, setUrls] = useState('');
  const [maxDepth, setMaxDepth] = useState(1);
  const [maxPages, setMaxPages] = useState(10);
  const [crawling, setCrawling] = useState(false);
  const [result, setResult] = useState<{ success: boolean; itemsCrawled: number } | null>(null);

  async function handleCrawl() {
    const urlList = urls.split('\n').map(u => u.trim()).filter(Boolean);
    if (urlList.length === 0) return;

    setCrawling(true);
    try {
      const res = await crawlUrls(projectId, urlList, { maxDepth, maxPages });
      setResult(res);
    } catch (error) {
      console.error('Crawl failed:', error);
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
            Crawled {result.itemsCrawled} pages
          </div>
        )}
      </CardContent>
    </Card>
  );
}
