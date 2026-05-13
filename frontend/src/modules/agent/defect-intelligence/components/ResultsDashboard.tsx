"use client";

import { useState, useCallback, useEffect, useRef } from "react";
import {
  Download,
  Code2,
  BarChart3,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  TrendingUp,
  Target,
  Lightbulb,
  ChevronDown,
  ChevronUp,
  Bug,
  Layers,
  Activity,
  Zap,
  MapPin,
  FileText,
  Flame,
  Shield,
  Clock,
  Database,
  Copy,
  ExternalLink,
  ThumbsUp,
  ThumbsDown,
  FileSpreadsheet,
  FileJson,
  FileCode,
  Ticket,
  Pencil,
  List,
  Search,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import type { AnalyseResponse } from "../types";
import {
  copyDefectToClipboard,
  exportAllDefectsAsCSV,
  exportAllDefectsAsJSON,
  pushDefectToJira,
  autoIngestToKB,
  fetchKBProjects,
  createKBProject,
  bulkSaveToKB,
} from "../services/defect-intelligence.service";
import { SharedSaveToKBPanel } from "@/components/knowledge/SharedSaveToKBPanel";

type Tab = "dashboard" | "testcases" | "insights" | "markdown";

const CATEGORY_OPTIONS = [
  "Application Bug",
  "API / Integration Issue",
  "UI / Frontend Issue",
  "Data / Validation Issue",
  "Security / Auth Issue",
  "Performance / Timeout",
  "Environment / Config Issue",
  "Network / Connectivity",
  "Script Issue",
  "Other",
];

const SEVERITY_OPTIONS = ["Critical", "High", "Medium", "Low"];

interface ResultsDashboardProps {
  result: AnalyseResponse;
  reportName?: string;
}

// Helper function to parse observation text and extract structured insights
function parseObservation(observation: string): {
  summary: string;
  keyInsights: string[];
  dominantIssue?: { category: string; percentage: string };
  secondaryAreas?: string[];
} {
  if (!observation) return { summary: '', keyInsights: [] };
  
  // Extract the main summary (first paragraph before any ### or |)
  let summary = observation;
  const sectionIndex = Math.min(
    observation.indexOf('###') > -1 ? observation.indexOf('###') : 9999,
    observation.indexOf('**Key Insights') > -1 ? observation.indexOf('**Key Insights') : 9999,
    observation.indexOf('| Issue') > -1 ? observation.indexOf('| Issue') : 9999
  );
  if (sectionIndex < 9999) {
    summary = observation.substring(0, sectionIndex).trim();
  }
  
  // Clean up markdown formatting
  summary = summary
    .replace(/\*\*/g, '')
    .replace(/\n+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  
  // Limit summary length
  if (summary.length > 600) {
    summary = summary.substring(0, 600) + '...';
  }
  
  // Extract key insights from "Key Insights:" section
  const keyInsights: string[] = [];
  const insightsStart = observation.indexOf('**Key Insights');
  if (insightsStart > -1) {
    const insightsEnd = observation.indexOf('###', insightsStart);
    const insightsSection = insightsEnd > -1 
      ? observation.substring(insightsStart, insightsEnd) 
      : observation.substring(insightsStart, insightsStart + 1500);
    
    const insightLines = insightsSection.split('\n').filter(line => line.trim().startsWith('-'));
    insightLines.forEach(line => {
      const cleaned = line.replace(/^-\s*/, '').replace(/\*\*/g, '').trim();
      if (cleaned.length > 10) {
        keyInsights.push(cleaned);
      }
    });
  }
  
  // Extract dominant issue info
  let dominantIssue: { category: string; percentage: string } | undefined;
  const dominantMatch = observation.match(/\*\*([^*]+) dominance:\*\*[^0-9]*(\d+\.?\d*%)/i) ||
                        observation.match(/([A-Za-z\s]+Issues?) dominat[^\d]*(\d+\.?\d*%)/i);
  if (dominantMatch) {
    dominantIssue = {
      category: dominantMatch[1].replace(/\*\*/g, '').trim(),
      percentage: dominantMatch[2]
    };
  }
  
  // Extract secondary focus areas
  const secondaryAreas: string[] = [];
  const secondaryMatch = observation.match(/Secondary focus areas?:\*?\*?\s*([^*\n]+)/i);
  if (secondaryMatch) {
    const areas = secondaryMatch[1].split(',').map(a => a.trim()).filter(a => a.length > 3);
    secondaryAreas.push(...areas);
  }
  
  return { summary, keyInsights, dominantIssue, secondaryAreas };
}

// Helper function to clean raw text that may contain markdown/table artifacts
function cleanRawText(text: string): string {
  if (!text) return '';
  return text
    // Remove markdown tables
    .replace(/\|[^\n]+\|/g, '')
    .replace(/\|-+\|/g, '')
    // Remove cluster markers
    .replace(/---?CLUSTER\s*(START|END)---?/gi, '')
    // Remove section headers like "### B." or "## C."
    .replace(/###?\s*[A-Z]\d?\.\s*[^\n]*/gi, '')
    // Remove emojis from category headers
    .replace(/[🔧🖥️📊🌐🔍🚨⚠️📋]/g, '')
    // Remove "Issue Category:" lines
    .replace(/Issue Category:[^\n]*/gi, '')
    // Remove "Cluster Name:" lines  
    .replace(/Cluster Name:[^\n]*/gi, '')
    // Remove lines starting with | (table rows)
    .replace(/^\s*\|.*$/gm, '')
    // Clean multiple newlines/spaces
    .replace(/\n{2,}/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Check if text contains table/markdown artifacts
function hasArtifacts(text: string): boolean {
  if (!text) return false;
  return text.includes('|') || 
         text.includes('CLUSTER') || 
         text.includes('###') ||
         text.includes('Issue Category:');
}

/** Strip common markdown artifacts from LLM-generated text for clean HTML rendering */
function cleanMd(text: string): string {
  if (!text) return '';
  return text
    .replace(/\*\*/g, '')           // bold markers
    .replace(/\*/g, '')             // italic markers
    .replace(/^\s*[-•]\s+/gm, '')  // leading list bullets
    .replace(/^\s*\d+\.\s+/gm, '') // leading numbered list
    .replace(/^\s*#{1,4}\s*/gm, '') // heading markers
    .replace(/\[\s*\]/g, '')        // empty brackets [ ]
    .replace(/\[([^\]]+)\]/g, '$1') // [text] → text
    .replace(/`([^`]+)`/g, '$1')    // inline code
    .trim();
}

function ClampedErrorText({ error, errorKey, expandedErrors, setExpandedErrors }: {
  error: string;
  errorKey: string;
  expandedErrors: Set<string>;
  setExpandedErrors: React.Dispatch<React.SetStateAction<Set<string>>>;
}) {
  const textRef = useRef<HTMLSpanElement>(null);
  const [isClamped, setIsClamped] = useState(false);
  const isExpanded = expandedErrors.has(errorKey);

  useEffect(() => {
    const el = textRef.current;
    if (el && !isExpanded) {
      setIsClamped(el.scrollHeight > el.clientHeight);
    }
  }, [error, isExpanded]);

  const toggle = (e: React.MouseEvent) => {
    e.stopPropagation();
    setExpandedErrors((prev) => {
      const next = new Set(prev);
      if (next.has(errorKey)) next.delete(errorKey); else next.add(errorKey);
      return next;
    });
  };

  return (
    <div className="relative">
      <span
        ref={textRef}
        className={cn(
          "text-xs text-red-600 dark:text-red-400",
          !isExpanded && "line-clamp-2"
        )}
      >
        {error}
        {isExpanded && isClamped && (
          <>
            {" "}
            <button onClick={toggle} className="text-[10px] text-blue-600 dark:text-blue-400 hover:underline font-medium inline">
              Show less
            </button>
          </>
        )}
      </span>
      {!isExpanded && isClamped && (
        <button
          onClick={toggle}
          className="absolute bottom-0 right-0 text-[10px] text-blue-600 dark:text-blue-400 hover:underline font-medium bg-white dark:bg-zinc-900 pl-1"
        >
          Show more
        </button>
      )}
    </div>
  );
}

function cleanCategoryLabel(text: string): string {
  const cleaned = cleanMd(text || "Uncategorized")
    .replace(/^\[|\]$/g, "")
    .replace(/[._-]+/g, " ")
    .replace(/\s*\/\s*/g, " / ")
    .replace(/\s+/g, " ")
    .trim();

  if (!cleaned) return "Uncategorized";

  return cleaned
    .split(" ")
    .map((word) => {
      const upper = word.toUpperCase();
      if (["API", "UI", "DB", "QA", "UX", "SSO"].includes(upper)) return upper;
      if (word === "/") return word;
      return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
    })
    .join(" ");
}

export function ResultsDashboard({ result, reportName = "report" }: ResultsDashboardProps) {
  const [tab, setTab] = useState<Tab>("dashboard");
  const [expandedClusters, setExpandedClusters] = useState<Set<string>>(new Set());
  const [showKBPanel, setShowKBPanel] = useState(false);
  const [feedback, setFeedback] = useState<Record<string, "up" | "down">>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [jiraPushing, setJiraPushing] = useState<string | null>(null);
  const [toast, setToast] = useState<{ msg: string; type: "success" | "error" } | null>(null);
  const [kbIngested, setKbIngested] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [categoryOverrides, setCategoryOverrides] = useState<Record<string, string>>({});
  const [severityOverrides, setSeverityOverrides] = useState<Record<string, string>>({});
  const [editingTag, setEditingTag] = useState<{ id: string; field: "category" | "severity" } | null>(null);
  const [expandedErrors, setExpandedErrors] = useState<Set<string>>(new Set());
  const [tcFailureTypeOverrides, setTcFailureTypeOverrides] = useState<Record<string, string>>({});
  const [tcFilter, setTcFilter] = useState<string>("all");
  const [tcSearch, setTcSearch] = useState<string>("");
  const [tcEditingRow, setTcEditingRow] = useState<string | null>(null);
  const [expandedTcRows, setExpandedTcRows] = useState<Set<string>>(new Set());
  const [drillView, setDrillView] = useState<"cluster" | "testcase">("testcase");
  const [expandedDrillClusters, setExpandedDrillClusters] = useState<Set<string>>(new Set());
  const [unclusteredSearch, setUnclusteredSearch] = useState<string>("");
  const [manualAssignments, setManualAssignments] = useState<Record<string, string>>({});  // tcKey -> clusterId
  const reclassifyRef = useRef<HTMLDivElement>(null);
  const tcReclassifyRef = useRef<HTMLDivElement>(null);
  const analysis = result.analysis;
  const keyTakeaways = (analysis as any)?.keyTakeaways || (analysis as any)?.takeaways;
  const recommendations = (analysis as any)?.recommendations;
  const priorityMatrix = (analysis as any)?.priorityMatrix || (analysis as any)?.priority_matrix || {
    critical: [],
    high: [],
    medium: [],
    ongoing: [],
  };

  // Close reclassify dropdowns on click-outside or Escape
  useEffect(() => {
    if (!editingTag) return;
    const handleClick = (e: MouseEvent) => {
      if (reclassifyRef.current && !reclassifyRef.current.contains(e.target as Node)) {
        setEditingTag(null);
      }
    };
    const handleKey = (e: KeyboardEvent) => { if (e.key === "Escape") setEditingTag(null); };
    document.addEventListener("mousedown", handleClick);
    document.addEventListener("keydown", handleKey);
    return () => { document.removeEventListener("mousedown", handleClick); document.removeEventListener("keydown", handleKey); };
  }, [editingTag]);

  // Close TC-level reclassify dropdown on click-outside or Escape
  useEffect(() => {
    if (!tcEditingRow) return;
    const handleClick = (e: MouseEvent) => {
      if (tcReclassifyRef.current && !tcReclassifyRef.current.contains(e.target as Node)) {
        setTcEditingRow(null);
      }
    };
    const handleKey = (e: KeyboardEvent) => { if (e.key === "Escape") setTcEditingRow(null); };
    document.addEventListener("mousedown", handleClick);
    document.addEventListener("keydown", handleKey);
    return () => { document.removeEventListener("mousedown", handleClick); document.removeEventListener("keydown", handleKey); };
  }, [tcEditingRow]);

  // Helper to get effective category/severity with human overrides
  const getEffectiveCategory = (cluster: any) => {
    const rawCategory = categoryOverrides[cluster.id] || cluster.issueCategory || "Uncategorized";
    return cleanCategoryLabel(rawCategory);
  };
  const clusterNeedsReview = (cluster: any) => cluster.needsReview && !(cluster.id in categoryOverrides);
  const getEffectiveSeverity = (cluster: any) => severityOverrides[cluster.id] || cluster.impactLevel || "Medium";
  const isOverridden = (clusterId: string) => clusterId in categoryOverrides || clusterId in severityOverrides;

  // Flat list of all test cases across all clusters for the Test Cases tab
  const allTestCases = (analysis?.failureClusters ?? []).flatMap((cluster: any, cIdx: number) =>
    (cluster.testCases ?? []).map((tc: any, tIdx: number) => {
      const key = `${cluster.id || `cluster-${cIdx}`}-tc-${tIdx}`;
      return {
        key,
        tc,
        clusterLabel: cluster.label || `Cluster ${cIdx + 1}`,
        clusterId: cluster.id || `cluster-${cIdx}`,
        defaultFailureType: getEffectiveCategory(cluster),
        rootCause: cluster.rootCause || "",
        suggestedFix: cluster.suggestedFix || "",
        impactLevel: cluster.impactLevel || "Medium",
      };
    })
  );
  const getEffectiveTcFailureType = (key: string, defaultType: string) =>
    tcFailureTypeOverrides[key] || defaultType;

  const downloadFile = (content: string, filename: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const showToast = useCallback((msg: string, type: "success" | "error" = "success") => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3000);
  }, []);

  const handleCopyDefect = (cluster: Record<string, unknown>, id: string) => {
    copyDefectToClipboard(cluster);
    setCopiedId(id);
    showToast("Defect template copied to clipboard");
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handlePushToJira = async (cluster: Record<string, unknown>, id: string) => {
    setJiraPushing(id);
    const res = await pushDefectToJira(cluster);
    setJiraPushing(null);
    if (res.success) {
      showToast(`Created Jira issue: ${res.key}`);
    } else {
      showToast(res.error || "Jira push failed", "error");
    }
  };

  // Build a single-test-case defect payload using the parent cluster's
  // root cause / suggested fix as context. Shape mirrors what
  // copyDefectToClipboard / pushDefectToJira already accept.
  const buildTestCaseDefect = (
    tc: { name: string; status?: string; error?: string; scenario?: string },
    parentCluster: any,
    overrideCategory?: string,
  ) => ({
    label: tc.name || "Unknown Test",
    rootCause: parentCluster?.rootCause || "",
    suggestedFix: parentCluster?.suggestedFix || "",
    impactLevel: parentCluster?.impactLevel || "Medium",
    issueCategory: overrideCategory || parentCluster?.issueCategory || parentCluster?.category || "Other",
    count: 1,
    testCases: [{ name: tc.name }],
  });

  const handleFeedback = (itemId: string, isPositive: boolean) => {
    setFeedback((prev) => ({ ...prev, [itemId]: isPositive ? "up" : "down" }));
  };

  const handleAutoIngest = async () => {
    if (kbIngested) return;
    // Build an AnalysisResult-like object from the adapter's data
    const analysisResult = result.__rawResult;
    if (analysisResult) {
      const res = await autoIngestToKB(analysisResult as Parameters<typeof autoIngestToKB>[0]);
      if (res.success) {
        setKbIngested(true);
        showToast(`Saved ${res.created ?? 0} patterns to Knowledge Base`);
      } else {
        showToast(res.error || "KB ingest failed", "error");
      }
    } else {
      showToast("Raw analysis data not available for KB ingest", "error");
    }
  };

  // Build KB items from analysis for SharedSaveToKBPanel
  const buildKBItems = () => {
    const items: { title: string; content: string; content_type?: string; metadata?: Record<string, unknown> }[] = [];
    for (const cluster of analysis?.failureClusters ?? []) {
      items.push({
        title: `Defect Pattern: ${cluster.label || "Unknown"}`,
        content: [
          `Root Cause: ${cluster.rootCause || "Not identified"}`,
          `Fix: ${cluster.suggestedFix || "None"}`,
          `Category: ${cleanCategoryLabel(cluster.issueCategory || cluster.category || "Uncategorized")}`,
          `Severity: ${cluster.impactLevel || "Medium"}`,
          `Affected: ${cluster.count ?? 0} tests`,
        ].join("\n"),
        content_type: "documentation",
        metadata: { source: "defect-intelligence", type: "defect_pattern" },
      });
    }
    return items;
  };

  // Generate improved HTML report for download
  const generateDownloadHTML = () => {
    const timestamp = new Date().toLocaleString();
    const summary = analysis?.summary || { totalCases: 0, passed: 0, failed: 0, blocked: 0, passRate: 0, observation: '' };
    const issueCategories = analysis?.issueCategories || [];
    const failureClusters = analysis?.failureClusters || [];
    const errorPatterns = analysis?.errorPatterns || [];
    const moduleHotspots = analysis?.moduleHotspots || [];
    const keyTakeaways = analysis?.keyTakeaways || { primaryFailureModes: [], systemicAnalysis: '', qualityRiskHotspots: '' };
    const recommendations = analysis?.recommendations || { quickWins: [], sprintFocus: [], mediumTerm: [] };
    const priorityMatrix = analysis?.priorityMatrix || { critical: [], high: [], medium: [], ongoing: [] };
    const aiMeta = (analysis as any)?.aiMetadata;

    const getHtmlCategoryColor = (cat: string) => {
      const c = (cat || "").toLowerCase();
      if (c.includes("application") || c.includes("app bug") || c.includes("functional"))
        return { bg: "#fee2e2", text: "#b91c1c", dot: "#ef4444", border: "#fecaca" };
      if (c.includes("api") || c.includes("service") || c.includes("integration"))
        return { bg: "#ffedd5", text: "#c2410c", dot: "#f97316", border: "#fed7aa" };
      if (c.includes("ui") || c.includes("frontend") || c.includes("display") || c.includes("layout"))
        return { bg: "#f3e8ff", text: "#7e22ce", dot: "#a855f7", border: "#e9d5ff" };
      if (c.includes("data") || c.includes("database") || c.includes("validation"))
        return { bg: "#dbeafe", text: "#1d4ed8", dot: "#3b82f6", border: "#bfdbfe" };
      if (c.includes("auth") || c.includes("security") || c.includes("permission"))
        return { bg: "#fce7f3", text: "#be185d", dot: "#ec4899", border: "#fbcfe8" };
      if (c.includes("perf") || c.includes("timeout") || c.includes("slow"))
        return { bg: "#fef3c7", text: "#b45309", dot: "#f59e0b", border: "#fde68a" };
      if (c.includes("env") || c.includes("config") || c.includes("infra") || c.includes("setup"))
        return { bg: "#ccfbf1", text: "#0f766e", dot: "#14b8a6", border: "#99f6e4" };
      if (c.includes("network") || c.includes("connect"))
        return { bg: "#cffafe", text: "#0e7490", dot: "#06b6d4", border: "#a5f3fc" };
      return { bg: "#f3f4f6", text: "#374151", dot: "#6b7280", border: "#e5e7eb" };
    };

    return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Defect Intelligence Report - ${timestamp}</title>
    <style>
        :root {
            --primary: #6366f1;
            --primary-dark: #4f46e5;
            --success: #10b981;
            --warning: #f59e0b;
            --danger: #ef4444;
            --info: #3b82f6;
            --gray-50: #f9fafb;
            --gray-100: #f3f4f6;
            --gray-200: #e5e7eb;
            --gray-300: #d1d5db;
            --gray-600: #4b5563;
            --gray-700: #374151;
            --gray-800: #1f2937;
            --gray-900: #111827;
        }
        
        * { box-sizing: border-box; margin: 0; padding: 0; }
        
        body {
            font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
            background: linear-gradient(135deg, #f8fafc 0%, #f1f5f9 100%);
            color: var(--gray-800);
            line-height: 1.6;
            min-height: 100vh;
        }
        
        .container {
            max-width: 1200px;
            margin: 0 auto;
            padding: 40px 24px;
        }
        
        .header {
            text-align: center;
            margin-bottom: 48px;
        }
        
        .header h1 {
            font-size: 2.5rem;
            font-weight: 700;
            background: linear-gradient(135deg, var(--primary) 0%, #8b5cf6 100%);
            -webkit-background-clip: text;
            -webkit-text-fill-color: transparent;
            background-clip: text;
            margin-bottom: 8px;
        }
        
        .header .subtitle {
            color: var(--gray-600);
            font-size: 0.95rem;
        }
        
        .card {
            background: white;
            border-radius: 16px;
            box-shadow: 0 4px 6px -1px rgba(0,0,0,0.1), 0 2px 4px -2px rgba(0,0,0,0.1);
            margin-bottom: 24px;
            overflow: hidden;
        }
        
        .card-header {
            padding: 20px 24px;
            border-bottom: 1px solid var(--gray-100);
            display: flex;
            align-items: center;
            gap: 12px;
        }
        
        .card-header h2 {
            font-size: 1.25rem;
            font-weight: 600;
            color: var(--gray-800);
        }
        
        .card-header .icon {
            width: 40px;
            height: 40px;
            border-radius: 10px;
            display: flex;
            align-items: center;
            justify-content: center;
            font-size: 1.25rem;
        }
        
        .card-body { padding: 24px; }
        
        .summary-grid {
            display: grid;
            grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
            gap: 20px;
        }
        
        .stat-card {
            padding: 24px;
            border-radius: 12px;
            text-align: center;
        }
        
        .stat-card.total { background: linear-gradient(135deg, var(--gray-100) 0%, var(--gray-50) 100%); }
        .stat-card.passed { background: linear-gradient(135deg, #d1fae5 0%, #ecfdf5 100%); }
        .stat-card.failed { background: linear-gradient(135deg, #fee2e2 0%, #fef2f2 100%); }
        .stat-card.rate { background: linear-gradient(135deg, #e0e7ff 0%, #eef2ff 100%); }
        
        .stat-value {
            font-size: 2.5rem;
            font-weight: 700;
            line-height: 1;
            margin-bottom: 8px;
        }
        
        .stat-card.passed .stat-value { color: var(--success); }
        .stat-card.failed .stat-value { color: var(--danger); }
        .stat-card.rate .stat-value { color: var(--primary); }
        
        .stat-label {
            font-size: 0.875rem;
            color: var(--gray-600);
            font-weight: 500;
            text-transform: uppercase;
            letter-spacing: 0.05em;
        }
        
        .table-wrapper { overflow-x: auto; }
        
        table {
            width: 100%;
            border-collapse: collapse;
        }
        
        th, td {
            padding: 14px 16px;
            text-align: left;
            border-bottom: 1px solid var(--gray-100);
        }
        
        th {
            background: var(--gray-50);
            font-weight: 600;
            font-size: 0.75rem;
            text-transform: uppercase;
            letter-spacing: 0.05em;
            color: var(--gray-600);
        }
        
        tr:hover td { background: var(--gray-50); }
        
        .badge {
            display: inline-flex;
            align-items: center;
            padding: 4px 10px;
            border-radius: 9999px;
            font-size: 0.75rem;
            font-weight: 600;
        }
        
        .badge-critical { background: #fee2e2; color: #991b1b; }
        .badge-high { background: #ffedd5; color: #c2410c; }
        .badge-medium { background: #fef3c7; color: #b45309; }
        .badge-low { background: #d1fae5; color: #065f46; }
        
        .cluster {
            border: 1px solid var(--gray-200);
            border-radius: 12px;
            margin-bottom: 16px;
            overflow: hidden;
        }
        
        .cluster-header {
            padding: 20px;
            background: var(--gray-50);
            display: flex;
            justify-content: space-between;
            align-items: center;
        }
        
        .cluster-title {
            font-weight: 600;
            color: var(--gray-800);
        }
        
        .cluster-meta {
            display: flex;
            gap: 12px;
            margin-top: 4px;
            font-size: 0.875rem;
            color: var(--gray-600);
        }
        
        .cluster-content {
            padding: 24px;
            border-top: 1px solid var(--gray-200);
        }
        
        .cluster-section {
            margin-bottom: 20px;
        }
        
        .cluster-section h4 {
            font-size: 0.875rem;
            font-weight: 600;
            text-transform: uppercase;
            letter-spacing: 0.05em;
            color: var(--gray-500);
            margin-bottom: 8px;
        }
        
        .root-cause-box {
            background: var(--gray-50);
            border-left: 4px solid var(--danger);
            padding: 16px;
            border-radius: 0 8px 8px 0;
        }
        
        .fix-box {
            background: #ecfdf5;
            border-left: 4px solid var(--success);
            padding: 16px;
            border-radius: 0 8px 8px 0;
        }
        
        .rec-grid {
            display: grid;
            grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
            gap: 20px;
        }
        
        .rec-card {
            padding: 20px;
            border-radius: 12px;
        }
        
        .rec-card.quick-wins {
            background: linear-gradient(135deg, #d1fae5 0%, #ecfdf5 100%);
            border: 1px solid #a7f3d0;
        }
        
        .rec-card.sprint {
            background: linear-gradient(135deg, #ffedd5 0%, #fff7ed 100%);
            border: 1px solid #fed7aa;
        }
        
        .rec-card.medium {
            background: linear-gradient(135deg, #dbeafe 0%, #eff6ff 100%);
            border: 1px solid #bfdbfe;
        }
        
        .rec-card h4 {
            font-size: 0.875rem;
            font-weight: 600;
            text-transform: uppercase;
            letter-spacing: 0.05em;
            margin-bottom: 12px;
        }
        
        .rec-card.quick-wins h4 { color: #065f46; }
        .rec-card.sprint h4 { color: #c2410c; }
        .rec-card.medium h4 { color: #1e40af; }
        
        .rec-list {
            list-style: none;
        }
        
        .rec-list li {
            padding: 8px 0;
            padding-left: 24px;
            position: relative;
            font-size: 0.9rem;
        }
        
        .rec-list li::before {
            content: "→";
            position: absolute;
            left: 0;
            color: var(--gray-400);
        }
        
        .priority-grid {
            display: grid;
            grid-template-columns: repeat(auto-fit, minmax(250px, 1fr));
            gap: 16px;
        }
        
        .priority-card {
            padding: 20px;
            border-radius: 12px;
        }
        
        .priority-card.critical {
            background: linear-gradient(135deg, #fee2e2 0%, #fef2f2 100%);
            border: 2px solid #fca5a5;
        }
        
        .priority-card.high {
            background: linear-gradient(135deg, #ffedd5 0%, #fff7ed 100%);
            border: 2px solid #fdba74;
        }
        
        .priority-card.medium {
            background: linear-gradient(135deg, #fef3c7 0%, #fffbeb 100%);
            border: 2px solid #fcd34d;
        }
        
        .priority-card.ongoing {
            background: linear-gradient(135deg, var(--gray-100) 0%, var(--gray-50) 100%);
            border: 2px solid var(--gray-200);
        }
        
        .priority-card h4 {
            font-weight: 600;
            margin-bottom: 12px;
            display: flex;
            align-items: center;
            gap: 8px;
        }
        
        .priority-card.critical h4 { color: #991b1b; }
        .priority-card.high h4 { color: #c2410c; }
        .priority-card.medium h4 { color: #b45309; }
        .priority-card.ongoing h4 { color: var(--gray-600); }
        
        .priority-list {
            list-style: none;
        }
        
        .priority-list li {
            padding: 6px 0;
            font-size: 0.875rem;
            border-bottom: 1px dashed var(--gray-200);
        }
        
        .priority-list li:last-child { border-bottom: none; }
        
        .takeaway-section {
            margin-bottom: 20px;
        }
        
        .tc-row {
            border: 1px solid var(--gray-200);
            border-radius: 8px;
            margin-bottom: 8px;
            overflow: hidden;
        }
        
        .tc-row-main {
            display: grid;
            grid-template-columns: minmax(0,2fr) 90px minmax(0,2.5fr);
            gap: 12px;
            padding: 10px 14px;
            background: var(--gray-50);
            align-items: start;
        }
        
        .tc-name { font-weight: 600; font-size: 0.85rem; color: var(--gray-800); word-break: break-word; }
        .tc-scenario { font-size: 0.72rem; color: var(--gray-500); margin-top: 2px; }
        .tc-error { font-size: 0.82rem; color: var(--danger); word-break: break-word; }
        
        .tc-detail {
            display: grid;
            grid-template-columns: 1fr 1fr;
            gap: 0;
            border-top: 1px solid var(--gray-100);
        }
        
        .tc-detail-root {
            padding: 10px 14px;
            background: #fff5f5;
            border-right: 1px solid var(--gray-100);
        }
        
        .tc-detail-fix {
            padding: 10px 14px;
            background: #f0fdf4;
        }
        
        .tc-detail-label {
            font-size: 0.68rem;
            font-weight: 700;
            text-transform: uppercase;
            letter-spacing: 0.06em;
            margin-bottom: 4px;
        }
        
        .tc-detail-root .tc-detail-label { color: #b91c1c; }
        .tc-detail-fix .tc-detail-label { color: #15803d; }
        .tc-detail-text { font-size: 0.8rem; color: var(--gray-700); line-height: 1.5; }
        
        .all-failures-grid {
          display: flex;
          flex-direction: column;
          border: 1px solid var(--gray-200);
          border-radius: 12px;
          overflow: hidden;
          background: white;
        }

        .all-failures-grid-head,
        .all-failures-grid-row {
          display: grid;
          grid-template-columns: minmax(0, 2fr) minmax(0, 1.35fr) minmax(0, 1.25fr) minmax(0, 2fr);
          gap: 12px;
          align-items: start;
        }

        .all-failures-grid-head {
          background: var(--gray-50);
          border-bottom: 1px solid var(--gray-200);
          padding: 8px 12px;
          font-size: 0.7rem;
          font-weight: 700;
          text-transform: uppercase;
          letter-spacing: 0.05em;
          color: var(--gray-500);
        }

        .all-failures-item {
          border-bottom: 1px solid var(--gray-100);
        }

        .all-failures-item:last-child {
          border-bottom: none;
        }

        .all-failures-item > details {
          width: 100%;
        }

        .all-failures-grid-row {
          padding: 9px 12px;
          background: #fff;
        }

        .all-failures-item > details > summary:hover {
          background: var(--gray-50);
        }
        
        .takeaway-section h4 {
            font-size: 0.875rem;
            font-weight: 600;
            color: var(--gray-700);
            margin-bottom: 8px;
            display: flex;
            align-items: center;
            gap: 8px;
        }
        
        .takeaway-list {
            list-style: disc;
            padding-left: 20px;
        }
        
        .takeaway-list li {
            padding: 4px 0;
            color: var(--gray-700);
        }
        
        .patterns-grid {
            display: grid;
            grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
            gap: 20px;
        }
        
        .pattern-item {
            display: flex;
            align-items: center;
            gap: 12px;
            padding: 12px;
            background: var(--gray-50);
            border-radius: 8px;
            margin-bottom: 8px;
        }
        
        .pattern-count {
            background: var(--primary);
            color: white;
            width: 32px;
            height: 32px;
            border-radius: 8px;
            display: flex;
            align-items: center;
            justify-content: center;
            font-weight: 600;
            font-size: 0.875rem;
        }
        
        .hotspot-item {
            display: flex;
            justify-content: space-between;
            align-items: center;
            padding: 12px;
            background: var(--gray-50);
            border-radius: 8px;
            margin-bottom: 8px;
        }
        
        .footer {
            text-align: center;
            padding: 32px;
            color: var(--gray-500);
            font-size: 0.875rem;
        }
        
        .footer-logo {
            font-weight: 700;
            background: linear-gradient(135deg, var(--primary) 0%, #8b5cf6 100%);
            -webkit-background-clip: text;
            -webkit-text-fill-color: transparent;
            background-clip: text;
        }
        
        .ai-badge {
            display: inline-flex;
            align-items: center;
            gap: 6px;
            padding: 6px 14px;
            background: linear-gradient(135deg, #8b5cf6 0%, #6366f1 50%, #3b82f6 100%);
            color: white;
            border-radius: 20px;
            font-size: 0.75rem;
            font-weight: 600;
            letter-spacing: 0.02em;
            margin-top: 12px;
        }
        
        .ai-fix-box {
            position: relative;
            background: linear-gradient(135deg, #f0fdf4 0%, #ecfdf5 50%, #eff6ff 100%);
            border: 1px solid #86efac;
            border-left: 4px solid #22c55e;
            border-radius: 8px;
            padding: 16px 16px 16px 44px;
        }
        
        .ai-fix-box::before {
            content: '✨';
            position: absolute;
            left: 14px;
            top: 16px;
            font-size: 16px;
        }
        
        .ai-fix-label {
            display: flex;
            align-items: center;
            gap: 6px;
            font-size: 0.7rem;
            font-weight: 700;
            text-transform: uppercase;
            letter-spacing: 0.05em;
            color: #15803d;
            margin-bottom: 8px;
        }
        
        .ai-pipeline {
            display: grid;
            grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
            gap: 12px;
            margin-top: 16px;
        }
        
        .ai-pipeline-step {
            display: flex;
            align-items: center;
            gap: 10px;
            padding: 12px;
            background: var(--gray-50);
            border-radius: 10px;
            border: 1px solid var(--gray-100);
        }
        
        .ai-pipeline-step .step-num {
            width: 28px;
            height: 28px;
            border-radius: 50%;
            background: linear-gradient(135deg, var(--primary) 0%, #8b5cf6 100%);
            color: white;
            display: flex;
            align-items: center;
            justify-content: center;
            font-size: 0.7rem;
            font-weight: 700;
            flex-shrink: 0;
        }
        
        .ai-pipeline-step .step-label {
            font-size: 0.8rem;
            color: var(--gray-700);
            font-weight: 500;
        }
        
        .ai-pipeline-step.llm .step-num {
            background: linear-gradient(135deg, #f59e0b 0%, #f97316 100%);
        }
        
        @media print {
            body { background: white; }
            .card { box-shadow: none; border: 1px solid var(--gray-200); }
        }
    </style>
</head>
<body>
    <div class="container">
        <div class="header">
            <h1>🔍 Defect Intelligence Report</h1>
            <p class="subtitle">Generated on ${timestamp} • Powered by ZenseAI.QI</p>
            ${aiMeta ? `<div class="ai-badge">✨ AI-Analyzed with ${aiMeta.model} (${aiMeta.provider})${aiMeta.eval_model ? ` · 🔬 Eval: ${aiMeta.eval_model}` : ''}</div>` : ''}
        </div>
        
        <!-- Summary Dashboard -->
        <div class="card">
            <div class="card-header">
                <div class="icon" style="background: linear-gradient(135deg, var(--primary) 0%, #8b5cf6 100%); color: white;">📊</div>
                <h2>Executive Summary</h2>
            </div>
            <div class="card-body">
                <div class="summary-grid">
                    <div class="stat-card total">
                        <div class="stat-value">${summary.totalCases}</div>
                        <div class="stat-label">Total Tests</div>
                    </div>
                    <div class="stat-card passed">
                        <div class="stat-value">${summary.passed}</div>
                        <div class="stat-label">Passed</div>
                    </div>
                    <div class="stat-card failed">
                        <div class="stat-value">${summary.failed}</div>
                        <div class="stat-label">Failed</div>
                    </div>
                    <div class="stat-card rate">
                        <div class="stat-value">${(summary.passRate || 0).toFixed(1)}%</div>
                        <div class="stat-label">Pass Rate</div>
                    </div>
                </div>
                ${summary.observation || issueCategories.length > 0 ? (() => {
                    // Parse observation to extract clean summary
                    let cleanSummary = summary.observation || '';
                    // Find first section marker or key insights
                    const sectionIndex = summary.observation ? Math.min(
                        summary.observation.indexOf('###') > -1 ? summary.observation.indexOf('###') : 9999,
                        summary.observation.indexOf('**Key Insights') > -1 ? summary.observation.indexOf('**Key Insights') : 9999,
                        summary.observation.indexOf('| Issue') > -1 ? summary.observation.indexOf('| Issue') : 9999
                    ) : 9999;
                    if (sectionIndex < 9999 && summary.observation) {
                        cleanSummary = summary.observation.substring(0, sectionIndex).trim();
                    }
                    cleanSummary = cleanSummary
                        .replace(/\*\*/g, '')
                        .replace(/Verification:\s*[\d+()%\s=✅✓-]+/gi, '') // Remove verification math lines
                        .replace(/^\s*[\d\s+%=().-]+(?:✅|✓)?\s*$/gm, '') // Remove pure math lines
                        .replace(/^\s*\d+\s*\+\s*\d+(?:\s*\+\s*\d+)*\s*=\s*\d+\s*(?:✅|✓)?\s*$/gm, '') // Remove arithmetic
                        .replace(/\n+/g, ' ')
                        .replace(/\s+/g, ' ')
                        .trim();
                    
                    // Build insights from categories
                    const topCategories = issueCategories.slice(0, 3);
                    const categoryInsights = topCategories.map((cat: any) =>
                      `<li><strong>${cleanCategoryLabel(cat.category)}:</strong> ${cat.count} failures (${(cat.percentage || 0).toFixed(1)}% of failures)</li>`
                    ).join('');
                    
                    const failureRateNum = (1 - (summary.passRate || 0) / 100) * 100;
                    const failureRate = failureRateNum.toFixed(1);
                    const failureRateColor = failureRateNum > 50 ? '#ef4444' : '#f59e0b';
                    const riskColor = (summary.passRate || 0) > 80 ? '#10b981' : (summary.passRate || 0) > 50 ? '#f59e0b' : '#ef4444';
                    const riskLabel = (summary.passRate || 0) > 80 ? '🟢 Low' : (summary.passRate || 0) > 50 ? '🟡 Medium' : '🔴 Critical';
                    
                    return `
                <div style="margin-top: 24px; space-y: 8px;">
                    ${cleanSummary ? `
                    <div style="padding: 20px; background: linear-gradient(135deg, #eff6ff 0%, #f5f3ff 100%); border-radius: 12px; border-left: 4px solid var(--info); margin-bottom: 16px;">
                        <strong style="color: var(--info); display: flex; align-items: center; gap: 8px;">
                            💡 Key Observation
                        </strong>
                        <p style="margin-top: 12px; color: var(--gray-700); line-height: 1.7;">${cleanSummary}</p>
                    </div>
                    ` : ''}
                    ${topCategories.length > 0 ? `
                    <div style="padding: 20px; background: linear-gradient(135deg, #fff7ed 0%, #fef3c7 100%); border-radius: 12px; border-left: 4px solid #f59e0b; margin-bottom: 16px;">
                        <strong style="color: #d97706; display: flex; align-items: center; gap: 8px;">
                            📊 Top Issue Areas
                        </strong>
                        <ul style="margin-top: 12px; margin-left: 20px; color: var(--gray-700); line-height: 1.8;">
                            ${categoryInsights}
                        </ul>
                    </div>
                    ` : ''}
                    <div style="margin-top: 16px; display: grid; grid-template-columns: 1fr 1fr; gap: 12px;">
                        <div style="padding: 16px; background: rgba(239, 68, 68, 0.05); border-radius: 8px; border: 1px solid rgba(239, 68, 68, 0.2);">
                            <div style="font-size: 12px; color: #dc2626; font-weight: 600; text-transform: uppercase;">Failure Rate</div>
                            <div style="font-size: 28px; font-weight: 700; color: ${failureRateColor}; margin-top: 4px;">${failureRate}%</div>
                        </div>
                        <div style="padding: 16px; background: rgba(${(summary.passRate || 0) > 80 ? '16, 185, 129' : '245, 158, 11'}, 0.05); border-radius: 8px; border: 1px solid rgba(${(summary.passRate || 0) > 80 ? '16, 185, 129' : '245, 158, 11'}, 0.2);">
                            <div style="font-size: 12px; color: ${(summary.passRate || 0) > 80 ? '#059669' : '#d97706'}; font-weight: 600; text-transform: uppercase;">Risk Level</div>
                            <div style="font-size: 28px; font-weight: 700; color: ${riskColor}; margin-top: 4px;">${riskLabel}</div>
                        </div>
                    </div>
                </div>
                `;
                })() : ''}
            </div>
        </div>
        
        ${issueCategories.length > 0 ? `
        <!-- Issue Categories -->
        <div class="card">
            <div class="card-header">
                <div class="icon" style="background: linear-gradient(135deg, #f59e0b 0%, #fbbf24 100%); color: white;">📋</div>
                <h2>Issue Categories</h2>
            </div>
            <div class="card-body">
                <div class="table-wrapper">
                    <table>
                        <thead>
                            <tr>
                                <th>Category</th>
                                <th>Count</th>
                                <th>% of Failures</th>
                                <th>Impact</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${issueCategories.map((cat: any) => `
                            <tr>
                              <td><strong>${cleanCategoryLabel(cat.category)}</strong></td>
                                <td>${cat.count}</td>
                                <td>${(cat.percentage || cat.percentOfFailures || 0).toFixed(1)}%</td>
                                <td><span class="badge badge-${(cat.impactLevel || 'medium').toLowerCase()}">${cat.impactLevel || 'Medium'}</span></td>
                            </tr>
                            `).join('')}
                        </tbody>
                    </table>
                </div>
            </div>
        </div>
        ` : ''}
        
        ${(keyTakeaways.primaryFailureModes?.length > 0 || keyTakeaways.systemicAnalysis || keyTakeaways.qualityRiskHotspots) ? `
        <!-- Key Takeaways -->
        <div class="card">
            <div class="card-header">
                <div class="icon" style="background: linear-gradient(135deg, #10b981 0%, #34d399 100%); color: white;">🎯</div>
                <h2>Key Takeaways</h2>
            </div>
            <div class="card-body">
                ${keyTakeaways.primaryFailureModes?.length > 0 ? `
                <div class="takeaway-section">
                    <h4>🔴 Primary Failure Modes</h4>
                    <ul class="takeaway-list">
                        ${keyTakeaways.primaryFailureModes.map((mode: string) => `<li>${cleanMd(mode)}</li>`).join('')}
                    </ul>
                </div>
                ` : ''}
                ${keyTakeaways.systemicAnalysis ? `
                <div class="takeaway-section">
                    <h4>🔄 Systemic Analysis</h4>
                    <p style="color: var(--gray-700);">${keyTakeaways.systemicAnalysis}</p>
                </div>
                ` : ''}
                ${keyTakeaways.qualityRiskHotspots ? `
                <div class="takeaway-section">
                    <h4>⚠️ Quality Risk Hotspots</h4>
                    <p style="color: var(--gray-700);">${keyTakeaways.qualityRiskHotspots}</p>
                </div>
                ` : ''}
            </div>
        </div>
        ` : ''}
        
        ${(() => {
          const allTc2 = failureClusters.flatMap((cluster: any) =>
            (cluster.testCases || []).map((tc: any) => ({ tc, cluster }))
          );
          if (allTc2.length === 0) return '';
          return `
        <!-- All Failures — Test Case View (primary, shown first) -->
        <div class="card" style="overflow:visible;">
          <details open>
            <summary style="list-style:none;cursor:pointer;padding:0;">
              <div class="card-header" style="user-select:none;">
                <div class="icon" style="background:linear-gradient(135deg,#f97316 0%,#fb923c 100%);color:white;">📋</div>
                <h2 style="flex:1;">All Failures — Test Case View (${allTc2.length})</h2>
                <span class="collapse-chevron" style="font-size:0.85rem;color:var(--gray-500);margin-left:8px;transition:transform 0.2s;">▼</span>
              </div>
            </summary>
            <div class="card-body">
              <p style="color:var(--gray-500);font-size:0.8rem;margin-bottom:16px;">Every individual failed test case with its root cause and AI-suggested fix.</p>
            <div class="all-failures-grid">
              <div class="all-failures-grid-head">
                <div>Test Case</div>
                <div>Cluster</div>
                <div>Defect Type</div>
                <div>Error / Reason</div>
              </div>
                ${allTc2.map(({ tc, cluster }: any) => {
                  const defectType2 = cleanCategoryLabel(cluster.issueCategory || cluster.category || 'Uncategorized');
                  const defectColor2 = getHtmlCategoryColor(defectType2);
                  return `
                <div class="all-failures-item">
                    <details>
                      <summary class="all-failures-grid-row" style="list-style:none;cursor:pointer;">
                        <div style="display:flex;align-items:flex-start;gap:6px;">
                          <span class="row-chevron" style="font-size:0.7rem;color:#9ca3af;margin-top:2px;transition:transform 0.15s;">&#9660;</span>
                          <div>
                            <div style="font-size:0.83rem;font-weight:600;color:var(--gray-800);line-height:1.4;">${tc.name || 'Unknown'}</div>
                            ${tc.scenario && tc.scenario !== tc.name ? `<div style="font-size:0.7rem;color:var(--gray-500);margin-top:2px;">${tc.scenario}</div>` : ''}
                          </div>
                        </div>
                        <div style="padding-top:2px;">
                          <div style="font-size:0.82rem;font-weight:500;color:var(--gray-700);">${cluster.label || 'Cluster'}</div>
                        </div>
                        <div style="padding-top:2px;">
                          <span style="display:inline-flex;align-items:center;gap:6px;padding:3px 10px;border-radius:9999px;font-size:0.7rem;font-weight:600;background:${defectColor2.bg};color:${defectColor2.text};border:1px solid ${defectColor2.border};max-width:100%;">
                            <span style="width:6px;height:6px;border-radius:50%;background:${defectColor2.dot};flex-shrink:0;"></span>
                            <span style="white-space:normal;line-height:1.3;">${defectType2}</span>
                          </span>
                        </div>
                        <div style="font-size:0.8rem;color:var(--danger);padding-top:2px;word-break:break-word;">${tc.error || '<span style="color:var(--gray-400);font-style:italic;">—</span>'}</div>
                      </summary>
                      <div style="background:#f9fafb;border-top:1px solid var(--gray-200);padding:16px 24px;display:flex;flex-direction:column;gap:12px;">
                        ${cluster.rootCause ? `
                        <div>
                          <div style="font-size:0.68rem;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;color:#6b7280;margin-bottom:6px;">Root Cause</div>
                          <div style="background:#fef2f2;border-left:4px solid #ef4444;padding:12px 16px;border-radius:0 8px 8px 0;font-size:0.85rem;color:#374151;line-height:1.6;">${cleanMd(cluster.rootCause)}</div>
                        </div>` : ''}
                        ${cluster.suggestedFix ? `
                        <div>
                          <div style="font-size:0.68rem;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;color:#6b7280;margin-bottom:6px;display:flex;align-items:center;gap:4px;"><span>✨</span> AI-Suggested Fix</div>
                          <div style="background:linear-gradient(to right,#f0fdf4,#ecfdf5);border-left:4px solid #22c55e;padding:12px 16px;border-radius:0 8px 8px 0;">
                            <div style="font-size:0.68rem;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;color:#15803d;margin-bottom:4px;">AI Recommendation</div>
                            <div style="font-size:0.85rem;color:#374151;line-height:1.6;">${cleanMd(cluster.suggestedFix)}</div>
                          </div>
                        </div>` : ''}
                      </div>
                    </details>
                </div>
                `;
                }).join('')}
            </div>
          </div>
          </details>
        </div>
        <style>details[open] .collapse-chevron{transform:rotate(180deg);}details summary::-webkit-details-marker{display:none;}details[open] .row-chevron{transform:rotate(180deg);}</style>
        `;
        })()
        }

        ${failureClusters.length > 0 ? `
        <!-- Cluster View -->
        <div class="card" style="overflow:visible;">
          <details>
            <summary style="list-style:none;cursor:pointer;padding:0;">
              <div class="card-header" style="user-select:none;">
                <div class="icon" style="background:linear-gradient(135deg,#6366f1 0%,#8b5cf6 100%);color:white;">🔬</div>
                <h2 style="flex:1;">Failure Clusters — Cluster View (${failureClusters.length})</h2>
                <span class="collapse-chevron" style="font-size:0.85rem;color:var(--gray-500);margin-left:8px;transition:transform 0.2s;">▼</span>
              </div>
            </summary>
            <div class="card-body">
              <p style="color:var(--gray-500);font-size:0.8rem;margin-bottom:16px;">Failures grouped by cluster — expand each cluster to see member test cases. Click a cluster header to toggle.</p>
              <div style="display:flex;flex-direction:column;gap:12px;">
                ${failureClusters.map((cluster: any, cIdx: number) => {
                  const cat = cleanCategoryLabel(cluster.issueCategory || cluster.category || 'Uncategorized');
                  const cc = getHtmlCategoryColor(cat);
                  const sev = (cluster.impactLevel || 'Medium');
                  const tcs = cluster.testCases || [];
                  return `
                  <details ${cIdx === 0 ? 'open' : ''} style="border:1px solid var(--gray-200);border-radius:12px;overflow:hidden;background:white;">
                    <summary style="list-style:none;cursor:pointer;padding:14px 16px;display:flex;align-items:center;gap:10px;background:var(--gray-50);">
                      <span class="row-chevron" style="font-size:0.7rem;color:#9ca3af;transition:transform 0.15s;">&#9660;</span>
                      <strong style="flex:1;font-size:0.95rem;color:var(--gray-800);">${cleanMd(cluster.label || `Cluster ${cIdx + 1}`)}</strong>
                      <span style="display:inline-flex;align-items:center;gap:6px;padding:3px 10px;border-radius:9999px;font-size:0.7rem;font-weight:600;background:${cc.bg};color:${cc.text};border:1px solid ${cc.border};">
                        <span style="width:6px;height:6px;border-radius:50%;background:${cc.dot};"></span>
                        ${cat}
                      </span>
                      <span class="badge badge-${sev.toLowerCase()}" style="margin-left:0;">${sev}</span>
                      <span style="font-size:0.78rem;color:var(--gray-500);font-weight:500;">${cluster.count ?? tcs.length} test${(cluster.count ?? tcs.length) === 1 ? '' : 's'}${typeof cluster.percentOfFailures === 'number' && cluster.percentOfFailures > 0 ? ` · ${cluster.percentOfFailures}% of failures` : ''}</span>
                    </summary>
                    <div style="padding:16px 18px;display:flex;flex-direction:column;gap:14px;">
                      ${cluster.rootCause ? `
                      <div>
                        <div style="font-size:0.68rem;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;color:#6b7280;margin-bottom:6px;">Root Cause</div>
                        <div style="background:#fef2f2;border-left:4px solid #ef4444;padding:12px 16px;border-radius:0 8px 8px 0;font-size:0.88rem;color:#374151;line-height:1.6;">${cleanMd(cluster.rootCause)}</div>
                      </div>` : ''}
                      ${cluster.suggestedFix ? `
                      <div>
                        <div style="font-size:0.68rem;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;color:#6b7280;margin-bottom:6px;display:flex;align-items:center;gap:4px;"><span>✨</span> AI-Suggested Fix</div>
                        <div style="background:linear-gradient(to right,#f0fdf4,#ecfdf5);border-left:4px solid #22c55e;padding:12px 16px;border-radius:0 8px 8px 0;font-size:0.88rem;color:#374151;line-height:1.6;">${cleanMd(cluster.suggestedFix)}</div>
                      </div>` : ''}
                      ${tcs.length > 0 ? `
                      <div>
                        <div style="font-size:0.68rem;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;color:#6b7280;margin-bottom:8px;">Affected Test Cases (${tcs.length})</div>
                        <div style="border:1px solid var(--gray-200);border-radius:8px;overflow:hidden;">
                          <div style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.4fr) 90px;gap:12px;padding:8px 12px;background:var(--gray-50);font-size:0.7rem;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:var(--gray-500);border-bottom:1px solid var(--gray-200);">
                            <div>Test Case</div>
                            <div>Error / Reason</div>
                            <div>Status</div>
                          </div>
                          ${tcs.map((tc: any) => `
                          <div style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.4fr) 90px;gap:12px;padding:10px 12px;border-bottom:1px solid var(--gray-100);align-items:start;">
                            <div style="min-width:0;">
                              <div style="font-size:0.83rem;font-weight:600;color:var(--gray-800);line-height:1.4;word-break:break-word;">${cleanMd(tc.name || 'Unknown')}</div>
                              ${tc.scenario && tc.scenario !== tc.name ? `<div style="font-size:0.7rem;color:var(--gray-500);margin-top:2px;">${cleanMd(tc.scenario)}</div>` : ''}
                            </div>
                            <div style="font-size:0.8rem;color:var(--danger);word-break:break-word;line-height:1.5;">${tc.error ? cleanMd(tc.error) : '<span style="color:var(--gray-400);font-style:italic;">—</span>'}</div>
                            <div><span class="badge badge-${(tc.status || 'Failed').toLowerCase()}">${tc.status || 'Failed'}</span></div>
                          </div>`).join('')}
                        </div>
                      </div>` : ''}
                    </div>
                  </details>`;
                }).join('')}
              </div>
            </div>
          </details>
        </div>
        ` : ''}

        ${(recommendations.quickWins?.length > 0 || recommendations.sprintFocus?.length > 0 || recommendations.mediumTerm?.length > 0) ? `
        <!-- Recommendations -->
        <div class="card">
            <div class="card-header">
                <div class="icon" style="background: linear-gradient(135deg, #8b5cf6 0%, #a78bfa 100%); color: white;">💡</div>
                <h2>AI-Powered Recommendations</h2>
            </div>
            <div class="card-body">
                <p style="color: var(--gray-500); font-size: 0.8rem; margin-bottom: 16px;">✨ The following recommendations were generated by the AI Remediation Engine based on defect pattern analysis.</p>
                <div class="rec-grid">
                    ${recommendations.quickWins?.length > 0 ? `
                    <div class="rec-card quick-wins">
                        <h4>🚀 Quick Wins</h4>
                        <ul class="rec-list">
                            ${recommendations.quickWins.map((rec: string) => `<li>${cleanMd(rec)}</li>`).join('')}
                        </ul>
                    </div>
                    ` : ''}
                    ${recommendations.sprintFocus?.length > 0 ? `
                    <div class="rec-card sprint">
                        <h4>📋 Sprint Focus</h4>
                        <ul class="rec-list">
                            ${recommendations.sprintFocus.map((rec: string) => `<li>${cleanMd(rec)}</li>`).join('')}
                        </ul>
                    </div>
                    ` : ''}
                    ${recommendations.mediumTerm?.length > 0 ? `
                    <div class="rec-card medium">
                        <h4>🏗️ Medium Term</h4>
                        <ul class="rec-list">
                            ${recommendations.mediumTerm.map((rec: string) => `<li>${cleanMd(rec)}</li>`).join('')}
                        </ul>
                    </div>
                    ` : ''}
                </div>
            </div>
        </div>
        ` : ''}
        
        ${(priorityMatrix.critical?.length > 0 || priorityMatrix.high?.length > 0 || priorityMatrix.medium?.length > 0 || priorityMatrix.ongoing?.length > 0) ? `
        <!-- Priority Matrix -->
        <div class="card">
            <div class="card-header">
                <div class="icon" style="background: linear-gradient(135deg, #dc2626 0%, #f87171 100%); color: white;">🎯</div>
                <h2>Priority Matrix</h2>
            </div>
            <div class="card-body">
                <div class="priority-grid">
                    ${priorityMatrix.critical?.length > 0 ? `
                    <div class="priority-card critical">
                        <h4>🔴 Critical (${priorityMatrix.critical.length})</h4>
                        <ul class="priority-list">
                            ${priorityMatrix.critical.map((item: string) => `<li>${cleanMd(item)}</li>`).join('')}
                        </ul>
                    </div>
                    ` : ''}
                    ${priorityMatrix.high?.length > 0 ? `
                    <div class="priority-card high">
                        <h4>🟠 High (${priorityMatrix.high.length})</h4>
                        <ul class="priority-list">
                            ${priorityMatrix.high.map((item: string) => `<li>${cleanMd(item)}</li>`).join('')}
                        </ul>
                    </div>
                    ` : ''}
                    ${priorityMatrix.medium?.length > 0 ? `
                    <div class="priority-card medium">
                        <h4>🟡 Medium (${priorityMatrix.medium.length})</h4>
                        <ul class="priority-list">
                            ${priorityMatrix.medium.map((item: string) => `<li>${cleanMd(item)}</li>`).join('')}
                        </ul>
                    </div>
                    ` : ''}
                    ${priorityMatrix.ongoing?.length > 0 ? `
                    <div class="priority-card ongoing">
                        <h4>⚪ Ongoing (${priorityMatrix.ongoing.length})</h4>
                        <ul class="priority-list">
                            ${priorityMatrix.ongoing.map((item: string) => `<li>${cleanMd(item)}</li>`).join('')}
                        </ul>
                    </div>
                    ` : ''}
                </div>
            </div>
        </div>
        ` : ''}
        
        ${(errorPatterns.length > 0 || moduleHotspots.length > 0) ? `
        <!-- Error Patterns & Module Hotspots -->
        <div class="card">
            <div class="card-header">
                <div class="icon" style="background: linear-gradient(135deg, #06b6d4 0%, #22d3ee 100%); color: white;">📈</div>
                <h2>Patterns & Hotspots</h2>
            </div>
            <div class="card-body">
                <div class="patterns-grid">
                    ${errorPatterns.length > 0 ? `
                    <div>
                        <h4 style="margin-bottom: 16px; color: var(--gray-700);">🔥 Top Error Patterns</h4>
                        ${errorPatterns.slice(0, 5).map((p: any, i: number) => `
                        <div class="pattern-item">
                            <div class="pattern-count">${i + 1}</div>
                            <div style="flex: 1;">
                                <div style="font-weight: 500;">${cleanMd(p.pattern)}</div>
                                <div style="font-size: 0.8rem; color: var(--gray-500);">${p.count || p.occurrences || 0} occurrences</div>
                            </div>
                        </div>
                        `).join('')}
                    </div>
                    ` : ''}
                    ${moduleHotspots.length > 0 ? `
                    <div>
                        <h4 style="margin-bottom: 16px; color: var(--gray-700);">📍 Module Hotspots</h4>
                        ${moduleHotspots.slice(0, 5).map((h: any) => `
                        <div class="hotspot-item">
                            <span style="font-weight: 500;">${h.module}</span>
                            <span style="color: var(--danger); font-weight: 600;">${h.failureCount || h.failures || 0} failures</span>
                        </div>
                        `).join('')}
                    </div>
                    ` : ''}
                </div>
            </div>
        </div>
        ` : ''}
        
        <!-- AI Analysis Pipeline -->
        <div class="card">
            <div class="card-header">
                <div class="icon" style="background: linear-gradient(135deg, #8b5cf6 0%, #6366f1 100%); color: white;">⚙️</div>
                <h2>AI Analysis Pipeline</h2>
            </div>
            <div class="card-body">
                <p style="color: var(--gray-600); margin-bottom: 8px; font-size: 0.9rem;">This report was generated by a multi-agent AI pipeline. Each stage processes the data progressively to produce deeper insights.</p>
                ${aiMeta ? `<p style="color: var(--gray-500); font-size: 0.8rem; margin-bottom: 16px;">Model: <strong>${aiMeta.model}</strong> via ${aiMeta.provider}${aiMeta.eval_model ? ` · <span style="color: #7c3aed;">🔬 Eval: <strong>${aiMeta.eval_model}</strong></span>` : ''}</p>` : ''}
                <div class="ai-pipeline">
                    <div class="ai-pipeline-step"><div class="step-num">1</div><div class="step-label">File Parser</div></div>
                    <div class="ai-pipeline-step llm"><div class="step-num">2</div><div class="step-label">Failure Clusterer ✨</div></div>
                    <div class="ai-pipeline-step"><div class="step-num">3</div><div class="step-label">Root Cause Analyzer</div></div>
                    <div class="ai-pipeline-step llm"><div class="step-num">4</div><div class="step-label">Pattern Detector ✨</div></div>
                    <div class="ai-pipeline-step llm"><div class="step-num">5</div><div class="step-label">Remediation Engine ✨</div></div>
                    <div class="ai-pipeline-step"><div class="step-num">6</div><div class="step-label">Report Generator</div></div>
                </div>
                <p style="color: var(--gray-400); font-size: 0.75rem; margin-top: 16px;">✨ = LLM-powered stage</p>
            </div>
        </div>

        <div class="footer">
            <p>Generated by <span class="footer-logo">ZenseAI.QI</span> • Defect Intelligence Capability</p>
            <p style="margin-top: 4px;">Report Date: ${timestamp}</p>
        </div>
    </div>
</body>
</html>`;
  };

  const toggleCluster = (id: string) => {
    setExpandedClusters((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const tabs: { id: Tab; label: string; icon: React.ReactNode }[] = [
    { id: "dashboard", label: "Dashboard", icon: <BarChart3 className="w-4 h-4" /> },
    { id: "testcases", label: "Failure Drill-Down", icon: <List className="w-4 h-4" /> },
    { id: "insights", label: "Insights & Actions", icon: <Lightbulb className="w-4 h-4" /> },
    { id: "markdown", label: "Raw Report", icon: <Code2 className="w-4 h-4" /> },
  ];

  const getImpactColor = (impact: string) => {
    switch (impact?.toLowerCase()) {
      case "critical":
        return "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400";
      case "high":
        return "bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-400";
      case "medium":
        return "bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400";
      default:
        return "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400";
    }
  };

  const getCategoryColor = (cat: string) => {
    const c = (cat || "").toLowerCase();
    if (c.includes("application") || c.includes("app bug") || c.includes("functional"))
      return { bg: "bg-red-100 dark:bg-red-900/30", text: "text-red-700 dark:text-red-400", dot: "bg-red-500" };
    if (c.includes("api") || c.includes("service") || c.includes("integration"))
      return { bg: "bg-orange-100 dark:bg-orange-900/30", text: "text-orange-700 dark:text-orange-400", dot: "bg-orange-500" };
    if (c.includes("ui") || c.includes("frontend") || c.includes("display") || c.includes("layout"))
      return { bg: "bg-purple-100 dark:bg-purple-900/30", text: "text-purple-700 dark:text-purple-400", dot: "bg-purple-500" };
    if (c.includes("data") || c.includes("database") || c.includes("validation"))
      return { bg: "bg-blue-100 dark:bg-blue-900/30", text: "text-blue-700 dark:text-blue-400", dot: "bg-blue-500" };
    if (c.includes("auth") || c.includes("security") || c.includes("permission"))
      return { bg: "bg-pink-100 dark:bg-pink-900/30", text: "text-pink-700 dark:text-pink-400", dot: "bg-pink-500" };
    if (c.includes("perf") || c.includes("timeout") || c.includes("slow"))
      return { bg: "bg-amber-100 dark:bg-amber-900/30", text: "text-amber-700 dark:text-amber-400", dot: "bg-amber-500" };
    if (c.includes("env") || c.includes("config") || c.includes("infra") || c.includes("setup"))
      return { bg: "bg-teal-100 dark:bg-teal-900/30", text: "text-teal-700 dark:text-teal-400", dot: "bg-teal-500" };
    if (c.includes("network") || c.includes("connect"))
      return { bg: "bg-cyan-100 dark:bg-cyan-900/30", text: "text-cyan-700 dark:text-cyan-400", dot: "bg-cyan-500" };
    return { bg: "bg-gray-100 dark:bg-gray-800", text: "text-gray-700 dark:text-gray-400", dot: "bg-gray-500" };
  };

  // Unique categories for filter
  const clusterCategories = Array.from(
    new Set((analysis?.failureClusters ?? []).map((c: any) => getEffectiveCategory(c)))
  );

  return (
    <div className="space-y-4">
      {/* Tab bar + download actions */}
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div className="flex gap-1 p-1 bg-muted rounded-lg">
          {tabs.map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={cn(
                "flex items-center gap-2 px-4 py-2 rounded-md text-sm font-medium transition-all",
                tab === t.id
                  ? "bg-card text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground hover:bg-muted/50",
              )}
            >
              {t.icon}
              <span className="hidden sm:inline">{t.label}</span>
            </button>
          ))}
        </div>

        <div className="flex gap-2 flex-wrap">
          <Button
            variant={showKBPanel ? "secondary" : "outline"}
            size="sm"
            onClick={() => setShowKBPanel(!showKBPanel)}
            className="gap-2"
          >
            <Database className="w-4 h-4" />
            {showKBPanel ? "Hide KB Panel" : "Save to Knowledge Base"}
          </Button>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm" className="gap-2">
                <Download className="w-4 h-4" />
                Export
                <ChevronDown className="w-3 h-3 opacity-50" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuLabel className="text-xs text-muted-foreground">Report Formats</DropdownMenuLabel>
              <DropdownMenuItem onClick={() => downloadFile(generateDownloadHTML(), `${reportName}-report.html`, "text/html")}>
                <FileCode className="w-4 h-4 mr-2 text-orange-500" />
                HTML Report
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => downloadFile(result.markdownReport, `${reportName}-report.md`, "text/markdown")}>
                <FileText className="w-4 h-4 mr-2 text-blue-500" />
                Markdown Report
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => downloadFile(JSON.stringify(result, null, 2), `${reportName}-analysis.json`, "application/json")}>
                <FileJson className="w-4 h-4 mr-2 text-yellow-500" />
                Full Analysis (JSON)
              </DropdownMenuItem>
              {analysis?.failureClusters && analysis.failureClusters.length > 0 && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuLabel className="text-xs text-muted-foreground">Defect Data</DropdownMenuLabel>
                  <DropdownMenuItem onClick={() => exportAllDefectsAsCSV(analysis.failureClusters)}>
                    <FileSpreadsheet className="w-4 h-4 mr-2 text-green-500" />
                    Defects as CSV
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => exportAllDefectsAsJSON(analysis.failureClusters)}>
                    <FileJson className="w-4 h-4 mr-2 text-emerald-500" />
                    Defects as JSON
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {/* Save to KB Panel — inline collapsible (top placement) */}
      {showKBPanel && (
        <div className="rounded-xl border border-violet-200 dark:border-violet-800 bg-violet-50/50 dark:bg-violet-900/10 p-1">
          <SharedSaveToKBPanel
            items={buildKBItems()}
            agentSource="defect_intelligence"
            itemLabel="defect patterns"
            domain="global"
            fetchProjects={fetchKBProjects}
            createProject={createKBProject}
            bulkSave={bulkSaveToKB}
            onClose={() => setShowKBPanel(false)}
          />
        </div>
      )}

      {/* Dashboard Tab */}
      {tab === "dashboard" && analysis && (
        <div className="space-y-6">

          {/* Stat Cards Only — no Executive Summary text */}
          <div className="rounded-xl border border-border bg-card overflow-hidden">
            {/* Header */}
            <div className="bg-gradient-to-r from-blue-500 to-indigo-600 p-4">
              <div className="flex items-center gap-2">
                <Lightbulb className="w-5 h-5 text-white" />
                <span className="text-sm font-semibold text-white">Test Execution Summary</span>
              </div>
            </div>

            {/* Stat Cards — only view shown */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-px bg-border">
              <div className="bg-card p-4">
                <div className="flex items-center gap-2 mb-1">
                  <Activity className="w-4 h-4 text-muted-foreground" />
                  <span className="text-xs font-medium text-muted-foreground uppercase">Total Tests</span>
                </div>
                <p className="text-2xl font-bold">{analysis.summary?.totalCases ?? 0}</p>
              </div>
              <div className="bg-green-50 dark:bg-green-900/20 p-4">
                <div className="flex items-center gap-2 mb-1">
                  <CheckCircle2 className="w-4 h-4 text-green-600 dark:text-green-400" />
                  <span className="text-xs font-medium text-green-700 dark:text-green-400 uppercase">Passed</span>
                </div>
                <p className="text-2xl font-bold text-green-700 dark:text-green-400">{analysis.summary?.passed ?? 0}</p>
              </div>
              <div className="bg-red-50 dark:bg-red-900/20 p-4">
                <div className="flex items-center gap-2 mb-1">
                  <XCircle className="w-4 h-4 text-red-600 dark:text-red-400" />
                  <span className="text-xs font-medium text-red-700 dark:text-red-400 uppercase">Failed</span>
                </div>
                <p className="text-2xl font-bold text-red-700 dark:text-red-400">{analysis.summary?.failed ?? 0}</p>
              </div>
              <div className="bg-card p-4">
                <div className="flex items-center gap-2 mb-1">
                  <TrendingUp className="w-4 h-4 text-primary" />
                  <span className="text-xs font-medium text-muted-foreground uppercase">Pass Rate</span>
                </div>
                <p className="text-2xl font-bold text-primary">{(analysis.summary?.passRate ?? 0).toFixed(1)}%</p>
              </div>
            </div>
          </div>

          {/* Issue Categories — recomputed from clusters with overrides */}
          {analysis.failureClusters && analysis.failureClusters.length > 0 && (() => {
            const catMap = new Map<string, number>();
            let totalAffected = 0;
            for (const c of analysis.failureClusters) {
              const cat = getEffectiveCategory(c);
              const count = c.count ?? c.testCases?.length ?? 0;
              catMap.set(cat, (catMap.get(cat) ?? 0) + count);
              totalAffected += count;
            }
            const cats = Array.from(catMap.entries())
              .map(([category, count]) => ({ category, count, percentage: totalAffected > 0 ? (count / totalAffected) * 100 : 0 }))
              .sort((a, b) => b.count - a.count);
            return cats.length > 0 ? (
            <div className="rounded-xl border border-border bg-card p-5">
              <h3 className="text-sm font-semibold mb-4 flex items-center gap-2">
                <Layers className="w-4 h-4" />
                Issue Categories
              </h3>
              <div className="overflow-x-auto">
                <div className="flex flex-wrap gap-2 min-w-max sm:min-w-0 sm:grid sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
                  {cats.map((cat, i) => (
                    <div key={i} className="rounded-lg bg-muted/50 p-3 min-w-[120px] sm:min-w-0">
                      {(() => {
                        const cleanCategory = cleanCategoryLabel(cat.category);
                        return (
                          <>
                            <p className="text-xs font-medium text-muted-foreground truncate" title={cleanCategory}>{cleanCategory}</p>
                            <p className="text-lg font-bold">{cat.count}</p>
                            <p className="text-xs text-muted-foreground">{cat.percentage.toFixed(1)}%</p>
                          </>
                        );
                      })()}
                    </div>
                  ))}
                </div>
              </div>
            </div>
            ) : null;
          })()}

          {/* Error Patterns & Module Hotspots */}
          <div className="grid md:grid-cols-2 gap-4">
            {/* Error Patterns */}
            {analysis.errorPatterns && analysis.errorPatterns.length > 0 && (
              <div className="rounded-xl border border-border bg-card p-5">
                <h3 className="text-sm font-semibold mb-4 flex items-center gap-2">
                  <Flame className="w-4 h-4 text-orange-500" />
                  Top Error Patterns
                </h3>
                <div className="space-y-2">
                  {analysis.errorPatterns.slice(0, 5).map((pattern: any, i: number) => (
                    <div key={i} className="flex items-center gap-3 p-2 rounded-lg bg-muted/50">
                      <span className="flex-shrink-0 w-6 h-6 rounded-md bg-primary/10 text-primary flex items-center justify-center text-xs font-bold">
                        {i + 1}
                      </span>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm truncate" title={pattern.pattern}>{pattern.pattern}</p>
                        <p className="text-xs text-muted-foreground">{pattern.count} occurrences</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Module Hotspots */}
            {analysis.moduleHotspots && analysis.moduleHotspots.length > 0 && (
              <div className="rounded-xl border border-border bg-card p-5">
                <h3 className="text-sm font-semibold mb-4 flex items-center gap-2">
                  <MapPin className="w-4 h-4 text-red-500" />
                  Module Hotspots
                </h3>
                <div className="space-y-2">
                  {analysis.moduleHotspots.slice(0, 5).map((hotspot: any, i: number) => (
                    <div key={i} className="flex items-center justify-between p-2 rounded-lg bg-muted/50">
                      <span className="text-sm font-medium truncate" title={hotspot.module}>{hotspot.module}</span>
                      <div className="flex items-center gap-2">
                        <div className="h-2 w-16 bg-muted rounded-full overflow-hidden">
                          <div 
                            className="h-full bg-red-500 rounded-full" 
                            style={{ width: `${Math.min(hotspot.percentage, 100)}%` }}
                          />
                        </div>
                        <span className="text-xs text-red-600 dark:text-red-400 font-medium w-12 text-right">
                          {hotspot.failureCount}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Dashboard fallback when no structured data */}
      {tab === "dashboard" && !analysis && (
        <div className="rounded-xl border border-border bg-card p-8 text-center">
          <p className="text-muted-foreground">
            Structured analysis data not available. View the Raw Report tab for details.
          </p>
        </div>
      )}

      {/* ── Failure Drill-Down Tab ──────────────────────────────────── */}
      {tab === "testcases" && (
        <div className="space-y-4">
          {/* View toggle: Cluster (default) vs flat Test Case */}
          {(analysis?.failureClusters?.length ?? 0) > 0 && (
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div className="inline-flex p-1 rounded-lg border border-border bg-card text-sm font-medium">
                <button
                  onClick={() => setDrillView("testcase")}
                  className={cn(
                    "flex items-center gap-1.5 px-3 py-1.5 rounded-md transition-colors",
                    drillView === "testcase"
                      ? "bg-primary/10 text-primary"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  <List className="w-3.5 h-3.5" />
                  Test Case View
                  <span className="text-[10px] tabular-nums opacity-70">
                    ({allTestCases.length})
                  </span>
                </button>
                <button
                  onClick={() => setDrillView("cluster")}
                  className={cn(
                    "flex items-center gap-1.5 px-3 py-1.5 rounded-md transition-colors",
                    drillView === "cluster"
                      ? "bg-primary/10 text-primary"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  <Layers className="w-3.5 h-3.5" />
                  Cluster View
                  <span className="text-[10px] tabular-nums opacity-70">
                    ({analysis?.failureClusters?.length ?? 0})
                  </span>
                </button>
              </div>
              <p className="text-[11px] text-muted-foreground">
                {drillView === "cluster"
                  ? "Grouped by failure cluster — expand to see member test cases"
                  : "Flat view across all clusters"}
              </p>
            </div>
          )}

          {/* Cluster View */}
          {drillView === "cluster" && (analysis?.failureClusters?.length ?? 0) > 0 && (
            <div className="space-y-3">
              {(analysis?.failureClusters ?? []).map((cluster: any, cIdx: number) => {
                const clusterId = cluster.id || `cluster-${cIdx}`;
                const isExpanded = expandedDrillClusters.has(clusterId);
                const effCategory = getEffectiveCategory(cluster);
                const effSeverity = getEffectiveSeverity(cluster);
                const cc = getCategoryColor(effCategory);
                const tcList: any[] = cluster.testCases ?? [];
                const isCopying = copiedId === clusterId;
                const isPushing = jiraPushing === clusterId;
                return (
                  <div key={clusterId} className="rounded-xl border border-border bg-card overflow-hidden">
                    {/* Cluster header */}
                    <div
                      className="flex items-start gap-3 px-4 py-3 cursor-pointer hover:bg-muted/30 transition-colors"
                      onClick={() => setExpandedDrillClusters((prev) => {
                        const next = new Set(prev);
                        if (next.has(clusterId)) next.delete(clusterId); else next.add(clusterId);
                        return next;
                      })}
                    >
                      {isExpanded
                        ? <ChevronUp className="w-4 h-4 text-muted-foreground mt-0.5 shrink-0" />
                        : <ChevronDown className="w-4 h-4 text-muted-foreground mt-0.5 shrink-0" />}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <p className="text-sm font-semibold break-words">
                            {cluster.label || `Cluster ${cIdx + 1}`}
                          </p>
                          <span className={cn("inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium border", cc.bg, cc.text, "border-current/20")}>
                            <span className={cn("w-1.5 h-1.5 rounded-full", cc.dot)} />
                            {effCategory}
                          </span>
                          <span className={cn("inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-medium", getImpactColor(effSeverity))}>
                            {effSeverity}
                          </span>
                          <span className="text-[10px] text-muted-foreground tabular-nums">
                            {cluster.count ?? tcList.length} test{(cluster.count ?? tcList.length) === 1 ? "" : "s"}
                          </span>
                          {typeof cluster.percentOfFailures === "number" && cluster.percentOfFailures > 0 && (
                            <span className="text-[10px] text-muted-foreground tabular-nums">
                              · {cluster.percentOfFailures}% of failures
                            </span>
                          )}
                        </div>
                        {cluster.rootCause && !isExpanded && (
                          <p className="text-xs text-muted-foreground mt-1 line-clamp-2">
                            {cleanMd(cluster.rootCause)}
                          </p>
                        )}
                      </div>
                      {/* Cluster-level copy / Jira */}
                      <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                        <button
                          onClick={() => handleCopyDefect(cluster as Record<string, unknown>, clusterId)}
                          className={cn(
                            "inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs border transition-colors",
                            isCopying
                              ? "bg-green-100 text-green-700 border-green-200 dark:bg-green-900/30 dark:text-green-400 dark:border-green-800"
                              : "bg-card text-muted-foreground border-border hover:bg-muted hover:text-foreground"
                          )}
                          title="Copy defect template to clipboard"
                        >
                          <Copy className="w-3 h-3" />
                          <span className="hidden sm:inline">{isCopying ? "Copied" : "Copy"}</span>
                        </button>
                        <button
                          disabled
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs border border-border bg-muted/50 text-muted-foreground/50 cursor-not-allowed opacity-50"
                          title="Jira integration is not available"
                        >
                          <Ticket className="w-3 h-3" />
                          <span className="hidden sm:inline">Jira</span>
                        </button>
                      </div>
                    </div>

                    {/* Cluster expanded body */}
                    {isExpanded && (
                      <div className="border-t border-border bg-muted/20 px-4 py-4 space-y-4">
                        {/* Root cause */}
                        {cluster.rootCause && (
                          <div>
                            <p className="text-[10px] font-semibold text-muted-foreground uppercase mb-1">Root Cause</p>
                            <p className="text-sm bg-red-50 dark:bg-red-900/20 border-l-4 border-red-500 p-3 rounded-r-lg">
                              {cleanMd(cluster.rootCause)}
                            </p>
                          </div>
                        )}
                        {/* Suggested fix */}
                        {cluster.suggestedFix && (
                          <div>
                            <p className="text-[10px] font-semibold text-muted-foreground uppercase mb-1 flex items-center gap-1">
                              <span>✨</span> AI-Suggested Fix
                            </p>
                            <div className="bg-gradient-to-r from-green-50 to-emerald-50 dark:from-green-900/20 dark:to-emerald-900/20 border-l-4 border-green-500 p-3 rounded-r-lg">
                              <p className="text-sm">{cleanMd(cluster.suggestedFix)}</p>
                            </div>
                          </div>
                        )}

                        {/* Enhanced Unclustered Panel */}
                        {cluster.isUnclustered && tcList.length > 0 && (() => {
                          const otherClusters = (analysis?.failureClusters ?? []).filter((c: any) => !c.isUnclustered);
                          const searchLower = unclusteredSearch.toLowerCase();
                          const filteredTcs = searchLower
                            ? tcList.filter((tc: any) =>
                                (tc.name || "").toLowerCase().includes(searchLower) ||
                                (tc.error || "").toLowerCase().includes(searchLower)
                              )
                            : tcList;
                          const assignedCount = Object.keys(manualAssignments).filter(k => k.startsWith(clusterId)).length;

                          // Simple similarity: find the most similar cluster for each test based on error keyword overlap
                          const getSimilarCluster = (tc: any) => {
                            if (!tc.error) return null;
                            const errorWords = new Set(tc.error.toLowerCase().split(/\s+/).filter((w: string) => w.length > 3));
                            let best = { name: "", score: 0 };
                            for (const oc of otherClusters) {
                              const rcWords = new Set((oc.rootCause || "").toLowerCase().split(/\s+/).filter((w: string) => w.length > 3));
                              const overlap = [...errorWords].filter(w => rcWords.has(w)).length;
                              if (overlap > best.score) {
                                best = { name: oc.label || "Unknown", score: overlap };
                              }
                            }
                            return best.score >= 2 ? best.name : null;
                          };

                          return (
                            <div>
                              <div className="flex items-center gap-3 mb-2">
                                <p className="text-[10px] font-semibold text-muted-foreground uppercase">
                                  Unclustered Test Cases ({tcList.length})
                                  {assignedCount > 0 && (
                                    <span className="ml-2 text-green-600">· {assignedCount} manually assigned</span>
                                  )}
                                </p>
                                <input
                                  type="text"
                                  placeholder="Search tests..."
                                  value={unclusteredSearch}
                                  onChange={(e) => setUnclusteredSearch(e.target.value)}
                                  className="ml-auto px-2 py-1 text-xs border border-border rounded-md bg-card w-48 focus:outline-none focus:ring-1 focus:ring-primary"
                                  onClick={(e) => e.stopPropagation()}
                                />
                              </div>
                              {filteredTcs.length === 0 && searchLower && (
                                <p className="text-xs text-muted-foreground italic py-2">No tests match &ldquo;{unclusteredSearch}&rdquo;</p>
                              )}
                              <div className="rounded-lg border border-border bg-card divide-y divide-border max-h-[400px] overflow-y-auto">
                                {filteredTcs.map((tc: any, tIdx: number) => {
                                  const tcKey = `${clusterId}-tc-${tIdx}`;
                                  const assignedTo = manualAssignments[tcKey];
                                  const similarCluster = getSimilarCluster(tc);
                                  return (
                                    <div key={tcKey} className={cn(
                                      "grid grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_auto] gap-3 px-3 py-2.5 items-start",
                                      assignedTo && "bg-green-50/50 dark:bg-green-900/10"
                                    )}>
                                      <div className="min-w-0">
                                        <p className="text-xs font-medium break-words" title={tc.name}>{tc.name || "Unknown Test"}</p>
                                        {similarCluster && !assignedTo && (
                                          <p className="text-[10px] text-amber-600 dark:text-amber-400 mt-0.5">
                                            💡 Similar to: {similarCluster}
                                          </p>
                                        )}
                                        {assignedTo && (
                                          <p className="text-[10px] text-green-600 dark:text-green-400 mt-0.5">
                                            ✓ Assigned to: {assignedTo}
                                          </p>
                                        )}
                                      </div>
                                      <div className="min-w-0">
                                        {tc.error ? (
                                          <ClampedErrorText
                                            error={tc.error}
                                            errorKey={`cluster-tc-${tcKey}`}
                                            expandedErrors={expandedErrors}
                                            setExpandedErrors={setExpandedErrors}
                                          />
                                        ) : (
                                          <p className="text-xs text-muted-foreground italic">—</p>
                                        )}
                                      </div>
                                      <div className="flex items-center gap-1 shrink-0">
                                        {/* Assign to cluster dropdown */}
                                        <select
                                          value={assignedTo || ""}
                                          onChange={(e) => {
                                            e.stopPropagation();
                                            const val = e.target.value;
                                            setManualAssignments(prev => {
                                              const next = { ...prev };
                                              if (val) next[tcKey] = val;
                                              else delete next[tcKey];
                                              return next;
                                            });
                                          }}
                                          onClick={(e) => e.stopPropagation()}
                                          className="text-[10px] px-1.5 py-1 border border-border rounded bg-card max-w-[120px] truncate"
                                          title="Assign to cluster"
                                        >
                                          <option value="">Classify…</option>
                                          {otherClusters.map((oc: any, ocIdx: number) => (
                                            <option key={ocIdx} value={oc.label || `Cluster ${ocIdx + 1}`}>
                                              {(oc.label || `Cluster ${ocIdx + 1}`).slice(0, 40)}
                                            </option>
                                          ))}
                                          <option value="__new__">+ New Cluster</option>
                                        </select>
                                        <button
                                          onClick={(e) => { e.stopPropagation(); handleCopyDefect({ name: tc.name, error: tc.error, status: "Failed" } as unknown as Record<string, unknown>, tcKey); }}
                                          className={cn(
                                            "inline-flex items-center justify-center w-6 h-6 rounded-md border transition-colors",
                                            copiedId === tcKey
                                              ? "bg-green-100 text-green-700 border-green-200"
                                              : "bg-card text-muted-foreground border-border hover:bg-muted hover:text-foreground"
                                          )}
                                          title="Copy"
                                        >
                                          <Copy className="w-3 h-3" />
                                        </button>
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                              {tcList.length > 10 && !searchLower && (
                                <p className="text-[10px] text-muted-foreground mt-1">
                                  Showing all {tcList.length} tests. Use search to filter.
                                </p>
                              )}
                            </div>
                          );
                        })()}

                        {/* Regular nested test cases (non-unclustered) */}
                        {!cluster.isUnclustered && tcList.length > 0 && (
                          <div>
                            <p className="text-[10px] font-semibold text-muted-foreground uppercase mb-1.5">
                              Affected Test Cases ({tcList.length})
                            </p>
                            <div className="rounded-lg border border-border bg-card divide-y divide-border">
                              {tcList.map((tc: any, tIdx: number) => {
                                const tcKey = `${clusterId}-tc-${tIdx}`;
                                const isTcCopying = copiedId === tcKey;
                                const isTcPushing = jiraPushing === tcKey;
                                const tcDefect = buildTestCaseDefect(tc, cluster, effCategory);
                                return (
                                  <div key={tcKey} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] gap-3 px-3 py-2.5 items-start">
                                    <div className="min-w-0">
                                      <p className="text-xs font-medium break-words" title={tc.name}>{tc.name || "Unknown Test"}</p>
                                      {tc.scenario && tc.scenario !== tc.name && (
                                        <p className="text-[10px] text-muted-foreground break-words line-clamp-2 mt-0.5">{tc.scenario}</p>
                                      )}
                                    </div>
                                    <div className="min-w-0">
                                      {tc.error ? (
                                        <ClampedErrorText
                                          error={tc.error}
                                          errorKey={`cluster-tc-${tcKey}`}
                                          expandedErrors={expandedErrors}
                                          setExpandedErrors={setExpandedErrors}
                                        />
                                      ) : (
                                        <p className="text-xs text-muted-foreground italic">—</p>
                                      )}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        {/* Empty unclustered — no test names available */}
                        {cluster.isUnclustered && tcList.length === 0 && (
                          <div className="rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50/50 dark:bg-amber-900/20 p-4">
                            <p className="text-xs text-amber-700 dark:text-amber-300">
                              ⚠️ {cluster.count ?? 0} failed tests could not be identified by name.
                              This happens when the report format doesn&apos;t include individual test case names in table rows.
                              Review the raw report or re-upload with a structured format (Excel/CSV with test name column).
                            </p>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Test Case View — flat list (gated) */}
          {drillView === "testcase" && (
          <>
          {allTestCases.length === 0 ? (
            <div className="rounded-xl border border-border bg-card p-8 text-center">
              <p className="text-muted-foreground">No individual test case data available. Test cases are extracted from failure clusters.</p>
            </div>
          ) : (() => {
            // Derive failure-type counts from per-TC overrides (or cluster defaults)
            const ftMap = new Map<string, number>();
            for (const item of allTestCases) {
              const ft = getEffectiveTcFailureType(item.key, item.defaultFailureType);
              ftMap.set(ft, (ftMap.get(ft) ?? 0) + 1);
            }
            const ftEntries = Array.from(ftMap.entries()).sort((a, b) => b[1] - a[1]);

            // Filtered + searched list
            const filtered = allTestCases.filter((item: any) => {
              const ft = getEffectiveTcFailureType(item.key, item.defaultFailureType);
              const matchesFilter = tcFilter === "all" || ft === tcFilter;
              const q = tcSearch.trim().toLowerCase();
              const matchesSearch = !q ||
                (item.tc.name || "").toLowerCase().includes(q) ||
                (item.tc.error || "").toLowerCase().includes(q) ||
                item.clusterLabel.toLowerCase().includes(q);
              return matchesFilter && matchesSearch;
            });

            const activeFtEntry = ftEntries.find(([ft]) => ft === tcFilter);
            const activeCc = activeFtEntry ? getCategoryColor(activeFtEntry[0]) : null;

            return (
              <>
                {/* Search + filter row */}
                <div className="flex items-center gap-2">
                  {/* Search — takes all remaining space */}
                  <div className="relative flex-1">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground pointer-events-none" />
                    <input
                      type="text"
                      placeholder="Search by name, error, or cluster…"
                      value={tcSearch}
                      onChange={(e) => setTcSearch(e.target.value)}
                      className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-border bg-card focus:outline-none focus:ring-2 focus:ring-primary/40"
                    />
                  </div>

                  {/* Defect type dropdown — fixed width, never shrinks */}
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <button className={cn(
                        "inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-sm font-medium transition-colors shrink-0 whitespace-nowrap",
                        tcFilter === "all"
                          ? "bg-card border-border text-foreground hover:bg-muted/50"
                          : cn(activeCc?.bg, activeCc?.text, "border-current/30")
                      )}>
                        {tcFilter === "all" ? (
                          <>
                            <span className="w-1.5 h-1.5 rounded-full bg-muted-foreground/50" />
                            All
                            <span className="ml-0.5 tabular-nums text-muted-foreground">({allTestCases.length})</span>
                          </>
                        ) : (
                          <>
                            <span className={cn("w-1.5 h-1.5 rounded-full", activeCc?.dot)} />
                            {tcFilter}
                            <span className="ml-0.5 tabular-nums opacity-70">({activeFtEntry?.[1]})</span>
                          </>
                        )}
                        <ChevronDown className="w-3.5 h-3.5 opacity-50 ml-0.5" />
                      </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-56">
                      <DropdownMenuLabel className="text-xs text-muted-foreground">Filter by Defect Type</DropdownMenuLabel>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        onClick={() => setTcFilter("all")}
                        className={cn("flex items-center justify-between text-sm", tcFilter === "all" && "font-semibold bg-muted")}
                      >
                        <span className="flex items-center gap-2">
                          <span className="w-2 h-2 rounded-full bg-muted-foreground/40" />
                          All types
                        </span>
                        <span className="text-xs text-muted-foreground tabular-nums">{allTestCases.length}</span>
                      </DropdownMenuItem>
                      {ftEntries.map(([ft, count]) => {
                        const cc = getCategoryColor(ft);
                        return (
                          <DropdownMenuItem
                            key={ft}
                            onClick={() => setTcFilter(tcFilter === ft ? "all" : ft)}
                            className={cn("flex items-center justify-between text-sm", tcFilter === ft && "font-semibold bg-muted")}
                          >
                            <span className="flex items-center gap-2 min-w-0">
                              <span className={cn("w-2 h-2 rounded-full shrink-0", cc.dot)} />
                              <span className="truncate">{ft}</span>
                            </span>
                            <span className={cn("text-xs tabular-nums ml-2 shrink-0", cc.text)}>{count}</span>
                          </DropdownMenuItem>
                        );
                      })}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>

                {/* Table */}
                <div className="rounded-xl border border-border bg-card">
                  {/* Header */}
                  <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,1.4fr)_minmax(0,2fr)_160px] gap-3 px-4 py-2.5 bg-muted/60 border-b border-border text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
                    <span>Test Case</span>
                    <span>Cluster</span>
                    <span>Error / Reason</span>
                    <span>Failure Type</span>
                  </div>
                  {/* Rows */}
                  <div className="divide-y divide-border">
                    {filtered.length === 0 ? (
                      <div className="p-6 text-center text-sm text-muted-foreground">No test cases match your search.</div>
                    ) : (
                      filtered.map((item: any) => {
                        const { key, tc, clusterLabel, defaultFailureType, rootCause, suggestedFix, impactLevel } = item;
                        const effFt = getEffectiveTcFailureType(key, defaultFailureType);
                        const cc = getCategoryColor(effFt);
                        const isEditing = tcEditingRow === key;
                        const isOverriddenTc = key in tcFailureTypeOverrides;
                        const isExpanded = expandedTcRows.has(key);
                        return (
                          <div key={key} className="border-b border-border last:border-b-0">
                            {/* Main row */}
                            <div
                              className="grid grid-cols-[minmax(0,2fr)_minmax(0,1.4fr)_minmax(0,2fr)_160px] gap-3 px-4 py-2.5 hover:bg-muted/30 transition-colors items-start cursor-pointer"
                              onClick={() => setExpandedTcRows((prev) => { const n = new Set(prev); n.has(key) ? n.delete(key) : n.add(key); return n; })}
                            >
                              {/* Test name */}
                              <div className="min-w-0 flex items-start gap-1.5 pt-0.5">
                                {isExpanded
                                  ? <ChevronUp className="w-3.5 h-3.5 text-muted-foreground flex-shrink-0 mt-0.5" />
                                  : <ChevronDown className="w-3.5 h-3.5 text-muted-foreground flex-shrink-0 mt-0.5" />}
                                <div className="min-w-0">
                                  <p className="text-xs font-medium break-words line-clamp-2" title={tc.name || "Unknown"}>{tc.name || "Unknown Test"}</p>
                                  {tc.scenario && tc.scenario !== tc.name && (
                                    <p className="text-[10px] text-muted-foreground break-words line-clamp-2 mt-0.5" title={tc.scenario}>{tc.scenario}</p>
                                  )}
                                </div>
                              </div>
                              {/* Cluster */}
                              <div className="min-w-0 pt-0.5">
                                <p className="text-[10px] text-muted-foreground break-words line-clamp-3" title={clusterLabel}>{clusterLabel}</p>
                              </div>
                              {/* Error */}
                              <div className="min-w-0 pt-0.5" onClick={(e) => e.stopPropagation()}>
                                {tc.error ? (
                                  <ClampedErrorText
                                    error={tc.error}
                                    errorKey={`tc-tab-${key}`}
                                    expandedErrors={expandedErrors}
                                    setExpandedErrors={setExpandedErrors}
                                  />
                                ) : (
                                  <p className="text-xs text-muted-foreground italic">—</p>
                                )}
                              </div>
                              {/* Failure Type — static badge, edit via expand panel */}
                              <div className="pt-0.5">
                                <span className={cn(
                                  "inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium border",
                                  cc.bg, cc.text, "border-current/20"
                                )}>
                                  <span className={cn("w-1.5 h-1.5 rounded-full", cc.dot)} />
                                  <span className="break-words max-w-[110px]">{effFt}</span>
                                </span>
                                {isOverriddenTc && (
                                  <span className="block text-[9px] text-blue-600 dark:text-blue-400 mt-0.5">
                                    <Pencil className="w-2 h-2 inline" /> Edited
                                  </span>
                                )}
                              </div>
                            </div>

                            {/* Expanded detail panel */}
                            {isExpanded && (
                              <div className="border-t border-border bg-muted/20 px-6 py-4 space-y-3">
                                {/* Root Cause */}
                                {rootCause && (
                                  <div>
                                    <p className="text-[10px] font-semibold text-muted-foreground uppercase mb-1">Root Cause</p>
                                    <p className="text-sm bg-red-50 dark:bg-red-900/20 border-l-4 border-red-500 p-3 rounded-r-lg">{cleanMd(rootCause)}</p>
                                  </div>
                                )}
                                {/* AI-Suggested Fix */}
                                {suggestedFix && (
                                  <div>
                                    <p className="text-[10px] font-semibold text-muted-foreground uppercase mb-1 flex items-center gap-1">
                                      <span>✨</span> AI-Suggested Fix
                                    </p>
                                    <div className="bg-gradient-to-r from-green-50 to-emerald-50 dark:from-green-900/20 dark:to-emerald-900/20 border-l-4 border-green-500 p-3 rounded-r-lg">
                                      <span className="block text-[10px] font-bold uppercase tracking-wider text-green-700 dark:text-green-400 mb-1">AI Recommendation</span>
                                      <p className="text-sm">{cleanMd(suggestedFix)}</p>
                                    </div>
                                  </div>
                                )}
                                {/* Reclassify */}
                                <div className="flex items-center gap-3 flex-wrap p-3 rounded-lg border bg-blue-50/50 dark:bg-blue-900/10 border-blue-200 dark:border-blue-800">
                                  <div className="flex items-center gap-1.5 text-xs font-medium text-blue-700 dark:text-blue-400">
                                    <Pencil className="w-3 h-3" />
                                    <span>Reclassify Failure Type:</span>
                                  </div>
                                  <div ref={isEditing ? tcReclassifyRef : undefined} className="relative">
                                    <button
                                      onClick={() => setTcEditingRow(isEditing ? null : key)}
                                      className={cn(
                                        "inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border transition-all hover:ring-2 hover:ring-blue-400",
                                        cc.bg, cc.text, "border-current/20"
                                      )}
                                    >
                                      <span className={cn("w-2 h-2 rounded-full", cc.dot)} />
                                      {effFt}
                                      <ChevronDown className="w-3 h-3 opacity-60" />
                                    </button>
                                    {isEditing && (
                                      <div className="absolute top-full left-0 mt-1 z-50 bg-popover border border-border rounded-lg shadow-lg p-1 min-w-[200px] max-h-[250px] overflow-y-auto">
                                        {CATEGORY_OPTIONS.map((cat) => {
                                          const cc3 = getCategoryColor(cat);
                                          return (
                                            <button
                                              key={cat}
                                              onClick={() => { setTcFailureTypeOverrides((p) => ({ ...p, [key]: cat })); setTcEditingRow(null); showToast(`Failure type updated to ${cat}`); }}
                                              className={cn("w-full text-left px-3 py-1.5 text-xs rounded hover:bg-muted transition-colors flex items-center gap-2", cat === effFt && "bg-muted font-semibold")}
                                            >
                                              <span className={cn("w-2 h-2 rounded-full", cc3.dot)} />
                                              {cat}
                                            </button>
                                          );
                                        })}
                                      </div>
                                    )}
                                  </div>
                  {isOverriddenTc && (
                                    <span className="text-[10px] text-blue-600 dark:text-blue-400 italic">Human reviewed</span>
                                  )}
                                  {/* Copy / Jira for this single test case */}
                                  {(() => {
                                    const tcDefect = buildTestCaseDefect(tc, { rootCause, suggestedFix, impactLevel, issueCategory: effFt }, effFt);
                                    const isTcCopying = copiedId === key;
                                    const isTcPushing = jiraPushing === key;
                                    return (
                                      <div className="flex items-center gap-1 ml-auto">
                                        <button
                                          onClick={() => handleCopyDefect(tcDefect as unknown as Record<string, unknown>, key)}
                                          className={cn(
                                            "inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs border transition-colors",
                                            isTcCopying
                                              ? "bg-green-100 text-green-700 border-green-200 dark:bg-green-900/30 dark:text-green-400 dark:border-green-800"
                                              : "bg-card text-muted-foreground border-border hover:bg-muted hover:text-foreground"
                                          )}
                                          title="Copy defect template for this test case"
                                        >
                                          <Copy className="w-3 h-3" />
                                          {isTcCopying ? "Copied" : "Copy"}
                                        </button>
                                        <button
                                          disabled
                                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs border border-border bg-muted/50 text-muted-foreground/50 cursor-not-allowed opacity-50"
                                          title="Jira integration is not available"
                                        >
                                          <Ticket className="w-3 h-3" />
                                          Jira
                                        </button>
                                      </div>
                                    );
                                  })()}
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                  {/* Footer count */}
                  <div className="px-4 py-2 border-t border-border bg-muted/30 text-[10px] text-muted-foreground">
                    Showing {filtered.length} of {allTestCases.length} test cases
                    {Object.keys(tcFailureTypeOverrides).length > 0 && (
                      <span className="ml-2 text-blue-600 dark:text-blue-400">
                        · {Object.keys(tcFailureTypeOverrides).length} manually reclassified
                      </span>
                    )}
                  </div>
                </div>
              </>
            );
          })()}
          </>
          )}
        </div>
      )}

      {/* Test Cases fallback */}
      {tab === "testcases" && !analysis?.failureClusters && (
        <div className="rounded-xl border border-border bg-card p-8 text-center">
          <p className="text-muted-foreground">Test case data not available.</p>
        </div>
      )}

      {/* Insights & Actions Tab */}
      {tab === "insights" && analysis && (
        <div className="space-y-6">
          {/* Key Takeaways */}
          {keyTakeaways && (
            <div className="rounded-xl border border-border bg-card p-5">
              <h3 className="text-sm font-semibold mb-4 flex items-center gap-2">
                <Target className="w-4 h-4" />
                Key Takeaways
              </h3>
              <div className="space-y-4">
                {(keyTakeaways.primaryFailureModes || keyTakeaways.primary_failure_modes)?.length > 0 && (
                  <div className="p-4 rounded-lg bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-900">
                    <p className="text-xs font-semibold text-red-700 dark:text-red-400 uppercase mb-2 flex items-center gap-1">
                      <AlertTriangle className="w-3 h-3" />
                      Primary Failure Modes
                    </p>
                    <ul className="list-disc list-inside text-sm space-y-1 text-red-800 dark:text-red-300">
                      {(keyTakeaways.primaryFailureModes || keyTakeaways.primary_failure_modes || [])
                        .map((mode: any) => hasArtifacts(mode) ? cleanRawText(mode) : mode)
                        .filter((mode: any) => mode.length > 10 && mode.length < 300)
                        .slice(0, 5)
                        .map((mode: any, i: number) => (
                          <li key={i}>{cleanMd(mode)}</li>
                        ))}
                    </ul>
                  </div>
                )}
                {(keyTakeaways.systemicAnalysis || keyTakeaways.systemic_analysis) && !hasArtifacts(keyTakeaways.systemicAnalysis || keyTakeaways.systemic_analysis) && (
                  <div className="p-4 rounded-lg bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-900">
                    <p className="text-xs font-semibold text-blue-700 dark:text-blue-400 uppercase mb-2 flex items-center gap-1">
                      <Activity className="w-3 h-3" />
                      Systemic Analysis
                    </p>
                    <p className="text-sm text-blue-800 dark:text-blue-300">{keyTakeaways.systemicAnalysis || keyTakeaways.systemic_analysis}</p>
                  </div>
                )}
                {(keyTakeaways.systemicAnalysis || keyTakeaways.systemic_analysis) && hasArtifacts(keyTakeaways.systemicAnalysis || keyTakeaways.systemic_analysis) && cleanRawText(keyTakeaways.systemicAnalysis || keyTakeaways.systemic_analysis).length > 20 && (
                  <div className="p-4 rounded-lg bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-900">
                    <p className="text-xs font-semibold text-blue-700 dark:text-blue-400 uppercase mb-2 flex items-center gap-1">
                      <Activity className="w-3 h-3" />
                      Systemic Analysis
                    </p>
                    <p className="text-sm text-blue-800 dark:text-blue-300">{cleanRawText(keyTakeaways.systemicAnalysis || keyTakeaways.systemic_analysis)}</p>
                  </div>
                )}
                {(keyTakeaways.qualityRiskHotspots || keyTakeaways.quality_risk_hotspots) && !hasArtifacts(keyTakeaways.qualityRiskHotspots || keyTakeaways.quality_risk_hotspots) && (
                  <div className="p-4 rounded-lg bg-yellow-50 dark:bg-yellow-900/20 border border-yellow-200 dark:border-yellow-900">
                    <p className="text-xs font-semibold text-yellow-700 dark:text-yellow-400 uppercase mb-2 flex items-center gap-1">
                      <Shield className="w-3 h-3" />
                      Quality Risk Hotspots
                    </p>
                    <p className="text-sm text-yellow-800 dark:text-yellow-300">{keyTakeaways.qualityRiskHotspots || keyTakeaways.quality_risk_hotspots}</p>
                  </div>
                )}
                {(keyTakeaways.qualityRiskHotspots || keyTakeaways.quality_risk_hotspots) && hasArtifacts(keyTakeaways.qualityRiskHotspots || keyTakeaways.quality_risk_hotspots) && cleanRawText(keyTakeaways.qualityRiskHotspots || keyTakeaways.quality_risk_hotspots).length > 20 && (
                  <div className="p-4 rounded-lg bg-yellow-50 dark:bg-yellow-900/20 border border-yellow-200 dark:border-yellow-900">
                    <p className="text-xs font-semibold text-yellow-700 dark:text-yellow-400 uppercase mb-2 flex items-center gap-1">
                      <Shield className="w-3 h-3" />
                      Quality Risk Hotspots
                    </p>
                    <p className="text-sm text-yellow-800 dark:text-yellow-300">{cleanRawText(keyTakeaways.qualityRiskHotspots || keyTakeaways.quality_risk_hotspots)}</p>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* AI-Powered Recommendations */}
          {recommendations && (
            <div className="rounded-xl border border-border bg-card p-5">
              <h3 className="text-sm font-semibold mb-4 flex items-center gap-2">
                <Lightbulb className="w-4 h-4" />
                AI-Powered Recommendations
                <span className="ml-auto inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-gradient-to-r from-violet-500 to-indigo-500 text-[10px] font-semibold text-white">✨ AI Generated</span>
              </h3>
              <div className="grid md:grid-cols-3 gap-4">
                {(recommendations.quickWins || recommendations.quick_wins)?.length > 0 && (
                  <div className="rounded-lg bg-green-50 dark:bg-green-900/20 p-4 border border-green-200 dark:border-green-900">
                    <p className="text-xs font-semibold text-green-700 dark:text-green-400 uppercase mb-3 flex items-center gap-1">
                      <Zap className="w-3 h-3" />
                      Quick Wins
                    </p>
                    <ul className="text-sm space-y-2">
                      {(recommendations.quickWins || recommendations.quick_wins || []).map((item: any, i: number) => (
                        <li key={i} className="flex items-start gap-2 text-green-800 dark:text-green-300">
                          <CheckCircle2 className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" />
                          <span>{cleanMd(item)}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {(recommendations.sprintFocus || recommendations.sprint_focus)?.length > 0 && (
                  <div className="rounded-lg bg-orange-50 dark:bg-orange-900/20 p-4 border border-orange-200 dark:border-orange-900">
                    <p className="text-xs font-semibold text-orange-700 dark:text-orange-400 uppercase mb-3 flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      Sprint Focus
                    </p>
                    <ul className="text-sm space-y-2">
                      {(recommendations.sprintFocus || recommendations.sprint_focus || []).map((item: any, i: number) => (
                        <li key={i} className="flex items-start gap-2 text-orange-800 dark:text-orange-300">
                          <Target className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" />
                          <span>{cleanMd(item)}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {(recommendations.mediumTerm || recommendations.medium_term)?.length > 0 && (
                  <div className="rounded-lg bg-blue-50 dark:bg-blue-900/20 p-4 border border-blue-200 dark:border-blue-900">
                    <p className="text-xs font-semibold text-blue-700 dark:text-blue-400 uppercase mb-3 flex items-center gap-1">
                      <TrendingUp className="w-3 h-3" />
                      Medium Term
                    </p>
                    <ul className="text-sm space-y-2">
                      {(recommendations.mediumTerm || recommendations.medium_term || []).map((item: any, i: number) => (
                        <li key={i} className="flex items-start gap-2 text-blue-800 dark:text-blue-300">
                          <FileText className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" />
                          <span>{cleanMd(item)}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Priority Matrix */}
          {(priorityMatrix.critical?.length > 0 || priorityMatrix.high?.length > 0 || priorityMatrix.medium?.length > 0 || priorityMatrix.ongoing?.length > 0) && (
            <div className="rounded-xl border border-border bg-card p-5">
              <h3 className="text-sm font-semibold mb-4 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4" />
                Priority Matrix
              </h3>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                {priorityMatrix.critical?.length > 0 && (
                  <div className="rounded-lg bg-red-50 dark:bg-red-900/20 p-4 border-2 border-red-300 dark:border-red-800">
                    <p className="text-xs font-semibold text-red-700 dark:text-red-400 uppercase mb-3">
                      🔴 Critical ({priorityMatrix.critical.length})
                    </p>
                    <ul className="text-xs space-y-2 max-h-32 overflow-y-auto">
                      {priorityMatrix.critical.map((item: any, i: number) => (
                        <li key={i} className="text-red-800 dark:text-red-300 border-b border-red-200 dark:border-red-800 pb-1 last:border-0">{cleanMd(item)}</li>
                      ))}
                    </ul>
                  </div>
                )}
                {priorityMatrix.high?.length > 0 && (
                  <div className="rounded-lg bg-orange-50 dark:bg-orange-900/20 p-4 border-2 border-orange-300 dark:border-orange-800">
                    <p className="text-xs font-semibold text-orange-700 dark:text-orange-400 uppercase mb-3">
                      🟠 High ({priorityMatrix.high.length})
                    </p>
                    <ul className="text-xs space-y-2 max-h-32 overflow-y-auto">
                      {priorityMatrix.high.map((item: any, i: number) => (
                        <li key={i} className="text-orange-800 dark:text-orange-300 border-b border-orange-200 dark:border-orange-800 pb-1 last:border-0">{cleanMd(item)}</li>
                      ))}
                    </ul>
                  </div>
                )}
                {priorityMatrix.medium?.length > 0 && (
                  <div className="rounded-lg bg-yellow-50 dark:bg-yellow-900/20 p-4 border-2 border-yellow-300 dark:border-yellow-800">
                    <p className="text-xs font-semibold text-yellow-700 dark:text-yellow-400 uppercase mb-3">
                      🟡 Medium ({priorityMatrix.medium.length})
                    </p>
                    <ul className="text-xs space-y-2 max-h-32 overflow-y-auto">
                      {priorityMatrix.medium.map((item: any, i: number) => (
                        <li key={i} className="text-yellow-800 dark:text-yellow-300 border-b border-yellow-200 dark:border-yellow-800 pb-1 last:border-0">{cleanMd(item)}</li>
                      ))}
                    </ul>
                  </div>
                )}
                {priorityMatrix.ongoing?.length > 0 && (
                  <div className="rounded-lg bg-muted/50 p-4 border-2 border-border">
                    <p className="text-xs font-semibold text-muted-foreground uppercase mb-3">
                      ⚪ Ongoing ({priorityMatrix.ongoing.length})
                    </p>
                    <ul className="text-xs space-y-2 max-h-32 overflow-y-auto">
                      {priorityMatrix.ongoing.map((item: any, i: number) => (
                        <li key={i} className="text-muted-foreground border-b border-border pb-1 last:border-0">{cleanMd(item)}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Insights fallback */}
      {tab === "insights" && !analysis && (
        <div className="rounded-xl border border-border bg-card p-8 text-center">
          <p className="text-muted-foreground">Insights data not available. View the Raw Report tab for details.</p>
        </div>
      )}

      {/* Markdown source */}
      {tab === "markdown" && (
        <div className="rounded-xl border border-border bg-card overflow-auto max-h-[680px]">
          <pre className="p-5 text-xs font-mono whitespace-pre-wrap text-foreground leading-relaxed">
            {result.markdownReport}
          </pre>
        </div>
      )}
      {/* Toast notification */}
      {toast && (
        <div className={cn(
          "fixed bottom-6 right-6 z-50 px-4 py-3 rounded-lg shadow-lg text-sm font-medium flex items-center gap-2 animate-in slide-in-from-bottom-4",
          toast.type === "success" ? "bg-green-600 text-white" : "bg-red-600 text-white",
        )}>
          {toast.type === "success" ? <CheckCircle2 className="w-4 h-4" /> : <AlertTriangle className="w-4 h-4" />}
          {toast.msg}
        </div>
      )}

    </div>
  );
}
