"use client";

import { useState } from "react";
import { FolderOpen, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { readLocalFile } from "@/lib/read-local-file";

/* ── FilePathInput ─────────────────────────────────────────────────────────── */

interface FilePathInputProps {
  /** Called after the BFF reads the file and returns a File object (default mode). */
  onFileLoaded?: (file: File) => void;
  /**
   * Path-only mode: emits the raw path string without reading the file.
   * Use this for FormData agents where the BFF proxy forwards the file
   * server-to-server and the browser never touches the data.
   */
  onPathCollected?: (path: string) => void;
  disabled?: boolean;
  placeholder?: string;
  buttonLabel?: string;
}

export function FilePathInput({
  onFileLoaded,
  onPathCollected,
  disabled,
  placeholder = "/path/to/file",
  buttonLabel = "Add",
}: FilePathInputProps) {
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pathOnly = !!onPathCollected;

  const handleLoad = async () => {
    const trimmed = input.trim();
    if (!trimmed) return;

    // Path-only mode: just emit the path string, no file read
    if (pathOnly) {
      onPathCollected!(trimmed);
      setInput("");
      return;
    }

    if (!onFileLoaded) return;

    setLoading(true);
    setError(null);
    try {
      const file = await readLocalFile(trimmed);
      onFileLoaded(file);
      setInput("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to read file");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-1.5">
      <div className="flex gap-2">
        <div className="relative flex-1">
          <FolderOpen className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <input
            type="text"
            value={input}
            onChange={(e) => { setInput(e.target.value); setError(null); }}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); handleLoad(); } }}
            placeholder={placeholder}
            disabled={disabled || loading}
            className="w-full rounded-lg border border-border bg-background pl-9 pr-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/50"
          />
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled || loading || !input.trim()}
          onClick={handleLoad}
          className="h-9 px-3"
        >
          {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : buttonLabel}
        </Button>
      </div>
      {error && (
        <p className="text-xs text-destructive">{error}</p>
      )}
    </div>
  );
}

/* ── FilePathModeToggle ────────────────────────────────────────────────────── */

interface FilePathModeToggleProps {
  enabled: boolean;
  onToggle: (enabled: boolean) => void;
  disabled?: boolean;
}

export function FilePathModeToggle({ enabled, onToggle, disabled }: FilePathModeToggleProps) {
  return (
    <div className="flex items-center gap-2">
      <span className="text-[11px] text-muted-foreground font-medium">Filepath Mode</span>
      <button
        type="button"
        onClick={() => onToggle(!enabled)}
        disabled={disabled}
        title="Enter local file paths instead of uploading (bypasses DLP restrictions)"
        className={cn(
          "relative inline-flex h-5 w-9 items-center rounded-full transition-colors",
          enabled ? "bg-primary" : "bg-muted",
          disabled ? "opacity-50 cursor-not-allowed" : "cursor-pointer",
        )}
      >
        <span
          className={cn(
            "inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform",
            enabled ? "translate-x-4" : "translate-x-1",
          )}
        />
      </button>
    </div>
  );
}
