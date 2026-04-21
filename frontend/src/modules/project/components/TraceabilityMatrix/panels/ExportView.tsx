"use client";

import { useState, useMemo } from "react";
import { 
  Download, 
  Copy, 
  Check, 
  FileCode,
  Settings,
  Server,
  Globe,
  Zap,
  FileText,
  Code,
  Terminal,
  GitBranch
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { generateAutomationConfig } from "../generators/automationConfigGenerator";
import { generateCIWorkflow } from "../generators/ciWorkflowGenerator";
import type { 
  TraceabilityNode, 
  AutomationFramework, 
  TestSuiteType, 
  CIProvider,
  GeneratedConfig,
  AutomationConfigOptions 
} from "../types";

interface ExportViewProps {
  selectedTests: TraceabilityNode[];
  suiteType: TestSuiteType;
  onBack?: () => void;
}

const FRAMEWORKS: { 
  value: AutomationFramework; 
  label: string; 
  icon: typeof FileCode;
  description: string;
}[] = [
  { value: "playwright", label: "Playwright", icon: Zap, description: "Modern E2E testing" },
  { value: "selenium-python", label: "Selenium (Python)", icon: Code, description: "pytest + Selenium" },
  { value: "selenium-java", label: "Selenium (Java)", icon: FileCode, description: "TestNG + Selenium" },
  { value: "cypress", label: "Cypress", icon: Terminal, description: "JavaScript E2E" },
];

const CI_PROVIDERS: {
  value: CIProvider;
  label: string;
  icon: typeof GitBranch;
}[] = [
  { value: "github", label: "GitHub Actions", icon: GitBranch },
  { value: "gitlab", label: "GitLab CI", icon: Server },
  { value: "jenkins", label: "Jenkins", icon: Settings },
  { value: "azure", label: "Azure DevOps", icon: Globe },
];

const BROWSERS = [
  { value: "chromium", label: "Chrome" },
  { value: "firefox", label: "Firefox" },
  { value: "webkit", label: "Safari" },
];

export function ExportView({ selectedTests, suiteType, onBack }: ExportViewProps) {
  const [framework, setFramework] = useState<AutomationFramework>("playwright");
  const [suiteName, setSuiteName] = useState(`${suiteType}-tests`);
  const [selectedBrowsers, setSelectedBrowsers] = useState<string[]>(["chromium"]);
  const [parallel, setParallel] = useState(4);
  const [retries, setRetries] = useState(2);
  const [timeoutMs, setTimeoutMs] = useState(30000);
  const [baseUrl, setBaseUrl] = useState("http://localhost:3000");
  const [ciProvider, setCIProvider] = useState<CIProvider | null>(null);
  const [activeTab, setActiveTab] = useState<string | null>(null);
  const [copiedFile, setCopiedFile] = useState<string | null>(null);

  const generatedConfigs = useMemo(() => {
    const options: AutomationConfigOptions = {
      framework,
      suiteType,
      suiteName,
      selectedTestIds: selectedTests.map(t => t.id),
      parallel,
      retries,
      timeout: timeoutMs,
      browsers: selectedBrowsers,
      baseUrl,
      reportFormats: ["html", "json"],
    };

    const result = generateAutomationConfig(options, selectedTests);
    
    if (ciProvider) {
      const ciWorkflow = generateCIWorkflow({ ...options, ciProvider });
      result.ciWorkflow = ciWorkflow;
    }

    return result;
  }, [framework, suiteType, suiteName, selectedTests, parallel, retries, timeoutMs, selectedBrowsers, baseUrl, ciProvider]);

  const allFiles: GeneratedConfig[] = useMemo(() => {
    const files = [...generatedConfigs.configs];
    if (generatedConfigs.testFile) files.push(generatedConfigs.testFile);
    if (generatedConfigs.ciWorkflow) files.push(generatedConfigs.ciWorkflow);
    return files;
  }, [generatedConfigs]);

  const activeFile = activeTab ? allFiles.find(f => f.filename === activeTab) : allFiles[0];

  const copyToClipboard = async (content: string, filename: string) => {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedFile(filename);
      globalThis.setTimeout(() => setCopiedFile(null), 2000);
    } catch (err) {
      console.error("Failed to copy:", err);
    }
  };

  const downloadFile = (content: string, filename: string) => {
    const blob = new Blob([content], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const downloadAll = () => allFiles.forEach(file => downloadFile(file.content, file.filename));

  return (
    <div className="flex h-full">
      {/* Left panel - Configuration */}
      <div className="w-80 border-r border-border flex flex-col overflow-y-auto">
        <div className="p-4 border-b border-border">
          <h3 className="font-semibold">Export Configuration</h3>
          <p className="text-xs text-muted-foreground mt-1">{selectedTests.length} tests selected</p>
        </div>

        <div className="p-4 space-y-6 flex-1">
          {/* Framework */}
          <div>
            <label className="text-xs font-medium text-muted-foreground mb-2 block">Framework</label>
            <div className="space-y-2">
              {FRAMEWORKS.map(fw => (
                <button
                  key={fw.value}
                  onClick={() => setFramework(fw.value)}
                  className={cn(
                    "w-full flex items-center gap-3 p-3 rounded-lg border transition-colors text-left",
                    framework === fw.value ? "border-primary bg-primary/5" : "border-border hover:bg-muted/50"
                  )}
                >
                  <fw.icon className={cn("w-5 h-5", framework === fw.value ? "text-primary" : "text-muted-foreground")} />
                  <div>
                    <p className="text-sm font-medium">{fw.label}</p>
                    <p className="text-xs text-muted-foreground">{fw.description}</p>
                  </div>
                  {framework === fw.value && <Check className="w-4 h-4 text-primary ml-auto" />}
                </button>
              ))}
            </div>
          </div>

          {/* Suite name */}
          <div>
            <label className="text-xs font-medium text-muted-foreground mb-2 block">Suite Name</label>
            <input
              type="text"
              value={suiteName}
              onChange={(e) => setSuiteName(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-border bg-background focus:outline-none focus:ring-2 focus:ring-primary/20"
            />
          </div>

          {/* Browsers */}
          <div>
            <label className="text-xs font-medium text-muted-foreground mb-2 block">Browsers</label>
            <div className="flex flex-wrap gap-2">
              {BROWSERS.map(browser => (
                <button
                  key={browser.value}
                  onClick={() => setSelectedBrowsers(prev =>
                    prev.includes(browser.value) ? prev.filter(b => b !== browser.value) : [...prev, browser.value]
                  )}
                  className={cn(
                    "px-3 py-1.5 rounded-lg text-xs font-medium transition-colors",
                    selectedBrowsers.includes(browser.value) ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"
                  )}
                >
                  {browser.label}
                </button>
              ))}
            </div>
          </div>

          {/* Settings */}
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="text-xs font-medium text-muted-foreground mb-2 block">Workers</label>
              <input type="number" value={parallel} onChange={(e) => setParallel(parseInt(e.target.value) || 1)} min={1} max={16}
                className="w-full px-3 py-2 text-sm rounded-lg border border-border bg-background focus:outline-none focus:ring-2 focus:ring-primary/20" />
            </div>
            <div>
              <label className="text-xs font-medium text-muted-foreground mb-2 block">Retries</label>
              <input type="number" value={retries} onChange={(e) => setRetries(parseInt(e.target.value) || 0)} min={0} max={5}
                className="w-full px-3 py-2 text-sm rounded-lg border border-border bg-background focus:outline-none focus:ring-2 focus:ring-primary/20" />
            </div>
          </div>

          {/* Base URL */}
          <div>
            <label className="text-xs font-medium text-muted-foreground mb-2 block">Base URL</label>
            <input type="text" value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-border bg-background focus:outline-none focus:ring-2 focus:ring-primary/20" />
          </div>

          {/* CI/CD */}
          <div>
            <label className="text-xs font-medium text-muted-foreground mb-2 block">CI/CD (Optional)</label>
            <div className="grid grid-cols-2 gap-2">
              {CI_PROVIDERS.map(ci => (
                <button
                  key={ci.value}
                  onClick={() => setCIProvider(ciProvider === ci.value ? null : ci.value)}
                  className={cn(
                    "flex items-center gap-2 p-2 rounded-lg border text-sm transition-colors",
                    ciProvider === ci.value ? "border-primary bg-primary/5" : "border-border hover:bg-muted/50"
                  )}
                >
                  <ci.icon className="w-4 h-4" />
                  <span className="text-xs">{ci.label}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Right panel - Preview */}
      <div className="flex-1 flex flex-col">
        {/* File tabs */}
        <div className="flex items-center gap-2 p-2 border-b border-border bg-muted/30 overflow-x-auto">
          {allFiles.map(file => (
            <button
              key={file.filename}
              onClick={() => setActiveTab(file.filename)}
              className={cn(
                "flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm whitespace-nowrap transition-colors",
                (activeTab === file.filename || (!activeTab && file === allFiles[0]))
                  ? "bg-card border border-border shadow-sm" : "text-muted-foreground hover:bg-muted/50"
              )}
            >
              <FileText className="w-3.5 h-3.5" />
              {file.filename.split("/").pop()}
            </button>
          ))}
        </div>

        {/* Content */}
        <div className="flex-1 overflow-hidden relative">
          {activeFile && (
            <>
              <div className="absolute top-2 right-2 flex gap-2 z-10">
                <Button variant="outline" size="sm" onClick={() => copyToClipboard(activeFile.content, activeFile.filename)} className="gap-1.5">
                  {copiedFile === activeFile.filename ? <><Check className="w-3.5 h-3.5" />Copied!</> : <><Copy className="w-3.5 h-3.5" />Copy</>}
                </Button>
                <Button variant="outline" size="sm" onClick={() => downloadFile(activeFile.content, activeFile.filename)} className="gap-1.5">
                  <Download className="w-3.5 h-3.5" />Download
                </Button>
              </div>
              <pre className="h-full overflow-auto p-4 text-xs font-mono bg-muted/30">
                <code className="text-foreground/90">{activeFile.content}</code>
              </pre>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-border flex items-center justify-between bg-card">
          <div className="text-sm text-muted-foreground">{allFiles.length} file{allFiles.length !== 1 ? "s" : ""} generated</div>
          <div className="flex gap-3">
            {onBack && <Button variant="outline" onClick={onBack}>Back</Button>}
            <Button onClick={downloadAll} className="gap-2"><Download className="w-4 h-4" />Download All</Button>
          </div>
        </div>
      </div>
    </div>
  );
}
