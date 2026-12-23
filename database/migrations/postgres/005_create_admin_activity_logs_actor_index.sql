CREATE INDEX IF NOT EXISTS idx_admin_activity_logs_actor_created
    ON admin_activity_logs (actor_user_id, created_at DESC);
