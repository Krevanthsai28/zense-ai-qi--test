"use client";

/**
 * Shared recursive value renderer for secure-xi agent outputs.
 *
 * Handles nested objects, arrays of objects, arrays of strings, primitives,
 * and special patterns (phases, tools, dimensions, threat mappings) with
 * proper UI elements instead of raw JSON.
 */

import { Badge } from "@/components/ui/badge";

function formatLabel(key: string): string {
  return key.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

// ─── Specialised renderers for known data shapes ──────────────────────────────

/** Numbered steps like attack_path: "1. Do X → 2. Do Y → 3. ..." */
function isNumberedSteps(v: string): boolean {
  return /^\d+[.)]\s/.test(v.trim());
}

function NumberedSteps({ text }: { text: string }) {
  const steps = text.split(/(?=\d+[.)]\s)/).map((s) => s.trim()).filter(Boolean);
  if (steps.length <= 1) return <p className="text-muted-foreground text-xs whitespace-pre-wrap">{text}</p>;
  return (
    <ol className="space-y-1 text-xs text-muted-foreground">
      {steps.map((step, i) => (
        <li key={i} className="flex gap-2">
          <span className="font-mono text-muted-foreground/60 flex-shrink-0 w-5 text-right">{i + 1}.</span>
          <span>{step.replace(/^\d+[.)]\s*/, "")}</span>
        </li>
      ))}
    </ol>
  );
}

/** Phase/strategy objects with name, objective, activities, etc. */
function PhaseCard({ phase, index }: { phase: Record<string, unknown>; index: number }) {
  const name = (phase.name ?? phase.phase_name ?? `Phase ${phase.phase ?? index + 1}`) as string;
  const objective = phase.objective as string | undefined;
  const activities = phase.activities as string[] | undefined;
  const deliverables = phase.deliverables as string[] | undefined;
  const entryCriteria = phase.entry_criteria as string[] | undefined;
  const exitCriteria = phase.exit_criteria as string[] | undefined;
  const effort = phase.estimated_effort_days ?? phase.effort_days ?? phase.risk_adjusted_effort_days;
  const roles = phase.roles as string | undefined;

  return (
    <div className="rounded-lg border border-border bg-muted/10 p-3 space-y-2">
      <div className="flex items-center gap-2">
        <Badge variant="outline" className="text-[10px] font-mono">
          Phase {String(phase.phase ?? index + 1)}
        </Badge>
        <span className="text-sm font-semibold">{name}</span>
        {effort != null && (
          <span className="text-[10px] text-muted-foreground bg-muted rounded px-1.5 py-0.5 ml-auto">
            {String(effort)} days
          </span>
        )}
      </div>
      {objective && <p className="text-xs text-muted-foreground">{objective}</p>}
      {activities && activities.length > 0 && (
        <div>
          <p className="text-[10px] font-medium text-muted-foreground uppercase tracking-wide mb-0.5">Activities</p>
          <ul className="list-disc list-inside text-xs text-muted-foreground space-y-0.5">
            {activities.map((a, i) => <li key={i}>{a}</li>)}
          </ul>
        </div>
      )}
      <div className="flex flex-wrap gap-4">
        {entryCriteria && entryCriteria.length > 0 && (
          <div className="flex-1 min-w-[140px]">
            <p className="text-[10px] font-medium text-muted-foreground uppercase tracking-wide mb-0.5">Entry Criteria</p>
            <ul className="list-disc list-inside text-xs text-muted-foreground space-y-0.5">
              {entryCriteria.map((c, i) => <li key={i}>{c}</li>)}
            </ul>
          </div>
        )}
        {exitCriteria && exitCriteria.length > 0 && (
          <div className="flex-1 min-w-[140px]">
            <p className="text-[10px] font-medium text-muted-foreground uppercase tracking-wide mb-0.5">Exit Criteria</p>
            <ul className="list-disc list-inside text-xs text-muted-foreground space-y-0.5">
              {exitCriteria.map((c, i) => <li key={i}>{c}</li>)}
            </ul>
          </div>
        )}
      </div>
      {deliverables && deliverables.length > 0 && (
        <div className="flex gap-1.5 flex-wrap">
          {deliverables.map((d, i) => (
            <span key={i} className="text-[10px] bg-muted rounded px-1.5 py-0.5 text-muted-foreground">{d}</span>
          ))}
        </div>
      )}
      {roles && <p className="text-[10px] text-muted-foreground">Roles: {roles}</p>}
    </div>
  );
}

/** Tool recommendation objects with category, tools[], rationale */
function ToolRecommendationCard({ item }: { item: Record<string, unknown> }) {
  const category = item.category as string | undefined;
  const rationale = item.rationale as string | undefined;
  const relatedTasks = item.related_tasks as string[] | undefined;
  const tools = item.tools as Array<Record<string, unknown>> | undefined;

  return (
    <div className="rounded-lg border border-border bg-muted/10 p-3 space-y-2">
      {category && (
        <div className="flex items-center gap-2">
          <Badge variant="outline" className="text-[10px]">{category}</Badge>
        </div>
      )}
      {rationale && <p className="text-xs text-muted-foreground">{rationale}</p>}
      {relatedTasks && relatedTasks.length > 0 && (
        <div className="flex gap-1.5 flex-wrap">
          {relatedTasks.map((t, i) => (
            <span key={i} className="text-[10px] bg-blue-100 dark:bg-blue-950/30 text-blue-700 dark:text-blue-400 rounded px-1.5 py-0.5">{t}</span>
          ))}
        </div>
      )}
      {tools && tools.length > 0 && (
        <div className="space-y-1.5">
          {tools.map((tool, i) => (
            <div key={i} className="flex items-start gap-2 text-xs bg-card rounded p-2 border border-border/50">
              <span className="font-semibold text-foreground min-w-[100px]">{String(tool.name ?? "—")}</span>
              <span className="text-muted-foreground flex-1">{String(tool.primary_use ?? "—")}</span>
              {tool.license_model ? (
                <span className="text-[10px] bg-muted rounded px-1.5 py-0.5 flex-shrink-0">{String(tool.license_model)}</span>
              ) : null}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** Threat mapping: feature → threats[] */
function ThreatMappingCard({ item }: { item: Record<string, unknown> }) {
  const feature = (item.feature ?? item.scenario ?? "") as string;
  const threats = (item.threats ?? []) as string[];

  return (
    <div className="flex items-start gap-3 text-xs rounded-lg border border-border bg-muted/10 p-2.5">
      <span className="font-medium text-foreground min-w-0 flex-1">{feature}</span>
      <div className="flex gap-1 flex-wrap flex-shrink-0 max-w-[50%] justify-end">
        {threats.map((t, i) => (
          <span key={i} className="text-[10px] bg-orange-100 dark:bg-orange-950/30 text-orange-700 dark:text-orange-400 rounded px-1.5 py-0.5">{t}</span>
        ))}
      </div>
    </div>
  );
}

/** Role/responsibility objects */
function RoleCard({ item }: { item: Record<string, unknown> }) {
  return (
    <div className="flex items-center gap-3 text-xs rounded-lg border border-border bg-muted/10 p-2.5">
      <span className="font-semibold min-w-[120px]">{String(item.role ?? "—")}</span>
      <span className="text-muted-foreground flex-1">{String(item.responsibility ?? "—")}</span>
      {item.owner ? <span className="text-[10px] bg-muted rounded px-1.5 py-0.5 flex-shrink-0">{String(item.owner)}</span> : null}
      {item.allocation ? <span className="text-[10px] bg-muted rounded px-1.5 py-0.5 flex-shrink-0">{String(item.allocation)}</span> : null}
    </div>
  );
}

/** Coverage matrix / scenario table */
function CoverageRow({ item }: { item: Record<string, unknown> }) {
  return (
    <div className="grid grid-cols-[1fr_1fr_auto_1.5fr] gap-2 text-xs items-start rounded-lg border border-border bg-muted/10 p-2.5">
      <div>
        <p className="font-medium">{String(item.area ?? item.scenario_id ?? "—")}</p>
        {item.scenario ? <p className="text-[10px] text-muted-foreground mt-0.5">{String(item.scenario)}</p> : null}
      </div>
      <span className="text-muted-foreground">{String(item.technique ?? "—")}</span>
      {item.phase ? <Badge variant="outline" className="text-[10px]">{String(item.phase)}</Badge> : null}
      <span className="text-muted-foreground text-[11px]">{String(item.coverage ?? item.expected_outcome ?? item.exit_signal ?? "—")}</span>
    </div>
  );
}

/** Graph nodes/edges rendered as a table */
function GraphTable({ items, type }: { items: Array<Record<string, unknown>>; type: "node" | "edge" }) {
  if (items.length === 0) return <span className="text-muted-foreground text-xs">None</span>;
  return (
    <div className="space-y-1.5">
      {items.map((item, i) => (
        <div key={i} className="flex flex-wrap gap-x-4 gap-y-1 text-xs rounded-lg border border-border bg-muted/10 p-2.5">
          {Object.entries(item).map(([k, v]) => (
            <div key={k} className="flex gap-1.5">
              <span className="font-medium text-muted-foreground capitalize">{formatLabel(k)}:</span>
              <span className="text-foreground">{
                Array.isArray(v)
                  ? v.length === 0 ? "—" : v.map(String).join(", ")
                  : typeof v === "object" && v !== null
                    ? Object.entries(v as Record<string, unknown>).map(([sk, sv]) => `${formatLabel(sk)}: ${String(sv ?? "—")}`).join(", ")
                    : String(v ?? "—")
              }</span>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

// ─── Detection helpers ────────────────────────────────────────────────────────

function isPhaseArray(arr: unknown[]): boolean {
  if (arr.length === 0 || typeof arr[0] !== "object" || arr[0] === null) return false;
  const first = arr[0] as Record<string, unknown>;
  return ("phase" in first || "name" in first) && ("activities" in first || "objective" in first || "effort_days" in first || "estimated_effort_days" in first || "base_effort_days" in first);
}

function isToolRecommendation(arr: unknown[]): boolean {
  if (arr.length === 0 || typeof arr[0] !== "object" || arr[0] === null) return false;
  const first = arr[0] as Record<string, unknown>;
  return "category" in first && ("tools" in first || "related_tasks" in first);
}

function isThreatMapping(arr: unknown[]): boolean {
  if (arr.length === 0 || typeof arr[0] !== "object" || arr[0] === null) return false;
  const first = arr[0] as Record<string, unknown>;
  return "feature" in first && "threats" in first;
}

function isRoleArray(arr: unknown[]): boolean {
  if (arr.length === 0 || typeof arr[0] !== "object" || arr[0] === null) return false;
  const first = arr[0] as Record<string, unknown>;
  return "role" in first && ("responsibility" in first || "allocation" in first);
}

function isCoverageMatrix(arr: unknown[]): boolean {
  if (arr.length === 0 || typeof arr[0] !== "object" || arr[0] === null) return false;
  const first = arr[0] as Record<string, unknown>;
  return ("area" in first || "scenario_id" in first) && ("technique" in first || "phase" in first);
}

function isGraphArray(arr: unknown[]): boolean {
  if (arr.length === 0 || typeof arr[0] !== "object" || arr[0] === null) return false;
  const first = arr[0] as Record<string, unknown>;
  return ("id" in first || "source" in first || "target" in first) && ("type" in first || "label" in first || "from" in first || "to" in first);
}

// ─── Main recursive renderer ──────────────────────────────────────────────────

export function SmartValue({ value, depth = 0 }: { value: unknown; depth?: number }): React.ReactElement {
  if (value === null || value === undefined) {
    return <span className="text-muted-foreground">—</span>;
  }

  if (typeof value === "string") {
    if (isNumberedSteps(value)) return <NumberedSteps text={value} />;
    return <p className="text-muted-foreground text-xs whitespace-pre-wrap">{value}</p>;
  }

  if (typeof value === "number" || typeof value === "boolean") {
    return <span className="text-xs">{String(value)}</span>;
  }

  if (Array.isArray(value)) {
    if (value.length === 0) return <span className="text-muted-foreground text-xs">None</span>;

    // Array of primitives (strings/numbers)
    if (typeof value[0] === "string" || typeof value[0] === "number") {
      return (
        <ul className="list-disc list-inside space-y-0.5 text-muted-foreground text-xs">
          {value.map((item, i) => <li key={i}>{String(item)}</li>)}
        </ul>
      );
    }

    // Detect known shapes
    if (isPhaseArray(value)) {
      return (
        <div className="space-y-2">
          {value.map((item, i) => <PhaseCard key={i} phase={item as Record<string, unknown>} index={i} />)}
        </div>
      );
    }

    if (isToolRecommendation(value)) {
      return (
        <div className="space-y-2">
          {value.map((item, i) => <ToolRecommendationCard key={i} item={item as Record<string, unknown>} />)}
        </div>
      );
    }

    if (isThreatMapping(value)) {
      return (
        <div className="space-y-1.5">
          {value.map((item, i) => <ThreatMappingCard key={i} item={item as Record<string, unknown>} />)}
        </div>
      );
    }

    if (isRoleArray(value)) {
      return (
        <div className="space-y-1.5">
          {value.map((item, i) => <RoleCard key={i} item={item as Record<string, unknown>} />)}
        </div>
      );
    }

    if (isCoverageMatrix(value)) {
      return (
        <div className="space-y-1.5">
          {value.map((item, i) => <CoverageRow key={i} item={item as Record<string, unknown>} />)}
        </div>
      );
    }

    if (isGraphArray(value)) {
      return <GraphTable items={value as Array<Record<string, unknown>>} type="node" />;
    }

    // Generic array of objects — render each as a card with recursive values
    return (
      <div className="space-y-2">
        {value.map((item, i) => (
          <div key={i} className="rounded-lg border border-border bg-muted/10 p-3 text-xs space-y-1.5">
            {typeof item === "object" && item !== null
              ? Object.entries(item as Record<string, unknown>).map(([k, v]) => (
                  <div key={k} className="flex gap-2 items-start">
                    <span className="font-medium text-muted-foreground min-w-[120px] capitalize flex-shrink-0">
                      {formatLabel(k)}:
                    </span>
                    <div className="text-foreground min-w-0">
                      <SmartValue value={v} depth={depth + 1} />
                    </div>
                  </div>
                ))
              : <span>{String(item)}</span>}
          </div>
        ))}
      </div>
    );
  }

  // Object
  if (typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>);

    // Small objects (1-6 keys) or deeply nested → inline key-value
    if (entries.length <= 6 || depth >= 2) {
      return (
        <div className="space-y-1 text-xs">
          {entries.map(([k, v]) => (
            <div key={k} className="flex gap-2 items-start">
              <span className="font-medium text-muted-foreground min-w-[140px] capitalize flex-shrink-0">
                {formatLabel(k)}:
              </span>
              <div className="text-foreground min-w-0">
                <SmartValue value={v} depth={depth + 1} />
              </div>
            </div>
          ))}
        </div>
      );
    }

    // Larger objects — render sub-sections
    return (
      <div className="space-y-3 text-xs">
        {entries.map(([k, v]) => (
          <div key={k} className="space-y-1">
            <p className="text-[11px] font-semibold text-foreground capitalize">{formatLabel(k)}</p>
            <div className="pl-2 border-l-2 border-border">
              <SmartValue value={v} depth={depth + 1} />
            </div>
          </div>
        ))}
      </div>
    );
  }

  return <span className="text-xs">{String(value)}</span>;
}
