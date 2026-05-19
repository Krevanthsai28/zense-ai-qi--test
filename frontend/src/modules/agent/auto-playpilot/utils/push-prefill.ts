/**
 * derivePushPrefill — derive Push-to-Repository dialog defaults from the
 * live Auto-PlayPilot project configuration.
 *
 * Sources (in priority order):
 *   1. "Existing framework" → GitHub connection (`githubRepoUrl/Branch/Token`)
 *   2. "Existing framework" → Azure DevOps connection (`azureRepoUrl/Branch/Token`)
 *   3. "Additional Options" → CI/CD Pipeline (`pipeline`, `repoUrl/Branch/Token`)
 *
 * Returns `undefined` when no usable repository information has been
 * provided yet, so the dialog falls back to fully-empty fields.
 *
 * The CI/CD pipeline section is the same repo the user configures on the
 * "Framework and Script Generation" agent screen, so the same URL/branch/PAT
 * the user already typed there should pre-populate the Push dialog. This is
 * the path most users hit in Framework mode (no existing-framework repo).
 */

type Provider = "github" | "azuredevops" | "gitlab" | "bitbucket";

export interface PushPrefill {
  provider: Provider;
  url: string;
  branch?: string;
  token?: string;
}

/** Map CI/CD `config.pipeline` value to the Push-to-Repo provider key. */
function mapPipelineProvider(pipeline: string | undefined): Provider | undefined {
  switch (pipeline) {
    case "github":
      return "github";
    case "azure":
    case "azuredevops":
    case "azure-devops":
      return "azuredevops";
    case "gitlab":
      return "gitlab";
    case "bitbucket":
      return "bitbucket";
    default:
      return undefined;
  }
}

type ConfigShape = {
  frameworkSource?: string;
  githubRepoUrl?: string;
  githubBranch?: string;
  githubToken?: string;
  azureRepoUrl?: string;
  azureBranch?: string;
  azureToken?: string;
  pipeline?: string;
  repoUrl?: string;
  repoBranch?: string;
  repoToken?: string;
};

export function derivePushPrefill(config: ConfigShape | null | undefined): PushPrefill | undefined {
  if (!config) return undefined;
  const fs = config.frameworkSource;

  // 1. Existing-framework GitHub connection
  if (config.githubRepoUrl && (fs === "github" || !fs || fs === "generate")) {
    return {
      provider: "github",
      url: config.githubRepoUrl,
      branch: config.githubBranch,
      token: config.githubToken,
    };
  }

  // 2. Existing-framework Azure DevOps connection
  if (config.azureRepoUrl && (fs === "azure-devops" || !fs)) {
    return {
      provider: "azuredevops",
      url: config.azureRepoUrl,
      branch: config.azureBranch,
      token: config.azureToken,
    };
  }

  // 3. CI/CD Pipeline section (Framework mode primarily) — same repo the user
  // typed into the Framework and Script Generation agent screen.
  if (config.repoUrl) {
    const provider = mapPipelineProvider(config.pipeline) ?? "github";
    return {
      provider,
      url: config.repoUrl,
      branch: config.repoBranch,
      token: config.repoToken,
    };
  }

  return undefined;
}
