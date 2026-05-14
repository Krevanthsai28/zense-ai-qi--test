"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Bell, Menu, User, Settings, LogOut } from "lucide-react";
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
            ZenRia launcher — masquerades as a chat-input pill so users
            immediately read it as "type a question / open chatbot".
            Pattern is inspired by Linear / Raycast / Notion-AI command
            bars and is widely recognised as a conversational entry point.
            Replaces the legacy bottom-right floating FAB.
           ───────────────────────────────────────────────────────────── */}
        {sectorCfg && !riaOpen && (
          <button
            type="button"
            onClick={() => setRiaOpen(true)}
            title="Ask ZenRia (⌘⇧K)"
            className={cn(
              "group relative hidden md:flex items-center gap-2 h-9 pl-1 pr-2 rounded-full",
              "bg-background border shadow-sm",
              "hover:shadow-md hover:border-foreground/20 transition-all duration-200",
            )}
          >
            {/* Brand avatar — animated, signals "AI assistant" */}
            <span
              className={cn(
                "relative flex items-center justify-center w-7 h-7 rounded-full bg-gradient-to-br shadow-sm",
                sectorCfg.gradient,
              )}
            >
              <RiaIcon size={16} />
              {/* "alive" green presence dot */}
              <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-400 border-2 border-background" />
              {hasSuggestion && (
                <span className="absolute -top-0.5 -right-0.5 flex items-center justify-center">
                  <span className="absolute w-3 h-3 bg-amber-400 rounded-full animate-ping opacity-70" />
                  <span className="relative w-2 h-2 bg-amber-400 rounded-full border-2 border-background" />
                </span>
              )}
            </span>

            {/* Placeholder text — reads exactly like a chat input */}
            <span className="text-sm text-muted-foreground group-hover:text-foreground transition-colors">
              Ask <span className="font-semibold text-foreground">ZenRia</span>
              <span className="hidden lg:inline text-muted-foreground/70"> anything…</span>
            </span>

            {/* Keyboard hint chip */}
            <kbd className="hidden lg:inline-flex items-center gap-0.5 ml-1 px-1.5 py-0.5 rounded border bg-muted/60 text-[10px] font-medium text-muted-foreground">
              <span className="text-sm leading-none">⌘</span>K
            </kbd>
          </button>
        )}

        {/* Compact icon-only variant on small screens */}
        {sectorCfg && !riaOpen && (
          <button
            type="button"
            onClick={() => setRiaOpen(true)}
            title="Ask ZenRia"
            className={cn(
              "md:hidden relative w-9 h-9 rounded-full flex items-center justify-center",
              "bg-gradient-to-br shadow-sm hover:shadow-md hover:brightness-110 transition-all",
              sectorCfg.gradient,
            )}
          >
            <RiaIcon size={18} />
            {hasSuggestion && (
              <span className="absolute -top-0.5 -right-0.5 flex items-center justify-center">
                <span className="absolute w-3 h-3 bg-amber-400 rounded-full animate-ping opacity-70" />
                <span className="relative w-2 h-2 bg-amber-400 rounded-full border-2 border-background" />
              </span>
            )}
          </button>
        )}

        {/* When open, show a subtle "active" pill so users know where to click to close */}
        {sectorCfg && riaOpen && (
          <button
            type="button"
            onClick={() => setRiaOpen(false)}
            title="Close ZenRia"
            className="flex items-center gap-1.5 h-9 px-2.5 rounded-full bg-muted hover:bg-muted/80 transition-colors"
          >
            <span className={cn("w-6 h-6 rounded-full bg-gradient-to-br flex items-center justify-center", sectorCfg.gradient)}>
              <RiaIcon size={14} />
            </span>
            <span className="text-xs font-medium text-foreground">ZenRia active</span>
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
