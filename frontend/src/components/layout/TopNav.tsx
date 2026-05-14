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
import { useRia } from "@/modules/ria";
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
        {/* ZenRia launcher — primary entry point. Replaces the old
            bottom-right floating FAB so it never overlaps page buttons. */}
        {sectorCfg && (
          <Button
            variant={riaOpen ? "default" : "ghost"}
            size="sm"
            onClick={() => setRiaOpen(!riaOpen)}
            className={cn(
              "relative gap-1.5 h-9 px-3 font-medium",
              !riaOpen && "bg-gradient-to-r text-white hover:text-white",
              !riaOpen && sectorCfg.gradient,
              !riaOpen && "hover:brightness-110",
            )}
            title={riaOpen ? "Close ZenRia" : "Ask ZenRia (⌘⇧K)"}
          >
            <Sparkles className="w-4 h-4" />
            <span className="hidden sm:inline">ZenRia</span>
            {hasSuggestion && !riaOpen && (
              <span className="absolute -top-1 -right-1 flex items-center justify-center">
                <span className="absolute w-3 h-3 bg-emerald-400 rounded-full animate-ping opacity-60" />
                <span className="relative w-2.5 h-2.5 bg-emerald-400 rounded-full border-2 border-white" />
              </span>
            )}
          </Button>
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
