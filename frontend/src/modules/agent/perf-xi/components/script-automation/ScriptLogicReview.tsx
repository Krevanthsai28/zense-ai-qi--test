"use client";

import { useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Edit2,
  Globe,
  Link2,
  List,
  Loader2,
  MessageSquare,
  Plus,
  RotateCcw,
  Save,
  Shuffle,
  Trash2,
  X,
  Zap,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { CrawlResult, CrawlStatus, ScriptLogicJSON, ScriptLogicPreview, ScriptLogicStep, ScriptTool } from "../../types";

interface ScriptLogicReviewProps {
  preview: ScriptLogicPreview;
  tool: ScriptTool;
  onApprove: (editedLogic: ScriptLogicJSON, crawlEnrichment?: Record<string, unknown>) => void;
  onReject: () => void;
  /** Called when the user triggers a crawl — parent owns crawl state */
  onCrawl?: (appUrl: string, username: string, password: string) => Promise<CrawlResult | null>;
  crawlStatus?: CrawlStatus;
  crawlResult?: CrawlResult | null;
  crawlError?: string | null;
}

// ── Helpers ──────────────────────────────────────────────────────────────────

function getStepName(step: ScriptLogicStep): string {
  return step.action ?? step.transaction_name ?? `Step ${step.number ?? step.step_number ?? "?"}`;
}
function getStepMethod(step: ScriptLogicStep): string {
  return step.request?.method ?? "";
}
function getStepEndpoint(step: ScriptLogicStep): string {
  return step.request?.endpoint ?? step.page_url ?? "";
}
function getStepDesc(step: ScriptLogicStep): string {
  return (step.description as string | undefined) ?? step.details ?? "";
}
function getStepNumber(step: ScriptLogicStep, idx: number): number {
  return (step.number ?? step.step_number ?? idx + 1) as number;
}

/** Read steps from either .steps (API/webapp) or .ui_steps (UI) */
function readSteps(logic: ScriptLogicJSON): ScriptLogicStep[] {
  return (logic.steps ?? logic.ui_steps ?? []) as ScriptLogicStep[];
}

/** Write steps back into the logic object preserving the correct key */
function writeSteps(logic: ScriptLogicJSON, steps: ScriptLogicStep[]): ScriptLogicJSON {
  if (Array.isArray(logic.ui_steps)) {
    return { ...logic, ui_steps: steps };
  }
  return { ...logic, steps };
}

// ── Editable string list ──────────────────────────────────────────────────────

interface StringListEditorProps {
  items: string[];
  onChange: (items: string[]) => void;
  addLabel: string;
  emptyLabel: string;
}

function StringListEditor({ items, onChange, addLabel, emptyLabel }: StringListEditorProps) {
  const [editingIdx, setEditingIdx] = useState<number | null>(null);
  const [editValue, setEditValue]   = useState("");
  const [addValue, setAddValue]     = useState("");

  const saveEdit = (idx: number) => {
    const updated = [...items];
    updated[idx] = editValue;
    onChange(updated);
    setEditingIdx(null);
  };

  const remove = (idx: number) => {
    onChange(items.filter((_, i) => i !== idx));
    if (editingIdx === idx) setEditingIdx(null);
  };

  const add = () => {
    const v = addValue.trim();
    if (!v) return;
    onChange([...items, v]);
    setAddValue("");
  };

  return (
    <div className="space-y-1.5">
      {items.length === 0 && (
        <p className="text-xs text-muted-foreground italic px-1">{emptyLabel}</p>
      )}
      {items.map((item, idx) => (
        <div key={idx} className="flex items-center gap-2">
          {editingIdx === idx ? (
            <>
              <Input
                autoFocus
                value={editValue}
                onChange={(e) => setEditValue(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") saveEdit(idx);
                  if (e.key === "Escape") setEditingIdx(null);
                }}
                className="h-7 text-xs flex-1"
              />
              <button
                type="button"
                onClick={() => saveEdit(idx)}
                className="text-emerald-600 hover:text-emerald-700 shrink-0"
              >
                <Save className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setEditingIdx(null)}
                className="text-muted-foreground hover:text-foreground shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </>
          ) : (
            <>
              <span className="text-sm flex-1 leading-snug">{item}</span>
              <button
                type="button"
                onClick={() => { setEditingIdx(idx); setEditValue(item); }}
                className="text-muted-foreground hover:text-pink-600 shrink-0"
              >
                <Edit2 className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => remove(idx)}
                className="text-muted-foreground hover:text-destructive shrink-0"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </>
          )}
        </div>
      ))}

      {/* Add row */}
      <div className="flex items-center gap-2 pt-1">
        <Input
          value={addValue}
          onChange={(e) => setAddValue(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") add(); }}
          placeholder={addLabel}
          className="h-7 text-xs flex-1"
        />
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={add}
          className="h-7 px-2 text-xs"
        >
          <Plus className="w-3 h-3 mr-1" />
          Add
        </Button>
      </div>
    </div>
  );
}

// ── Step editor ───────────────────────────────────────────────────────────────

interface StepRowProps {
  step: ScriptLogicStep;
  idx: number;
  onSave: (updated: ScriptLogicStep) => void;
  onRemove: () => void;
}

function StepRow({ step, idx, onSave, onRemove }: StepRowProps) {
  const [open, setOpen] = useState(false);
  const [name, setName]         = useState(getStepName(step));
  const [method, setMethod]     = useState(getStepMethod(step));
  const [endpoint, setEndpoint] = useState(getStepEndpoint(step));
  const [desc, setDesc]         = useState(getStepDesc(step));

  const save = () => {
    const updated: ScriptLogicStep = { ...step };
    // Update action or transaction_name depending on which exists
    if ("transaction_name" in step) {
      updated.transaction_name = name;
    } else {
      updated.action = name;
    }
    if ("page_url" in step) {
      updated.page_url = endpoint;
    } else if (updated.request) {
      updated.request = { ...updated.request, method, endpoint };
    } else if (method || endpoint) {
      updated.request = { method, endpoint };
    }
    if ("description" in step) {
      updated.description = desc;
    } else {
      updated.details = desc;
    }
    onSave(updated);
    setOpen(false);
  };

  const num = getStepNumber(step, idx);

  return (
    <div className="border rounded-lg overflow-hidden">
      {/* Header row */}
      <div className="flex items-center gap-2 px-3 py-2 bg-muted/20 hover:bg-muted/30 transition-colors">
        <span className="text-[10px] font-mono text-muted-foreground w-6 text-right shrink-0">
          {String(num).padStart(2, "0")}
        </span>
        {method && (
          <Badge variant="outline" className="text-[10px] font-mono shrink-0">
            {method}
          </Badge>
        )}
        <span className="text-sm font-medium flex-1 truncate">{name}</span>
        {endpoint && (
          <span className="text-xs text-muted-foreground font-mono hidden md:block truncate max-w-[200px]">
            {endpoint}
          </span>
        )}
        <button
          type="button"
          onClick={() => setOpen((p) => !p)}
          className="text-muted-foreground hover:text-pink-600 shrink-0"
          title="Edit step"
        >
          {open ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
        </button>
        <button
          type="button"
          onClick={onRemove}
          className="text-muted-foreground hover:text-destructive shrink-0"
          title="Remove step"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Edit form */}
      {open && (
        <div className="px-3 py-3 border-t bg-card space-y-2">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            <div className="space-y-1">
              <label className="text-[10px] font-medium text-muted-foreground uppercase tracking-wide">
                Action / Name
              </label>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="h-7 text-xs"
              />
            </div>
            {(method !== undefined && method !== "") || getStepMethod(step) !== "" || step.request ? (
              <div className="space-y-1">
                <label className="text-[10px] font-medium text-muted-foreground uppercase tracking-wide">
                  Method
                </label>
                <Input
                  value={method}
                  onChange={(e) => setMethod(e.target.value.toUpperCase())}
                  placeholder="GET / POST / PUT …"
                  className="h-7 text-xs font-mono"
                />
              </div>
            ) : null}
            <div className="space-y-1 md:col-span-2">
              <label className="text-[10px] font-medium text-muted-foreground uppercase tracking-wide">
                Endpoint / URL
              </label>
              <Input
                value={endpoint}
                onChange={(e) => setEndpoint(e.target.value)}
                placeholder="/path or page URL"
                className="h-7 text-xs font-mono"
              />
            </div>
            <div className="space-y-1 md:col-span-2">
              <label className="text-[10px] font-medium text-muted-foreground uppercase tracking-wide">
                Description
              </label>
              <Input
                value={desc}
                onChange={(e) => setDesc(e.target.value)}
                placeholder="What this step does"
                className="h-7 text-xs"
              />
            </div>
          </div>
          <div className="flex gap-2 justify-end">
            <Button
              size="sm"
              variant="outline"
              className="h-6 text-xs px-2"
              onClick={() => setOpen(false)}
            >
              Cancel
            </Button>
            <Button
              size="sm"
              className="h-6 text-xs px-2 bg-pink-600 hover:bg-pink-700 text-white"
              onClick={save}
            >
              <Save className="w-3 h-3 mr-1" />
              Save
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

// ── Section wrapper ───────────────────────────────────────────────────────────

interface SectionCardProps {
  icon: React.ReactNode;
  title: string;
  badge?: number;
  children: React.ReactNode;
}

function SectionCard({ icon, title, badge, children }: SectionCardProps) {
  return (
    <div className="rounded-xl border bg-card overflow-hidden">
      <div className="px-5 py-3 border-b bg-muted/30 flex items-center gap-2">
        <span className="text-pink-500">{icon}</span>
        <h3 className="text-sm font-semibold flex-1">{title}</h3>
        {badge !== undefined && (
          <span className="text-xs text-muted-foreground">({badge})</span>
        )}
      </div>
      <div className="px-5 py-4">{children}</div>
    </div>
  );
}

// ── Main component ────────────────────────────────────────────────────────────

export function ScriptLogicReview({
  preview,
  tool,
  onApprove,
  onReject,
  onCrawl,
  crawlStatus = "idle",
  crawlResult = null,
  crawlError = null,
}: ScriptLogicReviewProps) {
  const [logic, setLogic] = useState<ScriptLogicJSON>(() => ({
    ...preview.logic,
    // Normalise optional arrays so editors always have an array to work with
    correlation_points: preview.logic.correlation_points ?? [],
    dynamic_data:       preview.logic.dynamic_data       ?? [],
    assumptions:        preview.logic.assumptions        ?? [],
  }));

  const steps = readSteps(logic);

  const updateSteps = (updated: ScriptLogicStep[]) =>
    setLogic((prev) => writeSteps(prev, updated));

  const handleSaveStep = (idx: number, updated: ScriptLogicStep) => {
    const next = [...steps];
    next[idx] = updated;
    updateSteps(next);
  };

  const handleRemoveStep = (idx: number) => {
    updateSteps(steps.filter((_, i) => i !== idx));
  };

  const handleAddStep = () => {
    const num = steps.length + 1;
    const isUI = Array.isArray(logic.ui_steps);
    const newStep: ScriptLogicStep = isUI
      ? {
          step_number: num,
          transaction_name: `T${String(num).padStart(2, "0")}_New_Step`,
          description: "",
          page_url: "",
          think_time_seconds: 1,
        }
      : {
          number: num,
          action: `T${String(num).padStart(2, "0")}_New_Step`,
          request: { method: "GET", endpoint: "" },
          think_time: false,
          extract: [],
          validate: [],
          use: [],
        };
    updateSteps([...steps, newStep]);
  };

  const handleApprove = () =>
    onApprove(logic, crawlResult?.enrichment as Record<string, unknown> | undefined);

  // Crawl panel state
  const [crawlOpen, setCrawlOpen] = useState(false);
  const [crawlUrl, setCrawlUrl] = useState("");
  const [crawlUser, setCrawlUser] = useState("");
  const [crawlPass, setCrawlPass] = useState("");
  // Track how many crawl attempts have been made so we can change the message after a retry
  const [crawlAttempts, setCrawlAttempts] = useState(0);

  const handleCrawl = async () => {
    if (!onCrawl || !crawlUrl.trim()) return;
    setCrawlAttempts((n) => n + 1);
    await onCrawl(crawlUrl.trim(), crawlUser, crawlPass);
  };

  // Summary metadata
  const journeyName =
    (logic.journey_name as string | undefined) ??
    (logic.meta as Record<string, unknown> | undefined)?.scenario as string | undefined ??
    preview.journey_id;
  const baseUrl = logic.base_url as string | undefined;
  const workflowPattern =
    (logic.analysis as Record<string, unknown> | undefined)?.workflow_pattern as string | undefined;

  return (
    <div className="space-y-4">
      {/* Header card */}
      <div className="rounded-xl border bg-card p-5">
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <Check className="w-4 h-4 text-emerald-500" />
              <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
                Script logic generated — review &amp; edit before generating scripts
              </span>
            </div>
            <h2 className="text-lg font-semibold">{journeyName}</h2>
            <div className="flex flex-wrap items-center gap-2 mt-1">
              <Badge variant="outline" className="text-[10px]">{preview.input_kind}</Badge>
              <span className="text-sm text-muted-foreground">
                {preview.step_count} step{preview.step_count === 1 ? "" : "s"}
              </span>
              {baseUrl && (
                <span className="font-mono text-xs text-muted-foreground">{baseUrl}</span>
              )}
              {workflowPattern && (
                <Badge variant="secondary" className="text-[10px]">{workflowPattern}</Badge>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Steps */}
      <SectionCard
        icon={<List className="w-4 h-4" />}
        title="Workflow Steps"
        badge={steps.length}
      >
        <div className="space-y-2">
          {steps.length === 0 ? (
            <p className="text-sm text-muted-foreground italic">No steps extracted.</p>
          ) : (
            steps.map((step, i) => (
              <StepRow
                key={i}
                step={step}
                idx={i}
                onSave={(updated) => handleSaveStep(i, updated)}
                onRemove={() => handleRemoveStep(i)}
              />
            ))
          )}
          <div className="pt-1">
            <Button
              size="sm"
              variant="outline"
              onClick={handleAddStep}
              className="h-7 text-xs"
            >
              <Plus className="w-3 h-3 mr-1.5" />
              Add Step
            </Button>
          </div>
        </div>
      </SectionCard>

      {/* Correlation Points */}
      <SectionCard
        icon={<Link2 className="w-4 h-4" />}
        title="Correlation Points"
        badge={(logic.correlation_points ?? []).length}
      >
        <StringListEditor
          items={logic.correlation_points ?? []}
          onChange={(items) => setLogic((p) => ({ ...p, correlation_points: items }))}
          addLabel="e.g. auth_token: extracted from POST /auth response"
          emptyLabel="No correlation points defined."
        />
      </SectionCard>

      {/* Parameterization Points (dynamic_data) */}
      <SectionCard
        icon={<Shuffle className="w-4 h-4" />}
        title="Parameterization Points (Dynamic Data)"
        badge={(logic.dynamic_data ?? []).length}
      >
        <StringListEditor
          items={logic.dynamic_data ?? []}
          onChange={(items) => setLogic((p) => ({ ...p, dynamic_data: items }))}
          addLabel="e.g. username, password, leave_type"
          emptyLabel="No parameterization points defined."
        />
      </SectionCard>

      {/* Assumptions */}
      <SectionCard
        icon={<MessageSquare className="w-4 h-4" />}
        title="Assumptions"
        badge={(logic.assumptions ?? []).length}
      >
        <StringListEditor
          items={logic.assumptions ?? []}
          onChange={(items) => setLogic((p) => ({ ...p, assumptions: items }))}
          addLabel="e.g. Auth token is passed via Authorization header"
          emptyLabel="No assumptions recorded."
        />
      </SectionCard>

      {/* ── Crawl Application (Agent 1.5) — optional step before generate ── */}
      {onCrawl && (
        <div className="rounded-xl border overflow-hidden">
          <button
            type="button"
            onClick={() => setCrawlOpen((v) => !v)}
            className="w-full flex items-center gap-3 px-5 py-3.5 hover:bg-muted/40 transition-colors text-left"
          >
            <Globe className="w-4 h-4 text-pink-500 shrink-0" />
            <div className="flex-1">
              <span className="text-sm font-semibold">Crawl Application</span>
              <span className="ml-2 text-xs text-muted-foreground">
                Let Agent 1.5 navigate the live app to verify real endpoints &amp; locators before generating
              </span>
            </div>
            {crawlStatus === "complete" && crawlResult && (
              <Badge variant="outline" className="text-[10px] text-emerald-600 border-emerald-500">
                {crawlResult.steps_resolved} resolved
              </Badge>
            )}
            {crawlOpen ? (
              <ChevronUp className="w-4 h-4 text-muted-foreground shrink-0" />
            ) : (
              <ChevronDown className="w-4 h-4 text-muted-foreground shrink-0" />
            )}
          </button>
          {crawlOpen && (
            <div className="px-5 pb-5 pt-3 border-t space-y-3">
              <p className="text-xs text-muted-foreground">
                Agent 1.5 navigates the application step-by-step, intercepts HTTP traffic, and
                captures real endpoints and CSS locators. The enrichment is automatically passed
                to Agent 3 so it generates accurate, validated samplers — not guessed ones.
              </p>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="space-y-1 md:col-span-3">
                  <label className="text-[10px] font-medium text-muted-foreground uppercase tracking-wide">
                    Application URL *
                  </label>
                  <Input
                    value={crawlUrl}
                    onChange={(e) => setCrawlUrl(e.target.value)}
                    placeholder="https://your-app.example.com"
                    className="h-8 text-sm"
                    disabled={crawlStatus === "running"}
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-medium text-muted-foreground uppercase tracking-wide">
                    Username (optional)
                  </label>
                  <Input
                    value={crawlUser}
                    onChange={(e) => setCrawlUser(e.target.value)}
                    placeholder="admin"
                    autoComplete="off"
                    className="h-8 text-sm"
                    disabled={crawlStatus === "running"}
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-medium text-muted-foreground uppercase tracking-wide">
                    Password (optional)
                  </label>
                  <Input
                    type="password"
                    value={crawlPass}
                    onChange={(e) => setCrawlPass(e.target.value)}
                    placeholder="••••••••"
                    autoComplete="new-password"
                    className="h-8 text-sm"
                    disabled={crawlStatus === "running"}
                  />
                </div>
                <div className="flex items-end">
                  <Button
                    size="sm"
                    onClick={handleCrawl}
                    disabled={!crawlUrl.trim() || crawlStatus === "running"}
                    className="h-8 w-full bg-pink-600 hover:bg-pink-700 text-white text-xs"
                  >
                    {crawlStatus === "running" ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
                        Crawling…
                      </>
                    ) : (
                      <>
                        <Globe className="w-3.5 h-3.5 mr-1.5" />
                        {crawlStatus === "complete" ? "Re-crawl" : "Start Crawl"}
                      </>
                    )}
                  </Button>
                </div>
              </div>
              {crawlError && (
                <p className="text-xs text-destructive">{crawlError}</p>
              )}
              {crawlStatus === "complete" && crawlResult && (
                <div className="rounded-lg bg-emerald-50/60 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-800 px-4 py-2.5 text-xs space-y-0.5">
                  <p className="font-medium text-emerald-700 dark:text-emerald-400">
                    Crawl complete — enrichment will be used by Agent 3
                  </p>
                  <p className="text-muted-foreground">
                    {crawlResult.steps_resolved} step{crawlResult.steps_resolved === 1 ? "" : "s"} resolved ·{" "}
                    {crawlResult.steps_unresolved} unresolved ·{" "}
                    mode: {crawlResult.crawl_mode}
                  </p>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ── HAR Crawl Summary — shown only after crawl completes ── */}
      {crawlStatus === "complete" && crawlResult && (
        <div className="rounded-xl border border-teal-500/40 bg-teal-50/40 dark:bg-teal-950/20 overflow-hidden">
          {/* Header */}
          <div className="flex items-center gap-2 px-5 py-3 border-b border-teal-500/20 bg-teal-50/60 dark:bg-teal-950/30">
            <CheckCircle2 className="w-4 h-4 text-teal-600 dark:text-teal-400 shrink-0" />
            <span className="text-sm font-semibold text-teal-800 dark:text-teal-200 flex-1">
              HAR Crawl Summary — review before generating
            </span>
          </div>

          {/* Stats row */}
          <div className="px-5 py-4 space-y-3">
            <div className="flex flex-wrap gap-4">
              <div className="flex items-center gap-2">
                <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                <span className="text-sm">
                  <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                    {crawlResult.steps_resolved}
                  </span>
                  <span className="text-muted-foreground ml-1">step{crawlResult.steps_resolved === 1 ? "" : "s"} resolved — real HAR data will be used</span>
                </span>
              </div>
              {crawlResult.steps_unresolved > 0 && (
                <div className="flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />
                  <span className="text-sm">
                    <span className="font-semibold text-amber-600 dark:text-amber-400">
                      {crawlResult.steps_unresolved}
                    </span>
                    <span className="text-muted-foreground ml-1">step{crawlResult.steps_unresolved === 1 ? "" : "s"} not resolved — will fall back to script logic values</span>
                  </span>
                </div>
              )}
            </div>

            {crawlResult.steps_unresolved > 0 ? (
              <p className="text-xs text-amber-700 dark:text-amber-400 bg-amber-50/60 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800 rounded-lg px-3 py-2">
                <AlertTriangle className="w-3 h-3 inline mr-1 shrink-0" />
                {crawlAttempts > 1
                  ? `${crawlResult.steps_unresolved} step${crawlResult.steps_unresolved === 1 ? "" : "s"} could not be resolved after retry. The script will use inferred values from the script logic for these steps. Proceed if acceptable.`
                  : "Unresolved steps will use inferred values from the script logic file. Use Re-crawl above to retry, or proceed if the gaps are acceptable."
                }
              </p>
            ) : (
              <p className="text-xs text-teal-700 dark:text-teal-300">
                All steps resolved. The generated script will use 100% real captured traffic data.
              </p>
            )}

            <div className="flex items-center gap-2 pt-1">
              <CheckCircle2 className="w-3.5 h-3.5 text-teal-600 shrink-0" />
              <span className="text-xs text-teal-700 dark:text-teal-300">
                Click <strong>Approve &amp; generate</strong> below to proceed with this HAR enrichment.
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Approve / Reject footer */}
      <div className="rounded-xl border border-pink-500/30 bg-pink-50/30 dark:bg-pink-950/10 p-4 flex items-center justify-between gap-3 flex-wrap">
        <div>
          <div className="flex items-center gap-1.5 mb-0.5">
            <Zap className="w-3.5 h-3.5 text-pink-600" />
            <p className="text-sm font-medium">
              Approve to generate the {tool.toUpperCase()} bundle
            </p>
          </div>
          <p className="text-xs text-muted-foreground">
            Any edits above are included. You can reject and tweak the input file instead.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={onReject}>
            <RotateCcw className="w-3.5 h-3.5 mr-1.5" />
            Reject &amp; restart
          </Button>
          <Button
            size="sm"
            onClick={handleApprove}
            className="bg-pink-600 hover:bg-pink-700 text-white"
          >
            <Check className="w-3.5 h-3.5 mr-1.5" />
            Approve &amp; generate
          </Button>
        </div>
      </div>
    </div>
  );
}
