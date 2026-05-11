"use client";

import { useRef, useState } from "react";
import { ArrowLeft, FileUp, Play, RotateCcw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { FilePathInput, FilePathModeToggle } from "@/components/ui/file-path-input";
import type { GreenfieldConfig } from "../../types";

interface GreenfieldInputPanelProps {
  onBack: () => void;
  onRun: (config: GreenfieldConfig) => void;
}

export function GreenfieldInputPanel({ onBack, onRun }: GreenfieldInputPanelProps) {
  const [file, setFile] = useState<File | undefined>(undefined);
  const [filePath, setFilePath] = useState<string | undefined>(undefined);
  const [resetVectorStore, setResetVectorStore] = useState(false);
  const [filePathMode, setFilePathMode] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const canRun = filePathMode ? !!filePath : !!file;

  const handleRun = () => {
    if (filePathMode) {
      if (!filePath) return;
      onRun({ brdFilePath: filePath, resetVectorStore });
    } else {
      if (!file) return;
      onRun({ brdFile: file, resetVectorStore });
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold">Greenfield — BRD Input</h2>
          <p className="text-sm text-muted-foreground">
            Upload the Business Requirements Document and we will run the 6-layer pipeline.
          </p>
        </div>
        <Button variant="ghost" size="sm" onClick={onBack}>
          <ArrowLeft className="w-3.5 h-3.5 mr-1.5" />
          Back
        </Button>
      </div>

      <div className="rounded-xl border bg-card p-5 space-y-5">
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Label>BRD Document</Label>
            <FilePathModeToggle enabled={filePathMode} onToggle={setFilePathMode} />
          </div>
          <p className="text-xs text-muted-foreground">
            Supported: PDF, DOCX, MD, TXT. Larger documents are chunked and indexed automatically.
          </p>

          {filePathMode ? (
            <div className="space-y-3">
              <FilePathInput
                onPathCollected={(p) => setFilePath(p)}
                placeholder="/path/to/requirements.pdf"
                buttonLabel="Add"
              />
              {filePath && (
                <div className="flex items-center justify-between rounded-lg border bg-muted/30 px-3 py-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <FileUp className="w-4 h-4 text-pink-500 shrink-0" />
                    <p className="text-sm truncate">{filePath.split("/").pop()}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setFilePath(undefined)}
                    className="text-muted-foreground hover:text-foreground"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>
          ) : (
            <>
              {file ? (
                <div className="flex items-center justify-between rounded-lg border bg-muted/30 px-3 py-2">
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
                    onClick={() => setFile(undefined)}
                    className="text-muted-foreground hover:text-foreground"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full rounded-lg border-2 border-dashed border-border hover:border-pink-500/50 hover:bg-muted/30 transition-colors py-8 flex flex-col items-center gap-2"
                >
                  <FileUp className="w-6 h-6 text-muted-foreground" />
                  <span className="text-sm font-medium">Click to upload BRD</span>
                  <span className="text-xs text-muted-foreground">PDF, DOCX, MD, TXT</span>
                </button>
              )}
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,.docx,.md,.txt"
                className="hidden"
                onChange={(e) => setFile(e.target.files?.[0])}
              />
            </>
          )}
        </div>

        <div className="flex items-start justify-between gap-4 rounded-lg bg-muted/30 p-3">
          <div className="space-y-0.5">
            <Label htmlFor="reset-vs" className="text-sm font-medium">
              Reset vector store
            </Label>
            <p className="text-xs text-muted-foreground">
              Wipe the ChromaDB collection before re-indexing this BRD. Use this when re-running
              against a previously analysed document.
            </p>
          </div>
          <Switch
            id="reset-vs"
            checked={resetVectorStore}
            onCheckedChange={setResetVectorStore}
          />
        </div>

        <div className="flex items-center justify-between pt-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setFile(undefined);
              setFilePath(undefined);
              setResetVectorStore(false);
            }}
          >
            <RotateCcw className="w-3.5 h-3.5 mr-1.5" />
            Reset
          </Button>
          <Button
            disabled={!canRun}
            onClick={handleRun}
            className="bg-pink-600 hover:bg-pink-700 text-white"
          >
            <Play className="w-3.5 h-3.5 mr-1.5" />
            Run Pipeline
          </Button>
        </div>
      </div>
    </div>
  );
}
