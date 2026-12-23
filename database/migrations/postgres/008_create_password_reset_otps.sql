CREATE TABLE IF NOT EXISTS password_reset_otps (
    id BIGSERIAL PRIMARY KEY,
    user_id BIGINT NOT NULL UNIQUE
        REFERENCES users(id) ON DELETE CASCADE,

    otp_hash CHAR(64),
    expires_at TIMESTAMPTZ,

    attempts SMALLINT NOT NULL DEFAULT 0
        CHECK (attempts >= 0 AND attempts <= 5),

    last_sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    reset_token_hash CHAR(64),
    reset_expires_at TIMESTAMPTZ,
    verified_at TIMESTAMPTZ,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT password_reset_otp_expiry_pair
        CHECK ((otp_hash IS NULL) = (expires_at IS NULL)),

    CONSTRAINT password_reset_token_expiry_pair
        CHECK ((reset_token_hash IS NULL) = (reset_expires_at IS NULL))
);

CREATE INDEX IF NOT EXISTS idx_password_reset_otps_expiry
    ON password_reset_otps (expires_at)
    WHERE otp_hash IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_password_reset_otps_token_expiry
    ON password_reset_otps (reset_expires_at)
    WHERE reset_token_hash IS NOT NULL;
