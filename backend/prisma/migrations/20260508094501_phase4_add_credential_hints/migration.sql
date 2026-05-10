/*
  Warnings:

  - Added the required column `api_key_hint` to the `tenant_llm_configs` table without a default value. This is not possible if the table is not empty.
  - Added the required column `api_token_hint` to the `tenant_source_configs` table without a default value. This is not possible if the table is not empty.

*/
-- AlterTable
ALTER TABLE "tenant_llm_configs" ADD COLUMN     "api_key_hint" TEXT NOT NULL;

-- AlterTable
ALTER TABLE "tenant_source_configs" ADD COLUMN     "api_token_hint" TEXT NOT NULL;
