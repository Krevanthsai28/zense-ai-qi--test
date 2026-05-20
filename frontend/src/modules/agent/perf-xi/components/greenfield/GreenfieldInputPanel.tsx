"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ChevronDown, FileUp, Play, RotateCcw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { FilePathInput, FilePathModeToggle } from "@/components/ui/file-path-input";
import { cn } from "@/lib/utils";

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

export interface GreenfieldRunItem {
  docType: DocTypeKey;
  label: string;
  file?: File;
  filePath?: string;
}

interface GreenfieldInputPanelProps {
  onBack: () => void;
  onRun: (items: GreenfieldRunItem[], additionalContext: string, region: string) => void;
}

// --- Main Panel --------------------------------------------------------------

export function GreenfieldInputPanel({ onBack, onRun }: GreenfieldInputPanelProps) {
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [checkedTypes, setCheckedTypes] = useState<Set<DocTypeKey>>(new Set());
  const [uploadedDocs, setUploadedDocs] = useState<Map<DocTypeKey, File>>(new Map());
  const [uploadedPaths, setUploadedPaths] = useState<Map<DocTypeKey, string>>(new Map());
  const [additionalContext, setAdditionalContext] = useState("");
  const [filePathMode, setFilePathMode] = useState(false);
  const [region, setRegion] = useState("");
  const [visitorType, setVisitorType] = useState<"monthly" | "daily">("monthly");
  const [visitorCount, setVisitorCount] = useState("");
  const fileInputRefs = useRef<Map<DocTypeKey, HTMLInputElement | null>>(new Map());
  const dropdownRef = useRef<HTMLDivElement>(null);

  const selectedCount = checkedTypes.size;
  const readyCount = filePathMode ? uploadedPaths.size : uploadedDocs.size;
  const canRun = selectedCount > 0 && readyCount > 0;
  const multiRun = readyCount > 1;

  // Close dropdown on outside click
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

    // Inject visitor volume hint into additionalContext.
    // BRD-extracted MAU/DAU always takes priority; this is a fallback only.
    let contextWithVisitors = additionalContext.trim();
    const num = parseVisitorCount(visitorCount);
    if (num > 0) {
      const isMonthly = visitorType === "monthly";
      const visitorInstruction = [
        "[USER-PROVIDED VISITOR VOLUME — use only if BRD/FRD does not explicitly state MAU or DAU]",
        isMonthly
          ? `Monthly Active Users (MAU) = ${num.toLocaleString()}`
          : `Daily Active Users (DAU) = ${num.toLocaleString()}`,
        "Calculation path: PATH B — Little's Law  (N = \u03bb \u00d7 W)",
        isMonthly
          ? `  DAU = MAU \u00f7 30 = ${Math.round(num / 30).toLocaleString()}`
          : `  MAU \u2248 DAU \u00d7 30 = ${Math.round(num * 30).toLocaleString()}`,
        "  Peak Users = DAU \u00d7 peak_concentration_%",
        "  Arrival Rate \u03bb = Peak Users \u00f7 3600  (users/sec)",
        "  N (Concurrent Users) = \u03bb \u00d7 session_duration_sec",
        "  Backend TPS = \u03bb \u00d7 backend_calls_per_transaction",
        "Do NOT use Apps/min-based PATH A for this domain — use Little's Law throughout.",
      ].join("\n");
      contextWithVisitors = contextWithVisitors
        ? `${visitorInstruction}\n\n${contextWithVisitors}`
        : visitorInstruction;
    }

    onRun(items, contextWithVisitors, region.trim());
  };

  const handleReset = () => {
    setCheckedTypes(new Set());
    setUploadedDocs(new Map());
    setUploadedPaths(new Map());
    setAdditionalContext("");
    setRegion("");
    setVisitorType("monthly");
    setVisitorCount("");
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

        {/* Visitor Volume */}
        <div className="space-y-3">
          <div>
            <Label className="text-sm font-medium">
              Visitor Volume <span className="text-muted-foreground font-normal">(optional)</span>
            </Label>
            <p className="text-xs text-muted-foreground mt-1">
              Used for Little&apos;s Law concurrency (PATH B). If the BRD already contains MAU / DAU,
              those take priority over this value.
            </p>
          </div>

          {/* Radio buttons */}
          <div className="flex gap-6">
            {(["monthly", "daily"] as const).map((t) => (
              <label key={t} className="flex items-center gap-2 cursor-pointer select-none">
                <span
                  onClick={() => setVisitorType(t)}
                  className={`w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                    visitorType === t ? "border-pink-500" : "border-border"
                  }`}
                >
                  {visitorType === t && <span className="w-2 h-2 rounded-full bg-pink-500 block" />}
                </span>
                <span className="text-sm" onClick={() => setVisitorType(t)}>
                  {t === "monthly" ? "Monthly visitors (MAU)" : "Daily visitors (DAU)"}
                </span>
              </label>
            ))}
          </div>

          {/* Count input with live DAU/MAU preview */}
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
                  ? `DAU \u2248 ${Math.round(parseVisitorCount(visitorCount) / 30).toLocaleString()}`
                  : `MAU \u2248 ${Math.round(parseVisitorCount(visitorCount) * 30).toLocaleString()}`}
              </span>
            )}
          </div>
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