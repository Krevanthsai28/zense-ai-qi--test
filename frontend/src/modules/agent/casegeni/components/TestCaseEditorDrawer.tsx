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
import type {
  AutomationHint,
  GuidewireMetadata,
  Layer,
  Priority,
  ScenarioType,
  TestCase,
  TestType,
} from "../types";

/** Auto-resize a textarea to fit its content. Runs on mount (via ref callback) and on every input. */
function autoSize(el: HTMLTextAreaElement | null) {
  if (!el) return;
  el.style.height = "auto";
  el.style.height = `${el.scrollHeight}px`;
}

interface Props {
  /** Test case to edit. Drawer should be remounted (via `key`) when this changes. */
  testCase: TestCase;
  onClose: () => void;
  onSave: (next: TestCase) => void;
  onApprove?: (next: TestCase) => void;
  onReject?: (next: TestCase) => void;
}

const PRIORITIES: Priority[] = ["P0", "P1", "P2", "P3"];
const LAYERS: Layer[] = ["UI", "API", "Database", "ETL"];
const SCENARIOS: ScenarioType[] = [
  "Positive",
  "Negative",
  "Edge Case",
  "Exception Handling",
  "Security",
  "Performance",
  "Compatibility",
];
const TEST_TYPES: TestType[] = ["Functional", "Non-Functional"];
const AUTO_HINTS: AutomationHint[] = ["Yes", "No", "Maybe"];

// ── Guidewire metadata enums (mirror the backend domain pack) ────────────────────────────────────────────────────────────────────────
const GW_PRODUCTS = ["PolicyCenter", "BillingCenter", "ClaimCenter", "ContactManager"] as const;
const GW_LEVELS_BY_PRODUCT: Record<typeof GW_PRODUCTS[number], string[]> = {
  PolicyCenter:   ["Submission", "Policy", "Quote", "Account"],
  BillingCenter:  ["Invoice", "Account", "Policy"],
  ClaimCenter:    ["Claim", "Exposure"],
  ContactManager: ["Contact"],
};
const GW_TXN_TYPES = [
  "New Submission", "Renewal", "Rewrite", "Cancellation", "Endorsement",
  "Reinstatement", "Audit", "FNOL", "Loss Details", "Payment", "Adjustment",
] as const;
// Common state/jurisdiction options for the autocomplete datalist. Free text is
// still allowed so users can enter any value (e.g. EU country names).
const GW_STATE_SUGGESTIONS = [
  "Multi-State", "Multi-Country (EU)", "Multi-Province", "Multi-Country (APAC)", "Multi-Region",
  "Alabama", "Alaska", "Arizona", "Arkansas", "California", "Colorado", "Connecticut",
  "Delaware", "Florida", "Georgia", "Hawaii", "Idaho", "Illinois", "Indiana", "Iowa",
  "Kansas", "Kentucky", "Louisiana", "Maine", "Maryland", "Massachusetts", "Michigan",
  "Minnesota", "Mississippi", "Missouri", "Montana", "Nebraska", "Nevada", "New Hampshire",
  "New Jersey", "New Mexico", "New York", "North Carolina", "North Dakota", "Ohio",
  "Oklahoma", "Oregon", "Pennsylvania", "Rhode Island", "South Carolina", "South Dakota",
  "Tennessee", "Texas", "Utah", "Vermont", "Virginia", "Washington", "West Virginia",
  "Wisconsin", "Wyoming",
  "United Kingdom", "England", "Scotland", "Wales", "Northern Ireland",
  "Ontario", "Quebec", "British Columbia", "Alberta",
  "Germany", "France", "Spain", "Italy", "Netherlands",
];

type DataMode = "list" | "kv";

/** Find the first key/value separator (`=` or `:`) in a string. Returns -1 if none. */
function findSeparator(s: string): { idx: number; sep: string } {
  const eq = s.indexOf("=");
  const colon = s.indexOf(":");
  // Pick whichever appears first; ignore if not found.
  if (eq === -1 && colon === -1) return { idx: -1, sep: "" };
  if (eq === -1) return { idx: colon, sep: ":" };
  if (colon === -1) return { idx: eq, sep: "=" };
  return eq < colon ? { idx: eq, sep: "=" } : { idx: colon, sep: ":" };
}

function splitKV(s: string): { key: string; value: string; sep: string } | null {
  const { idx, sep } = findSeparator(s);
  if (idx <= 0) return null;
  const key = s.slice(0, idx).trim();
  const value = s.slice(idx + 1).trim();
  if (!key) return null;
  return { key, value, sep };
}

function parseTestData(data: string[]): { mode: DataMode; rows: Array<{ key: string; value: string }> ; list: string[] } {
  // Detect kv mode: every entry must look like `key: value` or `key=value`
  // with a short, label-like key (no whitespace runs, reasonable length).
  const looksLikeKV =
    data.length > 0 &&
    data.every((d) => {
      const parts = splitKV(d);
      if (!parts) return false;
      // Heuristic: keep keys short and label-like (≤ 40 chars, no internal newline).
      return parts.key.length <= 40 && !/\n/.test(parts.key);
    });
  if (looksLikeKV) {
    return {
      mode: "kv",
      rows: data.map((d) => {
        const parts = splitKV(d)!;
        return { key: parts.key, value: parts.value };
      }),
      list: data,
    };
  }
  return { mode: "list", rows: [], list: [...data] };
}

function serializeKV(rows: Array<{ key: string; value: string }>): string[] {
  // Preserve the original separator style by using `: ` (the format CaseGeni
  // produces and humans read most naturally).
  return rows.filter((r) => r.key.trim()).map((r) => `${r.key.trim()}: ${r.value}`);
}

export function TestCaseEditorDrawer({
  testCase,
  onClose,
  onSave,
  onApprove,
  onReject,
}: Props) {
  // Snapshot the original on mount. Caller remounts the drawer via `key` when
  // switching to a different test case, so we never need to sync from props.
  const original = useMemo<TestCase>(
    () => JSON.parse(JSON.stringify(testCase)) as TestCase,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const [draft, setDraft] = useState<TestCase>(() => JSON.parse(JSON.stringify(testCase)));
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const initialParsed = useMemo(
    () => parseTestData(testCase.test_data ?? []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const [dataMode, setDataMode] = useState<DataMode>(initialParsed.mode);
  const [kvRows, setKvRows] = useState<Array<{ key: string; value: string }>>(initialParsed.rows);
  const [open_, setOpen_] = useState({
    basics: true,
    guidewire: true,
    preconditions: false,
    steps: true,
    data: false,
    expected: true,
    traceability: false,
  });

  const dirty = useMemo(
    () => JSON.stringify(draft) !== JSON.stringify(original),
    [draft, original],
  );

  const update = <K extends keyof TestCase>(key: K, value: TestCase[K]) => {
    setDraft((d) => ({ ...d, [key]: value }));
  };

  // Steps mutations
  const setSteps = (steps: string[]) => update("steps", steps);
  const editStep = (i: number, value: string) => {
    const next = [...draft.steps];
    next[i] = value;
    setSteps(next);
  };
  const insertStep = (atIndex: number) => {
    const next = [...draft.steps];
    next.splice(atIndex, 0, "");
    setSteps(next);
  };
  const removeStep = (i: number) => {
    setSteps(draft.steps.filter((_, idx) => idx !== i));
  };
  const moveStep = (from: number, to: number) => {
    if (from === to) return;
    const next = [...draft.steps];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item);
    setSteps(next);
  };

  // Preconditions mutations
  const editPre = (i: number, v: string) => {
    const next = [...(draft.preconditions ?? [])];
    next[i] = v;
    update("preconditions", next);
  };
  const addPre = () => update("preconditions", [...(draft.preconditions ?? []), ""]);
  const removePre = (i: number) =>
    update("preconditions", (draft.preconditions ?? []).filter((_, idx) => idx !== i));

  // Test data mutations (list mode)
  const editData = (i: number, v: string) => {
    const next = [...(draft.test_data ?? [])];
    next[i] = v;
    update("test_data", next);
  };
  const addData = () => update("test_data", [...(draft.test_data ?? []), ""]);
  const removeData = (i: number) =>
    update("test_data", (draft.test_data ?? []).filter((_, idx) => idx !== i));

  // Test data mutations (kv mode)
  const editKv = (i: number, field: "key" | "value", v: string) => {
    const next = kvRows.map((row, idx) => (idx === i ? { ...row, [field]: v } : row));
    setKvRows(next);
    update("test_data", serializeKV(next));
  };
  const addKv = () => {
    const next = [...kvRows, { key: "", value: "" }];
    setKvRows(next);
    update("test_data", serializeKV(next));
  };
  const removeKv = (i: number) => {
    const next = kvRows.filter((_, idx) => idx !== i);
    setKvRows(next);
    update("test_data", serializeKV(next));
  };
  const switchMode = (mode: DataMode) => {
    if (mode === "kv" && dataMode === "list") {
      const parsed = parseTestData(draft.test_data ?? []);
      if (parsed.mode === "kv") {
        setKvRows(parsed.rows);
      } else {
        const rows = (draft.test_data ?? []).map((d) => {
          const parts = splitKV(d);
          return parts ? { key: parts.key, value: parts.value } : { key: d, value: "" };
        });
        setKvRows(rows);
        update("test_data", serializeKV(rows));
      }
    }
    setDataMode(mode);
  };

  // Stamping helper
  const markEdited = (tc: TestCase): TestCase => ({
    ...tc,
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
    onApprove?.({
      ...draft,
      edited: dirty || draft.edited,
      approval_status: "approved",
      approved_at: new Date().toISOString(),
    });
    onClose();
  };

  const handleReject = () => {
    onReject?.({
      ...draft,
      edited: dirty || draft.edited,
      approval_status: "rejected",
      approved_at: new Date().toISOString(),
    });
    onClose();
  };

  const handleReset = () => {
    setDraft(JSON.parse(JSON.stringify(original)));
    const parsed = parseTestData(original.test_data ?? []);
    setDataMode(parsed.mode);
    setKvRows(parsed.rows);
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
        <div className="flex items-start justify-between px-5 py-4 border-b border-border shrink-0 gap-3">
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 text-xs font-mono text-muted-foreground">
              {draft.test_case_id}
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
            <textarea
              ref={autoSize}
              value={draft.title}
              onChange={(e) => { update("title", e.target.value); autoSize(e.currentTarget); }}
              rows={1}
              className="mt-1 w-full text-lg font-semibold bg-transparent focus:outline-none focus:bg-muted/40 rounded px-1 -mx-1 resize-none overflow-hidden leading-snug"
              placeholder="Test case title"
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
          {/* Basics */}
          <Section title="Basics" open={open_.basics} onToggle={() => toggle("basics")}>
            <div className="space-y-3">
              <Field label="Priority">
                <ChipGroup
                  options={PRIORITIES}
                  value={draft.priority}
                  onChange={(v) => update("priority", v as Priority)}
                />
              </Field>
              <Field label="Layer">
                <ChipGroup
                  options={LAYERS}
                  value={draft.test_case_layer}
                  onChange={(v) => update("test_case_layer", v as Layer)}
                />
              </Field>
              <Field label="Test Type">
                <ChipGroup
                  options={TEST_TYPES}
                  value={draft.test_type}
                  onChange={(v) => update("test_type", v as TestType)}
                />
              </Field>
              <Field label="Scenario Type">
                <ChipGroup
                  options={SCENARIOS}
                  value={draft.scenario_type}
                  onChange={(v) => update("scenario_type", v as ScenarioType)}
                />
              </Field>
              <Field label="Automation Hint">
                <ChipGroup
                  options={AUTO_HINTS}
                  value={draft.automation_hint}
                  onChange={(v) => update("automation_hint", v as AutomationHint)}
                />
                {draft.automation_hint !== "Yes" && (
                  <p className="mt-1 text-xs text-amber-700">
                    Only test cases with automation hint = <strong>Yes</strong> will be picked up by Auto-PlayPilot.
                  </p>
                )}
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Module">
                  <input
                    type="text"
                    value={draft.module ?? ""}
                    onChange={(e) => update("module", e.target.value)}
                    className="w-full px-2 py-1.5 rounded-md border border-border bg-card text-sm"
                  />
                </Field>
                <Field label="Domain">
                  <input
                    type="text"
                    value={draft.domain ?? ""}
                    onChange={(e) => update("domain", e.target.value)}
                    className="w-full px-2 py-1.5 rounded-md border border-border bg-card text-sm"
                  />
                </Field>
              </div>
            </div>
          </Section>

          {/* Guidewire Metadata — only rendered when the test case carries the block (Guidewire-connector runs) */}
          {draft.guidewire_metadata && (
            <Section
              title="Guidewire Metadata"
              open={open_.guidewire}
              onToggle={() => toggle("guidewire")}
            >
              <GuidewireMetadataEditor
                value={draft.guidewire_metadata}
                onChange={(next) => update("guidewire_metadata", next)}
              />
            </Section>
          )}

          {/* Preconditions */}
          <Section
            title={`Preconditions (${draft.preconditions?.length ?? 0})`}
            open={open_.preconditions}
            onToggle={() => toggle("preconditions")}
          >
            <div className="space-y-2">
              {(draft.preconditions ?? []).map((p, i) => (
                <div key={i} className="flex gap-2 items-start">
                  <span className="text-muted-foreground text-sm pt-1.5">•</span>
                  <input
                    type="text"
                    value={p}
                    onChange={(e) => editPre(i, e.target.value)}
                    className="flex-1 px-2 py-1.5 rounded-md border border-border bg-card text-sm"
                  />
                  <button
                    onClick={() => removePre(i)}
                    className="p-1.5 rounded hover:bg-destructive/10 hover:text-destructive"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
              <button
                onClick={addPre}
                className="flex items-center gap-1.5 text-xs text-primary hover:underline"
              >
                <Plus className="w-3.5 h-3.5" /> Add precondition
              </button>
            </div>
          </Section>

          {/* Steps */}
          <Section
            title={`Steps (${draft.steps?.length ?? 0})`}
            open={open_.steps}
            onToggle={() => toggle("steps")}
          >
            <div className="space-y-1">
              {/* Insert at top */}
              <InsertSlot onClick={() => insertStep(0)} />
              {(draft.steps ?? []).map((step, i) => (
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
                      if (dragIdx != null) moveStep(dragIdx, i);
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
                      {i + 1}.
                    </span>
                    <textarea
                      ref={autoSize}
                      value={step}
                      onChange={(e) => { editStep(i, e.target.value); autoSize(e.currentTarget); }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.shiftKey) {
                          e.preventDefault();
                          insertStep(i + 1);
                          // Focus next textarea after render
                          requestAnimationFrame(() => {
                            const next = document.querySelectorAll<HTMLTextAreaElement>(
                              "[data-step-textarea]",
                            )[i + 1];
                            next?.focus();
                          });
                        } else if (e.key === "Backspace" && step === "" && (draft.steps?.length ?? 0) > 1) {
                          e.preventDefault();
                          removeStep(i);
                          requestAnimationFrame(() => {
                            const prev = document.querySelectorAll<HTMLTextAreaElement>(
                              "[data-step-textarea]",
                            )[Math.max(0, i - 1)];
                            prev?.focus();
                          });
                        }
                      }}
                      data-step-textarea
                      rows={1}
                      className="flex-1 px-2 py-1.5 rounded-md border border-transparent hover:border-border focus:border-primary bg-transparent text-sm leading-relaxed resize-none focus:outline-none overflow-hidden min-h-[36px]"
                      placeholder="Step…"
                    />
                    <button
                      onClick={() => removeStep(i)}
                      className="p-1.5 rounded hover:bg-destructive/10 hover:text-destructive opacity-0 group-hover:opacity-100"
                      title="Delete step"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <InsertSlot onClick={() => insertStep(i + 1)} />
                </React.Fragment>
              ))}
              <button
                onClick={() => insertStep(draft.steps?.length ?? 0)}
                className="mt-2 flex items-center gap-1.5 text-xs text-primary hover:underline"
              >
                <Plus className="w-3.5 h-3.5" /> Add step at end
              </button>
              <p className="mt-2 text-[11px] text-muted-foreground">
                Enter to add a new step below • Backspace on empty step to delete • Drag <GripVertical className="inline w-3 h-3" /> to reorder
              </p>
            </div>
          </Section>

          {/* Test Data */}
          <Section
            title={`Test Data (${draft.test_data?.length ?? 0})`}
            open={open_.data}
            onToggle={() => toggle("data")}
          >
            <div className="space-y-2">
              <div className="inline-flex rounded-md border border-border overflow-hidden text-xs">
                <button
                  onClick={() => switchMode("list")}
                  className={cn(
                    "px-2.5 py-1",
                    dataMode === "list" ? "bg-primary text-primary-foreground" : "hover:bg-muted",
                  )}
                >
                  List
                </button>
                <button
                  onClick={() => switchMode("kv")}
                  className={cn(
                    "px-2.5 py-1",
                    dataMode === "kv" ? "bg-primary text-primary-foreground" : "hover:bg-muted",
                  )}
                >
                  Key = Value
                </button>
              </div>

              {dataMode === "list" ? (
                <div className="space-y-2">
                  {(draft.test_data ?? []).map((d, i) => (
                    <div key={i} className="flex gap-2 items-start">
                      <span className="text-muted-foreground text-sm pt-1.5">•</span>
                      <input
                        type="text"
                        value={d}
                        onChange={(e) => editData(i, e.target.value)}
                        className="flex-1 px-2 py-1.5 rounded-md border border-border bg-card text-sm"
                      />
                      <button
                        onClick={() => removeData(i)}
                        className="p-1.5 rounded hover:bg-destructive/10 hover:text-destructive"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                  <button
                    onClick={addData}
                    className="flex items-center gap-1.5 text-xs text-primary hover:underline"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add data item
                  </button>
                </div>
              ) : (
                <div className="space-y-2">
                  {kvRows.map((row, i) => (
                    <div key={i} className="flex gap-2 items-center">
                      <input
                        type="text"
                        placeholder="key"
                        value={row.key}
                        onChange={(e) => editKv(i, "key", e.target.value)}
                        className="w-32 px-2 py-1.5 rounded-md border border-border bg-card text-sm font-mono"
                      />
                      <span className="text-muted-foreground">=</span>
                      <input
                        type="text"
                        placeholder="value"
                        value={row.value}
                        onChange={(e) => editKv(i, "value", e.target.value)}
                        className="flex-1 px-2 py-1.5 rounded-md border border-border bg-card text-sm"
                      />
                      <button
                        onClick={() => removeKv(i)}
                        className="p-1.5 rounded hover:bg-destructive/10 hover:text-destructive"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                  <button
                    onClick={addKv}
                    className="flex items-center gap-1.5 text-xs text-primary hover:underline"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add row
                  </button>
                </div>
              )}
            </div>
          </Section>

          {/* Expected Result */}
          <Section title="Expected Result" open={open_.expected} onToggle={() => toggle("expected")}>
            <textarea
              ref={autoSize}
              value={draft.expected_result ?? ""}
              onChange={(e) => { update("expected_result", e.target.value); autoSize(e.currentTarget); }}
              rows={2}
              className="w-full px-2 py-1.5 rounded-md border border-border bg-card text-sm leading-relaxed resize-y min-h-[60px] overflow-hidden"
              placeholder="What should happen when the steps are executed…"
            />
          </Section>

          {/* Traceability (read-only) */}
          <Section
            title="Traceability"
            open={open_.traceability}
            onToggle={() => toggle("traceability")}
          >
            <div className="grid grid-cols-1 gap-2 text-sm">
              <ReadOnly label="Story ID" value={draft.story_id} />
              <ReadOnly label="Story Title" value={draft.story_title} />
              <ReadOnly label="AC ID" value={draft.ac_id} />
              <ReadOnly label="AC Text" value={draft.ac_text} multiline />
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

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="block text-xs font-medium text-muted-foreground mb-1">{label}</label>
      {children}
    </div>
  );
}

function ChipGroup({
  options,
  value,
  onChange,
}: {
  options: readonly string[];
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map((opt) => (
        <button
          key={opt}
          type="button"
          onClick={() => onChange(opt)}
          className={cn(
            "px-2.5 py-1 rounded-full text-xs font-medium border transition-colors",
            value === opt
              ? "bg-primary text-primary-foreground border-primary"
              : "bg-card border-border hover:bg-muted",
          )}
        >
          {opt}
        </button>
      ))}
    </div>
  );
}

function InsertSlot({ onClick }: { onClick: () => void }) {
  return (
    <div className="group relative h-1.5">
      <button
        onClick={onClick}
        className="absolute inset-x-0 -inset-y-2 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity"
        title="Insert step here"
      >
        <span className="flex items-center gap-1 text-[10px] text-primary bg-background border border-primary/30 rounded-full px-2 py-0.5 shadow-sm">
          <Plus className="w-3 h-3" /> Insert
        </span>
      </button>
    </div>
  );
}

function ReadOnly({
  label,
  value,
  multiline,
}: {
  label: string;
  value?: string;
  multiline?: boolean;
}) {
  return (
    <div className="flex gap-2 text-xs">
      <span className="text-muted-foreground font-medium w-24 shrink-0">{label}:</span>
      <span className={cn("text-foreground", multiline ? "" : "truncate")}>{value || "—"}</span>
    </div>
  );
}

// ─── Guidewire metadata editor ───────────────────────────────────────────────
// Edits the 5 user-facing fields. `test_type` is intentionally NOT edited here
// because it mirrors the test case's scenario_type (handled by the backend
// schema guardrail / normalizer).
function GuidewireMetadataEditor({
  value,
  onChange,
}: {
  value: GuidewireMetadata;
  onChange: (next: GuidewireMetadata) => void;
}) {
  const product = (GW_PRODUCTS as readonly string[]).includes(value.product)
    ? (value.product as typeof GW_PRODUCTS[number])
    : "PolicyCenter";
  const levelOptions = GW_LEVELS_BY_PRODUCT[product];
  const set = <K extends keyof GuidewireMetadata>(key: K, v: GuidewireMetadata[K]) =>
    onChange({ ...value, [key]: v });

  const selectClass =
    "w-full px-2 py-1.5 rounded-md border border-border bg-card text-sm focus:outline-none focus:ring-1 focus:ring-ring";
  const inputClass = selectClass;

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
      <Field label="Product">
        <select
          value={product}
          onChange={(e) => {
            const next = e.target.value as typeof GW_PRODUCTS[number];
            const allowedLevels = GW_LEVELS_BY_PRODUCT[next];
            onChange({
              ...value,
              product: next,
              // Reset level if current value doesn't belong to the new product.
              level: allowedLevels.includes(value.level) ? value.level : allowedLevels[0],
            });
          }}
          className={selectClass}
        >
          {GW_PRODUCTS.map((p) => <option key={p} value={p}>{p}</option>)}
        </select>
      </Field>
      <Field label="Level">
        <select
          value={levelOptions.includes(value.level) ? value.level : levelOptions[0]}
          onChange={(e) => set("level", e.target.value)}
          className={selectClass}
        >
          {levelOptions.map((l) => <option key={l} value={l}>{l}</option>)}
        </select>
      </Field>
      <Field label="Functional Area">
        <input
          type="text"
          value={value.functional_area ?? ""}
          onChange={(e) => set("functional_area", e.target.value)}
          placeholder="e.g. Policy Info, Coverages, Producer, Underwriting"
          className={inputClass}
        />
      </Field>
      <Field label="Transaction Type">
        <select
          value={(GW_TXN_TYPES as readonly string[]).includes(value.transaction_type) ? value.transaction_type : GW_TXN_TYPES[0]}
          onChange={(e) => set("transaction_type", e.target.value)}
          className={selectClass}
        >
          {GW_TXN_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
      </Field>
      <Field label="State / Jurisdiction">
        <input
          type="text"
          list="gw-state-suggestions"
          value={value.state ?? ""}
          onChange={(e) => set("state", e.target.value)}
          placeholder="e.g. California, United Kingdom, Multi-State"
          className={inputClass}
        />
        <datalist id="gw-state-suggestions">
          {GW_STATE_SUGGESTIONS.map((s) => <option key={s} value={s} />)}
        </datalist>
      </Field>
    </div>
  );
}
