-- CreateTable
CREATE TABLE IF NOT EXISTS "kb_connectors" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "source_config_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "connector_type" TEXT NOT NULL,
    "is_enabled" BOOLEAN NOT NULL DEFAULT true,
    "connector_config" JSONB,
    "last_sync_at" TIMESTAMP(3),
    "last_sync_status" TEXT,
    "last_sync_error_msg" TEXT,
    "created_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "kb_connectors_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "kb_connectors_tenant_id_idx" ON "kb_connectors"("tenant_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "kb_connectors_source_config_id_idx" ON "kb_connectors"("source_config_id");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "kb_connectors_tenant_id_source_config_id_connector_type_key" ON "kb_connectors"("tenant_id", "source_config_id", "connector_type");

-- AddForeignKey
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'kb_connectors_tenant_id_fkey'
    ) THEN
        ALTER TABLE "kb_connectors"
            ADD CONSTRAINT "kb_connectors_tenant_id_fkey"
            FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

-- AddForeignKey
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'kb_connectors_source_config_id_fkey'
    ) THEN
        ALTER TABLE "kb_connectors"
            ADD CONSTRAINT "kb_connectors_source_config_id_fkey"
            FOREIGN KEY ("source_config_id") REFERENCES "tenant_source_configs"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

-- AddForeignKey
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'kb_connectors_created_by_fkey'
    ) THEN
        ALTER TABLE "kb_connectors"
            ADD CONSTRAINT "kb_connectors_created_by_fkey"
            FOREIGN KEY ("created_by") REFERENCES "users"("id")
            ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
END $$;
