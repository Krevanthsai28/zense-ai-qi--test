/**
 * Types for the Framework Generation feature.
 *
 * Framework Generation = bootstrap a brand-new automation framework in a
 * target repo by copying one of the bundled offline-framework templates
 * (playwright / selenium-cucumber / selenium-testng) and pushing it.
 *
 * This complements Framework Integration (which works against an *existing*
 * framework). Both share the same RepoProvider abstraction.
 */
import { RepoConfig } from '../framework-integration/types';

export type FrameworkTemplate =
  | 'playwright-framework'
  | 'selenium-cucumber'
  | 'selenium-testng-framework';

export interface FrameworkGenerationInput {
  /** Which bundled template to scaffold. */
  template: FrameworkTemplate;
  /** Target repo to push the new framework into. */
  repository: RepoConfig;
  /** Optional customisation tokens applied across the template (search/replace). */
  variables?: Record<string, string>;
  /** If true, initialise a brand-new git repo locally instead of cloning. */
  initEmpty?: boolean;
  /** Optional README override appended to the project root. */
  readme?: string;
}

export interface FrameworkGenerationResult {
  template: FrameworkTemplate;
  filesCopied: number;
  branch: string;
  pullRequestUrl?: string;
  /** When pushed directly to the default branch (no PR), URL of the repo. */
  repoUrl?: string;
}
