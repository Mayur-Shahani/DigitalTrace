const db = require('../config/db');

async function requireAdmin(req, res, next) {
    try {
        if (!req.user || !req.user.id) {
            return res.status(401).json({
                message: 'Authentication required'
            });
        }

        const result = await db.query(
            'SELECT role, is_active FROM users WHERE id = $1',
            [req.user.id]
        );

        if (result.rows.length === 0 || !result.rows[0].is_active) {
            return res.status(403).json({
                message: 'Account unavailable'
            });
        }

        if (result.rows[0].role !== 'ADMIN') {
            return res.status(403).json({
                message: 'Administrator access required'
            });
        }

        next();
    } catch (error) {
        console.error('Admin authorization error:', error.message);

        return res.status(500).json({
            message: 'Authorization service error'
        });
    }
}

module.exports = requireAdmin;