"use client";

import { useCallback, useRef, useState } from "react";
import { FileText, Link2, Type, Upload, X, ClipboardPaste, Settings2, ChevronDown, ChevronUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FilePathInput, FilePathModeToggle } from "@/components/ui/file-path-input";
import { cn } from "@/lib/utils";
import { fetchJiraIssue, getJiraStatus } from "../services/deepspeci.service";
import type { JiraStatus, GenerationConfig } from "../types";
import { DomainSamplePicker } from "@/modules/agent/components/DomainSamplePicker";
import { DEEPSPECI_DOMAIN_SAMPLES } from "../sample-stories";
import { useSector } from "@/modules/sector";

interface InputPanelProps {
  onAnalyze: (text: string) => void;
  config: GenerationConfig;
  onConfigChange: (config: GenerationConfig) => void;
  disabled?: boolean;
}

type Tab = "text" | "file" | "jira";

export function InputPanel({ onAnalyze, config, onConfigChange, disabled }: InputPanelProps) {
  const [activeTab, setActiveTab] = useState<Tab>("text");
  const { sectorConfig } = useSector();
  const [textInput, setTextInput] = useState("");
  const [fileName, setFileName] = useState<string | null>(null);
  const [fileText, setFileText] = useState("");
  const [isDragging, setIsDragging] = useState(false);
  const [jiraKey, setJiraKey] = useState("");
  const [jiraStatus, setJiraStatus] = useState<JiraStatus | null>(null);
  const [jiraFetching, setJiraFetching] = useState(false);
  const [jiraError, setJiraError] = useState<string | null>(null);
  const [jiraText, setJiraText] = useState("");
  const [showConfig, setShowConfig] = useState(false);
  const [showSamplePicker, setShowSamplePicker] = useState(false);
  const [filePathMode, setFilePathMode] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // ── Text from the active tab ───────────────────────────────────────────────
  const activeText =
    activeTab === "text" ? textInput :
    activeTab === "file" ? fileText :
    jiraText;

  // ── File handling ──────────────────────────────────────────────────────────
  const readFile = (file: File) => {
    setFileName(file.name);
    const reader = new FileReader();
    reader.onload = (e) => setFileText((e.target?.result as string) ?? "");
    reader.readAsText(file);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) readFile(file);
  };

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files[0];
    if (file) readFile(file);
  }, []);

  const clearFile = () => {
    setFileName(null);
    setFileText("");
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  // ── Jira handling ──────────────────────────────────────────────────────────
  const checkJira = async () => {
    const s = await getJiraStatus();
    setJiraStatus(s);
  };

  const handleJiraFetch = async () => {
    if (!jiraKey.trim()) return;
    setJiraFetching(true);
    setJiraError(null);
    try {
      const issue = await fetchJiraIssue(jiraKey.trim());
      const combined = `${issue.summary}\n\n${issue.description}`;
      setJiraText(combined);
    } catch (err) {
      setJiraError(err instanceof Error ? err.message : "Failed to fetch issue");
    } finally {
      setJiraFetching(false);
    }
  };

  // ── Dev Tool Provider (currently Jira, extensible for ADO, GitHub, etc.) ────
  const devToolProvider = "Jira"; // Future: Make this configurable
  const devToolEnabled = false; // Coming soon

  // ── Tabs config ────────────────────────────────────────────────────────────
  const tabs: Array<{ id: Tab; label: string; icon: React.ReactNode; disabled?: boolean; badge?: string }> = [
    { id: "text", label: "Paste Text", icon: <Type className="w-4 h-4" /> },
    { id: "file", label: "Upload File", icon: <Upload className="w-4 h-4" /> },
    { id: "jira", label: devToolProvider, icon: <Link2 className="w-4 h-4" />, disabled: !devToolEnabled, badge: "Soon" },
  ];

  return (
    <div className="space-y-4">
      {/* Tab bar */}
      <div className="flex items-center justify-between">
        <div className="flex gap-1 p-1 bg-muted rounded-lg w-fit">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              onClick={() => !tab.disabled && setActiveTab(tab.id)}
              disabled={tab.disabled}
              className={cn(
                "flex items-center gap-2 px-4 py-2 rounded-md text-sm font-medium transition-all",
                tab.disabled
                  ? "text-muted-foreground/50 cursor-not-allowed"
                  : activeTab === tab.id
                  ? "bg-card text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground hover:bg-muted/50",
              )}
            >
              {tab.icon}
              {tab.label}
              {tab.badge && (
                <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-primary/10 text-primary font-medium">
                  {tab.badge}
                </span>
              )}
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
          Load Sample Story
        </Button>
      </div>

      <DomainSamplePicker
        open={showSamplePicker}
        onOpenChange={setShowSamplePicker}
        samples={DEEPSPECI_DOMAIN_SAMPLES}
        domainFilter={sectorConfig?.domains}
        onSelect={(story) => {
          setTextInput(story);
          setActiveTab("text");
        }}
        title="Pick a product domain"
        description="Choose a domain to load a raw, immature user story for DeepSpeci to refine."
      />

      {/* Tab: Text */}
      {activeTab === "text" && (
        <textarea
          className="w-full min-h-[260px] rounded-xl border border-border bg-card p-4 text-sm resize-y focus:outline-none focus:ring-2 focus:ring-primary/50 placeholder:text-muted-foreground"
          placeholder="Paste your BRD, Technical Specification, or User Stories here…"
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
                placeholder="/path/to/requirements.pdf"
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
                  <button type="button" onClick={clearFile} className="text-muted-foreground hover:text-destructive transition-colors">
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
                accept=".pdf,.docx,.txt,.md,.png,.jpg,.jpeg"
                className="hidden"
                onChange={handleFileChange}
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
                    onClick={(e) => { e.stopPropagation(); clearFile(); }}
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
                    <p className="text-sm font-medium">Drop a file here or click to browse</p>
                    <p className="text-xs text-muted-foreground mt-1">
                      PDF, DOCX, TXT, MD, PNG, JPG — text will be extracted automatically
                    </p>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Tab: Dev Tool (Jira/ADO/GitHub) */}
      {activeTab === "jira" && (
        <div className="space-y-4">
          {/* Dev tool provider badge */}
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <span className="px-2 py-0.5 rounded-full bg-primary/10 text-primary font-medium">
              {devToolProvider}
            </span>
            <span>· Import user stories from your development management tool</span>
          </div>

          {/* Connection status indicator */}
          <div className="flex items-center justify-between p-3 rounded-lg bg-muted">
            <div className="flex items-center gap-2 text-sm">
              <div
                className={cn(
                  "w-2 h-2 rounded-full",
                  jiraStatus?.connected ? "bg-green-500" :
                  jiraStatus?.configured ? "bg-yellow-500" : "bg-muted-foreground",
                )}
              />
              <span className="text-muted-foreground">
                {jiraStatus?.connected
                  ? `Connected · ${jiraStatus.server}`
                  : jiraStatus?.configured
                  ? `${devToolProvider} configured but disconnected`
                  : `${devToolProvider} not configured`}
              </span>
            </div>
            <Button variant="ghost" size="sm" onClick={checkJira}>
              Check
            </Button>
          </div>

          {/* Issue key + fetch */}
          <div className="flex gap-2">
            <input
              type="text"
              className="flex-1 rounded-lg border border-border bg-card px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/50"
              placeholder={devToolProvider === "Jira" ? "e.g. PROJ-123" : "Enter issue ID"}
              value={jiraKey}
              onChange={(e) => setJiraKey(e.target.value.toUpperCase())}
              onKeyDown={(e) => e.key === "Enter" && handleJiraFetch()}
            />
            <Button
              variant="outline"
              onClick={handleJiraFetch}
              disabled={!jiraKey.trim() || jiraFetching}
            >
              {jiraFetching ? "Fetching…" : "Fetch"}
            </Button>
          </div>

          {jiraError && (
            <p className="text-xs text-destructive">{jiraError}</p>
          )}

          {jiraText && (
            <textarea
              className="w-full min-h-[160px] rounded-xl border border-border bg-card p-4 text-sm resize-y focus:outline-none focus:ring-2 focus:ring-primary/50"
              value={jiraText}
              onChange={(e) => setJiraText(e.target.value)}
            />
          )}
        </div>
      )}

      {/* Quality Settings toggle */}
      <button
        type="button"
        onClick={() => setShowConfig(!showConfig)}
        className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground transition-colors"
      >
        <Settings2 className="w-4 h-4" />
        Quality Settings
        {showConfig ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
      </button>

      {showConfig && (
        <div className="rounded-xl border border-border bg-card p-4 space-y-4">
          {/* Gate Compliance Threshold */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
                Gate Compliance Threshold: {config.gate_compliance_threshold ?? 80}%
              </label>
              <span className="text-[10px] text-muted-foreground">
                Max {config.max_refinement_attempts ?? 2} refinement attempts
              </span>
            </div>
            <p className="text-[10px] text-muted-foreground">
              Refinement will iterate until this quality gate score is achieved (or max attempts reached)
            </p>
            <input
              type="range"
              min={50}
              max={100}
              step={5}
              value={config.gate_compliance_threshold ?? 80}
              onChange={(e) => {
                const newValue = Number(e.target.value);
                console.log("[InputPanel] Gate threshold changed:", newValue);
                onConfigChange({ ...config, gate_compliance_threshold: newValue });
              }}
              disabled={disabled}
              className="w-full"
            />
            <div className="flex justify-between text-[10px] text-muted-foreground">
              <span>50% (Lenient)</span>
              <span className="text-primary font-medium">80% (Recommended)</span>
              <span>100% (Strict)</span>
            </div>
          </div>
        </div>
      )}

      {/* Analyze button */}
      <Button
        className="w-full"
        size="lg"
        disabled={!activeText.trim() || disabled}
        onClick={() => onAnalyze(activeText)}
      >
        Analyze Requirements
      </Button>
    </div>
  );
}
