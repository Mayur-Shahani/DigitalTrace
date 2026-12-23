const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const Module = require('node:module');
const path = require('node:path');
const { after, before, beforeEach, test } = require('node:test');
const jwt = require('jsonwebtoken');

const TEST_JWT_SECRET = crypto.randomBytes(32).toString('hex');
const originalJwtSecret = process.env.JWT_SECRET;
const originalTrustProxy = process.env.TRUST_PROXY;

process.env.JWT_SECRET = TEST_JWT_SECRET;
process.env.TRUST_PROXY = '1';

function createMockDatabase() {
    const calls = [];
    const auditLogs = [];
    const users = [
        {
            id: 101,
            name: 'Test User',
            email: 'user@example.test',
            role: 'USER',
            is_active: true,
            created_at: '2024-01-10T10:00:00.000Z'
        },
        {
            id: 202,
            name: 'Test Admin',
            email: 'admin@example.test',
            role: 'ADMIN',
            is_active: true,
            created_at: '2025-01-10T10:00:00.000Z'
        },
        {
            id: 303,
            name: 'Inactive Admin',
            email: 'inactive@example.test',
            role: 'ADMIN',
            is_active: false,
            created_at: '2026-01-10T10:00:00.000Z'
        }
    ];

    let failure = null;

    function reset() {
        calls.length = 0;
        auditLogs.length = 0;
        failure = null;
        users.find((user) => user.id === 101).is_active = true;
        users.find((user) => user.id === 202).is_active = true;
        users.find((user) => user.id === 303).is_active = false;
    }

    function failNextQuery(pattern, error = new Error('Simulated database failure')) {
        failure = { pattern, error };
    }

    async function query(sql, values = []) {
        const normalizedSql = String(sql).replace(/\s+/g, ' ').trim();

        calls.push({
            sql: normalizedSql,
            values: [...values]
        });

        if (failure && failure.pattern.test(normalizedSql)) {
            const currentFailure = failure;
            failure = null;
            throw currentFailure.error;
        }

        if (/^WITH current_account AS MATERIALIZED/i.test(normalizedSql)) {
            const [requestedStatus, targetId, actorId] = values;
            const user = users.find((item) => item.id === Number(targetId));

            if (!user) {
                return { rows: [], rowCount: 0 };
            }

            const changed = user.is_active !== requestedStatus;

            if (changed) {
                user.is_active = requestedStatus;
                auditLogs.push({
                    actor_user_id: Number(actorId),
                    action: requestedStatus ? 'ACCOUNT_ACTIVATED' : 'ACCOUNT_DEACTIVATED',
                    target_user_id: user.id,
                    created_at: '2026-12-20T10:00:00.000Z'
                });
            }

            return {
                rows: [{
                    id: user.id,
                    name: user.name,
                    email: user.email,
                    role: user.role,
                    is_active: user.is_active,
                    created_at: user.created_at,
                    status_changed: changed
                }],
                rowCount: 1
            };
        }
        if (/^UPDATE users SET is_active = \$1 WHERE id = \$2 RETURNING id, name, email, role, is_active, created_at$/i.test(normalizedSql)) {
            const user = users.find((item) => item.id === Number(values[1]));

            if (user) {
                user.is_active = values[0];
            }

            return {
                rows: user ? [{
                    id: user.id,
                    name: user.name,
                    email: user.email,
                    role: user.role,
                    is_active: user.is_active,
                    created_at: user.created_at
                }] : [],
                rowCount: user ? 1 : 0
            };
        }
        if (/^SELECT is_active, token_version FROM users WHERE id = \$1$/i.test(normalizedSql)) {
            const user = users.find((item) => item.id === Number(values[0]));
            return {
                rows: user ? [{ is_active: user.is_active, token_version: Number(user.token_version ?? 0) }] : [],
                rowCount: user ? 1 : 0
            };
        }

        if (/^SELECT role, is_active FROM users WHERE id = \$1$/i.test(normalizedSql)) {
            const user = users.find((item) => item.id === Number(values[0]));
            return {
                rows: user ? [{ role: user.role, is_active: user.is_active }] : [],
                rowCount: user ? 1 : 0
            };
        }

        if (/^SELECT COUNT\(\*\)::int AS total FROM users(?: WHERE .+)?$/i.test(normalizedSql)) {
            const searchPattern = values.length && typeof values[0] === 'string'
                ? values[0]
                : null;

            const searchTerm = searchPattern
                ? searchPattern.slice(1, -1).replace(/!([!%_])/g, '$1').toLowerCase()
                : '';

            const filteredUsers = users.filter((user) => {
                if (!searchTerm) return true;

                return user.name.toLowerCase().includes(searchTerm) ||
                    user.email.toLowerCase().includes(searchTerm);
            });

            return {
                rows: [{ total: filteredUsers.length }],
                rowCount: 1
            };
        }

        if (/^SELECT id, name, email, role, is_active, created_at FROM users(?: WHERE .+)? ORDER BY created_at DESC, id DESC LIMIT \$\d+ OFFSET \$\d+$/i.test(normalizedSql)) {
            const hasSearch = values.length === 3;
            const searchPattern = hasSearch ? values[0] : null;

            const searchTerm = searchPattern
                ? searchPattern.slice(1, -1).replace(/!([!%_])/g, '$1').toLowerCase()
                : '';

            const filteredUsers = users
                .filter((user) => {
                    if (!searchTerm) return true;

                    return user.name.toLowerCase().includes(searchTerm) ||
                        user.email.toLowerCase().includes(searchTerm);
                })
                .sort((a, b) =>
                    b.created_at.localeCompare(a.created_at) || b.id - a.id
                );

            const limit = Number(values[hasSearch ? 1 : 0]);
            const offset = Number(values[hasSearch ? 2 : 1]);

            return {
                rows: filteredUsers
                    .slice(offset, offset + limit)
                    .map(({ id, name, email, role, is_active, created_at }) => ({
                        id,
                        name,
                        email,
                        role,
                        is_active,
                        created_at
                    })),
                rowCount: Math.min(
                    limit,
                    Math.max(0, filteredUsers.length - offset)
                )
            };
        }
        if (/SELECT COUNT\(\*\) FROM users/i.test(normalizedSql)) {
            return {
                rows: [{
                    total_accounts: '3',
                    active_accounts: '2',
                    inactive_accounts: '1',
                    total_uploads: '12',
                    processed_records: '450'
                }],
                rowCount: 1
            };
        }

        if (/^WITH date_range AS \(/i.test(normalizedSql)) {
            return {
                rows: [
                    {
                        date: values[0],
                        registrations: 1,
                        uploads: 2,
                        processed_records: '30'
                    },
                    {
                        date: values[1],
                        registrations: 0,
                        uploads: 1,
                        processed_records: '12'
                    }
                ],
                rowCount: 2
            };
        }
        if (/^SELECT COUNT\(\*\)::int AS total FROM admin_activity_logs logs(?: WHERE .+)?$/i.test(normalizedSql)) {
            let valueIndex = 0;
            let filteredLogs = [...auditLogs];

            if (normalizedSql.includes('logs.action =')) {
                const action = values[valueIndex++];
                filteredLogs = filteredLogs.filter((log) => log.action === action);
            }

            if (normalizedSql.includes('logs.created_at >=')) {
                const startDate = values[valueIndex++];
                filteredLogs = filteredLogs.filter((log) =>
                    log.created_at >= `${startDate}T00:00:00.000Z`
                );
            }

            if (normalizedSql.includes('logs.created_at <')) {
                const endDate = values[valueIndex++];
                const nextDay = new Date(`${endDate}T00:00:00.000Z`);
                nextDay.setUTCDate(nextDay.getUTCDate() + 1);

                filteredLogs = filteredLogs.filter((log) =>
                    log.created_at < nextDay.toISOString()
                );
            }

            return {
                rows: [{ total: filteredLogs.length }],
                rowCount: 1
            };
        }

        if (/^SELECT logs\.id, logs\.action, logs\.created_at, actor\.name AS actor_name, target\.name AS target_name FROM admin_activity_logs logs/i.test(normalizedSql)) {
            let valueIndex = 0;
            let filteredLogs = [...auditLogs];

            if (normalizedSql.includes('logs.action =')) {
                const action = values[valueIndex++];
                filteredLogs = filteredLogs.filter((log) => log.action === action);
            }

            if (normalizedSql.includes('logs.created_at >=')) {
                const startDate = values[valueIndex++];
                filteredLogs = filteredLogs.filter((log) =>
                    log.created_at >= `${startDate}T00:00:00.000Z`
                );
            }

            if (normalizedSql.includes('logs.created_at <')) {
                const endDate = values[valueIndex++];
                const nextDay = new Date(`${endDate}T00:00:00.000Z`);
                nextDay.setUTCDate(nextDay.getUTCDate() + 1);

                filteredLogs = filteredLogs.filter((log) =>
                    log.created_at < nextDay.toISOString()
                );
            }

            const limit = Number(values[valueIndex]);
            const offset = Number(values[valueIndex + 1]);

            filteredLogs.sort((a, b) =>
                b.created_at.localeCompare(a.created_at) || b.id - a.id
            );

            return {
                rows: filteredLogs.slice(offset, offset + limit).map((log, index) => ({
                    id: log.id ?? index + 1,
                    action: log.action,
                    created_at: log.created_at,
                    actor_name: users.find((user) => user.id === log.actor_user_id)?.name ?? null,
                    target_name: users.find((user) => user.id === log.target_user_id)?.name ?? null
                })),
                rowCount: Math.min(limit, Math.max(0, filteredLogs.length - offset))
            };
        }
        if (/^SELECT to_regclass\('public\.users'\)/i.test(normalizedSql)) {
            return {
                rows: [{
                    accounts: true,
                    uploads: true,
                    history: true,
                    analytics: true,
                    admin_activity: true,
                    announcements: true,
                    system_settings: true,
                    feedback_support: true
                }],
                rowCount: 1
            };
        }
        throw new Error(`Unsupported Admin test query: ${normalizedSql}`);
    }

    return { calls, auditLogs, reset, failNextQuery, query };
}

const mockDb = createMockDatabase();
const dbModuleFilename = require.resolve('../config/db');

if (require.cache[dbModuleFilename]) {
    throw new Error('Database module already loaded. Admin test interception refused.');
}

if (Object.keys(require.cache).some((filename) =>
    /node_modules[\\/]+pg(?:[\\/]|$)/i.test(filename)
)) {
    throw new Error('pg is already loaded. Admin test safety check failed.');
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

if (pgLoadAttempted || interceptedDbImports < 1) {
    Module._load = originalModuleLoad;
    throw new Error('Admin test database isolation check failed.');
}

if (require.cache[dbModuleFilename]) {
    Module._load = originalModuleLoad;
    throw new Error('Real database module entered the require cache.');
}

let server;
let baseUrl;

function signToken(id) {
    return jwt.sign(
        { id, email: `user-${id}@example.test` },
        TEST_JWT_SECRET,
        { algorithm: 'HS256', expiresIn: '1h' }
    );
}

async function requestOverview(token) {
    const headers = {};

    if (token) {
        headers.Authorization = `Bearer ${token}`;
    }

    return fetch(`${baseUrl}/api/admin/overview`, { headers });
}
async function requestAccounts(token, query = '') {
    const headers = {};

    if (token) {
        headers.Authorization = `Bearer ${token}`;
    }

    return fetch(`${baseUrl}/api/admin/accounts${query}`, { headers });
}

async function requestReports(token, query = '') {
    const headers = {};

    if (token) {
        headers.Authorization = `Bearer ${token}`;
    }

    return fetch(`${baseUrl}/api/admin/reports${query}`, { headers });
}
async function requestActivity(token, query = '') {
    const headers = {};

    if (token) {
        headers.Authorization = `Bearer ${token}`;
    }

    return fetch(`${baseUrl}/api/admin/activity${query}`, { headers });
}
async function requestAccountStatus(token, id, is_active) {
    const headers = {
        'Content-Type': 'application/json'
    };

    if (token) {
        headers.Authorization = `Bearer ${token}`;
    }

    return fetch(`${baseUrl}/api/admin/accounts/${id}/status`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ is_active })
    });
}
async function requestApplicationStatus(token) {
    const headers = {};

    if (token) {
        headers.Authorization = `Bearer ${token}`;
    }

    return fetch(`${baseUrl}/api/admin/status`, { headers });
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

    if (originalTrustProxy === undefined) {
        delete process.env.TRUST_PROXY;
    } else {
        process.env.TRUST_PROXY = originalTrustProxy;
    }
});

beforeEach(() => {
    mockDb.reset();
});

test('unauthenticated requests are rejected without database access', async () => {
    const response = await requestOverview();
    const body = await response.json();

    assert.equal(response.status, 401);
    assert.equal(body.message, 'Access denied. No token provided');
    assert.equal(mockDb.calls.length, 0);
});

test('invalid JWT is rejected without database access', async () => {
    const response = await requestOverview('invalid-token');

    assert.equal(response.status, 401);
    assert.equal(mockDb.calls.length, 0);
});

test('normal USER cannot access Admin overview', async () => {
    const response = await requestOverview(signToken(101));
    const body = await response.json();

    assert.equal(response.status, 403);
    assert.deepEqual(body, {
        message: 'Administrator access required'
    });

    assert.equal(mockDb.calls.length, 2);
    assert.match(mockDb.calls[0].sql, /^SELECT is_active/i);
    assert.match(mockDb.calls[1].sql, /^SELECT role, is_active/i);
});

test('active ADMIN can access aggregate overview', async () => {
    const response = await requestOverview(signToken(202));
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.deepEqual(body, {
        status: 'success',
        overview: {
            total_accounts: '3',
            active_accounts: '2',
            inactive_accounts: '1',
            total_uploads: '12',
            processed_records: '450'
        }
    });

    assert.equal(mockDb.calls.length, 3);
    assert.match(mockDb.calls[2].sql, /COUNT\(\*\)/i);

    const serialized = JSON.stringify(body).toLowerCase();

    for (const forbiddenField of [
        'password',
        'token',
        'website_url',
        'browser_history',
        'file_name',
        'email'
    ]) {
        assert.equal(
            serialized.includes(forbiddenField),
            false,
            `Admin overview must not expose ${forbiddenField}`
        );
    }
});

test('deactivated ADMIN is denied before role authorization', async () => {
    const response = await requestOverview(signToken(303));
    const body = await response.json();

    assert.equal(response.status, 403);
    assert.deepEqual(body, { message: 'Account unavailable' });
    assert.equal(mockDb.calls.length, 1);
});

test('deleted account is denied', async () => {
    const response = await requestOverview(signToken(999));
    const body = await response.json();

    assert.equal(response.status, 403);
    assert.deepEqual(body, { message: 'Account unavailable' });
    assert.equal(mockDb.calls.length, 1);
});

test('authentication database failure returns a generic 500 response', async () => {
    mockDb.failNextQuery(/^SELECT is_active/i);

    const response = await requestOverview(signToken(202));
    const body = await response.json();

    assert.equal(response.status, 500);
    assert.deepEqual(body, {
        message: 'Authentication service error'
    });
});

test('Admin authorization database failure returns a generic 500 response', async () => {
    mockDb.failNextQuery(/^SELECT role, is_active/i);

    const response = await requestOverview(signToken(202));
    const body = await response.json();

    assert.equal(response.status, 500);
    assert.deepEqual(body, {
        message: 'Authorization service error'
    });
});

test('overview database failure returns a generic 500 response', async () => {
    mockDb.failNextQuery(/SELECT COUNT\(\*\)/i);

    const response = await requestOverview(signToken(202));
    const body = await response.json();

    assert.equal(response.status, 500);
    assert.deepEqual(body, {
        status: 'error',
        message: 'Unable to load dashboard statistics'
    });
});

test('unauthenticated accounts requests are rejected without database access', async () => {
    const response = await requestAccounts();

    assert.equal(response.status, 401);
    assert.equal(mockDb.calls.length, 0);
});

test('invalid JWT cannot access accounts', async () => {
    const response = await requestAccounts('invalid-token');

    assert.equal(response.status, 401);
    assert.equal(mockDb.calls.length, 0);
});

test('normal USER cannot access the accounts list', async () => {
    const response = await requestAccounts(signToken(101));
    const body = await response.json();

    assert.equal(response.status, 403);
    assert.deepEqual(body, {
        message: 'Administrator access required'
    });
    assert.equal(mockDb.calls.length, 2);
});

test('active ADMIN can retrieve paginated accounts without sensitive fields', async () => {
    const response = await requestAccounts(signToken(202));
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.accounts.length, 3);

    assert.deepEqual(body.pagination, {
        page: 1,
        limit: 25,
        total: 3,
        totalPages: 1
    });

    assert.equal(body.accounts[0].id, 303);
    assert.equal(body.accounts[0].is_active, false);
    assert.equal(body.accounts[1].id, 202);
    assert.equal(body.accounts[2].id, 101);

    for (const account of body.accounts) {
        assert.deepEqual(
            Object.keys(account).sort(),
            ['created_at', 'email', 'id', 'is_active', 'name', 'role'].sort()
        );
    }

    const serialized = JSON.stringify(body).toLowerCase();

    for (const forbiddenField of [
        'password',
        'token',
        'browser_history',
        'website_url',
        'file_name'
    ]) {
        assert.equal(
            serialized.includes(forbiddenField),
            false,
            `Accounts response must not expose ${forbiddenField}`
        );
    }
});

test('accounts search uses parameterized SQL values', async () => {
    const response = await requestAccounts(signToken(202), '?search=Admin');
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.pagination.total, 2);
    assert.deepEqual(
        body.accounts.map((account) => account.id),
        [303, 202]
    );

    const countQuery = mockDb.calls.find((call) =>
        /COUNT\(\*\)::int AS total/i.test(call.sql)
    );

    assert.ok(countQuery);
    assert.match(countQuery.sql, /name ILIKE \$1/i);
    assert.equal(countQuery.values[0], '%Admin%');
    assert.equal(countQuery.sql.includes('Admin'), false);
});

test('accounts pagination applies requested page and limit', async () => {
    const response = await requestAccounts(
        signToken(202),
        '?page=2&limit=1'
    );
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.accounts.length, 1);
    assert.equal(body.accounts[0].id, 202);

    assert.deepEqual(body.pagination, {
        page: 2,
        limit: 1,
        total: 3,
        totalPages: 3
    });
});

test('accounts pagination caps the requested limit at 100', async () => {
    const response = await requestAccounts(
        signToken(202),
        '?limit=1000'
    );
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.pagination.limit, 100);
    assert.equal(body.accounts.length, 3);
});

test('accounts count query failure returns a generic 500 response', async () => {
    mockDb.failNextQuery(/^SELECT COUNT\(\*\)::int AS total/i);

    const response = await requestAccounts(signToken(202));
    const body = await response.json();

    assert.equal(response.status, 500);
    assert.deepEqual(body, {
        message: 'Unable to fetch accounts'
    });
});

test('accounts list query failure returns a generic 500 response', async () => {
    mockDb.failNextQuery(/^SELECT id, name, email, role, is_active, created_at/i);

    const response = await requestAccounts(signToken(202));
    const body = await response.json();

    assert.equal(response.status, 500);
    assert.deepEqual(body, {
        message: 'Unable to fetch accounts'
    });
});
test('unauthenticated account status updates are rejected without database access', async () => {
    const response = await requestAccountStatus(null, 101, false);

    assert.equal(response.status, 401);
    assert.equal(mockDb.calls.length, 0);
});

test('normal USER cannot update account status', async () => {
    const response = await requestAccountStatus(signToken(101), 303, true);

    assert.equal(response.status, 403);
    assert.equal(mockDb.calls.some((call) => /^UPDATE users/i.test(call.sql)), false);
});

test('Admin can activate an inactive account', async () => {
    const response = await requestAccountStatus(signToken(202), 303, true);
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.status, 'success');
    assert.equal(body.account.id, 303);
    assert.equal(body.account.is_active, true);

    const update = mockDb.calls.find((call) => /^WITH current_account AS MATERIALIZED/i.test(call.sql));
    assert.ok(update);
    assert.deepEqual(update.values, [true, 303, 202]);
    assert.deepEqual(mockDb.auditLogs, [{
        actor_user_id: 202,
        action: 'ACCOUNT_ACTIVATED',
        target_user_id: 303,
        created_at: '2026-12-20T10:00:00.000Z',
    }]);
});

test('Admin can deactivate another active account', async () => {
    const response = await requestAccountStatus(signToken(202), 101, false);
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.account.id, 101);
    assert.equal(body.account.is_active, false);

    const update = mockDb.calls.find((call) => /^WITH current_account AS MATERIALIZED/i.test(call.sql));
    assert.ok(update);
    assert.deepEqual(update.values, [false, 101, 202]);
    assert.deepEqual(mockDb.auditLogs, [{
        actor_user_id: 202,
        action: 'ACCOUNT_DEACTIVATED',
        target_user_id: 101,
        created_at: '2026-12-20T10:00:00.000Z',
    }]);
});

test('repeating the same account status does not create another activity log', async () => {
    const firstResponse = await requestAccountStatus(signToken(202), 101, false);
    const secondResponse = await requestAccountStatus(signToken(202), 101, false);

    assert.equal(firstResponse.status, 200);
    assert.equal(secondResponse.status, 200);
    assert.equal(mockDb.auditLogs.length, 1);
    assert.deepEqual(mockDb.auditLogs[0], {
        actor_user_id: 202,
        action: 'ACCOUNT_DEACTIVATED',
        target_user_id: 101,
        created_at: '2026-12-20T10:00:00.000Z',
    });
});
test('Admin cannot deactivate their own account', async () => {
    const response = await requestAccountStatus(signToken(202), 202, false);
    const body = await response.json();

    assert.equal(response.status, 403);
    assert.equal(body.message, 'You cannot deactivate your own Admin account');
    assert.equal(mockDb.calls.some((call) => /^UPDATE users/i.test(call.sql)), false);
});

test('account status update rejects invalid account IDs', async () => {
    const response = await requestAccountStatus(signToken(202), 'invalid', true);
    const body = await response.json();

    assert.equal(response.status, 400);
    assert.equal(body.message, 'Invalid account ID');
    assert.equal(mockDb.calls.some((call) => /^UPDATE users/i.test(call.sql)), false);
});

test('account status update requires a boolean value', async () => {
    const response = await requestAccountStatus(signToken(202), 101, 'false');
    const body = await response.json();

    assert.equal(response.status, 400);
    assert.equal(body.message, 'is_active must be a boolean');
    assert.equal(mockDb.calls.some((call) => /^UPDATE users/i.test(call.sql)), false);
});

test('account status update returns 404 for a missing account', async () => {
    const response = await requestAccountStatus(signToken(202), 999, true);
    const body = await response.json();

    assert.equal(response.status, 404);
    assert.equal(body.message, 'Account not found');
});

test('account status database failure returns a generic 500 response', async () => {
    mockDb.failNextQuery(/^WITH current_account AS MATERIALIZED/i);

    const response = await requestAccountStatus(signToken(202), 101, false);
    const body = await response.json();

    assert.equal(response.status, 500);
    assert.deepEqual(body, {
        message: 'Unable to update account status'
    });
});
test('unauthenticated usage reports requests are rejected', async () => {
    const response = await requestReports(null);
    const body = await response.json();

    assert.equal(response.status, 401);
    assert.equal(body.message, 'Access denied. No token provided');
    assert.equal(mockDb.calls.some((call) => /^WITH date_range AS/i.test(call.sql)), false);
});

test('normal USER cannot access usage reports', async () => {
    const response = await requestReports(signToken(101));
    const body = await response.json();

    assert.equal(response.status, 403);
    assert.ok(body.message);
    assert.equal(mockDb.calls.some((call) => /^WITH date_range AS/i.test(call.sql)), false);
});

test('active ADMIN receives aggregate usage reports for the requested date range', async () => {
    const startDate = '2026-01-01';
    const endDate = '2026-01-02';

    const response = await requestReports(
        signToken(202),
        `?startDate=${startDate}&endDate=${endDate}`
    );
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.status, 'success');
    assert.deepEqual(body.range, { startDate, endDate });
    assert.deepEqual(body.daily, [
        {
            date: startDate,
            registrations: 1,
            uploads: 2,
            processed_records: '30'
        },
        {
            date: endDate,
            registrations: 0,
            uploads: 1,
            processed_records: '12'
        }
    ]);

    const reportQuery = mockDb.calls.find((call) =>
        /^WITH date_range AS/i.test(call.sql)
    );

    assert.ok(reportQuery);
    assert.deepEqual(reportQuery.values, [startDate, endDate]);
    assert.match(reportQuery.sql, /generate_series/i);
    assert.match(reportQuery.sql, /created_at/i);
    assert.match(reportQuery.sql, /upload_date/i);
    assert.match(reportQuery.sql, /row_count/i);
    assert.doesNotMatch(reportQuery.sql, /website_url|page_title/i);
    assert.doesNotMatch(reportQuery.sql, /email|password/i);
});

test('usage reports reject invalid calendar dates', async () => {
    const response = await requestReports(
        signToken(202),
        '?startDate=2026-02-30&endDate=2026-03-01'
    );
    const body = await response.json();

    assert.equal(response.status, 400);
    assert.equal(body.message, 'Dates must use the YYYY-MM-DD format');
    assert.equal(mockDb.calls.some((call) => /^WITH date_range AS/i.test(call.sql)), false);
});

test('usage reports reject a start date after the end date', async () => {
    const response = await requestReports(
        signToken(202),
        '?startDate=2026-01-03&endDate=2026-01-01'
    );
    const body = await response.json();

    assert.equal(response.status, 400);
    assert.equal(body.message, 'Start date must be on or before end date');
    assert.equal(mockDb.calls.some((call) => /^WITH date_range AS/i.test(call.sql)), false);
});

test('usage reports reject date ranges longer than 366 days', async () => {
    const response = await requestReports(
        signToken(202),
        '?startDate=2025-01-01&endDate=2026-01-02'
    );
    const body = await response.json();

    assert.equal(response.status, 400);
    assert.equal(body.message, 'Date range cannot exceed 366 days');
    assert.equal(mockDb.calls.some((call) => /^WITH date_range AS/i.test(call.sql)), false);
});

test('usage reports database failure returns a generic 500 response', async () => {
    mockDb.failNextQuery(/^WITH date_range AS/i);

    const response = await requestReports(
        signToken(202),
        '?startDate=2026-01-01&endDate=2026-01-02'
    );
    const body = await response.json();

    assert.equal(response.status, 500);
    assert.deepEqual(body, {
        status: 'error',
        message: 'Unable to load usage reports'
    });
});
test('Admin activity logs reject unauthenticated requests', async () => {
    const response = await requestActivity(null);
    const body = await response.json();

    assert.equal(response.status, 401);
    assert.ok(body.message);
    assert.equal(
        mockDb.calls.some((call) => /admin_activity_logs/.test(call.sql)),
        false
    );
});

test('normal USER cannot access Admin activity logs', async () => {
    const response = await requestActivity(signToken(101));
    const body = await response.json();

    assert.equal(response.status, 403);
    assert.ok(body.message);
    assert.equal(
        mockDb.calls.some((call) => /admin_activity_logs/.test(call.sql)),
        false
    );
});

test('active ADMIN receives activity records with actor and target names', async () => {
    const statusResponse = await requestAccountStatus(signToken(202), 303, true);
    assert.equal(statusResponse.status, 200);

    const response = await requestActivity(signToken(202), '?limit=10');
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.status, 'success');
    assert.equal(body.activities.length, 1);
    assert.deepEqual(body.activities[0], {
        id: 1,
        action: 'ACCOUNT_ACTIVATED',
        created_at: '2026-12-20T10:00:00.000Z',
        actor_name: 'Test Admin',
        target_name: 'Inactive Admin'
    });
    assert.deepEqual(body.pagination, {
        page: 1,
        limit: 10,
        total: 1,
        totalPages: 1
    });

    const listQuery = mockDb.calls.find((call) =>
        /^SELECT logs\.id, logs\.action/.test(call.sql)
    );

    assert.ok(listQuery);
    assert.match(listQuery.sql, /ORDER BY logs\.created_at DESC, logs\.id DESC/i);
    assert.doesNotMatch(listQuery.sql, /email|password|website_url|page_title/i);
});

test('Admin activity logs filter by action and date range', async () => {
    await requestAccountStatus(signToken(202), 303, true);

    const response = await requestActivity(
        signToken(202),
        '?action=ACCOUNT_ACTIVATED&startDate=2026-12-20&endDate=2026-12-20'
    );
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.activities.length, 1);
    assert.equal(body.activities[0].action, 'ACCOUNT_ACTIVATED');

    const countQuery = mockDb.calls.find((call) =>
        /^SELECT COUNT\(\*\)::int AS total FROM admin_activity_logs/.test(call.sql)
    );

    assert.ok(countQuery);
    assert.deepEqual(countQuery.values, [
        'ACCOUNT_ACTIVATED',
        '2026-12-20',
        '2026-12-20'
    ]);
});

test('Admin activity logs apply pagination and cap page size', async () => {
    await requestAccountStatus(signToken(202), 303, true);

    const response = await requestActivity(signToken(202), '?page=2&limit=500');
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.pagination.page, 2);
    assert.equal(body.pagination.limit, 100);
    assert.equal(body.pagination.total, 1);
    assert.equal(body.pagination.totalPages, 1);
    assert.deepEqual(body.activities, []);

    const listQuery = mockDb.calls.find((call) =>
        /^SELECT logs\.id, logs\.action/.test(call.sql)
    );

    assert.deepEqual(listQuery.values, [100, 100]);
});

test('Admin activity logs reject unsupported actions and invalid dates', async () => {
    const invalidQueries = [
        '?action=USER_LOGIN',
        '?startDate=2026-02-30',
        '?endDate=2026-13-01',
        '?startDate=2026-12-21&endDate=2026-12-20',
        '?startDate=2025-01-01&endDate=2026-01-02'
    ];

    for (const query of invalidQueries) {
        const response = await requestActivity(signToken(202), query);
        assert.equal(response.status, 400, `Expected 400 for ${query}`);
    }

    assert.equal(
        mockDb.calls.some((call) => /admin_activity_logs/.test(call.sql)),
        false
    );
});

test('Admin activity log database failure returns a generic 500 response', async () => {
    mockDb.failNextQuery(
        /^SELECT COUNT\(\*\)::int AS total FROM admin_activity_logs/
    );

    const response = await requestActivity(signToken(202));
    const body = await response.json();

    assert.equal(response.status, 500);
    assert.deepEqual(body, {
        status: 'error',
        message: 'Unable to fetch Admin activity logs'
    });
});
test('Application status rejects unauthenticated requests', async () => {
    const response = await requestApplicationStatus(null);
    assert.equal(response.status, 401);
    assert.equal(
        mockDb.calls.some((call) => /^SELECT to_regclass/.test(call.sql)),
        false
    );
});

test('normal USER cannot access application status', async () => {
    const response = await requestApplicationStatus(signToken(101));
    assert.equal(response.status, 403);
    assert.equal(
        mockDb.calls.some((call) => /^SELECT to_regclass/.test(call.sql)),
        false
    );
});

test('active ADMIN receives application database structure checks', async () => {
    const response = await requestApplicationStatus(signToken(202));
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.status, 'success');
    assert.equal(body.checks.length, 8);

    for (const check of body.checks) {
        assert.equal(check.available, true);
        assert.equal(check.status, 'available');
        assert.ok(check.name);
        assert.ok(check.description);
    }
});

test('application status database failure returns a generic 500 response', async () => {
    mockDb.failNextQuery(/^SELECT to_regclass/);

    const response = await requestApplicationStatus(signToken(202));
    const body = await response.json();

    assert.equal(response.status, 500);
    assert.deepEqual(body, {
        status: 'error',
        message: 'Unable to check application status'
    });
});

test('inactive ADMIN cannot access application status', async () => {
    const response = await requestApplicationStatus(signToken(303));

    assert.equal(response.status, 403);
    assert.equal(
        mockDb.calls.some((call) => /^SELECT to_regclass/.test(call.sql)),
        false
    );
});
test('Admin tests use the fake database and never load pg', () => {
    assert.ok(interceptedDbImports > 0);
    assert.equal(pgLoadAttempted, false);
    assert.equal(require.cache[dbModuleFilename], undefined);

    assert.equal(
        Object.keys(require.cache).some((filename) =>
            /node_modules[\\/]+pg(?:[\\/]|$)/i.test(filename)
        ),
        false
    );
});
