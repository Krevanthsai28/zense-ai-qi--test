"use client";

import { useState } from "react";
import {
  Package, X, Trash2, Save, Download, ChevronDown, ChevronRight, FileSpreadsheet,
  CheckCircle2, Workflow, History, Settings2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import type { ProjectTraceability, TraceabilityNode, TestSuiteType, AutomationFramework } from "../types";
import type { UsePackBuilderResult } from "../hooks/usePackBuilder";
import { downloadRtmWorkbook } from "../generators/rtmExcelGenerator";

interface PackSidebarProps {
  pack: UsePackBuilderResult;
  data: ProjectTraceability;
  projectName: string;
  onClose?: () => void;
  onGoToExport?: () => void;
}

const SUITE_TYPES: TestSuiteType[] = ["smoke", "sanity", "regression", "integration", "e2e"];
const FRAMEWORKS: AutomationFramework[] = ["playwright", "selenium-python", "selenium-java", "cypress", "webdriverio", "testcafe"];

export function PackSidebar({ pack, data, projectName, onClose, onGoToExport }: PackSidebarProps) {
  const [expanded, setExpanded] = useState<"selected" | "coverage" | "saved" | "config" | null>("selected");

  const handleExportRtm = async () => {
    if (pack.selectedTcIds.length === 0) {
      toast.error("Select at least one test case first.");
      return;
    }
    try {
      await downloadRtmWorkbook(data, {
        projectName,
        packName: pack.packName,
        selectedTcIds: pack.selectedTcIds,
      });
      toast.success(`RTM exported (${pack.selectedTcIds.length} test cases)`);
    } catch (err) {
      console.error(err);
      toast.error("Failed to generate RTM workbook");
    }
  };

  const handleSavePack = () => {
    if (pack.selectedTcIds.length === 0) {
      toast.error("Select at least one test case before saving.");
      return;
    }
    const p = pack.savePack();
    toast.success(`Saved pack "${p.name}"`);
  };

  return (
    <div className="w-[340px] border-l border-border flex flex-col bg-card/40">
      <div className="flex items-center justify-between px-4 py-3 border-b border-border bg-background/70 backdrop-blur-sm">
        <div className="flex items-center gap-2">
          <Package className="w-4 h-4 text-primary" />
          <span className="font-semibold text-sm">Pack Builder</span>
        </div>
        {onClose && (
          <Button variant="ghost" size="icon" className="h-7 w-7" onClick={onClose}>
            <X className="w-3.5 h-3.5" />
          </Button>
        )}
      </div>

      <div className="px-4 py-3 border-b border-border space-y-2">
        <Input
          value={pack.packName}
          onChange={(e) => pack.setPackName(e.target.value)}
          placeholder="Pack name"
          className="h-8 text-sm font-medium"
        />
        <div className="flex items-center justify-between text-xs">
          <span className="text-muted-foreground">
            {pack.selectedTcIds.length} selected
          </span>
          {pack.selectedTcIds.length > 0 && (
            <button onClick={pack.clear} className="text-muted-foreground hover:text-foreground">
              Clear
            </button>
          )}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto">
        {/* Selected TCs */}
        <Section
          title="Selected Test Cases"
          icon={<CheckCircle2 className="w-3.5 h-3.5" />}
          count={pack.selectedTcs.length}
          expanded={expanded === "selected"}
          onToggle={() => setExpanded(expanded === "selected" ? null : "selected")}
        >
          {pack.selectedTcs.length === 0 ? (
            <EmptyHint text="Tick checkboxes in the Test Cases column to add to the pack." />
          ) : (
            <ul className="space-y-1">
              {pack.selectedTcs.map((tc) => (
                <SelectedTcRow key={tc.id} tc={tc} onRemove={() => pack.toggle(tc.id)} />
              ))}
            </ul>
          )}
        </Section>

        {/* Coverage */}
        <Section
          title="Pack Coverage"
          icon={<Workflow className="w-3.5 h-3.5" />}
          expanded={expanded === "coverage"}
          onToggle={() => setExpanded(expanded === "coverage" ? null : "coverage")}
        >
          <div className="grid grid-cols-3 gap-2 mb-3">
            <Mini label="Stories" value={pack.coverage.storyCount} />
            <Mini label="ACs" value={pack.coverage.acCount} />
            <Mini label="TCs" value={pack.coverage.tcCount} />
          </div>
          <div className="text-xs space-y-1">
            <DistBar label="Automation" pct={pack.coverage.automatedPct} />
            {Object.keys(pack.coverage.byPriority).length > 0 && (
              <BreakdownList title="By Priority" data={pack.coverage.byPriority} />
            )}
            {Object.keys(pack.coverage.byModule).length > 0 && (
              <BreakdownList title="By Module" data={pack.coverage.byModule} />
            )}
          </div>
        </Section>

        {/* Config */}
        <Section
          title="Pack Settings"
          icon={<Settings2 className="w-3.5 h-3.5" />}
          expanded={expanded === "config"}
          onToggle={() => setExpanded(expanded === "config" ? null : "config")}
        >
          <div className="space-y-2 text-xs">
            <label className="block">
              <span className="text-muted-foreground">Suite Type</span>
              <select
                value={pack.suiteType}
                onChange={(e) => pack.setSuiteType(e.target.value as TestSuiteType)}
                className="mt-1 w-full h-8 rounded border border-border bg-background px-2 text-sm"
              >
                {SUITE_TYPES.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </label>
            <label className="block">
              <span className="text-muted-foreground">Framework</span>
              <select
                value={pack.framework}
                onChange={(e) => pack.setFramework(e.target.value as AutomationFramework)}
                className="mt-1 w-full h-8 rounded border border-border bg-background px-2 text-sm"
              >
                {FRAMEWORKS.map((f) => <option key={f} value={f}>{f}</option>)}
              </select>
            </label>
          </div>
        </Section>

        {/* Saved packs */}
        <Section
          title="Saved Packs"
          icon={<History className="w-3.5 h-3.5" />}
          count={pack.savedPacks.length}
          expanded={expanded === "saved"}
          onToggle={() => setExpanded(expanded === "saved" ? null : "saved")}
        >
          {pack.savedPacks.length === 0 ? (
            <EmptyHint text="No saved packs yet." />
          ) : (
            <ul className="space-y-1">
              {pack.savedPacks.map((p) => (
                <li key={p.id} className="flex items-center gap-2 p-2 rounded border border-border hover:bg-muted/30">
                  <button onClick={() => pack.loadPack(p.id)} className="flex-1 text-left">
                    <div className="text-sm font-medium truncate">{p.name}</div>
                    <div className="text-[10px] text-muted-foreground">
                      {p.tcIds.length} TCs · {p.suiteType} · {new Date(p.updatedAt).toLocaleDateString()}
                    </div>
                  </button>
                  <button
                    onClick={() => pack.deletePack(p.id)}
                    className="text-muted-foreground hover:text-red-500"
                    title="Delete pack"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>

      {/* Actions */}
      <div className="border-t border-border p-3 space-y-2 bg-background/50">
        <Button
          onClick={handleExportRtm}
          disabled={pack.selectedTcIds.length === 0}
          className="w-full gap-2"
          size="sm"
        >
          <FileSpreadsheet className="w-4 h-4" />
          Export RTM (.xlsx)
        </Button>
        <div className="flex gap-2">
          <Button onClick={handleSavePack} variant="outline" size="sm" className="flex-1 gap-1.5">
            <Save className="w-3.5 h-3.5" />
            Save
          </Button>
          {onGoToExport && (
            <Button onClick={onGoToExport} variant="outline" size="sm" className="flex-1 gap-1.5">
              <Download className="w-3.5 h-3.5" />
              Export Code
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

// ─── Sub-components ──────────────────────────────────────────────────────────

function Section({
  title, icon, count, expanded, onToggle, children,
}: {
  title: string;
  icon: React.ReactNode;
  count?: number;
  expanded: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="border-b border-border">
      <button
        onClick={onToggle}
        className="w-full flex items-center justify-between px-4 py-2.5 hover:bg-muted/30 transition-colors"
      >
        <div className="flex items-center gap-2">
          {icon}
          <span className="text-xs font-semibold uppercase tracking-wide">{title}</span>
          {count !== undefined && count > 0 && (
            <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-primary/10 text-primary">{count}</span>
          )}
        </div>
        {expanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
      </button>
      {expanded && <div className="px-4 pb-3">{children}</div>}
    </div>
  );
}

function SelectedTcRow({ tc, onRemove }: { tc: TraceabilityNode; onRemove: () => void }) {
  return (
    <li className="flex items-start gap-2 p-2 rounded border border-border bg-background/60 group">
      <div className="min-w-0 flex-1">
        <div className="text-[10px] font-mono text-muted-foreground uppercase">
          {tc.metadata.testCaseId || tc.id}
        </div>
        <div className="text-xs line-clamp-2">{tc.label}</div>
      </div>
      <button
        onClick={onRemove}
        className="text-muted-foreground hover:text-red-500 opacity-0 group-hover:opacity-100 transition-opacity"
        title="Remove from pack"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </li>
  );
}

function Mini({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded border border-border p-2 text-center bg-background/40">
      <div className="text-base font-bold">{value}</div>
      <div className="text-[9px] uppercase tracking-wide text-muted-foreground">{label}</div>
    </div>
  );
}

function DistBar({ label, pct }: { label: string; pct: number }) {
  return (
    <div>
      <div className="flex justify-between mb-1">
        <span className="text-muted-foreground">{label}</span>
        <span className="font-medium">{pct}%</span>
      </div>
      <div className="h-1.5 rounded-full bg-muted overflow-hidden">
        <div className="h-full bg-emerald-500" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

function BreakdownList({ title, data }: { title: string; data: Record<string, number> }) {
  const total = Object.values(data).reduce((a, b) => a + b, 0) || 1;
  return (
    <div className="mt-2">
      <div className="text-[10px] uppercase tracking-wide text-muted-foreground mb-1">{title}</div>
      <ul className="space-y-0.5">
        {Object.entries(data).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, v]) => (
          <li key={k} className="flex justify-between text-xs">
            <span className="truncate mr-2">{k}</span>
            <span className="font-mono text-muted-foreground">{v} ({Math.round((v / total) * 100)}%)</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function EmptyHint({ text }: { text: string }) {
  return <div className="text-xs text-muted-foreground/70 py-2">{text}</div>;
}
