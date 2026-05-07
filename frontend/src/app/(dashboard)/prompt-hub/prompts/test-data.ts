import { Prompt } from "./types";

export const TEST_DATA_PROMPTS: Prompt[] = [
  {
    id: "td-synthetic-data",
    title: "Synthetic Test Data Generator",
    description: "Generate realistic synthetic test data for a specific domain while maintaining referential integrity.",
    category: "test-data",
    tags: ["test-data", "synthetic", "domain-specific"],
    difficulty: "beginner",
    variables: [
      { key: "DOMAIN", label: "Domain", type: "select", options: ["Banking Transactions", "Patient Records (Healthcare)", "E-Commerce Orders", "Insurance Claims", "HR/Payroll", "Telecom Billing"], default: "Banking Transactions" },
      { key: "RECORD_COUNT", label: "Number of Records", type: "select", options: ["10", "25", "50", "100"], default: "25" },
      { key: "FORMAT", label: "Output Format", type: "select", options: ["JSON", "CSV", "SQL INSERT statements", "XML"], default: "JSON" },
    ],
    template: `Generate {{RECORD_COUNT}} realistic synthetic test data records for {{DOMAIN}} in {{FORMAT}} format.

Requirements:
- Data must be realistic but not contain any real PII
- Maintain referential integrity between related fields
- Include edge cases (boundary values, nulls where allowed, special characters)
- Cover positive and negative test scenarios
- Add data for:
  - Happy path (70% of records)
  - Edge cases (20% of records)
  - Invalid/error cases (10% of records)

For each record, annotate which test scenario it covers (as a comment or metadata field).

Also provide a DATA DICTIONARY explaining each field, its type, constraints, and valid ranges.`,
  },
];
