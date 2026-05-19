"use client";

import { useRouter } from "next/navigation";
import { Layers, FileCode2, Code2, Play, ArrowRight, FolderArchive } from "lucide-react";
import { getAgentIcon } from "../../agent-icons";
import { cn } from "@/lib/utils";

/* ── Mode definitions ────────────────────────────────────────────────────── */
interface ModeCard {
  id: string;
  title: string;
  description: string;
  bullets: string[];
  Icon: typeof Layers;
  route: string;
  disabled?: boolean;
}

const MODES: ModeCard[] = [
  {
    id: "framework",
    title: "Framework and Script Generation",
    description:
      "Scaffold a complete, production-ready test automation framework from scratch — configured for your stack, language, and CI/CD pipeline.",
    bullets: [
      "Playwright, Selenium framework support",
      "Page Object Model, fixtures, utilities",
      "CI/CD pipeline config (GitHub Actions, Azure DevOps, Jenkins)",
      "BDD / Cucumber support",
    ],
    Icon: Layers,
    route: "/agents/auto-playpilot/framework",
  },
  {
    id: "test-script",
    title: "Test Script Generation (Existing Framework)",
    description:
      "Generate automation test scripts into an existing framework — upload your project or connect to a Git repository.",
    bullets: [
      "Upload framework ZIP or connect Git repo",
      "GitHub, Azure DevOps, GitLab, Bitbucket",
      "Auto-detect framework & language",
      "Generate scripts aligned with your patterns",
    ],
    Icon: FileCode2,
    route: "/agents/auto-playpilot/test-script",
  },
  {
    id: "test-execution",
    title: "Test Execution",
    description:
      "Run generated Playwright tests against a live application, capture canonical HTML reports + execution logs, and feed results downstream to Defect Intelligence.",
    bullets: [
      "Discover spec & feature files from a generated project",
      "Select tests by file, suite, or @tag",
      "Native Playwright CLI + headed/headless toggle",
      "HTML report · execution log · normalized summary",
    ],
    Icon: Play,
    route: "/agents/auto-playpilot/test-execution",
  },
  {
    id: "code-conversion",
    title: "Test Code Conversion",
    description:
      "Convert existing test scripts from one language or framework to another — preserving test logic and structure.",
    bullets: [
      "Cross-language: TypeScript ↔ Java ↔ Python ↔ C#",
      "Cross-framework: Playwright ↔ Selenium ↔ Cypress",
      "Preserves POM structure & assertions",
      "Bulk file conversion support",
    ],
    Icon: Code2,
    route: "/agents/auto-playpilot/code-conversion",
    disabled: true,
  },
];

/* ── Component ────────────────────────────────────────────────────────────── */
export function ModeLanding() {
  const router = useRouter();
  const { Icon: AgentIcon, gradient } = getAgentIcon("auto-playpilot");

  return (
    <div className="space-y-8">
      {/* Header */}
      <div>
        <div className="flex items-center gap-3 mb-2">
          <div
            className={cn(
              "w-11 h-11 rounded-xl bg-gradient-to-br flex items-center justify-center",
              gradient,
            )}
          >
            <AgentIcon className="w-5.5 h-5.5 text-white" />
          </div>
          <div>
            <h1 className="text-2xl font-semibold">Auto-PlayPilot</h1>
            <p className="text-sm text-muted-foreground">
              Test automation framework scaffolding, script generation &amp; code conversion
            </p>
          </div>
        </div>
      </div>

      {/* Mode Heading */}
      <div>
        <h2 className="text-lg font-semibold">What would you like to do?</h2>
        <p className="text-sm text-muted-foreground">
          Choose a capability to get started. Each mode is tailored for a specific workflow.
        </p>
      </div>

      {/* Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-5">
        {MODES.map(({ id, title, description, bullets, Icon, route, disabled }) => {
          return (
            <button
              key={id}
              type="button"
              disabled={disabled}
              onClick={() => router.push(route)}
              className={cn(
                "group relative text-left rounded-xl border bg-card p-6 transition-all focus:outline-none focus:ring-2 focus:ring-amber-500/50",
                disabled
                  ? "opacity-50 cursor-not-allowed"
                  : "hover:border-amber-500/50 hover:shadow-lg hover:shadow-amber-500/5 cursor-pointer",
              )}
            >
              {/* Coming Soon */}
              {disabled && (
                <span className="absolute top-3 right-3 px-2 py-0.5 text-[10px] font-semibold bg-muted text-muted-foreground rounded-full">
                  Coming Soon
                </span>
              )}

              <div className="flex flex-col gap-4">
                {/* Icon */}
                <div
                  className={cn(
                    "w-11 h-11 rounded-lg bg-gradient-to-br from-amber-500 to-amber-600 flex items-center justify-center shrink-0",
                    disabled && "opacity-60",
                  )}
                >
                  <Icon className="w-5 h-5 text-white" />
                </div>

                {/* Title + Description */}
                <div>
                  <h3 className="font-semibold text-base mb-1.5">{title}</h3>
                  <p className="text-sm text-muted-foreground leading-relaxed">{description}</p>
                </div>

                {/* Bullet points */}
                <ul className="space-y-1.5">
                  {bullets.map((b) => (
                    <li key={b} className="text-xs text-muted-foreground flex items-start gap-1.5">
                      <span className="text-amber-500 mt-0.5 shrink-0">•</span>
                      <span>{b}</span>
                    </li>
                  ))}
                </ul>

                {/* CTA */}
                {!disabled && (
                  <div className="flex items-center gap-1.5 text-sm font-medium text-amber-600 dark:text-amber-400 group-hover:gap-2.5 transition-all mt-auto pt-2">
                    Get Started
                    <ArrowRight className="w-4 h-4" />
                  </div>
                )}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
