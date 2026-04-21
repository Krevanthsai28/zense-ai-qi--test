'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Dashboard } from '@/components/dashboard/Dashboard';
import PipelineBuilder from '@/components/pipeline/PipelineBuilder';

export default function PipelinePage() {
  const router = useRouter();
  const [showBuilder, setShowBuilder] = useState<boolean>(false);

  return (
    <main className="min-h-screen zqi-bg-mesh">
      <div className="zqi-particles" aria-hidden="true" />

      <div className="p-4 relative z-10">
        <div className="flex justify-end mb-2">
          <button onClick={() => setShowBuilder(v => !v)} className="zqi-btn zqi-btn-ghost text-xs">
            {showBuilder ? 'Done Configuring' : 'Configure Pipeline'}
          </button>
        </div>
        {showBuilder && (
          <div className="max-w-6xl mx-auto mb-6 zqi-fade-in">
            <PipelineBuilder />
          </div>
        )}
      </div>

      <div className="relative z-10">
        <Dashboard
          mode="pipeline"
          onBack={() => router.push('/')}
        />
      </div>
    </main>
  );
}
