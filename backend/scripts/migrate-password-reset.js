const fs = require('fs');
const path = require('path');
const { Client } = require('pg');

require('dotenv').config();

const { getPgConfig, getMigrationUrl } = require('../config/pgConfig');

const projectRoot = path.resolve(__dirname, '..', '..');
const migrationDir = path.join(
    projectRoot,
    'database',
    'migrations',
    'postgres'
);

const migrations = [
    '008_create_password_reset_otps.sql',
    '009_add_user_token_version.sql'
];

const requiredOtpColumns = [
    'id',
    'user_id',
    'otp_hash',
    'expires_at',
    'attempts',
    'last_sent_at',
    'reset_token_hash',
    'reset_expires_at',
    'verified_at',
    'created_at',
    'updated_at'
];

const requiredIndexes = [
    'idx_password_reset_otps_expiry',
    'idx_password_reset_otps_token_expiry'
];

async function inspectDatabase(client) {
    const database = await client.query(
        'SELECT current_database() AS name'
    );

    const columns = await client.query(`
        SELECT table_name, column_name, data_type
        FROM information_schema.columns
        WHERE table_schema = current_schema()
          AND (
            table_name = 'password_reset_otps'
            OR (
                table_name = 'users'
                AND column_name = 'token_version'
            )
          )
        ORDER BY table_name, column_name
    `);

    const indexes = await client.query(`
        SELECT indexname
        FROM pg_indexes
        WHERE schemaname = current_schema()
          AND indexname = ANY($1::text[])
    `, [requiredIndexes]);

    return {
        database: database.rows[0].name,
        columns: columns.rows,
        indexes: indexes.rows.map(row => row.indexname)
    };
}

function verifyDatabase(state) {
    const otpColumns = state.columns
        .filter(row => row.table_name === 'password_reset_otps')
        .map(row => row.column_name);

    const missingOtpColumns = requiredOtpColumns.filter(
        column => !otpColumns.includes(column)
    );

    const tokenVersion = state.columns.find(
        row => row.table_name === 'users' &&
            row.column_name === 'token_version' &&
            row.data_type === 'integer'
    );

    const missingIndexes = requiredIndexes.filter(
        index => !state.indexes.includes(index)
    );

    if (missingOtpColumns.length || !tokenVersion || missingIndexes.length) {
        throw new Error(
            'Database verification failed. Missing OTP columns: ' +
            missingOtpColumns.join(', ') +
            '. token_version valid: ' + Boolean(tokenVersion) +
            '. Missing indexes: ' + missingIndexes.join(', ')
        );
    }
}

async function main() {
    const apply = process.argv.includes('--apply');
    const url = getMigrationUrl();

    if (!url) {
        throw new Error('DATABASE_URL or DIRECT_URL is not configured.');
    }

    for (const file of migrations) {
        const fullPath = path.join(migrationDir, file);

        if (!fs.existsSync(fullPath)) {
            throw new Error(`Migration file missing: ${file}`);
        }
    }

    const client = new Client(getPgConfig(url, { migrate: true }));

    try {
        console.log('Connecting to PostgreSQL...');
        await client.connect();

        const initialState = await inspectDatabase(client);

        console.log('Connected database:', initialState.database);
        console.log('Current OTP table columns:', initialState.columns
            .filter(row => row.table_name === 'password_reset_otps').length);
        console.log('Current token_version:', initialState.columns
            .some(row => row.table_name === 'users' &&
                row.column_name === 'token_version'));
        console.log('Existing reset indexes:', initialState.indexes);

        if (!apply) {
            console.log('\nDRY RUN: No database changes made.');
            console.log('Target migrations:');
            migrations.forEach(file => console.log(' - ' + file));
            console.log('\nUse --apply only after reviewing and approving.');
            return;
        }

        console.log('\nStarting password-reset migration transaction...');

        await client.query('BEGIN');

        try {
            await client.query(
                "SELECT pg_advisory_xact_lock(hashtext('digitaltrace-password-reset-migrations'))"
            );

            for (const file of migrations) {
                const sql = fs.readFileSync(
                    path.join(migrationDir, file),
                    'utf8'
                );

                const statements = sql
                    .split(';')
                    .map(statement => statement.trim())
                    .filter(Boolean);

                for (let index = 0; index < statements.length; index++) {
                    await client.query(statements[index]);
                    console.log(`Executed ${file}, statement ${index + 1}`);
                }
            }

            const finalState = await inspectDatabase(client);
            verifyDatabase(finalState);

            await client.query('COMMIT');

            console.log('\nCOMMIT successful.');
            console.log('Password-reset database migrations verified.');
        } catch (error) {
            await client.query('ROLLBACK');
            console.error('Migration failed. Transaction rolled back.');
            throw error;
        }
    } finally {
        await client.end();
    }
}

main().catch(error => {
    console.error('Migration process failed:', error.message);
    process.exitCode = 1;
});