-- AlterTable
ALTER TABLE "agents" ADD COLUMN IF NOT EXISTS "is_dummy" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "visual_detector_runs"
ADD COLUMN IF NOT EXISTS "llm_model" TEXT,
ADD COLUMN IF NOT EXISTS "run_code" TEXT,
ADD COLUMN IF NOT EXISTS "tokens_input" INTEGER,
ADD COLUMN IF NOT EXISTS "tokens_output" INTEGER,
ADD COLUMN IF NOT EXISTS "tokens_total" INTEGER;

-- CreateTable
CREATE TABLE IF NOT EXISTS "user_preferences" (
    "user_id" TEXT NOT NULL,
    "sector" TEXT,
    "ria_config" JSONB,
    "ria_rag_mode" TEXT,
    "ria_chat" JSONB,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "user_preferences_pkey" PRIMARY KEY ("user_id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "custom_prompts" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "agent_code" TEXT,
    "is_shared" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "custom_prompts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "custom_prompts_tenant_id_idx" ON "custom_prompts"("tenant_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "custom_prompts_user_id_idx" ON "custom_prompts"("user_id");

-- AddForeignKey
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'user_preferences_user_id_fkey'
    ) THEN
        ALTER TABLE "user_preferences"
            ADD CONSTRAINT "user_preferences_user_id_fkey"
            FOREIGN KEY ("user_id") REFERENCES "users"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

-- AddForeignKey
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'custom_prompts_user_id_fkey'
    ) THEN
        ALTER TABLE "custom_prompts"
            ADD CONSTRAINT "custom_prompts_user_id_fkey"
            FOREIGN KEY ("user_id") REFERENCES "users"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;
