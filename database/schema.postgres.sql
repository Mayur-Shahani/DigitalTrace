-- ============================================================
--  DigitalTrace - Browser History Analyzer
--  PostgreSQL schema (Neon compatible)
--
--  Apply with:
--    npm run db:migrate
--
--  The script is idempotent and never drops existing data.
-- ============================================================

-- ------------------------------------------------------------
-- Users
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS users (
    id            BIGSERIAL PRIMARY KEY,
    name          VARCHAR(100) NOT NULL,
    email         VARCHAR(150) NOT NULL,
    password      VARCHAR(255) NOT NULL,
    role          VARCHAR(20) NOT NULL DEFAULT 'USER',
    is_active     BOOLEAN NOT NULL DEFAULT TRUE,
    token_version  INTEGER NOT NULL DEFAULT 0,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT users_role_check CHECK (role IN ('USER', 'ADMIN'))
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_users_email
    ON users (LOWER(email));

-- ------------------------------------------------------------
-- Website categories
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS website_categories (
    id            SERIAL PRIMARY KEY,
    category_name VARCHAR(50) NOT NULL UNIQUE
);

-- ------------------------------------------------------------
-- Domains (hostname level, e.g. github.com)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS domains (
    id          BIGSERIAL PRIMARY KEY,
    hostname    VARCHAR(255) NOT NULL UNIQUE,
    category_id INTEGER REFERENCES website_categories (id) ON DELETE SET NULL
);

-- ------------------------------------------------------------
-- One row per uploaded CSV file
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS uploaded_files (
    id              BIGSERIAL PRIMARY KEY,
    user_id         BIGINT       NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    file_name       VARCHAR(255) NOT NULL,
    file_type       VARCHAR(20)  NOT NULL DEFAULT 'csv',
    upload_date     TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    status          VARCHAR(20)  NOT NULL DEFAULT 'Completed',
    row_count       INTEGER      NOT NULL DEFAULT 0,
    visit_count     BIGINT       NOT NULL DEFAULT 0,
    duplicate_count INTEGER      NOT NULL DEFAULT 0,
    import_format   VARCHAR(20)  NOT NULL DEFAULT 'legacy_aggregate'
        CHECK (import_format IN ('visit_event', 'legacy_aggregate', 'mixed')),
    visit_event_count INTEGER    NOT NULL DEFAULT 0,
    legacy_aggregate_count INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_uploaded_files_user
    ON uploaded_files (user_id, upload_date DESC);

-- ------------------------------------------------------------
-- Browser history rows
--   visit_time is TIMESTAMP (no timezone) so exported wall-clock
--   times are preserved exactly as they appeared in the CSV.
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS browser_history (
    id           BIGSERIAL PRIMARY KEY,
    upload_id    BIGINT      NOT NULL REFERENCES uploaded_files (id) ON DELETE CASCADE,
    user_id      BIGINT      NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    domain_id    BIGINT      REFERENCES domains (id) ON DELETE SET NULL,
    website_url  TEXT        NOT NULL,
    page_title   TEXT,
    visit_time   TIMESTAMP   NOT NULL,
    visit_count  INTEGER     NOT NULL DEFAULT 1 CHECK (visit_count > 0),
    record_type  VARCHAR(20) NOT NULL DEFAULT 'legacy_aggregate'
        CHECK (record_type IN ('visit_event', 'legacy_aggregate')),
    source_visit_id TEXT,
    referring_visit_id TEXT,
    transition   VARCHAR(64),
    dedupe_key   TEXT,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (record_type <> 'visit_event' OR visit_count = 1)
);

-- Safe upgrades when this schema is re-applied to an existing database
-- before numbered migrations run.
ALTER TABLE browser_history
    ADD COLUMN IF NOT EXISTS record_type VARCHAR(20) NOT NULL DEFAULT 'legacy_aggregate',
    ADD COLUMN IF NOT EXISTS source_visit_id TEXT,
    ADD COLUMN IF NOT EXISTS referring_visit_id TEXT,
    ADD COLUMN IF NOT EXISTS transition VARCHAR(64),
    ADD COLUMN IF NOT EXISTS dedupe_key TEXT;
ALTER TABLE uploaded_files
    ADD COLUMN IF NOT EXISTS import_format VARCHAR(20) NOT NULL DEFAULT 'legacy_aggregate',
    ADD COLUMN IF NOT EXISTS visit_event_count INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS legacy_aggregate_count INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_history_user_time
    ON browser_history (user_id, visit_time DESC);

CREATE INDEX IF NOT EXISTS idx_history_upload
    ON browser_history (upload_id);

CREATE INDEX IF NOT EXISTS idx_history_domain
    ON browser_history (domain_id);

-- Duplicate suppression is per user. Individual events dedupe by the
-- Chrome visit_id when present, so two genuine visits to one URL in the
-- same second can both be stored. Legacy aggregates dedupe by URL and
-- their single recorded timestamp.
CREATE UNIQUE INDEX IF NOT EXISTS uq_history_user_dedupe_key
    ON browser_history (user_id, dedupe_key)
    WHERE dedupe_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_history_user_record_type_time
    ON browser_history (user_id, record_type, visit_time DESC);

-- ------------------------------------------------------------
-- Seed categories (must match backend/services/categoryService.js)
-- ------------------------------------------------------------
INSERT INTO website_categories (category_name) VALUES
    ('Technology'),
    ('Entertainment'),
    ('Education'),
    ('Social Media'),
    ('Shopping'),
    ('News'),
    ('Productivity'),
    ('Other')
ON CONFLICT (category_name) DO NOTHING;
-- ------------------------------------------------------------
-- Maintenance announcements
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS maintenance_announcements (
    id BIGSERIAL PRIMARY KEY,
    title VARCHAR(150) NOT NULL,
    message VARCHAR(2000) NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'draft'
        CHECK (status IN ('draft', 'published', 'inactive')),
    created_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    published_at TIMESTAMPTZ
);
