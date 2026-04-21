'use client';

import React, { useState, useRef } from 'react';
import { ArrowLeft, Code, Play, Loader2, Download, Upload, FileText, X, ChevronRight, Copy, Check } from 'lucide-react';

interface StandaloneTestAutomationProps {
  onBack: () => void;
}

export const StandaloneTestAutomation: React.FC<StandaloneTestAutomationProps> = ({ onBack }) => {
  const [isProcessing, setIsProcessing] = useState(false);
  const [results, setResults] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [uploadedContent, setUploadedContent] = useState<string>('');
  const [fileName, setFileName] = useState<string>('');
  const [activeFileTab, setActiveFileTab] = useState<number>(0);
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setFileName(file.name);
    setError(null);
    const text = await file.text();
    setUploadedContent(text);
  };

  const handleClearFile = () => {
    setUploadedContent('');
    setFileName('');
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleGenerate = async () => {
    if (!uploadedContent.trim()) {
      setError('Please upload a file or paste test cases first.');
      return;
    }

    setError(null);
    setIsProcessing(true);

    try {
      const response = await fetch('/api/standalone-test-automation', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ testCases: uploadedContent })
      });

      const data = await response.json();

      if (data.error) {
        throw new Error(data.error);
      }

      // The API returns { phase3Results, metadata }
      const p3 = data.phase3Results;
      if (!p3) throw new Error('No results returned');

      // Flatten all generated file arrays into a single list for display
      const allFilesFlat = [
        ...(p3.testFiles || []),
        ...(p3.pageObjects || []),
        ...(p3.fixtures || []),
        ...(p3.testData || []),
        ...(p3.utilities || []),
        ...(p3.types || []),
        ...(p3.documentation || []),
      ];

      // Add config files as individual entries
      if (p3.packageConfiguration?.packageJson) {
        allFilesFlat.push({ filepath: '/package.json', filename: 'package.json', content: p3.packageConfiguration.packageJson });
      }
      if (p3.packageConfiguration?.playwrightConfig) {
        allFilesFlat.push({ filepath: '/playwright.config.ts', filename: 'playwright.config.ts', content: p3.packageConfiguration.playwrightConfig });
      }
      if (p3.packageConfiguration?.tsConfig) {
        allFilesFlat.push({ filepath: '/tsconfig.json', filename: 'tsconfig.json', content: p3.packageConfiguration.tsConfig });
      }

      setResults({
        files: allFilesFlat,
        projectStructure: p3.projectStructure,
        executionSummary: p3.executionSummary,
        coverageAnalysis: p3.coverageAnalysis,
        metadata: data.metadata
      });
    } catch (err) {
      console.error('Standalone TA error:', err);
      setError(err instanceof Error ? err.message : 'Script generation failed');
    } finally {
      setIsProcessing(false);
    }
  };

  const downloadResults = () => {
    if (!results) return;
    const dataStr = JSON.stringify({ results, timestamp: new Date().toISOString() }, null, 2);
    const blob = new Blob([dataStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `standalone-automation-${Date.now()}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleCopy = (content: string, index: number) => {
    navigator.clipboard.writeText(content);
    setCopiedIndex(index);
    setTimeout(() => setCopiedIndex(null), 2000);
  };

  const allFiles = results?.files || [];

  // File tab display name
  const getFileDisplayName = (file: any) => file.filename || file.filepath?.split('/').pop() || 'Unknown';

  return (
    <div className="min-h-screen p-8">
      <div className="max-w-6xl mx-auto">
        {/* Header */}
        <div className="flex items-center justify-between mb-8">
          <button onClick={onBack} className="inline-flex items-center text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 transition-colors">
            <ArrowLeft className="w-5 h-5 mr-2" />
            Back to On‑Demand AI Agents
          </button>
          {results && (
            <button onClick={downloadResults} className="inline-flex items-center px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-md text-sm font-medium text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700">
              <Download className="w-4 h-4 mr-2" /> Download Results
            </button>
          )}
        </div>

        <div className="bg-white dark:bg-slate-800/60 rounded-lg shadow-sm border dark:border-slate-700 p-8">
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100 mb-2">
            Test Automation Agent
          </h1>
          <p className="text-slate-600 dark:text-slate-400 mb-8">
            Upload test cases (TXT, PDF, Excel, or JSON) to generate a complete Playwright automation framework with page objects, fixtures, and test data.
          </p>

          {/* Error */}
          {error && (
            <div className="mb-6 p-4 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg flex items-center gap-2">
              <span className="text-red-700 dark:text-red-400 text-sm">{error}</span>
              <button onClick={() => setError(null)} className="ml-auto text-red-400 hover:text-red-600">&times;</button>
            </div>
          )}

          {/* Upload area */}
          {!results && !isProcessing && (
            <div className="space-y-6">
              <div
                onClick={() => fileInputRef.current?.click()}
                className="border-2 border-dashed border-slate-300 dark:border-slate-600 rounded-xl p-10 text-center cursor-pointer hover:border-amber-400 dark:hover:border-amber-500 transition-colors"
              >
                <Upload className="w-12 h-12 text-slate-400 dark:text-slate-500 mx-auto mb-3" />
                <p className="text-slate-600 dark:text-slate-400 font-medium">Click to upload test cases file</p>
                <p className="text-sm text-slate-400 dark:text-slate-500 mt-1">Supports .txt, .pdf, .xlsx, .xls, .csv, .json</p>
                <input
                  ref={fileInputRef}
                  type="file"
                  className="hidden"
                  accept=".txt,.pdf,.xlsx,.xls,.csv,.json"
                  onChange={handleFileUpload}
                />
              </div>

              {fileName && (
                <div className="flex items-center gap-2 bg-amber-50 dark:bg-amber-900/20 px-4 py-2 rounded-lg">
                  <FileText className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                  <span className="text-sm font-medium text-amber-700 dark:text-amber-300">{fileName}</span>
                  <button onClick={handleClearFile} className="ml-auto text-amber-400 hover:text-amber-600"><X className="w-4 h-4" /></button>
                </div>
              )}

              <div className="relative">
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">Or paste test cases directly:</label>
                <textarea
                  value={uploadedContent}
                  onChange={(e) => setUploadedContent(e.target.value)}
                  rows={10}
                  className="w-full border border-slate-300 dark:border-slate-600 rounded-lg p-4 text-sm bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:ring-2 focus:ring-amber-500 focus:border-transparent"
                  placeholder="Paste your test cases here..."
                />
              </div>

              <div className="text-center">
                <button
                  onClick={handleGenerate}
                  disabled={!uploadedContent.trim()}
                  className="inline-flex items-center px-6 py-3 bg-amber-600 text-white rounded-lg font-medium hover:bg-amber-700 disabled:opacity-50 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-amber-500 focus:ring-offset-2"
                >
                  <Play className="w-5 h-5 mr-2" /> Generate Automation Scripts
                </button>
              </div>
            </div>
          )}

          {/* Processing */}
          {isProcessing && (
            <div className="text-center py-12">
              <Loader2 className="w-16 h-16 text-amber-500 mx-auto mb-4 animate-spin" />
              <h3 className="text-xl font-semibold text-slate-900 dark:text-slate-100 mb-2">Generating Playwright Framework...</h3>
              <p className="text-slate-600 dark:text-slate-400">AI is building test scripts, page objects, fixtures, config, and framework files.</p>
            </div>
          )}

          {/* Results */}
          {results && (
            <div className="space-y-6">
              {/* Framework Summary */}
              <div className="bg-slate-50 dark:bg-slate-900/50 rounded-lg p-6">
                <h3 className="text-lg font-semibold mb-4 dark:text-slate-100">Framework Summary</h3>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-center">
                  <div>
                    <div className="text-2xl font-bold text-slate-900 dark:text-slate-100">{allFiles.length}</div>
                    <div className="text-sm text-slate-600 dark:text-slate-400">Generated Files</div>
                  </div>
                  <div>
                    <div className="text-2xl font-bold text-amber-600">Playwright</div>
                    <div className="text-sm text-slate-600 dark:text-slate-400">Framework</div>
                  </div>
                  <div>
                    <div className="text-2xl font-bold text-green-600">TypeScript</div>
                    <div className="text-sm text-slate-600 dark:text-slate-400">Language</div>
                  </div>
                  <div>
                    <div className="text-2xl font-bold text-purple-600">{results.metadata?.successRate || '—'}</div>
                    <div className="text-sm text-slate-600 dark:text-slate-400">Success Rate</div>
                  </div>
                </div>
                {results.executionSummary && (
                  <div className="grid grid-cols-3 gap-4 text-center mt-4 pt-4 border-t dark:border-slate-700">
                    <div>
                      <div className="text-lg font-bold text-violet-600">{results.executionSummary.totalTestFiles}</div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">Test Files</div>
                    </div>
                    <div>
                      <div className="text-lg font-bold text-blue-600">{results.executionSummary.totalPageObjects}</div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">Page Objects</div>
                    </div>
                    <div>
                      <div className="text-lg font-bold text-teal-600">{results.executionSummary.totalUtilities}</div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">Utilities</div>
                    </div>
                  </div>
                )}
              </div>

              {/* File Tabs & Code */}
              {allFiles.length > 0 && (
                <div className="border border-slate-200 dark:border-slate-700 rounded-lg overflow-hidden">
                  {/* Tabs - scrollable */}
                  <div className="flex overflow-x-auto bg-slate-100 dark:bg-slate-900/50 border-b dark:border-slate-700">
                    {allFiles.map((file: any, idx: number) => (
                      <button
                        key={idx}
                        onClick={() => setActiveFileTab(idx)}
                        className={`flex-shrink-0 px-4 py-3 text-sm font-medium whitespace-nowrap transition-colors ${
                          activeFileTab === idx
                            ? 'bg-white dark:bg-slate-800 text-amber-700 dark:text-amber-400 border-b-2 border-amber-500'
                            : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-800/50'
                        }`}
                      >
                        <FileText className="w-4 h-4 inline mr-2" />
                        {getFileDisplayName(file)}
                      </button>
                    ))}
                  </div>

                  {/* Code Content */}
                  <div className="relative">
                    <button
                      onClick={() => handleCopy(allFiles[activeFileTab]?.content || '', activeFileTab)}
                      className="absolute top-3 right-3 p-2 bg-slate-200 dark:bg-slate-700 rounded hover:bg-slate-300 dark:hover:bg-slate-600 transition-colors z-10"
                      title="Copy code"
                    >
                      {copiedIndex === activeFileTab ? <Check className="w-4 h-4 text-green-500" /> : <Copy className="w-4 h-4 text-slate-600 dark:text-slate-400" />}
                    </button>
                    <pre className="overflow-x-auto p-6 bg-slate-50 dark:bg-slate-900 text-sm text-slate-900 dark:text-slate-100 max-h-[600px]">
                      <code>{allFiles[activeFileTab]?.content || 'No content available'}</code>
                    </pre>
                  </div>
                </div>
              )}

              {/* Done */}
              <div className="text-center pt-6 border-t dark:border-slate-700">
                <button
                  onClick={() => { setResults(null); setUploadedContent(''); setFileName(''); setActiveFileTab(0); }}
                  className="inline-flex items-center px-6 py-3 bg-amber-600 text-white rounded-lg font-medium hover:bg-amber-700"
                >
                  Run Again with New Input
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
