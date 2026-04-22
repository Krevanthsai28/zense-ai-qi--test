"use client";

import type { SectorId } from "@/modules/sector/types";

/* ── Per-sector scene SVG paths (right-side illustration) ── */
const SCENES: Record<SectorId, { scene: string; accent: string }> = {
  bfsi: {
    accent: "#10b981",
    // City skyline with bank columns, chart, dollar signs
    scene: `
      <rect x="520" y="90" width="30" height="170" rx="2" fill="currentColor" opacity=".07"/>
      <rect x="560" y="50" width="24" height="210" rx="2" fill="currentColor" opacity=".09"/>
      <rect x="594" y="70" width="34" height="190" rx="2" fill="currentColor" opacity=".06"/>
      <rect x="640" y="30" width="28" height="230" rx="2" fill="currentColor" opacity=".1"/>
      <rect x="678" y="60" width="22" height="200" rx="2" fill="currentColor" opacity=".07"/>
      <rect x="710" y="100" width="36" height="160" rx="2" fill="currentColor" opacity=".05"/>
      <!-- Bank columns -->
      <rect x="650" y="140" width="5" height="40" rx="1" fill="currentColor" opacity=".15"/>
      <rect x="662" y="140" width="5" height="40" rx="1" fill="currentColor" opacity=".15"/>
      <rect x="674" y="140" width="5" height="40" rx="1" fill="currentColor" opacity=".15"/>
      <rect x="648" y="135" width="34" height="5" rx="1" fill="currentColor" opacity=".15"/>
      <polygon points="665,120 648,135 682,135" fill="currentColor" opacity=".12"/>
      <!-- Chart line -->
      <polyline points="530,200 560,180 590,190 620,160 650,170 680,140 720,120" fill="none" stroke="currentColor" stroke-width="2" opacity=".12"/>
      <circle cx="720" cy="120" r="4" fill="currentColor" opacity=".15"/>
    `,
  },
  mcs: {
    accent: "#f59e0b",
    // Shopping bags, delivery truck, warehouse
    scene: `
      <rect x="540" y="110" width="80" height="100" rx="3" fill="currentColor" opacity=".06"/>
      <rect x="550" y="100" width="60" height="10" rx="2" fill="currentColor" opacity=".08"/>
      <rect x="640" y="80" width="100" height="130" rx="3" fill="currentColor" opacity=".05"/>
      <rect x="650" y="90" width="20" height="30" rx="1" fill="currentColor" opacity=".1"/>
      <rect x="680" y="90" width="20" height="30" rx="1" fill="currentColor" opacity=".1"/>
      <rect x="710" y="90" width="20" height="30" rx="1" fill="currentColor" opacity=".1"/>
      <!-- Truck -->
      <rect x="560" y="180" width="50" height="25" rx="2" fill="currentColor" opacity=".12"/>
      <rect x="610" y="185" width="20" height="20" rx="1" fill="currentColor" opacity=".1"/>
      <circle cx="572" cy="210" r="6" fill="none" stroke="currentColor" stroke-width="1.5" opacity=".15"/>
      <circle cx="598" cy="210" r="6" fill="none" stroke="currentColor" stroke-width="1.5" opacity=".15"/>
      <!-- Shopping bag -->
      <rect x="700" y="160" width="30" height="35" rx="3" fill="currentColor" opacity=".1"/>
      <path d="M708,160 Q715,148 722,160" fill="none" stroke="currentColor" stroke-width="1.5" opacity=".12"/>
      <!-- Barcode -->
      <g opacity=".08" transform="translate(660,150)">
        <rect width="2" height="15"/><rect x="4" width="3" height="15"/><rect x="9" width="1" height="15"/>
        <rect x="12" width="2" height="15"/><rect x="16" width="3" height="15"/><rect x="21" width="1" height="15"/>
      </g>
    `,
  },
  hls: {
    accent: "#f43f5e",
    // Hospital cross, heartbeat, DNA helix, stethoscope
    scene: `
      <!-- Hospital building -->
      <rect x="580" y="60" width="90" height="160" rx="3" fill="currentColor" opacity=".06"/>
      <rect x="610" y="50" width="30" height="15" rx="2" fill="currentColor" opacity=".08"/>
      <!-- Cross -->
      <rect x="616" y="90" width="18" height="6" rx="1" fill="currentColor" opacity=".18"/>
      <rect x="622" y="84" width="6" height="18" rx="1" fill="currentColor" opacity=".18"/>
      <!-- Windows -->
      <g opacity=".08" fill="currentColor">
        <rect x="592" y="120" width="12" height="14" rx="1"/>
        <rect x="612" y="120" width="12" height="14" rx="1"/>
        <rect x="632" y="120" width="12" height="14" rx="1"/>
        <rect x="652" y="120" width="12" height="14" rx="1"/>
        <rect x="592" y="145" width="12" height="14" rx="1"/>
        <rect x="612" y="145" width="12" height="14" rx="1"/>
        <rect x="632" y="145" width="12" height="14" rx="1"/>
        <rect x="652" y="145" width="12" height="14" rx="1"/>
      </g>
      <!-- Heartbeat line -->
      <polyline points="520,180 560,180 575,160 585,200 595,170 605,185 640,185 680,185" fill="none" stroke="currentColor" stroke-width="2" opacity=".14"/>
      <!-- DNA helix -->
      <g opacity=".08" transform="translate(720,70)">
        <path d="M0,0 Q15,15 0,30 Q-15,45 0,60 Q15,75 0,90 Q-15,105 0,120" fill="none" stroke="currentColor" stroke-width="1.5"/>
        <path d="M20,0 Q5,15 20,30 Q35,45 20,60 Q5,75 20,90 Q35,105 20,120" fill="none" stroke="currentColor" stroke-width="1.5"/>
        <line x1="3" y1="15" x2="17" y2="15" stroke="currentColor" stroke-width="1" opacity=".6"/>
        <line x1="3" y1="45" x2="17" y2="45" stroke="currentColor" stroke-width="1" opacity=".6"/>
        <line x1="3" y1="75" x2="17" y2="75" stroke="currentColor" stroke-width="1" opacity=".6"/>
        <line x1="3" y1="105" x2="17" y2="105" stroke="currentColor" stroke-width="1" opacity=".6"/>
      </g>
    `,
  },
  tmt: {
    accent: "#8b5cf6",
    // Server racks, satellite, code brackets, signal waves
    scene: `
      <!-- Server rack -->
      <rect x="560" y="60" width="50" height="160" rx="3" fill="currentColor" opacity=".07"/>
      <rect x="566" y="70" width="38" height="8" rx="1" fill="currentColor" opacity=".1"/>
      <rect x="566" y="84" width="38" height="8" rx="1" fill="currentColor" opacity=".1"/>
      <rect x="566" y="98" width="38" height="8" rx="1" fill="currentColor" opacity=".1"/>
      <circle cx="598" cy="74" r="2" fill="currentColor" opacity=".2"/>
      <circle cx="598" cy="88" r="2" fill="currentColor" opacity=".2"/>
      <circle cx="598" cy="102" r="2" fill="currentColor" opacity=".2"/>
      <!-- Second rack -->
      <rect x="620" y="60" width="50" height="160" rx="3" fill="currentColor" opacity=".06"/>
      <rect x="626" y="70" width="38" height="8" rx="1" fill="currentColor" opacity=".08"/>
      <rect x="626" y="84" width="38" height="8" rx="1" fill="currentColor" opacity=".08"/>
      <rect x="626" y="98" width="38" height="8" rx="1" fill="currentColor" opacity=".08"/>
      <!-- Satellite / signal -->
      <circle cx="720" cy="80" r="20" fill="none" stroke="currentColor" stroke-width="1" opacity=".1"/>
      <circle cx="720" cy="80" r="35" fill="none" stroke="currentColor" stroke-width="0.7" opacity=".06"/>
      <circle cx="720" cy="80" r="50" fill="none" stroke="currentColor" stroke-width="0.5" opacity=".04"/>
      <circle cx="720" cy="80" r="4" fill="currentColor" opacity=".15"/>
      <!-- Code brackets -->
      <g opacity=".1" transform="translate(680,150)">
        <text font-family="monospace" font-size="28" fill="currentColor">&lt;/&gt;</text>
      </g>
      <!-- Connection lines -->
      <line x1="585" y1="130" x2="645" y2="130" stroke="currentColor" stroke-width="1" opacity=".08"/>
      <line x1="585" y1="140" x2="645" y2="140" stroke="currentColor" stroke-width="1" opacity=".08"/>
      <line x1="585" y1="150" x2="645" y2="150" stroke="currentColor" stroke-width="1" opacity=".08"/>
    `,
  },
};

interface Props {
  sector: SectorId;
}

export function SectorHeroBg({ sector }: Props) {
  const { scene, accent } = SCENES[sector];

  return (
    <div className="fixed inset-0 overflow-hidden pointer-events-none z-0" aria-hidden>
      {/* Soft gradient washes */}
      <div
        className="absolute inset-0"
        style={{
          background: `
            radial-gradient(ellipse 60% 40% at 90% 15%, ${accent}0a, transparent),
            radial-gradient(ellipse 50% 30% at 80% 60%, ${accent}08, transparent),
            radial-gradient(ellipse 40% 40% at 70% 90%, ${accent}06, transparent),
            linear-gradient(180deg, ${accent}04 0%, transparent 30%)
          `,
        }}
      />

      {/* Full-page subtle dot grid */}
      <svg className="absolute inset-0 w-full h-full" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <pattern id={`dots-${sector}`} width="24" height="24" patternUnits="userSpaceOnUse">
            <circle cx="1" cy="1" r="0.5" fill={accent} opacity="0.06" />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill={`url(#dots-${sector})`} />
      </svg>

      {/* Sector scene — top-right region */}
      <svg
        className="absolute top-0 right-0 w-[55%] h-[35%]"
        viewBox="0 0 800 260"
        preserveAspectRatio="xMaxYMid meet"
        xmlns="http://www.w3.org/2000/svg"
        style={{ color: accent }}
        dangerouslySetInnerHTML={{ __html: scene }}
      />

      {/* Sector scene — mid-right (repeated, offset & more faded) */}
      <svg
        className="absolute top-[45%] right-0 w-[45%] h-[30%] opacity-50"
        viewBox="0 0 800 260"
        preserveAspectRatio="xMaxYMid meet"
        xmlns="http://www.w3.org/2000/svg"
        style={{ color: accent, transform: "scaleX(-1)" }}
        dangerouslySetInnerHTML={{ __html: scene }}
      />

      {/* Thin accent line running down the right edge */}
      <div
        className="absolute top-0 right-[12%] w-[1px] h-full opacity-[0.06]"
        style={{ background: `linear-gradient(to bottom, transparent 5%, ${accent} 30%, ${accent} 70%, transparent 95%)` }}
      />
      <div
        className="absolute top-0 right-[24%] w-[1px] h-full opacity-[0.03]"
        style={{ background: `linear-gradient(to bottom, transparent 10%, ${accent} 40%, ${accent} 60%, transparent 90%)` }}
      />

      {/* Fade left edge so content stays clean */}
      <div
        className="absolute inset-0"
        style={{
          background: "linear-gradient(to right, var(--color-background) 35%, var(--color-background) 20%, transparent 55%)",
        }}
      />

      {/* Fade bottom so it tapers out */}
      <div
        className="absolute inset-0"
        style={{
          background: "linear-gradient(to top, var(--color-background) 5%, transparent 25%)",
        }}
      />
    </div>
  );
}
