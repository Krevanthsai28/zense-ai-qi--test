#!/usr/bin/env ts-node
/**
 * CLI entrypoint for the Auto-Playpilot framework-integration feature.
 *
 * Usage:
 *   ts-node src/framework-integration/cli.ts --input <path-to-input.json> [--dry-run]
 *
 * Input file shape: see types/index.ts > AutoPlaypilotInput
 */
import { InputIngestor } from './ingest';
import { FrameworkIntegrationOrchestrator } from './Orchestrator';

interface ParsedArgs {
  input?: string;
  dryRun?: boolean;
  featureLabel?: string;
}

function parseArgs(argv: string[]): ParsedArgs {
  const out: ParsedArgs = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--input') out.input = argv[++i];
    else if (a === '--dry-run') out.dryRun = true;
    else if (a === '--feature') out.featureLabel = argv[++i];
    else if (a === '--help' || a === '-h') {
      console.log(
        'Usage: ts-node src/framework-integration/cli.ts --input <input.json> [--dry-run] [--feature <label>]',
      );
      process.exit(0);
    }
  }
  return out;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.input) {
    console.error('Error: --input <path> is required');
    process.exit(1);
  }
  const input = new InputIngestor().load(args.input);
  const orch = new FrameworkIntegrationOrchestrator();
  const res = await orch.run(input, {
    dryRun: args.dryRun,
    featureLabel: args.featureLabel,
  });
  if (res.pullRequestUrl) console.log(`\n✓ Pull request created: ${res.pullRequestUrl}`);
  else console.log('\n✓ Done (no PR created).');
}

main().catch((err) => {
  console.error('[auto-playpilot] Fatal error:', err);
  process.exit(1);
});
