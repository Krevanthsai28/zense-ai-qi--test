"use client";

import { useState } from "react";
import {
  Brain,
  Eye,
  Code2,
  Shield,
  Layers,
  Palette,
  Accessibility,
  ChevronDown,
  ChevronRight,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  TrendingUp,
  Copy,
  Check,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { AIAnalysis } from "../types";

interface AIAnalysisPanelProps {
  analysis: AIAnalysis;
}

function SeverityDot({ severity }: { severity: string }) {
  const color = severity === "high" ? "bg-red-500" : severity === "medium" ? "bg-yellow-500" : "bg-green-500";
  return <div className={cn("w-2 h-2 rounded-full", color)} />;
}

function renderSafe(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return JSON.stringify(value, null, 2);
}

export function AIAnalysisPanel({ analysis }: AIAnalysisPanelProps) {
  const [activeTab, setActiveTab] = useState<string>("narration");
  const [copiedCss, setCopiedCss] = useState(false);

  function copyToClipboard(text: string) {
    navigator.clipboard.writeText(text);
    setCopiedCss(true);
    setTimeout(() => setCopiedCss(false), 2000);
  }

  const tabs = [
    { id: "narration", label: "Visual Diff", icon: Eye, available: !!analysis.narration },
    { id: "compliance", label: "Compliance", icon: Shield, available: !!analysis.compliance },
    { id: "css", label: "CSS Fixes", icon: Code2, available: !!analysis.cssFixes },
    { id: "components", label: "Components", icon: Layers, available: !!analysis.components },
    { id: "tokens", label: "Design Tokens", icon: Palette, available: !!analysis.designTokens },
    { id: "accessibility", label: "Accessibility", icon: Accessibility, available: !!analysis.accessibility },
  ];

  return (
    <div className="rounded-xl border bg-card overflow-hidden">
      {/* Header */}
      <div className="bg-gradient-to-r from-blue-600 via-indigo-600 to-violet-600 px-4 py-3 flex items-center gap-2.5">
        <Brain className="w-5 h-5 text-white" />
        <h3 className="text-sm font-semibold text-white">AI Design Analysis</h3>
        {analysis.compliance && (
          <Badge className="bg-white/20 text-white text-xs border-0">
            Score: {analysis.compliance.overallScore}/100 ({analysis.compliance.grade})
          </Badge>
        )}
      </div>

      {/* Tabs */}
      <div className="flex border-b overflow-x-auto">
        {tabs.filter(t => t.available).map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={cn(
              "flex items-center gap-1.5 px-3 py-2 text-xs font-medium whitespace-nowrap transition-colors border-b-2",
              activeTab === tab.id
                ? "border-primary text-primary"
                : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            <tab.icon className="w-3.5 h-3.5" />
            {tab.label}
          </button>
        ))}
      </div>

      {/* Content */}
      <div className="p-4 overflow-y-auto max-h-[600px]">
        {activeTab === "narration" && analysis.narration && (
          <NarrationPanel narration={analysis.narration} />
        )}
        {activeTab === "compliance" && analysis.compliance && (
          <CompliancePanel compliance={analysis.compliance} />
        )}
        {activeTab === "css" && analysis.cssFixes && (
          <CssFixesPanel fixes={analysis.cssFixes} onCopy={copyToClipboard} copied={copiedCss} />
        )}
        {activeTab === "components" && analysis.components && (
          <ComponentsPanel components={analysis.components} />
        )}
        {activeTab === "tokens" && analysis.designTokens && (
          <TokensPanel tokens={analysis.designTokens} />
        )}
        {activeTab === "accessibility" && analysis.accessibility && (
          <AccessibilityPanel accessibility={analysis.accessibility} />
        )}
      </div>
    </div>
  );
}

// ── Sub-panels ───────────────────────────────────────────────────────────────

function NarrationPanel({ narration }: { narration: NonNullable<AIAnalysis["narration"]> }) {
  return (
    <div className="space-y-4">
      <div className="flex items-start gap-3 rounded-lg bg-muted/50 p-3">
        <div className={cn(
          "w-10 h-10 rounded-full flex items-center justify-center text-lg font-bold",
          narration.overallFidelity >= 80 ? "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400"
          : narration.overallFidelity >= 60 ? "bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400"
          : "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400",
        )}>
          {narration.overallFidelity}
        </div>
        <div className="flex-1">
          <p className="text-sm font-medium">{narration.summary}</p>
          <div className="flex gap-3 mt-1.5">
            <span className="text-xs text-muted-foreground">{narration.deviationCount} deviations</span>
            <Badge variant={narration.severity === "high" ? "destructive" : "secondary"} className="text-xs">
              {narration.severity}
            </Badge>
          </div>
        </div>
      </div>

      {narration.deviations && narration.deviations.length > 0 && (
        <div className="space-y-2">
          <h4 className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Deviations</h4>
          {narration.deviations.map((d, i) => (
            <div key={i} className="rounded-lg border p-3 space-y-1.5">
              <div className="flex items-center gap-2">
                <SeverityDot severity={d.severity} />
                <span className="text-sm font-medium">{d.element}</span>
                <Badge variant="outline" className="text-xs">{d.category}</Badge>
              </div>
              <p className="text-xs text-muted-foreground">{d.description}</p>
            </div>
          ))}
        </div>
      )}

      {narration.matchedElements && narration.matchedElements.length > 0 && (
        <div>
          <h4 className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">Matched Elements</h4>
          <div className="flex flex-wrap gap-1.5">
            {narration.matchedElements.map((el) => (
              <Badge key={el} className="text-xs bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400">{el}</Badge>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function CompliancePanel({ compliance }: { compliance: NonNullable<AIAnalysis["compliance"]> }) {
  const [expandedCat, setExpandedCat] = useState<string | null>(null);

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-4 rounded-lg bg-muted/50 p-4">
        <div className={cn(
          "w-16 h-16 rounded-full flex items-center justify-center text-2xl font-bold border-4",
          compliance.overallScore >= 80 ? "border-green-400 text-green-700 bg-green-50 dark:bg-green-900/20"
          : compliance.overallScore >= 60 ? "border-yellow-400 text-yellow-700 bg-yellow-50 dark:bg-yellow-900/20"
          : "border-red-400 text-red-700 bg-red-50 dark:bg-red-900/20",
        )}>
          {compliance.overallScore}
        </div>
        <div>
          <div className="text-lg font-bold">Grade: {compliance.grade}</div>
          <p className="text-xs text-muted-foreground">
            Standards: {compliance.standardsApplied?.join(", ")}
          </p>
        </div>
      </div>

      <div className="space-y-2">
        {compliance.categories?.map((cat) => (
          <div key={cat.name} className="rounded-lg border overflow-hidden">
            <button
              onClick={() => setExpandedCat(expandedCat === cat.name ? null : cat.name)}
              className="w-full flex items-center justify-between px-3 py-2.5 hover:bg-muted/50 transition-colors"
            >
              <div className="flex items-center gap-3">
                <span className={cn(
                  "text-sm font-bold",
                  cat.score >= 80 ? "text-green-600" : cat.score >= 60 ? "text-yellow-600" : "text-red-600",
                )}>{cat.score}</span>
                <span className="text-sm font-medium">{cat.name}</span>
              </div>
              {expandedCat === cat.name ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
            </button>
            {expandedCat === cat.name && cat.findings && (
              <div className="border-t px-3 py-2 space-y-1.5 bg-muted/30">
                {cat.findings.map((f: string, i: number) => (
                  <p key={i} className="text-xs text-muted-foreground">{f}</p>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>

      {compliance.recommendations && compliance.recommendations.length > 0 && (
        <div>
          <h4 className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">Recommendations</h4>
          <ul className="space-y-1.5">
            {compliance.recommendations.map((rec, i) => (
              <li key={i} className="flex items-start gap-2 text-xs">
                <TrendingUp className="w-3.5 h-3.5 text-primary mt-0.5 shrink-0" />
                {rec}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function CssFixesPanel({
  fixes, onCopy, copied,
}: {
  fixes: NonNullable<AIAnalysis["cssFixes"]>;
  onCopy: (t: string) => void;
  copied: boolean;
}) {
  const snippetText = renderSafe(fixes.cssSnippet);
  return (
    <div className="space-y-4">
      {snippetText && (
        <div className="rounded-lg border overflow-hidden">
          <div className="flex items-center justify-between px-3 py-2 bg-muted border-b">
            <span className="text-xs font-semibold text-muted-foreground">Combined CSS Patch</span>
            <Button variant="ghost" size="sm" onClick={() => onCopy(snippetText)} className="h-6 px-2 text-xs">
              {copied ? <Check className="w-3 h-3 mr-1 text-green-500" /> : <Copy className="w-3 h-3 mr-1" />}
              {copied ? "Copied" : "Copy"}
            </Button>
          </div>
          <pre className="p-3 text-xs font-mono bg-muted/30 overflow-x-auto whitespace-pre-wrap">
            {snippetText}
          </pre>
        </div>
      )}

      {fixes.fixes?.map((fix, i) => (
        <div key={i} className="rounded-lg border p-3 space-y-2">
          <span className="text-sm font-medium">{renderSafe(fix.element)}: {renderSafe(fix.property)}</span>
          <div className="grid grid-cols-2 gap-2 text-xs">
            <div className="rounded bg-red-50 dark:bg-red-900/20 p-2">
              <span className="text-red-600 font-medium">Expected:</span>
              <code className="block mt-0.5 font-mono">{renderSafe(fix.expected)}</code>
            </div>
            <div className="rounded bg-green-50 dark:bg-green-900/20 p-2">
              <span className="text-green-600 font-medium">Fix:</span>
              <code className="block mt-0.5 font-mono">{renderSafe(fix.fix)}</code>
            </div>
          </div>
        </div>
      ))}

      {fixes.frameworkHints && (
        <div className="rounded-lg bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 p-3 space-y-1.5">
          <h4 className="text-xs font-semibold text-blue-700 dark:text-blue-400">Framework Hints</h4>
          {fixes.frameworkHints.tailwind && (
            <p className="text-xs text-blue-600 dark:text-blue-400"><span className="font-medium">Tailwind:</span> {fixes.frameworkHints.tailwind}</p>
          )}
          {fixes.frameworkHints.cssModules && (
            <p className="text-xs text-blue-600 dark:text-blue-400"><span className="font-medium">CSS Modules:</span> {fixes.frameworkHints.cssModules}</p>
          )}
        </div>
      )}
    </div>
  );
}

function ComponentsPanel({ components }: { components: NonNullable<AIAnalysis["components"]> }) {
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3 rounded-lg bg-muted/50 px-4 py-3">
        <div className="text-center">
          <div className="text-lg font-bold">{components.overallComponentScore}</div>
          <div className="text-xs text-muted-foreground">Score</div>
        </div>
        <div className="h-8 w-px bg-border" />
        <div className="flex gap-4 text-xs">
          <span className="text-green-600 font-medium">{components.matchedCount} matched</span>
          <span className="text-red-600 font-medium">{components.totalComponents - components.matchedCount} other</span>
        </div>
      </div>

      <div className="space-y-2">
        {components.components?.map((comp) => (
          <div key={comp.name} className="flex items-center gap-3 rounded-lg border px-3 py-2.5">
            <div className={cn(
              "w-8 h-8 rounded-md flex items-center justify-center text-xs font-bold",
              comp.status === "match" ? "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400"
              : comp.status === "partial" ? "bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400"
              : comp.status === "missing" ? "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400"
              : "bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400",
            )}>
              {Math.round((comp.confidence ?? 0) * 100) || "—"}
            </div>
            <span className="text-sm font-medium flex-1 truncate">{comp.name}</span>
            <Badge variant={comp.status === "match" ? "default" : "destructive"} className="text-xs shrink-0">
              {comp.status}
            </Badge>
          </div>
        ))}
      </div>
    </div>
  );
}

function TokensPanel({ tokens }: { tokens: NonNullable<AIAnalysis["designTokens"]> }) {
  const categories = [
    { key: "colors" as const, label: "Colors" },
    { key: "typography" as const, label: "Typography" },
    { key: "spacing" as const, label: "Spacing" },
    { key: "borders" as const, label: "Borders" },
    { key: "shadows" as const, label: "Shadows" },
  ];

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-4 rounded-lg bg-muted/50 px-4 py-3">
        <div className="text-center">
          <div className="text-lg font-bold">{tokens.summary?.tokenCoverage ?? 0}%</div>
          <div className="text-xs text-muted-foreground">Coverage</div>
        </div>
        <div className="h-8 w-px bg-border" />
        <div className="text-xs space-y-0.5">
          <div><span className="font-medium">{tokens.summary?.matchedTokens}</span> / <span className="font-medium">{tokens.summary?.totalTokens}</span> matched</div>
          <div>Drift: <Badge variant={tokens.summary?.driftSeverity === "none" ? "default" : "destructive"} className="text-xs">{tokens.summary?.driftSeverity}</Badge></div>
        </div>
      </div>

      {categories.map(({ key, label }) => {
        const items = tokens.tokens?.[key];
        if (!items?.length) return null;
        return (
          <div key={key}>
            <h4 className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">{label}</h4>
            <div className="space-y-1">
              {items.map((token, i) => (
                <div key={i} className={cn(
                  "flex items-center gap-2 text-xs rounded px-2 py-1.5",
                  token.status === "match" ? "bg-green-50 dark:bg-green-900/20" : "bg-red-50 dark:bg-red-900/20",
                )}>
                  {token.status === "match"
                    ? <CheckCircle2 className="w-3 h-3 text-green-500 shrink-0" />
                    : <XCircle className="w-3 h-3 text-red-500 shrink-0" />}
                  <span className="font-medium min-w-[80px]">{token.name}</span>
                  <span className="text-blue-600 font-mono">{token.expected}</span>
                  {token.status !== "match" && (
                    <>
                      <span className="text-muted-foreground">→</span>
                      <span className="text-red-600 font-mono">{token.actual}</span>
                    </>
                  )}
                </div>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function AccessibilityPanel({ accessibility }: { accessibility: NonNullable<AIAnalysis["accessibility"]> }) {
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-4 rounded-lg bg-muted/50 px-4 py-3">
        <div className={cn(
          "w-14 h-14 rounded-full flex items-center justify-center text-xl font-bold border-4",
          accessibility.overallScore >= 80 ? "border-green-400 text-green-700 bg-green-50 dark:bg-green-900/20"
          : accessibility.overallScore >= 60 ? "border-yellow-400 text-yellow-700 bg-yellow-50 dark:bg-yellow-900/20"
          : "border-red-400 text-red-700 bg-red-50 dark:bg-red-900/20",
        )}>
          {accessibility.overallScore}
        </div>
        <div>
          <div className="text-sm font-bold">WCAG Level: {accessibility.level}</div>
          <p className="text-xs text-muted-foreground">
            {accessibility.issues?.length || 0} issues, {accessibility.passedCriteria?.length || 0} passed
          </p>
        </div>
      </div>

      {accessibility.issues && accessibility.issues.length > 0 && (
        <div className="space-y-2">
          <h4 className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Issues</h4>
          {accessibility.issues.map((issue, i) => (
            <div key={i} className="rounded-lg border p-3 space-y-1.5">
              <div className="flex items-center gap-2">
                <SeverityDot severity={issue.severity} />
                <Badge variant="outline" className="text-xs font-mono">{issue.criterion}</Badge>
                <Badge variant={issue.severity === "critical" ? "destructive" : "secondary"} className="text-xs">
                  {issue.severity}
                </Badge>
              </div>
              <p className="text-xs font-medium">{issue.description}</p>
              {issue.element && <p className="text-xs text-muted-foreground">Element: {issue.element}</p>}
            </div>
          ))}
        </div>
      )}

      {accessibility.passedCriteria && accessibility.passedCriteria.length > 0 && (
        <div>
          <h4 className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">Passed</h4>
          <div className="space-y-1">
            {accessibility.passedCriteria.map((c, i) => (
              <div key={i} className="flex items-center gap-2 text-xs">
                <CheckCircle2 className="w-3.5 h-3.5 text-green-500 shrink-0" />
                <span className="font-medium">{c.criterion}</span>
                <span className="text-muted-foreground">— {c.note}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {accessibility.designIntentGaps && accessibility.designIntentGaps.length > 0 && (
        <div className="rounded-lg bg-orange-50 dark:bg-orange-900/20 border border-orange-200 dark:border-orange-800 p-3">
          <h4 className="text-xs font-semibold text-orange-700 dark:text-orange-400 mb-1.5">Design Intent Gaps</h4>
          <ul className="space-y-1">
            {accessibility.designIntentGaps.map((gap, i) => (
              <li key={i} className="text-xs text-orange-800 dark:text-orange-300">{gap}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
