const jwt = require('jsonwebtoken');
const { jwt_secret, admin_token_ttl_seconds } = require('../../config/jwt');
const Admin = require('../../models/admin');

// An admin can be deactivated while their token is valid, so check the account
// on every request.
// Cached briefly; a deactivation takes effect within CACHE_MS.
const CACHE_MS = 30 * 1000;
const statusCache = new Map(); // adminId -> { ok, message, at }

async function adminStatus(adminId) {
  const hit = statusCache.get(adminId);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit;
  const admin = await Admin.findById(adminId).select('isActive isVerified mustChangePassword').lean();
  let status;
  if (!admin) status = { ok: false, message: 'Admin account not found' };
  else if (admin.isActive === false) status = { ok: false, message: 'Admin account is inactive' };
  else if (admin.isVerified === false) status = { ok: false, message: 'Admin account is not verified' };
  // not cached, so access opens up as soon as the password is changed
  else if (admin.mustChangePassword !== false) return { ok: true, mustChangePassword: true };
  else status = { ok: true };
  statusCache.set(adminId, { ...status, at: Date.now() });
  return status;
}

const buildRequireAdmin = ({ allowPendingPasswordChange = false } = {}) => (req, res, next) => {
    const authHeader = req.get('Authorization') || '';
  if (!authHeader.startsWith('Bearer ')) {
    return res.status(401).json({
      auth: false,
      message: 'Missing or malformed Authorization header',
    });
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    return res.status(401).json({
      auth: false,
      message: 'No token provided',
    });
  }

  // maxAge also rejects tokens issued earlier with a longer lifetime
  jwt.verify(token, jwt_secret, { maxAge: admin_token_ttl_seconds }, (err, payload) => {
    if (err) {
      return res.status(401).json({
        auth: false,
        message: 'Token expired or invalid',
        error: err.message,
      });
    }

    if (payload.role !== 'admin') {
      return res.status(403).json({
        auth: false,
        message: 'Forbidden: admin role required',
      });
    }

    req.user = payload;
    adminStatus(String(payload.id))
      .then(({ ok, message, mustChangePassword }) => {
        if (!ok) return res.status(403).json({ auth: false, message, error: 'Account inactive' });
        // the session itself is valid, so no `auth: false` (that signs the admin out)
        if (mustChangePassword && !allowPendingPasswordChange) {
          return res.status(403).json({
            status: 'error',
            code: 'PASSWORD_CHANGE_REQUIRED',
            message: 'You must change your password before continuing',
            data: null,
          });
        }
        next();
      })
      .catch((e) => {
        console.error('admin auth status check failed:', e);
        return res.status(503).json({ auth: false, message: 'Service temporarily unavailable' });
      });
  });
};

const requireAdmin = buildRequireAdmin();
// for the change-password route only
requireAdmin.allowPendingPasswordChange = buildRequireAdmin({ allowPendingPasswordChange: true });

module.exports = requireAdmin;