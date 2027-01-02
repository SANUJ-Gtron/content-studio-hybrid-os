import crypto from 'node:crypto';
import argon2 from 'argon2';
import { timingSafeEqualStr } from '../lib/security.js';

export const ROLES = Object.freeze({
  ADMIN: 'admin',
  OPERATOR: 'operator',
  CLIENT_PORTAL: 'client_portal'
});

const VALID_ROLES = new Set(Object.values(ROLES));
const SESSION_COOKIE_NAME = 'cs_session';

/**
 * Hashes passwords strictly with Argon2id (memory-hard, GPU/ASIC resistant).
 * Never logs or returns plaintext passwords.
 */
export async function hashPasswordArgon2id(plainPassword) {
  const pwd = String(plainPassword || '');
  if (pwd.length < 6) {
    throw new Error('Password must be at least 6 characters.');
  }
  return argon2.hash(pwd, {
    type: argon2.argon2id,
    memoryCost: 65536,
    timeCost: 3,
    parallelism: 1
  });
}

export async function verifyPasswordArgon2id(storedHash, candidatePassword) {
  const hash = String(storedHash || '').trim();
  const pwd = String(candidatePassword || '');
  if (!hash || !pwd || !hash.startsWith('$argon2id$')) return false;
  try {
    return await argon2.verify(hash, pwd);
  } catch {
    return false;
  }
}

function resolveSigningSecret(env = {}) {
  return String(
    env.AUTH_SESSION_SECRET ||
    env.WEBHOOK_SECRET ||
    env.CRON_SECRET ||
    'content-studio-ephemeral-session-key'
  );
}

/**
 * Stateless HMAC-SHA256 signed session token (load-balancer / horizontal scaling safe).
 */
export function signSessionToken({ username = 'admin', role = ROLES.ADMIN, ttlSeconds = 86400 * 7 } = {}, env = {}) {
  const payload = {
    sub: String(username || 'admin').slice(0, 60),
    role: VALID_ROLES.has(role) ? role : ROLES.OPERATOR,
    iat: Math.floor(Date.now() / 1000),
    exp: Math.floor(Date.now() / 1000) + Math.max(300, ttlSeconds)
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', resolveSigningSecret(env)).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token, env = {}) {
  const raw = String(token || '').trim();
  const parts = raw.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expected = crypto.createHmac('sha256', resolveSigningSecret(env)).update(encoded).digest('base64url');
  if (!timingSafeEqualStr(expected, sig)) return null;
  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (!payload || typeof payload !== 'object') return null;
    if (payload.exp && Math.floor(Date.now() / 1000) > Number(payload.exp)) return null;
    if (!VALID_ROLES.has(payload.role)) return null;
    return payload;
  } catch {
    return null;
  }
}

function parseCookieHeader(cookieHeader = '') {
  const map = {};
  for (const part of String(cookieHeader || '').split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    map[k] = decodeURIComponent(v);
  }
  return map;
}

/**
 * Attaches stateless `req.auth` (`{ authenticated, role, username, passwordLockEnabled }`) on every request.
 *
 * Behavior:
 * - If a valid signed Bearer token or HttpOnly `cs_session` cookie is present, uses that verified role.
 * - If `ADMIN_PASSWORD_HASH` is configured on the server:
 *     unauthenticated dashboard callers default to `client_portal` unless signed in via `/api/auth/login`.
 * - If `ADMIN_PASSWORD_HASH` is NOT configured (default single-operator mode):
 *     honors explicit `X-User-Role` header (for operator/client_portal testing & least-privilege clients),
 *     otherwise defaults to `admin` for seamless backwards-compatible access.
 */
export function attachAuthRole(env = {}) {
  return (req, _res, next) => {
    const passwordLockEnabled = Boolean(String(env.ADMIN_PASSWORD_HASH || '').trim());
    const authHeader = String(req.get('authorization') || '');
    const bearer = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
    const cookies = parseCookieHeader(req.headers?.cookie || '');
    const cookieTok = cookies[SESSION_COOKIE_NAME] || '';
    const session = verifySessionToken(bearer || cookieTok, env);

    if (session) {
      req.auth = {
        authenticated: true,
        role: session.role,
        username: session.sub,
        passwordLockEnabled
      };
      return next();
    }

    const requestedHeaderRole = String(req.get('x-user-role') || '').trim().toLowerCase();
    if (passwordLockEnabled) {
      req.auth = {
        authenticated: false,
        role: ROLES.CLIENT_PORTAL,
        username: 'anonymous',
        passwordLockEnabled: true
      };
      return next();
    }

    const effectiveRole = VALID_ROLES.has(requestedHeaderRole) ? requestedHeaderRole : ROLES.ADMIN;
    req.auth = {
      authenticated: effectiveRole === ROLES.ADMIN,
      role: effectiveRole,
      username: effectiveRole === ROLES.ADMIN ? (env.ADMIN_USERNAME || 'admin') : effectiveRole,
      passwordLockEnabled: false
    };
    return next();
  };
}

/**
 * Role-Based Access Control (RBAC) route guard.
 */
export function requireRole(...allowedRoles) {
  const allowed = new Set(allowedRoles);
  return (req, res, next) => {
    const auth = req.auth || { authenticated: false, role: ROLES.CLIENT_PORTAL, passwordLockEnabled: false };
    if (auth.passwordLockEnabled && !auth.authenticated) {
      return res.status(401).json({
        ok: false,
        code: 'AUTH_REQUIRED',
        error: 'Admin login required. Authenticate via POST /api/auth/login.'
      });
    }
    if (!allowed.has(auth.role)) {
      return res.status(403).json({
        ok: false,
        code: 'FORBIDDEN_ROLE',
        role: auth.role,
        requiredRoles: [...allowed],
        error: `Access denied for role "${auth.role}". Required role: ${[...allowed].join(' or ')}.`
      });
    }
    return next();
  };
}

export function setSessionCookie(res, token, env = {}) {
  const secure = env.NODE_ENV === 'production' ? '; Secure' : '';
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${86400 * 7}${secure}`
  );
}

export function clearSessionCookie(res, env = {}) {
  const secure = env.NODE_ENV === 'production' ? '; Secure' : '';
  res.setHeader('Set-Cookie', `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`);
}

/**
 * Collects all sensitive server secret values so audit checks can guarantee zero leakage.
 */
export function getProtectedSecretValues(env = {}) {
  return [
    env.GEMINI_API_KEY,
    env.CASHFREE_SECRET_KEY,
    env.SUPABASE_SERVICE_ROLE_KEY,
    env.UPSTASH_REDIS_REST_TOKEN,
    env.META_APP_SECRET,
    env.WEBHOOK_SECRET,
    env.CRON_SECRET,
    env.AUTH_SESSION_SECRET,
    env.ADMIN_PASSWORD_HASH
  ].filter((v) => typeof v === 'string' && v.trim().length >= 8);
}
