'use client';

import React from 'react';
import { Loader2, CheckCircle2, Circle } from 'lucide-react';

export type AgentStatus = 'idle' | 'running' | 'done' | 'error';

interface AgentStatusBadgeProps {
  status: AgentStatus;
  className?: string;
}

const statusConfig: Record<AgentStatus, {
  label: string;
  dotClass: string;
  textClass: string;
  bgClass: string;
  Icon: React.FC<{ className?: string }>;
}> = {
  idle: {
    label: 'Idle',
    dotClass: 'bg-slate-400 dark:bg-slate-500',
    textClass: 'text-slate-500 dark:text-slate-400',
    bgClass: 'bg-slate-50 dark:bg-slate-800/60 ring-slate-200/60 dark:ring-slate-700/40',
    Icon: ({ className }) => <Circle className={className} />,
  },
  running: {
    label: 'Running',
    dotClass: 'bg-indigo-500 dark:bg-indigo-400 animate-pulse',
    textClass: 'text-indigo-600 dark:text-indigo-400',
    bgClass: 'bg-indigo-50 dark:bg-indigo-950/40 ring-indigo-200/60 dark:ring-indigo-700/40',
    Icon: ({ className }) => <Loader2 className={`${className} animate-spin`} />,
  },
  done: {
    label: 'Complete',
    dotClass: 'bg-emerald-500 dark:bg-emerald-400',
    textClass: 'text-emerald-600 dark:text-emerald-400',
    bgClass: 'bg-emerald-50 dark:bg-emerald-950/40 ring-emerald-200/60 dark:ring-emerald-700/40',
    Icon: ({ className }) => <CheckCircle2 className={className} />,
  },
  error: {
    label: 'Error',
    dotClass: 'bg-red-500 dark:bg-red-400',
    textClass: 'text-red-600 dark:text-red-400',
    bgClass: 'bg-red-50 dark:bg-red-950/40 ring-red-200/60 dark:ring-red-700/40',
    Icon: ({ className }) => <Circle className={className} />,
  },
};

/**
 * Small pill badge showing current agent state.
 * Includes a pulsing dot for the "running" state with screen-reader text.
 */
export const AgentStatusBadge: React.FC<AgentStatusBadgeProps> = ({ status, className = '' }) => {
  const config = statusConfig[status];

  return (
    <span
      className={`
        inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-semibold
        ring-1 select-none
        ${config.bgClass} ${config.textClass}
        ${className}
      `}
      aria-label={`Agent status: ${config.label}`}
    >
      {/* Pulsing dot */}
      <span
        className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${config.dotClass}`}
        aria-hidden="true"
      />
      {config.label}
    </span>
  );
};

export default AgentStatusBadge;
