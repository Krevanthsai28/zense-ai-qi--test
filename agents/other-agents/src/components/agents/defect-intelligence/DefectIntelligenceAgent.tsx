'use client';

import React, { useState } from 'react';
import { Bug, Upload, FileSpreadsheet, AlertTriangle, CheckCircle, Play, Download, ChevronDown, ChevronRight } from 'lucide-react';
import { useControlPlane } from '@/components/common/ControlPlaneContext';

interface UploadedFile {
  name: string;
  content: string;
  type: 'excel' | 'html' | 'pdf' | 'csv';
  size: number;
}

interface FailureCluster {
  id: string;
  label: string;
  count: number;
  rootCause: string;
  category: string;
  testCases: Array<{
    name: string;
    status: string;
    executionTime?: string;
    scenario: string;
    error: string;
  }> | string[];
  suggestedFix: string;
}

interface AnalysisResults {
  summary: {
    totalCases: number;
    passed: number;
    failed: number;
    blocked?: number;
    passRate: number;
  };
  failureClusters: FailureCluster[];
  issueCategories?: any[];
  errorPatterns?: any[];
  moduleHotspots?: any[];
  commonPatterns?: string[];
  keyTakeaways: {
    primaryFailureModes?: string[];
    systemicAnalysis?: string;
    qualityRiskHotspots?: string;
  };
  recommendations: {
    quickWins?: string[];
    sprintFocus?: string[];
    mediumTerm?: string[];
  };
  htmlReport: string;
  markdownReport: string;
}

const DefectIntelligenceAgent = () => {
  const [uploadedFiles, setUploadedFiles] = useState<UploadedFile[]>([]);
  const [isProcessing, setIsProcessing] = useState(false);
  const [results, setResults] = useState<AnalysisResults | null>(null);
  const [expandedClusters, setExpandedClusters] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  
  // Get model selection from Control Plane (Agent 4 = Defect Intelligence in registry)
  const { resolveEffectiveModel } = useControlPlane();
  const effectiveModel = resolveEffectiveModel(4);

  const handleFileUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = event.target.files;
    if (!files) return;

    Array.from(files).forEach(file => {
      if (file.size > 10 * 1024 * 1024) { // 10MB limit
        setError(`File ${file.name} is too large. Maximum size is 10MB.`);
        return;
      }

      const fileName = file.name.toLowerCase();
      
      // Determine file type based on extension
      let fileType: 'excel' | 'html' | 'pdf' | 'csv' = 'excel';
      let isBinary = false;
      
      if (fileName.endsWith('.html') || fileName.endsWith('.htm')) {
        fileType = 'html';
      } else if (fileName.endsWith('.pdf')) {
        fileType = 'pdf';
        isBinary = true;
      } else if (fileName.endsWith('.csv')) {
        fileType = 'csv';
      } else if (fileName.endsWith('.xlsx') || fileName.endsWith('.xls')) {
        fileType = 'excel';
        isBinary = true;
      }
      
      const reader = new FileReader();
      reader.onload = (e) => {
        const content = e.target?.result as string;
        
        const newFile: UploadedFile = {
          name: file.name,
          content,
          type: fileType,
          size: file.size
        };
        
        setUploadedFiles(prev => {
          // Remove existing file with same name
          const filtered = prev.filter(f => f.name !== file.name);
          return [...filtered, newFile];
        });
        setError(null);
      };
      
      // Read binary files as Data URL (base64), text files as text
      if (isBinary) {
        reader.readAsDataURL(file);
      } else {
        reader.readAsText(file);
      }
    });
  };

  const removeFile = (fileName: string) => {
    setUploadedFiles(prev => prev.filter(f => f.name !== fileName));
  };

  const runDefectAnalysis = async () => {
    if (uploadedFiles.length === 0) return;

    setIsProcessing(true);
    setError(null);
    
    try {
      const response = await fetch('/api/defect-intelligence', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          files: uploadedFiles,
          modelName: effectiveModel
        })
      });

      if (response.ok) {
        const analysisResults = await response.json();
        setResults(analysisResults);
      } else {
        const errorData = await response.json();
        throw new Error(errorData.error || 'Failed to process defect analysis');
      }
    } catch (error) {
      console.error('Error running defect analysis:', error);
      setError(error instanceof Error ? error.message : 'Error running analysis. Please try again.');
    } finally {
      setIsProcessing(false);
    }
  };

  const toggleClusterExpansion = (clusterId: string) => {
    setExpandedClusters(prev => {
      const newSet = new Set(prev);
      if (newSet.has(clusterId)) {
        newSet.delete(clusterId);
      } else {
        newSet.add(clusterId);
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
    htmlLink.download = `defect-analysis-${Date.now()}.html`;
    htmlLink.click();

    // Download Markdown report
    const mdBlob = new Blob([results.markdownReport], { type: 'text/markdown' });
    const mdUrl = URL.createObjectURL(mdBlob);
    const mdLink = document.createElement('a');
    mdLink.href = mdUrl;
    mdLink.download = `defect-analysis-${Date.now()}.md`;
    mdLink.click();
  };

  const formatFileSize = (bytes: number) => {
    if (bytes === 0) return '0 Bytes';
    const k = 1024;
    const sizes = ['Bytes', 'KB', 'MB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
  };

  const canRunAnalysis = uploadedFiles.length > 0;

  return (
    <div className="bg-white rounded-lg shadow-lg p-6 border border-slate-200">
      <div className="flex items-center mb-6">
        <div className="bg-red-100 p-3 rounded-full mr-4">
          <Bug className="h-8 w-8 text-red-600" />
        </div>
        <div>
          <h2 className="text-2xl font-bold text-slate-900">Defect Intelligence & RCA Agent</h2>
          <p className="text-slate-600">Analyze test execution results and identify failure patterns for root cause analysis</p>
        </div>
      </div>

      {/* Error Display */}
      {error && (
        <div className="mb-6 p-4 bg-red-50 border border-red-200 rounded-lg flex items-center gap-2">
          <AlertTriangle className="h-5 w-5 text-red-500" />
          <span className="text-red-700">{error}</span>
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
        <div className="border-2 border-dashed border-slate-300 rounded-lg p-6">
          <div className="text-center">
            <FileSpreadsheet className="mx-auto h-12 w-12 text-slate-400" />
            <div className="mt-4">
              <label className="cursor-pointer">
                <span className="mt-2 block text-sm font-medium text-slate-900">
                  Upload Test Execution Results
                </span>
                <span className="block text-sm text-slate-500">
                  Excel (.xlsx, .xls, .csv), HTML, or PDF files from AccelQ/Playwright (Max 10MB each)
                </span>
                <input
                  type="file"
                  className="hidden"
                  accept=".xlsx,.xls,.csv,.html,.htm,.pdf"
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
          <h3 className="text-lg font-medium text-slate-900 mb-3">Uploaded Files</h3>
          <div className="space-y-2">
            {uploadedFiles.map((file, index) => (
              <div key={index} className="flex items-center justify-between bg-slate-50 p-3 rounded border">
                <div className="flex items-center">
                  <FileSpreadsheet className={`h-5 w-5 mr-2 ${
                    file.type === 'excel' ? 'text-green-600' : 'text-blue-600'
                  }`} />
                  <div>
                    <span className="text-sm font-medium text-slate-700">{file.name}</span>
                    <span className="text-xs text-slate-500 ml-2">({file.type.toUpperCase()} - {formatFileSize(file.size)})</span>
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

      {/* Run Analysis Button */}
      <div className="mb-6">
        <button
          onClick={runDefectAnalysis}
          disabled={!canRunAnalysis || isProcessing}
          className={`w-full py-3 px-4 rounded-md font-medium flex items-center justify-center ${
            canRunAnalysis && !isProcessing
              ? 'bg-red-600 text-white hover:bg-red-700'
              : 'bg-slate-300 text-slate-500 cursor-not-allowed'
          }`}
        >
          {isProcessing ? (
            <div className="flex items-center">
              <div className="animate-spin h-5 w-5 border-2 border-white border-t-transparent rounded-full mr-2"></div>
              Analyzing Defect Patterns...
            </div>
          ) : (
            <>
              <Play className="h-5 w-5 mr-2" />
              Run Defect Analysis
            </>
          )}
        </button>
        {!canRunAnalysis && (
          <p className="text-sm text-slate-500 mt-2 text-center">
            Upload test execution files to begin analysis
          </p>
        )}
      </div>

      {/* Results Section */}
      {results && (
        <div className="border-t pt-6">
          <div className="flex items-center justify-between mb-6">
            <h3 className="text-lg font-medium text-slate-900">Analysis Results</h3>
            <button
              onClick={downloadReports}
              className="bg-green-600 text-white px-4 py-2 rounded-md hover:bg-green-700 flex items-center"
            >
              <Download className="h-4 w-4 mr-2" />
              Download Reports
            </button>
          </div>
          
          {/* Summary Dashboard */}
          <div className="bg-slate-50 p-6 rounded-lg mb-6">
            <h4 className="font-medium mb-4">📊 Summary Dashboard</h4>
            <div className="grid md:grid-cols-4 gap-4">
              <div className="bg-white p-4 rounded border text-center">
                <div className="text-2xl font-bold text-blue-600">{results.summary.totalCases}</div>
                <div className="text-sm text-slate-600">Total Cases</div>
              </div>
              <div className="bg-white p-4 rounded border text-center">
                <div className="text-2xl font-bold text-green-600">{results.summary.passed}</div>
                <div className="text-sm text-slate-600">Passed</div>
              </div>
              <div className="bg-white p-4 rounded border text-center">
                <div className="text-2xl font-bold text-red-600">{results.summary.failed}</div>
                <div className="text-sm text-slate-600">Failed</div>
              </div>
              <div className="bg-white p-4 rounded border text-center">
                <div className="text-2xl font-bold text-purple-600">{results.summary.passRate.toFixed(1)}%</div>
                <div className="text-sm text-slate-600">Pass Rate</div>
              </div>
            </div>
          </div>

          {/* Failure Clusters */}
          <div className="mb-6">
            <h4 className="font-medium mb-4">🐞 Failure Clusters & Root Causes</h4>
            <div className="space-y-3">
              {results.failureClusters.map((cluster) => (
                <div key={cluster.id} className="border rounded-lg">
                  <div 
                    className="p-4 cursor-pointer hover:bg-slate-50 flex items-center justify-between"
                    onClick={() => toggleClusterExpansion(cluster.id)}
                  >
                    <div className="flex items-center">
                      {expandedClusters.has(cluster.id) ? (
                        <ChevronDown className="h-5 w-5 mr-2 text-slate-500" />
                      ) : (
                        <ChevronRight className="h-5 w-5 mr-2 text-slate-500" />
                      )}
                      <div>
                        <div className="font-semibold text-slate-900 text-base">{cluster.label}</div>
                        <div className="text-sm text-slate-700 font-medium mt-1">
                          {cluster.count} failures • {cluster.category}
                        </div>
                      </div>
                    </div>
                    <div className="text-sm text-slate-500">
                      {cluster.testCases?.length || 0} test cases
                    </div>
                  </div>
                  
                  {expandedClusters.has(cluster.id) && (
                    <div className="px-4 pb-4 border-t bg-slate-50">
                      <div className="mt-3">
                        <div className="mb-3 bg-red-50 p-3 rounded-lg border-l-4 border-red-500">
                          <span className="font-semibold text-sm text-red-900">Root Cause:</span>
                          <div className="mt-1 text-sm text-slate-800 leading-relaxed">{cluster.rootCause}</div>
                        </div>
                        <div className="mb-3 bg-green-50 p-3 rounded-lg border-l-4 border-green-500">
                          <span className="font-semibold text-sm text-green-900">Suggested Fix:</span>
                          <div className="mt-1 text-sm text-slate-800 leading-relaxed">{cluster.suggestedFix}</div>
                        </div>
                        <div>
                          <span className="font-medium text-sm">Affected Test Cases:</span>
                          <div className="mt-2 space-y-1">
                            {cluster.testCases && cluster.testCases.length > 0 ? (
                              cluster.testCases.map((testCase, index) => {
                                // Handle both string and object formats
                                const testName = typeof testCase === 'string' ? testCase : testCase.name;
                                const testError = typeof testCase === 'object' && testCase.error ? ` - ${testCase.error}` : '';
                                
                                return (
                                  <div key={index} className="text-sm bg-white p-3 rounded border">
                                    <div className="font-medium text-slate-800">{testName}</div>
                                    {testError && (
                                      <div className="text-xs text-red-600 mt-1 break-words">{testError}</div>
                                    )}
                                  </div>
                                );
                              })
                            ) : (
                              <div className="text-sm text-slate-500 italic">
                                No specific test cases identified
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Key Takeaways */}
          <div className="mb-6">
            <h4 className="font-medium mb-3">🔍 Key Takeaways</h4>
            <div className="bg-blue-50 p-4 rounded-lg space-y-3">
              {results.keyTakeaways.primaryFailureModes && results.keyTakeaways.primaryFailureModes.length > 0 && (
                <div>
                  <div className="text-sm font-medium mb-2">Primary Failure Modes:</div>
                  <ul className="space-y-1 ml-4">
                    {results.keyTakeaways.primaryFailureModes.map((mode, index) => (
                      <li key={index} className="flex items-start">
                        <CheckCircle className="h-4 w-4 text-blue-600 mr-2 mt-0.5 flex-shrink-0" />
                        <span className="text-sm">{mode}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {results.keyTakeaways.systemicAnalysis && (
                <div>
                  <div className="text-sm font-medium mb-1">Systemic vs Isolated:</div>
                  <p className="text-sm ml-4">{results.keyTakeaways.systemicAnalysis}</p>
                </div>
              )}
              {results.keyTakeaways.qualityRiskHotspots && (
                <div>
                  <div className="text-sm font-medium mb-1">Quality Risk Hotspots:</div>
                  <p className="text-sm ml-4">{results.keyTakeaways.qualityRiskHotspots}</p>
                </div>
              )}
            </div>
          </div>

          {/* Recommendations */}
          <div>
            <h4 className="font-medium mb-3">📈 Recommendations</h4>
            <div className="bg-green-50 p-4 rounded-lg space-y-4">
              {results.recommendations.quickWins && results.recommendations.quickWins.length > 0 && (
                <div>
                  <div className="text-sm font-semibold mb-2 text-green-700">⚡ Quick Wins (High Impact, Low Effort):</div>
                  <ul className="space-y-1 ml-4">
                    {results.recommendations.quickWins.map((rec, index) => (
                      <li key={index} className="flex items-start">
                        <span className="bg-green-600 text-white text-xs rounded-full w-5 h-5 flex items-center justify-center mr-2 mt-0.5 flex-shrink-0">
                          {index + 1}
                        </span>
                        <span className="text-sm">{rec}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {results.recommendations.sprintFocus && results.recommendations.sprintFocus.length > 0 && (
                <div>
                  <div className="text-sm font-semibold mb-2 text-green-700">📋 Next Sprint Focus:</div>
                  <ul className="space-y-1 ml-4">
                    {results.recommendations.sprintFocus.map((rec, index) => (
                      <li key={index} className="flex items-start">
                        <span className="bg-blue-600 text-white text-xs rounded-full w-5 h-5 flex items-center justify-center mr-2 mt-0.5 flex-shrink-0">
                          {index + 1}
                        </span>
                        <span className="text-sm">{rec}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {results.recommendations.mediumTerm && results.recommendations.mediumTerm.length > 0 && (
                <div>
                  <div className="text-sm font-semibold mb-2 text-green-700">🏗️ Medium-term Improvements:</div>
                  <ul className="space-y-1 ml-4">
                    {results.recommendations.mediumTerm.map((rec, index) => (
                      <li key={index} className="flex items-start">
                        <span className="bg-purple-600 text-white text-xs rounded-full w-5 h-5 flex items-center justify-center mr-2 mt-0.5 flex-shrink-0">
                          {index + 1}
                        </span>
                        <span className="text-sm">{rec}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default DefectIntelligenceAgent;