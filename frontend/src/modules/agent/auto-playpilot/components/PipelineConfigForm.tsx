"use client";

import { useState, useCallback, useRef, useMemo, useEffect } from "react";
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileText,
  Sparkles,
  PenLine,
  Upload,
  Layers,
  Code2,
  Play,
  Globe,
  X,
  Filter,
  Bot,
  FolderArchive,
  Settings2,
  Lock,
  KeyRound,
  ShieldCheck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { FilePathInput, FilePathModeToggle } from "@/components/ui/file-path-input";
import { cn } from "@/lib/utils";
import { ExistingFrameworkSubOptions } from "./ExistingFrameworkSubOptions";
import { FlowPreviewSection } from "./FlowPreviewSection";
import type {
  Framework,
  FrameworkSource,
  Language,
  ProjectConfig,
  ReportType,
  TestType,
} from "../types";

interface TestCase {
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

interface PipelineConfigFormProps {
  testCases: TestCase[];
  config: ProjectConfig;
  onConfigChange: (config: ProjectConfig) => void;
  onSubmit: (testCaseFiles: File[], testDataFiles: File[], apiDocFiles: File[]) => void;
  onUseManualInput: () => void;
  disabled?: boolean;
  humanInLoop?: boolean; // When true, show all test cases for manual selection; when false, auto-filter to "Yes" only
  /** "framework" = Auto-PlayPilot Framework & Scripts (always generates); "test-script" = uses existing framework */
  mode?: "framework" | "test-script";
}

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
    { value: "Extent",    disabled: false },
    { value: "Allure",    disabled: false },
  ],
  "Selenium:C#": [
    { value: "SpecFlow",  disabled: false },
    { value: "Allure",    disabled: false },
  ],
  "Selenium:Python": [
    { value: "HTML",      disabled: false },
    { value: "Allure",    disabled: false },
  ],
  "Playwright:JavaScript": [
    { value: "HTML",      disabled: false },
    { value: "Allure",    disabled: false },
  ],
  "Playwright:TypeScript": [
    { value: "HTML",      disabled: false },
    { value: "Allure",    disabled: false },
  ],
  "Cypress:JavaScript": [
    { value: "HTML",         disabled: false },
    { value: "Mochawesome",  disabled: false },
    { value: "Allure",       disabled: false },
  ],
  "Cypress:TypeScript": [
    { value: "HTML",         disabled: false },
    { value: "Mochawesome",  disabled: false },
    { value: "Allure",       disabled: false },
  ],
  "WebdriverIO:JavaScript": [
    { value: "HTML",      disabled: false },
    { value: "Allure",    disabled: false },
  ],
  "WebdriverIO:TypeScript": [
    { value: "HTML",      disabled: false },
    { value: "Allure",    disabled: false },
  ],
};

// Default fallback reports
const REPORTS: { value: ReportType; disabled: boolean }[] = [
  { value: "HTML",    disabled: false },
  { value: "Allure",  disabled: false },
  { value: "Extent",  disabled: false },
];

const PIPELINES: { value: string; label: string; disabled: boolean }[] = [
  { value: "github", label: "GitHub Actions", disabled: false },
  { value: "azure", label: "Azure DevOps", disabled: false },
  { value: "jenkins", label: "Jenkins", disabled: true },
];

type AutomationFilter = "all" | "Yes" | "No" | "Maybe";
type LayerFilter = "all" | "UI" | "API" | "E2E" | "Database";

// Upload Zone Component
interface UploadZoneProps {
  files: File[];
  accept: string;
  label: string;
  hint: string;
  onAdd: (files: FileList | null) => void;
  onRemove: (index: number) => void;
  disabled?: boolean;
}

function UploadZone({ files, accept, label, hint, onAdd, onRemove, disabled }: UploadZoneProps) {
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      setDragging(false);
      onAdd(e.dataTransfer.files);
    },
    [onAdd]
  );

  return (
    <div className="space-y-2">
      <label className="text-sm font-medium">
        {label}
        <span className="text-xs text-muted-foreground font-normal ml-2">{hint}</span>
      </label>
      <div
        className={cn(
          "relative flex flex-col items-center justify-center min-h-[80px] rounded-xl border-2 border-dashed transition-colors",
          disabled ? "opacity-50 cursor-not-allowed" : "cursor-pointer",
          dragging ? "border-primary bg-primary/5" : "border-border hover:border-primary/40 bg-background"
        )}
        onDragOver={(e) => { if (!disabled) { e.preventDefault(); setDragging(true); } }}
        onDragLeave={() => setDragging(false)}
        onDrop={disabled ? undefined : handleDrop}
        onClick={() => !disabled && inputRef.current?.click()}
      >
        <input
          ref={inputRef}
          type="file"
          multiple
          accept={accept}
          className="hidden"
          disabled={disabled}
          onChange={(e) => onAdd(e.target.files)}
        />
        {files.length === 0 ? (
          <div className="flex flex-col items-center gap-2 text-center px-6 py-3">
            <Upload className="w-5 h-5 text-muted-foreground" />
            <p className="text-sm text-muted-foreground">Drop files or click to browse</p>
          </div>
        ) : (
          <div className="flex flex-wrap gap-2 p-3 w-full" onClick={(e) => e.stopPropagation()}>
            {files.map((f, i) => (
              <div key={i} className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-primary/10 text-xs">
                <FileText className="w-3 h-3 text-primary shrink-0" />
                <span className="max-w-[160px] truncate">{f.name}</span>
                <button type="button" onClick={() => onRemove(i)} className="text-muted-foreground hover:text-destructive transition-colors">
                  <X className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function PipelineConfigForm({
  testCases,
  config,
  onConfigChange,
  onSubmit,
  onUseManualInput,
  disabled,
  humanInLoop = true,
  mode = "test-script",
}: PipelineConfigFormProps) {
  // Set the correct pipeline mode on mount so the hook's config state is correct before any submission
  useEffect(() => {
    const targetMode = mode === "framework" ? "framework" : "test-script";
    const patch: Partial<ProjectConfig> = {};
    if (config.mode !== targetMode) patch.mode = targetMode;
    if (Object.keys(patch).length > 0) {
      onConfigChange({ ...config, ...patch });
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // When Human in Loop is NOT enabled, auto-filter to only "Yes" automation test cases
  // When Human in Loop IS enabled, show all test cases for manual review/selection
  const eligibleTestCases = useMemo(() => {
    if (!humanInLoop) {
      return testCases.filter((tc) => {
        const hint = tc.automation_hint || tc.automated || "";
        return hint.toLowerCase() === "yes";
      });
    }
    return testCases;
  }, [testCases, humanInLoop]);

  // Generate stable IDs for test cases
  const testCaseIds = useMemo(() => {
    return eligibleTestCases.map((tc, index) => tc.tc_id || tc.test_case_id || `tc-${index}`);
  }, [eligibleTestCases]);

  const [selectedTestCases, setSelectedTestCases] = useState<Set<string>>(
    new Set(testCaseIds)
  );
  const [expandedTestCase, setExpandedTestCase] = useState<string | null>(null);
  const [apiDocFiles, setApiDocFiles] = useState<File[]>([]);
  const [apiDocPaths, setApiDocPaths] = useState<string[]>([]);
  const [apiDocsEnabled, setApiDocsEnabled] = useState(false);
  const [webUIEnabled, setWebUIEnabled] = useState(false);
  const [authEnabled, setAuthEnabled] = useState(false);
  const [authMethod, setAuthMethod] = useState<"basic" | "sso">("basic");
  const [testDataFiles, setTestDataFiles] = useState<File[]>([]);
  const [testDataEnabled, setTestDataEnabled] = useState(false);
  const [testDataPaths, setTestDataPaths] = useState<string[]>([]);
  const [filePathMode, setFilePathMode] = useState(false);
  const [frameworkSource, setFrameworkSource] = useState<FrameworkSource>("generate");
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [pipelineEnabled, setPipelineEnabled] = useState(false);
  const [bddEnabled, setBddEnabled] = useState(false);
  const [automationFilter, setAutomationFilter] = useState<AutomationFilter>("all");
  const [layerFilter, setLayerFilter] = useState<LayerFilter>("all");

  // Keep the local BDD toggle in sync with config.bddEnabled so it reflects
  // auto-detection performed during framework analysis.
  useEffect(() => {
    if (config.bddEnabled !== bddEnabled) {
      setBddEnabled(Boolean(config.bddEnabled));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config.bddEnabled]);

  // Filter test cases based on selected filters
  const filteredTestCases = useMemo(() => {
    return eligibleTestCases.filter((tc) => {
      // Automation filter
      if (automationFilter !== "all") {
        const hint = tc.automation_hint || tc.automated || "";
        if (hint.toLowerCase() !== automationFilter.toLowerCase()) {
          return false;
        }
      }
      // Layer filter
      if (layerFilter !== "all") {
        const layer = tc.test_case_layer || tc.layer || "";
        if (layer.toUpperCase() !== layerFilter.toUpperCase()) {
          return false;
        }
      }
      return true;
    });
  }, [eligibleTestCases, automationFilter, layerFilter]);

  // Get unique values for filters
  const automationValues = useMemo(() => {
    const values = new Set<string>();
    eligibleTestCases.forEach((tc) => {
      const hint = tc.automation_hint || tc.automated;
      if (hint) values.add(hint);
    });
    return Array.from(values);
  }, [eligibleTestCases]);

  const layerValues = useMemo(() => {
    const values = new Set<string>();
    eligibleTestCases.forEach((tc) => {
      const layer = tc.test_case_layer || tc.layer;
      if (layer) values.add(layer);
    });
    return Array.from(values);
  }, [eligibleTestCases]);

  const set = (patch: Partial<ProjectConfig>) => onConfigChange({ ...config, ...patch });

  const toggleTestCase = (id: string) => {
    const next = new Set(selectedTestCases);
    if (next.has(id)) {
      next.delete(id);
    } else {
      next.add(id);
    }
    setSelectedTestCases(next);
  };

  const toggleAll = () => {
    const filteredIds = filteredTestCases.map((tc, index) => tc.tc_id || tc.test_case_id || `tc-${testCases.indexOf(tc)}`);
    const allFilteredSelected = filteredIds.every((id) => selectedTestCases.has(id));
    
    if (allFilteredSelected) {
      // Deselect all filtered
      const next = new Set(selectedTestCases);
      filteredIds.forEach((id) => next.delete(id));
      setSelectedTestCases(next);
    } else {
      // Select all filtered
      const next = new Set(selectedTestCases);
      filteredIds.forEach((id) => next.add(id));
      setSelectedTestCases(next);
    }
  };

  const toggleReport = (r: ReportType) => {
    const isSelected = config.reports.includes(r);
    if (isSelected) {
      set({ reports: [] });
    } else {
      set({ reports: [r] });
    }
  };

  // Helper to get test case name
  const getTestCaseName = (tc: TestCase): string => {
    const name = tc.title || tc.test_case_name || "";
    // If the name is just an ID (e.g., "ST1", "TC001"), prefer description
    if (name && /^[A-Z]{1,4}[\-_]?\d+$/i.test(name.trim()) && tc.description) {
      return tc.description;
    }
    return name || tc.description || "Untitled Test Case";
  };

  // Helper to get test case ID
  const getTestCaseId = (tc: TestCase, index: number): string => {
    return tc.tc_id || tc.test_case_id || `tc-${index}`;
  };

  const formatTestCaseAsText = (tc: TestCase): string => {
    let text = `Test Case: ${getTestCaseName(tc)}\n`;
    if (tc.description) text += `Description: ${tc.description}\n`;
    const testType = tc.test_type || tc.test_case_layer || tc.layer;
    if (testType) text += `Type: ${testType}\n`;
    const layer = tc.test_case_layer || tc.layer;
    if (layer) text += `Layer: ${layer}\n`;
    if (tc.automation_hint) text += `Automation: ${tc.automation_hint}\n`;
    
    if (tc.preconditions?.length) {
      text += `\nPreconditions:\n`;
      tc.preconditions.forEach((p, i) => {
        text += `${i + 1}. ${p}\n`;
      });
    }
    
    // Support both test_steps array and steps array
    if (tc.test_steps?.length) {
      text += `\nTest Steps:\n`;
      tc.test_steps.forEach((step) => {
        text += `Step ${step.step_number || "?"}: ${step.action}\n`;
        text += `  Expected: ${step.expected_result}\n`;
        if (step.test_data) text += `  Data: ${step.test_data}\n`;
      });
    } else if (tc.steps?.length) {
      text += `\nTest Steps:\n`;
      tc.steps.forEach((step, i) => {
        text += `Step ${i + 1}: ${step}\n`;
      });
      if (tc.expected_result) {
        text += `Expected Result: ${tc.expected_result}\n`;
      }
    }
    
    return text;
  };

  const handleSubmit = () => {
    const selectedTCs = testCases.filter(
      (tc, index) => selectedTestCases.has(getTestCaseId(tc, index))
    );

    // Create a JSON file — the backend's JSON parser extracts structured test cases
    // (title, steps, expected result) far more reliably than plain text
    const jsonPayload = selectedTCs.map((tc) => {
      const steps = tc.test_steps
        ?.filter((s) => s.action)
        .map((s) => `${s.action}${s.expected_result ? ' → Expected: ' + s.expected_result : ''}${s.test_data ? ' [Data: ' + s.test_data + ']' : ''}`)
        ?? tc.steps
        ?? [];
      return {
        title: getTestCaseName(tc),
        test_case_id: tc.tc_id || tc.test_case_id,
        description: tc.description || getTestCaseName(tc),
        steps,
        expected_result: tc.expected_result
          || tc.test_steps?.map((s) => s.expected_result).filter(Boolean).join("; ")
          || "",
        preconditions: tc.preconditions || [],
        layer: tc.test_case_layer || tc.layer || "",
        priority: tc.priority || "",
        tags: tc.tags || [],
      };
    });

    const blob = new Blob([JSON.stringify(jsonPayload, null, 2)], { type: "application/json" });
    const file = new File([blob], "pipeline-test-cases.json", { type: "application/json" });

    // In filepath mode, set paths on config so the service uses the proxy BFF
    if (filePathMode && (testDataPaths.length > 0 || apiDocPaths.length > 0)) {
      onConfigChange({
        ...config,
        filePathMode: true,
        testDataFilePaths: testDataEnabled ? testDataPaths : [],
        apiDocFilePaths: apiDocsEnabled ? apiDocPaths : [],
      });
      // Pass the in-memory test case file; empty arrays for data/doc files
      // (the service will send paths via the proxy instead)
      onSubmit([file], [], []);
    } else {
      onSubmit([file], testDataEnabled ? testDataFiles : [], apiDocsEnabled ? apiDocFiles : []);
    }
  };

  const addFiles = (
    setter: React.Dispatch<React.SetStateAction<File[]>>,
    incoming: FileList | null
  ) => {
    if (!incoming) return;
    setter((prev) => [...prev, ...Array.from(incoming)]);
  };

  const removeFile = (
    setter: React.Dispatch<React.SetStateAction<File[]>>,
    index: number
  ) => setter((prev) => prev.filter((_, i) => i !== index));

  const apiSelected = config.testTypes.includes("API");

  const canSubmit =
    !disabled &&
    selectedTestCases.size > 0 &&
    config.framework &&
    config.language &&
    (!config.testTypes.includes("Web UI") || !webUIEnabled || !!config.appUrl?.trim());

  return (
    <div className="space-y-6">
      {/* Pipeline Source Banner */}
      <div className="flex items-center justify-between p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-emerald-100 dark:bg-emerald-900/50 flex items-center justify-center">
            <Sparkles className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
          </div>
          <div>
            <p className="font-medium text-emerald-800 dark:text-emerald-200">
              Test Cases from CaseGeni
            </p>
            <p className="text-sm text-emerald-600 dark:text-emerald-400">
              {eligibleTestCases.length} {humanInLoop ? "total" : "automatable"} test cases ready for script generation
              {!humanInLoop && testCases.length !== eligibleTestCases.length && (
                <span className="ml-1 text-emerald-500">
                  ({testCases.length - eligibleTestCases.length} non-automatable filtered out)
                </span>
              )}
            </p>
          </div>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={onUseManualInput}
          className="gap-2"
        >
          <PenLine className="w-4 h-4" />
          Use Manual Input
        </Button>
      </div>

      {/* Automation Filter Notice - only when NOT in Human in Loop mode */}
      {!humanInLoop && testCases.length !== eligibleTestCases.length && (
        <div className="flex items-center gap-3 p-3 rounded-lg bg-primary/5 border border-primary/20">
          <Bot className="w-5 h-5 text-primary" />
          <div className="flex-1">
            <p className="text-sm font-medium text-primary">Auto-Filtering: Automatable Test Cases Only</p>
            <p className="text-xs text-muted-foreground">
              Only test cases marked as "Automation: Yes" are eligible for script generation.
              <span className="ml-1">{testCases.length - eligibleTestCases.length} test cases with "No" or "Maybe" are excluded.</span>
              <span className="ml-1 text-primary/80">Enable "Human in Loop" mode to manually select from all test cases.</span>
            </p>
          </div>
        </div>
      )}

      {/* Human in Loop Mode Notice */}
      {humanInLoop && (
        <div className="flex items-center gap-3 p-3 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800">
          <Bot className="w-5 h-5 text-amber-600 dark:text-amber-400" />
          <div className="flex-1">
            <p className="text-sm font-medium text-amber-700 dark:text-amber-300">Human in the Loop Mode</p>
            <p className="text-xs text-amber-600/80 dark:text-amber-400/80">
              All test cases are available for manual selection. Review and select the test cases you want to generate scripts for.
            </p>
          </div>
        </div>
      )}

      {/* Test Case Selection */}
      <div className="rounded-xl border border-border bg-card">
        <div className="flex flex-col gap-3 p-4 border-b border-border">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <FileText className="w-4 h-4 text-muted-foreground" />
              <span className="font-medium">Select Test Cases for Script Generation</span>
              {(() => {
                // Count selections within the CURRENT filtered view, not
                // the global set, so the badge never shows a count
                // larger than the visible rows. We also surface the
                // total selected (across all filters) when it differs.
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
            <Button variant="ghost" size="sm" onClick={toggleAll}>
              {(() => {
                const filteredIds = filteredTestCases.map((tc, i) => getTestCaseId(tc, i));
                const allFilteredSelected = filteredIds.length > 0 && filteredIds.every((id) => selectedTestCases.has(id));
                return allFilteredSelected ? "Deselect All" : "Select All";
              })()}
            </Button>
          </div>
          
          {/* Filters */}
          <div className="flex items-center gap-4 flex-wrap">
            <div className="flex items-center gap-2">
              <span className="text-xs text-muted-foreground">Automation:</span>
              <select
                value={automationFilter}
                onChange={(e) => setAutomationFilter(e.target.value as AutomationFilter)}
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
              >
                Clear Filters
              </Button>
            )}
          </div>
        </div>

        <div className="max-h-[300px] overflow-y-auto divide-y divide-border">
          {filteredTestCases.length === 0 ? (
            <div className="p-8 text-center text-muted-foreground">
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
                    onClick={() => toggleTestCase(id)}
                  >
                    <div
                      className={cn(
                        "w-5 h-5 rounded border-2 flex items-center justify-center mt-0.5 shrink-0 transition-colors",
                        selectedTestCases.has(id)
                        ? "bg-primary border-primary"
                        : "border-border"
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
                      <p className="font-medium truncate">
                        {getTestCaseName(tc)}
                      </p>
                      {/* Automation Badge */}
                      {automationHint && (
                        <span className={cn(
                          "text-xs px-2 py-0.5 rounded-full font-medium",
                          automationHint.toLowerCase() === "yes" && "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400",
                          automationHint.toLowerCase() === "no" && "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400",
                          automationHint.toLowerCase() === "maybe" && "bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400"
                        )}>
                          Auto: {automationHint}
                        </span>
                      )}
                      {/* Layer/Type Badge */}
                      {testLayer && (
                        <span className={cn(
                          "text-xs px-2 py-0.5 rounded-full font-medium",
                          testLayer.toUpperCase().includes("API") && "bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-400",
                          testLayer.toUpperCase().includes("UI") && "bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400",
                          testLayer.toUpperCase().includes("E2E") && "bg-indigo-100 text-indigo-700 dark:bg-indigo-900/30 dark:text-indigo-400",
                          testLayer.toUpperCase() === "WEB" && "bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400"
                        )}>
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

                {/* Expanded Test Case Details */}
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

      {/* Test Data Files with Toggle */}
      <div className="rounded-xl border border-border bg-card p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <label className="text-sm font-medium">Test Data Files</label>
            <button
              type="button"
              onClick={() => {
                setTestDataEnabled(!testDataEnabled);
                if (testDataEnabled) setTestDataFiles([]);
              }}
              disabled={disabled}
              className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${
                testDataEnabled ? "bg-primary" : "bg-muted"
              } ${disabled ? "opacity-50 cursor-not-allowed" : "cursor-pointer"}`}
            >
              <span
                className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                  testDataEnabled ? "translate-x-4" : "translate-x-1"
                }`}
              />
            </button>
          </div>
          {testDataEnabled && (
            <FilePathModeToggle enabled={filePathMode} onToggle={setFilePathMode} disabled={disabled} />
          )}
        </div>
        {testDataEnabled && (
          filePathMode ? (
            <div className="space-y-2">
              <FilePathInput
                onPathCollected={(p) => setTestDataPaths((prev) => [...prev, p])}
                placeholder="/path/to/test_data.json"
                disabled={disabled}
              />
              {testDataPaths.length > 0 && (
                <div className="flex flex-wrap gap-2 p-3 rounded-xl border-2 border-dashed border-border bg-background">
                  {testDataPaths.map((p, i) => (
                    <div key={i} className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-primary/10 text-xs">
                      <FileText className="w-3 h-3 text-primary shrink-0" />
                      <span className="max-w-[160px] truncate">{p.split("/").pop()}</span>
                      <button type="button" onClick={() => setTestDataPaths((prev) => prev.filter((_, j) => j !== i))} className="text-muted-foreground hover:text-destructive transition-colors">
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

      {/* Framework Source Selection — hidden when mode is 'framework' (Auto-PlayPilot Framework & Scripts always generates new).
          In test-script mode the agent always uses an existing framework, so we skip the Generate-New/Use-Existing
          toggle and render the existing-framework sub-options directly. */}
      {mode !== "framework" && <div className="rounded-xl border border-border bg-card p-5 space-y-4">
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
            onClick={() => setFrameworkSource("generate")}
            className={cn(
              "flex items-center gap-3 p-3 rounded-xl border-2 transition-all text-left",
              frameworkSource === "generate"
                ? "border-primary bg-primary/5"
                : "border-border bg-background hover:border-primary/40",
            )}
          >
            <div className={cn(
              "p-2 rounded-lg",
              frameworkSource === "generate" ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground"
            )}>
              <Sparkles className="w-4 h-4" />
            </div>
            <div>
              <p className={cn(
                "text-sm font-medium",
                frameworkSource === "generate" ? "text-primary" : "text-foreground"
              )}>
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
                  frameworkSource !== "generate"
                    ? "text-primary"
                    : "text-foreground",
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

        {/* Existing Framework Sub-options (Upload ZIP / GitHub / Azure DevOps + detection) */}
        {frameworkSource !== "generate" && (
          <ExistingFrameworkSubOptions
            frameworkSource={frameworkSource}
            setFrameworkSource={setFrameworkSource}
            disabled={disabled}
            config={config}
            onPatchConfig={set}
          />
        )}
      </div>}

      {/* Framework Configuration — only shown when generating a new framework.
          When using an existing framework, framework/language/BDD are detected
          from the repo (shown in the "Framework detected" card above) so manual
          selection is unnecessary and would be ignored on the backend. */}
      {frameworkSource === "generate" && (
      <div className="rounded-xl border border-border bg-card p-5 space-y-4">
        <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">
          Framework &amp; Language
        </h3>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-start">
          {/* Framework Selection */}
          <div className="space-y-2">
            <label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
              Framework
            </label>
            <div className="grid grid-cols-2 gap-2">
              {FRAMEWORKS.map((fw) => (
                <button
                  key={fw.value}
                  type="button"
                  disabled={fw.disabled || disabled}
                  onClick={() => {
                    if (fw.disabled) return;
                    const allowedLangs = FRAMEWORK_LANGUAGES[fw.value];
                    const currentLangAllowed = !allowedLangs || allowedLangs.includes(config.language);
                    const newLang = currentLangAllowed ? config.language : allowedLangs![0];
                    const reportKey = `${fw.value}:${newLang}`;
                    const availableReports = FRAMEWORK_LANGUAGE_REPORTS[reportKey];
                    const newReports = availableReports
                      ? [availableReports[0].value]
                      : config.reports;
                    set({ framework: fw.value, language: newLang, reports: newReports });
                  }}
                  className={cn(
                    "px-3 py-2 rounded-lg text-sm font-medium border transition-all text-left h-full",
                    config.framework === fw.value && !fw.disabled
                      ? "bg-primary text-primary-foreground border-primary"
                      : fw.disabled
                      ? "bg-muted text-muted-foreground border-border opacity-40 cursor-not-allowed"
                      : "bg-background text-foreground border-border hover:border-primary/40",
                  )}
                >
                  {fw.value}
                  {fw.disabled && (
                    <span className="block text-[10px] font-normal opacity-60">
                      Coming soon
                    </span>
                  )}
                </button>
              ))}
            </div>
          </div>

          {/* Language Selection */}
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

        {/* BDD Support Toggle */}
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
              className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${
                bddEnabled ? "bg-primary" : "bg-muted"
              } ${disabled ? "opacity-50 cursor-not-allowed" : "cursor-pointer"}`}
            >
              <span
                className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                  bddEnabled ? "translate-x-4" : "translate-x-1"
                }`}
              />
            </button>
          </div>
          {bddEnabled && (
            <p className="text-xs text-muted-foreground bg-muted/50 rounded-lg p-2 mt-3">
              💡 <strong>BDD Enabled:</strong> Scripts will use Cucumber with step definitions, feature files, and Gherkin syntax.
            </p>
          )}
        </div>
      </div>
      )}

      {/* Test Type */}
      <div className="rounded-xl border border-border bg-card p-5 space-y-4">
        <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">
          Test Type
        </h3>

        <div className="flex gap-3">
          {(["Web UI", "API"] as const).map((tt) => {
            const active = config.testTypes.includes(tt);
            return (
              <button
                key={tt}
                type="button"
                disabled={disabled}
                onClick={() => {
                  const next = config.testTypes.includes(tt)
                    ? config.testTypes.filter((t) => t !== tt)
                    : [...config.testTypes, tt];
                  if (next.length > 0) set({ testTypes: next });
                }}
                className={cn(
                  "flex-1 py-3 rounded-xl border-2 text-sm font-semibold transition-all",
                  active
                    ? "border-primary bg-primary/5 text-primary"
                    : "border-border bg-background text-foreground hover:border-primary/40",
                )}
              >
                {tt === "Web UI" ? <Globe className="w-4 h-4 inline mr-2" /> : <Code2 className="w-4 h-4 inline mr-2" />}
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
        {config.testTypes.includes("Web UI") && (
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
                      config.appUrl.trim() && (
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
                      Authentication
                    </label>
                    <div className="flex items-center justify-end gap-3 h-[38px]">
                      <span className="text-sm font-medium">Enable authentication</span>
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

        {/* Flow Preview (opt-in) — only when Web UI is enabled and an app URL
            is provided. Drives a Playwright walk of the test cases against
            the live URL to produce screenshots + step timeline. */}
        {config.testTypes.includes("Web UI") &&
          webUIEnabled &&
          (config.appUrl?.trim() ?? "") !== "" && (
            <FlowPreviewSection
              value={config.flowPreview || {}}
              disabled={disabled}
              onChange={(patch) => set({ flowPreview: { ...(config.flowPreview || {}), ...patch } })}
            />
          )}

        {/* API Documentation (if API selected) */}
        {apiSelected && (
          <div className="pt-4 border-t border-border space-y-3">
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
                  apiDocsEnabled ? "bg-primary" : "bg-muted"
                )}
              >
                <span
                  className={cn(
                    "pointer-events-none inline-block h-5 w-5 rounded-full bg-white shadow-lg transition-transform duration-200",
                    apiDocsEnabled ? "translate-x-5" : "translate-x-0"
                  )}
                />
              </button>
            </div>

            {apiDocsEnabled && (
              filePathMode ? (
                <div className="space-y-2">
                  <FilePathInput
                    onPathCollected={(p) => setApiDocPaths((prev) => [...prev, p])}
                    placeholder="/path/to/openapi.json"
                    disabled={disabled}
                  />
                  {apiDocPaths.length > 0 && (
                    <div className="flex flex-wrap gap-2 p-3 rounded-xl border-2 border-dashed border-border bg-background">
                      {apiDocPaths.map((p, i) => (
                        <div key={i} className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-primary/10 text-xs">
                          <FileText className="w-3 h-3 text-primary shrink-0" />
                          <span className="max-w-[160px] truncate">{p.split("/").pop()}</span>
                          <button type="button" onClick={() => setApiDocPaths((prev) => prev.filter((_, j) => j !== i))} className="text-muted-foreground hover:text-destructive transition-colors">
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <UploadZone
                  files={apiDocFiles}
                  accept=".json,.yaml,.yml"
                  label="API Spec Files"
                  hint="OpenAPI, Swagger, or Postman Collection (JSON / YAML)"
                  onAdd={(fl) => addFiles(setApiDocFiles, fl)}
                  onRemove={(i) => removeFile(setApiDocFiles, i)}
                  disabled={disabled}
                />
              )
            )}
          </div>
        )}
      </div>

      {/* Report Format */}
      {(() => {
        const reportKey = `${config.framework}:${config.language}`;
        const baseReports = FRAMEWORK_LANGUAGE_REPORTS[reportKey] ?? REPORTS;
        // Show Cucumber report option only when BDD is enabled
        const activeReports = bddEnabled
          ? [...baseReports, { value: "Cucumber" as ReportType, disabled: false }]
          : baseReports.filter(r => r.value !== "Cucumber");
        return (
      <div className="rounded-xl border border-border bg-card p-5 space-y-4">
        <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">
          Report Format
        </h3>
        <div className="flex flex-wrap gap-2">
          {activeReports.map((r) => (
            <button
              key={r.value}
              type="button"
              disabled={r.disabled || disabled}
              onClick={() => !r.disabled && toggleReport(r.value)}
              className={cn(
                "px-3 py-2 rounded-lg border text-sm font-medium transition-all",
                config.reports.includes(r.value) && !r.disabled
                  ? "bg-primary text-primary-foreground border-primary"
                  : "border-border hover:border-primary/40",
                r.disabled && "opacity-50 cursor-not-allowed"
              )}
            >
              {r.value}
            </button>
          ))}
        </div>
      </div>
        );
      })()}

      {/* Additional Options */}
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
              className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${
                pipelineEnabled ? "bg-primary" : "bg-muted"
              } ${disabled ? "opacity-50 cursor-not-allowed" : "cursor-pointer"}`}
            >
              <span
                className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                  pipelineEnabled ? "translate-x-4" : "translate-x-1"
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

      {/* Generate Button */}
      <Button
        className="w-full"
        size="lg"
        disabled={!canSubmit}
        onClick={handleSubmit}
      >
        <Play className="w-4 h-4 mr-2" />
        Generate {config.framework} Test Scripts for {selectedTestCases.size} Test{" "}
        {selectedTestCases.size === 1 ? "Case" : "Cases"}
      </Button>
    </div>
  );
}
