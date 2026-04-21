"use client";

import { useState } from "react";
import { Download, Code2, Monitor } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type Tab = "visual" | "markdown";

interface ReportViewerProps {
  result: { htmlReport: string; markdownReport: string };
  /** Used as the base filename for downloads, e.g. "defect-intelligence" */
  reportName?: string;
}

export function ReportViewer({ result, reportName = "report" }: ReportViewerProps) {
  const [tab, setTab] = useState<Tab>("visual");

  const downloadFile = (content: string, filename: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const tabs: { id: Tab; label: string; icon: React.ReactNode }[] = [
    { id: "visual", label: "Visual Report", icon: <Monitor className="w-4 h-4" /> },
    { id: "markdown", label: "Markdown", icon: <Code2 className="w-4 h-4" /> },
  ];

  return (
    <div className="space-y-4">
      {/* Tab bar + download actions */}
      <div className="flex items-center justify-between gap-4">
        <div className="flex gap-1 p-1 bg-muted rounded-lg">
          {tabs.map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={cn(
                "flex items-center gap-2 px-4 py-2 rounded-md text-sm font-medium transition-all",
                tab === t.id
                  ? "bg-card text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground hover:bg-muted/50",
              )}
            >
              {t.icon}
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => downloadFile(result.htmlReport, `${reportName}-report.html`, "text/html")}
          >
            <Download className="w-3.5 h-3.5 mr-1.5" />
            HTML
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => downloadFile(result.markdownReport, `${reportName}-report.md`, "text/markdown")}
          >
            <Download className="w-3.5 h-3.5 mr-1.5" />
            Markdown
          </Button>
        </div>
      </div>

      {/* Visual report — rendered HTML */}
      {tab === "visual" && (
        <div className="rounded-xl border border-border overflow-hidden bg-white dark:bg-neutral-900">
          <iframe
            srcDoc={result.htmlReport}
            className="w-full min-h-[680px]"
            sandbox="allow-same-origin"
            title={`${reportName} report`}
          />
        </div>
      )}

      {/* Markdown source */}
      {tab === "markdown" && (
        <div className="rounded-xl border border-border bg-card overflow-auto max-h-[680px]">
          <pre className="p-5 text-xs font-mono whitespace-pre-wrap text-foreground leading-relaxed">
            {result.markdownReport}
          </pre>
        </div>
      )}
    </div>
  );
}
