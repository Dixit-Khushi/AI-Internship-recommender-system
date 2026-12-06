const sqlite3 = require('sqlite3').verbose();
const path = require('path');

const dbPath = path.resolve(__dirname, 'database.sqlite');
const db = new sqlite3.Database(dbPath, (err) => {
    if (err) {
        console.error('Error opening database', err.message);
    } else {
        console.log('Connected to the SQLite database.');

        // Helper to safely add column if it doesn't already exist
        const addColumnIfNotExists = (tableName, columnName, columnDefinition) => {
            db.all(`PRAGMA table_info(${tableName})`, (err, columns) => {
                if (!err && columns) {
                    const exists = columns.some(col => col.name === columnName);
                    if (!exists) {
                        db.run(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${columnDefinition}`, (alterErr) => {
                            if (!alterErr) {
                                console.log(`Added column ${columnName} to ${tableName}`);
                            }
                        });
                    }
                }
            });
        };

        // 1. Unified Users Table with Role
        db.run(`CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            email TEXT UNIQUE,
            password TEXT,
            role TEXT DEFAULT 'student',
            email_verified INTEGER DEFAULT 0,
            verification_token TEXT,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )`, (err) => {
            if (err) console.error('Error creating users table', err.message);
            addColumnIfNotExists('users', 'role', "TEXT DEFAULT 'student'");
            addColumnIfNotExists('users', 'email_verified', "INTEGER DEFAULT 0");
            addColumnIfNotExists('users', 'verification_token', "TEXT");
            addColumnIfNotExists('users', 'created_at', "DATETIME");
        });

        // 2. Recruiters Table (maintained for backward compatibility)
        db.run(`CREATE TABLE IF NOT EXISTS recruiters (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            email TEXT UNIQUE,
            password TEXT,
            company_name TEXT,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )`, (err) => {
            if (err) console.error('Error creating recruiters table', err.message);
            addColumnIfNotExists('recruiters', 'company_name', "TEXT");
            addColumnIfNotExists('recruiters', 'created_at', "DATETIME");
        });

        // 3. Companies Table
        db.run(`CREATE TABLE IF NOT EXISTS companies (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            recruiter_id INTEGER,
            name TEXT NOT NULL,
            logo_url TEXT,
            description TEXT,
            website TEXT,
            location TEXT,
            industry TEXT,
            verified BOOLEAN DEFAULT 0,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY(recruiter_id) REFERENCES recruiters(id)
        )`, (err) => {
            if (err) console.error('Error creating companies table', err.message);
            addColumnIfNotExists('companies', 'industry', "TEXT");
        });

        // 4. Internships Table
        db.run(`CREATE TABLE IF NOT EXISTS internships (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            recruiter_id INTEGER,
            title TEXT,
            description TEXT,
            stipend TEXT,
            location TEXT,
            type TEXT,
            status TEXT DEFAULT 'Open',
            company_name TEXT,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )`, (err) => {
            if (err) console.error('Error creating internships table', err.message);
            addColumnIfNotExists('internships', 'status', "TEXT DEFAULT 'Open'");
            addColumnIfNotExists('internships', 'company_name', "TEXT");
        });

        // 5. Applications Table
        db.run(`CREATE TABLE IF NOT EXISTS applications (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            internship_id INTEGER,
            student_id INTEGER,
            status TEXT DEFAULT 'Applied',
            applied_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )`, (err) => {
            if (err) console.error('Error creating applications table', err.message);
        });

        // 6. Audit Logs: Application Status History
        db.run(`CREATE TABLE IF NOT EXISTS status_history (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            application_id INTEGER NOT NULL,
            previous_status TEXT,
            new_status TEXT NOT NULL,
            changed_by_user_id INTEGER,
            changed_by_role TEXT,
            notes TEXT,
            changed_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY(application_id) REFERENCES applications(id)
        )`, (err) => {
            if (err) console.error('Error creating status_history table', err.message);
        });

        // 7. Messages Table
        db.run(`CREATE TABLE IF NOT EXISTS messages (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            recruiter_id INTEGER,
            student_id INTEGER,
            sender_type TEXT,
            content TEXT,
            timestamp DATETIME DEFAULT CURRENT_TIMESTAMP
        )`, (err) => {
            if (err) console.error('Error creating messages table', err.message);
        });

        // 8. Student Profiles Table with Completeness & Timestamps
        db.run(`CREATE TABLE IF NOT EXISTS student_profiles (
            student_id INTEGER PRIMARY KEY,
            skills TEXT,
            experience TEXT,
            interests TEXT,
            hobbies TEXT,
            bio TEXT,
            resume_text TEXT,
            completeness_score INTEGER DEFAULT 0,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )`, (err) => {
            if (err) console.error('Error creating student_profiles table', err.message);
            addColumnIfNotExists('student_profiles', 'bio', "TEXT");
            addColumnIfNotExists('student_profiles', 'completeness_score', "INTEGER DEFAULT 0");
            addColumnIfNotExists('student_profiles', 'created_at', "DATETIME");
            addColumnIfNotExists('student_profiles', 'updated_at', "DATETIME");
        });

        // 9. Embeddings Table (Vector Storage for ML matching)
        db.run(`CREATE TABLE IF NOT EXISTS embeddings (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            entity_type TEXT NOT NULL, -- 'student' or 'internship'
            entity_id INTEGER NOT NULL,
            vector TEXT NOT NULL,      -- JSON-encoded dense vector array
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            UNIQUE(entity_type, entity_id)
        )`, (err) => {
            if (err) console.error('Error creating embeddings table', err.message);
        });

        // 10. Password Reset Tokens
        db.run(`CREATE TABLE IF NOT EXISTS password_resets (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            token_hash TEXT NOT NULL,
            expires_at INTEGER NOT NULL,
            used INTEGER DEFAULT 0,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY(user_id) REFERENCES users(id)
        )`, (err) => {
            if (err) console.error('Error creating password_resets table', err.message);
        });

        // 11. Revoked JWT Tokens (Logout Invalidation)
        db.run(`CREATE TABLE IF NOT EXISTS revoked_tokens (
            token_hash TEXT PRIMARY KEY,
            expires_at INTEGER,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )`, (err) => {
            if (err) console.error('Error creating revoked_tokens table', err.message);
        });
    }
});

module.exports = db;
