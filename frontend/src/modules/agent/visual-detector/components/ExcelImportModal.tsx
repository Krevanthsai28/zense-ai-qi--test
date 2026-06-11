"use client";

import { useState } from "react";
import { X, Table2, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";

export interface ColumnMapping {
  label: string | null;
  figmaUrl: string | null;
  targetUrl: string | null;
}

interface ExcelImportModalProps {
  headers: string[];
  previewRows: string[][];
  allRows: string[][];
  onConfirm: (mapping: ColumnMapping, headers: string[], allRows: string[][]) => void;
  onClose: () => void;
}

const NONE = "__none__";

function autoDetect(headers: string[]): ColumnMapping {
  const find = (pattern: RegExp) => headers.find((h) => pattern.test(h)) ?? null;
  const figmaUrl = find(/figma|design/i);
  const targetUrl = find(figmaUrl ? /^(?!.*figma).*(?:target|site|live|url)/i : /target|site|live|url/i);
  return {
    label: find(/label|name|description|title/i),
    figmaUrl,
    targetUrl,
  };
}

export function ExcelImportModal({
  headers,
  previewRows,
  allRows,
  onConfirm,
  onClose,
}: ExcelImportModalProps) {
  const [mapping, setMapping] = useState<ColumnMapping>(() => autoDetect(headers));

  const canImport = !!mapping.figmaUrl && !!mapping.targetUrl;
  const rowCount = allRows.length;
  const mappedCols = [mapping.label, mapping.figmaUrl, mapping.targetUrl].filter(Boolean);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm">
      <div className="bg-card border rounded-2xl shadow-2xl w-full max-w-2xl mx-4 overflow-hidden max-h-[90vh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b shrink-0">
          <div className="flex items-center gap-2">
            <Table2 className="w-5 h-5 text-primary" />
            <h2 className="text-base font-semibold">Map Excel Columns</h2>
          </div>
          <button
            onClick={onClose}
            className="text-muted-foreground hover:text-foreground transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5 overflow-y-auto">
          <p className="text-sm text-muted-foreground">
            Found{" "}
            <span className="font-semibold text-foreground">{rowCount}</span> data{" "}
            {rowCount === 1 ? "row" : "rows"}. Map the columns below — each row becomes one
            parallel run.
          </p>

          {/* Column mapping dropdowns */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="space-y-1.5">
              <Label className="text-xs">
                Label Column{" "}
                <span className="text-muted-foreground font-normal">(optional)</span>
              </Label>
              <Select
                value={mapping.label ?? NONE}
                onValueChange={(v) =>
                  setMapping((m) => ({ ...m, label: v === NONE ? null : v }))
                }
              >
                <SelectTrigger className="h-9 text-xs">
                  <SelectValue placeholder="— Skip —" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE} className="text-xs text-muted-foreground">
                    — Skip —
                  </SelectItem>
                  {headers.map((h) => (
                    <SelectItem key={h} value={h} className="text-xs">
                      {h}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs">
                Figma Design URL <span className="text-destructive">*</span>
              </Label>
              <Select
                value={mapping.figmaUrl ?? NONE}
                onValueChange={(v) =>
                  setMapping((m) => ({ ...m, figmaUrl: v === NONE ? null : v }))
                }
              >
                <SelectTrigger className="h-9 text-xs">
                  <SelectValue placeholder="Select column…" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE} className="text-xs text-muted-foreground">
                    — Select —
                  </SelectItem>
                  {headers.map((h) => (
                    <SelectItem key={h} value={h} className="text-xs">
                      {h}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs">
                Target Site URL <span className="text-destructive">*</span>
              </Label>
              <Select
                value={mapping.targetUrl ?? NONE}
                onValueChange={(v) =>
                  setMapping((m) => ({ ...m, targetUrl: v === NONE ? null : v }))
                }
              >
                <SelectTrigger className="h-9 text-xs">
                  <SelectValue placeholder="Select column…" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE} className="text-xs text-muted-foreground">
                    — Select —
                  </SelectItem>
                  {headers.map((h) => (
                    <SelectItem key={h} value={h} className="text-xs">
                      {h}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* Preview table */}
          {previewRows.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wide">
                Preview — first {previewRows.length} {previewRows.length === 1 ? "row" : "rows"}
              </p>
              <div className="overflow-x-auto rounded-lg border text-xs">
                <table className="w-full">
                  <thead className="bg-muted/50">
                    <tr>
                      {headers.map((h) => (
                        <th
                          key={h}
                          className={cn(
                            "px-3 py-2 text-left font-medium whitespace-nowrap",
                            mappedCols.includes(h)
                              ? "text-primary"
                              : "text-muted-foreground",
                          )}
                        >
                          {h}
                          {mapping.figmaUrl === h && (
                            <span className="ml-1 text-[10px] text-primary/70">(Figma)</span>
                          )}
                          {mapping.targetUrl === h && (
                            <span className="ml-1 text-[10px] text-primary/70">(Target)</span>
                          )}
                          {mapping.label === h && (
                            <span className="ml-1 text-[10px] text-primary/70">(Label)</span>
                          )}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {previewRows.map((row, i) => (
                      <tr key={i} className="border-t">
                        {headers.map((h, j) => (
                          <td
                            key={j}
                            className={cn(
                              "px-3 py-2 max-w-[180px] truncate",
                              mappedCols.includes(h)
                                ? "text-foreground"
                                : "text-muted-foreground",
                            )}
                            title={row[j] ?? ""}
                          >
                            {row[j] ?? ""}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {allRows.length > previewRows.length && (
                <p className="text-[11px] text-muted-foreground">
                  + {allRows.length - previewRows.length} more{" "}
                  {allRows.length - previewRows.length === 1 ? "row" : "rows"}
                </p>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-3 px-6 py-4 border-t bg-muted/20 shrink-0">
          <Button variant="ghost" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button
            size="sm"
            onClick={() => onConfirm(mapping, headers, allRows)}
            disabled={!canImport}
            className="gap-1.5"
          >
            <CheckCircle2 className="w-4 h-4" />
            Import &amp; Start {rowCount} {rowCount === 1 ? "Run" : "Runs"}
          </Button>
        </div>
      </div>
    </div>
  );
}
