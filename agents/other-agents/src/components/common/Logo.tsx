'use client';

import React from 'react';

interface LogoProps {
  size?: number;
  className?: string;
  /** Show the wordmark text beside the icon */
  showText?: boolean;
}

/**
 * ZenseAI.QI brand logomark — abstract "Q" fused with a neural-network node.
 * Renders as a single inline SVG for crisp scaling at any size.
 */
export const Logo: React.FC<LogoProps> = ({ size = 32, className = '', showText = true }) => {
  return (
    <span className={`inline-flex items-center gap-2.5 select-none ${className}`} aria-label="ZenseAI.QI">
      {/* ── Icon mark ── */}
      <svg
        width={size}
        height={size}
        viewBox="0 0 40 40"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="flex-shrink-0"
      >
        <defs>
          <linearGradient id="zqi-logo-grad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#4338ca" />
            <stop offset="50%" stopColor="#6366f1" />
            <stop offset="100%" stopColor="#8b5cf6" />
          </linearGradient>
          <linearGradient id="zqi-logo-accent" x1="0%" y1="100%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#6366f1" />
            <stop offset="100%" stopColor="#a78bfa" />
          </linearGradient>
        </defs>

        {/* Outer ring — the "Q" circle */}
        <circle
          cx="20"
          cy="18"
          r="14"
          stroke="url(#zqi-logo-grad)"
          strokeWidth="2.8"
          fill="none"
          strokeLinecap="round"
        />

        {/* Q tail — diagonal slash */}
        <line
          x1="27"
          y1="27"
          x2="36"
          y2="38"
          stroke="url(#zqi-logo-accent)"
          strokeWidth="2.8"
          strokeLinecap="round"
        />

        {/* Neural network nodes */}
        <circle cx="20" cy="13" r="2.2" fill="url(#zqi-logo-grad)" />
        <circle cx="14" cy="22" r="2.2" fill="url(#zqi-logo-grad)" />
        <circle cx="26" cy="22" r="2.2" fill="url(#zqi-logo-grad)" />

        {/* Neural edges connecting nodes */}
        <line x1="20" y1="13" x2="14" y2="22" stroke="url(#zqi-logo-accent)" strokeWidth="1.2" strokeLinecap="round" opacity="0.65" />
        <line x1="20" y1="13" x2="26" y2="22" stroke="url(#zqi-logo-accent)" strokeWidth="1.2" strokeLinecap="round" opacity="0.65" />
        <line x1="14" y1="22" x2="26" y2="22" stroke="url(#zqi-logo-accent)" strokeWidth="1.2" strokeLinecap="round" opacity="0.65" />

        {/* Centre "intelligence" dot */}
        <circle cx="20" cy="19" r="1.3" fill="#a78bfa" opacity="0.85" />
      </svg>

      {/* ── Wordmark ── */}
      {showText && (
        <span
          className="text-lg sm:text-xl font-extrabold tracking-tight"
          style={{
            background: 'linear-gradient(135deg, #4338ca, #8b5cf6)',
            WebkitBackgroundClip: 'text',
            WebkitTextFillColor: 'transparent',
          }}
        >
          ZenseAI.QI
        </span>
      )}
    </span>
  );
};

export default Logo;
