"use client";

import { useCallback, useRef, useState } from "react";
import { FileText, Upload, X, AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FilePathInput, FilePathModeToggle } from "@/components/ui/file-path-input";
import { cn } from "@/lib/utils";
import { getFileType } from "../services/knowledge-graph.service";

const ACCEPTED_EXTENSIONS = ".txt,.html,.htm,.json,.md,.markdown";
const ACCEPTED_LABEL = "TXT, HTML, JSON, Markdown · max 30 MB each";

interface InputPanelProps {
  onGenerate: (files: File[]) => void;
  disabled?: boolean;
}

export function InputPanel({ onGenerate, disabled }: InputPanelProps) {
  const [files, setFiles] = useState<File[]>([]);
  const [dragOver, setDragOver] = useState(false);
  const [typeError, setTypeError] = useState<string | null>(null);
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
    setFiles((prev) => [...prev, ...arr.filter((f) => getFileType(f))]);
  };

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    addFiles(e.dataTransfer.files);
  }, []);

  const formatSize = (b: number) =>
    b < 1024 * 1024 ? `${(b / 1024).toFixed(1)} KB` : `${(b / (1024 * 1024)).toFixed(1)} MB`;

  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-border bg-card p-5 space-y-4">
        <div className="flex items-center justify-between">
          <p className="text-sm text-muted-foreground">
            Upload Confluence pages, design documents, or any structured documentation.
            The capability will extract concepts, map relationships, identify knowledge gaps,
            and generate visual diagrams.
          </p>
          <FilePathModeToggle enabled={filePathMode} onToggle={setFilePathMode} disabled={disabled} />
        </div>

        {/* Drop zone or Filepath input */}
        {filePathMode ? (
          <div className="space-y-3">
            <FilePathInput
              onFileLoaded={(file) => {
                if (!getFileType(file)) {
                  setTypeError(`Unsupported file type: ${file.name}`);
                  return;
                }
                setTypeError(null);
                setFiles((prev) => [...prev, file]);
              }}
              placeholder="/path/to/documentation.md"
              disabled={disabled}
            />
          </div>
        ) : (
          <div
            className={cn(
              "flex flex-col items-center justify-center min-h-[200px] rounded-xl border-2 border-dashed transition-colors",
              disabled ? "opacity-50 cursor-not-allowed" : "cursor-pointer",
              dragOver
                ? "border-indigo-500 bg-indigo-500/5"
                : "border-border hover:border-indigo-400/60 bg-background",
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
              <div className="w-14 h-14 rounded-full bg-indigo-100 dark:bg-indigo-900/30 flex items-center justify-center">
                <Upload className="w-6 h-6 text-indigo-600 dark:text-indigo-400" />
              </div>
              <div>
                <p className="text-sm font-medium">
                  Drop documentation files here or click to browse
                </p>
                <p className="text-xs text-muted-foreground mt-1">{ACCEPTED_LABEL}</p>
              </div>
            </div>
          </div>
        )}

        {typeError && (
          <div className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
            <AlertCircle className="w-4 h-4 shrink-0" />
            {typeError}
          </div>
        )}

        {files.length > 0 && (
          <div className="rounded-xl border border-border divide-y divide-border overflow-hidden">
            {files.map((file, i) => {
              const type = getFileType(file);
              return (
                <div key={i} className="flex items-center gap-3 px-4 py-3 bg-background">
                  <div className="w-8 h-8 rounded-lg bg-indigo-100 dark:bg-indigo-900/30 flex items-center justify-center shrink-0">
                    <FileText className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium truncate">{file.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {type?.toUpperCase()} · {formatSize(file.size)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setFiles((prev) => prev.filter((_, j) => j !== i))}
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
      </div>

      <Button
        className="w-full"
        size="lg"
        disabled={files.length === 0 || disabled}
        onClick={() => onGenerate(files)}
      >
        Generate Knowledge Graph
      </Button>

      {files.length === 0 && (
        <p className="text-xs text-center text-muted-foreground">
          Upload at least one documentation file to begin
        </p>
      )}
    </div>
  );
}
