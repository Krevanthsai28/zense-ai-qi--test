import * as fs from 'fs-extra';
import { AutoPlaypilotInput, TestCase, TestDataEntry } from '../types';

/**
 * Parses & validates the structured input that arrives from the upstream
 * pipeline (CaseGeni -> DataGeni -> Auto-Playpilot).
 *
 * Auto-Playpilot never invents test logic — it just translates these into
 * framework-native artifacts.
 */
export class InputIngestor {
  load(inputPath: string): AutoPlaypilotInput {
    const raw = fs.readJsonSync(inputPath);
    return this.validate(raw);
  }

  validate(raw: any): AutoPlaypilotInput {
    if (!raw || typeof raw !== 'object') throw new Error('Input must be a JSON object');
    if (!Array.isArray(raw.testCases)) throw new Error('Input.testCases must be an array');
    if (!Array.isArray(raw.testData)) throw new Error('Input.testData must be an array');
    if (!raw.repository) throw new Error('Input.repository is required');

    const testCases: TestCase[] = raw.testCases.map((tc: any, i: number) => {
      if (!tc.id) throw new Error(`testCases[${i}].id is required`);
      if (!tc.feature) throw new Error(`testCases[${i}].feature is required`);
      if (!Array.isArray(tc.steps) || !tc.steps.length)
        throw new Error(`testCases[${i}].steps must be a non-empty array`);
      return {
        id: String(tc.id),
        feature: String(tc.feature).toLowerCase(),
        title: String(tc.title || tc.id),
        preconditions: tc.preconditions || [],
        steps: tc.steps,
        expectedResult: tc.expectedResult || '',
        tags: tc.tags || [],
        priority: tc.priority || 'medium',
      };
    });

    const testData: TestDataEntry[] = raw.testData.map((td: any, i: number) => {
      if (!td.testCaseId) throw new Error(`testData[${i}].testCaseId is required`);
      if (!Array.isArray(td.dataSets))
        throw new Error(`testData[${i}].dataSets must be an array`);
      return { testCaseId: String(td.testCaseId), dataSets: td.dataSets };
    });

    // Link & flag orphans (warn, don't fail)
    const idSet = new Set(testCases.map((t) => t.id));
    for (const td of testData) {
      if (!idSet.has(td.testCaseId)) {
        console.warn(
          `[ingest] Warning: testData for unknown testCaseId="${td.testCaseId}" — will be ignored`,
        );
      }
    }

    // Validate placeholders → data fields
    for (const tc of testCases) {
      const td = testData.find((d) => d.testCaseId === tc.id);
      if (!td || !td.dataSets.length) continue;
      const required = new Set<string>();
      for (const step of tc.steps) {
        const text = `${step.value || ''} ${step.expected || ''}`;
        for (const m of text.matchAll(/\{\{(\w+)\}\}/g)) required.add(m[1]);
      }
      const provided = new Set(Object.keys(td.dataSets[0] || {}));
      for (const f of required) {
        if (!provided.has(f)) {
          console.warn(
            `[ingest] Warning: testCase ${tc.id} references {{${f}}} but data has no such field`,
          );
        }
      }
    }

    return {
      testCases,
      testData,
      repository: raw.repository,
    };
  }
}
