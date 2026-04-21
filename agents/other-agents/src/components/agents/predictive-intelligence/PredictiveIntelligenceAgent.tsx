'use client';

import React, { useState, useEffect } from 'react';
import { Brain, Upload, FileText, Code, CheckCircle, AlertCircle, Play, Download } from 'lucide-react';
import { Session } from '@/types';

interface UploadedFile {
  name: string;
  content: string;
  type: 'requirements' | 'testcases' | 'sourcecode';
}

const PredictiveIntelligenceAgent = () => {
  const [uploadedFiles, setUploadedFiles] = useState<UploadedFile[]>([]);
  const [sessionData, setSessionData] = useState<Session | null>(null);
  const [hasRequirements, setHasRequirements] = useState(false);
  const [hasTestCases, setHasTestCases] = useState(false);
  const [hasSourceCode, setHasSourceCode] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [results, setResults] = useState<any>(null);
  const [selectedSession, setSelectedSession] = useState('');
  const [availableSessions, setAvailableSessions] = useState<any[]>([]);

  useEffect(() => {
    fetchAvailableSessions();
  }, []);

  useEffect(() => {
    checkInputAvailability();
  }, [uploadedFiles, sessionData]);

  const fetchAvailableSessions = async () => {
    try {
      const response = await fetch('/api/session/list');
      if (response.ok) {
        const sessions = await response.json();
        // Filter sessions that have completed phase2 (have test cases)
        const completedSessions = sessions.filter((session: any) => 
          session.phase1Status === 'completed' && session.phase2Status === 'completed'
        );
        setAvailableSessions(completedSessions);
      }
    } catch (error) {
      console.error('Error fetching sessions:', error);
    }
  };

  const loadSessionData = async (sessionId: string) => {
    try {
      const response = await fetch(`/api/session/${sessionId}`);
      if (response.ok) {
        const data = await response.json();
        setSessionData(data);
        setSelectedSession(sessionId);
      }
    } catch (error) {
      console.error('Error loading session:', error);
    }
  };

  const checkInputAvailability = () => {
    // Check for requirements
    const hasReqFromSession = !!sessionData?.phases?.phase1?.results;
    const hasReqFromUpload = uploadedFiles.some(f => f.type === 'requirements');
    setHasRequirements(hasReqFromSession || hasReqFromUpload);

    // Check for test cases
    const hasTestFromSession = !!sessionData?.phases?.phase2?.results;
    const hasTestFromUpload = uploadedFiles.some(f => f.type === 'testcases');
    setHasTestCases(hasTestFromSession || hasTestFromUpload);

    // Check for source code
    const hasSourceFromUpload = uploadedFiles.some(f => f.type === 'sourcecode');
    setHasSourceCode(hasSourceFromUpload);
  };

  const handleFileUpload = (event: React.ChangeEvent<HTMLInputElement>, type: 'requirements' | 'testcases' | 'sourcecode') => {
    const files = event.target.files;
    if (!files) return;

    Array.from(files).forEach(file => {
      const reader = new FileReader();
      reader.onload = (e) => {
        const content = e.target?.result as string;
        const newFile: UploadedFile = {
          name: file.name,
          content,
          type
        };
        
        setUploadedFiles(prev => {
          // Remove existing files of the same type if needed (except for source code which can have multiple)
          const filtered = type === 'sourcecode' 
            ? prev 
            : prev.filter(f => f.type !== type);
          
          // For source code, limit to 5 files
          if (type === 'sourcecode') {
            const existingSourceFiles = filtered.filter(f => f.type === 'sourcecode');
            if (existingSourceFiles.length >= 5) {
              alert('Maximum 5 source code files allowed');
              return prev;
            }
          }
          
          return [...filtered, newFile];
        });
      };
      reader.readAsText(file);
    });
  };

  const removeFile = (fileName: string) => {
    setUploadedFiles(prev => prev.filter(f => f.name !== fileName));
  };

  const canRunAgent = hasRequirements && hasTestCases && hasSourceCode;

  const runPredictiveAnalysis = async () => {
    if (!canRunAgent) return;

    setIsProcessing(true);
    try {
      const payload = {
        sessionData,
        uploadedFiles,
        selectedSession
      };

      const response = await fetch('/api/predictive-intelligence', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(payload)
      });

      if (response.ok) {
        const results = await response.json();
        setResults(results);
      } else {
        throw new Error('Failed to process predictive analysis');
      }
    } catch (error) {
      console.error('Error running predictive analysis:', error);
      alert('Error running analysis. Please try again.');
    } finally {
      setIsProcessing(false);
    }
  };

  const downloadResults = () => {
    if (!results) return;

    // Download HTML report
    const htmlBlob = new Blob([results.htmlReport], { type: 'text/html' });
    const htmlUrl = URL.createObjectURL(htmlBlob);
    const htmlLink = document.createElement('a');
    htmlLink.href = htmlUrl;
    htmlLink.download = `predictive-analysis-${Date.now()}.html`;
    htmlLink.click();

    // Download Markdown report
    const mdBlob = new Blob([results.markdownReport], { type: 'text/markdown' });
    const mdUrl = URL.createObjectURL(mdBlob);
    const mdLink = document.createElement('a');
    mdLink.href = mdUrl;
    mdLink.download = `predictive-analysis-${Date.now()}.md`;
    mdLink.click();
  };

  return (
    <div className="bg-white rounded-lg shadow-lg p-6 border border-slate-200">
      <div className="flex items-center mb-6">
        <div className="bg-purple-100 p-3 rounded-full mr-4">
          <Brain className="h-8 w-8 text-purple-600" />
        </div>
        <div>
          <h2 className="text-2xl font-bold text-slate-900">Predictive Intelligence Agent</h2>
          <p className="text-slate-600">Predict test outcomes before execution using AI-powered semantic analysis</p>
        </div>
      </div>

      {/* Session Selection */}
      <div className="mb-6">
        <label className="block text-sm font-medium text-slate-700 mb-2">
          Load from Previous Session (Optional)
        </label>
        <select 
          className="w-full p-3 border border-slate-300 rounded-md"
          value={selectedSession}
          onChange={(e) => e.target.value ? loadSessionData(e.target.value) : setSessionData(null)}
        >
          <option value="">Select a session...</option>
          {availableSessions.map(session => (
            <option key={session.id} value={session.id}>
              Session {session.id.slice(-8)} - {new Date(session.createdAt).toLocaleDateString()}
            </option>
          ))}
        </select>
      </div>

      {/* Input Status */}
      <div className="grid md:grid-cols-3 gap-4 mb-6">
        <div className={`p-4 border rounded-lg ${
          hasRequirements ? 'border-green-300 bg-green-50' : 'border-red-300 bg-red-50'
        }`}>
          <div className="flex items-center">
            {hasRequirements ? (
              <CheckCircle className="h-5 w-5 text-green-600 mr-2" />
            ) : (
              <AlertCircle className="h-5 w-5 text-red-600 mr-2" />
            )}
            <span className="font-medium">Requirements</span>
          </div>
          <p className="text-sm text-slate-600 mt-1">
            {hasRequirements ? 'Available' : 'Missing - Upload or load from session'}
          </p>
        </div>

        <div className={`p-4 border rounded-lg ${
          hasTestCases ? 'border-green-300 bg-green-50' : 'border-red-300 bg-red-50'
        }`}>
          <div className="flex items-center">
            {hasTestCases ? (
              <CheckCircle className="h-5 w-5 text-green-600 mr-2" />
            ) : (
              <AlertCircle className="h-5 w-5 text-red-600 mr-2" />
            )}
            <span className="font-medium">Test Cases</span>
          </div>
          <p className="text-sm text-slate-600 mt-1">
            {hasTestCases ? 'Available' : 'Missing - Upload or load from session'}
          </p>
        </div>

        <div className={`p-4 border rounded-lg ${
          hasSourceCode ? 'border-green-300 bg-green-50' : 'border-red-300 bg-red-50'
        }`}>
          <div className="flex items-center">
            {hasSourceCode ? (
              <CheckCircle className="h-5 w-5 text-green-600 mr-2" />
            ) : (
              <AlertCircle className="h-5 w-5 text-red-600 mr-2" />
            )}
            <span className="font-medium">Source Code</span>
          </div>
          <p className="text-sm text-slate-600 mt-1">
            {hasSourceCode ? 'Available' : 'Missing - Upload required'}
          </p>
        </div>
      </div>

      {/* File Upload Sections */}
      <div className="space-y-6 mb-6">
        {/* Requirements Upload */}
        {!hasRequirements && (
          <div className="border-2 border-dashed border-slate-300 rounded-lg p-6">
            <div className="text-center">
              <FileText className="mx-auto h-12 w-12 text-slate-400" />
              <div className="mt-4">
                <label className="cursor-pointer">
                  <span className="mt-2 block text-sm font-medium text-slate-900">
                    Upload Requirements
                  </span>
                  <span className="block text-sm text-slate-500">
                    .txt or .docx files
                  </span>
                  <input
                    type="file"
                    className="hidden"
                    accept=".txt,.docx"
                    onChange={(e) => handleFileUpload(e, 'requirements')}
                  />
                </label>
              </div>
            </div>
          </div>
        )}

        {/* Test Cases Upload */}
        {!hasTestCases && (
          <div className="border-2 border-dashed border-slate-300 rounded-lg p-6">
            <div className="text-center">
              <FileText className="mx-auto h-12 w-12 text-slate-400" />
              <div className="mt-4">
                <label className="cursor-pointer">
                  <span className="mt-2 block text-sm font-medium text-slate-900">
                    Upload Test Cases
                  </span>
                  <span className="block text-sm text-slate-500">
                    .txt or .docx files
                  </span>
                  <input
                    type="file"
                    className="hidden"
                    accept=".txt,.docx"
                    onChange={(e) => handleFileUpload(e, 'testcases')}
                  />
                </label>
              </div>
            </div>
          </div>
        )}

        {/* Source Code Upload */}
        <div className="border-2 border-dashed border-slate-300 rounded-lg p-6">
          <div className="text-center">
            <Code className="mx-auto h-12 w-12 text-slate-400" />
            <div className="mt-4">
              <label className="cursor-pointer">
                <span className="mt-2 block text-sm font-medium text-slate-900">
                  Upload Source Code
                </span>
                <span className="block text-sm text-slate-500">
                  Up to 5 .txt or .cod files
                </span>
                <input
                  type="file"
                  className="hidden"
                  accept=".txt,.cod"
                  multiple
                  onChange={(e) => handleFileUpload(e, 'sourcecode')}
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
              <div key={index} className="flex items-center justify-between bg-slate-50 p-3 rounded">
                <span className="text-sm text-slate-700">{file.name} ({file.type})</span>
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

      {/* Run Button */}
      <div className="mb-6">
        <button
          onClick={runPredictiveAnalysis}
          disabled={!canRunAgent || isProcessing}
          className={`w-full py-3 px-4 rounded-md font-medium flex items-center justify-center ${
            canRunAgent && !isProcessing
              ? 'bg-purple-600 text-white hover:bg-purple-700'
              : 'bg-slate-300 text-slate-500 cursor-not-allowed'
          }`}
        >
          {isProcessing ? (
            <div className="flex items-center">
              <div className="animate-spin h-5 w-5 border-2 border-white border-t-transparent rounded-full mr-2"></div>
              Processing Analysis...
            </div>
          ) : (
            <>
              <Play className="h-5 w-5 mr-2" />
              Run Predictive Analysis
            </>
          )}
        </button>
        {!canRunAgent && (
          <p className="text-sm text-slate-500 mt-2 text-center">
            All three inputs (Requirements, Test Cases, Source Code) are required to run the analysis
          </p>
        )}
      </div>

      {/* Results */}
      {results && (
        <div className="border-t pt-6">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-lg font-medium text-slate-900">Analysis Results</h3>
            <button
              onClick={downloadResults}
              className="bg-green-600 text-white px-4 py-2 rounded-md hover:bg-green-700 flex items-center"
            >
              <Download className="h-4 w-4 mr-2" />
              Download Reports
            </button>
          </div>
          
          <div className="bg-slate-50 p-4 rounded-lg">
            <h4 className="font-medium mb-2">Summary</h4>
            <div className="grid md:grid-cols-3 gap-4 text-sm">
              <div>
                <span className="font-medium">Test Cases Analyzed:</span> {results.summary?.totalTestCases || 0}
              </div>
              <div>
                <span className="font-medium">Average Pass Likelihood:</span> {results.summary?.averagePassLikelihood || 0}%
              </div>
              <div>
                <span className="font-medium">High Risk Cases:</span> {results.summary?.highRiskCases || 0}
              </div>
            </div>
          </div>
          
          <div className="mt-4">
            <p className="text-sm text-slate-600">
              Detailed analysis reports have been generated. Click "Download Reports" to get the HTML and Markdown versions.
            </p>
          </div>
        </div>
      )}
    </div>
  );
};

export default PredictiveIntelligenceAgent;