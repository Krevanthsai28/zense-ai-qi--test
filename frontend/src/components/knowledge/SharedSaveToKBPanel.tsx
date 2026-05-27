"use client";

import { useState, useEffect, useCallback } from "react";
import { notifyKBSaved, notifyKBError } from "@/modules/project/services/notification.service";
import { useSector } from "@/modules/sector";
import {
  Database,
  Plus,
  Save,
  CheckCircle2,
  AlertCircle,
  Loader2,
  FolderPlus,
  X,
  Building2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
// LLM/embedding integration is no longer built in the browser — the backend's
// /api/kb/items/bulk endpoint resolves it server-side from encrypted tenant
// config, so the request body sent here never carries raw API keys.

// ── Types ─────────────────────────────────────────────────────────

export interface KBSaveItem {
  title: string;
  content: string;
  content_type?: string;
  external_id?: string;
  external_url?: string;
  metadata?: Record<string, unknown>;
}

interface KBProject {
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
}

interface KBBulkSaveRequest {
  project_id: string;
  agent_source?: string;
  items: KBSaveItem[];
  skip_duplicates?: boolean;
  integration?: Record<string, unknown>;
}

// Domain options - restricted to 4 sectors only
const DOMAIN_OPTIONS = [
  { value: "bfsi", label: "BFSI (Banking, Financial Services & Insurance)" },
  { value: "mcs", label: "MCS (Manufacturing, Consumer & Services)" },
  { value: "tmt", label: "TMT (Technology, Media & Telecom)" },
  { value: "hls", label: "HLS (Healthcare & Life Sciences)" },
];

// Domain labels
const DOMAIN_LABELS: Record<string, string> = {
  bfsi: "BFSI (Banking, Financial Services & Insurance)",
  mcs: "MCS (Manufacturing, Consumer & Services)",
  tmt: "TMT (Technology, Media & Telecom)",
  hls: "HLS (Healthcare & Life Sciences)",
};

// ── Props ─────────────────────────────────────────────────────────

export interface SharedSaveToKBPanelProps {
  /** Items to save to Knowledge Base */
  items: KBSaveItem[];
  /** Agent identifier (e.g. "casegeni", "secure-xi") */
  agentSource: string;
  /** LLM provider ID from the agent's AI Settings picker */
  providerId?: string;
  /** Default domain for new KB creation */
  domain?: string;
  /** Label for item type (e.g. "test cases", "security findings") */
  itemLabel?: string;
  /** Service functions — each agent provides its own backend-specific implementations */
  fetchProjects: () => Promise<KBProject[]>;
  createProject: (params: {
    external_id: string;
    name: string;
    description?: string;
    domain?: string;
  }) => Promise<{ success: boolean; error?: string }>;
  bulkSave: (request: KBBulkSaveRequest) => Promise<{
    success: boolean;
    created?: number;
    updated?: number;
    skipped?: number;
    error?: string;
    errors?: string[];
  }>;
  /** Close handler */
  onClose?: () => void;
  /** Only show KBs whose domain is in this list (sector filtering) */
  filterDomains?: string[];
}

// ── Component ─────────────────────────────────────────────────────

export function SharedSaveToKBPanel({
  items,
  agentSource,
  providerId,
  domain = "bfsi",
  itemLabel = "items",
  fetchProjects,
  createProject,
  bulkSave,
  onClose,
  filterDomains,
}: SharedSaveToKBPanelProps) {
  const { sectorConfig } = useSector();
  
  // Use sector domain if available, otherwise use passed domain
  const effectiveDomain = sectorConfig?.id || domain;
  
  const [projects, setProjects] = useState<KBProject[]>([]);
  const [selectedTargetId, setSelectedTargetId] = useState("");
  const [connectorsByProject, setConnectorsByProject] = useState<Record<string, KBConnector[]>>({});
  const [loading, setLoading] = useState(false);
  const [loadingProjects, setLoadingProjects] = useState(true);
  const [saveResult, setSaveResult] = useState<{
    success: boolean;
    message: string;
    created?: number;
    updated?: number;
    skipped?: number;
  } | null>(null);

  // Create KB dialog state
  const [showCreateDialog, setShowCreateDialog] = useState(false);
  const [newKBName, setNewKBName] = useState("");
  const [newKBId, setNewKBId] = useState("");
  const [newKBDescription, setNewKBDescription] = useState("");
  const [newKBDomain, setNewKBDomain] = useState(effectiveDomain);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState("");

  const API_BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:3001/api";
  const TOKEN_STORAGE_KEY = "zenseai_api_token";

  const connectorTypeLabels: Record<string, string> = {
    jira: "Jira",
    confluence: "Confluence",
    github: "GitHub",
    azure_search: "Azure AI Search",
    file_upload: "File Upload",
    url_crawl: "URL Crawl",
    agent_output: "Agent Output",
  };

  const makeProjectOptionValue = (projectId: string) => `project::${projectId}`;
  const makeConnectorOptionValue = (projectId: string, connectorId: string) =>
    `connector::${projectId}::${connectorId}`;

  const resolveSelectedProjectId = (selection: string): string => {
    if (!selection) return "";
    if (selection.startsWith("project::")) return selection.slice("project::".length);
    if (selection.startsWith("connector::")) {
      const parts = selection.split("::");
      return parts[1] || "";
    }
    return selection;
  };

  const selectedProjectId = resolveSelectedProjectId(selectedTargetId);

  const authHeaders = (): HeadersInit => {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };

    if (typeof window !== "undefined") {
      try {
        const stored = window.localStorage.getItem(TOKEN_STORAGE_KEY);
        if (stored) headers.Authorization = `Bearer ${stored}`;
      } catch {
        // Ignore localStorage failures.
      }
    }

    if (!headers.Authorization && process.env.NEXT_PUBLIC_API_TOKEN) {
      headers.Authorization = `Bearer ${process.env.NEXT_PUBLIC_API_TOKEN}`;
    }
    return headers;
  };

  const fetchConnectorsForProject = async (projectId: string): Promise<KBConnector[]> => {
    try {
      const response = await fetch(`${API_BASE_URL}/kb/proxy/connectors/${encodeURIComponent(projectId)}`, {
        headers: authHeaders(),
      });
      if (!response.ok) return [];
      const data = (await response.json()) as KBConnector[];
      return Array.isArray(data) ? data : [];
    } catch {
      return [];
    }
  };
  
  // Update domain when sector changes
  useEffect(() => {
    setNewKBDomain(effectiveDomain);
  }, [effectiveDomain]);

  // Load KB projects on mount
  const loadProjects = useCallback(async () => {
    setLoadingProjects(true);
    try {
      let kbs = await fetchProjects();
      // Filter by sector domains — use explicit filterDomains, or fall back to active sector's kbDomains
      const effectiveFilterDomains = filterDomains ?? sectorConfig?.kbDomains;
      if (effectiveFilterDomains && effectiveFilterDomains.length > 0) {
        kbs = kbs.filter(kb => {
          const d = (kb.domain || 'other').toLowerCase();
          return effectiveFilterDomains.some(fd => fd.toLowerCase() === d);
        });
      }
      setProjects(kbs);

      const connectorEntries = await Promise.all(
        kbs.map(async (kb) => {
          const projectKey = kb.external_id || kb.id;
          const connectors = await fetchConnectorsForProject(projectKey);
          return [projectKey, connectors] as const;
        })
      );
      setConnectorsByProject(Object.fromEntries(connectorEntries));

      if (kbs.length > 0 && !selectedTargetId) {
        setSelectedTargetId(makeProjectOptionValue(kbs[0].external_id || kbs[0].id));
      }
    } catch (err) {
      console.error("[KB] Failed to load projects:", err);
    } finally {
      setLoadingProjects(false);
    }
  }, [fetchProjects, selectedTargetId, filterDomains, sectorConfig?.kbDomains]);

  useEffect(() => {
    loadProjects();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- mount-only; sector is set before panel opens

  // Auto-generate ID from name
  const handleNameChange = (name: string) => {
    setNewKBName(name);
    const slug = name
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, "")
      .replace(/\s+/g, "-")
      .replace(/-+/g, "-")
      .substring(0, 50);
    setNewKBId(slug);
  };

  const handleCreateKB = async () => {
    if (!newKBName.trim() || !newKBId.trim()) {
      setCreateError("Name and ID are required");
      return;
    }
    setCreating(true);
    setCreateError("");
    try {
      const result = await createProject({
        external_id: newKBId.trim(),
        name: newKBName.trim(),
        description: newKBDescription.trim() || undefined,
        domain: newKBDomain,
      });
      if (result.success) {
        await loadProjects();
        setSelectedTargetId(makeProjectOptionValue(newKBId.trim()));
        setShowCreateDialog(false);
        setNewKBName("");
        setNewKBId("");
        setNewKBDescription("");
        setNewKBDomain(domain);
      } else {
        setCreateError(result.error || "Failed to create Knowledge Base");
      }
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : "Failed to create Knowledge Base");
    } finally {
      setCreating(false);
    }
  };

  const handleSave = async () => {
    if (!selectedProjectId) {
      setSaveResult({ success: false, message: "Please select a Knowledge Base" });
      return;
    }
    if (items.length === 0) {
      setSaveResult({ success: false, message: `No ${itemLabel} to save` });
      return;
    }

    setLoading(true);
    setSaveResult(null);

    try {
      const result = await bulkSave({
        project_id: selectedProjectId,
        agent_source: agentSource,
        items,
        skip_duplicates: true,
      });

      if (result.success) {
        setSaveResult({
          success: true,
          message: "Successfully saved to Knowledge Base",
          created: result.created,
          updated: result.updated,
          skipped: result.skipped,
        });
        notifyKBSaved(result.created ?? 0, result.updated ?? 0, result.skipped ?? 0);
      } else {
        setSaveResult({
          success: false,
          message: result.errors?.join(", ") || result.error || "Failed to save",
        });
      }
    } catch (err) {
      setSaveResult({
        success: false,
        message: err instanceof Error ? err.message : "Failed to save to Knowledge Base",
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="border rounded-xl bg-card p-4 space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Database className="h-5 w-5 text-blue-500" />
          <h3 className="font-semibold">Save to Knowledge Base</h3>
          <span className="text-xs text-muted-foreground">
            ({items.length} {itemLabel})
          </span>
        </div>
        {onClose && (
          <Button variant="ghost" size="icon" onClick={onClose}>
            <X className="h-4 w-4" />
          </Button>
        )}
      </div>

      {/* KB Selection */}
      <div className="space-y-2">
        <Label>Select Knowledge Base</Label>
        <div className="flex gap-2">
          <Select
            value={selectedTargetId}
            onValueChange={setSelectedTargetId}
            disabled={loadingProjects}
          >
            <SelectTrigger className="flex-1 [&>span]:line-clamp-none [&>span]:whitespace-normal [&>span]:text-left">
              <SelectValue
                placeholder={loadingProjects ? "Loading..." : "Select a Knowledge Base"}
              />
            </SelectTrigger>
            <SelectContent>
              {projects.map((project) => (
                <div key={`${project.id}-group`}>
                  <SelectItem key={`${project.id}-kb`} value={makeProjectOptionValue(project.external_id || project.id)}>
                    <div className="flex items-center gap-2">
                      <span>{project.name}</span>
                      <span className="text-xs text-muted-foreground">
                        ({project.document_count ?? 0} docs)
                      </span>
                    </div>
                  </SelectItem>
                  {(connectorsByProject[project.external_id || project.id] || [])
                    .filter((connector) => connector.enabled)
                    .map((connector) => (
                    <SelectItem
                      key={`${project.id}-connector-${connector.id}`}
                      value={makeConnectorOptionValue(project.external_id || project.id, connector.id)}
                    >
                      <div className="flex items-center gap-2 pl-4">
                        <span className="text-muted-foreground">↳</span>
                        <span>{project.name}</span>
                        <span className="text-xs text-muted-foreground">• {connectorTypeLabels[connector.connector_type] || connector.connector_type}</span>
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
          <Button
            variant="outline"
            size="icon"
            onClick={() => setShowCreateDialog(true)}
            title="Create new Knowledge Base"
          >
            <FolderPlus className="h-4 w-4" />
          </Button>
        </div>
      </div>

      {/* Save Result */}
      {saveResult && (
        <div
          className={cn(
            "p-3 rounded-lg flex items-start gap-2 text-sm",
            saveResult.success
              ? "bg-green-50 text-green-700 border border-green-200 dark:bg-green-900/20 dark:text-green-300 dark:border-green-800"
              : "bg-red-50 text-red-700 border border-red-200 dark:bg-red-900/20 dark:text-red-300 dark:border-red-800"
          )}
        >
          {saveResult.success ? (
            <CheckCircle2 className="h-4 w-4 mt-0.5 shrink-0" />
          ) : (
            <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
          )}
          <div>
            <p>{saveResult.message}</p>
            {saveResult.created !== undefined && (
              <p className="text-xs mt-1">
                Created: {saveResult.created}{saveResult.updated ? ` | Updated: ${saveResult.updated}` : ""} | Unchanged: {saveResult.skipped ?? 0}
              </p>
            )}
          </div>
        </div>
      )}

      {/* Save Button */}
      <Button
        onClick={handleSave}
        disabled={loading || !selectedProjectId || items.length === 0}
        className="w-full"
      >
        {loading ? (
          <>
            <Loader2 className="h-4 w-4 mr-2 animate-spin" />
            Saving...
          </>
        ) : (
          <>
            <Save className="h-4 w-4 mr-2" />
            Save {items.length} {itemLabel} to KB
          </>
        )}
      </Button>

      {/* Create KB Dialog */}
      <Dialog open={showCreateDialog} onOpenChange={setShowCreateDialog}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Create New Knowledge Base</DialogTitle>
            <DialogDescription>
              Create a new Knowledge Base to store {itemLabel}.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label htmlFor="kb-name">Name *</Label>
              <Input
                id="kb-name"
                value={newKBName}
                onChange={(e) => handleNameChange(e.target.value)}
                placeholder="e.g., My Project KB"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="kb-id">ID *</Label>
              <Input
                id="kb-id"
                value={newKBId}
                onChange={(e) => setNewKBId(e.target.value)}
                placeholder="e.g., my-project-kb"
              />
              <p className="text-xs text-muted-foreground">
                Unique identifier (auto-generated from name)
              </p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="kb-domain">Domain</Label>
              {sectorConfig ? (
                // Read-only display when sector is active
                <div className="flex items-center gap-2 px-3 py-2 rounded-lg border border-border bg-muted/50">
                  <Building2 className="h-4 w-4 text-muted-foreground" />
                  <span className="text-sm font-medium">{DOMAIN_LABELS[newKBDomain]}</span>
                  <span className="text-xs text-muted-foreground ml-auto">(Auto-set by sector)</span>
                </div>
              ) : (
                // Editable select when no sector active
                <Select value={newKBDomain} onValueChange={setNewKBDomain}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {DOMAIN_OPTIONS.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value}>
                        {opt.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="kb-description">Description</Label>
              <Input
                id="kb-description"
                value={newKBDescription}
                onChange={(e) => setNewKBDescription(e.target.value)}
                placeholder="Brief description"
              />
            </div>

            {createError && (
              <div className="p-2 rounded bg-red-50 text-red-700 text-sm flex items-center gap-2 dark:bg-red-900/20 dark:text-red-300">
                <AlertCircle className="h-4 w-4" />
                {createError}
              </div>
            )}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setShowCreateDialog(false)} disabled={creating}>
              Cancel
            </Button>
            <Button onClick={handleCreateKB} disabled={creating || !newKBName.trim()}>
              {creating ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  Creating...
                </>
              ) : (
                <>
                  <Plus className="h-4 w-4 mr-2" />
                  Create
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
