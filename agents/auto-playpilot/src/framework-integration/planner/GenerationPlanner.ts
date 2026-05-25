import * as path from 'path';
import { LLMClient, similarTestPrompt, methodReusePrompt } from '../llm';
import {
  AutoPlaypilotInput,
  FrameworkProfile,
  GenerationPlan,
  PlanItem,
  TestCase,
  TestDataSet,
} from '../types';

/**
 * Compares incoming CaseGeni/DataGeni payload against the existing framework
 * inventory and produces a step-by-step generation plan.
 *
 * Verdicts: SKIP (already exists) / UPDATE (exists, needs change) /
 *           CREATE (new) / APPEND (existing data file, new entries).
 *
 * Hybrid: uses fast heuristics by default; if an LLMClient is provided,
 * borderline cases are escalated to the LLM for semantic comparison.
 */
export class GenerationPlanner {
  constructor(
    private readonly profile: FrameworkProfile,
    private readonly llm: LLMClient | null = null,
  ) {}

  async plan(input: AutoPlaypilotInput): Promise<GenerationPlan> {
    const items: PlanItem[] = [];

    // Group test cases by feature so we can emit spec/page/data per feature.
    const byFeature = new Map<string, TestCase[]>();
    for (const tc of input.testCases) {
      if (!byFeature.has(tc.feature)) byFeature.set(tc.feature, []);
      byFeature.get(tc.feature)!.push(tc);
    }

    for (const [feature, cases] of byFeature.entries()) {
      items.push(...(await this.planSpec(feature, cases)));
      items.push(...(await this.planPage(feature, cases)));
      items.push(...this.planData(feature, cases, input));
    }

    // Fixture registration item (one for the whole batch if any new pages)
    const newPages = items.filter((i) => i.kind === 'page' && i.verdict === 'CREATE');
    if (newPages.length && this.profile.inventory.fixtures[0]) {
      items.push({
        kind: 'fixture',
        verdict: 'UPDATE',
        targetPath: this.profile.inventory.fixtures[0].filePath,
        reason: `Register ${newPages.length} new page object(s) as fixtures`,
        addMethods: newPages.map((p) =>
          path.basename(p.targetPath).replace(/\.page\.(ts|js)$/, 'Page'),
        ),
      });
    }

    return {
      items,
      summary: this.summarize(items),
    };
  }

  // ── Spec planning ────────────────────────────────────────────────────────

  private async planSpec(feature: string, cases: TestCase[]): Promise<PlanItem[]> {
    const existingSpec = this.profile.inventory.specs.find(
      (s) => s.feature === feature,
    );
    const newCases: TestCase[] = [];
    const skipped: string[] = [];

    for (const tc of cases) {
      const dup = await this.findSimilarTest(tc);
      if (dup) skipped.push(`${tc.id} ≈ "${dup.testName}" in ${dup.filePath}`);
      else newCases.push(tc);
    }

    const items: PlanItem[] = [];
    if (skipped.length) {
      items.push({
        kind: 'spec',
        verdict: 'SKIP',
        targetPath: existingSpec?.filePath || `(${feature})`,
        reason: `Existing tests already cover: ${skipped.join('; ')}`,
        testCaseIds: skipped,
      });
    }
    if (newCases.length) {
      if (existingSpec) {
        items.push({
          kind: 'spec',
          verdict: 'UPDATE',
          targetPath: existingSpec.filePath,
          reason: `Append ${newCases.length} new test(s) to existing spec`,
          testCaseIds: newCases.map((t) => t.id),
          testCases: newCases,
        });
      } else {
        const testsDir = this.profile.structure.tests || 'tests';
        items.push({
          kind: 'spec',
          verdict: 'CREATE',
          targetPath: path.join(testsDir, feature, `${feature}.spec.ts`),
          reason: `No existing spec for feature "${feature}"`,
          testCaseIds: newCases.map((t) => t.id),
          testCases: newCases,
        });
      }
    }
    return items;
  }

  private async findSimilarTest(
    tc: TestCase,
  ): Promise<{ testName: string; filePath: string } | undefined> {
    // Fast pass: token-overlap heuristic
    const candidates: { id: string; title: string; filePath: string }[] = [];
    for (const spec of this.profile.inventory.specs) {
      if (spec.feature !== tc.feature) continue;
      for (const name of spec.testNames) {
        const score = this.similarity(name, tc.title);
        if (score >= 0.85) return { testName: name, filePath: spec.filePath };
        if (score >= 0.4)
          candidates.push({ id: name, title: name, filePath: spec.filePath });
      }
    }

    // Escalate borderline cases (0.4–0.85) to the LLM if available
    if (!this.llm || !candidates.length) return undefined;
    try {
      const result = await this.llm.completeJson<{
        duplicate: boolean;
        matchedTestTitle: string | null;
        matchedFilePath: string | null;
        confidence: number;
      }>(similarTestPrompt(tc, candidates));
      if (result.duplicate && result.confidence >= 0.75 && result.matchedTestTitle) {
        return {
          testName: result.matchedTestTitle,
          filePath: result.matchedFilePath || candidates[0].filePath,
        };
      }
    } catch (err) {
      console.warn(
        `[planner] LLM similarity check failed, using heuristic: ${(err as Error).message}`,
      );
    }
    return undefined;
  }

  /** Jaccard similarity on lowercased token sets — cheap & dependency-free. */
  private similarity(a: string, b: string): number {
    const tok = (s: string) =>
      new Set(s.toLowerCase().match(/[a-z0-9]+/g) || []);
    const A = tok(a);
    const B = tok(b);
    if (!A.size || !B.size) return 0;
    let inter = 0;
    for (const t of A) if (B.has(t)) inter++;
    return inter / (A.size + B.size - inter);
  }

  // ── Page-object planning ─────────────────────────────────────────────────

  private async planPage(feature: string, cases: TestCase[]): Promise<PlanItem[]> {
    const existing = this.profile.inventory.pages.find((p) => p.feature === feature);
    const neededMethods = await this.deriveMethodsFromSteps(
      cases,
      existing?.methods || [],
    );

    const items: PlanItem[] = [];
    if (existing) {
      const missing = neededMethods.filter((m) => !existing.methods.includes(m));
      if (missing.length) {
        items.push({
          kind: 'page',
          verdict: 'UPDATE',
          targetPath: existing.filePath,
          reason: `Add ${missing.length} missing method(s)`,
          addMethods: missing,
          testCases: cases,
        });
      } else {
        items.push({
          kind: 'page',
          verdict: 'SKIP',
          targetPath: existing.filePath,
          reason: 'Existing page object already covers all required methods',
        });
      }
    } else {
      const pagesDir = this.profile.structure.pages || 'src/pages';
      items.push({
        kind: 'page',
        verdict: 'CREATE',
        targetPath: path.join(pagesDir, `${feature}.page.ts`),
        reason: `No existing page object for "${feature}"`,
        addMethods: neededMethods,
        testCases: cases,
      });
    }
    return items;
  }

  /**
   * Derive page-object method names from test steps. When an LLM client is
   * provided and the page object already has methods, ask the LLM whether an
   * existing method already implements the step (semantic reuse).
   */
  private async deriveMethodsFromSteps(
    cases: TestCase[],
    existingMethods: string[],
  ): Promise<string[]> {
    const methods = new Set<string>();
    for (const tc of cases) {
      for (const step of tc.steps) {
        const target = String(step.target || '').trim();
        if (!target) continue;
        const verb =
          step.action === 'fill'
            ? 'fill'
            : step.action === 'click'
              ? 'click'
              : step.action === 'select'
                ? 'select'
                : step.action === 'verify'
                  ? 'verify'
                  : step.action === 'navigate'
                    ? 'goto'
                    : String(step.action);
        const noun = target
          .replace(/[^a-zA-Z0-9 ]/g, '')
          .split(/\s+/)
          .map((w, i) =>
            i === 0 ? w.toLowerCase() : w[0]?.toUpperCase() + w.slice(1),
          )
          .join('');
        if (!noun) continue;
        const candidate = `${verb}${noun[0].toUpperCase()}${noun.slice(1)}`;

        // LLM-assisted reuse check: maybe an existing method already does this
        let reused: string | null = null;
        if (this.llm && existingMethods.length) {
          try {
            const r = await this.llm.completeJson<{
              match: string | null;
              confidence: number;
            }>(methodReusePrompt(`${step.action}: ${target}`, existingMethods));
            if (
              r.match &&
              r.confidence >= 0.75 &&
              existingMethods.includes(r.match)
            ) {
              reused = r.match;
            }
          } catch {
            /* fall back to heuristic */
          }
        }
        if (!reused) methods.add(candidate);
      }
    }
    return Array.from(methods);
  }

  // ── Data-file planning ───────────────────────────────────────────────────

  private planData(
    feature: string,
    cases: TestCase[],
    input: AutoPlaypilotInput,
  ): PlanItem[] {
    const dataSets: TestDataSet[] = [];
    const caseIds: string[] = [];
    for (const tc of cases) {
      const td = input.testData.find((d) => d.testCaseId === tc.id);
      if (td?.dataSets.length) {
        dataSets.push(...td.dataSets);
        caseIds.push(tc.id);
      }
    }
    if (!dataSets.length) return [];

    const existing = this.profile.inventory.dataFiles.find((d) => d.feature === feature);
    if (existing) {
      const fresh = this.dedupe(dataSets, existing.schema);
      if (!fresh.length) {
        return [
          {
            kind: 'data',
            verdict: 'SKIP',
            targetPath: existing.filePath,
            reason: 'All incoming data sets match existing schema/values',
          },
        ];
      }
      return [
        {
          kind: 'data',
          verdict: 'APPEND',
          targetPath: existing.filePath,
          reason: `Append ${fresh.length} new data set(s) to existing data file`,
          appendData: fresh,
          testCaseIds: caseIds,
        },
      ];
    }

    const dataDir = this.profile.structure.testData || 'test-data';
    return [
      {
        kind: 'data',
        verdict: 'CREATE',
        targetPath: path.join(dataDir, `${feature}.data.ts`),
        reason: `No existing data file for "${feature}"`,
        appendData: dataSets,
        testCaseIds: caseIds,
      },
    ];
  }

  /**
   * Dedupe within the incoming batch on exact JSON equality. A full check
   * against existing file contents happens in the generator's APPEND path.
   */
  private dedupe(sets: TestDataSet[], _schema: string[]): TestDataSet[] {
    const seen = new Set<string>();
    const out: TestDataSet[] = [];
    for (const s of sets) {
      const key = JSON.stringify(s);
      if (!seen.has(key)) {
        seen.add(key);
        out.push(s);
      }
    }
    return out;
  }

  // ── Summary ──────────────────────────────────────────────────────────────

  private summarize(items: PlanItem[]) {
    const sum = { create: 0, update: 0, append: 0, skip: 0 };
    for (const i of items) {
      if (i.verdict === 'CREATE') sum.create++;
      else if (i.verdict === 'UPDATE') sum.update++;
      else if (i.verdict === 'APPEND') sum.append++;
      else sum.skip++;
    }
    return sum;
  }
}
