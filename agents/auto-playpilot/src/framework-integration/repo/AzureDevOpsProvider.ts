import axios from 'axios';
import { PullRequestOptions, PullRequestResult, RepoConfig } from '../types';
import { GitOps } from './GitOps';
import { RepoProvider } from './RepoProvider';

export class AzureDevOpsProvider implements RepoProvider {
  private readonly git: GitOps;
  private readonly token: string;
  private readonly org: string;
  private readonly project: string;
  private readonly repo: string;

  constructor(public readonly config: RepoConfig) {
    this.token = process.env[config.tokenEnvVar] || '';
    if (!this.token) throw new Error(`Azure DevOps token not in ${config.tokenEnvVar}`);
    this.git = new GitOps(config.localPath);

    // https://dev.azure.com/<org>/<project>/_git/<repo>
    const m = config.url.match(/dev\.azure\.com\/([^/]+)\/([^/]+)\/_git\/([^/]+)/);
    if (m) {
      this.org = m[1];
      this.project = m[2];
      this.repo = m[3];
    } else {
      if (!config.owner || !config.project || !config.repo) {
        throw new Error('Azure DevOps requires owner/project/repo in config');
      }
      this.org = config.owner;
      this.project = config.project;
      this.repo = config.repo;
    }
  }

  async sync(): Promise<string> {
    if (this.git.exists()) {
      this.git.pull(this.config.branch);
    } else {
      const url = this.config.url.replace(
        'https://',
        `https://anything:${this.token}@`,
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
    const url = `https://dev.azure.com/${this.org}/${this.project}/_apis/git/repositories/${this.repo}/pullrequests?api-version=7.1-preview.1`;
    const auth = Buffer.from(`:${this.token}`).toString('base64');
    const res = await axios.post(
      url,
      {
        sourceRefName: `refs/heads/${opts.branch}`,
        targetRefName: `refs/heads/${opts.baseBranch}`,
        title: opts.title,
        description: opts.body,
        labels: opts.labels?.map((name) => ({ name })),
      },
      {
        headers: {
          Authorization: `Basic ${auth}`,
          'Content-Type': 'application/json',
        },
      },
    );
    const id = res.data.pullRequestId;
    const webUrl = `https://dev.azure.com/${this.org}/${this.project}/_git/${this.repo}/pullrequest/${id}`;
    return { url: webUrl, number: id };
  }
}
