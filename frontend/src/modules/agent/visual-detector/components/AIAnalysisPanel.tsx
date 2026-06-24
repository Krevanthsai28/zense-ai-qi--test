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
  /** When provided, forces the active sub-tab — used to deep-link from the Summary tab. */
  forcedSubTab?: string | null;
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

export function AIAnalysisPanel({ analysis, forcedSubTab }: AIAnalysisPanelProps) {
  const [activeTab, setActiveTab] = useState<string>(forcedSubTab ?? "narration");
  const [lastForced, setLastForced] = useState<string | null>(forcedSubTab ?? null);
  const [copiedCss, setCopiedCss] = useState(false);

  // Sync internal state when parent re-forces a different sub-tab. React-supported
  // pattern for resetting state from props: set state during render, guarded by a
  // change check. See https://react.dev/learn/you-might-not-need-an-effect#adjusting-some-state-when-a-prop-changes
  if (forcedSubTab && forcedSubTab !== lastForced) {
    setLastForced(forcedSubTab);
    setActiveTab(forcedSubTab);
  }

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
    { id: "accessibility", label: "Accessibility (AI narrative)", icon: Accessibility, available: !!analysis.accessibility },
  ];

  return (
    <div className="rounded-xl border bg-card overflow-hidden">
      {/* Header */}
      <div className="bg-gradient-to-r from-blue-600 via-indigo-600 to-violet-600 px-4 py-3 flex items-center gap-2.5">
        <Brain className="w-5 h-5 text-white" />
        <h3 className="text-sm font-bold text-white">AI Design Analysis</h3>
        {analysis.compliance && (
          <Badge className="bg-white/25 text-white text-xs font-semibold border-0 px-2 py-0.5">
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
              "flex items-center gap-1.5 px-4 py-2.5 text-sm font-semibold whitespace-nowrap transition-colors border-b-2",
              activeTab === tab.id
                ? "border-primary text-primary"
                : "border-transparent text-foreground/70 hover:text-foreground",
            )}
          >
            <tab.icon className="w-4 h-4" />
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
  const deviations = Array.isArray(narration.deviations) ? narration.deviations : [];
  const matchedElements = Array.isArray(narration.matchedElements) ? narration.matchedElements : [];
  const fidelity = typeof narration.overallFidelity === "number" ? narration.overallFidelity : 0;

  return (
    <div className="space-y-4">
      <div className="flex items-start gap-3 rounded-lg bg-muted/50 p-3">
        <div className={cn(
          "w-10 h-10 rounded-full flex items-center justify-center text-lg font-bold",
          fidelity >= 80 ? "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400"
          : fidelity >= 60 ? "bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400"
          : "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400",
        )}>
          {fidelity}
        </div>
        <div className="flex-1">
          <p className="text-sm font-medium">{renderSafe(narration.summary)}</p>
          <div className="flex gap-3 mt-1.5">
            <span className="text-xs text-foreground/80">{renderSafe(narration.deviationCount)} deviations</span>
            <Badge variant={narration.severity === "high" ? "destructive" : "secondary"} className="text-xs">
              {renderSafe(narration.severity)}
            </Badge>
          </div>
        </div>
      </div>

      {deviations.length > 0 && (
        <div className="space-y-2">
          <h4 className="text-[11px] font-bold text-foreground/70 uppercase tracking-wide">Deviations</h4>
          {deviations.map((d, i) => (
            <div key={i} className="rounded-lg border p-3 space-y-1.5">
              <div className="flex items-center gap-2">
                <SeverityDot severity={typeof d.severity === "string" ? d.severity : "low"} />
                <span className="text-sm font-medium">{renderSafe(d.element)}</span>
                <Badge variant="outline" className="text-xs">{renderSafe(d.category)}</Badge>
              </div>
              <p className="text-xs text-foreground/80">{renderSafe(d.description)}</p>
            </div>
          ))}
        </div>
      )}

      {matchedElements.length > 0 && (
        <div>
          <h4 className="text-[11px] font-bold text-foreground/70 uppercase tracking-wide mb-2">Matched Elements</h4>
          <div className="flex flex-wrap gap-1.5">
            {matchedElements.map((el, i) => (
              <Badge key={i} className="text-xs bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400">{renderSafe(el)}</Badge>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function ComplianceFinding({
  finding,
}: {
  finding: string | { status?: string; rule?: string; detail?: string };
}) {
  if (typeof finding === "string") {
    return (
      <div className="flex items-start gap-2 text-xs">
        <span className="text-muted-foreground mt-0.5">•</span>
        <span className="text-muted-foreground">{finding}</span>
      </div>
    );
  }

  const status = (finding.status ?? "").toLowerCase();
  const palette =
    status === "pass"
      ? { Icon: CheckCircle2, iconClass: "text-green-600 dark:text-green-400", bg: "bg-green-50 dark:bg-green-900/20" }
      : status === "fail"
        ? { Icon: XCircle, iconClass: "text-red-600 dark:text-red-400", bg: "bg-red-50 dark:bg-red-900/20" }
        : status === "warn" || status === "warning"
          ? { Icon: AlertTriangle, iconClass: "text-yellow-600 dark:text-yellow-400", bg: "bg-yellow-50 dark:bg-yellow-900/20" }
          : { Icon: null, iconClass: "text-muted-foreground", bg: "bg-muted/30" };

  const Icon = palette.Icon;
  const rule = renderSafe(finding.rule);
  const detail = renderSafe(finding.detail);

  return (
    <div className={cn("flex items-start gap-2 rounded-md px-2 py-1.5", palette.bg)}>
      {Icon ? (
        <Icon className={cn("w-3.5 h-3.5 mt-0.5 shrink-0", palette.iconClass)} />
      ) : (
        <span className="text-muted-foreground mt-0.5">•</span>
      )}
      <div className="flex-1 min-w-0">
        {rule && <p className="text-xs font-medium">{rule}</p>}
        {detail && <p className="text-[11px] text-foreground/70 mt-0.5">{detail}</p>}
      </div>
    </div>
  );
}

function CompliancePanel({ compliance }: { compliance: NonNullable<AIAnalysis["compliance"]> }) {
  const [expandedCat, setExpandedCat] = useState<string | null>(null);
  const score = typeof compliance.overallScore === "number" ? compliance.overallScore : 0;
  const categories = Array.isArray(compliance.categories) ? compliance.categories : [];
  const recommendations = Array.isArray(compliance.recommendations) ? compliance.recommendations : [];
  const standards = Array.isArray(compliance.standardsApplied) ? compliance.standardsApplied : [];

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-4 rounded-lg bg-muted/50 p-4">
        <div className={cn(
          "w-16 h-16 rounded-full flex items-center justify-center text-2xl font-bold border-4",
          score >= 80 ? "border-green-400 text-green-700 bg-green-50 dark:bg-green-900/20"
          : score >= 60 ? "border-yellow-400 text-yellow-700 bg-yellow-50 dark:bg-yellow-900/20"
          : "border-red-400 text-red-700 bg-red-50 dark:bg-red-900/20",
        )}>
          {score}
        </div>
        <div>
          <div className="text-lg font-bold">Grade: {renderSafe(compliance.grade)}</div>
          <p className="text-xs text-foreground/80">
            Standards: {standards.map(renderSafe).join(", ")}
          </p>
        </div>
      </div>

      <div className="space-y-2">
        {categories.map((cat, ci) => {
          const catName = renderSafe(cat.name);
          const catScore = typeof cat.score === "number" ? cat.score : 0;
          const findings = Array.isArray(cat.findings) ? cat.findings : [];
          return (
            <div key={ci} className="rounded-lg border overflow-hidden">
              <button
                onClick={() => setExpandedCat(expandedCat === catName ? null : catName)}
                className="w-full flex items-center justify-between px-3 py-2.5 hover:bg-muted/50 transition-colors"
              >
                <div className="flex items-center gap-3">
                  <span className={cn(
                    "text-sm font-bold",
                    catScore >= 80 ? "text-green-600" : catScore >= 60 ? "text-yellow-600" : "text-red-600",
                  )}>{catScore}</span>
                  <span className="text-sm font-medium">{catName}</span>
                </div>
                {expandedCat === catName ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
              </button>
              {expandedCat === catName && findings.length > 0 && (
                <div className="border-t px-3 py-2 space-y-1.5 bg-muted/20">
                  {findings.map((f, i) => (
                    <ComplianceFinding key={i} finding={f} />
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {recommendations.length > 0 && (
        <div>
          <h4 className="text-[11px] font-bold text-foreground/70 uppercase tracking-wide mb-2">Recommendations</h4>
          <ul className="space-y-1.5">
            {recommendations.map((rec, i) => (
              <li key={i} className="flex items-start gap-2 text-xs">
                <TrendingUp className="w-3.5 h-3.5 text-primary mt-0.5 shrink-0" />
                {typeof rec === "string" ? rec : renderSafe(rec)}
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
  const fixList = Array.isArray(fixes.fixes) ? fixes.fixes : [];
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

      {fixList.map((fix, i) => {
        const label = renderSafe(fix.description || fix.property);
        const current = renderSafe(fix.currentCss || fix.expected);
        const suggested = renderSafe(fix.suggestedCss || fix.fix);
        return (
          <div key={i} className="rounded-lg border p-3 space-y-2">
            <div className="flex items-center gap-2">
              <span className="text-sm font-medium">{renderSafe(fix.element)}</span>
              {label && <span className="text-xs text-foreground/80">— {label}</span>}
              {fix.priority && (
                <Badge variant={fix.priority === "high" ? "destructive" : "secondary"} className="text-xs ml-auto">
                  {fix.priority}
                </Badge>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="rounded bg-red-50 dark:bg-red-900/20 p-2">
                <span className="text-red-600 font-medium">Current:</span>
                <code className="block mt-0.5 font-mono">{current}</code>
              </div>
              <div className="rounded bg-green-50 dark:bg-green-900/20 p-2">
                <span className="text-green-600 font-medium">Fix:</span>
                <code className="block mt-0.5 font-mono">{suggested}</code>
              </div>
            </div>
            {fix.explanation && (
              <p className="text-xs text-foreground/80">{renderSafe(fix.explanation)}</p>
            )}
          </div>
        );
      })}

      {fixes.frameworkHints && typeof fixes.frameworkHints === "object" && (
        <div className="rounded-lg bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 p-3 space-y-1.5">
          <h4 className="text-xs font-semibold text-blue-700 dark:text-blue-400">Framework Hints</h4>
          {fixes.frameworkHints.tailwind && (
            <p className="text-xs text-blue-600 dark:text-blue-400"><span className="font-medium">Tailwind:</span> {renderSafe(fixes.frameworkHints.tailwind)}</p>
          )}
          {fixes.frameworkHints.cssModules && (
            <p className="text-xs text-blue-600 dark:text-blue-400"><span className="font-medium">CSS Modules:</span> {renderSafe(fixes.frameworkHints.cssModules)}</p>
          )}
        </div>
      )}
    </div>
  );
}

function ComponentsPanel({ components }: { components: NonNullable<AIAnalysis["components"]> }) {
  const compList = Array.isArray(components.components) ? components.components : [];
  const total = typeof components.totalComponents === "number" ? components.totalComponents : 0;
  const matched = typeof components.matchedCount === "number" ? components.matchedCount : 0;

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3 rounded-lg bg-muted/50 px-4 py-3">
        <div className="text-center">
          <div className="text-lg font-bold">{renderSafe(components.overallComponentScore)}</div>
          <div className="text-xs text-foreground/80">Score</div>
        </div>
        <div className="h-8 w-px bg-border" />
        <div className="flex gap-4 text-xs">
          <span className="text-green-600 font-medium">{matched} matched</span>
          <span className="text-red-600 font-medium">{total - matched} other</span>
        </div>
      </div>

      <div className="space-y-2">
        {compList.map((comp, i) => {
          const deviations = Array.isArray(comp.deviations) ? comp.deviations : [];
          const notes = typeof comp.notes === "string" ? comp.notes.trim() : "";
          const hasDetails = deviations.length > 0 || notes.length > 0;
          return (
            <div key={i} className="rounded-lg border overflow-hidden">
              <div className="flex items-center gap-3 px-3 py-2.5">
                <div className={cn(
                  "w-8 h-8 rounded-md flex items-center justify-center text-xs font-bold shrink-0",
                  comp.status === "match" ? "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400"
                  : comp.status === "partial" ? "bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400"
                  : comp.status === "missing" ? "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400"
                  : "bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400",
                )}>
                  {typeof comp.matchScore === "number" ? comp.matchScore
                    : typeof comp.confidence === "number" ? Math.round(comp.confidence * 100)
                    : "—"}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium truncate">{renderSafe(comp.name)}</p>
                  {comp.type && (
                    <p className="text-[11px] text-foreground/70 truncate">{renderSafe(comp.type)}</p>
                  )}
                </div>
                <Badge variant={comp.status === "match" ? "default" : "destructive"} className="text-xs shrink-0">
                  {renderSafe(comp.status)}
                </Badge>
              </div>

              {hasDetails && (
                <div className="border-t bg-muted/20 px-3 py-2 space-y-1.5">
                  {deviations.length > 0 && (
                    <div className="space-y-1">
                      <p className="text-[10px] uppercase tracking-wide font-semibold text-muted-foreground">
                        Mismatches
                      </p>
                      <ul className="space-y-1">
                        {deviations.map((d, di) => (
                          <li key={di} className="flex items-start gap-2 text-xs">
                            <XCircle className="w-3 h-3 text-red-500 mt-0.5 shrink-0" />
                            <span className="text-muted-foreground">{renderSafe(d)}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {notes && (
                    <p className="text-[11px] text-foreground/70 italic pt-0.5">
                      {notes}
                    </p>
                  )}
                </div>
              )}
            </div>
          );
        })}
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

  const summary = tokens.summary && typeof tokens.summary === "object" ? tokens.summary : null;

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-4 rounded-lg bg-muted/50 px-4 py-3">
        <div className="text-center">
          <div className="text-lg font-bold">{summary?.tokenCoverage ?? 0}%</div>
          <div className="text-xs text-foreground/80">Coverage</div>
        </div>
        <div className="h-8 w-px bg-border" />
        <div className="text-xs space-y-0.5">
          <div><span className="font-medium">{summary?.matchedTokens ?? 0}</span> / <span className="font-medium">{summary?.totalTokens ?? 0}</span> matched</div>
          <div>Drift: <Badge variant={summary?.driftSeverity === "none" ? "default" : "destructive"} className="text-xs">{renderSafe(summary?.driftSeverity)}</Badge></div>
        </div>
      </div>

      {categories.map(({ key, label }) => {
        const raw = tokens.tokens?.[key];
        const items = Array.isArray(raw) ? raw : [];
        if (!items.length) return null;
        return (
          <div key={key}>
            <h4 className="text-[11px] font-bold text-foreground/70 uppercase tracking-wide mb-2">{label}</h4>
            <div className="space-y-1">
              {items.map((token, i) => {
                const isMatch = token.match === true || token.status === "match";
                const figma = renderSafe(token.figmaValue || token.expected);
                const live = renderSafe(token.liveValue || token.actual);
                return (
                  <div key={i} className={cn(
                    "flex items-center gap-2 text-xs rounded px-2 py-1.5",
                    isMatch ? "bg-green-50 dark:bg-green-900/20" : "bg-red-50 dark:bg-red-900/20",
                  )}>
                    {isMatch
                      ? <CheckCircle2 className="w-3 h-3 text-green-500 shrink-0" />
                      : <XCircle className="w-3 h-3 text-red-500 shrink-0" />}
                    <span className="font-medium min-w-[80px]">{renderSafe(token.name)}</span>
                    <span className="text-blue-600 font-mono">{figma}</span>
                    {!isMatch && (
                      <>
                        <span className="text-muted-foreground">→</span>
                        <span className="text-red-600 font-mono">{live}</span>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function AccessibilityPanel({ accessibility }: { accessibility: NonNullable<AIAnalysis["accessibility"]> }) {
  const score = typeof accessibility.overallScore === "number" ? accessibility.overallScore : 0;
  const issues = Array.isArray(accessibility.issues) ? accessibility.issues : [];
  const passed = Array.isArray(accessibility.passedCriteria) ? accessibility.passedCriteria : [];
  const gaps = Array.isArray(accessibility.designIntentGaps) ? accessibility.designIntentGaps : [];

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-4 rounded-lg bg-muted/50 px-4 py-3">
        <div className={cn(
          "w-14 h-14 rounded-full flex items-center justify-center text-xl font-bold border-4",
          score >= 80 ? "border-green-400 text-green-700 bg-green-50 dark:bg-green-900/20"
          : score >= 60 ? "border-yellow-400 text-yellow-700 bg-yellow-50 dark:bg-yellow-900/20"
          : "border-red-400 text-red-700 bg-red-50 dark:bg-red-900/20",
        )}>
          {score}
        </div>
        <div>
          <div className="text-sm font-bold">WCAG Level: {renderSafe(accessibility.level)}</div>
          <p className="text-xs text-foreground/80">
            {issues.length} issues, {passed.length} passed
          </p>
        </div>
      </div>

      {issues.length > 0 && (
        <div className="space-y-2">
          <h4 className="text-[11px] font-bold text-foreground/70 uppercase tracking-wide">Issues</h4>
          {issues.map((issue, i) => (
            <div key={i} className="rounded-lg border p-3 space-y-1.5">
              <div className="flex items-center gap-2">
                <SeverityDot severity={typeof issue.severity === "string" ? issue.severity : "low"} />
                <Badge variant="outline" className="text-xs font-mono">{renderSafe(issue.criterion)}</Badge>
                <Badge variant={issue.severity === "critical" ? "destructive" : "secondary"} className="text-xs">
                  {renderSafe(issue.severity)}
                </Badge>
              </div>
              <p className="text-xs font-medium">{renderSafe(issue.description)}</p>
              {issue.element && <p className="text-xs text-foreground/80">Element: {renderSafe(issue.element)}</p>}
            </div>
          ))}
        </div>
      )}

      {passed.length > 0 && (
        <div>
          <h4 className="text-[11px] font-bold text-foreground/70 uppercase tracking-wide mb-2">Passed</h4>
          <div className="space-y-1">
            {passed.map((c, i) => (
              <div key={i} className="flex items-center gap-2 text-xs">
                <CheckCircle2 className="w-3.5 h-3.5 text-green-500 shrink-0" />
                <span className="font-medium">{renderSafe(c.criterion)}</span>
                <span className="text-muted-foreground">— {renderSafe(c.note)}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {gaps.length > 0 && (
        <div className="rounded-lg bg-orange-50 dark:bg-orange-900/20 border border-orange-200 dark:border-orange-800 p-3">
          <h4 className="text-xs font-semibold text-orange-700 dark:text-orange-400 mb-1.5">Design Intent Gaps</h4>
          <ul className="space-y-1">
            {gaps.map((gap, i) => (
              <li key={i} className="text-xs text-orange-800 dark:text-orange-300">{renderSafe(gap)}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
