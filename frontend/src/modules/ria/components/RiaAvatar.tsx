"use client";

/**
 * RIA Avatar — A friendly, professional SVG avatar.
 * Warm violet/indigo tones matching the RIA brand.
 */
export function RiaAvatar({ size = 32 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className="flex-shrink-0"
    >
      {/* Background circle */}
      <circle cx="32" cy="32" r="32" fill="url(#ria-grad)" />

      {/* Face / head */}
      <ellipse cx="32" cy="26" rx="14" ry="15" fill="#FBE8D3" />

      {/* Hair */}
      <path
        d="M18 24c0-9 6-16 14-16s14 7 14 16c0 2-1 3-2 3-1-4-4-8-12-8s-11 4-12 8c-1 0-2-1-2-3z"
        fill="#4A3728"
      />
      {/* Side hair */}
      <path d="M17 26c-1 0-2-1-1.5-3.5C16 19 19 14 24 12c-3 3-5 7-5 12 0 1-1 2-2 2z" fill="#3D2E22" />
      <path d="M47 26c1 0 2-1 1.5-3.5C48 19 45 14 40 12c3 3 5 7 5 12 0 1 1 2 2 2z" fill="#3D2E22" />

      {/* Eyes */}
      <ellipse cx="26.5" cy="27" rx="2" ry="2.2" fill="#2D1B0E" />
      <ellipse cx="37.5" cy="27" rx="2" ry="2.2" fill="#2D1B0E" />
      {/* Eye shine */}
      <circle cx="27.3" cy="26.2" r="0.7" fill="white" />
      <circle cx="38.3" cy="26.2" r="0.7" fill="white" />

      {/* Friendly smile */}
      <path
        d="M27 33c0 0 2.5 3.5 5 3.5s5-3.5 5-3.5"
        stroke="#C47A5A"
        strokeWidth="1.3"
        strokeLinecap="round"
        fill="none"
      />

      {/* Eyebrows */}
      <path d="M23.5 23.5c1-1.5 3-2 4.5-1" stroke="#3D2E22" strokeWidth="1" strokeLinecap="round" fill="none" />
      <path d="M40.5 23.5c-1-1.5-3-2-4.5-1" stroke="#3D2E22" strokeWidth="1" strokeLinecap="round" fill="none" />

      {/* Body / shoulders */}
      <path
        d="M16 54c0-8 7-13 16-13s16 5 16 13"
        fill="url(#ria-body-grad)"
      />
      {/* Collar detail */}
      <path
        d="M28 41.5L32 46l4-4.5"
        stroke="white"
        strokeWidth="0.8"
        strokeLinecap="round"
        fill="none"
        opacity="0.6"
      />

      {/* Subtle sparkle near shoulder — representing AI */}
      <path
        d="M44 45l1-2 1 2 2 1-2 1-1 2-1-2-2-1z"
        fill="white"
        opacity="0.7"
      />

      <defs>
        <linearGradient id="ria-grad" x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse">
          <stop stopColor="#7C3AED" />
          <stop offset="1" stopColor="#4F46E5" />
        </linearGradient>
        <linearGradient id="ria-body-grad" x1="16" y1="41" x2="48" y2="54" gradientUnits="userSpaceOnUse">
          <stop stopColor="#6D28D9" />
          <stop offset="1" stopColor="#4338CA" />
        </linearGradient>
      </defs>
    </svg>
  );
}
