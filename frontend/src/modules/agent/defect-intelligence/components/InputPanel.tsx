"use client";

import { useCallback, useRef, useState } from "react";
import { FileText, Upload, X, AlertCircle, ClipboardPaste } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FilePathInput, FilePathModeToggle } from "@/components/ui/file-path-input";
import { cn } from "@/lib/utils";
import { getFileType } from "../services/defect-intelligence.service";

const ACCEPTED_EXTENSIONS = ".xlsx,.xls,.html,.htm,.csv,.pdf";
const ACCEPTED_LABEL = "Excel, HTML, CSV, PDF · max 10 MB each";

interface InputPanelProps {
  onAnalyse: (files: File[]) => void;
  disabled?: boolean;
}

export function InputPanel({ onAnalyse, disabled }: InputPanelProps) {
  const [files, setFiles] = useState<File[]>([]);
  const [dragOver, setDragOver] = useState(false);
  const [typeError, setTypeError] = useState<string | null>(null);
  const [loadingSample, setLoadingSample] = useState(false);
  const [filePathMode, setFilePathMode] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const addFiles = (incoming: FileList | null) => {
    if (!incoming) return;
    setTypeError(null);
    const arr = Array.from(incoming);
    const rejected = arr.filter((f) => !getFileType(f));
    if (rejected.length > 0) {
      setTypeError(
        `Unsupported file type${rejected.length > 1 ? "s" : ""}: ${rejected.map((f) => f.name).join(", ")}`,
      );
    }
    const valid = arr.filter((f) => getFileType(f));
    setFiles((prev) => [...prev, ...valid]);
  };

  const loadSampleReport = async () => {
    setLoadingSample(true);
    setTypeError(null);
    try {
      const response = await fetch("/samples/sample_test_report.html");
      if (!response.ok) throw new Error("Failed to load sample");
      const blob = await response.blob();
      const file = new File([blob], "sample_test_report.html", { type: "text/html" });
      setFiles([file]);
    } catch (err) {
      setTypeError("Failed to load sample report");
    } finally {
      setLoadingSample(false);
    }
  };

  const removeFile = (index: number) => {
    setFiles((prev) => prev.filter((_, i) => i !== index));
    setTypeError(null);
  };

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    addFiles(e.dataTransfer.files);
  }, []);

  const formatSize = (bytes: number) => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  return (
    <div className="space-y-4">
      {/* Filepath mode toggle */}
      <div className="flex items-center justify-end">
        <FilePathModeToggle enabled={filePathMode} onToggle={setFilePathMode} disabled={disabled} />
      </div>

      {/* File input area */}
      {filePathMode ? (
        <div className="rounded-xl border border-border bg-card p-5 space-y-3">
          <div>
            <p className="text-sm font-medium">Enter local file path</p>
            <p className="text-xs text-muted-foreground mt-1">{ACCEPTED_LABEL}</p>
          </div>
          <FilePathInput
            onFileLoaded={(file) => {
              if (!getFileType(file)) {
                setTypeError(`Unsupported file type: ${file.name}`);
                return;
              }
              setTypeError(null);
              setFiles((prev) => [...prev, file]);
            }}
            placeholder="/path/to/test_report.html"
            disabled={disabled}
          />
        </div>
      ) : (
        <div
          className={cn(
            "relative flex flex-col items-center justify-center min-h-[200px] rounded-xl border-2 border-dashed transition-colors",
            disabled ? "opacity-50 cursor-not-allowed" : "cursor-pointer",
            dragOver
              ? "border-primary bg-primary/5"
              : "border-border hover:border-primary/40 bg-card",
          )}
          onDragOver={(e) => { e.preventDefault(); if (!disabled) setDragOver(true); }}
          onDragLeave={() => setDragOver(false)}
          onDrop={disabled ? undefined : handleDrop}
          onClick={() => !disabled && inputRef.current?.click()}
        >
          <input
            ref={inputRef}
            type="file"
            multiple
            accept={ACCEPTED_EXTENSIONS}
            className="hidden"
            disabled={disabled}
            onChange={(e) => addFiles(e.target.files)}
          />
          <div className="flex flex-col items-center gap-3 text-center px-8">
            <div className="w-14 h-14 rounded-full bg-rose-100 dark:bg-rose-900/30 flex items-center justify-center">
              <Upload className="w-6 h-6 text-rose-600 dark:text-rose-400" />
            </div>
            <div>
              <p className="text-sm font-medium">
                Drop execution report files here or click to browse
              </p>
              <p className="text-xs text-muted-foreground mt-1">{ACCEPTED_LABEL}</p>
            </div>
            <Button
              variant="ghost"
              size="sm"
              onClick={(e) => {
                e.stopPropagation();
                loadSampleReport();
              }}
              disabled={disabled || loadingSample}
              className="mt-1 text-muted-foreground hover:text-primary hover:bg-primary/10 transition-colors"
            >
              <ClipboardPaste className="w-4 h-4 mr-1.5" />
              {loadingSample ? "Loading…" : "Load Sample Report"}
            </Button>
          </div>
        </div>
      )}

      {/* Type error */}
      {typeError && (
        <div className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
          <AlertCircle className="w-4 h-4 shrink-0" />
          {typeError}
        </div>
      )}

      {/* File list */}
      {files.length > 0 && (
        <div className="rounded-xl border border-border bg-card divide-y divide-border overflow-hidden">
          {files.map((file, i) => {
            const type = getFileType(file);
            return (
              <div
                key={i}
                className="flex items-center gap-3 px-4 py-3"
              >
                <div className="w-8 h-8 rounded-lg bg-rose-100 dark:bg-rose-900/30 flex items-center justify-center shrink-0">
                  <FileText className="w-4 h-4 text-rose-600 dark:text-rose-400" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium truncate">{file.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {type?.toUpperCase()} · {formatSize(file.size)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => removeFile(i)}
                  className="text-muted-foreground hover:text-destructive transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            );
          })}
          <div
            className="flex items-center gap-2 px-4 py-2 cursor-pointer hover:bg-muted/50 transition-colors"
            onClick={() => !filePathMode && inputRef.current?.click()}
          >
            <Upload className="w-3.5 h-3.5 text-muted-foreground" />
            <span className="text-xs text-muted-foreground">Add more files</span>
          </div>
        </div>
      )}

      <Button
        className="w-full"
        size="lg"
        disabled={files.length === 0 || disabled}
        onClick={() => onAnalyse(files)}
      >
        Analyse Defects
      </Button>

      {files.length === 0 && (
        <p className="text-xs text-center text-muted-foreground">
          Upload at least one test execution report to begin analysis
        </p>
      )}
    </div>
  );
}