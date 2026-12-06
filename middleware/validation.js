// middleware/validation.js
const { z } = require('zod');

// ─────────────────────────────────────────────────────────────────────────────
// Reusable field schemas
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Strong password: min 8 chars, at least one uppercase letter, one lowercase
 * letter, and one digit. Used only on REGISTER — login uses the looser schema
 * so existing accounts with simpler passwords can still log in.
 */
const strongPasswordSchema = z.string()
    .min(8, 'Password must be at least 8 characters')
    .regex(/[A-Z]/, 'Password must contain at least one uppercase letter')
    .regex(/[a-z]/, 'Password must contain at least one lowercase letter')
    .regex(/[0-9]/, 'Password must contain at least one digit');

const numericId = z.union([
    z.number().int().positive(),
    z.string().regex(/^\d+$/).transform(Number)
]);

// ─────────────────────────────────────────────────────────────────────────────
// 1. Auth schemas
// ─────────────────────────────────────────────────────────────────────────────

/** Login — lenient password to avoid locking out existing accounts */
const authSchema = z.object({
    email: z.string().trim().email('Invalid email address format'),
    password: z.string().min(1, 'Password is required')
});

/** Register — enforces password complexity */
const registerSchema = z.object({
    email: z.string().trim().email('Invalid email address format'),
    password: strongPasswordSchema,
    first_name: z.string().trim().min(1).optional(),
    last_name: z.string().trim().min(1).optional()
});

// ─────────────────────────────────────────────────────────────────────────────
// 2. Internship schemas
// ─────────────────────────────────────────────────────────────────────────────

const internshipCreateSchema = z.object({
    recruiter_id: numericId.optional(),
    title: z.string().trim().min(3, 'Title must be at least 3 characters'),
    description: z.string().trim().min(10, 'Description must be at least 10 characters'),
    stipend: z.string().trim().min(1, 'Stipend information is required'),
    location: z.string().trim().min(2, 'Location is required'),
    type: z.string().trim().default('Remote'),
    requirements: z.string().trim().optional(),
    skills_required: z.array(z.string().trim()).optional()
});

const internshipUpdateSchema = z.object({
    title: z.string().trim().min(3).optional(),
    description: z.string().trim().min(10).optional(),
    stipend: z.string().trim().optional(),
    location: z.string().trim().optional(),
    type: z.string().trim().optional(),
    status: z.enum(['Open', 'Closed', 'Draft', 'Archived']).optional(),
    requirements: z.string().trim().optional()
});

// ─────────────────────────────────────────────────────────────────────────────
// 3. Application schemas
// ─────────────────────────────────────────────────────────────────────────────

/**
 * student_id is OPTIONAL — the server prefers req.user.id from the JWT token.
 * Keeping it optional preserves backward compatibility with existing clients.
 */
const applicationSchema = z.object({
    internship_id: numericId,
    student_id: numericId.optional()
});

const applicationStatusSchema = z.object({
    status: z.enum(
        ['Applied', 'Under Review', 'Interview Scheduled', 'Accepted', 'Rejected', 'Withdrawn'],
        { errorMap: () => ({ message: 'Invalid status value' }) }
    ),
    notes: z.string().trim().max(1000).optional()
});

// ─────────────────────────────────────────────────────────────────────────────
// 4. Message schema
// ─────────────────────────────────────────────────────────────────────────────

const messageSchema = z.object({
    recruiter_id: numericId,
    student_id: numericId,
    sender_type: z.enum(['student', 'recruiter']),
    content: z.string().trim().min(1, 'Message cannot be empty').max(2000, 'Message too long (max 2000 chars)')
});

// ─────────────────────────────────────────────────────────────────────────────
// 5. Company schemas
// ─────────────────────────────────────────────────────────────────────────────

const companyCreateSchema = z.object({
    name: z.string().trim().min(2, 'Company name must be at least 2 characters'),
    description: z.string().trim().max(2000).optional(),
    website: z.union([
        z.string().trim().url('Invalid website URL'),
        z.literal('')
    ]).optional(),
    location: z.string().trim().max(255).optional(),
    industry: z.string().trim().max(100).optional()
});

const companyUpdateSchema = companyCreateSchema.partial();

// ─────────────────────────────────────────────────────────────────────────────
// 6. Student Profile schema
// ─────────────────────────────────────────────────────────────────────────────

const forgotPasswordSchema = z.object({
    email: z.string().trim().email('Invalid email address format')
});

const resetPasswordSchema = z.object({
    token: z.string().trim().min(10, 'Invalid or missing reset token'),
    password: strongPasswordSchema
});

const studentProfileUpdateSchema = z.object({
    skills: z.array(z.string().trim().min(1)).max(50).optional(),
    experience: z.string().trim().max(4000).optional(),
    interests: z.array(z.string().trim().min(1)).max(30).optional(),
    hobbies: z.array(z.string().trim().min(1)).max(30).optional(),
    bio: z.string().trim().max(1000).optional()
});

// ─────────────────────────────────────────────────────────────────────────────
// Middleware factory
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Returns an Express middleware that validates req.body against a Zod schema.
 * On success, req.body is replaced with the parsed (coerced + stripped) value.
 */
function validate(schema) {
    return (req, res, next) => {
        try {
            req.body = schema.parse(req.body);
            next();
        } catch (err) {
            if (err instanceof z.ZodError) {
                const issues = err.issues || err.errors || [];
                const details = issues.map(e => `${(e.path || []).join('.')}: ${e.message}`).join('; ');
                return res.status(400).json({
                    error: 'Validation failed',
                    details,
                    issues
                });
            }
            return res.status(400).json({ error: 'Malformed request payload' });
        }
    };
}

module.exports = {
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
};
