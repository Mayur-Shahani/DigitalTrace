const express = require('express');
const crypto = require('node:crypto');
const bcrypt = require('bcrypt');

const db = require('../config/db');
const { sendPasswordResetOtp } = require('../services/emailService');

const {
    forgotPasswordLimiter,
    verifyResetOtpLimiter,
    resetPasswordLimiter
} = require('../middleware/passwordResetLimiter');

const router = express.Router();

const GENERIC_MESSAGE =
    'If an account exists for this email, password reset instructions will be sent.';

function validatePassword(password) {
    if (password.length < 8) {
        return 'Password must contain at least 8 characters';
    }

    if (!/[A-Z]/.test(password)) {
        return 'Password must contain at least one uppercase letter';
    }

    if (!/[a-z]/.test(password)) {
        return 'Password must contain at least one lowercase letter';
    }

    if (!/[0-9]/.test(password)) {
        return 'Password must contain at least one number';
    }

    return null;
}

function hashOtp(otp) {
    const secret = process.env.JWT_SECRET;

    if (typeof secret !== 'string' || !secret.trim()) {
        throw new Error('Password reset configuration is incomplete.');
    }

    return crypto
        .createHmac('sha256', secret)
        .update(otp)
        .digest('hex');
}

function hashResetToken(token) {
    return crypto.createHash('sha256').update(token).digest('hex');
}

function hashesMatch(expected, actual) {
    if (
        typeof expected !== 'string' ||
        typeof actual !== 'string' ||
        !/^[a-f0-9]{64}$/i.test(expected) ||
        !/^[a-f0-9]{64}$/i.test(actual)
    ) {
        return false;
    }

    return crypto.timingSafeEqual(
        Buffer.from(expected, 'hex'),
        Buffer.from(actual, 'hex')
    );
}

// Request a password reset OTP.
router.post('/forgot-password', forgotPasswordLimiter, async (req, res) => {
    const email = typeof req.body.email === 'string'
        ? req.body.email.trim().toLowerCase()
        : '';

    if (
        !email ||
        email.length > 150 ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
    ) {
        return res.status(200).json({ message: GENERIC_MESSAGE });
    }

    let client;

    try {
        const userResult = await db.query(
            'SELECT id, email FROM users WHERE LOWER(email) = LOWER($1) AND is_active = TRUE',
            [email]
        );

        if (userResult.rows.length === 0) {
            return res.status(200).json({ message: GENERIC_MESSAGE });
        }

        const user = userResult.rows[0];
        const otp = crypto.randomInt(100000, 1000000).toString();
        const otpHash = hashOtp(otp);

        client = await db.connect();
        await client.query('BEGIN');

        const result = await client.query(
            `INSERT INTO password_reset_otps
                (user_id, otp_hash, expires_at, attempts, last_sent_at,
                 reset_token_hash, reset_expires_at, verified_at)
             VALUES
                ($1, $2, NOW() + INTERVAL '5 minutes', 0, NOW(),
                 NULL, NULL, NULL)
             ON CONFLICT (user_id)
             DO UPDATE SET
                otp_hash = EXCLUDED.otp_hash,
                expires_at = EXCLUDED.expires_at,
                attempts = 0,
                last_sent_at = NOW(),
                reset_token_hash = NULL,
                reset_expires_at = NULL,
                verified_at = NULL,
                updated_at = NOW()
             WHERE password_reset_otps.last_sent_at
                   <= NOW() - INTERVAL '60 seconds'
             RETURNING user_id`,
            [user.id, otpHash]
        );

        await client.query('COMMIT');
        client.release();
        client = null;

        if (result.rows.length > 0) {
            try {
                await sendPasswordResetOtp({
                    to: user.email,
                    otp
                });
            } catch (emailError) {
                console.error('Password reset email delivery failed.');

                await db.query(
                    `UPDATE password_reset_otps
                     SET otp_hash = NULL,
                         expires_at = NULL,
                         updated_at = NOW()
                     WHERE user_id = $1 AND otp_hash = $2`,
                    [user.id, otpHash]
                );
            }
        }

        return res.status(200).json({ message: GENERIC_MESSAGE });

    } catch (error) {
        if (client) {
            try {
                await client.query('ROLLBACK');
            } catch (_) {
                // Preserve the original error.
            }
        }

        console.error('Forgot password error:', error.message);

        return res.status(500).json({
            message: 'Unable to process password reset request.'
        });

    } finally {
        if (client) client.release();
    }
});

// Verify the six-digit OTP and issue a short-lived reset token.
router.post('/verify-reset-otp', verifyResetOtpLimiter, async (req, res) => {
    const { email, otp } = req.body;

    if (
        typeof email !== 'string' ||
        typeof otp !== 'string' ||
        !email.trim() ||
        !/^\d{6}$/.test(otp)
    ) {
        return res.status(400).json({
            message: 'Invalid or expired verification code.'
        });
    }

    let client;

    try {
        const normalizedEmail = email.trim().toLowerCase();
        const otpHash = hashOtp(otp);

        client = await db.connect();
        await client.query('BEGIN');

        const result = await client.query(
            `SELECT pr.user_id, pr.otp_hash, pr.expires_at, pr.attempts
             FROM password_reset_otps pr
             INNER JOIN users u ON u.id = pr.user_id
             WHERE LOWER(u.email) = LOWER($1)
             FOR UPDATE OF pr`,
            [normalizedEmail]
        );

        if (result.rows.length === 0) {
            await client.query('ROLLBACK');

            return res.status(400).json({
                message: 'Invalid or expired verification code.'
            });
        }

        const record = result.rows[0];
        const expiry = new Date(record.expires_at).getTime();

        if (
            !record.otp_hash ||
            !Number.isFinite(expiry) ||
            expiry <= Date.now() ||
            Number(record.attempts) >= 5
        ) {
            await client.query('ROLLBACK');

            return res.status(400).json({
                message: 'Invalid or expired verification code.'
            });
        }

        if (!hashesMatch(String(record.otp_hash).trim(), otpHash)) {
            const nextAttempts = Number(record.attempts) + 1;

            await client.query(
                `UPDATE password_reset_otps
                 SET attempts = $1,
                     otp_hash = CASE WHEN $1 >= 5 THEN NULL ELSE otp_hash END,
                     expires_at = CASE WHEN $1 >= 5 THEN NULL ELSE expires_at END,
                     updated_at = NOW()
                 WHERE user_id = $2`,
                [nextAttempts, record.user_id]
            );

            await client.query('COMMIT');

            return res.status(400).json({
                message: 'Invalid or expired verification code.'
            });
        }

        const resetToken = crypto.randomBytes(32).toString('hex');
        const resetTokenHash = hashResetToken(resetToken);

        await client.query(
            `UPDATE password_reset_otps
             SET otp_hash = NULL,
                 expires_at = NULL,
                 attempts = 0,
                 reset_token_hash = $1,
                 reset_expires_at = NOW() + INTERVAL '10 minutes',
                 verified_at = NOW(),
                 updated_at = NOW()
             WHERE user_id = $2`,
            [resetTokenHash, record.user_id]
        );

        await client.query('COMMIT');

        return res.status(200).json({
            message: 'Verification successful.',
            resetToken
        });

    } catch (error) {
        if (client) {
            try {
                await client.query('ROLLBACK');
            } catch (_) {
                // Preserve the original error.
            }
        }

        console.error('OTP verification error:', error.message);

        return res.status(500).json({
            message: 'Unable to verify the code.'
        });

    } finally {
        if (client) client.release();
    }
});

// Reset the password using the server-issued reset token.
router.post('/reset-password', resetPasswordLimiter, async (req, res) => {
    const { resetToken, password, confirmPassword } = req.body;

    if (
        typeof resetToken !== 'string' ||
        !/^[a-f0-9]{64}$/i.test(resetToken) ||
        typeof password !== 'string' ||
        typeof confirmPassword !== 'string'
    ) {
        return res.status(400).json({
            message: 'Invalid password reset request.'
        });
    }

    if (password !== confirmPassword) {
        return res.status(400).json({
            message: 'Passwords do not match.'
        });
    }

    const passwordError = validatePassword(password);

    if (passwordError) {
        return res.status(400).json({ message: passwordError });
    }

    let client;

    try {
        const resetTokenHash = hashResetToken(resetToken);
        const hashedPassword = await bcrypt.hash(password, 10);

        client = await db.connect();
        await client.query('BEGIN');

        const result = await client.query(
            `SELECT user_id
             FROM password_reset_otps
             WHERE reset_token_hash = $1
               AND reset_expires_at > NOW()
             FOR UPDATE`,
            [resetTokenHash]
        );

        if (result.rows.length === 0) {
            await client.query('ROLLBACK');

            return res.status(400).json({
                message: 'Invalid or expired password reset session.'
            });
        }

        const userId = result.rows[0].user_id;

        const userUpdate = await client.query(
            `UPDATE users
             SET password = $1,
                 token_version = token_version + 1
             WHERE id = $2 AND is_active = TRUE
             RETURNING id`,
            [hashedPassword, userId]
        );

        if (userUpdate.rows.length === 0) {
            await client.query('ROLLBACK');

            return res.status(400).json({
                message: 'Invalid or expired password reset session.'
            });
        }

        await client.query(
            `UPDATE password_reset_otps
             SET otp_hash = NULL,
                 expires_at = NULL,
                 attempts = 0,
                 reset_token_hash = NULL,
                 reset_expires_at = NULL,
                 verified_at = NULL,
                 updated_at = NOW()
             WHERE user_id = $1`,
            [userId]
        );

        await client.query('COMMIT');

        return res.status(200).json({
            message: 'Password reset successful. Please log in with your new password.'
        });

    } catch (error) {
        if (client) {
            try {
                await client.query('ROLLBACK');
            } catch (_) {
                // Preserve the original error.
            }
        }

        console.error('Password reset error:', error.message);

        return res.status(500).json({
            message: 'Unable to reset password.'
        });

    } finally {
        if (client) client.release();
    }
});

module.exports = router;
