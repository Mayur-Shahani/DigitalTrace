const jwt = require('jsonwebtoken');
const db = require('../config/db');

async function authMiddleware(req, res, next) {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).json({
            message: 'Access denied. No token provided'
        });
    }

    const token = authHeader.split(' ')[1];
    const jwtSecret = process.env.JWT_SECRET;

    if (typeof jwtSecret !== 'string' || !jwtSecret.trim()) {
        console.error('Auth configuration error: JWT_SECRET is missing or empty');
        return res.status(500).json({
            message: 'Authentication service error'
        });
    }

    let decoded;

    try {
        decoded = jwt.verify(token, jwtSecret, {
            algorithms: ['HS256']
        });
    } catch (error) {
        return res.status(401).json({
            message: 'Invalid or expired token'
        });
    }

    try {
        const result = await db.query(
            'SELECT is_active, token_version FROM users WHERE id = $1',
            [decoded.id]
        );

        if (result.rows.length === 0 || !result.rows[0].is_active) {
            return res.status(403).json({
                message: 'Account unavailable'
            });
        }

        const currentTokenVersion = Number(result.rows[0].token_version ?? 0);
        const tokenVersion = decoded.tokenVersion ?? 0;

        if (
            !Number.isInteger(tokenVersion) ||
            tokenVersion !== currentTokenVersion
        ) {
            return res.status(401).json({
                message: 'Invalid or expired token'
            });
        }

        req.user = decoded;
        return next();
    } catch (error) {
        console.error('Authentication account check error:', error.message);

        return res.status(500).json({
            message: 'Authentication service error'
        });
    }
}

module.exports = authMiddleware;