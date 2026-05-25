import { FrameworkAnalyzer } from './analyzer';
import { CodeGenerator } from './generator';
import { InputIngestor } from './ingest';
import { createLLMClient } from './llm';
import { GenerationPlanner } from './planner';
import { Publisher } from './publisher';
import { createRepoProvider } from './repo';
import { AutoPlaypilotInput, FrameworkProfile, GenerationPlan } from './types';

export interface OrchestratorOptions {
  /** Print the plan & generated content but do not push to remote */
  dryRun?: boolean;
  /** Override featureLabel used for branch name; default = first feature in input */
  featureLabel?: string;
}

export interface OrchestratorResult {
  profile: FrameworkProfile;
  plan: GenerationPlan;
  pullRequestUrl?: string;
}

/**
 * End-to-end orchestrator for the Framework-Integration feature.
 *
 *   1. Sync repo
 *   2. Analyze existing framework
 *   3. Ingest CaseGeni + DataGeni input
 *   4. Plan (SKIP / CREATE / UPDATE / APPEND)
 *   5. Generate framework-matched code
 *   6. Push branch + open PR
 */
export class FrameworkIntegrationOrchestrator {
  async run(
    input: AutoPlaypilotInput,
    options: OrchestratorOptions = {},
  ): Promise<OrchestratorResult> {
    // Phase 1
    const provider = createRepoProvider(input.repository);
    console.log(`[orchestrator] Syncing ${input.repository.provider} repo …`);
    const repoRoot = await provider.sync();

    // Phase 2
    console.log('[orchestrator] Analyzing framework …');
    const profile = await new FrameworkAnalyzer(repoRoot).analyze();
    console.log(
      `[orchestrator] Detected framework=${profile.framework}, language=${profile.language}, runner=${profile.testRunner}, reporter=${profile.reporter}`,
    );

    // Phase 3: input already validated by ingestor when loaded from file —
    // when called programmatically we re-run validation for safety.
    const validated = new InputIngestor().validate(input);

    // Build LLM client (null when disabled / not configured)
    const llm = createLLMClient(validated.llm);
    if (llm) {
      console.log(
        `[orchestrator] LLM enabled: provider=${llm.config.provider}, model=${llm.config.model}`,
      );
    } else {
      console.log('[orchestrator] LLM disabled — running heuristic-only.');
    }

    // Phase 4
    console.log('[orchestrator] Building generation plan …');
    const plan = await new GenerationPlanner(profile, llm).plan(validated);
    console.log(
      `[orchestrator] Plan: CREATE=${plan.summary.create} UPDATE=${plan.summary.update} APPEND=${plan.summary.append} SKIP=${plan.summary.skip}`,
    );
    for (const item of plan.items) {
      console.log(`  [${item.verdict}] ${item.kind.padEnd(7)} ${item.targetPath} — ${item.reason}`);
    }

    // Phase 5
    console.log('[orchestrator] Generating code …');
    const result = await new CodeGenerator(profile, repoRoot, llm).generate(plan);
    console.log(`[orchestrator] Generated ${result.files.length} file(s).`);

    if (!result.files.length) {
      console.log('[orchestrator] Nothing to push — exiting.');
      return { profile, plan };
    }

    // Phase 6
    const featureLabel =
      options.featureLabel || validated.testCases[0]?.feature || 'tests';

    const pr = await new Publisher(repoRoot, provider).publish(plan, result, {
      featureLabel,
      dryRun: options.dryRun,
    });

    return {
      profile,
      plan,
      pullRequestUrl: pr?.url,
    };
  }
}
