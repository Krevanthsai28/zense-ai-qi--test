"use client";

import { useCallback, useRef, useState } from "react";
import { FileText, FileSpreadsheet, FileJson, FileCode, Settings2, Type, Upload, X, ChevronDown, ChevronUp, ClipboardPaste, CheckCircle2 } from "lucide-react";
import ExcelJS from "exceljs";
import { Button } from "@/components/ui/button";
import { FilePathInput, FilePathModeToggle } from "@/components/ui/file-path-input";
import { cn } from "@/lib/utils";
import type { GenerateConfig } from "../types";
import { DomainSamplePicker } from "@/modules/agent/components/DomainSamplePicker";
import { CASEGENI_DOMAIN_SAMPLES } from "../sample-stories";
import { useSector } from "@/modules/sector";

interface InputPanelProps {
  config: GenerateConfig;
  onConfigChange: (config: GenerateConfig) => void;
  onGenerate: (text: string) => void;
  disabled?: boolean;
  pipelineAvailable?: boolean;
  onUsePipelineInput?: () => void;
  /** LLM config forwarded so Excel analysis can use the configured provider */
  llmConfig?: { llm_provider?: string; llm_api_key?: string; llm_model?: string; llm_endpoint?: string };
}

type Tab = "text" | "file";

const ALL_LAYERS = ["UI", "API", "Database", "ETL"];
const ALL_TEST_TYPES = ["Functional", "Non-Functional"];
const ALL_NF_SUBTYPES = ["Security", "Performance", "Compatibility"];
const ALL_EXECUTION_TAGS = ["Smoke", "E2E", "Integration", "Regression", "UAT", "Parity", "Migration"];

export function InputPanel({ config, onConfigChange, onGenerate, disabled, pipelineAvailable, onUsePipelineInput, llmConfig }: InputPanelProps) {
  const [activeTab, setActiveTab] = useState<Tab>("text");
  const { sectorConfig } = useSector();
  const [textInput, setTextInput] = useState("");
  const [fileName, setFileName] = useState<string | null>(null);
  const [fileSize, setFileSize] = useState<number | null>(null);
  const [fileText, setFileText] = useState("");
  const [isDragging, setIsDragging] = useState(false);
  const [showConfig, setShowConfig] = useState(false);
  const [showSamplePicker, setShowSamplePicker] = useState(false);
  const [filePathMode, setFilePathMode] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const activeText = activeTab === "text" ? textInput : fileText;

  // ── File handling ─────────────────────────────────────────────────────────
  const readFile = (file: File) => {
    setFileName(file.name);
    setFileSize(file.size);
    // Excel files need proper parsing — readAsText produces binary garbage
    if (/\.xlsx?$/i.test(file.name)) {
      const reader = new FileReader();
      reader.onload = async (e) => {
        try {
          const arrayBuf = e.target?.result as ArrayBuffer;
          const wb = new ExcelJS.Workbook();
          await wb.xlsx.load(arrayBuf);
          const lines: string[] = [];
          // Collect sheet analyses first so we can pick the best sheet(s)
          type SheetAnalysis = {
            sheetName: string;
            rows: Record<string, unknown>[];
            headers: string[];
            useSheet: boolean;
            groupCol: string | null;
            titleCol: string | null;
            acCol: string | null;
            acCols: string[];
            formattedText: string | null;
          };
          const apiBase = process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:3001/api";
          const sheetAnalyses: SheetAnalysis[] = [];
          for (const sheet of wb.worksheets) {
            const sheetName = sheet.name;
            const headers: string[] = [];
            sheet.getRow(1).eachCell({ includeEmpty: true }, (cell, col) => {
              headers[col - 1] = String(cell.value ?? "").trim();
            });
            const rows: Record<string, unknown>[] = [];
            sheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
              if (rowNumber === 1) return;
              const obj: Record<string, unknown> = {};
              for (let i = 0; i < headers.length; i++) {
                const key = headers[i];
                if (!key) continue;
                obj[key] = "";
              }
              row.eachCell({ includeEmpty: true }, (cell, col) => {
                const key = headers[col - 1];
                if (!key) return;
                let val: unknown = cell.value;
                if (val && typeof val === "object" && "text" in (val as object)) {
                  val = (val as { text: string }).text;
                } else if (val && typeof val === "object" && "result" in (val as object)) {
                  val = (val as { result: unknown }).result;
                }
                obj[key] = val ?? "";
              });
              rows.push(obj);
            });
            // Skip sheets with ≤ 2 data rows (summary/config sheets)
            if (rows.length <= 2) continue;
            let useSheet = true;
            let groupCol: string | null = null;
            let titleCol: string | null = null;
            let acCol: string | null = null;
            let acCols: string[] = [];
            const findCol = (name: string | null): string | null => {
              if (!name) return null;
              const exact = headers.find((h) => h === name);
              if (exact) return exact;
              const norm = name.toLowerCase().replace(/[\s_-]+/g, " ").trim();
              return headers.find((h) => h.toLowerCase().replace(/[\s_-]+/g, " ").trim() === norm) ?? null;
            };
            // Send all rows (≤200) so LLM can format the text directly; fall back to column-detection only
            const sendAllRows = rows.length <= 200;
            let formattedText: string | null = null;
            try {
              const resp = await fetch(`${apiBase}/agents/casegeni/excel/analyze`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  headers,
                  sample_rows: rows.slice(0, 5),
                  ...(sendAllRows ? { all_rows: rows, sheet_name: sheetName } : {}),
                  ...(llmConfig ?? {}),
                }),
              });
              if (resp.ok) {
                const mapping = await resp.json();
                useSheet = mapping.use_sheet !== false;
                // If LLM returned fully formatted text, use it directly
                if (mapping.formatted_text) {
                  formattedText = mapping.formatted_text;
                  console.debug("[Excel LLM] formatted_text received", { sheet: sheetName, storyCount: mapping.story_count, acCount: mapping.ac_count });
                } else {
                  groupCol = findCol(mapping.group_col);
                  titleCol = findCol(mapping.title_col);
                  acCol    = findCol(mapping.ac_col);
                  acCols   = Array.isArray(mapping.ac_cols)
                    ? (mapping.ac_cols as string[]).map((c: string) => findCol(c)).filter((c): c is string => c !== null)
                    : (acCol ? [acCol] : []);
                  console.debug("[Excel LLM]", { sheet: sheetName, useSheet, returned: mapping, resolved: { groupCol, titleCol, acCol, acCols }, headers });
                }
              }
            } catch { /* use heuristic */ }
            if (!useSheet) continue;
            // Heuristic fallback
            if (!groupCol) {
              const categoryHeaders = headers.filter((h) =>
                /screen|module|feature|function|page|area|section|requirement|req|story|use case/i.test(h)
              );
              const uniqueCount = (col: string) => new Set(rows.map((r) => String(r[col] ?? "").trim())).size;
              groupCol = categoryHeaders.length
                ? categoryHeaders.reduce((a, b) => uniqueCount(a) <= uniqueCount(b) ? a : b)
                : null;
            }
            if (!acCol) acCol = headers.find((h) => /acceptance|criteria|\bac\b|validation rule|expected result|given|when|then/i.test(h)) ?? null;
            if (!acCols.length) {
              // Check for GWT pattern
              const gwtCols = ["Given", "When", "Then"].map((g) => headers.find((h) => h.toLowerCase() === g.toLowerCase()) ?? null).filter((c): c is string => c !== null);
              acCols = gwtCols.length >= 2 ? gwtCols : (acCol ? [acCol] : []);
            }
            if (!acCol && acCols.length) acCol = acCols[0];
            if (!titleCol) titleCol = headers.find((h) => h !== groupCol && /title|name|description|summary|field|element|label|scenario/i.test(h) && h !== acCol) ?? groupCol;
            sheetAnalyses.push({ sheetName, rows, headers, useSheet, groupCol, titleCol, acCol, acCols, formattedText });
          }
          // Pick only the single best sheet: the one with an AC column and the most rows.
          // This prevents duplicate processing when a workbook has both a requirements sheet
          // and a separate GWT/AC sheet covering the same requirements.
          const acSheets = sheetAnalyses.filter((s) => s.acCol !== null);
          const candidates = acSheets.length > 0 ? acSheets : sheetAnalyses;
          const bestSheet = candidates.reduce((best, s) => s.rows.length > best.rows.length ? s : best, candidates[0]);
          const sheetsToProcess = bestSheet ? [bestSheet] : [];
          for (const { sheetName: _sn, rows, headers, groupCol: _gCol, titleCol: _tCol, acCol: _aCol, acCols, formattedText } of sheetsToProcess) {
            let groupCol = _gCol, titleCol = _tCol, acCol = _aCol;

            // If LLM returned fully formatted text, use it directly
            if (formattedText) {
              lines.push(formattedText);
              continue;
            }

            // Group rows by groupCol so multi-row ACs merge into one story
            const groups = new Map<string, { title: string; acs: string[]; extra: Record<string, string> }>();
            const order: string[] = [];
            rows.forEach((row) => {
              const rawKey = groupCol ? String(row[groupCol] ?? "").trim() : "";
              const key    = rawKey || `__row_${order.length}`;
              const title  = titleCol ? String(row[titleCol] ?? "").trim() : rawKey;
              // Stitch multi-column AC (e.g. Given/When/Then) into one sentence
              const ac = acCols.length > 1
                ? acCols.map((c) => String(row[c] ?? "").trim()).filter(Boolean).join(" | ")
                : (acCol ? String(row[acCol] ?? "").trim() : "");
              if (!groups.has(key)) {
                groups.set(key, { title, acs: [], extra: {} });
                order.push(key);
                headers.filter((h) => h !== groupCol && h !== titleCol && !acCols.includes(h)).forEach((h) => {
                  const v = String(row[h] ?? "").trim();
                  if (v) groups.get(key)!.extra[h] = v;
                });
              }
              if (ac) {
                ac.split(/\n/).map((s) => s.trim()).filter(Boolean).forEach((l) => {
                  groups.get(key)!.acs.push(l);
                });
              }
            });

            order.forEach((key, i) => {
              const g = groups.get(key)!;
              lines.push(`User Story ${i + 1}: ${key !== `__row_${i}` ? `[${key}] ` : ""}${g.title || "Requirement " + (i + 1)}`);
              if (g.acs.length) {
                lines.push("Acceptance Criteria:");
                g.acs.forEach((l, j) => lines.push(`  ${j + 1}. ${l}`));
              } else {
                Object.entries(g.extra).forEach(([h, v]) => lines.push(`  ${h}: ${v}`));
              }
              lines.push("");
            });
          }
          setFileText(lines.join("\n"));
        } catch {
          setFileText("");
        }
      };
      reader.readAsArrayBuffer(file);
    } else {
      const reader = new FileReader();
      reader.onload = (e) => setFileText((e.target?.result as string) ?? "");
      reader.readAsText(file);
    }
  };

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files[0];
    if (file) readFile(file);
  }, []);

  // ── Config helpers ────────────────────────────────────────────────────────
  const toggle = <T extends string>(list: T[], item: T): T[] =>
    list.includes(item) ? list.filter((x) => x !== item) : [...list, item];

  const toggleLayer = (layer: string) =>
    onConfigChange({ ...config, layers: toggle(config.layers, layer) });

  const toggleTestType = (type: string) => {
    const next = toggle(config.test_types, type);
    // If Non-Functional is deselected, clear nf_subtypes too
    const nfSubtypes = next.includes("Non-Functional") ? config.nf_subtypes : [];
    onConfigChange({ ...config, test_types: next, nf_subtypes: nfSubtypes });
  };

  const toggleNfSubtype = (subtype: string) =>
    onConfigChange({ ...config, nf_subtypes: toggle(config.nf_subtypes, subtype) });

  const toggleExecutionTag = (tag: string) =>
    onConfigChange({ ...config, execution_tags: toggle(config.execution_tags, tag) });

  const tabs: Array<{ id: Tab; label: string; icon: React.ReactNode }> = [
    { id: "text", label: "Paste Text", icon: <Type className="w-4 h-4" /> },
    { id: "file", label: "Upload File", icon: <Upload className="w-4 h-4" /> },
  ];

  const showNfSubtypes = config.test_types.includes("Non-Functional");

  return (
    <div className="space-y-4">
      {/* Pipeline Available Banner */}
      {pipelineAvailable && onUsePipelineInput && (
        <div className="flex items-center justify-between p-3 rounded-xl bg-primary/5 border border-primary/20">
          <div className="flex items-center gap-2 text-sm">
            <FileText className="w-4 h-4 text-primary" />
            <span>User stories from DeepSpeci are available</span>
          </div>
          <button
            type="button"
            onClick={onUsePipelineInput}
            className="text-sm font-medium text-primary hover:underline"
          >
            Use Pipeline Input →
          </button>
        </div>
      )}

      {/* Tab bar with Load Sample button */}
      <div className="flex items-center justify-between">
        <div className="flex gap-1 p-1 bg-muted rounded-lg w-fit">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={cn(
                "flex items-center gap-2 px-4 py-2 rounded-md text-sm font-medium transition-all",
                activeTab === tab.id
                  ? "bg-card text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground hover:bg-muted/50",
              )}
            >
              {tab.icon}
              {tab.label}
            </button>
          ))}
        </div>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setShowSamplePicker(true)}
          disabled={disabled}
          className="flex items-center gap-2 text-muted-foreground hover:text-primary hover:bg-primary/10"
        >
          <ClipboardPaste className="w-4 h-4" />
          Load Refined Sample Story
        </Button>
      </div>

      <DomainSamplePicker
        open={showSamplePicker}
        onOpenChange={setShowSamplePicker}
        samples={CASEGENI_DOMAIN_SAMPLES}
        domainFilter={sectorConfig?.domains}
        onSelect={(story) => {
          setTextInput(story);
          setActiveTab("text");
        }}
        title="Pick a product domain"
        description="Choose a domain to load a refined user story with acceptance criteria for CaseGeni to generate tests from."
      />

      {/* Tab: Text */}
      {activeTab === "text" && (
        <textarea
          className="w-full min-h-[260px] rounded-xl border border-border bg-card p-4 text-sm resize-y focus:outline-none focus:ring-2 focus:ring-primary/50 placeholder:text-muted-foreground"
          placeholder="Paste your User Stories, BRD, or Acceptance Criteria here…&#10;&#10;Example:&#10;As a user, I want to log in with email and password&#10;  AC1: Valid credentials grant access&#10;  AC2: Invalid password shows error message"
          value={textInput}
          onChange={(e) => setTextInput(e.target.value)}
          disabled={disabled}
        />
      )}

      {/* Tab: File */}
      {activeTab === "file" && (
        <div className="space-y-3">
          <div className="flex justify-end">
            <FilePathModeToggle enabled={filePathMode} onToggle={setFilePathMode} disabled={disabled} />
          </div>
          {filePathMode ? (
            <div className="rounded-xl border border-border bg-card p-5 space-y-3">
              <FilePathInput
                onFileLoaded={(file) => readFile(file)}
                placeholder="/path/to/user_stories.md"
                buttonLabel="Load"
                disabled={disabled}
              />
              {fileName && (
                <div className="flex items-center justify-between rounded-lg border bg-muted/30 px-3 py-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <FileText className="w-4 h-4 text-primary shrink-0" />
                    <div className="min-w-0">
                      <p className="text-sm truncate">{fileName}</p>
                      <p className="text-xs text-muted-foreground">
                        {fileText.length.toLocaleString()} characters extracted
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setFileName(null);
                      setFileText("");
                      if (fileInputRef.current) fileInputRef.current.value = "";
                    }}
                    className="text-muted-foreground hover:text-destructive transition-colors"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div
              className={cn(
                "relative flex flex-col items-center justify-center min-h-[260px] rounded-xl border-2 border-dashed transition-colors cursor-pointer",
                isDragging
                  ? "border-primary bg-primary/5"
                  : "border-border hover:border-primary/40 bg-card",
              )}
              onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={handleDrop}
              onClick={() => fileInputRef.current?.click()}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".txt,.md,.json,.docx,.xlsx,.xls"
                className="hidden"
                onChange={(e) => { const f = e.target.files?.[0]; if (f) readFile(f); }}
              />
              <div className="flex flex-col items-center gap-3 text-center px-8">
                  <div className="w-14 h-14 rounded-full bg-primary/10 flex items-center justify-center">
                    <Upload className="w-6 h-6 text-primary" />
                  </div>
                  <div>
                    <p className="text-sm font-medium">Drop a file or click to browse</p>
                    <p className="text-xs text-muted-foreground mt-1">TXT, MD, JSON, DOCX, XLSX</p>
                  </div>
                </div>
            </div>
          )}

          {/* File card — shown below drop zone after upload */}
          {!filePathMode && fileName && (
              <div
                className="flex items-center gap-3 mt-3 px-4 py-3 rounded-xl border border-border bg-card"
                onClick={(e) => e.stopPropagation()}
              >
                {/* File-type icon */}
                <div className="flex-shrink-0 w-10 h-10 rounded-lg bg-primary/10 flex items-center justify-center">
                  {/\.xlsx?$/i.test(fileName) ? (
                    <FileSpreadsheet className="w-5 h-5 text-emerald-500" />
                  ) : /\.json$/i.test(fileName) ? (
                    <FileJson className="w-5 h-5 text-yellow-500" />
                  ) : /\.(md|txt)$/i.test(fileName) ? (
                    <FileCode className="w-5 h-5 text-blue-400" />
                  ) : (
                    <FileText className="w-5 h-5 text-primary" />
                  )}
                </div>

                {/* Name + meta */}
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium truncate">{fileName}</p>
                  <p className="text-xs text-muted-foreground">
                    {fileSize != null ? `${(fileSize / 1024).toFixed(1)} KB` : ""}
                    {fileText ? ` · ${fileText.length.toLocaleString()} chars extracted` : " · processing…"}
                  </p>
                </div>

                {/* Ready indicator */}
                {fileText && <CheckCircle2 className="w-4 h-4 text-emerald-500 flex-shrink-0" />}

                {/* Remove */}
                <button
                  type="button"
                  className="flex-shrink-0 p-1 rounded hover:bg-destructive/10 hover:text-destructive text-muted-foreground transition-colors"
                  onClick={() => {
                    setFileName(null);
                    setFileSize(null);
                    setFileText("");
                    if (fileInputRef.current) fileInputRef.current.value = "";
                  }}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}
        </div>
      )}

      {/* Config toggle */}
      <button
        type="button"
        onClick={() => setShowConfig(!showConfig)}
        className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground transition-colors"
      >
        <Settings2 className="w-4 h-4" />
        Generation Settings
        {showConfig ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
      </button>

      {showConfig && (
        <div className="rounded-xl border border-border bg-card p-5 space-y-5">

          {/* Row 1: Max Test Cases | Max Tests per AC | Test Layers — 3 columns */}
          <div className="grid grid-cols-3 gap-4">
            {/* Max Test Cases */}
            <div className="space-y-2">
              <label className="text-xs font-semibold text-foreground/70 uppercase tracking-wide">
                Max Test Cases
              </label>
              <p className="text-[10px] text-muted-foreground leading-relaxed">
                Total across all acceptance criteria
              </p>
              <div className="flex items-center gap-2 mt-1">
                <button
                  type="button"
                  onClick={() => onConfigChange({ ...config, max_test_count: Math.max(10, config.max_test_count - 10) })}
                  className="w-8 h-8 shrink-0 rounded-lg border border-border bg-muted hover:bg-muted/80 flex items-center justify-center text-sm font-bold text-muted-foreground hover:text-foreground transition-all select-none"
                >
                  −
                </button>
                <input
                  type="number"
                  min={10}
                  max={200}
                  step={10}
                  value={config.max_test_count}
                  onChange={(e) => {
                    const v = Math.min(200, Math.max(10, Number(e.target.value) || 10));
                    onConfigChange({ ...config, max_test_count: v });
                  }}
                  className="w-16 text-center text-sm font-semibold rounded-lg border border-border bg-background py-1.5 focus:outline-none focus:ring-2 focus:ring-primary/40 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                />
                <button
                  type="button"
                  onClick={() => onConfigChange({ ...config, max_test_count: Math.min(200, config.max_test_count + 10) })}
                  className="w-8 h-8 shrink-0 rounded-lg border border-border bg-muted hover:bg-muted/80 flex items-center justify-center text-sm font-bold text-muted-foreground hover:text-foreground transition-all select-none"
                >
                  +
                </button>
                <span className="text-[10px] text-muted-foreground whitespace-nowrap">10 – 200</span>
              </div>
            </div>

            {/* Max per AC */}
            <div className="space-y-2">
              <label className="text-xs font-semibold text-foreground/70 uppercase tracking-wide">
                Max Tests per Acceptance Critera
              </label>
              <p className="text-[10px] text-muted-foreground leading-relaxed">
                Per acceptance criterion limit
              </p>
              <div className="flex items-center gap-2 mt-1">
                <button
                  type="button"
                  onClick={() => onConfigChange({ ...config, max_per_ac: Math.max(3, config.max_per_ac - 1) })}
                  className="w-8 h-8 shrink-0 rounded-lg border border-border bg-muted hover:bg-muted/80 flex items-center justify-center text-sm font-bold text-muted-foreground hover:text-foreground transition-all select-none"
                >
                  −
                </button>
                <input
                  type="number"
                  min={3}
                  max={15}
                  step={1}
                  value={config.max_per_ac}
                  onChange={(e) => {
                    const v = Math.min(15, Math.max(3, Number(e.target.value) || 3));
                    onConfigChange({ ...config, max_per_ac: v });
                  }}
                  className="w-16 text-center text-sm font-semibold rounded-lg border border-border bg-background py-1.5 focus:outline-none focus:ring-2 focus:ring-primary/40 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                />
                <button
                  type="button"
                  onClick={() => onConfigChange({ ...config, max_per_ac: Math.min(15, config.max_per_ac + 1) })}
                  className="w-8 h-8 shrink-0 rounded-lg border border-border bg-muted hover:bg-muted/80 flex items-center justify-center text-sm font-bold text-muted-foreground hover:text-foreground transition-all select-none"
                >
                  +
                </button>
                <span className="text-[10px] text-muted-foreground whitespace-nowrap">3 – 15</span>
              </div>
            </div>

            {/* Test Layers */}
            <div className="space-y-2">
              <label className="text-xs font-semibold text-foreground/70 uppercase tracking-wide">
                Test Layers
              </label>
              <div className="flex flex-wrap gap-1.5">
                {ALL_LAYERS.map((layer) => (
                  <button
                    key={layer}
                    type="button"
                    onClick={() => toggleLayer(layer)}
                    className={cn(
                      "px-3 py-1 rounded-full text-xs font-medium border transition-all",
                      config.layers.includes(layer)
                        ? "bg-primary text-primary-foreground border-primary shadow-sm"
                        : "bg-background text-muted-foreground border-border hover:border-primary/50 hover:text-foreground",
                    )}
                  >
                    {layer}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="border-t border-border/60" />

          {/* Row 2: Test Types | NF Sub-types (conditional) | Execution Tags — 3 columns */}
          <div className="grid grid-cols-3 gap-4">
            {/* Test Types */}
            <div className="space-y-2">
              <label className="text-xs font-semibold text-foreground/70 uppercase tracking-wide">
                Test Types
              </label>
              <div className="flex flex-wrap gap-1.5">
                {ALL_TEST_TYPES.map((type) => (
                  <button
                    key={type}
                    type="button"
                    onClick={() => toggleTestType(type)}
                    className={cn(
                      "px-3 py-1 rounded-full text-xs font-medium border transition-all",
                      config.test_types.includes(type)
                        ? "bg-primary text-primary-foreground border-primary shadow-sm"
                        : "bg-background text-muted-foreground border-border hover:border-primary/50 hover:text-foreground",
                    )}
                  >
                    {type}
                  </button>
                ))}
              </div>
            </div>

            {/* Non-Functional Sub-types — only when NF is selected */}
            {showNfSubtypes && (
              <div className="space-y-2">
                <label className="text-xs font-semibold text-foreground/70 uppercase tracking-wide">
                  Non-Functional Types
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {ALL_NF_SUBTYPES.map((subtype) => (
                    <button
                      key={subtype}
                      type="button"
                      onClick={() => toggleNfSubtype(subtype)}
                      className={cn(
                        "px-3 py-1 rounded-full text-xs font-medium border transition-all",
                        config.nf_subtypes.includes(subtype)
                          ? "bg-orange-500 text-white border-orange-500 shadow-sm"
                          : "bg-background text-muted-foreground border-border hover:border-orange-400 hover:text-foreground",
                      )}
                    >
                      {subtype}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Execution Tags */}
            <div className="space-y-2">
              <label className="text-xs font-semibold text-foreground/70 uppercase tracking-wide">
                Execution Tags
              </label>
              <p className="text-[10px] text-muted-foreground">CI gates, regression runs, etc.</p>
              <div className="flex flex-wrap gap-1.5">
                {ALL_EXECUTION_TAGS.map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => toggleExecutionTag(tag)}
                    className={cn(
                      "px-3 py-1 rounded-full text-xs font-medium border transition-all",
                      config.execution_tags.includes(tag)
                        ? "bg-teal-600 text-white border-teal-600 shadow-sm"
                        : "bg-background text-muted-foreground border-border hover:border-teal-400 hover:text-foreground",
                    )}
                  >
                    {tag}
                  </button>
                ))}
              </div>
            </div>
          </div>

        </div>
      )}

      {/* Generate button */}
      <Button
        className="w-full"
        size="lg"
        disabled={!activeText.trim() || disabled}
        onClick={() => onGenerate(activeText)}
      >
        Generate Test Cases
      </Button>
    </div>
  );
}
