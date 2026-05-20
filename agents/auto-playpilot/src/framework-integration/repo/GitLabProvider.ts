import axios from 'axios';
import { PullRequestOptions, PullRequestResult, RepoConfig } from '../types';
import { GitOps } from './GitOps';
import { RepoProvider } from './RepoProvider';

export class GitLabProvider implements RepoProvider {
  private readonly git: GitOps;
  private readonly token: string;
  private readonly projectPath: string;

  constructor(public readonly config: RepoConfig) {
    this.token = process.env[config.tokenEnvVar] || '';
    if (!this.token) throw new Error(`GitLab token not in ${config.tokenEnvVar}`);
    this.git = new GitOps(config.localPath);

    const m = config.url.match(/gitlab\.com[/:](.+?)(?:\.git)?$/);
    if (!m) throw new Error(`Cannot parse GitLab URL: ${config.url}`);
    this.projectPath = encodeURIComponent(m[1]);
  }

  async sync(): Promise<string> {
    if (this.git.exists()) {
      this.git.pull(this.config.branch);
    } else {
      const url = this.config.url.replace('https://', `https://oauth2:${this.token}@`);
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
    const url = `https://gitlab.com/api/v4/projects/${this.projectPath}/merge_requests`;
    const res = await axios.post(
      url,
      {
        source_branch: opts.branch,
        target_branch: opts.baseBranch,
        title: opts.title,
        description: opts.body,
        labels: opts.labels?.join(','),
      },
      { headers: { 'PRIVATE-TOKEN': this.token } },
    );
    return { url: res.data.web_url, number: res.data.iid };
  }
}
