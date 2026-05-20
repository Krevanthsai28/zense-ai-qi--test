import axios from 'axios';
import { PullRequestOptions, PullRequestResult, RepoConfig } from '../types';
import { GitOps } from './GitOps';
import { RepoProvider } from './RepoProvider';

export class GitHubProvider implements RepoProvider {
  private readonly git: GitOps;
  private readonly token: string;
  private readonly owner: string;
  private readonly repo: string;

  constructor(public readonly config: RepoConfig) {
    this.token = process.env[config.tokenEnvVar] || '';
    if (!this.token) {
      throw new Error(
        `GitHub token not found in env var "${config.tokenEnvVar}"`,
      );
    }
    this.git = new GitOps(config.localPath);

    if (config.owner && config.repo) {
      this.owner = config.owner;
      this.repo = config.repo;
    } else {
      // Parse https://github.com/<owner>/<repo>(.git)
      const m = config.url.match(/github\.com[/:]([^/]+)\/([^/.]+)(?:\.git)?/);
      if (!m) throw new Error(`Cannot parse GitHub URL: ${config.url}`);
      this.owner = m[1];
      this.repo = m[2];
    }
  }

  async sync(): Promise<string> {
    if (this.git.exists()) {
      this.git.pull(this.config.branch);
    } else {
      // Inject token for clone
      const url = this.config.url.replace(
        'https://',
        `https://x-access-token:${this.token}@`,
      );
      this.git.clone(url, this.config.branch);
    }
    return this.config.localPath;
  }

  async createBranch(branchName: string): Promise<void> {
    this.git.createBranch(branchName, this.config.branch);
  }

  async stage(paths: string[]): Promise<void> {
    this.git.stage(paths);
  }

  async commit(message: string): Promise<void> {
    if (this.git.hasStagedChanges()) this.git.commit(message);
  }

  async push(branchName: string): Promise<void> {
    this.git.push(branchName);
  }

  async createPullRequest(opts: PullRequestOptions): Promise<PullRequestResult> {
    const url = `https://api.github.com/repos/${this.owner}/${this.repo}/pulls`;
    const res = await axios.post(
      url,
      {
        title: opts.title,
        body: opts.body,
        head: opts.branch,
        base: opts.baseBranch,
      },
      {
        headers: {
          Authorization: `Bearer ${this.token}`,
          Accept: 'application/vnd.github+json',
        },
      },
    );

    if (opts.labels?.length) {
      await axios.post(
        `https://api.github.com/repos/${this.owner}/${this.repo}/issues/${res.data.number}/labels`,
        { labels: opts.labels },
        { headers: { Authorization: `Bearer ${this.token}` } },
      );
    }
    if (opts.reviewers?.length) {
      await axios.post(
        `https://api.github.com/repos/${this.owner}/${this.repo}/pulls/${res.data.number}/requested_reviewers`,
        { reviewers: opts.reviewers },
        { headers: { Authorization: `Bearer ${this.token}` } },
      );
    }

    return { url: res.data.html_url, number: res.data.number };
  }
}
