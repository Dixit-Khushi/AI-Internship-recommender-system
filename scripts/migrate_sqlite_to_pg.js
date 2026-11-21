/**
 * scripts/migrate_sqlite_to_pg.js
 *
 * Migrates existing data from SQLite (database.sqlite) to a PostgreSQL database.
 *
 * Prerequisites:
 *   1. PostgreSQL running with the schema from scripts/migrate_to_postgres.sql applied
 *   2. DATABASE_URL set in your .env file
 *   3. npm install pg  (already done)
 *
 * Run:
 *   node scripts/migrate_sqlite_to_pg.js
 *
 * The script is IDEMPOTENT — safe to run multiple times.
 * It uses INSERT ... ON CONFLICT DO NOTHING to skip already-migrated rows.
 */

require('dotenv').config({ path: require('path').resolve(__dirname, '../.env') });

const sqlite3  = require('sqlite3').verbose();
const { Pool } = require('pg');
const path     = require('path');

// ─── Connections ──────────────────────────────────────────────────────────────
const sqliteDb = new sqlite3.Database(
    path.resolve(__dirname, '../database.sqlite'),
    sqlite3.OPEN_READONLY,
    err => { if (err) { console.error('SQLite open error:', err.message); process.exit(1); } }
);

if (!process.env.DATABASE_URL) {
    console.error('❌ DATABASE_URL is not set in .env. Cannot connect to PostgreSQL.');
    process.exit(1);
}

const pgPool = new Pool({ connectionString: process.env.DATABASE_URL });

// ─── Helpers ──────────────────────────────────────────────────────────────────

/** Promisify sqlite3.all */
const sqliteAll = (sql, params = []) =>
    new Promise((resolve, reject) =>
        sqliteDb.all(sql, params, (err, rows) => (err ? reject(err) : resolve(rows)))
    );

/** Run a PostgreSQL INSERT with ON CONFLICT DO NOTHING */
async function pgInsert(sql, values) {
    try {
        await pgPool.query(sql, values);
    } catch (err) {
        // Log but do not abort — allow partial migration to proceed
        console.warn(`  ⚠  Insert failed (skipping): ${err.message.split('\n')[0]}`);
    }
}

// ─── Migration functions (order matters — respect FK dependencies) ────────────

async function migrateUsers() {
    console.log('\n→ Migrating users …');
    const rows = await sqliteAll('SELECT * FROM users');
    for (const r of rows) {
        await pgInsert(
            `INSERT INTO users (id, email, password_hash, role, created_at, updated_at)
             VALUES ($1, $2, $3, $4, $5, $6)
             ON CONFLICT (id) DO NOTHING`,
            [r.id, r.email, r.password, r.role || 'student',
             r.created_at || new Date(), r.created_at || new Date()]
        );
    }
    console.log(`   ✓ ${rows.length} user(s) processed`);
}

async function migrateRecruiters() {
    console.log('→ Migrating recruiters (into users table with role=recruiter) …');
    const rows = await sqliteAll('SELECT * FROM recruiters');
    for (const r of rows) {
        // Only insert if not already present (recruiter_register now writes to users first)
        await pgInsert(
            `INSERT INTO users (id, email, password_hash, role, created_at, updated_at)
             VALUES ($1, $2, $3, 'recruiter', $4, $4)
             ON CONFLICT (id) DO NOTHING`,
            [r.id, r.email, r.password, r.created_at || new Date()]
        );
    }
    console.log(`   ✓ ${rows.length} recruiter(s) processed`);
}

async function migrateCompanies() {
    console.log('→ Migrating companies …');
    const rows = await sqliteAll('SELECT * FROM companies');
    for (const r of rows) {
        await pgInsert(
            `INSERT INTO companies (id, recruiter_id, name, logo_url, description, website, location, verified, created_at, updated_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $9)
             ON CONFLICT (id) DO NOTHING`,
            [r.id, r.recruiter_id, r.name, r.logo_url || null, r.description || null,
             r.website || null, r.location || null, r.verified ? true : false, r.created_at || new Date()]
        );
    }
    console.log(`   ✓ ${rows.length} company/companies processed`);
}

async function migrateInternships() {
    console.log('→ Migrating internships …');
    const rows = await sqliteAll('SELECT * FROM internships');
    for (const r of rows) {
        await pgInsert(
            `INSERT INTO internships (id, recruiter_id, title, description, stipend, location, type, status, created_at, updated_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $9)
             ON CONFLICT (id) DO NOTHING`,
            [r.id, r.recruiter_id, r.title, r.description, r.stipend || null,
             r.location || null, r.type || 'Remote', r.status || 'Open', r.created_at || new Date()]
        );
    }
    console.log(`   ✓ ${rows.length} internship(s) processed`);
}

async function migrateStudentProfiles() {
    console.log('→ Migrating student_profiles …');
    const rows = await sqliteAll('SELECT * FROM student_profiles');
    for (const r of rows) {
        await pgInsert(
            `INSERT INTO student_profiles (student_id, skills, experience, interests, hobbies, resume_text, completeness_score, created_at, updated_at)
             VALUES ($1, $2::jsonb, $3, $4::jsonb, $5::jsonb, $6, $7, $8, $8)
             ON CONFLICT (student_id) DO NOTHING`,
            [
                r.student_id,
                r.skills || '[]',
                r.experience || '',
                r.interests || '[]',
                r.hobbies || '[]',
                r.resume_text || '',
                r.completeness_score || 0,
                r.updated_at || r.created_at || new Date()
            ]
        );
    }
    console.log(`   ✓ ${rows.length} profile(s) processed`);
}

async function migrateApplications() {
    console.log('→ Migrating applications …');
    const rows = await sqliteAll('SELECT * FROM applications');
    for (const r of rows) {
        await pgInsert(
            `INSERT INTO applications (id, internship_id, student_id, status, applied_at, updated_at)
             VALUES ($1, $2, $3, $4, $5, $5)
             ON CONFLICT (id) DO NOTHING`,
            [r.id, r.internship_id, r.student_id, r.status || 'Applied', r.applied_at || new Date()]
        );
    }
    console.log(`   ✓ ${rows.length} application(s) processed`);
}

async function migrateStatusHistory() {
    console.log('→ Migrating status_history …');
    const rows = await sqliteAll('SELECT * FROM status_history');
    for (const r of rows) {
        await pgInsert(
            `INSERT INTO status_history (id, application_id, previous_status, new_status, changed_by_user_id, changed_by_role, notes, changed_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
             ON CONFLICT (id) DO NOTHING`,
            [r.id, r.application_id, r.previous_status || null, r.new_status,
             r.changed_by_user_id || null, r.changed_by_role || null, r.notes || null, r.changed_at || new Date()]
        );
    }
    console.log(`   ✓ ${rows.length} history record(s) processed`);
}

async function migrateMessages() {
    console.log('→ Migrating messages …');
    const rows = await sqliteAll('SELECT * FROM messages');
    for (const r of rows) {
        await pgInsert(
            `INSERT INTO messages (id, recruiter_id, student_id, sender_type, content, timestamp)
             VALUES ($1, $2, $3, $4, $5, $6)
             ON CONFLICT (id) DO NOTHING`,
            [r.id, r.recruiter_id, r.student_id, r.sender_type, r.content, r.timestamp || new Date()]
        );
    }
    console.log(`   ✓ ${rows.length} message(s) processed`);
}

async function resetSequences() {
    console.log('\n→ Resetting PostgreSQL sequences …');
    const tables = ['users', 'companies', 'internships', 'applications', 'status_history', 'messages'];
    for (const t of tables) {
        try {
            await pgPool.query(
                `SELECT setval(pg_get_serial_sequence('${t}', 'id'), COALESCE((SELECT MAX(id) FROM ${t}), 1))`
            );
            console.log(`   ✓ Sequence reset for ${t}`);
        } catch (err) {
            console.warn(`   ⚠  Sequence reset skipped for ${t}: ${err.message.split('\n')[0]}`);
        }
    }
}

// ─── Main ─────────────────────────────────────────────────────────────────────

async function main() {
    console.log('═══════════════════════════════════════════════════════');
    console.log('  SQLite → PostgreSQL Data Migration');
    console.log('═══════════════════════════════════════════════════════');

    // Verify PG connectivity
    try {
        const client = await pgPool.connect();
        console.log(`\n✅ Connected to PostgreSQL: ${process.env.DATABASE_URL.replace(/:\/\/.*@/, '://<credentials>@')}`);
        client.release();
    } catch (err) {
        console.error('❌ PostgreSQL connection failed:', err.message);
        process.exit(1);
    }

    // Migrate in FK-dependency order
    await migrateUsers();
    await migrateRecruiters();
    await migrateCompanies();
    await migrateInternships();
    await migrateStudentProfiles();
    await migrateApplications();
    await migrateStatusHistory();
    await migrateMessages();
    await resetSequences();

    console.log('\n═══════════════════════════════════════════════════════');
    console.log('  ✅ Migration complete!');
    console.log('  Set DATABASE_URL in .env and restart the server.');
    console.log('═══════════════════════════════════════════════════════\n');

    sqliteDb.close();
    await pgPool.end();
}

main().catch(err => {
    console.error('Migration failed:', err);
    process.exit(1);
});
