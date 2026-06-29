"use client";

import { useState, useCallback, useEffect } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, RefreshCw, CheckCircle2, LayoutDashboard, FileText, Share2, ArrowRight, Send, CheckCircle, Layers, GitMerge, AlertCircle, Wifi, Shield, Clock, Database, ChevronDown, Cloud } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { KnowledgeContextPanel } from "@/components/ui/knowledge-context-panel";
import type { DeepSpecResult, QualityStatus, StoryApprovalStatus, JiraPushRow, JiraPushResultEntry } from "../types";
import { ClassificationPanel } from "./ClassificationPanel";
import { ExportPanel } from "./ExportPanel";
import { GoldenChecklistPanel } from "./GoldenChecklistPanel";
import { TraceabilityPanel } from "./TraceabilityPanel";
import { IssuesPanel } from "./IssuesPanel";
import { MetricTiles } from "./MetricTiles";
import { QualityGateDashboard } from "./QualityGateDashboard";
import { StoryCards } from "./StoryCards";
import { SaveToKBPanel } from "./SaveToKBPanel";
import { PushToJiraModal } from "./PushToJiraModal";
import { pushStoriesToJira, getJiraConfig } from "../services/deepspeci.service";
import { usePipelineContext } from "@/modules/project/hooks/use-pipeline-context";
import { useSector } from "@/modules/sector";
import {
  getNextAgentInPipeline,
  getAgentDisplayName,
  resolveAgentRoute,
} from "@/modules/project/utils/agent-routes";

interface ResultsDashboardProps {
  result: DeepSpecResult;
  onResultChange?: (result: DeepSpecResult) => void;
  onRegenerate?: () => void;
  selectedRunId?: string | null;  // Current run being viewed (for historical run support)
  providerId?: string;
  /** Pre-select this Jira project key in Push-to-Jira modal (Demo Pack target). */
  jiraTargetProjectKey?: string | null;
}

const STATUS_CONFIG: Record<QualityStatus, { label: string; bg: string; text: string }> = {
  green: { label: "Green", bg: "bg-green-100 dark:bg-green-900/40", text: "text-green-700 dark:text-green-300" },
  amber: { label: "Amber", bg: "bg-amber-100 dark:bg-amber-900/40", text: "text-amber-700 dark:text-amber-300" },
  red:   { label: "Red",   bg: "bg-red-100 dark:bg-red-900/40",     text: "text-red-700 dark:text-red-300" },
};

const LLM_ERROR_CONFIG: Record<string, { icon: React.ReactNode; title: string; suggestion: string }> = {
  firewall: { 
    icon: <Shield className="w-4 h-4" />, 
    title: "Access Denied - Firewall Blocked",
    suggestion: "Connect to VPN or contact your Azure admin to whitelist your IP address."
  },
  auth: { 
    icon: <Shield className="w-4 h-4" />, 
    title: "Authentication Failed",
    suggestion: "Check your API key in Settings → Integrations."
  },
  connection: { 
    icon: <Wifi className="w-4 h-4" />, 
    title: "Connection Failed",
    suggestion: "Check your network connection or try a different LLM provider."
  },
  rate_limit: { 
    icon: <Clock className="w-4 h-4" />, 
    title: "Rate Limit Exceeded",
    suggestion: "Wait a few minutes before trying again, or switch to a different model."
  },
  parse: { 
    icon: <AlertCircle className="w-4 h-4" />, 
    title: "LLM Response Parse Error",
    suggestion: "The AI returned malformed output. Results may be incomplete."
  },
  timeout: { 
    icon: <Clock className="w-4 h-4" />, 
    title: "Request Timeout",
    suggestion: "The request took too long. Try again or use a faster model."
  },
  unknown: { 
    icon: <AlertCircle className="w-4 h-4" />, 
    title: "LLM Error",
    suggestion: "An unexpected error occurred. Check Settings → Integrations."
  },
};

type Tab = "dashboard" | "stories" | "insights" | "traceability" | "export";

const TABS: Array<{ id: Tab; label: string; icon: React.ReactNode }> = [
  { id: "dashboard", label: "Quality Gate Dashboard", icon: <LayoutDashboard className="w-4 h-4" /> },
  { id: "stories", label: "Refined User Stories", icon: <FileText className="w-4 h-4" /> },
  { id: "insights", label: "Classification & Checklist", icon: <Layers className="w-4 h-4" /> },
  { id: "traceability", label: "Traceability", icon: <GitMerge className="w-4 h-4" /> },
  { id: "export", label: "Export & Integrations", icon: <Share2 className="w-4 h-4" /> },
];

export function ResultsDashboard({ result, onResultChange, onRegenerate, selectedRunId, providerId, jiraTargetProjectKey }: ResultsDashboardProps) {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<Tab>("dashboard");
  const [showLLMErrorDetails, setShowLLMErrorDetails] = useState(false);
  const { context: pipelineContext, validateOutput, updateOutput, completePipeline, backUrl } = usePipelineContext();

  // ── Story Approval state ───────────────────────────────────────────────────
  const [showSaveToKB, setShowSaveToKB] = useState(false);
  const [showJiraPushFromStories, setShowJiraPushFromStories] = useState(false);
  const [jiraBaseUrl, setJiraBaseUrl] = useState<string | undefined>(undefined);
  const { sectorConfig } = useSector();

  // Fetch Jira base URL once on mount so story cards can link directly to Jira issues
  useEffect(() => {
    getJiraConfig().then((cfg) => {
      if (cfg?.baseUrl) setJiraBaseUrl(cfg.baseUrl);
    }).catch(() => {});
  }, []);

  // Check if at least one story is approved (for pipeline continue gate)
  const hasAtLeastOneApproval = result.user_stories.some(
    (s) => s.approval_status === "approved"
  );
  const totalApprovedStories = result.user_stories.filter(
    (s) => s.approval_status === "approved"
  ).length;

  // Handler to update story approval status
  const handleStoryApprovalChange = useCallback((storyId: string, status: StoryApprovalStatus) => {
    if (!onResultChange) return;
    
    const newStories = result.user_stories.map(story => {
      if (story.story_id === storyId) {
        return { ...story, approval_status: status };
      }
      return story;
    });
    
    onResultChange({ ...result, user_stories: newStories });
  }, [result, onResultChange]);

  const handlePushToJiraFromStories = useCallback(async ({ rows, createRelatedLinks }: { rows: JiraPushRow[]; createRelatedLinks: boolean }) => {
    const response = await pushStoriesToJira(rows, createRelatedLinks);
    const jiraConfig = await getJiraConfig();
    // jiraBaseUrl is already in component state — nothing to do here

    if (onResultChange) {
      const successEvents = response.results
        .filter((entry) => entry.success && entry.key)
        .map((entry) => ({
          action: entry.mode ?? "create",
          sourceIssueKey: entry.sourceIssueKey,
          targetIssueKey: entry.key,
          linked: entry.linked === true,
          commentedOnSource: entry.commentedOnSource === true,
          descriptionTraceAdded: entry.descriptionTraceAdded === true,
        }));

      const improvementMessages = successEvents.map((event) => {
        const action = event.action.toUpperCase();
        const sourceText = event.sourceIssueKey ? ` from source ${event.sourceIssueKey}` : "";
        const linkedText = event.linked ? " and linked it back to the source" : "";
        return `Jira ${action}: generated ${event.targetIssueKey}${sourceText} by agent${linkedText}.`;
      });

      const issueMessages = response.results
        .filter((entry) => !entry.success && entry.error)
        .map((entry) => `Jira ${(entry.mode ?? "create").toUpperCase()} failed${entry.sourceIssueKey ? ` for ${entry.sourceIssueKey}` : ""}: ${entry.error}`);

      // Build storyId → new Jira key map (results are returned in the same order as rows)
      const jiraKeyByStoryId = new Map<string, string>();
      rows.forEach((row, i) => {
        const entry = response.results[i];
        if (entry?.success && entry.key) jiraKeyByStoryId.set(row.storyId, entry.key);
      });

      // Update jira_source_issues in-place: replace with pushed key where available
      const updatedSourceIssues = [...(result.jira_source_issues ?? [])];
      const updatedSourceTypes = [...(result.jira_source_types ?? [])];
      result.user_stories.forEach((s, i) => {
        const newKey = jiraKeyByStoryId.get(s.story_id);
        if (newKey) {
          updatedSourceIssues[i] = newKey;
          updatedSourceTypes[i] = "Story"; // manually pushed — always a Story
        }
      });

      onResultChange({
        ...result,
        jira_source_issues: updatedSourceIssues,
        jira_source_types: updatedSourceTypes,
        traceability: {
          improvements: [...(result.traceability?.improvements ?? []), ...improvementMessages],
          issues: [...(result.traceability?.issues ?? []), ...issueMessages],
          issues_detailed: result.traceability?.issues_detailed ?? [],
          issue_tracker: result.traceability?.issue_tracker ?? [],
          jira_push_events: [...(result.traceability?.jira_push_events ?? []), ...successEvents],
          golden_checklist_reasoning: result.traceability?.golden_checklist_reasoning ?? [],
          golden_checklist_adjustment: result.traceability?.golden_checklist_adjustment ?? 0,
          golden_checklist_dimensions: result.traceability?.golden_checklist_dimensions,
          gate_traceability: result.traceability?.gate_traceability,
          domain_routing: result.traceability?.domain_routing,
          classification: result.traceability?.classification,
        },
      });
    }

    return response;
  }, [result, onResultChange]);

  // Build the data payload for updateOutput — mirrors what DeepSpeciWorkspace saves.
  const buildOutputPayload = useCallback(() => {
    return {
      user_stories: result.user_stories,
      original_stories: result.original_stories,
      domain: result.domain,
      document_type: result.document_type,
      overall_quality_score: result.overall_quality_score,
      overall_score: result.overall_score,
      threshold: result.threshold,
      status: result.status,
      llm_pre_score: result.llm_pre_score,
      llm_post_score: result.llm_post_score,
      improvement_percentage: result.improvement_percentage,
      total_time_seconds: result.total_time_seconds,
      pre_gate_results: result.pre_gate_results,
      post_gate_results: result.post_gate_results,
      gates: result.gates,
      gate_comparison: result.gate_comparison,
      invest_compliance: result.invest_compliance,
      improvement_notes: result.improvement_notes,
      refinement_metadata: result.refinement_metadata,
      traceability: result.traceability,
      golden_checklist_result: result.golden_checklist_result,
    };
  }, [result]);

  const refinement = result.refinement_metadata;
  const dynamicThreshold = refinement?.target_threshold ?? result.threshold ?? 80;

  // Detect partial LLM issues (results exist but refinement had problems)
  // Note: Complete LLM failures are handled in DeepSpeciWorkspace and won't reach this component
  const hasPartialLLMIssues = !!(
    result.llm_warnings?.length ||
    // Stories with individual refinement errors
    result.user_stories?.some(s => s._refinement_error || s._ac_generation_error)
  );

  // Infer error type from patterns if not explicitly provided
  const inferredErrorType = result.llm_errors?.[0]?.error_type ?? 
    (result.improvement_percentage === 0 ? "parse" : "unknown");

  return (
    <div className="space-y-4">
      {/* Summary bar */}
      <div className="rounded-xl border border-border bg-card p-4 flex flex-wrap gap-4 text-sm items-center">
        <div>
          <span className="text-muted-foreground">Document: </span>
          <span className="font-medium capitalize">{result.document_type ?? "—"}</span>
        </div>
        <div>
          <span className="text-muted-foreground">Domain: </span>
          <span className="font-medium capitalize">{result.domain ?? "—"}</span>
        </div>
        <div>
          <span className="text-muted-foreground">Stories: </span>
          <span className="font-medium">{result.user_stories?.length ?? 0}</span>
        </div>
        <div>
          <span className="text-muted-foreground">Quality Score: </span>
          <span className={cn(
            "font-medium",
            (result.overall_score ?? result.overall_quality_score) >= dynamicThreshold ? "text-green-600" :
            (result.overall_score ?? result.overall_quality_score) >= dynamicThreshold * 0.75 ? "text-yellow-600" : "text-red-600"
          )}>
            {(result.overall_score ?? result.overall_quality_score)?.toFixed(1) ?? "—"}/100
          </span>
        </div>
        {result.status && (
          <span className={cn(
            "px-2.5 py-1 rounded-full text-xs font-semibold",
            STATUS_CONFIG[result.status].bg,
            STATUS_CONFIG[result.status].text,
          )}>
            {STATUS_CONFIG[result.status].label}
          </span>
        )}
        <div>
          <span className="text-muted-foreground">Improvement: </span>
          <span className="font-medium text-green-600">+{result.improvement_percentage?.toFixed(1) ?? 0}%</span>
        </div>
        <div>
          <span className="text-muted-foreground">Time: </span>
          <span className="font-medium">{result.total_time_seconds?.toFixed(1) ?? "—"}s</span>
        </div>
        {result.ai_metadata?.model && (
          <div>
            <span className="text-muted-foreground">Model: </span>
            <span className="font-medium">{result.ai_metadata.model}</span>
          </div>
        )}
        {result.ai_metadata?.eval_model && (
          <div>
            <span className="text-muted-foreground">🔬 Eval: </span>
            <span className="font-medium text-violet-600 dark:text-violet-400">
              {result.ai_metadata.eval_model}
              {result.ai_metadata.eval_model_is_default && (
                <span className="text-muted-foreground font-normal"> (same as default)</span>
              )}
            </span>
          </div>
        )}
      </div>

      {/* LLM Warning Banner (for partial issues when results are shown) */}
      {hasPartialLLMIssues && (
        <div className="rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 p-4">
          <div className="flex items-start gap-3">
            <div className="w-8 h-8 rounded-lg bg-amber-100 dark:bg-amber-900/50 flex items-center justify-center shrink-0">
              <AlertCircle className="w-4 h-4 text-amber-600" />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium text-amber-800 dark:text-amber-200">
                Some stories had refinement issues
              </p>
              <p className="text-xs text-amber-600 dark:text-amber-400 mt-1">
                {result.user_stories?.filter(s => s._refinement_error || s._ac_generation_error).length ?? 0} stories 
                encountered errors during AI refinement. Review them in the Stories tab.
              </p>
              {result.llm_warnings && result.llm_warnings.length > 0 && (
                <ul className="mt-2 text-xs text-amber-600 dark:text-amber-400 list-disc list-inside">
                  {result.llm_warnings.slice(0, 3).map((warning, i) => (
                    <li key={i}>{warning}</li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Gate Compliance Status Banner */}
      {refinement && (
        <div>
          {refinement.threshold_met ? (
            <div className="flex items-center gap-3 p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <div className="flex-1">
                <p className="text-sm font-medium text-emerald-800 dark:text-emerald-200">
                  Gate Compliance Target Achieved
                </p>
                <p className="text-xs text-emerald-600 dark:text-emerald-400 mt-0.5">
                  Achieved {refinement.achieved_score}% (target: {refinement.target_threshold}%) 
                  in {refinement.attempts_made} refinement {refinement.attempts_made === 1 ? 'attempt' : 'attempts'}
                </p>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-3 p-4 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800">
              <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0" />
              <div className="flex-1">
                <p className="text-sm font-medium text-amber-800 dark:text-amber-200">
                  Gate Compliance Target Not Met
                </p>
                <p className="text-xs text-amber-600 dark:text-amber-400 mt-0.5">
                  Achieved {refinement.achieved_score}% after {refinement.attempts_made}/{refinement.max_attempts} attempts 
                  (target: {refinement.target_threshold}%)
                </p>
              </div>
              {refinement.can_regenerate && onRegenerate && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={onRegenerate}
                  className="shrink-0 border-amber-300 text-amber-700 hover:bg-amber-100 dark:border-amber-700 dark:text-amber-300 dark:hover:bg-amber-900/50"
                >
                  <RefreshCw className="w-4 h-4 mr-2" />
                  Regenerate Stories
                </Button>
              )}
            </div>
          )}
        </div>
      )}

      {/* Tab bar */}
      <div className="flex items-center justify-between border-b border-border">
        <div className="flex gap-0">
          {TABS.map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={cn(
                "flex items-center gap-2 px-4 py-2.5 text-sm font-medium border-b-2 -mb-px transition-colors",
                activeTab === tab.id
                  ? "border-primary text-primary"
                  : "border-transparent text-muted-foreground hover:text-foreground hover:bg-muted/30",
              )}
            >
              {tab.icon}
              {tab.label}
              {tab.id === "stories" && (
                <span className="ml-1.5 text-xs bg-muted text-muted-foreground px-1.5 py-0.5 rounded-full">
                  {result.user_stories?.length ?? 0}
                </span>
              )}
            </button>
          ))}
        </div>

        {/* Save to KB button — top-right, same as other agents */}
        {result.user_stories?.length > 0 && (
          <div className="pb-1 pr-1">
            <Button
              variant={showSaveToKB ? "secondary" : "outline"}
              size="sm"
              onClick={() => setShowSaveToKB(!showSaveToKB)}
              className="gap-2"
            >
              <Database className="w-4 h-4" />
              {showSaveToKB ? "Hide KB Panel" : "Save to Knowledge Base"}
            </Button>
          </div>
        )}
      </div>

      {/* Save to KB Panel — renders at top, above tab content, same as other agents */}
      {showSaveToKB && (
        <SaveToKBPanel
          stories={result.user_stories}
          domain={result.domain}
          providerId={providerId}
          onStoryApprovalChange={handleStoryApprovalChange}
          onClose={() => setShowSaveToKB(false)}
          filterDomains={sectorConfig?.kbDomains}
        />
      )}

      {/* Tab content */}
      <div>
        {activeTab === "dashboard" && (
          <div className="space-y-6">
            {/* Metrics overview */}
            <MetricTiles result={result} />

            {/* Issues & diagnostics */}
            <IssuesPanel result={result} />

            {/* Quality gate table */}
            {(result.pre_gate_results || result.post_gate_results) && (
              <QualityGateDashboard result={result} />
            )}
          </div>
        )}

        {activeTab === "stories" && (
          <div className="space-y-4">
            {/* Knowledge Base context used (if any) */}
            {result.rag_context && <KnowledgeContextPanel ragContext={result.rag_context} contextLabel="story generation" />}

            {result.user_stories?.length > 0 ? (
              <>
                <StoryCards
                  result={result}
                  onResultChange={onResultChange}
                  onStoryApprovalChange={showSaveToKB ? handleStoryApprovalChange : undefined}
                  onPushToJira={result.jira_source_issues?.length ? () => setShowJiraPushFromStories(true) : undefined}
                  pushToJiraDisabled={!hasAtLeastOneApproval}
                  jiraSourceKeys={result.jira_source_issues}
                  jiraSourceTypes={result.jira_source_types}
                  jiraSourceMeta={result.jira_source_meta}
                  jiraBaseUrl={jiraBaseUrl}
                />
              </>
            ) : (
              <div className="rounded-xl border border-border bg-card p-8 text-center">
                <p className="text-muted-foreground">No user stories generated.</p>
              </div>
            )}
          </div>
        )}

        {activeTab === "insights" && (
          <div className="space-y-6 pt-2">
            <ClassificationPanel
              classification={result.traceability?.classification}
              domain={result.traceability?.domain_routing?.domain}
            />
            <GoldenChecklistPanel
              dimensions={result.traceability?.golden_checklist_dimensions}
              checklistScore={result.checklist_score ?? result.golden_checklist_result?.checklist_score}
              adjustment={result.traceability?.golden_checklist_adjustment}
            />
            {!result.traceability?.classification && !result.traceability?.golden_checklist_dimensions && (
              <div className="rounded-xl border border-border bg-card p-8 text-center">
                <Layers className="w-10 h-10 mx-auto text-muted-foreground/40 mb-3" />
                <p className="text-muted-foreground">No classification or checklist data available for this run.</p>
              </div>
            )}
          </div>
        )}

        {activeTab === "traceability" && (
          <div className="pt-2">
            {(result.traceability?.issue_tracker?.length ?? 0) > 0 ? (
              <TraceabilityPanel
                issueTracker={result.traceability!.issue_tracker}
                userStories={result.user_stories}
                jiraSourceIssues={result.jira_source_issues}
              />
            ) : (
              <div className="rounded-xl border border-border bg-card p-8 text-center">
                <GitMerge className="w-10 h-10 mx-auto text-muted-foreground/40 mb-3" />
                <p className="text-muted-foreground">No issue traceability data available for this run.</p>
              </div>
            )}
          </div>
        )}

        {activeTab === "export" && <ExportPanel result={result} onResultChange={onResultChange} />}
      </div>

      {/* Push to Jira modal — opened from the Refined User Stories tab */}
      {showJiraPushFromStories && (
        <PushToJiraModal
          stories={result.user_stories ?? []}
          sourceIssueKeys={result.jira_source_issues ?? []}
          onClose={() => setShowJiraPushFromStories(false)}
          onPush={handlePushToJiraFromStories}
          defaultProjectKey={jiraTargetProjectKey ?? undefined}
        />
      )}

      {/* Pipeline: Validate & Continue to CaseGeni (or Mark Complete if not in pipeline)
          Only show continue options for the latest run, not for historical runs */}
      {pipelineContext && result.user_stories?.length > 0 && (
        <div className="mt-6 p-4 rounded-xl border-2 border-primary/30 bg-primary/5">
          <div className="flex items-center justify-between gap-4">
            {/* For historical runs (not latest), only show "View Report" - no continue options */}
            {pipelineContext.viewResults && pipelineContext.isLatestRun === false ? (
              <>
                <div>
                  <h3 className="font-medium text-muted-foreground">Historical Run</h3>
                  <p className="text-sm text-muted-foreground mt-0.5">
                    This is a previous execution. View the {result.user_stories.length} refined user stories generated in this run.
                  </p>
                </div>
                <Button
                  variant="outline"
                  onClick={() => router.push(backUrl)}
                  className="gap-2 shrink-0"
                >
                  <ArrowRight className="w-4 h-4" />
                  Back to Pipeline
                </Button>
              </>
            ) : (() => {
              const nextAgentId = getNextAgentInPipeline(
                pipelineContext.pipelineAgentIds,
                "deepspeci",
              );
              const nextAgentName = nextAgentId
                ? getAgentDisplayName(nextAgentId)
                : null;
              return nextAgentId ? (
              // Next agent IS in pipeline - show continue option
              <>
                <div className="flex-1">
                  <h3 className="font-medium text-primary">
                    {pipelineContext.humanInLoop ? "Review Complete - Ready for Next Step" : `Ready for ${nextAgentName}?`}
                  </h3>
                  <p className="text-sm text-muted-foreground mt-0.5">
                    {pipelineContext.humanInLoop
                      ? `Review the stories, then approve the ones you want to pass to ${nextAgentName} using the edit popup or story approve buttons.`
                      : `Approve stories you want to send to ${nextAgentName}, then validate to continue.`
                    }
                  </p>
                  {!hasAtLeastOneApproval && (
                    <p className="text-xs text-amber-600 mt-1.5 flex items-center gap-1">
                      <CheckCircle2 className="w-3 h-3 shrink-0" />
                      Go to the <strong className="mx-0.5">Stories</strong> tab and approve at least one story to enable these buttons.
                    </p>
                  )}
                  {hasAtLeastOneApproval && (
                    <p className="text-xs text-green-600 mt-1.5">
                      {totalApprovedStories} stor{totalApprovedStories !== 1 ? 'ies' : 'y'} approved — only approved stories will be passed to {nextAgentName}.
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {pipelineContext.humanInLoop && (
                    <Button
                      variant="outline"
                      disabled={!hasAtLeastOneApproval}
                      onClick={() => {
                        updateOutput("deepspeci", buildOutputPayload(), selectedRunId ?? undefined);
                        validateOutput("deepspeci", selectedRunId ?? undefined);
                        router.push(backUrl);
                      }}
                      className="gap-2"
                    >
                      <CheckCircle className="w-4 h-4" />
                      Save & Return to Project
                    </Button>
                  )}
                  <Button
                    disabled={!hasAtLeastOneApproval}
                    onClick={() => {
                      // Persist approved stories before navigating
                      updateOutput("deepspeci", buildOutputPayload(), selectedRunId ?? undefined);
                      validateOutput("deepspeci", selectedRunId ?? undefined);
                      sessionStorage.setItem("pipelineContext", JSON.stringify({
                        projectId: pipelineContext.projectId,
                        projectName: pipelineContext.projectName,
                        pipelineId: pipelineContext.pipelineId,
                        pipelineName: pipelineContext.pipelineName,
                        humanInLoop: pipelineContext.humanInLoop,
                        pipelineRunId: pipelineContext.pipelineRunId,
                        previousRunId: selectedRunId ?? undefined,
                        pipelineAgentIds: pipelineContext.pipelineAgentIds,
                      }));
                      router.push(resolveAgentRoute(nextAgentId));
                    }}
                    className="gap-2"
                  >
                    <Send className="w-4 h-4" />
                    Validate & Continue to {nextAgentName}
                    <ArrowRight className="w-4 h-4" />
                  </Button>
                </div>
              </>
              ) : (
              // casegeni is NOT in pipeline - this is the last agent, show Mark Complete
              <>
                <div className="flex-1">
                  <h3 className="font-medium text-primary">Pipeline Complete!</h3>
                  <p className="text-sm text-muted-foreground mt-0.5">
                    Review and approve stories in the Stories tab, then mark as complete.
                  </p>
                  {!hasAtLeastOneApproval && (
                    <p className="text-xs text-amber-600 mt-1.5 flex items-center gap-1">
                      <CheckCircle2 className="w-3 h-3 shrink-0" />
                      Go to the <strong className="mx-0.5">Stories</strong> tab and approve at least one story to continue.
                    </p>
                  )}
                  {hasAtLeastOneApproval && (
                    <p className="text-xs text-green-600 mt-1.5">
                      {totalApprovedStories} stor{totalApprovedStories !== 1 ? 'ies' : 'y'} approved.
                    </p>
                  )}
                </div>
                <Button
                  disabled={!hasAtLeastOneApproval}
                  onClick={() => {
                    updateOutput("deepspeci", buildOutputPayload(), selectedRunId ?? undefined);
                    validateOutput("deepspeci", selectedRunId ?? undefined);
                    completePipeline();
                    router.push(backUrl);
                  }}
                  className="gap-2 shrink-0"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  Mark Complete
                  <ArrowRight className="w-4 h-4" />
                </Button>
              </>
            );
            })()}
          </div>
        </div>
      )}
    </div>
  );
}
