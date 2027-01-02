-- Content Studio Hybrid OS (V4) — Async Pack Generation Jobs & Shareable Client Portal Migration
-- Compatible with PostgreSQL 14+ and Supabase PostgreSQL.

CREATE TABLE IF NOT EXISTS generation_jobs (
  id                  TEXT PRIMARY KEY,
  client_id           TEXT,
  tier                TEXT NOT NULL CHECK (tier IN ('STARTER', 'PRO')),
  market_mode         TEXT NOT NULL CHECK (market_mode IN ('INDIA', 'GLOBAL')),
  language_style      TEXT NOT NULL DEFAULT 'english_us',
  status              TEXT NOT NULL DEFAULT 'queued'
                        CHECK (status IN ('queued', 'scraping', 'generating', 'validating', 'rendering', 'completed', 'failed')),
  progress_percent    INTEGER NOT NULL DEFAULT 0 CHECK (progress_percent >= 0 AND progress_percent <= 100),
  current_step        TEXT NOT NULL DEFAULT 'Queued for async execution',
  brand_profile_json  JSONB NOT NULL DEFAULT '{}'::jsonb,
  competitor_json     JSONB NOT NULL DEFAULT '[]'::jsonb,
  pack_content_json   JSONB,
  qa_report_json      JSONB,
  pdf_url             TEXT,
  sample_pdf_url      TEXT,
  share_token         TEXT NOT NULL UNIQUE,
  notify_email        TEXT,
  error_log           TEXT DEFAULT '',
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at        TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_generation_jobs_share_token ON generation_jobs (share_token);
CREATE INDEX IF NOT EXISTS idx_generation_jobs_status ON generation_jobs (status);
CREATE INDEX IF NOT EXISTS idx_generation_jobs_created_at ON generation_jobs (created_at DESC);

CREATE OR REPLACE FUNCTION set_generation_jobs_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_generation_jobs_updated_at ON generation_jobs;
CREATE TRIGGER trg_generation_jobs_updated_at
  BEFORE UPDATE ON generation_jobs
  FOR EACH ROW
  EXECUTE FUNCTION set_generation_jobs_updated_at();
