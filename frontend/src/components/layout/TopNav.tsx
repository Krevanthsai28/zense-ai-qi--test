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
import { cn } from "@/lib/utils";

interface TopNavProps {
  onMobileMenuToggle: () => void;
}

export function TopNav({ onMobileMenuToggle }: TopNavProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { logout } = useAuth();
  const { sector, clearSector } = useSector();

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

          {/* Sector badge */}
          {sectorCfg && SectorIcon && (
            <button
              onClick={() => { router.push("/"); clearSector(); }}
              className={cn(
                "flex items-center gap-2 ml-3 px-4 py-1.5 rounded-full text-sm font-semibold text-white bg-gradient-to-r shadow-sm hover:opacity-90 transition-opacity",
                sectorCfg.gradient,
              )}
              title="Click to switch sector"
            >
              <SectorIcon className="w-4 h-4 shrink-0" />
              <span>{sectorCfg.label}</span>
              <span className="opacity-60">·</span>
              <span className="font-normal opacity-85">{sectorCfg.fullName}</span>
            </button>
          )}
        </div>

      <div className="flex items-center gap-2">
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
