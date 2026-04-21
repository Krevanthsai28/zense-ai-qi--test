'use client';

import React from 'react';
import { CheckCircle, Clock, AlertCircle, Loader2 } from 'lucide-react';

interface PhaseProgressProps {
  currentPhase: 1 | 2 | 3;
  phases: {
    phase1: { status: string; completed: boolean };
    phase2: { status: string; completed: boolean };
    phase3: { status: string; completed: boolean };
  };
}

export const PhaseProgress: React.FC<PhaseProgressProps> = ({ currentPhase, phases }) => {
  const getPhaseIcon = (phaseNum: 1 | 2 | 3) => {
    const phase = phases[`phase${phaseNum}` as keyof typeof phases];
    
    if (phase.completed) {
      return <CheckCircle className="w-6 h-6 text-success-600" />;
    }
    
    if (currentPhase === phaseNum && phase.status === 'processing') {
      return <Loader2 className="w-6 h-6 text-primary-600 animate-spin" />;
    }
    
    if (currentPhase === phaseNum) {
      return <Clock className="w-6 h-6 text-warning-600" />;
    }
    
    if (phase.status === 'error') {
      return <AlertCircle className="w-6 h-6 text-error-600" />;
    }
    
    return <div className="w-6 h-6 rounded-full bg-slate-300" />;
  };

  const getPhaseStatus = (phaseNum: 1 | 2 | 3) => {
    const phase = phases[`phase${phaseNum}` as keyof typeof phases];
    
    if (phase.completed) return 'Completed';
    if (currentPhase === phaseNum && phase.status === 'processing') return 'Processing...';
    if (currentPhase === phaseNum) return 'In Progress';
    if (phase.status === 'error') return 'Error';
    return 'Pending';
  };

  const getPhaseTitle = (phaseNum: 1 | 2 | 3) => {
    const titles = {
      1: 'Business Analysis & Story Refinement',
      2: 'Test Case Design & Architecture', 
      3: 'Playwright Test Automation'
    };
    return titles[phaseNum];
  };

  const getPhaseDescription = (phaseNum: 1 | 2 | 3) => {
    const descriptions = {
      1: 'INVEST validation, USQS scoring, story refinement',
      2: 'Test case generation, risk analysis, traceability matrix',
      3: 'Complete Playwright framework with Page Objects'
    };
    return descriptions[phaseNum];
  };

  return (
    <div className="bg-white rounded-lg shadow-md p-6 mb-6">
      <h2 className="text-xl font-semibold text-slate-900 mb-6">Multi-Agent Processing Pipeline</h2>
      
      <div className="space-y-6">
        {[1, 2, 3].map((phaseNum) => {
          const isActive = currentPhase === phaseNum;
          const phase = phases[`phase${phaseNum}` as keyof typeof phases];
          
          return (
            <div key={phaseNum} className={`flex items-start space-x-4 p-4 rounded-lg transition-all ${
              isActive ? 'bg-primary-50 border border-primary-200' : 'bg-slate-50'
            }`}>
              <div className="flex-shrink-0 mt-1">
                {getPhaseIcon(phaseNum as 1 | 2 | 3)}
              </div>
              
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between">
                  <h3 className={`text-lg font-medium ${
                    isActive ? 'text-primary-900' : 'text-slate-900'
                  }`}>
                    Phase {phaseNum}: {getPhaseTitle(phaseNum as 1 | 2 | 3)}
                  </h3>
                  <span className={`px-3 py-1 rounded-full text-sm font-medium ${
                    phase.completed 
                      ? 'bg-success-100 text-success-800'
                      : isActive && phase.status === 'processing'
                      ? 'bg-primary-100 text-primary-800'
                      : isActive
                      ? 'bg-warning-100 text-warning-800'
                      : phase.status === 'error'
                      ? 'bg-error-100 text-error-800'
                      : 'bg-slate-100 text-slate-600'
                  }`}>
                    {getPhaseStatus(phaseNum as 1 | 2 | 3)}
                  </span>
                </div>
                
                <p className="text-slate-600 mt-1">
                  {getPhaseDescription(phaseNum as 1 | 2 | 3)}
                </p>
                
                {isActive && phase.status === 'processing' && (
                  <div className="mt-3">
                    <div className="w-full bg-slate-200 rounded-full h-2">
                      <div className="bg-primary-600 h-2 rounded-full animate-pulse-slow" style={{width: '60%'}}></div>
                    </div>
                    <p className="text-sm text-primary-700 mt-1">AI Agent working...</p>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};