const db = require('../config/db');

const DEFAULT_SETTINGS = Object.freeze({
    appName: 'DigitalTrace',
    appDescription: 'Digital Footprint Analytics',
    allowRegistrations: true,
    maxUploadSizeMb: 4,
    maxUploadRows: 50000,
    sessionDurationHours: 24,
    loginAttemptLimit: 5,
});

function validateSettings(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
        return 'Invalid settings data';
    }

    const textFields = ['appName', 'appDescription'];

    for (const field of textFields) {
        if (typeof input[field] !== 'string' || !input[field].trim()) {
            return `${field} is required`;
        }
    }

    if (input.appName.trim().length > 60) {
        return 'App name must not exceed 60 characters';
    }

    if (input.appDescription.trim().length > 160) {
        return 'App description must not exceed 160 characters';
    }

    if (typeof input.allowRegistrations !== 'boolean') {
        return 'Registration setting must be true or false';
    }

    const numericRules = {
        maxUploadSizeMb: [1, 20],
        maxUploadRows: [1000, 100000],
        sessionDurationHours: [1, 168],
        loginAttemptLimit: [3, 20],
    };

    for (const [field, [minimum, maximum]] of Object.entries(numericRules)) {
        if (
            !Number.isInteger(input[field]) ||
            input[field] < minimum ||
            input[field] > maximum
        ) {
            return `${field} must be between ${minimum} and ${maximum}`;
        }
    }

    return null;
}

async function getSystemSettings() {
    try {
        const result = await db.query(
            'SELECT settings FROM system_settings WHERE id = 1'
        );

        if (!result.rows.length) {
            return { ...DEFAULT_SETTINGS };
        }

        return {
            ...DEFAULT_SETTINGS,
            ...result.rows[0].settings
        };
    } catch (error) {
        if (error.code === '42P01') {
            return { ...DEFAULT_SETTINGS };
        }
        throw error;
    }
}

async function saveSystemSettings(settings, adminId) {
    const validationError = validateSettings(settings);

    if (validationError) {
        const error = new Error(validationError);
        error.status = 400;
        throw error;
    }

    const cleanSettings = {
        appName: settings.appName.trim(),
        appDescription: settings.appDescription.trim(),
        allowRegistrations: settings.allowRegistrations,
        maxUploadSizeMb: settings.maxUploadSizeMb,
        maxUploadRows: settings.maxUploadRows,
        sessionDurationHours: settings.sessionDurationHours,
        loginAttemptLimit: settings.loginAttemptLimit,
    };

    const result = await db.query(
        `WITH saved AS (
            INSERT INTO system_settings (id, settings, updated_by, updated_at)
            VALUES (1, $1::jsonb, $2, NOW())
            ON CONFLICT (id)
            DO UPDATE SET
                settings = EXCLUDED.settings,
                updated_by = EXCLUDED.updated_by,
                updated_at = NOW()
            RETURNING settings, updated_at
        ),
        logged AS (
            INSERT INTO admin_activity_logs (actor_user_id, action)
            SELECT $2, 'SYSTEM_SETTINGS_UPDATED'
            FROM saved
            RETURNING id
        )
        SELECT saved.settings, saved.updated_at
        FROM saved
        INNER JOIN logged ON TRUE`,
        [JSON.stringify(cleanSettings), adminId]
    );

    return {
        ...DEFAULT_SETTINGS,
        ...result.rows[0].settings,
        updatedAt: result.rows[0].updated_at
    };
}
module.exports = {
    DEFAULT_SETTINGS,
    getSystemSettings,
    validateSettings,
    saveSystemSettings
};
