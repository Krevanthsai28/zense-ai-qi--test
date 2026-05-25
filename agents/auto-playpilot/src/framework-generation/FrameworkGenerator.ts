import { execSync } from 'child_process';
import * as fs from 'fs-extra';
import * as path from 'path';
import { createRepoProvider } from '../framework-integration/repo';
import { GitOps } from '../framework-integration/repo/GitOps';
import { RepoProvider } from '../framework-integration/repo/RepoProvider';
import { FrameworkGenerationInput, FrameworkGenerationResult } from './types';

/**
 * Bootstraps a new test-automation framework from a bundled template and
 * pushes it to the configured remote (GitHub / Azure DevOps / GitLab /
 * Bitbucket) via the existing RepoProvider implementations.
 *
 * Modes:
 *  - initEmpty=true  → create a fresh local repo, push as initial commit
 *                      on the configured branch (no PR; new repo has no base).
 *  - initEmpty=false → clone the target repo, drop the template into the
 *                      working tree on a feature branch, then open a PR.
 */
export class FrameworkGenerator {
  private readonly templatesRoot = path.resolve(
    __dirname,
    '../../config/frameworks/offline-framework',
  );

  async generate(
    input: FrameworkGenerationInput,
  ): Promise<FrameworkGenerationResult> {
    this.validateTemplate(input.template);
    const provider = createRepoProvider(input.repository);

    if (input.initEmpty) {
      return this.generateIntoEmptyRepo(provider, input);
    }
    return this.generateIntoExistingRepo(provider, input);
  }

  // ── Empty-repo path ───────────────────────────────────────────────────────

  private async generateIntoEmptyRepo(
    provider: RepoProvider,
    input: FrameworkGenerationInput,
  ): Promise<FrameworkGenerationResult> {
    const target = input.repository.localPath;
    fs.ensureDirSync(target);
    if (fs.readdirSync(target).length) {
      throw new Error(
        `initEmpty=true but ${target} is not empty. Move/delete its contents or set initEmpty=false.`,
      );
    }
    const filesCopied = this.copyTemplate(input.template, target, input.variables);
    if (input.readme) {
      fs.writeFileSync(path.join(target, 'README.md'), input.readme, 'utf-8');
    }

    // Init local repo, add remote, push as initial commit
    const remoteUrl = this.injectToken(
      input.repository.url,
      input.repository.tokenEnvVar,
      input.repository.provider,
    );
    execSync('git init', { cwd: target, stdio: 'inherit' });
    execSync(`git checkout -B ${input.repository.branch}`, { cwd: target });
    execSync(`git remote add origin ${remoteUrl}`, { cwd: target });

    const git = new GitOps(target);
    git.stage(['.']);
    git.commit(
      `chore: bootstrap ${input.template} via Auto-Playpilot framework-generation`,
    );
    git.push(input.repository.branch);

    return {
      template: input.template,
      filesCopied,
      branch: input.repository.branch,
      repoUrl: input.repository.url,
    };
  }

  // ── Existing-repo path (PR flow) ──────────────────────────────────────────

  private async generateIntoExistingRepo(
    provider: RepoProvider,
    input: FrameworkGenerationInput,
  ): Promise<FrameworkGenerationResult> {
    const repoRoot = await provider.sync();
    const branch = `auto-playpilot/framework-${input.template}-${Date.now()}`;
    await provider.createBranch(branch);

    const filesCopied = this.copyTemplate(
      input.template,
      repoRoot,
      input.variables,
    );
    if (input.readme) {
      fs.writeFileSync(path.join(repoRoot, 'README.md'), input.readme, 'utf-8');
    }

    await provider.stage(['.']);
    await provider.commit(
      `feat: scaffold ${input.template} framework (auto-playpilot)`,
    );
    await provider.push(branch);

    const pr = await provider.createPullRequest({
      branch,
      baseBranch: input.repository.branch,
      title: `[Auto-Playpilot] Scaffold ${input.template} framework`,
      body: this.buildPRBody(input, filesCopied),
      labels: ['auto-generated', 'framework-bootstrap'],
    });

    return {
      template: input.template,
      filesCopied,
      branch,
      pullRequestUrl: pr.url,
    };
  }

  // ── Helpers ───────────────────────────────────────────────────────────────

  private validateTemplate(template: string): void {
    const dir = path.join(this.templatesRoot, template);
    if (!fs.existsSync(dir)) {
      const available = fs
        .readdirSync(this.templatesRoot)
        .filter((d) => fs.statSync(path.join(this.templatesRoot, d)).isDirectory());
      throw new Error(
        `Unknown template "${template}". Available: ${available.join(', ')}`,
      );
    }
  }

  private copyTemplate(
    template: string,
    destination: string,
    variables?: Record<string, string>,
  ): number {
    const src = path.join(this.templatesRoot, template);
    let count = 0;
    fs.copySync(src, destination, {
      filter: (file) => {
        const rel = path.relative(src, file);
        // Skip node_modules / build outputs / nested .git
        if (/^(node_modules|dist|build|\.git)(\/|$)/.test(rel)) return false;
        return true;
      },
    });

    // Walk destination and (a) count files, (b) apply variable substitution
    const stack: string[] = [destination];
    while (stack.length) {
      const cur = stack.pop()!;
      for (const entry of fs.readdirSync(cur, { withFileTypes: true })) {
        const full = path.join(cur, entry.name);
        if (entry.isDirectory()) {
          if (entry.name === '.git' || entry.name === 'node_modules') continue;
          stack.push(full);
        } else {
          count++;
          if (variables && this.isTextFile(entry.name)) {
            try {
              let content = fs.readFileSync(full, 'utf-8');
              for (const [k, v] of Object.entries(variables)) {
                content = content.split(`{{${k}}}`).join(v);
              }
              fs.writeFileSync(full, content, 'utf-8');
            } catch {
              /* skip binary or unreadable files */
            }
          }
        }
      }
    }
    return count;
  }

  private isTextFile(name: string): boolean {
    return /\.(ts|js|json|md|yml|yaml|html|css|txt|env|gitignore|prettierrc|eslintrc|properties|xml|gradle|java|py)$/.test(
      name,
    );
  }

  private injectToken(
    url: string,
    tokenEnvVar: string,
    provider: string,
  ): string {
    const token = process.env[tokenEnvVar];
    if (!token) {
      throw new Error(
        `Token env var "${tokenEnvVar}" is not set — cannot push to ${provider}`,
      );
    }
    switch (provider) {
      case 'github':
        return url.replace('https://', `https://x-access-token:${token}@`);
      case 'azuredevops':
        return url.replace('https://', `https://anything:${token}@`);
      case 'gitlab':
        return url.replace('https://', `https://oauth2:${token}@`);
      case 'bitbucket':
        return url.replace('https://', `https://x-token-auth:${token}@`);
      default:
        return url;
    }
  }

  private buildPRBody(
    input: FrameworkGenerationInput,
    filesCopied: number,
  ): string {
    return [
      '## Auto-Playpilot — Framework Bootstrap',
      '',
      `**Template:** \`${input.template}\``,
      `**Files copied:** ${filesCopied}`,
      '',
      'This PR scaffolds a complete test-automation framework into the repository.',
      '',
      'After merging:',
      '1. `cd` into the repo and run `npm install` (or `mvn install` / `gradle build`).',
      '2. Update environment configs as needed.',
      '3. Subsequent runs of Auto-Playpilot Test-Script Generation will detect this framework and integrate new tests into it.',
    ].join('\n');
  }
}
