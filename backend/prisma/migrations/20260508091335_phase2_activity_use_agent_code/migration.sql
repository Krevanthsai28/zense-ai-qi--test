/*
  Warnings:

  - You are about to drop the column `agent_id` on the `project_activities` table. All the data in the column will be lost.

*/
-- AlterTable
ALTER TABLE "project_activities" DROP COLUMN "agent_id",
ADD COLUMN     "agent_code" TEXT;
