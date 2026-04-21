'use client';

/**
 * QBot — Animated mascot SVG for ZenseAI.QI brand reveal.
 *
 * Named groups for GSAP targeting:
 *   #qbot-root        → whole bot (translate/position)
 *   #qbot-body        → torso rectangle
 *   #qbot-head        → head circle + face
 *   #qbot-eye-left    → left eye
 *   #qbot-eye-right   → right eye
 *   #qbot-mouth       → happy arc
 *   #qbot-antenna     → antenna stalk + ball
 *   #qbot-arm-left    → left arm group
 *   #qbot-arm-right   → right arm group (holds hammer)
 *   #qbot-hammer      → hammer head + handle
 *   #qbot-leg-left    → left leg
 *   #qbot-leg-right   → right leg
 */
export default function QBot({ className = '' }: { className?: string }) {
  return (
    <svg
      id="qbot-root"
      className={className}
      viewBox="0 0 80 100"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      style={{ overflow: 'visible' }}
    >
      {/* ── Antenna ── */}
      <g id="qbot-antenna" style={{ transformOrigin: '40px 18px' }}>
        <line x1="40" y1="18" x2="40" y2="8" stroke="#818cf8" strokeWidth="2.5" strokeLinecap="round" />
        <circle cx="40" cy="6" r="3.5" fill="#a78bfa" />
      </g>

      {/* ── Head ── */}
      <g id="qbot-head" style={{ transformOrigin: '40px 30px' }}>
        <rect x="22" y="18" width="36" height="26" rx="10" fill="#6366f1" />
        {/* Eyes */}
        <circle id="qbot-eye-left" cx="33" cy="30" r="3" fill="white" />
        <circle id="qbot-eye-right" cx="47" cy="30" r="3" fill="white" />
        {/* Pupils (for blink / look direction) */}
        <circle className="qbot-pupil-l" cx="34" cy="30" r="1.4" fill="#1e1b4b" />
        <circle className="qbot-pupil-r" cx="48" cy="30" r="1.4" fill="#1e1b4b" />
        {/* Mouth — happy arc */}
        <path
          id="qbot-mouth"
          d="M34 36 Q40 42 46 36"
          stroke="white"
          strokeWidth="1.8"
          strokeLinecap="round"
          fill="none"
        />
      </g>

      {/* ── Body ── */}
      <g id="qbot-body" style={{ transformOrigin: '40px 56px' }}>
        <rect x="26" y="46" width="28" height="22" rx="6" fill="#818cf8" />
        {/* Chest indicator light */}
        <circle cx="40" cy="55" r="2.5" fill="#c4b5fd">
          <animate attributeName="opacity" values="1;0.4;1" dur="2s" repeatCount="indefinite" />
        </circle>
      </g>

      {/* ── Left Arm ── */}
      <g id="qbot-arm-left" style={{ transformOrigin: '26px 50px' }}>
        <rect x="14" y="48" width="12" height="6" rx="3" fill="#a78bfa" />
        {/* Hand */}
        <circle cx="14" cy="51" r="4" fill="#c4b5fd" />
      </g>

      {/* ── Right Arm + Hammer ── */}
      <g id="qbot-arm-right" style={{ transformOrigin: '54px 50px' }}>
        <rect x="54" y="48" width="12" height="6" rx="3" fill="#a78bfa" />
        {/* Hand */}
        <circle cx="66" cy="51" r="4" fill="#c4b5fd" />

        {/* Hammer — grouped separately for swing animation */}
        <g id="qbot-hammer" style={{ transformOrigin: '66px 51px' }}>
          {/* Handle */}
          <rect x="64" y="30" width="4" height="21" rx="2" fill="#fbbf24" />
          {/* Head */}
          <rect x="58" y="24" width="16" height="10" rx="3" fill="#f59e0b" />
          {/* Shine on hammer head */}
          <rect x="60" y="26" width="4" height="6" rx="1.5" fill="#fde68a" opacity="0.6" />
        </g>
      </g>

      {/* ── Left Leg ── */}
      <g id="qbot-leg-left" style={{ transformOrigin: '34px 68px' }}>
        <rect x="30" y="68" width="8" height="14" rx="4" fill="#6366f1" />
        {/* Foot */}
        <ellipse cx="34" cy="84" rx="6" ry="3" fill="#818cf8" />
      </g>

      {/* ── Right Leg ── */}
      <g id="qbot-leg-right" style={{ transformOrigin: '46px 68px' }}>
        <rect x="42" y="68" width="8" height="14" rx="4" fill="#6366f1" />
        {/* Foot */}
        <ellipse cx="46" cy="84" rx="6" ry="3" fill="#818cf8" />
      </g>
    </svg>
  );
}
