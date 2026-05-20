"use client";

import { useCallback, useRef, useState } from "react";
import { FileText, Settings2, Type, Upload, X, ChevronDown, ChevronUp, ClipboardPaste } from "lucide-react";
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
}

type Tab = "text" | "file";

const ALL_LAYERS = ["UI", "API", "Database", "ETL"];
const ALL_TEST_TYPES = ["Functional", "Non-Functional"];
const ALL_NF_SUBTYPES = ["Security", "Performance", "Compatibility"];
const ALL_EXECUTION_TAGS = ["Smoke", "E2E", "Integration", "Regression", "UAT", "Parity", "Migration"];

export function InputPanel({ config, onConfigChange, onGenerate, disabled, pipelineAvailable, onUsePipelineInput }: InputPanelProps) {
  const [activeTab, setActiveTab] = useState<Tab>("text");
  const { sectorConfig } = useSector();
  const [textInput, setTextInput] = useState("");
  const [fileName, setFileName] = useState<string | null>(null);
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
    const reader = new FileReader();
    reader.onload = (e) => setFileText((e.target?.result as string) ?? "");
    reader.readAsText(file);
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
                accept=".txt,.md,.json,.docx"
                className="hidden"
                onChange={(e) => { const f = e.target.files?.[0]; if (f) readFile(f); }}
              />
              {fileName ? (
                <div className="flex flex-col items-center gap-3">
                  <FileText className="w-10 h-10 text-primary" />
                  <p className="text-sm font-medium">{fileName}</p>
                  <p className="text-xs text-muted-foreground">
                    {fileText.length.toLocaleString()} characters extracted
                  </p>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={(e) => {
                      e.stopPropagation();
                      setFileName(null);
                      setFileText("");
                      if (fileInputRef.current) fileInputRef.current.value = "";
                    }}
                    className="text-muted-foreground"
                  >
                    <X className="w-3 h-3 mr-1" />
                    Remove
                  </Button>
                </div>
              ) : (
                <div className="flex flex-col items-center gap-3 text-center px-8">
                  <div className="w-14 h-14 rounded-full bg-primary/10 flex items-center justify-center">
                    <Upload className="w-6 h-6 text-primary" />
                  </div>
                  <div>
                    <p className="text-sm font-medium">Drop a file or click to browse</p>
                    <p className="text-xs text-muted-foreground mt-1">TXT, MD, JSON, DOCX</p>
                  </div>
                </div>
              )}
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
