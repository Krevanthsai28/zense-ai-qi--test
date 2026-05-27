"use client";

/**
 * TemplateBrowserModal — picks a pipeline template, previews it, and instantiates
 * it into a draft Project + Pipeline.
 */

import { useMemo, useState, useEffect } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Sparkles,
  Clock,
  ChevronRight,
  ArrowLeft,
  CheckCircle2,
  Loader2,
  FileText,
  LayoutGrid,
  AlertTriangle,
} from "lucide-react";
import { cn } from "@/lib/utils";
import {
  PIPELINE_TEMPLATES,
  getTemplatesForSector,
  type PipelineTemplate,
  type TemplateComplexity,
} from "../templates/catalog";
import { instantiateTemplate } from "../templates/instantiate";
import { useSector } from "@/modules/sector";
import { agents as AGENT_REGISTRY } from "@/modules/agent/types";
import { AVAILABLE_AGENTS } from "../data/available-agents";
import { useRouter } from "next/navigation";
import { SECTORS } from "@/modules/sector/config";
import type { SectorId } from "@/modules/sector/types";

interface TemplateBrowserModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const COMPLEXITY_STYLES: Record<TemplateComplexity, string> = {
  basic: "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300",
  intermediate: "bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300",
  advanced: "bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-300",
};

function getAgentName(agentId: string): string {
  // Prefer the pipeline-builder variant catalogue (covers Auto-PlayPilot
  // sub-modes like `auto-playpilot:framework-scripts`). Fall back to the
  // base agent registry, then to the raw id.
  const variant = AVAILABLE_AGENTS.find((a) => a.id === agentId);
  if (variant) return variant.name.replace(/\n/g, " — ");
  return AGENT_REGISTRY.find((a) => a.id === agentId)?.name ?? agentId;
}

export function TemplateBrowserModal({ open, onOpenChange }: TemplateBrowserModalProps) {
  const router = useRouter();
  const { sector, sectorConfig } = useSector();
  const [selectedTemplate, setSelectedTemplate] = useState<PipelineTemplate | null>(null);
  // When a sector is active, lock the filter to that sector — templates from other
  // sectors are not shown. Cross-sector templates (empty sectorIds) are always included.
  const [sectorFilter, setSectorFilter] = useState<SectorId | "all">(sector ?? "all");
  const sectorLocked = !!sector;
  const [complexityFilter, setComplexityFilter] = useState<TemplateComplexity | "all">("all");
  const [useCaseFilter, setUseCaseFilter] = useState<string | "all">("all");
  const [projectName, setProjectName] = useState("");
  const [seedSample, setSeedSample] = useState(true);
  const [creating, setCreating] = useState(false);
  const [createSuccess, setCreateSuccess] = useState(false);

  const filteredTemplates = useMemo(() => {
    // If a sector is active, always filter by that sector regardless of chip state
    const activeSector = sectorLocked && sector ? sector : sectorFilter === "all" ? null : sectorFilter;
    const base = activeSector
      ? getTemplatesForSector(activeSector)
      : PIPELINE_TEMPLATES.filter(t => !t.useCase.toLowerCase().startsWith("guidewire"));
    let result = base;
    if (complexityFilter !== "all") {
      result = result.filter((t) => t.complexity === complexityFilter);
    }
    if (useCaseFilter !== "all") {
      result = result.filter((t) => t.useCase.toLowerCase().startsWith(useCaseFilter.toLowerCase()));
    }
    return result;
  }, [sectorFilter, sectorLocked, sector, complexityFilter, useCaseFilter]);

  const isBfsiActive = (sectorLocked && sector === "bfsi") || (!sectorLocked && sectorFilter === "bfsi");

  const handleSelect = (tpl: PipelineTemplate) => {
    setSelectedTemplate(tpl);
    setProjectName(tpl.name);
  };

  const handleBack = () => {
    setSelectedTemplate(null);
    setProjectName("");
  };

  const handleCreate = async () => {
    if (!selectedTemplate || !projectName.trim()) return;
    setCreating(true);
    try {
      const { projectId, pipelineId } = await instantiateTemplate({
        template: selectedTemplate,
        projectName: projectName.trim(),
        sectorId: sector ?? undefined,
        seedSampleRequirements: seedSample,
      });
      setCreateSuccess(true);
      // Brief success state before redirect
      setTimeout(() => {
        onOpenChange(false);
        router.push(`/projects/${projectId}/pipelines/${pipelineId}`);
      }, 700);
    } catch (err) {
      console.error("Template instantiation failed", err);
      setCreating(false);
    }
  };

  const handleClose = (next: boolean) => {
    if (creating) return;
    if (!next) {
      setSelectedTemplate(null);
      setProjectName("");
      setSeedSample(true);
      setCreateSuccess(false);
    }
    onOpenChange(next);
  };

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="max-w-4xl max-h-[85vh] overflow-hidden flex flex-col p-0">
        {creating ? (
          <div className="flex flex-col items-center justify-center py-16 px-6">
            {createSuccess ? (
              <>
                <div className="w-16 h-16 rounded-full bg-green-100 dark:bg-green-900/30 flex items-center justify-center mb-4">
                  <CheckCircle2 className="w-8 h-8 text-green-600 dark:text-green-400" />
                </div>
                <p className="font-semibold text-lg">Project Created!</p>
                <p className="text-sm text-muted-foreground mt-1">Opening pipeline…</p>
              </>
            ) : (
              <>
                <div className="w-16 h-16 rounded-full bg-primary/10 flex items-center justify-center mb-4">
                  <Loader2 className="w-8 h-8 text-primary animate-spin" />
                </div>
                <p className="font-semibold text-lg">Building project from template</p>
                <p className="text-sm text-muted-foreground mt-1">Setting up pipeline & seed data…</p>
              </>
            )}
          </div>
        ) : selectedTemplate ? (
          <PreviewView
            template={selectedTemplate}
            projectName={projectName}
            onProjectNameChange={setProjectName}
            seedSample={seedSample}
            onSeedSampleChange={setSeedSample}
            onBack={handleBack}
            onCreate={handleCreate}
          />
        ) : (
          <BrowseView
            templates={filteredTemplates}
            sectorFilter={sectorFilter}
            onSectorFilterChange={setSectorFilter}
            complexityFilter={complexityFilter}
            onComplexityFilterChange={setComplexityFilter}
            useCaseFilter={useCaseFilter}
            onUseCaseFilterChange={setUseCaseFilter}
            isBfsiActive={isBfsiActive}
            onSelect={handleSelect}
            sectorLocked={sectorLocked}
            activeSectorLabel={sectorConfig?.label ?? null}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

// ── Browse view ────────────────────────────────────────────────────────────

interface BrowseViewProps {
  templates: PipelineTemplate[];
  sectorFilter: SectorId | "all";
  onSectorFilterChange: (s: SectorId | "all") => void;
  complexityFilter: TemplateComplexity | "all";
  onComplexityFilterChange: (c: TemplateComplexity | "all") => void;
  useCaseFilter: string | "all";
  onUseCaseFilterChange: (u: string | "all") => void;
  isBfsiActive: boolean;
  onSelect: (tpl: PipelineTemplate) => void;
  sectorLocked: boolean;
  activeSectorLabel: string | null;
}

function BrowseView({
  templates,
  sectorFilter,
  onSectorFilterChange,
  complexityFilter,
  onComplexityFilterChange,
  useCaseFilter,
  onUseCaseFilterChange,
  isBfsiActive,
  onSelect,
  sectorLocked,
  activeSectorLabel,
}: BrowseViewProps) {
  return (
    <>
      <DialogHeader className="px-6 pt-6 pb-4 border-b">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center">
            <LayoutGrid className="w-5 h-5 text-primary" />
          </div>
          <div>
            <DialogTitle>QI Workflow Templates</DialogTitle>
            <DialogDescription>
              Pre-built pipelines for common QA workflows. Pick a template to get started instantly.
            </DialogDescription>
          </div>
        </div>
      </DialogHeader>

      {/* Sector filter — locked badge when a sector is active, chips otherwise */}
      <div className="flex items-center gap-2 px-6 py-3 border-b bg-muted/30 flex-wrap">
        <span className="text-xs font-medium text-muted-foreground mr-1">Sector:</span>
        {sectorLocked && activeSectorLabel ? (
          <Badge className="bg-primary/10 text-primary border border-primary/30 text-xs">
            {activeSectorLabel}
          </Badge>
        ) : (
          <>
            <FilterChip
              label="All"
              active={sectorFilter === "all"}
              onClick={() => onSectorFilterChange("all")}
            />
            {(Object.keys(SECTORS) as SectorId[]).map((id) => (
              <FilterChip
                key={id}
                label={SECTORS[id].label}
                active={sectorFilter === id}
                onClick={() => onSectorFilterChange(id)}
              />
            ))}
          </>
        )}

        <span className="w-px h-4 bg-border mx-1" aria-hidden />
        <span className="text-xs font-medium text-muted-foreground mr-1">Complexity:</span>
        <FilterChip
          label="All"
          active={complexityFilter === "all"}
          onClick={() => onComplexityFilterChange("all")}
        />
        {(['basic', 'intermediate', 'advanced'] as const).map((c) => (
          <FilterChip
            key={c}
            label={c.charAt(0).toUpperCase() + c.slice(1)}
            active={complexityFilter === c}
            onClick={() => onComplexityFilterChange(c)}
          />
        ))}

        {isBfsiActive && (
          <>
            <span className="w-px h-4 bg-border mx-1" aria-hidden />
            <span className="text-xs font-medium text-muted-foreground mr-1">Use Case:</span>
            <FilterChip
              label="All"
              active={useCaseFilter === "all"}
              onClick={() => onUseCaseFilterChange("all")}
            />
            <FilterChip
              label="Guidewire"
              active={useCaseFilter === "guidewire"}
              onClick={() => onUseCaseFilterChange(useCaseFilter === "guidewire" ? "all" : "guidewire")}
            />
          </>
        )}
      </div>

      {/* Template grid */}
      <div className="flex-1 overflow-y-auto p-6">
        {templates.length === 0 ? (
          <div className="text-center py-16 text-muted-foreground">
            <Sparkles className="w-10 h-10 mx-auto mb-3 opacity-50" />
            <p>No templates match the current filters.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {templates.map((tpl) => (
              <TemplateCard key={tpl.id} template={tpl} onSelect={() => onSelect(tpl)} />
            ))}
          </div>
        )}
      </div>
    </>
  );
}

function FilterChip({
  label,
  active,
  onClick,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "px-3 py-1 rounded-full text-xs font-medium transition-colors",
        active
          ? "bg-primary text-primary-foreground"
          : "bg-background border border-border text-muted-foreground hover:text-foreground hover:border-primary/40",
      )}
    >
      {label}
    </button>
  );
}

function TemplateCard({
  template,
  onSelect,
}: {
  template: PipelineTemplate;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      className="text-left rounded-xl border border-border bg-card p-4 hover:border-primary/40 hover:shadow-md transition-all group"
    >
      <div className="flex items-start justify-between gap-3 mb-2">
        <div className="flex-1">
          <h3 className="font-semibold text-foreground group-hover:text-primary transition-colors">
            {template.name}
          </h3>
          <p className="text-xs text-muted-foreground mt-0.5">{template.tagline}</p>
        </div>
        <Badge className={cn("text-[10px] uppercase shrink-0", COMPLEXITY_STYLES[template.complexity])}>
          {template.complexity}
        </Badge>
      </div>

      <div className="flex items-center gap-3 text-xs text-muted-foreground mt-3">
        <span className="flex items-center gap-1">
          <Clock className="w-3 h-3" /> {template.estimatedRuntime}
        </span>
        <span>•</span>
        <span>{template.agents.length} agent{template.agents.length !== 1 ? "s" : ""}</span>
        {template.sectorIds.length > 0 ? (
          <>
            <span>•</span>
            <span className="uppercase font-medium">{template.sectorIds.join(", ")}</span>
          </>
        ) : (
          <>
            <span>•</span>
            <span className="font-medium">Cross-sector</span>
          </>
        )}
      </div>

      <div className="flex flex-wrap gap-1.5 mt-3">
        {template.agents.slice(0, 4).map((a) => (
          <span
            key={a.agentId}
            className="text-[10px] px-2 py-0.5 rounded bg-muted text-muted-foreground"
          >
            {getAgentName(a.agentId)}
          </span>
        ))}
        {template.agents.length > 4 && (
          <span className="text-[10px] px-2 py-0.5 rounded bg-muted text-muted-foreground">
            +{template.agents.length - 4}
          </span>
        )}
      </div>

      <div className="flex items-center justify-end mt-3 text-xs text-primary opacity-0 group-hover:opacity-100 transition-opacity">
        Preview <ChevronRight className="w-3 h-3 ml-0.5" />
      </div>
    </button>
  );
}

// ── Preview view ──────────────────────────────────────────────────────────

interface PreviewViewProps {
  template: PipelineTemplate;
  projectName: string;
  onProjectNameChange: (v: string) => void;
  seedSample: boolean;
  onSeedSampleChange: (v: boolean) => void;
  onBack: () => void;
  onCreate: () => void;
}

function PreviewView({
  template,
  projectName,
  onProjectNameChange,
  seedSample,
  onSeedSampleChange,
  onBack,
  onCreate,
}: PreviewViewProps) {
  // Check if the required KB connector is active
  const [kbConnectorStatus, setKbConnectorStatus] = useState<"checking" | "active" | "missing">(
    template.requiredKBConnector ? "checking" : "active"
  );

  useEffect(() => {
    if (!template.requiredKBConnector) return;

    const API_BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:3001/api";
    const token = typeof window !== "undefined" ? window.localStorage.getItem("zenseai_api_token") : null;
    const headers: Record<string, string> = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    if (!headers.Authorization && process.env.NEXT_PUBLIC_API_TOKEN) {
      headers.Authorization = `Bearer ${process.env.NEXT_PUBLIC_API_TOKEN}`;
    }

    // Check global project connectors for the required connector name
    fetch(`${API_BASE_URL}/kb/proxy/connectors/global`, { headers })
      .then((r) => (r.ok ? r.json() : []))
      .then((connectors: Array<{ name: string; enabled: boolean; sync_status?: string }>) => {
        const found = connectors.find(
          (c) => c.name.toLowerCase().includes(template.requiredKBConnector!.toLowerCase()) && c.enabled
        );
        setKbConnectorStatus(found ? "active" : "missing");
      })
      .catch(() => setKbConnectorStatus("missing"));
  }, [template.requiredKBConnector]);

  return (
    <>
      <DialogHeader className="px-6 pt-6 pb-4 border-b">
        <div className="flex items-start gap-3">
          <button
            type="button"
            onClick={onBack}
            className="mt-1 p-1.5 rounded-md hover:bg-muted transition-colors"
            aria-label="Back to templates"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <DialogTitle>{template.name}</DialogTitle>
              <Badge className={cn("text-[10px] uppercase", COMPLEXITY_STYLES[template.complexity])}>
                {template.complexity}
              </Badge>
            </div>
            <DialogDescription className="mt-1">{template.description}</DialogDescription>
          </div>
        </div>
      </DialogHeader>

      <div className="flex-1 overflow-y-auto px-6 py-4 space-y-5">
        {/* KB connector warning */}
        {template.requiredKBConnector && kbConnectorStatus === "missing" && (
          <div className="flex items-start gap-3 p-3 rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30">
            <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-medium text-amber-800 dark:text-amber-200">
                {template.requiredKBConnector} Knowledge Base connector is not active
              </p>
              <p className="text-xs text-amber-600 dark:text-amber-400 mt-1">
                This template works best with the {template.requiredKBConnector} connector configured in the Knowledge Base.
                You can still create the project, but AI agents won&apos;t have access to {template.requiredKBConnector} domain knowledge.
                Go to Knowledge Base → Connectors to set it up.
              </p>
            </div>
          </div>
        )}
        {template.requiredKBConnector && kbConnectorStatus === "active" && (
          <div className="flex items-start gap-3 p-3 rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30">
            <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-medium text-emerald-800 dark:text-emerald-200">
                {template.requiredKBConnector} Knowledge Base connected
              </p>
              <p className="text-xs text-emerald-600 dark:text-emerald-400 mt-1">
                AI agents will use {template.requiredKBConnector} domain knowledge to enrich generated outputs.
              </p>
            </div>
          </div>
        )}

        {/* Pipeline diagram */}
        <section>
          <h4 className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">
            Pipeline
          </h4>
          <div className="flex items-center gap-2 flex-wrap p-3 rounded-lg border border-border bg-muted/30">
            {template.agents.map((a, idx) => (
              <div key={`${a.agentId}-${idx}`} className="flex items-center gap-2">
                <div className="px-3 py-1.5 rounded-md bg-card border border-border text-xs font-medium">
                  {getAgentName(a.agentId)}
                </div>
                {idx < template.agents.length - 1 && (
                  <ChevronRight className="w-4 h-4 text-muted-foreground" />
                )}
              </div>
            ))}
          </div>
        </section>

        {/* What you'll get */}
        <section>
          <h4 className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">
            What you&apos;ll get
          </h4>
          <ul className="space-y-1.5">
            {template.outcomes.map((o, idx) => (
              <li key={idx} className="flex items-start gap-2 text-sm">
                <CheckCircle2 className="w-4 h-4 text-emerald-500 mt-0.5 shrink-0" />
                <span>{o}</span>
              </li>
            ))}
          </ul>
        </section>

        {/* Sample requirements preview */}
        {template.sampleRequirements && (
          <section>
            <h4 className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2 flex items-center gap-1.5">
              <FileText className="w-3.5 h-3.5" />
              Sample Requirements (preview)
            </h4>
            <pre className="text-xs p-3 rounded-lg border border-border bg-muted/30 max-h-40 overflow-y-auto whitespace-pre-wrap font-mono text-muted-foreground">
              {template.sampleRequirements.slice(0, 600)}
              {template.sampleRequirements.length > 600 ? "…" : ""}
            </pre>
            <label className="flex items-center gap-2 mt-2 text-xs text-muted-foreground cursor-pointer">
              <input
                type="checkbox"
                checked={seedSample}
                onChange={(e) => onSeedSampleChange(e.target.checked)}
                className="rounded"
              />
              Pre-fill DeepSpeci with this sample
            </label>
          </section>
        )}

        {/* Project name */}
        <section>
          <label htmlFor="tpl-project-name" className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2 block">
            Project Name <span className="text-destructive">*</span>
          </label>
          <input
            id="tpl-project-name"
            type="text"
            value={projectName}
            onChange={(e) => onProjectNameChange(e.target.value)}
            className="w-full px-4 py-2.5 rounded-lg border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-primary/50"
            autoFocus
          />
        </section>
      </div>

      <div className="flex justify-end gap-2 px-6 py-4 border-t">
        <Button variant="outline" onClick={onBack}>
          Cancel
        </Button>
        <Button onClick={onCreate} disabled={!projectName.trim()}>
          <Sparkles className="w-4 h-4 mr-2" />
          Create Project
        </Button>
      </div>
    </>
  );
}
