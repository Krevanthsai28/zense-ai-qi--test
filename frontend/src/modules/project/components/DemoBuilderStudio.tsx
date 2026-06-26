"use client";

/**
 * DemoBuilderStudio — guided wizard that creates a fully pre-configured
 * Demo Pack project in one step.
 */

import { useMemo, useState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  ChevronRight,
  ChevronDown,
  Clock,
  Database,
  FolderPlus,
  Globe,
  LayoutGrid,
  Loader2,
  Package,
  Pencil,
  Settings2,
  Sparkles,
  Zap,
  Layers,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { useSector } from "@/modules/sector";
import { SECTORS } from "@/modules/sector/config";
import {
  PIPELINE_TEMPLATES,
  getTemplatesForSector,
  type PipelineTemplate,
  type TemplateComplexity,
} from "../templates/catalog";
import { instantiateTemplate } from "../templates/instantiate";
import { updateProjectAsync, updatePipelineAsync } from "../services/project.service";
import { createKBProject, enrichKBWithWebContext, generateKBSampleStories } from "@/lib/kbClient";
import { crawlUrls } from "@/app/(dashboard)/knowledge/api";
import { listJiraProjects, pushStoriesToJira } from "@/modules/agent/deepspeci/services/deepspeci.service";
import type { JiraProjectDTO } from "@/modules/agent/deepspeci/types";
import { resolveAgentRoute } from "../utils/agent-routes";
import { LLMProviderModelPicker, getDefaultLLMPickerValue } from "@/components/ui/llm-provider-model-picker";
import { LLMStatusDot } from "@/components/ui/llm-status-dot";
import type { SectorId } from "@/modules/sector/types";
import type { LLMPickerValue } from "@/components/ui/llm-provider-model-picker";

const COMPLEXITY_BADGE: Record<TemplateComplexity, string> = {
  basic:        "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300",
  intermediate: "bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300",
  advanced:     "bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-300",
};

function makeKBSlug(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 50);
}

function buildSeedText(
  projectName: string,
  appUrl: string,
  appDescription: string,
  template: PipelineTemplate,
): string {
  const url = appUrl.trim();

  const agentIds = template.agents.map((a) => a.agentId);
  const isUIAutomation   = agentIds.includes("auto-playpilot");
  const isAccessibility  = agentIds.includes("accessibility-intelligence");
  const isPlaywrightMode = url && (isUIAutomation || isAccessibility);

  if (isPlaywrightMode) {
    const scope = appDescription.trim() || template.useCase;
    const focusLabel = isAccessibility && !isUIAutomation
      ? "accessibility and WCAG compliance"
      : isAccessibility
      ? "UI automation and accessibility"
      : "UI automation";
    const lines = [
      `You are a senior QA automation engineer writing user stories for ${focusLabel} testing of: ${url}`,
      `Application: ${projectName}`,
      `Scope: ${scope}`,
      ``,
      `Generate 5 user stories that a QA engineer can directly implement as Playwright or Selenium test scripts.`,
      ``,
      `Every user story MUST:`,
      `- Describe a concrete UI interaction or end-to-end journey on the live application`,
      `- Reference real, visible UI elements: specific page sections, navigation links, buttons, form fields, modals, and CTAs`,
      `- State the exact page URL or navigation path where the interaction happens`,
      `- Use strict BDD Given/When/Then acceptance criteria where:`,
      `    Given  → identifies the specific page URL and the user's starting state`,
      `    When   → describes a precise UI action (click, fill, select, submit, hover)`,
      `    Then   → asserts a verifiable UI outcome (element visible, URL changes, text appears, redirect happens)`,
      `- Each story should cover a different user journey type: navigation flows, form submission,`,
      `  search or filtering, authentication, and a key CTA or conversion step`,
      ...(isAccessibility ? [
        `- Include accessibility-specific criteria: keyboard navigation, ARIA labels, colour contrast, focus management`,
      ] : []),
      ``,
      `Do NOT generate abstract business-capability or feature-description stories.`,
      `Write stories as if you are about to record them in Playwright — every step must map to a real browser action.`,
    ];
    if (template.sampleRequirements) {
      lines.push(``, `---`, ``, `Sample Requirements:`, template.sampleRequirements);
    }
    return lines.join("\n");
  }

  // Standard prompt for non-automation templates (security, performance, data, etc.)
  const lines: string[] = [`Application: ${projectName}`];
  if (url) lines.push(`Application URL: ${url}`);
  if (appDescription.trim()) lines.push(`Description: ${appDescription.trim()}`);
  lines.push(`Domain / Use Case: ${template.useCase}`);
  lines.push(`Requirements: Generate exactly 5 detailed user stories.`);
  if (template.sampleRequirements) lines.push(`\n---\n\nSample Requirements:\n${template.sampleRequirements}`);
  return lines.join("\n");
}

// ─── Template Selector Modal ──────────────────────────────────────────────────

function FilterChip({ label, active, onClick }: { label: string; active: boolean; onClick: () => void }) {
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

function TemplatePickerCard({
  template,
  selected,
  onSelect,
}: {
  template: PipelineTemplate;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      className={cn(
        "text-left rounded-xl border p-4 transition-all group",
        selected
          ? "border-primary bg-primary/5 ring-1 ring-primary/30"
          : "border-border bg-card hover:border-primary/40 hover:shadow-md",
      )}
    >
      <div className="flex items-start justify-between gap-3 mb-2">
        <div className="flex-1">
          <h3 className={cn("font-semibold transition-colors", selected ? "text-primary" : "text-foreground group-hover:text-primary")}>
            {template.name}
          </h3>
          <p className="text-xs text-muted-foreground mt-0.5">{template.tagline}</p>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {selected && <CheckCircle2 className="w-4 h-4 text-primary" />}
          <Badge className={cn("text-[10px] uppercase", COMPLEXITY_BADGE[template.complexity])}>
            {template.complexity}
          </Badge>
        </div>
      </div>
      <div className="flex items-center gap-3 text-xs text-muted-foreground mt-3">
        <span className="flex items-center gap-1"><Clock className="w-3 h-3" /> {template.estimatedRuntime}</span>
        <span>•</span>
        <span>{template.agents.length} agent{template.agents.length !== 1 ? "s" : ""}</span>
        {template.sectorIds.length > 0 ? (
          <><span>•</span><span className="uppercase font-medium">{template.sectorIds.join(", ")}</span></>
        ) : (
          <><span>•</span><span className="font-medium">Cross-sector</span></>
        )}
      </div>
      <div className="flex flex-wrap gap-1.5 mt-3">
        {template.agents.slice(0, 4).map((a) => (
          <span key={a.agentId} className="text-[10px] px-2 py-0.5 rounded bg-muted text-muted-foreground">{a.agentId}</span>
        ))}
        {template.agents.length > 4 && (
          <span className="text-[10px] px-2 py-0.5 rounded bg-muted text-muted-foreground">+{template.agents.length - 4}</span>
        )}
      </div>
      {!selected && (
        <div className="flex items-center justify-end mt-3 text-xs text-primary opacity-0 group-hover:opacity-100 transition-opacity">
          Select <ChevronRight className="w-3 h-3 ml-0.5" />
        </div>
      )}
    </button>
  );
}

function TemplateSelectorModal({
  open,
  onOpenChange,
  onSelect,
  selected,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onSelect: (tpl: PipelineTemplate) => void;
  selected: PipelineTemplate | null;
}) {
  const { sector, sectorConfig } = useSector();
  const sectorLocked = !!sector;
  const [sectorFilter, setSectorFilter] = useState<SectorId | "all">(sector ? (sector as SectorId) : "all");
  const [complexityFilter, setComplexityFilter] = useState<TemplateComplexity | "all">("all");

  const filtered = useMemo(() => {
    const activeSector = sectorLocked && sector ? sector : sectorFilter === "all" ? null : sectorFilter;
    const base = activeSector
      ? getTemplatesForSector(activeSector as SectorId)
      : PIPELINE_TEMPLATES.filter((t) => !t.useCase.toLowerCase().startsWith("guidewire"));
    return complexityFilter === "all" ? base : base.filter((t) => t.complexity === complexityFilter);
  }, [sectorFilter, sectorLocked, sector, complexityFilter]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl max-h-[85vh] overflow-hidden flex flex-col p-0">
        <DialogHeader className="px-6 pt-6 pb-4 border-b">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center">
              <LayoutGrid className="w-5 h-5 text-primary" />
            </div>
            <div>
              <DialogTitle>QI Workflow Templates</DialogTitle>
              <DialogDescription>Choose a pre-built pipeline blueprint for your Demo Pack.</DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="flex items-center gap-2 px-6 py-3 border-b bg-muted/30 flex-wrap">
          <span className="text-xs font-medium text-muted-foreground mr-1">Sector:</span>
          {sectorLocked && sectorConfig ? (
            <Badge className="bg-primary/10 text-primary border border-primary/30 text-xs">{sectorConfig.label}</Badge>
          ) : (
            <>
              <FilterChip label="All" active={sectorFilter === "all"} onClick={() => setSectorFilter("all")} />
              {(Object.keys(SECTORS) as SectorId[]).map((id) => (
                <FilterChip key={id} label={SECTORS[id].label} active={sectorFilter === id} onClick={() => setSectorFilter(id)} />
              ))}
            </>
          )}
          <span className="w-px h-4 bg-border mx-1" aria-hidden />
          <span className="text-xs font-medium text-muted-foreground mr-1">Complexity:</span>
          <FilterChip label="All" active={complexityFilter === "all"} onClick={() => setComplexityFilter("all")} />
          {(["basic", "intermediate", "advanced"] as const).map((c) => (
            <FilterChip key={c} label={c.charAt(0).toUpperCase() + c.slice(1)} active={complexityFilter === c} onClick={() => setComplexityFilter(c)} />
          ))}
        </div>

        <div className="flex-1 overflow-y-auto p-6">
          {filtered.length === 0 ? (
            <div className="text-center py-16 text-muted-foreground">
              <Sparkles className="w-10 h-10 mx-auto mb-3 opacity-50" />
              <p>No templates match the current filters.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {filtered.map((tpl) => (
                <TemplatePickerCard
                  key={tpl.id}
                  template={tpl}
                  selected={selected?.id === tpl.id}
                  onSelect={() => { onSelect(tpl); onOpenChange(false); }}
                />
              ))}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ─── Section header helper ────────────────────────────────────────────────────

function SectionHeader({
  index, title, required, badge, subtle,
}: {
  index: number; title: string; required?: boolean; badge?: string; subtle?: boolean;
}) {
  return (
    <h2 className="text-base font-semibold flex items-center gap-2">
      <span className={cn(
        "w-6 h-6 rounded-full text-xs flex items-center justify-center font-bold",
        subtle ? "bg-muted text-muted-foreground" : "bg-primary text-primary-foreground",
      )}>
        {index}
      </span>
      {title}
      {required && <span className="text-destructive text-xs font-normal">(required)</span>}
      {badge && <Badge variant="secondary" className="text-xs font-normal">{badge}</Badge>}
    </h2>
  );
}

// ─── Main component ───────────────────────────────────────────────────────────

export function DemoBuilderStudio() {
  const router = useRouter();
  const { sector, sectorConfig } = useSector();

  const [projectName, setProjectName]             = useState("");
  const [appUrl, setAppUrl]                       = useState("");
  const [appDescription, setAppDescription]       = useState("");
  const [selectedTemplate, setSelectedTemplate]   = useState<PipelineTemplate | null>(null);
  const [showTemplatePicker, setShowTemplatePicker] = useState(false);

  const [jiraProjects, setJiraProjects]       = useState<JiraProjectDTO[]>([]);
  const [selectedJiraKey, setSelectedJiraKey]  = useState("");
  const [jiraLoading, setJiraLoading]          = useState(true);
  const [jiraConfigured, setJiraConfigured]    = useState<boolean | null>(null); // null=loading

  // Story type selection for sample generation
  const [selectedStoryTypes, setSelectedStoryTypes] = useState<string[]>([
    "ui", "api", "security", "accessibility", "performance", "visual-testing"
  ]);

  const [llmConfig, setLLMConfig]              = useState<LLMPickerValue>({ providerId: "", model: "", temperature: 0.7 });
  const [showLLMSettings, setShowLLMSettings]  = useState(false);
  const llmSettingsRef = useRef<HTMLDivElement>(null);

  const [isCreating, setIsCreating]     = useState(false);
  const [creatingStepIndex, setCreatingStepIndex] = useState(-1);
  const [displayedPercent, setDisplayedPercent] = useState(0);

  // Initialize LLM config from defaults on mount
  useEffect(() => {
    const defaults = getDefaultLLMPickerValue();
    if (defaults) {
      setLLMConfig(defaults);
    }
  }, []);

  // Smooth percent animation toward target
  // Epic created during the Jira seed step and reused by DeepSpeci auto-save.
  const hasJiraStep = true;
  const STEP_PERCENTS = [8, 28, 52, 75, 92];
  const targetPercent = creatingStepIndex >= 0 ? (STEP_PERCENTS[creatingStepIndex] ?? 0) : 0;
  useEffect(() => {
    if (!isCreating) { setDisplayedPercent(0); return; }
    const diff = targetPercent - displayedPercent;
    if (Math.abs(diff) <= 1) return;
    const timer = setTimeout(() => {
      setDisplayedPercent(prev => prev + (diff > 0 ? Math.min(2, diff) : Math.max(-2, diff)));
    }, 30);
    return () => clearTimeout(timer);
  }, [targetPercent, displayedPercent, isCreating]); // eslint-disable-line react-hooks/exhaustive-deps

  const selectedJiraProject = jiraProjects.find((p) => p.key === selectedJiraKey);
  const nameError = projectName.trim().length > 0 && projectName.trim().length < 3
    ? "Name must be at least 3 characters" : null;
  const urlError = appUrl.trim().length > 0 && !/^https?:\/\/.+/.test(appUrl.trim())
    ? "Enter a valid URL starting with http:// or https://" : null;
  const canCreate = !nameError && !urlError && projectName.trim().length >= 3 && appUrl.trim().length > 0 && !!selectedTemplate && !!sector && !!selectedJiraKey;

  useEffect(() => {
    setJiraLoading(true);
    listJiraProjects()
      .then((projects) => {
        setJiraProjects(projects);
        setJiraConfigured(projects.length > 0);
      })
      .catch(() => setJiraConfigured(false))
      .finally(() => setJiraLoading(false));
  }, []);

  // Close LLM settings popover when clicking outside
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (llmSettingsRef.current && !llmSettingsRef.current.contains(e.target as Node)) {
        setShowLLMSettings(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const handleCreate = async () => {
    if (!canCreate || !sector || !selectedTemplate) return;
    setIsCreating(true);
    setCreatingStepIndex(0);
    try {
      const kbSlug = makeKBSlug(projectName.trim());
      let kbExternalId: string | null = null;
      let kbAgentId: string | null = null;
      try {
        const kb = await createKBProject({ external_id: kbSlug, name: projectName.trim(), domain: sector });
        kbExternalId = kb.external_id ?? kbSlug;
        kbAgentId = kb.external_id ?? kb.id;
      } catch (e) { console.warn("[DemoBuilder] KB skipped:", e); }

      setCreatingStepIndex(1);
      // Crawl the app URL and enrich the KB with web/Wikipedia context in parallel.
      // Both are non-fatal — a failure here doesn't abort the demo pack creation.
      await Promise.allSettled([
        kbExternalId && appUrl.trim()
          ? crawlUrls(kbExternalId, [appUrl.trim()], { maxDepth: 1, maxPages: 15 })
              .catch((e: unknown) => console.warn("[DemoBuilder] KB crawl failed (non-fatal):", e))
          : Promise.resolve(),
        kbExternalId
          ? enrichKBWithWebContext({
              kbProjectId: kbExternalId,
              projectName: projectName.trim(),
              appDescription: appDescription.trim() || undefined,
              sectorLabel: sectorConfig?.label ?? sector,
            }).catch((e: unknown) => console.warn("[DemoBuilder] Web enrichment failed (non-fatal):", e))
          : Promise.resolve(),
      ]);

      setCreatingStepIndex(2);
      const deepspeciExtra: Record<string, unknown> = {
        demoPackSeedText: buildSeedText(projectName.trim(), appUrl, appDescription, selectedTemplate),
        ...(appUrl.trim() ? { demoPackSourceUrl: appUrl.trim() } : {}),
        // LLM configuration for all agents
        llm_model: llmConfig?.model,
        llm_temperature: llmConfig?.temperature,
        providerId: llmConfig?.providerId,
      };
      if (kbAgentId) { deepspeciExtra.kb_project_ids = [kbAgentId]; deepspeciExtra.kb_enabled = true; }
      if (selectedJiraKey) {
        deepspeciExtra.jiraTargetProjectKey = selectedJiraKey;
        deepspeciExtra.jiraTargetProjectName = selectedJiraProject?.name ?? selectedJiraKey;
      }
      const kbExtra: Record<string, unknown> = kbAgentId ? { kb_project_ids: [kbAgentId], kb_enabled: true } : {};
      const perAgentConfig: Record<string, Record<string, unknown>> = {
        deepspeci: deepspeciExtra,
        ...(kbAgentId ? { casegeni: kbExtra, "secure-xi": kbExtra, "perf-xi": kbExtra } : {}),
      };

      // ── Step: Seed Jira — create the Epic + 5 draft stories, capture epicKey for DeepSpeci to reuse ──
      setCreatingStepIndex(3);
      let existingJiraEpicKey: string | undefined;
      const _tplAgentIds = selectedTemplate.agents.map((a) => a.agentId);
      const _isUIAuto   = _tplAgentIds.includes("auto-playpilot");
      const _isA11y     = _tplAgentIds.includes("accessibility-intelligence");
      const _testFocus: "ui-automation" | "accessibility" | "standard" =
        _isA11y && !_isUIAuto ? "accessibility" : _isUIAuto ? "ui-automation" : "standard";
      const sampleRows = await generateKBSampleStories({
        kbProjectId: kbAgentId ?? kbExternalId ?? kbSlug,
        projectName: projectName.trim(),
        sectorLabel: sectorConfig?.label ?? sector,
        jiraProjectKey: selectedJiraKey,
        storyTypes: selectedStoryTypes.length > 0 ? selectedStoryTypes : undefined,
        appUrl: appUrl.trim() || undefined,
        testFocus: _testFocus,
      });
      const epicName = `${projectName.trim()} — Feature Backlog`;
      try {
        const pushResult = await pushStoriesToJira(sampleRows, false, epicName);
        existingJiraEpicKey = pushResult.epicKey ?? undefined;
      } catch (jiraErr) {
        console.warn("[DemoBuilder] Jira seed push failed (continuing):", jiraErr);
      }

      // ── Step: Launch template ──
      setCreatingStepIndex(4);
      const { projectId, pipelineId } = await instantiateTemplate({
        template: selectedTemplate,
        projectName: projectName.trim(),
        projectDescription: appDescription.trim() || undefined,
        sectorId: sector,
        perAgentConfig,
      });

      // Promote project + pipeline from draft → active immediately.
      // Fire-and-forget — don't block navigation on these.
      void updateProjectAsync(projectId, { status: "active" }).catch(() => {});
      void updatePipelineAsync(pipelineId, { status: "active" }).catch(() => {});

      sessionStorage.setItem("pipelineContext", JSON.stringify({
        projectId,
        projectName: projectName.trim(),
        pipelineId,
        pipelineName: selectedTemplate.name,
        viewResults: false,
        humanInLoop: true,
        pipelineAgentIds: selectedTemplate.agents.map((a) => a.agentId),
        ...(existingJiraEpicKey ? { existingJiraEpicKey } : {}),
      }));

      toast.success("Demo Pack created!", { description: `"${projectName.trim()}" is ready. Opening DeepSpeci…` });
      router.push(resolveAgentRoute("deepspeci"));
    } catch (err) {
      toast.error("Failed to create Demo Pack", { description: err instanceof Error ? err.message : String(err) });
      setIsCreating(false);
      setCreatingStepIndex(-1);
    }
  };

  const CREATION_STEPS = [
    { id: "kb",     label: "KB Setup",   fullLabel: "Knowledge Base",       description: `Creating vector store — ${sectorConfig?.label ?? "sector"} domain`,                                 Icon: Database,  gradient: "from-violet-500 to-purple-600" },
    { id: "crawl",  label: "Crawl",     fullLabel: "Crawling App URL",     description: "Fetching pages and indexing content for RAG context",                                              Icon: Globe,     gradient: "from-blue-500 to-violet-500"  },
    { id: "config", label: "Configure", fullLabel: "Pipeline Config",      description: "Wiring KB context, seed text and Jira settings",                                                   Icon: Layers,    gradient: "from-violet-600 to-blue-500"  },
    ...(hasJiraStep ? [{ id: "jira", label: "Seed Jira", fullLabel: "Seeding Jira Stories", description: `Creating sample Epic & draft stories in ${selectedJiraKey} for demo`, Icon: BookOpen, gradient: "from-emerald-500 to-teal-500" }] : []),
    { id: "launch", label: "Launch",    fullLabel: "Project & Pipeline",   description: `Instantiating "${selectedTemplate?.name ?? "workflow"}" template`,                       Icon: FolderPlus, gradient: "from-purple-500 to-violet-600" },
  ];

  if (isCreating) {
    const currentStep = CREATION_STEPS[creatingStepIndex] ?? CREATION_STEPS[0];
    const smoothPercent = Math.round(displayedPercent);
    return (
      <div className="flex flex-col items-center justify-center py-10 px-4 space-y-10 relative min-h-[500px]">
        <div className="relative z-10 flex flex-col items-center space-y-8">

          {/* Circular SVG progress ring + big centre icon */}
          <div className="relative">
            <div className="absolute inset-0 w-36 h-36 rounded-full border-4 border-transparent border-t-violet-500/40 animate-spin" style={{ animationDuration: "3s" }} />
            <svg className="w-36 h-36 -rotate-90" viewBox="0 0 100 100">
              <circle cx="50" cy="50" r="45" fill="none" stroke="currentColor" strokeWidth="2" className="text-muted/30" />
              <circle
                cx="50" cy="50" r="45" fill="none"
                stroke="url(#demoPackGradient)"
                strokeWidth="3"
                strokeLinecap="round"
                strokeDasharray={`${smoothPercent * 2.83} 283`}
              />
              <circle
                cx={50 + 45 * Math.cos((smoothPercent / 100) * 2 * Math.PI)}
                cy={50 + 45 * Math.sin((smoothPercent / 100) * 2 * Math.PI)}
                r="4" fill="url(#demoPackGradient)" className="animate-pulse"
              />
              <defs>
                <linearGradient id="demoPackGradient" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#8b5cf6" />
                  <stop offset="100%" stopColor="#6366f1" />
                </linearGradient>
              </defs>
            </svg>
            <div className="absolute inset-0 flex items-center justify-center">
              <div className={cn("w-20 h-20 rounded-2xl flex items-center justify-center shadow-xl transition-all duration-500 bg-gradient-to-br", currentStep.gradient)}>
                <currentStep.Icon className="w-9 h-9 text-white animate-pulse" />
              </div>
            </div>
          </div>

          {/* Percentage */}
          <div className="text-center">
            <div className="text-5xl font-bold bg-gradient-to-r from-violet-500 to-indigo-500 bg-clip-text text-transparent tabular-nums">
              {smoothPercent}%
            </div>
            <div className="text-sm text-muted-foreground mt-1">completed</div>
          </div>

          {/* Stage label */}
          <div className="text-center space-y-2 max-w-md">
            <h3 className="text-2xl font-semibold tracking-tight">{currentStep.fullLabel}</h3>
            <p className="text-base text-muted-foreground leading-relaxed">{currentStep.description}</p>
          </div>
        </div>

        {/* Horizontal step pipeline */}
        <div className="w-full max-w-xl relative z-10">
          <div className="flex items-start justify-between gap-1 sm:gap-2">
            {CREATION_STEPS.map((s, i) => {
              const isComplete = i < creatingStepIndex;
              const isCurrent  = i === creatingStepIndex;
              const isPending  = i > creatingStepIndex;
              return (
                <div key={s.id} className="flex-1 flex flex-col items-center relative z-10">
                  <div className="relative">
                    <div className={cn(
                      "w-12 h-12 sm:w-14 sm:h-14 rounded-xl flex items-center justify-center transition-all duration-500 border-2",
                      isComplete && "bg-card border-violet-500 text-violet-500",
                      isCurrent  && `bg-gradient-to-br border-transparent text-white shadow-lg scale-110 ${s.gradient}`,
                      isPending  && "bg-card border-muted-foreground/20 text-muted-foreground/40",
                    )}>
                      {isComplete
                        ? <CheckCircle2 className="w-6 h-6" />
                        : <s.Icon className={cn("w-5 h-5 sm:w-6 sm:h-6", isCurrent && "animate-pulse")} />}
                    </div>
                    {isCurrent && (
                      <div className="absolute -bottom-1 left-1/2 -translate-x-1/2">
                        <div className="w-2 h-2 rounded-full bg-violet-500 animate-bounce" />
                      </div>
                    )}
                  </div>
                  <span className={cn(
                    "mt-3 text-xs font-medium text-center transition-all duration-300",
                    isComplete && "text-violet-500",
                    isCurrent  && "text-foreground font-semibold",
                    isPending  && "text-muted-foreground/40",
                  )}>{s.label}</span>
                  {isCurrent && (
                    <div className="w-full mt-2 h-1 bg-muted/50 rounded-full overflow-hidden">
                      <div className={cn("h-full rounded-full bg-gradient-to-r animate-pulse", s.gradient)} style={{ width: "60%" }} />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          {/* Connection lines */}
          <div className="absolute top-6 sm:top-7 left-[10%] right-[10%] h-0.5 bg-muted/30 -z-10" />
          <div
            className="absolute top-6 sm:top-7 left-[10%] h-0.5 bg-gradient-to-r from-violet-500 to-indigo-500 -z-10 transition-all duration-700"
            style={{ width: `${Math.min(80, (creatingStepIndex / (CREATION_STEPS.length - 1)) * 80)}%` }}
          />
        </div>

        {/* Footer */}
        <div className="text-center relative z-10">
          <p className="text-sm text-muted-foreground flex items-center justify-center gap-2">
            <Zap className="w-4 h-4 text-amber-500" />
            Building &ldquo;{projectName}&rdquo; &mdash; this usually takes 15&ndash;30 seconds
          </p>
        </div>
      </div>
    );
  }
  return (
    <>
      <div className="max-w-3xl mx-auto space-y-8 pb-12">
        {/* Header with Back button and AI Settings */}
        <div className="flex items-center justify-between">
          <Button variant="ghost" size="sm" onClick={() => router.push("/projects")} className="gap-1.5 text-muted-foreground hover:text-foreground">
            <ArrowLeft className="w-4 h-4" /> Back
          </Button>
          
          {/* AI Configuration Button (Top Right) */}
          <div className="relative" ref={llmSettingsRef}>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setShowLLMSettings(!showLLMSettings)}
              className="gap-1.5"
            >
              <LLMStatusDot providerId={llmConfig?.providerId} model={llmConfig?.model} />
              <span className="hidden sm:inline text-xs">{llmConfig?.model || "Select LLM"}</span>
              <ChevronDown className="w-3 h-3" />
            </Button>

            {/* LLM Settings Popover */}
            {showLLMSettings && (
              <div className="absolute right-0 top-full mt-2 w-72 rounded-xl border border-border bg-card shadow-lg z-50 p-4 space-y-4">
                <div className="flex items-center gap-2 pb-2 border-b border-border">
                  <Settings2 className="w-4 h-4 text-muted-foreground" />
                  <span className="text-sm font-medium">AI Settings</span>
                </div>

                <LLMProviderModelPicker
                  value={llmConfig || { providerId: "", model: "", temperature: 0.7 }}
                  onChange={setLLMConfig}
                />

                <p className="text-[10px] text-muted-foreground pt-2 border-t border-border">
                  Configures the LLM used for all agents in this demo (DeepSpeci, CaseGeni, etc.)
                </p>
              </div>
            )}
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center">
              <Package className="w-5 h-5 text-primary" />
            </div>
            <div>
              <h1 className="text-2xl font-bold">Create Demo Pack</h1>
              <p className="text-sm text-muted-foreground">
                Scaffold a full QA pipeline with Knowledge Base and pre-configured settings in one step.
              </p>
            </div>
          </div>
          {sectorConfig && (
            <Badge variant="secondary" className="text-xs ml-13">
              {sectorConfig.label} — {sectorConfig.fullName}
            </Badge>
          )}
        </div>

        {/* 1. Project Details */}
        <section className="space-y-4">
          <SectionHeader index={1} title="Project Details" />
          <div className="space-y-4 pl-8">
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Project name <span className="text-destructive">*</span></label>
              <input
                type="text"
                placeholder="e.g. Digital Lending Portal, Claims Platform"
                value={projectName}
                onChange={(e) => setProjectName(e.target.value)}
                className={cn("w-full px-4 py-2.5 rounded-lg border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-primary/50", nameError ? "border-destructive" : "border-border")}
              />
              {nameError && <p className="text-xs text-destructive">{nameError}</p>}
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium">
                Application URL <span className="text-destructive">*</span>
              </label>
              <input
                type="url"
                placeholder="https://your-app.example.com"
                value={appUrl}
                onChange={(e) => setAppUrl(e.target.value)}
                className={cn(
                  "w-full px-4 py-2.5 rounded-lg border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-primary/50",
                  urlError ? "border-destructive" : "border-border",
                )}
              />
              {urlError && <p className="text-xs text-destructive">{urlError}</p>}
              <p className="text-xs text-muted-foreground">
                Used to crawl the application and populate the Knowledge Base with relevant context.
              </p>
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium">
                Describe your application <span className="text-muted-foreground font-normal">(optional)</span>
              </label>
              <textarea
                rows={3}
                placeholder="Brief description of the application under test — actors, key workflows, tech stack, compliance requirements…"
                value={appDescription}
                onChange={(e) => setAppDescription(e.target.value)}
                className="w-full px-4 py-2.5 rounded-lg border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-primary/50 resize-none"
              />
              <p className="text-xs text-muted-foreground">
                This is used to pre-fill the DeepSpeci requirements input. You can edit it before running.
              </p>
            </div>
          </div>
        </section>

        {/* 2. Workflow Template */}
        <section className="space-y-4">
          <SectionHeader index={2} title="Workflow Template" required />
          <div className="pl-8">
            {selectedTemplate ? (
              <div className="rounded-xl border border-primary/40 bg-primary/5 p-4 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex-1 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <CheckCircle2 className="w-4 h-4 text-primary shrink-0" />
                      <span className="font-semibold text-sm">{selectedTemplate.name}</span>
                      <Badge className={cn("text-[10px] uppercase", COMPLEXITY_BADGE[selectedTemplate.complexity])}>
                        {selectedTemplate.complexity}
                      </Badge>
                    </div>
                    <p className="text-xs text-muted-foreground pl-6">{selectedTemplate.tagline}</p>
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setShowTemplatePicker(true)}
                    className="gap-1.5 text-xs shrink-0 text-muted-foreground hover:text-foreground"
                  >
                    <Pencil className="w-3 h-3" /> Change
                  </Button>
                </div>
                <div className="flex items-center gap-3 text-xs text-muted-foreground pl-6">
                  <span className="flex items-center gap-1"><Clock className="w-3 h-3" />{selectedTemplate.estimatedRuntime}</span>
                  <span>•</span>
                  <span>{selectedTemplate.agents.length} agents</span>
                </div>
                <div className="flex flex-wrap gap-1.5 pl-6">
                  {selectedTemplate.agents.slice(0, 5).map((a) => (
                    <span key={a.agentId} className="text-[10px] px-2 py-0.5 rounded bg-background border border-border text-muted-foreground">{a.agentId}</span>
                  ))}
                  {selectedTemplate.agents.length > 5 && (
                    <span className="text-[10px] px-2 py-0.5 rounded bg-muted text-muted-foreground">+{selectedTemplate.agents.length - 5}</span>
                  )}
                </div>
                <div className="pl-6 pt-1 flex flex-wrap gap-1.5">
                  {selectedTemplate.outcomes.map((o, i) => (
                    <span key={i} className="flex items-center gap-1 text-[10px] bg-background border border-border rounded px-1.5 py-0.5">
                      <CheckCircle2 className="w-2.5 h-2.5 text-primary" />{o}
                    </span>
                  ))}
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setShowTemplatePicker(true)}
                className="w-full rounded-xl border-2 border-dashed border-border hover:border-primary/50 hover:bg-primary/5 transition-all p-8 text-center group"
              >
                <LayoutGrid className="w-8 h-8 mx-auto text-muted-foreground/50 group-hover:text-primary/60 mb-3 transition-colors" />
                <p className="text-sm font-medium text-muted-foreground group-hover:text-foreground transition-colors">
                  Browse &amp; Select a Workflow Template
                </p>
                <p className="text-xs text-muted-foreground/70 mt-1">Click to open the template catalogue</p>
              </button>
            )}
          </div>
        </section>

        {/* 3. Knowledge Base */}
        <section className="space-y-4">
          <SectionHeader index={3} title="Knowledge Base" badge="Auto-configured" subtle />
          <div className="pl-8">
            <div className="flex items-start gap-3 p-3 rounded-lg border border-border bg-muted/30">
              <Database className="w-4 h-4 text-primary mt-0.5 shrink-0" />
              <div className="text-xs text-muted-foreground space-y-0.5">
                <p className="font-medium text-foreground text-sm">A Knowledge Base will be created automatically</p>
                <p>
                  Named after your project, scoped to the{" "}
                  <span className="font-medium text-foreground">{sectorConfig?.label ?? "current"} sector</span>{" "}
                  domain, and pre-selected in DeepSpeci (and other KB-capable agents).
                </p>
                <p className="text-muted-foreground/70">You can add documents from the Knowledge page after creation.</p>
              </div>
            </div>
          </div>
        </section>

        {/* 4. Jira (required) */}
        <section className="space-y-4">
          <SectionHeader index={4} title="Jira Integration" badge="Required" />
          <div className="pl-8 space-y-3">
            {jiraLoading ? (
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="w-4 h-4 animate-spin" /> Checking Jira configuration…
              </div>
            ) : jiraConfigured === false ? (
              <div className="flex items-start gap-3 p-4 rounded-lg border border-amber-400/50 bg-amber-50/60 dark:bg-amber-900/20 dark:border-amber-500/40">
                <Settings2 className="w-4 h-4 text-amber-600 dark:text-amber-400 mt-0.5 shrink-0" />
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-amber-800 dark:text-amber-300">Jira is not configured</p>
                  <p className="text-xs text-amber-700 dark:text-amber-400">
                    A Jira integration is required to create a Demo Pack. Sample user stories are generated from your
                    application’s knowledge base and pushed to Jira as pre-refinement drafts for the demo.
                  </p>
                  <a
                    href="/integrations"
                    className="inline-flex items-center gap-1 text-xs font-medium text-amber-700 dark:text-amber-300 underline underline-offset-2 hover:text-amber-900 dark:hover:text-amber-100 mt-1"
                  >
                    <Settings2 className="w-3 h-3" /> Go to Integrations to connect Jira
                  </a>
                </div>
              </div>
            ) : (
              <>
                <div className="space-y-1.5">
                  <label className="text-sm font-medium">Target Jira project <span className="text-destructive">*</span></label>
                  <select
                    value={selectedJiraKey}
                    onChange={(e) => { setSelectedJiraKey(e.target.value); }}
                    className="w-full px-3 py-2 rounded-lg border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-primary/50"
                  >
                    <option value="">— Select a Jira project —</option>
                    {jiraProjects.map((p) => (
                      <option key={p.key} value={p.key}>{p.key} — {p.name}</option>
                    ))}
                  </select>
                  <p className="text-xs text-muted-foreground">Sample user stories will be auto-generated from the crawled KB and pushed here as draft issues.</p>
                </div>

              </>
            )}
          </div>
        </section>

        {/* 5. Sample Story Types */}
        <section className="space-y-4">
          <SectionHeader index={5} title="Sample Story Types" badge="Optional" subtle />
          <div className="pl-8">
            <div className="space-y-3">
              <p className="text-sm text-muted-foreground">Select which types of user stories to generate as samples for your demo:</p>
              <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                {[
                  { id: "ui", label: "UI / Functional", description: "Core user interface workflows" },
                  { id: "api", label: "API / Integration", description: "Backend and API scenarios" },
                  { id: "security", label: "Security", description: "Security and auth testing" },
                  { id: "accessibility", label: "Accessibility", description: "WCAG and a11y compliance" },
                  { id: "performance", label: "Performance", description: "Load, stress, and speed tests" },
                  { id: "visual-testing", label: "Visual Testing", description: "UI regression and screenshots" },
                ].map((type) => {
                  const isSelected = selectedStoryTypes.includes(type.id);
                  return (
                    <button
                      key={type.id}
                      type="button"
                      onClick={() => {
                        setSelectedStoryTypes((prev) =>
                          prev.includes(type.id)
                            ? prev.filter((t) => t !== type.id)
                            : [...prev, type.id]
                        );
                      }}
                      className={cn(
                        "text-left rounded-lg border p-3 transition-all hover:shadow-sm",
                        isSelected
                          ? "border-primary bg-primary/5 ring-1 ring-primary/30"
                          : "border-border bg-card hover:border-primary/40"
                      )}
                    >
                      <div className="flex items-start gap-2">
                        <div className={cn(
                          "w-4 h-4 mt-0.5 rounded border flex items-center justify-center shrink-0 transition-colors",
                          isSelected
                            ? "bg-primary border-primary"
                            : "border-border bg-background"
                        )}>
                          {isSelected && <CheckCircle2 className="w-3 h-3 text-primary-foreground" />}
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className={cn(
                            "text-sm font-medium transition-colors",
                            isSelected ? "text-primary" : "text-foreground"
                          )}>
                            {type.label}
                          </p>
                          <p className="text-[10px] text-muted-foreground mt-0.5">{type.description}</p>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
              <p className="text-xs text-muted-foreground flex items-center gap-1.5">
                <Sparkles className="w-3 h-3" />
                {selectedStoryTypes.length > 0
                  ? `${selectedStoryTypes.length} type${selectedStoryTypes.length !== 1 ? "s" : ""} selected — stories will cover these areas`
                  : "No types selected — generic stories will be generated"}
              </p>
            </div>
          </div>
        </section>

        {/* CTA */}
        <div className="pt-2 border-t border-border flex items-center justify-between gap-4">
          <div className="text-xs text-muted-foreground">
            {!sector && <p className="text-amber-600 dark:text-amber-400 font-medium">Please select a sector before creating a Demo Pack.</p>}
            {sector && !appUrl.trim() && <p>Enter the application URL to continue.</p>}
            {sector && appUrl.trim() && !selectedTemplate && <p>Select a workflow template to continue.</p>}
            {sector && appUrl.trim() && selectedTemplate && jiraConfigured === false && (
              <p className="text-amber-600 dark:text-amber-400 font-medium">Configure Jira integration to continue — it is required for Demo Pack.</p>
            )}
            {sector && appUrl.trim() && selectedTemplate && jiraConfigured && !selectedJiraKey && (
              <p className="text-amber-600 dark:text-amber-400 font-medium">Select a Jira project to continue.</p>
            )}
            {canCreate && (
              <p className="flex items-center gap-1.5 text-primary/70">
                <Sparkles className="w-3 h-3" /> Ready — this will create a project, KB, pipeline and seed Jira with draft stories.
              </p>
            )}
          </div>
          <Button onClick={handleCreate} disabled={!canCreate || isCreating} className="gap-2 shrink-0" size="lg">
            {isCreating ? <Loader2 className="w-4 h-4 animate-spin" /> : <FolderPlus className="w-4 h-4" />}
            Create Demo Pack
            {!isCreating && <ChevronRight className="w-4 h-4" />}
          </Button>
        </div>
      </div>

      <TemplateSelectorModal
        open={showTemplatePicker}
        onOpenChange={setShowTemplatePicker}
        onSelect={setSelectedTemplate}
        selected={selectedTemplate}
      />
    </>
  );
}
