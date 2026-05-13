"use client";

import { useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

const PAGE_SIZE = 5;

/**
 * Paginated table preview for one entity in a DataGeni fixture.
 * Shows {PAGE_SIZE} rows per page with prev/next controls.
 */
export function EntityPreviewTable({
  entityName,
  rows,
}: {
  entityName: string;
  rows: Record<string, unknown>[];
}) {
  const [page, setPage] = useState(0);

  if (!rows || rows.length === 0) return null;
  const fields = Object.keys(rows[0]);
  const totalPages = Math.ceil(rows.length / PAGE_SIZE);
  const start = page * PAGE_SIZE;
  const end = Math.min(start + PAGE_SIZE, rows.length);
  const pageRows = rows.slice(start, end);

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-cyan-900 dark:text-cyan-100">
          {entityName}
        </span>
        <div className="flex items-center gap-2">
          <span className="text-[10px] text-cyan-700 dark:text-cyan-300">
            {rows.length.toLocaleString()} rows · showing {start + 1}-{end}
          </span>
          {totalPages > 1 && (
            <div className="inline-flex items-center gap-1">
              <button
                type="button"
                onClick={() => setPage((p) => Math.max(0, p - 1))}
                disabled={page === 0}
                className={cn(
                  "p-0.5 rounded border border-cyan-300 dark:border-cyan-800 bg-white dark:bg-background",
                  page === 0
                    ? "opacity-40 cursor-not-allowed"
                    : "hover:bg-cyan-50 dark:hover:bg-cyan-950/40",
                )}
                aria-label="Previous page"
              >
                <ChevronLeft className="w-3 h-3 text-cyan-700 dark:text-cyan-300" />
              </button>
              <span className="text-[10px] text-cyan-700 dark:text-cyan-300 tabular-nums min-w-[3.5rem] text-center">
                {page + 1} / {totalPages}
              </span>
              <button
                type="button"
                onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
                disabled={page >= totalPages - 1}
                className={cn(
                  "p-0.5 rounded border border-cyan-300 dark:border-cyan-800 bg-white dark:bg-background",
                  page >= totalPages - 1
                    ? "opacity-40 cursor-not-allowed"
                    : "hover:bg-cyan-50 dark:hover:bg-cyan-950/40",
                )}
                aria-label="Next page"
              >
                <ChevronRight className="w-3 h-3 text-cyan-700 dark:text-cyan-300" />
              </button>
            </div>
          )}
        </div>
      </div>
      <div className="overflow-x-auto rounded border border-cyan-200 dark:border-cyan-900 bg-white dark:bg-background">
        <table className="text-[11px] w-full">
          <thead className="bg-cyan-50 dark:bg-cyan-950/40">
            <tr>
              {fields.map((f) => (
                <th
                  key={f}
                  className="text-left px-2 py-1 font-semibold text-cyan-900 dark:text-cyan-200 whitespace-nowrap"
                >
                  {f}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {pageRows.map((row, i) => (
              <tr key={start + i} className="border-t border-cyan-100 dark:border-cyan-900/50">
                {fields.map((f) => (
                  <td
                    key={f}
                    className="px-2 py-1 font-mono text-foreground whitespace-nowrap max-w-[200px] truncate"
                    title={String(row[f] ?? "")}
                  >
                    {row[f] === null || row[f] === undefined ? (
                      <span className="text-muted-foreground italic">null</span>
                    ) : (
                      String(row[f])
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
