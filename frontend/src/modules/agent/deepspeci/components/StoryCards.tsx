"use client";

import { useState, useCallback } from "react";
import {
  ChevronDown,
  ChevronUp,
  AlertTriangle,
  CheckCircle2,
  Edit3,
  Check,
  Trash2,
  Plus,
  X,
  ThumbsUp,
  ThumbsDown,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import type { ACApprovals, DeepSpecResult, InvestCompliance, UserStory, StoryApprovalStatus } from "../types";

interface StoryCardsProps {
  result: DeepSpecResult;
  onResultChange?: (result: DeepSpecResult) => void;
  acApprovals?: ACApprovals;
  onACApprovalChange?: (storyId: string, acIndex: number, vote: 'up' | 'down') => void;
  // Story-level approval for KB save
  onStoryApprovalChange?: (storyId: string, status: StoryApprovalStatus) => void;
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
  onUpdateStory?: (updated: UserStory) => void;
  onDeleteStory?: () => void;
  storyApprovals?: { thumbsUpIndices: Set<number>; thumbsDownIndices: Set<number> };
  onACVote?: (acIndex: number, vote: 'up' | 'down') => void;
  // Story-level approval for KB save
  onStoryApprovalChange?: (status: 'approved' | 'rejected' | 'pending') => void;
}

function StoryCard({ story, original, improvementNotes, compliance, onUpdateStory, onDeleteStory, storyApprovals, onACVote, onStoryApprovalChange }: StoryCardProps) {
  const [expanded, setExpanded] = useState(false);
  const [showDiff, setShowDiff] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  // Draft state for editing
  const [draftTitle, setDraftTitle] = useState(story.title);
  const [draftDescription, setDraftDescription] = useState(story.description);
  const [draftACs, setDraftACs] = useState<string[]>([...(story.acceptance_criteria ?? [])]);

  const canEdit = !!onUpdateStory;
  const canDelete = !!onDeleteStory;

  const startEditing = useCallback(() => {
    setDraftTitle(story.title);
    setDraftDescription(story.description);
    setDraftACs([...(story.acceptance_criteria ?? [])]);
    setIsEditing(true);
    setExpanded(true);
  }, [story]);

  const cancelEditing = useCallback(() => {
    setIsEditing(false);
    setDraftTitle(story.title);
    setDraftDescription(story.description);
    setDraftACs([...(story.acceptance_criteria ?? [])]);
  }, [story]);

  const saveEditing = useCallback(() => {
    if (!onUpdateStory) return;
    onUpdateStory({
      ...story,
      title: draftTitle.trim(),
      description: draftDescription.trim(),
      acceptance_criteria: draftACs.filter((ac) => ac.trim() !== ""),
    });
    setIsEditing(false);
  }, [story, draftTitle, draftDescription, draftACs, onUpdateStory]);

  const updateAC = useCallback((index: number, value: string) => {
    setDraftACs((prev) => prev.map((ac, i) => (i === index ? value : ac)));
  }, []);

  const removeAC = useCallback((index: number) => {
    setDraftACs((prev) => prev.filter((_, i) => i !== index));
  }, []);

  const addAC = useCallback(() => {
    setDraftACs((prev) => [...prev, ""]);
  }, []);

  // Show comparison toggle if both original and refined story exist
  const hasOriginal = !!original;
  const descChanged = hasOriginal && original.description !== story.description;
  const acChanged = hasOriginal && (
    JSON.stringify(original.acceptance_criteria ?? []) !== JSON.stringify(story.acceptance_criteria ?? [])
  );

  return (
    <div className={cn(
      "rounded-xl border bg-card overflow-hidden",
      confirmDelete ? "border-destructive/50" : "border-border",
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
        <button
          className="flex-1 min-w-0 text-left hover:bg-muted/40 -m-1 p-1 rounded-lg transition-colors"
          onClick={() => setExpanded((v) => !v)}
        >
          <div className="space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <Badge variant="outline" className="text-xs font-mono shrink-0">
                {story.story_id}
              </Badge>
              {compliance && <InvestBadges compliance={compliance} />}
            </div>
            <p className="text-sm font-medium leading-snug">{story.title}</p>
          </div>
        </button>

        <div className="flex items-center gap-1 shrink-0 mt-0.5">
          {/* Edit / Save / Cancel buttons */}
          {canEdit && !isEditing && (
            <Button
              variant="ghost"
              size="sm"
              className="h-8 w-8 p-0"
              onClick={(e) => { e.stopPropagation(); startEditing(); }}
              title="Edit story"
            >
              <Edit3 className="w-4 h-4" />
            </Button>
          )}
          {isEditing && (
            <>
              <Button
                variant="ghost"
                size="sm"
                className="h-8 w-8 p-0 text-primary"
                onClick={(e) => { e.stopPropagation(); saveEditing(); }}
                title="Save changes"
              >
                <Check className="w-4 h-4" />
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="h-8 w-8 p-0 text-muted-foreground"
                onClick={(e) => { e.stopPropagation(); cancelEditing(); }}
                title="Cancel editing"
              >
                <X className="w-4 h-4" />
              </Button>
            </>
          )}
          {/* Delete button */}
          {canDelete && !isEditing && (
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
          {/* Story approval buttons (for KB save) */}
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
                title={story.approval_status === "approved" ? "Remove approval" : "Approve for KB"}
              >
                <ThumbsUp className="w-4 h-4" />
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
                title={story.approval_status === "rejected" ? "Remove rejection" : "Reject for KB"}
              >
                <ThumbsDown className="w-4 h-4" />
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

          {/* Story title + description — editable or read-only */}
          {isEditing ? (
            <div className="space-y-3 p-3 rounded-lg bg-muted/50">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-muted-foreground">Title</label>
                <Input
                  value={draftTitle}
                  onChange={(e) => setDraftTitle(e.target.value)}
                  className="text-sm"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-muted-foreground">Description</label>
                <textarea
                  value={draftDescription}
                  onChange={(e) => setDraftDescription(e.target.value)}
                  rows={4}
                  className="flex w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                />
              </div>
            </div>
          ) : (
            <p className="text-sm text-foreground leading-relaxed">
              {story.description}
            </p>
          )}

          {/* Acceptance criteria — editable or read-only */}
          {((story.acceptance_criteria?.length ?? 0) > 0 || isEditing) && (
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
                {(isEditing ? draftACs : (story.acceptance_criteria ?? [])).map((ac, i) => {
                  if (isEditing) {
                    return (
                      <li key={i} className="flex items-start gap-2 p-1.5 rounded-md bg-muted/30">
                        <span className="font-mono text-xs mt-2 shrink-0 text-primary">
                          {String(i + 1).padStart(2, "0")}
                        </span>
                        <Input
                          value={ac}
                          onChange={(e) => updateAC(i, e.target.value)}
                          className="text-sm flex-1"
                          placeholder="Acceptance criterion..."
                        />
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-8 w-8 p-0 text-muted-foreground hover:text-destructive shrink-0"
                          onClick={() => removeAC(i)}
                          title="Remove AC"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </Button>
                      </li>
                    );
                  }

                  const acDetail = story.ac_quality?.details?.[i];
                  const isPostRefinement = !!story.ac_quality?.refinement_confidence;
                  const rawSeverity = acDetail?.severity ?? (acDetail && !acDetail.valid ? "error" : "ok");
                  const severity = isPostRefinement && rawSeverity === "error" ? "warning" : rawSeverity;
                  const isError = severity === "error";
                  const isWarning = severity === "warning";
                  const isApproved = storyApprovals?.thumbsUpIndices.has(i);
                  const isRejected = storyApprovals?.thumbsDownIndices.has(i);
                  return (
                    <li key={i} className={cn(
                      "flex gap-2 text-sm rounded-md px-1.5 py-1 -mx-1.5",
                      isError && "bg-red-50 border border-red-200",
                      isWarning && "bg-amber-50 border border-amber-200",
                      isApproved && !isError && !isWarning && "bg-green-50/60 border border-green-200/70",
                      isRejected && !isError && !isWarning && "bg-red-50/60 border border-red-200/70",
                    )}>
                      <span className={cn(
                        "font-mono text-xs mt-0.5 shrink-0",
                        isError ? "text-red-500" : isWarning ? "text-amber-600" : "text-primary"
                      )}>
                        {String(i + 1).padStart(2, "0")}
                      </span>
                      <div className="flex-1">
                        <span className={cn(
                          "leading-relaxed",
                          isApproved && "text-green-900",
                          isRejected && "text-muted-foreground line-through decoration-red-400/60",
                        )}>{ac}</span>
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
                      {onACVote && (
                        <div className="flex items-start gap-0.5 pt-0.5 shrink-0">
                          <button
                            onClick={(e) => { e.stopPropagation(); onACVote(i, 'up'); }}
                            title={isApproved ? "Remove approval" : "Approve this AC"}
                            className={cn(
                              "h-5 w-5 flex items-center justify-center rounded transition-colors",
                              isApproved
                                ? "text-green-600 bg-green-100 opacity-100 hover:bg-green-200"
                                : "text-muted-foreground hover:text-green-600 hover:bg-green-50",
                            )}
                          >
                            <ThumbsUp className="w-3 h-3" />
                          </button>
                          <button
                            onClick={(e) => { e.stopPropagation(); onACVote(i, 'down'); }}
                            title={isRejected ? "Remove rejection" : "Reject this AC"}
                            className={cn(
                              "h-5 w-5 flex items-center justify-center rounded transition-colors",
                              isRejected
                                ? "text-red-600 bg-red-100 opacity-100 hover:bg-red-200"
                                : "text-muted-foreground hover:text-red-600 hover:bg-red-50",
                            )}
                          >
                            <ThumbsDown className="w-3 h-3" />
                          </button>
                        </div>
                      )}
                      {/* Always-visible indicator when voted */}
                      {!onACVote && (isApproved || isRejected) && (
                        <div className="flex items-start pt-0.5 shrink-0">
                          {isApproved && <ThumbsUp className="w-3 h-3 text-green-500" />}
                          {isRejected && <ThumbsDown className="w-3 h-3 text-red-400" />}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>

              {/* Add AC button — edit mode only */}
              {isEditing && (
                <Button
                  variant="outline"
                  size="sm"
                  className="gap-1.5 text-xs mt-2"
                  onClick={addAC}
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Acceptance Criterion
                </Button>
              )}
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
                    const origAC = original!.acceptance_criteria ?? [];
                    const refinedAC = story.acceptance_criteria ?? [];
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

export function StoryCards({ result, onResultChange, acApprovals, onACApprovalChange, onStoryApprovalChange }: StoryCardsProps) {
  const { user_stories, original_stories, improvement_notes, invest_compliance } = result;

  // Build lookup maps for original stories, notes, and compliance
  // If original_stories is missing or empty, the comparison won't be available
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

  // Debug: log if original_stories is missing
  if (!original_stories || original_stories.length === 0) {
    console.log("[StoryCards] original_stories is missing or empty - comparison will not be available");
  }
  
  // Debug: log if invest_compliance is missing
  if (!invest_compliance || invest_compliance.length === 0) {
    console.log("[StoryCards] invest_compliance is missing or empty - INVEST badges will not be shown");
  } else {
    console.log(`[StoryCards] invest_compliance available for ${invest_compliance.length} stories`);
  }

  const handleUpdateStory = useCallback((index: number, updated: UserStory) => {
    if (!onResultChange) return;
    const newStories = [...user_stories];
    newStories[index] = updated;
    onResultChange({ ...result, user_stories: newStories });
  }, [result, user_stories, onResultChange]);

  const handleDeleteStory = useCallback((index: number) => {
    if (!onResultChange) return;
    const newStories = user_stories.filter((_, i) => i !== index);
    onResultChange({ ...result, user_stories: newStories });
  }, [result, user_stories, onResultChange]);

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <h3 className="text-base font-semibold">
            Refined User Stories
            <span className="ml-2 text-sm font-normal text-muted-foreground">
              ({user_stories.length})
            </span>
          </h3>
          {(() => {
            const totalUp = Object.values(acApprovals?.thumbsUp ?? {}).reduce((s, arr) => s + arr.length, 0);
            const totalDown = Object.values(acApprovals?.thumbsDown ?? {}).reduce((s, arr) => s + arr.length, 0);
            if (!totalUp && !totalDown) return null;
            return (
              <div className="flex items-center gap-1.5 text-xs">
                {totalUp > 0 && (
                  <span className="flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-green-100 text-green-700">
                    <ThumbsUp className="w-3 h-3" />
                    {totalUp}
                  </span>
                )}
                {totalDown > 0 && (
                  <span className="flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-red-100 text-red-600">
                    <ThumbsDown className="w-3 h-3" />
                    {totalDown}
                  </span>
                )}
              </div>
            );
          })()}
        </div>
        {original_stories && original_stories.length > 0 && (
          <span className="text-xs text-muted-foreground">
            Click a story to see original vs refined
          </span>
        )}
      </div>

      {user_stories.map((story, index) => {
        const thumbsUpIndices = new Set(acApprovals?.thumbsUp[story.story_id] ?? []);
        const thumbsDownIndices = new Set(acApprovals?.thumbsDown[story.story_id] ?? []);
        const hasVotes = thumbsUpIndices.size > 0 || thumbsDownIndices.size > 0;
        return (
          <StoryCard
            key={story.story_id}
            story={story}
            original={originalMap[story.story_id]}
            improvementNotes={notesMap[story.story_id]}
            compliance={complianceMap[story.story_id]}
            onUpdateStory={onResultChange ? (updated) => handleUpdateStory(index, updated) : undefined}
            onDeleteStory={onResultChange ? () => handleDeleteStory(index) : undefined}
            storyApprovals={hasVotes || onACApprovalChange ? { thumbsUpIndices, thumbsDownIndices } : undefined}
            onACVote={onACApprovalChange ? (acIndex, vote) => onACApprovalChange(story.story_id, acIndex, vote) : undefined}
            onStoryApprovalChange={onStoryApprovalChange ? (status) => onStoryApprovalChange(story.story_id, status) : undefined}
          />
        );
      })}
    </div>
  );
}
