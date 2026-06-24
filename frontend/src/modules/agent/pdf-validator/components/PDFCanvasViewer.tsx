"use client";

/**
 * PDFCanvasViewer — renders two PDFs side-by-side using pdfjs-dist on <canvas>.
 * Supports:
 *  - Synchronized scrolling (both sides scroll together)
 *  - Diff text highlights: individual changed text spans are highlighted
 *    using getTextContent() positions matched against diff lines
 */

import { useEffect, useRef, useState } from "react";
import { Loader2, Columns2, ZoomIn, ZoomOut } from "lucide-react";
import { cn } from "@/lib/utils";

// ─── Types ─────────────────────────────────────────────────────────────────────

interface PDFCanvasViewerProps {
  baselineFile:  File;
  candidateFile: File;
  /** diff_lines from the comparison result */
  diffLines?: string[];
}

// ─── Helpers ───────────────────────────────────────────────────────────────────

/** Extract the text content of changed lines from diff output.
 *  For baseline side: lines starting with "-" (removed).
 *  For candidate side: lines starting with "+" (added).
 *
 *  Uses word-level diff: pairs consecutive removed/added lines and emits only
 *  the specific words that differ between them.  Common context words that
 *  happen to sit on the same "text line" as a changed value are excluded. */
function getChangedTexts(diffLines: string[], side: "baseline" | "candidate"): Set<string> {
  const tokens = new Set<string>();
  let i = 0;
  while (i < diffLines.length) {
    const line = diffLines[i];
    // Skip unified-diff headers
    if (line.startsWith("---") || line.startsWith("+++++") || line.startsWith("@@") || line.startsWith("++")) {
      i++;
      continue;
    }
    if (line.startsWith("-")) {
      // Collect consecutive removed lines
      const removed: string[] = [];
      while (i < diffLines.length && diffLines[i].startsWith("-") && !diffLines[i].startsWith("---")) {
        removed.push(diffLines[i].slice(1).trim());
        i++;
      }
      // Collect consecutive added lines that immediately follow
      const added: string[] = [];
      while (i < diffLines.length && diffLines[i].startsWith("+") && !diffLines[i].startsWith("+++")) {
        added.push(diffLines[i].slice(1).trim());
        i++;
      }
      const minLen = Math.min(removed.length, added.length);
      for (let j = 0; j < minLen; j++) {
        const rWords = removed[j].split(/\s+/).filter(Boolean);
        const aWords = added[j].split(/\s+/).filter(Boolean);
        const aSet = new Set(aWords);
        const rSet = new Set(rWords);
        if (side === "baseline") {
          // Only add tokens that are unique to this side AND ≥3 chars to avoid
          // row-numbers, punctuation, and other structural noise like "—", "1".
          rWords.forEach(w => { if (!aSet.has(w) && w.length >= 3) tokens.add(w); });
        } else {
          aWords.forEach(w => { if (!rSet.has(w) && w.length >= 3) tokens.add(w); });
        }
      }
      // Unmatched removed lines (pure deletions) — all words are "changed".
      // Use length >= 4 to avoid adding ubiquitous short tokens ("1", "7", etc.)
      // that would match unchanged cells throughout the document.
      if (side === "baseline") {
        for (let j = minLen; j < removed.length; j++)
          removed[j].split(/\s+/).filter(w => w.length >= 4).forEach(w => tokens.add(w));
      }
      // Unmatched added lines (pure insertions)
      if (side === "candidate") {
        for (let j = minLen; j < added.length; j++)
          added[j].split(/\s+/).filter(w => w.length >= 4).forEach(w => tokens.add(w));
      }
    } else if (line.startsWith("+")) {
      // Pure addition (no preceding - lines in this block)
      if (side === "candidate")
        line.slice(1).trim().split(/\s+/).filter(w => w.length >= 4).forEach(w => tokens.add(w));
      i++;
    } else {
      i++;
    }
  }
  return tokens;
}

// ─── Single-side canvas renderer ──────────────────────────────────────────────

interface PdfSideProps {
  file: File;
  label: string;
  labelColor: string;
  scale: number;
  scrollRef: React.RefObject<HTMLDivElement | null>;
  onScroll: (top: number) => void;
  changedTexts: Set<string>;
  side: "baseline" | "candidate";
}

function PdfSide({ file, label, labelColor, scale, scrollRef, onScroll, changedTexts, side }: PdfSideProps) {
  const [pages, setPages] = useState<HTMLCanvasElement[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError]   = useState<string | null>(null);
  const isSyncingRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setPages([]);

    async function render() {
      try {
        // Polyfill ReadableStream async iteration for Safari < 16.4
        // pdfjs-dist v6 uses `for await (const chunk of readableStream)` internally.
        if (
          typeof ReadableStream !== "undefined" &&
          !(Symbol.asyncIterator in ReadableStream.prototype)
        ) {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          (ReadableStream.prototype as any)[Symbol.asyncIterator] = async function* () {
            const reader = (this as ReadableStream).getReader();
            try {
              while (true) {
                const { done, value } = await reader.read();
                if (done) return;
                yield value;
              }
            } finally {
              reader.releaseLock();
            }
          };
        }

        const pdfjsLib = await import("pdfjs-dist");
        // Use the worker copied to /public — avoids new URL() resolution issues in Next.js Turbopack
        pdfjsLib.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";

        const arrayBuffer = await file.arrayBuffer();
        const pdf = await pdfjsLib.getDocument({
          data: new Uint8Array(arrayBuffer),
          disableRange: true,
          disableStream: true,
          disableAutoFetch: true,
        }).promise;
        if (cancelled) return;

        const canvases: HTMLCanvasElement[] = [];
        for (let i = 1; i <= pdf.numPages; i++) {
          const page = await pdf.getPage(i);
          if (cancelled) return;

          const viewport = page.getViewport({ scale });
          const canvas   = document.createElement("canvas");
          canvas.width   = viewport.width;
          canvas.height  = viewport.height;
          canvas.dataset.page = String(i);

          const ctx = canvas.getContext("2d")!;
          await page.render({ canvas, viewport }).promise;
          if (cancelled) return;

          // ── Text-level diff highlights ──────────────────────────────────────
          if (changedTexts.size > 0) {
            const textContent = await page.getTextContent();
            const highlightColor = side === "baseline"
              ? "rgba(239,68,68,0.35)"      // red for removed
              : "rgba(34,197,94,0.35)";     // green for added

            for (const item of textContent.items as Array<{ str: string; transform: number[]; width: number; height: number }>) {
              const str = item.str.trim();
              if (!str) continue;

              // Highlight if the item itself is a changed token (exact), OR if any
              // word within the item is a changed token.
              // Word-level diff already ensures changedTexts only contains tokens
              // that genuinely differ, so `some` won't produce false-positives on
              // unchanged words that share a text item with a changed value.
              const itemWords = str.split(/\s+/).filter(Boolean);
              const matched = changedTexts.has(str) || itemWords.some(w => changedTexts.has(w));
              if (!matched) continue;

              // pdfjs transform: [scaleX, skewY, skewX, scaleY, tx, ty]
              // ty is from bottom of PDF page; canvas origin is top-left
              const [, , , scaleY, tx, ty] = item.transform;
              const itemHeight = Math.abs(scaleY) * scale;
              const itemWidth  = item.width * scale;
              const x = tx * scale;
              const y = canvas.height - ty * scale - itemHeight;

              ctx.fillStyle = highlightColor;
              ctx.fillRect(x - 1, y - 1, itemWidth + 2, itemHeight + 2);
            }
          }

          canvases.push(canvas);
        }
        if (!cancelled) {
          setPages(canvases);
          setLoading(false);
        }
      } catch (e) {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : "Failed to render PDF");
          setLoading(false);
        }
      }
    }

    render();
    return () => { cancelled = true; };
  }, [file, scale, changedTexts, side]);

  // Scroll listener — propagate to sibling via onScroll prop
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const handler = () => {
      if (isSyncingRef.current) return;
      onScroll(el.scrollTop);
    };
    el.addEventListener("scroll", handler, { passive: true });
    return () => el.removeEventListener("scroll", handler);
  }, [scrollRef, onScroll]);

  // Accept scroll from sibling
  const applyScroll = (top: number) => {
    const el = scrollRef.current;
    if (!el || el.scrollTop === top) return;
    isSyncingRef.current = true;
    el.scrollTop = top;
    requestAnimationFrame(() => { isSyncingRef.current = false; });
  };
  // Expose applyScroll via a data attribute hack — cleaner would be forwardRef
  // but this avoids complex ref gymnastics for a self-contained component.
  useEffect(() => {
    if (scrollRef.current) {
      (scrollRef.current as HTMLDivElement & { _applyScroll?: (t: number) => void })._applyScroll = applyScroll;
    }
  });

  return (
    <div className="flex flex-col flex-1 min-w-0 border-r last:border-r-0 border-border">
      <div className={cn("px-3 py-1.5 text-[10px] font-semibold border-b border-border shrink-0 truncate", labelColor)}>
        {label}
      </div>
      <div ref={scrollRef} className="flex-1 overflow-y-auto overflow-x-auto bg-muted/30">
        {loading && (
          <div className="flex items-center justify-center py-16">
            <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />
          </div>
        )}
        {error && (
          <div className="px-4 py-8 text-sm text-destructive text-center">{error}</div>
        )}
        {!loading && !error && (
          <div className="flex flex-col gap-2 p-3">
            {pages.map((canvas, i) => (
              <div key={i} className="relative shadow-sm">
                <CanvasMount canvas={canvas} />
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/** Mounts a pre-rendered canvas element into a React-managed wrapper div. */
function CanvasMount({ canvas }: { canvas: HTMLCanvasElement }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.innerHTML = "";
    el.appendChild(canvas);
    canvas.style.width  = "100%";
    canvas.style.height = "auto";
  }, [canvas]);
  return <div ref={ref} />;
}

// ─── Main component ────────────────────────────────────────────────────────────

export function PDFCanvasViewer({ baselineFile, candidateFile, diffLines = [] }: PDFCanvasViewerProps) {
  const [scale,  setScale]  = useState(1.5);
  const [height, setHeight] = useState(600);
  const leftRef  = useRef<HTMLDivElement | null>(null);
  const rightRef = useRef<HTMLDivElement | null>(null);

  const baselineChangedTexts  = getChangedTexts(diffLines, "baseline");
  const candidateChangedTexts = getChangedTexts(diffLines, "candidate");

  const syncScroll = (source: "left" | "right", top: number) => {
    const target = source === "left" ? rightRef : leftRef;
    const el = target.current as (HTMLDivElement & { _applyScroll?: (t: number) => void }) | null;
    el?._applyScroll?.(top);
  };

  return (
    <div className="rounded-xl border border-border bg-card overflow-hidden">
      {/* Toolbar */}
      <div className="px-4 py-3 border-b border-border bg-muted/40 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Columns2 className="w-4 h-4 text-muted-foreground" />
          <h3 className="text-sm font-semibold text-foreground">PDF File View</h3>
          {diffLines.length > 0 && (
            <span className="text-xs px-2 py-0.5 rounded-full bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400">
              Inline changes highlighted
            </span>
          )}
        </div>
        <div className="flex items-center gap-3">
          {/* Zoom */}
          <div className="flex items-center gap-1">
            <button onClick={() => setScale((s) => Math.max(0.75, s - 0.25))}
              className="p-1 rounded hover:bg-muted transition-colors text-muted-foreground hover:text-foreground">
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span className="text-xs text-muted-foreground w-10 text-center">{Math.round(scale * 100)}%</span>
            <button onClick={() => setScale((s) => Math.min(3, s + 0.25))}
              className="p-1 rounded hover:bg-muted transition-colors text-muted-foreground hover:text-foreground">
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>
          {/* Height */}
          <div className="flex items-center gap-1.5">
            <span className="text-xs text-muted-foreground">Height</span>
            {[400, 600, 800].map((h) => (
              <button key={h} onClick={() => setHeight(h)}
                className={cn(
                  "px-2 py-0.5 text-xs rounded border transition-colors",
                  height === h ? "bg-primary text-primary-foreground border-primary" : "border-border text-muted-foreground hover:text-foreground",
                )}>
                {h}px
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Two columns */}
      <div className="flex divide-x divide-border" style={{ height }}>
        <PdfSide
          file={baselineFile}
          label={`Baseline — ${baselineFile.name}`}
          labelColor="text-muted-foreground bg-red-50/60 dark:bg-red-950/20"
          scale={scale}
          scrollRef={leftRef}
          onScroll={(top) => syncScroll("left", top)}
          changedTexts={baselineChangedTexts}
          side="baseline"
        />
        <PdfSide
          file={candidateFile}
          label={`Candidate — ${candidateFile.name}`}
          labelColor="text-muted-foreground bg-emerald-50/60 dark:bg-emerald-950/20"
          scale={scale}
          scrollRef={rightRef}
          onScroll={(top) => syncScroll("right", top)}
          changedTexts={candidateChangedTexts}
          side="candidate"
        />
      </div>
    </div>
  );
}
