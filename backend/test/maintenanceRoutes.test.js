const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const Module = require('node:module');
const path = require('node:path');
const express = require('express');
const { after, before, beforeEach, test } = require('node:test');
const jwt = require('jsonwebtoken');

const TEST_JWT_SECRET = crypto.randomBytes(32).toString('hex');
const originalJwtSecret = process.env.JWT_SECRET;
process.env.JWT_SECRET = TEST_JWT_SECRET;

const announcements = [];
const calls = [];
let nextId = 1;
let failure = null;

const users = [
    { id: 101, role: 'USER', is_active: true },
    { id: 202, role: 'ADMIN', is_active: true },
    { id: 303, role: 'ADMIN', is_active: false }
];

const mockDb = {
    calls,
    reset() {
        calls.length = 0;
        announcements.length = 0;
        nextId = 1;
        failure = null;
        users.forEach((user) => {
            user.is_active = user.id !== 303;
        });
    },
    failNextQuery(pattern) {
        failure = pattern;
    },
    async query(sql, values = []) {
        const normalized = String(sql).replace(/\s+/g, ' ').trim();
        calls.push({ sql: normalized, values: [...values] });

        if (failure && failure.test(normalized)) {
            failure = null;
            throw new Error('Simulated database failure');
        }

        if (/^SELECT is_active, token_version FROM users WHERE id = \$1$/i.test(normalized)) {
            const user = users.find((item) => item.id === Number(values[0]));
            return { rows: user ? [{ is_active: user.is_active, token_version: Number(user.token_version ?? 0) }] : [] };
        }

        if (/^SELECT role, is_active FROM users WHERE id = \$1$/i.test(normalized)) {
            const user = users.find((item) => item.id === Number(values[0]));
            return {
                rows: user ? [{ role: user.role, is_active: user.is_active }] : []
            };
        }

        if (/^SELECT id, title, message, published_at FROM maintenance_announcements/i.test(normalized)) {
            return {
                rows: announcements
                    .filter((item) => item.status === 'published')
                    .sort((a, b) => b.id - a.id)
                    .map(({ id, title, message, published_at }) => ({
                        id, title, message, published_at
                    }))
            };
        }

        if (/^SELECT id, title, message, status, created_by, created_at, updated_at, published_at FROM maintenance_announcements/i.test(normalized)) {
            return {
                rows: [...announcements]
                    .sort((a, b) => b.id - a.id)
                    .map((item) => ({ ...item }))
            };
        }

        if (/^WITH saved AS \( INSERT INTO maintenance_announcements/i.test(normalized)) {
            const [title, message, status, createdBy] = values;
            const now = new Date().toISOString();
            const item = {
                id: nextId++,
                title,
                message,
                status,
                created_by: createdBy,
                created_at: now,
                updated_at: now,
                published_at: status === 'published' ? now : null
            };
            announcements.push(item);
            return { rows: [{ ...item }] };
        }

        if (/^WITH saved AS \( UPDATE maintenance_announcements/i.test(normalized)) {
            const [title, message, status, id] = values;
            const item = announcements.find((entry) => entry.id === Number(id));

            if (!item) return { rows: [] };

            item.title = title;
            item.message = message;
            item.status = status;
            item.updated_at = new Date().toISOString();
            item.published_at = status === 'published'
                ? (item.published_at || item.updated_at)
                : null;

            return { rows: [{ ...item }] };
        }

        throw new Error(`Unsupported maintenance test query: ${normalized}`);
    }
};

const dbModuleFilename = require.resolve('../config/db');
if (require.cache[dbModuleFilename]) {
    throw new Error('Database module already loaded. Test isolation refused.');
}

const originalModuleLoad = Module._load;
let pgLoadAttempted = false;
let interceptedDbImports = 0;

Module._load = function guardedModuleLoad(request, parent, isMain) {
    if (request === 'pg' || request.startsWith('pg/')) {
        pgLoadAttempted = true;
        throw new Error('Test safety tripwire: pg loading is forbidden.');
    }

    if (parent && parent.filename && request.startsWith('.')) {
        const requestedPath = path.resolve(path.dirname(parent.filename), request)
            .replace(/\.js$/i, '');
        const targetPath = dbModuleFilename.replace(/\.js$/i, '');

        if (requestedPath === targetPath) {
            interceptedDbImports++;
            return mockDb;
        }
    }

    return originalModuleLoad.call(this, request, parent, isMain);
};

let app;
try {
    const router = require('../routes/maintenanceRoutes');
    app = express();
    app.use(express.json());
    app.use('/api/maintenance', router);
} catch (error) {
    Module._load = originalModuleLoad;
    throw error;
}

if (pgLoadAttempted || interceptedDbImports < 1 || require.cache[dbModuleFilename]) {
    Module._load = originalModuleLoad;
    throw new Error('Maintenance test database isolation check failed.');
}

let server;
let baseUrl;

function token(id) {
    return jwt.sign(
        { id, email: `user-${id}@example.test` },
        TEST_JWT_SECRET,
        { algorithm: 'HS256', expiresIn: '1h' }
    );
}

async function request(pathname, options = {}, userId = null) {
    const headers = { ...(options.headers || {}) };

    if (userId !== null) {
        headers.Authorization = `Bearer ${token(userId)}`;
    }

    return fetch(`${baseUrl}${pathname}`, {
        ...options,
        headers
    });
}

function jsonOptions(method, body) {
    return {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
    };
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
            server.close((error) => error ? reject(error) : resolve());
        });
    }

    Module._load = originalModuleLoad;

    if (originalJwtSecret === undefined) {
        delete process.env.JWT_SECRET;
    } else {
        process.env.JWT_SECRET = originalJwtSecret;
    }
});

beforeEach(() => mockDb.reset());

test('published announcements require authentication', async () => {
    const response = await request('/api/maintenance');
    assert.equal(response.status, 401);
    assert.equal(calls.length, 0);
});

test('regular users cannot access administrator announcements', async () => {
    const response = await request('/api/maintenance/admin', {}, 101);
    assert.equal(response.status, 403);
});

test('administrator can create a draft announcement', async () => {
    const response = await request(
        '/api/maintenance/admin',
        jsonOptions('POST', {
            title: 'Scheduled maintenance',
            message: 'The service may be unavailable.',
            status: 'draft'
        }),
        202
    );

    const body = await response.json();
    assert.equal(response.status, 201);
    assert.equal(body.announcement.status, 'draft');
    assert.equal(body.announcement.created_by, 202);
    const auditCall = calls.find((call) => call.sql.includes("'ANNOUNCEMENT_CREATED'"));
    assert.ok(auditCall);
    assert.equal(auditCall.values[4], 202);
    assert.equal(body.announcement.published_at, null);
});

test('only published announcements are visible to signed-in users', async () => {
    announcements.push(
        { id: 1, title: 'Draft', message: 'Hidden', status: 'draft' },
        { id: 2, title: 'Published', message: 'Visible', status: 'published', published_at: '2026-12-20T10:00:00.000Z' },
        { id: 3, title: 'Inactive', message: 'Hidden', status: 'inactive' }
    );

    const response = await request('/api/maintenance', {}, 101);
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.deepEqual(body.announcements.map((item) => item.title), ['Published']);
});

test('administrator can publish and deactivate an announcement', async () => {
    announcements.push({
        id: 1,
        title: 'Maintenance',
        message: 'Service notice',
        status: 'draft',
        created_by: 202,
        created_at: '2026-12-20T10:00:00.000Z',
        updated_at: '2026-12-20T10:00:00.000Z',
        published_at: null
    });

    const publish = await request(
        '/api/maintenance/admin/1',
        jsonOptions('PATCH', {
            title: 'Maintenance',
            message: 'Service notice',
            status: 'published'
        }),
        202
    );

    assert.equal(publish.status, 200);
    assert.ok((await publish.json()).announcement.published_at);

    const deactivate = await request(
        '/api/maintenance/admin/1',
        jsonOptions('PATCH', {
            title: 'Maintenance',
            message: 'Service notice',
            status: 'inactive'
        }),
        202
    );

    const body = await deactivate.json();
    assert.equal(deactivate.status, 200);
    assert.equal(body.announcement.status, 'inactive');

    const auditCalls = calls.filter((call) => call.sql.includes("'ANNOUNCEMENT_UPDATED'"));
    assert.equal(auditCalls.length, 2);
    assert.ok(auditCalls.every((call) => call.values[4] === 202));
    assert.equal(body.announcement.published_at, null);
});

test('invalid announcement data and IDs are rejected', async () => {
    const invalidBodies = [
        { title: '', message: 'Message', status: 'draft' },
        { title: 'Title', message: '', status: 'draft' },
        { title: 'Title', message: 'Message', status: 'unknown' },
        { title: 'x'.repeat(151), message: 'Message', status: 'draft' },
        { title: 'Title', message: 'x'.repeat(2001), status: 'draft' }
    ];

    for (const body of invalidBodies) {
        const response = await request(
            '/api/maintenance/admin',
            jsonOptions('POST', body),
            202
        );
        assert.equal(response.status, 400);
    }

    const invalidId = await request(
        '/api/maintenance/admin/0',
        jsonOptions('PATCH', {
            title: 'Title',
            message: 'Message',
            status: 'draft'
        }),
        202
    );

    assert.equal(invalidId.status, 400);
    assert.equal(announcements.length, 0);
});

test('updating a missing announcement returns 404', async () => {
    const response = await request(
        '/api/maintenance/admin/999',
        jsonOptions('PATCH', {
            title: 'Title',
            message: 'Message',
            status: 'draft'
        }),
        202
    );

    assert.equal(response.status, 404);
});

test('database failures return a generic error response', async () => {
    mockDb.failNextQuery(/^SELECT id, title, message, published_at FROM maintenance_announcements/);

    const response = await request('/api/maintenance', {}, 101);
    const body = await response.json();

    assert.equal(response.status, 500);
    assert.deepEqual(body, {
        status: 'error',
        message: 'Unable to load announcements'
    });
});

test('inactive administrators are rejected', async () => {
    const response = await request('/api/maintenance/admin', {}, 303);
    assert.equal(response.status, 403);
});

test('maintenance tests never load the real PostgreSQL driver', () => {
    assert.ok(interceptedDbImports > 0);
    assert.equal(pgLoadAttempted, false);
    assert.equal(require.cache[dbModuleFilename], undefined);
});
