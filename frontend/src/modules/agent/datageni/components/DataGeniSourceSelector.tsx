"use client";

/**
 * DataGeni Source Selector
 *
 * Standalone-mode landing screen shown when DataGeni is opened from the
 * QI Foundry home (not as part of a CaseGeni → DataGeni pipeline run).
 * Lets the user pick where their data should come from. Card 1 stays
 * inside the app and opens the existing DataGeniWorkspace. The other
 * three cards link out to the AI-infused Data Engineering portal.
 */
import { ArrowRight, LayoutGrid, Lock, Sparkles, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

const EXTERNAL_DATA_ENGINEERING_URL =
  "https://aiinfuseddataengineering-fsbgahczf2bahdeh.centralus-01.azurewebsites.net";

type SourceColor = "emerald" | "amber" | "violet" | "rose";

interface SourceOption {
  id: string;
  title: string;
  description: string;
  Icon: LucideIcon;
  color: SourceColor;
  /** External cards open EXTERNAL_DATA_ENGINEERING_URL in a new tab. */
  external?: boolean;
}

const OPTIONS: SourceOption[] = [
  {
    id: "test-cases-prose",
    title: "Synthetic data from test cases and Prose description",
    description:
      "Generate synthetic test datasets directly from CaseGeni test cases or a natural-language prose description. Schema-aware, LLM-driven, and PII / PCI / HIPAA compliant out of the box.",
    Icon: LayoutGrid,
    color: "emerald",
  },
  {
    id: "tdm-db",
    title: "Test Data Management Using Multiple DB Connections",
    description:
      "Generate test data from your database connections. Easily create realistic test datasets by pulling metadata and schema information directly from your connected databases.",
    Icon: Lock,
    color: "amber",
    external: true,
  },
  {
    id: "synthetic-generator",
    title: "Synthetic Data Generator",
    description:
      "Advanced synthetic data generation tools for privacy-safe testing, ML, and analytics. Includes customizable data patterns and AI-driven data synthesis.",
    Icon: Sparkles,
    color: "violet",
    external: true,
  },
  {
    id: "synthetic-er",
    title: "Synthetic data from ER",
    description:
      "Generate synthetic datasets from ER diagrams (PNG). Stream pipeline progress and download generated CSVs.",
    Icon: Sparkles,
    color: "rose",
    external: true,
  },
];

const COLOR_CLASSES: Record<
  SourceColor,
  {
    border: string;
    hoverBorder: string;
    iconBg: string;
    iconText: string;
    title: string;
    accent: string;
  }
> = {
  emerald: {
    border: "border-emerald-200/80 dark:border-emerald-900/60",
    hoverBorder: "hover:border-emerald-400 dark:hover:border-emerald-500/70",
    iconBg: "bg-emerald-100 dark:bg-emerald-900/40",
    iconText: "text-emerald-600 dark:text-emerald-400",
    title: "text-emerald-700 dark:text-emerald-300",
    accent: "text-emerald-600 dark:text-emerald-400",
  },
  amber: {
    border: "border-amber-200/80 dark:border-amber-900/60",
    hoverBorder: "hover:border-amber-400 dark:hover:border-amber-500/70",
    iconBg: "bg-amber-100 dark:bg-amber-900/40",
    iconText: "text-amber-600 dark:text-amber-400",
    title: "text-amber-700 dark:text-amber-300",
    accent: "text-amber-600 dark:text-amber-400",
  },
  violet: {
    border: "border-violet-200/80 dark:border-violet-900/60",
    hoverBorder: "hover:border-violet-400 dark:hover:border-violet-500/70",
    iconBg: "bg-violet-100 dark:bg-violet-900/40",
    iconText: "text-violet-600 dark:text-violet-400",
    title: "text-violet-700 dark:text-violet-300",
    accent: "text-violet-600 dark:text-violet-400",
  },
  rose: {
    border: "border-rose-200/80 dark:border-rose-900/60",
    hoverBorder: "hover:border-rose-400 dark:hover:border-rose-500/70",
    iconBg: "bg-rose-100 dark:bg-rose-900/40",
    iconText: "text-rose-600 dark:text-rose-400",
    title: "text-rose-700 dark:text-rose-300",
    accent: "text-rose-600 dark:text-rose-400",
  },
};

interface DataGeniSourceSelectorProps {
  /** Invoked when the user picks the in-app test-cases / prose card. */
  onPickTestCasesAndProse: () => void;
}

export function DataGeniSourceSelector({
  onPickTestCasesAndProse,
}: DataGeniSourceSelectorProps) {
  const handleClick = (option: SourceOption) => {
    if (option.external) {
      window.open(EXTERNAL_DATA_ENGINEERING_URL, "_blank", "noopener,noreferrer");
      return;
    }
    onPickTestCasesAndProse();
  };

  return (
    <div className="space-y-8">
      <header>
        <h1 className="text-2xl font-semibold text-foreground">DataGeni</h1>
        <p className="text-sm text-muted-foreground mt-1 max-w-2xl">
          Pick how you&apos;d like to generate synthetic test data. Stay in
          QI Foundry to drive it from CaseGeni test cases or a prose
          description, or jump to the AI-Infused Data Engineering portal
          for database-, schema-, or ER-driven sources.
        </p>
      </header>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {OPTIONS.map((option) => {
          const colors = COLOR_CLASSES[option.color];
          return (
            <button
              key={option.id}
              type="button"
              onClick={() => handleClick(option)}
              className={cn(
                "group relative flex flex-col text-left rounded-2xl border-2 bg-card p-6 transition-all",
                colors.border,
                colors.hoverBorder,
                "hover:shadow-lg",
              )}
            >
              <div className="flex items-start justify-between mb-4">
                <div
                  className={cn(
                    "w-11 h-11 rounded-lg flex items-center justify-center shrink-0",
                    colors.iconBg,
                  )}
                >
                  <option.Icon className={cn("w-5 h-5", colors.iconText)} />
                </div>
                <ArrowRight
                  className={cn(
                    "w-5 h-5 transition-transform group-hover:translate-x-1",
                    colors.accent,
                  )}
                />
              </div>

              <h3 className={cn("text-lg font-bold leading-snug mb-2", colors.title)}>
                {option.title}
              </h3>
              <p className="text-sm text-muted-foreground leading-relaxed flex-1">
                {option.description}
              </p>

              <span
                className={cn(
                  "inline-flex items-center gap-1.5 text-sm font-medium mt-4",
                  colors.accent,
                )}
              >
                Explore this option
                <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-1" />
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
