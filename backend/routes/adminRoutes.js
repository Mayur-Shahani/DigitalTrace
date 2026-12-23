const express = require('express');
const router = express.Router();

const db = require('../config/db');
const authMiddleware = require('../middleware/authMiddleware');
const requireAdmin = require('../middleware/requireAdmin');
const { getSystemSettings, saveSystemSettings } = require('../services/systemSettingsService');

// Aggregate-only Admin dashboard statistics
router.get('/overview', authMiddleware, requireAdmin, async (req, res) => {
    try {
        const result = await db.query(`
            SELECT
                (SELECT COUNT(*) FROM users) AS total_accounts,
                (SELECT COUNT(*) FROM users WHERE is_active = TRUE) AS active_accounts,
                (SELECT COUNT(*) FROM users WHERE is_active = FALSE) AS inactive_accounts,
                (SELECT COUNT(*) FROM uploaded_files) AS total_uploads,
                (SELECT COUNT(*) FROM browser_history) AS processed_records
        `);

        res.json({
            status: 'success',
            overview: result.rows[0]
        });
    } catch (error) {
        console.error('Admin overview error:', error.message);

        res.status(500).json({
            status: 'error',
            message: 'Unable to load dashboard statistics'
        });
    }
});


// Get registered accounts (Admin only, searchable and paginated)
router.get('/accounts', authMiddleware, requireAdmin, async (req, res) => {
    try {
        const DEFAULT_PAGE_SIZE = 25;
        const MAX_PAGE_SIZE = 100;

        const parsedPage = Number.parseInt(req.query.page, 10);
        const parsedLimit = Number.parseInt(req.query.limit, 10);

        const page = Number.isSafeInteger(parsedPage) && parsedPage > 0
            ? parsedPage
            : 1;

        const limit = Number.isSafeInteger(parsedLimit) && parsedLimit > 0
            ? Math.min(parsedLimit, MAX_PAGE_SIZE)
            : DEFAULT_PAGE_SIZE;

        const offset = (page - 1) * limit;

        if (!Number.isSafeInteger(offset)) {
            return res.status(400).json({
                message: 'Invalid pagination values'
            });
        }

        const search = typeof req.query.search === 'string'
            ? req.query.search.trim().slice(0, 100)
            : '';

        const conditions = [];
        const values = [];

        if (search) {
            values.push(`%${search.replace(/[!%_]/g, '!$&')}%`);
            conditions.push(
                `(name ILIKE $1 ESCAPE '!' OR email ILIKE $1 ESCAPE '!')`
            );
        }

        const whereSql = conditions.length
            ? `WHERE ${conditions.join(' AND ')}`
            : '';

        const countResult = await db.query(
            `SELECT COUNT(*)::int AS total
             FROM users
             ${whereSql}`,
            values
        );

        const total = countResult.rows[0].total;

        const accountsResult = await db.query(
            `SELECT id, name, email, role, is_active, created_at
             FROM users
             ${whereSql}
             ORDER BY created_at DESC, id DESC
             LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
            [...values, limit, offset]
        );

        res.json({
            accounts: accountsResult.rows,
            pagination: {
                page,
                limit,
                total,
                totalPages: Math.max(1, Math.ceil(total / limit))
            }
        });
    } catch (error) {
        console.error('Admin accounts fetch error:', error.message);

        res.status(500).json({
            message: 'Unable to fetch accounts'
        });
    }
});
// Update account activation status (Admin only)
router.patch('/accounts/:id/status', authMiddleware, requireAdmin, async (req, res) => {
    const accountId = Number(req.params.id);
    const { is_active } = req.body || {};

    if (!Number.isSafeInteger(accountId) || accountId <= 0) {
        return res.status(400).json({ message: 'Invalid account ID' });
    }

    if (typeof is_active !== 'boolean') {
        return res.status(400).json({ message: 'is_active must be a boolean' });
    }

    if (Number(req.user.id) === accountId && is_active === false) {
        return res.status(403).json({
            message: 'You cannot deactivate your own Admin account'
        });
    }

    try {
        const result = await db.query(
            `WITH current_account AS MATERIALIZED (
                SELECT id, name, email, role, is_active, created_at
                FROM users
                WHERE id = $2
                FOR UPDATE
            ),
            updated_account AS (
                UPDATE users
                SET is_active = $1,
                    token_version = COALESCE(token_version, 0) + 1
                WHERE id = $2
                  AND EXISTS (
                      SELECT 1
                      FROM current_account
                      WHERE is_active IS DISTINCT FROM $1
                  )
                RETURNING id, name, email, role, is_active, created_at
            ),
            logged AS (
                INSERT INTO admin_activity_logs (actor_user_id, action, target_user_id)
                SELECT
                    $3,
                    CASE WHEN is_active THEN 'ACCOUNT_ACTIVATED'
                         ELSE 'ACCOUNT_DEACTIVATED' END,
                    id
                FROM updated_account
                RETURNING id
            )
            SELECT
                updated_account.*,
                TRUE AS status_changed
            FROM updated_account
            UNION ALL
            SELECT
                current_account.*,
                FALSE AS status_changed
            FROM current_account
            WHERE NOT EXISTS (SELECT 1 FROM updated_account)`,
            [is_active, accountId, req.user.id]
        );

        if (!result.rows.length) {
            return res.status(404).json({ message: 'Account not found' });
        }

        return res.json({
            status: 'success',
            account: result.rows[0]
        });
    } catch (error) {
        console.error('Admin account status update error:', error.message);
        return res.status(500).json({
            message: 'Unable to update account status'
        });
    }
});
// Application status checks (Admin only)
router.get('/status', authMiddleware, requireAdmin, async (req, res) => {
    try {
        const result = await db.query(`
            SELECT
                to_regclass('public.users') IS NOT NULL AS accounts,
                to_regclass('public.uploaded_files') IS NOT NULL AS uploads,
                to_regclass('public.browser_history') IS NOT NULL AS history,
                (
                    to_regclass('public.domains') IS NOT NULL
                    AND to_regclass('public.website_categories') IS NOT NULL
                ) AS analytics,
                to_regclass('public.admin_activity_logs') IS NOT NULL AS admin_activity,
                to_regclass('public.maintenance_announcements') IS NOT NULL AS announcements,
                to_regclass('public.system_settings') IS NOT NULL AS system_settings,
                to_regclass('public.feedback_support') IS NOT NULL AS feedback_support
        `);

        const checks = [
            {
                id: 'accounts',
                name: 'Account management',
                available: result.rows[0].accounts,
                description: 'Required database structure for user accounts.'
            },
            {
                id: 'uploads',
                name: 'CSV uploads',
                available: result.rows[0].uploads,
                description: 'Required database structure for uploaded CSV files.'
            },
            {
                id: 'history',
                name: 'Browsing history',
                available: result.rows[0].history,
                description: 'Required database structure for browsing records.'
            },
            {
                id: 'analytics',
                name: 'Analytics',
                available: result.rows[0].analytics,
                description: 'Required database structures for website analytics.'
            },
            {
                id: 'admin_activity',
                name: 'Admin activity logs',
                available: result.rows[0].admin_activity,
                description: 'Required database structure for administrator activity records.'
            },
            {
                id: 'announcements',
                name: 'Maintenance announcements',
                available: result.rows[0].announcements,
                description: 'Required database structure for maintenance notices.'
            },
            {
                id: 'system_settings',
                name: 'System Settings',
                available: result.rows[0].system_settings,
                description: 'Required database structure for application settings.'
            },
            {
                id: 'feedback_support',
                name: 'Feedback & Support',
                available: result.rows[0].feedback_support,
                description: 'Required database structure for user feedback and support requests.'
            }
        ].map((check) => ({
            ...check,
            status: check.available ? 'available' : 'not_configured'
        }));

        return res.json({
            status: 'success',
            checks
        });
    } catch (error) {
        console.error('Admin application status error:', error.message);

        return res.status(500).json({
            status: 'error',
            message: 'Unable to check application status'
        });
    }
});
// Admin activity logs (Admin only)
router.get('/activity', authMiddleware, requireAdmin, async (req, res) => {
    const allowedActions = [
        'ADMIN_LOGIN',
        'ACCOUNT_ACTIVATED',
        'ACCOUNT_DEACTIVATED',
        'SYSTEM_SETTINGS_UPDATED',
        'ANNOUNCEMENT_CREATED',
        'ANNOUNCEMENT_UPDATED',
        'FEEDBACK_UPDATED'
    ];

    const isValidDate = (value) => {
        if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
            return false;
        }

        const date = new Date(`${value}T00:00:00.000Z`);
        return !Number.isNaN(date.getTime()) &&
            date.toISOString().slice(0, 10) === value;
    };

    const { action, startDate, endDate } = req.query;
    const DEFAULT_PAGE_SIZE = 25;
    const MAX_PAGE_SIZE = 100;

    const parsedPage = Number.parseInt(req.query.page, 10);
    const parsedLimit = Number.parseInt(req.query.limit, 10);

    const page = Number.isSafeInteger(parsedPage) && parsedPage > 0
        ? parsedPage
        : 1;

    const limit = Number.isSafeInteger(parsedLimit) && parsedLimit > 0
        ? Math.min(parsedLimit, MAX_PAGE_SIZE)
        : DEFAULT_PAGE_SIZE;

    const offset = (page - 1) * limit;

    if (!Number.isSafeInteger(offset)) {
        return res.status(400).json({ message: 'Invalid pagination values' });
    }

    if (action && !allowedActions.includes(action)) {
        return res.status(400).json({ message: 'Invalid activity action' });
    }

    if (startDate && !isValidDate(startDate)) {
        return res.status(400).json({ message: 'Invalid start date' });
    }

    if (endDate && !isValidDate(endDate)) {
        return res.status(400).json({ message: 'Invalid end date' });
    }

    if (startDate && endDate && startDate > endDate) {
        return res.status(400).json({
            message: 'Start date must be on or before end date'
        });
    }

    if (startDate && endDate) {
        const dayCount = Math.round(
            (new Date(`${endDate}T00:00:00.000Z`) -
             new Date(`${startDate}T00:00:00.000Z`)) / 86400000
        ) + 1;

        if (dayCount > 366) {
            return res.status(400).json({
                message: 'Date range cannot exceed 366 days'
            });
        }
    }

    try {
        const conditions = [];
        const values = [];

        if (action) {
            values.push(action);
            conditions.push(`logs.action = $${values.length}`);
        }

        if (startDate) {
            values.push(startDate);
            conditions.push(`logs.created_at >= $${values.length}::date`);
        }

        if (endDate) {
            values.push(endDate);
            conditions.push(
                `logs.created_at < ($${values.length}::date + INTERVAL '1 day')`
            );
        }

        const whereSql = conditions.length
            ? `WHERE ${conditions.join(' AND ')}`
            : '';

        const countResult = await db.query(
            `SELECT COUNT(*)::int AS total
             FROM admin_activity_logs logs
             ${whereSql}`,
            values
        );

        const total = countResult.rows[0].total;

        const activityResult = await db.query(
            `SELECT
                logs.id,
                logs.action,
                logs.created_at,
                actor.name AS actor_name,
                target.name AS target_name
             FROM admin_activity_logs logs
             LEFT JOIN users actor ON actor.id = logs.actor_user_id
             LEFT JOIN users target ON target.id = logs.target_user_id
             ${whereSql}
             ORDER BY logs.created_at DESC, logs.id DESC
             LIMIT $${values.length + 1}
             OFFSET $${values.length + 2}`,
            [...values, limit, offset]
        );

        return res.json({
            status: 'success',
            activities: activityResult.rows,
            pagination: {
                page,
                limit,
                total,
                totalPages: Math.max(1, Math.ceil(total / limit))
            }
        });
    } catch (error) {
        console.error('Admin activity logs fetch error:', error.message);

        return res.status(500).json({
            status: 'error',
            message: 'Unable to fetch Admin activity logs'
        });
    }
});
// Aggregate-only usage reports (Admin only)
router.get('/reports', authMiddleware, requireAdmin, async (req, res) => {
    const isValidDate = (value) => {
        if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
            return false;
        }

        const date = new Date(`${value}T00:00:00.000Z`);
        return !Number.isNaN(date.getTime()) &&
            date.toISOString().slice(0, 10) === value;
    };

    const today = new Date().toISOString().slice(0, 10);
    const defaultStart = new Date(Date.now() - 29 * 86400000)
        .toISOString()
        .slice(0, 10);

    const startDate = req.query.startDate || defaultStart;
    const endDate = req.query.endDate || today;

    if (!isValidDate(startDate) || !isValidDate(endDate)) {
        return res.status(400).json({
            message: 'Dates must use the YYYY-MM-DD format'
        });
    }

    const start = new Date(`${startDate}T00:00:00.000Z`);
    const end = new Date(`${endDate}T00:00:00.000Z`);
    const dayCount = Math.round((end - start) / 86400000) + 1;

    if (dayCount < 1) {
        return res.status(400).json({
            message: 'Start date must be on or before end date'
        });
    }

    if (dayCount > 366) {
        return res.status(400).json({
            message: 'Date range cannot exceed 366 days'
        });
    }

    try {
        const result = await db.query(`
            WITH date_range AS (
                SELECT generate_series(
                    $1::date,
                    $2::date,
                    INTERVAL '1 day'
                )::date AS report_date
            ),
            registrations AS (
                SELECT
                    created_at::date AS report_date,
                    COUNT(*)::int AS registrations
                FROM users
                WHERE created_at >= $1::date
                  AND created_at < ($2::date + INTERVAL '1 day')
                GROUP BY created_at::date
            ),
            uploads AS (
                SELECT
                    upload_date::date AS report_date,
                    COUNT(*)::int AS uploads,
                    COALESCE(SUM(row_count), 0)::bigint AS processed_records
                FROM uploaded_files
                WHERE upload_date >= $1::date
                  AND upload_date < ($2::date + INTERVAL '1 day')
                GROUP BY upload_date::date
            )
            SELECT
                TO_CHAR(date_range.report_date, 'YYYY-MM-DD') AS date,
                COALESCE(registrations.registrations, 0)::int AS registrations,
                COALESCE(uploads.uploads, 0)::int AS uploads,
                COALESCE(uploads.processed_records, 0)::bigint AS processed_records
            FROM date_range
            LEFT JOIN registrations
                ON registrations.report_date = date_range.report_date
            LEFT JOIN uploads
                ON uploads.report_date = date_range.report_date
            ORDER BY date_range.report_date ASC
        `, [startDate, endDate]);

        return res.json({
            status: 'success',
            range: { startDate, endDate },
            daily: result.rows
        });
    } catch (error) {
        console.error('Admin usage reports error:', error.message);


return res.status(500).json({
            status: 'error',
            message: 'Unable to load usage reports'
        });
    }
});


// System settings (Admin only)
router.get('/settings', authMiddleware, requireAdmin, async (req, res) => {
    try {
        const tableCheck = await db.query(
            "SELECT to_regclass('public.system_settings') IS NOT NULL AS configured"
        );

        const settings = await getSystemSettings();

        return res.json({
            status: 'success',
            settings,
            configured: tableCheck.rows[0].configured
        });
    } catch (error) {
        console.error('Admin system settings fetch error:', error.message);
        return res.status(500).json({
            status: 'error',
            message: 'Unable to load system settings'
        });
    }
});

router.put('/settings', authMiddleware, requireAdmin, async (req, res) => {
    try {
        const settings = await saveSystemSettings(req.body, req.user.id);

        return res.json({
            status: 'success',
            message: 'System settings saved successfully',
            settings
        });
    } catch (error) {
        if (error.status === 400) {
            return res.status(400).json({
                status: 'error',
                message: error.message
            });
        }

        if (error.code === '42P01') {
            return res.status(503).json({
                status: 'error',
                message: 'System settings database migration is required before settings can be saved.'
            });
        }

        console.error('Admin system settings update error:', error.message);
        return res.status(500).json({
            status: 'error',
            message: 'Unable to save system settings'
        });
    }
});
module.exports = router;