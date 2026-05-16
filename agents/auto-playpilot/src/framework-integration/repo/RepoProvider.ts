import { PullRequestOptions, PullRequestResult, RepoConfig } from '../types';

/**
 * Common contract every repo provider must implement.
 * Concrete providers: GitHub, AzureDevOps, Bitbucket, GitLab.
 */
export interface RepoProvider {
  readonly config: RepoConfig;

  /** Clone if missing, otherwise fetch + pull the configured branch. */
  sync(): Promise<string>;

  /** Create a new branch from the configured base branch. */
  createBranch(branchName: string): Promise<void>;

  /** Stage all provided file paths (relative to repo root). */
  stage(paths: string[]): Promise<void>;

  /** Commit staged files with the provided message. */
  commit(message: string): Promise<void>;

  /** Push the current branch to the remote. */
  push(branchName: string): Promise<void>;

  /** Create a pull/merge request via the provider's REST API. */
  createPullRequest(opts: PullRequestOptions): Promise<PullRequestResult>;
}
