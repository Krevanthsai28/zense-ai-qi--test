'use client';

import { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, FileSearch, GitBranch, Layers, Network, Save, Zap } from 'lucide-react';
import { cn } from '@/lib/utils';

interface GraphBuildProgressProps {
  stage: string;
  percent: number;
}

// Build stages mirroring the actual getKnowledgeGraph() flow in ../api.ts.
// `keys` are matched against the reported stage text; percentRange is the fallback.
const BUILD_STAGES = [
  {
    id: 'fetch',
    keys: ['fetch', 'snapshot'],
    percentRange: [0, 15],
    label: 'Fetch',
    fullLabel: 'Document Collection',
    description: 'Fetching documents & trace links',
    Icon: FileSearch,
    gradient: 'from-blue-500 to-blue-600',
  },
  {
    id: 'rules',
    keys: ['business rule'],
    percentRange: [15, 30],
    label: 'Rules',
    fullLabel: 'Business Rule Selection',
    description: 'Selecting business rules with AI',
    Icon: Layers,
    gradient: 'from-purple-500 to-purple-600',
  },
  {
    id: 'extract',
    keys: ['extract'],
    percentRange: [30, 55],
    label: 'Extract',
    fullLabel: 'Entity Extraction',
    description: 'Extracting entities, capabilities & roles',
    Icon: Network,
    gradient: 'from-blue-600 to-blue-400',
  },
  {
    id: 'map',
    keys: ['mapping', 'linking'],
    percentRange: [55, 85],
    label: 'Map',
    fullLabel: 'Relationship Mapping',
    description: 'Mapping relationships between concepts',
    Icon: GitBranch,
    gradient: 'from-blue-400 to-blue-500',
  },
  {
    id: 'assemble',
    keys: ['dedup', 'assembl', 'saving', 'ready'],
    percentRange: [85, 100],
    label: 'Assemble',
    fullLabel: 'Graph Assembly',
    description: 'Deduplicating & saving the graph',
    Icon: Save,
    gradient: 'from-blue-600 to-blue-500',
  },
];

function getStageIndex(stageText: string, percent: number): number {
  const lower = (stageText || '').toLowerCase();

  for (let i = 0; i < BUILD_STAGES.length; i++) {
    if (BUILD_STAGES[i].keys.some((k) => lower.includes(k))) {
      return i;
    }
  }

  for (let i = 0; i < BUILD_STAGES.length; i++) {
    const [min, max] = BUILD_STAGES[i].percentRange;
    if (percent >= min && percent <= max) {
      return i;
    }
  }

  if (percent >= 90) return BUILD_STAGES.length - 1;
  return 0;
}

export function GraphBuildProgress({ stage, percent }: GraphBuildProgressProps) {
  const targetIndex = getStageIndex(stage, percent);
  const [displayedIndex, setDisplayedIndex] = useState(0);
  const [displayedPercent, setDisplayedPercent] = useState(0);

  // Smooth stage transitions - don't jump stages, animate through them
  useEffect(() => {
    if (targetIndex > displayedIndex) {
      const timer = setTimeout(() => {
        setDisplayedIndex((prev) => Math.min(prev + 1, targetIndex));
      }, 600);
      return () => clearTimeout(timer);
    } else if (targetIndex < displayedIndex) {
      setDisplayedIndex(targetIndex);
    }
  }, [targetIndex, displayedIndex]);

  // Smooth percent animation
  useEffect(() => {
    const diff = percent - displayedPercent;
    if (Math.abs(diff) > 1) {
      const step = diff > 0 ? Math.min(2, diff) : Math.max(-2, diff);
      const timer = setTimeout(() => {
        setDisplayedPercent((prev) => prev + step);
      }, 30);
      return () => clearTimeout(timer);
    } else {
      setDisplayedPercent(percent);
    }
  }, [percent, displayedPercent]);

  const currentIndex = displayedIndex;
  const currentStage = BUILD_STAGES[currentIndex];
  const smoothPercent = Math.round(displayedPercent);

  // Progress through the current stage's percent range
  const stageProgress = useMemo(() => {
    const [min, max] = currentStage.percentRange;
    const range = max - min;
    if (range === 0) return 100;
    return Math.min(100, Math.max(0, ((smoothPercent - min) / range) * 100));
  }, [smoothPercent, currentStage]);

  return (
    <div className="flex flex-col items-center justify-center py-10 px-4 space-y-10 relative min-h-[500px]">
      <div className="relative z-10 flex flex-col items-center space-y-8">
        {/* Large animated icon with percentage ring */}
        <div className="relative">
          <div
            className="absolute inset-0 w-36 h-36 rounded-full border-4 border-transparent border-t-blue-500/40 animate-spin"
            style={{ animationDuration: '3s' }}
          />
          <svg className="w-36 h-36 -rotate-90" viewBox="0 0 100 100">
            <circle cx="50" cy="50" r="45" fill="none" stroke="currentColor" strokeWidth="2" className="text-muted/30" />
            <circle
              cx="50"
              cy="50"
              r="45"
              fill="none"
              stroke="url(#graphBuildProgressGradient)"
              strokeWidth="3"
              strokeLinecap="round"
              strokeDasharray={`${smoothPercent * 2.83} 283`}
            />
            <circle
              cx={50 + 45 * Math.cos((smoothPercent / 100) * 2 * Math.PI)}
              cy={50 + 45 * Math.sin((smoothPercent / 100) * 2 * Math.PI)}
              r="4"
              fill="url(#graphBuildProgressGradient)"
              className="animate-pulse"
            />
            <defs>
              <linearGradient id="graphBuildProgressGradient" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#3b82f6" />
                <stop offset="100%" stopColor="#2563eb" />
              </linearGradient>
            </defs>
          </svg>

          <div className="absolute inset-0 flex items-center justify-center">
            <div
              className={cn(
                'w-20 h-20 rounded-2xl flex items-center justify-center shadow-xl transition-all duration-500',
                'bg-gradient-to-br',
                currentStage.gradient,
              )}
            >
              <currentStage.Icon className="w-9 h-9 text-white" />
            </div>
          </div>
        </div>

        {/* Percentage display */}
        <div className="text-center">
          <div className="text-5xl font-bold bg-gradient-to-r from-blue-500 to-blue-600 bg-clip-text text-transparent tabular-nums">
            {smoothPercent}%
          </div>
          <div className="text-sm text-muted-foreground mt-1">completed</div>
        </div>

        {/* Current stage info */}
        <div className="text-center space-y-2 max-w-2xl px-4">
          <h3 className="text-2xl font-semibold text-foreground tracking-tight">{currentStage.fullLabel}</h3>
          <p className="text-base text-muted-foreground leading-relaxed whitespace-nowrap overflow-hidden text-ellipsis">
            {stage || currentStage.description}
          </p>
        </div>
      </div>

      {/* Pipeline steps */}
      <div className="w-full max-w-3xl relative z-10">
        <div className="flex items-start justify-between gap-1 sm:gap-2">
          {BUILD_STAGES.map((s, i) => {
            const isComplete = i < currentIndex;
            const isCurrent = i === currentIndex;
            const isPending = i > currentIndex;
            const { Icon } = s;

            return (
              <div key={s.id} className="flex-1 flex flex-col items-center relative z-10">
                <div className="relative">
                  <div
                    className={cn(
                      'w-12 h-12 sm:w-14 sm:h-14 rounded-xl flex items-center justify-center transition-all duration-500 border-2',
                      isComplete && 'bg-card border-blue-500 text-blue-500',
                      isCurrent && 'bg-gradient-to-br border-transparent text-white shadow-lg scale-110',
                      isCurrent && s.gradient,
                      isPending && 'bg-card border-muted-foreground/20 text-muted-foreground/40',
                    )}
                  >
                    {isComplete ? (
                      <CheckCircle2 className="w-6 h-6" />
                    ) : (
                      <Icon className={cn('w-5 h-5 sm:w-6 sm:h-6', isCurrent && 'animate-pulse')} />
                    )}
                  </div>

                  {isCurrent && (
                    <div className="absolute -bottom-1 left-1/2 -translate-x-1/2">
                      <div className="w-2 h-2 rounded-full bg-blue-500 animate-bounce" />
                    </div>
                  )}
                </div>

                <span
                  className={cn(
                    'mt-3 text-xs font-medium text-center transition-all duration-300',
                    isComplete && 'text-blue-500',
                    isCurrent && 'text-foreground font-semibold',
                    isPending && 'text-muted-foreground/40',
                  )}
                >
                  {s.label}
                </span>

                {isCurrent && (
                  <div className="w-full mt-2 h-1 bg-muted/50 rounded-full overflow-hidden">
                    <div
                      className={cn('h-full rounded-full transition-all duration-500 bg-gradient-to-r', s.gradient)}
                      style={{ width: `${stageProgress}%` }}
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Connection lines behind step nodes */}
        <div className="absolute top-6 sm:top-7 left-[8%] right-[8%] h-0.5 bg-muted/30 -z-10" />
        <div
          className="absolute top-6 sm:top-7 left-[8%] h-0.5 bg-gradient-to-r from-blue-500 to-blue-600 -z-10 transition-all duration-700"
          style={{ width: `${Math.min(84, (currentIndex / (BUILD_STAGES.length - 1)) * 84)}%` }}
        />
      </div>

      {/* Footer info */}
      <div className="text-center relative z-10">
        <p className="text-sm text-muted-foreground flex items-center justify-center gap-2">
          <Zap className="w-4 h-4 text-amber-500" />
          First build of a project can take a few minutes; cached graphs load instantly
        </p>
      </div>
    </div>
  );
}
