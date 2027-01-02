import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { loadEnv, resetEnvCache, getIntegrationStatus } from '../server/config/env.js';
import {
  assertSafePublicUrl,
  escapeHtml,
  getClientIp,
  isAutomatedSender,
  isPrivateOrBlockedIp,
  isValidEmail,
  safeDivide,
  safeNumber,
  sanitizeCsvCell,
  verifyCashfreeSignature,
  verifyMetaSignature
} from '../server/lib/security.js';
import { calculateScaleMetrics, extractPublicEmailsFromHtml } from '../server/services/agentsEngine.js';

test('1. SSRF blocks IPv4 private/metadata, bracketed IPv6 loopback, and IPv4-mapped IPv6 (dotted & hex)', async () => {
  assert.equal(isPrivateOrBlockedIp('127.0.0.1'), true);
  assert.equal(isPrivateOrBlockedIp('169.254.169.254'), true);
  assert.equal(isPrivateOrBlockedIp('10.0.0.5'), true);
  assert.equal(isPrivateOrBlockedIp('192.168.1.10'), true);
  assert.equal(isPrivateOrBlockedIp('172.16.0.1'), true);
  assert.equal(isPrivateOrBlockedIp('::1'), true);
  assert.equal(isPrivateOrBlockedIp('::ffff:169.254.169.254'), true);
  assert.equal(isPrivateOrBlockedIp('::ffff:a9fe:a9fe'), true);
  assert.equal(isPrivateOrBlockedIp('::ffff:127.0.0.1'), true);
  assert.equal(isPrivateOrBlockedIp('93.184.216.34'), false);

  await assert.rejects(() => assertSafePublicUrl('http://[::1]/'), /SSRF/i);
  await assert.rejects(() => assertSafePublicUrl('http://[::ffff:169.254.169.254]/latest/meta-data/'), /SSRF/i);
  await assert.rejects(() => assertSafePublicUrl('http://[::ffff:a9fe:a9fe]/'), /SSRF/i);
  await assert.rejects(() => assertSafePublicUrl('http://localhost:3000/api/state'), /SSRF/i);
  await assert.rejects(() => assertSafePublicUrl('file:///etc/passwd'), /SSRF/i);

  // Fail-closed when DNS resolution fails
  await assert.rejects(
    () => assertSafePublicUrl('https://nonexistent-domain-ssrf-check.invalid/', {
      lookupFn: async () => { throw new Error('ENOTFOUND'); }
    }),
    /SSRF|DNS/i
  );

  // Rejects hostname resolving to private IP
  await assert.rejects(
    () => assertSafePublicUrl('https://rebind-attack.example/', {
      lookupFn: async () => [{ address: '169.254.169.254', family: 4 }]
    }),
    /SSRF/i
  );

  // Allows verified public IP
  const safe = await assertSafePublicUrl('https://public-brand.example/contact', {
    lookupFn: async () => [{ address: '93.184.216.34', family: 4 }]
  });
  assert.equal(safe, 'https://public-brand.example/contact');
});

test('2. loadEnv treats empty string numeric/enum env vars as clean defaults instead of 0 or crash', () => {
  resetEnvCache();
  const env = loadEnv({
    NODE_ENV: '',
    PORT: '',
    APP_BASE_URL: '',
    DEFAULT_FX_USD_TO_INR: '',
    GEMINI_TIMEOUT_MS: '',
    SMTP_PORT: '',
    SMTP_TIMEOUT_MS: ''
  });
  assert.equal(env.NODE_ENV, 'development');
  assert.equal(env.PORT, 3000);
  assert.equal(env.SMTP_PORT, 465);
  assert.equal(env.DEFAULT_FX_USD_TO_INR, 85);
  assert.equal(env.GEMINI_TIMEOUT_MS, 10000);
  assert.equal(env.APP_BASE_URL, 'http://localhost:3000');

  const status = getIntegrationStatus(env);
  assert.equal(status.gemini.fallbackReady, true);
  assert.equal(status.emailRelays.smtpPort, 465);
});

test('3. getClientIp prefers Express req.ip over spoofable raw X-Forwarded-For', () => {
  const req = {
    ip: '203.0.113.88',
    headers: { 'x-forwarded-for': '1.2.3.4, 203.0.113.88' },
    socket: { remoteAddress: '10.0.0.1' }
  };
  assert.equal(getClientIp(req), '203.0.113.88');
});

test('4. XSS escapeHtml, CSV formula neutralization, email validation, and automated sender filter', () => {
  assert.equal(escapeHtml('<script>alert("xss")</script>'), '&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;');
  assert.equal(sanitizeCsvCell('=CMD|"/C calc"!A0'), '"\'=CMD|""/C calc""!A0"');
  assert.equal(sanitizeCsvCell('+1234'), "'+1234");
  assert.equal(sanitizeCsvCell('@HYPERLINK'), "'@HYPERLINK");
  assert.equal(sanitizeCsvCell('Normal Brand'), 'Normal Brand');

  assert.equal(isValidEmail('founder@brand.co.uk'), true);
  assert.equal(isValidEmail('icon@2x.png'), false);
  assert.equal(isValidEmail('bad email@x.com'), false);

  assert.equal(isAutomatedSender('noreply@shop.com'), true);
  assert.equal(isAutomatedSender('MAILER-DAEMON@host.net'), true);
  assert.equal(isAutomatedSender('owner@brand.com', { headers: { 'Auto-Submitted': 'auto-replied' } }), true);
  assert.equal(isAutomatedSender('outreach1@contentstudio.in', { ownEmails: ['outreach1@contentstudio.in'] }), true);
  assert.equal(isAutomatedSender('founder@clientbrand.com', { ownEmails: ['outreach1@contentstudio.in'] }), false);

  const extracted = extractPublicEmailsFromHtml(
    '<p>Email us at hello [at] mayfairlinen [dot] co [dot] uk or noreply@mayfairlinen.co.uk or info&#64;other.com</p>',
    'www.mayfairlinen.co.uk'
  );
  assert.deepEqual(extracted, ['hello@mayfairlinen.co.uk', 'info@other.com']);
});

test('5. Timing-safe HMAC verification for Cashfree & Meta webhooks rejects tampered payloads and wrong timestamps', () => {
  const payload = JSON.stringify({ type: 'PAYMENT_LINK_EVENT', data: { link_status: 'PAID', link_amount: 499 } });
  const cfSecret = 'cfsk_wh_test_secret_123';
  const cfTimestamp = '1767340000123';
  const validCfSig = crypto.createHmac('sha256', cfSecret).update(`${cfTimestamp}${payload}`).digest('base64');
  assert.equal(verifyCashfreeSignature(payload, validCfSig, cfTimestamp, cfSecret), true);
  assert.equal(verifyCashfreeSignature(payload, 'invalid_base64_sig', cfTimestamp, cfSecret), false);
  assert.equal(verifyCashfreeSignature(payload, validCfSig, '1767340000999', cfSecret), false);
  assert.equal(verifyCashfreeSignature(`${payload} `, validCfSig, cfTimestamp, cfSecret), false);
  assert.equal(verifyCashfreeSignature(payload, validCfSig, cfTimestamp, ''), false);

  const metaSecret = 'meta_app_secret_456';
  const validMetaSig = 'sha256=' + crypto.createHmac('sha256', metaSecret).update(payload).digest('hex');
  assert.equal(verifyMetaSignature(payload, validMetaSig, metaSecret), true);
  assert.equal(verifyMetaSignature(payload, 'sha256=invalid', metaSecret), false);
});

test('6. Safe math guards prevent NaN, Infinity, negative prices, and divide-by-zero', () => {
  assert.equal(safeNumber(NaN, 10), 10);
  assert.equal(safeNumber(Infinity, 10), 10);
  assert.equal(safeDivide(100, 0, 0), 0);

  const calc = calculateScaleMetrics({
    targetClientsPerDay: -5,
    conversionRatePct: 0,
    dailyCapPerInbox: 0,
    focusPlanInrPrice: NaN,
    focusPlanUsdPrice: Infinity
  });
  assert.ok(Number.isFinite(calc.requiredDailyTouches) && calc.requiredDailyTouches > 0);
  assert.ok(Number.isFinite(calc.requiredSafeInboxes) && calc.requiredSafeInboxes >= 0);
  assert.ok(Number.isFinite(calc.projectedDailyInr) && calc.projectedDailyInr > 0);
  assert.ok(Number.isFinite(calc.projectedDailyUsd) && calc.projectedDailyUsd > 0);

  const warned = calculateScaleMetrics({ dailyCapPerInbox: 75 });
  assert.match(warned.capWarning, /above 50/i);
});

test('7. Codebase scope isolation, zero browser alert/confirm/prompt popups, zero active legacy gateways, and zero exposed secrets', () => {
  const dirs = ['server', 'public/js', 'public/css', 'api'];
  const files = [];
  for (const d of dirs) {
    const abs = path.resolve(process.cwd(), d);
    for (const entry of fs.readdirSync(abs, { recursive: true })) {
      const full = path.join(abs, entry);
      if (fs.statSync(full).isFile() && /\.(js|css|html)$/.test(full)) files.push(full);
    }
  }

  for (const file of files) {
    const content = fs.readFileSync(file, 'utf8');
    // Zero real-estate leakage
    assert.ok(!/ai-estate-os|Real Estate Acquisition|property_management|estate_agent/i.test(content), `Scope leak in ${file}`);
    // Zero hardcoded Google/Brevo/Cashfree live secret keys
    assert.ok(!/AIzaSy[0-9A-Za-z_-]{20,}/.test(content), `Hardcoded Gemini key in ${file}`);
    assert.ok(!/xkeysib-[0-9A-Za-z]{20,}/.test(content), `Hardcoded Brevo key in ${file}`);
    assert.ok(!/cfsk_ma_prod_[0-9A-Za-z]{10,}/.test(content), `Hardcoded Cashfree prod secret in ${file}`);
    // Zero active razorpay.io or rzp.io URLs anywhere in frontend or backend routes
    if (!file.endsWith(`${path.sep}store.js`)) {
      assert.ok(!/razorpay\.io|rzp\.io/i.test(content), `Legacy payment redirect URL left in ${file}`);
    }
    // Zero browser alert(), confirm(), prompt() calls in frontend JS (allows BeforeInstallPromptEvent.prompt())
    if (file.includes(`${path.sep}public${path.sep}`)) {
      assert.ok(!/(?<![.\w])(?:window\.)?(?:alert|confirm|prompt)\s*\(/.test(content), `Forbidden browser popup in ${file}`);
      assert.ok(!/href=["']#["']/.test(content), `Placeholder href="#" in ${file}`);
    }
  }
});
