'use client';

import React from 'react';

/* ─────────────────────────────────────────────────────────
   Skeleton primitives — composable, dark-mode-aware
   ───────────────────────────────────────────────────────── */

interface SkeletonProps {
  className?: string;
  /** Render as a circle (avatar/icon placeholders) */
  circle?: boolean;
}

/** A single shimmering placeholder block. */
export const Skeleton: React.FC<SkeletonProps> = ({ className = '', circle = false }) => {
  return (
    <span
      aria-hidden="true"
      className={`
        block animate-pulse
        bg-slate-200/70 dark:bg-slate-700/50
        ${circle ? 'rounded-full' : 'rounded-lg'}
        ${className}
      `}
    />
  );
};

/* ─────────────────────────────────────────────────────────
   Pre-built skeleton compositions
   ───────────────────────────────────────────────────────── */

/** Skeleton for a single agent card (matches zqi-agent-card layout). */
export const AgentCardSkeleton: React.FC = () => (
  <div className="zqi-agent-card !cursor-default" aria-hidden="true">
    <div className="mb-4">
      <Skeleton className="w-11 h-11" circle />
    </div>
    <Skeleton className="h-4 w-3/5 mb-2" />
    <Skeleton className="h-3 w-4/5" />
  </div>
);

/** Skeleton for a card grid — shows `count` agent cards. */
export const CardGridSkeleton: React.FC<{ count?: number; columns?: string }> = ({
  count = 3,
  columns = 'md:grid-cols-2 lg:grid-cols-3',
}) => (
  <div className={`grid grid-cols-1 ${columns} gap-6 mb-12`}>
    {Array.from({ length: count }).map((_, i) => (
      <AgentCardSkeleton key={i} />
    ))}
  </div>
);

/** Full-page skeleton used while the home / launchpad loads. */
export const PageSkeleton: React.FC = () => (
  <div className="min-h-screen p-6 sm:p-10">
    <div className="max-w-5xl mx-auto">
      {/* Title area */}
      <div className="text-center mb-16 space-y-3">
        <Skeleton className="h-10 w-56 mx-auto" />
        <Skeleton className="h-4 w-72 mx-auto" />
        <Skeleton className="h-3 w-48 mx-auto" />
      </div>

      {/* Two launchpad card skeletons */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
        {[0, 1].map((i) => (
          <div key={i} className="zqi-launchpad-card !cursor-default" aria-hidden="true">
            <div className="flex items-center gap-4 mb-5">
              <Skeleton className="w-14 h-14" circle />
              <div className="flex-1 space-y-2">
                <Skeleton className="h-5 w-2/3" />
                <Skeleton className="h-3 w-1/2" />
              </div>
            </div>
            <Skeleton className="h-3 w-full mb-2" />
            <Skeleton className="h-3 w-5/6 mb-6" />
            <div className="flex gap-2">
              <Skeleton className="h-7 w-20 rounded-lg" />
              <Skeleton className="h-7 w-28 rounded-lg" />
              <Skeleton className="h-7 w-20 rounded-lg" />
            </div>
          </div>
        ))}
      </div>
    </div>
  </div>
);

/** Inline skeleton for dashboard header area */
export const DashboardHeaderSkeleton: React.FC = () => (
  <div className="text-center mb-14 space-y-3">
    <Skeleton className="h-10 w-40 mx-auto" />
    <Skeleton className="h-4 w-64 mx-auto" />
  </div>
);

export default Skeleton;
