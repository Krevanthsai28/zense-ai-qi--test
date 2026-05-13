"use client";

import { useCallback, useRef, useState } from "react";
import { FileText, Upload, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FilePathInput, FilePathModeToggle } from "@/components/ui/file-path-input";
import { cn } from "@/lib/utils";
import type { FileSet } from "../hooks/use-predictive-intelligence";

interface ZoneConfig {
  role: keyof FileSet;
  label: string;
  description: string;
  hint: string;
  accept: string;
  color: string;
  required: boolean;
}

const ZONES: ZoneConfig[] = [
  {
    role: "requirements",
    label: "Requirements",
    description: "User stories, BRD, or acceptance criteria",
    hint: "TXT, MD, PDF, DOCX",
    accept: ".txt,.md,.pdf,.docx,.doc",
    color: "violet",
    required: true,
  },
  {
    role: "testcases",
    label: "Test Cases",
    description: "Existing test cases or test suite",
    hint: "TXT, MD, XLSX, CSV, JSON",
    accept: ".txt,.md,.xlsx,.xls,.csv,.json",
    color: "violet",
    required: true,
  },
  {
    role: "sourcecode",
    label: "Source Code",
    description: "Application code under test",
    hint: "JS, TS, PY, JAVA, CS, any text",
    accept: ".js,.ts,.jsx,.tsx,.py,.java,.cs,.go,.rb,.html,.css,.json,.txt,.md",
    color: "violet",
    required: true,
  },
];

interface UploadZoneProps {
  zone: ZoneConfig;
  files: File[];
  onAdd: (files: FileList | null) => void;
  onAddFile: (file: File) => void;
  onRemove: (index: number) => void;
  disabled?: boolean;
  filePathMode?: boolean;
}

function UploadZone({ zone, files, onAdd, onAddFile, onRemove, disabled, filePathMode }: UploadZoneProps) {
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

  const formatSize = (b: number) =>
    b < 1024 * 1024 ? `${(b / 1024).toFixed(1)} KB` : `${(b / (1024 * 1024)).toFixed(1)} MB`;

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <label className="text-sm font-medium">
          {zone.label}
          {zone.required && <span className="text-destructive ml-0.5">*</span>}
        </label>
        <span className="text-xs text-muted-foreground">{zone.description}</span>
      </div>

      <div
        className={cn(
          "flex flex-col items-center justify-center min-h-[100px] rounded-xl border-2 border-dashed transition-colors",
          disabled ? "opacity-50 cursor-not-allowed" : filePathMode ? "" : "cursor-pointer",
          dragging ? "border-violet-500 bg-violet-500/5" : "border-border hover:border-violet-400/60 bg-background",
        )}
        onDragOver={filePathMode ? undefined : (e) => { e.preventDefault(); if (!disabled) setDragging(true); }}
        onDragLeave={filePathMode ? undefined : () => setDragging(false)}
        onDrop={disabled || filePathMode ? undefined : handleDrop}
        onClick={filePathMode ? undefined : () => !disabled && inputRef.current?.click()}
      >
        <input
          ref={inputRef}
          type="file"
          multiple
          accept={zone.accept}
          className="hidden"
          disabled={disabled}
          onChange={(e) => onAdd(e.target.files)}
        />

        {filePathMode ? (
          <div className="w-full p-3">
            <FilePathInput
              onFileLoaded={onAddFile}
              placeholder={`/path/to/${zone.role}_file`}
              disabled={disabled}
            />
            {files.length > 0 && (
              <div className="flex flex-wrap gap-2 mt-2">
                {files.map((f, i) => (
                  <div
                    key={i}
                    className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-violet-500/10 text-xs"
                  >
                    <FileText className="w-3 h-3 text-violet-600 dark:text-violet-400 shrink-0" />
                    <span className="max-w-[140px] truncate">{f.name}</span>
                    <button
                      type="button"
                      onClick={() => onRemove(i)}
                      className="text-muted-foreground hover:text-destructive transition-colors"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : files.length === 0 ? (
          <div className="flex flex-col items-center gap-1.5 text-center px-4">
            <Upload className="w-5 h-5 text-muted-foreground" />
            <p className="text-xs text-muted-foreground">{zone.hint}</p>
          </div>
        ) : (
          <div
            className="flex flex-wrap gap-2 p-3 w-full"
            onClick={(e) => e.stopPropagation()}
          >
            {files.map((f, i) => (
              <div
                key={i}
                className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-violet-500/10 text-xs"
              >
                <FileText className="w-3 h-3 text-violet-600 dark:text-violet-400 shrink-0" />
                <span className="max-w-[140px] truncate">{f.name}</span>
                <span className="text-muted-foreground">{formatSize(f.size)}</span>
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
              className="flex items-center gap-1 px-2.5 py-1 rounded-md border border-dashed border-border text-xs text-muted-foreground hover:border-violet-400/60"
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

interface InputPanelProps {
  onAnalyse: (files: FileSet) => void;
  disabled?: boolean;
}

export function InputPanel({ onAnalyse, disabled }: InputPanelProps) {
  const [files, setFiles] = useState<FileSet>({
    requirements: [],
    testcases: [],
    sourcecode: [],
  });
  const [filePathMode, setFilePathMode] = useState(false);

  const addFiles = (role: keyof FileSet, incoming: FileList | null) => {
    if (!incoming) return;
    setFiles((prev) => ({
      ...prev,
      [role]: [...prev[role], ...Array.from(incoming)],
    }));
  };

  const removeFile = (role: keyof FileSet, index: number) => {
    setFiles((prev) => ({
      ...prev,
      [role]: prev[role].filter((_, i) => i !== index),
    }));
  };

  const addFileToRole = (role: keyof FileSet, file: File) => {
    setFiles((prev) => ({
      ...prev,
      [role]: [...prev[role], file],
    }));
  };

  const canSubmit =
    !disabled &&
    files.requirements.length > 0 &&
    files.testcases.length > 0 &&
    files.sourcecode.length > 0;

  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-border bg-card p-5 space-y-5">
        <div className="flex items-center justify-between">
          <p className="text-sm text-muted-foreground">
            Upload all three inputs — the AI cross-references requirements, test cases, and source
            code to predict pass/fail outcomes before execution.
          </p>
          <FilePathModeToggle enabled={filePathMode} onToggle={setFilePathMode} disabled={disabled} />
        </div>

        {ZONES.map((zone) => (
          <UploadZone
            key={zone.role}
            zone={zone}
            files={files[zone.role]}
            onAdd={(fl) => addFiles(zone.role, fl)}
            onAddFile={(file) => addFileToRole(zone.role, file)}
            onRemove={(i) => removeFile(zone.role, i)}
            disabled={disabled}
            filePathMode={filePathMode}
          />
        ))}
      </div>

      <Button
        className="w-full"
        size="lg"
        disabled={!canSubmit}
        onClick={() => onAnalyse(files)}
      >
        Predict Test Outcomes
      </Button>

      {!canSubmit && !disabled && (
        <p className="text-xs text-center text-muted-foreground">
          All three file types are required: Requirements, Test Cases, and Source Code
        </p>
      )}
    </div>
  );
}
