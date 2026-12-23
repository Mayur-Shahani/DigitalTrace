const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const Module = require('node:module');
const path = require('node:path');
const express = require('express');
const { after, before, beforeEach, test } = require('node:test');
const bcrypt = require('bcrypt');

const originalJwtSecret = process.env.JWT_SECRET;
const originalModuleLoad = Module._load;
const TEST_JWT_SECRET = crypto.randomBytes(32).toString('hex');

process.env.JWT_SECRET = TEST_JWT_SECRET;

const users = [
    {
        id: 101,
        email: 'user@example.test',
        is_active: true,
        password: null, token_version: 0
    },
    {
        id: 202,
        email: 'inactive@example.test',
        is_active: false,
        password: null, token_version: 0
    }
];

const resetRecords = new Map();
const calls = [];
const sentEmails = [];

let emailFailure = false;
let pgLoadAttempted = false;
let dbIntercepted = 0;
let emailIntercepted = 0;
let limiterIntercepted = 0;

const passThroughLimiter = (req, res, next) => next();

const mockPasswordResetLimiter = {
    forgotPasswordLimiter: passThroughLimiter,
    verifyResetOtpLimiter: passThroughLimiter,
    resetPasswordLimiter: passThroughLimiter
};

function normalize(sql) {
    return String(sql).replace(/\s+/g, ' ').trim();
}

function result(rows = []) {
    return { rows, rowCount: rows.length };
}

function resetMock() {
    resetRecords.clear();
    calls.length = 0;
    sentEmails.length = 0;
    emailFailure = false;

    for (const user of users) {
        user.password = null; user.token_version = 0;
    }
}

function mockQuery(sql, values = []) {
    const query = normalize(sql);
    calls.push({ sql: query, values: [...values] });

    if (/^SELECT id, email FROM users/i.test(query)) {
        const email = String(values[0]).toLowerCase();

        const user = users.find(
            item => item.email.toLowerCase() === email && item.is_active
        );

        return Promise.resolve(result(
            user ? [{ id: user.id, email: user.email }] : []
        ));
    }

    if (/^UPDATE password_reset_otps SET otp_hash = NULL/i.test(query)) {
        const [userId, otpHash] = values;
        const record = resetRecords.get(Number(userId));

        if (record && record.otp_hash === otpHash) {
            record.otp_hash = null;
            record.expires_at = null;
        }

        return Promise.resolve(result());
    }

    throw new Error(`Unsupported mock DB query: ${query}`);
}

const mockClient = {
    async query(sql, values = []) {
        const query = normalize(sql);
        calls.push({ sql: query, values: [...values] });

        if (query === 'BEGIN' || query === 'COMMIT' || query === 'ROLLBACK') {
            return result();
        }

        if (/^INSERT INTO password_reset_otps/i.test(query)) {
            const [userId, otpHash] = values;
            const id = Number(userId);
            const existing = resetRecords.get(id);

            if (existing) {
                const elapsed = Date.now() - existing.last_sent_at;

                if (elapsed < 60000) {
                    return result();
                }
            }

            resetRecords.set(id, {
                user_id: id,
                otp_hash: otpHash,
                expires_at: new Date(Date.now() + 5 * 60000),
                attempts: 0,
                last_sent_at: Date.now(),
                reset_token_hash: null,
                reset_expires_at: null
            });

            return result([{ user_id: id }]);
        }

        if (/^SELECT pr\.user_id/i.test(query)) {
            const email = String(values[0]).toLowerCase();

            const user = users.find(
                item => item.email.toLowerCase() === email
            );

            const record = user && resetRecords.get(user.id);

            return Promise.resolve(result(
                record ? [{
                    user_id: record.user_id,
                    otp_hash: record.otp_hash,
                    expires_at: record.expires_at,
                    attempts: record.attempts
                }] : []
            ));
        }

        if (/^UPDATE password_reset_otps SET attempts =/i.test(query)) {
            const [attempts, userId] = values;
            const record = resetRecords.get(Number(userId));

            if (record) {
                record.attempts = Number(attempts);

                if (record.attempts >= 5) {
                    record.otp_hash = null;
                    record.expires_at = null;
                }
            }

            return result();
        }

        if (/^UPDATE password_reset_otps SET otp_hash = NULL/i.test(query) && /reset_token_hash = \$1/i.test(query)) {
            const [tokenHash, userId] = values;
            const record = resetRecords.get(Number(userId));

            if (record) {
                record.otp_hash = null;
                record.expires_at = null;
                record.attempts = 0;
                record.reset_token_hash = tokenHash;
                record.reset_expires_at = new Date(Date.now() + 10 * 60000);
            }

            return result();
        }

        if (/^SELECT user_id FROM password_reset_otps/i.test(query)) {
            const tokenHash = values[0];

            const record = [...resetRecords.values()].find(
                item =>
                    item.reset_token_hash === tokenHash &&
                    item.reset_expires_at &&
                    item.reset_expires_at.getTime() > Date.now()
            );

            return result(record ? [{ user_id: record.user_id }] : []);
        }

        if (/^UPDATE users SET password = \$1, token_version = token_version \+ 1 WHERE id = \$2 AND is_active = TRUE RETURNING id$/i.test(query)) {
            const [password, userId] = values;
            const user = users.find(item => item.id === Number(userId));

            if (user && user.is_active) {
                user.password = password;
                user.token_version = Number(user.token_version ?? 0) + 1;
            }

            return result(user && user.is_active ? [{ id: user.id }] : []);
        }

        if (/^UPDATE password_reset_otps SET otp_hash = NULL/i.test(query) && /reset_token_hash = NULL/i.test(query)) {
            const record = resetRecords.get(Number(values[0]));

            if (record) {
                record.otp_hash = null;
                record.expires_at = null;
                record.reset_token_hash = null;
                record.reset_expires_at = null;
            }

            return result();
        }

        throw new Error(`Unsupported mock transaction query: ${query}`);
    },

    release() {}
};

const mockDb = {
    query: mockQuery,

    async connect() {
        return mockClient;
    }
};

const mockEmailService = {
    async sendPasswordResetOtp({ to, otp }) {
        if (emailFailure) {
            throw new Error('Simulated email failure');
        }

        sentEmails.push({ to, otp });
        return { id: 'test-email-id' };
    }
};

const dbModuleFilename = require.resolve('../config/db');
const emailModuleFilename = require.resolve('../services/emailService');
const limiterModuleFilename = require.resolve('../middleware/passwordResetLimiter');

if (require.cache[dbModuleFilename]) {
    throw new Error('Database module already loaded. Test isolation refused.');
}

Module._load = function (request, parent, isMain) {
    if (request === 'pg' || request.startsWith('pg/')) {
        pgLoadAttempted = true;
        throw new Error('PostgreSQL loading is forbidden in these tests.');
    }

    if (parent && parent.filename && request.startsWith('.')) {
        const requestedPath = path.resolve(
            path.dirname(parent.filename),
            request
        ).replace(/\.js$/i, '');

        if (requestedPath === dbModuleFilename.replace(/\.js$/i, '')) {
            dbIntercepted++;
            return mockDb;
        }

        if (requestedPath === emailModuleFilename.replace(/\.js$/i, '')) {
            emailIntercepted++;
            return mockEmailService;
        }

        if (requestedPath === limiterModuleFilename.replace(/\.js$/i, '')) {
            limiterIntercepted++;
            return mockPasswordResetLimiter;
        }
    }

    return originalModuleLoad.call(this, request, parent, isMain);
};

let app;

try {
    const router = require('../routes/passwordResetRoutes');

    app = express();
    app.use(express.json());
    app.use('/api/users', router);
} catch (error) {
    Module._load = originalModuleLoad;
    throw error;
}

if (
    pgLoadAttempted ||
    dbIntercepted < 1 ||
    emailIntercepted < 1 ||
    limiterIntercepted < 1 ||
    require.cache[dbModuleFilename]
) {
    Module._load = originalModuleLoad;
    throw new Error('Password reset dependency isolation failed.');
}

let server;
let baseUrl;

async function request(pathname, body) {
    return fetch(`${baseUrl}/api/users${pathname}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
    });
}

before(async () => {
    server = app.listen(0, '127.0.0.1');

    await new Promise((resolve, reject) => {
        server.once('listening', resolve);
        server.once('error', reject);
    });

    baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
    if (server) {
        await new Promise((resolve, reject) => {
            server.close(error => error ? reject(error) : resolve());
        });
    }

    Module._load = originalModuleLoad;

    if (originalJwtSecret === undefined) {
        delete process.env.JWT_SECRET;
    } else {
        process.env.JWT_SECRET = originalJwtSecret;
    }
});

beforeEach(resetMock);

test('unknown email receives a generic response without sending email', async () => {
    const response = await request('/forgot-password', {
        email: 'unknown@example.test'
    });

    const body = await response.json();

    assert.equal(response.status, 200);
    assert.match(body.message, /If an account exists/);
    assert.equal(sentEmails.length, 0);
});

test('inactive account cannot receive a reset OTP', async () => {
    const response = await request('/forgot-password', {
        email: 'inactive@example.test'
    });

    assert.equal(response.status, 200);
    assert.equal(sentEmails.length, 0);
    assert.equal(resetRecords.size, 0);
});

test('active account receives a six-digit OTP', async () => {
    const response = await request('/forgot-password', {
        email: ' USER@EXAMPLE.TEST '
    });

    assert.equal(response.status, 200);
    assert.equal(sentEmails.length, 1);
    assert.equal(sentEmails[0].to, 'user@example.test');
    assert.match(sentEmails[0].otp, /^\d{6}$/);

    const record = resetRecords.get(101);

    assert.ok(record);
    assert.notEqual(record.otp_hash, sentEmails[0].otp);
    assert.equal(record.attempts, 0);
});

test('invalid email receives a generic response', async () => {
    const response = await request('/forgot-password', {
        email: 'not-an-email'
    });

    assert.equal(response.status, 200);
    assert.equal(sentEmails.length, 0);
});

test('incorrect OTP is rejected and increments attempts', async () => {
    await request('/forgot-password', {
        email: 'user@example.test'
    });

    const response = await request('/verify-reset-otp', {
        email: 'user@example.test',
        otp: '000000'
    });

    assert.equal(response.status, 400);
    assert.equal(resetRecords.get(101).attempts, 1);
});

test('fifth incorrect OTP attempt invalidates the OTP', async () => {
    await request('/forgot-password', {
        email: 'user@example.test'
    });

    for (let attempt = 0; attempt < 5; attempt++) {
        await request('/verify-reset-otp', {
            email: 'user@example.test',
            otp: '000000'
        });
    }

    const record = resetRecords.get(101);

    assert.equal(record.attempts, 5);
    assert.equal(record.otp_hash, null);
    assert.equal(record.expires_at, null);
});

test('correct OTP returns a reset token and consumes the OTP', async () => {
    await request('/forgot-password', {
        email: 'user@example.test'
    });

    const otp = sentEmails[0].otp;

    const response = await request('/verify-reset-otp', {
        email: 'user@example.test',
        otp
    });

    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.message, 'Verification successful.');
    assert.match(body.resetToken, /^[a-f0-9]{64}$/);

    const record = resetRecords.get(101);

    assert.equal(record.otp_hash, null);
    assert.equal(record.reset_token_hash !== null, true);
});

test('expired OTP is rejected', async () => {
    await request('/forgot-password', {
        email: 'user@example.test'
    });

    resetRecords.get(101).expires_at = new Date(Date.now() - 1000);

    const response = await request('/verify-reset-otp', {
        email: 'user@example.test',
        otp: sentEmails[0].otp
    });

    assert.equal(response.status, 400);
});

test('resend cooldown prevents another email', async () => {
    await request('/forgot-password', {
        email: 'user@example.test'
    });

    await request('/forgot-password', {
        email: 'user@example.test'
    });

    assert.equal(sentEmails.length, 1);
});

test('password reset rejects mismatched passwords', async () => {
    const response = await request('/reset-password', {
        resetToken: 'a'.repeat(64),
        password: 'NewPass123',
        confirmPassword: 'DifferentPass123'
    });

    assert.equal(response.status, 400);
    assert.match((await response.json()).message, /do not match/i);
});

test('password reset rejects weak passwords', async () => {
    const response = await request('/reset-password', {
        resetToken: 'a'.repeat(64),
        password: 'weak',
        confirmPassword: 'weak'
    });

    assert.equal(response.status, 400);
    assert.equal(users[0].password, null);
});

test('password reset rejects an invalid reset token', async () => {
    const response = await request('/reset-password', {
        resetToken: 'a'.repeat(64),
        password: 'NewPass123',
        confirmPassword: 'NewPass123'
    });

    assert.equal(response.status, 400);
    assert.equal(users[0].password, null);
});

test('deactivated account cannot reset its password with a valid reset token', async () => {
    await request('/forgot-password', {
        email: 'user@example.test'
    });

    const verifyResponse = await request('/verify-reset-otp', {
        email: 'user@example.test',
        otp: sentEmails[0].otp
    });

    const { resetToken } = await verifyResponse.json();

    const user = users.find(item => item.id === 101);
    user.is_active = false;

    const response = await request('/reset-password', {
        resetToken,
        password: 'NewPass123',
        confirmPassword: 'NewPass123'
    });

    assert.equal(response.status, 400);
    assert.equal(user.password, null);
    assert.equal(user.token_version, 0);

    user.is_active = true;
});
test('valid reset token updates the password and is consumed', async () => {
    await request('/forgot-password', {
        email: 'user@example.test'
    });

    const verifyResponse = await request('/verify-reset-otp', {
        email: 'user@example.test',
        otp: sentEmails[0].otp
    });

    const { resetToken } = await verifyResponse.json();

    const response = await request('/reset-password', {
        resetToken,
        password: 'NewPass123',
        confirmPassword: 'NewPass123'
    });

    assert.equal(response.status, 200);

    const user = users.find(item => item.id === 101);

    assert.ok(user.password);
    assert.notEqual(user.password, 'NewPass123');
    assert.equal(await bcrypt.compare('NewPass123', user.password), true);
    assert.equal(user.token_version, 1);

    const record = resetRecords.get(101);

    assert.equal(record.reset_token_hash, null);
    assert.equal(record.reset_expires_at, null);
});

test('reset token cannot be reused', async () => {
    await request('/forgot-password', {
        email: 'user@example.test'
    });

    const verifyResponse = await request('/verify-reset-otp', {
        email: 'user@example.test',
        otp: sentEmails[0].otp
    });

    const { resetToken } = await verifyResponse.json();

    await request('/reset-password', {
        resetToken,
        password: 'NewPass123',
        confirmPassword: 'NewPass123'
    });

    const secondResponse = await request('/reset-password', {
        resetToken,
        password: 'AnotherPass123',
        confirmPassword: 'AnotherPass123'
    });

    assert.equal(secondResponse.status, 400);
});
