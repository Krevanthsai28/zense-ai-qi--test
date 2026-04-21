'use client';

import React, { useState } from 'react';
import { Session, Phase2Output } from '@/types';
import { ArrowLeft, TestTube, Play, Save, Loader2, Download, CheckCircle2 } from 'lucide-react';

interface TestCasePhaseProps {
  session: Session | null;
  setSession: (session: Session | null) => void;
  onBack: () => void;
  error: string | null;
  setError: (error: string | null) => void;
}

export const TestCasePhase: React.FC<TestCasePhaseProps> = ({
  session,
  setSession,
  onBack,
  error,
  setError
}) => {
  const [isProcessing, setIsProcessing] = useState(false);
  const [showConfirmation, setShowConfirmation] = useState(false);

  const hasResults = session?.phases?.phase2?.results;
  const isCurrentlyProcessing = session?.phases?.phase2?.status === 'processing';

  const handleStartTestCaseGeneration = async () => {
    if (!session) return;

    setError(null);
    setIsProcessing(true);
    setShowConfirmation(false);

    try {
      const response = await fetch('/api/phase2', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId: session.id })
      });

      const data = await response.json();

      if (!data.success) {
        throw new Error(data.error || 'Phase 2 test case generation failed');
      }

      // Update session with results
      const updatedSession: Session = {
        ...session,
        status: 'completed',
        currentPhase: 3,
        phases: {
          ...session.phases,
          phase2: {
            status: 'completed',
            startTime: new Date(),
            endTime: new Date(),
            results: data.results
          }
        }
      };

      setSession(updatedSession);
      setIsProcessing(false);

    } catch (error) {
      console.error('Phase 2 error:', error);
      setError(error instanceof Error ? error.message : 'Test case generation failed');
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
      phase: 2,
      results: session?.phases?.phase2?.results,
      timestamp: new Date().toISOString()
    }, null, 2);
    
    const dataBlob = new Blob([dataStr], {type: 'application/json'});
    const url = URL.createObjectURL(dataBlob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `phase2-testcases-${session?.id}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const renderTestCase = (testCase: any, index: number) => {
    return (
      <div key={index} className="border border-slate-200 rounded-lg p-6 space-y-4">
        <div className="flex items-start justify-between">
          <div>
            <h4 className="text-lg font-medium text-slate-900">
              {testCase.testCaseTitle || testCase.title}
            </h4>
            <div className="flex items-center gap-4 mt-2">
              <span className={`px-2 py-1 rounded-full text-xs font-medium ${
                testCase.priority === 'High' ? 'bg-red-100 text-red-800' :
                testCase.priority === 'Medium' ? 'bg-yellow-100 text-yellow-800' :
                'bg-green-100 text-green-800'
              }`}>
                {testCase.priority} Priority
              </span>
              <span className="text-sm text-slate-600">
                {testCase.testType || testCase.type} Test
              </span>
              <span className="px-2 py-1 rounded-full text-xs bg-blue-100 text-blue-800">
                {testCase.riskLens}
              </span>
            </div>
            {testCase.testCaseId && (
              <div className="text-sm text-slate-500 mt-1">ID: {testCase.testCaseId}</div>
            )}
          </div>
        </div>

        {testCase.acceptanceCriteriaMapped && (
          <div>
            <h5 className="font-medium text-slate-700 mb-2">Acceptance Criteria:</h5>
            <p className="text-slate-600 text-sm bg-blue-50 p-3 rounded">{testCase.acceptanceCriteriaMapped}</p>
          </div>
        )}

        <div>
          <h5 className="font-medium text-slate-700 mb-2">Pre-conditions:</h5>
          <ul className="list-disc list-inside text-slate-600 space-y-1">
            {testCase.preconditions?.map((condition: string, idx: number) => (
              <li key={idx}>{condition}</li>
            ))}
          </ul>
        </div>

        <div>
          <h5 className="font-medium text-slate-700 mb-2">Test Steps:</h5>
          <ol className="list-decimal list-inside text-slate-600 space-y-2">
            {testCase.testSteps?.map((step: string, idx: number) => (
              <li key={idx} className="pl-2">{step}</li>
            )) || testCase.steps?.map((step: string, idx: number) => (
              <li key={idx} className="pl-2">{step}</li>
            ))}
          </ol>
        </div>

        <div>
          <h5 className="font-medium text-slate-700 mb-2">Expected Result:</h5>
          <p className="text-slate-600 bg-green-50 p-3 rounded">{testCase.expectedResult || testCase.expected}</p>
        </div>

        {testCase.riskJustification && (
          <div>
            <h5 className="font-medium text-slate-700 mb-2">Risk Justification:</h5>
            <p className="text-slate-600 text-sm">{testCase.riskJustification}</p>
          </div>
        )}

        {testCase.automationJustification && (
          <div>
            <h5 className="font-medium text-slate-700 mb-2">Automation Assessment:</h5>
            <div className="flex items-center gap-2">
              <span className={`px-2 py-1 rounded text-xs ${
                testCase.automatabilityLens === 'Automatable' ? 'bg-green-100 text-green-800' :
                testCase.automatabilityLens === 'Hard' ? 'bg-yellow-100 text-yellow-800' :
                'bg-red-100 text-red-800'
              }`}>
                {testCase.automatabilityLens}
              </span>
              <span className="text-sm text-slate-600">{testCase.automationJustification}</span>
            </div>
          </div>
        )}

        {testCase.testData && (
          <div>
            <h5 className="font-medium text-slate-700 mb-2">Test Data:</h5>
            <div className="bg-slate-50 p-3 rounded">
              <pre className="text-sm text-slate-600">{JSON.stringify(testCase.testData, null, 2)}</pre>
            </div>
          </div>
        )}
      </div>
    );
  };

  const renderStoryTestCases = (storyTestCases: any, storyIndex: number) => {
    return (
      <div key={storyIndex} className="bg-slate-50 rounded-lg p-6 space-y-4">
        <div>
          <h3 className="text-lg font-semibold text-slate-900 mb-2">
            Story {storyIndex + 1} Test Cases
          </h3>
          <p className="text-slate-600 bg-white p-3 rounded">{storyTestCases.story}</p>
        </div>

        <div className="space-y-4">
          {storyTestCases.testCases?.map((testCase: any, index: number) => 
            renderTestCase(testCase, index)
          )}
        </div>

        {storyTestCases.riskAnalysis && (
          <div className="bg-white rounded p-4">
            <h5 className="font-medium text-slate-700 mb-2">Risk Analysis:</h5>
            <p className="text-slate-600">{storyTestCases.riskAnalysis}</p>
          </div>
        )}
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
          
          {hasResults && (
            <button
              onClick={downloadResults}
              className="inline-flex items-center px-3 py-2 border border-slate-300 rounded-md text-sm font-medium text-slate-700 bg-white hover:bg-slate-50"
            >
              <Download className="w-4 h-4 mr-2" />
              Download Results
            </button>
          )}
        </div>

        <div className="bg-white rounded-lg shadow-sm border p-8">
          <h1 className="text-2xl font-bold text-slate-900 mb-2">
            Test Cases Generation
          </h1>
          <p className="text-slate-600 mb-8">
            Generate comprehensive test cases using TRACE methodology and 3D coverage analysis based on your refined user stories.
          </p>

          {/* Session Info */}
          {session && (
            <div className="bg-purple-50 rounded-lg p-4 mb-6 border border-purple-200">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="font-medium text-purple-900">{session.name}</h3>
                  <p className="text-sm text-purple-700">
                    Ready to generate test cases from {session.phases?.phase1?.results?.stories?.length || 0} evaluated stories
                  </p>
                </div>
                <div className="text-sm text-purple-600">
                  Phase 1 Complete ✓
                </div>
              </div>
            </div>
          )}

          {/* Confirmation Modal */}
          {showConfirmation && (
            <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
              <div className="bg-white rounded-lg p-6 max-w-md w-full mx-4">
                <h3 className="text-lg font-semibold mb-4">Generate Test Cases?</h3>
                <p className="text-slate-600 mb-6">
                  This will create comprehensive test cases using advanced QA methodologies. The AI will:
                </p>
                <ul className="list-disc list-inside text-sm text-slate-600 mb-6 space-y-1">
                  <li>Apply TRACE methodology for traceability</li>
                  <li>Design CRISP test cases</li>
                  <li>Provide 3D coverage analysis</li>
                  <li>Include risk-based prioritization</li>
                  <li>Generate test data and scenarios</li>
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
                    onClick={handleStartTestCaseGeneration}
                    className="flex-1 px-4 py-2 bg-purple-600 text-white rounded-lg hover:bg-purple-700"
                    disabled={isProcessing}
                  >
                    Yes, Generate Test Cases
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* No Results State */}
          {!hasResults && !isProcessing && !isCurrentlyProcessing && (
            <div className="text-center py-12">
              <TestTube className="w-16 h-16 text-purple-500 mx-auto mb-4" />
              <h3 className="text-xl font-semibold text-slate-900 mb-2">
                Ready for Test Case Generation
              </h3>
              <p className="text-slate-600 mb-6">
                Your evaluated user stories are ready for comprehensive test case design by our AI QA Test Architect.
              </p>
              <button
                onClick={() => setShowConfirmation(true)}
                className="inline-flex items-center px-6 py-3 bg-purple-600 text-white rounded-lg font-medium hover:bg-purple-700 focus:outline-none focus:ring-2 focus:ring-purple-500 focus:ring-offset-2"
              >
                <Play className="w-5 h-5 mr-2" />
                Generate Test Cases
              </button>
            </div>
          )}

          {/* Processing State */}
          {(isProcessing || isCurrentlyProcessing) && (
            <div className="text-center py-12">
              <Loader2 className="w-16 h-16 text-purple-500 mx-auto mb-4 animate-spin" />
              <h3 className="text-xl font-semibold text-slate-900 mb-2">
                Designing Test Cases...
              </h3>
              <p className="text-slate-600">
                AI is creating comprehensive test scenarios using TRACE methodology and risk analysis.
              </p>
            </div>
          )}

          {/* Results State */}
          {hasResults && (
            <div className="space-y-6">
              {/* Summary */}
              <div className="bg-slate-50 rounded-lg p-6">
                <h3 className="text-lg font-semibold mb-4">Test Case Summary</h3>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-center">
                  <div>
                    <div className="text-2xl font-bold text-slate-900">{(hasResults as any)?.testSuiteSummary?.totalTestCases || hasResults.summary?.totalTestCases || 0}</div>
                    <div className="text-sm text-slate-600">Total Test Cases</div>
                  </div>
                  <div>
                    <div className="text-2xl font-bold text-red-600">{(hasResults as any)?.testSuiteSummary?.testCaseDistribution?.byPriority?.high || hasResults.summary?.highPriority || hasResults.summary?.highPriorityTests || 0}</div>
                    <div className="text-sm text-slate-600">High Priority</div>
                  </div>
                  <div>
                    <div className="text-2xl font-bold text-yellow-600">{(hasResults as any)?.testSuiteSummary?.testCaseDistribution?.byPriority?.medium || hasResults.summary?.mediumPriority || hasResults.summary?.mediumPriorityTests || 0}</div>
                    <div className="text-sm text-slate-600">Medium Priority</div>
                  </div>
                  <div>
                    <div className="text-2xl font-bold text-green-600">{(hasResults as any)?.testSuiteSummary?.testCaseDistribution?.byPriority?.low || hasResults.summary?.lowPriority || hasResults.summary?.lowPriorityTests || 0}</div>
                    <div className="text-sm text-slate-600">Low Priority</div>
                  </div>
                </div>
              </div>

              {/* Test Cases by Story */}
              <div className="space-y-6">
                <h3 className="text-lg font-semibold">Test Cases by User Story</h3>
                {(hasResults as any)?.testSuites?.map((testSuite: any, index: number) => (
                  <div key={index} className="bg-slate-50 rounded-lg p-6 space-y-4">
                    <div>
                      <h3 className="text-lg font-semibold text-slate-900 mb-2">
                        {testSuite.userStoryId}: {testSuite.userStoryTitle}
                      </h3>
                    </div>
                    <div className="space-y-4">
                      {testSuite.testCases?.map((testCase: any, tcIndex: number) => 
                        renderTestCase(testCase, tcIndex)
                      )}
                    </div>
                  </div>
                )) || (hasResults as any)?.stories?.map((storyTestCases: any, index: number) => 
                  renderStoryTestCases(storyTestCases, index)
                ) || hasResults.testCases?.map((testCase: any, index: number) => 
                  renderTestCase(testCase, index)
                )}
              </div>

              {/* Traceability Matrix */}
              {(hasResults as any)?.testSuiteSummary && (
                <div className="bg-blue-50 rounded-lg p-6">
                  <h3 className="text-lg font-semibold mb-4">Test Coverage Analysis</h3>
                  <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                    <div className="bg-white rounded p-4">
                      <div className="text-lg font-bold text-green-600">
                        {(hasResults as any)?.testSuiteSummary?.coverageAnalysis?.acceptanceCriteriaCovered || '100%'}
                      </div>
                      <div className="text-sm text-slate-600">Acceptance Criteria Coverage</div>
                    </div>
                    <div className="bg-white rounded p-4">
                      <div className="text-lg font-bold text-blue-600">
                        {(hasResults as any)?.testSuiteSummary?.automationReadiness?.automationPercentage || 0}%
                      </div>
                      <div className="text-sm text-slate-600">Automation Ready</div>
                    </div>
                    <div className="bg-white rounded p-4">
                      <div className="text-lg font-bold text-purple-600">
                        {Object.keys((hasResults as any)?.testSuiteSummary?.testCaseDistribution?.byRiskLens || {}).length}
                      </div>
                      <div className="text-sm text-slate-600">Risk Areas Covered</div>
                    </div>
                  </div>
                  
                  {(hasResults as any)?.testSuiteSummary?.automationReadiness?.automationRecommendations && (
                    <div className="mt-4">
                      <h5 className="font-medium text-slate-700 mb-2">Automation Recommendations:</h5>
                      <ul className="list-disc list-inside text-sm text-slate-600">
                        {(hasResults as any)?.testSuiteSummary?.automationReadiness?.automationRecommendations.map((rec: string, idx: number) => (
                          <li key={idx}>{rec}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}

              {/* Requirements Traceability Matrix (RTM) */}
              {(hasResults as any)?.requirementsTraceabilityMatrix && (
                <div className="bg-purple-50 rounded-lg p-6">
                  <h3 className="text-lg font-semibold mb-4 text-purple-800">
                    📋 Requirements Traceability Matrix (RTM)
                  </h3>
                  
                  {/* RTM Summary */}
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6 text-center">
                    <div className="bg-white rounded p-3">
                      <div className="text-lg font-bold text-green-600">
                        {(hasResults as any)?.requirementsTraceabilityMatrix?.coverageAnalysis?.coveredCriteria || 0}
                      </div>
                      <div className="text-xs text-slate-600">Covered ACs</div>
                    </div>
                    <div className="bg-white rounded p-3">
                      <div className="text-lg font-bold text-yellow-600">
                        {(hasResults as any)?.requirementsTraceabilityMatrix?.coverageAnalysis?.partiallyConvered || 0}
                      </div>
                      <div className="text-xs text-slate-600">Partial Coverage</div>
                    </div>
                    <div className="bg-white rounded p-3">
                      <div className="text-lg font-bold text-red-600">
                        {(hasResults as any)?.requirementsTraceabilityMatrix?.coverageAnalysis?.uncoveredCriteria || 0}
                      </div>
                      <div className="text-xs text-slate-600">Not Covered</div>
                    </div>
                    <div className="bg-white rounded p-3">
                      <div className="text-lg font-bold text-purple-600">
                        {(hasResults as any)?.requirementsTraceabilityMatrix?.coverageAnalysis?.coveragePercentage || 0}%
                      </div>
                      <div className="text-xs text-slate-600">Coverage</div>
                    </div>
                  </div>

                  {/* RTM Table */}
                  <div className="bg-white rounded-lg overflow-hidden border">
                    <div className="overflow-x-auto">
                      <table className="min-w-full divide-y divide-slate-200">
                        <thead className="bg-slate-50">
                          <tr>
                            <th className="px-3 py-3 text-left text-xs font-medium text-slate-500 uppercase tracking-wider">
                              User Story
                            </th>
                            <th className="px-3 py-3 text-left text-xs font-medium text-slate-500 uppercase tracking-wider">
                              AC ID
                            </th>
                            <th className="px-3 py-3 text-left text-xs font-medium text-slate-500 uppercase tracking-wider">
                              Acceptance Criteria
                            </th>
                            <th className="px-3 py-3 text-left text-xs font-medium text-slate-500 uppercase tracking-wider">
                              Test Cases
                            </th>
                            <th className="px-3 py-3 text-left text-xs font-medium text-slate-500 uppercase tracking-wider">
                              Risk/Priority
                            </th>
                            <th className="px-3 py-3 text-left text-xs font-medium text-slate-500 uppercase tracking-wider">
                              Coverage
                            </th>
                            <th className="px-3 py-3 text-left text-xs font-medium text-slate-500 uppercase tracking-wider">
                              Automation
                            </th>
                          </tr>
                        </thead>
                        <tbody className="bg-white divide-y divide-slate-200">
                          {(hasResults as any)?.requirementsTraceabilityMatrix?.rtmTable?.map((row: any, idx: number) => (
                            <tr key={idx} className="hover:bg-slate-50">
                              <td className="px-3 py-4 text-sm">
                                <div className="font-medium text-slate-900">{row.userStoryId}</div>
                                <div className="text-slate-500 text-xs truncate max-w-32">{row.userStoryTitle}</div>
                              </td>
                              <td className="px-3 py-4 text-sm font-medium text-slate-900">
                                {row.acceptanceCriteriaId}
                              </td>
                              <td className="px-3 py-4 text-sm text-slate-900 max-w-48">
                                <div className="truncate" title={row.acceptanceCriteriaDescription}>
                                  {row.acceptanceCriteriaDescription}
                                </div>
                              </td>
                              <td className="px-3 py-4 text-sm">
                                {Array.isArray(row.testCaseIds) ? (
                                  <div className="space-y-1">
                                    {row.testCaseIds.map((tcId: string, tcIdx: number) => (
                                      <div key={tcIdx} className="text-xs bg-blue-100 text-blue-800 px-2 py-1 rounded">
                                        {tcId}
                                      </div>
                                    ))}
                                  </div>
                                ) : (
                                  <div className="text-xs bg-blue-100 text-blue-800 px-2 py-1 rounded">
                                    {row.testCaseIds}
                                  </div>
                                )}
                              </td>
                              <td className="px-3 py-4 text-sm">
                                <div className={`text-xs px-2 py-1 rounded ${
                                  row.priority === 'High' ? 'bg-red-100 text-red-800' :
                                  row.priority === 'Medium' ? 'bg-yellow-100 text-yellow-800' :
                                  'bg-green-100 text-green-800'
                                }`}>
                                  {row.priority}
                                </div>
                                <div className="text-xs text-slate-500 mt-1">{row.riskLens}</div>
                              </td>
                              <td className="px-3 py-4 text-sm">
                                <span className={`inline-flex px-2 py-1 text-xs font-semibold rounded-full ${
                                  row.coverageStatus === 'Covered' ? 'bg-green-100 text-green-800' :
                                  row.coverageStatus === 'Partial' ? 'bg-yellow-100 text-yellow-800' :
                                  'bg-red-100 text-red-800'
                                }`}>
                                  {row.coverageStatus}
                                </span>
                              </td>
                              <td className="px-3 py-4 text-sm">
                                <span className={`inline-flex px-2 py-1 text-xs font-semibold rounded-full ${
                                  row.automationStatus === 'Automated' ? 'bg-green-100 text-green-800' :
                                  row.automationStatus === 'Planned' ? 'bg-blue-100 text-blue-800' :
                                  'bg-slate-100 text-slate-800'
                                }`}>
                                  {row.automationStatus}
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* Quality Gaps */}
                  {(hasResults as any)?.requirementsTraceabilityMatrix?.coverageAnalysis?.qualityGaps?.length > 0 && (
                    <div className="mt-4 p-4 bg-red-50 rounded-lg">
                      <h5 className="font-medium text-red-800 mb-2">⚠️ Quality Gaps Identified:</h5>
                      <ul className="list-disc list-inside text-sm text-red-700">
                        {(hasResults as any)?.requirementsTraceabilityMatrix?.coverageAnalysis?.qualityGaps.map((gap: string, idx: number) => (
                          <li key={idx}>{gap}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {/* Risk Assessment */}
                  {(hasResults as any)?.requirementsTraceabilityMatrix?.coverageAnalysis?.riskAssessment && (
                    <div className="mt-4 p-4 bg-purple-100 rounded-lg">
                      <h5 className="font-medium text-purple-800 mb-2">🎯 Coverage Risk Assessment:</h5>
                      <p className="text-sm text-purple-700">
                        {(hasResults as any)?.requirementsTraceabilityMatrix?.coverageAnalysis?.riskAssessment}
                      </p>
                    </div>
                  )}
                </div>
              )}

              {/* Accept Results */}
              <div className="flex justify-center pt-6 border-t">
                <button
                  onClick={handleAcceptResults}
                  className="inline-flex items-center px-8 py-3 bg-blue-600 text-white rounded-lg font-medium hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2"
                >
                  <Save className="w-5 h-5 mr-2" />
                  Accept & Continue to Scripts
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};