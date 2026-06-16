"use client";

import { useState, useCallback, useEffect, useMemo, useRef, type ReactNode } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  listJiraProjects,
  listJiraIssues,
  bulkImportJiraIssues,
  getJiraIssueDetail,
} from "../services/deepspeci.service";
import type {
  JiraProjectDTO,
  JiraIssueSummaryDTO,
  JiraIssueListResponse,
  NormalizedRequirement,
} from "../types";
import { getAuthToken } from "@/lib/apiClient";
import { Search, ChevronLeft, ChevronRight, Loader2, FolderOpen, FileText, Check, User, Tag, Zap, Paperclip, MessageSquare, Link2, Image as ImageIcon, ExternalLink } from "lucide-react";
import { cn } from "@/lib/utils";

interface JiraImportModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onImport: (
    text: string,
    sourceIssueKeys: string[],
    importedIssues: JiraIssueSummaryDTO[],
    requirements: NormalizedRequirement[],
    project: JiraProjectDTO | null,
  ) => void;
  /** When provided, the modal opens directly on the issues list for this project */
  initialProject?: JiraProjectDTO | null;
}

type Step = "projects" | "issues";

const ISSUE_TYPES = ["Story", "Epic"] as const;
const STATIC_STATUSES = ["To Do", "In Progress", "On Hold", "Completed", "Closed", "Done"] as const;
const JIRA_LOGO_URL = "https://cdn.worldvectorlogo.com/logos/jira-1.svg";

export function JiraImportModal({ open, onOpenChange, onImport, initialProject }: JiraImportModalProps) {
  // ── Step state ─────────────────────────────────────────────────────
  const [step, setStep] = useState<Step>("projects");

  // ── Projects ───────────────────────────────────────────────────────
  const [projects, setProjects] = useState<JiraProjectDTO[]>([]);
  const [projectSearch, setProjectSearch] = useState("");
  const [loadingProjects, setLoadingProjects] = useState(false);
  const [projectError, setProjectError] = useState<string | null>(null);
  const [selectedProject, setSelectedProject] = useState<JiraProjectDTO | null>(null);

  // ── Issues ─────────────────────────────────────────────────────────
  const [issueData, setIssueData] = useState<JiraIssueListResponse | null>(null);
  const [loadingIssues, setLoadingIssues] = useState(false);
  const [selectedIssues, setSelectedIssues] = useState<Set<string>>(new Set());
  const [selectedTypes, setSelectedTypes] = useState<Set<string>>(new Set());
  const [selectedStatuses, setSelectedStatuses] = useState<Set<string>>(new Set());
  const [previewedIssue, setPreviewedIssue] = useState<JiraIssueSummaryDTO | null>(null);
  const [issuePage, setIssuePage] = useState(1);
  const [issueDetail, setIssueDetail] = useState<NormalizedRequirement | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [issueKeySearch, setIssueKeySearch] = useState("");
  const [searchedExtraIssues, setSearchedExtraIssues] = useState<JiraIssueSummaryDTO[]>([]);
  const [searchingIssues, setSearchingIssues] = useState(false);
  const searchDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // useRef so token updates don't cause fetchIssues to be recreated (avoids re-fetch loop)
  const pageTokensRef = useRef<Map<number, string>>(new Map());
  const issueRegistryRef = useRef<Map<string, JiraIssueSummaryDTO>>(new Map());

  // ── Preview / Import ───────────────────────────────────────────────
  const [importing, setImporting] = useState(false);
  const [selectingAll, setSelectingAll] = useState(false);
  const [statusFilterValue, setStatusFilterValue] = useState("all");

  // ── Fetch projects on open ─────────────────────────────────────────
  const fetchProjects = useCallback(async (query?: string) => {
    setLoadingProjects(true);
    setProjectError(null);
    try {
      const data = await listJiraProjects(query || undefined);
      setProjects(data);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to load Jira projects";
      setProjectError(msg);
      setProjects([]);
    } finally {
      setLoadingProjects(false);
    }
  }, []);

  // When modal opens, jump straight to issues step if we have an initialProject
  useEffect(() => {
    if (open) {
      if (initialProject) {
        setSelectedProject(initialProject);
        setStep("issues");
      } else {
        fetchProjects();
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (open && step === "projects" && !initialProject) {
      fetchProjects();
    }
  }, [open, step, fetchProjects, initialProject]);

  // ── Fetch issues for selected project ──────────────────────────────
  const fetchIssues = useCallback(
    async (page = 1) => {
      if (!selectedProject) return;
      setLoadingIssues(true);
      try {
        const nextPageToken = page > 1 ? pageTokensRef.current.get(page) : undefined;
        const data = await listJiraIssues(selectedProject.key, {
          types: selectedTypes.size > 0 ? Array.from(selectedTypes) : ["Story", "Epic"],
          statuses: selectedStatuses.size > 0 ? Array.from(selectedStatuses) : undefined,
          page,
          pageSize: 10,
          nextPageToken,
        });
        setIssueData(data);
        setIssuePage(page);
        // Cache the token for the next page (ref mutation — no re-render)
        if (data.nextPageToken) {
          pageTokensRef.current.set(page + 1, data.nextPageToken);
        }
      } catch (err) {
        console.error("Failed to load issues:", err);
        setIssueData(null);
      } finally {
        setLoadingIssues(false);
      }
    },
    // pageTokensRef intentionally omitted — it's a ref, not state
    [selectedProject, selectedTypes, selectedStatuses],
  );

  // ── Fetch full issue detail on click ───────────────────────────────
  const handleIssueClick = useCallback(async (issue: JiraIssueSummaryDTO) => {
    setPreviewedIssue(issue);
    setIssueDetail(null);
    setLoadingDetail(true);
    try {
      const detail = await getJiraIssueDetail(issue.key);
      setIssueDetail(detail);
    } catch (err) {
      console.error("Failed to load issue detail:", err);
    } finally {
      setLoadingDetail(false);
    }
  }, []);

  // ── Search by Issue ID — debounced, multi-term (comma-separated) ─────────────
  const runIssueKeySearch = useCallback(
    async (raw: string) => {
      // Parse comma-separated terms, normalise to upper-case, remove empty
      const terms = raw
        .split(",")
        .map((t) => t.trim().toUpperCase())
        .filter(Boolean);

      if (terms.length === 0) {
        setSearchedExtraIssues([]);
        setSearchingIssues(false);
        return;
      }

      // Keys already present on the current page (no need to fetch those)
      const pageKeys = new Set((issueData?.issues ?? []).map((i) => i.key.toUpperCase()));
      const missing = terms.filter((t) => !pageKeys.has(t));

      if (missing.length === 0) {
        // All terms are in the current page — client-side filter is enough
        setSearchedExtraIssues([]);
        setSearchingIssues(false);
        return;
      }

      setSearchingIssues(true);
      const fetched: JiraIssueSummaryDTO[] = [];
      await Promise.allSettled(
        missing.map(async (key) => {
          try {
            const detail = await getJiraIssueDetail(key);
            const meta = detail.metadata as Record<string, unknown>;
            fetched.push({
              key,
              summary: detail.title,
              type: (meta.type as string) ?? "",
              typeIconUrl: null,
              priority: detail.priority,
              status: (meta.status as string) ?? null,
              assignee: (meta.assignee as string) ?? null,
              storyPoints: detail.storyPoints,
              labels: detail.labels,
              created: (meta.created as string) ?? null,
              updated: (meta.updated as string) ?? null,
            });
          } catch {
            // Key not found — skip
          }
        }),
      );
      setSearchedExtraIssues(fetched);
      setSearchingIssues(false);
    },
    [issueData],
  );

  const handleSearchChange = (value: string) => {
    setIssueKeySearch(value);
    // Clear extras immediately when the input changes
    setSearchedExtraIssues([]);
    if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
    if (!value.trim()) {
      setSearchingIssues(false);
      return;
    }
    searchDebounceRef.current = setTimeout(() => {
      runIssueKeySearch(value);
    }, 400);
  };

  // ── Handlers ───────────────────────────────────────────────────────

  const toggleTypeFilter = (type: string) => {
    setSelectedTypes((prev) => {
      const next = new Set(prev);
      if (next.has(type)) next.delete(type); else next.add(type);
      return next;
    });
    setIssuePage(1);
    pageTokensRef.current = new Map();
  };

  const clearAllFilters = () => {
    setSelectedTypes(new Set());
    setSelectedStatuses(new Set());
    setIssuePage(1);
    pageTokensRef.current = new Map();
  };

  const handleProjectSelect = (project: JiraProjectDTO) => {
    setSelectedProject(project);
    setSelectedIssues(new Set());
    setSelectedTypes(new Set());
    setSelectedStatuses(new Set());
    setPreviewedIssue(null);
    setIssueDetail(null);
    setIssuePage(1);
    setIssueKeySearch("");
    setSearchedExtraIssues([]);
    pageTokensRef.current = new Map();
    setStep("issues");
  };

  useEffect(() => {
    if (step === "issues" && selectedProject) {
      // Reset pagination tokens and preview whenever filters or project change
      pageTokensRef.current = new Map();
      setPreviewedIssue(null);
      setIssueDetail(null);
      fetchIssues(1);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, selectedProject, selectedTypes, selectedStatuses]);

  const toggleIssue = (key: string) => {
    setSelectedIssues((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const selectAll = async () => {
    if (!selectedProject) return;
    setSelectingAll(true);
    try {
      // Fetch all issues matching current filters (up to 500)
      const allData = await listJiraIssues(selectedProject.key, {
        types: selectedTypes.size > 0 ? Array.from(selectedTypes) : ["Story", "Epic"],
        statuses: selectedStatuses.size > 0 ? Array.from(selectedStatuses) : undefined,
        pageSize: 500,
      });
      const allKeys = allData.issues.map((i) => i.key);
      // Register all fetched issues so they can be found at import time
      allData.issues.forEach((issue) => issueRegistryRef.current.set(issue.key, issue));
      const allSelected = allKeys.length > 0 && allKeys.every((k) => selectedIssues.has(k));
      if (allSelected) {
        setSelectedIssues((prev) => {
          const next = new Set(prev);
          allKeys.forEach((k) => next.delete(k));
          return next;
        });
      } else {
        setSelectedIssues((prev) => {
          const next = new Set(prev);
          allKeys.forEach((k) => next.add(k));
          return next;
        });
      }
    } catch (err) {
      console.error("Failed to fetch all issues for Select All:", err);
      // Fallback: toggle only the current page
      const pageKeys = issueData?.issues.map((i) => i.key) ?? [];
      const allSelected = pageKeys.length > 0 && pageKeys.every((k) => selectedIssues.has(k));
      setSelectedIssues((prev) => {
        const next = new Set(prev);
        if (allSelected) pageKeys.forEach((k) => next.delete(k));
        else pageKeys.forEach((k) => next.add(k));
        return next;
      });
    } finally {
      setSelectingAll(false);
    }
  };

  const handleImport = async () => {
    if (selectedIssues.size === 0) return;
    setImporting(true);
    try {
      const result = await bulkImportJiraIssues(Array.from(selectedIssues));
      const selectedSummaries = Array.from(selectedIssues)
        .map((issueKey) => issueRegistryRef.current.get(issueKey))
        .filter((issue): issue is JiraIssueSummaryDTO => Boolean(issue));
      onImport(result.formattedText, Array.from(selectedIssues), selectedSummaries, result.requirements, selectedProject);
      handleClose();
    } catch (err) {
      console.error("Failed to import issues:", err);
    } finally {
      setImporting(false);
    }
  };

  const handleClose = () => {
    // If we had an initialProject, keep the step/project so re-open goes back to issues
    if (!initialProject) {
      setStep("projects");
      setSelectedProject(null);
    } else {
      // Reset to issues step (keep selected project)
      setStep("issues");
    }
    setProjects([]);
    setProjectSearch("");
    setIssueData(null);
    setSelectedIssues(new Set());
    setSelectedTypes(new Set());
    setSelectedStatuses(new Set());
    setPreviewedIssue(null);
    setIssueDetail(null);
    setIssueKeySearch("");
    setSearchedExtraIssues([]);
    pageTokensRef.current = new Map();
    setStatusFilterValue("all");
    onOpenChange(false);
  };

  const handleBack = () => {
    if (step === "issues") {
      setStep("projects");
      setSelectedIssues(new Set());
      setSelectedTypes(new Set());
      setSelectedStatuses(new Set());
      setPreviewedIssue(null);
      setIssueDetail(null);
      setIssueKeySearch("");
      setSearchedExtraIssues([]);
    }
  };

  // ── Render ─────────────────────────────────────────────────────────

  const hasNextPage = issueData ? !issueData.isLast : false;

  // Accumulate type→icon mappings across all fetches so the icon is never lost
  // when the active filter changes (e.g. switching from Epic to Story).
  const typeIconCacheRef = useRef<Map<string, string | null>>(new Map());
  useEffect(() => {
    (issueData?.issues ?? []).forEach((issue) => {
      if (issue.typeIconUrl && !typeIconCacheRef.current.has(issue.type)) {
        typeIconCacheRef.current.set(issue.type, issue.typeIconUrl);
      }
    });
  }, [issueData]);
  const typeIconMap = typeIconCacheRef.current;

  // Build the displayed list:
  // 1. Start with current-page issues.
  // 2. If search is active, filter by any of the comma-separated terms.
  // 3. Append fetched extras (from Jira) that aren't already on the page.
  const displayedIssues = (() => {
    const terms = issueKeySearch
      .split(",")
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean);

    const pageIssues = issueData?.issues ?? [];

    if (terms.length === 0) {
      return pageIssues;
    }

    // Filter page issues: include if key contains ANY term
    const filtered = pageIssues.filter((i) =>
      terms.some((t) => i.key.toLowerCase().includes(t))
    );

    // Append fetched extras not already represented in the filtered list
    const filteredKeys = new Set(filtered.map((i) => i.key.toUpperCase()));
    const extras = searchedExtraIssues.filter(
      (i) =>
        !filteredKeys.has(i.key.toUpperCase()) &&
        terms.some((t) => i.key.toLowerCase().includes(t)),
    );

    return [...filtered, ...extras];
  })();

  useEffect(() => {
    displayedIssues.forEach((issue) => {
      issueRegistryRef.current.set(issue.key, issue);
    });
  }, [displayedIssues]);

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className={cn("flex flex-col overflow-hidden", step === "issues" ? "max-w-6xl h-[90vh]" : "max-w-3xl max-h-[85vh]")}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {step !== "projects" && (
              <Button variant="ghost" size="icon" className="h-7 w-7" onClick={handleBack}>
                <ChevronLeft className="w-4 h-4" />
              </Button>
            )}
            {step === "projects" && "Select Project Space"}
            {step === "issues" && (
              <span>
                {selectedProject?.name}{" "}
                <Badge variant="outline" className="ml-1 text-xs">
                  {selectedProject?.key}
                </Badge>
              </span>
            )}
          </DialogTitle>
        </DialogHeader>

        <div className={cn("flex-1 min-h-0", step === "issues" ? "overflow-hidden" : "overflow-y-auto")}>
          {/* ── Step 1: Projects ──────────────────────────────────── */}
          {step === "projects" && (
            <div className="space-y-3 p-1">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                <Input
                  placeholder="Search Spaces"
                  className="pl-9"
                  value={projectSearch}
                  onChange={(e) => {
                    setProjectSearch(e.target.value);
                    fetchProjects(e.target.value);
                  }}
                />
              </div>
              {loadingProjects ? (
                <div className="flex items-center justify-center py-12">
                  <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />
                  <span className="ml-2 text-sm text-muted-foreground">Loading projects...</span>
                </div>
              ) : projectError ? (
                <div className="flex flex-col items-center justify-center py-12 text-destructive gap-2">
                  <p className="text-sm font-medium">Could not load Jira projects</p>
                  <p className="text-xs text-muted-foreground text-center max-w-xs">{projectError}</p>
                  {projectError.toLowerCase().includes("not configured") && (
                    <p className="text-xs text-muted-foreground">Go to <strong>Integrations</strong> and connect your Jira account first.</p>
                  )}
                </div>
              ) : projects.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-12 text-muted-foreground">
                  <FolderOpen className="w-8 h-8 mb-2" />
                  <p className="text-sm">No projects found</p>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {projects.map((project) => (
                    <button
                      key={project.id}
                      onClick={() => handleProjectSelect(project)}
                      className="flex items-center gap-3 p-3 rounded-lg border hover:border-primary hover:bg-primary/5 transition-all text-left"
                    >
                      {project.avatarUrl ? (
                        <img
                          src={project.avatarUrl}
                          alt={project.name}
                          className="w-8 h-8 rounded"
                        />
                      ) : (
                        <div className="w-8 h-8 rounded bg-muted flex items-center justify-center text-xs font-bold">
                          {project.key.slice(0, 2)}
                        </div>
                      )}
                      <div className="min-w-0">
                        <p className="text-sm font-medium truncate">{project.name}</p>
                        <p className="text-xs text-muted-foreground">{project.key}</p>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* ── Step 2: Issues ────────────────────────────────────── */}
          {step === "issues" && (
            <div className="flex gap-0 h-full">

              {/* ─ LEFT: filters + issue list ─ */}
              <div className="flex flex-col flex-1 min-w-0 gap-2 p-1 pr-3 overflow-hidden">

                {/* Issue ID search row */}
                <div className="relative flex-shrink-0">
                  <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground pointer-events-none" />
                  <input
                    type="text"
                    value={issueKeySearch}
                    onChange={(e) => handleSearchChange(e.target.value)}
                    placeholder="Search by Issue ID, e.g. ZQ-39 or ZQ-39, ZQ-40"
                    className="w-full pl-8 pr-8 py-1.5 text-xs border rounded-md bg-background focus:outline-none focus:ring-1 focus:ring-ring placeholder:text-muted-foreground"
                  />
                  {issueKeySearch && (
                    <button
                      type="button"
                      onClick={() => handleSearchChange("")}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                    >
                      ✕
                    </button>
                  )}
                  {searchingIssues && (
                    <Loader2 className="absolute right-2 top-1/2 -translate-y-1/2 w-3 h-3 animate-spin text-muted-foreground" />
                  )}
                </div>

                {/* Single unified filter row */}
                <div className="flex gap-1 items-center flex-shrink-0">
                  {/* All */}
                  <Button
                    variant={selectedTypes.size === 0 && selectedStatuses.size === 0 ? "default" : "outline"}
                    size="sm"
                    className="text-xs h-7"
                    onClick={clearAllFilters}
                  >
                    All
                  </Button>

                  <span className="text-muted-foreground/30 text-xs select-none px-0.5">|</span>

                  {/* Type filters */}
                  {ISSUE_TYPES.map((type) => (
                    <Button
                      key={type}
                      variant={selectedTypes.has(type) ? "default" : "outline"}
                      size="sm"
                      className="text-xs h-7"
                      onClick={() => toggleTypeFilter(type)}
                    >
                      <img
                        src={typeIconMap.get(type) ?? JIRA_LOGO_URL}
                        alt={type}
                        className="w-3.5 h-3.5 mr-1.5 object-contain"
                      />
                      {type}
                    </Button>
                  ))}

                  <span className="text-muted-foreground/30 text-xs select-none px-0.5">|</span>

                  <Select
                    value={statusFilterValue}
                    onValueChange={(value) => {
                      setStatusFilterValue(value);
                      if (value === "all") {
                        setSelectedStatuses(new Set());
                        pageTokensRef.current = new Map();
                        setIssuePage(1);
                        return;
                      }
                      setSelectedStatuses(new Set([value]));
                      pageTokensRef.current = new Map();
                      setIssuePage(1);
                    }}
                  >
                    <SelectTrigger className="h-7 w-[160px] text-xs">
                      <SelectValue placeholder="Issue status" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All statuses</SelectItem>
                      {STATIC_STATUSES.map((status) => (
                        <SelectItem key={status} value={status}>{status}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>

                  <div className="ml-auto flex items-center gap-2">
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-xs h-7"
                      onClick={selectAll}
                      disabled={selectingAll}
                    >
                      {selectingAll
                        ? <><Loader2 className="w-3 h-3 mr-1 animate-spin" />Selecting…</>
                        : issueData && issueData.issues.every((i) => selectedIssues.has(i.key))
                          ? "Deselect All"
                          : "Select All"}
                    </Button>
                    <Badge variant="secondary" className="text-xs">{selectedIssues.size} selected</Badge>
                  </div>
                </div>

                {/* Issue list — fills remaining space and scrolls */}
                {loadingIssues ? (
                  <div className="flex items-center justify-center py-8 flex-1">
                    <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />
                    <span className="ml-2 text-sm text-muted-foreground">Loading issues...</span>
                  </div>
                ) : !issueData || issueData.issues.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-12 flex-1 text-muted-foreground">
                    <FileText className="w-8 h-8 mb-2" />
                    <p className="text-sm">No issues found</p>
                    <p className="text-xs mt-1">Try adjusting the type or status filter</p>
                  </div>
                ) : (
                  <div className="flex-1 min-h-0 overflow-y-auto space-y-1 pr-1">
                    {displayedIssues.length === 0 ? (
                      <div className="flex flex-col items-center justify-center py-10 text-muted-foreground">
                        <Search className="w-6 h-6 mb-2 opacity-30" />
                        <p className="text-xs">No issues match &quot;{issueKeySearch}&quot;</p>
                        <p className="text-[10px] mt-1">Still searching Jira…</p>
                      </div>
                    ) : displayedIssues.map((issue) => (
                      <IssueRow
                        key={issue.key}
                        issue={issue}
                        selected={selectedIssues.has(issue.key)}
                        previewed={previewedIssue?.key === issue.key}
                        onToggle={() => toggleIssue(issue.key)}
                        onPreview={() => handleIssueClick(issue)}
                      />
                    ))}
                  </div>
                )}

                {/* Pagination + Import */}
                <div className="flex items-center justify-between pt-2 border-t flex-shrink-0 mt-auto">
                  <div className="flex items-center gap-1">
                    <Button
                      variant="outline"
                      size="icon"
                      className="h-7 w-7"
                      disabled={issuePage <= 1 || loadingIssues}
                      onClick={() => fetchIssues(issuePage - 1)}
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                    </Button>
                    <span className="text-xs text-muted-foreground px-2 min-w-[4rem] text-center">
                      Page {issuePage}{!hasNextPage && issueData ? ` / ${issuePage}` : ""}
                    </span>
                    <Button
                      variant="outline"
                      size="icon"
                      className="h-7 w-7"
                      disabled={!hasNextPage || loadingIssues}
                      onClick={() => fetchIssues(issuePage + 1)}
                    >
                      <ChevronRight className="w-3.5 h-3.5" />
                    </Button>
                    <span className="text-[10px] text-muted-foreground ml-1">10 / page</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button onClick={handleImport} disabled={selectedIssues.size === 0 || importing}>
                    {importing ? (
                      <><Loader2 className="w-4 h-4 mr-1.5 animate-spin" />Importing...</>
                    ) : (
                      <>Import {selectedIssues.size} Issue{selectedIssues.size !== 1 && "s"}</>
                    )}
                    </Button>
                  </div>
                </div>
              </div>

              {/* ─ RIGHT: issue detail panel ─ */}
              <div className="w-80 flex-shrink-0 border-l flex flex-col min-h-0">
                {previewedIssue ? (
                  <div className="flex-1 min-h-0 overflow-y-scroll overflow-x-hidden pl-4 pr-2 py-1">
                    <IssueDetailPanel
                      previewedIssue={previewedIssue}
                      detail={issueDetail}
                      loading={loadingDetail}
                    />
                  </div>
                ) : (
                  <div className="flex flex-col items-center justify-center h-full text-center text-muted-foreground gap-3 py-8">
                    <FileText className="w-10 h-10 opacity-40" />
                    <p className="text-sm">Click an issue to preview its details</p>
                  </div>
                )}
              </div>

            </div>
          )}

        </div>
      </DialogContent>
    </Dialog>
  );
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function getInitials(name: string | null): string {
  if (!name) return "?";
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function formatBytes(size: number): string {
  if (size < 1024) return `${size}B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)}KB`;
  return `${(size / 1024 / 1024).toFixed(1)}MB`;
}

function getStatusClass(status: string): string {
  const s = status.toLowerCase();
  if (s === "in progress") return "bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300";
  if (s === "to do" || s === "open") return "bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300";
  if (s === "on hold") return "bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300";
  if (s === "completed" || s === "done" || s === "resolved") return "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-300";
  if (s === "closed") return "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300";
  if (s === "blocked") return "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300";
  return "bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300";
}

function getPriorityClass(priority: string): string {
  const p = priority.toLowerCase();
  if (p === "highest" || p === "critical") return "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300";
  if (p === "high") return "bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-300";
  if (p === "medium") return "bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-300";
  if (p === "low") return "bg-blue-100 text-blue-600 dark:bg-blue-900/30 dark:text-blue-300";
  if (p === "lowest") return "bg-gray-100 text-gray-500 dark:bg-gray-800 dark:text-gray-400";
  return "bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300";
}

// ─── Issue Row ──────────────────────────────────────────────────────────────────────

function IssueRow({
  issue,
  selected,
  previewed,
  onToggle,
  onPreview,
}: {
  issue: JiraIssueSummaryDTO;
  selected: boolean;
  previewed: boolean;
  onToggle: () => void;
  onPreview: () => void;
}) {
  const initials = getInitials(issue.assignee);

  return (
    <div
      onClick={onPreview}
      className={cn(
        "flex items-center gap-2 px-2.5 py-2 rounded-lg border cursor-pointer transition-all text-sm",
        previewed ? "border-primary bg-primary/5" : "border-transparent hover:border-border hover:bg-muted/40",
      )}
    >
      {/* Checkbox — click does NOT propagate to row preview */}
      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); onToggle(); }}
        className={cn(
          "w-4.5 h-4.5 w-[18px] h-[18px] rounded border-2 flex items-center justify-center flex-shrink-0 transition-colors",
          selected ? "border-primary bg-primary text-primary-foreground" : "border-muted-foreground/30 hover:border-primary/50",
        )}
      >
        {selected && <Check className="w-2.5 h-2.5" />}
      </button>

      {/* Type Icon */}
      {issue.typeIconUrl && (
        <img src={issue.typeIconUrl} alt={issue.type} className="w-4 h-4 object-contain flex-shrink-0" />
      )}

      {/* Issue Key */}
      <span className="text-[11px] font-mono font-semibold text-primary flex-shrink-0 w-16 truncate">
        {issue.key}
      </span>

      {/* Issue Type badge */}
      {issue.type && (
        <span className="text-[10px] px-1.5 py-0.5 rounded border bg-muted text-muted-foreground font-medium flex-shrink-0">
          {issue.type}
        </span>
      )}

      {/* Separator */}
      <span className="text-muted-foreground/30 flex-shrink-0 text-xs">|</span>

      {/* Summary — fills available space */}
      <p className="flex-1 text-xs truncate min-w-0 text-foreground">{issue.summary}</p>

      {/* Priority badge */}
      {issue.priority && (
        <span className={cn("text-[10px] px-1.5 py-0.5 rounded font-medium flex-shrink-0", getPriorityClass(issue.priority))}>
          {issue.priority}
        </span>
      )}

      {/* Status pill */}
      {issue.status && (
        <span className={cn("text-[10px] px-1.5 py-0.5 rounded-full font-medium flex-shrink-0", getStatusClass(issue.status))}>
          {issue.status}
        </span>
      )}

      {/* Assignee avatar with initials */}
      <div
        title={issue.assignee ?? "Unassigned"}
        className={cn(
          "w-6 h-6 rounded-full flex items-center justify-center flex-shrink-0 text-[9px] font-bold",
          issue.assignee ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground",
        )}
      >
        {issue.assignee ? initials : <User className="w-3 h-3" />}
      </div>
    </div>
  );
}

// ─── Detail Row helper ─────────────────────────────────────────────────────────────

function DetailRow({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex items-start gap-2">
      <span className="text-[11px] text-muted-foreground w-20 flex-shrink-0 pt-0.5">{label}</span>
      <div className="flex-1 min-w-0">{value}</div>
    </div>
  );
}

function LinkifiedText({ text, className }: { text: string; className?: string }) {
  const segments = text.split(/(https?:\/\/[^\s)\]]+)/g);

  return (
    <p className={className}>
      {segments.map((segment, index) => {
        if (/^https?:\/\//.test(segment)) {
          return (
            <a
              key={`${segment}-${index}`}
              href={segment}
              target="_blank"
              rel="noopener noreferrer"
              className="text-primary underline underline-offset-2 break-all"
            >
              {segment}
            </a>
          );
        }

        return <span key={`${index}-${segment.slice(0, 12)}`}>{segment}</span>;
      })}
    </p>
  );
}

// ─── Auth-protected attachment click ──────────────────────────────────────────
// Opens the file via a blob URL fetched with the current auth token,
// avoiding 404s caused by un-authenticated direct Jira/API links.

async function openAttachmentWithAuth(url: string, filename: string) {
  const token = getAuthToken();
  try {
    const response = await fetch(url, {
      headers: token ? { authorization: `Bearer ${token}` } : undefined,
      credentials: "include",
    });
    if (!response.ok) {
      // Fallback: let the browser try opening the URL directly
      window.open(url, "_blank", "noopener,noreferrer");
      return;
    }
    const blob = await response.blob();
    const objectUrl = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = objectUrl;
    anchor.download = filename;
    anchor.target = "_blank";
    anchor.rel = "noopener noreferrer";
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
  } catch {
    window.open(url, "_blank", "noopener,noreferrer");
  }
}

function AttachmentPreviewList({
  attachments,
  resolvedUrls,
  compact = false,
}: {
  attachments: Array<{
    id: string;
    filename: string;
    mimeType: string;
    url: string;
    thumbnailUrl?: string;
    size: number;
  }>;
  resolvedUrls?: Record<string, string>;
  compact?: boolean;
}) {
  if (attachments.length === 0) return null;

  const imageAttachments = attachments.filter((attachment) => attachment.mimeType.startsWith("image/"));
  const fileAttachments = attachments.filter((attachment) => !attachment.mimeType.startsWith("image/"));

  return (
    <div className="space-y-2">
      {imageAttachments.length > 0 && (
        <div className={cn("grid gap-1.5", compact ? "grid-cols-3" : "grid-cols-2")}>
          {imageAttachments.map((attachment) => {
            const blobUrl = resolvedUrls?.[attachment.id];
            return (
              <button
                key={attachment.id}
                type="button"
                onClick={() => openAttachmentWithAuth(attachment.url, attachment.filename)}
                className="block group text-left"
              >
                {blobUrl ? (
                  <img
                    src={blobUrl}
                    alt={attachment.filename}
                    className={cn(
                      "w-full object-cover rounded border group-hover:opacity-80 transition-opacity",
                      compact ? "h-14" : "h-16",
                    )}
                  />
                ) : (
                  <div className={cn(
                    "w-full bg-muted rounded border flex items-center justify-center",
                    compact ? "h-14" : "h-16",
                  )}>
                    <ImageIcon className="w-5 h-5 text-muted-foreground" />
                  </div>
                )}
                <p className="text-[10px] text-muted-foreground truncate mt-0.5">{attachment.filename}</p>
              </button>
            );
          })}
        </div>
      )}

      {fileAttachments.length > 0 && (
        <div className="space-y-1">
          {fileAttachments.map((attachment) => (
            <button
              key={attachment.id}
              type="button"
              onClick={() => openAttachmentWithAuth(attachment.url, attachment.filename)}
              className="flex items-center gap-1.5 text-xs text-primary hover:underline"
            >
              <Paperclip className="w-3 h-3 flex-shrink-0" />
              <span className="truncate">{attachment.filename}</span>
              <span className="text-muted-foreground flex-shrink-0">({formatBytes(attachment.size)})</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── Issue Detail Panel ────────────────────────────────────────────────────────

function IssueDetailPanel({
  previewedIssue,
  detail,
  loading,
}: {
  previewedIssue: JiraIssueSummaryDTO;
  detail: NormalizedRequirement | null;
  loading: boolean;
}) {
  const metadata = (detail?.metadata ?? {}) as Record<string, unknown>;
  type LinkedIssue = { type: string; key: string; summary: string; status: string | null };
  const linkedIssues = (metadata.linkedIssues ?? []) as LinkedIssue[];
  const descriptionAttachments = (metadata.descriptionAttachments ?? []) as Array<{
    id: string;
    filename: string;
    mimeType: string;
    url: string;
    thumbnailUrl?: string;
    size: number;
  }>;
  const attachments = useMemo(() => detail?.attachments ?? [], [detail]);
  const images = attachments.filter((a) => a.mimeType.startsWith("image/"));
  const files = attachments.filter((a) => !a.mimeType.startsWith("image/"));
  const comments = detail?.comments ?? [];
  const attachmentRequestKey = useMemo(
    () => attachments.map((attachment) => `${attachment.id}:${attachment.url}`).join("|"),
    [attachments],
  );
  const externalLinks = Array.from(
    new Map(
      comments
        .flatMap((comment) => comment.links)
        .map((link) => [link.url, link] as const),
    ).values(),
  );

  const reporter = typeof metadata.reporter === "string" ? metadata.reporter : null;
  const [attachmentBlobUrls, setAttachmentBlobUrls] = useState<Record<string, string>>({});

  useEffect(() => {
    const detailAttachments = detail?.attachments ?? [];

    if (!detail || detailAttachments.length === 0) {
      return;
    }

    let cancelled = false;
    const createdUrls: string[] = [];

    const loadAttachments = async () => {
      const token = getAuthToken();
      const entries = await Promise.all(
        detailAttachments.map(async (attachment) => {
          try {
            const response = await fetch(attachment.url, {
              headers: token ? { authorization: `Bearer ${token}` } : undefined,
              credentials: "include",
            });

            if (!response.ok) {
              return null;
            }

            const blob = await response.blob();
            const objectUrl = URL.createObjectURL(blob);
            createdUrls.push(objectUrl);
            return [attachment.id, objectUrl] as const;
          } catch {
            return null;
          }
        }),
      );

      if (cancelled) return;
      setAttachmentBlobUrls(Object.fromEntries(entries.filter((entry): entry is readonly [string, string] => Boolean(entry))));
    };

    void loadAttachments();

    return () => {
      cancelled = true;
      createdUrls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [detail, attachmentRequestKey]);

  return (
    <div className="space-y-3 py-1">

      {/* ─ Compact info bar: ID · Type · Status · Priority · Reporter */}
      <div className="flex items-center gap-1.5 flex-wrap pb-2 border-b">
        <span className="text-[11px] font-mono font-bold text-primary">{previewedIssue.key}</span>
        {previewedIssue.type && (
          <Badge variant="outline" className="text-[10px] px-1.5 py-0">{previewedIssue.type}</Badge>
        )}
        {previewedIssue.status && (
          <span className={cn("text-[10px] px-1.5 py-0.5 rounded-full font-medium", getStatusClass(previewedIssue.status))}>
            {previewedIssue.status}
          </span>
        )}
        {previewedIssue.priority && (
          <span className={cn("text-[10px] px-1.5 py-0.5 rounded font-medium", getPriorityClass(previewedIssue.priority))}>
            {previewedIssue.priority}
          </span>
        )}
        {(reporter || loading) && (
          <span className="text-[10px] text-muted-foreground flex items-center gap-0.5">
            <User className="w-2.5 h-2.5" />
            {reporter ?? <Loader2 className="w-2.5 h-2.5 animate-spin" />}
          </span>
        )}
      </div>

      {/* ─ Summary title */}
      <h3 className="text-sm font-semibold leading-snug">{previewedIssue.summary}</h3>

      {/* Loading indicator for detail fetch */}
      {loading && (
        <div className="flex items-center gap-2 text-muted-foreground">
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
          <span className="text-xs">Loading details…</span>
        </div>
      )}

      {/* ─ Secondary metadata */}
      <div className="space-y-1.5">
        {previewedIssue.assignee && (
          <DetailRow label="Assignee" value={
            <div className="flex items-center gap-1.5">
              <div className="w-5 h-5 rounded-full bg-primary/10 flex items-center justify-center flex-shrink-0">
                <span className="text-[9px] font-bold text-primary">{getInitials(previewedIssue.assignee)}</span>
              </div>
              <span className="text-xs truncate">{previewedIssue.assignee}</span>
            </div>
          } />
        )}
        {previewedIssue.storyPoints !== null && (
          <DetailRow label="Story Pts" value={
            <div className="flex items-center gap-1">
              <Zap className="w-3 h-3 text-muted-foreground" />
              <span className="text-xs font-medium">{previewedIssue.storyPoints}</span>
            </div>
          } />
        )}

      </div>

      {/* ─ Labels */}
      {previewedIssue.labels.length > 0 && (
        <div>
          <p className="text-[11px] font-medium text-muted-foreground mb-1 flex items-center gap-1">
            <Tag className="w-3 h-3" /> Labels
          </p>
          <div className="flex flex-wrap gap-1">
            {previewedIssue.labels.map((l) => (
              <Badge key={l} variant="secondary" className="text-[10px]">{l}</Badge>
            ))}
          </div>
        </div>
      )}

      {/* ─ Description (full detail only) */}
      {detail?.description && (
        <div>
          <p className="text-[11px] font-medium text-muted-foreground mb-1">Description</p>
          <LinkifiedText text={detail.description} className="text-xs text-foreground/80 whitespace-pre-wrap" />
          {descriptionAttachments.length > 0 && (
            <div className="mt-2">
              <p className="text-[10px] font-medium text-muted-foreground mb-1">Referenced attachments</p>
              <AttachmentPreviewList attachments={descriptionAttachments} resolvedUrls={attachmentBlobUrls} compact />
            </div>
          )}
        </div>
      )}

      {/* ─ Acceptance Criteria */}
      {detail && detail.acceptanceCriteria.length > 0 && (
        <div>
          <p className="text-[11px] font-medium text-muted-foreground mb-1">Acceptance Criteria</p>
          <ol className="space-y-1">
            {detail.acceptanceCriteria.map((ac, i) => (
              <li key={i} className="text-xs flex gap-1.5">
                <span className="text-muted-foreground flex-shrink-0">{i + 1}.</span>
                <span>{ac}</span>
              </li>
            ))}
          </ol>
        </div>
      )}

      {/* ─ Screenshots (image attachments) */}
      {images.length > 0 && (
        <div>
          <p className="text-[11px] font-medium text-muted-foreground mb-1.5 flex items-center gap-1">
            <ImageIcon className="w-3 h-3" /> Screenshots
          </p>
          <AttachmentPreviewList attachments={images} resolvedUrls={attachmentBlobUrls} />
        </div>
      )}

      {/* ─ File Attachments (non-image) */}
      {files.length > 0 && (
        <div>
          <p className="text-[11px] font-medium text-muted-foreground mb-1 flex items-center gap-1">
            <Paperclip className="w-3 h-3" /> Attachments
          </p>
          <AttachmentPreviewList attachments={files} resolvedUrls={attachmentBlobUrls} compact />
        </div>
      )}

      {/* ─ Linked Issues */}
      {linkedIssues.length > 0 && (
        <div>
          <p className="text-[11px] font-medium text-muted-foreground mb-1 flex items-center gap-1">
            <Link2 className="w-3 h-3" /> Linked Issues
          </p>
          <div className="space-y-1.5">
            {linkedIssues.map((link) => (
              <div key={link.key} className="flex items-start gap-1.5 text-xs">
                <span className="text-muted-foreground italic flex-shrink-0">{link.type}:</span>
                <span className="font-mono text-primary flex-shrink-0">{link.key}</span>
                <span className="truncate text-foreground/70">{link.summary}</span>
                {link.status && (
                  <span className={cn("text-[9px] px-1 rounded-full flex-shrink-0 font-medium", getStatusClass(link.status))}>
                    {link.status}
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {externalLinks.length > 0 && (
        <div>
          <p className="text-[11px] font-medium text-muted-foreground mb-1 flex items-center gap-1">
            <ExternalLink className="w-3 h-3" /> Links
          </p>
          <div className="space-y-1">
            {externalLinks.map((link) => (
              <a
                key={link.url}
                href={link.url}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-1.5 text-xs text-primary hover:underline break-all"
              >
                <ExternalLink className="w-3 h-3 flex-shrink-0" />
                <span>{link.text}</span>
              </a>
            ))}
          </div>
        </div>
      )}

      {/* ─ Comments */}
      {comments.length > 0 && (
        <div>
          <p className="text-[11px] font-medium text-muted-foreground mb-1 flex items-center gap-1">
            <MessageSquare className="w-3 h-3" /> Comments ({comments.length})
          </p>
          <div className="space-y-1.5">
            {comments.slice(0, 3).map((comment) => (
              <div key={comment.id} className="text-xs bg-muted/50 rounded p-2 space-y-1">
                <div className="flex items-center justify-between gap-2 text-[10px] text-muted-foreground">
                  <span className="font-medium text-foreground/80">{comment.author}</span>
                  {comment.created && (
                    <span>{new Date(comment.created).toLocaleString()}</span>
                  )}
                </div>
                <LinkifiedText text={comment.body} className="text-foreground/80 whitespace-pre-wrap" />
                {comment.attachments.length > 0 && (
                  <div className="pt-0.5">
                    <p className="text-[10px] font-medium text-muted-foreground mb-1">Attachments in this comment</p>
                    <AttachmentPreviewList attachments={comment.attachments} resolvedUrls={attachmentBlobUrls} compact />
                  </div>
                )}
                {comment.links.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-0.5">
                    {comment.links.map((link) => (
                      <a
                        key={`${comment.id}-${link.url}`}
                        href={link.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[10px] text-primary hover:underline"
                      >
                        <ExternalLink className="w-2.5 h-2.5" />
                        <span className="max-w-48 truncate">{link.text}</span>
                      </a>
                    ))}
                  </div>
                )}
              </div>
            ))}
            {comments.length > 3 && (
              <p className="text-[10px] text-muted-foreground">+{comments.length - 3} more</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
