import { execSync } from 'child_process';
import * as fs from 'fs-extra';
import * as path from 'path';

/**
 * Thin shared wrapper around local git operations used by every RepoProvider.
 * Keeps provider classes focused on the REST API parts.
 */
export class GitOps {
  constructor(private readonly localPath: string) {}

  private run(cmd: string): string {
    return execSync(cmd, {
      cwd: this.localPath,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
      .toString()
      .trim();
  }

  exists(): boolean {
    return fs.existsSync(path.join(this.localPath, '.git'));
  }

  clone(url: string, branch: string): void {
    fs.ensureDirSync(path.dirname(this.localPath));
    execSync(`git clone --branch ${branch} ${url} ${this.localPath}`, {
      stdio: 'inherit',
    });
  }

  pull(branch: string): void {
    this.run(`git fetch origin ${branch}`);
    this.run(`git checkout ${branch}`);
    this.run(`git pull --ff-only origin ${branch}`);
  }

  createBranch(branchName: string, fromBranch: string): void {
    this.run(`git checkout ${fromBranch}`);
    this.run(`git checkout -B ${branchName}`);
  }

  stage(paths: string[]): void {
    if (!paths.length) return;
    const escaped = paths.map((p) => `"${p}"`).join(' ');
    this.run(`git add ${escaped}`);
  }

  hasStagedChanges(): boolean {
    try {
      execSync(`git diff --cached --quiet`, { cwd: this.localPath });
      return false;
    } catch {
      return true;
    }
  }

  commit(message: string): void {
    const safe = message.replace(/"/g, '\\"');
    this.run(`git commit -m "${safe}"`);
  }

  push(branch: string): void {
    this.run(`git push -u origin ${branch}`);
  }

  currentBranch(): string {
    return this.run(`git rev-parse --abbrev-ref HEAD`);
  }

  isBehindRemote(branch: string): boolean {
    try {
      this.run(`git fetch origin ${branch}`);
      const local = this.run(`git rev-parse ${branch}`);
      const remote = this.run(`git rev-parse origin/${branch}`);
      return local !== remote;
    } catch {
      return false;
    }
  }
}
