"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { FileText, Link2, Type, Upload, X, ClipboardPaste, Settings2, ChevronDown, ChevronUp, ChevronRight, Trash2, ArrowUpRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { FilePathInput, FilePathModeToggle } from "@/components/ui/file-path-input";
import { cn } from "@/lib/utils";
import type { GenerationConfig, NormalizedRequirement, JiraProjectDTO, JiraSourceMeta } from "../types";
import { DomainSamplePicker } from "@/modules/agent/components/DomainSamplePicker";
import { DEEPSPECI_DOMAIN_SAMPLES } from "../sample-stories";
import { useSector } from "@/modules/sector";
import { useIntegration } from "@/modules/integrations/hooks/use-integration";
import { JiraImportModal } from "./JiraImportModal";
import { JiraIssueDetailModal } from "./JiraIssueDetailModal";

type ImportedJiraIssue = {
  key: string;
  summary: string;
  type: string;
  priority: string | null;
  status: string | null;
  labels: string[];
};

type ImportedJiraRequirement = NormalizedRequirement;

const JIRA_LOGO_URL = "https://cdn.worldvectorlogo.com/logos/jira-1.svg";

interface InputPanelProps {
  onAnalyze: (text: string, jiraSourceKeys?: string[], jiraSourceTypes?: string[], jiraSourceMeta?: Record<string, JiraSourceMeta>) => void;
  config: GenerationConfig;
  onConfigChange: (config: GenerationConfig) => void;
  disabled?: boolean;
  /** Prefill the text tab with this value (Demo Pack seed). Only applied once on mount if text is empty. */
  initialText?: string;
}

type Tab = "text" | "file" | "jira";

export function InputPanel({ onAnalyze, config, onConfigChange, disabled, initialText }: InputPanelProps) {
  const [activeTab, setActiveTab] = useState<Tab>("text");
  const { sectorConfig } = useSector();
  const [textInput, setTextInput] = useState("");

  // Prefill text input from demo pack seed (applied once when initialText becomes available)
  useEffect(() => {
    if (initialText && !textInput) {
      setTextInput(initialText);
      setActiveTab("text");
    }
  }, [initialText]); // eslint-disable-line react-hooks/exhaustive-deps
  const [fileName, setFileName] = useState<string | null>(null);
  const [fileText, setFileText] = useState("");
  const [isDragging, setIsDragging] = useState(false);
  const [jiraText, setJiraText] = useState("");
  const [jiraSourceKeys, setJiraSourceKeys] = useState<string[]>([]);
  const [importedJiraIssues, setImportedJiraIssues] = useState<ImportedJiraIssue[]>([]);
  const [importedJiraRequirements, setImportedJiraRequirements] = useState<ImportedJiraRequirement[]>([]);
  const [expandedImportedJiraIssues, setExpandedImportedJiraIssues] = useState<Set<string>>(new Set());
  const [detailViewRequirement, setDetailViewRequirement] = useState<ImportedJiraRequirement | null>(null);
  const [lastImportedProject, setLastImportedProject] = useState<JiraProjectDTO | null>(null);
  const [showConfig, setShowConfig] = useState(false);
  const [showSamplePicker, setShowSamplePicker] = useState(false);
  const [filePathMode, setFilePathMode] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // ── Text from the active tab ───────────────────────────────────────────────
  const activeText =
    activeTab === "text" ? textInput :
    activeTab === "file" ? fileText :
    jiraText;

  // ── File handling ──────────────────────────────────────────────────────────
  const readFile = (file: File) => {
    setFileName(file.name);
    const reader = new FileReader();
    reader.onload = (e) => setFileText((e.target?.result as string) ?? "");
    reader.readAsText(file);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) readFile(file);
  };

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files[0];
    if (file) readFile(file);
  }, []);

  const clearFile = () => {
    setFileName(null);
    setFileText("");
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  // ── Dev Tool Provider (currently Jira, extensible for ADO, GitHub, etc.) ────
  const { isConfigured: jiraConfigured, isLoading: jiraLoading } = useIntegration("jira");
  const devToolEnabled = jiraConfigured;
  const [jiraImportOpen, setJiraImportOpen] = useState(false);

  const buildImportedJiraText = useCallback((requirements: ImportedJiraRequirement[]) => {
    return requirements
      .map((requirement) => requirement.rawText || [requirement.title, requirement.description].filter(Boolean).join("\n\n"))
      .filter(Boolean)
      .join("\n\n");
  }, []);

  const removeImportedJiraIssue = useCallback((sourceRef: string) => {
    setImportedJiraRequirements((prev) => {
      const next = prev.filter((requirement) => requirement.sourceRef !== sourceRef);
      setJiraSourceKeys(next.map((requirement) => requirement.sourceRef));
      setImportedJiraIssues((prevIssues) => prevIssues.filter((issue) => issue.key !== sourceRef));
      setJiraText(buildImportedJiraText(next));
      return next;
    });
    setExpandedImportedJiraIssues((prev) => {
      const next = new Set(prev);
      next.delete(sourceRef);
      return next;
    });
  }, [buildImportedJiraText]);

  const removeAllImportedJiraIssues = useCallback(() => {
    setJiraText("");
    setJiraSourceKeys([]);
    setImportedJiraIssues([]);
    setImportedJiraRequirements([]);
    setExpandedImportedJiraIssues(new Set());
  }, []);

  // ── Tabs config ────────────────────────────────────────────────────────────
  const tabs: Array<{ id: Tab; label: string; icon: React.ReactNode; disabled?: boolean; badge?: string }> = [
    { id: "text", label: "Paste Text", icon: <Type className="w-4 h-4" /> },
    { id: "file", label: "Upload File", icon: <Upload className="w-4 h-4" /> },
    { id: "jira", label: "Jira Import", icon: <Link2 className="w-4 h-4" />, disabled: !devToolEnabled && !jiraLoading, badge: devToolEnabled ? undefined : "Not configured" },
  ];

  return (
    <div className="space-y-4">
      {/* Tab bar */}
      <div className="flex items-center justify-between">
        <div className="flex gap-1 p-1 bg-muted rounded-lg w-fit">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              onClick={() => !tab.disabled && setActiveTab(tab.id)}
              disabled={tab.disabled}
              className={cn(
                "flex items-center gap-2 px-4 py-2 rounded-md text-sm font-medium transition-all",
                tab.disabled
                  ? "text-muted-foreground/50 cursor-not-allowed"
                  : activeTab === tab.id
                  ? "bg-card text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground hover:bg-muted/50",
              )}
            >
              {tab.icon}
              {tab.label}
              {tab.badge && (
                <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-primary/10 text-primary font-medium">
                  {tab.badge}
                </span>
              )}
          </button>
        ))}
        </div>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setShowSamplePicker(true)}
          disabled={disabled}
          className="flex items-center gap-2 text-muted-foreground hover:text-primary hover:bg-primary/10"
        >
          <ClipboardPaste className="w-4 h-4" />
          Load Sample Story
        </Button>
      </div>

      <DomainSamplePicker
        open={showSamplePicker}
        onOpenChange={setShowSamplePicker}
        samples={DEEPSPECI_DOMAIN_SAMPLES}
        domainFilter={sectorConfig?.domains}
        onSelect={(story) => {
          setTextInput(story);
          setActiveTab("text");
        }}
        title="Pick a product domain"
        description="Choose a domain to load a raw, immature user story for DeepSpeci to refine."
      />

      {/* Tab: Text */}
      {activeTab === "text" && (
        <textarea
          className="w-full min-h-[260px] rounded-xl border border-border bg-card p-4 text-sm resize-y focus:outline-none focus:ring-2 focus:ring-primary/50 placeholder:text-muted-foreground"
          placeholder="Paste your BRD, Technical Specification, or User Stories here…"
          value={textInput}
          onChange={(e) => setTextInput(e.target.value)}
          disabled={disabled}
        />
      )}

      {/* Tab: File */}
      {activeTab === "file" && (
        <div className="space-y-3">
          <div className="flex justify-end">
            <FilePathModeToggle enabled={filePathMode} onToggle={setFilePathMode} disabled={disabled} />
          </div>
          {filePathMode ? (
            <div className="rounded-xl border border-border bg-card p-5 space-y-3">
              <FilePathInput
                onFileLoaded={(file) => readFile(file)}
                placeholder="/path/to/requirements.pdf"
                buttonLabel="Load"
                disabled={disabled}
              />
              {fileName && (
                <div className="flex items-center justify-between rounded-lg border bg-muted/30 px-3 py-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <FileText className="w-4 h-4 text-primary shrink-0" />
                    <div className="min-w-0">
                      <p className="text-sm truncate">{fileName}</p>
                      <p className="text-xs text-muted-foreground">
                        {fileText.length.toLocaleString()} characters extracted
                      </p>
                    </div>
                  </div>
                  <button type="button" onClick={clearFile} className="text-muted-foreground hover:text-destructive transition-colors">
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div
              className={cn(
                "relative flex flex-col items-center justify-center min-h-[260px] rounded-xl border-2 border-dashed transition-colors cursor-pointer",
                isDragging
                  ? "border-primary bg-primary/5"
                  : "border-border hover:border-primary/40 bg-card",
              )}
              onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={handleDrop}
              onClick={() => fileInputRef.current?.click()}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,.docx,.txt,.md,.png,.jpg,.jpeg"
                className="hidden"
                onChange={handleFileChange}
              />

              {fileName ? (
                <div className="flex flex-col items-center gap-3">
                  <FileText className="w-10 h-10 text-primary" />
                  <p className="text-sm font-medium">{fileName}</p>
                  <p className="text-xs text-muted-foreground">
                    {fileText.length.toLocaleString()} characters extracted
                  </p>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={(e) => { e.stopPropagation(); clearFile(); }}
                    className="text-muted-foreground"
                  >
                    <X className="w-3 h-3 mr-1" />
                    Remove
                  </Button>
                </div>
              ) : (
                <div className="flex flex-col items-center gap-3 text-center px-8">
                  <div className="w-14 h-14 rounded-full bg-primary/10 flex items-center justify-center">
                    <Upload className="w-6 h-6 text-primary" />
                  </div>
                  <div>
                    <p className="text-sm font-medium">Drop a file here or click to browse</p>
                    <p className="text-xs text-muted-foreground mt-1">
                      PDF, DOCX, TXT, MD, PNG, JPG — text will be extracted automatically
                    </p>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Tab: Dev Tool (Jira/ADO/GitHub) */}
      {activeTab === "jira" && (
        <div className="space-y-4">
          {/* Browse & Import button */}
          <div className="flex flex-col items-center justify-center min-h-[200px] rounded-xl border-2 border-dashed border-border bg-card">
            <div className="flex flex-col items-center gap-3 text-center px-8">
              <div className="w-14 h-14 rounded-full bg-primary/10 flex items-center justify-center">
                <img src={JIRA_LOGO_URL} alt="Jira" className="w-7 h-7 object-contain" />
              </div>
              <div>
                <p className="text-sm font-medium">Browse & Import from Jira</p>
                <p className="text-xs text-muted-foreground mt-1">
                  Select projects and issues to import as requirements
                </p>
              </div>
              <Button onClick={() => setJiraImportOpen(true)} disabled={disabled}>
                Browse Issues
              </Button>
            </div>
          </div>

          {/* Show imported text if already imported */}
          {jiraText && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs text-muted-foreground font-medium">Imported Requirements</span>
                <div className="flex items-center gap-2">
                  <Button variant="ghost" size="sm" className="text-xs h-6" onClick={removeAllImportedJiraIssues}>
                    Remove all
                  </Button>
                </div>
              </div>

              {importedJiraRequirements.length > 0 ? (
                <div className="rounded-xl border border-border bg-card p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-muted-foreground">Selected Jira Issues ({importedJiraRequirements.length})</span>
                  </div>
                  <div className="space-y-2 max-h-[270px] overflow-y-auto pr-1">
                    <ImportedJiraHierarchyList
                      requirements={importedJiraRequirements}
                      expandedKeys={expandedImportedJiraIssues}
                      onToggleExpand={(sourceRef) => {
                        setExpandedImportedJiraIssues((prev) => {
                          const next = new Set(prev);
                          if (next.has(sourceRef)) next.delete(sourceRef);
                          else next.add(sourceRef);
                          return next;
                        });
                      }}
                      onRemove={removeImportedJiraIssue}
                      onOpenDetail={setDetailViewRequirement}
                    />
                  </div>
                </div>
              ) : importedJiraIssues.length > 0 ? (
                <div className="rounded-xl border border-border bg-card p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-muted-foreground">
                      Selected Jira Issues ({importedJiraIssues.length})
                    </span>
                    <span className="text-[11px] text-muted-foreground">
                      {jiraSourceKeys.join(", ")}
                    </span>
                  </div>
                  <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                    {importedJiraIssues.map((issue) => (
                      <div key={issue.key} className="rounded-lg border bg-muted/20 px-3 py-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="text-[11px] font-mono font-semibold text-primary shrink-0 bg-primary/10 px-1.5 py-0.5 rounded">{issue.key}</span>
                          {issue.type && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded border bg-muted text-muted-foreground font-medium shrink-0">{issue.type}</span>
                          )}
                          <span className="text-muted-foreground/30 text-xs shrink-0">|</span>
                          <p className="text-sm text-foreground truncate flex-1 min-w-0">{issue.summary}</p>
                          {issue.priority && (
                            <span className={cn("text-[10px] px-1.5 py-0.5 rounded font-medium shrink-0", getListPriorityClass(issue.priority))}>
                              {issue.priority}
                            </span>
                          )}
                          {issue.status && (
                            <span className={cn("text-[10px] px-1.5 py-0.5 rounded-full font-medium shrink-0", getListStatusClass(issue.status))}>
                              {issue.status}
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          )}

          <JiraImportModal
            open={jiraImportOpen}
            onOpenChange={setJiraImportOpen}
            initialProject={lastImportedProject}
            onImport={(text, sourceKeys, importedIssues, requirements, project) => {
              // Save the project so next "Browse Issues" opens directly on issues step
              if (project) setLastImportedProject(project);

              // Append new requirements (deduplicate by sourceRef)
              setImportedJiraRequirements((prev) => {
                const existingRefs = new Set(prev.map((r) => r.sourceRef));
                const newOnes = requirements.filter((r) => !existingRefs.has(r.sourceRef));
                const merged = [...prev, ...newOnes];
                // Rebuild jiraText from all requirements
                const allText = merged
                  .map((r) => r.rawText || [r.title, r.description].filter(Boolean).join("\n\n"))
                  .filter(Boolean)
                  .join("\n\n");
                setJiraText(allText);
                setJiraSourceKeys(merged.map((r) => r.sourceRef));
                return merged;
              });

              // Append imported issue summaries (deduplicate by key)
              setImportedJiraIssues((prev) => {
                const existingKeys = new Set(prev.map((i) => i.key));
                const newOnes = importedIssues
                  .filter((i) => !existingKeys.has(i.key))
                  .map((issue) => ({
                    key: issue.key,
                    summary: issue.summary,
                    type: issue.type,
                    priority: issue.priority,
                    status: issue.status,
                    labels: issue.labels,
                  }));
                return [...prev, ...newOnes];
              });
            }}
          />

          <JiraIssueDetailModal
            open={detailViewRequirement !== null}
            onOpenChange={(open) => { if (!open) setDetailViewRequirement(null); }}
            requirement={detailViewRequirement}
          />
        </div>
      )}

      {/* Quality Settings toggle */}
      <button
        type="button"
        onClick={() => setShowConfig(!showConfig)}
        className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground transition-colors"
      >
        <Settings2 className="w-4 h-4" />
        Quality Settings
        {showConfig ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
      </button>

      {showConfig && (
        <div className="rounded-xl border border-border bg-card p-4 space-y-4">
          {/* Gate Compliance Threshold */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
                Gate Compliance Threshold: {config.gate_compliance_threshold ?? 80}%
              </label>
              <span className="text-[10px] text-muted-foreground">
                Max {config.max_refinement_attempts ?? 2} refinement attempts
              </span>
            </div>
            <p className="text-[10px] text-muted-foreground">
              Refinement will iterate until this quality gate score is achieved (or max attempts reached)
            </p>
            <input
              type="range"
              min={50}
              max={100}
              step={5}
              value={config.gate_compliance_threshold ?? 80}
              onChange={(e) => {
                const newValue = Number(e.target.value);
                console.log("[InputPanel] Gate threshold changed:", newValue);
                onConfigChange({ ...config, gate_compliance_threshold: newValue });
              }}
              disabled={disabled}
              className="w-full"
            />
            <div className="flex justify-between text-[10px] text-muted-foreground">
              <span>50% (Lenient)</span>
              <span className="text-primary font-medium">80% (Recommended)</span>
              <span>100% (Strict)</span>
            </div>
          </div>
        </div>
      )}

      {/* Analyze button */}
      <Button
        className="w-full"
        size="lg"
        disabled={!activeText.trim() || disabled}
        onClick={() => onAnalyze(
          activeText,
          activeTab === "jira" ? jiraSourceKeys : undefined,
          activeTab === "jira" ? importedJiraIssues.map((i) => i.type) : undefined,
          activeTab === "jira"
            ? Object.fromEntries(
                importedJiraIssues.map((i) => [
                  i.key,
                  { summary: i.summary, type: i.type, status: i.status, priority: i.priority, labels: i.labels },
                ])
              )
            : undefined,
        )}
      >
        Analyze Requirements
      </Button>
    </div>
  );
}

// ─── Status / Priority helpers for the issue list ───────────────────────────

function getListStatusClass(status: string): string {
  const s = status.toLowerCase();
  if (s === "in progress") return "bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300";
  if (s === "to do" || s === "open") return "bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300";
  if (s === "on hold") return "bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300";
  if (s === "completed" || s === "done" || s === "resolved") return "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-300";
  if (s === "closed") return "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300";
  if (s === "blocked") return "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300";
  return "bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300";
}

function getListPriorityClass(priority: string): string {
  const p = priority.toLowerCase();
  if (p === "highest" || p === "critical") return "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300";
  if (p === "high") return "bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-300";
  if (p === "medium") return "bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-300";
  if (p === "low") return "bg-blue-100 text-blue-600 dark:bg-blue-900/30 dark:text-blue-300";
  if (p === "lowest") return "bg-gray-100 text-gray-500 dark:bg-gray-800 dark:text-gray-400";
  return "bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300";
}

function buildJiraRequirementTree(requirements: ImportedJiraRequirement[]) {
  const byKey = new Map(requirements.map((requirement) => [requirement.sourceRef, requirement]));
  const children = new Map<string, ImportedJiraRequirement[]>();
  const roots: ImportedJiraRequirement[] = [];

  for (const requirement of requirements) {
    const metadata = requirement.metadata as Record<string, unknown>;
    const parentKey = typeof metadata.parentKey === "string" ? metadata.parentKey : null;
    if (parentKey && byKey.has(parentKey)) {
      const existing = children.get(parentKey) ?? [];
      existing.push(requirement);
      children.set(parentKey, existing);
    } else {
      roots.push(requirement);
    }
  }

  return { roots, children };
}

function ImportedJiraHierarchyList({
  requirements,
  expandedKeys,
  onToggleExpand,
  onRemove,
  onOpenDetail,
  depth = 0,
  parentKey,
  tree,
}: {
  requirements: ImportedJiraRequirement[];
  expandedKeys: Set<string>;
  onToggleExpand: (sourceRef: string) => void;
  onRemove: (sourceRef: string) => void;
  onOpenDetail: (requirement: ImportedJiraRequirement) => void;
  depth?: number;
  parentKey?: string;
  tree?: ReturnType<typeof buildJiraRequirementTree>;
}) {
  const hierarchy = tree ?? buildJiraRequirementTree(requirements);
  const nodes = parentKey ? hierarchy.children.get(parentKey) ?? [] : hierarchy.roots;

  return (
    <>
      {nodes.map((requirement) => {
        const metadata = requirement.metadata as Record<string, unknown>;
        const typeIconUrl = typeof metadata.typeIconUrl === "string" ? metadata.typeIconUrl : null;
        const issueType = typeof metadata.type === "string" ? metadata.type : null;
        const issueStatus = typeof metadata.status === "string" ? metadata.status : null;
        const children = hierarchy.children.get(requirement.sourceRef) ?? [];
        const isExpanded = expandedKeys.has(requirement.sourceRef);
        const hasChildren = children.length > 0;
        return (
          <div key={requirement.sourceRef} className="space-y-1">
            {/* Tree connector line for children */}
            <div
              className="rounded-lg border bg-muted/20 px-3 py-2 hover:bg-muted/30 transition-colors"
              style={{ marginLeft: depth * 16 }}
            >
              <div className="flex items-center gap-2 min-w-0">
                {/* Depth indicator line */}
                {depth > 0 && (
                  <span className="text-muted-foreground/40 text-xs select-none">└</span>
                )}

                {/* Type icon */}
                {typeIconUrl ? (
                  <img src={typeIconUrl} alt="" className="h-4 w-4 object-contain flex-shrink-0" />
                ) : (
                  <img src={JIRA_LOGO_URL} alt="Jira" className="h-4 w-4 object-contain flex-shrink-0" />
                )}

                {/* Issue ID */}
                <span className="text-[11px] font-mono font-semibold text-primary shrink-0 bg-primary/10 px-1.5 py-0.5 rounded">
                  {requirement.sourceRef}
                </span>

                {/* Issue Type badge */}
                {issueType && (
                  <span className="text-[10px] px-1.5 py-0.5 rounded border bg-muted text-muted-foreground font-medium shrink-0">
                    {issueType}
                  </span>
                )}

                {/* Separator */}
                <span className="text-muted-foreground/30 text-xs shrink-0">|</span>

                {/* Title */}
                <p className="text-sm text-foreground truncate flex-1 min-w-0">
                  {requirement.title || requirement.description || "Untitled"}
                </p>

                {/* Priority badge */}
                {requirement.priority && (
                  <span className={cn("text-[10px] px-1.5 py-0.5 rounded font-medium shrink-0", getListPriorityClass(requirement.priority))}>
                    {requirement.priority}
                  </span>
                )}

                {/* Status badge */}
                {issueStatus && (
                  <span className={cn("text-[10px] px-1.5 py-0.5 rounded-full font-medium shrink-0", getListStatusClass(issueStatus))}>
                    {issueStatus}
                  </span>
                )}

                {/* Tree expand chevron — only when this issue has child issues */}
                {hasChildren && (
                  <button
                    type="button"
                    title={isExpanded ? "Collapse children" : "Expand children"}
                    onClick={() => onToggleExpand(requirement.sourceRef)}
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
                  >
                    <ChevronRight className={cn("h-4 w-4 transition-transform", isExpanded && "rotate-90")} />
                  </button>
                )}

                {/* Arrow icon — opens full detail screen */}
                <button
                  type="button"
                  title="View full details"
                  onClick={() => onOpenDetail(requirement)}
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-primary/10 hover:text-primary transition-colors"
                >
                  <ArrowUpRight className="h-4 w-4" />
                </button>

                {/* Remove button */}
                <button
                  type="button"
                  title="Remove issue"
                  onClick={() => onRemove(requirement.sourceRef)}
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-red-50 hover:text-red-600 transition-colors"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Children tree — shown when expanded */}
            {isExpanded && hasChildren && (
              <ImportedJiraHierarchyList
                requirements={requirements}
                expandedKeys={expandedKeys}
                onToggleExpand={onToggleExpand}
                onRemove={onRemove}
                onOpenDetail={onOpenDetail}
                depth={depth + 1}
                parentKey={requirement.sourceRef}
                tree={hierarchy}
              />
            )}
          </div>
        );
      })}
    </>
  );
}
