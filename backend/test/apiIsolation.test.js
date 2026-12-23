const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const Module = require('node:module');
const path = require('node:path');
const { after, before, beforeEach, test } = require('node:test');
const jwt = require('jsonwebtoken');

const TEST_USERS = [
    { id: 101, name: 'User A', token: null },
    { id: 202, name: 'User B', token: null }
];
const TEST_JWT_SECRET = crypto.randomBytes(32).toString('hex');
const originalJwtSecret = process.env.JWT_SECRET;
process.env.JWT_SECRET = TEST_JWT_SECRET;

const historyFixtures = [
    {
        id: 1101,
        upload_id: 1001,
        user_id: 101,
        domain_id: 901,
        website_url: 'https://alpha.example/one',
        page_title: 'Alpha one',
        visit_time: '2025-04-10 10:00:00',
        visit_count: 2,
        record_type: 'legacy_aggregate',
        hostname: 'alpha.example',
        category_name: 'Technology'
    },
    {
        id: 1102,
        upload_id: 1001,
        user_id: 101,
        domain_id: 902,
        website_url: 'https://beta.example/two',
        page_title: 'Beta two',
        visit_time: '2025-04-11 11:00:00',
        visit_count: 1,
        record_type: 'legacy_aggregate',
        hostname: 'beta.example',
        category_name: 'Education'
    },
    {
        id: 2201,
        upload_id: 2002,
        user_id: 202,
        domain_id: 903,
        website_url: 'https://private-b.example/one',
        page_title: 'Private B one',
        visit_time: '2025-04-10 12:00:00',
        visit_count: 3,
        record_type: 'legacy_aggregate',
        hostname: 'private-b.example',
        category_name: 'Entertainment'
    },
    {
        id: 2202,
        upload_id: 2002,
        user_id: 202,
        domain_id: 903,
        website_url: 'https://private-b.example/two',
        page_title: 'Private B two',
        visit_time: '2025-04-11 13:00:00',
        visit_count: 4,
        record_type: 'legacy_aggregate',
        hostname: 'private-b.example',
        category_name: 'Entertainment'
    }
];

const uploadFixtures = [
    {
        id: 1001,
        user_id: 101,
        file_name: 'user-a.csv',
        file_type: 'csv',
        upload_date: '2025-04-12T10:00:00.000Z',
        status: 'Completed',
        row_count: 2,
        visit_count: 3,
        duplicate_count: 0
    },
    {
        id: 2002,
        user_id: 202,
        file_name: 'user-b.csv',
        file_type: 'csv',
        upload_date: '2025-04-12T11:00:00.000Z',
        status: 'Completed',
        row_count: 2,
        visit_count: 7,
        duplicate_count: 0
    }
];

const categoryFixtures = [
    { id: 1, category_name: 'Technology' },
    { id: 2, category_name: 'Entertainment' },
    { id: 3, category_name: 'Education' },
    { id: 8, category_name: 'Other' }
];

function createFakeDatabase() {
    const calls = [];
    let state;
    let nextQueryError = null;

    function reset() {
        state = {
            history: historyFixtures.map((row) => ({ ...row })),
            uploads: uploadFixtures.map((row) => ({ ...row })),
            categories: categoryFixtures.map((row) => ({ ...row })),
            domains: new Map([
                ['alpha.example', 901],
                ['beta.example', 902],
                ['private-b.example', 903]
            ]),
            domainCategories: new Map([
                ['alpha.example', 1],
                ['beta.example', 3],
                ['private-b.example', 2]
            ]),
            nextUploadId: 3001,
            nextHistoryId: 3001,
            nextDomainId: 9901,
            deletedUploadIds: []
        };
        nextQueryError = null;
        calls.length = 0;
    }

    function setNextQueryError(error) {
        nextQueryError = error;
    }

    function record(sql, values, source) {
        const params = values || [];
        calls.push({
            sql: String(sql).replace(/\s+/g, ' ').trim(),
            values: [...params],
            source
        });
    }

    function ownerFrom(values) {
        const ownerId = Number(values[0]);
        assert.ok(
            TEST_USERS.some((user) => user.id === ownerId),
            `Query must bind a test JWT owner ID first; received ${String(values[0])}`
        );
        return ownerId;
    }

    function assertHistoryOwner(sql, values) {
        assert.match(
            sql,
            /\bbh\.user_id\s*=\s*\$1\b/i,
            'Every browser_history SELECT must bind ownership as bh.user_id = $1'
        );
        return ownerFrom(values);
    }

    function assertUploadOwner(sql, values) {
        assert.match(
            sql,
            /\b(?:uf\.)?user_id\s*=\s*\$1\b/i,
            'Every uploaded_files SELECT must bind ownership as user_id = $1'
        );
        return ownerFrom(values);
    }

    function filterHistory(sql, values, ownerId) {
        let rows = state.history.filter(
            (row) => Number(row.user_id) === ownerId
        );

        const startMatch = /\bbh\.visit_time\s*>=\s*\$(\d+)\s*::date/i.exec(sql);
        if (startMatch) {
            const startDate = String(values[Number(startMatch[1]) - 1]);
            rows = rows.filter((row) => row.visit_time.slice(0, 10) >= startDate);
        }

        const endMatch = /\bbh\.visit_time\s*<\s*\(\$(\d+)\s*::date/i.exec(sql);
        if (endMatch) {
            const endDate = String(values[Number(endMatch[1]) - 1]);
            rows = rows.filter((row) => row.visit_time.slice(0, 10) <= endDate);
        }

        const searchMatch = /\bbh\.website_url\s+ILIKE\s+\$(\d+)/i.exec(sql);
        if (searchMatch) {
            const pattern = String(values[Number(searchMatch[1]) - 1]);
            let regexSource = '^';

            for (let index = 0; index < pattern.length; index += 1) {
                const character = pattern[index];

                if (character === '!' && index + 1 < pattern.length) {
                    index += 1;
                    regexSource += pattern[index].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                } else if (character === '%') {
                    regexSource += '.*';
                } else if (character === '_') {
                    regexSource += '.';
                } else {
                    regexSource += character.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                }
            }

            const searchRegex = new RegExp(`${regexSource}$`, 'i');
            rows = rows.filter((row) =>
                searchRegex.test(String(row.website_url || '')) ||
                searchRegex.test(String(row.page_title || '')) ||
                searchRegex.test(String(row.hostname || ''))
            );
        }
        return rows;
    }

    function byVisitTimeDescending(rows) {
        return [...rows].sort((left, right) =>
            right.visit_time.localeCompare(left.visit_time) || right.id - left.id
        );
    }

    function result(rows) {
        return { rows, rowCount: rows.length };
    }

    function aggregateBy(rows, getKey) {
        const totals = new Map();
        for (const row of rows) {
            const key = getKey(row);
            totals.set(key, (totals.get(key) || 0) + 1);
        }
        return totals;
    }

    function breakdown(rows) {
        return {
            total_visits: rows.reduce((sum, row) => sum + Number(row.visit_count), 0),
            accurate_visit_count: rows.filter((row) => row.record_type === 'visit_event').length,
            legacy_visit_count: rows
                .filter((row) => row.record_type !== 'visit_event')
                .reduce((sum, row) => sum + Number(row.visit_count), 0)
        };
    }

    function timeBreakdown(rows) {
        const accurate = rows.filter((row) => row.record_type === 'visit_event').length;
        const legacy = rows
            .filter((row) => row.record_type !== 'visit_event')
            .reduce((sum, row) => sum + Number(row.visit_count), 0);
        return {
            total_visits: accurate,
            accurate_visit_count: accurate,
            legacy_recorded_visits: legacy,
            recorded_total_visits: accurate + legacy
        };
    }

    function dateBucket(value, unit) {
        const date = new Date(`${value.slice(0, 10)}T00:00:00.000Z`);
        if (unit === 'month') {
            date.setUTCDate(1);
        } else if (unit === 'week') {
            const daysSinceMonday = (date.getUTCDay() + 6) % 7;
            date.setUTCDate(date.getUTCDate() - daysSinceMonday);
        }
        return date.toISOString().slice(0, 10);
    }

    function query(sql, values = []) {
        record(sql, values, 'pool.query');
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

        if (/^SELECT is_active, token_version FROM users WHERE id = \$1$/i.test(normalizedSql)) {
            const userId = Number(values[0]);
            const exists = TEST_USERS.some((user) => user.id === userId);
            return Promise.resolve(result(exists ? [{ is_active: true, token_version: 0 }] : []));
        }

        if (nextQueryError) {
            const error = nextQueryError;
            nextQueryError = null;
            return Promise.reject(error);
        }
        if (/(?:FROM|JOIN) browser_history bh/i.test(normalizedSql)) {
            const ownerId = assertHistoryOwner(normalizedSql, values);
            const rows = filterHistory(normalizedSql, values, ownerId);

            if (/SELECT COUNT\(\*\)::int AS total\b/i.test(normalizedSql)) {
                return Promise.resolve(result([{ total: rows.length }]));
            }

            if (/date_trunc\(/i.test(normalizedSql)) {
                const unitMatch = /date_trunc\(\$(\d+)::text/i.exec(normalizedSql);
                assert.ok(unitMatch, 'Activity query must bind its period unit');
                const unit = values[Number(unitMatch[1]) - 1];
                assert.ok(['day', 'week', 'month'].includes(unit));
                const grouped = new Map();
                for (const row of rows) {
                    const bucket = dateBucket(row.visit_time, unit);
                    grouped.set(bucket, [...(grouped.get(bucket) || []), row]);
                }
                const buckets = [...grouped.entries()]
                    .sort(([left], [right]) => left.localeCompare(right))
                    .map(([bucket, bucketRows]) => ({
                        bucket,
                        record_count: bucketRows.length,
                        ...timeBreakdown(bucketRows)
                    }));
                return Promise.resolve(result(buckets));
            }

            if (/EXTRACT\(HOUR FROM bh\.visit_time\)/i.test(normalizedSql)) {
                if (/d\.hostname AS website_url/i.test(normalizedSql)) {
                    const grouped = new Map();
                    for (const row of rows) {
                        const activity_hour = Number(row.visit_time.slice(11, 13));
                        const key = `${activity_hour}|${row.hostname}`;
                        grouped.set(key, [...(grouped.get(key) || []), row]);
                    }
                    return Promise.resolve(result(
                        [...grouped.entries()]
                            .map(([key, groupedRows]) => {
                                const [hour, website_url] = key.split('|');
                                return {
                                    activity_hour: Number(hour),
                                    website_url,
                                    record_count: groupedRows.length,
                                    ...timeBreakdown(groupedRows)
                                };
                            })
                            .sort((left, right) =>
                                left.activity_hour - right.activity_hour ||
                                right.record_count - left.record_count
                            )
                    ));
                }

                const grouped = new Map();
                for (const row of rows) {
                    const hour = Number(row.visit_time.slice(11, 13));
                    grouped.set(hour, [...(grouped.get(hour) || []), row]);
                }
                return Promise.resolve(result(
                    Array.from({ length: 24 }, (_, activity_hour) => {
                        const groupedRows = grouped.get(activity_hour) || [];
                        return {
                            activity_hour,
                            record_count: groupedRows.length,
                            ...timeBreakdown(groupedRows)
                        };
                    })
                ));
            }

            if (/COUNT\(DISTINCT bh\.website_url\)/i.test(normalizedSql)) {
                const grouped = new Map();
                for (const row of rows) {
                    const existing = grouped.get(row.hostname) || {
                        hostname: row.hostname,
                        category_name: row.category_name || 'Uncategorized',
                        unique_urls: new Set(),
                        rows: []
                    };
                    existing.unique_urls.add(row.website_url);
                    existing.rows.push(row);
                    grouped.set(row.hostname, existing);
                }
                return Promise.resolve(result(
                    [...grouped.values()]
                        .map((item) => ({
                            hostname: item.hostname,
                            category_name: item.category_name,
                            unique_urls: item.unique_urls.size,
                            ...breakdown(item.rows)
                        }))
                        .sort((left, right) =>
                            right.total_visits - left.total_visits ||
                            left.hostname.localeCompare(right.hostname)
                        )
                ));
            }

            if (/COALESCE\(wc\.category_name/i.test(normalizedSql)) {
                const grouped = new Map();
                for (const row of rows) {
                    const category = row.category_name || 'Uncategorized';
                    grouped.set(category, [...(grouped.get(category) || []), row]);
                }
                return Promise.resolve(result(
                    [...grouped.entries()]
                        .map(([category_name, groupedRows]) => ({
                            category_name,
                            ...breakdown(groupedRows)
                        }))
                        .sort((left, right) =>
                            right.total_visits - left.total_visits ||
                            left.category_name.localeCompare(right.category_name)
                        )
                ));
            }

            if (
                /u\.name AS uploader_name/i.test(normalizedSql) &&
                !/\bOFFSET\b/i.test(normalizedSql)
            ) {
                const requestedLimit = Number(values[1]);
                return Promise.resolve(result(
                    byVisitTimeDescending(rows)
                        .filter((row) => {
                            const upload = state.uploads.find(
                                (file) => Number(file.id) === Number(row.upload_id)
                            );
                            return upload && Number(upload.user_id) === ownerId;
                        })
                        .slice(0, requestedLimit)
                        .map((row) => {
                            const user = TEST_USERS.find(
                                (item) => item.id === ownerId
                            );
                            return {
                                id: row.id,
                                website_url: row.website_url,
                                page_title: row.page_title,
                                visit_time: row.visit_time,
                                visit_count: row.visit_count,
                                record_type: row.record_type || 'legacy_aggregate',
                                source_visit_id: row.source_visit_id || null,
                                hostname: row.hostname,
                                uploader_name: user.name,
                                category_name: row.category_name || 'Uncategorized'
                            };
                        })
                ));
            }

            if (/COUNT\(DISTINCT bh\.domain_id\)/i.test(normalizedSql)) {
                return Promise.resolve(result([{
                    ...breakdown(rows),
                    unique_websites: new Set(
                        rows.map((row) => row.domain_id).filter(Boolean)
                    ).size
                }]));
            }

            if (/d\.hostname AS website_url/i.test(normalizedSql)) {
                const grouped = new Map();
                for (const row of rows) {
                    grouped.set(row.hostname, [...(grouped.get(row.hostname) || []), row]);
                }
                const websites = [...grouped.entries()]
                    .map(([website_url, groupedRows]) => ({
                        website_url,
                        ...breakdown(groupedRows)
                    }))
                    .sort((left, right) =>
                        right.total_visits - left.total_visits ||
                        left.website_url.localeCompare(right.website_url)
                    );
                return Promise.resolve(result(
                    /LIMIT 1\b/i.test(normalizedSql) ? websites.slice(0, 1) : websites
                ));
            }

            if (/LIMIT \$\d+ OFFSET \$\d+/i.test(normalizedSql)) {
                const ordered = byVisitTimeDescending(rows);
                const limitMatch = /LIMIT \$(\d+) OFFSET \$(\d+)/i.exec(normalizedSql);
                const limit = Number(values[Number(limitMatch[1]) - 1]);
                const offset = Number(values[Number(limitMatch[2]) - 1]);
                return Promise.resolve(result(
                    ordered.slice(offset, offset + limit).map((row) => {
                        const user = TEST_USERS.find((item) => item.id === ownerId);
                        return {
                            id: row.id,
                            website_url: row.website_url,
                            page_title: row.page_title,
                            visit_time: row.visit_time,
                            visit_count: row.visit_count,
                            record_type: row.record_type || 'legacy_aggregate',
                            source_visit_id: row.source_visit_id || null,
                            hostname: row.hostname,
                            uploader_name: user.name,
                            category_name: row.category_name
                        };
                    })
                ));
            }

            throw new Error(`Unsupported browser_history SELECT in fake DB: ${normalizedSql}`);
        }

        if (/FROM uploaded_files\b/i.test(normalizedSql)) {
            const ownerId = assertUploadOwner(normalizedSql, values);
            const ownedUploads = state.uploads.filter(
                (file) => Number(file.user_id) === ownerId
            );

            if (/COUNT\(\*\)::int AS total_files/i.test(normalizedSql)) {
                return Promise.resolve(result([{ total_files: ownedUploads.length }]));
            }

            if (/FROM uploaded_files uf/i.test(normalizedSql)) {
                const user = TEST_USERS.find((item) => item.id === ownerId);
                return Promise.resolve(result(
                    [...ownedUploads]
                        .sort((left, right) =>
                            right.upload_date.localeCompare(left.upload_date)
                        )
                        .map((file) => ({
                            id: file.id,
                            file_name: file.file_name,
                            file_type: file.file_type,
                            upload_date: file.upload_date,
                            status: file.status,
                            row_count: file.row_count,
                            visit_count: file.visit_count,
                            duplicate_count: file.duplicate_count,
                            uploader_name: user.name,
                            can_delete: true
                        }))
                ));
            }
        }

        throw new Error(`Unsupported fake DB query: ${normalizedSql}`);
    }

    function connect() {
        const transaction = {
            lockedUpload: null
        };

        return Promise.resolve({
            async query(sql, values = []) {
                record(sql, values, 'client.query');
                const normalizedSql = String(sql).replace(/\s+/g, ' ').trim();

                if (/^(BEGIN|COMMIT|ROLLBACK)$/i.test(normalizedSql)) {
                    return result([]);
                }

                if (/^SELECT id, category_name FROM website_categories$/i.test(normalizedSql)) {
                    return result(state.categories.map((row) => ({ ...row })));
                }

                if (/^INSERT INTO uploaded_files\b/i.test(normalizedSql)) {
                    const ownerId = Number(values[0]);
                    assert.ok(TEST_USERS.some((user) => user.id === ownerId));
                    const file = {
                        id: state.nextUploadId++,
                        user_id: ownerId,
                        file_name: values[1],
                        file_type: values[2],
                        status: values[3],
                        upload_date: new Date().toISOString(),
                        row_count: 0,
                        visit_count: 0,
                        duplicate_count: 0
                    };
                    state.uploads.push(file);
                    return result([{ id: file.id }]);
                }

                if (/^INSERT INTO domains\b/i.test(normalizedSql)) {
                    const insertedRows = [];
                    if (values.length === 1) {
                        const hostname = values[0];
                        if (!state.domains.has(hostname)) {
                            state.domains.set(hostname, state.nextDomainId++);
                            state.domainCategories.set(hostname, null);
                        }
                        insertedRows.push({ id: state.domains.get(hostname), hostname });
                    } else {
                        assert.equal(values.length % 2, 0, 'Domain insert values length must be even (pairs of hostname, category_id)');
                        const batchHostnames = new Set();

                        // Validate the complete batch before changing fake database state.
                        for (let offset = 0; offset < values.length; offset += 2) {
                            const hostname = values[offset];
                            assert.ok(
                                !batchHostnames.has(hostname),
                                `PostgreSQL cardinality violation: ON CONFLICT DO UPDATE cannot affect the same row multiple times in a single statement (duplicate hostname: ${hostname})`
                            );
                            batchHostnames.add(hostname);
                        }

                        for (let offset = 0; offset < values.length; offset += 2) {
                            const hostname = values[offset];
                            const categoryId = values[offset + 1];
                            if (!state.domains.has(hostname)) {
                                state.domains.set(hostname, state.nextDomainId++);
                                state.domainCategories.set(hostname, categoryId);
                            } else {
                                const current = state.domainCategories.get(hostname);
                                if (current === null || current === undefined) {
                                    state.domainCategories.set(hostname, categoryId);
                                }
                            }
                            insertedRows.push({ id: state.domains.get(hostname), hostname });
                        }
                    }
                    return result(insertedRows);
                }

                if (/^INSERT INTO browser_history\b/i.test(normalizedSql)) {
                    assert.match(
                        normalizedSql,
                        /ON CONFLICT \(user_id, dedupe_key\) WHERE dedupe_key IS NOT NULL DO NOTHING/i
                    );
                    assert.equal(values.length % 12, 0);

                    const insertedRows = [];
                    for (let offset = 0; offset < values.length; offset += 12) {
                        const [
                            uploadId,
                            ownerIdValue,
                            domainId,
                            websiteUrl,
                            pageTitle,
                            visitTime,
                            visitCount,
                            recordType,
                            sourceVisitId,
                            referringVisitId,
                            transition,
                            dedupeKey
                        ] = values.slice(offset, offset + 12);
                        const ownerId = Number(ownerIdValue);
                        assert.ok(TEST_USERS.some((user) => user.id === ownerId));

                        const upload = state.uploads.find(
                            (file) => Number(file.id) === Number(uploadId)
                        );
                        assert.ok(upload, 'History insert must reference a mock upload');
                        assert.equal(
                            Number(upload.user_id),
                            ownerId,
                            'History and upload owner parameters must match'
                        );

                        const duplicate = state.history.some((row) =>
                            Number(row.user_id) === ownerId &&
                            row.dedupe_key &&
                            row.dedupe_key === dedupeKey
                        );
                        if (duplicate) {
                            continue;
                        }

                        const hostname = new URL(websiteUrl).hostname
                            .toLowerCase()
                            .replace(/^www\./, '');
                        const row = {
                            id: state.nextHistoryId++,
                            upload_id: Number(uploadId),
                            user_id: ownerId,
                            domain_id: domainId,
                            website_url: websiteUrl,
                            page_title: pageTitle,
                            visit_time: visitTime,
                            visit_count: Number(visitCount),
                            record_type: recordType,
                            source_visit_id: sourceVisitId,
                            referring_visit_id: referringVisitId,
                            transition,
                            dedupe_key: dedupeKey,
                            hostname,
                            category_name: 'Other'
                        };
                        state.history.push(row);
                        insertedRows.push({ visit_count: row.visit_count, record_type: row.record_type });
                    }

                    return {
                        rows: insertedRows,
                        rowCount: insertedRows.length
                    };
                }

                if (/^UPDATE uploaded_files\b/i.test(normalizedSql)) {
                    const file = state.uploads.find(
                        (item) => Number(item.id) === Number(values[7]) &&
                            Number(item.user_id) === Number(values[8])
                    );
                    assert.ok(file, 'Upload update must reference a mock upload');
                    file.row_count = Number(values[0]);
                    file.visit_count = Number(values[1]);
                    file.duplicate_count = Number(values[2]);
                    file.status = values[3];
                    file.import_format = values[4];
                    file.visit_event_count = Number(values[5]);
                    file.legacy_aggregate_count = Number(values[6]);
                    return result([]);
                }

                if (/^SELECT id FROM uploaded_files\b/i.test(normalizedSql)) {
                    assert.match(
                        normalizedSql,
                        /WHERE id = \$1 AND user_id = \$2 FOR UPDATE/i
                    );
                    const file = state.uploads.find(
                        (item) =>
                            Number(item.id) === Number(values[0]) &&
                            Number(item.user_id) === Number(values[1])
                    );
                    transaction.lockedUpload = file || null;
                    return result(file ? [{ id: file.id }] : []);
                }

                if (/^DELETE FROM uploaded_files\b/i.test(normalizedSql)) {
                    assert.ok(
                        transaction.lockedUpload &&
                        Number(transaction.lockedUpload.id) === Number(values[0]),
                        'Upload deletion requires the same-user locked upload'
                    );
                    state.deletedUploadIds.push(Number(values[0]));
                    state.uploads = state.uploads.filter(
                        (file) => Number(file.id) !== Number(values[0])
                    );
                    state.history = state.history.filter(
                        (row) => Number(row.upload_id) !== Number(values[0])
                    );
                    return result([]);
                }

                throw new Error(`Unsupported fake DB client query: ${normalizedSql}`);
            },
            release() {}
        });
    }

    reset();

    return {
        calls,
        state: () => state,
        reset,
        setNextQueryError,
        query,
        connect
    };
}

const fakeDb = createFakeDatabase();
const dbModuleFilename = require.resolve('../config/db');
if (require.cache[dbModuleFilename]) {
    throw new Error(
        'Database module was already loaded; refusing to run API isolation tests.'
    );
}

const pgCacheEntries = Object.keys(require.cache).filter((filename) =>
    /node_modules[\\/]+pg(?:[\\/]|$)/i.test(filename)
);
if (pgCacheEntries.length > 0) {
    throw new Error(
        'The pg module was already loaded; refusing to run API isolation tests.'
    );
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
            return fakeDb;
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

for (const user of TEST_USERS) {
    user.token = jwt.sign(
        { id: user.id, email: `user-${user.id}@example.test` },
        TEST_JWT_SECRET,
        { expiresIn: '10m' }
    );
}

let server;
let baseUrl;
const initialHistoryLength = historyFixtures.length;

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

beforeEach(() => {
    fakeDb.reset();
});

function otherUser(user) {
    return TEST_USERS.find((candidate) => candidate.id !== user.id);
}

function userToken(user) {
    return `Bearer ${user.token}`;
}

async function requestApi(route, options = {}) {
    const headers = { ...(options.headers || {}) };
    if (options.user) {
        headers.Authorization = userToken(options.user);
    } else if (options.token) {
        headers.Authorization = options.token;
    }

    return fetch(new URL(route, baseUrl), {
        method: options.method || 'GET',
        headers,
        body: options.body
    });
}

function assertHistoryCallsBelongTo(user, calls) {
    const historyCalls = calls.filter((call) =>
        /(?:FROM|JOIN) browser_history bh/i.test(call.sql)
    );
    assert.ok(historyCalls.length > 0, 'Expected a browser_history query');

    for (const call of historyCalls) {
        assert.match(call.sql, /\bbh\.user_id\s*=\s*\$1\b/i);
        assert.equal(Number(call.values[0]), user.id);
    }
}

function assertUploadCallsBelongTo(user, calls) {
    const uploadCalls = calls.filter((call) =>
        /FROM uploaded_files\b/i.test(call.sql)
    );
    assert.ok(uploadCalls.length > 0, 'Expected an uploaded_files query');

    for (const call of uploadCalls) {
        assert.match(call.sql, /\b(?:uf\.)?user_id\s*=\s*\$1\b/i);
        assert.equal(Number(call.values[0]), user.id);
    }
}

test('all eight analytics endpoints isolate both authenticated users', async (t) => {
    const endpoints = [
        '/summary',
        '/categories',
        '/websites',
        '/domains',
        '/activity',
        '/hourly',
        '/hourly-websites',
        '/recent'
    ];

    for (const user of TEST_USERS) {
        const other = otherUser(user);
        for (const endpoint of endpoints) {
            await t.test(`${endpoint} is scoped to user ${user.id}`, async () => {
                fakeDb.reset();
                const query = endpoint === '/recent'
                    ? '?limit=1'
                    : endpoint === '/activity'
                        ? '?startDate=2025-04-10&endDate=2025-04-11&period=weekly'
                        : '?startDate=2025-04-10&endDate=2025-04-11';
                const start = fakeDb.calls.length;
                const response = await requestApi(
                    `/api/analytics${endpoint}${query}&userId=${other.id}`,
                    { user }
                );
                const body = await response.json();
                const calls = fakeDb.calls.slice(start);

                assert.equal(response.status, 200);
                assertHistoryCallsBelongTo(user, calls);
                assert.ok(
                    !JSON.stringify(body).includes(
                        user.id === 101 ? 'private-b.example' : 'alpha.example'
                    ),
                    'Response must not include the other userÃ¢â‚¬â„¢s browsing data'
                );

                if (endpoint === '/summary') {
                    assertUploadCallsBelongTo(user, calls);
                    assert.equal(body.total_files, 1);
                }

                if (endpoint === '/activity') {
                    const activityCall = calls.find((call) =>
                        /date_trunc\(/i.test(call.sql)
                    );
                    assert.match(activityCall.sql, /bh\.visit_time >= \$2::date/i);
                    assert.match(activityCall.sql, /bh\.visit_time < \(\$3::date/i);
                    assert.match(activityCall.sql, /date_trunc\(\$4::text/i);
                    assert.deepEqual(activityCall.values, [
                        user.id,
                        '2025-04-10',
                        '2025-04-11',
                        'week'
                    ]);
                }

                if (endpoint === '/hourly') {
                    assert.equal(body.length, 24);
                    assert.deepEqual(
                        body.map((row) => row.activity_hour),
                        Array.from({ length: 24 }, (_, hour) => hour)
                    );
                    // All 24 hours, zero-filled. Lifetime visit_count must
                    // not land in the last-visit hour as total_visits.
                    assert.equal(
                        body.reduce((sum, row) => sum + row.record_count, 0),
                        2
                    );
                    const hourlyCall = calls.find((call) =>
                        /generate_series\(0, 23\)/i.test(call.sql)
                    );
                    assert.ok(hourlyCall);
                    assert.match(hourlyCall.sql, /record_type = 'visit_event'/i);
                }

                if (endpoint === '/activity') {
                    assert.equal(
                        body.buckets.reduce(
                            (sum, row) => sum + row.record_count,
                            0
                        ),
                        2
                    );
                }

                if (endpoint === '/recent') {
                    const recentCall = calls.find((call) =>
                        /u\.name AS uploader_name/i.test(call.sql)
                    );
                    assert.match(recentCall.sql, /bh\.user_id = \$1/i);
                    assert.match(recentCall.sql, /uf\.user_id = \$1/i);
                    assert.match(recentCall.sql, /LIMIT \$2/i);
                    assert.deepEqual(recentCall.values, [user.id, 1]);
                }
            });
        }
    }
});

test('history search treats LIKE special characters literally and remains user-scoped', async () => {
    const cases = [
        { term: '%', expectedPattern: '%!%%' },
        { term: '_', expectedPattern: '%!_%' },
        { term: '!', expectedPattern: '%!!%' },
        { term: '\\', expectedPattern: '%\\%' }
    ];

    for (let caseIndex = 0; caseIndex < cases.length; caseIndex += 1) {
        const { term, expectedPattern } = cases[caseIndex];
        fakeDb.reset();

        const ownerRow = {
            id: 9100 + caseIndex,
            upload_id: 1001,
            user_id: 101,
            domain_id: 990 + caseIndex,
            website_url: `https://owner.example/special-${caseIndex}`,
            page_title: `Literal ${term} search marker`,
            visit_time: '2025-04-12 10:00:00',
            visit_count: 1,
            hostname: 'owner.example',
            category_name: 'Technology'
        };

        const otherUserRow = {
            ...ownerRow,
            id: 9200 + caseIndex,
            upload_id: 2002,
            user_id: 202,
            domain_id: 1090 + caseIndex,
            website_url: `https://private.example/special-${caseIndex}`,
            page_title: `Literal ${term} search marker`,
            hostname: 'private.example'
        };

        fakeDb.state().history.push(ownerRow, otherUserRow);

        const start = fakeDb.calls.length;
        const response = await requestApi(
            `/api/history?userId=202&search=${encodeURIComponent(term)}`,
            { user: TEST_USERS[0] }
        );
        const body = await response.json();
        const calls = fakeDb.calls.slice(start);

        assert.equal(response.status, 200, `Search for ${JSON.stringify(term)} should succeed`);
        assert.equal(body.pagination.total, 1);
        assert.equal(body.records.length, 1);
        assert.equal(body.records[0].id, ownerRow.id);
        assert.ok(!Object.prototype.hasOwnProperty.call(body.records[0], 'user_id'));

        const countCall = calls.find((call) =>
            /SELECT COUNT\(\*\)::int AS total/i.test(call.sql)
        );
        const recordsCall = calls.find((call) =>
            /LIMIT \$\d+ OFFSET \$\d+/i.test(call.sql)
        );

        assert.ok(countCall, 'Expected a history count query');
        assert.ok(recordsCall, 'Expected a history records query');

        assertHistoryCallsBelongTo(TEST_USERS[0], calls);

        assert.equal(countCall.values[1], expectedPattern);
        assert.equal(recordsCall.values[1], expectedPattern);

        for (const call of [countCall, recordsCall]) {
            assert.equal(
                (call.sql.match(/ESCAPE '!'/g) || []).length,
                3,
                'All three ILIKE expressions must use the explicit escape character'
            );
        }
    }
});
test('history count, search, dates and pagination use only the JWT owner', async () => {
    for (const user of TEST_USERS) {
        fakeDb.reset();
        const other = otherUser(user);
        const start = fakeDb.calls.length;
        const response = await requestApi(
            `/api/history?userId=${other.id}&search=example&startDate=2025-04-10&endDate=2025-04-11&page=2&limit=1`,
            { user }
        );
        const body = await response.json();
        const calls = fakeDb.calls.slice(start);

        assert.equal(response.status, 200);
        assert.equal(body.pagination.total, 2);
        assert.equal(body.pagination.page, 2);
        assert.equal(body.pagination.limit, 1);
        assert.equal(body.pagination.totalPages, 2);
        assert.equal(body.records.length, 1);
        assert.ok(body.records.every((record) =>
            user.id === 101
                ? record.website_url.includes('alpha.example') ||
                  record.website_url.includes('beta.example')
                : record.website_url.includes('private-b.example')
        ));

        const countCall = calls.find((call) =>
            /SELECT COUNT\(\*\)::int AS total/i.test(call.sql)
        );
        const recordsCall = calls.find((call) =>
            /LIMIT \$\d+ OFFSET \$\d+/i.test(call.sql)
        );
        assert.ok(countCall);
        assert.ok(recordsCall);
        assertHistoryCallsBelongTo(user, calls);
        assert.deepEqual(countCall.values, [
            user.id,
            '2025-04-10',
            '2025-04-11',
            '%example%'
        ]);
        assert.deepEqual(recordsCall.values, [
            user.id,
            '2025-04-10',
            '2025-04-11',
            '%example%',
            1,
            1
        ]);
    }
});

test('upload listing returns only the authenticated userÃ¢â‚¬â„¢s files', async () => {
    for (const user of TEST_USERS) {
        fakeDb.reset();
        const other = otherUser(user);
        const response = await requestApi(
            `/api/history/uploads?userId=${other.id}`,
            { user }
        );
        const body = await response.json();

        assert.equal(response.status, 200);
        assert.equal(body.length, 1);
        assert.equal(body[0].user_id, undefined);
        assert.equal(
            body[0].file_name,
            user.id === 101 ? 'user-a.csv' : 'user-b.csv'
        );
        assertUploadCallsBelongTo(user, fakeDb.calls);
    }
});

test('cross-user upload deletion is rejected without deleting data', async () => {
    const userA = TEST_USERS[0];
    const uploadOwnedByB = fakeDb.state().uploads.find(
        (file) => Number(file.user_id) === TEST_USERS[1].id
    );

    const response = await requestApi(
        `/api/history/uploads/${uploadOwnedByB.id}?userId=${TEST_USERS[1].id}`,
        {
            user: userA,
            method: 'DELETE',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ userId: TEST_USERS[1].id })
        }
    );
    const body = await response.json();

    assert.equal(response.status, 404);
    assert.equal(body.message, 'Uploaded file not found');
    assert.deepEqual(fakeDb.state().deletedUploadIds, []);
    assert.ok(
        fakeDb.state().uploads.some(
            (file) => Number(file.id) === Number(uploadOwnedByB.id)
        )
    );

    const ownershipCheck = fakeDb.calls.find((call) =>
        /SELECT id FROM uploaded_files/i.test(call.sql)
    );
    assert.deepEqual(ownershipCheck.values, [uploadOwnedByB.id, userA.id]);
    assert.equal(
        fakeDb.calls.some((call) => /^DELETE FROM uploaded_files/i.test(call.sql)),
        false
    );
});

test('duplicate upload behavior is isolated by authenticated user ID', async () => {
    const csv = [
        'URL,Title,Visit Time',
        'https://same.example/path,Same page,2025-06-01 09:00:00'
    ].join('\n');

    async function uploadAs(user) {
        const form = new FormData();
        form.append('userId', String(otherUser(user).id));
        form.append(
            'file',
            new Blob([csv], { type: 'text/csv' }),
            'same-history.csv'
        );
        return requestApi('/api/history/upload', {
            user,
            method: 'POST',
            body: form
        });
    }

    const firstA = await uploadAs(TEST_USERS[0]);
    const firstABody = await firstA.json();
    assert.equal(firstA.status, 201);
    assert.equal(firstABody.imported_records, 1);
    assert.equal(firstABody.duplicates, 0);

    const repeatA = await uploadAs(TEST_USERS[0]);
    const repeatABody = await repeatA.json();
    assert.equal(repeatA.status, 201);
    assert.equal(repeatABody.imported_records, 0);
    assert.equal(repeatABody.duplicates, 1);

    const firstB = await uploadAs(TEST_USERS[1]);
    const firstBBody = await firstB.json();
    assert.equal(firstB.status, 201);
    assert.equal(firstBBody.imported_records, 1);
    assert.equal(firstBBody.duplicates, 0);

    const importedRows = fakeDb.state().history.filter((row) =>
        row.website_url === 'https://same.example/path'
    );
    assert.equal(importedRows.length, 2);
    assert.deepEqual(
        importedRows.map((row) => Number(row.user_id)).sort((left, right) => left - right),
        [101, 202]
    );

    const historyInserts = fakeDb.calls.filter((call) =>
        /^INSERT INTO browser_history\b/i.test(call.sql)
    );
    assert.equal(historyInserts.length, 3);
    for (const insert of historyInserts) {
        assert.match(
            insert.sql,
            /ON CONFLICT \(user_id, dedupe_key\) WHERE dedupe_key IS NOT NULL DO NOTHING/i
        );
        for (let offset = 0; offset < insert.values.length; offset += 12) {
            assert.ok([101, 202].includes(Number(insert.values[offset + 1])));
        }
    }
});

test('unauthenticated and invalid-token requests never query the fake database', async () => {
    const protectedRoutes = [
        '/api/history',
        '/api/history/uploads',
        '/api/history/uploads/2002',
        '/api/history/upload',
        '/api/analytics/summary',
        '/api/analytics/categories',
        '/api/analytics/websites',
        '/api/analytics/domains',
        '/api/analytics/activity',
        '/api/analytics/hourly',
        '/api/analytics/hourly-websites',
        '/api/analytics/recent'
    ];

    for (const route of protectedRoutes) {
        for (const token of [null, 'Bearer invalid-token']) {
            fakeDb.reset();
            const response = await requestApi(route, {
                method: route.endsWith('/upload') ? 'POST' :
                    route.includes('/uploads/2002') ? 'DELETE' : 'GET',
                token: token || undefined
            });
            assert.equal(response.status, 401, `${route} token=${Boolean(token)}`);
            assert.equal(fakeDb.calls.length, 0, `${route} must not query the database`);
        }
    }
});

test('frontend API callers do not include ownership IDs', () => {
    const frontendFiles = [
        '../../frontend/src/pages/Dashboard.jsx',
        '../../frontend/src/pages/Analytics.jsx',
        '../../frontend/src/pages/History.jsx',
        '../../frontend/src/pages/Upload.jsx',
        '../../frontend/src/services/analyticsService.js',
        '../../frontend/src/services/historyService.js'
    ];

    for (const relativePath of frontendFiles) {
        const filename = path.resolve(__dirname, relativePath);
        const source = fs.readFileSync(filename, 'utf8');

        const apiRequests = source.match(
            /\b(?:api|axios)\.(?:get|post|put|patch|delete)\s*\([\s\S]*?\);/g
        ) || [];

        for (const request of apiRequests) {
            assert.doesNotMatch(
                request,
                /\b(?:userId|user_id)\b/i,
                `${relativePath} must not send a user ID in an API request`
            );
        }
    }
});
test('fake database interception is active and the pg tripwire remains clear', () => {
    assert.ok(interceptedDbImports > 0);
    assert.equal(pgLoadAttempted, false);
    assert.equal(require.cache[dbModuleFilename], undefined);
    assert.equal(fakeDb.state().history.length, initialHistoryLength);
    assert.equal(
        Object.keys(require.cache).some((filename) =>
            /node_modules[\\/]+pg(?:[\\/]|$)/i.test(filename)
        ),
        false
    );
});

test('GET /api/history separates 400 date validation errors from 500 database failures', async (t) => {
    const user = TEST_USERS[0];
    const invalidCases = [
        {
            name: 'invalid startDate returns 400',
            query: '?startDate=2026-02-30',
            expectedMessage: 'Invalid start date. Use YYYY-MM-DD'
        },
        {
            name: 'invalid endDate returns 400',
            query: '?endDate=not-a-date',
            expectedMessage: 'Invalid end date. Use YYYY-MM-DD'
        },
        {
            name: 'startDate later than endDate returns 400',
            query: '?startDate=2025-04-12&endDate=2025-04-10',
            expectedMessage: 'Start date cannot be after end date'
        }
    ];

    for (const testCase of invalidCases) {
        await t.test(testCase.name, async () => {
            fakeDb.reset();
            const response = await requestApi(`/api/history${testCase.query}`, { user });
            const body = await response.json();

            assert.equal(response.status, 400);
            assert.equal(body.message, testCase.expectedMessage);
            assert.equal(fakeDb.calls.length, 1);
        });
    }

    await t.test('simulated database failure returns 500 without leaking DB details', async () => {
        fakeDb.reset();
        const rawDbMessage = 'FATAL: password authentication failed for user "neon_internal" at 10.0.0.99:5432';
        fakeDb.setNextQueryError(new Error(rawDbMessage));

        const response = await requestApi('/api/history?startDate=2025-04-10', { user });
        const body = await response.json();

        assert.equal(response.status, 500);
        assert.deepEqual(body, { message: 'Error fetching browser history' });
        assert.equal(JSON.stringify(body).includes('neon_internal'), false);
        assert.equal(JSON.stringify(body).includes('FATAL'), false);
        assert.equal(fakeDb.calls.length, 2);
    });
});

test('analytics endpoints separate 400 date validation errors from 500 database failures', async (t) => {
    const user = TEST_USERS[0];
    const dateFilteredEndpoints = [
        { path: '/summary', errorMessage: 'Error fetching dashboard summary' },
        { path: '/categories', errorMessage: 'Error fetching category analytics' },
        { path: '/websites', errorMessage: 'Error fetching website analytics' },
        { path: '/domains', errorMessage: 'Error fetching domain analytics' },
        { path: '/activity', errorMessage: 'Error fetching browsing activity' },
        { path: '/hourly', errorMessage: 'Error fetching hourly activity' },
        { path: '/hourly-websites', errorMessage: 'Error fetching hourly website analytics' }
    ];

    const invalidCases = [
        {
            label: 'invalid startDate',
            query: '?startDate=2026-02-30',
            expectedMessage: 'Invalid start date. Use YYYY-MM-DD'
        },
        {
            label: 'invalid endDate',
            query: '?endDate=2026-13-01',
            expectedMessage: 'Invalid end date. Use YYYY-MM-DD'
        },
        {
            label: 'startDate later than endDate',
            query: '?startDate=2025-04-12&endDate=2025-04-10',
            expectedMessage: 'Start date cannot be after end date'
        }
    ];

    for (const endpoint of dateFilteredEndpoints) {
        for (const testCase of invalidCases) {
            await t.test(`${endpoint.path} ${testCase.label} returns 400`, async () => {
                fakeDb.reset();
                const response = await requestApi(`/api/analytics${endpoint.path}${testCase.query}`, { user });
                const body = await response.json();

                assert.equal(response.status, 400);
                assert.equal(body.message, testCase.expectedMessage);
                assert.equal(fakeDb.calls.length, 1);
            });
        }

        await t.test(`${endpoint.path} database failure returns 500 without leaking DB details`, async () => {
            fakeDb.reset();
            const rawDbMessage = 'relation "browser_history" permission denied on internal_host_5432';
            fakeDb.setNextQueryError(new Error(rawDbMessage));

            const response = await requestApi(`/api/analytics${endpoint.path}?startDate=2025-04-10`, { user });
            const body = await response.json();

            assert.equal(response.status, 500);
            assert.deepEqual(body, { message: endpoint.errorMessage });
            assert.equal(JSON.stringify(body).includes('browser_history'), false);
            assert.equal(JSON.stringify(body).includes('internal_host_5432'), false);
            assert.equal(fakeDb.calls.length, 2);
        });
    }

    await t.test('/recent database failure returns 500 without leaking DB details', async () => {
        fakeDb.reset();
        fakeDb.setNextQueryError(new Error('ECONNREFUSED 10.0.0.42:5432'));

        const response = await requestApi('/api/analytics/recent?limit=5', { user });
        const body = await response.json();

        assert.equal(response.status, 500);
        assert.deepEqual(body, { message: 'Error fetching recent activity' });
        assert.equal(JSON.stringify(body).includes('ECONNREFUSED'), false);
        assert.equal(JSON.stringify(body).includes('5432'), false);
        assert.equal(fakeDb.calls.length, 2);
    });
});

test('fake database domain category and batching behavior matches PostgreSQL COALESCE', async () => {
    fakeDb.reset();
    const client = await fakeDb.connect();

    // 1. New hostname must store its incoming category
    const res1 = await client.query(
        'INSERT INTO domains (hostname, category_id) VALUES ($1, $2) RETURNING id, hostname',
        ['new.example', 5]
    );
    assert.equal(res1.rows.length, 1);
    assert.equal(res1.rows[0].hostname, 'new.example');
    assert.equal(fakeDb.state().domainCategories.get('new.example'), 5);
    const newId = res1.rows[0].id;

    // 2. Existing non-null category must remain unchanged (alpha.example is 1 from reset)
    const res2 = await client.query(
        'INSERT INTO domains (hostname, category_id) VALUES ($1, $2) RETURNING id, hostname',
        ['alpha.example', 8]
    );
    assert.equal(res2.rows[0].id, 901);
    assert.equal(fakeDb.state().domainCategories.get('alpha.example'), 1, 'Existing non-null category must be preserved');

    // 3. Existing null category must be filled by incoming category
    fakeDb.state().domains.set('null.example', 999);
    fakeDb.state().domainCategories.set('null.example', null);

    await client.query(
        'INSERT INTO domains (hostname, category_id) VALUES ($1, $2) RETURNING id, hostname',
        ['null.example', 3]
    );
    assert.equal(fakeDb.state().domainCategories.get('null.example'), 3, 'Existing null category must be filled');

    // 4. Batching with UNIQUE hostnames and order preservation
    const res4 = await client.query(
        'INSERT INTO domains (hostname, category_id) VALUES ($1, $2), ($3, $4) RETURNING id, hostname',
        ['batch1.example', 2, 'batch2.example', 4]
    );
    assert.equal(res4.rows.length, 2);
    assert.equal(res4.rows[0].hostname, 'batch1.example');
    assert.equal(res4.rows[1].hostname, 'batch2.example');
    assert.notEqual(res4.rows[0].id, res4.rows[1].id);

    assert.equal(fakeDb.state().domainCategories.get('batch1.example'), 2);
    assert.equal(fakeDb.state().domainCategories.get('batch2.example'), 4);

    // 5. Returned rows must preserve correct hostname-to-domain-ID mapping
    for (const row of res4.rows) {
        assert.equal(fakeDb.state().domains.get(row.hostname), row.id);
    }

    // 6. Fake database must reject duplicate hostnames atomically.
    const domainCountBeforeDuplicate = fakeDb.state().domains.size;
    const nextDomainIdBeforeDuplicate = fakeDb.state().nextDomainId;

    await assert.rejects(
        client.query(
            'INSERT INTO domains (hostname, category_id) VALUES ($1, $2), ($3, $4)',
            ['dup.example', 1, 'dup.example', 2]
        ),
        /PostgreSQL cardinality violation/
    );

    assert.equal(fakeDb.state().domains.size, domainCountBeforeDuplicate);
    assert.equal(fakeDb.state().nextDomainId, nextDomainIdBeforeDuplicate);
    assert.equal(fakeDb.state().domains.has('dup.example'), false);
});


test('upload route splits more than 1000 unique hostnames into multiple domain INSERT batches', async () => {
    fakeDb.reset();
    const user = TEST_USERS[0];

    const rows = ['URL,Title,Visit Time'];
    for (let i = 0; i < 1001; i++) {
        rows.push(`https://host${i}.example/page,Page ${i},2025-05-01 10:00:00`);
    }

    const form = new FormData();
    form.append('file', new Blob([rows.join('\n')], { type: 'text/csv' }), 'chunked.csv');
    form.append('userId', String(user.id));

    const start = fakeDb.calls.length;
    const response = await requestApi('/api/history/upload', {
        user,
        method: 'POST',
        body: form
    });

    assert.equal(response.status, 201);

    const domainInserts = fakeDb.calls
        .slice(start)
        .filter(call => /^INSERT INTO domains\b/i.test(call.sql));

    assert.equal(domainInserts.length, 2, '1,001 unique hostnames must produce exactly two domain INSERT batches');

    const batchSizes = domainInserts.map(call => call.values.length / 2);
    assert.deepEqual(batchSizes, [1000, 1]);

    const allHostnames = domainInserts.flatMap(call =>
        call.values.filter((value, index) => index % 2 === 0)
    );

    assert.equal(allHostnames.length, 1001);
    assert.equal(new Set(allHostnames).size, 1001);
    assert.ok(allHostnames.includes('host0.example'));
    assert.ok(allHostnames.includes('host1000.example'));
});
test('upload route deduplicates repeated CSV hostnames before domain INSERT', async () => {
    fakeDb.reset();
    const user = TEST_USERS[0];

    // CSV with two different URLs but same hostname
    const csv = [
        'URL,Title,Visit Time',
        'https://dedup.example/page1,Page 1,2025-05-01 10:00:00',
        'https://dedup.example/page2,Page 2,2025-05-01 11:00:00'
    ].join('\n');

    const form = new FormData();
    form.append('file', new Blob([csv], { type: 'text/csv' }), 'dedup.csv');
    form.append('userId', String(user.id));

    const start = fakeDb.calls.length;
    const response = await requestApi('/api/history/upload', {
        user,
        method: 'POST',
        body: form
    });

    assert.equal(response.status, 201);

    const calls = fakeDb.calls.slice(start);
    const domainInserts = calls.filter(c => /^INSERT INTO domains\b/i.test(c.sql));
    assert.ok(domainInserts.length > 0, 'Upload must execute at least one domain INSERT');

    // Verify that the hostname 'dedup.example' appears only once in the domain INSERT values
    for (const call of domainInserts) {
        const hostnames = [];
        for (let i = 0; i < call.values.length; i += 2) {
            hostnames.push(call.values[i]);
        }
        const unique = new Set(hostnames);
        assert.equal(hostnames.length, unique.size, 'The domain INSERT must contain only unique hostnames');
        assert.ok(unique.has('dedup.example'));
    }
});
