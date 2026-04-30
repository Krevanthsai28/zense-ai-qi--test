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

type Tab = "dashboard" | "testcases" | "clusters" | "insights" | "markdown";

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

  const handleFeedback = (itemId: string, isPositive: boolean) => {
    setFeedback((prev) => ({ ...prev, [itemId]: isPositive ? "up" : "down" }));
  };

  const handleAutoIngest = async () => {
    if (kbIngested) return;
    // Build an AnalysisResult-like object from the adapter's data
    const analysisResult = (result as Record<string, unknown>).__rawResult;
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
                    const categoryInsights = topCategories.map(cat => 
                      `<li><strong>${cleanCategoryLabel(cat.category)}:</strong> ${cat.count} failures (${(cat.percentage || 0).toFixed(1)}% of failures)</li>`
                    ).join('');
                    
                    const failureRate = ((1 - (summary.passRate || 0) / 100) * 100).toFixed(1);
                    const failureRateColor = failureRate > 50 ? '#ef4444' : '#f59e0b';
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
        
        ${failureClusters.length > 0 ? `
        <!-- Failure Clusters -->
        <div class="card">
            <div class="card-header">
                <div class="icon" style="background: linear-gradient(135deg, #ef4444 0%, #f87171 100%); color: white;">🐛</div>
                <h2>Failure Clusters (${failureClusters.length})</h2>
            </div>
            <div class="card-body">
                ${failureClusters.map((cluster: any, idx: number) => `
                <div class="cluster">
                    <div class="cluster-header">
                        <div>
                            <div class="cluster-title">${cluster.label || 'Cluster ' + (idx + 1)}</div>
                            <div class="cluster-meta">
                                <span>📊 ${cluster.count || 0} failures</span>
                                <span>📁 ${cleanCategoryLabel(cluster.issueCategory || cluster.category || 'Uncategorized')}</span>
                                <span class="badge badge-${(cluster.impactLevel || 'medium').toLowerCase()}">${cluster.impactLevel || 'Medium'}</span>
                            </div>
                        </div>
                    </div>
                    <div class="cluster-content">
                        <div class="cluster-section">
                            <h4>Root Cause</h4>
                            <div class="root-cause-box">${cleanMd(cluster.rootCause || 'Not identified')}</div>
                        </div>
                        <div class="cluster-section">
                            <h4>✨ AI-Suggested Fix</h4>
                            <div class="ai-fix-box">
                                <div class="ai-fix-label">AI Recommendation</div>
                                ${cleanMd(cluster.suggestedFix || 'No fix suggested')}
                            </div>
                        </div>
                        ${cluster.testCases?.length > 0 ? `
                        <div class="cluster-section">
                            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
                              <h4 style="margin:0;">Failed Test Cases (${cluster.testCases.length})</h4>
                              <span style="font-size:0.7rem;background:var(--gray-100);padding:2px 8px;border-radius:12px;color:var(--gray-600);">${cleanCategoryLabel(cluster.issueCategory || cluster.category || 'Uncategorized')}</span>
                            </div>
                            <table style="width:100%;border-collapse:collapse;font-size:0.8rem;">
                              <thead><tr style="background:var(--gray-50);text-align:left;">
                                <th style="padding:6px 8px;border-bottom:1px solid var(--gray-200);font-weight:600;font-size:0.7rem;text-transform:uppercase;color:var(--gray-500);">Test Case</th>
                                <th style="padding:6px 8px;border-bottom:1px solid var(--gray-200);font-weight:600;font-size:0.7rem;text-transform:uppercase;color:var(--gray-500);width:70px;text-align:center;">Status</th>
                                <th style="padding:6px 8px;border-bottom:1px solid var(--gray-200);font-weight:600;font-size:0.7rem;text-transform:uppercase;color:var(--gray-500);">Error / Reason</th>
                              </tr></thead>
                              <tbody>
                                ${cluster.testCases.slice(0, 15).map((tc: any) => `
                                <tr style="border-bottom:1px solid var(--gray-100);">
                                  <td style="padding:6px 8px;vertical-align:top;">
                                    <strong>${tc.name || 'Unknown'}</strong>
                                    ${tc.scenario ? `<div style="font-size:0.7rem;color:var(--gray-500);margin-top:2px;">${tc.scenario}</div>` : ''}
                                  </td>
                                  <td style="padding:6px 8px;text-align:center;vertical-align:top;">
                                    <span style="display:inline-flex;align-items:center;gap:4px;padding:2px 6px;border-radius:4px;font-size:0.7rem;font-weight:500;${(tc.status||'Failed').toLowerCase()==='failed'?'background:#FEE2E2;color:#DC2626':'background:#FEF3C7;color:#D97706'}">
                                      <span style="width:6px;height:6px;border-radius:50%;${(tc.status||'Failed').toLowerCase()==='failed'?'background:#DC2626':'background:#D97706'}"></span>
                                      ${tc.status || 'Failed'}
                                    </span>
                                  </td>
                                  <td style="padding:6px 8px;color:var(--danger);vertical-align:top;white-space:normal;word-break:break-word;">${tc.error || '<span style="color:var(--gray-400);font-style:italic;">—</span>'}</td>
                                </tr>
                                `).join('')}
                                ${cluster.testCases.length > 15 ? `<tr><td colspan="3" style="padding:8px;color:var(--gray-500);font-style:italic;text-align:center;">…and ${cluster.testCases.length - 15} more test cases</td></tr>` : ''}
                              </tbody>
                            </table>
                        </div>
                        ` : ''}
                    </div>
                </div>
                `).join('')}
            </div>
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
    { id: "testcases", label: "Test Cases", icon: <List className="w-4 h-4" /> },
    { id: "clusters", label: "Failure Clusters", icon: <Bug className="w-4 h-4" /> },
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
    new Set((analysis?.failureClusters ?? []).map((c) => getEffectiveCategory(c)))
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
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                {cats.map((cat, i) => (
                  <div key={i} className="rounded-lg bg-muted/50 p-3">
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
                  {analysis.errorPatterns.slice(0, 5).map((pattern, i) => (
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
                  {analysis.moduleHotspots.slice(0, 5).map((hotspot, i) => (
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

      {/* ── Test Cases Tab ──────────────────────────────────────────── */}
      {tab === "testcases" && (
        <div className="space-y-4">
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
            const filtered = allTestCases.filter((item) => {
              const ft = getEffectiveTcFailureType(item.key, item.defaultFailureType);
              const matchesFilter = tcFilter === "all" || ft === tcFilter;
              const q = tcSearch.trim().toLowerCase();
              const matchesSearch = !q ||
                (item.tc.name || "").toLowerCase().includes(q) ||
                (item.tc.error || "").toLowerCase().includes(q) ||
                item.clusterLabel.toLowerCase().includes(q);
              return matchesFilter && matchesSearch;
            });

            return (
              <>
                {/* Failure Type Summary Cards */}
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                  {ftEntries.map(([ft, count]) => {
                    const cc = getCategoryColor(ft);
                    const pct = allTestCases.length > 0 ? ((count / allTestCases.length) * 100).toFixed(1) : "0";
                    return (
                      <button
                        key={ft}
                        onClick={() => setTcFilter(tcFilter === ft ? "all" : ft)}
                        className={cn(
                          "rounded-lg p-3 text-left border transition-all",
                          tcFilter === ft
                            ? cn(cc.bg, "border-current ring-2 ring-current/30", cc.text)
                            : "bg-card border-border hover:bg-muted/50"
                        )}
                      >
                        <div className="flex items-center gap-1.5 mb-1">
                          <span className={cn("w-2 h-2 rounded-full flex-shrink-0", cc.dot)} />
                          <p className="text-[11px] font-medium truncate">{ft}</p>
                        </div>
                        <p className="text-xl font-bold">{count}</p>
                        <p className="text-[10px] text-muted-foreground">{pct}% of failures</p>
                      </button>
                    );
                  })}
                </div>

                {/* Search + filter row */}
                <div className="flex items-center gap-3 flex-wrap">
                  <div className="relative flex-1 min-w-[200px]">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground pointer-events-none" />
                    <input
                      type="text"
                      placeholder="Search by name, error, or cluster…"
                      value={tcSearch}
                      onChange={(e) => setTcSearch(e.target.value)}
                      className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-border bg-card focus:outline-none focus:ring-2 focus:ring-primary/40"
                    />
                  </div>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <button
                      onClick={() => setTcFilter("all")}
                      className={cn(
                        "inline-flex items-center px-2.5 py-1 rounded-full text-xs font-medium border transition-colors",
                        tcFilter === "all"
                          ? "bg-foreground text-background border-foreground"
                          : "bg-muted text-muted-foreground border-border hover:bg-muted/80"
                      )}
                    >
                      All ({allTestCases.length})
                    </button>
                    {ftEntries.map(([ft, count]) => {
                      const cc = getCategoryColor(ft);
                      return (
                        <button
                          key={ft}
                          onClick={() => setTcFilter(tcFilter === ft ? "all" : ft)}
                          className={cn(
                            "inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium border transition-colors",
                            tcFilter === ft
                              ? cn(cc.bg, cc.text, "border-current")
                              : "bg-muted text-muted-foreground border-border hover:bg-muted/80"
                          )}
                        >
                          <span className={cn("w-1.5 h-1.5 rounded-full", cc.dot)} />
                          {ft} ({count})
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Table */}
                <div className="rounded-xl border border-border bg-card overflow-hidden">
                  {/* Header */}
                  <div className="grid grid-cols-[minmax(0,1.8fr)_70px_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.5fr)] gap-2 px-4 py-2.5 bg-muted/60 border-b border-border text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
                    <span>Test Case</span>
                    <span className="text-center">Status</span>
                    <span>Failure Type</span>
                    <span>Cluster</span>
                    <span>Error / Reason</span>
                  </div>
                  {/* Rows */}
                  <div className="divide-y divide-border max-h-[600px] overflow-y-auto">
                    {filtered.length === 0 ? (
                      <div className="p-6 text-center text-sm text-muted-foreground">No test cases match your search.</div>
                    ) : (
                      filtered.map((item) => {
                        const { key, tc, clusterLabel, defaultFailureType } = item;
                        const effFt = getEffectiveTcFailureType(key, defaultFailureType);
                        const cc = getCategoryColor(effFt);
                        const isEditing = tcEditingRow === key;
                        const isOverriddenTc = key in tcFailureTypeOverrides;
                        return (
                          <div key={key} className="grid grid-cols-[minmax(0,1.8fr)_70px_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.5fr)] gap-2 px-4 py-2.5 hover:bg-muted/30 transition-colors items-start">
                            {/* Test name */}
                            <div className="min-w-0 pt-0.5">
                              <p className="text-xs font-medium truncate" title={tc.name || "Unknown"}>{tc.name || "Unknown Test"}</p>
                              {tc.scenario && tc.scenario !== tc.name && (
                                <p className="text-[10px] text-muted-foreground truncate mt-0.5" title={tc.scenario}>{tc.scenario}</p>
                              )}
                            </div>
                            {/* Status */}
                            <div className="flex justify-center pt-0.5">
                              <span className={cn(
                                "inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium",
                                (tc.status || "Failed").toLowerCase() === "failed"
                                  ? "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400"
                                  : (tc.status || "").toLowerCase() === "blocked"
                                    ? "bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400"
                                    : "bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-400"
                              )}>
                                <span className={cn(
                                  "w-1.5 h-1.5 rounded-full",
                                  (tc.status || "Failed").toLowerCase() === "failed" ? "bg-red-500" :
                                  (tc.status || "").toLowerCase() === "blocked" ? "bg-yellow-500" : "bg-gray-500"
                                )} />
                                {tc.status || "Failed"}
                              </span>
                            </div>
                            {/* Failure Type — editable */}
                            <div ref={isEditing ? tcReclassifyRef : undefined} className="relative pt-0.5">
                              <button
                                onClick={() => setTcEditingRow(isEditing ? null : key)}
                                className={cn(
                                  "inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium border transition-all hover:ring-2 hover:ring-blue-400",
                                  cc.bg, cc.text, "border-current/20"
                                )}
                              >
                                <span className={cn("w-1.5 h-1.5 rounded-full", cc.dot)} />
                                <span className="truncate max-w-[90px]">{effFt}</span>
                                <ChevronDown className="w-2.5 h-2.5 opacity-60 flex-shrink-0" />
                              </button>
                              {isOverriddenTc && (
                                <span className="block text-[9px] text-blue-600 dark:text-blue-400 mt-0.5 flex items-center gap-0.5">
                                  <Pencil className="w-2 h-2 inline" /> Edited
                                </span>
                              )}
                              {isEditing && (
                                <div className="absolute top-full left-0 mt-1 z-50 bg-popover border border-border rounded-lg shadow-lg p-1 min-w-[200px] max-h-[220px] overflow-y-auto">
                                  {CATEGORY_OPTIONS.map((cat) => {
                                    const cc2 = getCategoryColor(cat);
                                    return (
                                      <button
                                        key={cat}
                                        onClick={() => {
                                          setTcFailureTypeOverrides((p) => ({ ...p, [key]: cat }));
                                          setTcEditingRow(null);
                                          showToast(`Failure type updated to ${cat}`);
                                        }}
                                        className={cn(
                                          "w-full text-left px-3 py-1.5 text-xs rounded hover:bg-muted transition-colors flex items-center gap-2",
                                          cat === effFt && "bg-muted font-semibold"
                                        )}
                                      >
                                        <span className={cn("w-2 h-2 rounded-full", cc2.dot)} />
                                        {cat}
                                      </button>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                            {/* Cluster */}
                            <div className="min-w-0 pt-0.5">
                              <p className="text-[10px] text-muted-foreground truncate" title={clusterLabel}>{clusterLabel}</p>
                            </div>
                            {/* Error */}
                            <div className="min-w-0 pt-0.5">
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
        </div>
      )}

      {/* Test Cases fallback */}
      {tab === "testcases" && !analysis?.failureClusters && (
        <div className="rounded-xl border border-border bg-card p-8 text-center">
          <p className="text-muted-foreground">Test case data not available.</p>
        </div>
      )}

      {/* Clusters Tab */}
      {tab === "clusters" && analysis?.failureClusters && (
        <div className="space-y-3">
          {analysis.failureClusters.length === 0 ? (
            <div className="rounded-xl border border-border bg-card p-8 text-center">
              <p className="text-muted-foreground">No failure clusters identified.</p>
            </div>
          ) : (
            <>
            {/* Category filter bar */}
            {clusterCategories.length > 1 && (
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-medium text-muted-foreground uppercase">Filter:</span>
                <button
                  onClick={() => setCategoryFilter("all")}
                  className={cn(
                    "inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium transition-colors border",
                    categoryFilter === "all"
                      ? "bg-foreground text-background border-foreground"
                      : "bg-muted text-muted-foreground border-border hover:bg-muted/80"
                  )}
                >
                  All ({analysis.failureClusters.length})
                </button>
                {clusterCategories.map((cat) => {
                  const catColor = getCategoryColor(cat);
                  const count = analysis.failureClusters.filter((c) => getEffectiveCategory(c) === cat).length;
                  return (
                    <button
                      key={cat}
                      onClick={() => setCategoryFilter(cat === categoryFilter ? "all" : cat)}
                      className={cn(
                        "inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium transition-colors border",
                        categoryFilter === cat
                          ? cn(catColor.bg, catColor.text, "border-current")
                          : "bg-muted text-muted-foreground border-border hover:bg-muted/80"
                      )}
                    >
                      <span className={cn("w-2 h-2 rounded-full", catColor.dot)} />
                      {cat} ({count})
                    </button>
                  );
                })}
              </div>
            )}
            {analysis.failureClusters
              .filter((c) => categoryFilter === "all" || getEffectiveCategory(c) === categoryFilter)
              .map((cluster, idx) => {
              const clusterId = cluster.id || `cluster-${idx}`;
              const effCategory = getEffectiveCategory(cluster);
              const effSeverity = getEffectiveSeverity(cluster);
              const catColor = getCategoryColor(effCategory);
              const overridden = isOverridden(clusterId);
              return (
              <div key={clusterId} className={cn("rounded-xl border bg-card", overridden ? "border-blue-300 dark:border-blue-700" : "border-border")}>
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => toggleCluster(clusterId)}
                  onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggleCluster(clusterId); } }}
                  className="w-full flex items-center justify-between p-4 hover:bg-muted/50 transition-colors text-left cursor-pointer"
                >
                  <div className="flex items-center gap-3">
                    <div className={cn("px-2 py-1 rounded text-xs font-medium", getImpactColor(effSeverity))}>
                      {effSeverity}
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <p className="font-medium">{cluster.label || 'Unknown Cluster'}</p>
                        <span className={cn("inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium", catColor.bg, catColor.text)}>
                          <span className={cn("w-1.5 h-1.5 rounded-full", catColor.dot)} />
                          {effCategory}
                        </span>
                        {overridden && (
                          <span className="inline-flex items-center gap-0.5 text-[9px] text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-900/20 px-1.5 py-0.5 rounded-full font-medium">
                            <Pencil className="w-2 h-2" /> Reviewed
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {cluster.count ?? 0} failures · {effCategory} · {(cluster.percentOfFailures ?? 0).toFixed(1)}% of failures
                      </p>
                    </div>
                  </div>
                  {expandedClusters.has(clusterId) ? (
                    <ChevronUp className="w-4 h-4 text-muted-foreground" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-muted-foreground" />
                  )}
                </div>

                {expandedClusters.has(clusterId) && (
                  <div className="border-t border-border p-4 space-y-4 bg-muted/30">
                    <div>
                      <p className="text-xs font-medium text-muted-foreground uppercase mb-1">Root Cause</p>
                      <p className="text-sm bg-red-50 dark:bg-red-900/20 border-l-4 border-red-500 p-3 rounded-r-lg">{cleanMd(cluster.rootCause || 'Not identified')}</p>
                    </div>
                    <div>
                      <p className="text-xs font-medium text-muted-foreground uppercase mb-1 flex items-center gap-1">
                        <span>✨</span> AI-Suggested Fix
                      </p>
                      <div className="text-sm bg-gradient-to-r from-green-50 to-emerald-50 dark:from-green-900/20 dark:to-emerald-900/20 border-l-4 border-green-500 p-3 rounded-r-lg">
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-green-700 dark:text-green-400 mb-1">AI Recommendation</span>
                        <p className="text-sm">{cleanMd(cluster.suggestedFix || 'No fix suggested')}</p>
                      </div>
                    </div>
                    {cluster.testCases && cluster.testCases.length > 0 && (
                      <div>
                        <div className="flex items-center justify-between mb-2">
                          <p className="text-xs font-medium text-muted-foreground uppercase">
                            Failed Test Cases ({cluster.testCases.length})
                          </p>
                          <span className={cn("text-[10px] px-2 py-0.5 rounded-full", catColor.bg, catColor.text)}>
                            {effCategory}
                          </span>
                        </div>
                        <div className="rounded-lg border border-border overflow-hidden">
                          {/* Table header */}
                          <div className="grid grid-cols-[minmax(0,1fr)_70px_minmax(0,1.5fr)] gap-2 px-3 py-2 bg-muted/60 border-b border-border text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
                            <span>Test Case</span>
                            <span className="text-center">Status</span>
                            <span>Error / Reason</span>
                          </div>
                          {/* Rows */}
                          <div className="max-h-64 overflow-y-auto divide-y divide-border">
                            {cluster.testCases.map((tc, i) => (
                              <div key={i} className="grid grid-cols-[minmax(0,1fr)_70px_minmax(0,1.5fr)] gap-2 px-3 py-2 hover:bg-muted/30 transition-colors items-start">
                                <div className="min-w-0">
                                  <p className="text-xs font-medium truncate" title={tc.name || 'Unknown Test'}>{tc.name || 'Unknown Test'}</p>
                                  {tc.scenario && (
                                    <p className="text-[10px] text-muted-foreground truncate mt-0.5" title={tc.scenario}>{tc.scenario}</p>
                                  )}
                                </div>
                                <div className="flex justify-center">
                                  <span className={cn(
                                    "inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium",
                                    (tc.status || 'Failed').toLowerCase() === 'failed'
                                      ? 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400'
                                      : (tc.status || '').toLowerCase() === 'blocked'
                                        ? 'bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400'
                                        : 'bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-400'
                                  )}>
                                    <span className={cn(
                                      "w-1.5 h-1.5 rounded-full",
                                      (tc.status || 'Failed').toLowerCase() === 'failed' ? 'bg-red-500' :
                                      (tc.status || '').toLowerCase() === 'blocked' ? 'bg-yellow-500' : 'bg-gray-500'
                                    )} />
                                    {tc.status || 'Failed'}
                                  </span>
                                </div>
                                <div className="min-w-0">
                                  {tc.error ? (() => {
                                    const errorKey = `${clusterId}-tc-${i}`;
                                    return (
                                      <ClampedErrorText
                                        error={tc.error}
                                        errorKey={errorKey}
                                        expandedErrors={expandedErrors}
                                        setExpandedErrors={setExpandedErrors}
                                      />
                                    );
                                  })() : (
                                    <p className="text-xs text-muted-foreground italic">—</p>
                                  )}
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Human-in-the-loop: Reclassify */}
                    <div ref={editingTag?.id === clusterId ? reclassifyRef : undefined} className={cn("flex items-center gap-3 flex-wrap p-3 rounded-lg border", clusterNeedsReview(cluster) ? "bg-amber-50 dark:bg-amber-900/20 border-amber-300 dark:border-amber-700 ring-2 ring-amber-300/50" : "bg-blue-50/50 dark:bg-blue-900/10 border-blue-200 dark:border-blue-800")}>
                      <div className="flex items-center gap-1.5 text-xs font-medium text-blue-700 dark:text-blue-400">
                        <Pencil className="w-3 h-3" />
                        <span>{clusterNeedsReview(cluster) ? "⚠️ Requires Investigation — Please reclassify:" : "Reclassify:"}</span>
                      </div>
                      {/* Category selector */}
                      <div className="relative">
                        <button
                          onClick={() => setEditingTag(editingTag?.id === clusterId && editingTag?.field === "category" ? null : { id: clusterId, field: "category" })}
                          className={cn("inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border transition-all hover:ring-2 hover:ring-blue-400", catColor.bg, catColor.text, "border-current/20")}
                        >
                          <span className={cn("w-2 h-2 rounded-full", catColor.dot)} />
                          {effCategory}
                          <ChevronDown className="w-3 h-3 opacity-60" />
                        </button>
                        {editingTag?.id === clusterId && editingTag?.field === "category" && (
                          <div className="absolute top-full left-0 mt-1 z-50 bg-popover border border-border rounded-lg shadow-lg p-1 min-w-[200px] max-h-[250px] overflow-y-auto">
                            {CATEGORY_OPTIONS.map((cat) => {
                              const cc = getCategoryColor(cat);
                              return (
                                <button
                                  key={cat}
                                  onClick={() => { setCategoryOverrides((p) => ({ ...p, [clusterId]: cat })); setEditingTag(null); showToast(`Category updated to ${cat}`); }}
                                  className={cn("w-full text-left px-3 py-1.5 text-xs rounded hover:bg-muted transition-colors flex items-center gap-2", cat === effCategory && "bg-muted font-semibold")}
                                >
                                  <span className={cn("w-2 h-2 rounded-full", cc.dot)} />
                                  {cat}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                      {/* Severity selector */}
                      <div className="relative">
                        <button
                          onClick={() => setEditingTag(editingTag?.id === clusterId && editingTag?.field === "severity" ? null : { id: clusterId, field: "severity" })}
                          className={cn("inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium border transition-all hover:ring-2 hover:ring-blue-400", getImpactColor(effSeverity), "border-current/20")}
                        >
                          {effSeverity}
                          <ChevronDown className="w-3 h-3 opacity-60" />
                        </button>
                        {editingTag?.id === clusterId && editingTag?.field === "severity" && (
                          <div className="absolute top-full left-0 mt-1 z-50 bg-popover border border-border rounded-lg shadow-lg p-1 min-w-[120px]">
                            {SEVERITY_OPTIONS.map((s) => (
                              <button
                                key={s}
                                onClick={() => { setSeverityOverrides((p) => ({ ...p, [clusterId]: s })); setEditingTag(null); showToast(`Severity updated to ${s}`); }}
                                className={cn("w-full text-left px-3 py-1.5 text-xs rounded hover:bg-muted transition-colors flex items-center gap-2", s === effSeverity && "bg-muted font-semibold")}
                              >
                                <span className={cn("w-2 h-2 rounded-full", s === "Critical" ? "bg-red-500" : s === "High" ? "bg-orange-500" : s === "Medium" ? "bg-yellow-500" : "bg-green-500")} />
                                {s}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                      {overridden && (
                        <span className="text-[10px] text-blue-600 dark:text-blue-400 italic ml-auto">Human reviewed</span>
                      )}
                    </div>

                    {/* Cluster Actions */}
                    <div className="flex items-center gap-2 pt-2 border-t border-border">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={(e) => { e.stopPropagation(); handleCopyDefect(cluster, clusterId); }}
                        className="text-xs"
                      >
                        {copiedId === clusterId ? <CheckCircle2 className="w-3 h-3 mr-1 text-green-500" /> : <Copy className="w-3 h-3 mr-1" />}
                        {copiedId === clusterId ? "Copied!" : "Copy as Defect"}
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={(e) => { e.stopPropagation(); handlePushToJira(cluster, clusterId); }}
                        disabled={jiraPushing === clusterId}
                        className="text-xs"
                      >
                        <Ticket className="w-3 h-3 mr-1" />
                        {jiraPushing === clusterId ? "Pushing..." : "Push to Jira"}
                      </Button>
                      <div className="ml-auto flex items-center gap-1">
                        <span className="text-[10px] text-muted-foreground mr-1">Helpful?</span>
                        <button
                          onClick={(e) => { e.stopPropagation(); handleFeedback(clusterId, true); }}
                          className={cn("p-1 rounded hover:bg-green-100 dark:hover:bg-green-900/30 transition-colors", feedback[clusterId] === "up" && "bg-green-100 dark:bg-green-900/30")}
                        >
                          <ThumbsUp className={cn("w-3.5 h-3.5", feedback[clusterId] === "up" ? "text-green-600" : "text-muted-foreground")} />
                        </button>
                        <button
                          onClick={(e) => { e.stopPropagation(); handleFeedback(clusterId, false); }}
                          className={cn("p-1 rounded hover:bg-red-100 dark:hover:bg-red-900/30 transition-colors", feedback[clusterId] === "down" && "bg-red-100 dark:bg-red-900/30")}
                        >
                          <ThumbsDown className={cn("w-3.5 h-3.5", feedback[clusterId] === "down" ? "text-red-600" : "text-muted-foreground")} />
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
            })}
            </>
          )}
        </div>
      )}

      {/* Clusters fallback */}
      {tab === "clusters" && !analysis?.failureClusters && (
        <div className="rounded-xl border border-border bg-card p-8 text-center">
          <p className="text-muted-foreground">Failure clusters not available in structured format.</p>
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
                        .map(mode => hasArtifacts(mode) ? cleanRawText(mode) : mode)
                        .filter(mode => mode.length > 10 && mode.length < 300)
                        .slice(0, 5)
                        .map((mode, i) => (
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
                      {(recommendations.quickWins || recommendations.quick_wins || []).map((item, i) => (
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
                      {(recommendations.sprintFocus || recommendations.sprint_focus || []).map((item, i) => (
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
                      {(recommendations.mediumTerm || recommendations.medium_term || []).map((item, i) => (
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
                      {priorityMatrix.critical.map((item, i) => (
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
                      {priorityMatrix.high.map((item, i) => (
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
                      {priorityMatrix.medium.map((item, i) => (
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
                      {priorityMatrix.ongoing.map((item, i) => (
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
