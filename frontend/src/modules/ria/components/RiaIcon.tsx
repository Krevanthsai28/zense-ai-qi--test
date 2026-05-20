"use client";

/**
 * RIA Icon — Sparkle mark used in sidebar header & message bubbles.
 * Matches the floating trigger button's visual language.
 */
export function RiaIcon({ size = 20 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className="flex-shrink-0"
    >
      {/* Sparkle top-right */}
      <path d="M18 2l.8 2.2L21 5l-2.2.8L18 8l-.8-2.2L15 5l2.2-.8z" fill="white" opacity="0.85"/>
      {/* Head circle */}
      <circle cx="12" cy="13" r="7.5" fill="white" opacity="0.15" stroke="white" strokeWidth="1.5"/>
      {/* Face visor */}
      <path d="M9 11.5c0-1.1.9-2 2-2h2c1.1 0 2 .9 2 2v1c0 1.1-.9 2-2 2h-2c-1.1 0-2-.9-2-2v-1z" fill="white" opacity="0.3"/>
      {/* Eyes */}
      <circle cx="10.5" cy="12" r="0.8" fill="white"/>
      <circle cx="13.5" cy="12" r="0.8" fill="white"/>
      {/* Smile */}
      <path d="M10.5 14.5c.4.6 1 .8 1.5.8s1.1-.2 1.5-.8" stroke="white" strokeWidth="1" strokeLinecap="round" fill="none"/>
      {/* Sparkle bottom-left */}
      <path d="M5 17l.5 1.5L7 19l-1.5.5L5 21l-.5-1.5L3 19l1.5-.5z" fill="white" opacity="0.6"/>
    </svg>
  );
}
