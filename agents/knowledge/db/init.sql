-- ZenseAI.QI Knowledge Base - Database Initialization
-- This script runs automatically when PostgreSQL container starts

-- Enable required extensions
CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- Create enum types
CREATE TYPE agent_source AS ENUM (
    'deepspeci',
    'casegeni',
    'secure_xi',
    'game_xi',
    'perf_xi',
    'accessibility',
    'autoplaypilot',
    'manual'
);

CREATE TYPE content_type AS ENUM (
    'requirement',
    'user_story',
    'acceptance_criteria',
    'feature',
    'test_case',
    'test_scenario',
    'test_data',
    'security_finding',
    'vulnerability',
    'remediation',
    'performance_baseline',
    'load_profile',
    'accessibility_issue',
    'game_scenario',
    'edge_case',
    'domain_knowledge',
    'standard',
    'template',
    'documentation',
    'other'
);

CREATE TYPE connector_type AS ENUM (
    'jira',
    'confluence',
    'github',
    'azure_search',
    'file_upload',
    'url_crawl',
    'agent_output'
);

CREATE TYPE relationship_type AS ENUM (
    'derives_from',
    'tests',
    'secures',
    'conflicts_with',
    'duplicates',
    'references',
    'mitigates',
    'parent_of',
    'child_of'
);

CREATE TYPE sync_status AS ENUM (
    'idle',
    'syncing',
    'success',
    'partial',
    'failed'
);

CREATE TYPE insight_type AS ENUM (
    'requirement_gap',
    'coverage_gap',
    'security_vulnerability',
    'performance_bottleneck',
    'accessibility_violation',
    'duplicate_detection',
    'compliance_issue',
    'recommendation'
);

CREATE TYPE severity AS ENUM (
    'critical',
    'high',
    'medium',
    'low',
    'info'
);

-- Projects table
CREATE TABLE IF NOT EXISTS projects (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    external_id VARCHAR(255) UNIQUE NOT NULL,
    name VARCHAR(500) NOT NULL,
    description TEXT,
    domain VARCHAR(255),
    metadata JSONB DEFAULT '{}',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Data sources table
CREATE TABLE IF NOT EXISTS data_sources (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    project_id UUID REFERENCES projects(id) ON DELETE CASCADE,
    name VARCHAR(500) NOT NULL,
    connector_type connector_type NOT NULL,
    connection_config JSONB DEFAULT '{}',  -- Encrypted in application layer
    sync_config JSONB DEFAULT '{}',
    is_active BOOLEAN DEFAULT true,
    last_sync_at TIMESTAMP WITH TIME ZONE,
    sync_status sync_status DEFAULT 'idle',
    sync_cursor JSONB DEFAULT '{}',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Knowledge items table (main content)
CREATE TABLE IF NOT EXISTS knowledge_items (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    project_id UUID REFERENCES projects(id) ON DELETE CASCADE,
    data_source_id UUID REFERENCES data_sources(id) ON DELETE SET NULL,
    agent_source agent_source NOT NULL,
    content_type content_type NOT NULL,
    title VARCHAR(1000) NOT NULL,
    content TEXT NOT NULL,
    content_hash VARCHAR(64),  -- SHA-256 for deduplication
    embedding vector(3072),  -- 3072 dims: Azure text-embedding-3-large / Google gemini-embedding-2
    external_id VARCHAR(500),  -- ID from source system (JIRA-123, etc.)
    external_url TEXT,
    version INTEGER DEFAULT 1,
    metadata JSONB DEFAULT '{}',
    tsv tsvector,  -- Full-text search vector
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    last_synced_at TIMESTAMP WITH TIME ZONE
);

-- Knowledge relationships table
CREATE TABLE IF NOT EXISTS knowledge_relationships (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    source_item_id UUID REFERENCES knowledge_items(id) ON DELETE CASCADE,
    target_item_id UUID REFERENCES knowledge_items(id) ON DELETE CASCADE,
    relationship_type relationship_type NOT NULL,
    confidence_score FLOAT DEFAULT 1.0,
    metadata JSONB DEFAULT '{}',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    UNIQUE(source_item_id, target_item_id, relationship_type)
);

-- Sync history table
CREATE TABLE IF NOT EXISTS sync_history (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    data_source_id UUID REFERENCES data_sources(id) ON DELETE CASCADE,
    started_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    completed_at TIMESTAMP WITH TIME ZONE,
    status sync_status NOT NULL,
    items_synced INTEGER DEFAULT 0,
    items_added INTEGER DEFAULT 0,
    items_updated INTEGER DEFAULT 0,
    items_deleted INTEGER DEFAULT 0,
    error_message TEXT,
    sync_cursor JSONB DEFAULT '{}'
);

-- Pipeline runs table
CREATE TABLE IF NOT EXISTS pipeline_runs (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    project_id UUID REFERENCES projects(id) ON DELETE CASCADE,
    pipeline_config JSONB NOT NULL,
    started_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    completed_at TIMESTAMP WITH TIME ZONE,
    status VARCHAR(50) DEFAULT 'running',
    agent_outputs JSONB DEFAULT '{}',
    metadata JSONB DEFAULT '{}'
);

-- Specialized insights table
CREATE TABLE IF NOT EXISTS specialized_insights (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    project_id UUID REFERENCES projects(id) ON DELETE CASCADE,
    agent_source agent_source,
    insight_type insight_type NOT NULL,
    severity severity DEFAULT 'info',
    title VARCHAR(1000) NOT NULL,
    description TEXT,
    related_items JSONB DEFAULT '[]',  -- Array of knowledge_item IDs
    recommendation TEXT,
    is_resolved BOOLEAN DEFAULT false,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    resolved_at TIMESTAMP WITH TIME ZONE
);

-- Create indexes for performance

-- Vector similarity search (HNSW index for fast approximate nearest neighbor)
CREATE INDEX IF NOT EXISTS idx_knowledge_items_embedding 
ON knowledge_items USING hnsw (embedding vector_cosine_ops)
WITH (m = 16, ef_construction = 64);

-- Full-text search index
CREATE INDEX IF NOT EXISTS idx_knowledge_items_tsv 
ON knowledge_items USING gin(tsv);

-- Trigram index for fuzzy matching
CREATE INDEX IF NOT EXISTS idx_knowledge_items_title_trgm 
ON knowledge_items USING gin(title gin_trgm_ops);

-- B-tree indexes for filtering
CREATE INDEX IF NOT EXISTS idx_knowledge_items_project 
ON knowledge_items(project_id);

CREATE INDEX IF NOT EXISTS idx_knowledge_items_agent_source 
ON knowledge_items(agent_source);

CREATE INDEX IF NOT EXISTS idx_knowledge_items_content_type 
ON knowledge_items(content_type);

CREATE INDEX IF NOT EXISTS idx_knowledge_items_external_id 
ON knowledge_items(external_id);

CREATE INDEX IF NOT EXISTS idx_knowledge_items_content_hash 
ON knowledge_items(content_hash);

CREATE INDEX IF NOT EXISTS idx_data_sources_project 
ON data_sources(project_id);

CREATE INDEX IF NOT EXISTS idx_relationships_source 
ON knowledge_relationships(source_item_id);

CREATE INDEX IF NOT EXISTS idx_relationships_target 
ON knowledge_relationships(target_item_id);

CREATE INDEX IF NOT EXISTS idx_insights_project 
ON specialized_insights(project_id);

-- Trigger to auto-update tsv column
CREATE OR REPLACE FUNCTION update_tsv() RETURNS trigger AS $$
BEGIN
    NEW.tsv := setweight(to_tsvector('english', COALESCE(NEW.title, '')), 'A') ||
               setweight(to_tsvector('english', COALESCE(NEW.content, '')), 'B');
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER tsv_update_trigger
BEFORE INSERT OR UPDATE ON knowledge_items
FOR EACH ROW EXECUTE FUNCTION update_tsv();

-- Trigger to auto-update updated_at
CREATE OR REPLACE FUNCTION update_updated_at() RETURNS trigger AS $$
BEGIN
    NEW.updated_at := NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER updated_at_trigger
BEFORE UPDATE ON projects
FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TRIGGER updated_at_trigger
BEFORE UPDATE ON data_sources
FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TRIGGER updated_at_trigger
BEFORE UPDATE ON knowledge_items
FOR EACH ROW EXECUTE FUNCTION update_updated_at();

-- Insert default global project for standards/templates
INSERT INTO projects (external_id, name, description, domain)
VALUES ('global', 'Global Knowledge', 'Shared standards, templates, and best practices', 'global')
ON CONFLICT (external_id) DO NOTHING;

-- Grant permissions (adjust as needed for production)
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO zenseai;
GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO zenseai;
