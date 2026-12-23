const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { parseHistoryCsv } = require('../services/csvParser');

const buffer = (text) => Buffer.from(text, 'utf8');

test('individual visits retain separate timestamps and visit ids', async () => {
    const result = await parseHistoryCsv(buffer([
        'url,title,visit_time,visit_id,referring_visit_id,transition,record_type',
        'https://example.com/,Example,2026-12-23 09:00:00,101,,typed,visit_event',
        'https://example.com/,Example,2026-12-23 09:30:00,102,101,link,visit_event',
        'https://example.com/,Example,2026-12-23 10:00:00,103,102,link,visit_event',
        'https://example.com/,Example,2026-12-23 11:00:00,104,103,link,visit_event',
        'https://example.com/,Example,2026-12-23 14:00:00,105,104,link,visit_event'
    ].join('\n')));

    assert.equal(result.format, 'visit_event');
    assert.equal(result.visitEventCount, 5);
    assert.deepEqual(
        result.records.map((record) => record.visitTime.slice(11, 13)),
        ['09', '09', '10', '11', '14']
    );
    assert.equal(new Set(result.records.map((record) => record.dedupeKey)).size, 5);
    assert.ok(result.records.every((record) => record.visitCount === 1));
});

test('legacy aggregate CSV is explicitly marked and not upgraded', async () => {
    const result = await parseHistoryCsv(buffer([
        'url,title,visit_count,last_visit_time',
        'https://example.com/,Example,5,2026-12-23 14:00:00'
    ].join('\n')));

    assert.equal(result.format, 'legacy_aggregate');
    assert.equal(result.records[0].recordType, 'legacy_aggregate');
    assert.equal(result.records[0].visitCount, 5);
    assert.equal(result.records[0].sourceVisitId, null);
});

test('visit_event rows reject aggregated visit counts and bad types', async () => {
    await assert.rejects(
        parseHistoryCsv(buffer([
            'url,visit_time,visit_id,visit_count,record_type',
            'https://example.com/,2026-12-23 09:00:00,101,5,visit_event'
        ].join('\n'))),
        /CSV validation failed/
    );

    await assert.rejects(
        parseHistoryCsv(buffer([
            'url,visit_time,record_type',
            'https://example.com/,2026-12-23 09:00:00,guessed'
        ].join('\n'))),
        /CSV validation failed/
    );
});

test('CSV validation rejects invalid URL, timestamp, count and row overflow', async () => {
    await assert.rejects(
        parseHistoryCsv(buffer('url,visit_time\nnot-a-url,2026-12-23 09:00:00')),
        /CSV validation failed/
    );
    await assert.rejects(
        parseHistoryCsv(buffer('url,visit_time\nhttps://example.com/,not-a-date')),
        /CSV validation failed/
    );
    await assert.rejects(
        parseHistoryCsv(buffer('url,visit_time,visit_count\nhttps://example.com/,2026-12-23 09:00:00,1.5')),
        /CSV validation failed/
    );
    await assert.rejects(
        parseHistoryCsv(buffer([
            'url,visit_time',
            'https://example.com/1,2026-12-23 09:00:00',
            'https://example.com/2,2026-12-23 10:00:00'
        ].join('\n')), 1),
        /more than 1 rows/
    );
});

test('analytics SQL counts only visit_event rows in time buckets', () => {
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'routes', 'analyticsRoutes.js'),
        'utf8'
    );

    assert.match(source, /record_type = 'visit_event' THEN 1/);
    assert.match(source, /legacy_recorded_visits/);
    assert.doesNotMatch(
        source,
        /EXTRACT\(HOUR FROM bh\.visit_time\)[\s\S]{0,200}SUM\(bh\.visit_count\) AS total_visits/
    );
});

test('migration is non-destructive and marks existing rows legacy', () => {
    const migration = fs.readFileSync(
        path.join(
            __dirname,
            '..',
            '..',
            'database',
            'migrations',
            'postgres',
            '012_individual_visit_events.sql'
        ),
        'utf8'
    );

    assert.match(migration, /legacy_aggregate/);
    assert.match(migration, /uq_history_user_dedupe_key/);
    assert.doesNotMatch(migration, /DELETE FROM browser_history|DROP TABLE/i);
});

test('extension exporter expands URLs with chrome.history.getVisits', async () => {
    const exporter = await import('../../extension/exporter.js');
    const calls = [];
    const chromeApi = {
        history: {
            search: async () => [{
                url: 'https://example.com/',
                title: 'Example',
                visitCount: 2,
                lastVisitTime: Date.parse('2026-12-23T14:00:00Z')
            }],
            getVisits: async ({ url }) => {
                calls.push(url);
                return [
                    { visitId: '101', visitTime: Date.parse('2026-12-23T09:00:00Z'), transition: 'typed' },
                    { visitId: '102', visitTime: Date.parse('2026-12-23T14:00:00Z'), referringVisitId: '101', transition: 'link' }
                ];
            }
        }
    };

    const events = await exporter.collectVisitEvents(chromeApi, { startTime: 0, endTime: Date.parse('2026-12-24T00:00:00Z') });
    assert.deepEqual(calls, ['https://example.com/']);
    assert.equal(events.length, 2);

    const csv = exporter.visitEventsToCsv(events);
    assert.match(csv, /visit_id,referring_visit_id,transition,record_type/);
    assert.match(csv, /2026-12-23T09:00:00\.000Z,101,,typed,visit_event/);
    assert.match(csv, /2026-12-23T14:00:00\.000Z,102,101,link,visit_event/);

    const parsed = await parseHistoryCsv(buffer(csv));
    assert.equal(parsed.format, 'visit_event');
    assert.equal(parsed.records.length, 2);
});
