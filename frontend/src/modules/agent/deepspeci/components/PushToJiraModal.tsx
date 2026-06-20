"use client";

import { useState, useEffect, useMemo } from "react";
import { X, ArrowUpRight, AlertCircle, Loader2, Search, ChevronDown, ChevronUp, Filter, RefreshCw, PlusCircle, ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import type { JiraPushRow, UserStory, JiraPushResultEntry } from "../types";
import { listJiraProjects } from "../services/deepspeci.service";
import type { JiraProjectDTO } from "../types";

interface PushResult {
  results: JiraPushResultEntry[];
  summary: { total: number; created: number; failed: number };
}

interface PushToJiraModalProps {
  stories: UserStory[];
  sourceIssueKeys?: string[];
  onClose: () => void;
  onPush: (payload: {
    rows: JiraPushRow[];
    createRelatedLinks: boolean;
  }) => Promise<PushResult>;
  /** Pre-select this Jira project key when the modal opens (Demo Pack target). */
  defaultProjectKey?: string;
}

interface StoryPushMode {
  storyId: string;
  mode: "create" | "update";
  source?: string;
}

export function PushToJiraModal({ stories, sourceIssueKeys = [], onClose, onPush, defaultProjectKey }: PushToJiraModalProps) {
  const [selectedStoryIds, setSelectedStoryIds] = useState<Set<string>>(new Set(stories.map(s => s.story_id)));
  const [expandedStoryIds, setExpandedStoryIds] = useState<Set<string>>(new Set());
  const [createRelatedLinks, setCreateRelatedLinks] = useState(false);
  const [isPushing, setIsPushing] = useState(false);
  const [jiraProjects, setJiraProjects] = useState<JiraProjectDTO[]>([]);
  const [selectedProjectKey, setSelectedProjectKey] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [modeFilter, setModeFilter] = useState<"all" | "create" | "update">("all");
  const [rowModes, setRowModes] = useState<Record<string, "create" | "update">>({});
  const [loadingProject, setLoadingProject] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [jiraBaseUrl, setJiraBaseUrl] = useState<string>("");

  useEffect(() => {
    const loadProject = async () => {
      try {
        const projects = await listJiraProjects();
        if (projects.length > 0) {
          setJiraProjects(projects);
          const initialKey = defaultProjectKey && projects.find(p => p.key === defaultProjectKey)
            ? defaultProjectKey
            : projects[0].key;
          setSelectedProjectKey(initialKey);
          const anyUrl = (projects[0] as JiraProjectDTO & { self?: string }).self ?? "";
          if (anyUrl) {
            try { setJiraBaseUrl(new URL(anyUrl).origin); } catch { /* ignore */ }
          }
        } else {
          setError("No Jira projects found. Please configure Jira integration in Settings → Integrations first.");
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load Jira projects. Please configure Jira integration in Settings → Integrations.");
      } finally {
        setLoadingProject(false);
      }
    };
    loadProject();
  }, []);

  const storyModes = useMemo<StoryPushMode[]>(() => {
    return stories.map((story, index) => ({
      storyId: story.story_id,
      mode: rowModes[story.story_id] ?? (sourceIssueKeys[index] ?? (sourceIssueKeys.length === 1 ? sourceIssueKeys[0] : undefined) ? "update" : "create"),
      source: sourceIssueKeys[index] ?? (sourceIssueKeys.length === 1 ? sourceIssueKeys[0] : undefined),
    }));
  }, [rowModes, sourceIssueKeys, stories]);

  const filteredStories = useMemo(() => {
    const loweredQuery = searchQuery.trim().toLowerCase();
    return stories.filter(story => {
      const mode = storyModes.find(item => item.storyId === story.story_id);
      const matchesMode =
        modeFilter === "all" ||
        (modeFilter === "create" && mode?.mode === "create") ||
        (modeFilter === "update" && mode?.mode === "update");
      if (!matchesMode) return false;
      if (!loweredQuery) return true;
      const haystack = [story.story_id, story.title, story.description, ...(story.acceptance_criteria ?? []), mode?.source ?? ""].join(" ").toLowerCase();
      return haystack.includes(loweredQuery);
    });
  }, [modeFilter, searchQuery, stories, storyModes]);

  const totalStories = stories.length;
  const selectedCount = selectedStoryIds.size;
  const createCount = storyModes.filter(sm => selectedStoryIds.has(sm.storyId) && sm.mode === "create").length;
  const updateCount = storyModes.filter(sm => selectedStoryIds.has(sm.storyId) && sm.mode === "update").length;
  const hasCreatableRowsWithParent = storyModes.some(
    (mode) => selectedStoryIds.has(mode.storyId) && mode.mode === "create" && Boolean(mode.source),
  );

  useEffect(() => {
    if (!hasCreatableRowsWithParent && createRelatedLinks) setCreateRelatedLinks(false);
  }, [createRelatedLinks, hasCreatableRowsWithParent]);

  const toggleStory = (storyId: string) => {
    setSelectedStoryIds(prev => {
      const next = new Set(prev);
      if (next.has(storyId)) next.delete(storyId); else next.add(storyId);
      return next;
    });
  };

  const toggleExpandedStory = (storyId: string) => {
    setExpandedStoryIds(prev => {
      const next = new Set(prev);
      if (next.has(storyId)) next.delete(storyId); else next.add(storyId);
      return next;
    });
  };

  const toggleAll = () => {
    if (selectedStoryIds.size === totalStories) setSelectedStoryIds(new Set());
    else setSelectedStoryIds(new Set(stories.map(s => s.story_id)));
  };

  const handleModeChange = (storyId: string, nextMode: "create" | "update") => {
    const sourceIssueKey = storyModes.find((item) => item.storyId === storyId)?.source;
    if (nextMode === "update" && !sourceIssueKey) {
      setError("Update mode requires a source Jira issue key.");
      return;
    }
    setError(null);
    setRowModes(prev => ({ ...prev, [storyId]: nextMode }));
  };

  const handleBulkSetAll = (nextMode: "create" | "update") => {
    const updates: Record<string, "create" | "update"> = {};
    stories.forEach(story => {
      const sm = storyModes.find(m => m.storyId === story.story_id);
      if (nextMode === "update" && !sm?.source) return;
      updates[story.story_id] = nextMode;
    });
    setRowModes(prev => ({ ...prev, ...updates }));
  };

  const buildSelectedRows = (): JiraPushRow[] => {
    return stories
      .filter(story => selectedStoryIds.has(story.story_id))
      .map(story => {
        const rowMeta = storyModes.find(item => item.storyId === story.story_id);
        return {
          storyId: story.story_id,
          title: story.title,
          description: story.description,
          acceptanceCriteria: story.acceptance_criteria ?? [],
          projectKey: selectedProjectKey,
          mode: rowMeta?.mode ?? "create",
          sourceIssueKey: rowMeta?.source,
        };
      });
  };

  const handlePush = async () => {
    if (selectedCount === 0 || !selectedProjectKey) return;
    setIsPushing(true);
    setError(null);
    try {
      const rows = buildSelectedRows();
      await onPush({ rows, createRelatedLinks });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to push to Jira");
    } finally {
      setIsPushing(false);
    }
  };

  // ── Main modal ─────────────────────────────────────────────────────────────
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm">
      <div className="relative w-full max-w-5xl max-h-[92vh] bg-background rounded-2xl shadow-2xl border border-border overflow-hidden flex flex-col">

        {/* ── Header ── */}
        <div className="flex items-start justify-between px-6 pt-5 pb-4 border-b border-border">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 w-8 h-8 rounded-lg bg-blue-100 dark:bg-blue-900/30 flex items-center justify-center shrink-0">
              <ArrowUpRight className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            </div>
            <div>
              <h2 className="text-base font-semibold leading-tight">Push refined stories to Jira</h2>
              <p className="text-xs text-muted-foreground mt-0.5 max-w-2xl">
                Update existing source issues or create new ones. Quality scores are added as comments and new issues are linked back to their source via a &quot;Relates&quot; link.
              </p>
            </div>
          </div>
          <button onClick={onClose} className="w-7 h-7 rounded-md hover:bg-muted flex items-center justify-center text-muted-foreground hover:text-foreground transition-colors shrink-0">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* ── Content ── */}
        <div className="flex-1 overflow-y-auto">
          {loadingProject && (
            <div className="flex items-center justify-center py-16">
              <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />
              <span className="ml-3 text-sm text-muted-foreground">Loading Jira projects...</span>
            </div>
          )}

          {error && (
            <div className="mx-6 mt-4 flex items-start gap-3 p-3 rounded-lg bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800">
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
              <p className="text-sm text-red-700 dark:text-red-300">{error}</p>
            </div>
          )}

          {!loadingProject && jiraProjects.length > 0 && (
            <div className="px-6 py-4 space-y-4">

              {/* ── Relates checkbox ── */}
              <label htmlFor="related-links" className="flex cursor-pointer items-center gap-2">
                <Checkbox
                  checked={createRelatedLinks}
                  onCheckedChange={(checked) => setCreateRelatedLinks(checked === true)}
                  id="related-links"
                  disabled={!hasCreatableRowsWithParent}
                />
                <span className={cn("text-sm", !hasCreatableRowsWithParent && "text-muted-foreground")}>
                  Create &quot;Relates To&quot; link from new issues back to their source
                </span>
              </label>

              {/* ── Search + filter + bulk actions ── */}
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={searchQuery}
                    onChange={e => setSearchQuery(e.target.value)}
                    placeholder="Search title, description, source key, or AC text..."
                    className="pl-9 h-9 text-sm"
                  />
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Select value={modeFilter} onValueChange={(v: "all" | "create" | "update") => setModeFilter(v)}>
                    <SelectTrigger className="h-9 w-36 gap-1.5">
                      <Filter className="w-3.5 h-3.5 text-muted-foreground" />
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All stories</SelectItem>
                      <SelectItem value="create">All create</SelectItem>
                      <SelectItem value="update">All update</SelectItem>
                    </SelectContent>
                  </Select>
                  <Button variant="outline" size="sm" className="h-9 gap-1.5 text-xs" onClick={() => handleBulkSetAll("update")}>
                    <RefreshCw className="w-3.5 h-3.5" /> All update
                  </Button>
                  <Button variant="outline" size="sm" className="h-9 gap-1.5 text-xs" onClick={() => handleBulkSetAll("create")}>
                    <PlusCircle className="w-3.5 h-3.5" /> All create
                  </Button>
                </div>
              </div>

              {/* ── Table ── */}
              <div className="rounded-lg border border-border overflow-hidden">
                <div className="grid grid-cols-[32px_1fr_140px_160px_200px] items-center gap-3 border-b border-border bg-muted/30 px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  <Checkbox
                    checked={selectedStoryIds.size === totalStories && totalStories > 0}
                    onCheckedChange={toggleAll}
                    aria-label="Select all"
                  />
                  <span>Story</span>
                  <span>Jira ID</span>
                  <span>Mode</span>
                  <span>Target</span>
                </div>

                <div className="max-h-[380px] overflow-y-auto divide-y divide-border/60">
                  {filteredStories.map(story => {
                    const sm = storyModes.find(m => m.storyId === story.story_id);
                    const isSelected = selectedStoryIds.has(story.story_id);
                    const isExpanded = expandedStoryIds.has(story.story_id);
                    const acCount = story.acceptance_criteria?.length ?? 0;
                    const currentMode = sm?.mode ?? "create";
                    const targetLabel = currentMode === "update" && sm?.source ? sm.source : `new in ${selectedProjectKey}`;

                    return (
                      <div key={story.story_id} className={cn("transition-colors", isSelected ? "bg-primary/5" : "bg-card hover:bg-muted/30")}>
                        <div className="grid grid-cols-[32px_1fr_140px_160px_200px] items-center gap-3 px-4 py-3">
                          <Checkbox checked={isSelected} onCheckedChange={() => toggleStory(story.story_id)} />

                          <button type="button" className="min-w-0 text-left" onClick={() => toggleExpandedStory(story.story_id)}>
                            <p className="truncate text-sm font-medium leading-tight">{story.title}</p>
                            <p className="text-[11px] text-muted-foreground mt-0.5">
                              {sm?.source ?? story.story_id}
                              {acCount > 0 && <span className="ml-1.5 rounded border px-1 py-px text-[10px] font-medium">{acCount} AC</span>}
                            </p>
                          </button>

                          <div>
                            {sm?.source ? (
                              <a
                                href={jiraBaseUrl ? `${jiraBaseUrl}/browse/${sm.source}` : "#"}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={e => { if (!jiraBaseUrl) e.preventDefault(); }}
                                className="inline-flex items-center gap-1 rounded border border-blue-200 bg-blue-50 dark:bg-blue-900/20 dark:border-blue-800 px-2 py-0.5 text-xs font-medium text-blue-700 dark:text-blue-300 hover:bg-blue-100 transition-colors"
                              >
                                <ExternalLink className="w-3 h-3" />
                                {sm.source}
                              </a>
                            ) : (
                              <span className="text-xs text-muted-foreground">—</span>
                            )}
                          </div>

                          <div className="flex items-center gap-0.5 rounded-md border border-border bg-muted/30 p-0.5 w-fit">
                            <button
                              type="button"
                              onClick={() => handleModeChange(story.story_id, "update")}
                              disabled={!sm?.source}
                              className={cn(
                                "px-2.5 py-1 text-[11px] font-semibold rounded transition-colors",
                                currentMode === "update" ? "bg-foreground text-background shadow-sm" : "text-muted-foreground hover:text-foreground",
                                !sm?.source && "opacity-30 cursor-not-allowed",
                              )}
                            >
                              UPDATE
                            </button>
                            <button
                              type="button"
                              onClick={() => handleModeChange(story.story_id, "create")}
                              className={cn(
                                "px-2.5 py-1 text-[11px] font-semibold rounded transition-colors",
                                currentMode === "create" ? "bg-foreground text-background shadow-sm" : "text-muted-foreground hover:text-foreground",
                              )}
                            >
                              CREATE
                            </button>
                          </div>

                          <div className="flex items-center gap-1.5">
                            <span className="text-xs text-muted-foreground truncate">{targetLabel}</span>
                            <button type="button" onClick={() => toggleExpandedStory(story.story_id)} className="ml-auto shrink-0 text-muted-foreground hover:text-foreground">
                              {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                            </button>
                          </div>
                        </div>

                        {isExpanded && (
                          <div className="border-t border-border/60 bg-muted/20 px-12 py-4 space-y-3">
                            {story.description && (
                              <p className="whitespace-pre-wrap text-sm text-foreground/85 leading-relaxed">{story.description}</p>
                            )}
                            {(story.acceptance_criteria?.length ?? 0) > 0 && (
                              <div>
                                <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground mb-1.5">Acceptance Criteria</p>
                                <ul className="space-y-1">
                                  {story.acceptance_criteria!.map((ac, i) => (
                                    <li key={i} className="text-sm text-foreground/85 flex gap-2">
                                      <span className="text-muted-foreground shrink-0">•</span>
                                      <span>{ac}</span>
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}

                  {filteredStories.length === 0 && (
                    <div className="py-10 text-center text-sm text-muted-foreground">No stories match the current filters.</div>
                  )}
                </div>
              </div>

            </div>
          )}
        </div>

        {/* ── Footer ── */}
        {!loadingProject && jiraProjects.length > 0 && (
          <div className="flex items-center justify-between border-t border-border bg-muted/20 px-6 py-4">
            <p className="text-sm text-muted-foreground">
              Will push <span className="font-medium text-foreground">{selectedCount}</span> {selectedCount === 1 ? "story" : "stories"}
              {updateCount > 0 && <> · <span className="font-medium text-foreground">{updateCount}</span> update</>}
              {createCount > 0 && <> · <span className="font-medium text-foreground">{createCount}</span> create</>}
            </p>
            <div className="flex items-center gap-3">
              <Button variant="outline" onClick={onClose} disabled={isPushing}>Close</Button>
              <Button
                onClick={handlePush}
                disabled={isPushing || selectedCount === 0 || !!error || !selectedProjectKey}
                className="gap-2"
              >
                {isPushing ? (
                  <><Loader2 className="w-4 h-4 animate-spin" /> Pushing...</>
                ) : (
                  <><ArrowUpRight className="w-4 h-4" /> Push to Jira</>
                )}
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

