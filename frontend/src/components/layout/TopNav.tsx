"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Bell, Menu, User, Settings, LogOut, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useAuth } from "@/modules/auth/hooks/use-auth";
import { mainNavItems } from "@/constants/navigation";
import { useSector, SECTORS, SECTOR_ICONS } from "@/modules/sector";
import { useRia, RiaIcon } from "@/modules/ria";
import { cn } from "@/lib/utils";

interface TopNavProps {
  onMobileMenuToggle: () => void;
}

export function TopNav({ onMobileMenuToggle }: TopNavProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { logout } = useAuth();
  const { sector, clearSector } = useSector();
  const { isOpen: riaOpen, setIsOpen: setRiaOpen, hasSuggestion } = useRia();

  const getPageTitle = () => {
    if (pathname === "/") return "QI Foundry";
    const currentNav = mainNavItems.find((item) =>
      item.path !== "/" ? pathname.startsWith(item.path) : false,
    );
    return currentNav?.label ?? "Dashboard";
  };

  const sectorCfg = sector ? SECTORS[sector] : null;
  const SectorIcon = sector ? SECTOR_ICONS[sector] : null;

  return (
    <div className="flex flex-col shrink-0">
      {/* Gradient accent line */}
      {sectorCfg && (
        <div className={cn("h-1 w-full bg-gradient-to-r", sectorCfg.gradient)} />
      )}

      <header className="h-16 border-b border-border bg-card px-4 lg:px-6 flex items-center justify-between">
        <div className="flex items-center gap-4">
          <Button
            variant="ghost"
            size="icon"
            className="lg:hidden"
            onClick={onMobileMenuToggle}
          >
            <Menu className="w-5 h-5" />
          </Button>
          <div>
            <h1 className="text-lg font-semibold text-foreground">
              {getPageTitle()}
            </h1>
            <p className="text-xs text-muted-foreground">
              AI-Powered Quality Intelligence Platform
            </p>
          </div>

          {/* Sector badge — only on agent/inner pages, not homepage */}
          {sectorCfg && SectorIcon && pathname !== "/" && (
            <div className={cn("flex items-center gap-2 ml-2 px-3 py-1.5 rounded-full bg-gradient-to-r text-white text-sm font-medium shadow-sm", sectorCfg.gradient)}>
              <SectorIcon className="w-4 h-4" />
              <span>{sectorCfg.label}</span>
              <span className="opacity-75 text-xs">— {sectorCfg.fullName}</span>
            </div>
          )}

        </div>

      <div className="flex items-center gap-2">
        {/* ─────────────────────────────────────────────────────────────
            ZenRia launcher — modern AI-signature design.

            Visual ingredients (2026 "AI assistant" pattern):
             • Animated conic-gradient ring (rotating, the AI signature)
             • Glassmorphism background (frosted, semi-transparent)
             • Breathing gradient halo behind the avatar (AI alive cue)
             • Shimmer sweep across "Ask anything…" placeholder
             • Sparkle icon on the right
             • ⌘K keyboard hint on lg+
            Resembles the launchers in Vercel v0 / ChatGPT / Notion AI.
           ───────────────────────────────────────────────────────────── */}
        {sectorCfg && !riaOpen && (
          <button
            type="button"
            onClick={() => setRiaOpen(true)}
            title="Ask ZenRia (⌘⇧K)"
            className={cn(
              "ria-ai-ring group relative hidden md:flex items-center gap-2.5 h-10 pl-1.5 pr-3 rounded-full",
              "bg-background/70 backdrop-blur-md border border-transparent",
              "shadow-[0_2px_12px_-2px_rgba(99,102,241,0.25)]",
              "hover:shadow-[0_4px_20px_-2px_rgba(139,92,246,0.4)]",
              "transition-shadow duration-300",
            )}
          >
            {/* Brand avatar with breathing halo */}
            <span className="relative flex items-center justify-center w-8 h-8">
              {/* Pulsing color halo */}
              <span
                className={cn(
                  "absolute inset-0 rounded-full bg-gradient-to-br blur-md ria-breathe",
                  sectorCfg.gradient,
                )}
              />
              {/* Solid avatar */}
              <span
                className={cn(
                  "relative flex items-center justify-center w-8 h-8 rounded-full bg-gradient-to-br shadow-sm ring-1 ring-white/30",
                  sectorCfg.gradient,
                )}
              >
                <RiaIcon size={18} />
              </span>
              {hasSuggestion && (
                <span className="absolute -top-0.5 -right-0.5 flex items-center justify-center">
                  <span className="absolute w-3 h-3 bg-amber-400 rounded-full animate-ping opacity-70" />
                  <span className="relative w-2 h-2 bg-amber-400 rounded-full border-2 border-background" />
                </span>
              )}
            </span>

            {/* Placeholder text with shimmer */}
            <span className="flex flex-col items-start leading-none">
              <span className="text-[10px] uppercase tracking-wider text-muted-foreground/70 font-medium">
                AI Assistant
              </span>
              <span className="ria-shimmer-text text-sm font-medium">
                Ask ZenRia<span className="hidden lg:inline"> anything…</span>
              </span>
            </span>

            {/* Sparkle + kbd hint */}
            <span className="flex items-center gap-1.5 ml-1">
              <Sparkles className="w-3.5 h-3.5 text-violet-500" />
              <kbd className="hidden lg:inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border bg-background/80 text-[10px] font-mono text-muted-foreground">
                <span className="text-sm leading-none">⌘</span>K
              </kbd>
            </span>
          </button>
        )}

        {/* Compact icon-only variant on small screens */}
        {sectorCfg && !riaOpen && (
          <button
            type="button"
            onClick={() => setRiaOpen(true)}
            title="Ask ZenRia"
            className="ria-ai-ring md:hidden relative w-10 h-10 rounded-full flex items-center justify-center bg-background"
          >
            <span
              className={cn(
                "absolute inset-1 rounded-full bg-gradient-to-br blur-sm ria-breathe",
                sectorCfg.gradient,
              )}
            />
            <span
              className={cn(
                "relative w-8 h-8 rounded-full bg-gradient-to-br flex items-center justify-center ring-1 ring-white/30",
                sectorCfg.gradient,
              )}
            >
              <RiaIcon size={18} />
            </span>
            {hasSuggestion && (
              <span className="absolute -top-0.5 -right-0.5 flex items-center justify-center">
                <span className="absolute w-3 h-3 bg-amber-400 rounded-full animate-ping opacity-70" />
                <span className="relative w-2 h-2 bg-amber-400 rounded-full border-2 border-background" />
              </span>
            )}
          </button>
        )}

        {/* Active state — minimal "ZenRia is open" indicator */}
        {sectorCfg && riaOpen && (
          <button
            type="button"
            onClick={() => setRiaOpen(false)}
            title="Close ZenRia"
            className="flex items-center gap-2 h-10 px-3 rounded-full bg-gradient-to-r from-violet-500/10 to-fuchsia-500/10 border border-violet-500/20 hover:from-violet-500/20 hover:to-fuchsia-500/20 transition-colors"
          >
            <span className={cn("relative w-6 h-6 rounded-full bg-gradient-to-br flex items-center justify-center ring-1 ring-white/30", sectorCfg.gradient)}>
              <RiaIcon size={14} />
            </span>
            <span className="text-xs font-semibold bg-gradient-to-r from-violet-600 to-fuchsia-600 bg-clip-text text-transparent">
              ZenRia active
            </span>
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
          </button>
        )}

        <Button variant="ghost" size="icon" className="relative">
          <Bell className="w-5 h-5" />
          <Badge className="absolute -top-1 -right-1 h-5 w-5 flex items-center justify-center p-0 bg-destructive text-destructive-foreground text-xs">
            3
          </Badge>
        </Button>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon">
              <div className="w-8 h-8 rounded-full bg-gradient-to-br from-primary to-secondary flex items-center justify-center">
                <User className="w-4 h-4 text-white" />
              </div>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuLabel>My Account</DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem asChild>
              <Link href="/profile" className="cursor-pointer">
                <User className="mr-2 h-4 w-4" />
                Profile
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <Link href="/settings" className="cursor-pointer">
                <Settings className="mr-2 h-4 w-4" />
                Settings
              </Link>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              className="text-destructive cursor-pointer"
              onClick={logout}
            >
              <LogOut className="mr-2 h-4 w-4" />
              Logout
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
    </div>
  );
}
