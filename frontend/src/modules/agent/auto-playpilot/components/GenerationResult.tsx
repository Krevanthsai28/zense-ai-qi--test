"use client";

import { useState, useEffect, useMemo } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, FileCode2, Download, Loader2, Award, TrendingUp, Shield, ChevronDown, ChevronUp, ArrowRight, FolderOpen, Eye, X, Copy, Check, GitBranch, FileText, Sparkles, Film } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { usePipelineContext } from "@/modules/project/hooks/use-pipeline-context";
import { resolveAgentRoute, getNextAgentInPipeline, getAgentDisplayName } from "@/modules/project/utils/agent-routes";
import type { GenerationResult as GenerationResultType, FrameworkReview, FrameworkFinding, POMValidation, ApplyFixesResponse, FindingCategory } from "../types";
import { Highlight, themes, type Language } from "prism-react-renderer";
import { PushToRepoDialog } from "./PushToRepoDialog";
import { FrameworkHealth } from "./FrameworkHealth";
import { LocatorHealth } from "./LocatorHealth";
import { TestFlowsTab } from "./TestFlowsTab";
import { derivePushPrefill } from "../utils/push-prefill";

const BASE_URL =
  process.env.NEXT_PUBLIC_AUTOPLAYPILOT_URL ?? "http://localhost:8002";

// Map file extensions to Prism languages
const EXTENSION_TO_LANGUAGE: Record<string, Language> = {
  '.ts': 'typescript',
  '.tsx': 'tsx',
  '.js': 'javascript',
  '.jsx': 'jsx',
  '.json': 'json',
  '.py': 'python',
  '.java': 'java',
  '.cs': 'csharp',
  '.rb': 'ruby',
  '.go': 'go',
  '.rs': 'rust',
  '.php': 'php',
  '.html': 'markup',
  '.htm': 'markup',
  '.xml': 'markup',
  '.svg': 'markup',
  '.css': 'css',
  '.scss': 'scss',
  '.sass': 'sass',
  '.less': 'less',
  '.md': 'markdown',
  '.mdx': 'markdown',
  '.yaml': 'yaml',
  '.yml': 'yaml',
  '.sh': 'bash',
  '.bash': 'bash',
  '.zsh': 'bash',
  '.sql': 'sql',
  '.graphql': 'graphql',
  '.gql': 'graphql',
  '.diff': 'diff',
  '.dockerfile': 'docker',
};

// Get Prism language from filename
function getLanguageFromFilename(filename: string): Language {
  const lowerFilename = filename.toLowerCase();
  
  // Special filenames
  if (lowerFilename === 'dockerfile' || lowerFilename.includes('dockerfile')) return 'docker';
  if (lowerFilename === 'makefile') return 'makefile';
  if (lowerFilename.endsWith('.feature')) return 'yaml' as Language; // Gherkin renders well with yaml highlighting
  if (lowerFilename.endsWith('.gitignore') || lowerFilename.endsWith('.env') || lowerFilename.endsWith('.env.example')) return 'bash';
  if (lowerFilename.endsWith('tsconfig.json') || lowerFilename.endsWith('package.json')) return 'json';
  if (lowerFilename.endsWith('.prettierrc') || lowerFilename.endsWith('.eslintrc')) return 'json';
  
  // Match by extension
  const ext = '.' + lowerFilename.split('.').pop();
  return EXTENSION_TO_LANGUAGE[ext] || 'typescript'; // Default to typescript for unknown
}

// File extensions that can be viewed (editable source files, not libraries)
const VIEWABLE_EXTENSIONS = [
  '.ts', '.tsx', '.js', '.jsx', '.py', '.java', '.cs', '.rb',
  '.json', '.yaml', '.yml', '.md', '.txt', '.html', '.css', '.scss',
  '.feature',
  '.spec.ts', '.spec.js', '.test.ts', '.test.js', '.config.ts', '.config.js',
  '.env', '.env.example', '.gitignore', '.prettierrc', '.eslintrc',
  'Dockerfile', 'docker-compose.yml', 'package.json', 'tsconfig.json',
];

// Files/patterns that should NOT be viewable (library files, etc.)
const NON_VIEWABLE_PATTERNS = [
  'node_modules', 'dist/', 'build/', '.git/', '__pycache__', '.venv',
  '.lock', 'package-lock.json', 'yarn.lock', 'pnpm-lock.yaml',
];

function isViewableFile(filePath: string): boolean {
  const lowerPath = filePath.toLowerCase();
  
  // Exclude library/build files
  if (NON_VIEWABLE_PATTERNS.some(p => lowerPath.includes(p.toLowerCase()))) {
    return false;
  }
  
  // Check if file has a viewable extension
  return VIEWABLE_EXTENSIONS.some(ext => lowerPath.endsWith(ext.toLowerCase()));
}

interface GenerationResultProps {
  result: GenerationResultType;
  onReset: () => void;
  isViewingResults?: boolean;
  selectedRunId?: string | null;  // Current run being viewed (for historical run support)
  pipelineAgentId?: string;  // e.g. "auto-playpilot:framework-scripts"
  /** Pre-fill values for the Push to Repository dialog, captured from the
   * "Existing Framework" connect step so the user doesn't have to re-enter
   * their repo URL / branch / token. */
  pushPrefill?: {
    provider?: "github" | "azuredevops" | "gitlab" | "bitbucket";
    url?: string;
    branch?: string;
    token?: string;
  };
}

export function GenerationResult({ result, onReset, isViewingResults = false, selectedRunId, pipelineAgentId = "auto-playpilot", pushPrefill }: GenerationResultProps) {
  const router = useRouter();
  // `config` is typed as required, but historical runs persisted before the
  // config-tracking change may omit it. Default to an empty object so the
  // dozens of `config.foo` reads below stay safe.
  const { projectPath, validation } = result;
  const filesCreated = Array.isArray(result.filesCreated) ? result.filesCreated : [];
  const config = (result.config ?? {}) as GenerationResultType["config"];
  const existingFrameworkMode = result.existingFrameworkMode === true;
  const bddMode = result.bddMode === true;
  const artifactLabel = bddMode ? "scenario" : "test";
  const artifactLabelPlural = bddMode ? "scenarios" : "tests";
  const skippedTestCases = result.skippedTestCases ?? [];
  const newTests = result.newTests ?? [];
  const totalRequested = result.totalRequested ?? 0;
  const alreadyAutomated = skippedTestCases.filter((s) => s.reason === "already-automated");
  const llmErrored = skippedTestCases.filter((s) => s.reason === "llm-error");
  const updatedFiles = result.updatedFiles ?? [];
  const reusedFiles = result.reusedFiles ?? [];
  const featureGroups = result.featureGroups ?? [];

  // Live state for Apply Fixes: we recompute the framework score + POM
  // validations locally as fixes get applied, and track the set of newly
  // patched files so they appear under "Updated files" without a re-run.
  const [originalReview, setOriginalReview] = useState<FrameworkReview | undefined>(result.frameworkReview);
  const [liveReview, setLiveReview] = useState<FrameworkReview | undefined>(result.frameworkReview);
  const [liveValidations, setLiveValidations] = useState<POMValidation[] | undefined>(result.pomValidations);
  const [appliedFiles, setAppliedFiles] = useState<Set<string>>(new Set());

  // Reset when the underlying result changes (e.g. new generation or history switch).
  useEffect(() => {
    setOriginalReview(result.frameworkReview);
    setLiveReview(result.frameworkReview);
    setLiveValidations(result.pomValidations);
    setAppliedFiles(new Set());
  }, [result.frameworkReview, result.pomValidations]);

  const handleFrameworkApplied = (response: ApplyFixesResponse) => {
    const appliedIds = new Set(
      response.results.filter((r) => r.status === "applied").map((r) => r.id).filter((x): x is string => Boolean(x)),
    );
    const appliedPaths = response.results.filter((r) => r.status === "applied").map((r) => r.file);
    if (appliedIds.size === 0) return;

    setLiveReview((prev) => {
      if (!prev || !originalReview) return prev;
      const remaining = prev.findings.filter((f) => !appliedIds.has(f.id));
      return recomputeReview(originalReview, remaining);
    });
    setAppliedFiles((prev) => {
      const next = new Set(prev);
      for (const p of appliedPaths) next.add(p);
      return next;
    });
  };

  const handleLocatorApplied = (response: ApplyFixesResponse) => {
    const appliedIds = new Set(
      response.results.filter((r) => r.status === "applied").map((r) => r.id).filter((x): x is string => Boolean(x)),
    );
    const appliedPaths = response.results.filter((r) => r.status === "applied").map((r) => r.file);
    if (appliedIds.size === 0) return;

    setLiveValidations((prev) => {
      if (!prev) return prev;
      return prev.map((v) => {
        const remaining = (v.findings ?? []).filter((f) => !appliedIds.has(f.id));
        return {
          ...v,
          findings: remaining,
          staleCount: remaining.filter((f) => f.status === "stale").length,
          ambiguousCount: remaining.filter((f) => f.status === "ambiguous").length,
        };
      });
    });
    setAppliedFiles((prev) => {
      const next = new Set(prev);
      for (const p of appliedPaths) next.add(p);
      return next;
    });
  };

  // Merge originally-reported updated files with files patched live via Apply.
  // We split for display so the user can see what changed *during* this session.
  const fixedFiles = useMemo(() => Array.from(appliedFiles), [appliedFiles]);
  const mergedUpdatedFiles = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const f of [...updatedFiles, ...fixedFiles]) {
      if (!seen.has(f)) { seen.add(f); out.push(f); }
    }
    return out;
  }, [updatedFiles, fixedFiles]);
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [showAllCategories, setShowAllCategories] = useState(false);
  const { context: pipelineContext, saveOutput, validateOutput, completePipeline, backUrl } = usePipelineContext();
  const [savedToProject, setSavedToProject] = useState(false);
  const [filesTab, setFilesTab] = useState<"files" | "traceability" | "flows">(() => {
    // Auto-open the Flow Preview tab when the user enabled `flowPreview.autoStart`
    // so the walk kicks off as soon as the generation report appears — no
    // manual "Run Preview" click required.
    const flowAutoStart = (config as { flowPreview?: { autoStart?: boolean; enabled?: boolean } } | undefined)?.flowPreview;
    if (flowAutoStart?.enabled && flowAutoStart?.autoStart !== false) return "flows";
    return "files";
  });
  
  // File preview state. `previewChangeType` annotates the modal so we render
  // a +/~ gutter and tint each line according to whether the file was newly
  // created, modified in place, or reused unchanged from the existing repo.
  type ChangeType = "new" | "updated" | "reused";
  const [previewFile, setPreviewFile] = useState<string | null>(null);
  const [previewContent, setPreviewContent] = useState<string>("");
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewChangeType, setPreviewChangeType] = useState<ChangeType>("new");
  const [copied, setCopied] = useState(false);
  const [pushDialogOpen, setPushDialogOpen] = useState(false);

  // The big overlay-mode success banner is collapsible. We default open so
  // users immediately see the metrics; collapsing keeps the header + counts
  // visible but hides the file lists and skipped breakdown.
  const [bannerOpen, setBannerOpen] = useState(true);

  // Build a sensible default commit message from the generation context.
  // Subject mentions overlay vs scaffold; body breaks down counts and lists
  // updated files (existing files we modified + files patched live via Apply
  // Fixes) plus newly-added artifacts so reviewers see exactly what changed.
  const defaultCommitMessage = useMemo(() => {
    const fw = (config?.framework ?? "").toString().trim();
    const lang = (config?.language ?? "").toString().trim();
    const project = (config?.projectName ?? "").toString().trim();
    const fileCount = Array.isArray(filesCreated) ? filesCreated.length : 0;
    const testTypes = Array.isArray(config?.testTypes) ? config.testTypes.filter(Boolean) : [];

    const fwSlug = fw ? fw.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") : "";
    const scope = fwSlug ? `(${fwSlug})` : "";

    const isOverlay = existingFrameworkMode === true;
    const verb = isOverlay
      ? newTests.length > 0
        ? `add ${newTests.length} ${bddMode ? (newTests.length === 1 ? "scenario" : "scenarios") : (newTests.length === 1 ? "test" : "tests")}`
        : "update tests"
      : "scaffold";

    const subjectParts: string[] = [verb];
    if (!isOverlay && project) subjectParts.push(project);
    if (!isOverlay) subjectParts.push("tests");
    if (!isOverlay && lang) subjectParts.push(`in ${lang}`);
    const subject = `feat${scope}: ${subjectParts.join(" ")}`;

    const bodyLines: string[] = [];
    if (isOverlay) {
      if (newTests.length > 0) bodyLines.push(`- New ${bddMode ? "scenarios" : "tests"}: ${newTests.length}`);
      if (mergedUpdatedFiles.length > 0) bodyLines.push(`- Updated files: ${mergedUpdatedFiles.length}`);
      if (reusedFiles.length > 0) bodyLines.push(`- Reused page objects: ${reusedFiles.length}`);
      if (fixedFiles.length > 0) bodyLines.push(`- Auto-fixes applied to ${fixedFiles.length} file${fixedFiles.length === 1 ? "" : "s"}`);
    } else {
      if (fileCount > 0) bodyLines.push(`- ${fileCount} file${fileCount === 1 ? "" : "s"} generated`);
      if (fixedFiles.length > 0) bodyLines.push(`- Auto-fixes applied to ${fixedFiles.length} file${fixedFiles.length === 1 ? "" : "s"}`);
    }
    if (testTypes.length > 0) bodyLines.push(`- Test types: ${testTypes.join(", ")}`);

    // Sectioned file lists. We cap each list so the commit body stays readable
    // even on very large generations; the full list is always available in the
    // GenerationResult UI.
    const MAX_LIST = 25;
    const renderList = (heading: string, paths: string[]): string[] => {
      if (paths.length === 0) return [];
      const shown = paths.slice(0, MAX_LIST);
      const lines = ["", heading, ...shown.map((p) => `  - ${p}`)];
      if (paths.length > shown.length) lines.push(`  - …and ${paths.length - shown.length} more`);
      return lines;
    };

    const updatedListLines = renderList("Updated files:", mergedUpdatedFiles);
    const fixedListLines =
      fixedFiles.length > 0 && mergedUpdatedFiles.length === 0
        ? renderList("Auto-fixed files:", fixedFiles)
        : [];
    const newTestList = (newTests ?? []).map((t) => t.file).filter(Boolean);
    const newTestLines = renderList(bddMode ? "New scenarios:" : "New tests:", newTestList);

    bodyLines.push("- Generated by ZenseAI Auto-PlayPilot");

    const body = [...bodyLines, ...updatedListLines, ...fixedListLines, ...newTestLines].join("\n");
    return body.length > 0 ? `${subject}\n\n${body}` : subject;
  }, [
    config?.framework,
    config?.language,
    config?.projectName,
    config?.testTypes,
    filesCreated,
    existingFrameworkMode,
    bddMode,
    newTests,
    mergedUpdatedFiles,
    reusedFiles,
    fixedFiles,
  ]);

  // Get the language for syntax highlighting
  const previewLanguage = useMemo(() => {
    if (!previewFile) return 'typescript';
    return getLanguageFromFilename(previewFile);
  }, [previewFile]);

  // Copy content to clipboard
  const handleCopyContent = async () => {
    if (!previewContent) return;
    try {
      await navigator.clipboard.writeText(previewContent);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback for browsers without clipboard API
      const textArea = document.createElement('textarea');
      textArea.value = previewContent;
      document.body.appendChild(textArea);
      textArea.select();
      document.execCommand('copy');
      document.body.removeChild(textArea);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  // Auto-save to pipeline when result is available (only for new generations, not viewing)
  useEffect(() => {
    if (pipelineContext && result && !savedToProject && !isViewingResults) {
      // Save the result to the pipeline (not validated yet)
      saveOutput(pipelineAgentId, result, false);
      setSavedToProject(true);
    }
  }, [pipelineContext, result, savedToProject, saveOutput, isViewingResults, pipelineAgentId]);

  // Fetch file content for preview. `changeType` controls the diff-style
  // gutter rendered in the modal (new = +, updated = ~, reused = unchanged).
  const handleViewFile = async (filePath: string, changeType: ChangeType = "new") => {
    const configId = config.configId;
    if (!configId) {
      setPreviewError("Configuration ID not found");
      return;
    }

    setPreviewFile(filePath);
    setPreviewChangeType(changeType);
    setPreviewLoading(true);
    setPreviewError(null);
    setPreviewContent("");
    
    try {
      const relativePath = filePath.replace(projectPath, "").replace(/^[\\/]/, "");
      const res = await fetch(`${BASE_URL}/api/file-content/${configId}?path=${encodeURIComponent(relativePath)}`);
      
      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}));
        throw new Error(errorData.error || `Failed to fetch file content`);
      }
      
      const data = await res.json();
      setPreviewContent(data.content || "");
    } catch (err) {
      setPreviewError(err instanceof Error ? err.message : "Failed to load file content");
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleDownload = async () => {
    setDownloadError(null);
    setDownloading(true);
    try {
      const configId = config.configId;
      if (!configId) {
        throw new Error("Configuration ID not found. Please regenerate the project.");
      }
      const res = await fetch(`${BASE_URL}/api/download/${configId}`);
      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}));
        throw new Error(errorData.error || `Download failed with status ${res.status}`);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${config.projectName ?? config.framework?.toLowerCase() ?? "project"}-tests.zip`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err: unknown) {
      setDownloadError(
        err instanceof Error ? err.message : "Download failed",
      );
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Success banner */}
      {existingFrameworkMode ? (
        <div className="relative overflow-hidden rounded-2xl border border-emerald-200 dark:border-emerald-800/50 bg-gradient-to-br from-emerald-50 via-white to-teal-50 dark:from-emerald-950/40 dark:via-slate-900/40 dark:to-teal-950/30 shadow-sm">
          {/* Decorative glow */}
          <div className="pointer-events-none absolute -top-16 -right-16 w-64 h-64 rounded-full bg-emerald-300/20 dark:bg-emerald-500/10 blur-3xl" />
          <div className="pointer-events-none absolute -bottom-20 -left-10 w-56 h-56 rounded-full bg-teal-300/20 dark:bg-teal-500/10 blur-3xl" />

          <div className="relative p-6 md:p-7 space-y-5">
            {/* Header (always visible, click to toggle) */}
            <button
              type="button"
              onClick={() => setBannerOpen((o) => !o)}
              aria-expanded={bannerOpen}
              className="flex items-start gap-4 w-full text-left group"
            >
              <div className="w-12 h-12 rounded-xl bg-emerald-100 dark:bg-emerald-900/50 ring-1 ring-emerald-200 dark:ring-emerald-800 flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-6 h-6 text-emerald-600 dark:text-emerald-400" />
              </div>
              <div className="min-w-0 flex-1">
                <h2 className="text-xl font-semibold text-emerald-900 dark:text-emerald-50 leading-snug">
                  {newTests.length > 0
                    ? `Added ${newTests.length} new ${newTests.length === 1 ? artifactLabel : artifactLabelPlural} to your framework`
                    : `Framework already covers every ${artifactLabel} case`}
                </h2>
                <p className="text-sm text-emerald-800/80 dark:text-emerald-200/80 mt-1">
                  We cloned your repo, compared {totalRequested} requested {totalRequested === 1 ? artifactLabel : artifactLabelPlural} against{" "}
                  {result.automatedTitlesFound ?? 0} already-automated {(result.automatedTitlesFound ?? 0) === 1 ? "title" : "titles"}, and
                  {newTests.length > 0
                    ? ` generated only the missing one${newTests.length === 1 ? "" : "s"}${bddMode ? " as Gherkin .feature files plus matching step definitions" : ""} — matching your existing style.`
                    : ` skipped every case because each one is already automated. No changes were made.`}
                </p>
                {!bannerOpen && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <Badge variant="outline" className="text-[10px] border-emerald-300 text-emerald-800 dark:border-emerald-700 dark:text-emerald-200">
                      {totalRequested} requested
                    </Badge>
                    <Badge variant="outline" className="text-[10px] border-emerald-300 text-emerald-800 dark:border-emerald-700 dark:text-emerald-200">
                      {newTests.length} new {newTests.length === 1 ? artifactLabel : artifactLabelPlural}
                    </Badge>
                    {reusedFiles.length > 0 && (
                      <Badge variant="outline" className="text-[10px] border-sky-300 text-sky-700 dark:border-sky-700 dark:text-sky-300">
                        {reusedFiles.length} reused POM{reusedFiles.length === 1 ? "" : "s"}
                      </Badge>
                    )}
                    {alreadyAutomated.length > 0 && (
                      <Badge variant="outline" className="text-[10px] border-emerald-300 text-emerald-700 dark:border-emerald-700 dark:text-emerald-300">
                        {alreadyAutomated.length} already automated
                      </Badge>
                    )}
                    {llmErrored.length > 0 && (
                      <Badge variant="outline" className="text-[10px] border-rose-300 text-rose-700 dark:border-rose-700 dark:text-rose-300">
                        {llmErrored.length} failed
                      </Badge>
                    )}
                  </div>
                )}
              </div>
              <div className="shrink-0 mt-1 text-emerald-700/70 dark:text-emerald-300/70 group-hover:text-emerald-900 dark:group-hover:text-emerald-100 transition-colors">
                {bannerOpen ? <ChevronUp className="w-5 h-5" /> : <ChevronDown className="w-5 h-5" />}
              </div>
            </button>

            {bannerOpen && (
            <>

            {/* Metric tiles */}
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2.5">
              <MetricTile
                label="Requested"
                value={totalRequested}
                tone="neutral"
                icon={<FileText className="w-4 h-4" />}
              />
              <MetricTile
                label={bddMode ? "New features" : "New specs"}
                value={bddMode && featureGroups.length > 0 ? featureGroups.length : newTests.length}
                tone="success"
                icon={<FileCode2 className="w-4 h-4" />}
              />
              <MetricTile
                label={bddMode ? "New scenarios" : "New tests"}
                value={newTests.length}
                tone="success"
                icon={<FileCode2 className="w-4 h-4" />}
              />
              <MetricTile
                label="Reused POMs"
                value={reusedFiles.length}
                tone="info"
                icon={<CheckCircle2 className="w-4 h-4" />}
              />
              <MetricTile
                label="Already automated"
                value={alreadyAutomated.length}
                tone="info"
                icon={<CheckCircle2 className="w-4 h-4" />}
              />
              <MetricTile
                label="Failed"
                value={llmErrored.length}
                tone={llmErrored.length > 0 ? "danger" : "muted"}
                icon={<X className="w-4 h-4" />}
              />
            </div>

            {/* Grouped features (BDD) or flat new-tests fallback */}
            {bddMode && featureGroups.length > 0 ? (
              <div className="space-y-3">
                <div className="flex items-center gap-2">
                  <FileCode2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  <span className="text-xs font-semibold uppercase tracking-wider text-emerald-900 dark:text-emerald-100">
                    New feature files & scenarios
                  </span>
                  <Badge variant="secondary" className="bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200">
                    {featureGroups.length} feature{featureGroups.length === 1 ? "" : "s"} · {newTests.length} scenario{newTests.length === 1 ? "" : "s"}
                  </Badge>
                </div>
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                  {featureGroups.map((g, i) => (
                    <div
                      key={i}
                      className="rounded-xl border border-emerald-200/70 dark:border-emerald-800/40 bg-white/70 dark:bg-slate-950/40 backdrop-blur-sm"
                    >
                      <div className="px-4 py-3 border-b border-emerald-100 dark:border-emerald-900/50">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-sm font-semibold text-emerald-900 dark:text-emerald-50 truncate">
                              {g.featureName}
                            </div>
                            <div className="mt-1 flex items-center gap-1.5 group">
                              <code className="text-[11px] font-mono text-emerald-700/80 dark:text-emerald-300/70 truncate flex-1">
                                {g.featureFile}
                              </code>
                              {isViewableFile(g.featureFile) && (
                                <button
                                  type="button"
                                  onClick={() => handleViewFile(g.featureFile, "new")}
                                  className="opacity-0 group-hover:opacity-100 transition-opacity p-1 rounded hover:bg-emerald-100 dark:hover:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300 shrink-0"
                                  title="View feature file"
                                  aria-label="View feature file"
                                >
                                  <Eye className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                            {g.stepsFile && (
                              <div className="flex items-center gap-1.5 group">
                                <code className="text-[11px] font-mono text-emerald-700/60 dark:text-emerald-300/50 truncate flex-1">
                                  {g.stepsFile}
                                </code>
                                {isViewableFile(g.stepsFile) && (
                                  <button
                                    type="button"
                                    onClick={() => handleViewFile(g.stepsFile!, "new")}
                                    className="opacity-0 group-hover:opacity-100 transition-opacity p-1 rounded hover:bg-emerald-100 dark:hover:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300 shrink-0"
                                    title="View step definitions"
                                    aria-label="View step definitions"
                                  >
                                    <Eye className="w-3 h-3" />
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                          <Badge variant="outline" className="border-emerald-300 text-emerald-800 dark:border-emerald-700 dark:text-emerald-200 shrink-0">
                            {g.scenarios.length}
                          </Badge>
                        </div>
                      </div>
                      <ul className="max-h-40 overflow-auto divide-y divide-emerald-100/60 dark:divide-emerald-900/40">
                        {g.scenarios.map((s, j) => (
                          <li key={j} className="px-4 py-1.5 text-xs text-emerald-900 dark:text-emerald-100 truncate">
                            <span className="text-emerald-500 dark:text-emerald-400 mr-1.5">·</span>
                            {s.title}
                            {s.id && (
                              <span className="ml-1.5 text-[10px] text-emerald-600/70 dark:text-emerald-400/60 font-mono">
                                {s.id}
                              </span>
                            )}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              newTests.length > 0 && (
                <div className="rounded-xl border border-emerald-200/70 dark:border-emerald-800/40 bg-white/70 dark:bg-slate-950/40 backdrop-blur-sm">
                  <div className="flex items-center justify-between px-4 py-2.5 border-b border-emerald-100 dark:border-emerald-900/50">
                    <div className="flex items-center gap-2">
                      <FileCode2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                      <span className="text-xs font-semibold uppercase tracking-wider text-emerald-900 dark:text-emerald-100">
                        {bddMode ? "New scenarios added" : "New specs added"}
                      </span>
                    </div>
                    <Badge variant="secondary" className="bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200">
                      {newTests.length}
                    </Badge>
                  </div>
                  <ul className="max-h-56 overflow-auto divide-y divide-emerald-100/60 dark:divide-emerald-900/40">
                    {newTests.map((t, i) => (
                      <SpecRow
                        key={i}
                        title={t.title}
                        file={t.file}
                        onView={isViewableFile(t.file) ? () => handleViewFile(t.file, "new") : undefined}
                      />
                    ))}
                  </ul>
                </div>
              )
            )}

            {/* Updated + Reused files (POMs) */}
            {(mergedUpdatedFiles.length > 0 || reusedFiles.length > 0) && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {mergedUpdatedFiles.length > 0 && (
                  <div className="rounded-xl border border-amber-200/70 dark:border-amber-800/40 bg-white/70 dark:bg-slate-950/40 backdrop-blur-sm">
                    <div className="flex items-center justify-between px-4 py-2.5 border-b border-amber-100 dark:border-amber-900/50">
                      <div className="flex items-center gap-2">
                        <FileCode2 className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                        <span className="text-xs font-semibold uppercase tracking-wider text-amber-900 dark:text-amber-100">
                          Updated files
                        </span>
                        {fixedFiles.length > 0 && (
                          <Badge variant="outline" className="border-emerald-300 text-emerald-700 dark:border-emerald-700 dark:text-emerald-300 text-[10px] gap-1">
                            <Sparkles className="w-2.5 h-2.5" />
                            +{fixedFiles.length} fixed
                          </Badge>
                        )}
                      </div>
                      <Badge variant="outline" className="border-amber-300 text-amber-800 dark:border-amber-700 dark:text-amber-200">
                        {mergedUpdatedFiles.length}
                      </Badge>
                    </div>
                    <ul className="max-h-40 overflow-auto divide-y divide-amber-100/60 dark:divide-amber-900/40">
                      {mergedUpdatedFiles.map((f, i) => {
                        const isFixedHere = appliedFiles.has(f);
                        return (
                          <li key={i} className="group px-4 py-1.5 text-[11px] font-mono text-amber-900 dark:text-amber-100 flex items-center gap-1.5">
                            {isFixedHere && (
                              <Sparkles className="w-3 h-3 text-emerald-500 shrink-0" aria-label="Patched by Apply Fixes" />
                            )}
                            <span className="truncate flex-1">{f}</span>
                            {isViewableFile(f) && (
                              <button
                                type="button"
                                onClick={() => handleViewFile(f, "updated")}
                                className="opacity-0 group-hover:opacity-100 transition-opacity p-1 rounded hover:bg-amber-100 dark:hover:bg-amber-900/40 text-amber-700 dark:text-amber-300 shrink-0"
                                title="View updated file"
                                aria-label="View updated file"
                              >
                                <Eye className="w-3 h-3" />
                              </button>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )}
                {reusedFiles.length > 0 && (
                  <div className="rounded-xl border border-sky-200/70 dark:border-sky-800/40 bg-white/70 dark:bg-slate-950/40 backdrop-blur-sm">
                    <div className="flex items-center justify-between px-4 py-2.5 border-b border-sky-100 dark:border-sky-900/50">
                      <div className="flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                        <span className="text-xs font-semibold uppercase tracking-wider text-sky-900 dark:text-sky-100">
                          Reused existing POMs
                        </span>
                      </div>
                      <Badge variant="outline" className="border-sky-300 text-sky-800 dark:border-sky-700 dark:text-sky-200">
                        {reusedFiles.length}
                      </Badge>
                    </div>
                    <ul className="max-h-40 overflow-auto divide-y divide-sky-100/60 dark:divide-sky-900/40">
                      {reusedFiles.map((r, i) => (
                        <li key={i} className="group px-4 py-2 text-xs text-sky-900 dark:text-sky-100">
                          <div className="flex items-center gap-1.5">
                            <span className="font-semibold truncate flex-1">{r.className}</span>
                            {r.relPath && isViewableFile(r.relPath) && (
                              <button
                                type="button"
                                onClick={() => handleViewFile(r.relPath, "reused")}
                                className="opacity-0 group-hover:opacity-100 transition-opacity p-1 rounded hover:bg-sky-100 dark:hover:bg-sky-900/40 text-sky-700 dark:text-sky-300 shrink-0"
                                title="View reused page object"
                                aria-label="View reused page object"
                              >
                                <Eye className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                          <div className="text-[11px] font-mono text-sky-700/80 dark:text-sky-300/70 truncate">{r.relPath}</div>
                          {r.rationale && (
                            <div className="mt-0.5 text-[11px] text-sky-700/70 dark:text-sky-300/60 italic line-clamp-2">
                              {r.rationale}
                            </div>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}

            {/* Skipped / failed breakdown */}
            {skippedTestCases.length > 0 && (
              <div className="rounded-xl border border-amber-200/70 dark:border-amber-800/40 bg-white/70 dark:bg-slate-950/40 backdrop-blur-sm">
                <div className="flex items-center justify-between px-4 py-2.5 border-b border-amber-100 dark:border-amber-900/50">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                    <span className="text-xs font-semibold uppercase tracking-wider text-amber-900 dark:text-amber-100">
                      Skipped (already automated or failed)
                    </span>
                  </div>
                  <Badge variant="outline" className="border-amber-300 text-amber-800 dark:border-amber-700 dark:text-amber-200">
                    {skippedTestCases.length}
                  </Badge>
                </div>
                <ul className="max-h-56 overflow-auto divide-y divide-amber-100/60 dark:divide-amber-900/40">
                  {skippedTestCases.map((s, i) => (
                    <li key={i} className="px-4 py-2 text-xs text-amber-900 dark:text-amber-100">
                      <div className="font-medium truncate">{s.title}</div>
                      {(s.matchedFile || (s.reason === "llm-error" && s.error)) && (
                        <div className="mt-0.5 text-[11px] text-amber-700/80 dark:text-amber-300/70 truncate font-mono">
                          {s.matchedFile && <span>→ {s.matchedFile}</span>}
                          {s.reason === "llm-error" && s.error && (
                            <span className="italic">{s.error}</span>
                          )}
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            </>
            )}
          </div>
        </div>
      ) : (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 dark:border-emerald-800/40 dark:bg-emerald-950/30 p-6">
          <div className="flex items-start gap-4">
            <div className="w-12 h-12 rounded-full bg-emerald-100 dark:bg-emerald-900/40 flex items-center justify-center shrink-0">
              <CheckCircle2 className="w-6 h-6 text-emerald-600 dark:text-emerald-400" />
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="text-lg font-semibold text-emerald-900 dark:text-emerald-100">
                Project Generated Successfully
              </h2>
              <p className="text-sm text-emerald-700 dark:text-emerald-300 mt-0.5">
                {filesCreated.length} file{filesCreated.length !== 1 ? "s" : ""} created. Download your project as a ZIP below.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Framework Health — LLM review of the existing repo (maintenance mode only). */}
      {liveReview && (
        <FrameworkHealth
          review={liveReview}
          configId={config.configId}
          originalScorecard={originalReview?.scorecard}
          onApplied={handleFrameworkApplied}
        />
      )}

      {/* Locator Health — drift detected on reused Page Objects. Hidden when empty. */}
      {Array.isArray(liveValidations) && liveValidations.length > 0 && (
        <LocatorHealth
          validations={liveValidations}
          configId={config.configId}
          onApplied={handleLocatorApplied}
        />
      )}

      {/* Config summary */}
      <div className="rounded-xl border border-border bg-card p-5 space-y-4">
        <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">
          Project Summary
        </h3>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <Tile label="Framework" value={config.framework ?? ""} />
          <Tile label="Language" value={config.language ?? ""} />
          <Tile label="Test Types" value={(config.testTypes ?? []).join(", ")} />
          <Tile label="Mode" value={config.mode ?? ""} />
        </div>
      </div>

      {/* Validation Score */}
      {validation && (
        <div className="rounded-xl border border-border bg-card p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Shield className="w-5 h-5 text-primary" />
              <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">
                Quality Validation
              </h3>
            </div>
            <span className="text-xs text-muted-foreground">
              Validated by {validation.validatedBy}
            </span>
          </div>

          {/* Score Display */}
          <div className="flex items-center gap-6">
            <div className="flex items-center gap-3">
              <div className={`w-16 h-16 rounded-full flex items-center justify-center text-2xl font-bold ${
                validation.grade === 'A' ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-400' :
                validation.grade === 'B' ? 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-400' :
                validation.grade === 'C' ? 'bg-yellow-100 text-yellow-700 dark:bg-yellow-900/40 dark:text-yellow-400' :
                'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-400'
              }`}>
                {validation.grade}
              </div>
              <div>
                <p className="text-2xl font-bold">{validation.overallScore}/100</p>
                <p className="text-xs text-muted-foreground">Overall Score</p>
              </div>
            </div>
            <div className="flex-1 hidden md:block">
              <p className="text-sm text-muted-foreground">{validation.summary}</p>
            </div>
          </div>

          {/* Category Scores */}
          <div className="space-y-2">
            <button
              onClick={() => setShowAllCategories(!showAllCategories)}
              className="flex items-center gap-1 text-xs text-primary hover:underline"
            >
              {showAllCategories ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
              {showAllCategories ? "Hide Details" : "Show Category Details"}
            </button>
            
            {showAllCategories && (
              <div className="grid grid-cols-2 md:grid-cols-5 gap-2 mt-3">
                {validation.categories.map((cat, i) => (
                  <div key={i} className="rounded-lg border border-border p-2 text-center">
                    <p className="text-xs text-muted-foreground truncate" title={cat.name}>
                      {cat.name}
                    </p>
                    <p className={`text-sm font-semibold ${
                      cat.score >= 9 ? 'text-emerald-600 dark:text-emerald-400' :
                      cat.score >= 7 ? 'text-blue-600 dark:text-blue-400' :
                      cat.score >= 5 ? 'text-yellow-600 dark:text-yellow-400' :
                      'text-red-600 dark:text-red-400'
                    }`}>
                      {cat.score}/{cat.maxScore}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Strengths & Improvements */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
            <div className="space-y-2">
              <div className="flex items-center gap-1.5">
                <Award className="w-4 h-4 text-emerald-500" />
                <p className="text-xs font-semibold text-muted-foreground uppercase">Strengths</p>
              </div>
              <ul className="space-y-1">
                {validation.strengths.slice(0, 4).map((s, i) => (
                  <li key={i} className="text-xs text-muted-foreground flex items-start gap-1.5">
                    <span className="text-emerald-500 mt-0.5">✓</span>
                    <span>{s}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div className="space-y-2">
              <div className="flex items-center gap-1.5">
                <TrendingUp className="w-4 h-4 text-blue-500" />
                <p className="text-xs font-semibold text-muted-foreground uppercase">Improvements</p>
              </div>
              <ul className="space-y-1">
                {validation.improvements.slice(0, 4).map((s, i) => (
                  <li key={i} className="text-xs text-muted-foreground flex items-start gap-1.5">
                    <span className="text-blue-500 mt-0.5">→</span>
                    <span>{s}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      )}

      {/* Generated Files & Traceability — Tabbed View */}
      {(() => {
        // Build traceability mapping from filesCreated
        const testScriptPatterns = [
          /(?:^|\/)tests\/(.+?)\.spec\.\w+$/,
          /(?:^|\/)tests\/(.+?)\.test\.\w+$/,
          /(?:^|\/)cypress\/e2e\/(.+?)\.cy\.\w+$/,
          /(?:^|\/)features\/(.+?)\.feature$/,
        ];
        const stepDefPattern = /(?:^|\/)features\/step-definitions\/(.+?)\.steps\.\w+$/;
        const slugMap = new Map<string, { scriptFile?: string; featureFile?: string; stepDefFile?: string }>();

        for (const fp of filesCreated) {
          const relative = fp.replace(projectPath, "").replace(/^[\\/]/, "");
          for (const pat of testScriptPatterns) {
            const m = relative.match(pat);
            if (m) {
              const slug = m[1];
              const entry = slugMap.get(slug) || {};
              if (relative.endsWith(".feature")) { entry.featureFile = relative; } else { entry.scriptFile = relative; }
              slugMap.set(slug, entry);
              break;
            }
          }
          const stepM = relative.match(stepDefPattern);
          if (stepM) {
            const slug = stepM[1];
            const entry = slugMap.get(slug) || {};
            entry.stepDefFile = relative;
            slugMap.set(slug, entry);
          }
        }

        function slugToTitle(slug: string): string {
          const tcMatch = slug.match(/^(tc)-?(\d+)$/i);
          if (tcMatch) return `TC-${tcMatch[2].padStart(3, "0")}`;
          return slug.split(/[-_]/).map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
        }

        // Hide synthetic / shared-helper slugs that don't correspond to a real
        // test case. `common` is the BDD shared step-definitions file
        // (common.steps.ts / CommonSteps.java) emitted to avoid Cucumber's
        // "Ambiguous step" errors — it belongs to every feature, not one test
        // case. `sample` is the demo file scaffolded into fresh frameworks.
        const HIDDEN_TRACEABILITY_SLUGS = new Set(["common", "sample"]);
        const filteredMappings = Array.from(slugMap.entries())
          .filter(([slug]) => {
            const lower = slug.toLowerCase();
            if (HIDDEN_TRACEABILITY_SLUGS.has(lower)) return false;
            if (lower.includes("sample")) return false;
            return true;
          })
          .map(([slug, entry]) => ({ slug, ...entry }));

        const hasTraceability = filteredMappings.length > 0;

        return (
          <div className="rounded-xl border border-border bg-card overflow-hidden">
            {/* Tab Headers */}
            <div className="flex border-b border-border bg-muted/30">
              <button
                onClick={() => setFilesTab("files")}
                className={cn(
                  "flex items-center gap-2 px-5 py-3 text-sm font-medium transition-colors relative",
                  filesTab === "files"
                    ? "text-foreground"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                <FolderOpen className="w-4 h-4" />
                Generated Files
                <span className="text-xs text-muted-foreground">({filesCreated.length})</span>
                {filesTab === "files" && <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-primary" />}
              </button>
              {hasTraceability && (
                <button
                  onClick={() => setFilesTab("traceability")}
                  className={cn(
                    "flex items-center gap-2 px-5 py-3 text-sm font-medium transition-colors relative",
                    filesTab === "traceability"
                      ? "text-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  <GitBranch className="w-4 h-4" />
                  Test Case → Script Traceability
                  <span className="text-xs text-muted-foreground">({filteredMappings.length})</span>
                  {filesTab === "traceability" && <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-primary" />}
                </button>
              )}
              {/* Test Flows tab — only when an App URL is configured (preview
                  requires a live target). Hidden for API-only / framework-only
                  generations where no flows can be walked. Accept `url` too
                  for back-compat with older generator output that exposes the
                  app URL under that key. */}
              {(config as { appUrl?: string; locatorAppUrl?: string; url?: string } | undefined)?.appUrl ||
              (config as { appUrl?: string; locatorAppUrl?: string; url?: string } | undefined)?.locatorAppUrl ||
              (config as { appUrl?: string; locatorAppUrl?: string; url?: string } | undefined)?.url ? (
                <button
                  onClick={() => setFilesTab("flows")}
                  className={cn(
                    "flex items-center gap-2 px-5 py-3 text-sm font-medium transition-colors relative",
                    filesTab === "flows"
                      ? "text-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  <Film className="w-4 h-4" />
                  Test Flows
                  {filesTab === "flows" && <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-primary" />}
                </button>
              ) : null}
            </div>

            {/* Tab Content */}
            <div className="p-5">
              {filesTab === "files" && (
                <div className="divide-y divide-border rounded-lg border border-border overflow-hidden max-h-[480px] overflow-y-auto">
                  {filesCreated.map((filePath, i) => {
                    const relative = filePath.replace(projectPath, "").replace(/^[\\/]/, "");
                    const canView = isViewableFile(filePath);
                    // Decide whether this entry is new vs. an existing file
                    // we modified, so the preview gutter reflects reality.
                    const fileChangeType: ChangeType = mergedUpdatedFiles.includes(relative)
                      || mergedUpdatedFiles.includes(filePath)
                      ? "updated"
                      : "new";
                    return (
                      <div
                        key={i}
                        className="flex items-center gap-2 px-3 py-2 bg-background hover:bg-muted/50 transition-colors group"
                      >
                        <FileCode2 className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                        <code className="text-xs font-mono text-foreground truncate flex-1">
                          {relative || filePath}
                        </code>
                        <span
                          className={
                            "px-1.5 py-0.5 rounded text-[9px] font-semibold uppercase tracking-wide shrink-0 " +
                            (fileChangeType === "new"
                              ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                              : "bg-amber-500/15 text-amber-700 dark:text-amber-300")
                          }
                        >
                          {fileChangeType === "new" ? "+ new" : "~ updated"}
                        </span>
                        {canView && (
                          <button
                            onClick={() => handleViewFile(filePath, fileChangeType)}
                            className="opacity-0 group-hover:opacity-100 transition-opacity p-1 rounded hover:bg-primary/10 text-muted-foreground hover:text-primary"
                            title="View file content"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {filesTab === "traceability" && hasTraceability && (
                <div className="overflow-x-auto max-h-[480px] overflow-y-auto rounded-lg border border-border">
                  <table className="w-full text-sm">
                    <thead className="sticky top-0 bg-muted/50 backdrop-blur-sm z-10">
                      <tr className="border-b border-border">
                        <th className="text-left py-2 px-3 text-xs font-semibold text-muted-foreground uppercase tracking-wide">Test Case</th>
                        <th className="text-left py-2 px-3 text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                          {config.bddEnabled ? "Feature File" : "Test Script"}
                        </th>
                        {config.bddEnabled && (
                          <th className="text-left py-2 px-3 text-xs font-semibold text-muted-foreground uppercase tracking-wide">Step Definitions</th>
                        )}
                        <th className="text-center py-2 px-3 text-xs font-semibold text-muted-foreground uppercase tracking-wide w-16">View</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {filteredMappings.map((mapping, i) => {
                        const primaryFile = config.bddEnabled
                          ? (mapping.featureFile || mapping.scriptFile)
                          : (mapping.scriptFile || mapping.featureFile);
                        return (
                          <tr key={i} className="hover:bg-muted/30 transition-colors">
                            <td className="py-2.5 px-3">
                              <div className="flex items-center gap-2">
                                <FileText className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                                <span className="font-medium text-foreground">{slugToTitle(mapping.slug)}</span>
                              </div>
                            </td>
                            <td className="py-2.5 px-3">
                              {primaryFile ? (
                                <code className="text-xs font-mono text-muted-foreground">{primaryFile}</code>
                              ) : (
                                <span className="text-xs text-muted-foreground italic">—</span>
                              )}
                            </td>
                            {config.bddEnabled && (
                              <td className="py-2.5 px-3">
                                {mapping.stepDefFile ? (
                                  <code className="text-xs font-mono text-muted-foreground">{mapping.stepDefFile}</code>
                                ) : (
                                  <span className="text-xs text-muted-foreground italic">—</span>
                                )}
                              </td>
                            )}
                            <td className="py-2.5 px-3 text-center">
                              {primaryFile && isViewableFile(primaryFile) && (
                                <button
                                  onClick={() => handleViewFile(primaryFile)}
                                  className="p-1 rounded hover:bg-primary/10 text-muted-foreground hover:text-primary transition-colors inline-flex"
                                  title="View file content"
                                >
                                  <Eye className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              {filesTab === "flows" && config.configId && (
                <TestFlowsTab
                  configId={config.configId}
                  appUrl={
                    (config as { appUrl?: string; locatorAppUrl?: string; url?: string } | undefined)?.appUrl ||
                    (config as { appUrl?: string; locatorAppUrl?: string; url?: string } | undefined)?.locatorAppUrl ||
                    (config as { appUrl?: string; locatorAppUrl?: string; url?: string } | undefined)?.url
                  }
                  autoStart={
                    (config as { flowPreview?: { autoStart?: boolean; enabled?: boolean } } | undefined)?.flowPreview?.enabled === true &&
                    (config as { flowPreview?: { autoStart?: boolean; enabled?: boolean } } | undefined)?.flowPreview?.autoStart !== false
                  }
                />
              )}
            </div>
          </div>
        );
      })()}

      {/* File Preview Modal */}
      {previewFile && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
          <div className="bg-card border border-border rounded-xl shadow-2xl w-full max-w-4xl max-h-[80vh] flex flex-col overflow-hidden">
            {/* Modal Header */}
            <div className="flex items-center justify-between px-4 py-3 border-b border-border bg-muted/30">
              <div className="flex items-center gap-2 min-w-0">
                <FileCode2 className="w-4 h-4 text-primary shrink-0" />
                <code className="text-sm font-mono text-foreground truncate">
                  {previewFile.replace(projectPath, "").replace(/^[\\/]/, "")}
                </code>
                <span className="px-2 py-0.5 rounded text-[10px] font-medium bg-primary/10 text-primary uppercase">
                  {previewLanguage}
                </span>
                <span
                  className={
                    "px-2 py-0.5 rounded text-[10px] font-semibold uppercase " +
                    (previewChangeType === "new"
                      ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                      : previewChangeType === "updated"
                        ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                        : "bg-sky-500/15 text-sky-700 dark:text-sky-300")
                  }
                  title={
                    previewChangeType === "new"
                      ? "Newly created file — every line is an addition"
                      : previewChangeType === "updated"
                        ? "Modified in place — original content is not retained server-side, so all lines are marked as changes"
                        : "Reused from the existing framework — unchanged"
                  }
                >
                  {previewChangeType === "new"
                    ? "+ New"
                    : previewChangeType === "updated"
                      ? "~ Updated"
                      : "= Reused"}
                </span>
              </div>
              <div className="flex items-center gap-1">
                <button
                  onClick={handleCopyContent}
                  className="p-1.5 rounded-lg hover:bg-muted transition-colors text-muted-foreground hover:text-foreground"
                  title={copied ? "Copied!" : "Copy to clipboard"}
                >
                  {copied ? <Check className="w-4 h-4 text-emerald-500" /> : <Copy className="w-4 h-4" />}
                </button>
                <button
                  onClick={() => setPreviewFile(null)}
                  className="p-1.5 rounded-lg hover:bg-muted transition-colors text-muted-foreground hover:text-foreground"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            
            {/* Modal Body with Syntax Highlighting */}
            <div className="flex-1 overflow-auto bg-[#1e1e1e]">
              {previewLoading ? (
                <div className="flex items-center justify-center py-12">
                  <Loader2 className="w-6 h-6 animate-spin text-primary" />
                  <span className="ml-2 text-sm text-gray-400">Loading file content...</span>
                </div>
              ) : previewError ? (
                <div className="flex items-center justify-center py-12 text-red-400">
                  <span className="text-sm">{previewError}</span>
                </div>
              ) : previewContent ? (
                <Highlight
                  theme={themes.vsDark}
                  code={previewContent}
                  language={previewLanguage}
                >
                  {({ className, style, tokens, getLineProps, getTokenProps }) => {
                    // Gutter marker + line tint per change type.
                    // For "updated" files we don't have the pre-modification
                    // content on the server, so every line is conservatively
                    // marked as a change to make the modification obvious.
                    const marker =
                      previewChangeType === "new"
                        ? "+"
                        : previewChangeType === "updated"
                          ? "~"
                          : " ";
                    const markerClass =
                      previewChangeType === "new"
                        ? "text-emerald-400"
                        : previewChangeType === "updated"
                          ? "text-amber-400"
                          : "text-gray-500";
                    const rowBgClass =
                      previewChangeType === "new"
                        ? "bg-emerald-500/[0.08]"
                        : previewChangeType === "updated"
                          ? "bg-amber-500/[0.08]"
                          : "";
                    return (
                      <pre
                        className={`${className} text-sm font-mono leading-relaxed p-4 overflow-auto`}
                        style={{ ...style, margin: 0, background: 'transparent' }}
                      >
                        {tokens.map((line, i) => {
                          const { key: _, ...lineProps } = getLineProps({ line, key: i });
                          return (
                            <div key={i} {...lineProps} className={`table-row ${rowBgClass}`}>
                              <span className={`table-cell pr-2 text-center select-none text-xs w-[2ch] ${markerClass}`}>
                                {marker}
                              </span>
                              <span className="table-cell pr-4 text-right text-gray-500 select-none text-xs w-[3ch]">
                                {i + 1}
                              </span>
                              <span className="table-cell">
                                {line.map((token, tokenIndex) => {
                                  const { key: _, ...tokenProps } = getTokenProps({ token, key: tokenIndex });
                                  return <span key={tokenIndex} {...tokenProps} />;
                                })}
                              </span>
                            </div>
                          );
                        })}
                      </pre>
                    );
                  }}
                </Highlight>
              ) : (
                <div className="flex items-center justify-center py-12 text-gray-400">
                  <span className="text-sm">(Empty file)</span>
                </div>
              )}
            </div>
            
            {/* Modal Footer */}
            <div className="flex items-center justify-between px-4 py-3 border-t border-border bg-muted/30">
              <span className="text-xs text-muted-foreground">
                {previewContent.split('\n').length} lines
                {previewChangeType === "updated" && (
                  <span className="ml-2 italic text-amber-600 dark:text-amber-400">
                    · original content not retained; all lines marked as modified
                  </span>
                )}
              </span>
              <Button variant="outline" size="sm" onClick={() => setPreviewFile(null)}>
                Close
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Download error */}
      {downloadError && (
        <div className="rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">
          {downloadError}
        </div>
      )}

      {/* Actions */}
      <div className="flex flex-col sm:flex-row gap-3">
        <Button
          className="flex-1"
          onClick={handleDownload}
          disabled={downloading}
        >
          {downloading ? (
            <Loader2 className="w-4 h-4 mr-2 animate-spin" />
          ) : (
            <Download className="w-4 h-4 mr-2" />
          )}
          {downloading ? "Preparing ZIP…" : "Download ZIP"}
        </Button>
        <Button
          variant="outline"
          className="flex-1"
          onClick={() => setPushDialogOpen(true)}
          disabled={!config.configId}
        >
          <GitBranch className="w-4 h-4 mr-2" />
          Push to Repository
        </Button>
        <Button variant="outline" className="flex-1" onClick={onReset}>
          Generate Another Project
        </Button>
      </div>

      {config.configId && (() => {
        // Prefer explicit pushPrefill (passed by the parent, which uses the
        // live ProjectConfig). Fall back to deriving from the result.config
        // snapshot persisted with the run — this covers historical run
        // re-opens where the workspace-level config was reset.
        const effective = pushPrefill ?? derivePushPrefill(config as Parameters<typeof derivePushPrefill>[0]);
        return (
          <PushToRepoDialog
            open={pushDialogOpen}
            onOpenChange={setPushDialogOpen}
            configId={config.configId}
            baseUrl={BASE_URL}
            defaultCommitMessage={defaultCommitMessage}
            prefillProvider={effective?.provider}
            prefillUrl={effective?.url}
            prefillBranch={effective?.branch}
            prefillToken={effective?.token}
          />
        );
      })()}

      {/* Pipeline Complete Action - only show for latest run, not historical */}
      {pipelineContext && (
        <div className="rounded-xl border border-primary/20 bg-primary/5 p-5">
          <div className="flex items-center justify-between gap-4">
            {/* For historical runs (not latest), only show "Back to Pipeline" */}
            {isViewingResults && pipelineContext.isLatestRun === false ? (
              <>
                <div>
                  <h3 className="font-medium text-muted-foreground">Historical Run</h3>
                  <p className="text-sm text-muted-foreground mt-0.5">
                    This is a previous execution. View the generated files from this run.
                  </p>
                </div>
                <Button
                  variant="outline"
                  onClick={() => router.push(backUrl)}
                  className="gap-2 shrink-0"
                >
                  <ArrowRight className="w-4 h-4" />
                  Back to Pipeline
                </Button>
              </>
            ) : (() => {
              // Find the next agent in this pipeline (could be Test Execution, etc.)
              const nextId = getNextAgentInPipeline(
                pipelineContext.pipelineAgentIds,
                pipelineAgentId,
              );
              if (nextId) {
                const nextName = getAgentDisplayName(nextId).replace(/\n/g, " ");
                return (
                  <>
                    <div>
                      <h3 className="font-medium text-primary">Ready for {nextName}?</h3>
                      <p className="text-sm text-muted-foreground mt-0.5">
                        Validate this generation and continue to {nextName}.
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <Button
                        variant="outline"
                        onClick={() => {
                          validateOutput(pipelineAgentId, selectedRunId ?? undefined);
                          router.push(backUrl);
                        }}
                        className="gap-2"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        Save &amp; Return
                      </Button>
                      <Button
                        onClick={() => {
                          validateOutput(pipelineAgentId, selectedRunId ?? undefined);
                          sessionStorage.setItem("pipelineContext", JSON.stringify({
                            projectId: pipelineContext.projectId,
                            projectName: pipelineContext.projectName,
                            pipelineId: pipelineContext.pipelineId,
                            pipelineName: pipelineContext.pipelineName,
                            humanInLoop: pipelineContext.humanInLoop,
                            pipelineRunId: pipelineContext.pipelineRunId,
                            previousRunId: selectedRunId ?? undefined,
                            pipelineAgentIds: pipelineContext.pipelineAgentIds,
                          }));
                          router.push(resolveAgentRoute(nextId));
                        }}
                        className="gap-2"
                      >
                        <ArrowRight className="w-4 h-4" />
                        Validate &amp; Continue to {nextName}
                      </Button>
                    </div>
                  </>
                );
              }
              // No next agent — this is the last agent in the pipeline
              return (
                <>
                  <div>
                    <h3 className="font-medium text-primary">Pipeline Complete!</h3>
                    <p className="text-sm text-muted-foreground mt-0.5">
                      Mark this generation as validated and return to your project to see the full pipeline status.
                    </p>
                  </div>
                  <Button
                    onClick={() => {
                      // Mark as validated (pass runId for historical runs)
                      validateOutput(pipelineAgentId, selectedRunId ?? undefined);
                      completePipeline();
                      // Navigate back to pipeline/project
                      router.push(backUrl);
                    }}
                    className="gap-2 shrink-0"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    Mark Complete
                    <ArrowRight className="w-4 h-4" />
                  </Button>
                </>
              );
            })()}
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Apply-Fix score recomputation ───────────────────────────────────────────
// When findings are remediated we recompute the scorecard optimistically based
// on how much of the original "issue weight" remains in each axis. A full
// remediation lifts an axis to 100; partial fixes interpolate linearly.
const CATEGORY_TO_AXIS: Record<FindingCategory, "standardization" | "bestPractices" | "deadCode" | "duplication"> = {
  "standardization": "standardization",
  "best-practice": "bestPractices",
  "unused-code": "deadCode",
  "duplication": "duplication",
  "anti-pattern": "bestPractices",
  "maintainability": "bestPractices",
};
const SEVERITY_WEIGHT: Record<"critical" | "warning" | "info", number> = { critical: 4, warning: 2, info: 1 };

function weighByAxis(findings: FrameworkFinding[]): Record<string, number> {
  const w: Record<string, number> = { standardization: 0, bestPractices: 0, deadCode: 0, duplication: 0 };
  for (const f of findings) {
    const axis = CATEGORY_TO_AXIS[f.category];
    if (axis) w[axis] = (w[axis] ?? 0) + (SEVERITY_WEIGHT[f.severity] ?? 1);
  }
  return w;
}

function recomputeReview(original: FrameworkReview, remaining: FrameworkFinding[]): FrameworkReview {
  const orig = original.scorecard;
  const origW = weighByAxis(original.findings);
  const curW = weighByAxis(remaining);
  const bump = (axis: "standardization" | "bestPractices" | "deadCode" | "duplication"): number => {
    const ow = origW[axis] ?? 0;
    const cw = curW[axis] ?? 0;
    if (ow === 0) return orig[axis];
    const fractionFixed = Math.max(0, Math.min(1, 1 - cw / ow));
    return Math.round(orig[axis] + fractionFixed * (100 - orig[axis]));
  };
  const std = bump("standardization");
  const bp = bump("bestPractices");
  const dc = bump("deadCode");
  const dup = bump("duplication");
  const overall = Math.round((std + bp + dc + dup) / 4);
  const grade: "A" | "B" | "C" | "D" =
    overall >= 90 ? "A" : overall >= 75 ? "B" : overall >= 60 ? "C" : "D";
  return {
    ...original,
    scorecard: { standardization: std, bestPractices: bp, deadCode: dc, duplication: dup, overall, grade },
    findings: remaining,
  };
}

function Tile({ label, value }: { label: string; value: string }) {
  return (
    <div className="space-y-1">
      <p className="text-xs text-muted-foreground uppercase tracking-wide font-medium">
        {label}
      </p>
      <p className="text-sm font-semibold">{value}</p>
    </div>
  );
}

type MetricTone = "success" | "info" | "danger" | "muted" | "neutral";

function MetricTile({
  label,
  value,
  tone,
  icon,
}: {
  label: string;
  value: number;
  tone: MetricTone;
  icon: React.ReactNode;
}) {
  const toneStyles: Record<MetricTone, { wrap: string; icon: string; value: string; label: string }> = {
    success: {
      wrap: "border-emerald-200/80 dark:border-emerald-800/50 bg-white/70 dark:bg-slate-950/40",
      icon: "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-300",
      value: "text-emerald-900 dark:text-emerald-50",
      label: "text-emerald-700/80 dark:text-emerald-300/80",
    },
    info: {
      wrap: "border-blue-200/80 dark:border-blue-800/50 bg-white/70 dark:bg-slate-950/40",
      icon: "bg-blue-100 text-blue-700 dark:bg-blue-900/50 dark:text-blue-300",
      value: "text-blue-900 dark:text-blue-50",
      label: "text-blue-700/80 dark:text-blue-300/80",
    },
    danger: {
      wrap: "border-rose-200/80 dark:border-rose-800/50 bg-white/70 dark:bg-slate-950/40",
      icon: "bg-rose-100 text-rose-700 dark:bg-rose-900/50 dark:text-rose-300",
      value: "text-rose-900 dark:text-rose-50",
      label: "text-rose-700/80 dark:text-rose-300/80",
    },
    muted: {
      wrap: "border-slate-200/80 dark:border-slate-700/50 bg-white/60 dark:bg-slate-950/30",
      icon: "bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400",
      value: "text-slate-700 dark:text-slate-300",
      label: "text-slate-500 dark:text-slate-400",
    },
    neutral: {
      wrap: "border-slate-200/80 dark:border-slate-700/50 bg-white/70 dark:bg-slate-950/40",
      icon: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300",
      value: "text-slate-900 dark:text-slate-50",
      label: "text-slate-600 dark:text-slate-400",
    },
  };
  const s = toneStyles[tone];
  return (
    <div className={cn("flex items-center gap-3 rounded-xl border px-3.5 py-2.5", s.wrap)}>
      <div className={cn("w-8 h-8 rounded-lg flex items-center justify-center shrink-0", s.icon)}>
        {icon}
      </div>
      <div className="min-w-0">
        <p className={cn("text-[10px] font-semibold uppercase tracking-wider", s.label)}>{label}</p>
        <p className={cn("text-lg font-bold leading-tight tabular-nums", s.value)}>{value}</p>
      </div>
    </div>
  );
}

function SpecRow({ title, file, onView }: { title: string; file: string; onView?: () => void }) {
  const [copied, setCopied] = useState(false);
  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(file);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard unavailable */
    }
  };
  return (
    <li className="group flex items-center gap-2 px-4 py-2 hover:bg-emerald-50/60 dark:hover:bg-emerald-950/20 transition-colors">
      <FileCode2 className="w-3.5 h-3.5 text-emerald-600/70 dark:text-emerald-400/70 shrink-0" />
      <div className="min-w-0 flex-1">
        <div className="text-xs font-medium text-emerald-900 dark:text-emerald-100 truncate">
          {title}
        </div>
        <div className="text-[11px] font-mono text-emerald-700/70 dark:text-emerald-300/70 truncate">
          {file}
        </div>
      </div>
      {onView && (
        <button
          type="button"
          onClick={onView}
          className="opacity-0 group-hover:opacity-100 transition-opacity p-1 rounded hover:bg-emerald-100 dark:hover:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300"
          title="View file content"
          aria-label="View file content"
        >
          <Eye className="w-3.5 h-3.5" />
        </button>
      )}
      <button
        type="button"
        onClick={handleCopy}
        className="opacity-0 group-hover:opacity-100 transition-opacity p-1 rounded hover:bg-emerald-100 dark:hover:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300"
        title="Copy file path"
        aria-label="Copy file path"
      >
        {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
      </button>
    </li>
  );
}
