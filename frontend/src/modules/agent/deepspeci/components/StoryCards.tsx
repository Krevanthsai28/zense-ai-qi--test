"use client";

import { useMemo, useState, useCallback, useRef, useEffect } from "react";
import {
  ChevronDown,
  ChevronUp,
  AlertTriangle,
  CheckCircle2,
  Edit3,
  Trash2,
  Plus,
  XCircle,
  Cloud,
  ExternalLink,
  Zap,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { DeepSpecResult, InvestCompliance, UserStory, StoryApprovalStatus, JiraSourceMeta } from "../types";
import { UserStoryEditorModal } from "./UserStoryEditorModal";

interface StoryCardsProps {
  result: DeepSpecResult;
  onResultChange?: (result: DeepSpecResult) => void;
  // Story-level approval for KB save
  onStoryApprovalChange?: (storyId: string, status: StoryApprovalStatus) => void;
  onPushToJira?: () => void;
  /** Disable the Push to Jira button (e.g. no approved stories yet) */
  pushToJiraDisabled?: boolean;
  /** Ordered Jira issue keys matching user_stories by index */
  jiraSourceKeys?: string[];
  /** Parallel array of Jira issue types ("Epic", "Story", etc.) */
  jiraSourceTypes?: string[];
  /** Full issue metadata keyed by Jira key — used for the Epic details popup */
  jiraSourceMeta?: Record<string, JiraSourceMeta>;
  /** Jira base URL for building issue links (e.g. https://myorg.atlassian.net) */
  jiraBaseUrl?: string;
}

const INVEST_KEYS: Array<keyof Omit<InvestCompliance, "story_id" | "issues">> = [
  "independent",
  "negotiable",
  "valuable",
  "estimable",
  "small",
  "testable",
];

const INVEST_LABELS: Record<string, string> = {
  independent: "I",
  negotiable: "N",
  valuable: "V",
  estimable: "E",
  small: "S",
  testable: "T",
};

function InvestBadges({ compliance }: { compliance: InvestCompliance }) {
  return (
    <div className="flex gap-1 flex-wrap">
      {INVEST_KEYS.map((key) => {
        const pass = compliance[key] as boolean;
        return (
          <span
            key={key}
            title={key.charAt(0).toUpperCase() + key.slice(1)}
            className={cn(
              "inline-flex w-6 h-6 items-center justify-center rounded text-xs font-bold",
              pass
                ? "bg-green-100 text-green-700"
                : "bg-red-100 text-red-600",
            )}
          >
            {INVEST_LABELS[key]}
          </span>
        );
      })}
    </div>
  );
}

interface StoryCardProps {
  story: UserStory;
  original?: UserStory;
  improvementNotes?: string;
  compliance?: InvestCompliance;
  onEditClick?: () => void;
  onDeleteStory?: () => void;
  // Story-level approval for KB save
  onStoryApprovalChange?: (status: 'approved' | 'rejected' | 'pending') => void;
  // Multi-select for bulk operations
  selected?: boolean;
  onToggleSelect?: () => void;
  /** Jira issue key to show as a link alongside the AI-generated story_id */
  jiraKey?: string;
  /** Issue type of the Jira source ("Epic", "Story", etc.) */
  jiraSourceType?: string;
  /** Full metadata for the source issue — used to show Epic details popup */
  jiraSourceDetail?: JiraSourceMeta;
  /** Jira base URL for building issue links */
  jiraBaseUrl?: string;
}

const APPROVAL_PILL: Record<StoryApprovalStatus | 'untouched', { label: string; cls: string }> = {
  approved:  { label: "Approved",  cls: "bg-green-100 text-green-700 border-green-300" },
  rejected:  { label: "Rejected",  cls: "bg-red-100 text-red-700 border-red-300" },
  pending:   { label: "Pending",   cls: "bg-yellow-100 text-yellow-700 border-yellow-300" },
  untouched: { label: "Untouched", cls: "bg-muted text-muted-foreground border-border" },
};

// ─── Epic details popup badge ─────────────────────────────────────────────────
function EpicBadge({ jiraKey, jiraBaseUrl, detail }: { jiraKey: string; jiraBaseUrl?: string; detail?: JiraSourceMeta }) {
  const [open, setOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [open]);

  return (
    <div ref={wrapperRef} className="relative inline-flex shrink-0">
      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); setOpen((v) => !v); }}
        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-mono bg-violet-50 border-violet-200 text-violet-700 hover:bg-violet-100 dark:bg-violet-950/30 dark:border-violet-800 dark:text-violet-400 transition-colors cursor-pointer"
        title="Click to view Epic details"
      >
        <Zap className="w-2.5 h-2.5" />
        Epic: {jiraKey}
      </button>

      {open && (
        <div
          className="absolute top-full left-0 mt-1.5 z-50 w-72 rounded-xl border border-border bg-card shadow-lg p-3 space-y-2"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header row */}
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-xs font-semibold text-violet-700 dark:text-violet-400 flex items-center gap-1">
              <Zap className="w-3 h-3" />
              {jiraKey}
            </span>
            {jiraBaseUrl && (
              <a
                href={`${jiraBaseUrl}/browse/${jiraKey}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[10px] text-muted-foreground hover:text-foreground transition-colors"
                title="Open in Jira"
              >
                <ExternalLink className="w-3 h-3" />
                Open in Jira
              </a>
            )}
          </div>

          {/* Summary */}
          {detail?.summary ? (
            <p className="text-sm font-medium leading-snug text-foreground">{detail.summary}</p>
          ) : (
            <p className="text-xs text-muted-foreground italic">No summary available</p>
          )}

          {/* Chips: status, priority, labels */}
          {(detail?.status || detail?.priority || (detail?.labels && detail.labels.length > 0)) && (
            <div className="flex flex-wrap gap-1.5">
              {detail?.status && (
                <span className="px-2 py-0.5 rounded-full text-[10px] bg-muted border border-border text-muted-foreground">
                  {detail.status}
                </span>
              )}
              {detail?.priority && (
                <span className="px-2 py-0.5 rounded-full text-[10px] bg-muted border border-border text-muted-foreground">
                  {detail.priority}
                </span>
              )}
              {detail?.labels?.slice(0, 4).map((l) => (
                <span key={l} className="px-2 py-0.5 rounded-full text-[10px] bg-muted border border-border text-muted-foreground">
                  {l}
                </span>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function StoryCard({ story, original, improvementNotes, compliance, onEditClick, onDeleteStory, onStoryApprovalChange, selected, onToggleSelect, jiraKey, jiraSourceType, jiraSourceDetail, jiraBaseUrl }: StoryCardProps) {
  const [expanded, setExpanded] = useState(false);
  const [showDiff, setShowDiff] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const canEdit = !!onEditClick;
  const canDelete = !!onDeleteStory;
  const statusKey: StoryApprovalStatus | 'untouched' = story.approval_status ?? 'untouched';
  const statusPill = APPROVAL_PILL[statusKey];

  // Show comparison toggle if both original and refined story exist
  const hasOriginal = !!original;
  const descChanged = hasOriginal && original.description !== story.description;
  const acChanged = hasOriginal && (
    JSON.stringify(original.acceptance_criteria ?? []) !== JSON.stringify(story.acceptance_criteria ?? [])
  );

  return (
    <div className={cn(
      "rounded-xl border bg-card overflow-hidden",
      confirmDelete
        ? "border-destructive/50"
        : story.approval_status === "approved"
          ? "border-green-300 bg-green-50/40"
          : story.approval_status === "rejected"
            ? "border-red-200 bg-red-50/30"
            : "border-border",
    )}>
      {/* Delete confirmation banner */}
      {confirmDelete && (
        <div className="bg-destructive/10 border-b border-destructive/30 px-4 py-3 flex items-center justify-between gap-3">
          <p className="text-sm text-destructive font-medium">
            Delete &ldquo;{story.story_id} — {story.title}&rdquo;?
          </p>
          <div className="flex items-center gap-2 shrink-0">
            <Button
              variant="destructive"
              size="sm"
              className="h-7 text-xs gap-1"
              onClick={() => { onDeleteStory?.(); setConfirmDelete(false); }}
            >
              <Trash2 className="w-3 h-3" /> Delete
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="h-7 text-xs"
              onClick={() => setConfirmDelete(false)}
            >
              Cancel
            </Button>
          </div>
        </div>
      )}

      {/* Header */}
      <div className="flex items-start justify-between gap-2 p-4">
        {onToggleSelect && (
          <input
            type="checkbox"
            checked={!!selected}
            onChange={onToggleSelect}
            onClick={(e) => e.stopPropagation()}
            className="mt-1.5 shrink-0 accent-primary"
            aria-label="Select story"
          />
        )}
        <button
          className="flex-1 min-w-0 text-left hover:bg-muted/40 -m-1 p-1 rounded-lg transition-colors"
          onClick={() => setExpanded((v) => !v)}
        >
          <div className="space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <Badge variant="outline" className="text-xs font-mono shrink-0">
                {story.story_id}
              </Badge>
              {jiraKey && (() => {
                const isEpic = jiraSourceType?.toLowerCase() === "epic";
                return isEpic ? (
                  <EpicBadge jiraKey={jiraKey} jiraBaseUrl={jiraBaseUrl} detail={jiraSourceDetail} />
                ) : (
                  <a
                    href={jiraBaseUrl ? `${jiraBaseUrl}/browse/${jiraKey}` : "#"}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(e) => e.stopPropagation()}
                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-mono bg-blue-50 border-blue-200 text-blue-700 hover:bg-blue-100 dark:bg-blue-950/30 dark:border-blue-800 dark:text-blue-400 transition-colors shrink-0"
                    title={`Open Story ${jiraKey} in Jira`}
                  >
                    <ExternalLink className="w-2.5 h-2.5" />
                    {jiraKey}
                  </a>
                );
              })()}
              <span
                className={cn(
                  "inline-flex items-center px-1.5 py-0.5 rounded border text-[10px] font-semibold",
                  statusPill.cls,
                )}
              >
                {statusPill.label}
              </span>
              {story.edited && (
                <span className="inline-flex items-center px-1.5 py-0.5 rounded border bg-amber-50 border-amber-300 text-amber-700 text-[10px] font-semibold">
                  Edited
                </span>
              )}
              {compliance && <InvestBadges compliance={compliance} />}
            </div>
            <p className="text-sm font-medium leading-snug">{story.title}</p>
          </div>
        </button>

        <div className="flex items-center gap-1 shrink-0 mt-0.5">
          {/* Edit button → opens modal */}
          {canEdit && (
            <Button
              variant="ghost"
              size="sm"
              className="h-8 w-8 p-0"
              onClick={(e) => { e.stopPropagation(); onEditClick?.(); }}
              title="Edit story"
            >
              <Edit3 className="w-4 h-4" />
            </Button>
          )}
          {/* Delete button */}
          {canDelete && (
            <Button
              variant="ghost"
              size="sm"
              className="h-8 w-8 p-0 text-muted-foreground hover:text-destructive"
              onClick={(e) => { e.stopPropagation(); setConfirmDelete(true); }}
              title="Delete story"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </Button>
          )}
          {/* Story approval buttons */}
          {onStoryApprovalChange && (
            <div className="flex items-center gap-0.5 border-l border-border pl-1.5 ml-0.5">
              <Button
                variant="ghost"
                size="sm"
                className={cn(
                  "h-8 w-8 p-0 transition-colors",
                  story.approval_status === "approved"
                    ? "text-green-600 bg-green-50 hover:bg-green-100"
                    : "text-muted-foreground hover:text-green-600 hover:bg-green-50"
                )}
                onClick={(e) => {
                  e.stopPropagation();
                  onStoryApprovalChange(story.approval_status === "approved" ? "pending" : "approved");
                }}
                title={story.approval_status === "approved" ? "Remove approval" : "Approve story"}
              >
                <CheckCircle2 className="w-4 h-4" />
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className={cn(
                  "h-8 w-8 p-0 transition-colors",
                  story.approval_status === "rejected"
                    ? "text-red-600 bg-red-50 hover:bg-red-100"
                    : "text-muted-foreground hover:text-red-600 hover:bg-red-50"
                )}
                onClick={(e) => {
                  e.stopPropagation();
                  onStoryApprovalChange(story.approval_status === "rejected" ? "pending" : "rejected");
                }}
                title={story.approval_status === "rejected" ? "Remove rejection" : "Reject story"}
              >
                <XCircle className="w-4 h-4" />
              </Button>
            </div>
          )}
          {/* Expand/collapse */}
          <Button
            variant="ghost"
            size="sm"
            className="h-8 w-8 p-0"
            onClick={() => setExpanded((v) => !v)}
          >
            {expanded ? (
              <ChevronUp className="w-4 h-4 text-muted-foreground" />
            ) : (
              <ChevronDown className="w-4 h-4 text-muted-foreground" />
            )}
          </Button>
        </div>
      </div>

      {/* Expanded body */}
      {expanded && (
        <div className="px-4 pb-4 space-y-4 border-t border-border pt-4">
          {/* Refinement error banner */}
          {story._refinement_error && (
            <div className="bg-red-50 border border-red-300 rounded-md px-3 py-2 text-sm text-red-700 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0 text-red-500" />
              <span>Refinement issue: {story._refinement_error}</span>
            </div>
          )}

          {/* Story description — read-only (edit via modal) */}
          <p className="text-sm text-foreground leading-relaxed">
            {story.description}
          </p>

          {/* Acceptance criteria — read-only with AC voting */}
          {(story.acceptance_criteria?.length ?? 0) > 0 && (
            <div>
              <div className="flex items-center gap-2 mb-2">
                <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                  Acceptance Criteria
                </p>
                {story.ac_quality?.refinement_confidence === "refined" && (
                  <Badge variant="outline" className="text-[10px] px-1.5 py-0 border-emerald-400 text-emerald-700 bg-emerald-50">
                    <CheckCircle2 className="w-3 h-3 mr-0.5" />
                    Refined and optimized
                  </Badge>
                )}
                {story.ac_quality?.refinement_confidence === "minor_improvements" && (
                  <Badge variant="outline" className="text-[10px] px-1.5 py-0 border-amber-400 text-amber-700 bg-amber-50">
                    <AlertTriangle className="w-3 h-3 mr-0.5" />
                    Minor improvements possible
                  </Badge>
                )}
                {!story.ac_quality?.refinement_confidence && (story.ac_quality?.weak ?? 0) > 0 && (
                  <Badge variant="destructive" className="text-[10px] px-1.5 py-0">
                    <AlertTriangle className="w-3 h-3 mr-0.5" />
                    {story.ac_quality!.weak} error
                  </Badge>
                )}
                {!story.ac_quality?.refinement_confidence && (story.ac_quality?.warning ?? 0) > 0 && (
                  <Badge variant="outline" className="text-[10px] px-1.5 py-0 border-amber-400 text-amber-700 bg-amber-50">
                    <AlertTriangle className="w-3 h-3 mr-0.5" />
                    {story.ac_quality!.warning} warning
                  </Badge>
                )}
              </div>
              <ul className="space-y-1.5">
                {(story.acceptance_criteria ?? []).map((ac, i) => {
                  const acDetail = story.ac_quality?.details?.[i];
                  const isPostRefinement = !!story.ac_quality?.refinement_confidence;
                  const rawSeverity = acDetail?.severity ?? (acDetail && !acDetail.valid ? "error" : "ok");
                  const severity = isPostRefinement && rawSeverity === "error" ? "warning" : rawSeverity;
                  const isError = severity === "error";
                  const isWarning = severity === "warning";
                  return (
                    <li key={i} className={cn(
                      "flex gap-2 text-sm rounded-md px-1.5 py-1 -mx-1.5",
                      isError && "bg-red-50 border border-red-200",
                      isWarning && "bg-amber-50 border border-amber-200",
                    )}>
                      <span className={cn(
                        "font-mono text-xs mt-0.5 shrink-0",
                        isError ? "text-red-500" : isWarning ? "text-amber-600" : "text-primary"
                      )}>
                        {String(i + 1).padStart(2, "0")}
                      </span>
                      <div className="flex-1">
                        <span className="leading-relaxed">{ac}</span>
                        {(isError || isWarning) && acDetail && acDetail.issues.length > 0 && (
                          <div className={cn(
                            "mt-1 text-xs flex items-start gap-1",
                            isError ? "text-red-600" : "text-amber-600"
                          )}>
                            <AlertTriangle className="w-3 h-3 mt-0.5 shrink-0" />
                            <span>{acDetail.issues.join("; ")}</span>
                          </div>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {/* Improvement notes */}
          {improvementNotes && (
            <div className="rounded-lg bg-blue-50 border border-blue-200 p-3">
              <p className="text-xs font-semibold text-blue-700 mb-1">Refinement Notes</p>
              <p className="text-xs text-blue-800">{improvementNotes}</p>
            </div>
          )}

          {/* INVEST issues */}
          {compliance?.issues && compliance.issues.length > 0 && (
            <div className="rounded-lg bg-yellow-50 border border-yellow-200 p-3">
              <p className="text-xs font-semibold text-yellow-700 mb-1">INVEST Issues</p>
              <ul className="space-y-0.5">
                {compliance.issues.map((issue, i) => (
                  <li key={i} className="text-xs text-yellow-800">• {issue}</li>
                ))}
              </ul>
            </div>
          )}

          {/* Diff toggle */}
          {hasOriginal && (
            <div>
              <button
                onClick={() => setShowDiff((v) => !v)}
                className="text-xs text-primary hover:underline"
              >
                {showDiff ? "Hide" : "Show"} original vs refined
              </button>
              {showDiff && (
                <div className="mt-3 space-y-4">
                  {/* Section 1: Description comparison */}
                  {descChanged && (
                    <div>
                      <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">
                        Description
                      </p>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <div className="rounded-lg bg-red-50 border border-red-200 p-3">
                          <p className="text-xs font-semibold text-red-600 mb-1">Original</p>
                          <p className="text-xs text-red-800 leading-relaxed">
                            {original!.description}
                          </p>
                        </div>
                        <div className="rounded-lg bg-green-50 border border-green-200 p-3">
                          <p className="text-xs font-semibold text-green-600 mb-1">Refined</p>
                          <p className="text-xs text-green-800 leading-relaxed">
                            {story.description}
                          </p>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Section 2: Acceptance Criteria comparison */}
                  {acChanged && (() => {
                    // Strip metadata noise the LLM sometimes emits as AC items:
                    // • Header-only labels like "Criteria:"
                    // • "Generated X by Y." lines
                    // • Raw JSON outer-field fragments leaking from backend
                    //   (improvement_notes / invest_compliance / duplication_report)
                    // • Lines beginning with JSON closing/opening brackets
                    const acNoise = /^[\w][\w\s]*:\s*$|^Generated\s+\S+\s+by\s+\w+\.?$|"(?:improvement_notes|invest_compliance|duplication_report|user_stories)"\s*:|^[}\]]/i;
                    const origAC = (original!.acceptance_criteria ?? []).filter(ac => !acNoise.test(ac.trim()));
                    const refinedAC = (story.acceptance_criteria ?? []).filter(ac => !acNoise.test(ac.trim()));
                    // Build a set of original AC texts for detecting new ACs
                    const origACSet = new Set(origAC.map(ac => ac.trim()));
                    return (
                      <div>
                        <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">
                          Acceptance Criteria
                        </p>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                          {/* Original ACs — rendered independently */}
                          <div className="rounded-lg bg-red-50 border border-red-200 p-3">
                            <p className="text-xs font-semibold text-red-600 mb-2">
                              Original ({origAC.length})
                            </p>
                            <ul className="space-y-1.5">
                              {origAC.map((ac, i) => (
                                <li key={i} className="text-xs text-red-800 leading-relaxed flex gap-1.5">
                                  <span className="font-mono text-[10px] mt-0.5 shrink-0 text-red-500">
                                    {String(i + 1).padStart(2, "0")}
                                  </span>
                                  <span>{ac}</span>
                                </li>
                              ))}
                            </ul>
                          </div>
                          {/* Refined ACs — rendered independently with NEW badge */}
                          <div className="rounded-lg bg-green-50 border border-green-200 p-3">
                            <p className="text-xs font-semibold text-green-600 mb-2">
                              Refined ({refinedAC.length})
                              {refinedAC.length > origAC.length && (
                                <span className="ml-1 text-[10px] font-normal text-green-500">
                                  +{refinedAC.length - origAC.length} new
                                </span>
                              )}
                            </p>
                            <ul className="space-y-1.5">
                              {refinedAC.map((ac, i) => {
                                const isNew = !origACSet.has(ac.trim()) && i >= origAC.length;
                                const isModified = !isNew && i < origAC.length && origAC[i] !== ac;
                                return (
                                  <li key={i} className="text-xs text-green-800 leading-relaxed flex gap-1.5">
                                    <span className="font-mono text-[10px] mt-0.5 shrink-0 text-green-500">
                                      {String(i + 1).padStart(2, "0")}
                                    </span>
                                    <span className={cn(
                                      isNew && "bg-green-200/50 rounded px-1 -mx-1",
                                      isModified && "bg-yellow-100/60 rounded px-1 -mx-1",
                                    )}>
                                      {ac}
                                      {isNew && (
                                        <span className="ml-1 text-[10px] text-green-500 font-semibold">NEW</span>
                                      )}
                                    </span>
                                  </li>
                                );
                              })}
                            </ul>
                          </div>
                        </div>
                      </div>
                    );
                  })()}

                  {/* No visible changes */}
                  {!descChanged && !acChanged && (
                    <p className="text-xs text-muted-foreground italic">
                      No visible differences between original and refined story.
                    </p>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function StoryCards({ result, onResultChange, onStoryApprovalChange, onPushToJira, pushToJiraDisabled, jiraSourceKeys, jiraSourceTypes, jiraSourceMeta, jiraBaseUrl }: StoryCardsProps) {
  const { user_stories, original_stories, improvement_notes, invest_compliance } = result;

  // Editor modal state — story_id of currently-editing story
  const [editingId, setEditingId] = useState<string | null>(null);
  // Selection state for bulk actions
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  // Approval-status filter
  const [filter, setFilter] = useState<"all" | "approved" | "pending" | "rejected" | "untouched">("all");

  // Build lookup maps for original stories, notes, and compliance
  const originalMap = Object.fromEntries(
    (original_stories ?? [])
      .filter((s) => s && s.story_id)
      .map((s) => [s.story_id, s]),
  );
  const notesMap = Object.fromEntries(
    (improvement_notes ?? [])
      .filter((n) => n && n.story_id)
      .map((n) => [n.story_id, Array.isArray(n.changes) ? n.changes.join("; ") : n.changes]),
  );
  const complianceMap = Object.fromEntries(
    (invest_compliance ?? [])
      .filter((c) => c && c.story_id)
      .map((c) => [c.story_id, c]),
  );

  const editingStory = useMemo(
    () => user_stories.find((s) => s.story_id === editingId) ?? null,
    [user_stories, editingId],
  );

  // ── Mutation helpers ───────────────────────────────────────────────────────
  const replaceStory = useCallback((updated: UserStory) => {
    if (!onResultChange) return;
    const idx = user_stories.findIndex((s) => s.story_id === updated.story_id);
    if (idx < 0) return;
    const next = [...user_stories];
    next[idx] = updated;
    onResultChange({ ...result, user_stories: next });
  }, [result, user_stories, onResultChange]);

  const handleDeleteStory = useCallback((index: number) => {
    if (!onResultChange) return;
    const newStories = user_stories.filter((_, i) => i !== index);
    onResultChange({ ...result, user_stories: newStories });
  }, [result, user_stories, onResultChange]);

  const setApprovalById = useCallback((storyId: string, status: StoryApprovalStatus) => {
    if (!onResultChange) return;
    const next = user_stories.map((s) =>
      s.story_id === storyId
        ? { ...s, approval_status: status, approved_at: new Date().toISOString() }
        : s,
    );
    onResultChange({ ...result, user_stories: next });
    onStoryApprovalChange?.(storyId, status);
  }, [result, user_stories, onResultChange, onStoryApprovalChange]);

  const addNewStory = useCallback(() => {
    if (!onResultChange) return;
    // Next sequential story_id like US-001
    const usedNums = user_stories
      .map((s) => /US-?(\d+)/i.exec(s.story_id ?? ""))
      .map((m) => (m ? parseInt(m[1], 10) : 0));
    const nextNum = (usedNums.length ? Math.max(...usedNums) : 0) + 1;
    const newId = `US-${String(nextNum).padStart(3, "0")}`;
    const newStory: UserStory = {
      story_id: newId,
      title: "New user story",
      description: "",
      acceptance_criteria: [""],
      approval_status: "pending",
      edited: true,
    };
    onResultChange({ ...result, user_stories: [...user_stories, newStory] });
    setEditingId(newId);
  }, [result, user_stories, onResultChange]);

  const bulkSetApproval = useCallback((status: StoryApprovalStatus) => {
    if (!onResultChange || selectedIds.size === 0) return;
    const stamp = new Date().toISOString();
    const next = user_stories.map((s) =>
      selectedIds.has(s.story_id)
        ? { ...s, approval_status: status, approved_at: stamp }
        : s,
    );
    onResultChange({ ...result, user_stories: next });
  }, [result, user_stories, onResultChange, selectedIds]);

  const approveAllPending = useCallback(() => {
    if (!onResultChange) return;
    const stamp = new Date().toISOString();
    const next = user_stories.map((s) =>
      (!s.approval_status || s.approval_status === "pending")
        ? { ...s, approval_status: "approved" as StoryApprovalStatus, approved_at: stamp }
        : s,
    );
    onResultChange({ ...result, user_stories: next });
  }, [result, user_stories, onResultChange]);

  const toggleSelect = useCallback((storyId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(storyId)) next.delete(storyId); else next.add(storyId);
      return next;
    });
  }, []);

  // ── Approval counts ────────────────────────────────────────────────────────
  const counts = useMemo(() => {
    const out = { approved: 0, pending: 0, rejected: 0, untouched: 0, edited: 0 };
    user_stories.forEach((s) => {
      if (s.edited) out.edited++;
      const k = s.approval_status ?? "untouched";
      out[k]++;
    });
    return out;
  }, [user_stories]);

  // ── Filtered list for display ──────────────────────────────────────────────
  const filteredStories = useMemo(() => {
    if (filter === "all") return user_stories;
    return user_stories.filter((s) => (s.approval_status ?? "untouched") === filter);
  }, [user_stories, filter]);

  const allSelectedOnPage = filteredStories.length > 0 && filteredStories.every((s) => selectedIds.has(s.story_id));
  const toggleSelectAllOnPage = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allSelectedOnPage) {
        filteredStories.forEach((s) => next.delete(s.story_id));
      } else {
        filteredStories.forEach((s) => next.add(s.story_id));
      }
      return next;
    });
  };

  return (
    <div className="space-y-3">
      {/* Summary banner */}
      {onResultChange && user_stories.length > 0 && (
        <div className="rounded-xl border border-border bg-card px-4 py-3 flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2 flex-wrap text-xs">
            <span className="font-semibold text-sm mr-1">{user_stories.length} stories</span>
            <FilterPill label={`Approved ${counts.approved}`} active={filter === "approved"} onClick={() => setFilter(filter === "approved" ? "all" : "approved")} cls={APPROVAL_PILL.approved.cls} />
            <FilterPill label={`Pending ${counts.pending}`} active={filter === "pending"} onClick={() => setFilter(filter === "pending" ? "all" : "pending")} cls={APPROVAL_PILL.pending.cls} />
            <FilterPill label={`Rejected ${counts.rejected}`} active={filter === "rejected"} onClick={() => setFilter(filter === "rejected" ? "all" : "rejected")} cls={APPROVAL_PILL.rejected.cls} />
            <FilterPill label={`Untouched ${counts.untouched}`} active={filter === "untouched"} onClick={() => setFilter(filter === "untouched" ? "all" : "untouched")} cls={APPROVAL_PILL.untouched.cls} />
            {counts.edited > 0 && (
              <span className="inline-flex items-center px-1.5 py-0.5 rounded border bg-amber-50 border-amber-300 text-amber-700 text-[11px]">
                {counts.edited} edited
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            {(counts.pending + counts.untouched) > 0 && (
              <Button variant="outline" size="sm" onClick={approveAllPending} className="gap-1.5 h-8 text-xs">
                <CheckCircle2 className="w-3.5 h-3.5 text-green-600" />
                Approve all pending
              </Button>
            )}
            {onPushToJira && (
              <Button
                variant="outline"
                size="sm"
                onClick={onPushToJira}
                disabled={pushToJiraDisabled}
                title={pushToJiraDisabled ? "Approve at least one story to enable" : undefined}
                className="gap-1.5 h-8 text-xs"
              >
                <Cloud className="w-3.5 h-3.5" />
                Push to Jira
              </Button>
            )}
            <Button size="sm" onClick={addNewStory} className="gap-1.5 h-8 text-xs">
              <Plus className="w-3.5 h-3.5" />
              New Story
            </Button>
          </div>
        </div>
      )}

      {/* Bulk actions toolbar */}
      {onResultChange && selectedIds.size > 0 && (
        <div className="rounded-lg border border-primary/40 bg-primary/5 px-3 py-2 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 text-xs">
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={allSelectedOnPage}
                onChange={toggleSelectAllOnPage}
                className="accent-primary"
              />
              <span>{selectedIds.size} selected</span>
            </label>
            <button onClick={() => setSelectedIds(new Set())} className="text-muted-foreground hover:text-foreground underline">
              Clear
            </button>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => bulkSetApproval("approved")} className="gap-1.5 h-7 text-xs">
              <CheckCircle2 className="w-3.5 h-3.5 text-green-600" />
              Approve
            </Button>
            <Button variant="outline" size="sm" onClick={() => bulkSetApproval("rejected")} className="gap-1.5 h-7 text-xs">
              <XCircle className="w-3.5 h-3.5 text-red-600" />
              Reject
            </Button>
            <Button variant="outline" size="sm" onClick={() => bulkSetApproval("pending")} className="gap-1.5 h-7 text-xs">
              Pending
            </Button>
          </div>
        </div>
      )}

      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <h3 className="text-base font-semibold">
            Refined User Stories
            <span className="ml-2 text-sm font-normal text-muted-foreground">
              ({filteredStories.length}{filter !== "all" && ` of ${user_stories.length}`})
            </span>
          </h3>
        </div>
        {original_stories && original_stories.length > 0 && (
          <span className="text-xs text-muted-foreground">
            Click a story to see original vs refined
          </span>
        )}
      </div>

      {filteredStories.map((story, i) => {
        const index = user_stories.findIndex((s) => s.story_id === story.story_id);
        return (
          <StoryCard
            key={`${story.story_id}-${i}`}
            story={story}
            original={originalMap[story.story_id]}
            improvementNotes={notesMap[story.story_id]}
            compliance={complianceMap[story.story_id]}
            onEditClick={onResultChange ? () => setEditingId(story.story_id) : undefined}
            onDeleteStory={onResultChange ? () => handleDeleteStory(index) : undefined}
            onStoryApprovalChange={onResultChange ? (status) => setApprovalById(story.story_id, status) : undefined}
            selected={onResultChange ? selectedIds.has(story.story_id) : undefined}
            onToggleSelect={onResultChange ? () => toggleSelect(story.story_id) : undefined}
            jiraKey={
              // If exactly 1 source key exists for multiple stories it's an Epic — spread to all
              jiraSourceKeys?.[index] ?? (jiraSourceKeys?.length === 1 ? jiraSourceKeys[0] : undefined)
            }
            jiraSourceType={
              jiraSourceTypes?.[index] ?? (jiraSourceTypes?.length === 1 ? jiraSourceTypes[0] : undefined)
            }
            jiraSourceDetail={(() => {
              const key = jiraSourceKeys?.[index] ?? (jiraSourceKeys?.length === 1 ? jiraSourceKeys[0] : undefined);
              return key ? jiraSourceMeta?.[key] : undefined;
            })()}
            jiraBaseUrl={jiraBaseUrl}
          />
        );
      })}

      {/* Editor modal */}
      {editingStory && (
        <UserStoryEditorModal
          key={editingStory.story_id}
          story={editingStory}
          onClose={() => setEditingId(null)}
          onSave={(next) => replaceStory(next)}
          onApprove={(next) => replaceStory(next)}
          onReject={(next) => replaceStory(next)}
        />
      )}
    </div>
  );
}

function FilterPill({ label, active, onClick, cls }: { label: string; active: boolean; onClick: () => void; cls: string }) {
  return (
    <button
      onClick={onClick}
      className={cn(
        "inline-flex items-center px-2 py-0.5 rounded border text-[11px] font-medium transition-all",
        cls,
        active ? "ring-2 ring-primary/40" : "opacity-80 hover:opacity-100",
      )}
    >
      {label}
    </button>
  );
}
