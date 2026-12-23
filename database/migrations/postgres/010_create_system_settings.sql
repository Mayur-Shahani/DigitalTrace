CREATE TABLE IF NOT EXISTS system_settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    settings JSONB NOT NULL,
    updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO system_settings (id, settings)
VALUES (
    1,
    '{
        "appName": "DigitalTrace",
        "appDescription": "Digital Footprint Analytics",
        "allowRegistrations": true,
        "maxUploadSizeMb": 4,
        "maxUploadRows": 50000,
        "sessionDurationHours": 24,
        "loginAttemptLimit": 5
    }'::jsonb
)
ON CONFLICT (id) DO NOTHING;
