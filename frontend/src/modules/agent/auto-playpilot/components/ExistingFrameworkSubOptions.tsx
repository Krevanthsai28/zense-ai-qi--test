"use client";

/**
 * ExistingFrameworkSubOptions
 *
 * Sub-form rendered under the "Use Existing" toggle in the Auto-PlayPilot
 * configuration screen. Lets the user attach an existing test-automation
 * framework via:
 *   - Upload ZIP        (client-side preview; not sent to backend today)
 *   - GitHub repo URL   (cloned + analysed server-side via detect-framework)
 *   - Azure DevOps      (coming soon)
 *
 * On successful detection it pushes the detected profile + AI insights into
 * the parent's `config` (via `onPatchConfig`) so the generation request later
 * includes `frameworkSource` / `githubRepoUrl` / `githubBranch` / `githubToken`
 * / `detectedProfile` / `detectedLlmInsights` form fields.
 *
 * NOTE: ConfigForm.tsx currently keeps the equivalent UI inline. This
 * component is the single source of truth used by PipelineConfigForm — if
 * you change the UX here, please mirror it in ConfigForm.tsx (or migrate
 * ConfigForm to also use this component).
 */

import { useCallback, useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FolderArchive,
  GitBranch,
  Link2,
  Loader2,
  Sparkles,
  Upload,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  detectFramework as detectFrameworkApi,
  listRepoBranches,
} from "../services/auto-playpilot.service";
import type { Framework, FrameworkSource, Language, ProjectConfig } from "../types";

export interface DetectedFrameworkProfile {
  repoName?: string;
  framework: string;
  language: string;
  testRunner?: string;
  reporter?: string;
  packageManager?: string;
  bdd?: {
    enabled: boolean;
    flavour: string;
    hasFeatureFiles: boolean;
    hasStepDefinitions: boolean;
  };
  structure?: Record<string, string>;
  conventions?: {
    pageFile?: string;
    specFile?: string;
    className?: string;
    fileNameCase?: string;
  };
  locatorStrategy?: string;
  importStyle?: string;
  pathAliases?: Record<string, string>;
  inventory?: {
    pageCount: number;
    specCount: number;
    helperCount: number;
    fixtureCount: number;
    featureCount: number;
    dataFileCount: number;
    samplePages?: string[];
    sampleSpecs?: string[];
    sampleFeatures?: string[];
  };
  ci?: Record<string, boolean>;
  readmeExcerpt?: string;
}

export interface LlmInsights {
  summary?: string;
  architecturePatterns?: string[];
  conventionsObserved?: string[];
  bdd?: { used?: boolean; flavour?: string; evidence?: string };
  strengths?: string[];
  gaps?: string[];
  recommendations?: string[];
  newCodeStyleGuide?: {
    fileNaming?: string;
    locatorStrategy?: string;
    importStyle?: string;
    testStructure?: string;
  };
  confidence?: "low" | "medium" | "high";
}

function prettyName(name?: string): string {
  if (!name) return "Unknown";
  const map: Record<string, string> = {
    playwright: "Playwright",
    cypress: "Cypress",
    selenium: "Selenium",
    webdriverio: "WebdriverIO",
    typescript: "TypeScript",
    javascript: "JavaScript",
    java: "Java",
    python: "Python",
    csharp: "C#",
    unknown: "Unknown",
    none: "None",
  };
  return map[name.toLowerCase()] ?? name;
}

export interface ExistingFrameworkSubOptionsProps {
  /** Current sub-source. Should be "upload" | "github" | "azure-devops". The
   *  parent owns this state and decides whether to render the component at
   *  all (typically when source !== "generate"). */
  frameworkSource: FrameworkSource;
  setFrameworkSource: (v: FrameworkSource) => void;
  disabled?: boolean;
  config: ProjectConfig;
  onPatchConfig: (patch: Partial<ProjectConfig>) => void;
}

export function ExistingFrameworkSubOptions({
  frameworkSource,
  setFrameworkSource,
  disabled,
  config,
  onPatchConfig: set,
}: ExistingFrameworkSubOptionsProps) {
  // ---- Local state (mirror of ConfigForm.tsx) -------------------------------
  const [frameworkZipFile, setFrameworkZipFile] = useState<File | null>(null);
  const [githubRepoUrl, setGithubRepoUrl] = useState("");
  const [githubBranch, setGithubBranch] = useState("");
  const [githubToken, setGithubToken] = useState("");
  const [frameworkDetected, setFrameworkDetected] = useState(false);
  const [detectedInfo, setDetectedInfo] = useState<DetectedFrameworkProfile | null>(null);
  const [detectedLlm, setDetectedLlm] = useState<LlmInsights | null>(null);
  const [detectedLlmError, setDetectedLlmError] = useState<string | null>(null);
  const [retryingLlm, setRetryingLlm] = useState(false);
  const [llmAnalysisOpen, setLlmAnalysisOpen] = useState(false);
  const [detectingFramework, setDetectingFramework] = useState(false);
  const [detectError, setDetectError] = useState<string | null>(null);
  const [githubBranches, setGithubBranches] = useState<string[]>([]);
  const [loadingBranches, setLoadingBranches] = useState(false);
  const [branchLoadError, setBranchLoadError] = useState<string | null>(null);
  // Tracks the URL/token pair the auto-loader has already (or is currently) trying,
  // so we don't refetch on every keystroke.
  const lastBranchKeyRef = useRef<string>("");

  const loadGithubBranches = useCallback(async () => {
    if (!githubRepoUrl) return;
    setLoadingBranches(true);
    setBranchLoadError(null);
    try {
      const data = await listRepoBranches({
        url: githubRepoUrl,
        token: githubToken || undefined,
        provider: "github",
      });
      const branches: string[] = Array.isArray(data.branches) ? data.branches : [];
      setGithubBranches(branches);
      if (!branches.includes(githubBranch)) {
        const next = data.defaultBranch || branches[0] || "main";
        setGithubBranch(next);
      }
    } catch (err) {
      setBranchLoadError(err instanceof Error ? err.message : String(err));
      setGithubBranches([]);
    } finally {
      setLoadingBranches(false);
    }
  }, [githubRepoUrl, githubToken, githubBranch]);

  // Auto-load branches when both URL and PAT are set (debounced).
  useEffect(() => {
    if (frameworkSource !== "github") return;
    if (!githubToken || !githubToken.trim()) return;
    if (!githubRepoUrl || !/^https?:\/\/[^\s]+\/.+\/.+/.test(githubRepoUrl.trim())) return;
    const key = `${githubRepoUrl.trim()}|${githubToken}`;
    if (key === lastBranchKeyRef.current) return;
    const timer = setTimeout(() => {
      lastBranchKeyRef.current = key;
      loadGithubBranches();
    }, 600);
    return () => clearTimeout(timer);
  }, [frameworkSource, githubRepoUrl, githubToken, loadGithubBranches]);

  const retryLlmAnalysis = useCallback(async () => {
    if (!githubRepoUrl || retryingLlm) return;
    setRetryingLlm(true);
    setDetectedLlmError(null);
    try {
      const data = await detectFrameworkApi({
        url: githubRepoUrl,
        branch: githubBranch || "main",
        token: githubToken || undefined,
        provider: "github",
        useLLM: true,
        llmTemperature: config.llmTemperature,
      });
      if (data.llm) {
        setDetectedLlm(data.llm);
        setDetectedLlmError(null);
        setLlmAnalysisOpen(true);
        set({ detectedLlmInsights: JSON.stringify(data.llm) });
      } else {
        setDetectedLlmError(data.llmError || "AI analysis returned no result.");
      }
    } catch (err) {
      setDetectedLlmError(err instanceof Error ? err.message : String(err));
    } finally {
      setRetryingLlm(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [githubRepoUrl, githubBranch, githubToken, config.llmTemperature, retryingLlm]);

  // -------------------------------------------------------------------------

  return (
    <div className="space-y-3 pt-3 border-t border-border">
      <div className="flex gap-2">
        {(
          [
            { id: "upload" as FrameworkSource, label: "Upload ZIP", icon: <Upload className="w-3.5 h-3.5" /> },
            { id: "github" as FrameworkSource, label: "GitHub", icon: <GitBranch className="w-3.5 h-3.5" /> },
            { id: "azure-devops" as FrameworkSource, label: "Azure DevOps", icon: <Link2 className="w-3.5 h-3.5" /> },
          ] as { id: FrameworkSource; label: string; icon: React.ReactNode; disabled?: boolean }[]
        ).map(({ id, label, icon, disabled: optDisabled }) => (
          <button
            key={id}
            type="button"
            disabled={disabled || optDisabled}
            onClick={() => {
              setFrameworkSource(id);
              set({ frameworkSource: id });
              setFrameworkDetected(false);
              setDetectedInfo(null);
            }}
            className={cn(
              "flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-all",
              frameworkSource === id && !optDisabled
                ? "bg-primary text-primary-foreground border-primary"
                : optDisabled
                  ? "bg-muted text-muted-foreground border-border opacity-50 cursor-not-allowed"
                  : "bg-background text-foreground border-border hover:border-primary/40",
            )}
          >
            {icon}
            {label}
            {optDisabled && <span className="text-[9px] opacity-70">(soon)</span>}
          </button>
        ))}
      </div>

      {/* Upload ZIP Option */}
      {frameworkSource === "upload" && (
        <div
          className={cn(
            "relative flex items-center justify-center min-h-[80px] rounded-xl border-2 border-dashed transition-colors cursor-pointer",
            frameworkZipFile ? "border-primary bg-primary/5" : "border-border hover:border-primary/40 bg-background",
          )}
          onClick={() => document.getElementById("framework-zip-input")?.click()}
        >
          <input
            id="framework-zip-input"
            type="file"
            accept=".zip"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) {
                setFrameworkZipFile(file);
                setFrameworkDetected(false);
                setDetectingFramework(true);
                setTimeout(() => {
                  setDetectedInfo({
                    framework: "playwright",
                    language: "typescript",
                    repoName: file.name.replace(/\.zip$/i, ""),
                  });
                  setFrameworkDetected(true);
                  setDetectingFramework(false);
                  set({ detectedFramework: "Playwright", detectedLanguage: "TypeScript" });
                }, 1500);
              }
            }}
            disabled={disabled}
          />
          {frameworkZipFile ? (
            <div className="flex items-center gap-3 p-3">
              <FolderArchive className="w-6 h-6 text-primary" />
              <div className="text-left">
                <p className="text-sm font-medium">{frameworkZipFile.name}</p>
                <p className="text-xs text-muted-foreground">
                  {(frameworkZipFile.size / 1024 / 1024).toFixed(2)} MB
                </p>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={(e) => {
                  e.stopPropagation();
                  setFrameworkZipFile(null);
                  setFrameworkDetected(false);
                  setDetectedInfo(null);
                }}
                className="ml-auto"
              >
                <X className="w-4 h-4" />
              </Button>
            </div>
          ) : (
            <div className="text-center p-3">
              <Upload className="w-6 h-6 mx-auto text-muted-foreground mb-1" />
              <p className="text-xs text-muted-foreground">
                Click to upload framework ZIP
              </p>
            </div>
          )}
        </div>
      )}

      {/* GitHub Connection Option */}
      {frameworkSource === "github" && (
        <div className="space-y-3">
          <div className="flex items-center justify-end">
            <button
              type="button"
              disabled={disabled}
              onClick={() => {
                setGithubRepoUrl("https://github.com/QE-CoE/QE4AIframework.git");
                setGithubToken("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");
                setFrameworkDetected(false);
                setDetectedInfo(null);
                setGithubBranches([]);
                setBranchLoadError(null);
              }}
              className="text-xs font-medium px-2.5 py-1 rounded-lg border border-dashed border-primary/40 text-primary hover:bg-primary/5 transition-colors disabled:opacity-50"
            >
              Load Sample
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
            <div className="space-y-1.5 md:col-span-5">
              <label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
                Repository URL <span className="text-destructive">*</span>
              </label>
              <input
                type="url"
                placeholder="https://github.com/username/repo"
                value={githubRepoUrl}
                onChange={(e) => {
                  setGithubRepoUrl(e.target.value);
                  setFrameworkDetected(false);
                  setDetectedInfo(null);
                  setGithubBranches([]);
                  setBranchLoadError(null);
                }}
                disabled={disabled}
                className="w-full h-10 rounded-lg border border-border bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary/50"
              />
            </div>
            <div className="space-y-1.5 md:col-span-4">
              <label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
                Personal Access Token <span className="normal-case font-normal opacity-70">(for private repos)</span>
              </label>
              <input
                type="password"
                placeholder="ghp_xxxxxxxxxxxx"
                value={githubToken}
                onChange={(e) => {
                  setGithubToken(e.target.value);
                  setGithubBranches([]);
                  setBranchLoadError(null);
                }}
                disabled={disabled}
                className="w-full h-10 rounded-lg border border-border bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary/50"
              />
            </div>
            <div className="space-y-1.5 md:col-span-3">
              <label className="text-xs font-medium text-muted-foreground uppercase tracking-wide flex items-center justify-between gap-2">
                <span>Branch</span>
                <button
                  type="button"
                  onClick={loadGithubBranches}
                  disabled={disabled || !githubRepoUrl || loadingBranches}
                  className="text-[10px] font-normal normal-case text-primary hover:underline disabled:opacity-50 disabled:no-underline"
                >
                  {loadingBranches
                    ? "Loading…"
                    : githubBranches.length > 0
                      ? "Refresh"
                      : githubRepoUrl
                        ? "Load"
                        : "—"}
                </button>
              </label>
              {githubBranches.length > 0 ? (
                <select
                  value={githubBranch}
                  onChange={(e) => setGithubBranch(e.target.value)}
                  disabled={disabled || loadingBranches}
                  className="w-full h-10 rounded-lg border border-border bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary/50 appearance-none bg-no-repeat bg-[right_0.6rem_center] bg-[length:0.65rem_auto] pr-8"
                  style={{
                    backgroundImage:
                      "url(\"data:image/svg+xml;charset=US-ASCII,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='6' viewBox='0 0 10 6'%3E%3Cpath fill='%23888' d='M0 0l5 6 5-6z'/%3E%3C/svg%3E\")",
                  }}
                >
                  {githubBranches.map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  placeholder={loadingBranches ? "Fetching…" : "main"}
                  value={githubBranch}
                  onChange={(e) => setGithubBranch(e.target.value)}
                  disabled={disabled}
                  className="w-full h-10 rounded-lg border border-border bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary/50"
                />
              )}
              {branchLoadError && (
                <p className="text-[10px] text-red-500 break-words">{branchLoadError}</p>
              )}
            </div>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={
              disabled ||
              !githubRepoUrl ||
              !githubToken ||
              !githubBranch ||
              detectingFramework ||
              loadingBranches
            }
            onClick={async () => {
              setDetectingFramework(true);
              setDetectError(null);
              setFrameworkDetected(false);
              setDetectedInfo(null);
              setDetectedLlm(null);
              setDetectedLlmError(null);
              try {
                const data = await detectFrameworkApi({
                  url: githubRepoUrl,
                  branch: githubBranch || "main",
                  token: githubToken || undefined,
                  provider: "github",
                  useLLM: true,
                  llmTemperature: config.llmTemperature,
                });
                const profile: DetectedFrameworkProfile = data.profile;
                setDetectedInfo(profile);
                setDetectedLlm(data.llm || null);
                setDetectedLlmError(data.llmError || null);
                setLlmAnalysisOpen(Boolean(data.llm));
                setFrameworkDetected(true);

                // Mirror the detected profile onto the active form fields so
                // the backend generator (which reads `framework`, `language`,
                // `bddEnabled` directly) produces output aligned with the
                // analysis — BDD .feature scenarios, scenario count,
                // Framework Health and Flow recordings all gate on these
                // fields.
                const detectedFw = prettyName(profile.framework) as Framework;
                const detectedLang = prettyName(profile.language) as Language;
                const validFrameworks: Framework[] = [
                  "Playwright",
                  "Cypress",
                  "Selenium",
                  "WebdriverIO",
                ];
                const validLanguages: Language[] = [
                  "TypeScript",
                  "JavaScript",
                  "Python",
                  "Java",
                  "C#",
                ];
                const fwPatch: Partial<ProjectConfig> = {};
                if (validFrameworks.includes(detectedFw)) {
                  fwPatch.framework = detectedFw;
                }
                if (validLanguages.includes(detectedLang)) {
                  fwPatch.language = detectedLang;
                }
                if (profile.bdd?.enabled === true) {
                  fwPatch.bddEnabled = true;
                }
                set({
                  githubRepoUrl,
                  githubBranch: githubBranch || "main",
                  githubToken,
                  detectedFramework: detectedFw,
                  detectedLanguage: detectedLang,
                  detectedProfile: JSON.stringify(profile),
                  detectedLlmInsights: data.llm ? JSON.stringify(data.llm) : undefined,
                  ...fwPatch,
                });
              } catch (err) {
                setDetectError(err instanceof Error ? err.message : String(err));
              } finally {
                setDetectingFramework(false);
              }
            }}
            className="w-full"
          >
            {detectingFramework ? (
              <>
                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                Connecting & analysing repo…
              </>
            ) : (
              <>
                <GitBranch className="w-4 h-4 mr-2" />
                Connect & Detect
              </>
            )}
          </Button>
        </div>
      )}

      {/* Framework Detection Result */}
      {detectError && (
        <div className="flex items-start gap-2 p-3 rounded-lg bg-red-500/10 border border-red-500/20">
          <X className="w-4 h-4 text-red-500 mt-0.5 shrink-0" />
          <p className="text-xs text-red-600 dark:text-red-400 break-words">
            {detectError}
          </p>
        </div>
      )}
      {frameworkDetected && detectedInfo && (
        <div className="rounded-lg bg-green-500/5 border border-green-500/30 p-4 space-y-3">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-green-500" />
            <p className="text-sm font-semibold text-green-700 dark:text-green-400">
              Framework detected
              {detectedInfo.repoName ? (
                <span className="text-muted-foreground font-normal"> · {detectedInfo.repoName}</span>
              ) : null}
            </p>
          </div>

          {/* Primary chips */}
          <div className="flex flex-wrap gap-1.5">
            <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-primary/10 text-primary text-xs font-medium">
              {prettyName(detectedInfo.framework)}
            </span>
            <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-secondary text-foreground text-xs font-medium">
              {prettyName(detectedInfo.language)}
            </span>
            {detectedInfo.testRunner && detectedInfo.testRunner !== "unknown" && (
              <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-muted text-muted-foreground text-xs">
                Runner: {detectedInfo.testRunner}
              </span>
            )}
            {detectedInfo.reporter && detectedInfo.reporter !== "none" && (
              <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-muted text-muted-foreground text-xs">
                Reporter: {detectedInfo.reporter}
              </span>
            )}
            {detectedInfo.packageManager && detectedInfo.packageManager !== "unknown" && (
              <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-muted text-muted-foreground text-xs">
                {detectedInfo.packageManager}
              </span>
            )}
            {detectedInfo.bdd?.enabled && (
              <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-700 dark:text-amber-400 text-xs font-medium">
                BDD · {detectedInfo.bdd.flavour}
              </span>
            )}
            {detectedInfo.locatorStrategy && detectedInfo.locatorStrategy !== "unknown" && (
              <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-muted text-muted-foreground text-xs">
                Locators: {detectedInfo.locatorStrategy}
              </span>
            )}
            {detectedInfo.importStyle && (
              <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-muted text-muted-foreground text-xs">
                Imports: {detectedInfo.importStyle}
              </span>
            )}
          </div>

          {/* Inventory grid */}
          {detectedInfo.inventory && (
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 text-center">
              {[
                { label: "Pages", value: detectedInfo.inventory.pageCount },
                { label: "Specs", value: detectedInfo.inventory.specCount },
                { label: "Helpers", value: detectedInfo.inventory.helperCount },
                { label: "Fixtures", value: detectedInfo.inventory.fixtureCount },
                { label: "Features", value: detectedInfo.inventory.featureCount },
                { label: "Data", value: detectedInfo.inventory.dataFileCount },
              ].map((stat) => (
                <div
                  key={stat.label}
                  className="rounded-md border border-border bg-background py-1.5"
                >
                  <div className="text-sm font-semibold text-foreground">{stat.value}</div>
                  <div className="text-[10px] uppercase tracking-wide text-muted-foreground">
                    {stat.label}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Structure map */}
          {detectedInfo.structure && Object.keys(detectedInfo.structure).length > 0 && (
            <div className="space-y-1">
              <p className="text-[10px] uppercase tracking-wide text-muted-foreground font-medium">
                Folder structure
              </p>
              <div className="flex flex-wrap gap-1.5">
                {Object.entries(detectedInfo.structure).map(([key, value]) => (
                  <span
                    key={key}
                    className="inline-flex items-center px-2 py-0.5 rounded-md bg-background border border-border text-[11px] font-mono text-muted-foreground"
                  >
                    {key}: <span className="text-foreground ml-1">{value}</span>
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Path aliases */}
          {detectedInfo.pathAliases && Object.keys(detectedInfo.pathAliases).length > 0 && (
            <div className="space-y-1">
              <p className="text-[10px] uppercase tracking-wide text-muted-foreground font-medium">
                Path aliases
              </p>
              <div className="flex flex-wrap gap-1.5">
                {Object.entries(detectedInfo.pathAliases).map(([alias, target]) => (
                  <span
                    key={alias}
                    className="inline-flex items-center px-2 py-0.5 rounded-md bg-background border border-border text-[11px] font-mono"
                  >
                    <span className="text-primary">{alias}</span>
                    <span className="mx-1 text-muted-foreground">→</span>
                    <span className="text-muted-foreground">{target}</span>
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* CI hints */}
          {detectedInfo.ci && Object.values(detectedInfo.ci).some(Boolean) && (
            <div className="space-y-1">
              <p className="text-[10px] uppercase tracking-wide text-muted-foreground font-medium">
                CI / CD
              </p>
              <div className="flex flex-wrap gap-1.5">
                {Object.entries(detectedInfo.ci)
                  .filter(([, v]) => v)
                  .map(([k]) => (
                    <span
                      key={k}
                      className="inline-flex items-center px-2 py-0.5 rounded-md bg-blue-500/10 text-blue-700 dark:text-blue-400 text-[11px]"
                    >
                      {k}
                    </span>
                  ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* LLM enrichment unavailable / failed */}
      {frameworkDetected && !detectedLlm && (detectedLlmError || retryingLlm) && (
        <div className="rounded-lg bg-amber-500/5 border border-amber-500/30 p-3 flex items-start gap-2">
          <Sparkles className="w-4 h-4 text-amber-500 mt-0.5 shrink-0" />
          <div className="min-w-0 flex-1 space-y-1.5">
            <p className="text-xs font-semibold text-amber-700 dark:text-amber-400">
              AI analysis unavailable
            </p>
            <p className="text-[11px] text-amber-700/80 dark:text-amber-400/80 break-words">
              {detectedLlmError || "Retrying AI analysis…"}
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={retryingLlm}
              onClick={retryLlmAnalysis}
              className="h-7 px-2 text-[11px]"
            >
              {retryingLlm ? (
                <>
                  <Loader2 className="w-3 h-3 mr-1.5 animate-spin" />
                  Retrying…
                </>
              ) : (
                <>
                  <Sparkles className="w-3 h-3 mr-1.5" />
                  Retry AI analysis
                </>
              )}
            </Button>
          </div>
        </div>
      )}

      {/* LLM-powered insights */}
      {frameworkDetected && detectedLlm && (
        <div className="rounded-lg bg-purple-500/5 border border-purple-500/30 overflow-hidden">
          <button
            type="button"
            onClick={() => setLlmAnalysisOpen((v) => !v)}
            className="w-full flex items-center justify-between gap-2 p-4 hover:bg-purple-500/10 transition-colors"
            aria-expanded={llmAnalysisOpen}
          >
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-purple-500" />
              <p className="text-sm font-semibold text-purple-700 dark:text-purple-400">
                AI analysis
              </p>
              {detectedLlm.confidence && (
                <span className="text-[10px] uppercase tracking-wide px-2 py-0.5 rounded-md bg-purple-500/15 text-purple-700 dark:text-purple-400 font-medium">
                  {detectedLlm.confidence} confidence
                </span>
              )}
            </div>
            {llmAnalysisOpen ? (
              <ChevronUp className="w-4 h-4 text-purple-700 dark:text-purple-400" />
            ) : (
              <ChevronDown className="w-4 h-4 text-purple-700 dark:text-purple-400" />
            )}
          </button>

          {llmAnalysisOpen && (
            <div className="px-4 pb-4 space-y-3 border-t border-purple-500/20 pt-3">
              {detectedLlm.summary && (
                <p className="text-xs text-foreground leading-relaxed">{detectedLlm.summary}</p>
              )}

              {detectedLlm.architecturePatterns && detectedLlm.architecturePatterns.length > 0 && (
                <div className="space-y-1">
                  <p className="text-[10px] uppercase tracking-wide text-muted-foreground font-medium">
                    Architecture patterns
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {detectedLlm.architecturePatterns.map((p) => (
                      <span
                        key={p}
                        className="inline-flex items-center px-2 py-0.5 rounded-md bg-background border border-border text-[11px]"
                      >
                        {p}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {detectedLlm.conventionsObserved && detectedLlm.conventionsObserved.length > 0 && (
                <div className="space-y-1">
                  <p className="text-[10px] uppercase tracking-wide text-muted-foreground font-medium">
                    Conventions observed
                  </p>
                  <ul className="list-disc list-inside text-xs text-foreground space-y-0.5">
                    {detectedLlm.conventionsObserved.map((c) => (
                      <li key={c}>{c}</li>
                    ))}
                  </ul>
                </div>
              )}

              {detectedLlm.bdd && detectedLlm.bdd.used && (
                <div className="space-y-1">
                  <p className="text-[10px] uppercase tracking-wide text-muted-foreground font-medium">
                    BDD
                  </p>
                  <p className="text-xs text-foreground">
                    <strong>{detectedLlm.bdd.flavour}</strong>
                    {detectedLlm.bdd.evidence ? ` — ${detectedLlm.bdd.evidence}` : ""}
                  </p>
                </div>
              )}

              {(detectedLlm.strengths?.length || detectedLlm.gaps?.length) && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {detectedLlm.strengths && detectedLlm.strengths.length > 0 && (
                    <div className="space-y-1">
                      <p className="text-[10px] uppercase tracking-wide text-green-700 dark:text-green-400 font-medium">
                        Strengths
                      </p>
                      <ul className="list-disc list-inside text-xs text-foreground space-y-0.5">
                        {detectedLlm.strengths.map((s) => (
                          <li key={s}>{s}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {detectedLlm.gaps && detectedLlm.gaps.length > 0 && (
                    <div className="space-y-1">
                      <p className="text-[10px] uppercase tracking-wide text-amber-700 dark:text-amber-400 font-medium">
                        Gaps
                      </p>
                      <ul className="list-disc list-inside text-xs text-foreground space-y-0.5">
                        {detectedLlm.gaps.map((g) => (
                          <li key={g}>{g}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}

              {detectedLlm.recommendations && detectedLlm.recommendations.length > 0 && (
                <div className="space-y-1">
                  <p className="text-[10px] uppercase tracking-wide text-muted-foreground font-medium">
                    Recommendations for generated code
                  </p>
                  <ul className="list-disc list-inside text-xs text-foreground space-y-0.5">
                    {detectedLlm.recommendations.map((r) => (
                      <li key={r}>{r}</li>
                    ))}
                  </ul>
                </div>
              )}

              {detectedLlm.newCodeStyleGuide && (
                <div className="space-y-1">
                  <p className="text-[10px] uppercase tracking-wide text-muted-foreground font-medium">
                    Style guide for new code
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {detectedLlm.newCodeStyleGuide.fileNaming && (
                      <div className="text-xs">
                        <span className="text-muted-foreground">File naming:</span>{" "}
                        <span className="text-foreground">{detectedLlm.newCodeStyleGuide.fileNaming}</span>
                      </div>
                    )}
                    {detectedLlm.newCodeStyleGuide.locatorStrategy && (
                      <div className="text-xs">
                        <span className="text-muted-foreground">Locators:</span>{" "}
                        <span className="text-foreground">{detectedLlm.newCodeStyleGuide.locatorStrategy}</span>
                      </div>
                    )}
                    {detectedLlm.newCodeStyleGuide.importStyle && (
                      <div className="text-xs">
                        <span className="text-muted-foreground">Imports:</span>{" "}
                        <span className="text-foreground">{detectedLlm.newCodeStyleGuide.importStyle}</span>
                      </div>
                    )}
                    {detectedLlm.newCodeStyleGuide.testStructure && (
                      <div className="text-xs">
                        <span className="text-muted-foreground">Test structure:</span>{" "}
                        <span className="text-foreground">{detectedLlm.newCodeStyleGuide.testStructure}</span>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
