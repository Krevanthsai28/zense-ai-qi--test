-- CreateEnum
CREATE TYPE "SourceCategory" AS ENUM ('PROJECT_PLANNER', 'TESTING', 'CICD', 'VCS');

-- CreateEnum
CREATE TYPE "AuthMethod" AS ENUM ('TOKEN', 'OAUTH', 'BASIC');

-- CreateTable
CREATE TABLE "llm_providers" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "supported_models" JSONB NOT NULL,
    "default_model" TEXT,
    "requires_endpoint" BOOLEAN NOT NULL DEFAULT false,
    "supports_embeddings" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "llm_providers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tenant_llm_configs" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "provider_id" TEXT NOT NULL,
    "is_enabled" BOOLEAN NOT NULL DEFAULT true,
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "is_evaluation_default" BOOLEAN NOT NULL DEFAULT false,
    "api_key_encrypted" TEXT NOT NULL,
    "model" TEXT,
    "endpoint" TEXT,
    "selected_models" JSONB,
    "embedding_model" TEXT,
    "embedding_endpoint" TEXT,
    "evaluation_model" TEXT,
    "configured_by" TEXT,
    "configured_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "tenant_llm_configs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "source_providers" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "category" "SourceCategory" NOT NULL,
    "auth_method" "AuthMethod" NOT NULL DEFAULT 'TOKEN',
    "requires_base_url" BOOLEAN NOT NULL DEFAULT false,
    "requires_email" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "source_providers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tenant_source_configs" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "provider_id" TEXT NOT NULL,
    "is_enabled" BOOLEAN NOT NULL DEFAULT true,
    "email" TEXT,
    "api_token_encrypted" TEXT NOT NULL,
    "base_url" TEXT,
    "extra_config" JSONB,
    "configured_by" TEXT,
    "configured_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "tenant_source_configs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "llm_providers_code_key" ON "llm_providers"("code");

-- CreateIndex
CREATE INDEX "tenant_llm_configs_tenant_id_idx" ON "tenant_llm_configs"("tenant_id");

-- CreateIndex
CREATE INDEX "tenant_llm_configs_tenant_id_is_default_idx" ON "tenant_llm_configs"("tenant_id", "is_default");

-- CreateIndex
CREATE INDEX "tenant_llm_configs_tenant_id_is_evaluation_default_idx" ON "tenant_llm_configs"("tenant_id", "is_evaluation_default");

-- CreateIndex
CREATE UNIQUE INDEX "tenant_llm_configs_tenant_id_provider_id_key" ON "tenant_llm_configs"("tenant_id", "provider_id");

-- CreateIndex
CREATE UNIQUE INDEX "source_providers_code_key" ON "source_providers"("code");

-- CreateIndex
CREATE INDEX "tenant_source_configs_tenant_id_idx" ON "tenant_source_configs"("tenant_id");

-- CreateIndex
CREATE UNIQUE INDEX "tenant_source_configs_tenant_id_provider_id_key" ON "tenant_source_configs"("tenant_id", "provider_id");

-- AddForeignKey
ALTER TABLE "tenant_llm_configs" ADD CONSTRAINT "tenant_llm_configs_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tenant_llm_configs" ADD CONSTRAINT "tenant_llm_configs_provider_id_fkey" FOREIGN KEY ("provider_id") REFERENCES "llm_providers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tenant_llm_configs" ADD CONSTRAINT "tenant_llm_configs_configured_by_fkey" FOREIGN KEY ("configured_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tenant_source_configs" ADD CONSTRAINT "tenant_source_configs_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tenant_source_configs" ADD CONSTRAINT "tenant_source_configs_provider_id_fkey" FOREIGN KEY ("provider_id") REFERENCES "source_providers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tenant_source_configs" ADD CONSTRAINT "tenant_source_configs_configured_by_fkey" FOREIGN KEY ("configured_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
