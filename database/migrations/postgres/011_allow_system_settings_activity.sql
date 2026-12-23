ALTER TABLE admin_activity_logs
    DROP CONSTRAINT IF EXISTS admin_activity_logs_action_check;

ALTER TABLE admin_activity_logs
    ADD CONSTRAINT admin_activity_logs_action_check
    CHECK (action IN (
        'ADMIN_LOGIN',
        'ACCOUNT_ACTIVATED',
        'ACCOUNT_DEACTIVATED',
        'SYSTEM_SETTINGS_UPDATED'
    ));