"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ChevronDown, FileUp, Play, RotateCcw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { FilePathInput, FilePathModeToggle } from "@/components/ui/file-path-input";

// --- Document type catalogue -------------------------------------------------

type DocTypeKey =
  | "brd"
  | "frd"
  | "api_specs"
  | "architecture"
  | "user_stories"
  | "screen_flows"
  | "nfr_strategy";

const DOC_TYPES: { key: DocTypeKey; label: string; accept: string }[] = [
  { key: "brd",          label: "BRD - Business Requirements Document",            accept: ".pdf,.docx,.md,.txt" },
  { key: "frd",          label: "FRD - Functional Requirements Document",           accept: ".pdf,.docx,.md,.txt" },
  { key: "api_specs",    label: "API Specifications", accept: ".yaml,.yml,.json,.pdf,.docx,.md,.txt" },
  { key: "architecture", label: "Architecture - System & Infrastructure Design",    accept: ".pdf,.docx,.md,.txt" },
  { key: "user_stories", label: "User Stories",                                     accept: ".pdf,.docx,.md,.txt" },
  { key: "screen_flows", label: "Screen Flows",                                     accept: ".pdf,.docx,.md,.txt" },
  { key: "nfr_strategy", label: "NFR Strategy Document",                            accept: ".pdf,.docx,.md,.txt" },
];

export interface GreenfieldRunItem {
  docType: DocTypeKey;
  label: string;
  file: File;
}

interface GreenfieldInputPanelProps {
  onBack: () => void;
  /** Items contain one entry per selected+uploaded doc type. Shared options (context, reset) are passed separately. */
  onRun: (items: GreenfieldRunItem[], additionalContext: string, resetVectorStore: boolean) => void;
}

// --- Main Panel --------------------------------------------------------------

export function GreenfieldInputPanel({ onBack, onRun }: GreenfieldInputPanelProps) {
  const [checkedTypes, setCheckedTypes] = useState<Set<DocTypeKey>>(new Set());
  const [uploadedDocs, setUploadedDocs] = useState<Map<DocTypeKey, File>>(new Map());
  const [additionalContext, setAdditionalContext] = useState("");
  const [filePathMode, setFilePathMode] = useState(false);
  const fileInputRefs = useRef<Map<DocTypeKey, HTMLInputElement | null>>(new Map());
  const [docTypeOpen, setDocTypeOpen] = useState(false);
  const docTypeDropdownRef = useRef<HTMLDivElement>(null);

  // Run is enabled only when at least one type has a file uploaded
  const canRun = uploadedDocs.size > 0;
  const multiRun = uploadedDocs.size > 1;

  const toggleType = (key: DocTypeKey) => {
    setCheckedTypes((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
        // drop the uploaded file when unchecking
        setUploadedDocs((d) => { const nd = new Map(d); nd.delete(key); return nd; });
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

  const handleRun = () => {
    const items: GreenfieldRunItem[] = DOC_TYPES
      .filter((d) => uploadedDocs.has(d.key))
      .map((d) => ({ docType: d.key, label: d.label, file: uploadedDocs.get(d.key)! }));
    onRun(items, additionalContext.trim(), false);
  };

  const handleReset = () => {
    setCheckedTypes(new Set());
    setUploadedDocs(new Map());
    setAdditionalContext("");
    fileInputRefs.current.forEach((ref) => { if (ref) ref.value = ""; });
  };

  useEffect(() => {
    if (!docTypeOpen) return;
    const handler = (e: MouseEvent) => {
      if (docTypeDropdownRef.current && !docTypeDropdownRef.current.contains(e.target as Element)) {
        setDocTypeOpen(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [docTypeOpen]);

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold">Greenfield - Input Documents</h2>
          <p className="text-sm text-muted-foreground">
            Select one or more document types and upload a file for each. Multiple selections generate separate reports.
          </p>
        </div>
        <Button variant="ghost" size="sm" onClick={onBack}>
          <ArrowLeft className="w-3.5 h-3.5 mr-1.5" />
          Back
        </Button>
      </div>

      <div className="rounded-xl border bg-card p-5 space-y-5">

        {/* Document type dropdown */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Label className="text-sm font-medium">Document type</Label>
            <FilePathModeToggle enabled={filePathMode} onToggle={setFilePathMode} />
          </div>
          <p className="text-xs text-muted-foreground">
            Select one or more document types. A file upload field will appear for each selected type.
          </p>

          {/* Dropdown trigger + list */}
          <div ref={docTypeDropdownRef} className="relative">
            <button
              type="button"
              onClick={() => setDocTypeOpen((v) => !v)}
              className={cn(
                "w-full flex items-center justify-between gap-2 rounded-lg border bg-background px-3 py-2.5 text-sm transition-colors hover:bg-muted/30",
                docTypeOpen && "ring-2 ring-pink-500/30 border-pink-400",
              )}
            >
              <span className={checkedTypes.size === 0 ? "text-muted-foreground" : ""}>
                {checkedTypes.size === 0
                  ? "Select document type…"
                  : `${checkedTypes.size} type${checkedTypes.size > 1 ? "s" : ""} selected`}
              </span>
              <ChevronDown
                className={cn(
                  "w-4 h-4 text-muted-foreground transition-transform shrink-0",
                  docTypeOpen && "rotate-180",
                )}
              />
            </button>

            {docTypeOpen && (
              <div className="absolute z-20 left-0 right-0 mt-1 rounded-xl border bg-popover shadow-lg overflow-hidden">
                {DOC_TYPES.map((d) => {
                  const checked = checkedTypes.has(d.key);
                  const hasFile = uploadedDocs.has(d.key);
                  return (
                    <button
                      key={d.key}
                      type="button"
                      onClick={() => toggleType(d.key)}
                      className="w-full flex items-center gap-3 px-4 py-2.5 hover:bg-muted/40 transition-colors text-left border-b last:border-0"
                    >
                      <span
                        className={cn(
                          "w-4 h-4 rounded border-2 flex items-center justify-center shrink-0 transition-colors",
                          checked ? "bg-pink-500 border-pink-500" : "border-border bg-background",
                        )}
                      >
                        {checked && (
                          <svg className="w-2.5 h-2.5 text-white" viewBox="0 0 10 10" fill="none">
                            <path d="M1.5 5L4 7.5L8.5 2.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                          </svg>
                        )}
                      </span>
                      <span className="text-sm flex-1">{d.label}</span>
                      {checked && hasFile && (
                        <span className="text-[10px] text-emerald-500 font-semibold shrink-0">✓ uploaded</span>
                      )}
                      {checked && !hasFile && (
                        <span className="text-[10px] text-amber-500 font-semibold shrink-0">upload needed</span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Selected type pills */}
          {checkedTypes.size > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {DOC_TYPES.filter((d) => checkedTypes.has(d.key)).map((d) => (
                <span
                  key={d.key}
                  className="inline-flex items-center gap-1 pl-2.5 pr-1.5 py-0.5 rounded-full text-[11px] font-medium bg-pink-100 text-pink-700 border border-pink-300 dark:bg-pink-900/30 dark:text-pink-400 dark:border-pink-700"
                >
                  {d.label.split(" - ")[0]}
                  <button
                    type="button"
                    onClick={() => toggleType(d.key)}
                    className="rounded-full hover:bg-pink-200 dark:hover:bg-pink-800 p-0.5 transition-colors"
                  >
                    <X className="w-2.5 h-2.5" />
                  </button>
                </span>
              ))}
            </div>
          )}

          {/* File upload zones per selected type */}
          {checkedTypes.size > 0 && (
            <div className="space-y-2 pt-1">
              {DOC_TYPES.filter((d) => checkedTypes.has(d.key)).map((d) => {
                const file = uploadedDocs.get(d.key);
                return (
                  <div key={d.key} className="rounded-lg border border-pink-500/30 bg-pink-500/5 overflow-hidden">
                    <div className="px-4 py-2 border-b border-pink-500/20">
                      <p className="text-xs font-medium text-pink-700 dark:text-pink-400 truncate">{d.label}</p>
                    </div>
                    <div className="px-4 py-3">
                      {file ? (
                        <div className="flex items-center justify-between rounded-lg border bg-card px-3 py-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <FileUp className="w-4 h-4 text-pink-500 shrink-0" />
                            <div className="min-w-0">
                              <p className="text-sm truncate">{file.name}</p>
                              <p className="text-xs text-muted-foreground">{(file.size / 1024).toFixed(1)} KB</p>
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
                      ) : filePathMode ? (
                        <FilePathInput
                          onFileLoaded={(f) => setUploadedDocs((prev) => new Map(prev).set(d.key, f))}
                          placeholder={`/path/to/${d.key.replace("_", "-")}-document`}
                          buttonLabel="Load"
                        />
                      ) : (
                        <button
                          type="button"
                          onClick={() => fileInputRefs.current.get(d.key)?.click()}
                          className="w-full rounded-lg border-2 border-dashed border-border hover:border-pink-500/50 hover:bg-muted/30 transition-colors py-4 flex flex-col items-center gap-1"
                        >
                          <FileUp className="w-4 h-4 text-muted-foreground" />
                          <span className="text-xs font-medium">Click to upload</span>
                          <span className="text-xs text-muted-foreground">{d.accept.replaceAll(",", "  |  ")}</span>
                        </button>
                      )}
                      <input
                        ref={(el) => { fileInputRefs.current.set(d.key, el); }}
                        type="file"
                        accept={d.accept}
                        className="hidden"
                        onChange={(e) => handleFileChange(d.key, e)}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Multi-run notice */}
        {multiRun && (
          <div className="rounded-lg border border-pink-500/30 bg-pink-500/10 px-4 py-3">
            <p className="text-sm font-medium text-pink-600 dark:text-pink-400">
              {uploadedDocs.size} document types selected — a separate report will be generated for each.
            </p>
          </div>
        )}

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
            {multiRun ? `Run ${uploadedDocs.size} Reports` : "Run Pipeline"}
          </Button>
        </div>
      </div>
    </div>
  );
}