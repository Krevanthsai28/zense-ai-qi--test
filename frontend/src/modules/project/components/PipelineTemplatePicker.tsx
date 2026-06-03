"use client";

/**
 * PipelineTemplatePicker — modal that lists QI Workflow Templates and lets the
 * user preview + apply one. Used by:
 *   - PipelineBuilder (replaces in-progress agent list)
 *   - ProjectOverviewPage (creates a new pipeline inside the current project)
 */

import { useMemo, useState } from "react";
import { ArrowLeft, Check, ChevronRight, Clock, LayoutGrid } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import {
  PIPELINE_TEMPLATES,
  getTemplatesForSector,
  type PipelineTemplate,
  type TemplateComplexity,
} from "../templates/catalog";
import { AVAILABLE_AGENTS } from "../data/available-agents";
import type { SectorId } from "@/modules/sector/types";

function getAgentName(agentId: string): string {
  const variant = AVAILABLE_AGENTS.find((a) => a.id === agentId);
  if (variant) return variant.name.replace(/\n/g, " — ");
  return agentId;
}

export interface PipelineTemplatePickerProps {
  sector: SectorId | null;
  onApply: (tpl: PipelineTemplate) => void;
  onClose: () => void;
  /** Tagline shown under the modal title on the browse view */
  subtitle?: string;
  /** Label for the confirm CTA on the preview view */
  confirmLabel?: string;
  /** Optional amber warning banner shown on the preview view */
  warning?: string | null;
  /** Disable/show loading state on the confirm button */
  applying?: boolean;
}

export function PipelineTemplatePicker({
  sector,
  onApply,
  onClose,
  subtitle = "Pick a template to pre-fill your pipeline with agents",
  confirmLabel = "Apply Template",
  warning = null,
  applying = false,
}: PipelineTemplatePickerProps) {
  const [preview, setPreview] = useState<PipelineTemplate | null>(null);
  const [complexityFilter, setComplexityFilter] = useState<TemplateComplexity | "all">("all");

  const templates = useMemo(() => {
    // Guidewire templates are BFSI-only. Hide them when no sector is active or
    // when the active sector is not BFSI. `getTemplatesForSector` already
    // enforces sector scoping; this extra filter handles the "no sector" case.
    const base = sector
      ? getTemplatesForSector(sector)
      : PIPELINE_TEMPLATES.filter(
          (t) => !t.useCase.toLowerCase().startsWith("guidewire"),
        );
    if (complexityFilter === "all") return base;
    return base.filter((t) => t.complexity === complexityFilter);
  }, [sector, complexityFilter]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm">
      <div className="w-full max-w-3xl max-h-[80vh] overflow-hidden rounded-2xl border border-border bg-card shadow-2xl flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between p-4 border-b border-border">
          <div className="flex items-center gap-3">
            {preview && (
              <button
                type="button"
                onClick={() => setPreview(null)}
                className="p-1.5 rounded-md hover:bg-muted transition-colors"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            )}
            <div>
              <h3 className="font-semibold text-lg">
                {preview ? preview.name : "QI Workflow Templates"}
              </h3>
              <p className="text-sm text-muted-foreground">
                {preview ? preview.description : subtitle}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            disabled={applying}
            className="p-2 rounded-lg hover:bg-muted transition-colors disabled:opacity-50"
          >
            <span className="sr-only">Close</span>
            <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M18 6 6 18" /><path d="m6 6 12 12" /></svg>
          </button>
        </div>

        {preview ? (
          /* ── Template preview ── */
          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            <div className="flex items-center gap-3 text-xs text-muted-foreground">
              <span className="flex items-center gap-1"><Clock className="w-3 h-3" /> {preview.estimatedRuntime}</span>
              <span>•</span>
              <span>{preview.agents.length} agent{preview.agents.length !== 1 ? "s" : ""}</span>
            </div>

            <div className="flex items-center gap-2 flex-wrap p-3 rounded-lg border border-border bg-muted/30">
              {preview.agents.map((a, idx) => (
                <div key={`${a.agentId}-${idx}`} className="flex items-center gap-2">
                  <div className="px-3 py-1.5 rounded-md bg-card border border-border text-xs font-medium">
                    {getAgentName(a.agentId)}
                  </div>
                  {idx < preview.agents.length - 1 && (
                    <ChevronRight className="w-4 h-4 text-muted-foreground" />
                  )}
                </div>
              ))}
            </div>

            {preview.outcomes.length > 0 && (
              <div>
                <h4 className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">What you&apos;ll get</h4>
                <ul className="space-y-1">
                  {preview.outcomes.map((o, i) => (
                    <li key={i} className="flex items-start gap-2 text-sm">
                      <Check className="w-4 h-4 text-emerald-500 mt-0.5 shrink-0" />
                      <span>{o}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {warning && (
              <p className="text-xs text-muted-foreground bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800 rounded-lg px-3 py-2">
                {warning}
              </p>
            )}

            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setPreview(null)} disabled={applying}>Back</Button>
              <Button onClick={() => onApply(preview)} disabled={applying}>
                <LayoutGrid className="w-4 h-4 mr-2" />
                {applying ? "Creating…" : confirmLabel}
              </Button>
            </div>
          </div>
        ) : (
          /* ── Template grid ── */
          <>
            {/* Complexity filter */}
            <div className="flex items-center gap-2 px-4 py-2 border-b border-border bg-muted/30 flex-wrap">
              <span className="text-xs font-medium text-muted-foreground mr-1">Complexity:</span>
              {(["all", "basic", "intermediate", "advanced"] as const).map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setComplexityFilter(c)}
                  className={cn(
                    "px-3 py-1 rounded-full text-xs font-medium transition-colors capitalize",
                    complexityFilter === c
                      ? "bg-primary text-primary-foreground"
                      : "bg-background border border-border text-muted-foreground hover:text-foreground hover:border-primary/40",
                  )}
                >
                  {c}
                </button>
              ))}
            </div>

            <div className="flex-1 overflow-y-auto p-4">
              {templates.length === 0 ? (
                <div className="text-center py-12 text-muted-foreground">
                  <LayoutGrid className="w-10 h-10 mx-auto mb-3 opacity-50" />
                  <p>No templates match the current filters.</p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {templates.map((tpl) => (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => setPreview(tpl)}
                    className="text-left rounded-xl border border-border bg-card p-4 hover:border-primary/40 hover:shadow-md transition-all group"
                  >
                    <div className="flex items-start justify-between gap-2 mb-1">
                      <h4 className="font-semibold text-sm group-hover:text-primary transition-colors">{tpl.name}</h4>
                      <Badge variant="outline" className="text-[10px] uppercase shrink-0">{tpl.complexity}</Badge>
                    </div>
                    <p className="text-xs text-muted-foreground">{tpl.tagline}</p>
                    <div className="flex items-center gap-2 mt-2 text-xs text-muted-foreground">
                      <span className="flex items-center gap-1"><Clock className="w-3 h-3" /> {tpl.estimatedRuntime}</span>
                      <span>•</span>
                      <span>{tpl.agents.length} agent{tpl.agents.length !== 1 ? "s" : ""}</span>
                    </div>
                    <div className="flex flex-wrap gap-1 mt-2">
                      {tpl.agents.slice(0, 4).map((a) => (
                        <span key={a.agentId} className="text-[10px] px-2 py-0.5 rounded bg-muted text-muted-foreground">
                          {getAgentName(a.agentId)}
                        </span>
                      ))}
                      {tpl.agents.length > 4 && (
                        <span className="text-[10px] px-2 py-0.5 rounded bg-muted text-muted-foreground">+{tpl.agents.length - 4}</span>
                      )}
                    </div>
                  </button>
                ))}
              </div>
            )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
