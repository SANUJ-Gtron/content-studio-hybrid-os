import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';

/**
 * HTML-escapes any user-supplied text to prevent XSS injection.
 */
export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Escapes CSV cell values per RFC-4180 and neutralizes spreadsheet formula injection (=, +, -, @, tab, CR).
 */
export function sanitizeCsvCell(value) {
  let str = String(value ?? '').replace(/\r\n/g, ' ').replace(/[\r\n]/g, ' ');
  if (/^[=+\-@\t]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Safe finite number coercion; blocks NaN, Infinity, and optionally negative values.
 */
export function safeNumber(value, fallback = 0, { min = -Infinity, max = Infinity } = {}) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
}

/**
 * Safe division returning fallback instead of NaN / Infinity.
 */
export function safeDivide(numerator, denominator, fallback = 0) {
  const n = Number(numerator);
  const d = Number(denominator);
  if (!Number.isFinite(n) || !Number.isFinite(d) || d === 0) return fallback;
  const result = n / d;
  return Number.isFinite(result) ? result : fallback;
}

/**
 * Normalizes a lead/client handle, phone, or email for deterministic duplicate prevention.
 */
export function normalizeHandle(raw) {
  return String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/^@+/, '')
    .replace(/\s+/g, '');
}

/**
 * Validates clean email addresses and rejects malformed scraped text.
 */
export function isValidEmail(email) {
  if (typeof email !== 'string') return false;
  const trimmed = email.trim();
  if (trimmed.length < 5 || trimmed.length > 254) return false;
  if (/\s/.test(trimmed)) return false;
  if (!/^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+$/.test(trimmed)) {
    return false;
  }
  const tld = trimmed.split('.').pop() || '';
  if (tld.length < 2 || tld.length > 24 || /^\d+$/.test(tld)) return false;
  if (/\.(png|jpg|jpeg|gif|svg|webp|css|js|woff|woff2|pdf)$/i.test(trimmed)) return false;
  return true;
}

/**
 * Filters automated/bounce/system senders so auto-reply loops never occur.
 */
export function isAutomatedSender(email, { headers = {}, ownEmails = [] } = {}) {
  const normalized = String(email ?? '').trim().toLowerCase();
  if (!normalized) return true;

  const autoPatterns = [
    /^no-?reply@/i,
    /^do-?not-?reply@/i,
    /^mailer-daemon@/i,
    /^postmaster@/i,
    /^bounce[s]?@/i,
    /^auto(mated|reply|responder)?@/i,
    /^notifications?@/i,
    /^daemon@/i
  ];
  if (autoPatterns.some((re) => re.test(normalized))) return true;

  const ownSet = new Set(ownEmails.map((e) => String(e || '').trim().toLowerCase()).filter(Boolean));
  if (ownSet.has(normalized)) return true;

  const lowerHeaders = {};
  for (const [k, v] of Object.entries(headers || {})) {
    lowerHeaders[String(k).toLowerCase()] = String(v ?? '').toLowerCase();
  }
  if (lowerHeaders['auto-submitted'] && lowerHeaders['auto-submitted'] !== 'no') return true;
  if (['bulk', 'junk', 'auto_reply', 'list'].includes(lowerHeaders['precedence'])) return true;
  if (lowerHeaders['x-autoreply'] || lowerHeaders['x-autorespond']) return true;

  return false;
}

/**
 * Resolves client IP preferring Express req.ip over spoofable raw X-Forwarded-For first hop.
 */
export function getClientIp(req) {
  if (req?.ip && String(req.ip).trim()) {
    return String(req.ip).trim();
  }
  if (req?.socket?.remoteAddress) {
    return String(req.socket.remoteAddress).trim();
  }
  return 'unknown';
}

function ipv4ToInt(ip) {
  const parts = ip.split('.').map((p) => Number.parseInt(p, 10));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return null;
  }
  return ((parts[0] << 24) >>> 0) + (parts[1] << 16) + (parts[2] << 8) + parts[3];
}

function isBlockedIpv4(ip) {
  const n = ipv4ToInt(ip);
  if (n === null) return true;
  const ranges = [
    [ipv4ToInt('0.0.0.0'), ipv4ToInt('0.255.255.255')],       // "This" network
    [ipv4ToInt('10.0.0.0'), ipv4ToInt('10.255.255.255')],     // RFC1918
    [ipv4ToInt('100.64.0.0'), ipv4ToInt('100.127.255.255')],  // CGNAT
    [ipv4ToInt('127.0.0.0'), ipv4ToInt('127.255.255.255')],   // Loopback
    [ipv4ToInt('169.254.0.0'), ipv4ToInt('169.254.255.255')], // Link-local & Cloud Metadata
    [ipv4ToInt('172.16.0.0'), ipv4ToInt('172.31.255.255')],   // RFC1918
    [ipv4ToInt('192.0.0.0'), ipv4ToInt('192.0.0.255')],       // IETF protocol
    [ipv4ToInt('192.168.0.0'), ipv4ToInt('192.168.255.255')], // RFC1918
    [ipv4ToInt('198.18.0.0'), ipv4ToInt('198.19.255.255')],   // Benchmarking
    [ipv4ToInt('224.0.0.0'), ipv4ToInt('255.255.255.255')]    // Multicast & Reserved
  ];
  return ranges.some(([start, end]) => n >= start && n <= end);
}

/**
 * Checks whether an IPv4 or IPv6 address (including IPv4-mapped IPv6 dotted or hex forms)
 * points to loopback, RFC1918 private networks, link-local, or cloud metadata endpoints.
 */
export function isPrivateOrBlockedIp(rawIp) {
  if (!rawIp || typeof rawIp !== 'string') return true;
  const ip = rawIp.trim().replace(/^\[|\]$/g, '').split('%')[0].toLowerCase();
  if (!ip) return true;

  if (net.isIPv4(ip)) {
    return isBlockedIpv4(ip);
  }

  if (net.isIPv6(ip)) {
    if (ip === '::' || ip === '::1') return true;
    // Dotted IPv4-mapped IPv6 e.g. ::ffff:169.254.169.254 or ::ffff:127.0.0.1
    const dottedMatch = ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
    if (dottedMatch) {
      return isBlockedIpv4(dottedMatch[1]);
    }
    // Hex IPv4-mapped IPv6 e.g. ::ffff:a9fe:a9fe or 0:0:0:0:0:ffff:a9fe:a9fe
    const hexMatch = ip.match(/^(?:(?:0+:){5}|::)ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i);
    if (hexMatch) {
      const hi = Number.parseInt(hexMatch[1], 16);
      const lo = Number.parseInt(hexMatch[2], 16);
      const ipv4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
      return isBlockedIpv4(ipv4);
    }
    // Unique local fc00::/7, link-local fe80::/10, multicast ff00::/8
    if (/^(fc|fd|fe[89ab]|ff)/i.test(ip)) return true;
    return false;
  }

  return true;
}

/**
 * SSRF protection for any outbound HTTP fetch (e.g., prospect website email discovery).
 * Rejects non-HTTP(S) schemes, private/loopback/metadata IPs (IPv4 & IPv6), and fails closed on DNS failure.
 */
export async function assertSafePublicUrl(rawUrl, { lookupFn = dns.lookup } = {}) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl));
  } catch {
    throw new Error('SSRF guard: invalid URL format');
  }

  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new Error(`SSRF guard: blocked protocol ${parsed.protocol}`);
  }

  const host = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new Error(`SSRF guard: blocked internal hostname ${host}`);
  }

  if (net.isIP(host)) {
    if (isPrivateOrBlockedIp(host)) {
      throw new Error(`SSRF guard: blocked private/metadata IP ${host}`);
    }
    return parsed.toString();
  }

  let addresses;
  try {
    addresses = await lookupFn(host, { all: true, verbatim: true });
  } catch {
    throw new Error(`SSRF guard: DNS resolution failed closed for ${host}`);
  }

  if (!Array.isArray(addresses) || addresses.length === 0) {
    throw new Error(`SSRF guard: DNS returned no records for ${host}`);
  }

  for (const record of addresses) {
    if (isPrivateOrBlockedIp(record.address)) {
      throw new Error(`SSRF guard: hostname ${host} resolved to blocked IP ${record.address}`);
    }
  }

  return parsed.toString();
}

export function timingSafeEqualStr(a, b) {
  const bufA = Buffer.from(String(a ?? ''), 'utf8');
  const bufB = Buffer.from(String(b ?? ''), 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Verifies Cashfree Payments HMAC-SHA256 webhook signature (`x-webhook-signature` + `x-webhook-timestamp`).
 * Strictly computes HMAC-SHA256(secretKey, `${timestamp}${rawBody}`).digest('base64') using exact rawBody string.
 */
export function verifyCashfreeSignature(rawBody, signature, timestamp, secretKey) {
  if (!secretKey || !signature || !timestamp || typeof rawBody !== 'string') return false;
  const expected = crypto
    .createHmac('sha256', String(secretKey))
    .update(`${String(timestamp)}${rawBody}`)
    .digest('base64');
  return timingSafeEqualStr(expected, String(signature).trim());
}

/**
 * Verifies Meta Graph API webhook signature (`X-Hub-Signature-256: sha256=...`).
 */
export function verifyMetaSignature(rawBody, signatureHeader, appSecret) {
  if (!appSecret || !signatureHeader) return false;
  const cleanHeader = String(signatureHeader).trim();
  const provided = cleanHeader.startsWith('sha256=') ? cleanHeader.slice(7) : cleanHeader;
  const expected = crypto
    .createHmac('sha256', String(appSecret))
    .update(typeof rawBody === 'string' ? rawBody : JSON.stringify(rawBody ?? {}))
    .digest('hex');
  return timingSafeEqualStr(expected, provided);
}

/**
 * Generates a deterministic SHA-256 hash for YouTube Shorts content deduplication.
 */
export function computeContentHash(parts) {
  const normalized = (Array.isArray(parts) ? parts : [parts])
    .map((p) => String(p ?? '').trim().toLowerCase().replace(/\s+/g, ' '))
    .join('|');
  return crypto.createHash('sha256').update(normalized).digest('hex').slice(0, 16);
}
