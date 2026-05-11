-- DropIndex
DROP INDEX "pipeline_agents_pipeline_id_agent_id_key";

-- AlterTable
ALTER TABLE "pipeline_agents" ADD COLUMN "agent_code" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "pipeline_agents_pipeline_id_position_key" ON "pipeline_agents"("pipeline_id", "position");
