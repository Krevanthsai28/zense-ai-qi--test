"use client";

import { Globe, Settings2, Lock, Play, ArrowLeft, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { AccessibilityInput } from "../types";
import { WCAG_LEVEL_LABELS } from "../types";

interface ReviewPanelProps {
  form: AccessibilityInput;
  onBack: () => void;
  onRun: () => void;
  isRunning?: boolean;
}

function ReviewSection({
  title,
  icon: Icon,
  children,
}: {
  title: string;
  icon: React.ElementType;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-xl border border-border bg-card p-5">
      <div className="flex items-center gap-2 mb-4">
        <Icon className="w-5 h-5 text-orange-500" />
        <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">
          {title}
        </h3>
      </div>
      {children}
    </div>
  );
}

function ReviewItem({ label, value }: { label: string; value: string | React.ReactNode }) {
  return (
    <div className="flex justify-between py-2 border-b border-border last:border-0">
      <span className="text-sm text-muted-foreground">{label}</span>
      <span className="text-sm font-medium">{value}</span>
    </div>
  );
}

export function ReviewPanel({ form, onBack, onRun, isRunning }: ReviewPanelProps) {
  const getAuthDescription = () => {
    switch (form.auth.type) {
      case "none":
        return "No authentication";
      case "password":
        return "Password protected";
      case "cookie":
        return `Cookie-based (${form.auth.cookies?.length || 0} cookies)`;
      case "oauth":
        return `OAuth ${form.auth.tokenType || "Bearer"} token`;
      case "custom":
        return "Custom login flow";
      default:
        return "Unknown";
    }
  };

  return (
    <div className="space-y-6">
      {/* Summary Header */}
      <div className="text-center py-6 bg-gradient-to-r from-orange-500/10 to-orange-600/10 rounded-xl border border-orange-500/20">
        <CheckCircle2 className="w-12 h-12 mx-auto text-orange-500 mb-3" />
        <h2 className="text-xl font-semibold mb-2">Ready to Run Audit</h2>
        <p className="text-muted-foreground">
          Review your configuration and start the accessibility audit
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Website Details */}
        <ReviewSection title="Website Details" icon={Globe}>
          <ReviewItem label="Website URL" value={form.websiteUrl} />
          <ReviewItem label="Project Name" value={form.projectName} />
          <ReviewItem
            label="Scan Mode"
            value={form.scanMode === "crawl" ? "Multi-Page Crawl" : "Single Page"}
          />
          {form.scanMode === "crawl" && (
            <>
              <ReviewItem label="Crawl Depth" value={`${form.crawlDepth} levels`} />
              {form.pagePaths.length > 0 && (
                <ReviewItem
                  label="Specific Pages"
                  value={form.pagePaths.join(", ")}
                />
              )}
            </>
          )}
        </ReviewSection>

        {/* WCAG Configuration */}
        <ReviewSection title="WCAG Configuration" icon={Settings2}>
          <ReviewItem label="Conformance Level" value={WCAG_LEVEL_LABELS[form.wcagLevel]} />
          <ReviewItem
            label="Best Practices"
            value={form.includeBestPractices ? "Included" : "Not included"}
          />
          <ReviewItem label="Wait Time" value={`${form.waitTime}ms`} />
          <ReviewItem label="Viewport" value={`${form.viewportWidth}×${form.viewportHeight}`} />
        </ReviewSection>

        {/* Authentication */}
        <ReviewSection title="Authentication" icon={Lock}>
          <ReviewItem label="Auth Type" value={getAuthDescription()} />
          {form.auth.type === "custom" && (
            <ReviewItem label="Login URL" value={form.auth.loginUrl} />
          )}
        </ReviewSection>

        {/* Estimated Time */}
        <ReviewSection title="Estimated Audit" icon={Play}>
          <div className="text-center py-4">
            <p className="text-3xl font-bold text-orange-500">
              {form.scanMode === "crawl"
                ? `~${Math.max(1, form.crawlDepth * 2)} min`
                : "~30 sec"}
            </p>
            <p className="text-sm text-muted-foreground mt-1">
              {form.scanMode === "crawl"
                ? "Depends on number of pages discovered"
                : "Single page audit"}
            </p>
          </div>
        </ReviewSection>
      </div>

      {/* What will be checked */}
      <div className="rounded-xl border border-border bg-card p-5">
        <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide mb-4">
          What Will Be Checked
        </h3>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <div className="p-3 bg-blue-50 dark:bg-blue-900/20 rounded-lg text-center">
            <p className="font-semibold text-blue-600 dark:text-blue-400">Perceivable</p>
            <p className="text-xs text-muted-foreground mt-1">
              Alt text, captions, contrast
            </p>
          </div>
          <div className="p-3 bg-purple-50 dark:bg-purple-900/20 rounded-lg text-center">
            <p className="font-semibold text-purple-600 dark:text-purple-400">Operable</p>
            <p className="text-xs text-muted-foreground mt-1">
              Keyboard, timing, navigation
            </p>
          </div>
          <div className="p-3 bg-teal-50 dark:bg-teal-900/20 rounded-lg text-center">
            <p className="font-semibold text-teal-600 dark:text-teal-400">Understandable</p>
            <p className="text-xs text-muted-foreground mt-1">
              Readable, predictable, input
            </p>
          </div>
          <div className="p-3 bg-pink-50 dark:bg-pink-900/20 rounded-lg text-center">
            <p className="font-semibold text-pink-600 dark:text-pink-400">Robust</p>
            <p className="text-xs text-muted-foreground mt-1">
              Compatible, parsing, ARIA
            </p>
          </div>
        </div>
      </div>

      {/* Navigation */}
      <div className="flex justify-between pt-4">
        <Button variant="outline" onClick={onBack} disabled={isRunning}>
          <ArrowLeft className="w-4 h-4 mr-2" />
          Back
        </Button>
        <Button
          onClick={onRun}
          disabled={isRunning}
          className="bg-gradient-to-r from-orange-500 to-orange-600 hover:from-orange-600 hover:to-orange-700"
        >
          <Play className="w-4 h-4 mr-2" />
          {isRunning ? "Running..." : "Start Audit"}
        </Button>
      </div>
    </div>
  );
}
