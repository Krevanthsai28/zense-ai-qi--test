"use client";

import Image from "next/image";
import { cn } from "@/lib/utils";
import { SECTOR_LIST, SECTOR_ICONS } from "@/modules/sector";
import { useSector } from "@/modules/sector";
import zensarLogo from "@/assets/loading-zensar-ai.gif";
import zensarLogoStatic from "@/assets/zensar_logo_wht.png";

export function SectorLanding() {
  const { setSector } = useSector();

  const handleSelect = (sectorId: "bfsi" | "mcs" | "hls" | "tmt") => {
    setSector(sectorId);
  };

  return (
    <div className="min-h-screen flex flex-col bg-background">
      {/* Top-left logo bar */}
      <div className="fixed top-0 left-0 z-50 flex items-center gap-3 px-6 py-4">
        <div className="w-9 h-9 rounded-full border-2 border-white/20 flex items-center justify-center bg-gradient-to-br from-violet-600 to-indigo-700 shadow-lg shrink-0">
          <Image src={zensarLogoStatic} alt="Zensar" height={18} className="object-contain" />
        </div>
        <div className="flex flex-col">
          <span className="font-semibold text-sm text-foreground">ZenseAI.QI</span>
          <span className="text-xs text-muted-foreground">Quality Intelligence</span>
        </div>
      </div>

      {/* Main content — centered */}
      <div className="flex-1 flex flex-col items-center justify-center px-4">
      {/* Logo & heading */}
      <div className="text-center space-y-3 mb-12">
        <div className="inline-flex items-center justify-center w-[80px] h-[80px] mb-2">
          <Image
            src={zensarLogo}
            alt="Zensar Logo"
            width={80}
            height={80}
            className="object-contain"
            unoptimized
            loading="eager"
          />
        </div>
        <div className="space-y-1">
          <p className="text-sm font-medium tracking-widest text-muted-foreground uppercase">Zensar</p>
          <h1 className="text-4xl font-bold bg-gradient-to-r from-primary to-secondary bg-clip-text text-transparent">
            ZenseAI.QI
          </h1>
          <p className="text-lg text-muted-foreground">Quality Intelligence</p>
        </div>
        <p className="text-sm text-muted-foreground max-w-2xl mx-auto pt-2">
          Select your industry sector to get started with tailored QI capabilities,
          sample stories, and domain-specific knowledge bases.
        </p>
      </div>

      {/* Sector Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 w-full max-w-5xl">
        {SECTOR_LIST.map((sector) => {
          const Icon = SECTOR_ICONS[sector.id];
          return (
            <button
              key={sector.id}
              type="button"
              onClick={() => handleSelect(sector.id)}
              className="group flex flex-col items-start gap-4 rounded-2xl border border-border bg-card p-6 text-left transition-all hover:border-primary/50 hover:shadow-xl hover:shadow-primary/5 hover:-translate-y-1 focus:outline-none focus:ring-2 focus:ring-primary/50"
            >
              <div
                className={cn(
                  "w-14 h-14 rounded-2xl bg-gradient-to-br flex items-center justify-center shadow-lg transition-transform group-hover:scale-110",
                  sector.gradient,
                )}
              >
                <Icon className="w-7 h-7 text-white" />
              </div>
              <div className="space-y-1.5">
                <h2 className="text-xl font-bold text-foreground">{sector.label}</h2>
                <p className="text-sm font-medium text-muted-foreground">
                  {sector.fullName}
                </p>
                <p className="text-xs text-muted-foreground/80 leading-relaxed">
                  {sector.description}
                </p>
              </div>
              <span className="mt-auto text-xs font-medium text-primary opacity-0 group-hover:opacity-100 transition-opacity">
                Select sector →
              </span>
            </button>
          );
        })}
      </div>
      </div>
    </div>
  );
}
