import * as fs from 'fs-extra';
import * as path from 'path';
import { RepoProvider } from '../repo';
import {
  GenerationPlan,
  GenerationResult,
  PullRequestResult,
} from '../types';

/**
 * Writes generated files to disk, commits in logical groups, pushes the
 * feature branch, and opens a pull/merge request via the active RepoProvider.
 */
export class Publisher {
  constructor(
    private readonly repoRoot: string,
    private readonly provider: RepoProvider,
  ) {}

  async publish(
    plan: GenerationPlan,
    result: GenerationResult,
    options: { featureLabel: string; dryRun?: boolean },
  ): Promise<PullRequestResult | null> {
    // 1. Write files
    for (const file of result.files) {
      const abs = path.join(this.repoRoot, file.path);
      fs.ensureDirSync(path.dirname(abs));
      fs.writeFileSync(abs, file.content, 'utf-8');
    }

    if (options.dryRun) {
      console.log('[publish] Dry-run: files written locally, skipping git ops.');
      return null;
    }

    const branchName = `auto-playpilot/${options.featureLabel}-${Date.now()}`;
    await this.provider.createBranch(branchName);

    // 2. Group commits by kind for a clean history
    const groups: Record<string, string[]> = {
      pages: [],
      tests: [],
      data: [],
      fixtures: [],
    };
    for (const file of result.files) {
      if (file.path.match(/\.page\.(ts|js)$/)) groups.pages.push(file.path);
      else if (file.path.match(/\.spec\.|\.test\./)) groups.tests.push(file.path);
      else if (file.path.match(/\.data\.|test-data\//)) groups.data.push(file.path);
      else groups.fixtures.push(file.path);
    }

    const commitMap: Record<string, string> = {
      pages: 'feat(pages): add/update page objects (auto-playpilot)',
      tests: 'feat(tests): add/update automation tests (auto-playpilot)',
      data: 'feat(data): add/update test data from datageni (auto-playpilot)',
      fixtures: 'chore(fixtures): register page-object fixtures (auto-playpilot)',
    };

    for (const [group, paths] of Object.entries(groups)) {
      if (!paths.length) continue;
      await this.provider.stage(paths);
      await this.provider.commit(commitMap[group]);
    }

    // 3. Push & open PR
    await this.provider.push(branchName);

    const body = this.buildPRBody(plan, result);
    return this.provider.createPullRequest({
      branch: branchName,
      baseBranch: this.provider.config.branch,
      title: `[Auto-Playpilot] Add ${options.featureLabel} automation tests`,
      body,
      labels: ['auto-generated', 'automation-tests'],
    });
  }

  private buildPRBody(plan: GenerationPlan, result: GenerationResult): string {
    const lines: string[] = [];
    lines.push('## Auto-Playpilot generated PR');
    lines.push('');
    lines.push(
      `**Summary:** ${plan.summary.create} created, ${plan.summary.update} updated, ${plan.summary.append} appended, ${plan.summary.skip} skipped.`,
    );
    lines.push('');
    lines.push('### Files');
    lines.push('| Operation | Path | Reason |');
    lines.push('|---|---|---|');
    for (const item of plan.items) {
      lines.push(`| ${item.verdict} | \`${item.targetPath}\` | ${item.reason} |`);
    }
    lines.push('');
    const tcIds = plan.items
      .flatMap((i) => i.testCaseIds || [])
      .filter(Boolean);
    if (tcIds.length) {
      lines.push(`### Test cases covered`);
      lines.push(tcIds.map((id) => `- ${id}`).join('\n'));
    }
    return lines.join('\n');
  }
}
