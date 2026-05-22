import * as fs from 'fs-extra';
import * as path from 'path';
import {
  DataFileInfo,
  FixtureInfo,
  FrameworkProfile,
  FrameworkType,
  HelperInfo,
  LanguageType,
  LocatorStrategy,
  NamingConventions,
  PageObjectInfo,
  StructureMap,
  TestSpecInfo,
} from '../types';

/**
 * Walks an existing test-automation repo and produces a FrameworkProfile.
 *
 * Best-effort heuristics: prefers Playwright/TS shape because that's the
 * primary framework we ship reference templates for, but degrades to
 * 'unknown' gracefully so generation can still warn the user.
 */
export class FrameworkAnalyzer {
  constructor(private readonly repoRoot: string) {}

  async analyze(): Promise<FrameworkProfile> {
    const { framework, language, testRunner, reporter } = this.detectFramework();
    const structure = this.mapStructure();
    const pages = this.scanPages(structure.pages);
    const helpers = this.scanHelpers(structure.helpers);
    const fixtures = this.scanFixtures(structure.fixtures);
    const specs = this.scanSpecs(structure.tests);
    const dataFiles = this.scanData(structure.testData);
    const { conventions, locatorStrategy, importStyle, pathAliases, basePage } =
      this.extractPatterns(pages, specs);

    return {
      framework,
      language,
      testRunner,
      reporter,
      structure,
      conventions,
      locatorStrategy,
      importStyle,
      pathAliases,
      baseClasses: { page: basePage },
      inventory: { pages, helpers, fixtures, specs, dataFiles },
    };
  }

  // ── Framework detection ───────────────────────────────────────────────────

  private detectFramework(): {
    framework: FrameworkType;
    language: LanguageType;
    testRunner: string;
    reporter: string;
  } {
    const pkgPath = path.join(this.repoRoot, 'package.json');
    if (fs.existsSync(pkgPath)) {
      const pkg = fs.readJsonSync(pkgPath);
      const deps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
      let framework: FrameworkType = 'unknown';
      let testRunner = 'unknown';
      let reporter = 'none';
      if (deps['@playwright/test']) {
        framework = 'playwright';
        testRunner = '@playwright/test';
      } else if (deps['cypress']) {
        framework = 'cypress';
        testRunner = 'cypress';
      } else if (deps['selenium-webdriver'] || deps['webdriverio']) {
        framework = 'selenium';
        testRunner = deps['webdriverio'] ? 'wdio' : 'mocha';
      }
      if (deps['allure-playwright'] || deps['@shelex/cypress-allure-plugin'])
        reporter = 'allure';
      else if (deps['mochawesome']) reporter = 'mochawesome';

      const language: LanguageType = fs.existsSync(
        path.join(this.repoRoot, 'tsconfig.json'),
      )
        ? 'typescript'
        : 'javascript';

      return { framework, language, testRunner, reporter };
    }

    if (fs.existsSync(path.join(this.repoRoot, 'pom.xml'))) {
      return {
        framework: 'selenium',
        language: 'java',
        testRunner: 'testng',
        reporter: 'extent',
      };
    }
    if (fs.existsSync(path.join(this.repoRoot, 'requirements.txt'))) {
      return {
        framework: 'selenium',
        language: 'python',
        testRunner: 'pytest',
        reporter: 'allure',
      };
    }
    return {
      framework: 'unknown',
      language: 'unknown',
      testRunner: 'unknown',
      reporter: 'none',
    };
  }

  // ── Structure mapping ────────────────────────────────────────────────────

  private mapStructure(): StructureMap {
    const candidates: Record<keyof StructureMap, string[]> = {
      pages: ['src/pages', 'pages', 'tests/pages'],
      helpers: ['src/helpers', 'helpers', 'src/utils/helpers'],
      fixtures: ['src/fixtures', 'fixtures', 'tests/fixtures'],
      tests: ['tests', 'src/tests', 'specs', 'e2e'],
      testData: ['test-data', 'src/test-data', 'data', 'fixtures/data'],
      config: ['src/config', 'config'],
      utils: ['src/utils', 'utils'],
    };

    const result: StructureMap = {};
    for (const [key, options] of Object.entries(candidates) as [
      keyof StructureMap,
      string[],
    ][]) {
      for (const opt of options) {
        if (fs.existsSync(path.join(this.repoRoot, opt))) {
          result[key] = opt;
          break;
        }
      }
    }
    return result;
  }

  // ── File scanners ────────────────────────────────────────────────────────

  private walk(dir: string, exts: string[]): string[] {
    const abs = path.join(this.repoRoot, dir);
    if (!fs.existsSync(abs)) return [];
    const out: string[] = [];
    const stack = [abs];
    while (stack.length) {
      const current = stack.pop()!;
      for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
        const full = path.join(current, entry.name);
        if (entry.isDirectory()) {
          if (!['node_modules', 'dist', '.git'].includes(entry.name)) stack.push(full);
        } else if (exts.some((e) => entry.name.endsWith(e))) {
          out.push(path.relative(this.repoRoot, full));
        }
      }
    }
    return out;
  }

  private scanPages(dir?: string): PageObjectInfo[] {
    if (!dir) return [];
    const files = this.walk(dir, ['.ts', '.js']);
    const result: PageObjectInfo[] = [];
    for (const file of files) {
      const content = fs.readFileSync(path.join(this.repoRoot, file), 'utf-8');
      const classMatch = content.match(/export\s+class\s+(\w+)(?:\s+extends\s+(\w+))?/);
      if (!classMatch) continue;
      const methods = Array.from(
        content.matchAll(/(?:async\s+)?(\w+)\s*\([^)]*\)\s*[:{]/g),
      )
        .map((m) => m[1])
        .filter((n) => !['constructor', 'if', 'for', 'while', 'switch'].includes(n));
      const feature =
        path.basename(file).replace(/\.(page|po)\.(ts|js)$/, '').replace(/Page$/, '');
      result.push({
        filePath: file,
        className: classMatch[1],
        baseClass: classMatch[2],
        feature: feature.toLowerCase(),
        methods: Array.from(new Set(methods)),
      });
    }
    return result;
  }

  private scanHelpers(dir?: string): HelperInfo[] {
    if (!dir) return [];
    const files = this.walk(dir, ['.ts', '.js']);
    return files.map((file) => {
      const content = fs.readFileSync(path.join(this.repoRoot, file), 'utf-8');
      const classMatch = content.match(/export\s+class\s+(\w+)/);
      const methods = Array.from(
        content.matchAll(/(?:async\s+)?(\w+)\s*\([^)]*\)\s*[:{]/g),
      ).map((m) => m[1]);
      return {
        filePath: file,
        className: classMatch?.[1],
        methods: Array.from(new Set(methods)),
      };
    });
  }

  private scanFixtures(dir?: string): FixtureInfo[] {
    if (!dir) return [];
    const files = this.walk(dir, ['.ts', '.js']);
    return files.map((file) => {
      const content = fs.readFileSync(path.join(this.repoRoot, file), 'utf-8');
      // Detect fixture names from `{ name: async ... }` patterns inside test.extend
      const fixtureNames = Array.from(
        content.matchAll(/(\w+)\s*:\s*async\s*\(/g),
      ).map((m) => m[1]);
      return { filePath: file, fixtureNames: Array.from(new Set(fixtureNames)) };
    });
  }

  private scanSpecs(dir?: string): TestSpecInfo[] {
    if (!dir) return [];
    const files = this.walk(dir, ['.spec.ts', '.spec.js', '.test.ts', '.test.js']);
    return files.map((file) => {
      const content = fs.readFileSync(path.join(this.repoRoot, file), 'utf-8');
      const testNames = Array.from(
        content.matchAll(/test\s*\(\s*['"`]([^'"`]+)['"`]/g),
      ).map((m) => m[1]);
      const tags = Array.from(content.matchAll(/@(\w+)/g)).map((m) => m[1]);
      const feature = path.basename(path.dirname(file));
      return {
        filePath: file,
        feature: feature.toLowerCase(),
        testNames,
        tags: Array.from(new Set(tags)),
      };
    });
  }

  private scanData(dir?: string): DataFileInfo[] {
    if (!dir) return [];
    const files = this.walk(dir, ['.ts', '.js', '.json']);
    const result: DataFileInfo[] = [];
    for (const file of files) {
      const content = fs.readFileSync(path.join(this.repoRoot, file), 'utf-8');
      const feature = path.basename(file).replace(/\.(data|fixture)\.(ts|js|json)$/, '');
      if (file.endsWith('.json')) {
        try {
          const parsed = JSON.parse(content);
          const arr = Array.isArray(parsed) ? parsed : [parsed];
          result.push({
            filePath: file,
            feature: feature.toLowerCase(),
            exportName: feature,
            schema: Object.keys(arr[0] || {}),
            entryCount: arr.length,
            format: 'json',
          });
        } catch {
          /* skip */
        }
        continue;
      }
      const exportMatch = content.match(/export\s+const\s+(\w+)\s*(?::\s*[^=]+)?=\s*\[/);
      if (!exportMatch) continue;
      const firstObjMatch = content.match(/\{([^{}]+)\}/);
      const schema = firstObjMatch
        ? Array.from(firstObjMatch[1].matchAll(/(\w+)\s*:/g)).map((m) => m[1])
        : [];
      const entryCount = (content.match(/\{[^{}]*\}/g) || []).length;
      result.push({
        filePath: file,
        feature: feature.toLowerCase(),
        exportName: exportMatch[1],
        schema,
        entryCount,
        format: 'ts',
      });
    }
    return result;
  }

  // ── Pattern extraction ───────────────────────────────────────────────────

  private extractPatterns(pages: PageObjectInfo[], specs: TestSpecInfo[]) {
    // Naming conventions inferred from sample file names
    const samplePage = pages[0]?.filePath || '';
    const sampleSpec = specs[0]?.filePath || '';
    const conventions: NamingConventions = {
      pageFile: /\.page\.ts$/.test(samplePage)
        ? '<feature>.page.ts'
        : /Page\.ts$/.test(samplePage)
          ? '<Feature>Page.ts'
          : '<feature>.page.ts',
      specFile: /\.spec\.ts$/.test(sampleSpec) ? '<feature>.spec.ts' : '<feature>.test.ts',
      dataFile: '<feature>.data.ts',
      className: /^[A-Z]/.test(pages[0]?.className || 'X') ? 'PascalCase' : 'camelCase',
      fileNameCase: /[A-Z]/.test(path.basename(samplePage)) ? 'pascal' : 'kebab',
    };

    // Locator strategy detection across all page-object content
    let locatorStrategy: LocatorStrategy = 'mixed';
    const allContent = pages
      .map((p) => fs.readFileSync(path.join(this.repoRoot, p.filePath), 'utf-8'))
      .join('\n');
    if (/getByRole\s*\(/.test(allContent)) locatorStrategy = 'getByRole';
    else if (/data-testid/.test(allContent)) locatorStrategy = 'data-testid';
    else if (/getByText\s*\(/.test(allContent)) locatorStrategy = 'getByText';
    else if (/\/\/|xpath/i.test(allContent)) locatorStrategy = 'xpath';
    else if (/\.\w+|#\w+/.test(allContent)) locatorStrategy = 'css';

    // Import style + path aliases
    const importStyle: 'alias' | 'relative' = /from\s+['"]@\w+\//.test(allContent)
      ? 'alias'
      : 'relative';
    const pathAliases: Record<string, string> = {};
    const tsconfigPath = path.join(this.repoRoot, 'tsconfig.json');
    if (fs.existsSync(tsconfigPath)) {
      try {
        const tsconfig = fs.readJsonSync(tsconfigPath);
        const paths = tsconfig.compilerOptions?.paths || {};
        for (const [alias, targets] of Object.entries(paths)) {
          pathAliases[alias.replace('/*', '')] = (targets as string[])[0].replace(
            '/*',
            '',
          );
        }
      } catch {
        /* ignore */
      }
    }

    const basePage =
      pages.find((p) => p.baseClass && p.baseClass !== 'Object')?.baseClass || 'BasePage';

    return { conventions, locatorStrategy, importStyle, pathAliases, basePage };
  }
}
