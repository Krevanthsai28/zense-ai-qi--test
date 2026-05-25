import { RepoConfig } from '../types';
import { AzureDevOpsProvider } from './AzureDevOpsProvider';
import { BitbucketProvider } from './BitbucketProvider';
import { GitHubProvider } from './GitHubProvider';
import { GitLabProvider } from './GitLabProvider';
import { RepoProvider } from './RepoProvider';

export { RepoProvider } from './RepoProvider';
export { GitHubProvider } from './GitHubProvider';
export { AzureDevOpsProvider } from './AzureDevOpsProvider';
export { GitLabProvider } from './GitLabProvider';
export { BitbucketProvider } from './BitbucketProvider';

export function createRepoProvider(config: RepoConfig): RepoProvider {
  switch (config.provider) {
    case 'github':
      return new GitHubProvider(config);
    case 'azuredevops':
      return new AzureDevOpsProvider(config);
    case 'gitlab':
      return new GitLabProvider(config);
    case 'bitbucket':
      return new BitbucketProvider(config);
    default:
      throw new Error(`Unsupported repo provider: ${config.provider}`);
  }
}
