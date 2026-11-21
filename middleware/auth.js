// middleware/auth.js
const jwt = require('jsonwebtoken');

const JWT_SECRET = process.env.JWT_SECRET || 'internai_default_secret_key_change_in_production';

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
 * Requires a valid Bearer token in the Authorization header.
 * The legacy x-student-id/body fallback has been removed — it was a
 * critical security hole allowing any caller to impersonate any user.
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
        next();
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
    JWT_SECRET
};
