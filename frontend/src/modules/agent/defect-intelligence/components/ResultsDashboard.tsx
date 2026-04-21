"use client";

import { useState } from "react";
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
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { AnalyseResponse } from "../types";

type Tab = "dashboard" | "clusters" | "insights" | "markdown";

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

export function ResultsDashboard({ result, reportName = "report" }: ResultsDashboardProps) {
  const [tab, setTab] = useState<Tab>("dashboard");
  const [expandedClusters, setExpandedClusters] = useState<Set<string>>(new Set());
  const analysis = result.analysis;

  const downloadFile = (content: string, filename: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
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
                ${summary.observation ? (() => {
                    // Parse observation to extract clean summary
                    let cleanSummary = summary.observation;
                    // Find first section marker or key insights
                    const sectionIndex = Math.min(
                        summary.observation.indexOf('###') > -1 ? summary.observation.indexOf('###') : 9999,
                        summary.observation.indexOf('**Key Insights') > -1 ? summary.observation.indexOf('**Key Insights') : 9999,
                        summary.observation.indexOf('| Issue') > -1 ? summary.observation.indexOf('| Issue') : 9999
                    );
                    if (sectionIndex < 9999) {
                        cleanSummary = summary.observation.substring(0, sectionIndex).trim();
                    }
                    cleanSummary = cleanSummary
                        .replace(/\*\*/g, '')
                        .replace(/\n+/g, ' ')
                        .replace(/\s+/g, ' ')
                        .trim();
                    return `
                <div style="margin-top: 24px; padding: 20px; background: linear-gradient(135deg, #eff6ff 0%, #f5f3ff 100%); border-radius: 12px; border-left: 4px solid var(--info);">
                    <strong style="color: var(--info); display: flex; align-items: center; gap: 8px;">
                        💡 Key Observation
                    </strong>
                    <p style="margin-top: 12px; color: var(--gray-700); line-height: 1.7;">${cleanSummary}</p>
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
                                <td><strong>${cat.category}</strong></td>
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
                        ${keyTakeaways.primaryFailureModes.map((mode: string) => `<li>${mode}</li>`).join('')}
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
                                <span>📁 ${cluster.issueCategory || cluster.category || 'Uncategorized'}</span>
                                <span class="badge badge-${(cluster.impactLevel || 'medium').toLowerCase()}">${cluster.impactLevel || 'Medium'}</span>
                            </div>
                        </div>
                    </div>
                    <div class="cluster-content">
                        <div class="cluster-section">
                            <h4>Root Cause</h4>
                            <div class="root-cause-box">${cluster.rootCause || 'Not identified'}</div>
                        </div>
                        <div class="cluster-section">
                            <h4>Suggested Fix</h4>
                            <div class="fix-box">${cluster.suggestedFix || 'No fix suggested'}</div>
                        </div>
                        ${cluster.testCases?.length > 0 ? `
                        <div class="cluster-section">
                            <h4>Affected Test Cases (${cluster.testCases.length})</h4>
                            <ul style="list-style: none; max-height: 200px; overflow-y: auto;">
                                ${cluster.testCases.slice(0, 10).map((tc: any) => `
                                <li style="padding: 8px; background: var(--gray-50); border-radius: 6px; margin-bottom: 6px; font-size: 0.875rem;">
                                    <strong>${tc.name || tc.scenario || 'Unknown'}</strong>
                                    ${tc.error ? `<div style="color: var(--danger); font-size: 0.8rem; margin-top: 4px;">${tc.error.substring(0, 150)}${tc.error.length > 150 ? '...' : ''}</div>` : ''}
                                </li>
                                `).join('')}
                                ${cluster.testCases.length > 10 ? `<li style="color: var(--gray-500); font-style: italic;">...and ${cluster.testCases.length - 10} more</li>` : ''}
                            </ul>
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
                <h2>Recommendations</h2>
            </div>
            <div class="card-body">
                <div class="rec-grid">
                    ${recommendations.quickWins?.length > 0 ? `
                    <div class="rec-card quick-wins">
                        <h4>🚀 Quick Wins</h4>
                        <ul class="rec-list">
                            ${recommendations.quickWins.map((rec: string) => `<li>${rec}</li>`).join('')}
                        </ul>
                    </div>
                    ` : ''}
                    ${recommendations.sprintFocus?.length > 0 ? `
                    <div class="rec-card sprint">
                        <h4>📋 Sprint Focus</h4>
                        <ul class="rec-list">
                            ${recommendations.sprintFocus.map((rec: string) => `<li>${rec}</li>`).join('')}
                        </ul>
                    </div>
                    ` : ''}
                    ${recommendations.mediumTerm?.length > 0 ? `
                    <div class="rec-card medium">
                        <h4>🏗️ Medium Term</h4>
                        <ul class="rec-list">
                            ${recommendations.mediumTerm.map((rec: string) => `<li>${rec}</li>`).join('')}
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
                            ${priorityMatrix.critical.map((item: string) => `<li>${item}</li>`).join('')}
                        </ul>
                    </div>
                    ` : ''}
                    ${priorityMatrix.high?.length > 0 ? `
                    <div class="priority-card high">
                        <h4>🟠 High (${priorityMatrix.high.length})</h4>
                        <ul class="priority-list">
                            ${priorityMatrix.high.map((item: string) => `<li>${item}</li>`).join('')}
                        </ul>
                    </div>
                    ` : ''}
                    ${priorityMatrix.medium?.length > 0 ? `
                    <div class="priority-card medium">
                        <h4>🟡 Medium (${priorityMatrix.medium.length})</h4>
                        <ul class="priority-list">
                            ${priorityMatrix.medium.map((item: string) => `<li>${item}</li>`).join('')}
                        </ul>
                    </div>
                    ` : ''}
                    ${priorityMatrix.ongoing?.length > 0 ? `
                    <div class="priority-card ongoing">
                        <h4>⚪ Ongoing (${priorityMatrix.ongoing.length})</h4>
                        <ul class="priority-list">
                            ${priorityMatrix.ongoing.map((item: string) => `<li>${item}</li>`).join('')}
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
                                <div style="font-weight: 500;">${p.pattern}</div>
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

        <div className="flex gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => downloadFile(JSON.stringify(result, null, 2), `${reportName}-analysis.json`, "application/json")}
          >
            <Download className="w-3.5 h-3.5 mr-1.5" />
            JSON
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => downloadFile(generateDownloadHTML(), `${reportName}-report.html`, "text/html")}
          >
            <Download className="w-3.5 h-3.5 mr-1.5" />
            HTML
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => downloadFile(result.markdownReport, `${reportName}-report.md`, "text/markdown")}
          >
            <Download className="w-3.5 h-3.5 mr-1.5" />
            Markdown
          </Button>
        </div>
      </div>

      {/* Dashboard Tab */}
      {tab === "dashboard" && analysis && (
        <div className="space-y-6">
          {/* Summary Cards */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div className="rounded-xl border border-border bg-card p-4">
              <div className="flex items-center gap-2 mb-2">
                <Activity className="w-4 h-4 text-muted-foreground" />
                <span className="text-xs font-medium text-muted-foreground uppercase">Total Tests</span>
              </div>
              <p className="text-2xl font-bold">{analysis.summary?.totalCases ?? 0}</p>
            </div>
            <div className="rounded-xl border border-green-200 dark:border-green-900 bg-green-50 dark:bg-green-900/20 p-4">
              <div className="flex items-center gap-2 mb-2">
                <CheckCircle2 className="w-4 h-4 text-green-600 dark:text-green-400" />
                <span className="text-xs font-medium text-green-700 dark:text-green-400 uppercase">Passed</span>
              </div>
              <p className="text-2xl font-bold text-green-700 dark:text-green-400">{analysis.summary?.passed ?? 0}</p>
            </div>
            <div className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-900/20 p-4">
              <div className="flex items-center gap-2 mb-2">
                <XCircle className="w-4 h-4 text-red-600 dark:text-red-400" />
                <span className="text-xs font-medium text-red-700 dark:text-red-400 uppercase">Failed</span>
              </div>
              <p className="text-2xl font-bold text-red-700 dark:text-red-400">{analysis.summary?.failed ?? 0}</p>
            </div>
            <div className="rounded-xl border border-border bg-card p-4">
              <div className="flex items-center gap-2 mb-2">
                <TrendingUp className="w-4 h-4 text-primary" />
                <span className="text-xs font-medium text-muted-foreground uppercase">Pass Rate</span>
              </div>
              <p className="text-2xl font-bold text-primary">{(analysis.summary?.passRate ?? 0).toFixed(1)}%</p>
            </div>
          </div>

          {/* Observation */}
          {analysis.summary?.observation && (() => {
            const parsed = parseObservation(analysis.summary.observation);
            return (
              <div className="rounded-xl border border-border bg-card overflow-hidden">
                {/* Main Observation Header */}
                <div className="bg-gradient-to-r from-blue-500 to-indigo-600 p-4">
                  <div className="flex items-center gap-2">
                    <Lightbulb className="w-5 h-5 text-white" />
                    <span className="text-sm font-semibold text-white">Executive Summary</span>
                  </div>
                </div>
                
                <div className="p-5 space-y-4">
                  {/* Summary Text */}
                  <p className="text-sm text-foreground leading-relaxed">{parsed.summary}</p>
                  
                  {/* Key Metrics Row */}
                  {(parsed.dominantIssue || parsed.secondaryAreas?.length) && (
                    <div className="flex flex-wrap gap-3">
                      {parsed.dominantIssue && (
                        <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-red-100 dark:bg-red-900/30 border border-red-200 dark:border-red-800">
                          <AlertTriangle className="w-3.5 h-3.5 text-red-600 dark:text-red-400" />
                          <span className="text-xs font-medium text-red-700 dark:text-red-300">
                            {parsed.dominantIssue.category}: {parsed.dominantIssue.percentage}
                          </span>
                        </div>
                      )}
                      {parsed.secondaryAreas?.map((area, i) => (
                        <div key={i} className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-orange-100 dark:bg-orange-900/30 border border-orange-200 dark:border-orange-800">
                          <span className="text-xs font-medium text-orange-700 dark:text-orange-300">{area}</span>
                        </div>
                      ))}
                    </div>
                  )}
                  
                  {/* Key Insights */}
                  {parsed.keyInsights.length > 0 && (
                    <div className="pt-3 border-t border-border">
                      <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">Key Insights</p>
                      <div className="space-y-2">
                        {parsed.keyInsights.slice(0, 3).map((insight, i) => (
                          <div key={i} className="flex items-start gap-2">
                            <div className={cn(
                              "w-1.5 h-1.5 rounded-full mt-1.5 flex-shrink-0",
                              i === 0 ? "bg-red-500" : i === 1 ? "bg-orange-500" : "bg-yellow-500"
                            )} />
                            <p className="text-xs text-muted-foreground leading-relaxed">{insight}</p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            );
          })()}

          {/* Issue Categories */}
          {analysis.issueCategories && analysis.issueCategories.length > 0 && (
            <div className="rounded-xl border border-border bg-card p-5">
              <h3 className="text-sm font-semibold mb-4 flex items-center gap-2">
                <Layers className="w-4 h-4" />
                Issue Categories
              </h3>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                {analysis.issueCategories.map((cat, i) => (
                  <div key={i} className="rounded-lg bg-muted/50 p-3">
                    <p className="text-xs font-medium text-muted-foreground truncate" title={cat.category}>{cat.category}</p>
                    <p className="text-lg font-bold">{cat.count}</p>
                    <p className="text-xs text-muted-foreground">{(cat.percentage ?? 0).toFixed(1)}%</p>
                  </div>
                ))}
              </div>
            </div>
          )}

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

      {/* Clusters Tab */}
      {tab === "clusters" && analysis?.failureClusters && (
        <div className="space-y-3">
          {analysis.failureClusters.length === 0 ? (
            <div className="rounded-xl border border-border bg-card p-8 text-center">
              <p className="text-muted-foreground">No failure clusters identified.</p>
            </div>
          ) : (
            analysis.failureClusters.map((cluster, idx) => {
              const clusterId = cluster.id || `cluster-${idx}`;
              return (
              <div key={clusterId} className="rounded-xl border border-border bg-card overflow-hidden">
                <button
                  onClick={() => toggleCluster(clusterId)}
                  className="w-full flex items-center justify-between p-4 hover:bg-muted/50 transition-colors text-left"
                >
                  <div className="flex items-center gap-3">
                    <div className={cn("px-2 py-1 rounded text-xs font-medium", getImpactColor(cluster.impactLevel || 'Medium'))}>
                      {cluster.impactLevel || 'Medium'}
                    </div>
                    <div>
                      <p className="font-medium">{cluster.label || 'Unknown Cluster'}</p>
                      <p className="text-xs text-muted-foreground">
                        {cluster.count ?? 0} failures · {cluster.issueCategory || 'Uncategorized'} · {(cluster.percentOfFailures ?? 0).toFixed(1)}% of failures
                      </p>
                    </div>
                  </div>
                  {expandedClusters.has(clusterId) ? (
                    <ChevronUp className="w-4 h-4 text-muted-foreground" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-muted-foreground" />
                  )}
                </button>

                {expandedClusters.has(clusterId) && (
                  <div className="border-t border-border p-4 space-y-4 bg-muted/30">
                    <div>
                      <p className="text-xs font-medium text-muted-foreground uppercase mb-1">Root Cause</p>
                      <p className="text-sm bg-red-50 dark:bg-red-900/20 border-l-4 border-red-500 p-3 rounded-r-lg">{cluster.rootCause || 'Not identified'}</p>
                    </div>
                    <div>
                      <p className="text-xs font-medium text-muted-foreground uppercase mb-1">Suggested Fix</p>
                      <p className="text-sm bg-green-50 dark:bg-green-900/20 border-l-4 border-green-500 p-3 rounded-r-lg">{cluster.suggestedFix || 'No fix suggested'}</p>
                    </div>
                    {cluster.testCases && cluster.testCases.length > 0 && (
                      <div>
                        <p className="text-xs font-medium text-muted-foreground uppercase mb-2">
                          Affected Test Cases ({cluster.testCases.length})
                        </p>
                        <div className="max-h-48 overflow-y-auto space-y-2">
                          {cluster.testCases.map((tc, i) => (
                            <div key={i} className="rounded-lg bg-card p-2 border border-border">
                              <p className="text-xs font-medium">{tc.name || 'Unknown Test'}</p>
                              {tc.error && (
                                <p className="text-xs text-red-600 dark:text-red-400 mt-1 truncate">{tc.error}</p>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
            })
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
          {analysis.keyTakeaways && (
            <div className="rounded-xl border border-border bg-card p-5">
              <h3 className="text-sm font-semibold mb-4 flex items-center gap-2">
                <Target className="w-4 h-4" />
                Key Takeaways
              </h3>
              <div className="space-y-4">
                {analysis.keyTakeaways.primaryFailureModes?.length > 0 && (
                  <div className="p-4 rounded-lg bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-900">
                    <p className="text-xs font-semibold text-red-700 dark:text-red-400 uppercase mb-2 flex items-center gap-1">
                      <AlertTriangle className="w-3 h-3" />
                      Primary Failure Modes
                    </p>
                    <ul className="list-disc list-inside text-sm space-y-1 text-red-800 dark:text-red-300">
                      {analysis.keyTakeaways.primaryFailureModes
                        .map(mode => hasArtifacts(mode) ? cleanRawText(mode) : mode)
                        .filter(mode => mode.length > 10 && mode.length < 300)
                        .slice(0, 5)
                        .map((mode, i) => (
                          <li key={i}>{mode}</li>
                        ))}
                    </ul>
                  </div>
                )}
                {analysis.keyTakeaways.systemicAnalysis && !hasArtifacts(analysis.keyTakeaways.systemicAnalysis) && (
                  <div className="p-4 rounded-lg bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-900">
                    <p className="text-xs font-semibold text-blue-700 dark:text-blue-400 uppercase mb-2 flex items-center gap-1">
                      <Activity className="w-3 h-3" />
                      Systemic Analysis
                    </p>
                    <p className="text-sm text-blue-800 dark:text-blue-300">{analysis.keyTakeaways.systemicAnalysis}</p>
                  </div>
                )}
                {analysis.keyTakeaways.systemicAnalysis && hasArtifacts(analysis.keyTakeaways.systemicAnalysis) && cleanRawText(analysis.keyTakeaways.systemicAnalysis).length > 20 && (
                  <div className="p-4 rounded-lg bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-900">
                    <p className="text-xs font-semibold text-blue-700 dark:text-blue-400 uppercase mb-2 flex items-center gap-1">
                      <Activity className="w-3 h-3" />
                      Systemic Analysis
                    </p>
                    <p className="text-sm text-blue-800 dark:text-blue-300">{cleanRawText(analysis.keyTakeaways.systemicAnalysis)}</p>
                  </div>
                )}
                {analysis.keyTakeaways.qualityRiskHotspots && !hasArtifacts(analysis.keyTakeaways.qualityRiskHotspots) && (
                  <div className="p-4 rounded-lg bg-yellow-50 dark:bg-yellow-900/20 border border-yellow-200 dark:border-yellow-900">
                    <p className="text-xs font-semibold text-yellow-700 dark:text-yellow-400 uppercase mb-2 flex items-center gap-1">
                      <Shield className="w-3 h-3" />
                      Quality Risk Hotspots
                    </p>
                    <p className="text-sm text-yellow-800 dark:text-yellow-300">{analysis.keyTakeaways.qualityRiskHotspots}</p>
                  </div>
                )}
                {analysis.keyTakeaways.qualityRiskHotspots && hasArtifacts(analysis.keyTakeaways.qualityRiskHotspots) && cleanRawText(analysis.keyTakeaways.qualityRiskHotspots).length > 20 && (
                  <div className="p-4 rounded-lg bg-yellow-50 dark:bg-yellow-900/20 border border-yellow-200 dark:border-yellow-900">
                    <p className="text-xs font-semibold text-yellow-700 dark:text-yellow-400 uppercase mb-2 flex items-center gap-1">
                      <Shield className="w-3 h-3" />
                      Quality Risk Hotspots
                    </p>
                    <p className="text-sm text-yellow-800 dark:text-yellow-300">{cleanRawText(analysis.keyTakeaways.qualityRiskHotspots)}</p>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Recommendations */}
          {analysis.recommendations && (
            <div className="rounded-xl border border-border bg-card p-5">
              <h3 className="text-sm font-semibold mb-4 flex items-center gap-2">
                <Lightbulb className="w-4 h-4" />
                Recommendations
              </h3>
              <div className="grid md:grid-cols-3 gap-4">
                {analysis.recommendations.quickWins?.length > 0 && (
                  <div className="rounded-lg bg-green-50 dark:bg-green-900/20 p-4 border border-green-200 dark:border-green-900">
                    <p className="text-xs font-semibold text-green-700 dark:text-green-400 uppercase mb-3 flex items-center gap-1">
                      <Zap className="w-3 h-3" />
                      Quick Wins
                    </p>
                    <ul className="text-sm space-y-2">
                      {analysis.recommendations.quickWins.map((item, i) => (
                        <li key={i} className="flex items-start gap-2 text-green-800 dark:text-green-300">
                          <CheckCircle2 className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {analysis.recommendations.sprintFocus?.length > 0 && (
                  <div className="rounded-lg bg-orange-50 dark:bg-orange-900/20 p-4 border border-orange-200 dark:border-orange-900">
                    <p className="text-xs font-semibold text-orange-700 dark:text-orange-400 uppercase mb-3 flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      Sprint Focus
                    </p>
                    <ul className="text-sm space-y-2">
                      {analysis.recommendations.sprintFocus.map((item, i) => (
                        <li key={i} className="flex items-start gap-2 text-orange-800 dark:text-orange-300">
                          <Target className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {analysis.recommendations.mediumTerm?.length > 0 && (
                  <div className="rounded-lg bg-blue-50 dark:bg-blue-900/20 p-4 border border-blue-200 dark:border-blue-900">
                    <p className="text-xs font-semibold text-blue-700 dark:text-blue-400 uppercase mb-3 flex items-center gap-1">
                      <TrendingUp className="w-3 h-3" />
                      Medium Term
                    </p>
                    <ul className="text-sm space-y-2">
                      {analysis.recommendations.mediumTerm.map((item, i) => (
                        <li key={i} className="flex items-start gap-2 text-blue-800 dark:text-blue-300">
                          <FileText className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Priority Matrix */}
          {analysis.priorityMatrix && (
            <div className="rounded-xl border border-border bg-card p-5">
              <h3 className="text-sm font-semibold mb-4 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4" />
                Priority Matrix
              </h3>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                {analysis.priorityMatrix.critical?.length > 0 && (
                  <div className="rounded-lg bg-red-50 dark:bg-red-900/20 p-4 border-2 border-red-300 dark:border-red-800">
                    <p className="text-xs font-semibold text-red-700 dark:text-red-400 uppercase mb-3">
                      🔴 Critical ({analysis.priorityMatrix.critical.length})
                    </p>
                    <ul className="text-xs space-y-2 max-h-32 overflow-y-auto">
                      {analysis.priorityMatrix.critical.map((item, i) => (
                        <li key={i} className="text-red-800 dark:text-red-300 border-b border-red-200 dark:border-red-800 pb-1 last:border-0">{item}</li>
                      ))}
                    </ul>
                  </div>
                )}
                {analysis.priorityMatrix.high?.length > 0 && (
                  <div className="rounded-lg bg-orange-50 dark:bg-orange-900/20 p-4 border-2 border-orange-300 dark:border-orange-800">
                    <p className="text-xs font-semibold text-orange-700 dark:text-orange-400 uppercase mb-3">
                      🟠 High ({analysis.priorityMatrix.high.length})
                    </p>
                    <ul className="text-xs space-y-2 max-h-32 overflow-y-auto">
                      {analysis.priorityMatrix.high.map((item, i) => (
                        <li key={i} className="text-orange-800 dark:text-orange-300 border-b border-orange-200 dark:border-orange-800 pb-1 last:border-0">{item}</li>
                      ))}
                    </ul>
                  </div>
                )}
                {analysis.priorityMatrix.medium?.length > 0 && (
                  <div className="rounded-lg bg-yellow-50 dark:bg-yellow-900/20 p-4 border-2 border-yellow-300 dark:border-yellow-800">
                    <p className="text-xs font-semibold text-yellow-700 dark:text-yellow-400 uppercase mb-3">
                      🟡 Medium ({analysis.priorityMatrix.medium.length})
                    </p>
                    <ul className="text-xs space-y-2 max-h-32 overflow-y-auto">
                      {analysis.priorityMatrix.medium.map((item, i) => (
                        <li key={i} className="text-yellow-800 dark:text-yellow-300 border-b border-yellow-200 dark:border-yellow-800 pb-1 last:border-0">{item}</li>
                      ))}
                    </ul>
                  </div>
                )}
                {analysis.priorityMatrix.ongoing?.length > 0 && (
                  <div className="rounded-lg bg-muted/50 p-4 border-2 border-border">
                    <p className="text-xs font-semibold text-muted-foreground uppercase mb-3">
                      ⚪ Ongoing ({analysis.priorityMatrix.ongoing.length})
                    </p>
                    <ul className="text-xs space-y-2 max-h-32 overflow-y-auto">
                      {analysis.priorityMatrix.ongoing.map((item, i) => (
                        <li key={i} className="text-muted-foreground border-b border-border pb-1 last:border-0">{item}</li>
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
    </div>
  );
}
