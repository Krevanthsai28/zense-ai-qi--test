import axios from 'axios';
import { PullRequestOptions, PullRequestResult, RepoConfig } from '../types';
import { GitOps } from './GitOps';
import { RepoProvider } from './RepoProvider';

export class BitbucketProvider implements RepoProvider {
  private readonly git: GitOps;
  private readonly token: string;
  private readonly workspace: string;
  private readonly repo: string;

  constructor(public readonly config: RepoConfig) {
    this.token = process.env[config.tokenEnvVar] || '';
    if (!this.token) throw new Error(`Bitbucket token not in ${config.tokenEnvVar}`);
    this.git = new GitOps(config.localPath);

    const m = config.url.match(/bitbucket\.org[/:]([^/]+)\/([^/.]+)(?:\.git)?/);
    if (!m) throw new Error(`Cannot parse Bitbucket URL: ${config.url}`);
    this.workspace = m[1];
    this.repo = m[2];
  }

  async sync(): Promise<string> {
    if (this.git.exists()) {
      this.git.pull(this.config.branch);
    } else {
      const url = this.config.url.replace(
        'https://',
        `https://x-token-auth:${this.token}@`,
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
    const url = `https://api.bitbucket.org/2.0/repositories/${this.workspace}/${this.repo}/pullrequests`;
    const res = await axios.post(
      url,
      {
        title: opts.title,
        description: opts.body,
        source: { branch: { name: opts.branch } },
        destination: { branch: { name: opts.baseBranch } },
      },
      { headers: { Authorization: `Bearer ${this.token}` } },
    );
    return { url: res.data.links.html.href, number: res.data.id };
  }
}
