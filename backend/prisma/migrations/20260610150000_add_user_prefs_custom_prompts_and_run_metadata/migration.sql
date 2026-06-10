-- AlterTable
ALTER TABLE "agents" ADD COLUMN     "is_dummy" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "visual_detector_runs" ADD COLUMN     "llm_model" TEXT,
ADD COLUMN     "run_code" TEXT,
ADD COLUMN     "tokens_input" INTEGER,
ADD COLUMN     "tokens_output" INTEGER,
ADD COLUMN     "tokens_total" INTEGER;

-- CreateTable
CREATE TABLE "user_preferences" (
    "user_id" TEXT NOT NULL,
    "sector" TEXT,
    "ria_config" JSONB,
    "ria_rag_mode" TEXT,
    "ria_chat" JSONB,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "user_preferences_pkey" PRIMARY KEY ("user_id")
);

-- CreateTable
CREATE TABLE "custom_prompts" (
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
CREATE INDEX "custom_prompts_tenant_id_idx" ON "custom_prompts"("tenant_id");

-- CreateIndex
CREATE INDEX "custom_prompts_user_id_idx" ON "custom_prompts"("user_id");

-- AddForeignKey
ALTER TABLE "user_preferences" ADD CONSTRAINT "user_preferences_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "custom_prompts" ADD CONSTRAINT "custom_prompts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
