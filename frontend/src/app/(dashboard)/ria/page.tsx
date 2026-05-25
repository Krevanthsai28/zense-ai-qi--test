"use client";

import { useEffect } from "react";
import { RiaSidebar, useRia } from "@/modules/ria";

/**
 * Full-page ZenRia experience.
 *
 * Renders the same chat surface used by the docked / overlay variants but
 * occupies the entire content area — useful for focused sessions, deep
 * conversations, or smaller laptops where the 420px docked column feels
 * cramped.
 */
export default function RiaPage() {
  const { setIsOpen } = useRia();

  // Force the conversation surface to be "open" while on this route so the
  // embedded panel mounts its full UI (header / messages / composer).
  useEffect(() => {
    setIsOpen(true);
  }, [setIsOpen]);

  return (
    <div className="h-[calc(100vh-8rem)] max-w-5xl mx-auto rounded-xl border shadow-sm overflow-hidden flex">
      <RiaSidebar embedded />
    </div>
  );
}
