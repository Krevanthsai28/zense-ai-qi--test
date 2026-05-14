-- CreateEnum
CREATE TYPE "VisualDetectorRunStatus" AS ENUM ('QUEUED', 'RUNNING', 'ANALYSING', 'COMPLETED', 'FAILED', 'CANCELLED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "SourceCategory" ADD VALUE 'DESIGN_TOOL';
ALTER TYPE "SourceCategory" ADD VALUE 'CLOUD_DEVICE';

-- CreateTable
CREATE TABLE "visual_detector_runs" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "project_id" TEXT,
    "pipeline_run_id" TEXT,
    "user_id" TEXT,
    "label" TEXT,
    "status" "VisualDetectorRunStatus" NOT NULL DEFAULT 'QUEUED',
    "figma_file_key" TEXT NOT NULL,
    "figma_node_id" TEXT NOT NULL,
    "target_url" TEXT NOT NULL,
    "device_profile" TEXT NOT NULL DEFAULT 'desktop',
    "mobile_mode" TEXT,
    "cloud_platform" TEXT,
    "cloud_device_id" TEXT,
    "baseline_json_path" TEXT,
    "baseline_image_path" TEXT,
    "baseline_cache_hit" BOOLEAN NOT NULL DEFAULT false,
    "started_at" TIMESTAMP(3),
    "ended_at" TIMESTAMP(3),
    "exit_code" INTEGER,
    "result" TEXT,
    "total_tests" INTEGER,
    "passed_tests" INTEGER,
    "failed_tests" INTEGER,
    "duration_ms" INTEGER,
    "report_dir" TEXT,
    "html_report_path" TEXT,
    "analysis_result" JSONB,
    "error" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "visual_detector_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "visual_detector_ignore_regions" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "figma_file_key" TEXT NOT NULL,
    "figma_node_id" TEXT NOT NULL,
    "x" DOUBLE PRECISION NOT NULL,
    "y" DOUBLE PRECISION NOT NULL,
    "width" DOUBLE PRECISION NOT NULL,
    "height" DOUBLE PRECISION NOT NULL,
    "label" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "visual_detector_ignore_regions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "visual_detector_snapshots" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "figma_file_key" TEXT NOT NULL,
    "figma_node_id" TEXT NOT NULL,
    "version_id" TEXT NOT NULL,
    "image_path" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewed_at" TIMESTAMP(3),
    "reviewed_by" TEXT,

    CONSTRAINT "visual_detector_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "visual_detector_runs_tenant_id_status_idx" ON "visual_detector_runs"("tenant_id", "status");

-- CreateIndex
CREATE INDEX "visual_detector_runs_tenant_id_created_at_idx" ON "visual_detector_runs"("tenant_id", "created_at");

-- CreateIndex
CREATE INDEX "visual_detector_ignore_regions_tenant_id_figma_file_key_fig_idx" ON "visual_detector_ignore_regions"("tenant_id", "figma_file_key", "figma_node_id");

-- CreateIndex
CREATE INDEX "visual_detector_snapshots_tenant_id_figma_file_key_figma_no_idx" ON "visual_detector_snapshots"("tenant_id", "figma_file_key", "figma_node_id");

-- AddForeignKey
ALTER TABLE "visual_detector_runs" ADD CONSTRAINT "visual_detector_runs_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "visual_detector_ignore_regions" ADD CONSTRAINT "visual_detector_ignore_regions_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "visual_detector_snapshots" ADD CONSTRAINT "visual_detector_snapshots_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
