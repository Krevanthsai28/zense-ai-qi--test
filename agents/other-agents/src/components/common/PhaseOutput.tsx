'use client';

import React, { useState } from 'react';
import { Download, Eye, Code, FileText, ChevronDown, ChevronUp, CheckCircle, AlertTriangle, XCircle } from 'lucide-react';
import { Phase1Output, Phase2Output, Phase3Output } from '@/types';

interface PhaseOutputProps {
  phase: 1 | 2 | 3;
  results: Phase1Output | Phase2Output | Phase3Output | null;
  isLoading: boolean;
  sessionId?: string;
}

export const PhaseOutput: React.FC<PhaseOutputProps> = ({ phase, results, isLoading, sessionId }) => {
  const [expandedSections, setExpandedSections] = useState<{ [key: string]: boolean }>({});

  const toggleSection = (sectionKey: string) => {
    setExpandedSections(prev => ({
      ...prev,
      [sectionKey]: !prev[sectionKey]
    }));
  };

  const downloadResults = () => {
    if (!results || !sessionId) return;
    
    const dataStr = JSON.stringify(results, null, 2);
    const dataBlob = new Blob([dataStr], { type: 'application/json' });
    const url = URL.createObjectURL(dataBlob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `phase${phase}-results-${sessionId}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const getScoreColor = (score: number, maxScore: number) => {
    const percentage = (score / maxScore) * 100;
    if (percentage >= 80) return 'text-success-600';
    if (percentage >= 60) return 'text-warning-600';
    return 'text-error-600';
  };

  const getStatusIcon = (status: string) => {
    switch (status) {
      case '✅': return <CheckCircle className="w-4 h-4 text-success-600" />;
      case '⚠️': return <AlertTriangle className="w-4 h-4 text-warning-600" />;
      case '🚩': return <XCircle className="w-4 h-4 text-error-600" />;
      default: return null;
    }
  };

  if (isLoading) {
    return (
      <div className="bg-white rounded-lg shadow-md p-6">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary-600 mx-auto mb-4"></div>
          <h3 className="text-lg font-medium text-slate-900 mb-2">
            Phase {phase} Processing...
          </h3>
          <p className="text-slate-600">
            AI Agent is working on your {
              phase === 1 ? 'story analysis' : 
              phase === 2 ? 'test case generation' : 
              'automation framework creation'
            }
          </p>
        </div>
      </div>
    );
  }

  if (!results) {
    return (
      <div className="bg-slate-50 rounded-lg p-6 text-center">
        <p className="text-slate-500">Phase {phase} results will appear here after processing</p>
      </div>
    );
  }

  return (
    <div className="bg-white rounded-lg shadow-md p-6">
      <div className="flex justify-between items-center mb-6">
        <h3 className="text-xl font-semibold text-slate-900">
          Phase {phase} Results
        </h3>
        <button
          onClick={downloadResults}
          className="inline-flex items-center px-3 py-2 border border-slate-300 rounded-md text-sm font-medium text-slate-700 bg-white hover:bg-slate-50"
        >
          <Download className="w-4 h-4 mr-2" />
          Download JSON
        </button>
      </div>

      {/* Phase 1 Results */}
      {phase === 1 && (
        <Phase1Results results={results as Phase1Output} expandedSections={expandedSections} toggleSection={toggleSection} getScoreColor={getScoreColor} getStatusIcon={getStatusIcon} />
      )}

      {/* Phase 2 Results */}
      {phase === 2 && (
        <Phase2Results results={results as Phase2Output} expandedSections={expandedSections} toggleSection={toggleSection} />
      )}

      {/* Phase 3 Results */}
      {phase === 3 && (
        <Phase3Results results={results as Phase3Output} expandedSections={expandedSections} toggleSection={toggleSection} />
      )}
    </div>
  );
};

// Phase 1 Results Component
const Phase1Results: React.FC<{
  results: Phase1Output;
  expandedSections: { [key: string]: boolean };
  toggleSection: (key: string) => void;
  getScoreColor: (score: number, maxScore: number) => string;
  getStatusIcon: (status: string) => React.ReactNode;
}> = ({ results, expandedSections, toggleSection, getScoreColor, getStatusIcon }) => (
  <div className="space-y-6">
    {/* Summary */}
    <div className="grid grid-cols-2 md:grid-cols-5 gap-4 p-4 bg-slate-50 rounded-lg">
      <div className="text-center">
        <div className="text-2xl font-bold text-slate-900">{results.summary.totalStories}</div>
        <div className="text-sm text-slate-600">Total Stories</div>
      </div>
      <div className="text-center">
        <div className="text-2xl font-bold text-success-600">{results.summary.goldStories}</div>
        <div className="text-sm text-slate-600">Gold (Ready)</div>
      </div>
      <div className="text-center">
        <div className="text-2xl font-bold text-primary-600">{results.summary.silverStories}</div>
        <div className="text-sm text-slate-600">Silver</div>
      </div>
      <div className="text-center">
        <div className="text-2xl font-bold text-warning-600">{results.summary.bronzeStories}</div>
        <div className="text-sm text-slate-600">Bronze</div>
      </div>
      <div className="text-center">
        <div className="text-2xl font-bold text-error-600">{results.summary.redStories}</div>
        <div className="text-sm text-slate-600">Red (Needs Work)</div>
      </div>
    </div>

    {/* Individual Stories */}
    {results.stories.map((story, index) => (
      <div key={index} className="border rounded-lg p-4">
        <button
          onClick={() => toggleSection(`story-${index}`)}
          className="w-full flex justify-between items-center text-left"
        >
          <div className="flex items-center space-x-3">
            <span className={`px-2 py-1 rounded text-sm font-medium ${
              story.usqsScoring.label === 'Gold' ? 'bg-success-100 text-success-800' :
              story.usqsScoring.label === 'Silver' ? 'bg-primary-100 text-primary-800' :
              story.usqsScoring.label === 'Bronze' ? 'bg-warning-100 text-warning-800' :
              'bg-error-100 text-error-800'
            }`}>
              {story.usqsScoring.label} ({story.usqsScoring.total}/30)
            </span>
            <h4 className="font-medium">Story {index + 1}</h4>
          </div>
          {expandedSections[`story-${index}`] ? <ChevronUp className="w-5 h-5" /> : <ChevronDown className="w-5 h-5" />}
        </button>
        
        {expandedSections[`story-${index}`] && (
          <div className="mt-4 space-y-4">
            {/* Original Story */}
            <div>
              <h5 className="font-medium text-slate-900 mb-2">Original Story:</h5>
              <p className="text-slate-700 bg-slate-50 p-3 rounded">{story.originalStory}</p>
            </div>

            {/* USQS Scoring */}
            <div>
              <h5 className="font-medium text-slate-900 mb-2">USQS Scoring:</h5>
              <div className="grid grid-cols-2 md:grid-cols-6 gap-3 text-sm">
                <div>Value: <span className={getScoreColor(story.usqsScoring.value, 6)}>{story.usqsScoring.value}/6</span></div>
                <div>Clarity: <span className={getScoreColor(story.usqsScoring.clarity, 6)}>{story.usqsScoring.clarity}/6</span></div>
                <div>Feasibility: <span className={getScoreColor(story.usqsScoring.feasibility, 6)}>{story.usqsScoring.feasibility}/6</span></div>
                <div>Testability: <span className={getScoreColor(story.usqsScoring.testability, 6)}>{story.usqsScoring.testability}/6</span></div>
                <div>Alignment: <span className={getScoreColor(story.usqsScoring.alignment, 6)}>{story.usqsScoring.alignment}/6</span></div>
                <div>Total: <span className={getScoreColor(story.usqsScoring.total, 30)}>{story.usqsScoring.total}/30</span></div>
              </div>
            </div>

            {/* Golden Checklist */}
            <div>
              <h5 className="font-medium text-slate-900 mb-2">INVEST Checklist:</h5>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-sm">
                {Object.entries(story.goldenChecklist).map(([key, item]) => (
                  <div key={key} className="flex items-center space-x-2">
                    {getStatusIcon(item.status)}
                    <span className="capitalize">{key}:</span>
                    <span className="text-slate-600">{item.reasoning}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Refined Story */}
            {story.refinedStory && (
              <div>
                <h5 className="font-medium text-slate-900 mb-2">Refined Story:</h5>
                <p className="text-slate-700 bg-green-50 p-3 rounded mb-2">{story.refinedStory.story}</p>
                <div>
                  <h6 className="font-medium text-slate-800 mb-1">Acceptance Criteria:</h6>
                  <ul className="list-disc list-inside space-y-1 text-sm text-slate-700">
                    {story.refinedStory.acceptanceCriteria.map((ac, idx) => (
                      <li key={idx}>{ac}</li>
                    ))}
                  </ul>
                </div>
              </div>
            )}

            {/* DoR Status */}
            <div className={`p-3 rounded ${story.dorCheck.ready ? 'bg-success-50 border border-success-200' : 'bg-error-50 border border-error-200'}`}>
              <div className="flex items-center space-x-2">
                {story.dorCheck.ready ? <CheckCircle className="w-5 h-5 text-success-600" /> : <XCircle className="w-5 h-5 text-error-600" />}
                <span className="font-medium">{story.dorCheck.ready ? 'Ready for Sprint' : 'Not Ready'}</span>
              </div>
              <p className="text-sm mt-1 text-slate-600">{story.dorCheck.reason}</p>
            </div>
          </div>
        )}
      </div>
    ))}
  </div>
);

// Phase 2 Results Component
const Phase2Results: React.FC<{
  results: Phase2Output;
  expandedSections: { [key: string]: boolean };
  toggleSection: (key: string) => void;
}> = ({ results, expandedSections, toggleSection }) => (
  <div className="space-y-6">
    {/* Summary */}
    <div className="grid grid-cols-2 md:grid-cols-4 gap-4 p-4 bg-slate-50 rounded-lg">
      <div className="text-center">
        <div className="text-2xl font-bold text-slate-900">{results.summary?.totalTestCases || 0}</div>
        <div className="text-sm text-slate-600">Total Test Cases</div>
      </div>
      <div className="text-center">
        <div className="text-2xl font-bold text-error-600">{results.summary?.highPriorityTests || 0}</div>
        <div className="text-sm text-slate-600">High Priority</div>
      </div>
      <div className="text-center">
        <div className="text-2xl font-bold text-warning-600">{results.summary?.mediumPriorityTests || 0}</div>
        <div className="text-sm text-slate-600">Medium Priority</div>
      </div>
      <div className="text-center">
        <div className="text-2xl font-bold text-primary-600">{results.summary?.lowPriorityTests || 0}</div>
        <div className="text-sm text-slate-600">Low Priority</div>
      </div>
    </div>

    {/* Coverage Metrics */}
    <div className="p-4 bg-blue-50 rounded-lg">
      <h4 className="font-medium text-blue-900 mb-3">Coverage Metrics</h4>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-sm">
        <div>Functional: <span className="font-medium">{results.summary?.coverageMetrics?.functionalCoverage || 0}%</span></div>
        <div>Negative: <span className="font-medium">{results.summary?.coverageMetrics?.negativeCoverage || 0}%</span></div>
        <div>Edge Cases: <span className="font-medium">{results.summary?.coverageMetrics?.edgeCaseCoverage || 0}%</span></div>
        <div>Automation Ready: <span className="font-medium">{results.summary?.coverageMetrics?.automationReadiness || 0}%</span></div>
      </div>
    </div>

    {/* Test Cases */}
    <div>
      <h4 className="font-medium text-slate-900 mb-3">Test Cases</h4>
      {results.testCases?.map((testCase, index) => (
        <div key={index} className="border rounded-lg p-4 mb-4">
          <button
            onClick={() => toggleSection(`testcase-${index}`)}
            className="w-full flex justify-between items-center text-left"
          >
            <div className="flex items-center space-x-3">
              <span className={`px-2 py-1 rounded text-sm font-medium ${
                testCase.priority === 'High' ? 'bg-error-100 text-error-800' :
                testCase.priority === 'Medium' ? 'bg-warning-100 text-warning-800' :
                'bg-primary-100 text-primary-800'
              }`}>
                {testCase.priority}
              </span>
              <span className="text-xs bg-slate-100 text-slate-700 px-2 py-1 rounded">{testCase.id}</span>
              <h5 className="font-medium">{testCase.title}</h5>
            </div>
            {expandedSections[`testcase-${index}`] ? <ChevronUp className="w-5 h-5" /> : <ChevronDown className="w-5 h-5" />}
          </button>
          
          {expandedSections[`testcase-${index}`] && (
            <div className="mt-4 space-y-3 text-sm">
              <div>
                <strong>Preconditions:</strong>
                <ul className="list-disc list-inside ml-4 text-slate-700">
                  {testCase.preconditions.map((pc, idx) => <li key={idx}>{pc}</li>)}
                </ul>
              </div>
              <div>
                <strong>Test Steps:</strong>
                <ol className="list-decimal list-inside ml-4 space-y-1">
                  {testCase.testSteps.map((step, idx) => (
                    <li key={idx} className="text-slate-700">
                      {step.action}
                      {step.expectedResult && <span className="text-slate-600"> → {step.expectedResult}</span>}
                    </li>
                  ))}
                </ol>
              </div>
              <div>
                <strong>Expected Result:</strong> <span className="text-slate-700">{testCase.expectedResult}</span>
              </div>
              <div>
                <strong>Automation:</strong> 
                <span className={`ml-2 px-2 py-1 rounded text-xs ${
                  testCase.automatabilityLens === 'Automatable' ? 'bg-success-100 text-success-800' :
                  testCase.automatabilityLens === 'Hard' ? 'bg-warning-100 text-warning-800' :
                  'bg-error-100 text-error-800'
                }`}>
                  {testCase.automatabilityLens}
                </span>
              </div>
            </div>
          )}
        </div>
      ))}
    </div>
  </div>
);

// Phase 3 Results Component  
const Phase3Results: React.FC<{
  results: Phase3Output;
  expandedSections: { [key: string]: boolean };
  toggleSection: (key: string) => void;
}> = ({ results, expandedSections, toggleSection }) => (
  <div className="space-y-6">
    {/* Quality Assessment Banner */}
    {results.qualityAssessment && (
      <div className={`p-4 rounded-lg ${results.qualityAssessment.approved ? 'bg-green-50 border-green-200' : 'bg-yellow-50 border-yellow-200'} border`}>
        <div className="flex items-center justify-between">
          <div>
            <h4 className={`font-medium ${results.qualityAssessment.approved ? 'text-green-900' : 'text-yellow-900'}`}>
              Automation Framework Quality Score: {results.qualityAssessment.score}/100
            </h4>
            <p className={`text-sm ${results.qualityAssessment.approved ? 'text-green-700' : 'text-yellow-700'}`}>
              {results.qualityAssessment.feedback}
            </p>
          </div>
          <div className="text-right">
            <div className={`text-lg font-bold ${results.qualityAssessment.approved ? 'text-green-600' : 'text-yellow-600'}`}>
              {results.qualityAssessment.approved ? '✅ APPROVED' : '⚠️ NEEDS REVIEW'}
            </div>
            <div className="text-xs text-slate-600">Attempts: {results.qualityAssessment.attempts}</div>
          </div>
        </div>
      </div>
    )}

    {/* Executive Summary */}
    <div className="grid grid-cols-2 md:grid-cols-4 gap-4 p-4 bg-slate-50 rounded-lg">
      <div className="text-center">
        <div className="text-2xl font-bold text-slate-900">
          {results.executionSummary?.totalTestFiles || (results.testFiles?.length || 0)}
        </div>
        <div className="text-sm text-slate-600">Test Files</div>
      </div>
      <div className="text-center">
        <div className="text-2xl font-bold text-primary-600">
          {results.executionSummary?.totalPageObjects || (results.pageObjects?.length || 0)}
        </div>
        <div className="text-sm text-slate-600">Page Objects</div>
      </div>
      <div className="text-center">
        <div className="text-2xl font-bold text-success-600">
          {results.coverageAnalysis?.automationPercentage || 0}%
        </div>
        <div className="text-sm text-slate-600">Automation Coverage</div>
      </div>
      <div className="text-center">
        <div className="text-2xl font-bold text-purple-600">
          {results.executionSummary?.estimatedExecutionTime || 'N/A'}
        </div>
        <div className="text-sm text-slate-600">Estimated Runtime</div>
      </div>
    </div>

    {/* Project Information */}
    <div className="p-4 bg-blue-50 rounded-lg">
      <h4 className="font-medium text-blue-900 mb-3">
        {results.projectStructure?.projectName || 'Playwright Automation Framework'}
      </h4>
      <p className="text-sm text-blue-800 mb-3">
        {results.projectStructure?.description || 'Enterprise-grade test automation framework'}
      </p>
      <div className="flex flex-wrap gap-2">
        {(results.projectStructure?.techStack || ['Playwright', 'TypeScript', 'Node.js']).map((tech, idx) => (
          <span key={idx} className="px-2 py-1 bg-blue-100 text-blue-700 text-xs rounded">{tech}</span>
        ))}
      </div>
    </div>

    {/* Coverage Analysis */}
    {results.coverageAnalysis && (
      <div className="p-4 bg-green-50 rounded-lg">
        <h4 className="font-medium text-green-900 mb-3">Coverage Analysis</h4>
        <div className="grid grid-cols-2 md:grid-cols-3 gap-4 text-sm">
          <div>
            <span className="font-medium">User Stories Covered:</span>
            <div className="mt-1">
              {(results.coverageAnalysis.userStoriesCovered || []).map((story, idx) => (
                <span key={idx} className="inline-block px-2 py-1 bg-green-100 text-green-700 text-xs rounded mr-1 mb-1">{story}</span>
              ))}
            </div>
          </div>
          <div>
            <span className="font-medium">Test Cases Mapped:</span>
            <div className="text-lg text-green-700">{results.coverageAnalysis.testCasesMapped || 0}</div>
          </div>
          <div>
            <span className="font-medium">Acceptance Criteria:</span>
            <div className="text-lg text-green-700">{results.coverageAnalysis.acceptanceCriteriaCovered || 0}</div>
          </div>
        </div>
      </div>
    )}

    {/* Project Structure */}
    <div>
      <button
        onClick={() => toggleSection('project-structure')}
        className="w-full flex justify-between items-center text-left p-4 bg-slate-50 rounded-lg hover:bg-slate-100"
      >
        <h4 className="font-medium text-slate-900">Project Structure</h4>
        {expandedSections['project-structure'] ? <ChevronUp className="w-5 h-5" /> : <ChevronDown className="w-5 h-5" />}
      </button>
      
      {expandedSections['project-structure'] && (
        <div className="mt-4 p-4 border rounded-lg">
          <div className="space-y-2 text-sm">
            {(results.projectStructure?.folderStructure || []).map((folder, idx) => (
              <div key={idx} className="flex justify-between items-center">
                <code className="bg-slate-100 px-2 py-1 rounded text-blue-600">
                  {typeof folder === 'string' ? folder : folder.path}
                </code>
                {typeof folder === 'object' && folder.description && (
                  <span className="text-slate-600 text-xs">{folder.description}</span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>

    {/* Test Files */}
    <div>
      <button
        onClick={() => toggleSection('test-files')}
        className="w-full flex justify-between items-center text-left p-4 bg-slate-50 rounded-lg hover:bg-slate-100"
      >
        <h4 className="font-medium text-slate-900">Test Files ({results.testFiles.length})</h4>
        {expandedSections['test-files'] ? <ChevronUp className="w-5 h-5" /> : <ChevronDown className="w-5 h-5" />}
      </button>
      
      {expandedSections['test-files'] && (
        <div className="mt-4 space-y-4">
          {results.testFiles.map((file, index) => (
            <div key={index} className="border rounded-lg p-4">
              <button
                onClick={() => toggleSection(`testfile-${index}`)}
                className="w-full flex justify-between items-center text-left"
              >
                <div className="flex items-center space-x-3">
                  <Code className="w-5 h-5 text-blue-600" />
                  <span className="font-medium">{file.filename}</span>
                  <span className="text-sm text-slate-500">{file.filepath}</span>
                </div>
                {expandedSections[`testfile-${index}`] ? <ChevronUp className="w-5 h-5" /> : <ChevronDown className="w-5 h-5" />}
              </button>
              
              {/* File metadata */}
              <div className="mt-2 flex flex-wrap gap-2 text-xs">
                <span className="text-blue-600">
                  Test Cases: {file.testCasesMapped?.length || 0}
                </span>
                <span className="text-green-600">
                  Stories: {(file.userStoriesCovered || []).join(', ') || 'N/A'}
                </span>
              </div>
              
              {expandedSections[`testfile-${index}`] && (
                <div className="mt-4">
                  <pre className="bg-slate-900 text-green-400 p-4 rounded text-sm overflow-x-auto">
                    <code>{file.content}</code>
                  </pre>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>

    {/* Page Objects */}
    <div>
      <button
        onClick={() => toggleSection('page-objects')}
        className="w-full flex justify-between items-center text-left p-4 bg-slate-50 rounded-lg hover:bg-slate-100"
      >
        <h4 className="font-medium text-slate-900">Page Objects ({results.pageObjects.length})</h4>
        {expandedSections['page-objects'] ? <ChevronUp className="w-5 h-5" /> : <ChevronDown className="w-5 h-5" />}
      </button>
      
      {expandedSections['page-objects'] && (
        <div className="mt-4 space-y-4">
          {results.pageObjects.map((pageObj, index) => (
            <div key={index} className="border rounded-lg p-4">
              <button
                onClick={() => toggleSection(`pageobj-${index}`)}
                className="w-full flex justify-between items-center text-left"
              >
                <div className="flex items-center space-x-3">
                  <FileText className="w-5 h-5 text-purple-600" />
                  <span className="font-medium">{pageObj.filename}</span>
                  <span className="text-sm text-slate-500">{pageObj.filepath}</span>
                </div>
                {expandedSections[`pageobj-${index}`] ? <ChevronUp className="w-5 h-5" /> : <ChevronDown className="w-5 h-5" />}
              </button>
              
              <div className="mt-2 text-xs text-slate-600">
                Pages: {(pageObj.pagesHandled || []).join(', ')}
              </div>
              
              {expandedSections[`pageobj-${index}`] && (
                <div className="mt-4">
                  <pre className="bg-slate-900 text-green-400 p-4 rounded text-sm overflow-x-auto">
                    <code>{pageObj.content}</code>
                  </pre>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>

    {/* Test Data Files */}
    {results.testData && results.testData.length > 0 && (
      <div>
        <button
          onClick={() => toggleSection('test-data')}
          className="w-full flex justify-between items-center text-left p-4 bg-slate-50 rounded-lg hover:bg-slate-100"
        >
          <h4 className="font-medium text-slate-900">Test Data Files ({results.testData.length})</h4>
          {expandedSections['test-data'] ? <ChevronUp className="w-5 h-5" /> : <ChevronDown className="w-5 h-5" />}
        </button>
        
        {expandedSections['test-data'] && (
          <div className="mt-4 space-y-4">
            {results.testData.map((dataFile, index) => (
              <div key={index} className="border rounded-lg p-4">
                <button
                  onClick={() => toggleSection(`testdata-${index}`)}
                  className="w-full flex justify-between items-center text-left"
                >
                  <div className="flex items-center space-x-3">
                    <FileText className="w-5 h-5 text-orange-600" />
                    <span className="font-medium">{dataFile.filename}</span>
                    <span className="text-sm text-slate-500">{dataFile.filepath}</span>
                  </div>
                  {expandedSections[`testdata-${index}`] ? <ChevronUp className="w-5 h-5" /> : <ChevronDown className="w-5 h-5" />}
                </button>
                
                <div className="mt-2 text-xs text-slate-600">
                  Types: {dataFile.dataTypes.join(', ')}
                </div>
                
                {expandedSections[`testdata-${index}`] && (
                  <div className="mt-4">
                    <pre className="bg-slate-900 text-green-400 p-4 rounded text-sm overflow-x-auto">
                      <code>{dataFile.content}</code>
                    </pre>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    )}

    {/* Configuration Files */}
    {results.packageConfiguration && (
      <div>
        <button
          onClick={() => toggleSection('configuration')}
          className="w-full flex justify-between items-center text-left p-4 bg-slate-50 rounded-lg hover:bg-slate-100"
        >
          <h4 className="font-medium text-slate-900">Configuration & Setup</h4>
          {expandedSections['configuration'] ? <ChevronUp className="w-5 h-5" /> : <ChevronDown className="w-5 h-5" />}
        </button>
        
        {expandedSections['configuration'] && (
          <div className="mt-4 space-y-4">
            {results.packageConfiguration.packageJson && (
              <div className="border rounded-lg p-4">
                <h5 className="font-medium text-slate-900 mb-2">package.json</h5>
                <pre className="bg-slate-900 text-green-400 p-4 rounded text-sm overflow-x-auto">
                  <code>{results.packageConfiguration.packageJson}</code>
                </pre>
              </div>
            )}
            
            {results.packageConfiguration.playwrightConfig && (
              <div className="border rounded-lg p-4">
                <h5 className="font-medium text-slate-900 mb-2">playwright.config.ts</h5>
                <pre className="bg-slate-900 text-green-400 p-4 rounded text-sm overflow-x-auto">
                  <code>{results.packageConfiguration.playwrightConfig}</code>
                </pre>
              </div>
            )}

            {results.packageConfiguration.tsConfig && (
              <div className="border rounded-lg p-4">
                <h5 className="font-medium text-slate-900 mb-2">tsconfig.json</h5>
                <pre className="bg-slate-900 text-green-400 p-4 rounded text-sm overflow-x-auto">
                  <code>{results.packageConfiguration.tsConfig}</code>
                </pre>
              </div>
            )}
          </div>
        )}
      </div>
    )}

    {/* Documentation */}
    {results.documentation && results.documentation.length > 0 && (
      <div>
        <button
          onClick={() => toggleSection('documentation')}
          className="w-full flex justify-between items-center text-left p-4 bg-slate-50 rounded-lg hover:bg-slate-100"
        >
          <h4 className="font-medium text-slate-900">Documentation & Setup Guides</h4>
          {expandedSections['documentation'] ? <ChevronUp className="w-5 h-5" /> : <ChevronDown className="w-5 h-5" />}
        </button>
        
        {expandedSections['documentation'] && (
          <div className="mt-4 space-y-4">
            {results.documentation.map((doc, index) => (
              <div key={index} className="border rounded-lg p-4">
                <h5 className="font-medium text-slate-900 mb-2">{doc.filename}</h5>
                <div className="bg-slate-50 p-4 rounded text-sm whitespace-pre-wrap overflow-x-auto">
                  {doc.content}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    )}

    {/* CI/CD Integration */}
    {results.cicdIntegration && (
      <div>
        <button
          onClick={() => toggleSection('cicd')}
          className="w-full flex justify-between items-center text-left p-4 bg-slate-50 rounded-lg hover:bg-slate-100"
        >
          <h4 className="font-medium text-slate-900">CI/CD Integration</h4>
          {expandedSections['cicd'] ? <ChevronUp className="w-5 h-5" /> : <ChevronDown className="w-5 h-5" />}
        </button>
        
        {expandedSections['cicd'] && (
          <div className="mt-4 space-y-4">
            {results.cicdIntegration.githubActions && (
              <div className="border rounded-lg p-4">
                <h5 className="font-medium text-slate-900 mb-2">GitHub Actions Workflow</h5>
                <pre className="bg-slate-900 text-green-400 p-4 rounded text-sm overflow-x-auto">
                  <code>{results.cicdIntegration.githubActions}</code>
                </pre>
              </div>
            )}
            
            {results.cicdIntegration.dockerSupport && (
              <div className="border rounded-lg p-4">
                <h5 className="font-medium text-slate-900 mb-2">Docker Support</h5>
                <pre className="bg-slate-900 text-green-400 p-4 rounded text-sm overflow-x-auto">
                  <code>{results.cicdIntegration.dockerSupport}</code>
                </pre>
              </div>
            )}
          </div>
        )}
      </div>
    )}
  </div>
);