const express = require('express');
const router = express.Router();

const db = require('../config/db');
const authMiddleware = require('../middleware/authMiddleware');
const requireAdmin = require('../middleware/requireAdmin');

const VALID_CATEGORIES = new Set(['feedback', 'support']);
const VALID_STATUSES = new Set(['pending', 'in_progress', 'resolved']);

function validText(value, maxLength) {
    return typeof value === 'string' &&
        value.trim().length > 0 &&
        value.trim().length <= maxLength;
}

// Users submit feedback or support requests.
router.post('/', authMiddleware, async (req, res) => {
    const { category, subject, message } = req.body || {};

    if (
        !VALID_CATEGORIES.has(category) ||
        !validText(subject, 150) ||
        !validText(message, 2000)
    ) {
        return res.status(400).json({
            message: 'Provide a valid category, subject and message.'
        });
    }

    try {
        const result = await db.query(`
            INSERT INTO feedback_support
                (user_id, category, subject, message)
            VALUES ($1, $2, $3, $4)
            RETURNING id, category, subject, message, status, created_at
        `, [
            req.user.id,
            category,
            subject.trim(),
            message.trim()
        ]);

        return res.status(201).json({
            status: 'success',
            submission: result.rows[0]
        });
    } catch (error) {
        console.error('Feedback submission error:', error.message);

        return res.status(500).json({
            message: 'Unable to submit your request.'
        });
    }
});

// Users can view only their own submissions.
router.get('/mine', authMiddleware, async (req, res) => {
    try {
        const result = await db.query(`
            SELECT id, category, subject, message, status,
                   admin_response, created_at, updated_at, resolved_at
            FROM feedback_support
            WHERE user_id = $1
            ORDER BY created_at DESC, id DESC
        `, [req.user.id]);

        return res.json({
            status: 'success',
            submissions: result.rows
        });
    } catch (error) {
        console.error('User feedback list error:', error.message);

        return res.status(500).json({
            message: 'Unable to load your submissions.'
        });
    }
});

// Admin can review all submissions.
router.get('/admin', authMiddleware, requireAdmin, async (req, res) => {
    const status = typeof req.query.status === 'string'
        ? req.query.status
        : '';

    if (status && !VALID_STATUSES.has(status)) {
        return res.status(400).json({
            message: 'Invalid feedback status.'
        });
    }

    try {
        const values = [];
        let filter = '';

        if (status) {
            values.push(status);
            filter = 'WHERE f.status = $1';
        }

        const result = await db.query(`
            SELECT
                f.id, f.category, f.subject, f.message,
                f.status, f.admin_response,
                f.created_at, f.updated_at, f.resolved_at,
                f.user_id, u.name AS user_name, u.email AS user_email
            FROM feedback_support f
            INNER JOIN users u ON u.id = f.user_id
            ${filter}
            ORDER BY
                CASE WHEN f.status = 'pending' THEN 0
                     WHEN f.status = 'in_progress' THEN 1
                     ELSE 2 END,
                f.created_at DESC, f.id DESC
        `, values);

        return res.json({
            status: 'success',
            submissions: result.rows
        });
    } catch (error) {
        console.error('Admin feedback list error:', error.message);

        return res.status(500).json({
            message: 'Unable to load feedback submissions.'
        });
    }
});

// Admin updates submission status and optional response.
router.patch('/admin/:id', authMiddleware, requireAdmin, async (req, res) => {
    const id = Number(req.params.id);
    const { status, admin_response = null } = req.body || {};

    if (
        !Number.isSafeInteger(id) ||
        id <= 0 ||
        !VALID_STATUSES.has(status) ||
        (admin_response !== null &&
            (typeof admin_response !== 'string' || admin_response.length > 2000))
    ) {
        return res.status(400).json({
            message: 'Provide a valid submission ID, status and response.'
        });
    }

    try {
        const result = await db.query(`
            WITH saved AS (
                UPDATE feedback_support
                SET status = $2,
                    admin_response = $3,
                    updated_at = NOW(),
                    resolved_at = CASE
                        WHEN $2::varchar = 'resolved'
                        THEN COALESCE(resolved_at, NOW())
                        ELSE NULL
                    END
                WHERE id = $1
                RETURNING id, category, subject, message, status,
                          admin_response, created_at, updated_at, resolved_at
            ),
            logged AS (
                INSERT INTO admin_activity_logs (actor_user_id, action)
                SELECT $4, 'FEEDBACK_UPDATED'
                FROM saved
                RETURNING id
            )
            SELECT * FROM saved
        `, [id, status, admin_response === null ? null : admin_response.trim(), req.user.id]);

        if (result.rows.length === 0) {
            return res.status(404).json({
                message: 'Feedback submission not found.'
            });
        }

        return res.json({
            status: 'success',
            submission: result.rows[0]
        });
    } catch (error) {
        console.error('Admin feedback update error:', error.message);

        return res.status(500).json({
            message: 'Unable to update feedback submission.'
        });
    }
});

module.exports = router;
