"use client";

import { useMemo, useState } from "react";
import {
  Link2,
  Link2Off,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  ExternalLink,
  Search,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { LinkHealthResult, LinkProbeResult } from "../types";

interface LinkHealthPanelProps {
  linkHealth: LinkHealthResult;
}

type StatusFilter = "all" | "ok" | "redirect" | "broken" | "error";

function classifyStatus(probe: LinkProbeResult): StatusFilter {
  if (probe.status === 0) return "error";
  if (probe.ok) return "ok";
  if (probe.status >= 300 && probe.status < 400) return "redirect";
  return "broken";
}

const STATUS_LABEL: Record<StatusFilter, string> = {
  all: "All",
  ok: "OK (2xx)",
  redirect: "Redirect (3xx)",
  broken: "Broken (4xx/5xx)",
  error: "Network error",
};

export function LinkHealthPanel({ linkHealth }: LinkHealthPanelProps) {
  const [filter, setFilter] = useState<StatusFilter>("all");
  const [query, setQuery] = useState("");

  if (linkHealth.status === "error") {
    return (
      <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-4">
        <div className="flex items-center gap-2 mb-1">
          <XCircle className="w-4 h-4 text-destructive" />
          <h3 className="text-sm font-semibold text-destructive">
            Link health check failed
          </h3>
        </div>
        <p className="text-xs text-muted-foreground">
          {linkHealth.error ?? "The link checker did not complete for this run."}
        </p>
      </div>
    );
  }

  const links = linkHealth.links ?? [];
  const totals = linkHealth.totals ?? {
    total: links.length,
    ok: 0,
    broken: 0,
    byStatus: {},
  };

  const classifiedCounts = useMemo(() => {
    const counts: Record<StatusFilter, number> = {
      all: links.length,
      ok: 0,
      redirect: 0,
      broken: 0,
      error: 0,
    };
    for (const probe of links) {
      counts[classifyStatus(probe)] += 1;
    }
    return counts;
  }, [links]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return links.filter((probe) => {
      if (filter !== "all" && classifyStatus(probe) !== filter) return false;
      if (q && !probe.url.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [links, filter, query]);

  const healthScore =
    totals.total === 0
      ? 100
      : Math.round((totals.ok / totals.total) * 100);

  const scoreColor =
    healthScore >= 95
      ? "border-green-400 text-green-700 bg-green-50 dark:bg-green-900/20"
      : healthScore >= 80
        ? "border-yellow-400 text-yellow-700 bg-yellow-50 dark:bg-yellow-900/20"
        : "border-red-400 text-red-700 bg-red-50 dark:bg-red-900/20";

  return (
    <div className="rounded-xl border bg-card overflow-hidden">
      <div className="bg-gradient-to-r from-fuchsia-600 via-purple-600 to-indigo-600 px-4 py-3 flex items-center gap-2.5">
        <Link2 className="w-5 h-5 text-white" />
        <h3 className="text-sm font-bold text-white">
          Link Health — HTTP status audit
        </h3>
        {linkHealth.includeExternal !== undefined && (
          <Badge className="bg-white/25 text-white text-xs font-semibold border-0 px-2 py-0.5">
            {linkHealth.includeExternal ? "Internal + External" : "Internal only"}
          </Badge>
        )}
      </div>

      <div className="p-4 space-y-4 overflow-y-auto max-h-[600px]">
        {/* Score + summary */}
        <div className="flex items-center gap-4 rounded-lg bg-muted/50 px-4 py-3">
          <div
            className={cn(
              "w-16 h-16 rounded-full flex items-center justify-center text-xl font-bold border-4",
              scoreColor,
            )}
          >
            {healthScore}
          </div>
          <div className="flex-1">
            <div className="text-base font-bold text-foreground">
              {totals.ok} of {totals.total} links healthy
            </div>
            <p className="text-xs font-medium text-foreground/80 mt-0.5">
              {totals.broken} broken
              {linkHealth.totalDiscovered !== undefined &&
                linkHealth.totalDiscovered !== totals.total && (
                  <>
                    {" "}
                    · {linkHealth.totalDiscovered} discovered on page
                    {!linkHealth.includeExternal && " (external skipped)"}
                  </>
                )}
            </p>
          </div>
        </div>

        {/* Status chips (also act as filters) */}
        <div className="flex flex-wrap gap-1.5">
          {(["all", "ok", "redirect", "broken", "error"] as StatusFilter[]).map(
            (key) => {
              const count = classifiedCounts[key];
              if (key !== "all" && count === 0) return null;
              const active = filter === key;
              return (
                <button
                  key={key}
                  onClick={() => setFilter(key)}
                  className={cn(
                    "px-2.5 py-1 rounded-md text-xs font-semibold border transition-all",
                    active
                      ? "bg-primary text-primary-foreground border-primary"
                      : "bg-background text-foreground/80 border-border hover:bg-muted hover:text-foreground",
                  )}
                >
                  {STATUS_LABEL[key]}{" "}
                  <span className="opacity-80">({count})</span>
                </button>
              );
            },
          )}
        </div>

        {/* Search */}
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-foreground/60" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter by URL..."
            className="w-full pl-8 pr-3 py-1.5 text-xs font-medium rounded-md border bg-background focus:outline-none focus:ring-2 focus:ring-primary/20"
          />
        </div>

        {/* Table */}
        {filtered.length === 0 ? (
          <div className="rounded-lg border border-dashed p-6 text-center">
            <Link2Off className="w-9 h-9 text-foreground/50 mx-auto mb-2.5" />
            <p className="text-sm font-semibold text-foreground">No links match the current filter</p>
          </div>
        ) : (
          <div className="rounded-lg border overflow-hidden">
            <div className="grid grid-cols-[90px_70px_1fr_auto] gap-2.5 px-3 py-2 border-b bg-muted/60 text-[11px] uppercase tracking-wide font-bold text-foreground/80">
              <span>Status</span>
              <span>Method</span>
              <span>URL</span>
              <span></span>
            </div>
            <div className="divide-y">
              {filtered.map((probe, i) => (
                <LinkRow key={`${probe.url}-${i}`} probe={probe} />
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function LinkRow({ probe }: { probe: LinkProbeResult }) {
  const klass = classifyStatus(probe);
  const Icon =
    klass === "ok"
      ? CheckCircle2
      : klass === "redirect"
        ? AlertTriangle
        : klass === "broken"
          ? XCircle
          : Link2Off;
  const iconColor =
    klass === "ok"
      ? "text-green-500"
      : klass === "redirect"
        ? "text-yellow-500"
        : klass === "broken"
          ? "text-red-500"
          : "text-muted-foreground";
  const statusColor =
    klass === "ok"
      ? "text-green-700 dark:text-green-400"
      : klass === "redirect"
        ? "text-yellow-700 dark:text-yellow-400"
        : klass === "broken"
          ? "text-red-700 dark:text-red-400"
          : "text-muted-foreground";

  return (
    <div className="grid grid-cols-[90px_70px_1fr_auto] gap-2.5 items-center px-3 py-2 hover:bg-muted/30">
      <div className="flex items-center gap-1.5">
        <Icon className={cn("w-3.5 h-3.5", iconColor)} />
        <span className={cn("text-sm font-mono font-bold", statusColor)}>
          {probe.status || "ERR"}
        </span>
      </div>
      <span className="text-xs font-mono font-semibold text-foreground/80">
        {probe.method}
      </span>
      <div className="min-w-0">
        <p
          className="text-xs truncate font-mono font-medium text-foreground"
          title={probe.url}
        >
          {probe.url}
        </p>
        {probe.error && (
          <p className="text-[11px] font-semibold text-red-600 dark:text-red-400 truncate mt-0.5">
            {probe.error}
          </p>
        )}
      </div>
      <a
        href={probe.url}
        target="_blank"
        rel="noopener noreferrer"
        className="text-foreground/70 hover:text-foreground p-1 rounded hover:bg-muted"
        title="Open link in new tab"
      >
        <ExternalLink className="w-3.5 h-3.5" />
      </a>
    </div>
  );
}
