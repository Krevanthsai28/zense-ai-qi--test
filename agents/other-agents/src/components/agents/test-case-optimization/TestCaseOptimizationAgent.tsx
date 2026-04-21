'use client';

import React, { useState } from 'react';
import { Zap, Upload, FileText, AlertTriangle, CheckCircle, Play, Download, ChevronDown, ChevronRight } from 'lucide-react';

interface UploadedFile {
  name: string;
  content: string;
  type: string;
  size: number;
}

interface OptimizationSummary {
  originalCount: number;
  optimizedCount: number;
  reductionPercentage: number;
  merged: number;
  rewritten: number;
  deprecated: number;
  coverageImpact: string;
}

interface OptimizedTestCase {
  id: string;
  title: string;
  mappedRequirements: string[];
  mappedAcceptanceCriteria: string[];
  originalTestCasesMerged: string[];
  preconditions: string[];
  steps: string[];
  expectedResults: string[];
}

interface OptimizationResults {
  summary: OptimizationSummary;
  optimizedTestCases: OptimizedTestCase[];
  qualityAssessment: string;
  redundancyFindings: string;
  optimizationActions: string;
  recommendations: string[];
  htmlReport: string;
  markdownReport: string;
}

const TestCaseOptimizationAgent = () => {
  const [uploadedFiles, setUploadedFiles] = useState<UploadedFile[]>([]);
  const [isProcessing, setIsProcessing] = useState(false);
  const [results, setResults] = useState<OptimizationResults | null>(null);
  const [expandedTestCases, setExpandedTestCases] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);

  const handleFileUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = event.target.files;
    if (!files) return;

    Array.from(files).forEach(file => {
      if (file.size > 10 * 1024 * 1024) {
        setError(`File ${file.name} is too large. Maximum size is 10MB.`);
        return;
      }

      const reader = new FileReader();
      reader.onload = (e) => {
        const content = e.target?.result as string;
        let fileType = 'text';
        const ext = file.name.toLowerCase();
        if (ext.endsWith('.html') || ext.endsWith('.htm')) fileType = 'html';
        else if (ext.endsWith('.xlsx') || ext.endsWith('.xls') || ext.endsWith('.csv')) fileType = 'excel';
        else if (ext.endsWith('.json')) fileType = 'json';

        const newFile: UploadedFile = {
          name: file.name,
          content,
          type: fileType,
          size: file.size
        };

        setUploadedFiles(prev => {
          const filtered = prev.filter(f => f.name !== file.name);
          return [...filtered, newFile];
        });
        setError(null);
      };
      reader.readAsText(file);
    });
  };

  const removeFile = (fileName: string) => {
    setUploadedFiles(prev => prev.filter(f => f.name !== fileName));
  };

  const runOptimization = async () => {
    if (uploadedFiles.length === 0) return;

    setIsProcessing(true);
    setError(null);

    try {
      const response = await fetch('/api/test-case-optimization', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ files: uploadedFiles })
      });

      if (response.ok) {
        const optimizationResults = await response.json();
        setResults(optimizationResults);
      } else {
        const errorData = await response.json();
        throw new Error(errorData.error || 'Failed to process test case optimization');
      }
    } catch (error) {
      console.error('Error running test case optimization:', error);
      setError(error instanceof Error ? error.message : 'Error running optimization. Please try again.');
    } finally {
      setIsProcessing(false);
    }
  };

  const toggleTestCaseExpansion = (tcId: string) => {
    setExpandedTestCases(prev => {
      const newSet = new Set(prev);
      if (newSet.has(tcId)) {
        newSet.delete(tcId);
      } else {
        newSet.add(tcId);
      }
      return newSet;
    });
  };

  const downloadReports = () => {
    if (!results) return;

    // Download HTML report
    const htmlBlob = new Blob([results.htmlReport], { type: 'text/html' });
    const htmlUrl = URL.createObjectURL(htmlBlob);
    const htmlLink = document.createElement('a');
    htmlLink.href = htmlUrl;
    htmlLink.download = `test-optimization-${Date.now()}.html`;
    htmlLink.click();

    // Download Markdown report
    const mdBlob = new Blob([results.markdownReport], { type: 'text/markdown' });
    const mdUrl = URL.createObjectURL(mdBlob);
    const mdLink = document.createElement('a');
    mdLink.href = mdUrl;
    mdLink.download = `test-optimization-${Date.now()}.md`;
    mdLink.click();
  };

  const formatFileSize = (bytes: number) => {
    if (bytes === 0) return '0 Bytes';
    const k = 1024;
    const sizes = ['Bytes', 'KB', 'MB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
  };

  const canRunOptimization = uploadedFiles.length > 0;

  return (
    <div className="bg-white dark:bg-slate-800/60 rounded-lg shadow-lg p-6 border border-slate-200 dark:border-slate-700/50">
      <div className="flex items-center mb-6">
        <div className="bg-orange-100 dark:bg-orange-950/30 p-3 rounded-full mr-4">
          <Zap className="h-8 w-8 text-orange-600" />
        </div>
        <div>
          <h2 className="text-2xl font-bold text-slate-900 dark:text-slate-100">Test Case Optimization Agent</h2>
          <p className="text-slate-600 dark:text-slate-400">Analyze test suites to remove redundancy, improve traceability, and optimize coverage</p>
        </div>
      </div>

      {/* Error Display */}
      {error && (
        <div className="mb-6 p-4 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800/40 rounded-lg flex items-center gap-2">
          <AlertTriangle className="h-5 w-5 text-red-500" />
          <span className="text-red-700 dark:text-red-300">{error}</span>
          <button
            onClick={() => setError(null)}
            className="ml-auto text-red-500 hover:text-red-700"
          >
            ×
          </button>
        </div>
      )}

      {/* File Upload Section */}
      <div className="mb-6">
        <div className="border-2 border-dashed border-slate-300 dark:border-slate-600 rounded-lg p-6">
          <div className="text-center">
            <FileText className="mx-auto h-12 w-12 text-slate-400" />
            <div className="mt-4">
              <label className="cursor-pointer">
                <span className="mt-2 block text-sm font-medium text-slate-900 dark:text-slate-100">
                  Upload Test Cases & Requirements
                </span>
                <span className="block text-sm text-slate-500 dark:text-slate-400">
                  Excel (.xlsx, .csv), HTML, JSON, or Text files containing test cases and/or requirements (Max 10MB each)
                </span>
                <input
                  type="file"
                  className="hidden"
                  accept=".xlsx,.xls,.csv,.html,.htm,.json,.txt,.md"
                  multiple
                  onChange={handleFileUpload}
                />
              </label>
            </div>
          </div>
        </div>
      </div>

      {/* Uploaded Files Display */}
      {uploadedFiles.length > 0 && (
        <div className="mb-6">
          <h3 className="text-lg font-medium text-slate-900 dark:text-slate-100 mb-3">Uploaded Files</h3>
          <div className="space-y-2">
            {uploadedFiles.map((file, index) => (
              <div key={index} className="flex items-center justify-between bg-slate-50 dark:bg-slate-700/40 p-3 rounded border border-slate-200 dark:border-slate-600">
                <div className="flex items-center">
                  <FileText className={`h-5 w-5 mr-2 ${
                    file.type === 'excel' ? 'text-green-600' :
                    file.type === 'html' ? 'text-blue-600' :
                    file.type === 'json' ? 'text-purple-600' :
                    'text-orange-600'
                  }`} />
                  <div>
                    <span className="text-sm font-medium text-slate-700 dark:text-slate-200">{file.name}</span>
                    <span className="text-xs text-slate-500 dark:text-slate-400 ml-2">({file.type.toUpperCase()} - {formatFileSize(file.size)})</span>
                  </div>
                </div>
                <button
                  onClick={() => removeFile(file.name)}
                  className="text-red-600 hover:text-red-800 text-sm"
                >
                  Remove
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Run Optimization Button */}
      <div className="mb-6">
        <button
          onClick={runOptimization}
          disabled={!canRunOptimization || isProcessing}
          className={`w-full py-3 px-4 rounded-md font-medium flex items-center justify-center ${
            canRunOptimization && !isProcessing
              ? 'bg-orange-600 text-white hover:bg-orange-700'
              : 'bg-slate-300 dark:bg-slate-600 text-slate-500 dark:text-slate-400 cursor-not-allowed'
          }`}
        >
          {isProcessing ? (
            <div className="flex items-center">
              <div className="animate-spin h-5 w-5 border-2 border-white border-t-transparent rounded-full mr-2"></div>
              Optimizing Test Cases...
            </div>
          ) : (
            <>
              <Play className="h-5 w-5 mr-2" />
              Run Test Case Optimization
            </>
          )}
        </button>
        {!canRunOptimization && (
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-2 text-center">
            Upload test case or requirements files to begin optimization
          </p>
        )}
      </div>

      {/* Results Section */}
      {results && (
        <div className="border-t border-slate-200 dark:border-slate-700 pt-6">
          <div className="flex items-center justify-between mb-6">
            <h3 className="text-lg font-medium text-slate-900 dark:text-slate-100">Optimization Results</h3>
            <button
              onClick={downloadReports}
              className="bg-green-600 text-white px-4 py-2 rounded-md hover:bg-green-700 flex items-center"
            >
              <Download className="h-4 w-4 mr-2" />
              Download Reports
            </button>
          </div>

          {/* Summary Dashboard */}
          <div className="bg-slate-50 dark:bg-slate-700/30 p-6 rounded-lg mb-6">
            <h4 className="font-medium mb-4 text-slate-900 dark:text-slate-100">📊 Optimization Summary</h4>
            <div className="grid md:grid-cols-3 lg:grid-cols-6 gap-4">
              <div className="bg-white dark:bg-slate-800/60 p-4 rounded border border-slate-200 dark:border-slate-600 text-center">
                <div className="text-2xl font-bold text-slate-600 dark:text-slate-300">{results.summary.originalCount}</div>
                <div className="text-xs text-slate-500 dark:text-slate-400">Original</div>
              </div>
              <div className="bg-white dark:bg-slate-800/60 p-4 rounded border border-slate-200 dark:border-slate-600 text-center">
                <div className="text-2xl font-bold text-green-600">{results.summary.optimizedCount}</div>
                <div className="text-xs text-slate-500 dark:text-slate-400">Optimized</div>
              </div>
              <div className="bg-white dark:bg-slate-800/60 p-4 rounded border border-slate-200 dark:border-slate-600 text-center">
                <div className="text-2xl font-bold text-orange-600">{results.summary.reductionPercentage}%</div>
                <div className="text-xs text-slate-500 dark:text-slate-400">Reduction</div>
              </div>
              <div className="bg-white dark:bg-slate-800/60 p-4 rounded border border-slate-200 dark:border-slate-600 text-center">
                <div className="text-2xl font-bold text-indigo-600">{results.summary.merged}</div>
                <div className="text-xs text-slate-500 dark:text-slate-400">Merged</div>
              </div>
              <div className="bg-white dark:bg-slate-800/60 p-4 rounded border border-slate-200 dark:border-slate-600 text-center">
                <div className="text-2xl font-bold text-amber-600">{results.summary.rewritten}</div>
                <div className="text-xs text-slate-500 dark:text-slate-400">Rewritten</div>
              </div>
              <div className="bg-white dark:bg-slate-800/60 p-4 rounded border border-slate-200 dark:border-slate-600 text-center">
                <div className="text-2xl font-bold text-red-600">{results.summary.deprecated}</div>
                <div className="text-xs text-slate-500 dark:text-slate-400">Deprecated</div>
              </div>
            </div>
            <div className="mt-4 text-sm text-slate-600 dark:text-slate-400">
              <strong>Coverage Impact:</strong>{' '}
              <span className={`inline-block px-2 py-0.5 rounded text-xs font-semibold ${
                results.summary.coverageImpact.toLowerCase().includes('improved') 
                  ? 'bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400' 
                  : results.summary.coverageImpact.toLowerCase().includes('reduced')
                  ? 'bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-400'
                  : 'bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-400'
              }`}>
                {results.summary.coverageImpact}
              </span>
            </div>
          </div>

          {/* Optimized Test Cases */}
          {results.optimizedTestCases.length > 0 && (
            <div className="mb-6">
              <h4 className="font-medium mb-4 text-slate-900 dark:text-slate-100">✅ Optimized Test Cases</h4>
              <div className="space-y-3">
                {results.optimizedTestCases.map((tc) => (
                  <div key={tc.id} className="border border-slate-200 dark:border-slate-600 rounded-lg">
                    <div
                      className="p-4 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-700/30 flex items-center justify-between"
                      onClick={() => toggleTestCaseExpansion(tc.id)}
                    >
                      <div className="flex items-center">
                        {expandedTestCases.has(tc.id) ? (
                          <ChevronDown className="h-5 w-5 mr-2 text-slate-500" />
                        ) : (
                          <ChevronRight className="h-5 w-5 mr-2 text-slate-500" />
                        )}
                        <div>
                          <div className="font-medium text-slate-900 dark:text-slate-100">{tc.id}: {tc.title}</div>
                          <div className="text-sm text-slate-500 dark:text-slate-400">
                            {tc.mappedRequirements.length > 0 && `Reqs: ${tc.mappedRequirements.join(', ')}`}
                            {tc.originalTestCasesMerged.length > 0 && ` • Merged from: ${tc.originalTestCasesMerged.join(', ')}`}
                          </div>
                        </div>
                      </div>
                      <div className="text-sm text-slate-500">
                        {tc.steps.length} steps
                      </div>
                    </div>

                    {expandedTestCases.has(tc.id) && (
                      <div className="px-4 pb-4 border-t border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-700/20">
                        <div className="mt-3 space-y-3">
                          {tc.preconditions.length > 0 && (
                            <div>
                              <span className="font-medium text-sm text-slate-700 dark:text-slate-300">Preconditions:</span>
                              <ul className="mt-1 space-y-1">
                                {tc.preconditions.map((p, i) => (
                                  <li key={i} className="text-sm text-slate-600 dark:text-slate-400 pl-4">• {p}</li>
                                ))}
                              </ul>
                            </div>
                          )}
                          <div>
                            <span className="font-medium text-sm text-slate-700 dark:text-slate-300">Steps:</span>
                            <ol className="mt-1 space-y-1 list-decimal pl-8">
                              {tc.steps.map((s, i) => (
                                <li key={i} className="text-sm text-slate-600 dark:text-slate-400">{s}</li>
                              ))}
                            </ol>
                          </div>
                          <div>
                            <span className="font-medium text-sm text-slate-700 dark:text-slate-300">Expected Results:</span>
                            <ul className="mt-1 space-y-1">
                              {tc.expectedResults.map((r, i) => (
                                <li key={i} className="text-sm text-slate-600 dark:text-slate-400 pl-4">✓ {r}</li>
                              ))}
                            </ul>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Recommendations */}
          {results.recommendations.length > 0 && (
            <div>
              <h4 className="font-medium mb-3 text-slate-900 dark:text-slate-100">💡 Key Recommendations</h4>
              <div className="bg-green-50 dark:bg-green-950/20 p-4 rounded-lg">
                <ol className="space-y-2">
                  {results.recommendations.map((rec, index) => (
                    <li key={index} className="flex items-start">
                      <span className="bg-green-600 text-white text-xs rounded-full w-5 h-5 flex items-center justify-center mr-3 mt-0.5 flex-shrink-0">
                        {index + 1}
                      </span>
                      <span className="text-sm text-slate-700 dark:text-slate-300">{rec}</span>
                    </li>
                  ))}
                </ol>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default TestCaseOptimizationAgent;
