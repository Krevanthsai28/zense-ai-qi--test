"use client";

import { useState } from "react";
import { ChevronDown, ChevronRight, FileText, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

interface StrategyTabProps {
  outputs: Record<string, unknown>;
}

function CollapsibleSection({
  title,
  defaultOpen = false,
  children,
}: {
  title: string;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="border-b border-border last:border-0">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="w-full flex items-center gap-2 py-3 px-1 text-sm font-medium text-left hover:text-red-600 transition-colors"
      >
        {open ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
        {title}
      </button>
      {open && <div className="pb-4 px-1 text-sm">{children}</div>}
    </div>
  );
}

function renderValue(value: unknown): React.ReactNode {
  if (value === null || value === undefined) return <span className="text-muted-foreground">—</span>;
  if (typeof value === "string") return <p className="text-muted-foreground whitespace-pre-wrap">{value}</p>;
  if (typeof value === "number" || typeof value === "boolean") return <span>{String(value)}</span>;
  if (Array.isArray(value)) {
    if (value.length === 0) return <span className="text-muted-foreground">None</span>;
    // Array of strings
    if (typeof value[0] === "string") {
      return (
        <ul className="list-disc list-inside space-y-0.5 text-muted-foreground">
          {value.map((item, i) => <li key={i}>{String(item)}</li>)}
        </ul>
      );
    }
    // Array of objects — render as table-like cards
    return (
      <div className="space-y-2">
        {value.map((item, i) => (
          <div key={i} className="rounded-lg border border-border bg-muted/20 p-3 text-xs space-y-1">
            {typeof item === "object" && item !== null
              ? Object.entries(item as Record<string, unknown>).map(([k, v]) => (
                  <div key={k} className="flex gap-2">
                    <span className="font-medium text-muted-foreground min-w-[120px] capitalize">
                      {k.replace(/_/g, " ")}:
                    </span>
                    <span className="text-foreground">{typeof v === "object" ? JSON.stringify(v) : String(v ?? "—")}</span>
                  </div>
                ))
              : <span>{String(item)}</span>}
          </div>
        ))}
      </div>
    );
  }
  if (typeof value === "object") {
    return (
      <div className="space-y-1 text-xs">
        {Object.entries(value as Record<string, unknown>).map(([k, v]) => (
          <div key={k} className="flex gap-2">
            <span className="font-medium text-muted-foreground min-w-[140px] capitalize">
              {k.replace(/_/g, " ")}:
            </span>
            <span className="text-foreground">{typeof v === "object" ? JSON.stringify(v) : String(v ?? "—")}</span>
          </div>
        ))}
      </div>
    );
  }
  return <span>{String(value)}</span>;
}

function DocumentCard({
  title,
  doc,
}: {
  title: string;
  doc: Record<string, unknown>;
}) {
  // Extract key sections from the strategy/plan doc
  const executiveSummary = doc.executive_summary as string | Record<string, unknown> | undefined;
  const sections = Object.entries(doc).filter(
    ([k]) => !["metadata", "document_control", "table_of_contents"].includes(k),
  );

  const handleDownload = (format: string) => {
    const content = format === "json" ? JSON.stringify(doc, null, 2) : JSON.stringify(doc, null, 2);
    const blob = new Blob([content], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${title.replace(/\s+/g, "_").toLowerCase()}.${format}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <CardTitle className="text-sm flex items-center gap-2">
            <FileText className="w-4 h-4 text-red-500" />
            {title}
          </CardTitle>
          <Button variant="outline" size="sm" onClick={() => handleDownload("json")}>
            <Download className="w-3.5 h-3.5 mr-1.5" />
            Export JSON
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-0">
        {/* Executive Summary — always open */}
        {executiveSummary && (
          <CollapsibleSection title="Executive Summary" defaultOpen>
            {renderValue(executiveSummary)}
          </CollapsibleSection>
        )}

        {/* Remaining sections — collapsed */}
        {sections
          .filter(([k]) => k !== "executive_summary")
          .map(([key, value]) => (
            <CollapsibleSection key={key} title={key.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())}>
              {renderValue(value)}
            </CollapsibleSection>
          ))}
      </CardContent>
    </Card>
  );
}

export function StrategyTab({ outputs }: StrategyTabProps) {
  const strategyDoc = outputs.security_test_strategy_document as Record<string, unknown> | undefined;
  const planDoc = outputs.security_test_plan_document as Record<string, unknown> | undefined;

  if (!strategyDoc && !planDoc) {
    return (
      <p className="text-sm text-muted-foreground text-center py-8">
        No strategy documents were generated in this run.
      </p>
    );
  }

  return (
    <div className="space-y-6">
      {strategyDoc && <DocumentCard title="Security Test Strategy" doc={strategyDoc} />}
      {planDoc && <DocumentCard title="Security Test Plan" doc={planDoc} />}
    </div>
  );
}
