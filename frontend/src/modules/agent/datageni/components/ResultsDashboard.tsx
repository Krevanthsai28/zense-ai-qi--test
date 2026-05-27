"use client";

import { useMemo, useState } from "react";
import {
  CheckCircle2,
  Download,
  ShieldAlert,
  ShieldCheck,
  Database,
  ChevronDown,
  ChevronRight,
  ChevronLeft,
  AlertTriangle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { DataGeniResult } from "../types";
import {
  downloadBase64File,
  downloadTextFile,
} from "../services/datageni.service";

interface ResultsDashboardProps {
  result: DataGeniResult;
}

export function ResultsDashboard({ result }: ResultsDashboardProps) {
  const stats = result.stats;
  const compliance = result.compliance_report;
  // Per-entity row count — the value the user actually requested.
  // total_rows from backend is the SUM across all entities (rows_per_entity × entities),
  // which surprised users when many entities were inferred. Show per-entity as primary.
  const rowsPerEntity = useMemo(() => {
    const counts = Object.values(result.records ?? {}).map((r) => r.length);
    if (counts.length === 0) return 0;
    const first = counts[0];
    const allEqual = counts.every((c) => c === first);
    return allEqual ? first : Math.round(stats.total_rows / Math.max(1, counts.length));
  }, [result.records, stats.total_rows]);

  return (
    <div className="space-y-4">
      {/* Verdict banner */}
      <div
        className={cn(
          "rounded-xl border-2 p-5 flex items-center gap-3",
          compliance.passed
            ? "bg-emerald-50 dark:bg-emerald-950/30 border-emerald-300 dark:border-emerald-800"
            : "bg-amber-50 dark:bg-amber-950/30 border-amber-300 dark:border-amber-800",
        )}
      >
        {compliance.passed ? (
          <ShieldCheck className="w-6 h-6 text-emerald-600 dark:text-emerald-400" />
        ) : (
          <ShieldAlert className="w-6 h-6 text-amber-600 dark:text-amber-400" />
        )}
        <div className="flex-1">
          <p className="text-sm font-semibold text-foreground">
            {compliance.passed
              ? "Compliance validated — no leakage detected"
              : `Compliance issues — ${compliance.leakage_issues.length} item(s) flagged`}
          </p>
          <p className="text-xs text-muted-foreground mt-0.5">
            Packs applied:{" "}
            {compliance.packs_applied.length > 0
              ? compliance.packs_applied.map((p) => p.toUpperCase()).join(" · ")
              : "none"}{" "}
            · Scanned {compliance.total_cells_scanned.toLocaleString()} cells
          </p>
        </div>
      </div>

      {/* Stats */}
      <div className="grid gap-3 grid-cols-2 md:grid-cols-4">
        <StatCard
          label="Rows / entity"
          value={rowsPerEntity.toLocaleString()}
          sub={`${stats.total_rows.toLocaleString()} total · ${stats.entities} × ${rowsPerEntity}`}
          tooltip={`Each entity contains ${rowsPerEntity.toLocaleString()} rows. Total across all ${stats.entities} entities: ${stats.total_rows.toLocaleString()}.`}
        />
        <StatCard label="Entities" value={String(stats.entities)} />
        <StatCard
          label="Schema source"
          value={
            result.schema_source === "llm"
              ? "LLM-inferred"
              : result.schema_source === "user_override"
                ? "User-provided"
                : "Heuristic"
          }
        />
        <StatCard label="Seed" value={String(stats.seed)} />
      </div>

      {/* Schema preview */}
      <SchemaCard result={result} />

      {/* Compliance issues (if any) */}
      {compliance.leakage_issues.length > 0 && (
        <div className="rounded-xl border-2 border-amber-300 dark:border-amber-700 bg-amber-50/60 dark:bg-amber-950/20 p-4">
          <h3 className="text-sm font-semibold text-amber-900 dark:text-amber-100 flex items-center gap-2 mb-2">
            <AlertTriangle className="w-4 h-4" />
            Leakage findings
          </h3>
          <ul className="text-xs text-amber-900/90 dark:text-amber-100/90 space-y-1 list-disc pl-5">
            {compliance.leakage_issues.slice(0, 10).map((iss, i) => (
              <li key={i}>
                <span className="font-mono">
                  {iss.entity}.{iss.field}[{iss.row}]
                </span>{" "}
                — {iss.issue} ({iss.pack.toUpperCase()})
              </li>
            ))}
            {compliance.leakage_issues.length > 10 && (
              <li className="italic">+ {compliance.leakage_issues.length - 10} more</li>
            )}
          </ul>
        </div>
      )}

      {/* Records preview tables */}
      <RecordsPreview result={result} />

      {/* Export panel */}
      <ExportSection result={result} />
    </div>
  );
}

function StatCard({
  label,
  value,
  sub,
  tooltip,
}: {
  label: string;
  value: string;
  sub?: string;
  tooltip?: string;
}) {
  return (
    <div className="bg-card border border-border rounded-xl p-4" title={tooltip}>
      <p className="text-[10px] uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="text-lg font-bold text-foreground mt-1 truncate">{value}</p>
      {sub && (
        <p className="text-[10px] text-muted-foreground mt-0.5 truncate">{sub}</p>
      )}
    </div>
  );
}

function SchemaCard({ result }: { result: DataGeniResult }) {
  const [expanded, setExpanded] = useState(true);
  return (
    <div className="bg-card border border-border rounded-xl">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="w-full px-4 py-3 flex items-center justify-between"
      >
        <div className="flex items-center gap-2">
          <Database className="w-4 h-4 text-cyan-500" />
          <h3 className="text-sm font-semibold text-foreground">Inferred Schema</h3>
          <span className="text-xs text-muted-foreground">
            {result.schema.entities.length} entit
            {result.schema.entities.length === 1 ? "y" : "ies"}
          </span>
        </div>
        {expanded ? (
          <ChevronDown className="w-4 h-4 text-muted-foreground" />
        ) : (
          <ChevronRight className="w-4 h-4 text-muted-foreground" />
        )}
      </button>
      {expanded && (
        <div className="px-4 pb-4 space-y-3 border-t border-border pt-3">
          {result.schema.entities.map((ent) => (
            <div key={ent.name}>
              <p className="text-sm font-medium text-foreground">{ent.name}</p>
              {ent.description && (
                <p className="text-xs text-muted-foreground mt-0.5">{ent.description}</p>
              )}
              <div className="mt-2 grid gap-1 grid-cols-1 md:grid-cols-2">
                {ent.fields.map((f) => (
                  <div
                    key={f.name}
                    className="text-xs flex items-center gap-2 px-2 py-1 rounded bg-muted/30 border border-border"
                  >
                    <span className="font-mono text-foreground">{f.name}</span>
                    <span className="text-muted-foreground">: {f.type}</span>
                    {f.format && (
                      <span className="ml-auto text-[10px] px-1.5 py-0.5 rounded-full bg-cyan-100 text-cyan-700 dark:bg-cyan-950/50 dark:text-cyan-300">
                        {f.format}
                      </span>
                    )}
                    {f.sensitivity && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-red-100 text-red-700 dark:bg-red-950/50 dark:text-red-300">
                        {f.sensitivity}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function RecordsPreview({ result }: { result: DataGeniResult }) {
  const entityNames = useMemo(() => Object.keys(result.records), [result.records]);
  const [active, setActive] = useState(entityNames[0] ?? "");
  const [page, setPage] = useState(0);

  if (entityNames.length === 0) return null;

  const rows = result.records[active] ?? [];
  const headers = useMemo(
    () => (rows[0] ? Object.keys(rows[0]) : []),
    [rows],
  );
  const PAGE_SIZE = 20;
  const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const safePageIndex = Math.min(page, totalPages - 1);
  const start = safePageIndex * PAGE_SIZE;
  const pageRows = rows.slice(start, start + PAGE_SIZE);

  // Reset to first page when switching entities
  const handleEntitySwitch = (name: string) => {
    setActive(name);
    setPage(0);
  };

  return (
    <div className="bg-card border border-border rounded-xl">
      <div className="px-4 py-3 flex items-center gap-2 border-b border-border overflow-x-auto">
        <h3 className="text-sm font-semibold text-foreground shrink-0">Preview</h3>
        <div className="flex gap-1 ml-2">
          {entityNames.map((name) => (
            <button
              key={name}
              onClick={() => handleEntitySwitch(name)}
              className={cn(
                "px-2.5 py-1 text-xs rounded-md border transition-colors",
                active === name
                  ? "bg-cyan-500/10 border-cyan-500/60 text-foreground"
                  : "bg-muted/30 border-border text-muted-foreground hover:border-border/80",
              )}
            >
              {name} ({(result.records[name] ?? []).length})
            </button>
          ))}
        </div>
        <span className="ml-auto text-xs text-muted-foreground shrink-0">
          {rows.length > PAGE_SIZE
            ? `${start + 1}–${Math.min(start + PAGE_SIZE, rows.length)} of ${rows.length}`
            : `${rows.length} row${rows.length === 1 ? "" : "s"}`}
        </span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="bg-muted/30">
              {headers.map((h) => (
                <th
                  key={h}
                  className="px-3 py-2 text-left font-medium text-muted-foreground border-b border-border whitespace-nowrap"
                >
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {pageRows.map((row, i) => (
              <tr key={start + i} className="hover:bg-muted/20">
                {headers.map((h) => (
                  <td
                    key={h}
                    className="px-3 py-1.5 border-b border-border/60 text-foreground font-mono whitespace-nowrap max-w-[240px] truncate"
                  >
                    {row[h] === null || row[h] === undefined ? (
                      <span className="text-muted-foreground italic">null</span>
                    ) : (
                      String(row[h])
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {/* Pagination controls */}
      {totalPages > 1 && (
        <div className="px-4 py-2.5 border-t border-border flex items-center justify-between">
          <p className="text-xs text-muted-foreground">
            Page {safePageIndex + 1} of {totalPages}
          </p>
          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={safePageIndex === 0}
              onClick={() => setPage(0)}
              className="px-2 py-1 text-xs rounded-md border border-border hover:bg-muted/40 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            >
              First
            </button>
            <button
              type="button"
              disabled={safePageIndex === 0}
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              className="px-2 py-1 text-xs rounded-md border border-border hover:bg-muted/40 disabled:opacity-40 disabled:cursor-not-allowed transition-colors flex items-center gap-0.5"
            >
              <ChevronLeft className="w-3 h-3" /> Prev
            </button>
            <button
              type="button"
              disabled={safePageIndex >= totalPages - 1}
              onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
              className="px-2 py-1 text-xs rounded-md border border-border hover:bg-muted/40 disabled:opacity-40 disabled:cursor-not-allowed transition-colors flex items-center gap-0.5"
            >
              Next <ChevronRight className="w-3 h-3" />
            </button>
            <button
              type="button"
              disabled={safePageIndex >= totalPages - 1}
              onClick={() => setPage(totalPages - 1)}
              className="px-2 py-1 text-xs rounded-md border border-border hover:bg-muted/40 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            >
              Last
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function ExportSection({ result }: { result: DataGeniResult }) {
  const handleDownloadJSON = () => {
    const json = result.exports?.json;
    if (!json) return;
    Object.entries(json).forEach(([entity, contents]) => {
      downloadTextFile(`${entity}.json`, contents, "application/json");
    });
  };

  const handleDownloadCSV = () => {
    const csv = result.exports?.csv;
    if (!csv) return;
    Object.entries(csv).forEach(([entity, contents]) => {
      downloadTextFile(`${entity}.csv`, contents, "text/csv");
    });
  };

  const handleDownloadExcel = () => {
    const excel = result.exports?.excel_b64;
    const wb = excel?.workbook;
    if (!wb) return;
    downloadBase64File(
      "datageni-fixtures.xlsx",
      wb,
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
  };

  const handleDownloadFullBundle = () => {
    const bundle = {
      schema: result.schema,
      stats: result.stats,
      compliance_report: result.compliance_report,
      records: result.records,
      test_case_to_data_map: result.test_case_to_data_map,
    };
    downloadTextFile(
      "datageni-bundle.json",
      JSON.stringify(bundle, null, 2),
      "application/json",
    );
  };

  return (
    <div className="bg-card border border-border rounded-xl p-4 flex flex-wrap items-center gap-2">
      <h3 className="text-sm font-semibold text-foreground mr-auto">Export</h3>
      {result.exports?.json && (
        <Button size="sm" variant="outline" onClick={handleDownloadJSON} className="gap-1.5">
          <Download className="w-3.5 h-3.5" />
          JSON per entity
        </Button>
      )}
      {result.exports?.csv && (
        <Button size="sm" variant="outline" onClick={handleDownloadCSV} className="gap-1.5">
          <Download className="w-3.5 h-3.5" />
          CSV per entity
        </Button>
      )}
      {result.exports?.excel_b64 && (
        <Button size="sm" variant="outline" onClick={handleDownloadExcel} className="gap-1.5">
          <Download className="w-3.5 h-3.5" />
          Excel workbook
        </Button>
      )}
      <Button size="sm" onClick={handleDownloadFullBundle} className="gap-1.5">
        <CheckCircle2 className="w-3.5 h-3.5" />
        Full bundle (.json)
      </Button>
    </div>
  );
}
