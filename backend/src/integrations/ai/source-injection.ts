import { sourceIntegrationService } from "../../modules/source-integration/source-integration.service.js";

/**
 * Maps each agent code to the source-integration provider codes whose
 * tokens it needs at execution time. The backend resolves these
 * server-side and merges them into the upstream payload, so the browser
 * never has to know the raw credentials.
 */
const AGENTS_NEEDING_SOURCES: Record<string, string[]> = {
  "visual-detector": ["figma", "lambdatest"],
  "secure-xi": ["owasp-zap", "burp-suite", "nuclei"],
  "defect-intelligence": ["jira"],
};

export function agentNeedsSources(agentCode: string): boolean {
  return agentCode in AGENTS_NEEDING_SOURCES;
}

/**
 * Resolve every source integration this agent needs and merge the
 * credentials into the agent payload using the field names each upstream
 * expects. Callers should call this AFTER LLM injection so explicit
 * caller-supplied keys still win on conflict.
 */
export async function resolveAndMergeSourceCreds(
  agentCode: string,
  tenantId: string,
  body: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const providers = AGENTS_NEEDING_SOURCES[agentCode];
  if (!providers) return body;

  const merged: Record<string, unknown> = { ...body };
  // scan_config is shared across secure-xi tool providers — build it up
  // across iterations so multiple tools land in the same object.
  let scanConfig: Record<string, string> | null = null;

  for (const code of providers) {
    const config = await sourceIntegrationService
      .getResolvedConfig(tenantId, code)
      .catch(() => null);
    if (!config) continue;

    switch (code) {
      case "figma": {
        if (config.apiToken) merged["figmaToken"] = config.apiToken;
        break;
      }
      case "lambdatest": {
        if (config.email && config.apiToken) {
          merged["lambdatest"] = { username: config.email, access_key: config.apiToken };
        }
        break;
      }
      case "owasp-zap": {
        scanConfig ??= {};
        if (config.baseUrl) scanConfig["zap_api_url"] = config.baseUrl;
        if (config.apiToken) scanConfig["zap_api_key"] = config.apiToken;
        break;
      }
      case "burp-suite": {
        scanConfig ??= {};
        if (config.baseUrl) scanConfig["burp_enterprise_url"] = config.baseUrl;
        if (config.apiToken) scanConfig["burp_api_key"] = config.apiToken;
        break;
      }
      case "nuclei": {
        scanConfig ??= {};
        // For Nuclei the "URL" field is actually the binary path.
        if (config.baseUrl) scanConfig["nuclei_binary"] = config.baseUrl;
        break;
      }
      case "jira": {
        if (config.baseUrl && config.email && config.apiToken) {
          merged["jira"] = {
            base_url: config.baseUrl,
            email: config.email,
            api_token: config.apiToken,
            project_key: (config.extraConfig?.["projectKey"] as string | undefined) ?? null,
          };
        }
        break;
      }
    }
  }

  if (scanConfig && Object.keys(scanConfig).length > 0) {
    // Don't clobber a scan_config the caller explicitly supplied — merge.
    const existing = (merged["payload"] as Record<string, unknown> | undefined)?.["scan_config"];
    if (merged["payload"] && typeof merged["payload"] === "object") {
      (merged["payload"] as Record<string, unknown>)["scan_config"] = {
        ...(existing as Record<string, unknown> | undefined),
        ...scanConfig,
      };
    } else {
      merged["scan_config"] = { ...(merged["scan_config"] as Record<string, unknown> | undefined), ...scanConfig };
    }
  }

  return merged;
}
