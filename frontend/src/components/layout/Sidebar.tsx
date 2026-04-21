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
        className={`
          fixed lg:sticky top-0 left-0 z-50 h-screen
          bg-sidebar border-r border-sidebar-border
          transition-all duration-300 ease-in-out flex flex-col
          ${isCollapsed ? "w-16" : "w-64"}
          ${isMobileOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"}
        `}
      >
        {/* Logo Section */}
        <div className="h-16 flex items-center justify-between px-4 border-b border-sidebar-border">
          {!isCollapsed && (
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-full border-2 border-white flex items-center justify-center bg-white/10 shrink-0">
                <Image src={zensarLogo} alt="Zensar" height={18} className="object-contain" />
              </div>
              <div className="flex flex-col">
                <span className="text-sidebar-foreground font-semibold text-sm">
                  ZenseAI.QI
                </span>
                <span className="text-sidebar-accent-foreground text-xs">
                  Quality Intelligence
                </span>
              </div>
            </div>
          )}
          <Button
            variant="ghost"
            size="icon"
            className="hidden lg:flex text-sidebar-foreground hover:bg-sidebar-accent"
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
            const active = isActive(item.path);

            return (
              <Link
                key={item.path}
                href={item.path}
                onClick={onMobileClose}
                className={`
                  flex items-center gap-3 px-3 py-2.5 rounded-lg
                  transition-all duration-200
                  ${
                    active
                      ? "bg-sidebar-primary text-sidebar-primary-foreground shadow-lg shadow-sidebar-primary/20"
                      : "text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                  }
                  ${isCollapsed ? "justify-center" : ""}
                `}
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
        <div className="p-3 border-t border-sidebar-border">
          {!isCollapsed ? (
            <div className="flex items-center gap-3 px-3 py-2 rounded-lg bg-sidebar-accent">
              <div className="w-8 h-8 rounded-full bg-gradient-to-br from-primary to-accent flex items-center justify-center">
                <User className="w-4 h-4 text-white" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-sidebar-foreground truncate">
                  {user?.name ?? "User"}
                </p>
                <p className="text-xs text-sidebar-accent-foreground truncate">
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
