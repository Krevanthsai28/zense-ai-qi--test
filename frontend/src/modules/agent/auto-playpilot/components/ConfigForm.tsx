"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronDown,
  ChevronUp,
  FileText,
  Settings2,
  Sparkles,
  Upload,
  X,
  Code2,
  FileCode2,
  Layers,
  Construction,
  GitBranch,
  FolderArchive,
  Link2,
  CheckCircle2,
  Loader2,
  Globe,
  KeyRound,
  ShieldCheck,
  PenLine,
  Bot,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { detectFramework as detectFrameworkApi, listRepoBranches } from "../services/auto-playpilot.service";
import { FlowPreviewSection } from "./FlowPreviewSection";
import type {
  Framework,
  FrameworkSource,
  Language,
  Mode,
  ProjectConfig,
  ReportType,
  TestType,
  LLMModel,
} from "../types";

// --- Constants ----------------------------------------------------------------

const MODES: { id: Mode; label: string; description: string; icon: React.ReactNode; disabled?: boolean }[] = [
  {
    id: "framework",
    label: "Framework and Script Generation",
    description: "Scaffold a complete test automation framework",
    icon: <Layers className="w-5 h-5" />,
  },
  {
    id: "test-script",
    label: "Test Script",
    description: "Generate automation scripts from test cases",
    icon: <FileCode2 className="w-5 h-5" />,
  },
  {
    id: "code-conversion",
    label: "Code Conversion",
    description: "Convert existing scripts between languages",
    icon: <Code2 className="w-5 h-5" />,
    disabled: true,
  },
];

const FRAMEWORKS: { value: Framework; disabled: boolean }[] = [
  { value: "Playwright", disabled: false },
  { value: "Cypress", disabled: true },
  { value: "Selenium", disabled: false },
  { value: "WebdriverIO", disabled: true },
];

const LANGUAGES: Language[] = ["TypeScript", "JavaScript", "Python", "Java", "C#"];

// Languages allowed per framework (undefined = all languages allowed)
const FRAMEWORK_LANGUAGES: Partial<Record<Framework, Language[]>> = {
  Selenium: ["Java", "C#", "Python"],
};

// Reports allowed per framework+language (undefined key = use default REPORTS list)
// Cucumber is injected dynamically when BDD is enabled — do NOT include it here
const FRAMEWORK_LANGUAGE_REPORTS: Record<string, { value: ReportType; disabled: boolean }[]> = {
  "Selenium:Java": [
    { value: "Extent", disabled: false },
    { value: "Allure", disabled: false },
  ],
  "Selenium:C#": [
    { value: "SpecFlow", disabled: false },
    { value: "Allure", disabled: false },
  ],
  "Selenium:Python": [
    { value: "HTML", disabled: false },
    { value: "Allure", disabled: false },
  ],
  "Playwright:JavaScript": [
    { value: "HTML", disabled: false },
    { value: "Allure", disabled: false },
  ],
  "Playwright:TypeScript": [
    { value: "HTML", disabled: false },
    { value: "Allure", disabled: false },
  ],
  "Cypress:JavaScript": [
    { value: "HTML", disabled: false },
    { value: "Mochawesome", disabled: false },
    { value: "Allure", disabled: false },
  ],
  "Cypress:TypeScript": [
    { value: "HTML", disabled: false },
    { value: "Mochawesome", disabled: false },
    { value: "Allure", disabled: false },
  ],
  "WebdriverIO:JavaScript": [
    { value: "HTML", disabled: false },
    { value: "Allure", disabled: false },
  ],
  "WebdriverIO:TypeScript": [
    { value: "HTML", disabled: false },
    { value: "Allure", disabled: false },
  ],
};

const TEST_TYPES: TestType[] = ["Web UI", "API"];

// Default fallback reports (used when no framework:language key matches)
const REPORTS: { value: ReportType; disabled: boolean }[] = [
  { value: "HTML", disabled: false },
  { value: "Allure", disabled: false },
  { value: "Extent", disabled: false },
];

const PIPELINES: { value: string; label: string; disabled: boolean }[] = [
  { value: "github", label: "GitHub Actions", disabled: false },
  { value: "azure", label: "Azure DevOps", disabled: false },
  { value: "jenkins", label: "Jenkins", disabled: false },
  { value: "gitlab", label: "GitLab CI", disabled: true },
  { value: "bitbucket", label: "Bitbucket", disabled: true },
];

const CODE_LANGS = ["JavaScript", "TypeScript", "Python", "Java", "C#", "Ruby", "Go"];

// --- Props --------------------------------------------------------------------

interface ConfigFormProps {
  config: ProjectConfig;
  onConfigChange: (config: ProjectConfig) => void;
  onSubmit: (testCaseFiles: File[], testDataFiles: File[], apiDocFiles: File[]) => void;
  disabled?: boolean;
  pipelineAvailable?: boolean;
  onUsePipelineInput?: () => void;
  /** When set, hides the mode picker and locks config.mode */
  forcedMode?: Mode;
}

// --- File Upload Zone ---------------------------------------------------------

interface UploadZoneProps {
  files: File[];
  accept: string;
  multiple?: boolean;
  label: string;
  hint: string;
  onAdd: (files: FileList | null) => void;
  onRemove: (index: number) => void;
  required?: boolean;
  disabled?: boolean;
}

function UploadZone({
  files,
  accept,
  multiple = true,
  label,
  hint,
  onAdd,
  onRemove,
  required,
  disabled,
}: UploadZoneProps) {
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      setDragging(false);
      onAdd(e.dataTransfer.files);
    },
    [onAdd],
  );

  return (
    <div className="space-y-2">
      <label className="text-sm font-medium">
        {label}
        {required && <span className="text-destructive ml-0.5">*</span>}
        <span className="text-xs text-muted-foreground font-normal ml-2">{hint}</span>
      </label>
      <div
        className={cn(
          "relative flex flex-col items-center justify-center min-h-[110px] rounded-xl border-2 border-dashed transition-colors",
          disabled ? "opacity-50 cursor-not-allowed" : "cursor-pointer",
          dragging ? "border-primary bg-primary/5" : "border-border hover:border-primary/40 bg-background",
        )}
        onDragOver={(e) => { if (!disabled) { e.preventDefault(); setDragging(true); } }}
        onDragLeave={() => setDragging(false)}
        onDrop={disabled ? undefined : handleDrop}
        onClick={() => !disabled && inputRef.current?.click()}
      >
        <input
          ref={inputRef}
          type="file"
          multiple={multiple}
          accept={accept}
          className="hidden"
          disabled={disabled}
          onChange={(e) => onAdd(e.target.files)}
        />
        {files.length === 0 ? (
          <div className="flex flex-col items-center gap-2 text-center px-6">
            <Upload className="w-5 h-5 text-muted-foreground" />
            <p className="text-sm text-muted-foreground">Drop files or click to browse</p>
          </div>
        ) : (
          <div
            className="flex flex-wrap gap-2 p-3 w-full"
            onClick={(e) => e.stopPropagation()}
          >
            {files.map((f, i) => (
              <div
                key={i}
                className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-primary/10 text-xs"
              >
                <FileText className="w-3 h-3 text-primary shrink-0" />
                <span className="max-w-[160px] truncate">{f.name}</span>
                <button
                  type="button"
                  onClick={() => onRemove(i)}
                  className="text-muted-foreground hover:text-destructive transition-colors"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            ))}
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              className="flex items-center gap-1 px-2.5 py-1 rounded-md border border-dashed border-border text-xs text-muted-foreground hover:border-primary/40"
            >
              <Upload className="w-3 h-3" />
              Add more
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

// --- Framework Detection ------------------------------------------------------

interface DetectedFrameworkProfile {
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

interface LlmInsights {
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

// --- Structured test-case selection (mirrors PipelineConfigForm) -------------
// In standalone mode we parse uploaded JSON files into this shape so the user
// can review/filter/select before submission. Non-JSON files (xlsx/pdf/docx)
// remain pass-through — parsing those happens server-side in autopilot.

interface ParsedTestCase {
  tc_id?: string;
  test_case_id?: string;
  test_case_name?: string;
  title?: string;
  description?: string;
  test_type?: string;
  layer?: string;
  test_case_layer?: string;
  automation_hint?: "Yes" | "No" | "Maybe" | string;
  automated?: string;
  priority?: string;
  tags?: string[];
  preconditions?: string[];
  test_steps?: Array<{
    step_number?: number;
    action?: string;
    expected_result?: string;
    test_data?: string;
  }>;
  steps?: string[];
  expected_result?: string;
}

type AutomationFilter = "all" | "Yes" | "No" | "Maybe" | string;
type LayerFilter = "all" | string;

function getTestCaseId(tc: ParsedTestCase, index: number): string {
  return tc.test_case_id || tc.tc_id || `TC-${index + 1}`;
}

function getTestCaseName(tc: ParsedTestCase): string {
  return tc.test_case_name || tc.title || tc.description || "Untitled test case";
}

/** Try to parse a single uploaded file as a CaseGeni-shaped JSON test-case
 *  collection. Returns [] for anything we can't make sense of — non-JSON files
 *  (xlsx/pdf/docx) are silently skipped here and remain pass-through. */
async function parseTestCasesFromFile(file: File): Promise<ParsedTestCase[]> {
  if (!/\.json$/i.test(file.name)) return [];
  try {
    const text = await file.text();
    const data = JSON.parse(text);
    if (Array.isArray(data)) return data as ParsedTestCase[];
    if (data && typeof data === "object") {
      const candidates = [
        (data as Record<string, unknown>).test_cases,
        (data as Record<string, unknown>).testCases,
        (data as Record<string, unknown>).cases,
        (data as Record<string, unknown>).items,
      ];
      for (const c of candidates) {
        if (Array.isArray(c)) return c as ParsedTestCase[];
      }
    }
  } catch {
    // Malformed JSON — fall through to []; the file is still passed through
    // to the backend, which has its own parser.
  }
  return [];
}

// --- Main Component -----------------------------------------------------------

export function ConfigForm({
  config,
  onConfigChange,
  onSubmit,
  disabled,
  pipelineAvailable,
  onUsePipelineInput,
  forcedMode,
}: ConfigFormProps) {
  const [testCaseFiles, setTestCaseFiles] = useState<File[]>([]);
  const [testDataFiles, setTestDataFiles] = useState<File[]>([]);
  const [apiDocFiles, setApiDocFiles] = useState<File[]>([]);
  const [documentationFiles, setDocumentationFiles] = useState<File[]>([]);
  const [testDataEnabled, setTestDataEnabled] = useState(false);

  // Structured test-case selection (CaseGeni-format JSON only). Mirrors the
  // pipeline form. State lives only in standalone Test Script mode; ignored
  // otherwise.
  const [parsedTestCases, setParsedTestCases] = useState<ParsedTestCase[]>([]);
  const [selectedTestCases, setSelectedTestCases] = useState<Set<string>>(new Set());
  const [expandedTestCase, setExpandedTestCase] = useState<string | null>(null);
  const [automationFilter, setAutomationFilter] = useState<AutomationFilter>("all");
  const [layerFilter, setLayerFilter] = useState<LayerFilter>("all");
  const [humanInLoop, setHumanInLoop] = useState(false);

  // Filepath mode — send local file paths instead of uploading (DLP workaround)
  const [filePathMode, setFilePathMode] = useState(config.filePathMode ?? false);
  const [testCasePathInput, setTestCasePathInput] = useState("");
  const [testCasePaths, setTestCasePaths] = useState<string[]>(config.testCaseFilePaths ?? []);
  const [testDataPathInput, setTestDataPathInput] = useState("");
  const [testDataPaths, setTestDataPaths] = useState<string[]>(config.testDataFilePaths ?? []);
  const [webUIEnabled, setWebUIEnabled] = useState(false);
  const [authEnabled, setAuthEnabled] = useState(false);
  const [authMethod, setAuthMethod] = useState<"basic" | "sso">("basic");
  const [apiDocsEnabled, setApiDocsEnabled] = useState(false);
  const [pipelineEnabled, setPipelineEnabled] = useState(false);
  const [bddEnabled, setBddEnabled] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);

  // Keep the local BDD toggle in sync with config.bddEnabled so it reflects
  // auto-detection performed during framework analysis.
  useEffect(() => {
    if (config.bddEnabled !== bddEnabled) {
      setBddEnabled(Boolean(config.bddEnabled));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config.bddEnabled]);

  // Framework source state — Test Script mode supports both "Generate New"
  // (creates framework + scripts) and "Use Existing" (upload ZIP / GitHub /
  // Azure DevOps). Defaults to "generate" so users see the new-framework
  // option by default after a reset / "New Project".
  const [frameworkSource, setFrameworkSource] = useState<FrameworkSource>("generate");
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
      // Routed through the Common Backend so the tenant's LLM key/token
      // policies apply uniformly (the autopilot service is not reachable
      // from the browser in production).
      const data = await listRepoBranches({
        url: githubRepoUrl,
        token: githubToken || undefined,
        provider: "github",
      });
      const branches: string[] = Array.isArray(data.branches) ? data.branches : [];
      setGithubBranches(branches);
      // Prefer current selection if still present; otherwise fall back to default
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

  // Auto-populate branches once the user has entered a Personal Access Token.
  // We wait for the token (rather than firing on URL alone) so public-repo URLs
  // pasted alone don't trigger a fetch, and private repos can authenticate on
  // the very first call. Debounced to avoid keystroke spam.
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

  // Parse uploaded JSON test-case files into structured form. Runs whenever
  // the uploaded set changes; non-JSON files are silently skipped. Selection
  // is reset to "all" on every successful parse so the user gets a clean
  // starting point.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!testCaseFiles || testCaseFiles.length === 0) {
        setParsedTestCases([]);
        setSelectedTestCases(new Set());
        return;
      }
      const results: ParsedTestCase[] = [];
      for (const f of testCaseFiles) {
        const parsed = await parseTestCasesFromFile(f);
        if (parsed.length) results.push(...parsed);
      }
      if (cancelled) return;
      setParsedTestCases(results);
      // Pre-select all eligible (automatable) by default.
      const next = new Set<string>();
      results.forEach((tc, i) => {
        const hint = (tc.automation_hint || tc.automated || "").toLowerCase();
        if (humanInLoop || hint === "yes" || hint === "") {
          next.add(getTestCaseId(tc, i));
        }
      });
      setSelectedTestCases(next);
      setExpandedTestCase(null);
    })();
    return () => {
      cancelled = true;
    };
  }, [testCaseFiles, humanInLoop]);

  // Eligible = "Yes" only unless Human-in-Loop is on. Matches PipelineConfigForm.
  const eligibleTestCases = useMemo(() => {
    if (humanInLoop) return parsedTestCases;
    return parsedTestCases.filter((tc) => {
      const hint = (tc.automation_hint || tc.automated || "").toLowerCase();
      return hint === "yes" || hint === "";
    });
  }, [parsedTestCases, humanInLoop]);

  const automationValues = useMemo(() => {
    const set = new Set<string>();
    parsedTestCases.forEach((tc) => {
      const v = tc.automation_hint || tc.automated;
      if (v) set.add(String(v));
    });
    return Array.from(set);
  }, [parsedTestCases]);

  const layerValues = useMemo(() => {
    const set = new Set<string>();
    parsedTestCases.forEach((tc) => {
      const v = tc.test_case_layer || tc.layer || tc.test_type;
      if (v) set.add(String(v));
    });
    return Array.from(set);
  }, [parsedTestCases]);

  const filteredTestCases = useMemo(() => {
    return eligibleTestCases.filter((tc) => {
      if (automationFilter !== "all") {
        const v = tc.automation_hint || tc.automated || "";
        if (String(v) !== automationFilter) return false;
      }
      if (layerFilter !== "all") {
        const v = tc.test_case_layer || tc.layer || tc.test_type || "";
        if (String(v) !== layerFilter) return false;
      }
      return true;
    });
  }, [eligibleTestCases, automationFilter, layerFilter]);

  const toggleTestCaseSelection = (id: string) => {
    setSelectedTestCases((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleAllTestCases = () => {
    if (selectedTestCases.size === filteredTestCases.length && filteredTestCases.length > 0) {
      setSelectedTestCases(new Set());
    } else {
      const next = new Set<string>();
      filteredTestCases.forEach((tc, i) => next.add(getTestCaseId(tc, i)));
      setSelectedTestCases(next);
    }
  };

  const set = (patch: Partial<ProjectConfig>) => onConfigChange({ ...config, ...patch });

  // Retry only the LLM enrichment without re-cloning the repo every time would
  // be ideal, but the detect-framework endpoint clones each call. For now this
  // simply re-runs the full detection, which gives the user a clean retry path
  // when the LLM call fails (auth/rate limit/timeout) but the heuristic profile
  // is already on screen.
  const retryLlmAnalysis = useCallback(async () => {
    if (!githubRepoUrl || retryingLlm) return;
    setRetryingLlm(true);
    setDetectedLlmError(null);
    try {
      // LLM credentials are injected server-side by the Common Backend from
      // the tenant's encrypted Integrations config. The browser never holds
      // the real API key — only masked `apiKeyHint` values — so we cannot
      // forward them from here.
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
  }, [githubRepoUrl, githubBranch, githubToken, config.llmTemperature, retryingLlm]); // eslint-disable-line react-hooks/exhaustive-deps

  // Sync forcedMode into config so mode-dependent sections render correctly
  useEffect(() => {
    if (forcedMode && config.mode !== forcedMode) {
      set({ mode: forcedMode });
    }
  }, [forcedMode]); // eslint-disable-line react-hooks/exhaustive-deps

  // Seed `frameworkSource` onto config for test-script mode. The backend gates
  // the entire existing-framework generation path (BDD .feature scenarios,
  // featureGroups, frameworkReview, locator health) on `frameworkSource !==
  // "generate"`. Without this seed the value stays in local state only and
  // never reaches the backend on first submit. Mirrors PipelineConfigForm.
  useEffect(() => {
    const targetMode = forcedMode ?? config.mode;
    if (
      targetMode === "test-script" &&
      !config.frameworkSource &&
      frameworkSource !== "generate"
    ) {
      set({ frameworkSource });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [forcedMode, config.mode]);

  // When forcedMode is set, derive mode from it directly to avoid render-cycle flicker
  const effectiveMode = forcedMode ?? config.mode;
  const isTestScript = effectiveMode === "test-script";
  const isFramework = effectiveMode === "framework";
  const isCodeConversion = effectiveMode === "code-conversion";
  const apiSelected = config.testTypes.includes("API");
  const useExistingFramework = isTestScript && frameworkSource !== "generate";

  const toggleTestType = (tt: TestType) => {
    const next = config.testTypes.includes(tt)
      ? config.testTypes.filter((x) => x !== tt)
      : [...config.testTypes, tt];
    // Must have at least one selected
    if (next.length === 0) return;
    set({ testTypes: next });
  };

  const toggleReport = (r: ReportType) => {
    // Single select - only one report format at a time
    const isSelected = config.reports.includes(r);
    if (isSelected) {
      // Deselect if clicking the same one (optional: keep at least one selected)
      set({ reports: [] });
    } else {
      // Select only this one
      set({ reports: [r] });
    }
  };

  const addFiles = (
    setter: React.Dispatch<React.SetStateAction<File[]>>,
    incoming: FileList | File[] | null,
  ) => {
    if (!incoming) return;
    setter((prev) => [...prev, ...Array.from(incoming)]);
  };

  const removeFile = (
    setter: React.Dispatch<React.SetStateAction<File[]>>,
    index: number,
  ) => setter((prev) => prev.filter((_, i) => i !== index));

  // Sync filepath mode state to config
  const toggleFilePathMode = (enabled: boolean) => {
    setFilePathMode(enabled);
    if (!enabled) {
      setTestCasePaths([]);
      setTestDataPaths([]);
      set({ filePathMode: false, testCaseFilePaths: [], testDataFilePaths: [] });
    } else {
      setTestCaseFiles([]);
      setTestDataFiles([]);
      set({ filePathMode: true, testCaseFilePaths: [], testDataFilePaths: [] });
    }
  };

  const addTestCasePath = () => {
    const trimmed = testCasePathInput.trim();
    if (!trimmed || testCasePaths.includes(trimmed)) return;
    const next = [...testCasePaths, trimmed];
    setTestCasePaths(next);
    setTestCasePathInput("");
    set({ testCaseFilePaths: next });
  };

  const removeTestCasePath = (index: number) => {
    const next = testCasePaths.filter((_, i) => i !== index);
    setTestCasePaths(next);
    set({ testCaseFilePaths: next });
  };

  const addTestDataPath = () => {
    const trimmed = testDataPathInput.trim();
    if (!trimmed || testDataPaths.includes(trimmed)) return;
    const next = [...testDataPaths, trimmed];
    setTestDataPaths(next);
    setTestDataPathInput("");
    set({ testDataFilePaths: next });
  };

  const removeTestDataPath = (index: number) => {
    const next = testDataPaths.filter((_, i) => i !== index);
    setTestDataPaths(next);
    set({ testDataFilePaths: next });
  };

  // Can submit guard per mode
  const webUIRequiresMet =
    !config.testTypes.includes("Web UI") || !webUIEnabled || !!config.appUrl?.trim();

  const hasTestCaseInput = filePathMode ? testCasePaths.length > 0 : testCaseFiles.length > 0;

  const canSubmit =
    !disabled &&
    (isTestScript
      ? config.testTypes.length > 0 &&
        hasTestCaseInput &&
        webUIRequiresMet &&
        // When structured test cases are detected, require at least one selected.
        (parsedTestCases.length === 0 || selectedTestCases.size > 0)
      : isFramework
        ? true
        : isCodeConversion
          ? !!(config.codeSourceLang && config.codeDestLang)
          : false);

  return (
    <div className="space-y-6">

      {/* Pipeline Available Banner */}
      {pipelineAvailable && onUsePipelineInput && (
        <div className="flex items-center justify-between p-3 rounded-xl bg-primary/5 border border-primary/20">
          <div className="flex items-center gap-2 text-sm">
            <FileText className="w-4 h-4 text-primary" />
            <span>Test cases from CaseGeni are available</span>
          </div>
          <button
            type="button"
            onClick={onUsePipelineInput}
            className="text-sm font-medium text-primary hover:underline"
          >
            Use Pipeline Input →
          </button>
        </div>
      )}

      {/* -- 1. Mode Picker ------------------------------------------- */}
      {!forcedMode && (
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {MODES.map((m) => (
          <button
            key={m.id}
            type="button"
            disabled={disabled || m.disabled}
            onClick={() => {
              if (m.disabled) return;
              if (m.id === "test-script") {
                // Pick a valid default language for the current framework
                const allowedLangs = FRAMEWORK_LANGUAGES[config.framework];
                const currentAllowed = !allowedLangs || allowedLangs.includes(config.language);
                const defaultLang = currentAllowed ? config.language : (allowedLangs?.[0] ?? "TypeScript");
                set({ mode: m.id, language: defaultLang });
              } else {
                set({ mode: m.id });
              }
            }}
            className={cn(
              "relative flex flex-col items-start gap-2 rounded-xl border-2 p-4 text-left transition-all",
              config.mode === m.id && !m.disabled
                ? "border-primary bg-primary/5"
                : "border-border bg-card",
              !m.disabled && !disabled && "hover:border-primary/40",
              (disabled || m.disabled) && "opacity-60 cursor-not-allowed",
            )}
          >
            {m.disabled && (
              <span className="absolute top-2 right-2 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide bg-amber-100 text-amber-700 rounded-full">
                Coming Soon
              </span>
            )}
            <div
              className={cn(
                "w-9 h-9 rounded-lg flex items-center justify-center",
                config.mode === m.id && !m.disabled
                  ? "bg-primary text-primary-foreground"
                  : "bg-muted text-muted-foreground",
                m.disabled && "grayscale",
              )}
            >
              {m.icon}
            </div>
            <div>
              <p className="text-sm font-semibold leading-tight">{m.label}</p>
              <p className="text-xs text-muted-foreground mt-0.5">{m.description}</p>
            </div>
          </button>
        ))}
      </div>
      )}      {/* -- Code Conversion placeholder ----------------------------- */}
      {isCodeConversion && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 dark:border-amber-800/40 dark:bg-amber-950/20 p-6 space-y-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-amber-100 dark:bg-amber-900/40 flex items-center justify-center shrink-0">
              <Construction className="w-5 h-5 text-amber-600 dark:text-amber-400" />
            </div>
            <div>
              <p className="font-semibold text-amber-900 dark:text-amber-100">
                Code Conversion — Coming Soon
              </p>
              <p className="text-sm text-amber-700 dark:text-amber-300 mt-0.5">
                Backend implementation is in progress. Configure the conversion below and we&apos;ll
                generate the scaffold when it&apos;s ready.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
                Source Language <span className="text-destructive">*</span>
              </label>
              <select
                value={config.codeSourceLang ?? ""}
                onChange={(e) => set({ codeSourceLang: e.target.value })}
                disabled={disabled}
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/50"
              >
                <option value="">Select…</option>
                {CODE_LANGS.map((l) => (
                  <option key={l} value={l}>{l}</option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
                Target Language <span className="text-destructive">*</span>
              </label>
              <select
                value={config.codeDestLang ?? ""}
                onChange={(e) => set({ codeDestLang: e.target.value })}
                disabled={disabled}
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/50"
              >
                <option value="">Select…</option>
                {CODE_LANGS.map((l) => (
                  <option key={l} value={l}>{l}</option>
                ))}
              </select>
            </div>
          </div>

          <UploadZone
            files={testCaseFiles}
            accept=".js,.ts,.py,.java,.cs,.rb,.go,.txt"
            label="Source Code Files"
            hint="Upload the scripts you want to convert"
            onAdd={(fl) => addFiles(setTestCaseFiles, fl)}
            onRemove={(i) => removeFile(setTestCaseFiles, i)}
            disabled={disabled}
          />
        </div>
      )}

      {/* -- 2. File Uploads (Test Script + Framework modes) ---- */}
      {(isTestScript || isFramework) && (
        <div className="rounded-xl border border-border bg-card p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">
              Test Cases
            </h3>
            <div className="flex items-center gap-3">
              {/* Filepath Mode Toggle */}
              <div className="flex items-center gap-2">
                <span className="text-[11px] text-muted-foreground font-medium">Filepath Mode</span>
                <button
                  type="button"
                  onClick={() => toggleFilePathMode(!filePathMode)}
                  disabled={disabled}
                  title="Enable to send local file paths instead of uploading (bypasses DLP restrictions)"
                  className={cn(
                    "relative inline-flex h-5 w-9 items-center rounded-full transition-colors",
                    filePathMode ? "bg-primary" : "bg-muted",
                    disabled ? "opacity-50 cursor-not-allowed" : "cursor-pointer",
                  )}
                >
                  <span
                    className={cn(
                      "inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform",
                      filePathMode ? "translate-x-4" : "translate-x-1",
                    )}
                  />
                </button>
              </div>

              {!filePathMode && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={disabled}
                  onClick={async () => {
                    try {
                      const response = await fetch("/samples/sample_test_cases.xlsx");
                      const blob = await response.blob();
                      const file = new File([blob], "sample_test_cases.xlsx", {
                        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                      });
                      addFiles(setTestCaseFiles, [file]);
                    } catch (err) {
                      console.error("Failed to load sample file:", err);
                    }
                  }}
                  className="text-xs h-7 px-2"
                >
                  <FileText className="w-3 h-3 mr-1" />
                  Load Sample
                </Button>
              )}
            </div>
          </div>

          {filePathMode ? (
            <>
              {/* Filepath mode — text input for local file paths */}
              <div className="space-y-2">
                <label className="text-sm font-medium">
                  Test Case File Paths
                  <span className="text-destructive ml-0.5">*</span>
                  <span className="text-xs text-muted-foreground font-normal ml-2">
                    Enter full local path to each file
                  </span>
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={testCasePathInput}
                    onChange={(e) => setTestCasePathInput(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addTestCasePath(); } }}
                    placeholder="/path/to/test_cases.xlsx"
                    disabled={disabled}
                    className="flex-1 rounded-lg border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/50"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={disabled || !testCasePathInput.trim()}
                    onClick={addTestCasePath}
                    className="h-9 px-3"
                  >
                    Add
                  </Button>
                </div>
                {testCasePaths.length > 0 && (
                  <div className="flex flex-wrap gap-2 p-3 rounded-xl border-2 border-dashed border-border bg-background">
                    {testCasePaths.map((p, i) => (
                      <div
                        key={i}
                        className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-primary/10 text-xs"
                      >
                        <FolderArchive className="w-3 h-3 text-primary shrink-0" />
                        <span className="max-w-[260px] truncate" title={p}>{p}</span>
                        <button
                          type="button"
                          onClick={() => removeTestCasePath(i)}
                          className="text-muted-foreground hover:text-destructive transition-colors"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          ) : (
            <UploadZone
              files={testCaseFiles}
              accept=".txt,.pdf,.doc,.docx,.xlsx,.xls,.json"
              label="Test Case Files"
              hint="TXT, PDF, DOC, DOCX, XLSX, JSON · max 20 MB each"
              onAdd={(fl) => addFiles(setTestCaseFiles, fl)}
              onRemove={(i) => removeFile(setTestCaseFiles, i)}
              required
              disabled={disabled}
            />
          )}

          {/* Structured test-case selection — only renders when one or more
              uploaded JSON files yielded a parseable test-case array. Mirrors
              the panel used by Auto-PlayPilot in the pipeline view (which is
              fed by CaseGeni). For non-JSON uploads this stays hidden and the
              backend parses on its own. */}
          {isTestScript && parsedTestCases.length > 0 && (
            <div className="space-y-4 pt-2">
              {/* Source banner */}
              <div className="flex items-center justify-between p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-lg bg-emerald-100 dark:bg-emerald-900/50 flex items-center justify-center">
                    <Sparkles className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                  </div>
                  <div>
                    <p className="font-medium text-emerald-800 dark:text-emerald-200">
                      Structured test cases detected
                    </p>
                    <p className="text-sm text-emerald-600 dark:text-emerald-400">
                      {eligibleTestCases.length} {humanInLoop ? "total" : "automatable"} test case
                      {eligibleTestCases.length === 1 ? "" : "s"} ready for script generation
                      {!humanInLoop && parsedTestCases.length !== eligibleTestCases.length && (
                        <span className="ml-1 text-emerald-500">
                          ({parsedTestCases.length - eligibleTestCases.length} non-automatable filtered out)
                        </span>
                      )}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-emerald-700/80 dark:text-emerald-300/80">Human in Loop</span>
                  <button
                    type="button"
                    onClick={() => setHumanInLoop((v) => !v)}
                    disabled={disabled}
                    className={cn(
                      "relative inline-flex h-5 w-9 items-center rounded-full transition-colors",
                      humanInLoop ? "bg-amber-500" : "bg-muted",
                      disabled ? "opacity-50 cursor-not-allowed" : "cursor-pointer",
                    )}
                  >
                    <span
                      className={cn(
                        "inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform",
                        humanInLoop ? "translate-x-4" : "translate-x-1",
                      )}
                    />
                  </button>
                </div>
              </div>

              {/* Automation auto-filter notice */}
              {!humanInLoop && parsedTestCases.length !== eligibleTestCases.length && (
                <div className="flex items-center gap-3 p-3 rounded-lg bg-primary/5 border border-primary/20">
                  <Bot className="w-5 h-5 text-primary" />
                  <div className="flex-1">
                    <p className="text-sm font-medium text-primary">Auto-Filtering: Automatable Test Cases Only</p>
                    <p className="text-xs text-muted-foreground">
                      Only test cases marked as <span className="font-medium">Automation: Yes</span> are eligible for script generation.
                      <span className="ml-1">
                        {parsedTestCases.length - eligibleTestCases.length} test case
                        {parsedTestCases.length - eligibleTestCases.length === 1 ? "" : "s"} with &ldquo;No&rdquo; or &ldquo;Maybe&rdquo; are excluded.
                      </span>
                      <span className="ml-1 text-primary/80">Toggle &ldquo;Human in Loop&rdquo; to manually select from all test cases.</span>
                    </p>
                  </div>
                </div>
              )}

              {/* Human-in-loop notice */}
              {humanInLoop && (
                <div className="flex items-center gap-3 p-3 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800">
                  <Bot className="w-5 h-5 text-amber-600 dark:text-amber-400" />
                  <div className="flex-1">
                    <p className="text-sm font-medium text-amber-700 dark:text-amber-300">Human in the Loop Mode</p>
                    <p className="text-xs text-amber-600/80 dark:text-amber-400/80">
                      All test cases are available for manual selection. Review and select the ones you want to generate scripts for.
                    </p>
                  </div>
                </div>
              )}

              {/* Selection card */}
              <div className="rounded-xl border border-border bg-card">
                <div className="flex flex-col gap-3 p-4 border-b border-border">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <FileText className="w-4 h-4 text-muted-foreground" />
                      <span className="font-medium">Select Test Cases for Script Generation</span>
                      {(() => {
                        // Count selections only within the current
                        // filtered view so the badge can't exceed the
                        // visible rows. Total-selected is shown as a
                        // parenthetical when filters are active.
                        const filteredIds = filteredTestCases.map((tc, i) => getTestCaseId(tc, i));
                        const selectedInFiltered = filteredIds.reduce(
                          (n, id) => n + (selectedTestCases.has(id) ? 1 : 0),
                          0,
                        );
                        const isFiltered = filteredTestCases.length !== eligibleTestCases.length;
                        return (
                          <span className="text-xs bg-muted text-muted-foreground px-2 py-0.5 rounded-full">
                            {selectedInFiltered} of {filteredTestCases.length} selected
                            {isFiltered && (
                              <span className="ml-1">
                                ({selectedTestCases.size}/{eligibleTestCases.length} total)
                              </span>
                            )}
                          </span>
                        );
                      })()}
                    </div>
                    <Button variant="ghost" size="sm" onClick={toggleAllTestCases} disabled={disabled}>
                      {(() => {
                        const filteredIds = filteredTestCases.map((tc, i) => getTestCaseId(tc, i));
                        const allFilteredSelected = filteredIds.length > 0 && filteredIds.every((id) => selectedTestCases.has(id));
                        return allFilteredSelected ? "Deselect All" : "Select All";
                      })()}
                    </Button>
                  </div>

                  <div className="flex items-center gap-4 flex-wrap">
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-muted-foreground">Automation:</span>
                      <select
                        value={automationFilter}
                        onChange={(e) => setAutomationFilter(e.target.value as AutomationFilter)}
                        disabled={disabled}
                        className="text-sm border rounded-md px-2 py-1 bg-background"
                      >
                        <option value="all">All</option>
                        {automationValues.map((val) => (
                          <option key={val} value={val}>{val}</option>
                        ))}
                      </select>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-muted-foreground">Type:</span>
                      <select
                        value={layerFilter}
                        onChange={(e) => setLayerFilter(e.target.value as LayerFilter)}
                        disabled={disabled}
                        className="text-sm border rounded-md px-2 py-1 bg-background"
                      >
                        <option value="all">All</option>
                        {layerValues.map((val) => (
                          <option key={val} value={val}>{val}</option>
                        ))}
                      </select>
                    </div>
                    {(automationFilter !== "all" || layerFilter !== "all") && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setAutomationFilter("all");
                          setLayerFilter("all");
                        }}
                        className="text-xs h-7"
                        disabled={disabled}
                      >
                        Clear Filters
                      </Button>
                    )}
                  </div>
                </div>

                <div className="max-h-[300px] overflow-y-auto divide-y divide-border">
                  {filteredTestCases.length === 0 ? (
                    <div className="p-8 text-center text-muted-foreground text-sm">
                      No test cases match the current filters
                    </div>
                  ) : (
                    filteredTestCases.map((tc, index) => {
                      const id = getTestCaseId(tc, index);
                      const automationHint = tc.automation_hint || tc.automated || "";
                      const testLayer = tc.test_case_layer || tc.layer || tc.test_type || "";
                      return (
                        <div key={id} className="hover:bg-muted/50">
                          <div
                            className="flex items-start gap-3 p-4 cursor-pointer"
                            onClick={() => toggleTestCaseSelection(id)}
                          >
                            <div
                              className={cn(
                                "w-5 h-5 rounded border-2 flex items-center justify-center mt-0.5 shrink-0 transition-colors",
                                selectedTestCases.has(id)
                                  ? "bg-primary border-primary"
                                  : "border-border",
                              )}
                            >
                              {selectedTestCases.has(id) && (
                                <CheckCircle2 className="w-3.5 h-3.5 text-primary-foreground" />
                              )}
                            </div>
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-xs font-mono bg-muted px-1.5 py-0.5 rounded">
                                  {tc.test_case_id || tc.tc_id || `TC-${index + 1}`}
                                </span>
                                <p className="font-medium truncate">{getTestCaseName(tc)}</p>
                                {automationHint && (
                                  <span
                                    className={cn(
                                      "text-xs px-2 py-0.5 rounded-full font-medium",
                                      automationHint.toLowerCase() === "yes" &&
                                        "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400",
                                      automationHint.toLowerCase() === "no" &&
                                        "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400",
                                      automationHint.toLowerCase() === "maybe" &&
                                        "bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400",
                                    )}
                                  >
                                    Auto: {automationHint}
                                  </span>
                                )}
                                {testLayer && (
                                  <span
                                    className={cn(
                                      "text-xs px-2 py-0.5 rounded-full font-medium",
                                      testLayer.toUpperCase().includes("API") &&
                                        "bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-400",
                                      testLayer.toUpperCase().includes("UI") &&
                                        "bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400",
                                      testLayer.toUpperCase().includes("E2E") &&
                                        "bg-indigo-100 text-indigo-700 dark:bg-indigo-900/30 dark:text-indigo-400",
                                      testLayer.toUpperCase() === "WEB" &&
                                        "bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400",
                                    )}
                                  >
                                    {testLayer}
                                  </span>
                                )}
                              </div>
                              {tc.description && (
                                <p className="text-sm text-muted-foreground mt-1 line-clamp-1">
                                  {tc.description}
                                </p>
                              )}
                            </div>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={(e) => {
                                e.stopPropagation();
                                setExpandedTestCase(expandedTestCase === id ? null : id);
                              }}
                            >
                              {expandedTestCase === id ? (
                                <ChevronUp className="w-4 h-4" />
                              ) : (
                                <ChevronDown className="w-4 h-4" />
                              )}
                            </Button>
                          </div>

                          {expandedTestCase === id && (
                            <div className="px-12 pb-4 space-y-3">
                              {(tc.preconditions?.length ?? 0) > 0 && (
                                <div>
                                  <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide mb-1">
                                    Preconditions
                                  </p>
                                  <ul className="list-disc list-inside text-sm text-muted-foreground">
                                    {tc.preconditions?.map((p, i) => (
                                      <li key={i}>{p}</li>
                                    ))}
                                  </ul>
                                </div>
                              )}
                              {(tc.test_steps?.length ?? 0) > 0 && (
                                <div>
                                  <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide mb-2">
                                    Test Steps
                                  </p>
                                  <div className="space-y-2">
                                    {tc.test_steps?.map((step, i) => (
                                      <div key={i} className="p-2 rounded bg-muted/50 text-sm">
                                        <div className="flex gap-2">
                                          <span className="font-medium text-primary shrink-0">
                                            Step {step.step_number || i + 1}:
                                          </span>
                                          <span>{step.action}</span>
                                        </div>
                                        {step.expected_result && (
                                          <p className="text-muted-foreground mt-1 pl-14">
                                            <span className="font-medium">Expected:</span> {step.expected_result}
                                          </p>
                                        )}
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Test Data Files with Toggle */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <label className="text-sm font-medium">Test Data Files</label>
              <button
                type="button"
                onClick={() => {
                  setTestDataEnabled(!testDataEnabled);
                  if (testDataEnabled) {
                    setTestDataFiles([]);
                    setTestDataPaths([]);
                    set({ testDataFilePaths: [] });
                  }
                }}
                disabled={disabled}
                className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${testDataEnabled ? "bg-primary" : "bg-muted"
                  } ${disabled ? "opacity-50 cursor-not-allowed" : "cursor-pointer"}`}
              >
                <span
                  className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${testDataEnabled ? "translate-x-4" : "translate-x-1"
                    }`}
                />
              </button>
            </div>
            {testDataEnabled && (
              filePathMode ? (
                <div className="space-y-2">
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={testDataPathInput}
                      onChange={(e) => setTestDataPathInput(e.target.value)}
                      onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addTestDataPath(); } }}
                      placeholder="/path/to/test_data.json"
                      disabled={disabled}
                      className="flex-1 rounded-lg border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/50"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={disabled || !testDataPathInput.trim()}
                      onClick={addTestDataPath}
                      className="h-9 px-3"
                    >
                      Add
                    </Button>
                  </div>
                  {testDataPaths.length > 0 && (
                    <div className="flex flex-wrap gap-2 p-3 rounded-xl border-2 border-dashed border-border bg-background">
                      {testDataPaths.map((p, i) => (
                        <div
                          key={i}
                          className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-primary/10 text-xs"
                        >
                          <FolderArchive className="w-3 h-3 text-primary shrink-0" />
                          <span className="max-w-[260px] truncate" title={p}>{p}</span>
                          <button
                            type="button"
                            onClick={() => removeTestDataPath(i)}
                            className="text-muted-foreground hover:text-destructive transition-colors"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <UploadZone
                  files={testDataFiles}
                  accept=".json,.csv,.xml,.xlsx,.xls,.yaml,.yml"
                  label=""
                  hint="JSON, CSV, XML, XLSX, YAML (optional)"
                  onAdd={(fl) => addFiles(setTestDataFiles, fl)}
                  onRemove={(i) => removeFile(setTestDataFiles, i)}
                  disabled={disabled}
                />
              )
            )}
          </div>
        </div>
      )}

      {/* -- 3. Framework Source (Test Script mode only) ---- */}
      {isTestScript && (
        <div className="rounded-xl border border-border bg-card p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">
              Framework
            </h3>
          </div>

          {/* Two main options: Generate New vs Use Existing */}
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              disabled={disabled}
              onClick={() => {
                setFrameworkSource("generate");
                set({ frameworkSource: "generate" });
              }}
              className={cn(
                "flex items-center gap-3 p-3 rounded-xl border-2 transition-all text-left",
                frameworkSource === "generate"
                  ? "border-primary bg-primary/5"
                  : "border-border bg-background hover:border-primary/40",
              )}
            >
              <div
                className={cn(
                  "p-2 rounded-lg",
                  frameworkSource === "generate"
                    ? "bg-primary/10 text-primary"
                    : "bg-muted text-muted-foreground",
                )}
              >
                <Sparkles className="w-4 h-4" />
              </div>
              <div>
                <p
                  className={cn(
                    "text-sm font-medium",
                    frameworkSource === "generate" ? "text-primary" : "text-foreground",
                  )}
                >
                  Generate New
                </p>
                <p className="text-[10px] text-muted-foreground">
                  Create framework + scripts
                </p>
              </div>
            </button>

            <button
              type="button"
              disabled={disabled}
              onClick={() => {
                const next: FrameworkSource =
                  frameworkSource === "generate" ? "github" : frameworkSource;
                setFrameworkSource(next);
                set({ frameworkSource: next });
              }}
              className={cn(
                "flex items-center gap-3 p-3 rounded-xl border-2 transition-all text-left",
                frameworkSource !== "generate"
                  ? "border-primary bg-primary/5"
                  : "border-border bg-background hover:border-primary/40",
              )}
            >
              <div
                className={cn(
                  "p-2 rounded-lg",
                  frameworkSource !== "generate"
                    ? "bg-primary/10 text-primary"
                    : "bg-muted text-muted-foreground",
                )}
              >
                <FolderArchive className="w-4 h-4" />
              </div>
              <div className="flex-1">
                <p
                  className={cn(
                    "text-sm font-medium",
                    frameworkSource !== "generate" ? "text-primary" : "text-foreground",
                  )}
                >
                  Use Existing
                </p>
                <p className="text-[10px] text-muted-foreground">
                  Upload or connect repo
                </p>
              </div>
            </button>
          </div>

          {/* Existing Framework Sub-options — shown only when "Use Existing" is selected. */}
          {frameworkSource !== "generate" && (
            <div className="space-y-3 pt-3 border-t border-border">
              <div className="flex gap-2">
                {([
                  { id: "upload" as FrameworkSource, label: "Upload ZIP", icon: <Upload className="w-3.5 h-3.5" /> },
                  { id: "github" as FrameworkSource, label: "GitHub", icon: <GitBranch className="w-3.5 h-3.5" /> },
                  { id: "azure-devops" as FrameworkSource, label: "Azure DevOps", icon: <Link2 className="w-3.5 h-3.5" /> },
                ] as const).map(({ id, label, icon, disabled: optDisabled }: { id: FrameworkSource; label: string; icon: React.ReactElement; disabled?: boolean }) => (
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
                        // LLM credentials are injected server-side by the
                        // Common Backend from the tenant's encrypted
                        // Integrations config (the browser only has masked
                        // hints), so we don't forward any llm* fields here.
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

                        // Mirror the detected profile onto the active form
                        // fields so the backend generator (which reads
                        // `framework`, `language`, `bddEnabled` directly)
                        // produces output aligned with the analysis — BDD
                        // .feature scenarios, scenario count, Framework
                        // Health & Flow recordings all gate on these fields.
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
                        const bddDetected = profile.bdd?.enabled === true;
                        if (bddDetected) {
                          fwPatch.bddEnabled = true;
                          setBddEnabled(true);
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

              {/* LLM enrichment unavailable / failed — show inline so users know why
                  the AI analysis card is missing, plus give them a retry. */}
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
          )}
        </div>
      )}

      {/* -- 4. Framework & Language (all modes, hidden when using existing framework) ---- */}
      {!isCodeConversion && !useExistingFramework && (
        <div className="rounded-xl border border-border bg-card p-5 space-y-4">
          <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">
            Framework &amp; Language
          </h3>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-start">
            {/* Framework */}
            <div className="space-y-2">
              <label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
                Framework
              </label>
              <div className="grid grid-cols-2 gap-2">
                {FRAMEWORKS.map(({ value, disabled: fw_disabled }) => (
                  <button
                    key={value}
                    type="button"
                    disabled={disabled || fw_disabled}
                    onClick={() => {
                      if (fw_disabled) return;
                      const allowedLangs = FRAMEWORK_LANGUAGES[value];
                      const currentLangAllowed = !allowedLangs || allowedLangs.includes(config.language);
                      const newLang = currentLangAllowed ? config.language : allowedLangs![0];
                      // Pick appropriate default report for new framework+language
                      const reportKey = `${value}:${newLang}`;
                      const availableReports = FRAMEWORK_LANGUAGE_REPORTS[reportKey];
                      const newReports = availableReports
                        ? [availableReports[0].value]
                        : config.reports;
                      set({ framework: value, language: newLang, reports: newReports });
                    }}
                    className={cn(
                      "px-3 py-2 rounded-lg text-sm font-medium border transition-all text-left h-full",
                      config.framework === value && !fw_disabled
                        ? "bg-primary text-primary-foreground border-primary"
                        : fw_disabled
                          ? "bg-muted text-muted-foreground border-border opacity-40 cursor-not-allowed"
                          : "bg-background text-foreground border-border hover:border-primary/40",
                    )}
                  >
                    {value}
                    {fw_disabled && (
                      <span className="block text-[10px] font-normal opacity-60">
                        Coming soon
                      </span>
                    )}
                  </button>
                ))}
              </div>
            </div>

            {/* Language */}
            <div className="space-y-2">
              <label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
                Language
              </label>
              <div className="grid grid-cols-3 gap-2">
                {LANGUAGES.map((lang) => {
                  // Disable languages not supported by the selected framework
                  const allowedLangs = FRAMEWORK_LANGUAGES[config.framework];
                  const isLangDisabled = !!allowedLangs && !allowedLangs.includes(lang);
                  return (
                    <button
                      key={lang}
                      type="button"
                      disabled={disabled || isLangDisabled}
                      onClick={() => {
                        // Auto-reset reports when language changes for framework-specific combos
                        const reportKey = `${config.framework}:${lang}`;
                        const availableReports = FRAMEWORK_LANGUAGE_REPORTS[reportKey];
                        if (availableReports) {
                          set({ language: lang, reports: [availableReports[0].value] });
                        } else {
                          set({ language: lang });
                        }
                      }}
                      className={cn(
                        "px-3 py-2 rounded-lg text-sm font-medium border transition-all text-center",
                        config.language === lang
                          ? "bg-primary text-primary-foreground border-primary"
                          : "bg-background text-foreground border-border hover:border-primary/40",
                        isLangDisabled && "opacity-50 cursor-not-allowed hover:border-border",
                      )}
                      title={isLangDisabled ? `${lang} is not supported for ${config.framework}` : undefined}
                    >
                      {lang}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* BDD Support Toggle (Framework & Test Script modes) */}
          {(isFramework || isTestScript) && (
            <div className="pt-4 border-t border-border">
              <div className="flex items-center justify-between">
                <div>
                  <label className="text-sm font-medium">BDD (Cucumber/Gherkin)</label>
                  <p className="text-xs text-muted-foreground mt-0.5">Enable Behavior-Driven Development with Cucumber and Gherkin syntax</p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const newValue = !bddEnabled;
                    setBddEnabled(newValue);
                    set({ bddEnabled: newValue });
                  }}
                  disabled={disabled}
                  className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${bddEnabled ? "bg-primary" : "bg-muted"
                    } ${disabled ? "opacity-50 cursor-not-allowed" : "cursor-pointer"}`}
                >
                  <span
                    className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${bddEnabled ? "translate-x-4" : "translate-x-1"
                      }`}
                  />
                </button>
              </div>
              {bddEnabled && (
                <p className="text-xs text-muted-foreground bg-muted/50 rounded-lg p-2 mt-3">
                  💡 <strong>BDD Enabled:</strong> The framework will include Cucumber integration with step definitions, feature files structure, and Gherkin syntax support.
                </p>
              )}
            </div>
          )}
        </div>
      )}

      {/* -- 4. Test Type multi-select (Test Script & Framework mode) ------- */}
      {(isTestScript || isFramework) && (
        <div className="rounded-xl border border-border bg-card p-5 space-y-4">
          <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">
            Test Type
          </h3>

          <div className="flex gap-3">
            {TEST_TYPES.map((tt) => {
              const active = config.testTypes.includes(tt);
              return (
                <button
                  key={tt}
                  type="button"
                  disabled={disabled}
                  onClick={() => toggleTestType(tt)}
                  className={cn(
                    "flex-1 py-3 rounded-xl border-2 text-sm font-semibold transition-all",
                    active
                      ? "border-primary bg-primary/5 text-primary"
                      : "border-border bg-background text-foreground hover:border-primary/40",
                  )}
                >
                  {tt}
                  {active && (
                    <span className="ml-2 inline-flex items-center justify-center w-4 h-4 rounded-full bg-primary text-primary-foreground text-[10px]">
                      ✓
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Web UI — app URL and credentials (Test Script + Framework modes) */}
          {!isCodeConversion && config.testTypes.includes("Web UI") && (
            <div className="pt-4 border-t border-border space-y-4">
              {/* Web Application Access Toggle Header */}
              <div className="flex items-center justify-between gap-4">
                <div className="flex items-start gap-3">
                  <div
                    className={cn(
                      "w-9 h-9 rounded-lg flex items-center justify-center shrink-0 transition-colors",
                      webUIEnabled
                        ? "bg-primary/10 text-primary"
                        : "bg-muted text-muted-foreground",
                    )}
                  >
                    <Globe className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="text-sm font-medium">Web Application Access</p>
                      {webUIEnabled &&
                        config.framework === "Playwright" &&
                        config.appUrl &&
                        config.appUrl.trim() &&
                        !config.appUrl.includes("example.com") && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-medium rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400">
                            🎯 Live Locator Extraction
                          </span>
                        )}
                    </div>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      Provide app URL and optional credentials for live locator extraction
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {webUIEnabled && (
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => {
                        setAuthEnabled(true);
                        setAuthMethod("basic");
                        set({
                          appUrl: "https://www.saucedemo.com/",
                          locatorUsername: "standard_user",
                          locatorPassword: "secret_sauce",
                        });
                      }}
                      className="text-xs font-medium px-2.5 py-1 rounded-lg border border-dashed border-primary/40 text-primary hover:bg-primary/5 transition-colors disabled:opacity-50"
                    >
                      Load Sample
                    </button>
                  )}
                  <button
                    type="button"
                    role="switch"
                    aria-checked={webUIEnabled}
                    disabled={disabled}
                    onClick={() => {
                      const next = !webUIEnabled;
                      setWebUIEnabled(next);
                      if (!next) {
                        setAuthEnabled(false);
                        setAuthMethod("basic");
                        set({ appUrl: "", locatorUsername: "", locatorPassword: "" });
                      }
                    }}
                    className={cn(
                      "relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed",
                      webUIEnabled ? "bg-primary" : "bg-muted",
                    )}
                  >
                    <span
                      className={cn(
                        "pointer-events-none inline-block h-5 w-5 rounded-full bg-white shadow-lg transition-transform duration-200",
                        webUIEnabled ? "translate-x-5" : "translate-x-0",
                      )}
                    />
                  </button>
                </div>
              </div>

              {webUIEnabled && (
                <div className="space-y-3">
                  {/* Row 1: URL + Authentication Toggle */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {/* Application URL */}
                    <div className="space-y-1.5">
                      <label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
                        Application URL <span className="text-destructive">*</span>
                      </label>
                      <input
                        type="url"
                        placeholder="https://your-app.com"
                        value={config.appUrl ?? ""}
                        onChange={(e) => set({ appUrl: e.target.value })}
                        disabled={disabled}
                        className="w-full h-[38px] rounded-lg border border-border bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary/50"
                      />
                    </div>

                    {/* Authentication Toggle */}
                    <div className="space-y-1.5">
                      <label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
                        &nbsp;
                      </label>
                      <div className="flex items-center justify-end gap-3 h-[38px]">
                        <span className="text-sm font-medium">
                          Authentication
                        </span>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={authEnabled}
                          disabled={disabled}
                          onClick={() => {
                            const next = !authEnabled;
                            setAuthEnabled(next);
                            if (!next) {
                              set({ locatorUsername: "", locatorPassword: "" });
                            } else {
                              setAuthMethod("basic");
                            }
                          }}
                          className={cn(
                            "relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed",
                            disabled ? "cursor-not-allowed" : "cursor-pointer",
                            authEnabled ? "bg-primary" : "bg-muted",
                          )}
                        >
                          <span
                            className={cn(
                              "pointer-events-none inline-block h-3.5 w-3.5 rounded-full bg-white shadow transform transition-transform duration-200",
                              authEnabled ? "translate-x-[18px]" : "translate-x-1",
                            )}
                          />
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Row 2: Auth Method Picker (when auth is enabled) */}
                  {authEnabled && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <button
                        type="button"
                        disabled={disabled}
                        onClick={() => setAuthMethod("basic")}
                        className={cn(
                          "flex items-center gap-3 p-3 rounded-lg border-2 transition-all text-left",
                          authMethod === "basic"
                            ? "border-primary bg-primary/5"
                            : "border-border bg-background hover:border-primary/40",
                        )}
                      >
                        <div
                          className={cn(
                            "w-9 h-9 rounded-lg flex items-center justify-center shrink-0",
                            authMethod === "basic"
                              ? "bg-primary/10 text-primary"
                              : "bg-muted text-muted-foreground",
                          )}
                        >
                          <KeyRound className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <p
                            className={cn(
                              "text-sm font-medium leading-tight",
                              authMethod === "basic" ? "text-primary" : "text-foreground",
                            )}
                          >
                            Basic Authentication
                          </p>
                          <p className="text-[11px] text-muted-foreground mt-0.5">
                            Username &amp; password
                          </p>
                        </div>
                      </button>

                      <button
                        type="button"
                        disabled
                        className={cn(
                          "relative flex items-center gap-3 p-3 rounded-lg border-2 transition-all text-left",
                          "border-border bg-background opacity-60 cursor-not-allowed",
                        )}
                      >
                        <div className="w-9 h-9 rounded-lg bg-muted text-muted-foreground flex items-center justify-center shrink-0">
                          <ShieldCheck className="w-4 h-4" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-1.5">
                            <p className="text-sm font-medium leading-tight text-foreground">
                              SSO
                            </p>
                            <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-primary/10 text-primary font-medium">
                              Soon
                            </span>
                          </div>
                          <p className="text-[11px] text-muted-foreground mt-0.5">
                            Single Sign-On
                          </p>
                        </div>
                      </button>
                    </div>
                  )}

                  {/* Row 3: Credentials (when Basic Auth selected) */}
                  {authEnabled && authMethod === "basic" && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div className="space-y-1.5">
                        <label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
                          Username
                        </label>
                        <input
                          type="text"
                          placeholder="username"
                          value={config.locatorUsername ?? ""}
                          onChange={(e) => set({ locatorUsername: e.target.value })}
                          disabled={disabled}
                          className="w-full h-[38px] rounded-lg border border-border bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary/50"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
                          Password
                        </label>
                        <input
                          type="password"
                          placeholder="••••••••"
                          value={config.locatorPassword ?? ""}
                          onChange={(e) => set({ locatorPassword: e.target.value })}
                          disabled={disabled}
                          className="w-full h-[38px] rounded-lg border border-border bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary/50"
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Flow Preview — opt-in Playwright walk of test cases against the
              live app. Only meaningful when Web UI is enabled and an app URL
              is provided. */}
          {config.testTypes.includes("Web UI") &&
            webUIEnabled &&
            (config.appUrl?.trim() ?? "") !== "" && (
              <FlowPreviewSection
                value={config.flowPreview || {}}
                disabled={disabled}
                onChange={(patch) =>
                  set({ flowPreview: { ...(config.flowPreview || {}), ...patch } })
                }
              />
            )}

          {/* API Docs upload — shown when API is selected */}
          {apiSelected && (
            <div className="pt-2 border-t border-border space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm font-medium">API Documentation</p>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Upload API specs to generate targeted API test scripts
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={apiDocsEnabled}
                  onClick={() => setApiDocsEnabled((v) => !v)}
                  className={cn(
                    "relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2",
                    apiDocsEnabled ? "bg-primary" : "bg-muted",
                  )}
                >
                  <span
                    className={cn(
                      "pointer-events-none inline-block h-5 w-5 rounded-full bg-white shadow-lg transition-transform duration-200",
                      apiDocsEnabled ? "translate-x-5" : "translate-x-0",
                    )}
                  />
                </button>
              </div>

              {apiDocsEnabled && (
                <UploadZone
                  files={apiDocFiles}
                  accept=".json,.yaml,.yml"
                  label="API Spec Files"
                  hint="OpenAPI, Swagger, or Postman Collection (JSON / YAML)"
                  onAdd={(fl) => addFiles(setApiDocFiles, fl)}
                  onRemove={(i) => removeFile(setApiDocFiles, i)}
                  disabled={disabled}
                />
              )}
            </div>
          )}
        </div>
      )}

      {/* -- 5. Report Formats (Test Script + Framework modes) -------- */}
      {!isCodeConversion && !useExistingFramework && (() => {
        const reportKey = `${config.framework}:${config.language}`;
        const baseReports = FRAMEWORK_LANGUAGE_REPORTS[reportKey] ?? REPORTS;
        // Show Cucumber report option only when BDD is enabled
        const activeReports = config.bddEnabled
          ? [...baseReports, { value: "Cucumber" as ReportType, disabled: false }]
          : baseReports.filter(r => r.value !== "Cucumber");
        return (
          <div className="rounded-xl border border-border bg-card p-5 space-y-3">
            <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">
              Report Formats
            </h3>
            <div className="flex flex-wrap gap-2">
              {activeReports.map(({ value, disabled: r_disabled }) => (
                <button
                  key={value}
                  type="button"
                  disabled={disabled || r_disabled}
                  onClick={() => !r_disabled && toggleReport(value)}
                  className={cn(
                    "px-3 py-1.5 rounded-full text-xs font-medium border transition-all",
                    r_disabled
                      ? "bg-muted text-muted-foreground border-border opacity-40 cursor-not-allowed"
                      : config.reports.includes(value)
                        ? "bg-primary text-primary-foreground border-primary"
                        : "bg-background text-muted-foreground border-border hover:border-primary/40",
                  )}
                >
                  {value}
                  {r_disabled && <span className="ml-1 text-[10px]">(soon)</span>}
                </button>
              ))}
            </div>
          </div>
        );
      })()}

      {/* -- 6. Advanced & Generation Settings (Combined) ------------ */}
      {!isCodeConversion && (
        <>
          <button
            type="button"
            onClick={() => setShowAdvanced(!showAdvanced)}
            className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground transition-colors"
          >
            <Settings2 className="w-4 h-4" />
            Additional Options
            {showAdvanced ? (
              <ChevronUp className="w-3.5 h-3.5" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" />
            )}
          </button>

          {showAdvanced && (
            <div className="rounded-xl border border-border bg-card p-5 space-y-4">
              {/* CI/CD Pipeline Toggle */}
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <label className="text-sm font-medium">CI/CD Pipeline</label>
                  <span className="text-xs text-muted-foreground">(GitHub Actions, Azure DevOps, Jenkins)</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setPipelineEnabled(!pipelineEnabled);
                    if (pipelineEnabled) {
                      set({ pipeline: undefined, repoUrl: undefined, repoBranch: undefined, repoToken: undefined });
                    }
                  }}
                  disabled={disabled}
                  className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${pipelineEnabled ? "bg-primary" : "bg-muted"
                    } ${disabled ? "opacity-50 cursor-not-allowed" : "cursor-pointer"}`}
                >
                  <span
                    className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${pipelineEnabled ? "translate-x-4" : "translate-x-1"
                      }`}
                  />
                </button>
              </div>

              {pipelineEnabled && (
                <div className="space-y-3 pl-4 border-l-2 border-primary/20">
                  <div className="flex flex-wrap gap-2">
                    {PIPELINES.map(({ value, label, disabled: pl_disabled }) => {
                      const selected = config.pipeline === value;
                      return (
                        <button
                          key={value}
                          type="button"
                          disabled={disabled || pl_disabled}
                          onClick={() => set({ pipeline: selected ? undefined : value })}
                          className={cn(
                            "px-3 py-1.5 rounded-lg text-xs font-medium border transition-all",
                            selected && !pl_disabled
                              ? "bg-primary text-primary-foreground border-primary"
                              : pl_disabled
                                ? "bg-muted text-muted-foreground border-border opacity-40 cursor-not-allowed"
                                : "bg-background text-foreground border-border hover:border-primary/40",
                          )}
                        >
                          {label}
                          {pl_disabled && <span className="ml-1 opacity-60">(soon)</span>}
                        </button>
                      );
                    })}
                  </div>

                  {config.pipeline && (
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      <div className="space-y-1 md:col-span-2">
                        <label className="text-xs text-muted-foreground">Repository URL</label>
                        <input
                          type="url"
                          placeholder={
                            config.pipeline === 'github' ? 'https://github.com/username/repo.git' :
                              config.pipeline === 'azure' ? 'https://dev.azure.com/org/project/_git/repo' :
                                'https://github.com/username/repo.git'
                          }
                          value={config.repoUrl ?? ''}
                          onChange={(e) => set({ repoUrl: e.target.value })}
                          disabled={disabled}
                          className="w-full rounded-lg border border-border bg-background px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary/50"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs text-muted-foreground">Branch</label>
                        <input
                          type="text"
                          placeholder="main"
                          value={config.repoBranch ?? ''}
                          onChange={(e) => set({ repoBranch: e.target.value })}
                          disabled={disabled}
                          className="w-full rounded-lg border border-border bg-background px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary/50"
                        />
                      </div>
                      <div className="space-y-1 md:col-span-3">
                        <label className="text-xs text-muted-foreground">
                          {config.pipeline === 'github' ? 'Personal Access Token' :
                            config.pipeline === 'azure' ? 'Azure PAT' : 'Git Token'}
                        </label>
                        <input
                          type="password"
                          placeholder="••••••••••••"
                          value={config.repoToken ?? ''}
                          onChange={(e) => set({ repoToken: e.target.value })}
                          disabled={disabled}
                          className="w-full rounded-lg border border-border bg-background px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary/50"
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Additional Capabilities */}
              {(isFramework || isTestScript) && (
                <div className="border-t border-border pt-4 space-y-1.5">
                  <label className="text-sm font-medium">Additional Capabilities</label>
                  <input
                    type="text"
                    placeholder="e.g., PDF Validation, Image Comparison, Data Comparison"
                    value={config.additionalTesting ?? ""}
                    onChange={(e) => set({ additionalTesting: e.target.value })}
                    disabled={disabled}
                    className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/50"
                  />
                </div>
              )}

              {/* Documentation */}
              <div className="border-t border-border pt-4 space-y-2">
                <label className="text-sm font-medium">Documentation Link</label>
                <input
                  type="text"
                  placeholder="Link to docs or confluence page (optional)"
                  value={config.documentation ?? ""}
                  onChange={(e) => set({ documentation: e.target.value })}
                  disabled={disabled}
                  className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/50"
                />
              </div>
            </div>
          )}
        </>
      )}

      {/* -- Submit -------------------------------------------------- */}
      <Button
        className="w-full"
        size="lg"
        disabled={!canSubmit}
        onClick={() => {
          // If the user uploaded a structured JSON test-case file, reshape the
          // selected subset into the same flat JSON shape the pipeline form
          // produces (pipeline-test-cases.json). This guarantees the backend
          // parser sees identical input regardless of entry point. Non-JSON
          // uploads (xlsx/pdf/docx) pass through unchanged for server-side
          // parsing.
          let outFiles = testCaseFiles;
          if (
            isTestScript &&
            parsedTestCases.length > 0 &&
            selectedTestCases.size > 0
          ) {
            const subset = parsedTestCases.filter((tc, i) =>
              selectedTestCases.has(getTestCaseId(tc, i)),
            );
            const jsonPayload = subset.map((tc) => {
              const steps =
                tc.test_steps
                  ?.filter((s) => s.action)
                  .map(
                    (s) =>
                      `${s.action}${s.expected_result ? " → Expected: " + s.expected_result : ""}${s.test_data ? " [Data: " + s.test_data + "]" : ""}`,
                  ) ??
                tc.steps ??
                [];
              return {
                title: getTestCaseName(tc),
                test_case_id: tc.tc_id || tc.test_case_id,
                description: tc.description || getTestCaseName(tc),
                steps,
                expected_result:
                  tc.expected_result ||
                  tc.test_steps
                    ?.map((s) => s.expected_result)
                    .filter(Boolean)
                    .join("; ") ||
                  "",
                preconditions: tc.preconditions || [],
                layer: tc.test_case_layer || tc.layer || "",
                priority: tc.priority || "",
                tags: tc.tags || [],
              };
            });
            const blob = new Blob([JSON.stringify(jsonPayload, null, 2)], {
              type: "application/json",
            });
            const subsetFile = new File([blob], "pipeline-test-cases.json", {
              type: "application/json",
            });
            // Drop the original JSON uploads (they've been re-emitted in the
            // pipeline-aligned shape); keep any non-JSON uploads for
            // server-side parsing.
            outFiles = [
              ...testCaseFiles.filter((f) => !/\.json$/i.test(f.name)),
              subsetFile,
            ];
          }
          onSubmit(outFiles, testDataFiles, apiDocFiles);
        }}
      >
        {isTestScript
          ? "Generate Test Scripts"
          : isFramework
            ? "Generate Automation Framework"
            : "Start Code Conversion"}
      </Button>

      {isTestScript && !hasTestCaseInput && (
        <p className="text-xs text-center text-muted-foreground">
          {filePathMode ? "Add at least one test case file path to continue" : "Upload at least one test case file to continue"}
        </p>
      )}
    </div>
  );
}
