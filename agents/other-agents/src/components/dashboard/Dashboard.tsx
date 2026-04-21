'use client';

import React, { useState, useRef, useEffect } from 'react';
import { AlertCircle, FileText, CheckCircle2, TestTube, Code, Lock, ArrowRight, Loader2, Brain, Bug, Zap, Network } from 'lucide-react';
import { AgentStatusBadge, AgentStatus } from '../common/AgentStatusBadge';
import { useSession } from '../common/SessionContext';
import { RequirementsPhase } from '../agents/requirement-evaluation/RequirementsPhase';
import { EvaluationPhase } from '../agents/requirement-evaluation/EvaluationPhase';
import { TestCasePhase } from '../agents/test-intelligence/TestCasePhase';
import { ScriptsPhase } from '../agents/automation/ScriptsPhase';
import PredictiveIntelligenceAgent from '../agents/predictive-intelligence/PredictiveIntelligenceAgent';
import DefectIntelligenceAgent from '../agents/defect-intelligence/DefectIntelligenceAgent';
import TestCaseOptimizationAgent from '../agents/test-case-optimization/TestCaseOptimizationAgent';
import KnowledgeGraphAgent from '../agents/knowledge-graph/KnowledgeGraphAgent';
import { StandaloneTestIntelligence } from '../agents/test-intelligence/StandaloneTestIntelligence';
import { StandaloneTestAutomation } from '../agents/automation/StandaloneTestAutomation';

interface DashboardProps {
  mode?: 'pipeline' | 'individual';
  onBack?: () => void;
}

type ActivePhase = 'requirements' | 'evaluation' | 'testcases' | 'scripts' | 'predictive' | 'defect' | 'test-case-optimization' | 'knowledge-graph' | 'standalone-testcases' | 'standalone-scripts' | null;

export const Dashboard: React.FC<DashboardProps> = ({ mode, onBack }) => {
  const [activePhase, setActivePhase] = useState<ActivePhase>(null);
  const [agentStatuses, setAgentStatuses] = useState<any[]>([]);
  const [statusLoading, setStatusLoading] = useState<boolean>(false);
  const cardGridRef = useRef<HTMLDivElement>(null);
  
  // Use global session context
  const { session, setSession, error, setError } = useSession();

  // 3D parallax tilt on agent cards (Apple Vision Pro style)
  useEffect(() => {
    let mounted = true;
    const initTilt = async () => {
      try {
        const VanillaTilt = (await import('vanilla-tilt')).default;
        if (!mounted || !cardGridRef.current) return;
        const cards = cardGridRef.current.querySelectorAll('.zqi-agent-card') as NodeListOf<HTMLElement>;
        cards.forEach((card) => {
          VanillaTilt.init(card, {
            max: 8,
            speed: 300,
            glare: true,
            'max-glare': 0.18,
            scale: 1.03,
          });
        });
      } catch { /* vanilla-tilt optional */ }
    };
    if (activePhase === null) initTilt();
    return () => {
      mounted = false;
      if (cardGridRef.current) {
        const cards = cardGridRef.current.querySelectorAll('.zqi-agent-card') as NodeListOf<HTMLElement>;
        cards.forEach((card) => { (card as any).vanillaTilt?.destroy(); });
      }
    };
  }, [activePhase]);

  const handlePhaseClick = (phaseId: string) => {
    setActivePhase(phaseId as ActivePhase);
    setError(null);
  };

  const handleBackToDashboard = () => {
    setActivePhase(null);
  };

  const refreshStatuses = async () => {
    setStatusLoading(true);
    try {
      const agents = [1,2,3,4,5,6,7];
      const results = [] as any[];
      for (const id of agents) {
        const res = await fetch(`/api/agents/${id}/status`);
        const json = await res.json();
        results.push({ id, ...json });
      }
      setAgentStatuses(results);
    } catch (e) {
      // ignore
    } finally {
      setStatusLoading(false);
    }
  };

  React.useEffect(() => { refreshStatuses(); }, []);

  const getCardStatus = (agentId: number): AgentStatus => {
    const s = agentStatuses.find((a) => a.id === agentId);
    if (!s) return 'idle';
    if (s.manifest === 'present' && s.outputCount > 0) return 'done';
    if (s.inputCount > 0 && s.outputCount === 0) return 'running';
    return 'idle';
  };

  // Render active phase component
  if (activePhase === 'requirements') {
    return (
      <div className="zqi-slide-in">
        <RequirementsPhase
          session={session}
          setSession={setSession}
          onBack={handleBackToDashboard}
          error={error}
          setError={setError}
        />
      </div>
    );
  }

  if (activePhase === 'evaluation') {
    return (
      <div className="zqi-slide-in">
        <EvaluationPhase
          session={session}
          setSession={setSession}
          onBack={handleBackToDashboard}
          error={error}
          setError={setError}
        />
      </div>
    );
  }

  if (activePhase === 'testcases') {
    return (
      <div className="zqi-slide-in">
        <TestCasePhase
          session={session}
          setSession={setSession}
          onBack={handleBackToDashboard}
          error={error}
          setError={setError}
        />
      </div>
    );
  }

  if (activePhase === 'scripts') {
    return (
      <div className="zqi-slide-in">
        <ScriptsPhase
          session={session}
          setSession={setSession}
          onBack={handleBackToDashboard}
          error={error}
          setError={setError}
        />
      </div>
    );
  }

  if (activePhase === 'predictive') {
    return (
      <div className="zqi-slide-in min-h-screen p-8">
        <div className="max-w-6xl mx-auto">
          <div className="mb-6">
            <button
              onClick={handleBackToDashboard}
              className="flex items-center text-indigo-600 dark:text-indigo-400 hover:text-indigo-800 dark:hover:text-indigo-300 mb-4"
            >
              <ArrowRight className="h-4 w-4 mr-1 transform rotate-180" />
              Back
            </button>
          </div>
          <PredictiveIntelligenceAgent />
        </div>
      </div>
    );
  }

  if (activePhase === 'defect') {
    return (
      <div className="zqi-slide-in min-h-screen p-8">
        <div className="max-w-6xl mx-auto">
          <div className="mb-6">
            <button
              onClick={handleBackToDashboard}
              className="flex items-center text-indigo-600 dark:text-indigo-400 hover:text-indigo-800 dark:hover:text-indigo-300 mb-4"
            >
              <ArrowRight className="h-4 w-4 mr-1 transform rotate-180" />
              Back
            </button>
          </div>
          <DefectIntelligenceAgent />
        </div>
      </div>
    );
  }

  if (activePhase === 'standalone-testcases') {
    return <div className="zqi-slide-in"><StandaloneTestIntelligence onBack={handleBackToDashboard} /></div>;
  }

  if (activePhase === 'standalone-scripts') {
    return <div className="zqi-slide-in"><StandaloneTestAutomation onBack={handleBackToDashboard} /></div>;
  }

  if (activePhase === 'test-case-optimization') {
    return (
      <div className="zqi-slide-in min-h-screen p-8">
        <div className="max-w-6xl mx-auto">
          <div className="mb-6">
            <button
              onClick={handleBackToDashboard}
              className="flex items-center text-indigo-600 dark:text-indigo-400 hover:text-indigo-800 dark:hover:text-indigo-300 mb-4"
            >
              <ArrowRight className="h-4 w-4 mr-1 transform rotate-180" />
              Back
            </button>
          </div>
          <TestCaseOptimizationAgent />
        </div>
      </div>
    );
  }

  if (activePhase === 'knowledge-graph') {
    return (
      <div className="zqi-slide-in min-h-screen p-8">
        <div className="max-w-6xl mx-auto">
          <div className="mb-6">
            <button
              onClick={handleBackToDashboard}
              className="flex items-center text-indigo-600 dark:text-indigo-400 hover:text-indigo-800 dark:hover:text-indigo-300 mb-4"
            >
              <ArrowRight className="h-4 w-4 mr-1 transform rotate-180" />
              Back
            </button>
          </div>
          <KnowledgeGraphAgent />
        </div>
      </div>
    );
  }

  const modeTitle = mode === 'pipeline' ? 'Pipeline' : mode === 'individual' ? 'Agents' : 'ZenseAI.QI';
  const modeSubtitle = mode === 'pipeline' ? 'Three agents. One workflow.' : mode === 'individual' ? 'Pick an agent. Upload. Get results.' : 'Intelligence That Ships Quality.';
  const modeCaption = mode ? undefined : 'AI Agents. Orchestrated. Autonomous.';

  // Main dashboard view
  return (
    <div className="min-h-screen p-6 sm:p-10">
      <div className="max-w-6xl mx-auto">
        {/* Header */}
        <div className="text-center mb-14 zqi-fade-in">
          <h1 className="zqi-title mb-3">
            {modeTitle}
          </h1>
          <p className="zqi-subtitle max-w-xl mx-auto mb-1.5">
            {modeSubtitle}
          </p>
          {modeCaption && (
            <p className="zqi-caption max-w-lg mx-auto">
              {modeCaption}
            </p>
          )}
        </div>

        {/* Error Display */}
        {error && (
          <div className="mb-8 p-4 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800/40 rounded-xl zqi-fade-in">
            <div className="flex items-start gap-3">
              <AlertCircle className="w-5 h-5 text-red-600 dark:text-red-400 mt-0.5 flex-shrink-0" />
              <p className="text-red-800 dark:text-red-200 text-sm leading-relaxed">{error}</p>
            </div>
          </div>
        )}

        {/* Agent Grid */}
        <div ref={cardGridRef} className="grid gap-6 sm:gap-7 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 mx-auto max-w-7xl">
          {/* Pipeline Agents */}
          {(!mode || mode === 'pipeline') && (
            <>
              {/* Requirement Intelligence Agent */}
              <div
                role="button"
                tabIndex={0}
                aria-label="Open Requirement Intelligence Phase — evaluate and score user requirements"
                onClick={() => handlePhaseClick('evaluation')}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); handlePhaseClick('evaluation'); } }}
                className="zqi-agent-card group zqi-fade-in"
                data-agent-color="cyan"
              >
                <div className="mb-4 flex items-start justify-between">
                  <div className="zqi-icon-wrap bg-cyan-50/80 dark:bg-cyan-950/40 p-2.5 rounded-xl ring-1 ring-cyan-200/50 dark:ring-cyan-700/40 inline-flex">
                    <CheckCircle2 className="w-6 h-6 text-cyan-600" />
                  </div>
                  <AgentStatusBadge status={getCardStatus(1)} />
                </div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 mb-1.5 group-hover:text-cyan-600 transition-colors">Requirement Intelligence Agent</h3>
                <p className="text-slate-500 dark:text-slate-400 text-sm leading-relaxed">Evaluate &amp; score user requirements</p>
              </div>

              {/* Test Intelligence Agent */}
              <div
                role="button"
                tabIndex={0}
                aria-label="Open Test Intelligence Phase — design test cases from requirements"
                onClick={() => handlePhaseClick('testcases')}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); handlePhaseClick('testcases'); } }}
                className="zqi-agent-card group zqi-fade-in"
                data-agent-color="emerald"
              >
                <div className="mb-4 flex items-start justify-between">
                  <div className="zqi-icon-wrap bg-emerald-50/80 dark:bg-emerald-950/40 p-2.5 rounded-xl ring-1 ring-emerald-200/50 dark:ring-emerald-700/40 inline-flex">
                    <TestTube className="w-6 h-6 text-emerald-600" />
                  </div>
                  <AgentStatusBadge status={getCardStatus(2)} />
                </div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 mb-1.5 group-hover:text-emerald-600 transition-colors">Test Intelligence Agent</h3>
                <p className="text-slate-500 dark:text-slate-400 text-sm leading-relaxed">Design test cases from requirements</p>
              </div>

              {/* Test Automation Agent */}
              <div
                role="button"
                tabIndex={0}
                aria-label="Open Test Automation Phase — generate Playwright scripts"
                onClick={() => handlePhaseClick('scripts')}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); handlePhaseClick('scripts'); } }}
                className="zqi-agent-card group zqi-fade-in"
                data-agent-color="amber"
              >
                <div className="mb-4 flex items-start justify-between">
                  <div className="zqi-icon-wrap bg-amber-50/80 dark:bg-amber-950/40 p-2.5 rounded-xl ring-1 ring-amber-200/50 dark:ring-amber-700/40 inline-flex">
                    <Code className="w-6 h-6 text-amber-600" />
                  </div>
                  <AgentStatusBadge status={getCardStatus(3)} />
                </div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 mb-1.5 group-hover:text-amber-600 transition-colors">Test Automation Agent</h3>
                <p className="text-slate-500 dark:text-slate-400 text-sm leading-relaxed">Build Playwright scripts automatically</p>
              </div>
            </>
          )}

          {/* Individual Agents */}
          {(!mode || mode === 'individual') && (
            <>
              {/* Standalone Test Intelligence Agent */}
              <div
                role="button"
                tabIndex={0}
                aria-label="Open Test Intelligence Agent — upload user stories and generate test cases"
                onClick={() => handlePhaseClick('standalone-testcases')}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); handlePhaseClick('standalone-testcases'); } }}
                className="zqi-agent-card group zqi-fade-in"
                data-agent-color="violet"
              >
                <div className="mb-4">
                  <div className="zqi-icon-wrap bg-violet-50/80 dark:bg-violet-950/40 p-2.5 rounded-xl ring-1 ring-violet-200/50 dark:ring-violet-700/40 inline-flex">
                    <TestTube className="w-6 h-6 text-violet-600" />
                  </div>
                </div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 mb-1.5 group-hover:text-violet-600 transition-colors">Test Intelligence Agent</h3>
                <p className="text-slate-500 dark:text-slate-400 text-sm leading-relaxed">Upload user stories &amp; generate test cases</p>
              </div>

              {/* Standalone Test Automation Agent */}
              <div
                role="button"
                tabIndex={0}
                aria-label="Open Test Automation Agent — upload test cases and generate Playwright scripts"
                onClick={() => handlePhaseClick('standalone-scripts')}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); handlePhaseClick('standalone-scripts'); } }}
                className="zqi-agent-card group zqi-fade-in"
                data-agent-color="sky"
              >
                <div className="mb-4">
                  <div className="zqi-icon-wrap bg-sky-50/80 dark:bg-sky-950/40 p-2.5 rounded-xl ring-1 ring-sky-200/50 dark:ring-sky-700/40 inline-flex">
                    <Code className="w-6 h-6 text-sky-600" />
                  </div>
                </div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 mb-1.5 group-hover:text-sky-600 transition-colors">Test Automation Agent</h3>
                <p className="text-slate-500 dark:text-slate-400 text-sm leading-relaxed">Upload test cases &amp; generate scripts</p>
              </div>

              {/* Defect Intelligence Agent */}
              <div
                role="button"
                tabIndex={0}
                aria-label="Open Defect Intelligence Agent — analyze defects and find root causes"
                onClick={() => handlePhaseClick('defect')}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); handlePhaseClick('defect'); } }}
                className="zqi-agent-card group zqi-fade-in"
                data-agent-color="rose"
              >
                <div className="mb-4">
                  <div className="zqi-icon-wrap bg-rose-50/80 dark:bg-rose-950/40 p-2.5 rounded-xl ring-1 ring-rose-200/50 dark:ring-rose-700/40 inline-flex">
                    <Bug className="w-6 h-6 text-rose-600" />
                  </div>
                </div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 mb-1.5 group-hover:text-rose-600 transition-colors">Defect Intelligence Agent</h3>
                <p className="text-slate-500 dark:text-slate-400 text-sm leading-relaxed">Analyze defects &amp; find root causes</p>
              </div>

              {/* Predictive Intelligence Agent */}
              <div
                role="button"
                tabIndex={0}
                aria-label="Open Predictive Intelligence Agent — forecast quality risks and optimize testing strategies"
                onClick={() => setActivePhase('predictive')}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setActivePhase('predictive'); } }}
                className="zqi-agent-card group zqi-fade-in"
                data-agent-color="indigo"
              >
                <div className="mb-4">
                  <div className="zqi-icon-wrap bg-indigo-50/80 dark:bg-indigo-950/40 p-2.5 rounded-xl ring-1 ring-indigo-200/50 dark:ring-indigo-700/40 inline-flex">
                    <Brain className="w-6 h-6 text-indigo-600" />
                  </div>
                </div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 mb-1.5 group-hover:text-indigo-600 transition-colors">Predictive Intelligence Agent</h3>
                <p className="text-slate-500 dark:text-slate-400 text-sm leading-relaxed">Forecast quality risks before they ship</p>
              </div>

              {/* Placeholder for future agents */}
              <div
                role="button"
                tabIndex={0}
                aria-label="Open Test Case Optimization Agent — optimize test suites and remove redundancy"
                onClick={() => handlePhaseClick('test-case-optimization')}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); handlePhaseClick('test-case-optimization'); } }}
                className="zqi-agent-card group zqi-fade-in"
                data-agent-color="orange"
              >
                <div className="mb-4">
                  <div className="zqi-icon-wrap bg-orange-50/80 dark:bg-orange-950/40 p-2.5 rounded-xl ring-1 ring-orange-200/50 dark:ring-orange-700/40 inline-flex">
                    <Zap className="w-6 h-6 text-orange-600" />
                  </div>
                </div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 mb-1.5 group-hover:text-orange-600 transition-colors">Test Case Optimization Agent</h3>
                <p className="text-slate-500 dark:text-slate-400 text-sm leading-relaxed">Optimize test suites &amp; remove redundancy</p>
              </div>

              {/* Knowledge Graph Agent */}
              <div
                role="button"
                tabIndex={0}
                aria-label="Open Knowledge Graph Agent — transform documentation into structured knowledge"
                onClick={() => handlePhaseClick('knowledge-graph')}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); handlePhaseClick('knowledge-graph'); } }}
                className="zqi-agent-card group zqi-fade-in"
                data-agent-color="cyan"
              >
                <div className="mb-4">
                  <div className="zqi-icon-wrap bg-cyan-50/80 dark:bg-cyan-950/40 p-2.5 rounded-xl ring-1 ring-cyan-200/50 dark:ring-cyan-700/40 inline-flex">
                    <Network className="w-6 h-6 text-cyan-600" />
                  </div>
                </div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 mb-1.5 group-hover:text-cyan-600 transition-colors">Knowledge Graph Agent</h3>
                <p className="text-slate-500 dark:text-slate-400 text-sm leading-relaxed">Transform docs into visual knowledge maps</p>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
