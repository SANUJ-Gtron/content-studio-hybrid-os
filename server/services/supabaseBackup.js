import crypto from 'node:crypto';
import { fetchWithTimeout } from '../lib/circuitBreaker.js';

/**
 * 100% Parameterized Supabase PostgREST Backup & Health Service.
 *
 * - Zero raw SQL string interpolation: uses strictly parameterized URLSearchParams & JSON bodies
 *   over Supabase PostgREST (`/rest/v1/...`).
 * - Enforces 7-day backup retention automatically in Supabase `studio_backups` AND keeps a
 *   7-snapshot rolling backup archive locally inside state metadata for 1-click download.
 */

function hasSupabaseConfig(env = {}) {
  return Boolean(String(env.SUPABASE_URL || '').trim() && String(env.SUPABASE_SERVICE_ROLE_KEY || '').trim());
}

function buildSupabaseHeaders(env = {}, extra = {}) {
  return {
    apikey: String(env.SUPABASE_SERVICE_ROLE_KEY || '').trim(),
    Authorization: `Bearer ${String(env.SUPABASE_SERVICE_ROLE_KEY || '').trim()}`,
    'Content-Type': 'application/json',
    ...extra
  };
}

/**
 * Sanitizes state snapshot before backup so NO secrets or runtime credentials are ever persisted.
 */
export function buildSafeBackupPayload(state = {}) {
  return {
    schemaVersion: state.schemaVersion || 2,
    exportedAt: new Date().toISOString(),
    settings: {
      agencyName: state.settings?.agencyName || 'Content Studio',
      upiId: state.settings?.upiId || '',
      cashfreeLinkBase: state.settings?.cashfreeLinkBase || '',
      cashfreeEnv: state.settings?.cashfreeEnv || 'SANDBOX',
      stripeLinkBase: state.settings?.stripeLinkBase || '',
      wiseLinkBase: state.settings?.wiseLinkBase || '',
      activeCurrency: state.settings?.activeCurrency || 'INR',
      marketMode: state.settings?.marketMode || 'AUTO_TIMEZONE',
      appMode: state.settings?.appMode || 'demo',
      fxUsdToInr: state.settings?.fxUsdToInr || 85,
      dailyClientGoal: state.settings?.dailyClientGoal || 20,
      weeklySprintGoal: state.settings?.weeklySprintGoal || 10
    },
    counts: {
      leads: (state.leads || []).length,
      crmClients: (state.crmClients || []).length,
      plans: (state.plans || []).length,
      reviews: (state.reviews || []).length
    },
    plans: state.plans || [],
    leads: state.leads || [],
    crmClients: state.crmClients || [],
    reviews: state.reviews || [],
    inboxes: (state.inboxes || []).map((ib) => ({
      id: ib.id,
      label: ib.label,
      email: ib.email,
      provider: ib.provider,
      dailyCap: ib.dailyCap,
      sentToday: ib.sentToday,
      status: ib.status
    }))
  };
}

/**
 * Health check ping for Supabase PostgreSQL (strict 4s timeout).
 */
export async function pingSupabase({ env = {}, fetchFn = globalThis.fetch } = {}) {
  if (!hasSupabaseConfig(env)) {
    return { configured: false, ok: true, mode: 'local_snapshot_fallback', latencyMs: 0 };
  }
  const start = Date.now();
  const baseUrl = String(env.SUPABASE_URL).replace(/\/+$/, '');
  try {
    const res = await fetchWithTimeout(
      fetchFn,
      `${baseUrl}/rest/v1/`,
      { method: 'GET', headers: buildSupabaseHeaders(env) },
      { timeoutMs: 4000, vendor: 'supabase' }
    );
    return {
      configured: true,
      ok: res.status >= 200 && res.status < 500,
      status: res.status,
      mode: 'supabase_postgrest',
      latencyMs: Date.now() - start
    };
  } catch (err) {
    return {
      configured: true,
      ok: false,
      mode: 'supabase_postgrest',
      latencyMs: Date.now() - start,
      error: err?.message || 'Supabase unreachable'
    };
  }
}

/**
 * Creates a timestamped JSON snapshot of CRM, Leads, Plans, and Reviews,
 * uploads it to Supabase `studio_backups` (with 7-day retention pruning via parameterized query),
 * and records snapshot metadata in state for instant Settings download.
 */
export async function createBackupSnapshot({ store, env = {}, trigger = 'manual', fetchFn = globalThis.fetch } = {}) {
  const state = store.getState();
  const retentionDays = Math.max(1, Math.min(30, Number(env.BACKUP_RETENTION_DAYS || 7)));
  const createdAt = new Date().toISOString();
  const snapshotId = `bkp_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const payload = buildSafeBackupPayload(state);
  const serialized = JSON.stringify(payload);
  const sizeBytes = Buffer.byteLength(serialized, 'utf8');
  const checksumSha256 = crypto.createHash('sha256').update(serialized).digest('hex').slice(0, 16);

  let supabaseStored = false;
  let supabaseError = '';

  if (hasSupabaseConfig(env) && typeof fetchFn === 'function') {
    const baseUrl = String(env.SUPABASE_URL).replace(/\/+$/, '');
    try {
      const insertRes = await fetchWithTimeout(
        fetchFn,
        `${baseUrl}/rest/v1/studio_backups`,
        {
          method: 'POST',
          headers: buildSupabaseHeaders(env, { Prefer: 'return=minimal' }),
          body: JSON.stringify({
            id: snapshotId,
            trigger_source: String(trigger || 'manual').slice(0, 32),
            checksum_sha256: checksumSha256,
            size_bytes: sizeBytes,
            record_counts: payload.counts,
            snapshot_json: payload,
            created_at: createdAt
          })
        },
        { timeoutMs: 8000, vendor: 'supabase' }
      );
      supabaseStored = insertRes.ok;
      if (!insertRes.ok) {
        supabaseError = `HTTP ${insertRes.status}`;
      } else {
        // Parameterized 7-day retention pruning (URLSearchParams — zero string SQL interpolation!)
        const cutoffIso = new Date(Date.now() - retentionDays * 86400 * 1000).toISOString();
        const pruneParams = new URLSearchParams({ created_at: `lt.${cutoffIso}` });
        await fetchWithTimeout(
          fetchFn,
          `${baseUrl}/rest/v1/studio_backups?${pruneParams.toString()}`,
          { method: 'DELETE', headers: buildSupabaseHeaders(env) },
          { timeoutMs: 6000, vendor: 'supabase' }
        ).catch(() => {});
      }
    } catch (err) {
      supabaseError = err?.message || 'Supabase backup upload failed';
    }
  }

  const record = {
    id: snapshotId,
    createdAt,
    trigger: String(trigger || 'manual'),
    sizeBytes,
    checksumSha256,
    counts: payload.counts,
    storage: supabaseStored ? 'supabase_and_local' : 'local_snapshot',
    retentionDays,
    supabaseError,
    payload
  };

  store.update((s) => {
    if (!Array.isArray(s.backups)) s.backups = [];
    s.backups.unshift(record);
    // Prune local snapshots older than retentionDays & cap at 7 rolling snapshots
    const cutoffMs = Date.now() - retentionDays * 86400 * 1000;
    s.backups = s.backups
      .filter((b) => !b.createdAt || new Date(b.createdAt).getTime() >= cutoffMs)
      .slice(0, 7);
  });

  const { payload: _omit, ...summary } = record;
  return { ok: true, backup: summary };
}

export function listBackupSummaries(state = {}) {
  return (Array.isArray(state.backups) ? state.backups : []).map((b) => ({
    id: b.id,
    createdAt: b.createdAt,
    trigger: b.trigger || 'manual',
    sizeBytes: b.sizeBytes || 0,
    checksumSha256: b.checksumSha256 || '',
    counts: b.counts || {},
    storage: b.storage || 'local_snapshot',
    retentionDays: b.retentionDays || 7
  }));
}

export function getBackupPayloadById(state = {}, backupId = '') {
  const match = (Array.isArray(state.backups) ? state.backups : []).find((b) => b.id === backupId);
  return match || null;
}
