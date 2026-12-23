-- Individual visit-event support (non-destructive).
-- Existing rows are preserved and explicitly marked legacy_aggregate:
-- their single timestamp may be last_visit_time for visit_count visits,
-- so they must never be presented as verified individual visits.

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

UPDATE browser_history
SET record_type = 'legacy_aggregate',
    dedupe_key = md5(
        'legacy_aggregate:' || website_url || '|' ||
        to_char(visit_time, 'YYYY-MM-DD HH24:MI:SS')
    )
WHERE dedupe_key IS NULL;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'browser_history_record_type_check'
    ) THEN
        ALTER TABLE browser_history
            ADD CONSTRAINT browser_history_record_type_check
            CHECK (record_type IN ('visit_event', 'legacy_aggregate'));
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'browser_history_visit_event_count_check'
    ) THEN
        ALTER TABLE browser_history
            ADD CONSTRAINT browser_history_visit_event_count_check
            CHECK (record_type <> 'visit_event' OR visit_count = 1);
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'uploaded_files_import_format_check'
    ) THEN
        ALTER TABLE uploaded_files
            ADD CONSTRAINT uploaded_files_import_format_check
            CHECK (import_format IN ('visit_event', 'legacy_aggregate', 'mixed'));
    END IF;
END $$;

-- The old URL+second uniqueness would discard genuine same-second
-- individual visits with different Chrome visit_ids. Replacing this
-- index does not delete or modify any history rows.
DROP INDEX IF EXISTS uq_history_user_url_time;

CREATE UNIQUE INDEX IF NOT EXISTS uq_history_user_dedupe_key
    ON browser_history (user_id, dedupe_key)
    WHERE dedupe_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_history_user_record_type_time
    ON browser_history (user_id, record_type, visit_time DESC);
