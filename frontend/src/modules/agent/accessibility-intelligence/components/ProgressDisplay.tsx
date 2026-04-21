"use client";

import { X, CheckCircle2, AlertCircle, Settings, KeyRound, Search, Globe, ScanEye, BarChart3, FileText, Zap, Eye } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useEffect, useState, useMemo } from "react";
import type { AuditProgress, AuditStatus } from "../types";

interface ProgressDisplayProps {
  status: AuditStatus;
  progress: AuditProgress | null;
  error: string | null;
  onCancel?: () => void;
}

// Pipeline stages for Accessibility-Intelligence - using orange color scheme
const PIPELINE_STAGES = [
  {
    id: "initialize",
    keys: ["initializing", "setting up", "init"],
    percentRange: [0, 10],
    label: "Initialize",
    fullLabel: "Initializing Audit",
    description: "Setting up Playwright browser and axe-core engine",
    Icon: Settings,
    gradient: "from-orange-500 to-orange-600",
  },
  {
    id: "authenticate",
    keys: ["authenticating", "detecting_login", "logging_in", "login", "auth", "credential"],
    percentRange: [11, 25],
    label: "Authenticate",
    fullLabel: "Authentication",
    description: "Handling authentication for protected pages",
    Icon: KeyRound,
    gradient: "from-orange-600 to-orange-400",
  },
  {
    id: "crawl",
    keys: ["crawling", "discovering", "pages", "links"],
    percentRange: [26, 45],
    label: "Crawl",
    fullLabel: "Page Discovery",
    description: "Following links to find all pages within the site",
    Icon: Globe,
    gradient: "from-orange-400 to-orange-500",
  },
  {
    id: "audit",
    keys: ["auditing", "accessibility", "checks", "axe", "running"],
    percentRange: [46, 70],
    label: "Audit",
    fullLabel: "Accessibility Checks",
    description: "Running axe-core accessibility rules against each page",
    Icon: ScanEye,
    gradient: "from-orange-500 to-orange-400",
  },
  {
    id: "analyze",
    keys: ["analyzing", "categorizing", "wcag", "violations", "severity"],
    percentRange: [71, 85],
    label: "Analyze",
    fullLabel: "Violation Analysis",
    description: "Categorizing issues by severity and POUR principles",
    Icon: BarChart3,
    gradient: "from-orange-600 to-orange-500",
  },
  {
    id: "report",
    keys: ["generating", "report", "building", "remediation", "complete", "final"],
    percentRange: [86, 100],
    label: "Report",
    fullLabel: "Report Generation",
    description: "Building comprehensive accessibility report with remediation guidance",
    Icon: FileText,
    gradient: "from-orange-400 to-orange-600",
  },
];

function getStageIndex(phase: string, percent: number): number {
  const lower = (phase || "").toLowerCase();
  
  for (let i = 0; i < PIPELINE_STAGES.length; i++) {
    if (PIPELINE_STAGES[i].keys.some(k => lower.includes(k))) {
      return i;
    }
  }
  
  for (let i = 0; i < PIPELINE_STAGES.length; i++) {
    const [min, max] = PIPELINE_STAGES[i].percentRange;
    if (percent >= min && percent <= max) {
      return i;
    }
  }
  
  if (percent >= 90) return PIPELINE_STAGES.length - 1;
  return 0;
}

export function ProgressDisplay({ status, progress, error, onCancel }: ProgressDisplayProps) {
  // Error state
  if (status === "error") {
    // Detect error type for helpful messaging
    const isFirewallError = error?.toLowerCase().includes("403") || error?.toLowerCase().includes("firewall");
    const isAuthError = error?.toLowerCase().includes("401") || error?.toLowerCase().includes("auth") || error?.toLowerCase().includes("key");
    const isConnectionError = error?.toLowerCase().includes("timeout") || error?.toLowerCase().includes("connection") || error?.toLowerCase().includes("network");
    
    return (
      <div className="flex flex-col items-center justify-center py-16 space-y-6 max-w-lg mx-auto">
        <div className="w-16 h-16 rounded-full bg-red-100 dark:bg-red-900/30 flex items-center justify-center">
          <AlertCircle className="w-8 h-8 text-red-500" />
        </div>
        <h3 className="text-xl font-semibold text-red-600 dark:text-red-400">
          Audit Failed
        </h3>
        <div className="p-4 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800 w-full">
          <p className="text-sm text-red-700 dark:text-red-300 text-center">
            {error || "An unexpected error occurred during the audit."}
          </p>
        </div>
        
        {/* Contextual help based on error type */}
        {isFirewallError && (
          <div className="text-sm text-muted-foreground text-center space-y-2">
            <p className="font-medium text-foreground">Access Denied - Firewall Blocked</p>
            <ul className="list-disc list-inside text-left space-y-1">
              <li>Connect to VPN if required by your organization</li>
              <li>Contact Azure admin to whitelist your IP</li>
              <li>Try a different LLM provider (Google Gemini, OpenAI)</li>
            </ul>
          </div>
        )}
        {isAuthError && (
          <div className="text-sm text-muted-foreground text-center space-y-2">
            <p className="font-medium text-foreground">Authentication Failed</p>
            <p>Your API key may be invalid or expired. Update it in Settings → Integrations.</p>
          </div>
        )}
        {isConnectionError && (
          <div className="text-sm text-muted-foreground text-center space-y-2">
            <p className="font-medium text-foreground">Connection Issue</p>
            <p>Check your network connection and try again.</p>
          </div>
        )}
        {!isFirewallError && !isAuthError && !isConnectionError && (
          <p className="text-sm text-muted-foreground text-center">
            If this persists, check your LLM configuration in Settings → Integrations.
          </p>
        )}
        
        {onCancel && (
          <div className="flex gap-3">
            <Button variant="outline" size="sm" onClick={onCancel}>
              Try Again
            </Button>
            <Button variant="default" size="sm" asChild>
              <a href="/integrations">Configure LLM</a>
            </Button>
          </div>
        )}
      </div>
    );
  }

  // Complete state
  if (status === "complete" || progress?.phase === "complete") {
    return (
      <div className="flex flex-col items-center justify-center py-16 space-y-4">
        <div className="w-16 h-16 rounded-full bg-green-100 dark:bg-green-900/30 flex items-center justify-center">
          <CheckCircle2 className="w-8 h-8 text-green-500" />
        </div>
        <h3 className="text-xl font-semibold text-green-600 dark:text-green-400">
          Audit Complete!
        </h3>
        <p className="text-muted-foreground">
          View the accessibility report below.
        </p>
      </div>
    );
  }

  // Running/Progress state - animated design
  const phase = progress?.phase || "initializing";
  
  // Calculate percentage
  let percent = 0;
  if (progress?.totalPages && progress.totalPages > 0) {
    percent = Math.round((progress.currentPage / progress.totalPages) * 100);
  } else {
    const phases = ["initializing", "authenticating", "detecting_login", "logging_in", "crawling", "auditing", "analyzing", "generating-report", "complete"];
    const currentIndex = phases.indexOf(phase);
    percent = currentIndex >= 0 ? Math.round(((currentIndex + 1) / phases.length) * 100) : 10;
  }

  return <AnimatedProgress phase={phase} percent={percent} progress={progress} onCancel={onCancel} />;
}

// Animated progress component
function AnimatedProgress({ phase, percent, progress, onCancel }: { 
  phase: string; 
  percent: number; 
  progress: AuditProgress | null;
  onCancel?: () => void;
}) {
  const targetIndex = getStageIndex(phase, percent);
  const [displayedIndex, setDisplayedIndex] = useState(0);
  const [displayedPercent, setDisplayedPercent] = useState(0);

  useEffect(() => {
    if (targetIndex > displayedIndex) {
      const timer = setTimeout(() => {
        setDisplayedIndex(prev => Math.min(prev + 1, targetIndex));
      }, 800);
      return () => clearTimeout(timer);
    } else if (targetIndex < displayedIndex) {
      setDisplayedIndex(targetIndex);
    }
  }, [targetIndex, displayedIndex]);

  useEffect(() => {
    const diff = percent - displayedPercent;
    if (Math.abs(diff) > 1) {
      const step = diff > 0 ? Math.min(2, diff) : Math.max(-2, diff);
      const timer = setTimeout(() => {
        setDisplayedPercent(prev => prev + step);
      }, 30);
      return () => clearTimeout(timer);
    } else {
      setDisplayedPercent(percent);
    }
  }, [percent, displayedPercent]);

  const currentIndex = displayedIndex;
  const currentStage = PIPELINE_STAGES[currentIndex];
  const smoothPercent = Math.round(displayedPercent);

  const stageProgress = useMemo(() => {
    const [min, max] = currentStage.percentRange;
    const range = max - min;
    if (range === 0) return 100;
    return Math.min(100, Math.max(0, ((smoothPercent - min) / range) * 100));
  }, [smoothPercent, currentStage]);

  return (
    <div className="flex flex-col items-center justify-center py-10 px-4 space-y-10 relative min-h-[500px]">
      <div className="relative z-10 flex flex-col items-center space-y-8">
        <div className="relative">
          <div className="absolute inset-0 w-36 h-36 rounded-full border-4 border-transparent border-t-orange-500/40 animate-spin" style={{ animationDuration: '3s' }} />
          <svg className="w-36 h-36 -rotate-90" viewBox="0 0 100 100">
            <circle cx="50" cy="50" r="45" fill="none" stroke="currentColor" strokeWidth="2" className="text-muted/30" />
            <circle
              cx="50" cy="50" r="45" fill="none"
              stroke="url(#progressGradientA11y)"
              strokeWidth="3" strokeLinecap="round"
              strokeDasharray={`${smoothPercent * 2.83} 283`}
            />
            <circle
              cx={50 + 45 * Math.cos((smoothPercent / 100) * 2 * Math.PI)}
              cy={50 + 45 * Math.sin((smoothPercent / 100) * 2 * Math.PI)}
              r="4" fill="url(#progressGradientA11y)" className="animate-pulse"
            />
            <defs>
              <linearGradient id="progressGradientA11y" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#f97316" />
                <stop offset="100%" stopColor="#ea580c" />
              </linearGradient>
            </defs>
          </svg>
          
          <div className="absolute inset-0 flex items-center justify-center">
            <div className={cn("w-20 h-20 rounded-2xl flex items-center justify-center shadow-xl transition-all duration-500 bg-gradient-to-br", currentStage.gradient)}>
              <currentStage.Icon className="w-9 h-9 text-white" />
            </div>
          </div>
        </div>

        <div className="text-center">
          <div className="text-5xl font-bold bg-gradient-to-r from-orange-500 to-orange-600 bg-clip-text text-transparent tabular-nums">
            {smoothPercent}%
          </div>
          <div className="text-sm text-muted-foreground mt-1">completed</div>
        </div>

        <div className="text-center space-y-2 max-w-2xl px-4">
          <h3 className="text-2xl font-semibold text-foreground tracking-tight">{currentStage.fullLabel}</h3>
          <p className="text-base text-muted-foreground leading-relaxed whitespace-nowrap overflow-hidden text-ellipsis">
            {currentStage.description}
          </p>
          {progress?.currentUrl && (
            <p className="text-xs font-mono text-orange-500/80 mt-2 truncate max-w-md">
              {progress.currentUrl}
            </p>
          )}
          {progress?.totalPages && progress.totalPages > 1 && (
            <p className="text-xs text-muted-foreground mt-1">
              Page {progress.currentPage} of {progress.totalPages}
            </p>
          )}
        </div>
      </div>

      <div className="w-full max-w-3xl relative z-10">
        <div className="flex items-start justify-between gap-1 sm:gap-2">
          {PIPELINE_STAGES.map((s, i) => {
            const isComplete = i < currentIndex;
            const isCurrent = i === currentIndex;
            const isPending = i > currentIndex;
            const { Icon } = s;

            return (
              <div key={s.id} className="flex-1 flex flex-col items-center relative z-10">
                <div className="relative">
                  <div className={cn(
                    "w-12 h-12 sm:w-14 sm:h-14 rounded-xl flex items-center justify-center transition-all duration-500 border-2",
                    isComplete && "bg-card border-orange-500 text-orange-500",
                    isCurrent && "bg-gradient-to-br border-transparent text-white shadow-lg scale-110",
                    isCurrent && s.gradient,
                    isPending && "bg-card border-muted-foreground/20 text-muted-foreground/40"
                  )}>
                    {isComplete ? <CheckCircle2 className="w-6 h-6" /> : <Icon className={cn("w-5 h-5 sm:w-6 sm:h-6", isCurrent && "animate-pulse")} />}
                  </div>
                  {isCurrent && (
                    <div className="absolute -bottom-1 left-1/2 -translate-x-1/2">
                      <div className="w-2 h-2 rounded-full bg-orange-500 animate-bounce" />
                    </div>
                  )}
                </div>
                <span className={cn("mt-3 text-xs font-medium text-center transition-all duration-300",
                  isComplete && "text-orange-500", isCurrent && "text-foreground font-semibold", isPending && "text-muted-foreground/40"
                )}>{s.label}</span>
                {isCurrent && (
                  <div className="w-full mt-2 h-1 bg-muted/50 rounded-full overflow-hidden">
                    <div className={cn("h-full rounded-full transition-all duration-500 bg-gradient-to-r", s.gradient)} style={{ width: `${stageProgress}%` }} />
                  </div>
                )}
              </div>
            );
          })}
        </div>
        <div className="absolute top-6 sm:top-7 left-[8%] right-[8%] h-0.5 bg-muted/30 -z-10" />
        <div className="absolute top-6 sm:top-7 left-[8%] h-0.5 bg-gradient-to-r from-orange-500 to-orange-600 -z-10 transition-all duration-700"
          style={{ width: `${Math.min(84, (currentIndex / (PIPELINE_STAGES.length - 1)) * 84)}%` }} />
      </div>

      <div className="text-center space-y-4 relative z-10">
        <p className="text-sm text-muted-foreground flex items-center justify-center gap-2">
          <Eye className="w-4 h-4 text-orange-500" />
          Running WCAG 2.1 accessibility audit — typically takes 1–3 minutes
        </p>
        {progress?.message && (
          <p className="text-sm text-muted-foreground/70 italic">{progress.message}</p>
        )}
        {onCancel && (
          <Button variant="ghost" size="sm" onClick={onCancel} className="text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-all">
            <X className="w-4 h-4 mr-1.5" /> Cancel
          </Button>
        )}
      </div>
    </div>
  );
}
