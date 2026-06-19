"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import {
  Eye,
  Columns2,
  Layers,
  Flame,
  SlidersHorizontal,
  SquareDashedMousePointer,
  Trash2,
  Play,
  CheckCircle2,
  XCircle,
  Loader2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { agentProxy, agentProxyUrl } from "@/lib/agentClient";

type ViewMode = "side-by-side" | "slider" | "diff" | "onion" | "heatmap";
type MatchLevel = "strict" | "layout" | "content";

interface ComparisonResult {
  error: string | null;
  runId: string;
  matchLevel: string;
  result: {
    matchPercentage: number;
    changedPixels: number;
    totalPixels: number;
    status: "pass" | "warn" | "fail";
  };
  images: {
    expected: string | null;
    actual: string | null;
    diff: string | null;
    onionSkin: string | null;
    heatmap: string | null;
  };
  dimensions: { width: number; height: number };
  ignoreRegions: IgnoreRegion[];
}

interface IgnoreRegion {
  id?: string;
  x: number;
  y: number;
  width: number;
  height: number;
  label?: string;
}

interface VisualEyesPanelProps {
  runId: string;
  figmaFileKey?: string;
  figmaNodeId?: string;
  deviceProfile?: "desktop" | "mobile";
  mobileMode?: string;
  cloudDeviceId?: string;
}

// Build a backend proxy URL for binary assets the browser loads directly
// (`<img src>`). Data calls go through `agentProxy` (see below). The frontend
// never hits the Visual Detector agent (:8013) directly.
function agentUrl(path: string): string {
  return agentProxyUrl("visual-detector", `api${path}`);
}

export function VisualEyesPanel({ runId, figmaFileKey, figmaNodeId, deviceProfile, mobileMode, cloudDeviceId }: VisualEyesPanelProps) {
  const isMobile = deviceProfile === "mobile";
  const isCloud = mobileMode === "cloud-device";
  const [comparison, setComparison] = useState<ComparisonResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [viewMode, setViewMode] = useState<ViewMode>("side-by-side");
  const [matchLevel, setMatchLevel] = useState<MatchLevel>("strict");
  const [sliderPos, setSliderPos] = useState(50);
  const [onionOpacity, setOnionOpacity] = useState(50);
  const [ignoreRegions, setIgnoreRegions] = useState<IgnoreRegion[]>([]);
  const [drawingRegion, setDrawingRegion] = useState(false);
  const [drawStart, setDrawStart] = useState<{ x: number; y: number } | null>(null);
  const [drawCurrent, setDrawCurrent] = useState<{ x: number; y: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const canvasRef = useRef<HTMLDivElement>(null);

  // ── API helpers (call agent directly — binary images can't go through altPath) ──

  async function fetchComparison(regions?: IgnoreRegion[]) {
    setLoading(true);
    setError(null);
    const regionsToUse = regions ?? ignoreRegions;
    try {
      const data = await agentProxy<ComparisonResult>(
        "visual-detector",
        `api/comparison/${runId}`,
        {
          method: "POST",
          body: {
            matchLevel,
            ignoreRegions: regionsToUse.length > 0 ? regionsToUse : null,
          },
        },
      );
      setComparison(data);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Comparison failed");
    } finally {
      setLoading(false);
    }
  }

  async function loadIgnoreRegions() {
    if (!figmaFileKey || !figmaNodeId) return;
    try {
      const data = await agentProxy<{ regions?: IgnoreRegion[] }>(
        "visual-detector",
        `api/ignore-regions/${figmaFileKey}/${encodeURIComponent(figmaNodeId)}`,
      );
      setIgnoreRegions(data.regions ?? []);
    } catch { /* ignore */ }
  }

  async function persistIgnoreRegions(regions: IgnoreRegion[]) {
    if (!figmaFileKey || !figmaNodeId) return;
    try {
      await agentProxy(
        "visual-detector",
        `api/ignore-regions/${figmaFileKey}/${encodeURIComponent(figmaNodeId)}`,
        { method: "PUT", body: { regions } },
      );
    } catch { /* ignore */ }
  }

  // Load on mount
  useEffect(() => {
    loadIgnoreRegions();
    fetchComparison();
  }, [runId]);

  // Re-run when match level changes
  useEffect(() => {
    fetchComparison();
  }, [matchLevel]);

  // ── Ignore region drawing ──────────────────────────────────────────────────

  function handleCanvasMouseDown(e: React.MouseEvent) {
    if (!drawingRegion || !canvasRef.current) return;
    e.preventDefault();
    const rect = canvasRef.current.getBoundingClientRect();
    setDrawStart({ x: e.clientX - rect.left, y: e.clientY - rect.top });
    setDrawCurrent({ x: e.clientX - rect.left, y: e.clientY - rect.top });
  }

  function handleCanvasMouseMove(e: React.MouseEvent) {
    if (!drawStart || !canvasRef.current) return;
    e.preventDefault();
    const rect = canvasRef.current.getBoundingClientRect();
    setDrawCurrent({ x: e.clientX - rect.left, y: e.clientY - rect.top });
  }

  function handleCanvasMouseUp() {
    if (!drawStart || !drawCurrent || !canvasRef.current) {
      setDrawStart(null);
      setDrawCurrent(null);
      return;
    }
    const x = Math.min(drawStart.x, drawCurrent.x);
    const y = Math.min(drawStart.y, drawCurrent.y);
    const width = Math.abs(drawCurrent.x - drawStart.x);
    const height = Math.abs(drawCurrent.y - drawStart.y);

    if (width > 10 && height > 10) {
      const scaleX = comparison?.dimensions?.width
        ? comparison.dimensions.width / (canvasRef.current?.clientWidth ?? 1)
        : 1;
      const scaleY = comparison?.dimensions?.height
        ? comparison.dimensions.height / (canvasRef.current?.clientHeight ?? 1)
        : 1;
      const newRegion: IgnoreRegion = {
        x: Math.round(x * scaleX),
        y: Math.round(y * scaleY),
        width: Math.round(width * scaleX),
        height: Math.round(height * scaleY),
        label: `Region ${ignoreRegions.length + 1}`,
      };
      const updated = [...ignoreRegions, newRegion];
      setIgnoreRegions(updated);
      persistIgnoreRegions(updated);
      fetchComparison(updated);
    }

    setDrawStart(null);
    setDrawCurrent(null);
    setDrawingRegion(false);
  }

  function removeRegion(idx: number) {
    const updated = ignoreRegions.filter((_, i) => i !== idx);
    setIgnoreRegions(updated);
    persistIgnoreRegions(updated);
    fetchComparison(updated);
  }

  // ── Derived values ─────────────────────────────────────────────────────────

  const pct = comparison?.result?.matchPercentage ?? 0;
  const status = comparison?.result?.status ?? "fail";
  const expUrl = agentUrl(`/comparison/${runId}/image/expected`);
  const actUrl = agentUrl(`/comparison/${runId}/image/actual`);

  const VIEW_MODES: Array<{ id: ViewMode; label: string; icon: typeof Eye }> = [
    { id: "side-by-side", label: "Side by Side", icon: Columns2 },
    { id: "slider", label: "Slider", icon: SlidersHorizontal },
    { id: "diff", label: "Diff Highlight", icon: Eye },
    { id: "onion", label: "Onion Skin", icon: Layers },
    { id: "heatmap", label: "Heatmap", icon: Flame },
  ];

  const MATCH_LEVELS: Array<{ id: MatchLevel; label: string; desc: string }> = [
    { id: "strict", label: "Strict", desc: "Pixel-perfect" },
    { id: "layout", label: "Layout", desc: "Structure only" },
    { id: "content", label: "Content", desc: "Text & edges" },
  ];

  // ── Render ─────────────────────────────────────────────────────────────────

  return (
    <div className="rounded-xl border bg-card overflow-hidden">
      {/* Top bar */}
      <div className="bg-gradient-to-r from-slate-800 via-slate-900 to-slate-800 px-4 py-2.5 flex items-center gap-4 flex-wrap">
        <div className="flex items-center gap-2">
          <Eye className="w-4 h-4 text-white/80" />
          <span className="text-sm font-semibold text-white">Visual Comparison</span>
          {isMobile && (
            <span className={cn(
              "inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold",
              isCloud ? "bg-blue-500/30 text-blue-200" : "bg-violet-500/30 text-violet-200",
            )}>
              {isCloud
                ? cloudDeviceId?.replace(/-/g, " ").replace(/\b\w/g, (c: string) => c.toUpperCase()) || "Cloud"
                : "Mobile"}
            </span>
          )}
        </div>

        {/* Match percentage badge */}
        {comparison && !loading && (
          <div className={cn(
            "flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold",
            status === "pass" ? "bg-green-500/20 text-green-300"
            : status === "warn" ? "bg-yellow-500/20 text-yellow-300"
            : "bg-red-500/20 text-red-300",
          )}>
            {status === "pass" ? <CheckCircle2 className="w-3.5 h-3.5" /> : <XCircle className="w-3.5 h-3.5" />}
            {pct}% match
          </div>
        )}

        {loading && (
          <div className="flex items-center gap-1.5 text-xs text-white/60">
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            Comparing...
          </div>
        )}

        {/* Match level pills */}
        <div className="flex items-center gap-1 ml-auto">
          {MATCH_LEVELS.map((ml) => (
            <button
              key={ml.id}
              onClick={() => setMatchLevel(ml.id)}
              className={cn(
                "px-2.5 py-1 rounded-md text-xs font-medium transition-colors",
                matchLevel === ml.id
                  ? "bg-white text-slate-900"
                  : "text-white/60 hover:text-white hover:bg-white/10",
              )}
              title={ml.desc}
            >
              {ml.label}
            </button>
          ))}
        </div>

        {/* Ignore region toggle */}
        <button
          onClick={() => setDrawingRegion((d) => !d)}
          className={cn(
            "flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium transition-colors",
            drawingRegion
              ? "bg-orange-500 text-white"
              : "text-white/60 hover:text-white hover:bg-white/10",
          )}
        >
          <SquareDashedMousePointer className="w-3.5 h-3.5" />
          Ignore Region
        </button>

        {/* Re-run */}
        <Button
          variant="ghost"
          size="sm"
          onClick={() => fetchComparison()}
          disabled={loading}
          className="text-white/80 hover:text-white hover:bg-white/10"
        >
          <Play className="w-3.5 h-3.5" />
        </Button>
      </div>

      {/* View mode tabs */}
      <div className="flex border-b overflow-x-auto bg-muted/30">
        {VIEW_MODES.map((vm) => (
          <button
            key={vm.id}
            onClick={() => setViewMode(vm.id)}
            className={cn(
              "flex items-center gap-1.5 px-4 py-2 text-xs font-medium transition-colors border-b-2",
              viewMode === vm.id
                ? "border-primary text-foreground bg-card"
                : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            <vm.icon className="w-3.5 h-3.5" />
            {vm.label}
          </button>
        ))}

        {/* Slider position control */}
        {viewMode === "slider" && (
          <div className="flex items-center gap-2 ml-auto pr-4">
            <span className="text-xs text-muted-foreground">Position:</span>
            <input type="range" min={0} max={100} value={sliderPos} onChange={(e) => setSliderPos(Number(e.target.value))} className="w-24 h-1 accent-primary" />
            <span className="text-xs font-mono text-muted-foreground w-8">{sliderPos}%</span>
          </div>
        )}

        {/* Onion opacity control */}
        {viewMode === "onion" && (
          <div className="flex items-center gap-2 ml-auto pr-4">
            <span className="text-xs text-muted-foreground">Opacity:</span>
            <input type="range" min={0} max={100} value={onionOpacity} onChange={(e) => setOnionOpacity(Number(e.target.value))} className="w-24 h-1 accent-primary" />
            <span className="text-xs font-mono text-muted-foreground w-8">{onionOpacity}%</span>
          </div>
        )}
      </div>

      {/* Ignore regions list */}
      {ignoreRegions.length > 0 && (
        <div className="px-4 py-2 border-b bg-orange-50/50 dark:bg-orange-950/20 flex items-center gap-2 flex-wrap">
          <span className="text-xs font-medium text-orange-700 dark:text-orange-400">Ignore regions:</span>
          {ignoreRegions.map((r, i) => (
            <span key={i} className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-orange-100 dark:bg-orange-900/30 text-xs text-orange-800 dark:text-orange-300">
              {r.label || `${r.x},${r.y} ${r.width}x${r.height}`}
              <button onClick={() => removeRegion(i)} className="hover:text-red-600">
                <Trash2 className="w-3 h-3" />
              </button>
            </span>
          ))}
          <Button
            variant="ghost"
            size="sm"
            onClick={() => { setIgnoreRegions([]); persistIgnoreRegions([]); fetchComparison([]); }}
            className="text-xs text-orange-600 hover:text-red-600 h-6 px-2"
          >
            Clear all
          </Button>
        </div>
      )}

      {/* Canvas area */}
      <div
        ref={canvasRef}
        className={cn("relative overflow-hidden bg-[repeating-conic-gradient(#f0f0f0_0%_25%,#fff_0%_50%)] bg-[length:16px_16px] select-none", drawingRegion && "cursor-crosshair")}
        style={{ minHeight: 400 }}
        onMouseDown={handleCanvasMouseDown}
        onMouseMove={handleCanvasMouseMove}
        onMouseUp={handleCanvasMouseUp}
        onDragStart={(e) => e.preventDefault()}
      >
        {/* Drawing overlay */}
        {drawStart && drawCurrent && (
          <div
            className="absolute border-2 border-dashed border-orange-500 bg-orange-500/10 z-30 pointer-events-none"
            style={{
              left: Math.min(drawStart.x, drawCurrent.x),
              top: Math.min(drawStart.y, drawCurrent.y),
              width: Math.abs(drawCurrent.x - drawStart.x),
              height: Math.abs(drawCurrent.y - drawStart.y),
            }}
          />
        )}

        {/* Side by side */}
        {viewMode === "side-by-side" && (
          <div className={cn("grid grid-cols-2 gap-px bg-border items-start", isMobile && "max-w-[860px] mx-auto")}>
            <div className="relative bg-card">
              <div className="absolute top-2 left-2 z-10">
                <Badge className="bg-blue-600 text-white text-xs border-0">Expected (Figma)</Badge>
              </div>
              <img src={expUrl} alt="Expected" className="w-full h-auto pointer-events-none" draggable={false} />
            </div>
            <div className="relative bg-card">
              <div className="absolute top-2 left-2 z-10">
                <Badge className="bg-orange-600 text-white text-xs border-0">Actual (Live)</Badge>
              </div>
              <img src={actUrl} alt="Actual" className="w-full h-auto pointer-events-none" draggable={false} />
            </div>
          </div>
        )}

        {/* Slider */}
        {viewMode === "slider" && (
          <div className={cn("relative", isMobile && "max-w-[420px] mx-auto")}>
            <img src={actUrl} alt="Actual" className="w-full h-auto block pointer-events-none" draggable={false} />
            <img
              src={expUrl}
              alt="Expected"
              className="absolute top-0 left-0 w-full h-auto pointer-events-none"
              style={{ clipPath: `inset(0 ${100 - sliderPos}% 0 0)` }}
              draggable={false}
            />
            <div className="absolute top-0 bottom-0 w-0.5 bg-white shadow-lg z-20" style={{ left: `${sliderPos}%` }}>
              <div className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-6 h-6 rounded-full bg-white shadow-md border-2 border-slate-800 flex items-center justify-center">
                <SlidersHorizontal className="w-3 h-3 text-slate-600" />
              </div>
            </div>
            <div className="absolute top-2 left-2 z-10"><Badge className="bg-blue-600 text-white text-xs border-0">Expected</Badge></div>
            <div className="absolute top-2 right-2 z-10"><Badge className="bg-orange-600 text-white text-xs border-0">Actual</Badge></div>
          </div>
        )}

        {/* Diff highlight */}
        {viewMode === "diff" && comparison?.images?.diff && (
          <div className={cn("relative", isMobile && "max-w-[420px] mx-auto")}>
            <div className="absolute top-2 left-2 z-10">
              <Badge className="bg-red-600 text-white text-xs border-0">
                Diff Highlight — {comparison.result.changedPixels.toLocaleString()} changed pixels
              </Badge>
            </div>
            <img src={`data:image/png;base64,${comparison.images.diff}`} alt="Diff" className="w-full h-auto pointer-events-none" draggable={false} />
          </div>
        )}

        {/* Onion skin */}
        {viewMode === "onion" && (
          <div className={cn("relative", isMobile && "max-w-[420px] mx-auto")}>
            <div className="absolute top-2 left-2 z-10">
              <Badge className="bg-purple-600 text-white text-xs border-0">Onion Skin — {onionOpacity}% actual</Badge>
            </div>
            <img src={actUrl} alt="Actual" className="w-full h-auto pointer-events-none" draggable={false} />
            <img src={expUrl} alt="Expected" className="absolute inset-0 w-full h-auto pointer-events-none" style={{ opacity: 1 - onionOpacity / 100 }} draggable={false} />
          </div>
        )}

        {/* Heatmap */}
        {viewMode === "heatmap" && comparison?.images?.heatmap && (
          <div className={cn("relative", isMobile && "max-w-[420px] mx-auto")}>
            <div className="absolute top-2 left-2 z-10">
              <Badge className="bg-amber-600 text-white text-xs border-0">Change Heatmap</Badge>
            </div>
            <img src={`data:image/png;base64,${comparison.images.heatmap}`} alt="Heatmap" className="w-full h-auto pointer-events-none" draggable={false} />
          </div>
        )}

        {/* Fallback when view data isn't available */}
        {!loading &&
          ((viewMode === "diff" && !comparison?.images?.diff) ||
           (viewMode === "heatmap" && !comparison?.images?.heatmap)) && (
          <div className="flex flex-col items-center justify-center py-20 text-sm text-muted-foreground gap-3">
            {error ? (
              <>
                <XCircle className="w-8 h-8 text-red-400" />
                <p className="text-red-600 font-medium">Comparison failed</p>
                <p className="text-xs text-muted-foreground max-w-md text-center">{error}</p>
                <Button variant="outline" size="sm" onClick={() => fetchComparison()} className="mt-2 gap-1.5">
                  <Play className="w-3.5 h-3.5" />
                  Retry
                </Button>
              </>
            ) : (
              <>
                <Eye className="w-8 h-8 text-muted-foreground/40" />
                <p>Click re-run to generate this view</p>
                <Button variant="outline" size="sm" onClick={() => fetchComparison()} className="gap-1.5">
                  <Play className="w-3.5 h-3.5" />
                  Run Comparison
                </Button>
              </>
            )}
          </div>
        )}
      </div>

      {/* Stats footer */}
      {comparison && !loading && (
        <div className="px-4 py-2.5 border-t bg-muted/30 flex items-center gap-6 text-xs flex-wrap">
          <div>
            <span className="text-muted-foreground">Match Level:</span>{" "}
            <span className="font-medium">{comparison.matchLevel}</span>
          </div>
          <div>
            <span className="text-muted-foreground">Match:</span>{" "}
            <span className={cn(
              "font-bold",
              status === "pass" ? "text-green-600" : status === "warn" ? "text-yellow-600" : "text-red-600",
            )}>
              {pct}%
            </span>
          </div>
          <div>
            <span className="text-muted-foreground">Changed:</span>{" "}
            <span className="font-medium">{comparison.result.changedPixels.toLocaleString()}</span>
            <span className="text-muted-foreground"> / {comparison.result.totalPixels.toLocaleString()} px</span>
          </div>
          {comparison.dimensions && (
            <div>
              <span className="text-muted-foreground">Dimensions:</span>{" "}
              <span className="font-medium">{comparison.dimensions.width}x{comparison.dimensions.height}</span>
            </div>
          )}
          {ignoreRegions.length > 0 && (
            <div>
              <span className="text-muted-foreground">Ignored:</span>{" "}
              <span className="font-medium">{ignoreRegions.length} region{ignoreRegions.length !== 1 && "s"}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
