"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { useRia } from "../store/ria-context";

/** Page name mapping for friendly display */
const PAGE_NAMES: Record<string, string> = {
  "/": "Dashboard",
  "/projects": "Projects",
  "/integrations": "Integrations",
  "/settings": "Settings",
  "/pipeline": "Pipeline",
};

function getPageName(pathname: string): string {
  // Exact match
  if (PAGE_NAMES[pathname]) return PAGE_NAMES[pathname];

  // Agent pages: /project/[id]/agents/[slug]
  const agentMatch = pathname.match(/\/agents?\/([\w-]+)/);
  if (agentMatch) {
    const slug = agentMatch[1];
    const names: Record<string, string> = {
      deepspeci: "DeepSpeci — Requirement Analysis",
      casegeni: "CaseGeni — Test Case Generation",
      "auto-playpilot": "Auto-PlayPilot — Test Automation",
      "secure-xi": "Secure-Xi — Security Testing",
      "perf-xi": "Perf-Xi — Performance Testing",
      accessibility: "Accessibility Intelligence",
      "game-xi": "Game-Xi — Gamification",
      "defect-intelligence": "Defect Intelligence",
      "predictive-intelligence": "Predictive Intelligence",
      "test-optimization": "Test Optimization",
      "knowledge-graph": "Knowledge Graph",
    };
    return names[slug] || slug;
  }

  // Project pages
  if (pathname.includes("/project")) return "Project View";

  return pathname;
}

/**
 * Invisible component that tracks page navigation
 * and updates RIA context for active listening.
 */
export function RiaPageTracker() {
  const pathname = usePathname();
  const { setCurrentPage, setActiveProjectId, pushEvent } = useRia();

  useEffect(() => {
    const pageName = getPageName(pathname);
    setCurrentPage(pageName);
    pushEvent({ type: "navigation", page: pageName });

    // Extract project ID from sessionStorage pipelineContext (set by pipeline navigation)
    try {
      const stored = sessionStorage.getItem("pipelineContext");
      if (stored) {
        const ctx = JSON.parse(stored);
        if (ctx.projectId) {
          setActiveProjectId(ctx.projectId);
        }
      }
    } catch {
      // ignore
    }

    // Fallback: extract from URL /projects/[id]/...
    const projectMatch = pathname.match(/\/projects\/([^/]+)/);
    if (projectMatch) {
      setActiveProjectId(projectMatch[1]);
    }
  }, [pathname, setCurrentPage, setActiveProjectId, pushEvent]);

  return null;
}
