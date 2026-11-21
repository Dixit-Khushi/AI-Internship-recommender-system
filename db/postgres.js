// db/postgres.js
// PostgreSQL adapter that exposes the same callback-style API as the sqlite3
// package (db.get / db.run / db.all).  This lets server.js routes work with
// either database without code changes.
//
// Pre-requisites:
//   1. Set DATABASE_URL in .env (e.g. postgres://user:pass@localhost:5432/internai)
//   2. Run  scripts/migrate_to_postgres.sql  against your PostgreSQL instance first.

const { Pool } = require('pg');

// ─── Connection pool ──────────────────────────────────────────────────────────
const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    // Accept self-signed certs on hosted services (Render, Railway, Supabase, etc.)
    ssl: process.env.DATABASE_URL && process.env.DATABASE_URL.includes('sslmode=require')
        ? { rejectUnauthorized: false }
        : false
});

pool.on('error', (err) => {
    console.error('PostgreSQL pool error:', err.message);
});

pool.connect()
    .then(client => {
        console.log('🐘 Connected to PostgreSQL database.');
        client.release();
    })
    .catch(err => {
        console.error('❌ PostgreSQL connection failed:', err.message);
        console.error('   Check DATABASE_URL in .env and ensure PostgreSQL is running.');
        process.exit(1);
    });

// ─── SQL Transformation Helpers ───────────────────────────────────────────────

/**
 * Convert SQLite positional placeholder  ?  to PostgreSQL  $1 $2 $3 …
 */
function convertPlaceholders(sql) {
    let i = 0;
    return sql.replace(/\?/g, () => `$${++i}`);
}

/**
 * Transform SQLite-specific INSERT variants to standard PostgreSQL syntax.
 *  INSERT OR IGNORE INTO t  →  INSERT INTO t … ON CONFLICT DO NOTHING
 *  INSERT OR REPLACE INTO t →  INSERT INTO t … ON CONFLICT DO NOTHING
 *                              (⚠ imprecise — update the specific query to use
 *                               ON CONFLICT (<key>) DO UPDATE SET … for upserts)
 *
 * Returns { sql: string, hasConflictClause: boolean }
 */
function transformInsertVariants(sql) {
    let transformed = sql;
    let hasConflictClause = false;

    if (/INSERT\s+OR\s+(IGNORE|REPLACE)\s+INTO/i.test(sql)) {
        transformed = sql.replace(/INSERT\s+OR\s+(IGNORE|REPLACE)\s+INTO/gi, 'INSERT INTO');
        hasConflictClause = true;
    }

    return { sql: transformed, hasConflictClause };
}

const IS_INSERT = /^\s*INSERT/i;

// ─── SQLite-compatible adapter API ───────────────────────────────────────────

const db = {
    /**
     * Execute a query expected to return exactly one row (or undefined).
     * Mirrors sqlite3's  db.get(sql, params, callback)
     */
    get(sql, params, callback) {
        if (typeof params === 'function') { callback = params; params = []; }
        const pgSql = convertPlaceholders(sql);
        pool.query(pgSql, params)
            .then(result => callback(null, result.rows[0] ?? null))
            .catch(err => callback(err));
    },

    /**
     * Execute a query expected to return multiple rows.
     * Mirrors sqlite3's  db.all(sql, params, callback)
     */
    all(sql, params, callback) {
        if (typeof params === 'function') { callback = params; params = []; }
        const pgSql = convertPlaceholders(sql);
        pool.query(pgSql, params)
            .then(result => callback(null, result.rows))
            .catch(err => callback(err));
    },

    /**
     * Execute a statement (INSERT / UPDATE / DELETE).
     * The callback is called with  this  set to { lastID, changes } so that
     * existing code using  this.lastID  continues to work unchanged.
     *
     * Mirrors sqlite3's  db.run(sql, params, callback)
     */
    run(sql, params, callback) {
        if (typeof params === 'function') { callback = params; params = []; }

        const { sql: transformed, hasConflictClause } = transformInsertVariants(sql);
        let pgSql = convertPlaceholders(transformed);
        const isInsert = IS_INSERT.test(pgSql);

        // Append RETURNING id so we can populate lastID (ignored for non-INSERTs)
        if (isInsert) {
            pgSql += hasConflictClause
                ? ' ON CONFLICT DO NOTHING RETURNING id'
                : ' RETURNING id';
        }

        pool.query(pgSql, params)
            .then(result => {
                const ctx = {
                    lastID: isInsert ? (result.rows[0]?.id ?? null) : undefined,
                    changes: result.rowCount
                };
                callback?.call(ctx, null);
            })
            .catch(err => callback?.call({}, err));
    },

    /**
     * Execute raw SQL (e.g. schema migrations).
     * Mirrors sqlite3's  db.exec(sql, callback)
     */
    exec(sql, callback) {
        pool.query(sql)
            .then(() => callback?.(null))
            .catch(err => callback?.(err));
    },

    /** Expose the underlying pool for advanced / transactional usage */
    pool
};

module.exports = db;
