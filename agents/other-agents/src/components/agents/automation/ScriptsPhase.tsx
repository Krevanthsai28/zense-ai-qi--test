'use client';

import React, { useState } from 'react';
import { Session, Phase3Output } from '@/types';
import { ArrowLeft, Code, Play, Save, Loader2, Download, FileText, Folder } from 'lucide-react';

interface ScriptsPhaseProps {
  session: Session | null;
  setSession: (session: Session | null) => void;
  onBack: () => void;
  error: string | null;
  setError: (error: string | null) => void;
}

export const ScriptsPhase: React.FC<ScriptsPhaseProps> = ({
  session,
  setSession,
  onBack,
  error,
  setError
}) => {
  const [isProcessing, setIsProcessing] = useState(false);
  const [showConfirmation, setShowConfirmation] = useState(false);
  const [activeTab, setActiveTab] = useState<string>('');

  const hasResults = session?.phases?.phase3?.results;
  const isCurrentlyProcessing = session?.phases?.phase3?.status === 'processing';

  // Combine all files for display
  const allFiles = hasResults ? [
    ...(hasResults.testFiles || []).map(file => ({ ...file, path: file.filepath || file.filename, category: 'test' })),
    ...(hasResults.pageObjects || []).map(file => ({ ...file, path: file.filepath || file.filename, category: 'pageObject' })),
    ...(hasResults.testData || []).map(file => ({ ...file, path: file.filepath || file.filename, category: 'testData' })),
    ...(hasResults.fixtures || []).map(file => ({ ...file, path: file.filepath || file.filename, category: 'fixture' })),
    ...(hasResults.types || []).map(file => ({ ...file, path: file.filepath || file.filename, category: 'types' })),
    ...(hasResults.utilities || []).map(file => ({ ...file, path: file.filepath || file.filename, category: 'utils' })),
    // Note: packageConfiguration contains strings, not file objects like other arrays
    ...(hasResults.documentation || []).map(file => ({ ...file, path: file.filepath || file.filename, category: 'docs' }))
  ] : [];

  const handleStartScriptGeneration = async () => {
    if (!session) return;

    setError(null);
    setIsProcessing(true);
    setShowConfirmation(false);

    try {
      // Get Phase 2 results from session
      const phase2Results = session.phases?.phase2?.results;
      
      if (!phase2Results) {
        throw new Error('Phase 2 must be completed before running Phase 3');
      }

      const response = await fetch('/api/phase3', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ 
          sessionId: session.id,
          phase2Results: phase2Results
        })
      });

      const data = await response.json();

      if (!response.ok || data.error) {
        throw new Error(data.error || data.details || 'Phase 3 script generation failed');
      }

      // Update session with results (phase3Results is the new response key)
      const phase3Results = data.phase3Results || data.results;
      
      const updatedSession: Session = {
        ...session,
        status: 'completed',
        phases: {
          ...session.phases,
          phase3: {
            status: 'completed',
            startTime: new Date(),
            endTime: new Date(),
            results: phase3Results,
            metadata: data.metadata
          }
        }
      };

      setSession(updatedSession);
      setIsProcessing(false);

      // Set first tab as active
      if (phase3Results?.tests?.length > 0) {
        setActiveTab(phase3Results.tests[0].filepath || phase3Results.tests[0].filename);
      } else if (phase3Results?.pageObjects?.length > 0) {
        setActiveTab(phase3Results.pageObjects[0].filepath || phase3Results.pageObjects[0].filename);
      } else if (phase3Results?.testData?.length > 0) {
        setActiveTab(phase3Results.testData[0].filepath || phase3Results.testData[0].filename);
      }

    } catch (error) {
      console.error('Phase 3 error:', error);
      setError(error instanceof Error ? error.message : 'Script generation failed');
      setIsProcessing(false);
    }
  };

  const handleAcceptResults = () => {
    onBack();
  };

  const downloadResults = () => {
    if (!hasResults) return;
    
    const dataStr = JSON.stringify({
      sessionId: session?.id,
      phase: 3,
      results: session?.phases?.phase3?.results,
      timestamp: new Date().toISOString()
    }, null, 2);
    
    const dataBlob = new Blob([dataStr], {type: 'application/json'});
    const url = URL.createObjectURL(dataBlob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `phase3-playwright-framework-${session?.id}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const downloadFramework = () => {
    if (!hasResults) return;
    
    // Create a comprehensive framework structure for download
    const frameworkStructure = {
      name: 'playwright-automation-framework',
      sessionId: session?.id,
      generatedAt: new Date().toISOString(),
      projectStructure: hasResults.projectStructure,
      testFiles: hasResults.testFiles,
      pageObjects: hasResults.pageObjects,
      testData: hasResults.testData,
      packageConfiguration: hasResults.packageConfiguration,
      executionSummary: hasResults.executionSummary
    };
    
    const dataStr = JSON.stringify(frameworkStructure, null, 2);
    const dataBlob = new Blob([dataStr], {type: 'application/json'});
    const url = URL.createObjectURL(dataBlob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `playwright-framework-${session?.id}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const getFileIcon = (filename: string) => {  if (!filename || typeof filename !== 'string') return '📄';    if (filename.endsWith('.js') || filename.endsWith('.ts')) return '📄';
    if (filename.endsWith('.json')) return '⚙️';
    if (filename.endsWith('.md')) return '📖';
    if (filename.includes('config')) return '🔧';
    return '📄';
  };

  const renderFileContent = (file: any) => {
    return (
      <div className="bg-slate-900 rounded-lg p-6 overflow-auto">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <span className="text-lg">{getFileIcon(file.filepath || file.filePath || file.filename || file.fileName)}</span>
            <span className="text-white font-mono text-sm">{file.filepath || file.filePath || file.filename || file.fileName}</span>
          </div>
          <span className="text-slate-400 text-xs">{file.description || 'Generated file'}</span>
        </div>
        <pre className="text-sm text-slate-300 overflow-x-auto whitespace-pre-wrap">
          <code>{file.content}</code>
        </pre>
      </div>
    );
  };

  return (
    <div className="min-h-screen p-8">
      <div className="max-w-6xl mx-auto">
        {/* Header */}
        <div className="flex items-center justify-between mb-8">
          <button
            onClick={onBack}
            className="inline-flex items-center text-slate-600 hover:text-slate-900 transition-colors"
          >
            <ArrowLeft className="w-5 h-5 mr-2" />
            Back to Dashboard
          </button>
          
          <div className="flex gap-2">
            {hasResults && (
              <>
                <button
                  onClick={downloadResults}
                  className="inline-flex items-center px-3 py-2 border border-slate-300 rounded-md text-sm font-medium text-slate-700 bg-white hover:bg-slate-50"
                >
                  <Download className="w-4 h-4 mr-2" />
                  Download Results
                </button>
                <button
                  onClick={downloadFramework}
                  className="inline-flex items-center px-3 py-2 bg-orange-600 text-white rounded-md text-sm font-medium hover:bg-orange-700"
                >
                  <Folder className="w-4 h-4 mr-2" />
                  Download Framework
                </button>
              </>
            )}
          </div>
        </div>

        <div className="bg-white rounded-lg shadow-sm border p-8">
          <h1 className="text-2xl font-bold text-slate-900 mb-2">
            Playwright Scripts Generation
          </h1>
          <p className="text-slate-600 mb-8">
            Generate a complete Playwright test automation framework with Page Objects, test data, and configuration based on your test cases.
          </p>

          {/* Session Info */}
          {session && (
            <div className="bg-orange-50 rounded-lg p-4 mb-6 border border-orange-200">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="font-medium text-orange-900">{session.name}</h3>
                  <p className="text-sm text-orange-700">
                    Ready to generate Playwright framework from {session.phases?.phase2?.results?.summary?.totalTestCases || 0} test cases
                  </p>
                </div>
                <div className="text-sm text-orange-600">
                  Phase 2 Complete ✓
                </div>
              </div>
            </div>
          )}

          {/* Confirmation Modal */}
          {showConfirmation && (
            <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
              <div className="bg-white rounded-lg p-6 max-w-md w-full mx-4">
                <h3 className="text-lg font-semibold mb-4">Generate Playwright Scripts?</h3>
                <p className="text-slate-600 mb-6">
                  This will create a complete Playwright automation framework. The AI will:
                </p>
                <ul className="list-disc list-inside text-sm text-slate-600 mb-6 space-y-1">
                  <li>Generate Page Object Model classes</li>
                  <li>Create test scripts with best practices</li>
                  <li>Setup configuration files</li>
                  <li>Generate test data management</li>
                  <li>Include CI/CD pipeline scripts</li>
                </ul>
                <div className="flex gap-3">
                  <button
                    onClick={() => setShowConfirmation(false)}
                    className="flex-1 px-4 py-2 border border-slate-300 rounded-lg text-slate-700 hover:bg-slate-50"
                    disabled={isProcessing}
                  >
                    Cancel
                  </button>
                  <button
                    onClick={handleStartScriptGeneration}
                    className="flex-1 px-4 py-2 bg-orange-600 text-white rounded-lg hover:bg-orange-700"
                    disabled={isProcessing}
                  >
                    Yes, Generate Scripts
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* No Results State */}
          {!hasResults && !isProcessing && !isCurrentlyProcessing && (
            <div className="text-center py-12">
              <Code className="w-16 h-16 text-orange-500 mx-auto mb-4" />
              <h3 className="text-xl font-semibold text-slate-900 mb-2">
                Ready for Script Generation
              </h3>
              <p className="text-slate-600 mb-6">
                Your test cases are ready to be transformed into a complete Playwright automation framework by our AI Test Automation Expert.
              </p>
              <button
                onClick={() => setShowConfirmation(true)}
                className="inline-flex items-center px-6 py-3 bg-orange-600 text-white rounded-lg font-medium hover:bg-orange-700 focus:outline-none focus:ring-2 focus:ring-orange-500 focus:ring-offset-2"
              >
                <Play className="w-5 h-5 mr-2" />
                Generate Scripts
              </button>
            </div>
          )}

          {/* Processing State */}
          {(isProcessing || isCurrentlyProcessing) && (
            <div className="text-center py-12">
              <Loader2 className="w-16 h-16 text-orange-500 mx-auto mb-4 animate-spin" />
              <h3 className="text-xl font-semibold text-slate-900 mb-2">
                Generating Playwright Framework...
              </h3>
              <p className="text-slate-600">
                AI is creating a complete test automation framework with Page Objects and best practices.
              </p>
            </div>
          )}

          {/* Results State */}
          {hasResults && (
            <div className="space-y-6">
              {/* Summary */}
              <div className="bg-slate-50 rounded-lg p-6">
                <h3 className="text-lg font-semibold mb-4">Framework Summary</h3>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-center">
                  <div>
                    <div className="text-2xl font-bold text-slate-900">{(hasResults.testFiles?.length || 0) + (hasResults.pageObjects?.length || 0) + (hasResults.testData?.length || 0) + 1}</div>
                    <div className="text-sm text-slate-600">Generated Files</div>
                  </div>
                  <div>
                    <div className="text-2xl font-bold text-orange-600">{hasResults.pageObjects?.length || 0}</div>
                    <div className="text-sm text-slate-600">Page Objects</div>
                  </div>
                  <div>
                    <div className="text-2xl font-bold text-blue-600">{hasResults.testFiles?.length || 0}</div>
                    <div className="text-sm text-slate-600">Test Files</div>
                  </div>
                  <div>
                    <div className="text-2xl font-bold text-green-600">{hasResults.testData?.length || 0}</div>
                    <div className="text-sm text-slate-600">Test Data Files</div>
                  </div>
                </div>
              </div>

              {/* File Tabs */}
              {allFiles && allFiles.length > 0 && (
                <div>
                  <div className="border-b border-slate-200 mb-6">
                    <nav className="-mb-px flex space-x-8 overflow-x-auto">
                      {allFiles.map((file: any, index: number) => (
                        <button
                          key={index}
                          onClick={() => setActiveTab(file.path)}
                          className={`flex items-center gap-2 py-2 px-1 border-b-2 font-medium text-sm whitespace-nowrap ${
                            activeTab === file.path || (activeTab === '' && index === 0)
                              ? 'border-orange-500 text-orange-600'
                              : 'border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300'
                          }`}
                        >
                          <span>{getFileIcon(file.path || file.filename || file.filepath)}</span>
                          <span>{
                            file.path ? file.path.split('/').pop() : 
                            file.filename || file.filepath ? (file.filename || file.filepath).split('/').pop() : 
                            'Unknown File'
                          }</span>
                        </button>
                      ))}
                    </nav>
                  </div>

                  {/* File Content */}
                  {allFiles.map((file: any, index: number) => (
                    <div
                      key={index}
                      className={activeTab === file.path || (activeTab === '' && index === 0) ? 'block' : 'hidden'}
                    >
                      {renderFileContent(file)}
                    </div>
                  ))}
                </div>
              )}

              {/* Setup Instructions */}
              {(hasResults as any).setup && (
                <div className="bg-blue-50 rounded-lg p-6">
                  <h3 className="text-lg font-semibold mb-4 text-blue-900">Setup Instructions</h3>
                  <div className="bg-white rounded p-4">
                    <pre className="text-sm text-slate-600 whitespace-pre-wrap">
                      {(hasResults as any).setup}
                    </pre>
                  </div>
                </div>
              )}

              {/* Run Instructions */}
              {(hasResults as any).runInstructions && (
                <div className="bg-green-50 rounded-lg p-6">
                  <h3 className="text-lg font-semibold mb-4 text-green-900">How to Run Tests</h3>
                  <div className="bg-white rounded p-4">
                    <pre className="text-sm text-slate-600 whitespace-pre-wrap">
                      {(hasResults as any).runInstructions}
                    </pre>
                  </div>
                </div>
              )}

              {/* Complete */}
              <div className="text-center pt-6 border-t">
                <div className="mb-4">
                  <h3 className="text-xl font-semibold text-green-600 mb-2">
                    🎉 Automation Framework Complete!
                  </h3>
                  <p className="text-slate-600">
                    Your complete Playwright test automation framework has been generated successfully.
                  </p>
                </div>
                <button
                  onClick={handleAcceptResults}
                  className="inline-flex items-center px-8 py-3 bg-blue-600 text-white rounded-lg font-medium hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2"
                >
                  <Save className="w-5 h-5 mr-2" />
                  Complete Session
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};