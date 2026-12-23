CREATE TABLE IF NOT EXISTS admin_activity_logs (
    id BIGSERIAL PRIMARY KEY,
    actor_user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
    action VARCHAR(80) NOT NULL
        CHECK (action IN (
            'ADMIN_LOGIN',
            'ACCOUNT_ACTIVATED',
            'ACCOUNT_DEACTIVATED'
        )),
    target_user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
