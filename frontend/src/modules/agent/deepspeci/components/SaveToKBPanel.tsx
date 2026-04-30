"use client";

import { useState, useEffect } from "react";
import {
  Database,
  Plus,
  Save,
  CheckCircle2,
  AlertCircle,
  Loader2,
  ChevronDown,
  FolderPlus,
  ThumbsUp,
  ThumbsDown,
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
import type { UserStory, KnowledgeBase, StoryApprovalStatus, ACApprovals } from "../types";
import {
  fetchKBProjects,
  createKBProject,
  bulkSaveToKB,
  type KBBulkSaveItem,
} from "../services/deepspeci.service";
import { getLLMConfigForProvider, getDefaultLLMConfig, getLLMExtraConfig } from "@/modules/integrations/services/integration.service";
import { useSector } from "@/modules/sector";

// Domain options — restricted to the 4 supported sectors
const DOMAIN_OPTIONS = [
  { value: "bfsi", label: "BFSI (Banking, Financial Services & Insurance)" },
  { value: "mcs", label: "MCS (Manufacturing, Consumer & Services)" },
  { value: "tmt", label: "TMT (Technology, Media & Telecom)" },
  { value: "hls", label: "HLS (Healthcare & Life Sciences)" },
];

const DOMAIN_LABELS: Record<string, string> = {
  bfsi: "BFSI (Banking, Financial Services & Insurance)",
  mcs: "MCS (Manufacturing, Consumer & Services)",
  tmt: "TMT (Technology, Media & Telecom)",
  hls: "HLS (Healthcare & Life Sciences)",
};

// Map any kbDomain slug back to a sector DOMAIN_OPTION value
const KB_DOMAIN_TO_SECTOR: Record<string, string> = {
  bfsi: "bfsi",
  retail: "mcs",
  manufacturing: "mcs",
  healthcare: "hls",
  tmt: "tmt",
};

function resolveSectorDomain(filterDomains?: string[]): string {
  if (!filterDomains) return "bfsi";
  for (const d of filterDomains) {
    const mapped = KB_DOMAIN_TO_SECTOR[d.toLowerCase()];
    if (mapped) return mapped;
  }
  return "bfsi";
}

interface SaveToKBPanelProps {
  stories: UserStory[];
  domain?: string;
  providerId?: string;
  onStoryApprovalChange?: (storyId: string, status: StoryApprovalStatus) => void;
  onClose?: () => void;
  /** Only show KBs whose domain is in this list (sector filtering) */
  filterDomains?: string[];
  /** AC-level thumbs up/down approvals */
  acApprovals?: ACApprovals;
}

export function SaveToKBPanel({
  stories,
  domain = "other",
  providerId,
  onStoryApprovalChange,
  onClose,
  filterDomains,
  acApprovals,
}: SaveToKBPanelProps) {
  const { sectorConfig } = useSector();
  // Active sector takes priority over filterDomains mapping or prop
  const effectiveDomain = sectorConfig?.id || resolveSectorDomain(filterDomains);

  const [projects, setProjects] = useState<KnowledgeBase[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState<string>("");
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
  // Default domain to the active sector's domain option
  const [newKBDomain, setNewKBDomain] = useState(effectiveDomain);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState("");
  // Track user-created project IDs so they're never filtered out
  const [userCreatedIds, setUserCreatedIds] = useState<Set<string>>(new Set());

  // Keep domain in sync when sector changes
  useEffect(() => {
    setNewKBDomain(effectiveDomain);
  }, [effectiveDomain]);

  // Count approved stories
  const approvedStories = stories.filter((s) => s.approval_status === "approved");
  const pendingStories = stories.filter((s) => s.approval_status === "pending" || !s.approval_status);
  const rejectedStories = stories.filter((s) => s.approval_status === "rejected");

  // Load KB projects on mount
  useEffect(() => {
    loadProjects();
  }, []);

  const loadProjects = async (alwaysIncludeIds?: Set<string>) => {
    setLoadingProjects(true);
    try {
      let kbs = await fetchKBProjects();
      // Filter by sector domains if specified, but always include user-created projects
      const includeIds = alwaysIncludeIds ?? userCreatedIds;
      if (filterDomains && filterDomains.length > 0) {
        kbs = kbs.filter(kb => {
          const id = kb.external_id || kb.id;
          if (includeIds.has(id)) return true; // always show user-created
          const d = (kb.domain || 'other').toLowerCase();
          return filterDomains.some(fd => fd.toLowerCase() === d);
        });
      }
      setProjects(kbs);
      // Auto-select first project if available
      if (kbs.length > 0 && !selectedProjectId) {
        setSelectedProjectId(kbs[0].external_id || kbs[0].id);
      }
    } catch (err) {
      console.error("Failed to load KB projects:", err);
    } finally {
      setLoadingProjects(false);
    }
  };

  // Auto-generate ID from name
  const handleNameChange = (name: string) => {
    setNewKBName(name);
    // Generate slug from name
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
      const result = await createKBProject({
        external_id: newKBId.trim(),
        name: newKBName.trim(),
        description: newKBDescription.trim() || undefined,
        domain: newKBDomain,
      });

      if (result.success) {
        // Track this ID so it bypasses sector domain filtering
        const createdId = newKBId.trim();
        const newCreatedIds = new Set(userCreatedIds).add(createdId);
        setUserCreatedIds(newCreatedIds);
        // Refresh projects list, passing updated IDs to avoid stale closure
        await loadProjects(newCreatedIds);
        // Select the new project
        setSelectedProjectId(createdId);
        // Close dialog
        setShowCreateDialog(false);
        // Reset form
        setNewKBName("");
        setNewKBId("");
        setNewKBDescription("");
        setNewKBDomain(effectiveDomain);
      }
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : "Failed to create Knowledge Base");
    } finally {
      setCreating(false);
    }
  };

  const handleApproveAll = () => {
    stories.forEach((story) => {
      if (story.approval_status !== "approved") {
        onStoryApprovalChange?.(story.story_id, "approved");
      }
    });
  };

  const handleRejectAll = () => {
    stories.forEach((story) => {
      if (story.approval_status !== "rejected") {
        onStoryApprovalChange?.(story.story_id, "rejected");
      }
    });
  };

  const handleSaveToKB = async () => {
    if (!selectedProjectId) {
      setSaveResult({ success: false, message: "Please select a Knowledge Base" });
      return;
    }

    const storiesToSave = approvedStories.length > 0 ? approvedStories : stories;
    if (storiesToSave.length === 0) {
      setSaveResult({ success: false, message: "No stories to save" });
      return;
    }

    setLoading(true);
    setSaveResult(null);

    try {
      // Format stories as KB items
      const items: KBBulkSaveItem[] = storiesToSave.map((story) => {
        const approvedIndices = acApprovals?.thumbsUp?.[story.story_id];
        const rejectedIndices = acApprovals?.thumbsDown?.[story.story_id];
        const hasAnyReview = (approvedIndices && approvedIndices.length > 0) ||
                             (rejectedIndices && rejectedIndices.length > 0);
        const effectiveACCount = hasAnyReview
          ? (approvedIndices?.length || 0)
          : (story.acceptance_criteria?.length || 0);

        return {
          title: story.title,
          content: formatStoryContent(story),
          content_type: "user_story" as const,
          external_id: story.story_id,
          metadata: {
            story_id: story.story_id,
            description: story.description,
            acceptance_criteria_count: effectiveACCount,
            total_acceptance_criteria: story.acceptance_criteria?.length || 0,
            approved_ac_indices: approvedIndices || [],
            domain: domain,
          },
        };
      });

      // Build integration config from frontend settings for embedding provider
      // Only includes embedding config if a model is explicitly configured
      const llmConfig = providerId ? getLLMConfigForProvider(providerId) : getDefaultLLMConfig();
      let integration: Record<string, unknown> | undefined;
      
      if (llmConfig?.providerId === "azure-foundry") {
        // For Azure, require explicit embedding model configuration
        const extra = getLLMExtraConfig(llmConfig.providerId);
        if (extra?.embeddingModel) {
          integration = {
            embedding_provider: "azure",
            azure_endpoint: extra.embeddingEndpoint || llmConfig.endpoint,
            azure_api_key: llmConfig.apiKey,
            azure_model: extra.embeddingModel,
          };
        }
      } else if (llmConfig?.providerId === "gemini") {
        // For Google, use default Gemini embedding model
        integration = {
          embedding_provider: "google",
          google_api_key: llmConfig.apiKey,
          google_model: "models/gemini-embedding-001",
        };
      }

      const result = await bulkSaveToKB({
        project_id: selectedProjectId,
        agent_source: "deepspeci",
        items,
        skip_duplicates: true,
        integration,
      });

      if (result.success) {
        setSaveResult({
          success: true,
          message: `Successfully saved to Knowledge Base`,
          created: result.items_created,
          updated: result.items_updated,
          skipped: result.items_skipped,
        });
      } else {
        setSaveResult({
          success: false,
          message: result.errors?.join(", ") || "Failed to save items",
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

  // Format story as readable content for KB
  // Only include thumbs-up ACs when AC approvals exist; include all if no review done
  const formatStoryContent = (story: UserStory): string => {
    const lines: string[] = [];
    lines.push(`# ${story.title}`);
    lines.push("");
    lines.push("## User Story");
    lines.push(story.description);
    lines.push("");
    if (story.acceptance_criteria?.length > 0) {
      const approvedIndices = acApprovals?.thumbsUp?.[story.story_id];
      const rejectedIndices = acApprovals?.thumbsDown?.[story.story_id];
      const hasAnyReview = (approvedIndices && approvedIndices.length > 0) ||
                           (rejectedIndices && rejectedIndices.length > 0);

      // Filter ACs: if user reviewed, only include approved ones;
      // if no review at all, include everything
      const filteredACs = hasAnyReview
        ? story.acceptance_criteria.filter((_, i) => approvedIndices?.includes(i))
        : story.acceptance_criteria;

      if (filteredACs.length > 0) {
        lines.push("## Acceptance Criteria");
        filteredACs.forEach((ac, i) => {
          lines.push(`${i + 1}. ${ac}`);
        });
      }
    }
    return lines.join("\n");
  };

  return (
    <div className="border rounded-xl bg-card p-4 space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Database className="h-5 w-5 text-blue-500" />
          <h3 className="font-semibold">Save to Knowledge Base</h3>
        </div>
        {onClose && (
          <Button variant="ghost" size="icon" onClick={onClose}>
            <X className="h-4 w-4" />
          </Button>
        )}
      </div>

      {/* Story Stats */}
      <div className="flex flex-wrap gap-3 text-sm">
        <div className="flex items-center gap-1.5">
          <div className="w-2 h-2 rounded-full bg-green-500" />
          <span className="text-muted-foreground">Approved:</span>
          <span className="font-medium">{approvedStories.length}</span>
        </div>
        <div className="flex items-center gap-1.5">
          <div className="w-2 h-2 rounded-full bg-yellow-500" />
          <span className="text-muted-foreground">Pending:</span>
          <span className="font-medium">{pendingStories.length}</span>
        </div>
        <div className="flex items-center gap-1.5">
          <div className="w-2 h-2 rounded-full bg-red-500" />
          <span className="text-muted-foreground">Rejected:</span>
          <span className="font-medium">{rejectedStories.length}</span>
        </div>
      </div>

      {/* Quick Actions */}
      {onStoryApprovalChange && (
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={handleApproveAll}
            className="text-green-600 hover:text-green-700 hover:bg-green-50"
          >
            <ThumbsUp className="h-3.5 w-3.5 mr-1.5" />
            Approve All
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={handleRejectAll}
            className="text-red-600 hover:text-red-700 hover:bg-red-50"
          >
            <ThumbsDown className="h-3.5 w-3.5 mr-1.5" />
            Reject All
          </Button>
        </div>
      )}

      {/* KB Selection */}
      <div className="space-y-2">
        <Label>Select Knowledge Base</Label>
        <div className="flex gap-2">
          <Select
            value={selectedProjectId}
            onValueChange={setSelectedProjectId}
            disabled={loadingProjects}
          >
            <SelectTrigger className="flex-1 [&>span]:line-clamp-none [&>span]:whitespace-normal [&>span]:text-left">
              <SelectValue placeholder={loadingProjects ? "Loading..." : "Select a Knowledge Base"} />
            </SelectTrigger>
            <SelectContent>
              {projects.map((project) => (
                <SelectItem key={project.id} value={project.external_id || project.id}>
                  <div className="flex items-center gap-2">
                    <span>{project.name}</span>
                    <span className="text-xs text-muted-foreground">
                      ({project.document_count} docs)
                    </span>
                  </div>
                </SelectItem>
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
              ? "bg-green-50 text-green-700 border border-green-200"
              : "bg-red-50 text-red-700 border border-red-200"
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
                Created: {saveResult.created}{saveResult.updated ? ` | Updated: ${saveResult.updated}` : ""} | Unchanged: {saveResult.skipped}
              </p>
            )}
          </div>
        </div>
      )}

      {/* Save Button */}
      <Button
        onClick={handleSaveToKB}
        disabled={loading || !selectedProjectId || (approvedStories.length === 0 && stories.length === 0)}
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
            Save {approvedStories.length > 0 ? approvedStories.length : stories.length} Stories to KB
          </>
        )}
      </Button>

      <p className="text-xs text-muted-foreground text-center">
        {approvedStories.length > 0
          ? "Only approved stories will be saved"
          : "All stories will be saved (use thumbs up/down to filter)"}
      </p>

      {/* Create KB Dialog */}
      <Dialog open={showCreateDialog} onOpenChange={setShowCreateDialog}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Create New Knowledge Base</DialogTitle>
            <DialogDescription>
              Create a new knowledge base to organize domain-specific knowledge. Select a sector domain (BFSI, MCS, TMT or HLS).
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label htmlFor="kb-name">Name *</Label>
              <Input
                id="kb-name"
                value={newKBName}
                onChange={(e) => handleNameChange(e.target.value)}
                placeholder="e.g., My Project Requirements"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="kb-id">ID *</Label>
              <Input
                id="kb-id"
                value={newKBId}
                onChange={(e) => setNewKBId(e.target.value)}
                placeholder="e.g., my-project-requirements"
              />
              <p className="text-xs text-muted-foreground">
                Unique identifier (auto-generated from name)
              </p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="kb-domain">Domain</Label>
              {sectorConfig ? (
                <div className="flex items-center gap-2 px-3 py-2 rounded-lg border border-border bg-muted/50">
                  <Building2 className="h-4 w-4 text-muted-foreground" />
                  <span className="text-sm font-medium">{DOMAIN_LABELS[newKBDomain] ?? newKBDomain}</span>
                  <span className="text-xs text-muted-foreground ml-auto">(Auto-set by sector)</span>
                </div>
              ) : (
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
                placeholder="Brief description of this KB"
              />
            </div>

            {createError && (
              <div className="p-2 rounded bg-red-50 text-red-700 text-sm flex items-center gap-2">
                <AlertCircle className="h-4 w-4" />
                {createError}
              </div>
            )}
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setShowCreateDialog(false)}
              disabled={creating}
            >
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
