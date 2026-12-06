// middleware/auth.js
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const db = require('../db');

const JWT_SECRET = process.env.JWT_SECRET || 'internai_default_secret_key_change_in_production';
const revokedCache = new Set();

const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');

/**
 * Revoke a JWT token so it can no longer be used after logout.
 */
function revokeToken(token) {
    if (!token) return;
    const tokenHash = hashToken(token);
    revokedCache.add(tokenHash);
    let expiresAt = null;
    try {
        const decoded = jwt.decode(token);
        if (decoded && decoded.exp) expiresAt = decoded.exp;
    } catch (_) {}
    db.run(
        `INSERT INTO revoked_tokens (token_hash, expires_at) VALUES (?, ?) ON CONFLICT(token_hash) DO NOTHING`,
        [tokenHash, expiresAt],
        () => {}
    );
}

/**
 * Generate a signed JWT token.
 * @param {object} payload - { id, email, role }
 * @returns {string} Signed JWT (7-day expiry)
 */
function generateToken(payload) {
    return jwt.sign(payload, JWT_SECRET, { expiresIn: '7d' });
}

/**
 * STRICT JWT authentication middleware.
 * Requires a valid, non-revoked Bearer token in the Authorization header.
 */
function authenticateToken(req, res, next) {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.startsWith('Bearer ')
        ? authHeader.split(' ')[1]
        : null;

    if (!token) {
        return res.status(401).json({
            error: 'Access denied. Please provide a valid Bearer token in the Authorization header.'
        });
    }

    try {
        req.user = jwt.verify(token, JWT_SECRET);
        const tokenHash = hashToken(token);
        if (revokedCache.has(tokenHash)) {
            return res.status(401).json({ error: 'Session has been logged out. Please sign in again.' });
        }
        db.get(`SELECT 1 FROM revoked_tokens WHERE token_hash = ?`, [tokenHash], (err, row) => {
            if (!err && row) {
                revokedCache.add(tokenHash);
                return res.status(401).json({ error: 'Session has been logged out. Please sign in again.' });
            }
            req.authToken = token;
            next();
        });
    } catch (err) {
        if (err.name === 'TokenExpiredError') {
            return res.status(401).json({
                error: 'Authentication token has expired. Please log in again.'
            });
        }
        return res.status(403).json({ error: 'Invalid authentication token.' });
    }
}

/**
 * Optional authentication — populates req.user if a valid token is present
 * but does NOT block the request if it is absent.
 * Use this on public endpoints that optionally personalise responses.
 */
function optionalAuth(req, res, next) {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.startsWith('Bearer ')
        ? authHeader.split(' ')[1]
        : null;

    if (token) {
        try {
            req.user = jwt.verify(token, JWT_SECRET);
        } catch (_) {
            // Invalid token is silently ignored for optional auth
        }
    }
    next();
}

/**
 * Role-Based Access Control (RBAC) middleware factory.
 * Must be used AFTER authenticateToken.
 *
 * @param {...string} allowedRoles - e.g. requireRole('recruiter') or requireRole('recruiter', 'admin')
 */
function requireRole(...allowedRoles) {
    return (req, res, next) => {
        if (!req.user) {
            return res.status(401).json({ error: 'Authentication required.' });
        }
        if (!allowedRoles.includes(req.user.role)) {
            return res.status(403).json({
                error: `Access forbidden. Required role: ${allowedRoles.join(' or ')}. Your role: ${req.user.role}.`
            });
        }
        next();
    };
}

/**
 * Self-or-role middleware — allows access if the authenticated user owns the
 * resource (their ID matches the route param) OR they have a privileged role.
 *
 * @param {string} paramKey - The route param name that holds the owner's user ID (e.g. 'id')
 * @param {...string} allowedRoles - Roles that can bypass the ownership check
 */
function requireSelfOrRole(paramKey, ...allowedRoles) {
    return (req, res, next) => {
        if (!req.user) {
            return res.status(401).json({ error: 'Authentication required.' });
        }
        const resourceOwnerId = Number(req.params[paramKey]);
        const isSelf = req.user.id === resourceOwnerId;
        const hasPrivilegedRole = allowedRoles.includes(req.user.role);

        if (!isSelf && !hasPrivilegedRole) {
            return res.status(403).json({
                error: 'Access forbidden: You can only access your own resources.'
            });
        }
        next();
    };
}

module.exports = {
    generateToken,
    authenticateToken,
    optionalAuth,
    requireRole,
    requireSelfOrRole,
    revokeToken,
    JWT_SECRET
};
