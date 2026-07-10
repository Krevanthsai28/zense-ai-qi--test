"use client";

import { Fragment, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronRight, FileSearch, FileText, Upload, X } from "lucide-react";
import { cn } from "@/lib/utils";
import type { TestCase } from "@/modules/agent/casegeni/types";
import type { DataGeniSourceMode } from "../types";

interface InputPanelProps {
  sourceMode: DataGeniSourceMode;
  onSourceModeChange: (m: DataGeniSourceMode) => void;
  testCases: TestCase[];
  onTestCasesChange: (tcs: TestCase[]) => void;
  /** IDs of test cases the user wants DataGeni to read. null = all loaded. */
  selectedTestCaseIds: string[] | null;
  onSelectedTestCaseIdsChange: (ids: string[] | null) => void;
  proseInput: string;
  onProseInputChange: (s: string) => void;
  inPipeline: boolean;
  /** Active sector — when set, prose sample buttons are filtered to that sector only. */
  sector?: string | null;
}

export function InputPanel({
  sourceMode,
  onSourceModeChange,
  testCases,
  onTestCasesChange,
  selectedTestCaseIds,
  onSelectedTestCaseIdsChange,
  proseInput,
  onProseInputChange,
  inPipeline,
  sector,
}: InputPanelProps) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);

  const handleUpload = async (file: File) => {
    setParseError(null);
    try {
      const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
      let tcs: TestCase[];
      if (ext === "csv" || ext === "xlsx" || ext === "xls") {
        tcs = await parseSpreadsheetTestCases(file);
      } else {
        const parsed = JSON.parse(await file.text());
        // Accept either a CaseGeni-style envelope { test_cases: [...] } or a plain array
        tcs = Array.isArray(parsed)
          ? parsed
          : Array.isArray(parsed?.test_cases)
            ? parsed.test_cases
            : [];
      }
      if (tcs.length === 0) {
        setParseError("No test cases found in the uploaded file.");
        return;
      }
      onTestCasesChange(tcs);
    } catch (e) {
      setParseError(`Couldn't parse file: ${(e as Error).message}`);
    }
  };

  return (
    <div className="space-y-3">
      <div>
        <h3 className="text-sm font-semibold text-foreground">Data source</h3>
        <p className="text-xs text-muted-foreground">
          {inPipeline
            ? "CaseGeni test cases auto-loaded from the pipeline. Switch source if you want to override."
            : "Pick how DataGeni should infer the schema."}
        </p>
      </div>

      <div className="grid gap-2 md:grid-cols-2">
        <SourceCard
          active={sourceMode === "test_cases"}
          icon={<FileSearch className="w-4 h-4" />}
          label="Test cases"
          description="Use CaseGeni test cases (JSON, CSV, or Excel export). LLM infers entities + fields."
          onClick={() => onSourceModeChange("test_cases")}
        />
        <SourceCard
          active={sourceMode === "prose"}
          icon={<FileText className="w-4 h-4" />}
          label="Prose description"
          description="Describe the data you need in plain English. LLM derives schema."
          onClick={() => onSourceModeChange("prose")}
        />
      </div>

      {sourceMode === "test_cases" && (
        <div className="space-y-2">
          {testCases.length > 0 ? (
            <>
              <div className="flex items-center justify-between p-3 rounded-lg bg-muted/40 border border-border">
                <div className="text-sm flex items-center gap-2">
                  <FileSearch className="w-4 h-4 text-muted-foreground" />
                  <span className="font-medium text-foreground">{testCases.length}</span>
                  <span className="text-muted-foreground">test cases loaded</span>
                  {inPipeline && (
                    <span className="ml-2 text-[10px] uppercase tracking-wide px-1.5 py-0.5 rounded-full bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 border border-cyan-500/30">
                      from pipeline
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => onTestCasesChange([])}
                  className="text-xs text-muted-foreground hover:text-foreground inline-flex items-center gap-1"
                >
                  <X className="w-3.5 h-3.5" />
                  Clear
                </button>
              </div>
              <LoadedTestCasesPreview
                testCases={testCases}
                selectedIds={selectedTestCaseIds}
                onSelectedIdsChange={onSelectedTestCaseIdsChange}
              />
            </>
          ) : (
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="w-full p-4 rounded-lg border-2 border-dashed border-border bg-muted/20 text-sm text-muted-foreground hover:border-cyan-500/50 hover:bg-cyan-500/5 transition-colors flex flex-col items-center gap-2"
            >
              <Upload className="w-5 h-5" />
              <span>
                Upload test cases (JSON · CSV · Excel)
                {inPipeline && (
                  <span className="block text-xs text-muted-foreground/70 mt-0.5">
                    (overrides the pipeline-provided suite)
                  </span>
                )}
              </span>
            </button>
          )}
          <input
            ref={fileRef}
            type="file"
            accept=".json,.csv,.xlsx,.xls,application/json,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleUpload(f);
            }}
          />
          {parseError && (
            <p className="text-xs text-red-600 dark:text-red-400">{parseError}</p>
          )}
        </div>
      )}

      {sourceMode === "prose" && (
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <p className="text-xs text-muted-foreground">
              Describe the dataset in plain English — entities, fields, volume, domain.
            </p>
            <div className="flex items-center gap-1">
              {PROSE_SAMPLES.filter(
                (s) => !sector || s.sector === sector,
              ).map((s) => (
                <button
                  key={s.label}
                  type="button"
                  onClick={() => onProseInputChange(s.text)}
                  className="rounded-md border border-border bg-background px-2 py-1 text-[11px] font-medium text-foreground hover:border-cyan-500/40 hover:bg-cyan-500/5 transition-colors"
                  title={`Load ${s.label} sample`}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>
          <textarea
            value={proseInput}
            onChange={(e) => onProseInputChange(e.target.value)}
            placeholder="e.g. I need 500 BFSI customer records with KYC fields (first/last name, DOB, SSN, address, account number, balance)…"
            rows={6}
            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm font-mono"
          />
        </div>
      )}
    </div>
  );
}

/**
 * Parse a CaseGeni CSV/Excel export back into test cases. List columns
 * (preconditions, test_data, steps) are " | "-joined in those exports.
 */
async function parseSpreadsheetTestCases(file: File): Promise<TestCase[]> {
  const XLSX = await import("xlsx");
  const wb = XLSX.read(await file.arrayBuffer()); // auto-detects csv vs xlsx
  const sheet = wb.Sheets[wb.SheetNames[0]];
  if (!sheet) return [];

  const splitList = (v: unknown): string[] => {
    const s = String(v ?? "").trim();
    return s ? s.split(/\s*\|\s*/).filter(Boolean) : [];
  };

  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: "" });
  const parsed: TestCase[] = [];
  for (const [i, row] of rows.entries()) {
    // Normalize header casing/spacing so hand-edited files still map
    const r: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(row)) r[k.trim().toLowerCase().replace(/\s+/g, "_")] = v;

    const id = String(r.test_case_id ?? r.id ?? "").trim();
    const title = String(r.title ?? r.name ?? "").trim();
    if (!id && !title) continue;

    parsed.push({
      test_case_id: id || `TC-${i + 1}`,
      title,
      test_case_layer: String(r.layer ?? r.test_case_layer ?? "").trim() || undefined,
      preconditions: splitList(r.preconditions),
      test_data: splitList(r.test_data),
      steps: splitList(r.steps),
      expected_result: String(r.expected_result ?? "").trim() || undefined,
    } as unknown as TestCase);
  }
  return parsed;
}

const PROSE_SAMPLES: { label: string; sector: string; text: string }[] = [
  {
    label: "BFSI",
    sector: "bfsi",
    text: "Generate 200 retail banking customer records for a loan origination test. Each customer needs: customer_id, first_name, last_name, date_of_birth (adults only), email, mobile (E.164 India), pan (Luhn-valid), aadhaar (masked), address (line1, city, state, pincode), kyc_status (enum: pending, verified, rejected), annual_income (₹2L–₹50L), credit_score (300–900), and account_opened_at (ISO datetime within last 5 years). Also create a related loan_application entity with application_id, customer_id (FK), product (enum: personal, home, auto, education), requested_amount, tenure_months, interest_rate, status (enum: submitted, under_review, approved, rejected, disbursed), and submitted_at.",
  },
  {
    label: "HLS",
    sector: "hls",
    text: "Generate 150 patient records for a healthcare EHR test. Fields: patient_id, mrn, first_name, last_name, dob, gender (enum: M, F, Other), blood_group (enum: A+, A-, B+, B-, O+, O-, AB+, AB-), email, phone, address, primary_diagnosis_icd10, allergies (string list), insurance_provider, insurance_policy_no, last_visit_at. Treat all PII as HIPAA-protected. Also create an encounters entity with encounter_id, patient_id (FK), visit_type (enum: outpatient, inpatient, emergency, telehealth), provider_name, chief_complaint, vitals_bp, vitals_hr, vitals_temp_f, encounter_at.",
  },
  {
    label: "Retail",
    sector: "mcs",
    text: "Generate 300 e-commerce orders for a checkout regression. Entities: customer (customer_id, name, email, phone, country, signup_at), product (sku, name, category, price_usd, stock_qty, currency=USD), order (order_id, customer_id FK, order_at, status enum: pending, paid, shipped, delivered, cancelled, refunded, total_usd, payment_method enum: card, paypal, apple_pay, upi, cod), and order_item (order_id FK, sku FK, qty 1–5, unit_price_usd, line_total_usd). Mix of US/UK/IN customers, realistic prices $5–$500.",
  },
  {
    label: "Telecom",
    sector: "tmt",
    text: "Generate 250 mobile subscriber records for a billing system test. Fields: subscriber_id, msisdn (E.164), name, plan (enum: prepaid_basic, prepaid_pro, postpaid_lite, postpaid_unlimited, family_share), activation_date, monthly_arpu_usd (5–80), data_used_gb (0–500), voice_minutes (0–5000), sms_count (0–2000), roaming_enabled (bool), billing_cycle_day (1–28), kyc_doc_type (enum: passport, drivers_license, national_id), kyc_doc_no (masked), region (enum: north, south, east, west). Also create cdr entity with cdr_id, subscriber_id FK, call_type (enum: voice, sms, data), duration_seconds, data_volume_mb, called_number, started_at.",
  },
];

function SourceCard({
  active,
  icon,
  label,
  description,
  onClick,
}: {
  active: boolean;
  icon: React.ReactNode;
  label: string;
  description: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex items-start gap-3 p-3 rounded-lg border-2 text-left transition-all",
        active
          ? "border-cyan-500/60 bg-cyan-500/5"
          : "border-border bg-card hover:border-border/80",
      )}
    >
      <div className="mt-0.5 text-cyan-500">{icon}</div>
      <div>
        <p className="text-sm font-medium text-foreground">{label}</p>
        <p className="text-xs text-muted-foreground mt-0.5">{description}</p>
      </div>
    </button>
  );
}

/**
 * LoadedTestCasesPreview — collapsible table that shows which test cases
 * DataGeni will read and what data each one needs. Surfaces the upstream
 * CaseGeni `test_data` hints alongside title + layer so the user can verify
 * the input before running, and lets the user scope generation to a subset
 * via per-row checkboxes.
 */
function LoadedTestCasesPreview({
  testCases,
  selectedIds,
  onSelectedIdsChange,
}: {
  testCases: TestCase[];
  selectedIds: string[] | null;
  onSelectedIdsChange: (ids: string[] | null) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [expandedRowId, setExpandedRowId] = useState<string | null>(null);

  const allIds = useMemo(() => testCases.map((tc) => tc.test_case_id), [testCases]);
  const selectedSet = useMemo(
    () => new Set(selectedIds ?? allIds),
    [selectedIds, allIds],
  );
  const selectedCount = selectedSet.size;
  const allSelected = selectedIds === null || selectedCount === allIds.length;
  const noneSelected = selectedCount === 0;

  const toggleOne = (id: string) => {
    const next = new Set(selectedSet);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    // Collapse to null sentinel ("all") when fully selected so the user can
    // still see "N test cases will be used" without manual array tracking.
    if (next.size === allIds.length) onSelectedIdsChange(null);
    else onSelectedIdsChange(Array.from(next));
  };

  const toggleAll = () => {
    if (allSelected) onSelectedIdsChange([]);
    else onSelectedIdsChange(null);
  };

  const dataPointCount = useMemo(
    () =>
      testCases.reduce((acc, tc) => {
        if (!selectedSet.has(tc.test_case_id)) return acc;
        return acc + (tc.test_data?.length ?? 0);
      }, 0),
    [testCases, selectedSet],
  );

  const layerCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const tc of testCases) {
      if (!selectedSet.has(tc.test_case_id)) continue;
      const k = tc.test_case_layer ?? "Unknown";
      m.set(k, (m.get(k) ?? 0) + 1);
    }
    return Array.from(m.entries()).sort((a, b) => b[1] - a[1]);
  }, [testCases, selectedSet]);

  const visible = showAll ? testCases : testCases.slice(0, 10);

  return (
    <div className="rounded-lg border border-border bg-card">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="w-full flex items-center justify-between gap-3 px-3 py-2 text-left hover:bg-muted/30 transition-colors rounded-t-lg"
      >
        <div className="flex items-center gap-2">
          {expanded ? (
            <ChevronDown className="w-4 h-4 text-muted-foreground" />
          ) : (
            <ChevronRight className="w-4 h-4 text-muted-foreground" />
          )}
          <span className="text-sm font-medium text-foreground">
            Choose test cases & preview data requirements
          </span>
          <span
            className={cn(
              "text-[11px] px-2 py-0.5 rounded-full border",
              noneSelected
                ? "bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30"
                : "bg-cyan-500/10 text-cyan-700 dark:text-cyan-300 border-cyan-500/30",
            )}
          >
            {selectedCount} of {testCases.length} selected
          </span>
        </div>
        <div className="flex items-center gap-1.5 text-[11px]">
          {layerCounts.slice(0, 4).map(([layer, n]) => (
            <span
              key={layer}
              className="px-1.5 py-0.5 rounded-full bg-muted text-muted-foreground border border-border"
            >
              {layer}: {n}
            </span>
          ))}
          <span className="px-1.5 py-0.5 rounded-full bg-muted text-muted-foreground border border-border">
            {dataPointCount} data hints
          </span>
        </div>
      </button>

      {expanded && (
        <>
          <div className="flex items-center justify-between gap-3 px-3 py-2 border-t border-border bg-muted/20">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={allSelected}
                ref={(el) => {
                  if (el) el.indeterminate = !allSelected && !noneSelected;
                }}
                onChange={toggleAll}
                className="h-3.5 w-3.5 accent-cyan-500"
              />
              <span className="text-xs text-muted-foreground">
                {allSelected
                  ? "All test cases selected"
                  : noneSelected
                    ? "No test cases selected — pick at least one"
                    : `${selectedCount} test cases selected`}
              </span>
            </label>
            {!allSelected && (
              <button
                type="button"
                onClick={() => onSelectedIdsChange(null)}
                className="text-[11px] text-cyan-600 dark:text-cyan-400 hover:underline"
              >
                Reset to all
              </button>
            )}
          </div>
          <div className="border-t border-border max-h-[420px] overflow-auto">
            <table className="w-full text-xs">
              <thead className="sticky top-0 bg-muted/60 backdrop-blur border-b border-border">
                <tr className="text-left text-muted-foreground">
                  <th className="px-3 py-2 font-medium w-[36px]"></th>
                  <th className="px-3 py-2 font-medium w-[28px]"></th>
                  <th className="px-3 py-2 font-medium w-[110px]">Test Case</th>
                  <th className="px-3 py-2 font-medium">Title</th>
                  <th className="px-3 py-2 font-medium w-[90px]">Layer</th>
                  <th className="px-3 py-2 font-medium">Data needed</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((tc) => {
                  const checked = selectedSet.has(tc.test_case_id);
                  const isOpen = expandedRowId === tc.test_case_id;
                  const hasDetail =
                    (tc.steps?.length ?? 0) > 0 ||
                    (tc.preconditions?.length ?? 0) > 0 ||
                    !!tc.expected_result;
                  return (
                    <Fragment key={tc.test_case_id}>
                      <tr
                        className={cn(
                          "border-b border-border/50 align-top transition-colors",
                          !checked && "opacity-60 bg-muted/10",
                          !isOpen && "last:border-0",
                        )}
                      >
                        <td className="px-3 py-2">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleOne(tc.test_case_id)}
                            className="h-3.5 w-3.5 accent-cyan-500"
                            aria-label={`Include ${tc.test_case_id}`}
                          />
                        </td>
                        <td className="px-1 py-2">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedRowId(isOpen ? null : tc.test_case_id)
                            }
                            disabled={!hasDetail}
                            className={cn(
                              "p-0.5 rounded transition-colors",
                              hasDetail
                                ? "text-muted-foreground hover:text-foreground hover:bg-muted"
                                : "text-muted-foreground/30 cursor-not-allowed",
                            )}
                            aria-label={isOpen ? "Hide steps" : "Show steps"}
                          >
                            {isOpen ? (
                              <ChevronDown className="w-3.5 h-3.5" />
                            ) : (
                              <ChevronRight className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </td>
                        <td className="px-3 py-2 font-mono text-[10px] text-muted-foreground whitespace-nowrap">
                          {tc.test_case_id}
                        </td>
                        <td className="px-3 py-2 text-foreground">{tc.title}</td>
                        <td className="px-3 py-2">
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] bg-muted text-muted-foreground border border-border">
                            {tc.test_case_layer ?? "—"}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-muted-foreground">
                          {tc.test_data && tc.test_data.length > 0 ? (
                            <ul className="space-y-0.5 list-disc list-inside marker:text-cyan-500">
                              {tc.test_data.map((d, i) => (
                                <li key={i} className="text-foreground/90 break-words">
                                  {d}
                                </li>
                              ))}
                            </ul>
                          ) : (
                            <span className="italic text-muted-foreground/70">
                              No explicit data hints — schema will be inferred from steps & AC.
                            </span>
                          )}
                        </td>
                      </tr>
                      {isOpen && (
                        <tr className="border-b border-border/50 last:border-0 bg-muted/20">
                          <td colSpan={6} className="px-3 py-3">
                            <div className="grid gap-3 md:grid-cols-2 text-[11px]">
                              {tc.preconditions && tc.preconditions.length > 0 && (
                                <div>
                                  <p className="font-semibold text-foreground mb-1 uppercase tracking-wide text-[10px]">
                                    Preconditions
                                  </p>
                                  <ul className="space-y-0.5 list-disc list-inside marker:text-cyan-500 text-muted-foreground">
                                    {tc.preconditions.map((p, i) => (
                                      <li key={i} className="text-foreground/85 break-words">
                                        {p}
                                      </li>
                                    ))}
                                  </ul>
                                </div>
                              )}
                              {tc.expected_result && (
                                <div>
                                  <p className="font-semibold text-foreground mb-1 uppercase tracking-wide text-[10px]">
                                    Expected result
                                  </p>
                                  <p className="text-foreground/85 break-words">
                                    {tc.expected_result}
                                  </p>
                                </div>
                              )}
                              {tc.steps && tc.steps.length > 0 && (
                                <div className="md:col-span-2">
                                  <p className="font-semibold text-foreground mb-1 uppercase tracking-wide text-[10px]">
                                    Steps
                                  </p>
                                  <ol className="space-y-0.5 list-decimal list-inside marker:text-cyan-500 text-muted-foreground">
                                    {tc.steps.map((s, i) => (
                                      <li key={i} className="text-foreground/85 break-words">
                                        {s}
                                      </li>
                                    ))}
                                  </ol>
                                </div>
                              )}
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
            {testCases.length > 10 && (
              <div className="px-3 py-2 text-center border-t border-border bg-muted/30">
                <button
                  type="button"
                  onClick={() => setShowAll((v) => !v)}
                  className="text-xs text-cyan-600 dark:text-cyan-400 hover:underline"
                >
                  {showAll
                    ? "Show first 10"
                    : `Show all ${testCases.length} test cases`}
                </button>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
