-- CreateEnum
CREATE TYPE "PipelineRunStatus" AS ENUM ('IN_PROGRESS', 'COMPLETED', 'FAILED', 'CANCELLED', 'SUPERSEDED');

-- AlterTable
ALTER TABLE "projects" ADD COLUMN     "next_pipeline_run_number" INTEGER NOT NULL DEFAULT 1;

-- CreateTable
CREATE TABLE "pipeline_runs" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "pipeline_id" TEXT,
    "run_number" INTEGER NOT NULL,
    "run_code" TEXT NOT NULL,
    "status" "PipelineRunStatus" NOT NULL DEFAULT 'IN_PROGRESS',
    "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMP(3),
    "agent_snapshot" JSONB,
    "triggered_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "pipeline_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "agent_outputs" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "pipeline_run_id" TEXT NOT NULL,
    "agent_id" TEXT NOT NULL,
    "agent_code" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "validated" BOOLEAN NOT NULL DEFAULT false,
    "validated_at" TIMESTAMP(3),
    "validated_by" TEXT,
    "error_message" TEXT,
    "duration_ms" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "agent_outputs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "pipeline_runs_tenant_id_idx" ON "pipeline_runs"("tenant_id");

-- CreateIndex
CREATE INDEX "pipeline_runs_project_id_idx" ON "pipeline_runs"("project_id");

-- CreateIndex
CREATE INDEX "pipeline_runs_project_id_status_idx" ON "pipeline_runs"("project_id", "status");

-- CreateIndex
CREATE INDEX "pipeline_runs_pipeline_id_idx" ON "pipeline_runs"("pipeline_id");

-- CreateIndex
CREATE UNIQUE INDEX "pipeline_runs_project_id_run_number_key" ON "pipeline_runs"("project_id", "run_number");

-- CreateIndex
CREATE INDEX "agent_outputs_tenant_id_idx" ON "agent_outputs"("tenant_id");

-- CreateIndex
CREATE INDEX "agent_outputs_project_id_idx" ON "agent_outputs"("project_id");

-- CreateIndex
CREATE INDEX "agent_outputs_pipeline_run_id_idx" ON "agent_outputs"("pipeline_run_id");

-- CreateIndex
CREATE INDEX "agent_outputs_project_id_agent_id_created_at_idx" ON "agent_outputs"("project_id", "agent_id", "created_at" DESC);

-- AddForeignKey
ALTER TABLE "pipeline_runs" ADD CONSTRAINT "pipeline_runs_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pipeline_runs" ADD CONSTRAINT "pipeline_runs_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pipeline_runs" ADD CONSTRAINT "pipeline_runs_pipeline_id_fkey" FOREIGN KEY ("pipeline_id") REFERENCES "pipelines"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_outputs" ADD CONSTRAINT "agent_outputs_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_outputs" ADD CONSTRAINT "agent_outputs_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_outputs" ADD CONSTRAINT "agent_outputs_pipeline_run_id_fkey" FOREIGN KEY ("pipeline_run_id") REFERENCES "pipeline_runs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_outputs" ADD CONSTRAINT "agent_outputs_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "agents"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
