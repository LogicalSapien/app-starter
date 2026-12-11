-- Prompt Management System
-- Versioned prompt templates with A/B testing, usage tracking, and approval workflow

CREATE TABLE IF NOT EXISTS prompt_templates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(200) NOT NULL,
  version INT NOT NULL DEFAULT 1,
  content TEXT NOT NULL,
  description TEXT,
  label VARCHAR(50) NOT NULL DEFAULT 'draft',
  is_active BOOLEAN NOT NULL DEFAULT true,
  ab_weight INT NOT NULL DEFAULT 100,
  usage_count INT NOT NULL DEFAULT 0,
  misc_info JSONB,
  review_status VARCHAR(30) DEFAULT 'none',
  approved_by UUID,
  approved_at TIMESTAMPTZ,
  review_notes TEXT,
  created_by UUID,
  updated_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(name, version)
);

CREATE INDEX IF NOT EXISTS idx_pt_name_label ON prompt_templates(name, label);
CREATE INDEX IF NOT EXISTS idx_pt_name_active ON prompt_templates(name, is_active);
CREATE INDEX IF NOT EXISTS idx_pt_created_at ON prompt_templates(created_at);
CREATE INDEX IF NOT EXISTS idx_pt_review_status ON prompt_templates(review_status);

-- Usage tracking table (replaces static usage_count for dynamic analytics)
CREATE TABLE IF NOT EXISTS prompt_template_usages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  template_id UUID NOT NULL REFERENCES prompt_templates(id) ON DELETE CASCADE,
  job_id UUID,
  agent_name VARCHAR(50) NOT NULL,
  prompt_role VARCHAR(50) NOT NULL DEFAULT 'system',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ptu_template_id ON prompt_template_usages(template_id);
CREATE INDEX IF NOT EXISTS idx_ptu_job_id ON prompt_template_usages(job_id);
CREATE INDEX IF NOT EXISTS idx_ptu_created_at ON prompt_template_usages(created_at);
CREATE INDEX IF NOT EXISTS idx_ptu_template_created ON prompt_template_usages(template_id, created_at);

-- Seed prompt management permissions
INSERT INTO permissions (id, name, description, resource, action, created_at)
VALUES
  (gen_random_uuid(), 'prompt_template:read', 'View prompt templates', 'prompt_template', 'READ', NOW()),
  (gen_random_uuid(), 'prompt_template:create', 'Create prompt templates', 'prompt_template', 'CREATE', NOW()),
  (gen_random_uuid(), 'prompt_template:update', 'Update prompt templates', 'prompt_template', 'UPDATE', NOW()),
  (gen_random_uuid(), 'prompt_template:delete', 'Delete prompt templates', 'prompt_template', 'DELETE', NOW())
ON CONFLICT (name) DO NOTHING;
