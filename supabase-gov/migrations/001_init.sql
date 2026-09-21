-- Enable pgcrypto for UUIDs
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. ORGANIZATIONS TABLE
CREATE TABLE organizations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    short_name TEXT,
    website TEXT,
    state TEXT,
    type TEXT CHECK (type IN ('central', 'state', 'psu', 'bank', 'defence', 'other')) NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 2. SOURCES TABLE
CREATE TABLE sources (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    organization_id UUID REFERENCES organizations(id) ON DELETE CASCADE,
    listing_url TEXT NOT NULL,
    parser_key TEXT NOT NULL,
    allowed_domains TEXT[] NOT NULL,
    is_active BOOLEAN DEFAULT true,
    check_interval_minutes INTEGER DEFAULT 360,
    last_success_at TIMESTAMPTZ,
    last_checked_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 3. JOB POSTINGS TABLE
CREATE TABLE job_postings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID REFERENCES organizations(id) ON DELETE CASCADE,
    source_id UUID REFERENCES sources(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    slug TEXT UNIQUE NOT NULL,
    total_vacancies INTEGER,
    notification_date DATE,
    application_start DATE,
    application_end DATE,
    fee JSONB,
    eligibility JSONB,
    posts JSONB,
    official_url TEXT NOT NULL,
    notification_url TEXT,
    apply_url TEXT,
    status TEXT CHECK (status IN ('draft', 'needs_review', 'published', 'expired')) DEFAULT 'needs_review' NOT NULL,
    source_hash TEXT UNIQUE NOT NULL,
    extracted_json JSONB,
    confidence NUMERIC,
    review_reason TEXT,
    auto_published BOOLEAN DEFAULT false,
    first_seen_at TIMESTAMPTZ DEFAULT NOW(),
    last_verified_at TIMESTAMPTZ DEFAULT NOW(),
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 4. INGESTION RUNS TABLE
CREATE TABLE ingestion_runs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    source_id UUID REFERENCES sources(id) ON DELETE CASCADE,
    started_at TIMESTAMPTZ DEFAULT NOW(),
    finished_at TIMESTAMPTZ,
    status TEXT CHECK (status IN ('success', 'partial', 'failed')) NOT NULL,
    items_found INTEGER DEFAULT 0,
    items_new INTEGER DEFAULT 0,
    items_updated INTEGER DEFAULT 0,
    items_failed INTEGER DEFAULT 0,
    error_text TEXT
);

-- 5. JOB CHANGES TABLE
CREATE TABLE job_changes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    job_id UUID REFERENCES job_postings(id) ON DELETE CASCADE,
    changed_at TIMESTAMPTZ DEFAULT NOW(),
    field TEXT NOT NULL,
    old_value TEXT,
    new_value TEXT
);

-- INDEXES
CREATE INDEX idx_job_postings_status ON job_postings(status);
CREATE INDEX idx_job_postings_organization_id ON job_postings(organization_id);
CREATE INDEX idx_job_postings_slug ON job_postings(slug);
CREATE INDEX idx_sources_is_active ON sources(is_active);

-- TRIGGERS for updated_at
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
   NEW.updated_at = NOW();
   RETURN NEW;
END;
$$ language 'plpgsql';

CREATE TRIGGER update_organizations_modtime
BEFORE UPDATE ON organizations
FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_sources_modtime
BEFORE UPDATE ON sources
FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_job_postings_modtime
BEFORE UPDATE ON job_postings
FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- RLS (Row Level Security)
ALTER TABLE organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE job_postings ENABLE ROW LEVEL SECURITY;
ALTER TABLE ingestion_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE job_changes ENABLE ROW LEVEL SECURITY;

-- Anonymous/Public Users Policies
-- Public users can view published/expired jobs
CREATE POLICY "Public users can view published or expired jobs" 
ON job_postings FOR SELECT 
USING (status IN ('published', 'expired'));

-- Public users can view organizations related to visible jobs (or all organizations)
CREATE POLICY "Public users can view organizations" 
ON organizations FOR SELECT 
USING (true);

-- No public policies for sources, ingestion_runs, or job_changes (Server/Service Role only)
