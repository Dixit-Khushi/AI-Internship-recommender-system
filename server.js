require('dotenv').config();

// ── Startup: fail fast if critical env vars are missing ───────────────────────
const { validateEnvironment } = require('./middleware/startup');
validateEnvironment();

const express = require('express');
const cors = require('cors');
const bodyParser = require('body-parser');
const path = require('path');
const crypto = require('crypto');
const bcrypt = require('bcrypt');
const multer = require('multer');
const PDFParser = require('pdf2json');
const rateLimit = require('express-rate-limit');
const { GoogleGenAI } = require('@google/genai');

const db = require('./db');
const { generateToken, authenticateToken, requireRole, requireSelfOrRole, revokeToken } = require('./middleware/auth');
const {
    validate,
    authSchema,
    registerSchema,
    internshipCreateSchema,
    internshipUpdateSchema,
    applicationSchema,
    applicationStatusSchema,
    messageSchema,
    companyCreateSchema,
    companyUpdateSchema,
    studentProfileUpdateSchema,
    forgotPasswordSchema,
    resetPasswordSchema
} = require('./middleware/validation');
const { rankByVectorSimilarity, rankByEmbeddingSimilarity } = require('./services/vector_matching');
const { generateAndStore, getEmbedding } = require('./services/embedding_service');

// ─────────────────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────────────────

/** Extract plain text from a PDF buffer using pdf2json */
const extractPdfText = (buffer) =>
    new Promise((resolve, reject) => {
        // Isolate buffer slice into a dedicated ArrayBuffer so pdf2json doesn't misread the Node.js buffer pool
        const cleanBuffer = Buffer.from(buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength));
        const pdfParser = new PDFParser(null, 1);
        pdfParser.on('pdfParser_dataReady', () => {
            try { resolve(pdfParser.getRawTextContent() || ''); }
            catch (e) { reject(e); }
        });
        pdfParser.on('pdfParser_dataError', reject);
        pdfParser.parseBuffer(cleanBuffer);
    });

/** Validate PDF magic bytes (%PDF → 0x25 0x50 0x44 0x46) */
const isValidPdfBuffer = (buf) =>
    buf && buf.length >= 4 &&
    buf[0] === 0x25 && buf[1] === 0x50 && buf[2] === 0x44 && buf[3] === 0x46;

/**
 * Calculate profile completeness score (0–100).
 * Breakdown:  20% account exists  |  30% resume  |  20% skills  |
 *             15% experience  |  15% interests
 */
const calculateProfileCompleteness = (profile) => {
    let score = 20;
    if (!profile) return score;

    if (profile.resume_text && profile.resume_text.trim().length > 20) score += 30;

    try {
        const skills = typeof profile.skills === 'string' ? JSON.parse(profile.skills) : profile.skills;
        if (Array.isArray(skills) && skills.length > 0) score += 20;
    } catch (_) {}

    if (profile.experience && profile.experience.trim().length > 10) score += 15;

    try {
        const interests = typeof profile.interests === 'string' ? JSON.parse(profile.interests) : profile.interests;
        if (Array.isArray(interests) && interests.length > 0) score += 15;
    } catch (_) {}

    return Math.min(100, score);
};

/** Helper to prevent external AI calls from hanging the server */
const withTimeout = (promise, ms = 4500) => {
    let timeoutId;
    const timeout = new Promise((_, reject) => {
        timeoutId = setTimeout(() => reject(new Error(`AI service timeout after ${ms}ms`)), ms);
    });
    return Promise.race([promise, timeout]).finally(() => clearTimeout(timeoutId));
};

/** Heuristic resume parser fallback when external AI is unavailable or times out */
const extractResumeHeuristic = (resumeText) => {
    const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const COMMON_SKILLS = [
        'JavaScript', 'TypeScript', 'Python', 'React', 'Node.js', 'Express', 'Next.js',
        'SQL', 'PostgreSQL', 'MongoDB', 'HTML', 'CSS', 'Tailwind', 'Java', 'Git',
        'C++', 'C#', 'Docker', 'AWS', 'Figma', 'Data Analysis', 'Machine Learning',
        'Deep Learning', 'Excel', 'Marketing', 'SEO', 'Content Writing', 'Finance',
        'Accounting', 'Communication', 'Leadership', 'UI/UX', 'Law', 'Legal Research'
    ];
    const skills = COMMON_SKILLS.filter(s => new RegExp(`\\b${escapeRegex(s)}\\b`, 'i').test(resumeText));
    return {
        skills,
        experience: resumeText.replace(/\s+/g, ' ').trim().slice(0, 350),
        interests: [],
        hobbies: []
    };
};

/** Shared SQL expression to resolve an internship's display company name */
const COMPANY_NAME_EXPR = `COALESCE(NULLIF(internships.company_name, ''), (SELECT name FROM companies WHERE recruiter_id = internships.recruiter_id ORDER BY created_at DESC LIMIT 1), recruiters.email, 'Partner Company')`;
const COMPANY_META_EXPRS = `
    ${COMPANY_NAME_EXPR} as company,
    (SELECT industry FROM companies WHERE recruiter_id = internships.recruiter_id ORDER BY created_at DESC LIMIT 1) as company_industry,
    (SELECT website FROM companies WHERE recruiter_id = internships.recruiter_id ORDER BY created_at DESC LIMIT 1) as company_website,
    (SELECT description FROM companies WHERE recruiter_id = internships.recruiter_id ORDER BY created_at DESC LIMIT 1) as company_description
`;

// ─────────────────────────────────────────────────────────────────────────────
// App & AI initialisation
// ─────────────────────────────────────────────────────────────────────────────

const app = express();
const PORT = process.env.PORT || 3000;

let ai = null;
if (process.env.GEMINI_API_KEY) {
    ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
} else {
    console.warn('WARNING: GEMINI_API_KEY not set — AI features will use vector fallback matching.');
}

// ─────────────────────────────────────────────────────────────────────────────
// CORS — restricted to known origins
// ─────────────────────────────────────────────────────────────────────────────
const allowedOrigins = process.env.ALLOWED_ORIGINS
    ? process.env.ALLOWED_ORIGINS.split(',').map(o => o.trim())
    : ['http://localhost:3000', 'http://127.0.0.1:3000'];

app.use(cors({
    origin: (origin, callback) => {
        // Allow same-origin / non-browser clients (curl, Postman, mobile apps)
        if (!origin) return callback(null, true);
        if (allowedOrigins.includes(origin)) return callback(null, true);
        callback(new Error(`CORS: origin '${origin}' is not allowed.`));
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization']
}));

// ─────────────────────────────────────────────────────────────────────────────
// Rate limiters
// ─────────────────────────────────────────────────────────────────────────────

/** Protects register/login endpoints from brute-force */
const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, max: 30,
    standardHeaders: true, legacyHeaders: false,
    message: { error: 'Too many authentication attempts. Please try again after 15 minutes.' }
});

/** Protects expensive Gemini AI endpoints from quota exhaustion */
const aiLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, max: 20,
    standardHeaders: true, legacyHeaders: false,
    message: { error: 'AI request limit reached. Please wait a few minutes before trying again.' }
});

// ─────────────────────────────────────────────────────────────────────────────
// Multer — strict PDF-only, 5 MB cap
// ─────────────────────────────────────────────────────────────────────────────
const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 5 * 1024 * 1024 },
    fileFilter: (_req, file, cb) => {
        const isPdfExt = path.extname(file.originalname).toLowerCase() === '.pdf';
        const isPdfMime = file.mimetype === 'application/pdf';
        isPdfExt && isPdfMime
            ? cb(null, true)
            : cb(new Error('Invalid file type. Only PDF documents are allowed.'));
    }
});

// ─────────────────────────────────────────────────────────────────────────────
// General middleware
// ─────────────────────────────────────────────────────────────────────────────
app.use(bodyParser.json());
app.use(express.static(path.join(__dirname, 'Frontend')));

app.get('/', (_req, res) =>
    res.sendFile(path.join(__dirname, 'Frontend', 'landing_page.html'))
);

// =============================================================================
// AUTH ENDPOINTS
// =============================================================================

// ── Student register ──────────────────────────────────────────────────────────
app.post('/api/register', authLimiter, validate(registerSchema), async (req, res) => {
    const { email, password } = req.body;
    try {
        const hash = await bcrypt.hash(password, 10);
        const rawVerifyToken = crypto.randomBytes(24).toString('hex');
        const verifyHash = crypto.createHash('sha256').update(rawVerifyToken).digest('hex');

        db.run(
            `INSERT INTO users (email, password, role, email_verified, verification_token) VALUES (?, ?, 'student', 0, ?)`,
            [email, hash, verifyHash],
            function (err) {
                if (err) {
                    return (err.message.includes('UNIQUE constraint failed') || err.message.includes('duplicate key'))
                        ? res.status(400).json({ error: 'Email already registered' })
                        : res.status(500).json({ error: 'Database error' });
                }
                const token = generateToken({ id: this.lastID, email, role: 'student' });
                const verificationUrl = `/api/verify-email?token=${rawVerifyToken}`;
                console.log(`[Email Verification] ${email} → http://localhost:${PORT}${verificationUrl}`);
                res.status(201).json({
                    message: 'User registered successfully',
                    userId: this.lastID,
                    token,
                    role: 'student',
                    emailVerified: false,
                    verificationUrl: process.env.NODE_ENV !== 'production' ? verificationUrl : undefined
                });
            }
        );
    } catch (_) {
        res.status(500).json({ error: 'Server error during registration' });
    }
});

// ── Student login ─────────────────────────────────────────────────────────────
app.post('/api/login', authLimiter, validate(authSchema), (req, res) => {
    const { email, password } = req.body;
    db.get(`SELECT * FROM users WHERE email = ? AND role = 'student'`, [email], async (err, row) => {
        if (err) return res.status(500).json({ error: 'Database error' });
        if (!row) return res.status(401).json({ error: 'Invalid email or password' });
        const match = await bcrypt.compare(password, row.password);
        if (!match) return res.status(401).json({ error: 'Invalid email or password' });
        const token = generateToken({ id: row.id, email: row.email, role: row.role });
        res.json({
            message: 'Login successful',
            userId: row.id,
            email: row.email,
            role: row.role,
            emailVerified: Boolean(row.email_verified),
            token
        });
    });
});

// ── Recruiter register — uses unified users table ─────────────────────────────
app.post('/api/recruiter_register', authLimiter, validate(registerSchema), async (req, res) => {
    const { email, password } = req.body;
    try {
        const hash = await bcrypt.hash(password, 10);
        const rawVerifyToken = crypto.randomBytes(24).toString('hex');
        const verifyHash = crypto.createHash('sha256').update(rawVerifyToken).digest('hex');

        // Insert into unified users table first to get a canonical user ID
        db.run(
            `INSERT INTO users (email, password, role, email_verified, verification_token) VALUES (?, ?, 'recruiter', 0, ?)`,
            [email, hash, verifyHash],
            function (err) {
                if (err) {
                    return (err.message.includes('UNIQUE constraint failed') || err.message.includes('duplicate key'))
                        ? res.status(400).json({ error: 'Email already registered' })
                        : res.status(500).json({ error: 'Database error' });
                }
                const userId = this.lastID;

                // Mirror into recruiters table using the same user ID for backward compat
                db.run(
                    `INSERT INTO recruiters (id, email, password) VALUES (?, ?, ?) ON CONFLICT(id) DO NOTHING`,
                    [userId, email, hash]
                );

                const token = generateToken({ id: userId, email, role: 'recruiter' });
                const verificationUrl = `/api/verify-email?token=${rawVerifyToken}`;
                console.log(`[Email Verification] ${email} → http://localhost:${PORT}${verificationUrl}`);
                res.status(201).json({
                    message: 'Recruiter registered successfully',
                    recruiterId: userId,
                    token,
                    role: 'recruiter',
                    emailVerified: false,
                    verificationUrl: process.env.NODE_ENV !== 'production' ? verificationUrl : undefined
                });
            }
        );
    } catch (_) {
        res.status(500).json({ error: 'Server error during registration' });
    }
});

// ── Recruiter login — queries unified users table ─────────────────────────────
app.post('/api/recruiter_login', authLimiter, validate(authSchema), (req, res) => {
    const { email, password } = req.body;
    db.get(`SELECT * FROM users WHERE email = ? AND role = 'recruiter'`, [email], async (err, row) => {
        if (err) return res.status(500).json({ error: 'Database error' });
        if (!row) return res.status(401).json({ error: 'Invalid email or password' });
        const match = await bcrypt.compare(password, row.password);
        if (!match) return res.status(401).json({ error: 'Invalid email or password' });
        const token = generateToken({ id: row.id, email: row.email, role: 'recruiter' });
        res.json({
            message: 'Login successful',
            recruiterId: row.id,
            email: row.email,
            role: 'recruiter',
            emailVerified: Boolean(row.email_verified),
            token
        });
    });
});

// ── Logout (server-side token revocation) ─────────────────────────────────────
app.post('/api/logout', authenticateToken, (req, res) => {
    revokeToken(req.authToken);
    res.json({ message: 'Logged out successfully' });
});

// ── Verify Email ──────────────────────────────────────────────────────────────
app.get('/api/verify-email', (req, res) => {
    const rawToken = req.query.token;
    if (!rawToken || typeof rawToken !== 'string') {
        return res.status(400).send('Invalid verification link.');
    }
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    db.get(`SELECT id, email, role FROM users WHERE verification_token = ?`, [tokenHash], (err, user) => {
        if (err) return res.status(500).send('Database error');
        if (!user) return res.status(400).send('Verification link is invalid or already used.');
        db.run(`UPDATE users SET email_verified = 1, verification_token = NULL WHERE id = ?`, [user.id], (uErr) => {
            if (uErr) return res.status(500).send('Could not verify email.');
            const loginTarget = user.role === 'recruiter' ? '/recruiter_auth.html?verified=1' : '/student_auth.html?verified=1';
            res.send(`<!DOCTYPE html><html><head><title>Email Verified</title><script src="https://cdn.tailwindcss.com"></script></head><body class="bg-slate-50 flex items-center justify-center min-h-screen p-6"><div class="bg-white rounded-2xl shadow-lg p-8 max-w-md text-center space-y-4"><div class="text-4xl">✅</div><h1 class="text-2xl font-bold text-slate-900">Email Verified!</h1><p class="text-sm text-gray-600">Your email <strong>${user.email}</strong> has been verified.</p><a href="${loginTarget}" class="inline-block bg-sky-600 text-white font-semibold px-6 py-2.5 rounded-lg hover:bg-sky-700">Continue to Login</a></div></body></html>`);
        });
    });
});

app.post('/api/resend-verification', authenticateToken, (req, res) => {
    const rawVerifyToken = crypto.randomBytes(24).toString('hex');
    const verifyHash = crypto.createHash('sha256').update(rawVerifyToken).digest('hex');
    db.run(`UPDATE users SET verification_token = ? WHERE id = ?`, [verifyHash, req.user.id], (err) => {
        if (err) return res.status(500).json({ error: 'Database error' });
        const verificationUrl = `/api/verify-email?token=${rawVerifyToken}`;
        console.log(`[Email Verification] ${req.user.email} → http://localhost:${PORT}${verificationUrl}`);
        res.json({
            message: 'Verification link generated.',
            verificationUrl: process.env.NODE_ENV !== 'production' ? verificationUrl : undefined
        });
    });
});

// ── Forgot & Reset Password ───────────────────────────────────────────────────
app.post('/api/forgot-password', authLimiter, validate(forgotPasswordSchema), (req, res) => {
    const { email } = req.body;
    db.get(`SELECT id, email FROM users WHERE email = ?`, [email], (err, user) => {
        if (err) return res.status(500).json({ error: 'Database error' });
        if (!user) {
            return res.json({ message: 'If that email is registered, a password reset link has been generated.' });
        }
        const rawToken = crypto.randomBytes(32).toString('hex');
        const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
        const expiresAt = Date.now() + 15 * 60 * 1000;

        db.run(
            `INSERT INTO password_resets (user_id, token_hash, expires_at, used) VALUES (?, ?, ?, 0)`,
            [user.id, tokenHash, expiresAt],
            (insertErr) => {
                if (insertErr) return res.status(500).json({ error: 'Could not create reset token' });
                const resetUrl = `/reset_password.html?token=${rawToken}`;
                console.log(`[Password Reset] ${user.email} → http://localhost:${PORT}${resetUrl}`);
                res.json({
                    message: 'If that email is registered, a password reset link has been generated.',
                    resetUrl: process.env.NODE_ENV !== 'production' ? resetUrl : undefined
                });
            }
        );
    });
});

app.post('/api/reset-password', authLimiter, validate(resetPasswordSchema), async (req, res) => {
    const { token, password } = req.body;
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    db.get(
        `SELECT * FROM password_resets WHERE token_hash = ? AND used = 0 ORDER BY id DESC LIMIT 1`,
        [tokenHash],
        async (err, resetRow) => {
            if (err) return res.status(500).json({ error: 'Database error' });
            if (!resetRow || Date.now() > Number(resetRow.expires_at)) {
                return res.status(400).json({ error: 'Reset link is invalid or has expired.' });
            }
            try {
                const newHash = await bcrypt.hash(password, 10);
                db.run(`UPDATE users SET password = ? WHERE id = ?`, [newHash, resetRow.user_id], (uErr) => {
                    if (uErr) return res.status(500).json({ error: 'Failed to update password' });
                    db.run(`UPDATE recruiters SET password = ? WHERE id = ?`, [newHash, resetRow.user_id]);
                    db.run(`UPDATE password_resets SET used = 1 WHERE id = ?`, [resetRow.id]);
                    res.json({ message: 'Password updated successfully! You can now sign in.' });
                });
            } catch (_) {
                res.status(500).json({ error: 'Server error resetting password' });
            }
        }
    );
});

// =============================================================================
// COMPANY ENDPOINTS (recruiter-only)
// =============================================================================

// ── Create company profile ────────────────────────────────────────────────────
app.post('/api/companies', authenticateToken, requireRole('recruiter'), validate(companyCreateSchema), (req, res) => {
    const { name, description, website, location, industry } = req.body;
    db.run(
        `INSERT INTO companies (recruiter_id, name, description, website, location, industry) VALUES (?, ?, ?, ?, ?, ?)`,
        [req.user.id, name, description ?? null, website ?? null, location ?? null, industry ?? null],
        function (err) {
            if (err) return res.status(500).json({ error: err.message });
            res.status(201).json({ message: 'Company profile created', id: this.lastID });
        }
    );
});

// ── List companies for a recruiter ───────────────────────────────────────────
app.get('/api/companies/recruiter/:id', authenticateToken, requireSelfOrRole('id', 'admin'), (req, res) => {
    db.all(
        `SELECT * FROM companies WHERE recruiter_id = ? ORDER BY created_at DESC`,
        [req.params.id],
        (err, rows) => {
            if (err) return res.status(500).json({ error: err.message });
            res.json(rows);
        }
    );
});

// ── Get single company (public) ───────────────────────────────────────────────
app.get('/api/companies/:id', (req, res) => {
    db.get('SELECT * FROM companies WHERE id = ?', [req.params.id], (err, row) => {
        if (err) return res.status(500).json({ error: err.message });
        if (!row) return res.status(404).json({ error: 'Company not found' });
        res.json(row);
    });
});

// ── Update company profile ────────────────────────────────────────────────────
app.put('/api/companies/:id', authenticateToken, requireRole('recruiter'), validate(companyUpdateSchema), (req, res) => {
    const companyId = req.params.id;
    db.get('SELECT * FROM companies WHERE id = ?', [companyId], (err, existing) => {
        if (err || !existing) return res.status(404).json({ error: 'Company not found' });
        if (existing.recruiter_id !== req.user.id) {
            return res.status(403).json({ error: 'Forbidden: You can only edit your own company profile' });
        }
        const { name, description, website, location, industry } = req.body;
        db.run(
            `UPDATE companies SET name = ?, description = ?, website = ?, location = ?, industry = ? WHERE id = ?`,
            [
                name ?? existing.name,
                description ?? existing.description,
                website ?? existing.website,
                location ?? existing.location,
                industry ?? existing.industry,
                companyId
            ],
            function (err) {
                if (err) return res.status(500).json({ error: err.message });
                res.json({ message: 'Company updated', id: companyId });
            }
        );
    });
});

// =============================================================================
// INTERNSHIP ENDPOINTS (pagination, search, full CRUD)
// =============================================================================

// ── Create internship (recruiter only) ───────────────────────────────────────
app.post('/api/internships', authenticateToken, requireRole('recruiter'), validate(internshipCreateSchema), (req, res) => {
    const { title, description, stipend, location, type } = req.body;
    const recruiterId = req.user.id;

    db.get(`SELECT name FROM companies WHERE recruiter_id = ? ORDER BY created_at DESC LIMIT 1`, [recruiterId], (_cErr, companyRow) => {
        const companyName = companyRow ? companyRow.name : null;
        db.run(
            `INSERT INTO internships (recruiter_id, title, description, stipend, location, type, status, company_name)
             VALUES (?, ?, ?, ?, ?, ?, 'Open', ?)`,
            [recruiterId, title, description, stipend, location, type, companyName],
            function (err) {
                if (err) return res.status(500).json({ error: err.message });
                const internshipId = this.lastID;

                // Phase 4 prep: generate embedding for semantic matching (non-blocking)
                generateAndStore('internship', internshipId, `${title} ${description} ${type} ${location}`);

                res.status(201).json({ message: 'Internship created', id: internshipId });
            }
        );
    });
});

// ── List internships with pagination & filters (public) ──────────────────────
app.get('/api/internships', (req, res) => {
    const { page, limit, search, location, type } = req.query;

    let query = `
        SELECT internships.*, ${COMPANY_META_EXPRS}
        FROM internships
        LEFT JOIN recruiters ON internships.recruiter_id = recruiters.id
        WHERE (internships.status IS NULL OR internships.status != 'Archived')
    `;
    const params = [];

    if (search) {
        query += ` AND (internships.title LIKE ? OR internships.description LIKE ? OR internships.company_name LIKE ? OR recruiters.email LIKE ? OR EXISTS (SELECT 1 FROM companies c WHERE c.recruiter_id = internships.recruiter_id AND c.name LIKE ?))`;
        const pat = `%${search}%`;
        params.push(pat, pat, pat, pat, pat);
    }
    if (location) {
        query += ` AND internships.location LIKE ?`;
        params.push(`%${location}%`);
    }
    if (type) {
        query += ` AND internships.type = ?`;
        params.push(type);
    }

    query += ` ORDER BY internships.created_at DESC`;

    if (page || limit) {
        const pageNum   = Math.max(1, parseInt(page)  || 1);
        const limitNum  = Math.max(1, Math.min(50, parseInt(limit) || 10));
        const offset    = (pageNum - 1) * limitNum;

        db.get(`SELECT COUNT(*) as total FROM (${query})`, params, (cErr, countRow) => {
            if (cErr) return res.status(500).json({ error: cErr.message });
            db.all(`${query} LIMIT ? OFFSET ?`, [...params, limitNum, offset], (err, rows) => {
                if (err) return res.status(500).json({ error: err.message });
                const total = countRow ? countRow.total : rows.length;
                res.json({
                    internships: rows,
                    pagination: { total, page: pageNum, limit: limitNum, totalPages: Math.ceil(total / limitNum) }
                });
            });
        });
    } else {
        db.all(query, params, (err, rows) => {
            if (err) return res.status(500).json({ error: err.message });
            res.json(rows);
        });
    }
});

// ── Get internships for a recruiter ──────────────────────────────────────────
app.get('/api/internships/recruiter/:id', authenticateToken, (req, res) => {
    db.all(
        `SELECT * FROM internships WHERE recruiter_id = ? AND (status IS NULL OR status != 'Archived')
         ORDER BY created_at DESC`,
        [req.params.id],
        (err, rows) => {
            if (err) return res.status(500).json({ error: err.message });
            res.json(rows);
        }
    );
});

// ── Edit internship (owning recruiter only) ───────────────────────────────────
app.put('/api/internships/:id', authenticateToken, requireRole('recruiter'), validate(internshipUpdateSchema), (req, res) => {
    const { title, description, stipend, location, type, status } = req.body;
    const internshipId = req.params.id;

    db.get('SELECT * FROM internships WHERE id = ?', [internshipId], (err, existing) => {
        if (err || !existing) return res.status(404).json({ error: 'Internship not found' });
        if (existing.recruiter_id !== req.user.id) {
            return res.status(403).json({ error: 'Forbidden: You can only edit your own listings' });
        }

        db.run(
            `UPDATE internships SET title = ?, description = ?, stipend = ?, location = ?, type = ?, status = ? WHERE id = ?`,
            [
                title       ?? existing.title,
                description ?? existing.description,
                stipend     ?? existing.stipend,
                location    ?? existing.location,
                type        ?? existing.type,
                status      ?? (existing.status || 'Open'),
                internshipId
            ],
            function (err) {
                if (err) return res.status(500).json({ error: err.message });
                res.json({ message: 'Internship updated', id: internshipId });
            }
        );
    });
});

// ── Archive internship (owning recruiter only) ────────────────────────────────
app.delete('/api/internships/:id', authenticateToken, requireRole('recruiter'), (req, res) => {
    const internshipId = req.params.id;
    db.get('SELECT * FROM internships WHERE id = ?', [internshipId], (err, existing) => {
        if (err || !existing) return res.status(404).json({ error: 'Internship not found' });
        if (existing.recruiter_id !== req.user.id) {
            return res.status(403).json({ error: 'Forbidden: You can only archive your own listings' });
        }
        db.run(
            `UPDATE internships SET status = 'Archived' WHERE id = ?`, [internshipId],
            function (err) {
                if (err) return res.status(500).json({ error: err.message });
                res.json({ message: 'Internship archived successfully' });
            }
        );
    });
});

// =============================================================================
// APPLICATION ENDPOINTS
// =============================================================================

// ── Submit application (student only) ────────────────────────────────────────
app.post('/api/applications', authenticateToken, requireRole('student'), validate(applicationSchema), (req, res) => {
    const { internship_id } = req.body;
    const studentId = req.user.id; // always from JWT — never trust body

    db.get('SELECT id FROM applications WHERE internship_id = ? AND student_id = ?', [internship_id, studentId], (err, exists) => {
        if (exists) return res.status(400).json({ error: 'You have already applied to this internship' });

        db.run(
            `INSERT INTO applications (internship_id, student_id, status) VALUES (?, ?, 'Applied')`,
            [internship_id, studentId],
            function (err) {
                if (err) return res.status(500).json({ error: err.message });
                const appId = this.lastID;
                // Initial audit log entry
                db.run(
                    `INSERT INTO status_history (application_id, previous_status, new_status, changed_by_user_id, changed_by_role, notes)
                     VALUES (?, NULL, 'Applied', ?, 'student', 'Application submitted')`,
                    [appId, studentId]
                );
                res.status(201).json({ message: 'Applied successfully', id: appId });
            }
        );
    });
});

// ── Get applications for a student ────────────────────────────────────────────
app.get('/api/applications/student/:id', authenticateToken, requireSelfOrRole('id', 'recruiter'), (req, res) => {
    db.all(`
        SELECT applications.*, internships.title as role, internships.location, internships.type,
               ${COMPANY_NAME_EXPR} as company
        FROM applications
        JOIN internships ON applications.internship_id = internships.id
        LEFT JOIN recruiters ON internships.recruiter_id = recruiters.id
        WHERE applications.student_id = ?
        ORDER BY applications.applied_at DESC
    `, [req.params.id], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows);
    });
});

// ── Get applicants for an internship (recruiter only) ────────────────────────
app.get('/api/applications/internship/:id', authenticateToken, requireRole('recruiter'), (req, res) => {
    db.all(`
        SELECT applications.*, users.email as student_email,
               student_profiles.skills as student_skills,
               student_profiles.experience as student_experience,
               student_profiles.interests as student_interests,
               student_profiles.bio as student_bio,
               student_profiles.completeness_score as student_completeness
        FROM applications
        JOIN users ON applications.student_id = users.id
        LEFT JOIN student_profiles ON applications.student_id = student_profiles.student_id
        WHERE applications.internship_id = ?
        ORDER BY applications.applied_at DESC
    `, [req.params.id], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows);
    });
});

// ── Update application status with audit logging (recruiter only) ─────────────
app.put('/api/applications/:id/status', authenticateToken, requireRole('recruiter'), validate(applicationStatusSchema), (req, res) => {
    const { status, notes } = req.body;
    const appId = req.params.id;

    db.get('SELECT * FROM applications WHERE id = ?', [appId], (err, current) => {
        if (err || !current) return res.status(404).json({ error: 'Application not found' });
        const prevStatus = current.status;

        db.run(`UPDATE applications SET status = ? WHERE id = ?`, [status, appId], function (err) {
            if (err) return res.status(500).json({ error: err.message });
            db.run(
                `INSERT INTO status_history (application_id, previous_status, new_status, changed_by_user_id, changed_by_role, notes)
                 VALUES (?, ?, ?, ?, ?, ?)`,
                [appId, prevStatus, status, req.user.id, req.user.role,
                 notes || `Status changed from ${prevStatus} to ${status}`]
            );
            res.json({ message: 'Status updated', previous_status: prevStatus, new_status: status });
        });
    });
});

// ── Get audit trail for an application ───────────────────────────────────────
app.get('/api/applications/:id/history', authenticateToken, (req, res) => {
    db.all(
        `SELECT * FROM status_history WHERE application_id = ? ORDER BY changed_at ASC`,
        [req.params.id],
        (err, rows) => {
            if (err) return res.status(500).json({ error: err.message });
            res.json(rows);
        }
    );
});

// =============================================================================
// MESSAGE ENDPOINTS
// =============================================================================

app.post('/api/messages', authenticateToken, validate(messageSchema), (req, res) => {
    const { recruiter_id, student_id, sender_type, content } = req.body;
    if (sender_type === 'student' && (req.user.role !== 'student' || req.user.id !== Number(student_id))) {
        return res.status(403).json({ error: 'Forbidden: Cannot send messages on behalf of another student.' });
    }
    if (sender_type === 'recruiter' && (req.user.role !== 'recruiter' || req.user.id !== Number(recruiter_id))) {
        return res.status(403).json({ error: 'Forbidden: Cannot send messages on behalf of another recruiter.' });
    }
    db.run(
        `INSERT INTO messages (recruiter_id, student_id, sender_type, content) VALUES (?, ?, ?, ?)`,
        [recruiter_id, student_id, sender_type, content],
        function (err) {
            if (err) return res.status(500).json({ error: err.message });
            res.status(201).json({ message: 'Message sent', id: this.lastID });
        }
    );
});

app.get('/api/messages/recruiter/:id', authenticateToken, (req, res) => {
    db.all(
        `SELECT DISTINCT student_id, users.email as student_email
         FROM messages JOIN users ON messages.student_id = users.id WHERE recruiter_id = ?`,
        [req.params.id],
        (err, rows) => {
            if (err) return res.status(500).json({ error: err.message });
            res.json(rows);
        }
    );
});

app.get('/api/messages/student/:id', authenticateToken, (req, res) => {
    db.all(
        `SELECT DISTINCT recruiter_id, users.email as recruiter_email
         FROM messages JOIN users ON messages.recruiter_id = users.id WHERE student_id = ?`,
        [req.params.id],
        (err, rows) => {
            if (err) return res.status(500).json({ error: err.message });
            res.json(rows);
        }
    );
});

app.get('/api/messages/:recruiter_id/:student_id', authenticateToken, (req, res) => {
    db.all(
        `SELECT * FROM messages WHERE recruiter_id = ? AND student_id = ? ORDER BY timestamp ASC`,
        [req.params.recruiter_id, req.params.student_id],
        (err, rows) => {
            if (err) return res.status(500).json({ error: err.message });
            res.json(rows);
        }
    );
});

// =============================================================================
// PROFILE STATUS & MANUAL UPDATE  (secured — own profile or recruiter)
// =============================================================================

app.get('/api/students/:id/profile-status', authenticateToken, requireSelfOrRole('id', 'recruiter'), (req, res) => {
    const studentId = req.params.id;
    db.get('SELECT * FROM student_profiles WHERE student_id = ?', [studentId], (err, profile) => {
        if (err) return res.status(500).json({ error: err.message });
        const score = calculateProfileCompleteness(profile);
        res.json({
            student_id: Number(studentId),
            completeness_score: score,
            has_resume: Boolean(profile && profile.resume_text),
            has_skills: Boolean(profile && profile.skills && profile.skills !== '[]'),
            profile: profile || null
        });
    });
});

app.put('/api/students/:id/profile', authenticateToken, requireSelfOrRole('id'), validate(studentProfileUpdateSchema), (req, res) => {
    const studentId = Number(req.params.id);
    db.get('SELECT * FROM student_profiles WHERE student_id = ?', [studentId], (err, existing) => {
        if (err) return res.status(500).json({ error: err.message });

        const parseArr = (val) => {
            try {
                const parsed = typeof val === 'string' ? JSON.parse(val) : val;
                return Array.isArray(parsed) ? parsed : [];
            } catch (_) { return []; }
        };

        const skills = req.body.skills ?? (existing ? parseArr(existing.skills) : []);
        const experience = req.body.experience ?? (existing ? existing.experience || '' : '');
        const interests = req.body.interests ?? (existing ? parseArr(existing.interests) : []);
        const hobbies = req.body.hobbies ?? (existing ? parseArr(existing.hobbies) : []);
        const bio = req.body.bio ?? (existing ? existing.bio || '' : '');
        const resumeText = existing ? (existing.resume_text || '') : '';

        const completenessScore = calculateProfileCompleteness({
            skills, experience, interests, resume_text: resumeText
        });

        db.run(
            `INSERT INTO student_profiles (student_id, skills, experience, interests, hobbies, bio, resume_text, completeness_score, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
             ON CONFLICT(student_id) DO UPDATE SET
               skills             = excluded.skills,
               experience         = excluded.experience,
               interests          = excluded.interests,
               hobbies            = excluded.hobbies,
               bio                = excluded.bio,
               completeness_score = excluded.completeness_score,
               updated_at         = CURRENT_TIMESTAMP`,
            [
                studentId,
                JSON.stringify(skills),
                experience,
                JSON.stringify(interests),
                JSON.stringify(hobbies),
                bio,
                resumeText,
                completenessScore
            ],
            function (saveErr) {
                if (saveErr) return res.status(500).json({ error: 'Database error saving profile' });

                const embeddingText = [...skills, experience, ...interests, bio].join(' ');
                generateAndStore('student', studentId, embeddingText);

                res.json({
                    message: 'Profile updated successfully',
                    completeness_score: completenessScore,
                    profile: { skills, experience, interests, hobbies, bio, has_resume: Boolean(resumeText) }
                });
            }
        );
    });
});

// =============================================================================
// AI RESUME PARSER  (secured, rate-limited, strict file validation)
// =============================================================================

app.post('/api/upload-resume', authenticateToken, requireRole('student'), aiLimiter, upload.single('resume'), async (req, res) => {
    try {
        // Student ID ALWAYS comes from the verified JWT token — never from the body
        const studentId = req.user.id;

        if (!req.file) return res.status(400).json({ error: 'No PDF file uploaded' });
        if (!isValidPdfBuffer(req.file.buffer)) {
            return res.status(400).json({ error: 'Invalid file: not a valid PDF (magic bytes check failed).' });
        }

        const resumeText = await extractPdfText(req.file.buffer);
        if (!resumeText || !resumeText.trim()) {
            return res.status(400).json({ error: 'Could not extract text from PDF. Ensure the document is not image-only.' });
        }

        let parsedData = { skills: [], experience: '', interests: [], hobbies: [] };

        if (ai) {
            try {
                const prompt = `
You are an expert recruiter AI. Read the following resume text and extract the candidate's profile.
Return ONLY a valid JSON object with this schema, no other text:
{
  "skills": ["skill1", "skill2"],
  "experience": "brief summary of work experience",
  "interests": ["interest1"],
  "hobbies": ["hobby1"]
}

Resume Text:
${resumeText.slice(0, 8000)}
                `;
                const response = await withTimeout(
                    ai.models.generateContent({
                        model: 'gemini-3.8-flash',
                        contents: prompt,
                        config: { responseMimeType: 'application/json' }
                    }),
                    5000
                );
                parsedData = JSON.parse(response.text);
            } catch (aiErr) {
                console.warn('AI extraction timed out or failed, using heuristic fallback:', aiErr.message);
                parsedData = extractResumeHeuristic(resumeText);
            }
        } else {
            parsedData = extractResumeHeuristic(resumeText);
        }

        const completenessScore = calculateProfileCompleteness({ ...parsedData, resume_text: resumeText });

        // UPSERT — standard SQL compatible with both SQLite 3.24+ and PostgreSQL
        db.run(
            `INSERT INTO student_profiles (student_id, skills, experience, interests, hobbies, resume_text, completeness_score, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
             ON CONFLICT(student_id) DO UPDATE SET
               skills            = excluded.skills,
               experience        = excluded.experience,
               interests         = excluded.interests,
               hobbies           = excluded.hobbies,
               resume_text       = excluded.resume_text,
               completeness_score = excluded.completeness_score,
               updated_at        = CURRENT_TIMESTAMP`,
            [
                studentId,
                JSON.stringify(parsedData.skills   || []),
                parsedData.experience               || '',
                JSON.stringify(parsedData.interests || []),
                JSON.stringify(parsedData.hobbies   || []),
                resumeText,
                completenessScore
            ],
            function (err) {
                if (err) return res.status(500).json({ error: 'Database error saving profile' });

                // Phase 4 prep: generate & store embedding in the background (non-blocking)
                const embeddingText = [
                    ...(parsedData.skills   || []),
                    parsedData.experience   || '',
                    ...(parsedData.interests || [])
                ].join(' ');
                generateAndStore('student', studentId, embeddingText);

                // ── Immediate matching: rank open internships against the just-extracted profile ──
                db.all(`SELECT internships.*, ${COMPANY_META_EXPRS} FROM internships LEFT JOIN recruiters ON internships.recruiter_id = recruiters.id WHERE (internships.status IS NULL OR internships.status = 'Open')`, (matchErr, openInternships) => {
                    if (matchErr || !openInternships || openInternships.length === 0) {
                        return res.json({ message: 'Profile extracted and saved', profile: parsedData, completeness_score: completenessScore, matched_internships: [] });
                    }

                    // Build a synthetic profile object matching what rankByVectorSimilarity expects
                    const syntheticProfile = {
                        skills: JSON.stringify(parsedData.skills || []),
                        experience: parsedData.experience || '',
                        interests: JSON.stringify(parsedData.interests || [])
                    };
                    const ranked = rankByVectorSimilarity(syntheticProfile, openInternships);

                    res.json({
                        message: 'Profile extracted and saved',
                        profile: parsedData,
                        completeness_score: completenessScore,
                        matched_internships: ranked.slice(0, 20)
                    });
                });
            }
        );
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: err.message || 'Error processing resume' });
    }
});

// =============================================================================
// RECOMMENDATIONS  (secured, rate-limited, hybrid matching)
// =============================================================================

app.get('/api/recommendations/:student_id', authenticateToken, aiLimiter, (req, res) => {
    const studentId = Number(req.params.student_id);

    // Students can only see their own recommendations; recruiters can see any
    if (req.user.role === 'student' && req.user.id !== studentId) {
        return res.status(403).json({ error: 'Access forbidden: You can only view your own recommendations.' });
    }

    db.get('SELECT * FROM student_profiles WHERE student_id = ?', [studentId], (err, profile) => {
        if (err || !profile) return res.status(404).json({ error: 'Profile not found. Please upload a resume first.' });

        db.all(`SELECT internships.*, ${COMPANY_META_EXPRS} FROM internships LEFT JOIN recruiters ON internships.recruiter_id = recruiters.id WHERE (internships.status IS NULL OR internships.status = 'Open')`, async (err, internships) => {
            if (err) return res.status(500).json({ error: 'Database error fetching internships' });
            if (!internships.length) return res.json([]);

            try {
                // ── Strategy A: try dense-embedding matching if student & internships have embeddings ──
                getEmbedding('student', studentId, async (_, studentEmbedding) => {
                    let ranked;

                    if (studentEmbedding) {
                        // Load all available internship embeddings
                        const embeddingMap = new Map();
                        await Promise.all(
                            internships.map(i =>
                                new Promise(resolve => {
                                    getEmbedding('internship', i.id, (_, vec) => {
                                        if (vec) embeddingMap.set(i.id, vec);
                                        resolve();
                                    });
                                })
                            )
                        );
                        ranked = embeddingMap.size > 0
                            ? rankByEmbeddingSimilarity(studentEmbedding, internships, embeddingMap)
                            : rankByVectorSimilarity(profile, internships);
                    } else {
                        // ── Strategy B: TF-IDF cosine similarity (no external AI required) ──
                        ranked = rankByVectorSimilarity(profile, internships);
                    }

                    // ── Optional AI enrichment for top-5 matches ─────────────────────
                    if (ai && ranked.length > 0) {
                        const top5 = ranked.slice(0, 5);
                        try {
                            const prompt = `
You are an expert internship matching AI.
Provide concise 1-sentence reasoning and a refined match score (0-100) for each of these candidates.
Candidate Skills: ${profile.skills}
Internships: ${JSON.stringify(top5.map(i => ({ id: i.id, title: i.title, description: i.description?.slice(0, 200) })))}
Return ONLY a JSON array: [{"internship_id": 1, "match_score": 92, "reasoning": "..."}]
                            `;
                            const response = await withTimeout(
                                ai.models.generateContent({
                                    model: 'gemini-3.8-flash',
                                    contents: prompt,
                                    config: { responseMimeType: 'application/json' }
                                }),
                                4000
                            );
                            const aiResults = JSON.parse(response.text);
                            aiResults.forEach(({ internship_id, match_score, reasoning }) => {
                                const found = ranked.find(v => v.id === internship_id);
                                if (found) { found.match_score = match_score; found.match_reasoning = reasoning; }
                            });
                        } catch (enrichErr) {
                            // Non-fatal: vector/embedding scores are still valid
                            console.log('AI enrichment skipped (vector ranking used):', enrichErr.message);
                        }
                    }

                    res.json(ranked.sort((a, b) => b.match_score - a.match_score));
                });
            } catch (recErr) {
                console.error('Recommendation engine error:', recErr);
                res.status(500).json({ error: 'Error generating recommendations' });
            }
        });
    });
});

// =============================================================================
// 404 HANDLERS
// =============================================================================

app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found' });
});

app.use((_req, res) => {
    res.status(404).sendFile(path.join(__dirname, 'Frontend', '404.html'));
});

// =============================================================================
// GLOBAL ERROR HANDLER
// =============================================================================

// eslint-disable-next-line no-unused-vars
app.use((err, _req, res, _next) => {
    if (err instanceof multer.MulterError) {
        return err.code === 'LIMIT_FILE_SIZE'
            ? res.status(400).json({ error: 'File too large. Maximum size is 5 MB.' })
            : res.status(400).json({ error: `Upload error: ${err.message}` });
    }
    if (err.message && err.message.startsWith('CORS')) {
        return res.status(403).json({ error: err.message });
    }
    if (err.message && err.message.startsWith('Invalid file type')) {
        return res.status(400).json({ error: err.message });
    }
    console.error('Unhandled error:', err);
    res.status(500).json({ error: 'Internal Server Error', message: err.message });
});

// =============================================================================
// START
// =============================================================================

app.listen(PORT, () => {
    console.log(`🚀 Server running → http://localhost:${PORT}`);
});
