"use client";

import { useState, useEffect, useRef } from "react";
import {
  Eye,
  Columns2,
  Layers,
  Flame,
  SlidersHorizontal,
  Play,
  CheckCircle2,
  XCircle,
  Loader2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { executeAgent, getCurrentPipelineRunId } from "@/lib/agentClient";

type ViewMode = "side-by-side" | "slider" | "diff" | "onion" | "heatmap";
type MatchLevel = "strict" | "layout" | "content";

interface ComparisonResult {
  matchLevel: string;
  matchScore: number;
  pixelDifference: number;
  diffRatio: number;
  passed: boolean;
}

interface VisualEyesPanelProps {
  runId: string;
}

const API_BASE = process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:3001/api";

function artifactUrl(runId: string, path: string): string {
  return `${API_BASE}/agents/visual-detector/artifacts/${runId}/${path}`;
}

export function VisualEyesPanel({ runId }: VisualEyesPanelProps) {
  const [comparison, setComparison] = useState<ComparisonResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [viewMode, setViewMode] = useState<ViewMode>("side-by-side");
  const [matchLevel, setMatchLevel] = useState<MatchLevel>("strict");
  const [sliderPos, setSliderPos] = useState(50);
  const [error, setError] = useState<string | null>(null);

  const expectedUrl = artifactUrl(runId, "reports/test-results/expected.png");
  const actualUrl = artifactUrl(runId, "reports/test-results/actual.png");

  async function handleRunComparison() {
    setLoading(true);
    setError(null);
    try {
      const result = await executeAgent<ComparisonResult>({
        agentCode: "visual-detector",
        input: { run_id: runId, matchLevel },
        subPath: "comparison",
        runId: getCurrentPipelineRunId() ?? undefined,
      });
      setComparison(result.data);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Comparison failed");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    handleRunComparison();
  }, [matchLevel]);

  const VIEW_MODES: Array<{ id: ViewMode; label: string; icon: typeof Eye }> = [
    { id: "side-by-side", label: "Side by Side", icon: Columns2 },
    { id: "slider", label: "Slider", icon: SlidersHorizontal },
    { id: "diff", label: "Diff", icon: Layers },
    { id: "onion", label: "Onion Skin", icon: Eye },
    { id: "heatmap", label: "Heatmap", icon: Flame },
  ];

  const MATCH_LEVELS: Array<{ id: MatchLevel; label: string; desc: string }> = [
    { id: "strict", label: "Strict", desc: "Pixel-perfect" },
    { id: "layout", label: "Layout", desc: "Structure match" },
    { id: "content", label: "Content", desc: "Text & edges" },
  ];

  return (
    <div className="rounded-xl border bg-card overflow-hidden">
      {/* Header */}
      <div className="bg-gradient-to-r from-blue-600 to-cyan-600 px-4 py-3 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <Eye className="w-5 h-5 text-white" />
          <h3 className="text-sm font-semibold text-white">Visual Eyes</h3>
          {comparison && (
            <Badge className={cn(
              "text-xs border-0",
              comparison.passed ? "bg-green-400/30 text-green-100" : "bg-red-400/30 text-red-100",
            )}>
              {comparison.passed ? (
                <><CheckCircle2 className="w-3 h-3 mr-1" /> Match: {comparison.matchScore}%</>
              ) : (
                <><XCircle className="w-3 h-3 mr-1" /> Diff: {comparison.diffRatio.toFixed(2)}%</>
              )}
            </Badge>
          )}
        </div>
        <Button
          variant="ghost"
          size="sm"
          onClick={handleRunComparison}
          disabled={loading}
          className="text-white hover:bg-white/10 gap-1.5"
        >
          {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
          Re-compare
        </Button>
      </div>

      {/* Controls */}
      <div className="flex items-center justify-between border-b px-4 py-2">
        {/* View modes */}
        <div className="flex gap-1">
          {VIEW_MODES.map((mode) => (
            <button
              key={mode.id}
              onClick={() => setViewMode(mode.id)}
              className={cn(
                "flex items-center gap-1 px-2.5 py-1.5 rounded text-xs font-medium transition-colors",
                viewMode === mode.id
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground hover:bg-muted",
              )}
            >
              <mode.icon className="w-3.5 h-3.5" />
              {mode.label}
            </button>
          ))}
        </div>

        {/* Match levels */}
        <div className="flex gap-1">
          {MATCH_LEVELS.map((level) => (
            <button
              key={level.id}
              onClick={() => setMatchLevel(level.id)}
              className={cn(
                "px-2.5 py-1.5 rounded text-xs font-medium transition-colors",
                matchLevel === level.id
                  ? "bg-secondary text-secondary-foreground"
                  : "text-muted-foreground hover:text-foreground hover:bg-muted",
              )}
              title={level.desc}
            >
              {level.label}
            </button>
          ))}
        </div>
      </div>

      {/* Image area */}
      <div className="p-4">
        {loading && (
          <div className="flex items-center justify-center py-12">
            <Loader2 className="w-8 h-8 animate-spin text-primary" />
          </div>
        )}

        {error && (
          <div className="flex items-center gap-2 p-3 rounded-lg border border-destructive/30 bg-destructive/5 text-sm text-destructive">
            <XCircle className="w-4 h-4 shrink-0" />
            {error}
          </div>
        )}

        {!loading && !error && (
          <>
            {/* Side by side */}
            {viewMode === "side-by-side" && (
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <p className="text-xs text-muted-foreground mb-1.5 font-medium">Expected (Figma)</p>
                  <div className="rounded-lg border overflow-hidden bg-muted/20">
                    <img
                      src={expectedUrl}
                      alt="Expected"
                      className="w-full h-auto"
                      onError={(e) => { (e.target as HTMLImageElement).style.display = "none"; }}
                    />
                  </div>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground mb-1.5 font-medium">Actual (Live Site)</p>
                  <div className="rounded-lg border overflow-hidden bg-muted/20">
                    <img
                      src={actualUrl}
                      alt="Actual"
                      className="w-full h-auto"
                      onError={(e) => { (e.target as HTMLImageElement).style.display = "none"; }}
                    />
                  </div>
                </div>
              </div>
            )}

            {/* Slider view */}
            {viewMode === "slider" && (
              <div className="relative rounded-lg border overflow-hidden">
                <img src={actualUrl} alt="Actual" className="w-full h-auto" />
                <div
                  className="absolute inset-0 overflow-hidden"
                  style={{ width: `${sliderPos}%` }}
                >
                  <img src={expectedUrl} alt="Expected" className="w-full h-auto" style={{ minWidth: "100%", maxWidth: "none", width: `${10000 / sliderPos}%` }} />
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={sliderPos}
                  onChange={(e) => setSliderPos(Number(e.target.value))}
                  className="absolute bottom-2 left-4 right-4 opacity-70"
                />
                <div
                  className="absolute top-0 bottom-0 w-0.5 bg-primary"
                  style={{ left: `${sliderPos}%` }}
                />
              </div>
            )}

            {/* Diff / Onion / Heatmap — show diff image from comparison endpoint */}
            {(viewMode === "diff" || viewMode === "onion" || viewMode === "heatmap") && comparison && (
              <div className="rounded-lg border overflow-hidden bg-muted/20">
                <p className="text-xs text-muted-foreground p-2 font-medium capitalize">{viewMode} View</p>
                <img
                  src={artifactUrl(runId, `reports/test-results/diff.png`)}
                  alt={`${viewMode} comparison`}
                  className="w-full h-auto"
                  onError={(e) => { (e.target as HTMLImageElement).alt = "Diff image not available"; }}
                />
              </div>
            )}
          </>
        )}

        {/* Score details */}
        {comparison && !loading && (
          <div className="grid grid-cols-4 gap-3 mt-4">
            <div className="p-3 rounded-lg border text-center">
              <p className="text-xs text-muted-foreground">Match Score</p>
              <p className={cn(
                "text-xl font-bold mt-0.5",
                comparison.matchScore >= 90 ? "text-green-600" : comparison.matchScore >= 70 ? "text-yellow-600" : "text-red-600",
              )}>
                {comparison.matchScore}%
              </p>
            </div>
            <div className="p-3 rounded-lg border text-center">
              <p className="text-xs text-muted-foreground">Diff Pixels</p>
              <p className="text-xl font-bold mt-0.5">{comparison.pixelDifference.toLocaleString()}</p>
            </div>
            <div className="p-3 rounded-lg border text-center">
              <p className="text-xs text-muted-foreground">Diff Ratio</p>
              <p className="text-xl font-bold mt-0.5">{comparison.diffRatio.toFixed(2)}%</p>
            </div>
            <div className="p-3 rounded-lg border text-center">
              <p className="text-xs text-muted-foreground">Match Level</p>
              <p className="text-xl font-bold mt-0.5 capitalize">{comparison.matchLevel}</p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
