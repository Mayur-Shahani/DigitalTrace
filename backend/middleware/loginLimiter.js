
const rateLimit = require('express-rate-limit');
const { getSystemSettings } = require('../services/systemSettingsService');

const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: async () => (await getSystemSettings()).loginAttemptLimit,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
        message: 'Too many login attempts. Please try again after 15 minutes.'
    }
});

module.exports = loginLimiter;
