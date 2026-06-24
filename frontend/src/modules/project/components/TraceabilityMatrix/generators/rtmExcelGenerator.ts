import ExcelJS from "exceljs";
import type { ProjectTraceability, TraceabilityNode, DefectItem } from "../types";

export interface RtmExportOptions {
  projectName: string;
  packName?: string;
  selectedTcIds?: string[];
}

interface SheetRowRtm {
  "Story ID": string;
  "Story Title": string;
  "Module": string;
  "AC ID": string;
  "Acceptance Criteria": string;
  "TC ID": string;
  "Test Case Title": string;
  "Priority": string;
  "Layer": string;
  "Automated": string;
  "Script(s)": string;
  "Open Defects": number;
  "Defect IDs": string;
  "Approval": string;
}

interface SheetRowTc {
  "TC ID": string;
  "Title": string;
  "Story ID": string;
  "AC ID": string;
  "Module": string;
  "Priority": string;
  "Tags": string;
  "Preconditions": string;
  "Steps": string;
  "Expected Result": string;
  "Approval": string;
  // Guidewire metadata (empty strings for non-Guidewire test cases)
  "GW Product": string;
  "GW Functional Area": string;
  "GW Level": string;
  "GW Transaction Type": string;
  "GW State": string;
}

interface SheetRowDefect {
  "Defect ID": string;
  "Title": string;
  "Severity": string;
  "Status": string;
  "User Story": string;
  "Acceptance Criteria": string;
  "Test Case": string;
  "Pipeline Run": string;
  "Timestamp": string;
}

interface SheetRowSummary {
  Metric: string;
  Value: string | number;
}

/**
 * Build a Requirements Traceability Matrix workbook from project traceability data.
 * Returns the workbook so the caller can download or further customize it.
 */
export function generateRtmWorkbook(
  data: ProjectTraceability,
  options: RtmExportOptions,
): ExcelJS.Workbook {
  const { projectName, packName, selectedTcIds } = options;

  // Build edge lookups
  const nodeById = new Map<string, TraceabilityNode>();
  data.nodes.forEach((n) => nodeById.set(n.id, n));

  const scriptsByTc: Record<string, string[]> = {};
  const tcsByAc: Record<string, string[]> = {};
  const acsByStory: Record<string, string[]> = {};
  const tcsByStory: Record<string, string[]> = {};

  data.edges.forEach((e) => {
    const src = nodeById.get(e.source);
    const tgt = nodeById.get(e.target);
    if (!src || !tgt) return;
    if (src.type === "test_case" && tgt.type === "test_script") {
      (scriptsByTc[src.id] ||= []).push(tgt.id);
    } else if (src.type === "acceptance_criteria" && tgt.type === "test_case") {
      (tcsByAc[src.id] ||= []).push(tgt.id);
    } else if (src.type === "user_story" && tgt.type === "acceptance_criteria") {
      (acsByStory[src.id] ||= []).push(tgt.id);
    } else if (src.type === "user_story" && tgt.type === "test_case") {
      (tcsByStory[src.id] ||= []).push(tgt.id);
    }
  });

  const allStories = data.nodes.filter((n) => n.type === "user_story");
  const allTcs = data.nodes.filter((n) => n.type === "test_case");
  const allDefects: DefectItem[] = [];
  const seenDefectIds = new Set<string>();
  data.nodes.forEach((n) => {
    const items = n.metadata.overlays?.defects?.items;
    if (!items) return;
    items.forEach((d) => {
      if (!seenDefectIds.has(d.id)) {
        seenDefectIds.add(d.id);
        allDefects.push(d);
      }
    });
  });

  const isTcIncluded = (tcNodeId: string): boolean => {
    if (!selectedTcIds || selectedTcIds.length === 0) return true;
    return selectedTcIds.includes(tcNodeId);
  };

  // ─── Sheet 1: Coverage Matrix (the RTM) ────────────────────────────────────
  const rtmRows: SheetRowRtm[] = [];

  allStories.forEach((story) => {
    const storyAcIds = acsByStory[story.id] || [];
    const storyAcNodes = storyAcIds.map((id) => nodeById.get(id)).filter(Boolean) as TraceabilityNode[];

    if (storyAcNodes.length === 0) {
      // Story without explicit ACs — list TCs directly under story
      const tcs = (tcsByStory[story.id] || []).map((id) => nodeById.get(id)).filter(Boolean) as TraceabilityNode[];
      if (tcs.length === 0) {
        rtmRows.push({
          "Story ID": story.metadata.storyId || story.id,
          "Story Title": story.label,
          "Module": story.metadata.module || "",
          "AC ID": "",
          "Acceptance Criteria": "",
          "TC ID": "",
          "Test Case Title": "(no test cases)",
          "Priority": "",
          "Layer": "",
          "Automated": "",
          "Script(s)": "",
          "Open Defects": 0,
          "Defect IDs": "",
          "Approval": story.metadata.approvalState || "",
        });
      } else {
        tcs.forEach((tc) => {
          if (!isTcIncluded(tc.id)) return;
          rtmRows.push(buildTcRow(story, undefined, tc, scriptsByTc, nodeById));
        });
      }
    } else {
      storyAcNodes.forEach((ac) => {
        const tcs = (tcsByAc[ac.id] || []).map((id) => nodeById.get(id)).filter(Boolean) as TraceabilityNode[];
        if (tcs.length === 0) {
          rtmRows.push({
            "Story ID": story.metadata.storyId || story.id,
            "Story Title": story.label,
            "Module": story.metadata.module || "",
            "AC ID": ac.metadata.acId || ac.id,
            "Acceptance Criteria": ac.description || ac.label,
            "TC ID": "",
            "Test Case Title": "(uncovered)",
            "Priority": "",
            "Layer": "",
            "Automated": "",
            "Script(s)": "",
            "Open Defects": 0,
            "Defect IDs": "",
            "Approval": "",
          });
        } else {
          tcs.forEach((tc) => {
            if (!isTcIncluded(tc.id)) return;
            rtmRows.push(buildTcRow(story, ac, tc, scriptsByTc, nodeById));
          });
        }
      });
    }
  });

  // Orphan TCs (no story linkage in graph)
  const includedTcIds = new Set(rtmRows.map((r) => r["TC ID"]).filter(Boolean));
  allTcs.forEach((tc) => {
    if (!isTcIncluded(tc.id)) return;
    const tcArtifactId = tc.metadata.testCaseId || tc.id;
    if (includedTcIds.has(tcArtifactId)) return;
    rtmRows.push(buildTcRow(undefined, undefined, tc, scriptsByTc, nodeById));
  });

  // ─── Sheet 2: Test Cases ───────────────────────────────────────────────────
  const tcRows: SheetRowTc[] = allTcs
    .filter((tc) => isTcIncluded(tc.id))
    .map((tc) => {
      const gw = tc.metadata.guidewireMetadata;
      return {
        "TC ID": tc.metadata.testCaseId || tc.id,
        "Title": tc.label,
        "Story ID": tc.metadata.storyId || "",
        "AC ID": tc.metadata.acId || "",
        "Module": tc.metadata.module || "",
        "Priority": tc.metadata.priority || "",
        "Tags": (tc.metadata.tags || []).join(", "),
        "Preconditions": (tc.metadata.preconditions || []).join("\n"),
        "Steps": (tc.metadata.steps || []).map((s, i) => `${i + 1}. ${s}`).join("\n"),
        "Expected Result": tc.metadata.expectedResult || "",
        "Approval": tc.metadata.approvalState || "",
        "GW Product": gw?.product || "",
        "GW Functional Area": gw?.functional_area || "",
        "GW Level": gw?.level || "",
        "GW Transaction Type": gw?.transaction_type || "",
        "GW State": gw?.state || "",
      };
    });

  // ─── Sheet 3: Defects ──────────────────────────────────────────────────────
  const defectRows: SheetRowDefect[] = allDefects.map((d) => ({
    "Defect ID": d.id,
    "Title": d.title,
    "Severity": d.severity.toUpperCase(),
    "Status": d.status,
    "User Story": d.userStoryId || "",
    "Acceptance Criteria": d.acceptanceCriteria || "",
    "Test Case": d.testCaseId || "",
    "Pipeline Run": d.runId,
    "Timestamp": d.timestamp,
  }));

  // ─── Sheet 4: Summary ──────────────────────────────────────────────────────
  const totalAcs = data.nodes.filter((n) => n.type === "acceptance_criteria").length;
  const totalTcs = allTcs.length;
  const totalScripts = data.nodes.filter((n) => n.type === "test_script").length;
  const includedTcs = selectedTcIds && selectedTcIds.length > 0 ? selectedTcIds.length : totalTcs;
  const automatedTcs = allTcs.filter((tc) => (scriptsByTc[tc.id] || []).length > 0).length;
  const uncoveredAcs = data.nodes.filter((n) => n.type === "acceptance_criteria" && (tcsByAc[n.id] || []).length === 0).length;
  const openDefects = allDefects.filter((d) => d.status === "open").length;

  const summaryRows: SheetRowSummary[] = [
    { Metric: "Project", Value: projectName },
    { Metric: "Pack name", Value: packName || "(full project)" },
    { Metric: "Generated at", Value: new Date().toISOString() },
    { Metric: "—", Value: "" },
    { Metric: "User Stories", Value: allStories.length },
    { Metric: "Acceptance Criteria", Value: totalAcs },
    { Metric: "  · Uncovered ACs", Value: uncoveredAcs },
    { Metric: "Test Cases (total)", Value: totalTcs },
    { Metric: "Test Cases (in pack)", Value: includedTcs },
    { Metric: "Test Scripts", Value: totalScripts },
    { Metric: "Automation %", Value: totalTcs ? `${Math.round((automatedTcs / totalTcs) * 100)}%` : "0%" },
    { Metric: "—", Value: "" },
    { Metric: "Defects (total)", Value: allDefects.length },
    { Metric: "  · Open", Value: openDefects },
    { Metric: "  · P1", Value: allDefects.filter((d) => d.severity === "p1").length },
    { Metric: "  · P2", Value: allDefects.filter((d) => d.severity === "p2").length },
    { Metric: "  · Flaky", Value: allDefects.filter((d) => d.status === "flaky").length },
    { Metric: "—", Value: "" },
    { Metric: "Pipeline Runs", Value: data.pipelineRuns.length },
  ];

  // ─── Build workbook ────────────────────────────────────────────────────────
  const wb = new ExcelJS.Workbook();

  const sumSheet = wb.addWorksheet("Summary");
  sumSheet.columns = [
    { header: "Metric", key: "Metric", width: 28 },
    { header: "Value", key: "Value", width: 50 },
  ];
  sumSheet.addRows(summaryRows);

  const rtmSheet = wb.addWorksheet("Coverage Matrix");
  const rtmWidths = [12, 40, 16, 14, 50, 12, 45, 10, 12, 10, 30, 12, 20, 10];
  rtmSheet.columns = [
    { header: "Story ID", key: "Story ID" },
    { header: "Story Title", key: "Story Title" },
    { header: "Module", key: "Module" },
    { header: "AC ID", key: "AC ID" },
    { header: "Acceptance Criteria", key: "Acceptance Criteria" },
    { header: "TC ID", key: "TC ID" },
    { header: "Test Case Title", key: "Test Case Title" },
    { header: "Priority", key: "Priority" },
    { header: "Layer", key: "Layer" },
    { header: "Automated", key: "Automated" },
    { header: "Script(s)", key: "Script(s)" },
    { header: "Open Defects", key: "Open Defects" },
    { header: "Defect IDs", key: "Defect IDs" },
    { header: "Approval", key: "Approval" },
  ].map((c, i) => ({ ...c, width: rtmWidths[i] }));
  rtmSheet.addRows(rtmRows);

  const tcSheet = wb.addWorksheet("Test Cases");
  const tcWidths = [12, 50, 12, 14, 18, 10, 28, 40, 60, 40, 12];
  tcSheet.columns = [
    { header: "TC ID", key: "TC ID" },
    { header: "Title", key: "Title" },
    { header: "Story ID", key: "Story ID" },
    { header: "AC ID", key: "AC ID" },
    { header: "Module", key: "Module" },
    { header: "Priority", key: "Priority" },
    { header: "Tags", key: "Tags" },
    { header: "Preconditions", key: "Preconditions" },
    { header: "Steps", key: "Steps" },
    { header: "Expected Result", key: "Expected Result" },
    { header: "Approval", key: "Approval" },
    { header: "GW Product", key: "GW Product" },
    { header: "GW Functional Area", key: "GW Functional Area" },
    { header: "GW Level", key: "GW Level" },
    { header: "GW Transaction Type", key: "GW Transaction Type" },
    { header: "GW State", key: "GW State" },
  ].map((c, i) => ({ ...c, width: tcWidths[i] }));
  tcSheet.addRows(tcRows);

  if (defectRows.length > 0) {
    const defSheet = wb.addWorksheet("Defects");
    const defWidths = [12, 50, 10, 10, 14, 30, 14, 16, 22];
    defSheet.columns = [
      { header: "Defect ID", key: "Defect ID" },
      { header: "Title", key: "Title" },
      { header: "Severity", key: "Severity" },
      { header: "Status", key: "Status" },
      { header: "User Story", key: "User Story" },
      { header: "Acceptance Criteria", key: "Acceptance Criteria" },
      { header: "Test Case", key: "Test Case" },
      { header: "Pipeline Run", key: "Pipeline Run" },
      { header: "Timestamp", key: "Timestamp" },
    ].map((c, i) => ({ ...c, width: defWidths[i] }));
    defSheet.addRows(defectRows);
  }

  return wb;
}

/**
 * Trigger a browser download of the RTM workbook as .xlsx.
 */
export async function downloadRtmWorkbook(data: ProjectTraceability, options: RtmExportOptions): Promise<void> {
  const wb = generateRtmWorkbook(data, options);
  const fileBase = (options.packName || options.projectName || "rtm")
    .replace(/[^a-zA-Z0-9_-]+/g, "_")
    .toLowerCase();
  const filename = `${fileBase}_rtm_${new Date().toISOString().slice(0, 10)}.xlsx`;
  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function buildTcRow(
  story: TraceabilityNode | undefined,
  ac: TraceabilityNode | undefined,
  tc: TraceabilityNode,
  scriptsByTc: Record<string, string[]>,
  nodeById: Map<string, TraceabilityNode>,
): SheetRowRtm {
  const scriptIds = scriptsByTc[tc.id] || [];
  const scriptLabels = scriptIds.map((id) => nodeById.get(id)?.label ?? id).join("; ");
  const defects = tc.metadata.overlays?.defects;
  return {
    "Story ID": story?.metadata.storyId || tc.metadata.storyId || "",
    "Story Title": story?.label || "",
    "Module": (story?.metadata.module ?? tc.metadata.module) || "",
    "AC ID": ac?.metadata.acId || tc.metadata.acId || "",
    "Acceptance Criteria": ac?.description || ac?.label || "",
    "TC ID": tc.metadata.testCaseId || tc.id,
    "Test Case Title": tc.label,
    "Priority": tc.metadata.priority || "",
    "Layer": tc.metadata.layer || "",
    "Automated": scriptIds.length > 0 ? "Yes" : "No",
    "Script(s)": scriptLabels,
    "Open Defects": defects?.open || 0,
    "Defect IDs": defects?.items.map((d) => d.id).join(", ") || "",
    "Approval": tc.metadata.approvalState || "",
  };
}

