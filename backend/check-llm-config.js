import { PrismaClient } from './src/generated/prisma/index.js';
import { inspect } from 'util';

const prisma = new PrismaClient();

async function main() {
  const configs = await prisma.tenantLLMConfig.findMany({
    select: {
      id: true,
      tenant: { select: { name: true, slug: true } },
      provider: { select: { code: true, name: true } },
      model: true,
      endpoint: true,
      embeddingModel: true,
      embeddingEndpoint: true,
      isDefault: true,
      isEnabled: true,
      apiKeyHint: true,
      apiKeyEncrypted: true,
    },
  });

  if (configs.length === 0) {
    console.log('❌ NO LLM CONFIGS FOUND IN DATABASE');
    console.log('\nThis means buildEmbeddingIntegration() will return null,');
    console.log('and Knowledge Base falls back to agents/.env (which has text-embedding-3-small).');
    console.log('\nFIX: Go to Frontend → Settings → LLM Integrations → Add Provider (Azure)');
  } else {
    console.log(`✅ Found ${configs.length} LLM config(s):\n`);
    configs.forEach((cfg, i) => {
      console.log(`${i + 1}. ${cfg.provider.code} (${cfg.provider.name})`);
      console.log(`   Tenant: ${cfg.tenant.name} (${cfg.tenant.slug})`);
      console.log(`   Model: ${cfg.model ?? 'NOT SET'}`);
      console.log(`   Endpoint: ${cfg.endpoint ?? 'NOT SET'}`);
      console.log(`   ⚠️  Embedding Model: ${cfg.embeddingModel ?? 'NOT SET ← THIS IS THE PROBLEM!'}`);
      console.log(`   Embedding Endpoint: ${cfg.embeddingEndpoint ?? 'NOT SET'}`);
      console.log(`   API Key: ${cfg.apiKeyEncrypted.substring(0, 20)}...`);
      console.log(`   API Key Hint: ${cfg.apiKeyHint}`);
      console.log(`   Default: ${cfg.isDefault}, Enabled: ${cfg.isEnabled}\n`);
      
      if (!cfg.embeddingModel) {
        console.log('   ❌ embeddingModel is NULL/empty → buildEmbeddingIntegration() will use fallback!');
        console.log('   This explains why KB is using text-embedding-3-small (from agents/.env)\n');
      }
    });
    
    console.log('─'.repeat(60));
    console.log('Raw DB row for debugging:');
    console.log(inspect(configs[0], { depth: 3, colors: true }));
  }
}

main()
  .then(() => prisma.$disconnect())
  .catch((e) => {
    console.error(e);
    prisma.$disconnect();
    process.exit(1);
  });
