"use client";

import { useState, useRef, useCallback, useMemo } from "react";
import {
  Upload, FileJson, FileText, Download, Check, X, AlertTriangle,
  Info, Loader2, Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import type { SecureXiInput, SecureXiAgentId } from "../types";
import { getRequiredFields } from "../types";
import {
  parseJsonPayload,
  parseTextDocument,
  downloadSampleJson,
  validateAgainstAgents,
  ALL_SUPPORTED_FORMATS,
  FORMAT_DESCRIPTIONS,
  type ParseResult,
  type FieldValidation,
} from "../services/document-parser";

type ImportMode = "json" | "document";

interface FileImportSectionProps {
  selectedAgents: SecureXiAgentId[];
  onApply: (data: Partial<SecureXiInput>) => void;
}

function ValidationRow({ v }: { v: FieldValidation }) {
  return (
    <div className="flex items-center gap-2 text-xs">
      {v.filled ? (
        <Check className="w-3.5 h-3.5 text-green-500 flex-shrink-0" />
      ) : v.required ? (
        <X className="w-3.5 h-3.5 text-destructive flex-shrink-0" />
      ) : (
        <div className="w-3.5 h-3.5 rounded-full border border-muted-foreground/30 flex-shrink-0" />
      )}
      <span className={v.filled ? "text-foreground" : v.required ? "text-destructive" : "text-muted-foreground"}>
        {v.label}
      </span>
      {v.required && !v.filled && (
        <Badge variant="destructive" className="text-[9px] px-1 py-0">missing</Badge>
      )}
      {v.required && v.filled && (
        <Badge variant="secondary" className="text-[9px] px-1 py-0 bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400">ok</Badge>
      )}
    </div>
  );
}

export function FileImportSection({ selectedAgents, onApply }: FileImportSectionProps) {
  const [mode, setMode] = useState<ImportMode>("json");
  const [parsing, setParsing] = useState(false);
  const [result, setResult] = useState<ParseResult | null>(null);
  const [validations, setValidations] = useState<FieldValidation[]>([]);
  const [allRequiredFilled, setAllRequiredFilled] = useState(false);
  const [fileName, setFileName] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);

  const requiredFields = useMemo(() => getRequiredFields(selectedAgents), [selectedAgents]);

  const acceptFormats = mode === "json"
    ? ".json"
    : ALL_SUPPORTED_FORMATS.join(",");

  const handleFileSelect = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setFileName(file.name);
    setParsing(true);
    setResult(null);
    setValidations([]);

    try {
      const text = await file.text();
      const ext = file.name.toLowerCase().split(".").pop() ?? "";

      let parseResult: ParseResult;
      if (ext === "json") {
        parseResult = parseJsonPayload(text);
      } else {
        parseResult = parseTextDocument(text, file.name);
      }

      setResult(parseResult);

      if (parseResult.success && Object.keys(parseResult.data).length > 0) {
        const { validations: v, allRequiredFilled: ok } = validateAgainstAgents(parseResult.data, requiredFields);
        setValidations(v);
        setAllRequiredFilled(ok);
      }
    } catch {
      setResult({
        success: false,
        data: {},
        filledFields: [],
        extractionSummary: [],
        warnings: [],
        error: "Failed to read the file. It may be corrupted or in an unsupported format.",
      });
    } finally {
      setParsing(false);
    }

    // Reset input so same file can be re-selected
    e.target.value = "";
  }, [requiredFields]);

  const handleApply = useCallback(() => {
    if (result?.data) onApply(result.data);
  }, [result, onApply]);

  const handleClear = useCallback(() => {
    setResult(null);
    setValidations([]);
    setFileName("");
    setAllRequiredFilled(false);
  }, []);

  const missingRequired = validations.filter((v) => v.required && !v.filled);
  const filledCount = validations.filter((v) => v.filled).length;

  return (
    <div className="rounded-xl border border-border bg-card overflow-hidden">
      {/* Tab header */}
      <div className="flex border-b border-border">
        <button
          type="button"
          onClick={() => { setMode("json"); handleClear(); }}
          className={`flex items-center gap-1.5 px-4 py-2.5 text-sm font-medium border-b-2 transition-colors ${
            mode === "json"
              ? "border-red-500 text-red-600 dark:text-red-400"
              : "border-transparent text-muted-foreground hover:text-foreground"
          }`}
        >
          <FileJson className="w-3.5 h-3.5" />
          Import JSON
        </button>
        <button
          type="button"
          onClick={() => { setMode("document"); handleClear(); }}
          className={`flex items-center gap-1.5 px-4 py-2.5 text-sm font-medium border-b-2 transition-colors ${
            mode === "document"
              ? "border-red-500 text-red-600 dark:text-red-400"
              : "border-transparent text-muted-foreground hover:text-foreground"
          }`}
        >
          <FileText className="w-3.5 h-3.5" />
          Upload Document
        </button>
      </div>

      <div className="p-5 space-y-4">
        {/* JSON-specific: download sample */}
        {mode === "json" && !result && (
          <div className="flex items-start gap-2.5 p-3 rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50/50 dark:bg-blue-950/20 text-xs text-blue-700 dark:text-blue-300">
            <Info className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" />
            <div className="flex-1 space-y-1.5">
              <p>
                Upload a JSON file with your application details. All recognised fields will be mapped
                to the input form automatically.
              </p>
              <Button
                variant="outline"
                size="sm"
                className="gap-1.5 text-xs h-7"
                onClick={downloadSampleJson}
              >
                <Download className="w-3 h-3" />
                Download Sample JSON
              </Button>
              <p className="text-[10px] text-blue-600/70 dark:text-blue-400/70">
                Download the sample, update it with your values, and re-upload.
              </p>
            </div>
          </div>
        )}

        {/* Document-specific: supported formats */}
        {mode === "document" && !result && (
          <div className="space-y-2">
            <div className="flex items-start gap-2.5 p-3 rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50/50 dark:bg-blue-950/20 text-xs text-blue-700 dark:text-blue-300">
              <Info className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" />
              <div className="space-y-1">
                <p>
                  Upload an SRS, technical design document, or config file. We&apos;ll extract API endpoints,
                  tech stack, services, and security context automatically.
                </p>
              </div>
            </div>
            <div className="rounded-lg border border-border bg-muted/20 p-3">
              <p className="text-xs font-medium text-muted-foreground mb-2">Supported Formats</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1">
                {Object.entries(FORMAT_DESCRIPTIONS).map(([ext, desc]) => (
                  <div key={ext} className="flex items-center gap-2 text-xs text-muted-foreground">
                    <Badge variant="secondary" className="text-[10px] px-1.5 py-0 font-mono">{ext}</Badge>
                    <span>{desc.split("—")[1]?.trim() ?? desc}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* File upload zone */}
        {!result && (
          <div
            className="relative border-2 border-dashed border-muted-foreground/30 rounded-lg p-8 text-center hover:border-red-400 hover:bg-red-50/20 dark:hover:bg-red-950/10 transition-colors cursor-pointer"
            onClick={() => fileInputRef.current?.click()}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept={acceptFormats}
              onChange={handleFileSelect}
              className="hidden"
            />
            {parsing ? (
              <div className="flex flex-col items-center gap-2">
                <Loader2 className="w-8 h-8 text-muted-foreground animate-spin" />
                <p className="text-sm text-muted-foreground">Parsing {fileName}…</p>
              </div>
            ) : (
              <div className="flex flex-col items-center gap-2">
                <Upload className="w-8 h-8 text-muted-foreground" />
                <p className="text-sm font-medium">
                  {mode === "json" ? "Drop a JSON file or click to browse" : "Drop a document or click to browse"}
                </p>
                <p className="text-xs text-muted-foreground">
                  {mode === "json" ? "Accepts .json files" : `Accepts ${ALL_SUPPORTED_FORMATS.join(", ")}`}
                </p>
              </div>
            )}
          </div>
        )}

        {/* Parse result */}
        {result && (
          <div className="space-y-4">
            {/* File header */}
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                {mode === "json" ? <FileJson className="w-4 h-4 text-red-500" /> : <FileText className="w-4 h-4 text-red-500" />}
                <span className="text-sm font-medium">{fileName}</span>
              </div>
              <Button variant="ghost" size="sm" onClick={handleClear} className="gap-1 text-xs h-7">
                <Trash2 className="w-3 h-3" />
                Clear
              </Button>
            </div>

            {/* Error */}
            {result.error && (
              <div className="flex items-start gap-2 p-3 rounded-lg border border-destructive/50 bg-destructive/10 text-xs text-destructive">
                <X className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" />
                {result.error}
              </div>
            )}

            {/* Success summary */}
            {result.success && result.extractionSummary.length > 0 && (
              <div className="space-y-3">
                {/* Extraction summary */}
                <div className="rounded-lg border border-green-200 dark:border-green-800 bg-green-50/50 dark:bg-green-950/20 p-3 space-y-1.5">
                  <p className="text-xs font-medium text-green-700 dark:text-green-400 flex items-center gap-1.5">
                    <Check className="w-3.5 h-3.5" />
                    {result.filledFields.length} field{result.filledFields.length !== 1 ? "s" : ""} extracted
                  </p>
                  <div className="space-y-0.5">
                    {result.extractionSummary.map((s, i) => (
                      <p key={i} className="text-xs text-green-600 dark:text-green-300 pl-5">• {s}</p>
                    ))}
                  </div>
                </div>

                {/* Validation grid */}
                {validations.length > 0 && (
                  <div className="rounded-lg border border-border bg-muted/20 p-3 space-y-2">
                    <p className="text-xs font-medium text-muted-foreground">
                      Field validation for selected agents
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                      {validations.map((v) => (
                        <ValidationRow key={v.field} v={v} />
                      ))}
                    </div>
                  </div>
                )}

                {/* Status banner */}
                {allRequiredFilled ? (
                  <div className="flex items-center gap-2 p-3 rounded-lg border border-green-200 dark:border-green-800 bg-green-50/50 dark:bg-green-950/20 text-xs text-green-700 dark:text-green-400">
                    <Check className="w-4 h-4 flex-shrink-0" />
                    <span className="font-medium">All required fields for your selected agents are present. Ready to apply.</span>
                  </div>
                ) : missingRequired.length > 0 ? (
                  <div className="flex items-start gap-2 p-3 rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50/50 dark:bg-amber-950/20 text-xs text-amber-700 dark:text-amber-400">
                    <AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5" />
                    <div>
                      <p className="font-medium">
                        {missingRequired.length} required field{missingRequired.length !== 1 ? "s" : ""} missing:
                      </p>
                      <p className="mt-0.5">
                        {missingRequired.map((v) => v.label).join(", ")}
                      </p>
                      <p className="mt-1 text-amber-600/70 dark:text-amber-400/70">
                        You can still apply and fill in the missing fields manually.
                      </p>
                    </div>
                  </div>
                ) : null}

                {/* Apply button */}
                <div className="flex gap-2">
                  <Button
                    className="bg-red-600 hover:bg-red-700 text-white flex-1"
                    onClick={handleApply}
                    disabled={result.filledFields.length === 0}
                  >
                    <Check className="w-4 h-4 mr-1.5" />
                    Apply {filledCount} Field{filledCount !== 1 ? "s" : ""} to Form
                  </Button>
                  <Button
                    variant="outline"
                    onClick={() => fileInputRef.current?.click()}
                  >
                    Try Another File
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept={acceptFormats}
                      onChange={handleFileSelect}
                      className="hidden"
                    />
                  </Button>
                </div>
              </div>
            )}

            {/* Warnings */}
            {result.warnings.length > 0 && !result.error && (
              <div className="space-y-1.5">
                {result.warnings.map((w, i) => (
                  <div key={i} className="flex items-start gap-2 text-xs text-amber-700 dark:text-amber-400">
                    <AlertTriangle className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" />
                    {w}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
