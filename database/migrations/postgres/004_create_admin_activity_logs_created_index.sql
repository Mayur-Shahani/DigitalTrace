CREATE INDEX IF NOT EXISTS idx_admin_activity_logs_created_at
    ON admin_activity_logs (created_at DESC, id DESC);
