import { cn } from "@/lib/utils";
import type { DeepSpecResult } from "../types";

interface MetricTilesProps {
  result: DeepSpecResult;
}

function scoreColor(score: number) {
  if (score >= 80) return "text-green-600";
  if (score >= 60) return "text-yellow-600";
  return "text-red-600";
}

function scoreBg(score: number) {
  if (score >= 80) return "bg-green-50 border-green-200";
  if (score >= 60) return "bg-yellow-50 border-yellow-200";
  return "bg-red-50 border-red-200";
}

interface TileProps {
  label: string;
  value: React.ReactNode;
  sub?: string;
  className?: string;
}

function Tile({ label, value, sub, className }: TileProps) {
  return (
    <div className={cn("flex flex-col gap-1 rounded-xl border p-4 bg-card", className)}>
      <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">{label}</p>
      <p className="text-2xl font-semibold leading-none">{value}</p>
      {sub && <p className="text-xs text-muted-foreground mt-1">{sub}</p>}
    </div>
  );
}

export function MetricTiles({ result }: MetricTilesProps) {
  const {
    llm_pre_score,
    llm_post_score,
    improvement_percentage,
    overall_quality_score,
    overall_score,
    post_score,
    gate_compliance_score,
    post_gate_results,
    refinement_metadata,
    validation_passed,
  } = result;

  const preScore = llm_pre_score ?? 0;
  const postScore = post_score ?? llm_post_score ?? 0;
  const improvement = improvement_percentage ?? 0;
  const gateScore = gate_compliance_score ?? overall_score ?? overall_quality_score ?? 0;
  const delta = Math.max(0, postScore - preScore);

  // Single source of truth for threshold
  const threshold = refinement_metadata?.target_threshold ?? result.threshold;
  const isTargetMet = refinement_metadata?.threshold_met ?? (threshold ? gateScore >= threshold : validation_passed);

  // Gate compliance sub-label — prefer gates_passed/gates_total from post_gate_results
  const gatesSub = (() => {
    const passed = post_gate_results?.gates_passed;
    const total = post_gate_results?.gates_total;
    const passedStr = passed != null && total != null ? `${passed}/${total} passed • ` : "";
    if (threshold) {
      return `${passedStr}Threshold: ${threshold}%${isTargetMet ? " — Passed" : " — Not met"}`;
    }
    return passedStr
      ? passedStr.replace(" • ", "")
      : (isTargetMet ? "All gates passed" : "Some gates failed");
  })();

  // Improvement tile: always green, muted if both scores are 0
  const bothZero = preScore === 0 && postScore === 0;
  const improvementBg = bothZero ? "bg-muted/30 border-border" : "bg-green-50 border-green-200";
  const improvementColor = bothZero ? "text-muted-foreground" : "text-green-600";

  return (
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
      <Tile
        label="Pre-Score"
        value={
          <span className={scoreColor(preScore)}>
            {preScore}
            <span className="text-sm font-normal text-muted-foreground">/100</span>
          </span>
        }
        sub="AI quality before refinement"
        className={scoreBg(preScore)}
      />

      <Tile
        label="Post-Score"
        value={
          <span className={scoreColor(postScore)}>
            {postScore}
            <span className="text-sm font-normal text-muted-foreground">/100</span>
          </span>
        }
        sub="AI quality after refinement"
        className={scoreBg(postScore)}
      />

      <Tile
        label="Gate Compliance"
        value={
          <span className={scoreColor(gateScore)}>
            {gateScore.toFixed(1)}
            <span className="text-sm font-normal text-muted-foreground">/100</span>
          </span>
        }
        sub={gatesSub}
        className={scoreBg(gateScore)}
      />

      <Tile
        label="Improvement"
        value={
          <span className={improvementColor}>
            +{improvement.toFixed(1)}
            <span className="text-sm font-normal text-muted-foreground">%</span>
          </span>
        }
        sub={`Pre → Post • +${delta.toFixed(1)} pts`}
        className={improvementBg}
      />
    </div>
  );
}
