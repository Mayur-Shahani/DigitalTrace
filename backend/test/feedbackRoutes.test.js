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

const submissions = [];
const calls = [];
let nextId = 1;
let failure = null;

const users = [
    { id: 101, name: 'Test User', email: 'user@example.test', role: 'USER', is_active: true },
    { id: 202, name: 'Test Admin', email: 'admin@example.test', role: 'ADMIN', is_active: true },
    { id: 303, name: 'Inactive Admin', email: 'inactive@example.test', role: 'ADMIN', is_active: false }
];

const mockDb = {
    calls,

    reset() {
        submissions.length = 0;
        calls.length = 0;
        nextId = 1;
        failure = null;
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

        if (/^INSERT INTO feedback_support/i.test(normalized)) {
            const [userId, category, subject, message] = values;
            const now = new Date().toISOString();

            const item = {
                id: nextId++,
                user_id: userId,
                category,
                subject,
                message,
                status: 'pending',
                admin_response: null,
                created_at: now,
                updated_at: now,
                resolved_at: null
            };

            submissions.push(item);

            return {
                rows: [{
                    id: item.id,
                    category: item.category,
                    subject: item.subject,
                    message: item.message,
                    status: item.status,
                    created_at: item.created_at
                }]
            };
        }

        if (/^SELECT id, category, subject, message, status, admin_response, created_at, updated_at, resolved_at FROM feedback_support WHERE user_id = \$1/i.test(normalized)) {
            return {
                rows: submissions
                    .filter((item) => item.user_id === Number(values[0]))
                    .sort((a, b) => b.id - a.id)
                    .map(({ id, category, subject, message, status, admin_response, created_at, updated_at, resolved_at }) => ({
                        id, category, subject, message, status, admin_response, created_at, updated_at, resolved_at
                    }))
            };
        }

        if (/^SELECT f\.id, f\.category, f\.subject, f\.message/i.test(normalized)) {
            let rows = [...submissions];

            if (/WHERE f\.status = \$1/i.test(normalized)) {
                rows = rows.filter((item) => item.status === values[0]);
            }

            rows.sort((a, b) => {
                const order = { pending: 0, in_progress: 1, resolved: 2 };
                return order[a.status] - order[b.status] || b.id - a.id;
            });

            return {
                rows: rows.map((item) => {
                    const user = users.find((entry) => entry.id === item.user_id);
                    return {
                        ...item,
                        user_name: user.name,
                        user_email: user.email
                    };
                })
            };
        }

        if (/^WITH saved AS \( UPDATE feedback_support/i.test(normalized)) {
            const [id, status, adminResponse] = values;
            const item = submissions.find((entry) => entry.id === Number(id));

            if (!item) return { rows: [] };

            item.status = status;
            item.admin_response = adminResponse;
            item.updated_at = new Date().toISOString();
            item.resolved_at = status === 'resolved'
                ? (item.resolved_at || item.updated_at)
                : null;

            return { rows: [{ ...item }] };
        }

        throw new Error(`Unsupported feedback test query: ${normalized}`);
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
    const router = require('../routes/feedbackRoutes');
    app = express();
    app.use(express.json());
    app.use('/api/feedback', router);
} catch (error) {
    Module._load = originalModuleLoad;
    throw error;
}

if (pgLoadAttempted || interceptedDbImports < 1 || require.cache[dbModuleFilename]) {
    Module._load = originalModuleLoad;
    throw new Error('Feedback test database isolation check failed.');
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

test('feedback submission requires authentication', async () => {
    const response = await request(
        '/api/feedback',
        jsonOptions('POST', {
            category: 'feedback',
            subject: 'Test',
            message: 'Test message'
        })
    );

    assert.equal(response.status, 401);
    assert.equal(calls.length, 0);
});

test('authenticated user can submit feedback', async () => {
    const response = await request(
        '/api/feedback',
        jsonOptions('POST', {
            category: 'feedback',
            subject: '  Feature request  ',
            message: '  Please add export options.  '
        }),
        101
    );

    const body = await response.json();

    assert.equal(response.status, 201);
    assert.equal(body.status, 'success');
    assert.equal(body.submission.category, 'feedback');
    assert.equal(body.submission.subject, 'Feature request');
    assert.equal(body.submission.message, 'Please add export options.');
    assert.equal(body.submission.status, 'pending');
    assert.equal(submissions[0].user_id, 101);
    assert.deepEqual(calls.at(-1).values, [
        101,
        'feedback',
        'Feature request',
        'Please add export options.'
    ]);
});

test('feedback submission rejects invalid categories and text', async () => {
    const invalidBodies = [
        { category: 'unknown', subject: 'Subject', message: 'Message' },
        { category: 'feedback', subject: '', message: 'Message' },
        { category: 'support', subject: 'Subject', message: '' },
        { category: 'feedback', subject: 'x'.repeat(151), message: 'Message' },
        { category: 'support', subject: 'Subject', message: 'x'.repeat(2001) },
        { category: 'feedback', subject: 123, message: 'Message' },
        { category: 'support', subject: 'Subject', message: null }
    ];

    for (const body of invalidBodies) {
        const response = await request(
            '/api/feedback',
            jsonOptions('POST', body),
            101
        );

        assert.equal(response.status, 400);
    }

    assert.equal(submissions.length, 0);
});

test('users can view only their own submissions', async () => {
    submissions.push(
        { id: 1, user_id: 101, category: 'feedback', subject: 'Mine', message: 'Mine message', status: 'pending', admin_response: null, created_at: '2026-12-20T10:00:00Z', updated_at: '2026-12-20T10:00:00Z', resolved_at: null },
        { id: 2, user_id: 202, category: 'support', subject: 'Other', message: 'Other message', status: 'pending', admin_response: null, created_at: '2026-12-20T11:00:00Z', updated_at: '2026-12-20T11:00:00Z', resolved_at: null }
    );

    const response = await request('/api/feedback/mine', {}, 101);
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.submissions.length, 1);
    assert.equal(body.submissions[0].subject, 'Mine');
    assert.equal(calls.at(-1).values[0], 101);
});

test('Admin can view all submissions with user details', async () => {
    submissions.push(
        { id: 1, user_id: 101, category: 'feedback', subject: 'User request', message: 'Details', status: 'pending', admin_response: null, created_at: '2026-12-20T10:00:00Z', updated_at: '2026-12-20T10:00:00Z', resolved_at: null }
    );

    const response = await request('/api/feedback/admin', {}, 202);
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.submissions.length, 1);
    assert.equal(body.submissions[0].user_name, 'Test User');
    assert.equal(body.submissions[0].user_email, 'user@example.test');
});

test('regular users cannot access Admin feedback endpoints', async () => {
    const list = await request('/api/feedback/admin', {}, 101);
    const update = await request(
        '/api/feedback/admin/1',
        jsonOptions('PATCH', { status: 'resolved' }),
        101
    );

    assert.equal(list.status, 403);
    assert.equal(update.status, 403);
});

test('Admin feedback status filter is parameterized', async () => {
    submissions.push(
        { id: 1, user_id: 101, category: 'feedback', subject: 'Pending', message: 'A', status: 'pending', admin_response: null, created_at: '2026-12-20T10:00:00Z' },
        { id: 2, user_id: 101, category: 'support', subject: 'Resolved', message: 'B', status: 'resolved', admin_response: 'Fixed', created_at: '2026-12-20T11:00:00Z' }
    );

    const response = await request('/api/feedback/admin?status=resolved', {}, 202);
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.submissions.length, 1);
    assert.equal(body.submissions[0].status, 'resolved');

    const query = calls.find((item) => item.sql.includes('WHERE f.status = $1'));
    assert.ok(query);
    assert.deepEqual(query.values, ['resolved']);
});

test('Admin feedback list rejects unsupported status filters', async () => {
    const response = await request('/api/feedback/admin?status=unknown', {}, 202);

    assert.equal(response.status, 400);
});

test('Admin can update feedback status and response', async () => {
    submissions.push({
        id: 1,
        user_id: 101,
        category: 'support',
        subject: 'Login issue',
        message: 'Cannot log in.',
        status: 'pending',
        admin_response: null,
        created_at: '2026-12-20T10:00:00Z',
        updated_at: '2026-12-20T10:00:00Z',
        resolved_at: null
    });

    const response = await request(
        '/api/feedback/admin/1',
        jsonOptions('PATCH', {
            status: 'resolved',
            admin_response: 'The issue has been fixed.'
        }),
        202
    );

    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.submission.status, 'resolved');

    const auditCall = calls.find((call) => call.sql.includes("'FEEDBACK_UPDATED'"));
    assert.ok(auditCall);
    assert.equal(auditCall.values[3], 202);
    assert.equal(body.submission.admin_response, 'The issue has been fixed.');
    assert.ok(body.submission.resolved_at);
});

test('feedback update rejects invalid IDs, statuses and responses', async () => {
    const invalidRequests = [
        ['/api/feedback/admin/0', { status: 'resolved' }],
        ['/api/feedback/admin/abc', { status: 'resolved' }],
        ['/api/feedback/admin/1', { status: 'unknown' }],
        ['/api/feedback/admin/1', { status: 'pending', admin_response: 123 }],
        ['/api/feedback/admin/1', { status: 'pending', admin_response: 'x'.repeat(2001) }]
    ];

    for (const [pathname, body] of invalidRequests) {
        const response = await request(
            pathname,
            jsonOptions('PATCH', body),
            202
        );

        assert.equal(response.status, 400);
    }

    assert.equal(submissions.length, 0);
});

test('updating a missing feedback submission returns 404', async () => {
    const response = await request(
        '/api/feedback/admin/999',
        jsonOptions('PATCH', { status: 'resolved' }),
        202
    );

    assert.equal(response.status, 404);
});

test('inactive administrators cannot access feedback management', async () => {
    const response = await request('/api/feedback/admin', {}, 303);

    assert.equal(response.status, 403);
});

test('feedback database failures return generic errors', async () => {
    mockDb.failNextQuery(/^INSERT INTO feedback_support/);

    const response = await request(
        '/api/feedback',
        jsonOptions('POST', {
            category: 'feedback',
            subject: 'Test',
            message: 'Test message'
        }),
        101
    );

    const body = await response.json();

    assert.equal(response.status, 500);
    assert.equal(body.message, 'Unable to submit your request.');
});

test('feedback tests never load the real PostgreSQL driver', () => {
    assert.ok(interceptedDbImports > 0);
    assert.equal(pgLoadAttempted, false);
    assert.equal(require.cache[dbModuleFilename], undefined);
});