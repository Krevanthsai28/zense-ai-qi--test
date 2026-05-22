"use client";

import React, { useMemo, useState } from "react";
import {
  X,
  GripVertical,
  Plus,
  Trash2,
  CheckCircle2,
  XCircle,
  RotateCcw,
  ChevronDown,
  ChevronRight,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { StoryApprovalStatus, UserStory } from "../types";

/** Auto-resize a textarea to fit its content. Runs on mount (via ref callback) and on every input. */
function autoSize(el: HTMLTextAreaElement | null) {
  if (!el) return;
  el.style.height = "auto";
  el.style.height = `${el.scrollHeight}px`;
}

interface Props {
  /** Story to edit. Caller should remount via `key` when switching stories. */
  story: UserStory;
  onClose: () => void;
  onSave: (next: UserStory) => void;
  onApprove?: (next: UserStory) => void;
  onReject?: (next: UserStory) => void;
}

export function UserStoryEditorModal({
  story,
  onClose,
  onSave,
  onApprove,
  onReject,
}: Props) {
  const original = useMemo<UserStory>(
    () => JSON.parse(JSON.stringify(story)) as UserStory,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const [draft, setDraft] = useState<UserStory>(() => JSON.parse(JSON.stringify(story)));
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [open_, setOpen_] = useState({
    basics: true,
    description: true,
    ac: true,
  });

  const dirty = useMemo(
    () => JSON.stringify(draft) !== JSON.stringify(original),
    [draft, original],
  );

  const update = <K extends keyof UserStory>(key: K, value: UserStory[K]) => {
    setDraft((d) => ({ ...d, [key]: value }));
  };

  // AC mutations
  const setACs = (acs: string[]) => update("acceptance_criteria", acs);
  const editAC = (i: number, value: string) => {
    const next = [...(draft.acceptance_criteria ?? [])];
    next[i] = value;
    setACs(next);
  };
  const insertAC = (atIndex: number) => {
    const next = [...(draft.acceptance_criteria ?? [])];
    next.splice(atIndex, 0, "");
    setACs(next);
  };
  const removeAC = (i: number) => {
    setACs((draft.acceptance_criteria ?? []).filter((_, idx) => idx !== i));
  };
  const moveAC = (from: number, to: number) => {
    if (from === to) return;
    const next = [...(draft.acceptance_criteria ?? [])];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item);
    setACs(next);
  };

  const stampStatus = (status: StoryApprovalStatus): UserStory => ({
    ...draft,
    edited: dirty || draft.edited,
    approval_status: status,
    approved_at: new Date().toISOString(),
  });

  const markEdited = (s: UserStory): UserStory => ({
    ...s,
    edited: true,
    approval_status: "pending",
    approved_by: undefined,
    approved_at: undefined,
  });

  const handleSave = () => {
    onSave(dirty ? markEdited(draft) : draft);
    onClose();
  };

  const handleSaveApprove = () => {
    onApprove?.(stampStatus("approved"));
    onClose();
  };

  const handleReject = () => {
    onReject?.(stampStatus("rejected"));
    onClose();
  };

  const handleReset = () => {
    setDraft(JSON.parse(JSON.stringify(original)));
  };

  const toggle = (key: keyof typeof open_) => setOpen_((o) => ({ ...o, [key]: !o[key] }));

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-black/40 backdrop-blur-sm"
        onClick={onClose}
      />
      {/* Modal */}
      <div className="relative w-full max-w-5xl max-h-[92vh] bg-background shadow-2xl border border-border rounded-xl flex flex-col">
        {/* Header */}
        <div className="flex items-start justify-between px-5 py-4 border-b border-border shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs font-mono text-muted-foreground">
              {draft.story_id}
              {draft.edited && (
                <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-700 text-[10px] font-semibold">
                  EDITED
                </span>
              )}
              {draft.approval_status === "approved" && (
                <span className="px-1.5 py-0.5 rounded bg-green-100 text-green-700 text-[10px] font-semibold">
                  APPROVED
                </span>
              )}
              {draft.approval_status === "rejected" && (
                <span className="px-1.5 py-0.5 rounded bg-red-100 text-red-700 text-[10px] font-semibold">
                  REJECTED
                </span>
              )}
              {draft.approval_status === "pending" && (
                <span className="px-1.5 py-0.5 rounded bg-yellow-100 text-yellow-700 text-[10px] font-semibold">
                  PENDING
                </span>
              )}
            </div>
            <input
              type="text"
              value={draft.title}
              onChange={(e) => update("title", e.target.value)}
              className="mt-1 w-full text-lg font-semibold bg-transparent focus:outline-none focus:bg-muted/40 rounded px-1 -mx-1"
              placeholder="Story title"
            />
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded hover:bg-muted shrink-0"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {/* Description */}
          <Section
            title="Description"
            open={open_.description}
            onToggle={() => toggle("description")}
          >
            <textarea
              ref={autoSize}
              value={draft.description ?? ""}
              onChange={(e) => { update("description", e.target.value); autoSize(e.currentTarget); }}
              rows={3}
              className="w-full px-3 py-2 rounded-md border border-border bg-card text-sm leading-relaxed resize-y min-h-[80px] overflow-hidden"
              placeholder="As a [role], I want [feature], so that [benefit]…"
            />
          </Section>

          {/* Acceptance Criteria */}
          <Section
            title={`Acceptance Criteria (${draft.acceptance_criteria?.length ?? 0})`}
            open={open_.ac}
            onToggle={() => toggle("ac")}
          >
            <div className="space-y-1">
              <InsertSlot onClick={() => insertAC(0)} />
              {(draft.acceptance_criteria ?? []).map((ac, i) => (
                <React.Fragment key={i}>
                  <div
                    className={cn(
                      "group flex items-start gap-2 rounded-md p-1.5 hover:bg-muted/40",
                      dragIdx === i && "opacity-50",
                    )}
                    draggable
                    onDragStart={() => setDragIdx(i)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={() => {
                      if (dragIdx != null) moveAC(dragIdx, i);
                      setDragIdx(null);
                    }}
                    onDragEnd={() => setDragIdx(null)}
                  >
                    <span
                      className="cursor-grab pt-1.5 opacity-30 group-hover:opacity-100"
                      title="Drag to reorder"
                    >
                      <GripVertical className="w-4 h-4" />
                    </span>
                    <span className="font-mono text-xs text-muted-foreground pt-2 w-6 shrink-0 text-right">
                      {String(i + 1).padStart(2, "0")}
                    </span>
                    <textarea
                      ref={autoSize}
                      value={ac}
                      onChange={(e) => { editAC(i, e.target.value); autoSize(e.currentTarget); }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.shiftKey) {
                          e.preventDefault();
                          insertAC(i + 1);
                          requestAnimationFrame(() => {
                            const next = document.querySelectorAll<HTMLTextAreaElement>(
                              "[data-ac-textarea]",
                            )[i + 1];
                            next?.focus();
                          });
                        } else if (
                          e.key === "Backspace" &&
                          ac === "" &&
                          (draft.acceptance_criteria?.length ?? 0) > 1
                        ) {
                          e.preventDefault();
                          removeAC(i);
                          requestAnimationFrame(() => {
                            const prev = document.querySelectorAll<HTMLTextAreaElement>(
                              "[data-ac-textarea]",
                            )[Math.max(0, i - 1)];
                            prev?.focus();
                          });
                        }
                      }}
                      data-ac-textarea
                      rows={1}
                      className="flex-1 px-2 py-1.5 rounded-md border border-transparent hover:border-border focus:border-primary bg-transparent text-sm leading-relaxed resize-none focus:outline-none overflow-hidden min-h-[36px]"
                      placeholder="Acceptance criterion…"
                    />
                    <button
                      onClick={() => removeAC(i)}
                      className="p-1.5 rounded hover:bg-destructive/10 hover:text-destructive opacity-0 group-hover:opacity-100"
                      title="Delete AC"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <InsertSlot onClick={() => insertAC(i + 1)} />
                </React.Fragment>
              ))}
              <button
                onClick={() => insertAC(draft.acceptance_criteria?.length ?? 0)}
                className="mt-2 flex items-center gap-1.5 text-xs text-primary hover:underline"
              >
                <Plus className="w-3.5 h-3.5" /> Add criterion at end
              </button>
              <p className="mt-2 text-[11px] text-muted-foreground">
                Enter to add a new criterion below • Backspace on empty to delete • Drag{" "}
                <GripVertical className="inline w-3 h-3" /> to reorder
              </p>
            </div>
          </Section>
        </div>

        {/* Footer */}
        <div className="border-t border-border px-5 py-3 flex items-center justify-between gap-2 shrink-0 bg-muted/20">
          <div className="flex items-center gap-2">
            {dirty && (
              <button
                onClick={handleReset}
                className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"
                title="Discard local changes"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Reset
              </button>
            )}
          </div>
          <div className="flex items-center gap-2">
            {onReject && (
              <Button variant="outline" size="sm" onClick={handleReject} className="gap-1.5">
                <XCircle className="w-4 h-4 text-red-600" />
                Reject
              </Button>
            )}
            <Button variant="outline" size="sm" onClick={onClose}>
              Cancel
            </Button>
            <Button variant="outline" size="sm" onClick={handleSave} disabled={!dirty}>
              Save
            </Button>
            {onApprove && (
              <Button size="sm" onClick={handleSaveApprove} className="gap-1.5">
                <CheckCircle2 className="w-4 h-4" />
                Save &amp; Approve
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function Section({
  title,
  open,
  onToggle,
  children,
}: {
  title: string;
  open: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-lg border border-border bg-card">
      <button
        onClick={onToggle}
        className="w-full flex items-center justify-between px-3 py-2 text-sm font-medium hover:bg-muted/40"
      >
        <span>{title}</span>
        {open ? (
          <ChevronDown className="w-4 h-4" />
        ) : (
          <ChevronRight className="w-4 h-4" />
        )}
      </button>
      {open && <div className="px-3 pb-3 pt-1">{children}</div>}
    </div>
  );
}

function InsertSlot({ onClick }: { onClick: () => void }) {
  return (
    <div className="group relative h-1.5">
      <button
        onClick={onClick}
        className="absolute inset-x-0 -inset-y-2 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity"
        title="Insert criterion here"
      >
        <span className="flex items-center gap-1 text-[10px] text-primary bg-background border border-primary/30 rounded-full px-2 py-0.5 shadow-sm">
          <Plus className="w-3 h-3" /> Insert
        </span>
      </button>
    </div>
  );
}
