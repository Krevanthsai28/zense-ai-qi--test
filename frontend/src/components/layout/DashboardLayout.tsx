"use client";

import { useState } from "react";
import { Sidebar } from "./Sidebar";
import { TopNav } from "./TopNav";
import { useSector } from "@/modules/sector";
import { useRia, RiaSidebar } from "@/modules/ria";

export function DashboardLayout({ children }: { children: React.ReactNode }) {
  const [isCollapsed, setIsCollapsed] = useState(false);
  const [isMobileOpen, setIsMobileOpen] = useState(false);
  const { sector } = useSector();
  const { isOpen: riaOpen, mode: riaMode } = useRia();

  // Show ZenRia as a docked split-pane column on wide screens when the user
  // has it open in "docked" mode. On narrow viewports (<1280px / xl) the
  // docked column is hidden — the global overlay drawer takes over instead,
  // so the content area still has room to breathe.
  const showDocked = riaOpen && riaMode === "docked";

  // No sector selected → full-screen landing, no chrome
  if (!sector) {
    return <>{children}</>;
  }

  return (
    <div className="flex h-screen overflow-hidden bg-background">
      <Sidebar
        isCollapsed={isCollapsed}
        onToggleCollapse={() => setIsCollapsed(!isCollapsed)}
        isMobileOpen={isMobileOpen}
        onMobileClose={() => setIsMobileOpen(false)}
      />

      <div className="flex-1 flex flex-col overflow-hidden">
        <TopNav onMobileMenuToggle={() => setIsMobileOpen(!isMobileOpen)} />

        <main className="flex-1 overflow-y-auto p-4 lg:p-6">{children}</main>
      </div>

      {showDocked && (
        <aside className="hidden xl:flex w-[420px] flex-shrink-0 border-l">
          <RiaSidebar embedded />
        </aside>
      )}
    </div>
  );
}
