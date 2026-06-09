import type { IAgent } from "../registry/agent.interface.js";
import type { AgentContext, AgentResult } from "../agent.types.js";
import { getRouting, resolveSyncPath } from "../../../integrations/ai/agent-routing.js";
import { callUpstream } from "../../../integrations/ai/upstream-http.client.js";
import { mergeLLMConfigIntoBody } from "../../../integrations/ai/llm-injection.js";
import {
  agentNeedsSources,
  resolveAndMergeSourceCreds,
} from "../../../integrations/ai/source-injection.js";
import { llmIntegrationService } from "../../llm-integration/llm-integration.service.js";
import { AppError, BadRequestError } from "../../../core/errors/index.js";

/**
 * Generic agent adapter — looks up the upstream URL via `agent-routing.ts`,
 * resolves the tenant's default LLM config server-side, injects credentials,
 * and forwards the request as JSON.
 *
 * Used for every agent that doesn't need bespoke handling. A specific agent
 * can ship its own implementation and override this in the factory.
 */
export class PassthroughAgent implements IAgent {
  constructor(private readonly agentCode: string) {}

  async execute(input: unknown, context: AgentContext): Promise<AgentResult> {
    const routing = getRouting(this.agentCode);
    if (!routing) {
      throw new AppError(
        `Agent '${this.agentCode}' has no upstream routing — placeholder or unconfigured`,
        501,
      );
    }

    const path = resolveSyncPath(routing, context.subPath);
    if (!path) {
      throw new BadRequestError(
        `Agent '${this.agentCode}' has no path '${context.subPath}'`,
      );
    }

    // Resolve tenant LLM config (decrypted) once per call.
    const llm = await llmIntegrationService.getDefaultConfigWithKey(context.tenantId);

    const baseBody =
      typeof input === "object" && input !== null
        ? (input as Record<string, unknown>)
        : { input };
    let body = llm ? mergeLLMConfigIntoBody(baseBody, llm) : baseBody;
    if (agentNeedsSources(this.agentCode)) {
      body = await resolveAndMergeSourceCreds(this.agentCode, context.tenantId, body);
    }

    const result = await callUpstream({
      baseUrlEnv: routing.baseUrlEnv,
      path,
      method: "POST",
      body,
      label: this.agentCode,
      ...(routing.timeoutMs !== undefined && { timeoutMs: routing.timeoutMs }),
      headers: context.correlationId
        ? { "x-correlation-id": context.correlationId }
        : {},
    });

    return {
      success: true,
      data: result.data,
      durationMs: result.durationMs,
    };
  }
}
