'use client';

import React, { useState } from 'react';
import { Session, Phase1Output, PhaseResult } from '@/types';
import { ArrowLeft, CheckCircle2, AlertCircle, Play, Save, Loader2, Download, FileText } from 'lucide-react';
import { useControlPlane } from '@/components/common/ControlPlaneContext';

interface EvaluationPhaseProps {
  session: Session | null;
  setSession: (session: Session | null) => void;
  onBack: () => void;
  error: string | null;
  setError: (error: string | null) => void;
}

export const EvaluationPhase: React.FC<EvaluationPhaseProps> = ({
  session,
  setSession,
  onBack,
  error,
  setError
}) => {
  const [isProcessing, setIsProcessing] = useState(false);
  const [showConfirmation, setShowConfirmation] = useState(false);

  const { resolveEffectiveTemperature, resolveEffectiveModel } = useControlPlane();

  const hasResults = session?.phases?.phase1?.results;
  const isCurrentlyProcessing = session?.phases?.phase1?.status === 'processing';

  const handleStartEvaluation = async () => {
    if (!session) return;

    setError(null);
    setIsProcessing(true);
    setShowConfirmation(false);

    try {
      // Agent 1 = Requirement Intelligence in the registry
      const agentId = 1;
      const effectiveTemperature = resolveEffectiveTemperature(agentId);
      const effectiveModel = resolveEffectiveModel(agentId);

      const response = await fetch('/api/phase1', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: session.id,
          llmConfig: {
            temperature: effectiveTemperature,
            model: effectiveModel,
          },
        })
      });

      const data = await response.json();

      if (!data.success) {
        throw new Error(data.error || 'Phase 1 evaluation failed');
      }

      // Update session with results
      const updatedSession: Session = {
        ...session,
        status: 'completed',
        currentPhase: 2,
        phases: {
          ...session.phases,
          phase1: {
            status: 'completed',
            startTime: new Date(),
            endTime: new Date(),
            results: data.results,
            metadata: data.qualityMetadata
          }
        }
      };

      setSession(updatedSession);
      setIsProcessing(false);

    } catch (error) {
      console.error('Phase 1 error:', error);
      setError(error instanceof Error ? error.message : 'Evaluation failed');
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
      phase: 1,
      results: session?.phases?.phase1?.results,
      timestamp: new Date().toISOString()
    }, null, 2);
    
    const dataBlob = new Blob([dataStr], {type: 'application/json'});
    const url = URL.createObjectURL(dataBlob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `phase1-evaluation-${session?.id}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const renderStoryAnalysis = (story: any, index: number) => {
    return (
      <div key={index} className="bg-white border border-slate-200 rounded-xl p-8 space-y-8 shadow-sm hover:shadow-md transition-shadow duration-200">
        <div className="flex items-start justify-between mb-6">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-full bg-blue-100 flex items-center justify-center text-blue-600 font-semibold text-sm">
              {index + 1}
            </div>
            <h4 className="text-xl font-semibold text-slate-900">User Story {index + 1}</h4>
          </div>
          <div className="flex items-center gap-3">
            <span className={`px-4 py-2 rounded-full text-sm font-semibold shadow-sm ${
              story.usqsScoring?.label === 'Gold' ? 'bg-gradient-to-r from-yellow-400 to-yellow-500 text-yellow-900' :
              story.usqsScoring?.label === 'Silver' ? 'bg-gradient-to-r from-slate-300 to-slate-400 text-slate-800' :
              story.usqsScoring?.label === 'Bronze' ? 'bg-gradient-to-r from-orange-400 to-orange-500 text-orange-900' :
              'bg-gradient-to-r from-red-400 to-red-500 text-red-900'
            }`}>
              🏆 {story.usqsScoring?.label}
            </span>
            <span className="text-2xl font-bold text-slate-600">
              {story.usqsScoring?.total}/30
            </span>
          </div>
        </div>

        {/* Quality Validation Results */}
        {session?.phases?.phase1?.metadata && (
          <div className="bg-gradient-to-r from-indigo-50 to-blue-50 rounded-lg p-6 border border-indigo-100">
            <div className="flex items-center gap-2 mb-4">
              <div className="w-6 h-6 rounded bg-indigo-500 flex items-center justify-center">
                <span className="text-white text-xs font-bold">🎯</span>
              </div>
              <h5 className="font-semibold text-indigo-900">Enterprise Quality Validation</h5>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              <div className="bg-white rounded-lg p-4 border shadow-sm">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-sm font-medium text-slate-600">Quality Score</span>
                  <span className={`px-2 py-1 rounded-full text-xs font-bold ${
                    (session.phases.phase1.metadata.qualityScore || 0) >= 8 ? 'bg-green-100 text-green-800' :
                    (session.phases.phase1.metadata.qualityScore || 0) >= 6 ? 'bg-yellow-100 text-yellow-800' :
                    'bg-red-100 text-red-800'
                  }`}>
                    {session.phases.phase1.metadata.qualityScore || 0}/10
                  </span>
                </div>
                <div className="w-full bg-slate-200 rounded-full h-2">
                  <div className="bg-indigo-500 h-2 rounded-full" style={{width: `${(session.phases.phase1.metadata.qualityScore || 0) * 10}%`}}></div>
                </div>
              </div>
              <div className="bg-white rounded-lg p-4 border shadow-sm">
                <div className="text-sm font-medium text-slate-600 mb-2">Validation Status</div>
                <span className={`px-3 py-1 rounded-full text-xs font-bold ${
                  session.phases.phase1.metadata.qualityPassed ? 'bg-green-100 text-green-800' : 'bg-yellow-100 text-yellow-800'
                }`}>
                  {session.phases.phase1.metadata.qualityPassed ? '✅ PASSED' : '⚠️ IMPROVED'}
                </span>
              </div>
              <div className="bg-white rounded-lg p-4 border shadow-sm">
                <div className="text-sm font-medium text-slate-600 mb-2">AI Refinements</div>
                <span className="text-lg font-bold text-indigo-600">{session.phases.phase1.metadata.improvementIterations || 0}</span>
                <span className="text-xs text-slate-500 ml-1">iterations</span>
              </div>
              <div className="bg-white rounded-lg p-4 border shadow-sm">
                <div className="text-sm font-medium text-slate-600 mb-2">Enhancement</div>
                <span className={`px-2 py-1 rounded-full text-xs font-bold ${
                  (session.phases.phase1.metadata.improvementIterations || 0) > 0 ? 'bg-blue-100 text-blue-800' : 'bg-slate-100 text-slate-600'
                }`}>
                  {(session.phases.phase1.metadata.improvementIterations || 0) > 0 ? '🚀 ENHANCED' : '📋 ORIGINAL'}
                </span>
              </div>
            </div>
          </div>
        )}

        {/* Original Story */}
        <div className="bg-gradient-to-r from-blue-50 to-indigo-50 rounded-lg p-6 border border-blue-100">
          <div className="flex items-center gap-2 mb-4">
            <div className="w-6 h-6 rounded bg-blue-500 flex items-center justify-center">
              <span className="text-white text-xs font-bold">📖</span>
            </div>
            <h5 className="font-semibold text-blue-900">Original Story</h5>
          </div>
          <p className="text-slate-700 leading-relaxed text-base italic bg-white p-4 rounded border">
            "{story.originalStory}"
          </p>
        </div>

        {/* INVEST Checklist - Table View */}
        <div className="bg-gradient-to-r from-green-50 to-emerald-50 rounded-lg p-6 border border-green-100">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <div className="w-6 h-6 rounded bg-green-500 flex items-center justify-center">
                <span className="text-white text-xs font-bold">✅</span>
              </div>
              <h5 className="font-semibold text-green-900">INVEST + Golden Checklist Analysis</h5>
            </div>
            <span className="text-xs font-medium text-green-700 bg-white/60 px-3 py-1 rounded-full border border-green-100">
              Structured enterprise view
            </span>
          </div>

          <div className="overflow-hidden rounded-lg border border-green-100 bg-white shadow-sm">
            <table className="min-w-full divide-y divide-slate-200">
              <thead className="bg-gradient-to-r from-emerald-600 to-green-600">
                <tr>
                  <th scope="col" className="px-4 py-3 text-left text-xs font-semibold text-white uppercase tracking-wider">
                    INVEST Criterion
                  </th>
                  <th scope="col" className="px-4 py-3 text-left text-xs font-semibold text-white uppercase tracking-wider w-28">
                    Status
                  </th>
                  <th scope="col" className="px-4 py-3 text-left text-xs font-semibold text-white uppercase tracking-wider">
                    Enterprise Assessment
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {[
                  { key: 'independent', label: 'Independent' },
                  { key: 'negotiable', label: 'Negotiable' },
                  { key: 'valuable', label: 'Valuable' },
                  { key: 'estimable', label: 'Estimable' },
                  { key: 'small', label: 'Small' },
                  { key: 'testable', label: 'Testable' }
                ].map((criterion) => {
                  const item: any = (story.goldenChecklist || {})[criterion.key] || null;
                  if (!item) return null;

                  const statusColor =
                    item.status === '✅'
                      ? 'bg-green-50 text-green-700 border-green-200'
                      : item.status === '⚠️'
                      ? 'bg-amber-50 text-amber-700 border-amber-200'
                      : 'bg-red-50 text-red-700 border-red-200';

                  return (
                    <tr key={criterion.key} className="hover:bg-slate-50/70 transition-colors">
                      <td className="px-4 py-3 text-sm font-medium text-slate-800">
                        {criterion.label}
                      </td>
                      <td className="px-4 py-3 text-sm">
                        <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border text-xs font-semibold ${statusColor}`}>
                          <span className="text-base leading-none">{item.status}</span>
                          <span>
                            {item.status === '✅' && 'Strong'}
                            {item.status === '⚠️' && 'Needs Attention'}
                            {item.status === '🚩' && 'High Risk'}
                          </span>
                        </span>
                      </td>
                      <td className="px-4 py-3 text-sm text-slate-700 leading-relaxed">
                        {item.reasoning}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <p className="mt-3 text-xs text-slate-600">
            Each row aligns directly with the INVEST framework, making gaps and strengths immediately visible for Product Owners, BAs, and QA leads.
          </p>
        </div>

        {/* USQS Scoring */}
        <div className="bg-purple-50 rounded-lg p-6 border border-purple-100">
          <div className="flex items-center gap-2 mb-6">
            <div className="w-6 h-6 rounded bg-purple-500 flex items-center justify-center">
              <span className="text-white text-xs font-bold">📊</span>
            </div>
            <h5 className="font-semibold text-purple-900">USQS Enterprise Scoring Framework</h5>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {[
              { key: 'value', label: 'Business Value', icon: '💰', score: story.usqsScoring?.value, justification: story.usqsScoring?.valueJustification },
              { key: 'clarity', label: 'Clarity', icon: '🔍', score: story.usqsScoring?.clarity, justification: story.usqsScoring?.clarityJustification },
              { key: 'feasibility', label: 'Feasibility', icon: '⚙️', score: story.usqsScoring?.feasibility, justification: story.usqsScoring?.feasibilityJustification },
              { key: 'testability', label: 'Testability', icon: '🧪', score: story.usqsScoring?.testability, justification: story.usqsScoring?.testabilityJustification },
              { key: 'alignment', label: 'Alignment', icon: '🎯', score: story.usqsScoring?.alignment, justification: story.usqsScoring?.alignmentJustification }
            ].map((criterion) => (
              <div key={criterion.key} className="bg-white rounded-lg p-4 border shadow-sm">
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-2">
                    <span className="text-lg">{criterion.icon}</span>
                    <span className="font-medium text-slate-800">{criterion.label}</span>
                  </div>
                  <div className="flex items-center gap-1">
                    <span className="text-2xl font-bold text-purple-600">{criterion.score}</span>
                    <span className="text-sm text-slate-500">/6</span>
                  </div>
                </div>
                <div className="w-full bg-slate-200 rounded-full h-2 mb-2">
                  <div className="bg-purple-500 h-2 rounded-full" style={{width: `${(criterion.score / 6) * 100}%`}}></div>
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">{criterion.justification || 'Assessment provided'}</p>
              </div>
            ))}
          </div>
        </div>

        {/* Refined Story */}
        {story.refinedStory && (
          <div className="bg-gradient-to-r from-green-50 to-emerald-50 rounded-lg p-6 border border-green-100">
            <div className="flex items-center gap-2 mb-4">
              <div className="w-6 h-6 rounded bg-green-500 flex items-center justify-center">
                <span className="text-white text-xs font-bold">✨</span>
              </div>
              <h5 className="font-semibold text-green-900">Enhanced Story (Enterprise Ready)</h5>
            </div>
            <div className="bg-white p-5 rounded-lg border shadow-sm mb-4">
              <p className="text-slate-800 leading-relaxed text-base font-medium">
                "{story.refinedStory.story}"
              </p>
            </div>
            
            {story.refinedStory.acceptanceCriteria?.length > 0 && (
              <div>
                <h6 className="font-semibold text-green-800 mb-3 flex items-center gap-2">
                  <span className="text-sm">🎯</span>
                  Enhanced Acceptance Criteria (AQSA Compliant)
                </h6>
                <div className="space-y-3">
                  {story.refinedStory.acceptanceCriteria.map((criteria: string, idx: number) => (
                    <div key={idx} className="bg-white p-4 rounded border-l-4 border-green-400 shadow-sm">
                      <div className="flex items-start gap-3">
                        <span className="w-6 h-6 rounded-full bg-green-100 text-green-600 text-xs font-bold flex items-center justify-center mt-0.5">
                          {idx + 1}
                        </span>
                        <p className="text-slate-700 leading-relaxed flex-1">{criteria}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* AQSA & PYSA Findings */}
        {(story.aqsaFindings || story.pysaFindings) && (
          <div className="bg-yellow-50 rounded-lg p-6 border border-yellow-100">
            <div className="flex items-center gap-2 mb-4">
              <div className="w-6 h-6 rounded bg-yellow-500 flex items-center justify-center">
                <span className="text-white text-xs font-bold">🧩</span>
              </div>
              <h5 className="font-semibold text-yellow-900">AQSA & PYSA Framework Analysis</h5>
            </div>
            
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {story.aqsaFindings && (
                <div className="bg-white rounded p-4 border">
                  <h6 className="font-medium text-slate-800 mb-3 flex items-center gap-2">
                    <span>🎯</span> AQSA - Acceptance Quality & Scenario Adequacy
                  </h6>
                  <div className="space-y-2 text-sm">
                    <div><strong>Atomic:</strong> {story.aqsaFindings.atomic}</div>
                    <div><strong>Quantifiable:</strong> {story.aqsaFindings.quantifiable}</div>
                    <div><strong>Scenario-Complete:</strong> {story.aqsaFindings.scenarioComplete}</div>
                    <div><strong>Assertable:</strong> {story.aqsaFindings.assertable}</div>
                  </div>
                </div>
              )}
              
              {story.pysaFindings && (
                <div className="bg-white rounded p-4 border">
                  <h6 className="font-medium text-slate-800 mb-3 flex items-center gap-2">
                    <span>📋</span> PYSA - Persona, Yield, Scope, Assumptions
                  </h6>
                  <div className="space-y-2 text-sm">
                    <div><strong>Persona:</strong> {story.pysaFindings.persona}</div>
                    <div><strong>Yield:</strong> {story.pysaFindings.yield}</div>
                    <div><strong>Scope:</strong> {story.pysaFindings.scope}</div>
                    {story.pysaFindings.assumptions?.length > 0 && (
                      <div>
                        <strong>Assumptions:</strong>
                        <ul className="list-disc list-inside mt-1 space-y-1">
                          {story.pysaFindings.assumptions.map((assumption: string, idx: number) => (
                            <li key={idx} className="text-slate-600">{assumption}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
        
        {/* Definition of Ready */}
        <div className={`flex items-center gap-4 p-4 rounded-lg border-2 ${
          story.dorCheck?.ready 
            ? 'bg-green-50 border-green-200' 
            : 'bg-orange-50 border-orange-200'
        }`}>
          <div className="flex items-center gap-3">
            {story.dorCheck?.ready ? (
              <CheckCircle2 className="w-8 h-8 text-green-500" />
            ) : (
              <AlertCircle className="w-8 h-8 text-orange-500" />
            )}
            <div>
              <span className="text-lg font-semibold">
                Definition of Ready: {story.dorCheck?.ready ? '✅ READY FOR SPRINT' : '⚠️ NEEDS REFINEMENT'}
              </span>
              <p className="text-sm text-slate-600 mt-1">{story.dorCheck?.reason}</p>
            </div>
          </div>
        </div>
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
            <div className="flex gap-2">
              <button
                onClick={downloadResults}
                className="inline-flex items-center px-3 py-2 border border-slate-300 rounded-md text-sm font-medium text-slate-700 bg-white hover:bg-slate-50"
              >
                <Download className="w-4 h-4 mr-2" />
                Download JSON
              </button>
              <button
                onClick={() => {
                  if (!hasResults) return;
                  const dataStr = JSON.stringify({
                    sessionId: session?.id,
                    phase: 1,
                    results: hasResults,
                    timestamp: new Date().toISOString()
                  }, null, 2);
                  const dataBlob = new Blob([dataStr], {type: 'application/json'});
                  const url = URL.createObjectURL(dataBlob);
                  const link = document.createElement('a');
                  link.href = url;
                  link.download = `phase1-evaluation-${session?.id}.json`;
                  link.click();
                  URL.revokeObjectURL(url);
                }}
                className="inline-flex items-center px-3 py-2 bg-indigo-600 text-white rounded-md text-sm font-medium hover:bg-indigo-700"
              >
                <FileText className="w-4 h-4 mr-2" />
                Download HTML Report
              </button>
            </div>
          )}
        </div>

        <div className="bg-white rounded-lg shadow-sm border p-8">
          <h1 className="text-2xl font-bold text-slate-900 mb-2">
            Requirement Evaluation
          </h1>
          <p className="text-slate-600 mb-8">
            AI-powered analysis using INVEST principles, USQS scoring, AQSA & PYSA frameworks to evaluate and refine your user stories.
            <span className="block mt-2 text-sm text-indigo-600 font-medium">
              🚀 Enterprise-grade evaluation supporting up to 5 user stories simultaneously
            </span>
          </p>

          {/* Session Info */}
          {session && (
            <div className="bg-blue-50 rounded-lg p-4 mb-6 border border-blue-200">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="font-medium text-blue-900">{session.name}</h3>
                  <p className="text-sm text-blue-700">
                    {session.input?.userStories?.length} user stories ready for evaluation
                  </p>
                </div>
                <div className="text-sm text-blue-600">
                  Session: {session.id}
                </div>
              </div>
            </div>
          )}

          {/* Confirmation Modal */}
          {showConfirmation && (
            <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
              <div className="bg-white rounded-lg p-6 max-w-md w-full mx-4">
                <h3 className="text-lg font-semibold mb-4">Start User Story Evaluation?</h3>
                <p className="text-slate-600 mb-6">
                  This will analyze your user stories using INVEST principles and USQS scoring. The AI will:
                </p>
                <ul className="list-disc list-inside text-sm text-slate-600 mb-6 space-y-1">
                  <li>Validate against golden checklist</li>
                  <li>Score each story (0-30 points)</li>
                  <li>Provide refinement recommendations</li>
                  <li>Generate improved acceptance criteria</li>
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
                    onClick={handleStartEvaluation}
                    className="flex-1 px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700"
                    disabled={isProcessing}
                  >
                    Yes, Start Evaluation
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* No Results State */}
          {!hasResults && !isProcessing && !isCurrentlyProcessing && (
            <div className="text-center py-12">
              <CheckCircle2 className="w-16 h-16 text-green-500 mx-auto mb-4" />
              <h3 className="text-xl font-semibold text-slate-900 mb-2">
                Ready for Evaluation
              </h3>
              <p className="text-slate-600 mb-6">
                Your user stories are ready to be analyzed by our AI Business Analyst & Quality Analyst.
              </p>
              <button
                onClick={() => setShowConfirmation(true)}
                className="inline-flex items-center px-6 py-3 bg-green-600 text-white rounded-lg font-medium hover:bg-green-700 focus:outline-none focus:ring-2 focus:ring-green-500 focus:ring-offset-2"
              >
                <Play className="w-5 h-5 mr-2" />
                Start Evaluation
              </button>
            </div>
          )}

          {/* Processing State */}
          {(isProcessing || isCurrentlyProcessing) && (
            <div className="text-center py-12">
              <Loader2 className="w-16 h-16 text-blue-500 mx-auto mb-4 animate-spin" />
              <h3 className="text-xl font-semibold text-slate-900 mb-2">
                Analyzing User Stories...
              </h3>
              <p className="text-slate-600">
                AI is evaluating your stories using INVEST principles and USQS scoring framework.
              </p>
            </div>
          )}

          {/* Results State */}
          {hasResults && (
            <div className="space-y-6">
              {/* Summary */}
              <div className="bg-gradient-to-r from-indigo-50 to-blue-50 rounded-xl p-8 border border-indigo-100 shadow-sm">
                <div className="flex items-center gap-3 mb-6">
                  <div className="w-8 h-8 rounded-full bg-indigo-500 flex items-center justify-center">
                    <span className="text-white text-sm font-bold">📈</span>
                  </div>
                  <h3 className="text-2xl font-bold text-indigo-900">Enterprise Evaluation Summary</h3>
                </div>
                
                <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-6">
                  <div className="text-center p-4 bg-white rounded-lg border shadow-sm hover:shadow-md transition-shadow">
                    <div className="text-3xl font-bold text-slate-900 mb-1">{hasResults.summary?.totalStories || 0}</div>
                    <div className="text-sm font-medium text-slate-600">Total Stories</div>
                  </div>
                  <div className="text-center p-4 bg-white rounded-lg border shadow-sm hover:shadow-md transition-shadow">
                    <div className="text-3xl font-bold text-yellow-600 mb-1">{hasResults.summary?.goldStories || 0}</div>
                    <div className="text-sm font-medium text-slate-600">Gold (25-30)</div>
                    <div className="text-xs text-yellow-600">🏆 Sprint Ready</div>
                  </div>
                  <div className="text-center p-4 bg-white rounded-lg border shadow-sm hover:shadow-md transition-shadow">
                    <div className="text-3xl font-bold text-slate-600 mb-1">{hasResults.summary?.silverStories || 0}</div>
                    <div className="text-sm font-medium text-slate-600">Silver (19-24)</div>
                    <div className="text-xs text-slate-600">🥈 Minor Refinement</div>
                  </div>
                  <div className="text-center p-4 bg-white rounded-lg border shadow-sm hover:shadow-md transition-shadow">
                    <div className="text-3xl font-bold text-orange-600 mb-1">{hasResults.summary?.bronzeStories || 0}</div>
                    <div className="text-sm font-medium text-slate-600">Bronze (13-18)</div>
                    <div className="text-xs text-orange-600">🥉 Needs Work</div>
                  </div>
                  <div className="text-center p-4 bg-white rounded-lg border shadow-sm hover:shadow-md transition-shadow">
                    <div className="text-3xl font-bold text-red-600 mb-1">{hasResults.summary?.redStories || 0}</div>
                    <div className="text-sm font-medium text-slate-600">Red (&lt;13)</div>
                    <div className="text-xs text-red-600">⚠️ Rewrite Required</div>
                  </div>
                  <div className="text-center p-4 bg-white rounded-lg border shadow-sm hover:shadow-md transition-shadow">
                    <div className="text-3xl font-bold text-indigo-600 mb-1">
                      {hasResults.summary ? Math.round(
                        (hasResults.summary.goldStories * 25 + 
                         hasResults.summary.silverStories * 21.5 + 
                         hasResults.summary.bronzeStories * 15.5 + 
                         hasResults.summary.redStories * 10) / hasResults.summary.totalStories
                      ) : 0}
                    </div>
                    <div className="text-sm font-medium text-slate-600">Avg Score</div>
                    <div className="text-xs text-indigo-600">📈 {
                      hasResults.summary && hasResults.summary.totalStories > 0 ? 
                        (hasResults.summary.goldStories + hasResults.summary.silverStories) / hasResults.summary.totalStories > 0.7 ? 'Ready' : 'Needs Work'
                        : 'N/A'
                    }</div>
                  </div>
                </div>
              </div>

              {/* Story Analysis */}
              <div className="space-y-6">
                <h3 className="text-lg font-semibold">Detailed Analysis</h3>
                {hasResults.stories?.map((story: any, index: number) => 
                  renderStoryAnalysis(story, index)
                )}
              </div>

              {/* Accept Results */}
              <div className="flex justify-center pt-6 border-t">
                <button
                  onClick={handleAcceptResults}
                  className="inline-flex items-center px-8 py-3 bg-blue-600 text-white rounded-lg font-medium hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2"
                >
                  <Save className="w-5 h-5 mr-2" />
                  Accept & Continue to Test Cases
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};