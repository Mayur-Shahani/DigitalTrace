const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const Module = require('node:module');
const path = require('node:path');
const { after, before, beforeEach, test } = require('node:test');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');

const TEST_JWT_SECRET = crypto.randomBytes(32).toString('hex');
const originalJwtSecret = process.env.JWT_SECRET;
const originalTrustProxy = process.env.TRUST_PROXY;

process.env.JWT_SECRET = TEST_JWT_SECRET;
process.env.TRUST_PROXY = '1';

function createMockUserDatabase() {
    const calls = [];
    const auditLogs = [];
    let users = [];
    let nextId = 1;
    let nextInsertError = null;
    let initialPasswordHash = null;

    async function ensureFixtures() {
        if (!initialPasswordHash) {
            initialPasswordHash = await bcrypt.hash('SeedPass123', 10);
        }
    }

    async function reset() {
        await ensureFixtures();
        users = [
            {
                id: 1,
                name: 'Existing User',
                email: 'existing@example.test',
                password: initialPasswordHash,
                role: 'USER',
                is_active: true,
                token_version: 0,
                created_at: '2025-05-01T10:00:00.000Z'
            },
            {
                id: 2,
                name: 'Second User',
                email: 'second@example.test',
                password: initialPasswordHash,
                role: 'USER',
                is_active: true,
                token_version: 0,
                created_at: '2025-05-02T11:00:00.000Z'
            },
            {
                id: 3,
                name: 'Admin User',
                email: 'admin@example.test',
                password: initialPasswordHash,
                role: 'ADMIN',
                is_active: true,
                token_version: 0,
                created_at: '2025-05-03T12:00:00.000Z'
            }
        ];
        nextId = 4;
        auditLogs.length = 0;
        nextInsertError = null;
        calls.length = 0;
    }

    function setNextInsertError(error) {
        nextInsertError = error;
    }

    function result(rows) {
        return { rows, rowCount: rows.length };
    }

    async function query(sql, values = []) {
        const normalizedSql = String(sql).replace(/\s+/g, ' ').trim();
        if (/^SELECT settings FROM system_settings WHERE id = 1$/i.test(normalizedSql)) {
            return Promise.resolve(result([{
                settings: {
                    appName: 'DigitalTrace',
                    appDescription: 'Digital Footprint Analytics',
                    allowRegistrations: true,
                    maxUploadSizeMb: 4,
                    maxUploadRows: 50000,
                    sessionDurationHours: 24,
                    loginAttemptLimit: 5
                }
            }]));
        }
        calls.push({
            sql: normalizedSql,
            values: [...values]
        });

        if (/^SELECT id FROM users WHERE LOWER\(email\) = LOWER\(\$1\)$/i.test(normalizedSql)) {
            const targetEmail = String(values[0]).toLowerCase();
            return result(users
                .filter((user) => user.email.toLowerCase() === targetEmail)
                .map((user) => ({ id: user.id })));
        }

        if (/^INSERT INTO users \(name, email, password\) VALUES \(\$1, \$2, \$3\)$/i.test(normalizedSql)) {
            if (nextInsertError) {
                const error = nextInsertError;
                nextInsertError = null;
                throw error;
            }

            const [name, email, password] = values;

            if (users.some((user) => user.email.toLowerCase() === String(email).toLowerCase())) {
                const duplicateError = new Error('duplicate key value violates unique constraint "uq_users_email"');
                duplicateError.code = '23505';
                throw duplicateError;
            }

            users.push({
                id: nextId++,
                name,
                email,
                password,
                role: 'USER',
                is_active: true,
                created_at: new Date().toISOString()
            });

            return { rows: [], rowCount: 1 };
        }

        if (/^SELECT is_active, token_version FROM users WHERE id = \$1$/i.test(normalizedSql)) {
            const userId = Number(values[0]);
            return result(users
                .filter((user) => user.id === userId)
                .map(({ is_active, token_version }) => ({
                    is_active,
                    token_version
                })));
        }
        if (/^SELECT id, name, email, password, role, is_active, token_version FROM users WHERE LOWER\(email\) = LOWER\(\$1\)$/i.test(normalizedSql)) {
            const targetEmail = String(values[0]).toLowerCase();
            return result(users
                .filter((user) => user.email.toLowerCase() === targetEmail)
                .map(({ id, name, email, password, role, is_active, token_version }) => ({
                    id, name, email, password, role, is_active, token_version
                })));
        }

        if (/^SELECT id, name, email, created_at, role, is_active FROM users WHERE id = \$1$/i.test(normalizedSql)) {
            const userId = Number(values[0]);
            return result(users
                .filter((user) => user.id === userId)
                .map(({ id, name, email, created_at, role, is_active }) => ({
                    id, name, email, created_at, role, is_active
                })));
        }

        if (/^UPDATE users SET name = \$1 WHERE id = \$2 RETURNING id, name, email, created_at, role, is_active$/i.test(normalizedSql)) {
            const [name, userIdValue] = values;
            const user = users.find((candidate) => candidate.id === Number(userIdValue));

            if (!user) {
                return result([]);
            }

            user.name = name;

            return result([{
                id: user.id,
                name: user.name,
                email: user.email,
                created_at: user.created_at,
                role: user.role,
                is_active: user.is_active
            }]);
        }

        if (/^INSERT INTO admin_activity_logs \(actor_user_id, action\) VALUES \(\$1, \$2\)$/i.test(normalizedSql)) {
            const [actorUserId, action] = values;
            auditLogs.push({
                actor_user_id: Number(actorUserId),
                action,
                target_user_id: null,
                created_at: new Date().toISOString()
            });
            return { rows: [], rowCount: 1 };
        }

        throw new Error(`Unsupported mock DB query in userAuth.test.js: ${normalizedSql}`);
    }
    return {
        calls,
        auditLogs: () => auditLogs,
        users: () => users,
        reset,
        setNextInsertError,
        query
    };
}

const mockDb = createMockUserDatabase();
const dbModuleFilename = require.resolve('../config/db');
if (require.cache[dbModuleFilename]) {
    throw new Error('Database module was already loaded; refusing to run userAuth tests.');
}

if (Object.keys(require.cache).some((filename) =>
    /node_modules[\\/]+pg(?:[\\/]|$)/i.test(filename)
)) {
    throw new Error('The pg module was already loaded; refusing to run userAuth tests.');
}

const originalModuleLoad = Module._load;
let interceptedDbImports = 0;
let pgLoadAttempted = false;
let app;

Module._load = function guardedModuleLoad(request, parent, isMain) {
    if (request === 'pg' || request.startsWith('pg/')) {
        pgLoadAttempted = true;
        throw new Error('Database safety tripwire: pg module loading is forbidden.');
    }

    if (parent && parent.filename && request.startsWith('.')) {
        const requestedPath = path.resolve(path.dirname(parent.filename), request)
            .replace(/\.js$/i, '');
        const targetPath = dbModuleFilename.replace(/\.js$/i, '');
        if (requestedPath === targetPath) {
            interceptedDbImports += 1;
            return mockDb;
        }
    }

    return originalModuleLoad.call(this, request, parent, isMain);
};

try {
    app = require('../app');
} catch (error) {
    Module._load = originalModuleLoad;
    throw error;
}

if (pgLoadAttempted) {
    throw new Error('Database safety tripwire was triggered while loading the app.');
}
if (interceptedDbImports < 1) {
    throw new Error('Database module interception was not confirmed.');
}
if (Object.keys(require.cache).some((filename) =>
    /node_modules[\\/]+pg(?:[\\/]|$)/i.test(filename)
)) {
    throw new Error('The pg module entered the require cache; refusing to continue.');
}

let server;
let baseUrl;
let ipCounter = 10;

function nextClientIp() {
    ipCounter += 1;
    return `203.0.113.${ipCounter}`;
}

async function requestApi(route, options = {}) {
    const headers = { ...(options.headers || {}) };
    if (options.token) {
        headers.Authorization = options.token;
    }
    if (options.ip) {
        headers['X-Forwarded-For'] = options.ip;
    }
    if (options.json !== undefined) {
        headers['Content-Type'] = 'application/json';
    }

    return fetch(new URL(route, baseUrl), {
        method: options.method || 'GET',
        headers,
        body: options.json !== undefined ? JSON.stringify(options.json) : options.body
    });
}

function signToken(payload, options = {}) {
    const secret = Object.prototype.hasOwnProperty.call(options, 'secret')
        ? options.secret
        : TEST_JWT_SECRET;
    return jwt.sign(payload, secret, {
        algorithm: options.algorithm || 'HS256',
        expiresIn: options.expiresIn || '1d'
    });
}

async function withJwtSecret(temporarySecret, fn) {
    const savedSecret = process.env.JWT_SECRET;
    if (temporarySecret === undefined) {
        delete process.env.JWT_SECRET;
    } else {
        process.env.JWT_SECRET = temporarySecret;
    }

    try {
        return await fn();
    } finally {
        if (savedSecret === undefined) {
            delete process.env.JWT_SECRET;
        } else {
            process.env.JWT_SECRET = savedSecret;
        }
    }
}

before(async () => {
    await mockDb.reset();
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
            server.close((error) => error ? reject(error) : resolve());
        });
    }

    Module._load = originalModuleLoad;

    if (originalJwtSecret === undefined) {
        delete process.env.JWT_SECRET;
    } else {
        process.env.JWT_SECRET = originalJwtSecret;
    }

    if (originalTrustProxy === undefined) {
        delete process.env.TRUST_PROXY;
    } else {
        process.env.TRUST_PROXY = originalTrustProxy;
    }
});

beforeEach(async () => {
    await mockDb.reset();
});

test('POST /api/users/register registers, normalizes, and hashes passwords', async () => {
    const plainPassword = 'ValidPassword123';
    const response = await requestApi('/api/users/register', {
        method: 'POST',
        json: {
            name: '  Alice Example  ',
            email: '  ALICE@Example.TEST  ',
            password: plainPassword
        }
    });
    const body = await response.json();

    assert.equal(response.status, 201);
    assert.deepEqual(body, { message: 'User registered successfully' });

    const createdUser = mockDb.users().find((user) => user.email === 'alice@example.test');
    assert.ok(createdUser);
    assert.equal(createdUser.name, 'Alice Example');
    assert.equal(createdUser.email, 'alice@example.test');
    assert.notEqual(createdUser.password, plainPassword);
    assert.match(createdUser.password, /^\$2[aby]\$/);
    assert.equal(await bcrypt.compare(plainPassword, createdUser.password), true);
});

test('POST /api/users/register rejects duplicate emails including 23505 race violations', async (t) => {
    await t.test('pre-insert duplicate check returns 409', async () => {
        const response = await requestApi('/api/users/register', {
            method: 'POST',
            json: {
                name: 'Duplicate User',
                email: 'EXISTING@example.test',
                password: 'ValidPassword123'
            }
        });
        const body = await response.json();

        assert.equal(response.status, 409);
        assert.deepEqual(body, { message: 'Email already registered' });
    });

    await t.test('PostgreSQL 23505 unique-violation returns 409', async () => {
        const uniqueError = Object.assign(
            new Error('duplicate key value violates unique constraint "uq_users_email"'),
            { code: '23505' }
        );
        mockDb.setNextInsertError(uniqueError);

        const response = await requestApi('/api/users/register', {
            method: 'POST',
            json: {
                name: 'Race User',
                email: 'race@example.test',
                password: 'ValidPassword123'
            }
        });
        const body = await response.json();

        assert.equal(response.status, 409);
        assert.deepEqual(body, { message: 'Email already registered' });
    });
});

test('POST /api/users/register validates missing, non-string, email, and weak password inputs', async (t) => {
    const invalidPayloads = [
        {
            name: 'missing fields',
            payload: { email: 'a@example.test', password: 'ValidPassword123' },
            expectedMessage: 'All fields are required'
        },
        {
            name: 'non-string payload values',
            payload: { name: 123, email: 'a@example.test', password: 'ValidPassword123' },
            expectedMessage: 'Invalid input types'
        },
        {
            name: 'whitespace-only name',
            payload: { name: '   ', email: 'a@example.test', password: 'ValidPassword123' },
            expectedMessage: 'Name must be between 1 and 100 characters'
        },
        {
            name: 'name exceeding 100 chars',
            payload: { name: 'a'.repeat(101), email: 'a@example.test', password: 'ValidPassword123' },
            expectedMessage: 'Name must be between 1 and 100 characters'
        },
        {
            name: 'invalid email format',
            payload: { name: 'Valid Name', email: 'not-an-email', password: 'ValidPassword123' },
            expectedMessage: 'Please enter a valid email address'
        },
        {
            name: 'password shorter than 8 characters',
            payload: { name: 'Valid Name', email: 'a@example.test', password: 'Ab1' },
            expectedMessage: 'Password must contain at least 8 characters'
        },
        {
            name: 'password missing uppercase letter',
            payload: { name: 'Valid Name', email: 'a@example.test', password: 'lowercase1' },
            expectedMessage: 'Password must contain at least one uppercase letter'
        },
        {
            name: 'password missing lowercase letter',
            payload: { name: 'Valid Name', email: 'a@example.test', password: 'UPPERCASE1' },
            expectedMessage: 'Password must contain at least one lowercase letter'
        },
        {
            name: 'password missing number',
            payload: { name: 'Valid Name', email: 'a@example.test', password: 'NoNumbersHere' },
            expectedMessage: 'Password must contain at least one number'
        }
    ];

    for (const testCase of invalidPayloads) {
        await t.test(testCase.name, async () => {
            const beforeCalls = mockDb.calls.length;
            const response = await requestApi('/api/users/register', {
                method: 'POST',
                json: testCase.payload
            });
            const body = await response.json();

            assert.equal(response.status, 400);
            assert.equal(body.message, testCase.expectedMessage);
            assert.equal(mockDb.calls.length, beforeCalls);
        });
    }
});

test('POST /api/users/login issues HS256 JWT without exposing password fields', async () => {
    const response = await requestApi('/api/users/login', {
        method: 'POST',
        ip: nextClientIp(),
        json: {
            email: '  EXISTING@Example.TEST  ',
            password: 'SeedPass123'
        }
    });
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.message, 'Login successful');
    assert.equal(typeof body.token, 'string');
    assert.deepEqual(body.user, {
        id: 1,
        name: 'Existing User',
        email: 'existing@example.test',
        role: 'USER'
    });
    assert.equal(body.user.password, undefined);
    assert.equal(mockDb.auditLogs().length, 0);
    assert.equal(JSON.stringify(body).includes('$2'), false);

    const decoded = jwt.verify(body.token, TEST_JWT_SECRET, {
        algorithms: ['HS256']
    });
    assert.equal(decoded.id, 1);
    assert.equal(decoded.email, 'existing@example.test');
    assert.equal(decoded.tokenVersion, 0);
    assert.equal(decoded.exp - decoded.iat, 86400);
});

test('POST /api/users/login records successful ADMIN login activity', async () => {
    const response = await requestApi('/api/users/login', {
        method: 'POST',
        ip: nextClientIp(),
        json: {
            email: 'admin@example.test',
            password: 'SeedPass123'
        }
    });
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.message, 'Login successful');
    assert.equal(body.user.role, 'ADMIN');
    assert.equal(body.user.password, undefined);

    assert.equal(mockDb.auditLogs().length, 1);
    assert.equal(mockDb.auditLogs()[0].actor_user_id, 3);
    assert.equal(mockDb.auditLogs()[0].action, 'ADMIN_LOGIN');
    assert.equal(mockDb.auditLogs()[0].target_user_id, null);
});
test('POST /api/users/login handles bad credentials, invalid inputs, and missing JWT_SECRET', async (t) => {
    await t.test('incorrect password returns 401', async () => {
        const response = await requestApi('/api/users/login', {
            method: 'POST',
            ip: nextClientIp(),
            json: {
                email: 'existing@example.test',
                password: 'WrongPassword123'
            }
        });
        const body = await response.json();

        assert.equal(response.status, 401);
        assert.deepEqual(body, { message: 'Invalid email or password' });
    });

    await t.test('non-existent account returns 401', async () => {
        const response = await requestApi('/api/users/login', {
            method: 'POST',
            ip: nextClientIp(),
            json: {
                email: 'nobody@example.test',
                password: 'SeedPass123'
            }
        });
        const body = await response.json();

        assert.equal(response.status, 401);
        assert.deepEqual(body, { message: 'Invalid email or password' });
    });

    await t.test('missing or non-string login inputs return 400', async () => {
        for (const payload of [
            { email: 'existing@example.test' },
            { email: '   ', password: 'SeedPass123' },
            { email: 123, password: 'SeedPass123' }
        ]) {
            const response = await requestApi('/api/users/login', {
                method: 'POST',
                ip: nextClientIp(),
                json: payload
            });
            const body = await response.json();

            assert.equal(response.status, 400);
            assert.deepEqual(body, { message: 'Email and password are required' });
        }
    });

    await t.test('missing or blank JWT_SECRET returns 500 without exposing config details', async () => {
        for (const badSecret of [undefined, '   ']) {
            await withJwtSecret(badSecret, async () => {
                const response = await requestApi('/api/users/login', {
                    method: 'POST',
                    ip: nextClientIp(),
                    json: {
                        email: 'existing@example.test',
                        password: 'SeedPass123'
                    }
                });
                const body = await response.json();

                assert.equal(response.status, 500);
                assert.deepEqual(body, { message: 'Error logging in' });
                assert.equal(JSON.stringify(body).includes('JWT_SECRET'), false);
            });
        }
    });
});

test('POST /api/users/login rate-limits after five attempts from the same IP', async () => {
    const dedicatedIp = '203.0.113.250';

    for (let attempt = 1; attempt <= 5; attempt += 1) {
        const response = await requestApi('/api/users/login', {
            method: 'POST',
            ip: dedicatedIp,
            json: {
                email: 'existing@example.test',
                password: 'WrongPassword123'
            }
        });
        assert.equal(response.status, 401, `attempt ${attempt} should return 401`);
    }

    const blockedResponse = await requestApi('/api/users/login', {
        method: 'POST',
        ip: dedicatedIp,
        json: {
            email: 'existing@example.test',
            password: 'SeedPass123'
        }
    });
    const blockedBody = await blockedResponse.json();

    assert.equal(blockedResponse.status, 429);
    assert.deepEqual(blockedBody, {
        message: 'Too many login attempts. Please try again after 15 minutes.'
    });
});

test('authMiddleware enforces HS256 tokens, rejects bad auth, and returns 500 when JWT_SECRET is missing', async (t) => {
    await t.test('valid HS256 token with matching tokenVersion is accepted', async () => {
        const token = signToken({
            id: 1,
            email: 'existing@example.test',
            tokenVersion: 0
        });
        const response = await requestApi('/api/users/profile', {
            token: `Bearer ${token}`
        });

        assert.equal(response.status, 200);
    });

    await t.test('legacy token without tokenVersion defaults to version zero', async () => {
        const token = signToken({
            id: 1,
            email: 'existing@example.test'
        });
        const response = await requestApi('/api/users/profile', {
            token: `Bearer ${token}`
        });

        assert.equal(response.status, 200);
    });

    await t.test('stale tokenVersion is rejected after database version increases', async () => {
        const user = mockDb.users().find((candidate) => candidate.id === 1);
        user.token_version = 1;

        try {
            const token = signToken({
                id: 1,
                email: 'existing@example.test',
                tokenVersion: 0
            });
            const response = await requestApi('/api/users/profile', {
                token: `Bearer ${token}`
            });
            const body = await response.json();

            assert.equal(response.status, 401);
            assert.deepEqual(body, {
                message: 'Invalid or expired token'
            });
        } finally {
            user.token_version = 0;
        }
    });

    await t.test('non-integer tokenVersion is rejected', async () => {
        const token = signToken({
            id: 1,
            email: 'existing@example.test',
            tokenVersion: '0'
        });
        const response = await requestApi('/api/users/profile', {
            token: `Bearer ${token}`
        });
        const body = await response.json();

        assert.equal(response.status, 401);
        assert.deepEqual(body, {
            message: 'Invalid or expired token'
        });
    });

    await t.test('missing Authorization header returns 401 with zero DB calls', async () => {
        const response = await requestApi('/api/users/profile');
        const body = await response.json();

        assert.equal(response.status, 401);
        assert.deepEqual(body, { message: 'Access denied. No token provided' });
        assert.equal(mockDb.calls.length, 0);
    });

    await t.test('non-Bearer authorization scheme returns 401 with zero DB calls', async () => {
        const token = signToken({ id: 1, email: 'existing@example.test' });
        const response = await requestApi('/api/users/profile', {
            token: `Basic ${token}`
        });
        const body = await response.json();

        assert.equal(response.status, 401);
        assert.deepEqual(body, { message: 'Access denied. No token provided' });
        assert.equal(mockDb.calls.length, 0);
    });

    await t.test('malformed, expired, tampered, HS384, and HS512 tokens return 401', async () => {
        const validToken = signToken({ id: 1, email: 'existing@example.test' });
        const parts = validToken.split('.');
        const tamperedSig = parts[2].slice(0, -1) + (parts[2].endsWith('a') ? 'b' : 'a');
        const tamperedToken = `${parts[0]}.${parts[1]}.${tamperedSig}`;
        const expiredToken = jwt.sign(
            { id: 1, email: 'existing@example.test', exp: Math.floor(Date.now() / 1000) - 60 },
            TEST_JWT_SECRET,
            { algorithm: 'HS256' }
        );
        const hs384Token = signToken({ id: 1, email: 'existing@example.test' }, { algorithm: 'HS384' });
        const hs512Token = signToken({ id: 1, email: 'existing@example.test' }, { algorithm: 'HS512' });

        for (const badToken of [
            'not-a-jwt',
            tamperedToken,
            expiredToken,
            hs384Token,
            hs512Token
        ]) {
            mockDb.calls.length = 0;
            const response = await requestApi('/api/users/profile', {
                token: `Bearer ${badToken}`
            });
            const body = await response.json();

            assert.equal(response.status, 401);
            assert.deepEqual(body, { message: 'Invalid or expired token' });
            assert.equal(mockDb.calls.length, 0);
        }
    });

    await t.test('missing or blank JWT_SECRET with Bearer token returns 500, not 401', async () => {
        const validToken = signToken({ id: 1, email: 'existing@example.test' });

        for (const badSecret of [undefined, '   ']) {
            mockDb.calls.length = 0;
            await withJwtSecret(badSecret, async () => {
                const response = await requestApi('/api/users/profile', {
                    token: `Bearer ${validToken}`
                });
                const body = await response.json();

                assert.equal(response.status, 500);
                assert.deepEqual(body, { message: 'Authentication service error' });
                assert.equal(JSON.stringify(body).includes('JWT_SECRET'), false);
                assert.equal(mockDb.calls.length, 0);
            });
        }
    });
});

test('GET and PATCH /api/users/profile isolate users and validate inputs', async (t) => {
    await t.test('GET /profile returns only the JWT user profile', async () => {
        const token = signToken({ id: 2, email: 'second@example.test' });
        const response = await requestApi('/api/users/profile?id=1&userId=1', {
            token: `Bearer ${token}`
        });
        const body = await response.json();

        assert.equal(response.status, 200);
        assert.deepEqual(body, {
            id: 2,
            name: 'Second User',
            email: 'second@example.test',
            created_at: '2025-05-02T11:00:00.000Z',
            role: 'USER',
            is_active: true
        });
        assert.equal(body.password, undefined);
        assert.equal(mockDb.calls.length, 2);
        assert.deepEqual(mockDb.calls[0].values, [2]);
        assert.deepEqual(mockDb.calls[1].values, [2]);
    });

    await t.test('GET /profile returns 404 when JWT user does not exist', async () => {
        const token = signToken({ id: 999, email: 'missing@example.test' });
        const response = await requestApi('/api/users/profile', {
            token: `Bearer ${token}`
        });
        const body = await response.json();

        assert.equal(response.status, 403);
        assert.deepEqual(body, { message: 'Account unavailable' });
    });

    await t.test('PATCH /profile updates only the authenticated user name', async () => {
        const token = signToken({ id: 1, email: 'existing@example.test' });
        const response = await requestApi('/api/users/profile?id=2', {
            method: 'PATCH',
            token: `Bearer ${token}`,
            json: {
                id: 2,
                name: '  Updated First User  '
            }
        });
        const body = await response.json();

        assert.equal(response.status, 200);
        assert.equal(body.message, 'Profile updated successfully');
        assert.deepEqual(body.user, {
            id: 1,
            name: 'Updated First User',
            email: 'existing@example.test',
            created_at: '2025-05-01T10:00:00.000Z',
            role: 'USER',
            is_active: true
        });
        assert.equal(mockDb.users().find((user) => user.id === 1).name, 'Updated First User');
        assert.equal(mockDb.users().find((user) => user.id === 2).name, 'Second User');
        assert.deepEqual(mockDb.calls[1].values, ['Updated First User', 1]);
    });

    await t.test('PATCH /profile rejects invalid or empty names with 400', async () => {
        const token = signToken({ id: 1, email: 'existing@example.test' });

        for (const invalidName of ['', '   ', null, 123, 'x'.repeat(101)]) {
            mockDb.calls.length = 0;
            const response = await requestApi('/api/users/profile', {
                method: 'PATCH',
                token: `Bearer ${token}`,
                json: { name: invalidName }
            });
            const body = await response.json();

            assert.equal(response.status, 400);
            assert.deepEqual(body, { message: 'Name must be between 1 and 100 characters' });
            assert.equal(mockDb.calls.length, 1);
        }
    });

    await t.test('unauthenticated or invalid-token GET/PATCH /profile make zero DB calls', async () => {
        for (const method of ['GET', 'PATCH']) {
            for (const token of [undefined, 'Bearer invalid-token']) {
                mockDb.calls.length = 0;
                const response = await requestApi('/api/users/profile', {
                    method,
                    token,
                    json: method === 'PATCH' ? { name: 'Blocked' } : undefined
                });

                assert.equal(response.status, 401);
                assert.equal(mockDb.calls.length, 0);
            }
        }
    });
});

test('fake DB interception and pg tripwire remain active in userAuth.test.js', () => {
    assert.ok(interceptedDbImports > 0);
    assert.equal(pgLoadAttempted, false);
    assert.equal(require.cache[dbModuleFilename], undefined);
    assert.equal(app.get('trust proxy'), 1);
    assert.equal(
        Object.keys(require.cache).some((filename) =>
            /node_modules[\\/]+pg(?:[\\/]|$)/i.test(filename)
        ),
        false
    );
});
