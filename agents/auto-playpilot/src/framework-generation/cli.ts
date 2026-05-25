#!/usr/bin/env ts-node
/**
 * CLI for Auto-Playpilot Framework Generation.
 *
 * Usage:
 *   ts-node src/framework-generation/cli.ts --input <path-to-input.json>
 *
 * Input file shape: see types.ts > FrameworkGenerationInput
 */
import * as fs from 'fs-extra';
import { FrameworkGenerator } from './FrameworkGenerator';
import { FrameworkGenerationInput } from './types';

function parseArgs(argv: string[]): { input?: string } {
  const out: { input?: string } = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--input') out.input = argv[++i];
    else if (a === '--help' || a === '-h') {
      console.log(
        'Usage: ts-node src/framework-generation/cli.ts --input <input.json>',
      );
      process.exit(0);
    }
  }
  return out;
}

async function main() {
  const { input } = parseArgs(process.argv.slice(2));
  if (!input) {
    console.error('Error: --input <path> is required');
    process.exit(1);
  }
  const payload = fs.readJsonSync(input) as FrameworkGenerationInput;

  console.log(`[framework-gen] Bootstrapping template="${payload.template}" …`);
  const result = await new FrameworkGenerator().generate(payload);
  console.log(
    `\n✓ Framework "${result.template}" pushed (${result.filesCopied} files) to branch ${result.branch}`,
  );
  if (result.pullRequestUrl) console.log(`✓ Pull request: ${result.pullRequestUrl}`);
  else if (result.repoUrl) console.log(`✓ Repo: ${result.repoUrl}`);
}

main().catch((err) => {
  console.error('[framework-gen] Fatal error:', err);
  process.exit(1);
});
