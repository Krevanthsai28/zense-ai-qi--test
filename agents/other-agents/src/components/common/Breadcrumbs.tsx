'use client';

import React from 'react';
import { usePathname } from 'next/navigation';
import Link from 'next/link';
import { ChevronRight, Home } from 'lucide-react';

/** Map route segments to human-readable labels */
const segmentLabels: Record<string, string> = {
  pipeline: 'Pipeline',
  agents: 'Agents',
};

/**
 * Breadcrumb bar — renders automatically from the current Next.js pathname.
 * Hidden on the root `/` page. Shows Home icon → segment chain on sub-routes.
 */
export const Breadcrumbs: React.FC = () => {
  const pathname = usePathname();

  // Don't render on root
  if (!pathname || pathname === '/') return null;

  const segments = pathname.split('/').filter(Boolean);

  const crumbs = segments.map((seg, i) => {
    const href = '/' + segments.slice(0, i + 1).join('/');
    const label = segmentLabels[seg] || seg.charAt(0).toUpperCase() + seg.slice(1).replace(/-/g, ' ');
    const isLast = i === segments.length - 1;
    return { href, label, isLast };
  });

  return (
    <nav
      aria-label="Breadcrumb"
      className="flex items-center gap-1.5 text-sm mb-1 zqi-fade-in"
    >
      <Link
        href="/"
        className="inline-flex items-center gap-1 text-slate-400 dark:text-slate-500 hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors"
      >
        <Home className="w-3.5 h-3.5" />
        <span className="sr-only">Home</span>
      </Link>

      {crumbs.map(({ href, label, isLast }) => (
        <React.Fragment key={href}>
          <ChevronRight className="w-3 h-3 text-slate-300 dark:text-slate-600 flex-shrink-0" aria-hidden="true" />
          {isLast ? (
            <span className="font-medium text-slate-700 dark:text-slate-200 truncate max-w-[180px]" aria-current="page">
              {label}
            </span>
          ) : (
            <Link
              href={href}
              className="text-slate-400 dark:text-slate-500 hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors truncate max-w-[180px]"
            >
              {label}
            </Link>
          )}
        </React.Fragment>
      ))}
    </nav>
  );
};

export default Breadcrumbs;
