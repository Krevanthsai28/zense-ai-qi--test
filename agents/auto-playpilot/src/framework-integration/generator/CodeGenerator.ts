import * as fs from 'fs-extra';
import * as path from 'path';
import { LLMClient, pageObjectPrompt, specPrompt } from '../llm';
import {
  FrameworkProfile,
  GeneratedFile,
  GenerationPlan,
  GenerationResult,
  PlanItem,
  TestCase,
  TestDataSet,
} from '../types';

/**
 * Generates concrete file contents for every CREATE/UPDATE/APPEND plan item.
 * Output is style-matched to the existing FrameworkProfile so the generated
 * code is indistinguishable from hand-written code in the target repo.
 *
 * Hybrid: when an LLMClient is provided, page objects and specs are produced
 * via few-shot prompts using real files from the target repo as references.
 * Falls back to deterministic templates when LLM is disabled or fails.
 */
export class CodeGenerator {
  constructor(
    private readonly profile: FrameworkProfile,
    private readonly repoRoot: string,
    private readonly llm: LLMClient | null = null,
  ) {}

  async generate(plan: GenerationPlan): Promise<GenerationResult> {
    const files: GeneratedFile[] = [];

    for (const item of plan.items) {
      if (item.verdict === 'SKIP') continue;
      switch (item.kind) {
        case 'page':
          files.push(await this.genPage(item));
          break;
        case 'spec':
          files.push(await this.genSpec(item));
          break;
        case 'data':
          files.push(await this.genData(item));
          break;
        case 'fixture':
          files.push(this.genFixtureUpdate(item));
          break;
      }
    }

    return { files };
  }

  // ── Page object ──────────────────────────────────────────────────────────

  private async genPage(item: PlanItem): Promise<GeneratedFile> {
    const feature = path.basename(item.targetPath).replace(/\.page\.(ts|js)$/, '');
    const className = this.pascal(feature) + 'Page';
    const baseClass = this.profile.baseClasses.page || 'BasePage';
    const baseImport = this.resolveImport('pages', 'base.page');

    if (item.verdict === 'UPDATE') {
      // Append new methods to existing class
      const abs = path.join(this.repoRoot, item.targetPath);
      const existing = fs.readFileSync(abs, 'utf-8');
      const methodStubs = (item.addMethods || []).map((m) => this.methodStub(m)).join('\n');
      const updated = existing.replace(/}\s*$/, `\n${methodStubs}\n}\n`);
      return { path: item.targetPath, content: updated, operation: 'update' };
    }

    // CREATE — prefer LLM with few-shot reference
    if (this.llm) {
      try {
        const fewShot = this.loadFewShot('page');
        const content = await this.llm.complete(
          pageObjectPrompt(
            this.profile,
            feature,
            item.addMethods || [],
            item.testCases || [],
            fewShot,
          ),
        );
        return {
          path: item.targetPath,
          content: this.stripCodeFences(content),
          operation: 'create',
        };
      } catch (err) {
        console.warn(`[generator] LLM page-object generation failed, using template: ${(err as Error).message}`);
      }
    }

    const methodStubs = (item.addMethods || []).map((m) => this.methodStub(m)).join('\n');
    const content = `import { Page } from '@playwright/test';
import { ${baseClass} } from '${baseImport}';

export class ${className} extends ${baseClass} {
  constructor(page: Page) {
    super(page);
  }

${methodStubs}
}
`;
    return { path: item.targetPath, content, operation: 'create' };
  }

  private methodStub(name: string): string {
    return `  async ${name}(value?: string): Promise<void> {
    // TODO: implement locator + action for ${name}
    // Locator strategy detected: ${this.profile.locatorStrategy}
  }`;
  }

  // ── Test spec ────────────────────────────────────────────────────────────

  private async genSpec(item: PlanItem): Promise<GeneratedFile> {
    const cases = item.testCases || [];
    const feature = cases[0]?.feature || 'feature';
    const pageClass = this.pascal(feature) + 'Page';
    const pageImport = this.resolveImport('pages', `${feature}.page`);
    const fixtureImport = this.resolveImport('fixtures', 'test.fixture');
    const dataImport = this.resolveImport('data', `${feature}.data`);
    const dataExport = `${feature}Data`;

    if (item.verdict === 'UPDATE') {
      const abs = path.join(this.repoRoot, item.targetPath);
      const existing = fs.readFileSync(abs, 'utf-8');
      const appended = existing + '\n\n' + cases.map((c) => this.testBlock(c, pageClass)).join('\n\n') + '\n';
      return { path: item.targetPath, content: appended, operation: 'update' };
    }

    // CREATE — prefer LLM with few-shot reference
    if (this.llm) {
      try {
        const fewShot = this.loadFewShot('spec');
        const content = await this.llm.complete(
          specPrompt(this.profile, feature, cases, null, pageClass, fewShot),
        );
        return {
          path: item.targetPath,
          content: this.stripCodeFences(content),
          operation: 'create',
        };
      } catch (err) {
        console.warn(`[generator] LLM spec generation failed, using template: ${(err as Error).message}`);
      }
    }

    const useDataImport = cases.length > 0;
    const importBlock = `import { test, expect } from '${fixtureImport}';
import { ${pageClass} } from '${pageImport}';${useDataImport ? `\nimport { ${dataExport} } from '${dataImport}';` : ''}`;

    const body = cases.map((c) => this.testBlock(c, pageClass)).join('\n\n');

    const content = `${importBlock}

test.describe('${this.pascal(feature)} – generated by Auto-Playpilot', () => {
${body}
});
`;
    return { path: item.targetPath, content, operation: 'create' };
  }

  private testBlock(tc: TestCase, pageClass: string): string {
    const tags = (tc.tags || []).map((t) => `@${t}`).join(' ');
    const title = tags ? `${tc.title} ${tags}` : tc.title;
    const lines: string[] = [];
    lines.push(`  test('${this.escape(title)} [${tc.id}]', async ({ page }) => {`);
    lines.push(`    const pageObj = new ${pageClass}(page);`);
    for (const step of tc.steps) {
      lines.push(`    // ${step.action}: ${step.target}${step.value ? ` = ${step.value}` : ''}`);
      lines.push(this.stepLine(step));
    }
    lines.push(`    // Expected: ${this.escape(tc.expectedResult || '')}`);
    lines.push(`  });`);
    return lines.join('\n');
  }

  private stepLine(step: TestCase['steps'][number]): string {
    switch (step.action) {
      case 'navigate':
        return `    await page.goto('${step.target}');`;
      case 'click':
        return `    await page.getByRole('button', { name: '${this.escape(step.target)}' }).click();`;
      case 'fill':
        return `    await page.getByLabel('${this.escape(step.target)}').fill(${JSON.stringify(step.value ?? '')});`;
      case 'select':
        return `    await page.getByLabel('${this.escape(step.target)}').selectOption(${JSON.stringify(step.value ?? '')});`;
      case 'verify':
        return `    await expect(page.getByText('${this.escape(step.expected || step.target)}')).toBeVisible();`;
      case 'upload':
        return `    await page.getByLabel('${this.escape(step.target)}').setInputFiles(${JSON.stringify(step.value ?? '')});`;
      case 'wait':
        return `    await page.waitForTimeout(${Number(step.value) || 1000});`;
      default:
        return `    // TODO: unsupported action "${step.action}" for "${step.target}"`;
    }
  }

  // ── Data files ───────────────────────────────────────────────────────────

  private async genData(item: PlanItem): Promise<GeneratedFile> {
    const feature = path.basename(item.targetPath).replace(/\.data\.(ts|js|json)$/, '');
    const exportName = `${feature}Data`;
    const dataSets = item.appendData || [];

    if (item.verdict === 'APPEND') {
      const abs = path.join(this.repoRoot, item.targetPath);
      const existing = fs.readFileSync(abs, 'utf-8');
      // Insert new entries before the closing `];`
      const additions = dataSets.map((d) => '  ' + JSON.stringify(d) + ',').join('\n');
      const updated = existing.replace(/\]\s*;?\s*$/, `${additions}\n];\n`);
      return { path: item.targetPath, content: updated, operation: 'append' };
    }

    const sample = dataSets[0] || {};
    const typeName = this.pascal(feature) + 'Data';
    const fields = Object.keys(sample)
      .map((k) => `  ${k}: ${this.tsType(sample[k])};`)
      .join('\n');
    const entries = dataSets.map((d) => '  ' + JSON.stringify(d) + ',').join('\n');

    const content = `export interface ${typeName} {
${fields}
}

export const ${exportName}: ${typeName}[] = [
${entries}
];
`;
    return { path: item.targetPath, content, operation: 'create' };
  }

  private tsType(v: unknown): string {
    if (typeof v === 'number') return 'number';
    if (typeof v === 'boolean') return 'boolean';
    if (Array.isArray(v)) return 'unknown[]';
    if (v && typeof v === 'object') return 'Record<string, unknown>';
    return 'string';
  }

  // ── Fixture update ───────────────────────────────────────────────────────

  private genFixtureUpdate(item: PlanItem): GeneratedFile {
    const abs = path.join(this.repoRoot, item.targetPath);
    const existing = fs.existsSync(abs) ? fs.readFileSync(abs, 'utf-8') : '';
    const banner = `\n// Auto-Playpilot: register new page objects below\n// New fixtures: ${(item.addMethods || []).join(', ')}\n`;
    return { path: item.targetPath, content: existing + banner, operation: 'update' };
  }

  // ── helpers ──────────────────────────────────────────────────────────────

  private pascal(s: string): string {
    return s
      .replace(/[-_]+/g, ' ')
      .split(/\s+/)
      .filter(Boolean)
      .map((w) => w[0].toUpperCase() + w.slice(1).toLowerCase())
      .join('');
  }

  private escape(s: string): string {
    return s.replace(/'/g, "\\'");
  }


  /** Load a small reference file from the repo to seed the LLM with style. */
  private loadFewShot(kind: 'page' | 'spec'): { filePath: string; content: string } | null {
    const inv = this.profile.inventory;
    const candidate = kind === 'page' ? inv.pages[0]?.filePath : inv.specs[0]?.filePath;
    if (!candidate) return null;
    try {
      const content = fs.readFileSync(path.join(this.repoRoot, candidate), 'utf-8');
      // Keep prompt size sane — cap to ~120 lines
      const trimmed = content.split('\n').slice(0, 120).join('\n');
      return { filePath: candidate, content: trimmed };
    } catch {
      return null;
    }
  }

  private stripCodeFences(s: string): string {
    return s
      .replace(/^```(?:typescript|ts|javascript|js)?\s*/i, '')
      .replace(/```\s*$/i, '')
      .trim() + '\n';
  }
  private resolveImport(role: 'pages' | 'fixtures' | 'data', file: string): string {
    if (this.profile.importStyle === 'alias') {
      const aliasMap: Record<string, string> = {
        pages: '@pages',
        fixtures: '@fixtures',
        data: '@data',
      };
      const alias = aliasMap[role];
      if (this.profile.pathAliases[alias]) return `${alias}/${file}`;
    }
    // fallback to relative path from spec/page location — caller may need to fix
    return `./${file}`;
  }
}
