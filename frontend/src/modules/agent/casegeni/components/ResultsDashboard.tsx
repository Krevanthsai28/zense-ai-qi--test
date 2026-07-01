"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Send, ArrowRight, CheckCircle, CheckCircle2, Database, Brain } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { KnowledgeContextPanel } from "@/components/ui/knowledge-context-panel";
import type { CaseGeniResult } from "../types";
import { TestCasesTable } from "./TestCasesTable";
import { TraceabilityPanel } from "./TraceabilityPanel";
import { DashboardPanel } from "./DashboardPanel";
import { ExportPanel } from "./ExportPanel";
import { GuidewireSummaryPanel } from "./GuidewireSummaryPanel";
import { SharedSaveToKBPanel } from "@/components/knowledge/SharedSaveToKBPanel";
import type { KBSaveItem } from "@/components/knowledge/SharedSaveToKBPanel";
import { usePipelineContext } from "@/modules/project/hooks/use-pipeline-context";
import { resolveAgentRoute, getNextAgentInPipeline, getAgentDisplayName } from "@/modules/project/utils/agent-routes";

interface ResultsDashboardProps {
  result: CaseGeniResult;
  selectedRunId?: string | null;  // Current run being viewed (for historical run support)
  /** When provided, table allows editing/approving and propagates updates */
  onResultChange?: (next: CaseGeniResult) => void;
  // KB panel props
  providerId?: string;
  filterDomains?: string[];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  fetchProjects?: () => Promise<any[]>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  createProject?: (...args: any[]) => Promise<any>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  bulkSave?: (...args: any[]) => Promise<any>;
}

type Tab = "dashboard" | "tests" | "traceability" | "guidewire" | "export";

export function ResultsDashboard({ result, selectedRunId, onResultChange, providerId, filterDomains, fetchProjects, createProject, bulkSave }: ResultsDashboardProps) {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<Tab>("dashboard");
  const [showSaveToKB, setShowSaveToKB] = useState(false);
  const [showApprovalWarning, setShowApprovalWarning] = useState(false);
  const { context: pipelineContext, validateOutput, completePipeline, backUrl } = usePipelineContext();
  const hasGwTestCases = result.test_cases.some((tc) => !!tc.guidewire_metadata);
  const TABS: Array<{ id: Tab; label: string }> = [
    { id: "dashboard", label: "Dashboard" },
    ...(hasGwTestCases ? [{ id: "guidewire" as Tab, label: "Guidewire Scenarios" }] : []),
    { id: "tests", label: "Test Cases" },
    { id: "traceability", label: "Traceability" },
    { id: "export", label: "Export" },
  ];
  const { manifest } = result;

  // Extract JIRA project key from source issue keys (if imported from JIRA)
  // JIRA issue keys follow format: PROJECT-123
  const jiraProjectKey = result.source_issue_keys?.[0]?.split('-')[0] || undefined;

  const approvalCounts = (() => {
    let approved = 0, pending = 0, rejected = 0, untouched = 0;
    for (const tc of result.test_cases ?? []) {
      if (tc.approval_status === "approved") approved++;
      else if (tc.approval_status === "pending") pending++;
      else if (tc.approval_status === "rejected") rejected++;
      else untouched++;
    }
    // If any test case has been explicitly reviewed, the workflow is active —
    // only explicitly approved items will pass downstream.
    const workflowActive = approved + pending + rejected > 0;
    const effectiveApproved = workflowActive ? approved : approved + untouched;
    return { approved: effectiveApproved, pending, rejected, untouched };
  })();

  const downstreamCount = approvalCounts.approved;
  const hasUnresolved = approvalCounts.pending > 0;

  const handleTestCasesChange = (next: Parameters<NonNullable<typeof onResultChange>>[0]["test_cases"]) => {
    if (!onResultChange) return;
    onResultChange({ ...result, test_cases: next });
  };

  const kbEnabled = !!(fetchProjects && createProject && bulkSave);

  const kbItems: KBSaveItem[] = result.test_cases?.map((tc) => ({
    title: tc.title || tc.test_case_id || "Test Case",
    content: JSON.stringify(tc, null, 2),
    content_type: "test_case",
    external_id: tc.test_case_id,
    metadata: { domain: tc.domain ?? "" },
  })) ?? [];

  return (
    <div className="space-y-4">
      {/* Manifest summary bar */}
      <div className="rounded-xl border border-border bg-card p-4 flex flex-wrap gap-4 text-sm">
        <div>
          <span className="text-muted-foreground">Domain: </span>
          <span className="font-medium capitalize">{manifest?.domain_analysis?.primary_domain ?? "—"}</span>
        </div>
        {/* {manifest?.domain_analysis?.application_or_product && (
          <div>
            <span className="text-muted-foreground">Application: </span>
            <span className="font-medium">{manifest.domain_analysis.application_or_product}</span>
          </div>
        )} */}
        {manifest?.domain_analysis?.module_or_submodules?.length > 0 && (
          <div>
            <span className="text-muted-foreground">Module: </span>
            <span className="font-medium">{manifest.domain_analysis.module_or_submodules[0]}</span>
          </div>
        )}
        <div>
          <span className="text-muted-foreground">Project State: </span>
          <span className="font-medium">{manifest?.project_state ?? "—"}</span>
        </div>
        <div>
          <span className="text-muted-foreground">Stories: </span>
          <span className="font-medium">{manifest?.requirements_summary?.story_count ?? "—"}</span>
        </div>
        <div>
          <span className="text-muted-foreground">ACs: </span>
          <span className="font-medium">{manifest?.requirements_summary?.ac_count ?? "—"}</span>
        </div>
        <div>
          <span className="text-muted-foreground">Exec Mode: </span>
          <span className="font-medium capitalize">{manifest?.run_config?.execution_mode ?? "—"}</span>
        </div>
        <div>
          <span className="text-muted-foreground">Reviewer Mode: </span>
          <span className="font-medium capitalize">{manifest?.run_config?.reviewer_mode ?? "—"}</span>
        </div>
        <div>
          <span className="text-muted-foreground">Tests: </span>
          <span className="font-medium">{result.test_cases?.length ?? 0}</span>
        </div>
      </div>

      {/* Tab bar */}
      <div className="flex items-center justify-between border-b border-border">
        <div className="flex gap-0">
          {TABS.map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={cn(
                "px-4 py-2.5 text-sm font-medium border-b-2 -mb-px transition-colors",
                activeTab === tab.id
                  ? "border-primary text-primary"
                  : "border-transparent text-muted-foreground hover:text-foreground hover:bg-muted/30",
              )}
            >
              {tab.label}
              {tab.id === "tests" && (
                <span className="ml-1.5 text-xs bg-muted text-muted-foreground px-1.5 py-0.5 rounded-full">
                  {result.test_cases.length}
                </span>
              )}
            </button>
          ))}
        </div>

        {/* Save to KB button — top-right of tab bar */}
        {kbEnabled && result.test_cases?.length > 0 && (
          <div className="pb-1 pr-1">
            <Button
              variant={showSaveToKB ? "secondary" : "outline"}
              size="sm"
              onClick={() => setShowSaveToKB(!showSaveToKB)}
              className="gap-1.5"
            >
              <Database className="w-3.5 h-3.5" />
              {showSaveToKB ? "Hide KB Panel" : "Save to Knowledge Base"}
            </Button>
          </div>
        )}
      </div>

      {/* Save to KB Panel — renders above tab content */}
      {showSaveToKB && kbEnabled && (
        <SharedSaveToKBPanel
          items={kbItems}
          agentSource="casegeni"
          providerId={providerId}
          domain={result.manifest?.domain_analysis?.primary_domain ?? ""}
          itemLabel="test cases"
          fetchProjects={fetchProjects!}
          createProject={createProject!}
          bulkSave={bulkSave!}
          onClose={() => setShowSaveToKB(false)}
          filterDomains={filterDomains}
        />
      )}

      {/* Knowledge Base context used — shown above all tabs when present */}
      {result.rag_context ? (
        <KnowledgeContextPanel ragContext={result.rag_context} contextLabel="test case generation" />
      ) : result.rag_context === null && result.manifest ? (
        // rag_context is explicitly null (backend ran KB retrieval but returned nothing)
        // Show a subtle notice so the user knows whether to check their KB connector
        <div className="flex items-center gap-2 px-4 py-2.5 rounded-lg border border-dashed border-border text-xs text-muted-foreground">
          <Brain className="w-3.5 h-3.5 shrink-0" />
          <span>No Knowledge Base context was retrieved for this run. Select a KB connector in the settings panel and regenerate to include domain knowledge.</span>
        </div>
      ) : null}

      {/* Tab content */}
      <div>
        {activeTab === "dashboard" && <DashboardPanel dashboard={result.dashboard} />}
        {activeTab === "tests" && (
          <TestCasesTable
              testCases={result.test_cases}
              onChange={onResultChange ? handleTestCasesChange : undefined}
            />
        )}
        {activeTab === "traceability" && <TraceabilityPanel traceability={result.traceability} testCases={result.test_cases} sourceIssueKeys={result.source_issue_keys} />}
        {activeTab === "guidewire" && <GuidewireSummaryPanel testCases={result.test_cases} />}
        {activeTab === "export" && <ExportPanel result={result} />}
      </div>

      {/* Pipeline: Validate & Continue to Auto-PlayPilot (or Mark Complete if not in pipeline)
          Only show continue options for the latest run, not for historical runs */}
      {pipelineContext && result.test_cases?.length > 0 && (
        <div className="mt-6 p-4 rounded-xl border-2 border-primary/30 bg-primary/5">
          <div className="flex items-center justify-between gap-4">
            {/* For historical runs (not latest), only show "View Report" - no continue options */}
            {pipelineContext.viewResults && pipelineContext.isLatestRun === false ? (
              <>
                <div>
                  <h3 className="font-medium text-muted-foreground">Historical Run</h3>
                  <p className="text-sm text-muted-foreground mt-0.5">
                    This is a previous execution. View the {result.test_cases.length} test cases generated in this run.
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
              // Find the next agent in the pipeline (whatever it is)
              const nextId = getNextAgentInPipeline(
                pipelineContext.pipelineAgentIds,
                "casegeni",
              );
              if (nextId) {
                const nextName = getAgentDisplayName(nextId);
                return (
                  <>
                    <div>
                      <h3 className="font-medium text-primary">
                        {pipelineContext.humanInLoop ? "Review Complete - Ready for Next Step" : `Ready for ${nextName}?`}
                      </h3>
                      <p className="text-sm text-muted-foreground mt-0.5">
                        {pipelineContext.humanInLoop
                          ? `You've reviewed ${result.test_cases.length} test cases. Validate and continue to ${nextName} when ready.`
                          : `Validate these ${result.test_cases.length} test cases and send them to ${nextName}.`
                        }
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {pipelineContext.humanInLoop && (
                        <Button
                          variant="outline"
                          onClick={() => {
                            validateOutput("casegeni", selectedRunId ?? undefined);
                            router.push(backUrl);
                          }}
                          className="gap-2"
                        >
                          <CheckCircle className="w-4 h-4" />
                          Save & Return to Project
                        </Button>
                      )}
                      <Button
                        onClick={() => {
                          if (downstreamCount === 0) {
                            return; // disabled below
                          }
                          if (hasUnresolved && !showApprovalWarning) {
                            setShowApprovalWarning(true);
                            return;
                          }
                          validateOutput("casegeni", selectedRunId ?? undefined);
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
                          router.push(resolveAgentRoute(nextId));
                        }}
                        className="gap-2"
                        disabled={downstreamCount === 0}
                        title={
                          downstreamCount === 0
                            ? "Approve at least one test case before continuing"
                            : undefined
                        }
                      >
                        <Send className="w-4 h-4" />
                        Validate & Continue to {nextName}
                        {downstreamCount !== result.test_cases.length && (
                          <span className="ml-1 text-[10px] bg-white/20 rounded-full px-1.5 py-0.5">
                            {downstreamCount}/{result.test_cases.length}
                          </span>
                        )}
                        <ArrowRight className="w-4 h-4" />
                      </Button>
                    </div>
                  </>
                );
              }
              // No next agent — this is the last agent
              return (
                <>
                  <div>
                    <h3 className="font-medium text-primary">Pipeline Complete!</h3>
                    <p className="text-sm text-muted-foreground mt-0.5">
                      You&apos;ve reviewed {result.test_cases.length} test cases. Mark as complete and return to your project.
                    </p>
                  </div>
                  <Button
                    onClick={() => {
                      validateOutput("casegeni", selectedRunId ?? undefined);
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

      {/* Approval warning modal */}
      {showApprovalWarning && pipelineContext && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm">
          <div className="bg-card border border-border rounded-xl shadow-xl max-w-md w-full mx-4 p-6 space-y-4">
            <h3 className="text-lg font-semibold">Send only approved test cases?</h3>
            <p className="text-sm text-muted-foreground">
              You have <strong>{approvalCounts.pending}</strong> test case
              {approvalCounts.pending === 1 ? "" : "s"} still pending review. Only the{" "}
              <strong>{approvalCounts.approved}</strong> approved test case
              {approvalCounts.approved === 1 ? "" : "s"} will be sent to the next agent.
            </p>
            <p className="text-xs text-muted-foreground">
              {approvalCounts.rejected > 0 && (
                <>Rejected ({approvalCounts.rejected}) will be excluded. </>
              )}
              You can review pending ones in the Test Cases tab before continuing.
            </p>
            <div className="flex justify-end gap-2">
              <Button variant="outline" size="sm" onClick={() => setShowApprovalWarning(false)}>
                Go back &amp; review
              </Button>
              <Button
                size="sm"
                onClick={() => {
                  const nextId = getNextAgentInPipeline(
                    pipelineContext.pipelineAgentIds,
                    "casegeni",
                  );
                  if (!nextId) return;
                  setShowApprovalWarning(false);
                  validateOutput("casegeni", selectedRunId ?? undefined);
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
                  router.push(resolveAgentRoute(nextId));
                }}
              >
                Continue with {approvalCounts.approved} approved
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
