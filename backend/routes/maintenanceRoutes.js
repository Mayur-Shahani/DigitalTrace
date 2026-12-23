const express = require('express');
const router = express.Router();

const db = require('../config/db');
const authMiddleware = require('../middleware/authMiddleware');
const requireAdmin = require('../middleware/requireAdmin');

const VALID_STATUSES = new Set(['draft', 'published', 'inactive']);

function validateAnnouncement(title, message, status) {
    return (
        typeof title === 'string' &&
        title.trim().length > 0 &&
        title.trim().length <= 150 &&
        typeof message === 'string' &&
        message.trim().length > 0 &&
        message.trim().length <= 2000 &&
        VALID_STATUSES.has(status)
    );
}

// Published announcements for signed-in users.
router.get('/', authMiddleware, async (req, res) => {
    try {
        const result = await db.query(`
            SELECT id, title, message, published_at
            FROM maintenance_announcements
            WHERE status = 'published'
            ORDER BY published_at DESC, id DESC
        `);

        return res.json({
            status: 'success',
            announcements: result.rows
        });
    } catch (error) {
        console.error('Published announcements error:', error.message);

        return res.status(500).json({
            status: 'error',
            message: 'Unable to load announcements'
        });
    }
});

// All announcements for administrators.
router.get('/admin', authMiddleware, requireAdmin, async (req, res) => {
    try {
        const result = await db.query(`
            SELECT
                id, title, message, status,
                created_by, created_at, updated_at, published_at
            FROM maintenance_announcements
            ORDER BY updated_at DESC, id DESC
        `);

        return res.json({
            status: 'success',
            announcements: result.rows
        });
    } catch (error) {
        console.error('Admin announcements error:', error.message);

        return res.status(500).json({
            status: 'error',
            message: 'Unable to load announcements'
        });
    }
});

// Create an announcement.
router.post('/admin', authMiddleware, requireAdmin, async (req, res) => {
    const { title, message, status = 'draft' } = req.body || {};

    if (!validateAnnouncement(title, message, status)) {
        return res.status(400).json({
            message: 'Enter a title (up to 150 characters), message (up to 2000 characters), and valid status.'
        });
    }

    try {
        const result = await db.query(`
            WITH saved AS (
                INSERT INTO maintenance_announcements
                    (title, message, status, created_by, published_at)
                VALUES (
                    $1, $2, $3, $4,
                    CASE WHEN $3::varchar = 'published' THEN NOW() ELSE NULL END
                )
                RETURNING id, title, message, status,
                    created_by, created_at, updated_at, published_at
            ),
            logged AS (
                INSERT INTO admin_activity_logs (actor_user_id, action)
                SELECT $5, 'ANNOUNCEMENT_CREATED'
                FROM saved
                RETURNING id
            )
            SELECT * FROM saved
        `, [title.trim(), message.trim(), status, req.user.id, req.user.id]);

        return res.status(201).json({
            status: 'success',
            announcement: result.rows[0]
        });
    } catch (error) {
        console.error('Create announcement error:', error.message);

        return res.status(500).json({
            status: 'error',
            message: 'Unable to create announcement'
        });
    }
});

// Edit, publish, or deactivate an announcement.
router.patch('/admin/:id', authMiddleware, requireAdmin, async (req, res) => {
    const id = Number(req.params.id);
    const { title, message, status } = req.body || {};

    if (!Number.isSafeInteger(id) || id <= 0) {
        return res.status(400).json({
            message: 'Invalid announcement ID'
        });
    }

    if (!validateAnnouncement(title, message, status)) {
        return res.status(400).json({
            message: 'Enter a title (up to 150 characters), message (up to 2000 characters), and valid status.'
        });
    }

    try {
        const result = await db.query(`
            WITH saved AS (
                UPDATE maintenance_announcements
                SET
                    title = $1,
                    message = $2,
                    status = $3,
                    updated_at = NOW(),
                    published_at = CASE
                        WHEN $3::varchar = 'published'
                            THEN COALESCE(published_at, NOW())
                        ELSE NULL
                    END
                WHERE id = $4
                RETURNING id, title, message, status,
                    created_by, created_at, updated_at, published_at
            ),
            logged AS (
                INSERT INTO admin_activity_logs (actor_user_id, action)
                SELECT $5, 'ANNOUNCEMENT_UPDATED'
                FROM saved
                RETURNING id
            )
            SELECT * FROM saved
        `, [title.trim(), message.trim(), status, id, req.user.id]);

        if (result.rows.length === 0) {
            return res.status(404).json({
                message: 'Announcement not found'
            });
        }

        return res.json({
            status: 'success',
            announcement: result.rows[0]
        });
    } catch (error) {
        console.error('Update announcement error:', error.message);

        return res.status(500).json({
            status: 'error',
            message: 'Unable to update announcement'
        });
    }
});

module.exports = router;