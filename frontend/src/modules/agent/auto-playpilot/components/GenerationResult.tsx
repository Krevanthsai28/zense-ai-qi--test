"use client";

import { useState, useEffect, useMemo } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, FileCode2, Download, Loader2, Award, TrendingUp, Shield, ChevronDown, ChevronUp, ArrowRight, FolderOpen, Eye, X, Copy, Check, GitBranch, FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { usePipelineContext } from "@/modules/project/hooks/use-pipeline-context";
import type { GenerationResult as GenerationResultType } from "../types";
import { Highlight, themes, type Language } from "prism-react-renderer";

const BASE_URL =
  process.env.NEXT_PUBLIC_AUTOPLAYPILOT_URL ?? "http://localhost:8002";

// Map file extensions to Prism languages
const EXTENSION_TO_LANGUAGE: Record<string, Language> = {
  '.ts': 'typescript',
  '.tsx': 'tsx',
  '.js': 'javascript',
  '.jsx': 'jsx',
  '.json': 'json',
  '.py': 'python',
  '.java': 'java',
  '.cs': 'csharp',
  '.rb': 'ruby',
  '.go': 'go',
  '.rs': 'rust',
  '.php': 'php',
  '.html': 'markup',
  '.htm': 'markup',
  '.xml': 'markup',
  '.svg': 'markup',
  '.css': 'css',
  '.scss': 'scss',
  '.sass': 'sass',
  '.less': 'less',
  '.md': 'markdown',
  '.mdx': 'markdown',
  '.yaml': 'yaml',
  '.yml': 'yaml',
  '.sh': 'bash',
  '.bash': 'bash',
  '.zsh': 'bash',
  '.sql': 'sql',
  '.graphql': 'graphql',
  '.gql': 'graphql',
  '.diff': 'diff',
  '.dockerfile': 'docker',
};

// Get Prism language from filename
function getLanguageFromFilename(filename: string): Language {
  const lowerFilename = filename.toLowerCase();
  
  // Special filenames
  if (lowerFilename === 'dockerfile' || lowerFilename.includes('dockerfile')) return 'docker';
  if (lowerFilename === 'makefile') return 'makefile';
  if (lowerFilename.endsWith('.feature')) return 'yaml' as Language; // Gherkin renders well with yaml highlighting
  if (lowerFilename.endsWith('.gitignore') || lowerFilename.endsWith('.env') || lowerFilename.endsWith('.env.example')) return 'bash';
  if (lowerFilename.endsWith('tsconfig.json') || lowerFilename.endsWith('package.json')) return 'json';
  if (lowerFilename.endsWith('.prettierrc') || lowerFilename.endsWith('.eslintrc')) return 'json';
  
  // Match by extension
  const ext = '.' + lowerFilename.split('.').pop();
  return EXTENSION_TO_LANGUAGE[ext] || 'typescript'; // Default to typescript for unknown
}

// File extensions that can be viewed (editable source files, not libraries)
const VIEWABLE_EXTENSIONS = [
  '.ts', '.tsx', '.js', '.jsx', '.py', '.java', '.cs', '.rb',
  '.json', '.yaml', '.yml', '.md', '.txt', '.html', '.css', '.scss',
  '.feature',
  '.spec.ts', '.spec.js', '.test.ts', '.test.js', '.config.ts', '.config.js',
  '.env', '.env.example', '.gitignore', '.prettierrc', '.eslintrc',
  'Dockerfile', 'docker-compose.yml', 'package.json', 'tsconfig.json',
];

// Files/patterns that should NOT be viewable (library files, etc.)
const NON_VIEWABLE_PATTERNS = [
  'node_modules', 'dist/', 'build/', '.git/', '__pycache__', '.venv',
  '.lock', 'package-lock.json', 'yarn.lock', 'pnpm-lock.yaml',
];

function isViewableFile(filePath: string): boolean {
  const lowerPath = filePath.toLowerCase();
  
  // Exclude library/build files
  if (NON_VIEWABLE_PATTERNS.some(p => lowerPath.includes(p.toLowerCase()))) {
    return false;
  }
  
  // Check if file has a viewable extension
  return VIEWABLE_EXTENSIONS.some(ext => lowerPath.endsWith(ext.toLowerCase()));
}

interface GenerationResultProps {
  result: GenerationResultType;
  onReset: () => void;
  isViewingResults?: boolean;
  selectedRunId?: string | null;  // Current run being viewed (for historical run support)
  pipelineAgentId?: string;  // e.g. "auto-playpilot:framework-scripts"
}

export function GenerationResult({ result, onReset, isViewingResults = false, selectedRunId, pipelineAgentId = "auto-playpilot" }: GenerationResultProps) {
  const router = useRouter();
  const { projectPath, filesCreated, config, validation } = result;
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [showAllCategories, setShowAllCategories] = useState(false);
  const { context: pipelineContext, saveOutput, validateOutput, completePipeline, backUrl } = usePipelineContext();
  const [savedToProject, setSavedToProject] = useState(false);
  const [filesTab, setFilesTab] = useState<"files" | "traceability">("files");
  
  // File preview state
  const [previewFile, setPreviewFile] = useState<string | null>(null);
  const [previewContent, setPreviewContent] = useState<string>("");
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  // Get the language for syntax highlighting
  const previewLanguage = useMemo(() => {
    if (!previewFile) return 'typescript';
    return getLanguageFromFilename(previewFile);
  }, [previewFile]);

  // Copy content to clipboard
  const handleCopyContent = async () => {
    if (!previewContent) return;
    try {
      await navigator.clipboard.writeText(previewContent);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback for browsers without clipboard API
      const textArea = document.createElement('textarea');
      textArea.value = previewContent;
      document.body.appendChild(textArea);
      textArea.select();
      document.execCommand('copy');
      document.body.removeChild(textArea);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  // Auto-save to pipeline when result is available (only for new generations, not viewing)
  useEffect(() => {
    if (pipelineContext && result && !savedToProject && !isViewingResults) {
      // Save the result to the pipeline (not validated yet)
      saveOutput(pipelineAgentId, result, false);
      setSavedToProject(true);
    }
  }, [pipelineContext, result, savedToProject, saveOutput, isViewingResults, pipelineAgentId]);

  // Fetch file content for preview
  const handleViewFile = async (filePath: string) => {
    const configId = config.configId;
    if (!configId) {
      setPreviewError("Configuration ID not found");
      return;
    }
    
    setPreviewFile(filePath);
    setPreviewLoading(true);
    setPreviewError(null);
    setPreviewContent("");
    
    try {
      const relativePath = filePath.replace(projectPath, "").replace(/^[\\/]/, "");
      const res = await fetch(`${BASE_URL}/api/file-content/${configId}?path=${encodeURIComponent(relativePath)}`);
      
      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}));
        throw new Error(errorData.error || `Failed to fetch file content`);
      }
      
      const data = await res.json();
      setPreviewContent(data.content || "");
    } catch (err) {
      setPreviewError(err instanceof Error ? err.message : "Failed to load file content");
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleDownload = async () => {
    setDownloadError(null);
    setDownloading(true);
    try {
      const configId = config.configId;
      if (!configId) {
        throw new Error("Configuration ID not found. Please regenerate the project.");
      }
      const res = await fetch(`${BASE_URL}/api/download/${configId}`);
      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}));
        throw new Error(errorData.error || `Download failed with status ${res.status}`);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${config.projectName ?? config.framework?.toLowerCase() ?? "project"}-tests.zip`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err: unknown) {
      setDownloadError(
        err instanceof Error ? err.message : "Download failed",
      );
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Success banner */}
      <div className="rounded-xl border border-emerald-200 bg-emerald-50 dark:border-emerald-800/40 dark:bg-emerald-950/30 p-6">
        <div className="flex items-start gap-4">
          <div className="w-12 h-12 rounded-full bg-emerald-100 dark:bg-emerald-900/40 flex items-center justify-center shrink-0">
            <CheckCircle2 className="w-6 h-6 text-emerald-600 dark:text-emerald-400" />
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="text-lg font-semibold text-emerald-900 dark:text-emerald-100">
              Project Generated Successfully
            </h2>
            <p className="text-sm text-emerald-700 dark:text-emerald-300 mt-0.5">
              {filesCreated.length} file{filesCreated.length !== 1 ? "s" : ""} created. Download your project as a ZIP below.
            </p>
          </div>
        </div>
      </div>

      {/* Config summary */}
      <div className="rounded-xl border border-border bg-card p-5 space-y-4">
        <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">
          Project Summary
        </h3>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <Tile label="Framework" value={config.framework ?? ""} />
          <Tile label="Language" value={config.language ?? ""} />
          <Tile label="Test Types" value={(config.testTypes ?? []).join(", ")} />
          <Tile label="Mode" value={config.mode ?? ""} />
        </div>
      </div>

      {/* Validation Score */}
      {validation && (
        <div className="rounded-xl border border-border bg-card p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Shield className="w-5 h-5 text-primary" />
              <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">
                Quality Validation
              </h3>
            </div>
            <span className="text-xs text-muted-foreground">
              Validated by {validation.validatedBy}
            </span>
          </div>

          {/* Score Display */}
          <div className="flex items-center gap-6">
            <div className="flex items-center gap-3">
              <div className={`w-16 h-16 rounded-full flex items-center justify-center text-2xl font-bold ${
                validation.grade === 'A' ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-400' :
                validation.grade === 'B' ? 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-400' :
                validation.grade === 'C' ? 'bg-yellow-100 text-yellow-700 dark:bg-yellow-900/40 dark:text-yellow-400' :
                'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-400'
              }`}>
                {validation.grade}
              </div>
              <div>
                <p className="text-2xl font-bold">{validation.overallScore}/100</p>
                <p className="text-xs text-muted-foreground">Overall Score</p>
              </div>
            </div>
            <div className="flex-1 hidden md:block">
              <p className="text-sm text-muted-foreground">{validation.summary}</p>
            </div>
          </div>

          {/* Category Scores */}
          <div className="space-y-2">
            <button
              onClick={() => setShowAllCategories(!showAllCategories)}
              className="flex items-center gap-1 text-xs text-primary hover:underline"
            >
              {showAllCategories ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
              {showAllCategories ? "Hide Details" : "Show Category Details"}
            </button>
            
            {showAllCategories && (
              <div className="grid grid-cols-2 md:grid-cols-5 gap-2 mt-3">
                {validation.categories.map((cat, i) => (
                  <div key={i} className="rounded-lg border border-border p-2 text-center">
                    <p className="text-xs text-muted-foreground truncate" title={cat.name}>
                      {cat.name}
                    </p>
                    <p className={`text-sm font-semibold ${
                      cat.score >= 9 ? 'text-emerald-600 dark:text-emerald-400' :
                      cat.score >= 7 ? 'text-blue-600 dark:text-blue-400' :
                      cat.score >= 5 ? 'text-yellow-600 dark:text-yellow-400' :
                      'text-red-600 dark:text-red-400'
                    }`}>
                      {cat.score}/{cat.maxScore}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Strengths & Improvements */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
            <div className="space-y-2">
              <div className="flex items-center gap-1.5">
                <Award className="w-4 h-4 text-emerald-500" />
                <p className="text-xs font-semibold text-muted-foreground uppercase">Strengths</p>
              </div>
              <ul className="space-y-1">
                {validation.strengths.slice(0, 4).map((s, i) => (
                  <li key={i} className="text-xs text-muted-foreground flex items-start gap-1.5">
                    <span className="text-emerald-500 mt-0.5">✓</span>
                    <span>{s}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div className="space-y-2">
              <div className="flex items-center gap-1.5">
                <TrendingUp className="w-4 h-4 text-blue-500" />
                <p className="text-xs font-semibold text-muted-foreground uppercase">Improvements</p>
              </div>
              <ul className="space-y-1">
                {validation.improvements.slice(0, 4).map((s, i) => (
                  <li key={i} className="text-xs text-muted-foreground flex items-start gap-1.5">
                    <span className="text-blue-500 mt-0.5">→</span>
                    <span>{s}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      )}

      {/* Generated Files & Traceability — Tabbed View */}
      {(() => {
        // Build traceability mapping from filesCreated
        const testScriptPatterns = [
          /(?:^|\/)tests\/(.+?)\.spec\.\w+$/,
          /(?:^|\/)tests\/(.+?)\.test\.\w+$/,
          /(?:^|\/)cypress\/e2e\/(.+?)\.cy\.\w+$/,
          /(?:^|\/)features\/(.+?)\.feature$/,
        ];
        const stepDefPattern = /(?:^|\/)features\/step-definitions\/(.+?)\.steps\.\w+$/;
        const slugMap = new Map<string, { scriptFile?: string; featureFile?: string; stepDefFile?: string }>();

        for (const fp of filesCreated) {
          const relative = fp.replace(projectPath, "").replace(/^[\\/]/, "");
          for (const pat of testScriptPatterns) {
            const m = relative.match(pat);
            if (m) {
              const slug = m[1];
              const entry = slugMap.get(slug) || {};
              if (relative.endsWith(".feature")) { entry.featureFile = relative; } else { entry.scriptFile = relative; }
              slugMap.set(slug, entry);
              break;
            }
          }
          const stepM = relative.match(stepDefPattern);
          if (stepM) {
            const slug = stepM[1];
            const entry = slugMap.get(slug) || {};
            entry.stepDefFile = relative;
            slugMap.set(slug, entry);
          }
        }

        function slugToTitle(slug: string): string {
          const tcMatch = slug.match(/^(tc)-?(\d+)$/i);
          if (tcMatch) return `TC-${tcMatch[2].padStart(3, "0")}`;
          return slug.split(/[-_]/).map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
        }

        const filteredMappings = Array.from(slugMap.entries())
          .filter(([slug]) => !slug.includes("sample"))
          .map(([slug, entry]) => ({ slug, ...entry }));

        const hasTraceability = filteredMappings.length > 0;

        return (
          <div className="rounded-xl border border-border bg-card overflow-hidden">
            {/* Tab Headers */}
            <div className="flex border-b border-border bg-muted/30">
              <button
                onClick={() => setFilesTab("files")}
                className={cn(
                  "flex items-center gap-2 px-5 py-3 text-sm font-medium transition-colors relative",
                  filesTab === "files"
                    ? "text-foreground"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                <FolderOpen className="w-4 h-4" />
                Generated Files
                <span className="text-xs text-muted-foreground">({filesCreated.length})</span>
                {filesTab === "files" && <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-primary" />}
              </button>
              {hasTraceability && (
                <button
                  onClick={() => setFilesTab("traceability")}
                  className={cn(
                    "flex items-center gap-2 px-5 py-3 text-sm font-medium transition-colors relative",
                    filesTab === "traceability"
                      ? "text-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  <GitBranch className="w-4 h-4" />
                  Test Case → Script Traceability
                  <span className="text-xs text-muted-foreground">({filteredMappings.length})</span>
                  {filesTab === "traceability" && <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-primary" />}
                </button>
              )}
            </div>

            {/* Tab Content */}
            <div className="p-5">
              {filesTab === "files" && (
                <div className="divide-y divide-border rounded-lg border border-border overflow-hidden max-h-[480px] overflow-y-auto">
                  {filesCreated.map((filePath, i) => {
                    const relative = filePath.replace(projectPath, "").replace(/^[\\/]/, "");
                    const canView = isViewableFile(filePath);
                    return (
                      <div
                        key={i}
                        className="flex items-center gap-2 px-3 py-2 bg-background hover:bg-muted/50 transition-colors group"
                      >
                        <FileCode2 className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                        <code className="text-xs font-mono text-foreground truncate flex-1">
                          {relative || filePath}
                        </code>
                        {canView && (
                          <button
                            onClick={() => handleViewFile(filePath)}
                            className="opacity-0 group-hover:opacity-100 transition-opacity p-1 rounded hover:bg-primary/10 text-muted-foreground hover:text-primary"
                            title="View file content"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {filesTab === "traceability" && hasTraceability && (
                <div className="overflow-x-auto max-h-[480px] overflow-y-auto rounded-lg border border-border">
                  <table className="w-full text-sm">
                    <thead className="sticky top-0 bg-muted/50 backdrop-blur-sm z-10">
                      <tr className="border-b border-border">
                        <th className="text-left py-2 px-3 text-xs font-semibold text-muted-foreground uppercase tracking-wide">Test Case</th>
                        <th className="text-left py-2 px-3 text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                          {config.bddEnabled ? "Feature File" : "Test Script"}
                        </th>
                        {config.bddEnabled && (
                          <th className="text-left py-2 px-3 text-xs font-semibold text-muted-foreground uppercase tracking-wide">Step Definitions</th>
                        )}
                        <th className="text-center py-2 px-3 text-xs font-semibold text-muted-foreground uppercase tracking-wide w-16">View</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {filteredMappings.map((mapping, i) => {
                        const primaryFile = config.bddEnabled
                          ? (mapping.featureFile || mapping.scriptFile)
                          : (mapping.scriptFile || mapping.featureFile);
                        return (
                          <tr key={i} className="hover:bg-muted/30 transition-colors">
                            <td className="py-2.5 px-3">
                              <div className="flex items-center gap-2">
                                <FileText className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                                <span className="font-medium text-foreground">{slugToTitle(mapping.slug)}</span>
                              </div>
                            </td>
                            <td className="py-2.5 px-3">
                              {primaryFile ? (
                                <code className="text-xs font-mono text-muted-foreground">{primaryFile}</code>
                              ) : (
                                <span className="text-xs text-muted-foreground italic">—</span>
                              )}
                            </td>
                            {config.bddEnabled && (
                              <td className="py-2.5 px-3">
                                {mapping.stepDefFile ? (
                                  <code className="text-xs font-mono text-muted-foreground">{mapping.stepDefFile}</code>
                                ) : (
                                  <span className="text-xs text-muted-foreground italic">—</span>
                                )}
                              </td>
                            )}
                            <td className="py-2.5 px-3 text-center">
                              {primaryFile && isViewableFile(primaryFile) && (
                                <button
                                  onClick={() => handleViewFile(primaryFile)}
                                  className="p-1 rounded hover:bg-primary/10 text-muted-foreground hover:text-primary transition-colors inline-flex"
                                  title="View file content"
                                >
                                  <Eye className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {/* File Preview Modal */}
      {previewFile && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
          <div className="bg-card border border-border rounded-xl shadow-2xl w-full max-w-4xl max-h-[80vh] flex flex-col overflow-hidden">
            {/* Modal Header */}
            <div className="flex items-center justify-between px-4 py-3 border-b border-border bg-muted/30">
              <div className="flex items-center gap-2 min-w-0">
                <FileCode2 className="w-4 h-4 text-primary shrink-0" />
                <code className="text-sm font-mono text-foreground truncate">
                  {previewFile.replace(projectPath, "").replace(/^[\\/]/, "")}
                </code>
                <span className="px-2 py-0.5 rounded text-[10px] font-medium bg-primary/10 text-primary uppercase">
                  {previewLanguage}
                </span>
              </div>
              <div className="flex items-center gap-1">
                <button
                  onClick={handleCopyContent}
                  className="p-1.5 rounded-lg hover:bg-muted transition-colors text-muted-foreground hover:text-foreground"
                  title={copied ? "Copied!" : "Copy to clipboard"}
                >
                  {copied ? <Check className="w-4 h-4 text-emerald-500" /> : <Copy className="w-4 h-4" />}
                </button>
                <button
                  onClick={() => setPreviewFile(null)}
                  className="p-1.5 rounded-lg hover:bg-muted transition-colors text-muted-foreground hover:text-foreground"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            
            {/* Modal Body with Syntax Highlighting */}
            <div className="flex-1 overflow-auto bg-[#1e1e1e]">
              {previewLoading ? (
                <div className="flex items-center justify-center py-12">
                  <Loader2 className="w-6 h-6 animate-spin text-primary" />
                  <span className="ml-2 text-sm text-gray-400">Loading file content...</span>
                </div>
              ) : previewError ? (
                <div className="flex items-center justify-center py-12 text-red-400">
                  <span className="text-sm">{previewError}</span>
                </div>
              ) : previewContent ? (
                <Highlight
                  theme={themes.vsDark}
                  code={previewContent}
                  language={previewLanguage}
                >
                  {({ className, style, tokens, getLineProps, getTokenProps }) => (
                    <pre 
                      className={`${className} text-sm font-mono leading-relaxed p-4 overflow-auto`}
                      style={{ ...style, margin: 0, background: 'transparent' }}
                    >
                      {tokens.map((line, i) => {
                        const { key: _, ...lineProps } = getLineProps({ line, key: i });
                        return (
                          <div key={i} {...lineProps} className="table-row">
                            <span className="table-cell pr-4 text-right text-gray-500 select-none text-xs w-[3ch]">
                              {i + 1}
                            </span>
                            <span className="table-cell">
                              {line.map((token, tokenIndex) => {
                                const { key: _, ...tokenProps } = getTokenProps({ token, key: tokenIndex });
                                return <span key={tokenIndex} {...tokenProps} />;
                              })}
                            </span>
                          </div>
                        );
                      })}
                    </pre>
                  )}
                </Highlight>
              ) : (
                <div className="flex items-center justify-center py-12 text-gray-400">
                  <span className="text-sm">(Empty file)</span>
                </div>
              )}
            </div>
            
            {/* Modal Footer */}
            <div className="flex items-center justify-between px-4 py-3 border-t border-border bg-muted/30">
              <span className="text-xs text-muted-foreground">
                {previewContent.split('\n').length} lines
              </span>
              <Button variant="outline" size="sm" onClick={() => setPreviewFile(null)}>
                Close
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Download error */}
      {downloadError && (
        <div className="rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">
          {downloadError}
        </div>
      )}

      {/* Actions */}
      <div className="flex flex-col sm:flex-row gap-3">
        <Button
          className="flex-1"
          onClick={handleDownload}
          disabled={downloading}
        >
          {downloading ? (
            <Loader2 className="w-4 h-4 mr-2 animate-spin" />
          ) : (
            <Download className="w-4 h-4 mr-2" />
          )}
          {downloading ? "Preparing ZIP…" : "Download ZIP"}
        </Button>
        <Button variant="outline" className="flex-1" onClick={onReset}>
          Generate Another Project
        </Button>
      </div>

      {/* Pipeline Complete Action - only show for latest run, not historical */}
      {pipelineContext && (
        <div className="rounded-xl border border-primary/20 bg-primary/5 p-5">
          <div className="flex items-center justify-between gap-4">
            {/* For historical runs (not latest), only show "Back to Pipeline" */}
            {isViewingResults && pipelineContext.isLatestRun === false ? (
              <>
                <div>
                  <h3 className="font-medium text-muted-foreground">Historical Run</h3>
                  <p className="text-sm text-muted-foreground mt-0.5">
                    This is a previous execution. View the generated files from this run.
                  </p>
                </div>
                <Button
                  variant="outline"
                  onClick={() => router.push(backUrl)}
                  className="gap-2 shrink-0"
                >
                  <ArrowRight className="w-4 h-4" />
                  Back to Pipeline
                </Button>
              </>
            ) : (
              <>
                <div>
                  <h3 className="font-medium text-primary">Pipeline Complete!</h3>
                  <p className="text-sm text-muted-foreground mt-0.5">
                    Mark this generation as validated and return to your project to see the full pipeline status.
                  </p>
                </div>
                <Button
                  onClick={() => {
                    // Mark as validated (pass runId for historical runs)
                    validateOutput(pipelineAgentId, selectedRunId ?? undefined);
                    completePipeline();
                    // Navigate back to pipeline/project
                    router.push(backUrl);
                  }}
                  className="gap-2 shrink-0"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  Mark Complete
                  <ArrowRight className="w-4 h-4" />
                </Button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function Tile({ label, value }: { label: string; value: string }) {
  return (
    <div className="space-y-1">
      <p className="text-xs text-muted-foreground uppercase tracking-wide font-medium">
        {label}
      </p>
      <p className="text-sm font-semibold">{value}</p>
    </div>
  );
}
