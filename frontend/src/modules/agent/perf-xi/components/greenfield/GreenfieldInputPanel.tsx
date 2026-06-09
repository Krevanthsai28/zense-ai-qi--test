"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ChevronDown, FileUp, Play, RotateCcw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { FilePathInput, FilePathModeToggle } from "@/components/ui/file-path-input";
import { cn } from "@/lib/utils";
import { useSector } from "@/modules/sector";

/** Parse a visitor count string that may carry M / K / B suffixes.
 *  "5M" → 5_000_000,  "2.8m" → 2_800_000,  "500k" → 500_000,  "1200000" → 1_200_000 */
function parseVisitorCount(raw: string): number {
  const cleaned = raw.replace(/,/g, "").trim();
  const lower = cleaned.toLowerCase();
  if (!lower) return 0;
  if (lower.endsWith("b")) return (parseFloat(lower) || 0) * 1_000_000_000;
  if (lower.endsWith("m")) return (parseFloat(lower) || 0) * 1_000_000;
  if (lower.endsWith("k")) return (parseFloat(lower) || 0) * 1_000;
  return parseFloat(lower.replace(/[^0-9.]/g, "")) || 0;
}

// --- MAU Platform Benchmark data (from CPM reference table) -----------------

type MauBenchmarkRow = {
  category: string;
  userType: string;
  systems: string;
  mauRange: string;
  representativeMau: number;
};

const MAU_BENCHMARKS: Record<string, MauBenchmarkRow[]> = {
  bfsi: [
    { category: "Internal / Enterprise",         userType: "Employees, agents",  systems: "Core banking, underwriting",        mauRange: "50K – 300K",   representativeMau: 150_000    },
    { category: "Mid-scale Customer Platforms",  userType: "Retail customers",   systems: "Mobile banking, insurance portals", mauRange: "200K – 1.5M", representativeMau: 800_000    },
    { category: "High-scale Consumer Platforms", userType: "Global users",        systems: "Digital banks, super apps",         mauRange: "5M – 50M+",   representativeMau: 10_000_000 },
  ],
  mcs: [
    { category: "Internal / Supply Chain",       userType: "Employees, vendors", systems: "SCM, POS, inventory",               mauRange: "50K – 300K",  representativeMau: 150_000    },
    { category: "Mid-scale",                      userType: "Customers",          systems: "Regional retail, food apps",        mauRange: "200K – 800K", representativeMau: 500_000    },
    { category: "High-scale Consumer Platforms", userType: "Mass users",          systems: "Amazon, Swiggy",                    mauRange: "5M – 100M+",  representativeMau: 15_000_000 },
  ],
  hls: [
    { category: "Internal / Clinical Systems",   userType: "Doctors, staff",     systems: "EMR/EHR systems",                   mauRange: "20K – 150K",  representativeMau: 80_000     },
    { category: "Mid-scale Patient Platforms",   userType: "Patients",           systems: "Appointment, health portals",       mauRange: "50K – 300K",  representativeMau: 150_000    },
    { category: "High-scale Digital Health",     userType: "Population users",   systems: "National health apps",              mauRange: "1M – 10M+",   representativeMau: 3_000_000  },
  ],
  tmt: [
    { category: "Internal / Enterprise Systems", userType: "Employees, ops",     systems: "OSS/BSS, CMS",                      mauRange: "50K – 300K",  representativeMau: 150_000    },
    { category: "Mid-scale Consumer Platforms",  userType: "Subscribers",        systems: "Telecom apps, OTT",                 mauRange: "500K – 5M",   representativeMau: 2_000_000  },
    { category: "High-scale Digital Platforms",  userType: "Global audience",    systems: "Netflix, YouTube",                  mauRange: "10M – 100M+", representativeMau: 25_000_000 },
  ],
};

function fmtMau(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(0)}M`;
  if (n >= 1_000)     return `${(n / 1_000).toFixed(0)}K`;
  return String(n);
}

// --- Document type catalogue -------------------------------------------------

type DocTypeKey =
  | "brd"
  | "frd"
  | "api_specs"
  | "architecture"
  | "user_stories"
  | "screen_flows"
  | "nfr_strategy";

const DOC_TYPES: { key: DocTypeKey; label: string; shortLabel: string; accept: string }[] = [
  { key: "brd",          label: "BRD - Business Requirements Document",            shortLabel: "BRD",           accept: ".pdf,.docx,.md,.txt" },
  { key: "frd",          label: "FRD - Functional Requirements Document",           shortLabel: "FRD",           accept: ".pdf,.docx,.md,.txt" },
  { key: "api_specs",    label: "API Specifications (OpenAPI / Swagger / Postman)", shortLabel: "API Specs",     accept: ".yaml,.yml,.json,.pdf,.docx,.md,.txt" },
  { key: "architecture", label: "Architecture - System & Infrastructure Design",    shortLabel: "Architecture",  accept: ".pdf,.docx,.md,.txt" },
  { key: "user_stories", label: "User Stories",                                     shortLabel: "User Stories",  accept: ".pdf,.docx,.md,.txt" },
  { key: "screen_flows", label: "Screen Flows",                                     shortLabel: "Screen Flows",  accept: ".pdf,.docx,.md,.txt" },
  { key: "nfr_strategy", label: "NFR Strategy Document",                            shortLabel: "NFR Strategy",  accept: ".pdf,.docx,.md,.txt" },
];

export const ALL_TEST_TYPES = ["Baseline", "Soak", "Stress", "Peak (Burst)", "Spike"] as const;
export type TestType = typeof ALL_TEST_TYPES[number];

export interface GreenfieldRunItem {
  docType: DocTypeKey;
  label: string;
  file?: File;
  filePath?: string;
}

interface GreenfieldInputPanelProps {
  onBack: () => void;
  onRun: (items: GreenfieldRunItem[], additionalContext: string, region: string, selectedTestTypes: string[], projectName: string, specifyApplication: string) => void;
}

// --- Main Panel --------------------------------------------------------------

export function GreenfieldInputPanel({ onBack, onRun }: GreenfieldInputPanelProps) {
  const { sectorConfig } = useSector();
  const sectorId    = sectorConfig?.id    ?? "bfsi";
  const sectorLabel = sectorConfig?.label ?? "BFSI";

  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [checkedTypes, setCheckedTypes] = useState<Set<DocTypeKey>>(new Set());
  const [uploadedDocs, setUploadedDocs] = useState<Map<DocTypeKey, File>>(new Map());
  const [uploadedPaths, setUploadedPaths] = useState<Map<DocTypeKey, string>>(new Map());
  const [additionalContext, setAdditionalContext] = useState("");
  const [filePathMode, setFilePathMode] = useState(false);
  const [region, setRegion] = useState("");
  const [projectName, setProjectName] = useState("");
  const [specifyApplication, setSpecifyApplication] = useState("");
  // MAU input mode
  const [mauInputMode, setMauInputMode] = useState<"volumetric" | "platform">("volumetric");
  // Volumetric data state
  const [visitorType, setVisitorType] = useState<"monthly" | "daily">("monthly");
  const [visitorCount, setVisitorCount] = useState("");
  // Platform Range state
  const [selectedPlatformIdx, setSelectedPlatformIdx] = useState<number | null>(null);
  // Test type selection
  const [selectedTestTypes, setSelectedTestTypes] = useState<Set<string>>(new Set(ALL_TEST_TYPES));
  const [testTypeDropdownOpen, setTestTypeDropdownOpen] = useState(false);
  const testTypeDropdownRef = useRef<HTMLDivElement>(null);
  const fileInputRefs = useRef<Map<DocTypeKey, HTMLInputElement | null>>(new Map());
  const dropdownRef = useRef<HTMLDivElement>(null);

  const selectedCount = checkedTypes.size;
  const readyCount = filePathMode ? uploadedPaths.size : uploadedDocs.size;
  const canRun = selectedCount > 0 && readyCount > 0;
  const multiRun = readyCount > 1;

  // Close doc-type dropdown on outside click
  useEffect(() => {
    if (!dropdownOpen) return;
    const handler = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [dropdownOpen]);

  // Close test-type dropdown on outside click
  useEffect(() => {
    if (!testTypeDropdownOpen) return;
    const handler = (e: MouseEvent) => {
      if (testTypeDropdownRef.current && !testTypeDropdownRef.current.contains(e.target as Node)) {
        setTestTypeDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [testTypeDropdownOpen]);

  const toggleType = (key: DocTypeKey) => {
    setCheckedTypes((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
        setUploadedDocs((d) => { const nd = new Map(d); nd.delete(key); return nd; });
        setUploadedPaths((d) => { const nd = new Map(d); nd.delete(key); return nd; });
      } else {
        next.add(key);
      }
      return next;
    });
  };

  const handleFileChange = (key: DocTypeKey, e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    setUploadedDocs((prev) => new Map(prev).set(key, f));
    const ref = fileInputRefs.current.get(key);
    if (ref) ref.value = "";
  };

  const removeFile = (key: DocTypeKey) => {
    setUploadedDocs((prev) => { const next = new Map(prev); next.delete(key); return next; });
  };

  const removePath = (key: DocTypeKey) => {
    setUploadedPaths((prev) => { const next = new Map(prev); next.delete(key); return next; });
  };

  const handleFilePathModeToggle = (enabled: boolean) => {
    setFilePathMode(enabled);
    if (enabled) {
      setUploadedDocs(new Map());
      fileInputRefs.current.forEach((ref) => { if (ref) ref.value = ""; });
    } else {
      setUploadedPaths(new Map());
    }
  };

  const handleRun = () => {
    const items: GreenfieldRunItem[] = DOC_TYPES
      .filter((d) => checkedTypes.has(d.key))
      .map((d) => ({
        docType: d.key,
        label: d.label,
        file: filePathMode ? undefined : uploadedDocs.get(d.key),
        filePath: filePathMode ? uploadedPaths.get(d.key) : undefined,
      }))
      .filter((item) => item.file || item.filePath);

    // Inject MAU hint into additionalContext.
    // PATH B (Little's Law) is the ONLY calculation path — PATH A is not used.
    // BRD-extracted MAU/DAU always takes priority over user-provided values.
    let contextWithVisitors = additionalContext.trim();
    let mauNum = 0;
    let mauLabel = "";

    if (mauInputMode === "volumetric") {
      mauNum   = parseVisitorCount(visitorCount);
      mauLabel = visitorType === "monthly" ? "Monthly Active Users (MAU)" : "Daily Active Users (DAU)";
    } else if (mauInputMode === "platform" && selectedPlatformIdx !== null) {
      const rows = MAU_BENCHMARKS[sectorId] ?? [];
      const row  = rows[selectedPlatformIdx];
      if (row) {
        mauNum   = row.representativeMau;
        mauLabel = `Monthly Active Users (MAU) [Platform Range — ${row.category}]`;
      }
    }

    // Always inject PATH B enforcement
    const pathEnforcement = [
      "[WORKLOAD MODEL INSTRUCTION — MANDATORY]",
      "Calculation path: PATH B — Little's Law  (N = \u03bb \u00d7 W)",
      "Do NOT use Apps/min-based PATH A. Use Little's Law throughout.",
      ...(mauNum > 0 ? [
        "",
        "[USER-PROVIDED VISITOR VOLUME — use only if BRD/FRD does not explicitly state MAU or DAU]",
        `${mauLabel} = ${mauNum.toLocaleString()}`,
        mauInputMode === "platform" || visitorType === "monthly"
          ? `  DAU = MAU \u00f7 30 = ${Math.round(mauNum / 30).toLocaleString()}`
          : `  MAU \u2248 DAU \u00d7 30 = ${Math.round(mauNum * 30).toLocaleString()}`,
        "  Peak Users = DAU \u00d7 peak_concentration_%",
        "  Arrival Rate \u03bb = Peak Users \u00f7 3600  (users/sec)",
        "  N (Concurrent Users) = \u03bb \u00d7 session_duration_sec",
        "  Backend TPS = \u03bb \u00d7 backend_calls_per_transaction",
      ] : []),
    ].join("\n");

    contextWithVisitors = contextWithVisitors
      ? `${pathEnforcement}\n\n${contextWithVisitors}`
      : pathEnforcement;

    onRun(items, contextWithVisitors, region.trim(), Array.from(selectedTestTypes), projectName.trim(), specifyApplication.trim());
  };

  const handleReset = () => {
    setCheckedTypes(new Set());
    setUploadedDocs(new Map());
    setUploadedPaths(new Map());
    setAdditionalContext("");
    setRegion("");
    setProjectName("");
    setSpecifyApplication("");
    setMauInputMode("volumetric");
    setVisitorType("monthly");
    setVisitorCount("");
    setSelectedPlatformIdx(null);
    setSelectedTestTypes(new Set(ALL_TEST_TYPES));
    setFilePathMode(false);
    fileInputRefs.current.forEach((ref) => { if (ref) ref.value = ""; });
  };

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold">Greenfield - Input Documents</h2>
          <p className="text-sm text-muted-foreground">
            Select document types and upload a file for each. Multiple selections generate separate reports.
          </p>
        </div>
        <Button variant="ghost" size="sm" onClick={onBack}>
          <ArrowLeft className="w-3.5 h-3.5 mr-1.5" />
          Back
        </Button>
      </div>

      <div className="rounded-xl border bg-card p-5 space-y-5">

        {/* Project Name */}
        <div className="space-y-2">
          <Label htmlFor="project-name" className="text-sm font-medium">
            Project Name
          </Label>
          <p className="text-xs text-muted-foreground">
            The name of your project. Displayed as the report title in the output.
          </p>
          <Input
            id="project-name"
            type="text"
            placeholder="e.g. My Sunrise"
            value={projectName}
            onChange={(e) => setProjectName(e.target.value)}
            className="text-sm"
          />
        </div>

        {/* Specify Application */}
        <div className="space-y-2">
          <Label htmlFor="specify-application" className="text-sm font-medium">
            Specify Application{" "}
            <span className="text-muted-foreground font-normal">(Optional)</span>
          </Label>
          <p className="text-xs text-muted-foreground">
            Name the specific application or platform (e.g. <span className="font-medium">Guidewire - PolicyCenter</span>).
            The pipeline will extract user roles and journeys from your documents first; if not found,
            it will derive them from its knowledge of the specified application.
          </p>
          <Input
            id="specify-application"
            type="text"
            placeholder="e.g. Guidewire - PolicyCenter"
            value={specifyApplication}
            onChange={(e) => setSpecifyApplication(e.target.value)}
            className="text-sm"
          />
        </div>

        <hr className="border-border" />

        {/* Document type multi-select dropdown */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <Label className="text-sm font-medium">Document types</Label>
            <FilePathModeToggle enabled={filePathMode} onToggle={handleFilePathModeToggle} />
          </div>

          {/* Dropdown */}
          <div className="relative" ref={dropdownRef}>
            <button
              type="button"
              onClick={() => setDropdownOpen((o) => !o)}
              className="w-full flex items-center justify-between rounded-lg border bg-background px-3 py-2.5 text-sm text-left hover:bg-muted/30 transition-colors"
            >
              <span className={selectedCount === 0 ? "text-muted-foreground" : ""}>
                {selectedCount === 0
                  ? "Select document types…"
                  : `${selectedCount} type${selectedCount > 1 ? "s" : ""} selected`}
              </span>
              <ChevronDown
                className={cn(
                  "w-4 h-4 text-muted-foreground transition-transform",
                  dropdownOpen && "rotate-180",
                )}
              />
            </button>

            {dropdownOpen && (
              <div className="absolute z-50 mt-1 w-full rounded-lg border bg-popover shadow-lg overflow-hidden">
                {DOC_TYPES.map((d) => {
                  const isChecked = checkedTypes.has(d.key);
                  return (
                    <button
                      key={d.key}
                      type="button"
                      onClick={() => toggleType(d.key)}
                      className="w-full flex items-center gap-3 px-4 py-2.5 text-left text-sm hover:bg-muted/50 transition-colors"
                    >
                      <span
                        className={cn(
                          "w-4 h-4 rounded border-2 flex items-center justify-center shrink-0 transition-colors",
                          isChecked ? "bg-pink-500 border-pink-500" : "border-border bg-background",
                        )}
                      >
                        {isChecked && (
                          <svg className="w-2.5 h-2.5 text-white" viewBox="0 0 10 10" fill="none">
                            <path d="M1.5 5L4 7.5L8.5 2.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                          </svg>
                        )}
                      </span>
                      {d.label}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Selected type chips */}
          {selectedCount > 0 && (
            <div className="flex flex-wrap gap-2">
              {DOC_TYPES.filter((d) => checkedTypes.has(d.key)).map((d) => (
                <span
                  key={d.key}
                  className="inline-flex items-center gap-1.5 rounded-full border border-pink-500/40 bg-pink-500/10 px-3 py-1 text-xs font-medium text-pink-600 dark:text-pink-400"
                >
                  {d.shortLabel}
                  <button
                    type="button"
                    onClick={() => toggleType(d.key)}
                    className="hover:text-pink-800 dark:hover:text-pink-200"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>

        {/* File upload / filepath cards for each selected doc type */}
        {selectedCount > 0 && (
          <div className="space-y-3">
            {DOC_TYPES.filter((d) => checkedTypes.has(d.key)).map((d) => {
              const file = uploadedDocs.get(d.key);
              const path = uploadedPaths.get(d.key);
              const hasValue = filePathMode ? !!path : !!file;

              return (
                <div
                  key={d.key}
                  className={cn(
                    "rounded-lg border p-3 space-y-2 transition-colors",
                    hasValue
                      ? "border-emerald-500/40 bg-emerald-500/5"
                      : "border-border bg-muted/10",
                  )}
                >
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-medium text-muted-foreground">{d.label}</p>
                    {hasValue
                      ? <span className="text-xs text-emerald-500 font-medium">✓ ready</span>
                      : <span className="text-xs text-amber-500 font-medium">upload needed</span>
                    }
                  </div>

                  {filePathMode ? (
                    path ? (
                      <div className="flex items-center justify-between rounded-lg border bg-card px-3 py-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <FileUp className="w-4 h-4 text-pink-500 shrink-0" />
                          <p className="text-sm truncate">{path.split(/[\\/]/).pop()}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => removePath(d.key)}
                          className="text-muted-foreground hover:text-foreground ml-3 shrink-0"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    ) : (
                      <FilePathInput
                        onPathCollected={(p) =>
                          setUploadedPaths((prev) => new Map(prev).set(d.key, p))
                        }
                        placeholder="/path/to/file"
                        buttonLabel="Add"
                      />
                    )
                  ) : (
                    <>
                      {file ? (
                        <div className="flex items-center justify-between rounded-lg border bg-card px-3 py-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <FileUp className="w-4 h-4 text-pink-500 shrink-0" />
                            <div className="min-w-0">
                              <p className="text-sm truncate">{file.name}</p>
                              <p className="text-xs text-muted-foreground">
                                {(file.size / 1024).toFixed(1)} KB
                              </p>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => removeFile(d.key)}
                            className="text-muted-foreground hover:text-foreground ml-3 shrink-0"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => fileInputRefs.current.get(d.key)?.click()}
                          className="w-full rounded-lg border-2 border-dashed border-border hover:border-pink-500/50 hover:bg-muted/30 transition-colors py-4 flex flex-col items-center gap-1"
                        >
                          <FileUp className="w-4 h-4 text-muted-foreground" />
                          <span className="text-xs font-medium">Click to upload</span>
                          <span className="text-xs text-muted-foreground">
                            {d.accept.replaceAll(",", "  |  ")}
                          </span>
                        </button>
                      )}
                      <input
                        ref={(el) => { fileInputRefs.current.set(d.key, el); }}
                        type="file"
                        accept={d.accept}
                        className="hidden"
                        onChange={(e) => handleFileChange(d.key, e)}
                      />
                    </>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Multi-run notice */}
        {multiRun && (
          <div className="rounded-lg border border-pink-500/30 bg-pink-500/10 px-4 py-3">
            <p className="text-sm font-medium text-pink-600 dark:text-pink-400">
              {readyCount} document types ready — a separate report will be generated for each.
            </p>
          </div>
        )}

        <hr className="border-border" />

        {/* Region */}
        <div className="space-y-2">
          <Label htmlFor="region" className="text-sm font-medium">
            Region
          </Label>
          <p className="text-xs text-muted-foreground">
            Enter your deployment region or geography. This sets the Geography / Timezone in the workload model.
          </p>
          <Input
            id="region"
            type="text"
            placeholder="e.g. India, UK, USA, UAE, Australia…"
            value={region}
            onChange={(e) => setRegion(e.target.value)}
            className="text-sm"
          />
        </div>

        <hr className="border-border" />

        {/* MAU / Visitor Data */}
        <div className="space-y-3">
          <div>
            <Label className="text-sm font-medium">
              MAU / Visitor Data <span className="text-muted-foreground font-normal">(optional)</span>
            </Label>
            <p className="text-xs text-muted-foreground mt-1">
              Used for concurrency modelling via Little&apos;s Law (N = λ × W). If the BRD already
              contains MAU / DAU, those take priority over this value.
            </p>
          </div>

          {/* Top-level mode radio */}
          <div className="flex gap-8">
            {(["volumetric", "platform"] as const).map((mode) => (
              <label
                key={mode}
                className="flex items-center gap-2 cursor-pointer select-none"
                onClick={() => setMauInputMode(mode)}
              >
                <span
                  className={`w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 transition-colors ${
                    mauInputMode === mode ? "border-pink-500" : "border-border"
                  }`}
                >
                  {mauInputMode === mode && <span className="w-2 h-2 rounded-full bg-pink-500 block" />}
                </span>
                <span className="text-sm font-medium">
                  {mode === "volumetric" ? "Volumetric data" : "Platform Range"}
                </span>
              </label>
            ))}
          </div>

          {/* ── Option 1: Volumetric data ── */}
          {mauInputMode === "volumetric" && (
            <div className="rounded-lg border bg-muted/10 p-4 space-y-3">
              <div className="flex gap-6">
                {(["monthly", "daily"] as const).map((t) => (
                  <label
                    key={t}
                    className="flex items-center gap-2 cursor-pointer select-none"
                    onClick={() => setVisitorType(t)}
                  >
                    <span
                      className={`w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 transition-colors ${
                        visitorType === t ? "border-pink-500" : "border-border"
                      }`}
                    >
                      {visitorType === t && <span className="w-2 h-2 rounded-full bg-pink-500 block" />}
                    </span>
                    <span className="text-sm">
                      {t === "monthly" ? "Monthly visitors (MAU)" : "Daily visitors (DAU)"}
                    </span>
                  </label>
                ))}
              </div>
              <div className="flex items-center gap-3">
                <Input
                  type="text"
                  inputMode="numeric"
                  placeholder={visitorType === "monthly" ? "e.g. 2800000 or 2.8M" : "e.g. 91700"}
                  value={visitorCount}
                  onChange={(e) => setVisitorCount(e.target.value)}
                  className="text-sm max-w-xs"
                />
                {parseVisitorCount(visitorCount) > 0 && (
                  <span className="text-xs text-muted-foreground">
                    {visitorType === "monthly"
                      ? `DAU ≈ ${Math.round(parseVisitorCount(visitorCount) / 30).toLocaleString()}`
                      : `MAU ≈ ${Math.round(parseVisitorCount(visitorCount) * 30).toLocaleString()}`}
                  </span>
                )}
              </div>
            </div>
          )}

          {/* ── Option 2: Platform Range ── */}
          {mauInputMode === "platform" && (() => {
            const rows = MAU_BENCHMARKS[sectorId] ?? MAU_BENCHMARKS.bfsi;
            return (
              <div className="rounded-lg border bg-muted/10 p-4 space-y-3">
                <p className="text-xs text-muted-foreground">
                  Select the platform category that best matches your application. The representative
                  MAU will be used for concurrency modelling.
                  <span className="ml-1.5 font-semibold text-foreground">Domain: {sectorLabel}</span>
                </p>
                <div className="overflow-x-auto rounded-lg border">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="bg-[#0d1b4b] text-white">
                        <th className="w-8 px-3 py-2.5" />
                        <th className="px-3 py-2.5 font-semibold uppercase tracking-wide text-[10px] text-left">Category</th>
                        <th className="px-3 py-2.5 font-semibold uppercase tracking-wide text-[10px] text-left">User Type</th>
                        <th className="px-3 py-2.5 font-semibold uppercase tracking-wide text-[10px] text-left">Typical Systems / Examples</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((row, idx) => {
                        const isSelected = selectedPlatformIdx === idx;
                        return (
                          <tr
                            key={idx}
                            onClick={() => setSelectedPlatformIdx(idx)}
                            className={cn(
                              "border-b last:border-0 cursor-pointer transition-colors",
                              isSelected
                                ? "bg-pink-50 dark:bg-pink-950/20"
                                : idx % 2 !== 0
                                ? "bg-muted/20 hover:bg-muted/40"
                                : "hover:bg-muted/20",
                            )}
                          >
                            <td className="px-3 py-2.5 text-center">
                              <span
                                className={`inline-flex w-4 h-4 rounded-full border-2 items-center justify-center ${
                                  isSelected ? "border-pink-500" : "border-border"
                                }`}
                              >
                                {isSelected && <span className="w-2 h-2 rounded-full bg-pink-500 block" />}
                              </span>
                            </td>
                            <td className="px-3 py-2.5 font-medium">{row.category}</td>
                            <td className="px-3 py-2.5 text-muted-foreground">{row.userType}</td>
                            <td className="px-3 py-2.5 text-muted-foreground">{row.systems}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                {selectedPlatformIdx !== null && (
                  <div className="flex items-center gap-2 rounded-lg bg-pink-500/10 border border-pink-500/30 px-3 py-2">
                    <span className="text-xs font-medium text-pink-600 dark:text-pink-400">
                      Selected: {rows[selectedPlatformIdx].category} — MAU {fmtMau(rows[selectedPlatformIdx].representativeMau)}
                      &nbsp;|&nbsp; DAU ≈ {fmtMau(Math.round(rows[selectedPlatformIdx].representativeMau / 30))}
                    </span>
                  </div>
                )}
              </div>
            );
          })()}
        </div>

        <hr className="border-border" />

        {/* Additional context */}
        <div className="space-y-2">
          <Label htmlFor="additional-context" className="text-sm font-medium">
            Additional context &amp; notes
          </Label>
          <p className="text-xs text-muted-foreground">
            Known constraints, business seasonality, special scenarios, or any free-form notes the
            pipeline should consider.
          </p>
          <Textarea
            id="additional-context"
            rows={4}
            placeholder="e.g. Peak season is Nov-Jan with 3x normal traffic. System targets 99.9% uptime. Primary market is APAC..."
            value={additionalContext}
            onChange={(e) => setAdditionalContext(e.target.value)}
            className="resize-y text-sm"
          />
        </div>

        <hr className="border-border" />

        {/* Performance Test Types */}
        <div className="space-y-2">
          <Label className="text-sm font-medium">
            Performance Test Types
          </Label>
          <p className="text-xs text-muted-foreground">
            Select which test types to include in the report. All are selected by default.
          </p>
          <div className="relative" ref={testTypeDropdownRef}>
            <button
              type="button"
              onClick={() => setTestTypeDropdownOpen((o) => !o)}
              className="flex w-full items-center justify-between rounded-md border bg-background px-3 py-2 text-sm shadow-sm hover:bg-muted/30 transition-colors"
            >
              <span className="text-sm">
                {selectedTestTypes.size === ALL_TEST_TYPES.length
                  ? "All test types selected"
                  : selectedTestTypes.size === 0
                  ? "No test types selected"
                  : `${selectedTestTypes.size} test type${selectedTestTypes.size > 1 ? "s" : ""} selected`}
              </span>
              <svg className={`w-4 h-4 text-muted-foreground transition-transform ${testTypeDropdownOpen ? "rotate-180" : ""}`} fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" /></svg>
            </button>
            {testTypeDropdownOpen && (
              <div className="absolute z-50 mt-1 w-full rounded-md border bg-popover shadow-lg py-1">
                <button
                  type="button"
                  className="w-full flex items-center gap-2 px-3 py-1.5 text-xs text-muted-foreground hover:bg-muted/40 transition-colors border-b mb-1"
                  onClick={() => {
                    if (selectedTestTypes.size === ALL_TEST_TYPES.length) {
                      setSelectedTestTypes(new Set());
                    } else {
                      setSelectedTestTypes(new Set(ALL_TEST_TYPES));
                    }
                  }}
                >
                  <span className="font-medium text-foreground">
                    {selectedTestTypes.size === ALL_TEST_TYPES.length ? "Deselect all" : "Select all"}
                  </span>
                </button>
                {ALL_TEST_TYPES.map((tt) => {
                  const checked = selectedTestTypes.has(tt);
                  return (
                    <button
                      key={tt}
                      type="button"
                      onClick={() => {
                        setSelectedTestTypes((prev) => {
                          const next = new Set(prev);
                          if (next.has(tt)) { next.delete(tt); } else { next.add(tt); }
                          return next;
                        });
                      }}
                      className="w-full flex items-center gap-2.5 px-3 py-2 text-sm hover:bg-muted/40 transition-colors"
                    >
                      <span className={`w-4 h-4 rounded border-2 flex items-center justify-center shrink-0 transition-colors ${checked ? "border-pink-500 bg-pink-500" : "border-border bg-background"}`}>
                        {checked && <svg className="w-2.5 h-2.5 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" /></svg>}
                      </span>
                      <span>{tt}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
          {/* Selected test type chips */}
          {selectedTestTypes.size > 0 && selectedTestTypes.size < ALL_TEST_TYPES.length && (
            <div className="flex flex-wrap gap-1.5 pt-1">
              {ALL_TEST_TYPES.filter(tt => selectedTestTypes.has(tt)).map(tt => (
                <span key={tt} className="inline-flex items-center gap-1 rounded-full bg-pink-500/10 border border-pink-500/30 px-2 py-0.5 text-[11px] font-medium text-pink-600 dark:text-pink-400">
                  {tt}
                  <button type="button" className="hover:text-pink-800 dark:hover:text-pink-200" onClick={() => setSelectedTestTypes(prev => { const n = new Set(prev); n.delete(tt); return n; })}>×</button>
                </span>
              ))}
            </div>
          )}
        </div>

        <hr className="border-border" />

        {/* Actions */}
        <div className="flex items-center justify-between pt-2">
          <Button variant="ghost" size="sm" onClick={handleReset}>
            <RotateCcw className="w-3.5 h-3.5 mr-1.5" />
            Reset
          </Button>
          <Button
            disabled={!canRun}
            onClick={handleRun}
            className="bg-pink-600 hover:bg-pink-700 text-white"
          >
            <Play className="w-3.5 h-3.5 mr-1.5" />
            {multiRun ? `Run ${readyCount} Reports` : "Run Pipeline"}
          </Button>
        </div>
      </div>
    </div>
  );
}