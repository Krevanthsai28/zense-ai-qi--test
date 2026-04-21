'use client';

import React, { useState, useRef } from 'react';
import { ArrowLeft, TestTube, Play, Loader2, Download, Upload, FileText, X } from 'lucide-react';

interface StandaloneTestIntelligenceProps {
  onBack: () => void;
}

export const StandaloneTestIntelligence: React.FC<StandaloneTestIntelligenceProps> = ({ onBack }) => {
  const [isProcessing, setIsProcessing] = useState(false);
  const [results, setResults] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [uploadedContent, setUploadedContent] = useState<string>('');
  const [fileName, setFileName] = useState<string>('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setFileName(file.name);
    setError(null);

    const ext = file.name.split('.').pop()?.toLowerCase();

    if (ext === 'txt' || ext === 'csv') {
      const text = await file.text();
      setUploadedContent(text);
    } else if (ext === 'pdf') {
      // For PDF, read as text (basic extraction)
      const text = await file.text();
      setUploadedContent(text);
    } else if (ext === 'xlsx' || ext === 'xls') {
      // For Excel, read as text from the arraybuffer (basic)
      const text = await file.text();
      setUploadedContent(text);
    } else if (ext === 'json') {
      const text = await file.text();
      setUploadedContent(text);
    } else {
      const text = await file.text();
      setUploadedContent(text);
    }
  };

  const handleClearFile = () => {
    setUploadedContent('');
    setFileName('');
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleGenerate = async () => {
    if (!uploadedContent.trim()) {
      setError('Please upload a file or paste user stories first.');
      return;
    }

    setError(null);
    setIsProcessing(true);

    try {
      const response = await fetch('/api/standalone-test-intelligence', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userStories: uploadedContent })
      });

      const data = await response.json();

      if (!data.success) {
        throw new Error(data.error || 'Test case generation failed');
      }

      setResults(data.results);
    } catch (err) {
      console.error('Standalone TI error:', err);
      setError(err instanceof Error ? err.message : 'Test case generation failed');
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
    link.download = `standalone-testcases-${Date.now()}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const renderTestCase = (testCase: any, index: number) => (
    <div key={index} className="border border-slate-200 dark:border-slate-700 rounded-lg p-6 space-y-4 bg-white dark:bg-slate-800/50">
      <div className="flex items-start justify-between">
        <div>
          <h4 className="text-lg font-medium text-slate-900 dark:text-slate-100">
            {testCase.testCaseTitle || testCase.title}
          </h4>
          <div className="flex items-center gap-4 mt-2 flex-wrap">
            <span className={`px-2 py-1 rounded-full text-xs font-medium ${
              testCase.priority === 'High' ? 'bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-400' :
              testCase.priority === 'Medium' ? 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-400' :
              'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400'
            }`}>
              {testCase.priority} Priority
            </span>
            <span className="text-sm text-slate-600 dark:text-slate-400">{testCase.testType || testCase.type} Test</span>
            {testCase.riskLens && <span className="px-2 py-1 rounded-full text-xs bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-400">{testCase.riskLens}</span>}
          </div>
        </div>
      </div>

      {testCase.acceptanceCriteriaMapped && (
        <div>
          <h5 className="font-medium text-slate-700 dark:text-slate-300 mb-2">Acceptance Criteria:</h5>
          <p className="text-slate-600 dark:text-slate-400 text-sm bg-blue-50 dark:bg-blue-900/20 p-3 rounded">{testCase.acceptanceCriteriaMapped}</p>
        </div>
      )}

      {testCase.preconditions?.length > 0 && (
        <div>
          <h5 className="font-medium text-slate-700 dark:text-slate-300 mb-2">Pre-conditions:</h5>
          <ul className="list-disc list-inside text-slate-600 dark:text-slate-400 space-y-1">
            {testCase.preconditions.map((c: string, i: number) => <li key={i}>{c}</li>)}
          </ul>
        </div>
      )}

      {(testCase.testSteps || testCase.steps) && (
        <div>
          <h5 className="font-medium text-slate-700 dark:text-slate-300 mb-2">Test Steps:</h5>
          <ol className="list-decimal list-inside text-slate-600 dark:text-slate-400 space-y-2">
            {(testCase.testSteps || testCase.steps)?.map((s: string, i: number) => <li key={i} className="pl-2">{s}</li>)}
          </ol>
        </div>
      )}

      <div>
        <h5 className="font-medium text-slate-700 dark:text-slate-300 mb-2">Expected Result:</h5>
        <p className="text-slate-600 dark:text-slate-400 bg-green-50 dark:bg-green-900/20 p-3 rounded">{testCase.expectedResult || testCase.expected}</p>
      </div>

      {testCase.automationJustification && (
        <div>
          <h5 className="font-medium text-slate-700 dark:text-slate-300 mb-2">Automation Assessment:</h5>
          <div className="flex items-center gap-2">
            <span className={`px-2 py-1 rounded text-xs ${
              testCase.automatabilityLens === 'Automatable' ? 'bg-green-100 text-green-800' :
              testCase.automatabilityLens === 'Hard' ? 'bg-yellow-100 text-yellow-800' :
              'bg-red-100 text-red-800'
            }`}>{testCase.automatabilityLens}</span>
            <span className="text-sm text-slate-600 dark:text-slate-400">{testCase.automationJustification}</span>
          </div>
        </div>
      )}
    </div>
  );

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
            Test Intelligence Agent
          </h1>
          <p className="text-slate-600 dark:text-slate-400 mb-8">
            Upload user stories (TXT, PDF, Excel, or JSON) to generate comprehensive test cases using TRACE methodology and 3D coverage analysis.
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
              {/* File upload */}
              <div
                onClick={() => fileInputRef.current?.click()}
                className="border-2 border-dashed border-slate-300 dark:border-slate-600 rounded-xl p-10 text-center cursor-pointer hover:border-violet-400 dark:hover:border-violet-500 transition-colors"
              >
                <Upload className="w-12 h-12 text-slate-400 dark:text-slate-500 mx-auto mb-3" />
                <p className="text-slate-600 dark:text-slate-400 font-medium">Click to upload user stories file</p>
                <p className="text-sm text-slate-400 dark:text-slate-500 mt-1">Supports .txt, .pdf, .xlsx, .xls, .csv, .json</p>
                <input
                  ref={fileInputRef}
                  type="file"
                  className="hidden"
                  accept=".txt,.pdf,.xlsx,.xls,.csv,.json"
                  onChange={handleFileUpload}
                />
              </div>

              {/* File badge */}
              {fileName && (
                <div className="flex items-center gap-2 bg-violet-50 dark:bg-violet-900/20 px-4 py-2 rounded-lg">
                  <FileText className="w-4 h-4 text-violet-600 dark:text-violet-400" />
                  <span className="text-sm font-medium text-violet-700 dark:text-violet-300">{fileName}</span>
                  <button onClick={handleClearFile} className="ml-auto text-violet-400 hover:text-violet-600"><X className="w-4 h-4" /></button>
                </div>
              )}

              {/* Or paste */}
              <div className="relative">
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">Or paste user stories directly:</label>
                <textarea
                  value={uploadedContent}
                  onChange={(e) => setUploadedContent(e.target.value)}
                  rows={10}
                  className="w-full border border-slate-300 dark:border-slate-600 rounded-lg p-4 text-sm bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:ring-2 focus:ring-violet-500 focus:border-transparent"
                  placeholder="Paste your user stories here..."
                />
              </div>

              <div className="text-center">
                <button
                  onClick={handleGenerate}
                  disabled={!uploadedContent.trim()}
                  className="inline-flex items-center px-6 py-3 bg-violet-600 text-white rounded-lg font-medium hover:bg-violet-700 disabled:opacity-50 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-violet-500 focus:ring-offset-2"
                >
                  <Play className="w-5 h-5 mr-2" /> Generate Test Cases
                </button>
              </div>
            </div>
          )}

          {/* Processing */}
          {isProcessing && (
            <div className="text-center py-12">
              <Loader2 className="w-16 h-16 text-violet-500 mx-auto mb-4 animate-spin" />
              <h3 className="text-xl font-semibold text-slate-900 dark:text-slate-100 mb-2">Designing Test Cases...</h3>
              <p className="text-slate-600 dark:text-slate-400">AI is creating comprehensive test scenarios using TRACE methodology and risk analysis.</p>
            </div>
          )}

          {/* Results */}
          {results && (
            <div className="space-y-6">
              {/* Summary */}
              <div className="bg-slate-50 dark:bg-slate-900/50 rounded-lg p-6">
                <h3 className="text-lg font-semibold mb-4 dark:text-slate-100">Test Case Summary</h3>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-center">
                  <div>
                    <div className="text-2xl font-bold text-slate-900 dark:text-slate-100">{results?.testSuiteSummary?.totalTestCases || 0}</div>
                    <div className="text-sm text-slate-600 dark:text-slate-400">Total Test Cases</div>
                  </div>
                  <div>
                    <div className="text-2xl font-bold text-red-600">{results?.testSuiteSummary?.testCaseDistribution?.byPriority?.high || 0}</div>
                    <div className="text-sm text-slate-600 dark:text-slate-400">High Priority</div>
                  </div>
                  <div>
                    <div className="text-2xl font-bold text-yellow-600">{results?.testSuiteSummary?.testCaseDistribution?.byPriority?.medium || 0}</div>
                    <div className="text-sm text-slate-600 dark:text-slate-400">Medium Priority</div>
                  </div>
                  <div>
                    <div className="text-2xl font-bold text-green-600">{results?.testSuiteSummary?.testCaseDistribution?.byPriority?.low || 0}</div>
                    <div className="text-sm text-slate-600 dark:text-slate-400">Low Priority</div>
                  </div>
                </div>
              </div>

              {/* Test Cases */}
              <div className="space-y-6">
                <h3 className="text-lg font-semibold dark:text-slate-100">Test Cases by User Story</h3>
                {results?.testSuites?.map((suite: any, idx: number) => (
                  <div key={idx} className="bg-slate-50 dark:bg-slate-900/50 rounded-lg p-6 space-y-4">
                    <h3 className="text-lg font-semibold text-slate-900 dark:text-slate-100 mb-2">
                      {suite.userStoryId}: {suite.userStoryTitle}
                    </h3>
                    <div className="space-y-4">
                      {suite.testCases?.map((tc: any, i: number) => renderTestCase(tc, i))}
                    </div>
                  </div>
                )) || results?.testCases?.map((tc: any, i: number) => renderTestCase(tc, i))}
              </div>

              {/* RTM */}
              {results?.requirementsTraceabilityMatrix && (
                <div className="bg-purple-50 dark:bg-purple-900/20 rounded-lg p-6">
                  <h3 className="text-lg font-semibold mb-4 text-purple-800 dark:text-purple-300">Requirements Traceability Matrix</h3>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-4 text-center">
                    <div className="bg-white dark:bg-slate-800 rounded p-3">
                      <div className="text-lg font-bold text-green-600">{results.requirementsTraceabilityMatrix.coverageAnalysis?.coveredCriteria || 0}</div>
                      <div className="text-xs text-slate-600 dark:text-slate-400">Covered ACs</div>
                    </div>
                    <div className="bg-white dark:bg-slate-800 rounded p-3">
                      <div className="text-lg font-bold text-yellow-600">{results.requirementsTraceabilityMatrix.coverageAnalysis?.partiallyConvered || 0}</div>
                      <div className="text-xs text-slate-600 dark:text-slate-400">Partial</div>
                    </div>
                    <div className="bg-white dark:bg-slate-800 rounded p-3">
                      <div className="text-lg font-bold text-red-600">{results.requirementsTraceabilityMatrix.coverageAnalysis?.uncoveredCriteria || 0}</div>
                      <div className="text-xs text-slate-600 dark:text-slate-400">Not Covered</div>
                    </div>
                    <div className="bg-white dark:bg-slate-800 rounded p-3">
                      <div className="text-lg font-bold text-purple-600">{results.requirementsTraceabilityMatrix.coverageAnalysis?.coveragePercentage || 0}%</div>
                      <div className="text-xs text-slate-600 dark:text-slate-400">Coverage</div>
                    </div>
                  </div>
                </div>
              )}

              {/* Done */}
              <div className="text-center pt-6 border-t dark:border-slate-700">
                <button
                  onClick={() => { setResults(null); setUploadedContent(''); setFileName(''); }}
                  className="inline-flex items-center px-6 py-3 bg-violet-600 text-white rounded-lg font-medium hover:bg-violet-700"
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
