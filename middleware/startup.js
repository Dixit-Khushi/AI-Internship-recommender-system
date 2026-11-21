// middleware/startup.js
// Validates critical environment variables at server startup.
// Call validateEnvironment() as the very first thing in server.js.

const REQUIRED_VARS = [
    {
        key: 'JWT_SECRET',
        description: 'JWT signing secret. Generate one with: node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'hex\'))"'
    }
];

const OPTIONAL_VARS = [
    {
        key: 'GEMINI_API_KEY',
        description: 'Google Gemini API key — required for AI resume parsing & recommendations.',
        warn: true
    },
    {
        key: 'DATABASE_URL',
        description: 'PostgreSQL connection URL (e.g. postgres://user:pass@host:5432/db). Omit to use SQLite.',
        warn: false
    },
    {
        key: 'ALLOWED_ORIGINS',
        description: 'Comma-separated list of allowed CORS origins. Defaults to http://localhost:3000.',
        warn: false
    }
];

const INSECURE_DEFAULTS = [
    'internai_default_secret_key_change_in_production',
    'change_me',
    'secret',
    'password'
];

/**
 * Validates environment variables and exits with a descriptive error if
 * critical variables are missing. Should be called before any other setup.
 */
function validateEnvironment() {
    const missing = [];

    for (const { key, description } of REQUIRED_VARS) {
        if (!process.env[key]) {
            missing.push({ key, description });
        }
    }

    if (missing.length > 0) {
        console.error('\n❌ FATAL — Missing required environment variables:\n');
        missing.forEach(({ key, description }) => {
            console.error(`   ${key}`);
            console.error(`   → ${description}\n`);
        });
        console.error('Add these to your .env file and restart the server.\n');
        process.exit(1);
    }

    // Warn about insecure defaults
    const jwtSecret = process.env.JWT_SECRET || '';
    if (INSECURE_DEFAULTS.some(bad => jwtSecret.toLowerCase().includes(bad))) {
        console.warn('⚠️  WARNING: JWT_SECRET appears to use an insecure/default value.');
        console.warn('   Generate a strong secret for production:\n');
        console.warn('   node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'hex\'))"\n');
    }

    // Warn about missing optional but important vars
    for (const { key, description, warn } of OPTIONAL_VARS) {
        if (!process.env[key] && warn) {
            console.warn(`⚠️  WARNING: ${key} not set — ${description}`);
        }
    }

    if (!process.env.DATABASE_URL) {
        console.info('ℹ️  DATABASE_URL not set — using SQLite (development mode).');
        console.info('   Set DATABASE_URL to a PostgreSQL connection string for production.\n');
    }

    console.log('✅ Environment validation passed.\n');
}

module.exports = { validateEnvironment };
