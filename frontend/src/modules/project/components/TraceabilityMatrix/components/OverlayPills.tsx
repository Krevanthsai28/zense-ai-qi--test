"use client";

import { Bug, ShieldAlert, Accessibility, Zap, TrendingUp, Target } from "lucide-react";
import { cn } from "@/lib/utils";
import type { NodeOverlays } from "../types";

interface OverlayPillsProps {
  overlays?: NodeOverlays;
  approvalState?: 'pending' | 'approved' | 'rejected';
  edited?: boolean;
  size?: "xs" | "sm";
  className?: string;
}

const sizeMap = {
  xs: { icon: "w-3 h-3", text: "text-[10px]", padding: "px-1 py-0.5", gap: "gap-0.5" },
  sm: { icon: "w-3.5 h-3.5", text: "text-xs", padding: "px-1.5 py-0.5", gap: "gap-1" },
};

function severityClass(open: number, p1: number, p2: number): string {
  if (open === 0) return "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400";
  if (p1 > 0) return "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400";
  if (p2 > 0) return "bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-400";
  return "bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400";
}

export function OverlayPills({ overlays, approvalState, edited, size = "sm", className }: OverlayPillsProps) {
  const s = sizeMap[size];
  const pills: React.ReactNode[] = [];

  // Approval pill (always shown if state is known)
  if (approvalState === "approved") {
    pills.push(
      <span key="approval" className={cn("inline-flex items-center rounded-full font-medium", s.padding, s.text, "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400")} title="Approved">
        ✓
      </span>
    );
  } else if (approvalState === "rejected") {
    pills.push(
      <span key="approval" className={cn("inline-flex items-center rounded-full font-medium", s.padding, s.text, "bg-rose-100 text-rose-700 dark:bg-rose-900/30 dark:text-rose-400")} title="Rejected">
        ✕
      </span>
    );
  } else if (approvalState === "pending") {
    pills.push(
      <span key="approval" className={cn("inline-flex items-center rounded-full font-medium", s.padding, s.text, "bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400")} title="Pending approval">
        ⋯
      </span>
    );
  }

  if (edited) {
    pills.push(
      <span key="edited" className={cn("inline-flex items-center rounded-full font-medium", s.padding, s.text, "bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400")} title="Edited">
        ✎
      </span>
    );
  }

  if (overlays?.defects) {
    const d = overlays.defects;
    pills.push(
      <span
        key="defects"
        className={cn("inline-flex items-center rounded-full font-medium", s.padding, s.text, s.gap, severityClass(d.open, d.bySeverity.p1, d.bySeverity.p2))}
        title={`${d.total} defect${d.total === 1 ? "" : "s"} (${d.open} open, P1:${d.bySeverity.p1} P2:${d.bySeverity.p2})${d.flaky ? " · flaky" : ""}`}
      >
        <Bug className={s.icon} />
        {d.total}
        {d.flaky && <span className="text-[9px]">⚡</span>}
      </span>
    );
  }

  if (overlays?.security && overlays.security.count > 0) {
    const sec = overlays.security;
    pills.push(
      <span key="security" className={cn("inline-flex items-center rounded-full font-medium", s.padding, s.text, s.gap, sec.critical > 0 ? "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400" : "bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-400")} title={`${sec.count} security findings (${sec.critical} critical)`}>
        <ShieldAlert className={s.icon} />
        {sec.count}
      </span>
    );
  }

  if (overlays?.accessibility && overlays.accessibility.count > 0) {
    const a = overlays.accessibility;
    pills.push(
      <span key="a11y" className={cn("inline-flex items-center rounded-full font-medium", s.padding, s.text, s.gap, "bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-400")} title={`${a.count} a11y issues`}>
        <Accessibility className={s.icon} />
        {a.count}
      </span>
    );
  }

  if (overlays?.perf && (overlays.perf.regressions > 0 || overlays.perf.score !== undefined)) {
    const p = overlays.perf;
    pills.push(
      <span key="perf" className={cn("inline-flex items-center rounded-full font-medium", s.padding, s.text, s.gap, p.regressions > 0 ? "bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400" : "bg-cyan-100 text-cyan-700 dark:bg-cyan-900/30 dark:text-cyan-400")} title={`Perf${p.score !== undefined ? ` score ${p.score}` : ""}, ${p.regressions} regression${p.regressions === 1 ? "" : "s"}`}>
        <Zap className={s.icon} />
        {p.score ?? p.regressions}
      </span>
    );
  }

  if (overlays?.predictive) {
    const pr = overlays.predictive;
    const high = pr.risk >= 0.7;
    pills.push(
      <span key="predictive" className={cn("inline-flex items-center rounded-full font-medium", s.padding, s.text, s.gap, high ? "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400" : "bg-slate-100 text-slate-700 dark:bg-slate-900/30 dark:text-slate-300")} title={`Predictive risk ${(pr.risk * 100).toFixed(0)}%${pr.reason ? `: ${pr.reason}` : ""}`}>
        <TrendingUp className={s.icon} />
        {(pr.risk * 100).toFixed(0)}%
      </span>
    );
  }

  if (overlays?.ria) {
    const r = overlays.ria;
    pills.push(
      <span key="ria" className={cn("inline-flex items-center rounded-full font-medium", s.padding, s.text, s.gap, "bg-indigo-100 text-indigo-700 dark:bg-indigo-900/30 dark:text-indigo-400")} title={`RIA score ${r.score}${r.impact ? `: ${r.impact}` : ""}`}>
        <Target className={s.icon} />
        {r.score}
      </span>
    );
  }

  if (pills.length === 0) return null;

  return <span className={cn("inline-flex items-center flex-wrap", s.gap, className)}>{pills}</span>;
}
