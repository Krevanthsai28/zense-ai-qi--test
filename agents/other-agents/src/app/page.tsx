'use client';

import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { AlertCircle, Workflow, Bot, ArrowRight, Plus } from 'lucide-react';
import { PageSkeleton } from '@/components/common/Skeleton';
import BrandReveal from '@/components/common/BrandReveal';

export default function Home() {
  const router = useRouter();

  // Check environment setup
  const [envCheck, setEnvCheck] = useState<{ hasApiKey: boolean; loading: boolean }>({
    hasApiKey: false,
    loading: true
  });

  useEffect(() => {
    const checkEnv = async () => {
      // Skip health check if SKIP_HEALTH_CHECK is set or if API key exists
      const skipCheck = process.env.NEXT_PUBLIC_SKIP_HEALTH_CHECK === 'true';
      if (skipCheck) {
        setEnvCheck({ hasApiKey: true, loading: false });
        return;
      }
      
      try {
        const response = await fetch('/api/health');
        setEnvCheck({ hasApiKey: response.ok, loading: false });
      } catch {
        setEnvCheck({ hasApiKey: false, loading: false });
      }
    };
    checkEnv();
  }, []);

  if (envCheck.loading) {
    return (
      <main className="min-h-screen zqi-bg-mesh" role="status" aria-label="Loading ZenseAI.QI">
        <div className="zqi-particles" aria-hidden="true" />
        <div className="relative z-10">
          <PageSkeleton />
        </div>
      </main>
    );
  }

  if (!envCheck.hasApiKey) {
    return (
      <main className="min-h-screen zqi-bg-mesh p-8">
        <div className="max-w-md mx-auto">
          <div className="text-center py-20 zqi-fade-in">
            <div className="mx-auto w-14 h-14 rounded-2xl bg-red-50 dark:bg-red-950/40 flex items-center justify-center ring-1 ring-red-100 dark:ring-red-800/40 mb-5">
              <AlertCircle className="h-7 w-7 text-red-500 dark:text-red-400" />
            </div>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100 mb-2">Almost There</h2>
            <p className="text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
              Configure your LLM API key in <code className="text-xs px-1.5 py-0.5 bg-slate-100 dark:bg-slate-800 rounded font-mono">.env.local</code> to get started.
              Set LLM_PROVIDER to openai, google, or anthropic and add the corresponding API key.
            </p>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen zqi-bg-mesh">
      {/* Floating AI particle dots */}
      <div className="zqi-particles" aria-hidden="true" />

      <div className="relative z-10 p-6 sm:p-10">
        <div className="max-w-5xl mx-auto">
          {/* Header — Cinematic Brand Reveal (auto-plays on load) */}
          <BrandReveal />

          {/* Two navigation cards */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-8 zqi-card-stagger">
            {/* ── End‑to‑End Quality Pipeline Card ── */}
            <div
              role="button"
              tabIndex={0}
              aria-label="Launch End‑to‑End Quality Pipeline — Requirements, Test Design, Automation"
              onClick={() => router.push('/pipeline')}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); router.push('/pipeline'); } }}
              className="zqi-launchpad-card group zqi-fade-in"
              data-agent-color="violet"
            >
              {/* Gradient accent bar */}
              <div className="absolute top-0 inset-x-0 h-1 rounded-t-[var(--radius-card)] bg-gradient-to-r from-indigo-500 via-violet-500 to-purple-500 opacity-80 group-hover:opacity-100 transition-opacity" />

              <div className="flex items-center gap-4 mb-5">
                <div className="zqi-icon-wrap bg-indigo-50/80 dark:bg-indigo-950/40 p-3.5 rounded-2xl ring-1 ring-indigo-200/50 dark:ring-indigo-700/40">
                  <Workflow className="w-7 h-7 text-indigo-600 dark:text-indigo-400" />
                </div>
                <div>
                  <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100 group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors">
                    End‑to‑End Quality Pipeline
                  </h2>
                  <p className="text-sm text-slate-500 dark:text-slate-400">Requirements → Test Design → Automation</p>
                </div>
              </div>

              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed mb-6">
                Orchestrate entire quality lifecycle: Transform requirements into test design, then into automated scripts in one continuous flow.
              </p>

              <p className="text-xs text-slate-400 dark:text-slate-500 mb-6 tracking-wide">3 agents, one pipeline</p>

              <div className="flex items-center gap-1.5 text-sm font-semibold text-indigo-600 dark:text-indigo-400 group-hover:gap-3 transition-all">
                Launch Pipeline <ArrowRight className="w-4 h-4" />
              </div>
            </div>

            {/* ── On‑Demand AI Agents Card ── */}
            <div
              role="button"
              tabIndex={0}
              aria-label="Open On‑Demand AI Agents — run individual AI agents on-demand"
              onClick={() => router.push('/agents')}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); router.push('/agents'); } }}
              className="zqi-launchpad-card group zqi-fade-in"
              data-agent-color="rose"
            >
              {/* Gradient accent bar */}
              <div className="absolute top-0 inset-x-0 h-1 rounded-t-[var(--radius-card)] bg-gradient-to-r from-rose-500 via-pink-500 to-fuchsia-500 opacity-80 group-hover:opacity-100 transition-opacity" />

              <div className="flex items-center gap-4 mb-5">
                <div className="zqi-icon-wrap bg-rose-50/80 dark:bg-rose-950/40 p-3.5 rounded-2xl ring-1 ring-rose-200/50 dark:ring-rose-700/40">
                  <Bot className="w-7 h-7 text-rose-600 dark:text-rose-400" />
                </div>
                <div>
                  <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100 group-hover:text-rose-600 dark:group-hover:text-rose-400 transition-colors">
                    On‑Demand AI Agents
                  </h2>
                  <p className="text-sm text-slate-500 dark:text-slate-400">Pick any agent. Run on-demand.</p>
                </div>
              </div>

              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed mb-6">
                Run any specialized AI agent independently: Generate test cases, build scripts, analyze defects, or forecast risks instantly.
              </p>

              <p className="text-xs text-slate-400 dark:text-slate-500 mb-6 tracking-wide">7 specialized agents</p>

              <div className="flex items-center gap-1.5 text-sm font-semibold text-rose-600 dark:text-rose-400 group-hover:gap-3 transition-all">
                Launch Agent <ArrowRight className="w-4 h-4" />
              </div>
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}