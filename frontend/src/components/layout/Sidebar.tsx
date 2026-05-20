"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ChevronLeft, User, ArrowLeftRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { mainNavItems } from "@/constants/navigation";
import { useAuth } from "@/modules/auth/hooks/use-auth";
import { useSector, SECTORS, SECTOR_ICONS } from "@/modules/sector";
import zensarLogo from "@/assets/zensar_logo_wht.png";

interface SidebarProps {
  isCollapsed: boolean;
  onToggleCollapse: () => void;
  isMobileOpen: boolean;
  onMobileClose: () => void;
}

export function Sidebar({
  isCollapsed,
  onToggleCollapse,
  isMobileOpen,
  onMobileClose,
}: SidebarProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { user } = useAuth();
  const { sector, clearSector } = useSector();

  const isActive = (path: string) => {
    if (path === "/") return pathname === "/";
    return pathname.startsWith(path);
  };

  // Sector-based sidebar theming
  const sectorTheme = sector
    ? {
        bfsi: { bg: "linear-gradient(180deg, #064e3b 0%, #0f291f 100%)", border: "#10b981", accent: "rgba(16,185,129,0.15)", activeAccent: "rgba(16,185,129,0.25)" },
        mcs: { bg: "linear-gradient(180deg, #78350f 0%, #1c1208 100%)", border: "#f59e0b", accent: "rgba(245,158,11,0.15)", activeAccent: "rgba(245,158,11,0.25)" },
        hls: { bg: "linear-gradient(180deg, #881337 0%, #1a0a10 100%)", border: "#f43f5e", accent: "rgba(244,63,94,0.15)", activeAccent: "rgba(244,63,94,0.25)" },
        tmt: { bg: "linear-gradient(180deg, #4c1d95 0%, #140a2e 100%)", border: "#8b5cf6", accent: "rgba(139,92,246,0.15)", activeAccent: "rgba(139,92,246,0.25)" },
      }[sector]
    : null;

  return (
    <>
      {/* Mobile Overlay */}
      {isMobileOpen && (
        <div
          className="fixed inset-0 bg-black/50 z-40 lg:hidden"
          onClick={onMobileClose}
        />
      )}

      {/* Sidebar */}
      <aside
        style={sectorTheme ? { background: sectorTheme.bg, borderColor: `${sectorTheme.border}33` } : undefined}
        className={`
          fixed lg:sticky top-0 left-0 z-50 h-screen
          ${sectorTheme ? '' : 'bg-sidebar'} border-r ${sectorTheme ? '' : 'border-sidebar-border'}
          transition-all duration-300 ease-in-out flex flex-col
          ${isCollapsed ? "w-16" : "w-64"}
          ${isMobileOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"}
        `}
      >
        {/* Logo Section */}
        <div className={`h-16 flex items-center justify-between px-4 border-b ${sectorTheme ? '' : 'border-sidebar-border'}`} style={sectorTheme ? { borderColor: `${sectorTheme.border}33` } : undefined}>
          {!isCollapsed && (
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-full border-2 border-white flex items-center justify-center bg-white/10 shrink-0">
                <Image src={zensarLogo} alt="Zensar" height={18} className="object-contain" />
              </div>
              <div className="flex flex-col">
                <span className={`font-semibold text-sm ${sectorTheme ? 'text-white' : 'text-sidebar-foreground'}`}>
                  ZenseAI.QI
                </span>
                <span className={`text-xs ${sectorTheme ? 'text-white/60' : 'text-sidebar-accent-foreground'}`}>
                  Quality Intelligence
                </span>
              </div>
            </div>
          )}
          <Button
            variant="ghost"
            size="icon"
            className={`hidden lg:flex ${sectorTheme ? 'text-white/70 hover:bg-white/10' : 'text-sidebar-foreground hover:bg-sidebar-accent'}`}
            onClick={onToggleCollapse}
          >
            <ChevronLeft
              className={`w-4 h-4 transition-transform ${isCollapsed ? "rotate-180" : ""}`}
            />
          </Button>
        </div>

        {/* Sector Badge */}
        {sector && (() => {
          const cfg = SECTORS[sector];
          const SIcon = SECTOR_ICONS[sector];
          return (
            <div className="px-3 pt-3">
              <button
                onClick={() => { router.push("/"); clearSector(); }}
                className={`w-full flex items-center gap-2 px-3 py-2 rounded-lg bg-gradient-to-r ${cfg.gradient} text-white text-sm font-medium transition-all hover:opacity-90`}
                title="Switch sector"
              >
                <SIcon className="w-4 h-4 shrink-0" />
                {!isCollapsed && (
                  <>
                    <span className="flex-1 text-left truncate">{cfg.label}</span>
                    <ArrowLeftRight className="w-3.5 h-3.5 opacity-70" />
                  </>
                )}
              </button>
            </div>
          );
        })()}

        {/* Navigation */}
        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {mainNavItems.map((item) => {
            const Icon = item.icon;
            const active = !item.external && isActive(item.path);
            const className = `
              flex items-center gap-3 px-3 py-2.5 rounded-lg
              transition-all duration-200
              ${
                active
                  ? sectorTheme
                    ? "text-white shadow-lg"
                    : "bg-sidebar-primary text-sidebar-primary-foreground shadow-lg shadow-sidebar-primary/20"
                  : sectorTheme
                    ? "text-white/70 hover:text-white hover:bg-white/10"
                    : "text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
              }
              ${isCollapsed ? "justify-center" : ""}
            `;
            const style = active && sectorTheme ? { background: sectorTheme.activeAccent } : !active && sectorTheme ? {} : undefined;

            if (item.external) {
              return (
                <a
                  key={item.path}
                  href={item.path}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={onMobileClose}
                  style={style}
                  className={className}
                >
                  <Icon className="w-5 h-5 flex-shrink-0" />
                  {!isCollapsed && (
                    <span className="text-sm font-medium">{item.label}</span>
                  )}
                </a>
              );
            }

            return (
              <Link
                key={item.path}
                href={item.path}
                onClick={onMobileClose}
                style={style}
                className={className}
              >
                <Icon className="w-5 h-5 flex-shrink-0" />
                {!isCollapsed && (
                  <span className="text-sm font-medium">{item.label}</span>
                )}
              </Link>
            );
          })}
        </nav>

        {/* User Section */}
        <div className="p-3 border-t" style={sectorTheme ? { borderColor: `${sectorTheme.border}33` } : undefined}>
          {!isCollapsed ? (
            <div className="flex items-center gap-3 px-3 py-2 rounded-lg" style={sectorTheme ? { background: sectorTheme.accent } : undefined}>
              <div className="w-8 h-8 rounded-full bg-gradient-to-br from-primary to-accent flex items-center justify-center">
                <User className="w-4 h-4 text-white" />
              </div>
              <div className="flex-1 min-w-0">
                <p className={`text-sm font-medium truncate ${sectorTheme ? 'text-white' : 'text-sidebar-foreground'}`}>
                  {user?.name ?? "User"}
                </p>
                <p className={`text-xs truncate ${sectorTheme ? 'text-white/60' : 'text-sidebar-accent-foreground'}`}>
                  {user?.email ?? ""}
                </p>
              </div>
            </div>
          ) : (
            <div className="flex justify-center">
              <div className="w-8 h-8 rounded-full bg-gradient-to-br from-primary to-accent flex items-center justify-center">
                <User className="w-4 h-4 text-white" />
              </div>
            </div>
          )}
        </div>
      </aside>
    </>
  );
}
