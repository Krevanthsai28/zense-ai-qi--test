// Shared DataGeni types — mirrors agents/datageni/backend/main.py models.

export type FieldType = "string" | "int" | "decimal" | "bool" | "date" | "datetime" | "uuid";
export type FieldFormat =
  | "email"
  | "phone"
  | "name"
  | "first_name"
  | "last_name"
  | "address"
  | "city"
  | "country"
  | "postcode"
  | "company"
  | "url"
  | "iban"
  | "pan"
  | "card"
  | "cvv"
  | "ssn"
  | "currency"
  | "amount"
  | "free_text"
  | null;

export type Sensitivity = "PII" | "PCI" | "PHI" | null;

export interface FieldSpec {
  name: string;
  type: FieldType;
  format?: FieldFormat;
  pii?: boolean;
  sensitivity?: Sensitivity;
  constraints?: Record<string, unknown>;
  nullable_pct?: number;
  enum?: unknown[] | null;
  description?: string;
}

export interface EntitySpec {
  name: string;
  description?: string;
  fields: FieldSpec[];
}

export interface SchemaSpec {
  entities: EntitySpec[];
  relationships?: { from: string; to: string }[];
}

export interface CompliancePackInfo {
  id: string;
  name: string;
  description: string;
  auto_for_sectors: string[];
}

export interface ComplianceReport {
  packs_applied: string[];
  total_cells_scanned: number;
  leakage_issues: {
    entity: string;
    row: number;
    field: string;
    issue: string;
    pack: string;
  }[];
  fields_masked_sample: { entity: string; field: string; technique: string }[];
  passed: boolean;
}

export interface DataGeniResult {
  schema: SchemaSpec;
  schema_source: "llm" | "deterministic" | "user_override";
  records: Record<string, Record<string, unknown>[]>;
  test_case_to_data_map: Record<string, { entity: string; rowIndex: number }[]>;
  compliance_report: ComplianceReport;
  exports: Record<string, Record<string, string>>;
  stats: {
    total_rows: number;
    entities: number;
    compliance_packs_applied: string[];
    seed: number;
  };
}

export type DataGeniSourceMode = "test_cases" | "prose" | "schema";

export interface DataGeniRunConfig {
  rows_per_entity: number;
  seed?: number;
  output_formats: ("json" | "csv" | "excel")[];
  compliance_packs: string[];
  use_llm: boolean;
}

// ─── SSE Event shapes (matches backend) ──────────────────────────────────────

export type DataGeniSSEEvent =
  | { event: "started"; task_id: string }
  | { event: "progress"; stage: string; percent: number; detail?: string; [k: string]: unknown }
  | { event: "complete"; result: DataGeniResult }
  | { event: "error"; detail: string }
  | { event: "cancelled" };
