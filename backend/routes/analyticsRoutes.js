const express = require('express');
const router = express.Router();

const db = require('../config/db');
const authMiddleware = require('../middleware/authMiddleware');
const { buildDateFilter, DateValidationError } = require('../utils/dateFilterPg');

const PERIODS = new Set(['daily', 'weekly', 'monthly']);
const PERIOD_UNITS = {
    daily: 'day',
    weekly: 'week',
    monthly: 'month'
};

// Individual events are the only rows whose timestamp is known to be the
// timestamp of that visit. Legacy aggregates keep their recorded total,
// but are reported separately and never folded into time buckets as if
// every aggregated visit happened at last_visit_time.
const ACCURATE_VISITS_SQL = `COALESCE(SUM(CASE WHEN bh.record_type = 'visit_event' THEN 1 ELSE 0 END), 0)`;
const LEGACY_VISITS_SQL = `COALESCE(SUM(CASE WHEN bh.record_type = 'legacy_aggregate' THEN bh.visit_count ELSE 0 END), 0)`;
const RECORDED_VISITS_SQL = `COALESCE(SUM(bh.visit_count), 0)`;

function getPeriod(value) {
    return PERIODS.has(value) ? value : 'daily';
}

function whereFor(req) {
    const { conditions, values } = buildDateFilter(req.query, 2);

    return {
        sql: ['bh.user_id = $1', ...conditions].join(' AND '),
        values: [req.user.id, ...values]
    };
}

function handleAnalyticsError(res, error, context, fallbackMessage) {
    if (error instanceof DateValidationError) {
        return res.status(400).json({
            message: error.message
        });
    }

    console.error(`${context}:`, error.message);

    return res.status(500).json({
        message: fallbackMessage
    });
}

// Get dashboard summary
router.get('/summary', authMiddleware, async (req, res) => {
    try {
        const where = whereFor(req);

        const totalsResult = await db.query(
            `SELECT
                ${RECORDED_VISITS_SQL} AS total_visits,
                ${ACCURATE_VISITS_SQL} AS accurate_visit_count,
                ${LEGACY_VISITS_SQL} AS legacy_visit_count,
                COUNT(DISTINCT bh.domain_id)::int AS unique_websites
             FROM browser_history bh
             WHERE ${where.sql}`,
            where.values
        );

        const filesResult = await db.query(
            'SELECT COUNT(*)::int AS total_files FROM uploaded_files WHERE user_id = $1',
            [req.user.id]
        );

        const popularResult = await db.query(
            `SELECT
                d.hostname AS website_url,
                ${RECORDED_VISITS_SQL} AS total_visits,
                ${ACCURATE_VISITS_SQL} AS accurate_visit_count,
                ${LEGACY_VISITS_SQL} AS legacy_visit_count
             FROM browser_history bh
             INNER JOIN domains d ON bh.domain_id = d.id
             WHERE ${where.sql}
             GROUP BY d.hostname
             ORDER BY total_visits DESC, d.hostname ASC
             LIMIT 1`,
            where.values
        );

        res.json({
            total_visits: totalsResult.rows[0].total_visits,
            accurate_visit_count: totalsResult.rows[0].accurate_visit_count,
            legacy_visit_count: totalsResult.rows[0].legacy_visit_count,
            data_quality: Number(totalsResult.rows[0].legacy_visit_count) > 0
                ? 'mixed_or_legacy'
                : 'individual_visit_events',
            unique_websites: totalsResult.rows[0].unique_websites,
            total_files: filesResult.rows[0].total_files,
            most_visited_website: popularResult.rows[0] || null
        });

    } catch (error) {
        handleAnalyticsError(
            res,
            error,
            'Dashboard summary error',
            'Error fetching dashboard summary'
        );
    }
});

// Visits per category
router.get('/categories', authMiddleware, async (req, res) => {
    try {
        const where = whereFor(req);

        const result = await db.query(
            `SELECT
                COALESCE(wc.category_name, 'Uncategorized') AS category_name,
                ${RECORDED_VISITS_SQL} AS total_visits,
                ${ACCURATE_VISITS_SQL} AS accurate_visit_count,
                ${LEGACY_VISITS_SQL} AS legacy_visit_count
             FROM browser_history bh
             LEFT JOIN domains d ON bh.domain_id = d.id
             LEFT JOIN website_categories wc ON d.category_id = wc.id
             WHERE ${where.sql}
             GROUP BY COALESCE(wc.category_name, 'Uncategorized')
             ORDER BY total_visits DESC, category_name ASC`,
            where.values
        );

        res.json(result.rows);

    } catch (error) {
        handleAnalyticsError(
            res,
            error,
            'Category analytics error',
            'Error fetching category analytics'
        );
    }
});

// Most visited websites (domain level)
router.get('/websites', authMiddleware, async (req, res) => {
    try {
        const where = whereFor(req);

        const result = await db.query(
            `SELECT
                d.hostname AS website_url,
                ${RECORDED_VISITS_SQL} AS total_visits,
                ${ACCURATE_VISITS_SQL} AS accurate_visit_count,
                ${LEGACY_VISITS_SQL} AS legacy_visit_count
             FROM browser_history bh
             INNER JOIN domains d ON bh.domain_id = d.id
             WHERE ${where.sql}
             GROUP BY d.hostname
             ORDER BY total_visits DESC, d.hostname ASC`,
            where.values
        );

        res.json(result.rows);

    } catch (error) {
        handleAnalyticsError(
            res,
            error,
            'Website analytics error',
            'Error fetching website analytics'
        );
    }
});

// Domain breakdown with category and unique URL counts
router.get('/domains', authMiddleware, async (req, res) => {
    try {
        const where = whereFor(req);

        const result = await db.query(
            `SELECT
                d.hostname,
                COALESCE(wc.category_name, 'Uncategorized') AS category_name,
                COUNT(DISTINCT bh.website_url)::int AS unique_urls,
                ${RECORDED_VISITS_SQL} AS total_visits,
                ${ACCURATE_VISITS_SQL} AS accurate_visit_count,
                ${LEGACY_VISITS_SQL} AS legacy_visit_count
             FROM browser_history bh
             INNER JOIN domains d ON bh.domain_id = d.id
             LEFT JOIN website_categories wc ON d.category_id = wc.id
             WHERE ${where.sql}
             GROUP BY d.hostname, wc.category_name
             ORDER BY total_visits DESC, d.hostname ASC`,
            where.values
        );

        res.json(result.rows);

    } catch (error) {
        handleAnalyticsError(
            res,
            error,
            'Domain analytics error',
            'Error fetching domain analytics'
        );
    }
});

// Daily, weekly or monthly activity. total_visits counts only individual
// visit events in the bucket; legacy aggregates are reported separately
// and never assigned to their last-visit bucket. record_count is the
// number of imported rows whose recorded time falls in the bucket.
router.get('/activity', authMiddleware, async (req, res) => {
    try {
        const period = getPeriod(req.query.period);
        const unit = PERIOD_UNITS[period];
        const where = whereFor(req);

        const result = await db.query(
            `SELECT
                to_char(date_trunc($${where.values.length + 1}::text, bh.visit_time), 'YYYY-MM-DD') AS bucket,
                COUNT(*)::int AS record_count,
                ${ACCURATE_VISITS_SQL} AS total_visits,
                ${ACCURATE_VISITS_SQL} AS accurate_visit_count,
                ${LEGACY_VISITS_SQL} AS legacy_recorded_visits,
                ${RECORDED_VISITS_SQL} AS recorded_total_visits
             FROM browser_history bh
             WHERE ${where.sql}
             GROUP BY 1
             ORDER BY 1 ASC`,
            [...where.values, unit]
        );

        res.json({
            period,
            buckets: result.rows,
            timestamp_accuracy: 'individual_visit_events_only',
            legacy_note: 'legacy_recorded_visits are shown separately because their individual timestamps are unknown.'
        });

    } catch (error) {
        handleAnalyticsError(
            res,
            error,
            'Browsing activity error',
            'Error fetching browsing activity'
        );
    }
});

// Individual visits per hour of day (all 24 hours, zero-filled)
router.get('/hourly', authMiddleware, async (req, res) => {
    try {
        const where = whereFor(req);

        // Never SUM(visit_count) into an hour: a legacy record's lifetime
        // count did not all happen in its last-visit hour. Only individual
        // visit events count toward total_visits; legacy totals are
        // reported separately. generate_series guarantees all 24 buckets.
        const result = await db.query(
            `SELECT
                hours.activity_hour,
                COUNT(bh.id)::int AS record_count,
                ${ACCURATE_VISITS_SQL} AS total_visits,
                ${ACCURATE_VISITS_SQL} AS accurate_visit_count,
                ${LEGACY_VISITS_SQL} AS legacy_recorded_visits,
                ${RECORDED_VISITS_SQL} AS recorded_total_visits
             FROM generate_series(0, 23) AS hours(activity_hour)
             LEFT JOIN browser_history bh
               ON EXTRACT(HOUR FROM bh.visit_time)::int = hours.activity_hour
              AND ${where.sql}
             GROUP BY hours.activity_hour
             ORDER BY hours.activity_hour ASC`,
            where.values
        );

        res.json(result.rows);

    } catch (error) {
        handleAnalyticsError(
            res,
            error,
            'Hourly activity error',
            'Error fetching hourly activity'
        );
    }
});

// Per-hour, per-website individual-visit breakdown
router.get('/hourly-websites', authMiddleware, async (req, res) => {
    try {
        const where = whereFor(req);

        const result = await db.query(
            `SELECT
                EXTRACT(HOUR FROM bh.visit_time)::int AS activity_hour,
                d.hostname AS website_url,
                COUNT(*)::int AS record_count,
                ${ACCURATE_VISITS_SQL} AS total_visits,
                ${ACCURATE_VISITS_SQL} AS accurate_visit_count,
                ${LEGACY_VISITS_SQL} AS legacy_recorded_visits,
                ${RECORDED_VISITS_SQL} AS recorded_total_visits
             FROM browser_history bh
             INNER JOIN domains d ON bh.domain_id = d.id
             WHERE ${where.sql}
             GROUP BY 1, 2
             ORDER BY 1 ASC, total_visits DESC, record_count DESC`,
            where.values
        );

        res.json(result.rows);

    } catch (error) {
        handleAnalyticsError(
            res,
            error,
            'Hourly website analytics error',
            'Error fetching hourly website analytics'
        );
    }
});

// Recent browsing activity
router.get('/recent', authMiddleware, async (req, res) => {
    try {
        const requested = Number.parseInt(req.query.limit, 10);
        const limit = Number.isInteger(requested) && requested > 0
            ? Math.min(requested, 20)
            : 5;

        const result = await db.query(
            `SELECT
                bh.id,
                bh.website_url,
                bh.page_title,
                bh.visit_time,
                bh.visit_count,
                bh.record_type,
                bh.source_visit_id,
                d.hostname,
                u.name AS uploader_name,
                COALESCE(wc.category_name, 'Uncategorized') AS category_name
             FROM browser_history bh
             INNER JOIN uploaded_files uf ON bh.upload_id = uf.id
             INNER JOIN users u ON uf.user_id = u.id
             LEFT JOIN domains d ON bh.domain_id = d.id
             LEFT JOIN website_categories wc ON d.category_id = wc.id
             WHERE bh.user_id = $1 AND uf.user_id = $1
             ORDER BY bh.visit_time DESC, bh.id DESC
             LIMIT $2`,
            [req.user.id, limit]
        );

        res.json(result.rows);

    } catch (error) {
        console.error('Recent activity error:', error.message);

        res.status(500).json({
            message: 'Error fetching recent activity'
        });
    }
});

module.exports = router;
