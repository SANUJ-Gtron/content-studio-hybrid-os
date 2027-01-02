import {
  buildOutreachPitch,
  buildWhatsappPricingMenu,
  calculateClientFinancials,
  calculateScaleMetrics,
  computeCommentToDmPct,
  computeCrmKpis,
  countGenuineAndDemo,
  escapeHtml,
  findPlanOrFocus,
  findStarterPlan,
  formatMoney,
  hasDemoEmails,
  hasDemoRecords,
  isDemoItem,
  loadLocalApiKeys,
  normalizeLayoutConfig,
  safeDivide,
  safeNumber
} from './clientEngine.js';
import {
  renderChannelAndPlanSplitWidget,
  renderEditorialHeroSvg,
  renderInboxHealthChart,
  renderOutreachFunnelChart,
  renderPlanMixDonutChart,
  renderRevenueTrendChart,
  renderStackedChannelUsageChart,
  renderVelocityGaugeWidget
} from './charts.js';
import { renderStudioEmblem } from './studioVisuals.js';

const MARKET_FLAGS = { IN: '🇮🇳', US: '🇺🇸', UK: '🇬🇧', UAE: '🇦🇪', EU: '🇪🇺' };

function statusBadgeClass(status) {
  switch (status) {
    case 'Closed Won':
    case 'PAID':
    case 'SENDING NOW':
    case 'ACTIVE':
    case 'RUNNING':
    case 'Healthy':
      return 'badge-green';
    case 'Negotiating':
    case 'STANDBY QUEUE':
    case 'Sent':
    case 'Warning':
      return 'badge-amber';
    case 'CAP HIT · COOLDOWN':
    case 'CAP HIT':
    case 'CIRCUIT OPEN':
    case 'PAUSED':
      return 'badge-red';
    default:
      return 'badge-gold';
  }
}

export function renderSkeletonWorkspace() {
  return `
    <div class="skeleton-stage" aria-busy="true" aria-label="Refreshing workspace">
      <div class="skeleton-header">
        <div class="skeleton-bar skeleton-shimmer" style="width:220px; height:28px;"></div>
        <div class="skeleton-bar skeleton-shimmer" style="width:280px; height:36px; border-radius:999px;"></div>
      </div>
      <div class="grid-4 mt-sm">
        <div class="skeleton-card skeleton-shimmer" style="height:106px;"></div>
        <div class="skeleton-card skeleton-shimmer" style="height:106px;"></div>
        <div class="skeleton-card skeleton-shimmer" style="height:106px;"></div>
        <div class="skeleton-card skeleton-shimmer" style="height:106px;"></div>
      </div>
      <div class="glass-split-8-4 mt-sm">
        <div class="skeleton-card skeleton-shimmer" style="height:265px;"></div>
        <div class="skeleton-card skeleton-shimmer" style="height:265px;"></div>
      </div>
    </div>
  `;
}

function getAppOrigin() {
  return typeof window !== 'undefined' && window.location.origin && window.location.origin !== 'null'
    ? window.location.origin
    : 'https://contentcraft-content-studio.onrender.com';
}

export function buildAppsScriptSnippet(origin) {
  const safeOrigin = String(origin || getAppOrigin()).replace(/\/+$/, '');
  return `var RELAY_SECRET = 'PASTE_YOUR_RENDER_GAS_EMAIL_RELAY_SECRET_HERE';
var WEBHOOK_URL = '${safeOrigin}/webhook/email-reply';
var WEBHOOK_SECRET = 'PASTE_YOUR_RENDER_WEBHOOK_SECRET_HERE';

function doPost(e) {
  var d = JSON.parse(e.postData.contents);
  if (String(d.secret || '').trim() !== String(RELAY_SECRET || '').trim()) {
    return ContentService.createTextOutput('401');
  }
  var opts = { name: d.fromName || 'Content Studio' };
  if (d.attachments && d.attachments.length) {
    opts.attachments = d.attachments.map(function (a) {
      return Utilities.newBlob(
        Utilities.base64Decode(a.contentBase64),
        a.mimeType || 'application/pdf',
        a.filename
      );
    });
  }
  GmailApp.sendEmail(d.to, d.subject, d.text, opts);
  return ContentService.createTextOutput(JSON.stringify({ ok: true }));
}

function watchClientReplies() {
  var threads = GmailApp.search('is:unread in:inbox newer_than:1d -from:me');
  threads.forEach(function (t) {
    var m = t.getMessages().pop();
    UrlFetchApp.fetch(WEBHOOK_URL, {
      method: 'post',
      contentType: 'application/json',
      headers: { 'X-Webhook-Secret': WEBHOOK_SECRET },
      payload: JSON.stringify({
        fromEmail: m.getFrom(),
        subject: m.getSubject(),
        body: m.getPlainBody()
      })
    });
    m.markRead();
  });
}`;
}

/* Per-tab procedural backdrop & emblem descriptor map (zero external images) */
export const TAB_BACKDROPS = {
  analytics: { emblem: 'analytics', label: '01 / OVERVIEW' },
  revenue: { emblem: 'revenue', label: '02 / REVENUE & USAGE' },
  'outreach-inspector': { emblem: 'outreach', label: '03 / SENT EMAILS & SAMPLES' },
  manual: { emblem: 'outreach', label: '04 / MANUAL + AI REPLY' },
  global: { emblem: 'agents', label: '05 / AGENTS & MULTI-HUNT' },
  api: { emblem: 'cashfree', label: '06 / API & CASHFREE' },
  crm: { emblem: 'crm', label: '07 / CRM & PLANS' },
  reels: { emblem: 'reels', label: '08 / AI REELS & ADS' },
  plans: { emblem: 'plans', label: '09 / PRICING MATRIX' },
  app: { emblem: 'settings', label: '10 / SETTINGS' }
};

/* ============================================================================
   SLIM SWISS HAIRLINE TELEMETRY BAR (Zero clutter, zero misleading jumps)
   ============================================================================ */
export function renderStatusRibbon(state, ui = {}) {
  const cur = state.settings.activeCurrency || 'INR';
  const isLive = state.settings.appMode === 'live';
  const focus = findPlanOrFocus(state.plans, null, cur);
  const kpis = computeCrmKpis(state);
  const activeInbox = (state.inboxes || []).find((i) => i.status === 'SENDING NOW');
  const demoExists = hasDemoRecords(state);
  const hotCount = (state.leads || []).filter((l) => l.isHotLead && l.status !== 'Closed Won').length;
  const mMode = state.settings?.marketMode || 'AUTO_TIMEZONE';
  const activeMarket = ui.marketWindow?.activeMarket || (cur === 'USD' ? 'GLOBAL_USD' : 'INDIA_UPI');
  const marketText = mMode === 'AUTO_TIMEZONE'
    ? `AUTO → ${activeMarket === 'GLOBAL_USD' ? 'GLOBAL $' : 'INDIA ₹'}`
    : mMode;

  return `
    <div class="telemetry-group">
      <span class="ribbon-pill" data-tip-title="${isLive ? 'LIVE Production Mode' : 'TRY / Demo Sandbox'}" data-tip-val="${isLive ? 'Real APIs, Email Relay & Cashfree Links armed' : 'Safe sandbox — zero external sends or charges'}">${isLive ? '<strong style="color:var(--emerald);">● LIVE</strong>' : '<strong style="color:var(--amber);">○ DRY / TRY</strong>'}</span>
      <span class="ribbon-sep" aria-hidden="true">/</span>
      <button type="button" class="ribbon-pill" style="cursor:pointer;" data-action="cycle-market-mode" data-tip-title="Active Market Window" data-tip-val="Click to cycle AUTO_TIMEZONE · GLOBAL_USD · INDIA_UPI" title="Switch AUTO_TIMEZONE / GLOBAL_USD / INDIA_UPI">
        WINDOW: <strong>${escapeHtml(marketText)}</strong>
      </button>
      <span class="ribbon-sep" aria-hidden="true">/</span>
      <span class="ribbon-pill" data-tip-title="Primary Focus Tier (${escapeHtml(cur)})" data-tip-val="${escapeHtml(focus?.name || 'Starter')} · ${escapeHtml(formatMoney(focus?.price || 999, cur))}">FOCUS: <strong>${escapeHtml(focus?.name || 'Starter')} (${escapeHtml(formatMoney(focus?.price || 999, cur))})</strong></span>
      <span class="ribbon-sep" aria-hidden="true">/</span>
      <span class="ribbon-pill" data-tip-title="Active Sending Inbox" data-tip-val="${escapeHtml(activeInbox ? `${activeInbox.email} · ${activeInbox.sentToday}/${activeInbox.dailyCap} sent today` : 'All inboxes standing by')}">INBOX: <strong>${escapeHtml(activeInbox ? `${activeInbox.label} ${activeInbox.sentToday}/${activeInbox.dailyCap}` : 'STANDBY')}</strong></span>
      <span class="ribbon-sep" aria-hidden="true">/</span>
      <span class="ribbon-pill" data-tip-title="Weekly Sprint Progress" data-tip-val="${kpis.realClosedCount} genuine deal(s) closed toward ${safeNumber(state.settings.weeklySprintGoal, 10)}-client target">SPRINT: <strong>${kpis.realClosedCount}/${safeNumber(state.settings.weeklySprintGoal, 10)}</strong></span>
    </div>
    <div class="telemetry-group">
      <span class="ribbon-pill" data-tip-title="Workspace Persistence" data-tip-val="${ui.offlineMode ? 'Local browser cache active' : 'Live cloud sync active'}">SYNC: <strong>${ui.offlineMode ? 'LOCAL' : 'CLOUD ✓'}</strong></span>
      ${hotCount > 0 ? `<button type="button" class="ribbon-action-link is-hot" data-tab="manual">HOT LEADS (${hotCount}) ↗</button>` : ''}
      ${demoExists ? '<button type="button" class="ribbon-action-link" data-action="confirm-clear-demo" id="btn-ribbon-clear-demo">Clear Demo</button>' : ''}
    </div>
  `;
}

export function renderHotLeadsBanner(state) {
  const hotLeads = (state.leads || []).filter((l) => l.isHotLead && l.status !== 'Closed Won');
  if (hotLeads.length === 0) return '';
  return `
    <section class="card hot-lead-banner" id="hot-leads-pinned-banner" aria-label="Pinned Hot Leads Alert">
      <div class="card-header" style="margin-bottom:10px;">
        <div class="btn-row" style="gap:8px;">
          <span class="badge badge-red">HOT LEAD ALERT (${hotLeads.length})</span>
          <strong style="color:#FFFFFF;">Positive Reply / Price or Add-On Inquiry — Ready for Instant Close</strong>
        </div>
      </div>
      <div style="display:flex; flex-direction:column; gap:10px;">
        ${hotLeads.slice(0, 4).map((lead) => {
          const plan = findPlanOrFocus(state.plans, lead.planId, lead.currency);
          const addons = Array.isArray(lead.customAddons) ? lead.customAddons : [];
          return `
            <div class="inbox-card" style="border-color:rgba(248,113,113,0.38);">
              <div class="card-header" style="margin-bottom:4px;">
                <div class="btn-row" style="gap:6px;">
                  <strong>${MARKET_FLAGS[lead.market] || '🌍'} ${escapeHtml(lead.name)}</strong>
                  <span class="mono muted">${escapeHtml(lead.handle)}</span>
                  <span class="badge badge-amber">${escapeHtml(lead.hotLeadReason || 'Hot Inquiry')}</span>
                  ${addons.map((a) => `<span class="badge badge-gold">+ ${escapeHtml(a.label)}</span>`).join('')}
                </div>
                <div class="btn-row" style="gap:6px;">
                  <button type="button" class="btn btn-sm btn-gold" data-action="takeover-hot-lead" data-lead-id="${escapeHtml(lead.id)}">Take Over &amp; Copy Link ↗</button>
                  <button type="button" class="btn btn-sm btn-outline" data-action="open-coach" data-lead-id="${escapeHtml(lead.id)}">AI Coach</button>
                  <button type="button" class="btn btn-sm btn-ghost" data-action="toggle-hot-lead" data-lead-id="${escapeHtml(lead.id)}" title="Dismiss hot pin">✓</button>
                </div>
              </div>
              ${lead.lastClientReply ? `<div class="muted">Client said: <em>"${escapeHtml(lead.lastClientReply.slice(0, 140))}"</em> · Target: <strong>${escapeHtml(plan?.name || '')} (${escapeHtml(formatMoney(lead.customUpgradePrice || plan?.price || 999, plan?.currency || lead.currency))})</strong></div>` : ''}
            </div>
          `;
        }).join('')}
      </div>
    </section>
  `;
}

export function renderLivePaymentWarning(state, ui) {
  if (state.settings?.appMode !== 'live') return '';
  const warnIn = ui.paymentWarnings?.inr || '';
  const warnUs = ui.paymentWarnings?.usd || '';
  if (!warnIn && !warnUs) return '';
  return `
    <div class="policy-banner" id="live-payment-warning-banner">
      <div>
        <strong>LIVE Payment Link Check:</strong>
        ${warnIn ? `<span>${escapeHtml(warnIn)}</span>` : ''}
        ${warnIn && warnUs ? ' · ' : ''}
        ${warnUs ? `<span>${escapeHtml(warnUs)}</span>` : ''}
      </div>
      <button type="button" class="btn btn-sm btn-outline" data-action="jump-setup" data-section="setup-apis-card">Configure Links ↗</button>
    </div>
  `;
}

/* ============================================================================
   OVERVIEW-ONLY COMPACT SETUP STRIP (Collapsible, never clutters other tabs)
   ============================================================================ */
export function renderQuickStartBar(state, ui) {
  if (ui.guideHidden) {
    return `
      <div style="display:flex; justify-content:flex-end; margin-bottom:14px;">
        <button type="button" class="btn btn-sm btn-ghost" data-action="toggle-guide">Show 4-Step Setup Guide</button>
      </div>
    `;
  }

  const demoEmails = hasDemoEmails(state);
  const demoData = hasDemoRecords(state);
  const keys = loadLocalApiKeys();
  const hasAnyKey = Boolean(keys.GEMINI_API_KEY || keys.GAS_EMAIL_RELAY_URL || keys.BREVO_API_KEY || keys.RESEND_API_KEY || keys.CASHFREE_APP_ID || ui.serverIntegrations?.gemini?.configured || ui.serverIntegrations?.cashfree?.apiConfigured || ui.serverIntegrations?.emailRelays?.brevoApi || ui.serverIntegrations?.emailRelays?.gasHttpsRelay);
  const customUpi = Boolean(state.settings?.upiId && state.settings.upiId !== 'contentstudio@upi');

  return `
    <section class="quickstart-bar" aria-label="Quick Setup Guide">
      <div class="quickstart-head">
        <div>
          <h2 class="quickstart-title">Quick Launch Checklist — 4 Steps to Full Autopilot</h2>
          <span class="muted">Click any step to jump straight to that exact control.</span>
        </div>
        <button type="button" class="btn btn-sm btn-ghost" data-action="toggle-guide">Hide</button>
      </div>
      <div class="quickstart-steps">
        <button type="button" class="qs-step-btn ${!demoEmails ? 'is-done' : ''}" data-tab="api">
          <span class="qs-step-num">${!demoEmails ? '✓' : '01'}</span>
          <span class="qs-step-text">
            <strong>Sender Emails &amp; Relay</strong>
            <span>${demoEmails ? 'Replace demo emails in API Auto' : 'Real sender emails ready ✓'}</span>
          </span>
        </button>

        <button type="button" class="qs-step-btn ${hasAnyKey ? 'is-done' : ''}" data-action="jump-setup" data-section="setup-apis-card">
          <span class="qs-step-num">${hasAnyKey ? '✓' : '02'}</span>
          <span class="qs-step-text">
            <strong>API Credentials Vault</strong>
            <span>${hasAnyKey ? 'Live keys connected ✓' : 'Gemini · Serper · Cashfree'}</span>
          </span>
        </button>

        <button type="button" class="qs-step-btn ${customUpi ? 'is-done' : ''}" data-action="jump-setup" data-section="setup-agency-card">
          <span class="qs-step-num">${customUpi ? '✓' : '03'}</span>
          <span class="qs-step-text">
            <strong>Agency Name &amp; UPI</strong>
            <span>${escapeHtml(state.settings?.upiId || 'contentstudio@upi')}</span>
          </span>
        </button>

        <button type="button" class="qs-step-btn ${!demoData ? 'is-done' : ''}" data-action="confirm-clear-demo">
          <span class="qs-step-num">${!demoData ? '✓' : '04'}</span>
          <span class="qs-step-text">
            <strong>Genuine-Only Mode</strong>
            <span>${demoData ? 'Clear demo records in 1 click' : '100% genuine workspace ✓'}</span>
          </span>
        </button>
      </div>
    </section>
  `;
}

/* ============================================================================
   TAB 01: OVERVIEW — EXACT "AI API DASHBOARD V2" FROSTED-GLASS LAYOUT
   - Header + compact glass filter pills (Last 14 days, All Channels, Refresh)
   - Row 1: 4 equal translucent KPI cards (Total Revenue, Outreach Sent, Paid Clients, Avg Turnaround / Health)
   - Row 2 (8-col / 4-col): Smooth Spline Revenue & Outreach Area Chart + Channel & Plan Split
   - Row 3: Compact Health Monitors Strip (Email Cap, Cashfree Webhook, 10-Client Sprint, Redis & Backups)
   - Below: Collapsible Quick Launch + Drag-and-Drop Customizable Widgets
   ============================================================================ */
export function renderAnalyticsTab(state, ui) {
  const cur = state.settings.activeCurrency || 'INR';
  const isLive = state.settings.appMode === 'live';
  const kpis = computeCrmKpis(state);
  const counts = countGenuineAndDemo(state);
  const layout = normalizeLayoutConfig(state.layoutConfig);
  const visibleWidgets = layout.widgets.filter((w) => w.visible);
  const inboxes = state.inboxes || [];
  const totalInboxSent = inboxes.reduce((s, ib) => s + safeNumber(ib.sentToday, 0), 0);
  const totalInboxCap = inboxes.reduce((s, ib) => s + safeNumber(ib.dailyCap, 15), 0);
  const avgHealth = inboxes.length > 0
    ? Math.round(inboxes.reduce((s, ib) => s + safeNumber(ib.health, 98), 0) / inboxes.length)
    : 100;
  const leadsSentCount = (state.leads || []).filter((l) => l.status !== 'Pending').length;
  const paidClientsCount = (state.crmClients || []).filter((c) => c.advancePaid || c.finalPaid).length;
  const demoExists = hasDemoRecords(state);
  const rangeDays = safeNumber(ui.overviewRangeDays, 14);
  const channelFilter = ui.overviewChannel || 'ALL';
  const sprintGoal = safeNumber(state.settings?.weeklySprintGoal, 10, { min: 1 });
  const srv = ui.serverIntegrations || {};
  const emailUtilPct = Math.min(100, Math.round(safeDivide(totalInboxSent * 100, Math.max(1, totalInboxCap), 0)));
  const emailStatusLabel = emailUtilPct >= 95 ? 'Warning' : 'Healthy';
  const cfConfigured = Boolean(srv.cashfree?.apiConfigured || srv.cashfree?.webhookConfigured);
  const cfEnv = String(srv.cashfree?.environment || state.settings?.cashfreeEnv || 'SANDBOX').toUpperCase();
  const redisUp = Boolean(ui.healthData?.checks?.redis?.connected || srv.persistence?.upstashRedisConfigured);
  const backupCount = (state.backups || ui.backups || []).length;

  const totalRevFormatted = cur === 'USD'
    ? formatMoney(kpis.usd.booked, 'USD')
    : formatMoney(kpis.inr.booked, 'INR');
  const totalCollectedFormatted = cur === 'USD'
    ? formatMoney(kpis.usd.collected, 'USD')
    : formatMoney(kpis.inr.collected, 'INR');

  const renderWidgetBody = (widgetId) => {
    switch (widgetId) {
      case 'widget-revenue-trend': return renderRevenueTrendChart(state, cur, rangeDays);
      case 'widget-funnel': return renderOutreachFunnelChart(state);
      case 'widget-plan-mix': return renderPlanMixDonutChart(state);
      case 'widget-inbox-health': return renderInboxHealthChart(state);
      case 'widget-velocity-gauge': return renderVelocityGaugeWidget(state);
      default: return '<div class="empty-chart-note">Widget ready.</div>';
    }
  };

  return `
    <div class="tab-stage">
      ${renderHotLeadsBanner(state)}
      ${renderLivePaymentWarning(state, ui)}

      <!-- TOP HEADER + COMPACT GLASS FILTER PILLS -->
      <div class="glass-page-head">
        <div class="studio-head-cluster">
          ${renderStudioEmblem('analytics', 'md')}
          <div>
            <h2 class="glass-page-title">Overview</h2>
            <p class="glass-page-sub">
              ${isLive ? '● Live Production Telemetry' : '○ Try / Demo Sandbox'} · Genuine ${counts.totalGenuine} · Demo ${counts.totalDemo}
              ${ui.marketWindow?.activeMarket ? ` · ${escapeHtml(ui.marketWindow.activeMarket === 'GLOBAL_USD' ? 'Global USD Window' : 'India UPI Window')}` : ''}
            </p>
          </div>
        </div>

        <div class="glass-filter-bar" role="group" aria-label="Overview Filters">
          <button type="button" class="glass-filter-pill ${rangeDays === 7 ? 'is-active' : ''}" data-action="set-overview-range" data-range="7">7d</button>
          <button type="button" class="glass-filter-pill ${rangeDays === 14 ? 'is-active' : ''}" data-action="set-overview-range" data-range="14">Last 14 days</button>
          <button type="button" class="glass-filter-pill ${rangeDays === 30 ? 'is-active' : ''}" data-action="set-overview-range" data-range="30">30d</button>
          <button type="button" class="glass-filter-pill ${channelFilter === 'ALL' ? 'is-active' : ''}" data-action="cycle-overview-channel" id="btn-overview-channel">
            ${channelFilter === 'ALL' ? 'All Channels' : escapeHtml(channelFilter)}
          </button>
          <button type="button" class="glass-filter-pill" data-action="refresh-overview" id="btn-overview-refresh">↻ Refresh</button>
          ${demoExists
            ? '<button type="button" class="glass-filter-pill" data-action="confirm-clear-demo">Clear Demo</button>'
            : '<button type="button" class="glass-filter-pill" data-action="load-demo-data">Load Demo</button>'}
        </div>
      </div>

      <!-- ROW 1: 4 EQUAL TRANSLUCENT KPI CARDS -->
      <section class="grid-4" aria-label="Primary Key Metrics">
        <article class="kpi-tile is-clickable-card" data-detail-type="kpi" data-detail-id="revenue" data-tip-title="Total Revenue (${escapeHtml(cur)})" data-tip-val="Booked ${escapeHtml(totalRevFormatted)} · Collected ${escapeHtml(totalCollectedFormatted)} · Alt Market ${cur === 'USD' ? escapeHtml(formatMoney(kpis.inr.booked, 'INR')) : escapeHtml(formatMoney(kpis.usd.booked, 'USD'))}">
          <div class="kpi-label">Total Revenue (${escapeHtml(cur)})</div>
          <div class="kpi-value">${escapeHtml(totalRevFormatted)}</div>
          <div class="kpi-note">Collected ${escapeHtml(totalCollectedFormatted)} · Alt ${cur === 'USD' ? escapeHtml(formatMoney(kpis.inr.booked, 'INR')) : escapeHtml(formatMoney(kpis.usd.booked, 'USD'))}</div>
        </article>
        <article class="kpi-tile is-clickable-card" data-detail-type="kpi" data-detail-id="outreach" data-tip-title="Multi-Channel Outreach Volume" data-tip-val="Cold Email ${totalInboxSent}/${totalInboxCap} (${emailUtilPct}%) · Manual DM ${leadsSentCount} sent">
          <div class="kpi-label">Outreach Sent</div>
          <div class="kpi-value is-amber">${totalInboxSent + leadsSentCount}</div>
          <div class="kpi-note">Email ${totalInboxSent}/${totalInboxCap} · Manual DM ${leadsSentCount}</div>
        </article>
        <article class="kpi-tile is-clickable-card" data-detail-type="kpi" data-detail-id="paid-clients" data-tip-title="Verified Paid Clients" data-tip-val="${paidClientsCount} paid · ${kpis.totalDeals} CRM deal(s) · Focus Share ${kpis.focusPlanSharePct}%">
          <div class="kpi-label">Paid Clients</div>
          <div class="kpi-value is-green">${paidClientsCount}</div>
          <div class="kpi-note">${kpis.totalDeals} CRM deal(s) · Focus Share ${kpis.focusPlanSharePct}%</div>
        </article>
        <article class="kpi-tile is-clickable-card" data-detail-type="kpi" data-detail-id="health" data-tip-title="Turnaround SLA & Pool Health" data-tip-val="24h Express SLA · ${avgHealth}% avg health across ${inboxes.length} rotating inbox(es)">
          <div class="kpi-label">Avg Turnaround / Health</div>
          <div class="kpi-value">24h · ${avgHealth}%</div>
          <div class="kpi-note">${inboxes.length} rotating inbox(es) · SLA Active</div>
        </article>
      </section>

      <!-- ROW 2: 8-COL / 4-COL SPLIT — SPLINE AREA CHART + CHANNEL & PLAN SPLIT -->
      <section class="glass-split-8-4 mt-md" aria-label="Revenue Trend and Channel Split">
        <article class="card">
          <div class="card-header">
            <div>
              <h3 class="card-title">Daily Revenue &amp; Outreach</h3>
              <span class="muted">Smooth spline trend (${escapeHtml(cur)} · Last ${rangeDays}d) — hover any node for exact breakdown</span>
            </div>
            <button type="button" class="btn btn-sm btn-ghost" data-tab="revenue">Usage Details ↗</button>
          </div>
          ${renderRevenueTrendChart(state, cur, rangeDays)}
        </article>

        <article class="card">
          <div class="card-header">
            <div>
              <h3 class="card-title">Channel &amp; Plan Split</h3>
              <span class="muted">Live share across outreach channels &amp; packs</span>
            </div>
            <span class="badge badge-gold">${escapeHtml(channelFilter)}</span>
          </div>
          ${renderChannelAndPlanSplitWidget(state)}
        </article>
      </section>

      <!-- ROW 3: COMPACT HEALTH MONITORS STRIP -->
      <section class="health-monitors-strip mt-md" aria-label="System Health Monitors">
        <div class="health-monitor-card is-clickable-card" data-detail-type="kpi" data-detail-id="email-cap" data-tip-title="Email Cap Status · ${emailStatusLabel}" data-tip-val="${totalInboxSent} / ${totalInboxCap} emails dispatched today (${emailUtilPct}% safe utilization)">
          <div class="health-monitor-meta">
            <span class="health-monitor-label">Email Cap Status</span>
            <span class="health-monitor-val">${totalInboxSent} / ${totalInboxCap} sent (${emailUtilPct}%)</span>
          </div>
          <span class="badge ${emailUtilPct >= 95 ? 'badge-amber' : 'badge-green'}">${emailStatusLabel}</span>
        </div>

        <div class="health-monitor-card is-clickable-card" data-detail-type="kpi" data-detail-id="cashfree-webhook" data-tip-title="Cashfree Payments Webhook" data-tip-val="Mode: ${escapeHtml(cfEnv)} · HMAC-SHA256 signature & 24h+ idempotency lock active">
          <div class="health-monitor-meta">
            <span class="health-monitor-label">Cashfree Webhook</span>
            <span class="health-monitor-val">${escapeHtml(cfEnv)} · HMAC Verified</span>
          </div>
          <span class="badge ${cfConfigured ? 'badge-green' : 'badge-amber'}">${cfConfigured ? 'Active' : 'Setup'}</span>
        </div>

        <div class="health-monitor-card is-clickable-card" data-detail-type="kpi" data-detail-id="sprint" data-tip-title="Weekly Client Sprint Goal" data-tip-val="${kpis.realClosedCount} genuine deal(s) closed toward ${sprintGoal}-client weekly milestone">
          <div class="health-monitor-meta">
            <span class="health-monitor-label">10-Client Sprint</span>
            <span class="health-monitor-val">${kpis.realClosedCount} / ${sprintGoal} genuine closed</span>
          </div>
          <span class="badge ${kpis.realClosedCount >= sprintGoal ? 'badge-green' : 'badge-gold'}">${kpis.realClosedCount >= sprintGoal ? 'Healthy' : 'Active'}</span>
        </div>

        <div class="health-monitor-card is-clickable-card" data-detail-type="kpi" data-detail-id="redis-backups" data-tip-title="Redis Cache & 7-Day Backups" data-tip-val="${redisUp ? 'Upstash Redis Cloud active' : 'Local TTL cache active'} · ${backupCount} snapshot(s) ready">
          <div class="health-monitor-meta">
            <span class="health-monitor-label">Redis &amp; Backups</span>
            <span class="health-monitor-val">${redisUp ? 'Upstash Redis' : 'Local TTL'} · ${backupCount} snap(s)</span>
          </div>
          <span class="badge badge-green">Healthy</span>
        </div>
      </section>

      <div class="mt-md">${renderQuickStartBar(state, ui)}</div>

      <!-- DRAG-AND-DROP CUSTOMIZABLE ANALYTICS WIDGETS (All existing V2 widgets preserved) -->
      ${visibleWidgets.length === 0 ? `
        <section class="empty-state-box mt-md">
          ${renderStudioEmblem('analytics', 'lg')}
          <h3 class="empty-state-title">All custom widgets are hidden</h3>
          <p class="empty-state-desc">Restore your default Funnel, Plan Mix, Multi-Inbox Health, and Velocity widgets in one click.</p>
          <button type="button" class="btn btn-gold" data-action="layout-reset">Restore Default Widgets</button>
        </section>
      ` : `
        <section class="dashboard-grid mt-md" id="analytics-widget-grid" aria-label="Customizable Analytics Widgets">
          ${visibleWidgets.filter((w) => w.id !== 'widget-revenue-trend').map((w, idx) => `
            <article
              class="card widget-card"
              data-widget-id="${escapeHtml(w.id)}"
              data-dnd-group="analytics"
            >
              <div class="card-header">
                <div style="display:flex; align-items:center; gap:10px; min-width:0;">
                  <span
                    class="drag-handle"
                    draggable="true"
                    data-drag-widget="${escapeHtml(w.id)}"
                    title="Drag to reorder widget"
                    aria-label="Drag ${escapeHtml(w.title)}"
                  >⋮⋮</span>
                  <h3 class="card-title">${escapeHtml(w.title)}</h3>
                </div>
                <div class="btn-row" style="gap:4px;">
                  <button type="button" class="btn btn-sm btn-ghost" style="min-height:30px; padding:0 8px;" data-action="layout-move-widget" data-widget-id="${escapeHtml(w.id)}" data-dir="up" ${idx === 0 ? 'disabled' : ''} title="Move up" aria-label="Move ${escapeHtml(w.title)} up">↑</button>
                  <button type="button" class="btn btn-sm btn-ghost" style="min-height:30px; padding:0 8px;" data-action="layout-move-widget" data-widget-id="${escapeHtml(w.id)}" data-dir="down" title="Move down" aria-label="Move ${escapeHtml(w.title)} down">↓</button>
                  <button type="button" class="btn btn-sm btn-ghost" style="min-height:30px; padding:0 8px;" data-action="layout-toggle-widget" data-widget-id="${escapeHtml(w.id)}" data-visible="false" title="Hide widget" aria-label="Hide ${escapeHtml(w.title)}">✕</button>
                </div>
              </div>
              ${renderWidgetBody(w.id)}
            </article>
          `).join('')}
        </section>
      `}
      <div style="display:none;" aria-hidden="true">${renderEditorialHeroSvg()}</div>
    </div>
  `;
}

/* ============================================================================
   TAB 01B: REVENUE & USAGE (4 MINI-METRICS + MULTI-COLOR STACKED BAR + TABLE)
   ============================================================================ */
export function renderRevenueUsageTab(state, ui) {
  const kpis = computeCrmKpis(state);
  const inboxes = state.inboxes || [];
  const leads = state.leads || [];
  const crm = state.crmClients || [];
  const plans = state.plans || [];
  const rangeDays = safeNumber(ui.overviewRangeDays, 14);
  const totalSent = inboxes.reduce((s, ib) => s + safeNumber(ib.sentToday, 0), 0);
  const totalCap = inboxes.reduce((s, ib) => s + safeNumber(ib.dailyCap, 15), 0);

  const breakdownRows = plans.map((p) => {
    const deals = crm.filter((c) => c.planId === p.id);
    const booked = deals.reduce((sum, c) => sum + safeNumber(c.price, p.price), 0);
    const collected = deals.reduce((sum, c) => sum + calculateClientFinancials(c).collected, 0);
    const due = Math.max(0, booked - collected);
    return {
      id: p.id,
      name: p.name,
      currency: p.currency,
      unitPrice: p.price,
      dealsCount: deals.length,
      booked,
      collected,
      due,
      isFocus: Boolean(p.isFocus)
    };
  });

  return `
    <div class="tab-stage">
      <div class="glass-page-head">
        <div class="studio-head-cluster">
          ${renderStudioEmblem('revenue', 'md')}
          <div>
            <h2 class="glass-page-title">Revenue &amp; Usage</h2>
            <p class="glass-page-sub">Daily multi-channel outreach volume, INR/USD booked ledger, and plan-level unit economics.</p>
          </div>
        </div>
        <div class="glass-filter-bar">
          <button type="button" class="glass-filter-pill ${rangeDays === 7 ? 'is-active' : ''}" data-action="set-overview-range" data-range="7">7d</button>
          <button type="button" class="glass-filter-pill ${rangeDays === 14 ? 'is-active' : ''}" data-action="set-overview-range" data-range="14">14d</button>
          <button type="button" class="glass-filter-pill ${rangeDays === 30 ? 'is-active' : ''}" data-action="set-overview-range" data-range="30">30d</button>
          <button type="button" class="btn btn-sm btn-gold" data-action="export-csv">Export CSV ↓</button>
        </div>
      </div>

      <!-- 4 Summary Mini-Metrics -->
      <section class="grid-4" aria-label="Revenue Summary Metrics">
        <article class="kpi-tile is-clickable-card" data-detail-type="kpi" data-detail-id="india-booked" data-tip-title="India Revenue Ledger (INR)" data-tip-val="Booked ${escapeHtml(formatMoney(kpis.inr.booked, 'INR'))} · Collected ${escapeHtml(formatMoney(kpis.inr.collected, 'INR'))} · Balance Due ${escapeHtml(formatMoney(kpis.inr.pending, 'INR'))}">
          <div class="kpi-label">India Booked (INR)</div>
          <div class="kpi-value">${escapeHtml(formatMoney(kpis.inr.booked, 'INR'))}</div>
          <div class="kpi-note">Collected ${escapeHtml(formatMoney(kpis.inr.collected, 'INR'))} · Due ${escapeHtml(formatMoney(kpis.inr.pending, 'INR'))}</div>
        </article>
        <article class="kpi-tile is-clickable-card" data-detail-type="kpi" data-detail-id="global-booked" data-tip-title="Global Revenue Ledger (USD)" data-tip-val="Booked ${escapeHtml(formatMoney(kpis.usd.booked, 'USD'))} · Collected ${escapeHtml(formatMoney(kpis.usd.collected, 'USD'))} · FX ₹${kpis.fxUsdToInr}">
          <div class="kpi-label">Global Booked (USD)</div>
          <div class="kpi-value">${escapeHtml(formatMoney(kpis.usd.booked, 'USD'))}</div>
          <div class="kpi-note">Collected ${escapeHtml(formatMoney(kpis.usd.collected, 'USD'))} · FX ₹${kpis.fxUsdToInr}</div>
        </article>
        <article class="kpi-tile is-clickable-card" data-detail-type="kpi" data-detail-id="daily-email" data-tip-title="Daily Multi-Inbox Pool" data-tip-val="${totalSent} sent out of ${totalCap} safe daily capacity across ${inboxes.length} inbox(es)">
          <div class="kpi-label">Daily Email Usage</div>
          <div class="kpi-value is-amber">${totalSent} / ${totalCap}</div>
          <div class="kpi-note">${inboxes.length} inbox(es) in failover pool</div>
        </article>
        <article class="kpi-tile is-clickable-card" data-detail-type="kpi" data-detail-id="active-leads" data-tip-title="Active Outreach & Pipeline" data-tip-val="${leads.length} lead(s) · ${crm.length} CRM deal(s) · ${kpis.focusPlanSharePct}% Focus Share">
          <div class="kpi-label">Active Outreach Leads</div>
          <div class="kpi-value is-green">${leads.length}</div>
          <div class="kpi-note">${crm.length} CRM deal(s) · ${kpis.focusPlanSharePct}% focus share</div>
        </article>
      </section>

      <!-- Full-Width Multi-Color Stacked Bar Chart -->
      <section class="card mt-md">
        <div class="card-header">
          <div>
            <h3 class="card-title">Daily Channel &amp; Conversion Volume</h3>
            <span class="muted">Multi-color rounded-top stacked usage across Email, Instagram Cold DM, WhatsApp Replies &amp; Paid Deals</span>
          </div>
          <span class="badge badge-gold">Last ${rangeDays} days</span>
        </div>
        ${renderStackedChannelUsageChart(state, rangeDays)}
      </section>

      <!-- Clean Breakdown Table -->
      <section class="card mt-md">
        <div class="card-header">
          <div>
            <h3 class="card-title">Plan &amp; Market Revenue Breakdown</h3>
            <span class="muted">Strictly separates INR (India UPI / Cashfree) and USD (Global Stripe / Wise)</span>
          </div>
          <button type="button" class="btn btn-sm btn-outline" data-tab="plans">Edit Plans ↗</button>
        </div>

        ${breakdownRows.length === 0 ? `
          <div class="empty-state-box">
            ${renderStudioEmblem('revenue', 'lg')}
            <h4 class="empty-state-title">No pricing plans configured</h4>
            <p class="empty-state-desc">Add your India INR or Global USD plans to track revenue mix cleanly.</p>
            <button type="button" class="btn btn-gold" data-tab="plans">Open Pricing Matrix</button>
          </div>
        ` : `
          <div class="glass-table-wrap">
            <table class="glass-table">
              <thead>
                <tr>
                  <th>Plan Tier</th>
                  <th>Market</th>
                  <th>Unit Price</th>
                  <th>Deals</th>
                  <th>Booked</th>
                  <th>Collected</th>
                  <th>Balance Due</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                ${breakdownRows.map((row) => `
                  <tr class="is-clickable-card" data-detail-type="plan" data-detail-id="${escapeHtml(row.id)}">
                    <td><strong>${escapeHtml(row.name)}</strong> ${row.isFocus ? '<span class="badge badge-gold" style="margin-left:6px;">FOCUS</span>' : ''}</td>
                    <td>${row.currency === 'USD' ? 'Global (USD)' : 'India (INR)'}</td>
                    <td>${escapeHtml(formatMoney(row.unitPrice, row.currency))}</td>
                    <td>${row.dealsCount}</td>
                    <td><strong>${escapeHtml(formatMoney(row.booked, row.currency))}</strong></td>
                    <td style="color:var(--emerald);">${escapeHtml(formatMoney(row.collected, row.currency))}</td>
                    <td style="color:${row.due > 0 ? 'var(--amber)' : 'var(--text-muted)'};">${escapeHtml(formatMoney(row.due, row.currency))}</td>
                    <td><span class="badge ${row.dealsCount > 0 ? 'badge-green' : 'badge-sky'}">${row.dealsCount > 0 ? 'ACTIVE' : 'READY'}</span></td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        `}
      </section>
    </div>
  `;
}

function formatRelativeTime(iso) {
  const ts = new Date(iso || 0).getTime();
  if (!Number.isFinite(ts) || ts <= 0) return '—';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return `${Math.floor(diffSec / 86400)}d ago`;
}

function inspectorStatusBadgeClass(status) {
  switch (String(status || '').toUpperCase()) {
    case 'REPLIED': return 'badge-green';
    case 'SENT': return 'badge-sky';
    case 'FOLLOWUP_SENT': return 'badge-gold';
    case 'BOUNCED':
    case 'FAILED': return 'badge-red';
    default: return 'badge-amber';
  }
}

/* ============================================================================
   TAB 01C: SENT EMAILS & SAMPLES INSPECTOR (SPLIT LIQUID-GLASS READER)
   ============================================================================ */
export function renderOutreachInspectorTab(state, ui) {
  const isLive = state.settings?.appMode === 'live';
  const query = String(ui.inspectorSearch || '').trim();
  const marketFilter = String(ui.inspectorMarket || 'ALL').toUpperCase();
  const statusFilter = String(ui.inspectorStatus || 'ALL').toUpperCase();
  const withSampleOnly = Boolean(ui.inspectorWithSample);
  const pageSize = 20;

  // Prefer live server envelope from GET /api/outreach-inspector; seamlessly fall back to state.outreachLogs
  let items = [];
  let total = 0;
  let currentPage = safeNumber(ui.inspectorPage, 1, { min: 1 });
  let totalPages = 1;
  let summary = { totalSent: 0, withSamples: 0, repliedCount: 0, failedCount: 0 };

  if (ui.inspectorData && Array.isArray(ui.inspectorData.items)) {
    items = ui.inspectorData.items;
    total = safeNumber(ui.inspectorData.total, items.length);
    currentPage = safeNumber(ui.inspectorData.page, 1, { min: 1 });
    totalPages = Math.max(1, safeNumber(ui.inspectorData.totalPages, 1));
    summary = ui.inspectorData.summary || summary;
  } else {
    const raw = (state.outreachLogs || []).filter((r) => !(isLive && isDemoItem(r)));
    summary = {
      totalSent: raw.filter((r) => r.status !== 'FAILED' && r.status !== 'BOUNCED').length,
      withSamples: raw.filter((r) => (r.sampleType && r.sampleType !== 'None') || r.samplePdfUrl || r.sampleContent?.plainText).length,
      repliedCount: raw.filter((r) => r.status === 'REPLIED').length,
      failedCount: raw.filter((r) => r.status === 'FAILED' || r.status === 'BOUNCED').length
    };
    const qLower = query.toLowerCase();
    const filtered = raw.filter((r) => {
      if (qLower && !`${r.brandName || ''} ${r.recipientEmail || ''} ${r.emailSubject || ''} ${r.niche || ''} ${r.sentFromInbox || ''}`.toLowerCase().includes(qLower)) return false;
      if (marketFilter !== 'ALL' && String(r.market || '').toUpperCase() !== marketFilter) return false;
      if (statusFilter !== 'ALL' && String(r.status || '').toUpperCase() !== statusFilter) return false;
      if (withSampleOnly && !((r.sampleType && r.sampleType !== 'None') || r.samplePdfUrl || r.sampleContent?.plainText)) return false;
      return true;
    });
    total = filtered.length;
    totalPages = Math.max(1, Math.ceil(total / pageSize));
    currentPage = Math.min(currentPage, totalPages);
    items = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  }

  const selectedRecord = (ui.inspectorSelectedRecord && items.some((x) => x.id === ui.inspectorSelectedRecord.id))
    ? ui.inspectorSelectedRecord
    : (items.find((x) => x.id === ui.inspectorSelectedId) || items[0] || null);

  const hasFilters = Boolean(query || marketFilter !== 'ALL' || statusFilter !== 'ALL' || withSampleOnly);
  const sampleObj = selectedRecord?.sampleContent || null;
  const briefObj = selectedRecord?.painPointBrief || null;
  const hasPdf = Boolean(selectedRecord && (selectedRecord.samplePdfUrl || selectedRecord.attachedFilename || selectedRecord.sampleType === '2-Page Custom Preview PDF'));
  const pdfBaseUrl = selectedRecord
    ? (selectedRecord.samplePdfUrl || `/api/outreach-inspector/${encodeURIComponent(selectedRecord.id)}/sample.pdf`)
    : '';
  const pdfDownloadUrl = pdfBaseUrl
    ? `${pdfBaseUrl}${pdfBaseUrl.includes('?') ? '&' : '?'}download=1`
    : '';

  return `
    <div class="tab-stage" id="outreach-inspector-page">
      <div class="glass-page-head">
        <div class="studio-head-cluster">
          ${renderStudioEmblem('outreach', 'md')}
          <div>
            <h2 class="glass-page-title">Sent Emails &amp; Samples</h2>
            <p class="glass-page-sub">Inspect every dispatched outreach email, sender inbox, custom brand pain-point brief, sample copy, and attached 2-Page Preview PDF.</p>
          </div>
        </div>
        <div class="btn-row">
          <button type="button" class="btn btn-sm btn-outline" data-action="refresh-outreach-inspector" id="btn-inspector-refresh">↻ Refresh</button>
          <button type="button" class="btn btn-sm btn-gold" data-tab="api">Send Email Batch ↗</button>
        </div>
      </div>

      <!-- 4 Compact Liquid-Glass KPI Counters -->
      <section class="grid-4" aria-label="Outreach Inspector Summary Metrics">
        <article class="kpi-tile is-clickable-card" data-detail-type="kpi" data-detail-id="sent-total" data-tip-title="Total Dispatched Outreach" data-tip-val="${summary.totalSent} delivered email & DM outreach record(s) logged">
          <div class="kpi-label">Total Sent</div>
          <div class="kpi-value">${summary.totalSent}</div>
          <div class="kpi-note">${isLive ? 'Genuine LIVE sends only' : 'Includes sandbox test sends'}</div>
        </article>
        <article class="kpi-tile is-clickable-card" data-detail-type="kpi" data-detail-id="sent-samples" data-tip-title="Custom Samples Delivered" data-tip-val="${summary.withSamples} record(s) include custom PDF preview, brief, or sample copy">
          <div class="kpi-label">Samples Delivered</div>
          <div class="kpi-value is-amber">${summary.withSamples}</div>
          <div class="kpi-note">2-Page Preview PDFs &amp; Hooks</div>
        </article>
        <article class="kpi-tile is-clickable-card" data-detail-type="kpi" data-detail-id="sent-replies" data-tip-title="Prospect Replies Captured" data-tip-val="${summary.repliedCount} outreach thread(s) received a prospect reply">
          <div class="kpi-label">Replies</div>
          <div class="kpi-value is-green">${summary.repliedCount}</div>
          <div class="kpi-note">Auto-synced via reply webhook</div>
        </article>
        <article class="kpi-tile is-clickable-card" data-detail-type="kpi" data-detail-id="sent-failed" data-tip-title="Failed or Bounced Sends" data-tip-val="${summary.failedCount} attempt(s) bounced or hit relay error">
          <div class="kpi-label">Failed</div>
          <div class="kpi-value ${summary.failedCount > 0 ? 'is-red' : ''}">${summary.failedCount}</div>
          <div class="kpi-note">Bounced or relay failure logs</div>
        </article>
      </section>

      <!-- Top Filter Bar (300ms Debounced Search + Market + Status + With Sample Toggle) -->
      <section class="inspector-filter-bar" aria-label="Filter Sent Emails">
        <div class="glass-search-wrap">
          <span class="glass-search-ico" aria-hidden="true">⌕</span>
          <input
            type="search"
            class="glass-search-input"
            id="search-inspector-input"
            data-debounced-search="inspector"
            value="${escapeHtml(query)}"
            placeholder="Search brand, recipient email, subject, niche, or sender inbox…"
            aria-label="Search sent emails and samples"
          />
        </div>

        <select class="inspector-select" id="inspector-market-select" data-action="inspector-market-change" aria-label="Filter by Market">
          <option value="ALL" ${marketFilter === 'ALL' ? 'selected' : ''}>All Markets</option>
          <option value="IN" ${marketFilter === 'IN' ? 'selected' : ''}>🇮🇳 India (IN)</option>
          <option value="US" ${marketFilter === 'US' ? 'selected' : ''}>🇺🇸 USA (US)</option>
          <option value="UK" ${marketFilter === 'UK' ? 'selected' : ''}>🇬🇧 UK (UK)</option>
          <option value="UAE" ${marketFilter === 'UAE' ? 'selected' : ''}>🇦🇪 UAE (UAE)</option>
          <option value="EU" ${marketFilter === 'EU' ? 'selected' : ''}>🇪🇺 Europe (EU)</option>
        </select>

        <select class="inspector-select" id="inspector-status-select" data-action="inspector-status-change" aria-label="Filter by Status">
          <option value="ALL" ${statusFilter === 'ALL' ? 'selected' : ''}>All Statuses</option>
          <option value="SENT" ${statusFilter === 'SENT' ? 'selected' : ''}>SENT</option>
          <option value="REPLIED" ${statusFilter === 'REPLIED' ? 'selected' : ''}>REPLIED</option>
          <option value="FOLLOWUP_SENT" ${statusFilter === 'FOLLOWUP_SENT' ? 'selected' : ''}>FOLLOWUP_SENT</option>
          <option value="FAILED" ${statusFilter === 'FAILED' ? 'selected' : ''}>FAILED</option>
          <option value="BOUNCED" ${statusFilter === 'BOUNCED' ? 'selected' : ''}>BOUNCED</option>
        </select>

        <button
          type="button"
          class="glass-filter-pill ${withSampleOnly ? 'is-active' : ''}"
          id="btn-inspector-sample-only"
          data-action="toggle-inspector-sample-only"
          aria-pressed="${withSampleOnly ? 'true' : 'false'}"
        >
          ${withSampleOnly ? '✓ With Sample Only' : 'With Sample Only'}
        </button>

        ${hasFilters ? '<button type="button" class="btn btn-sm btn-ghost" data-action="clear-inspector-filters">Reset</button>' : ''}
      </section>

      ${items.length === 0 ? `
        <section class="empty-state-box mt-md" id="inspector-empty-state">
          ${renderStudioEmblem('outreach', 'lg')}
          <h3 class="empty-state-title">${hasFilters ? 'No sent outreach matches these filters' : 'No sent emails or samples logged yet'}</h3>
          <p class="empty-state-desc">
            ${hasFilters
              ? 'Try clearing your search, market, or status filter to inspect all recorded emails and custom samples.'
              : 'Send your first cold email batch or 2-Page Preview PDF inside API & Cashfree — every exact subject, email body, pain-point brief, and PDF sample will appear here automatically.'}
          </p>
          <div class="btn-row">
            ${hasFilters ? '<button type="button" class="btn btn-sm btn-outline" data-action="clear-inspector-filters">Clear Filters</button>' : ''}
            <button type="button" class="btn btn-sm btn-gold" data-tab="api">Open API &amp; Cashfree ↗</button>
            <button type="button" class="btn btn-sm btn-outline" data-tab="global">Launch Lead Hunter ↗</button>
          </div>
        </section>
      ` : `
        <!-- SPLIT LIQUID-GLASS INSPECTOR (Left Paginated List + Right Full Email & Sample Reader) -->
        <section class="inspector-split" aria-label="Sent Emails and Samples Split Inspector">
          <!-- LEFT PANE: PAGINATED SENT LIST -->
          <div class="inspector-list-pane" id="inspector-list-pane">
            <div class="inspector-list-stack">
              ${items.map((item) => {
                const isSel = selectedRecord && selectedRecord.id === item.id;
                const itemHasSample = Boolean((item.sampleType && item.sampleType !== 'None') || item.samplePdfUrl || item.attachedFilename || item.sampleContent?.plainText);
                const flag = MARKET_FLAGS[item.market] || '🌍';
                return `
                  <button
                    type="button"
                    class="inspector-row is-clickable-card ${isSel ? 'is-selected' : ''}"
                    data-action="select-outreach-log"
                    data-detail-type="email"
                    data-detail-id="${escapeHtml(item.id)}"
                    data-outreach-id="${escapeHtml(item.id)}"
                    aria-pressed="${isSel ? 'true' : 'false'}"
                  >
                    <div class="inspector-row-top">
                      <span class="inspector-row-brand">${flag} ${escapeHtml(item.brandName || 'Brand Prospect')}</span>
                      <span class="badge ${inspectorStatusBadgeClass(item.status)}">${escapeHtml(item.status || 'SENT')}</span>
                    </div>
                    <div class="inspector-row-email mono">${escapeHtml(item.recipientEmail || item.handle || '—')}</div>
                    <div class="inspector-row-meta">
                      <span class="badge">${escapeHtml(item.market || 'IN')}</span>
                      ${itemHasSample ? '<span class="badge badge-gold">Sample Attached</span>' : ''}
                      <span>${escapeHtml(item.channel || 'Cold Email API')}</span>
                      <span>·</span>
                      <span class="mono">${escapeHtml(formatRelativeTime(item.sentAt))}</span>
                    </div>
                    ${item.sentFromInbox ? `<div class="muted mono" style="font-size:11px;">From: ${escapeHtml(item.sentFromInbox)}</div>` : ''}
                  </button>
                `;
              }).join('')}
            </div>

            ${totalPages > 1 ? `
              <div class="pagination-bar">
                <span class="mono">Page ${currentPage} / ${totalPages} (${total} total)</span>
                <div class="btn-row">
                  <button type="button" class="btn btn-sm btn-ghost" data-action="paginate" data-scope="inspector" data-page="${currentPage - 1}" ${currentPage <= 1 ? 'disabled' : ''}>← Prev</button>
                  <button type="button" class="btn btn-sm btn-ghost" data-action="paginate" data-scope="inspector" data-page="${currentPage + 1}" ${currentPage >= totalPages ? 'disabled' : ''}>Next →</button>
                </div>
              </div>
            ` : ''}
          </div>

          <!-- RIGHT PANE: FULL EMAIL + SAMPLE INSPECTOR (Desktop Split · Mobile Slide-Over Drawer) -->
          <div class="inspector-detail-pane ${ui.inspectorMobileOpen ? 'is-mobile-open' : ''}" id="inspector-detail-pane" aria-label="Selected Email and Sample Detail">
            ${selectedRecord ? `
              <article class="inspector-detail-card">
                <div class="inspector-section-head">
                  <div class="studio-head-cluster is-tight">
                    ${renderStudioEmblem('outreach', 'sm')}
                    <div>
                      <h3 class="card-title" style="margin:0;">${MARKET_FLAGS[selectedRecord.market] || '🌍'} ${escapeHtml(selectedRecord.brandName)}</h3>
                      <span class="muted mono">${escapeHtml(selectedRecord.recipientEmail || selectedRecord.handle || '')}</span>
                    </div>
                  </div>
                  <div class="btn-row">
                    <span class="badge ${inspectorStatusBadgeClass(selectedRecord.status)}">${escapeHtml(selectedRecord.status)}</span>
                    <button type="button" class="btn btn-sm btn-outline" data-action="open-detail-modal" data-detail-type="email" data-detail-id="${escapeHtml(selectedRecord.id)}">🔍 Full Email Pop-Up</button>
                    <button type="button" class="btn btn-sm btn-outline btn-close-inspector-mobile" data-action="close-inspector-mobile">✕ Close</button>
                  </div>
                </div>

                <!-- META HEADER -->
                <div class="inspector-meta-grid">
                  <div class="inspector-meta-item">
                    <span class="inspector-meta-key">From (Sender Inbox)</span>
                    <span class="inspector-meta-val mono">${escapeHtml(selectedRecord.sentFromInbox || 'Configured Relay')}</span>
                  </div>
                  <div class="inspector-meta-item">
                    <span class="inspector-meta-key">Sent Timestamp</span>
                    <span class="inspector-meta-val mono">${escapeHtml(selectedRecord.sentAt ? new Date(selectedRecord.sentAt).toLocaleString() : '—')}</span>
                  </div>
                  <div class="inspector-meta-item">
                    <span class="inspector-meta-key">Market &amp; Niche</span>
                    <span class="inspector-meta-val">${escapeHtml(selectedRecord.market || 'IN')} · ${escapeHtml(selectedRecord.niche || 'D2C Brand')}</span>
                  </div>
                  <div class="inspector-meta-item">
                    <span class="inspector-meta-key">Channel &amp; Transport</span>
                    <span class="inspector-meta-val">${escapeHtml(selectedRecord.channel || 'Cold Email API')}${selectedRecord.transport ? ` (${escapeHtml(selectedRecord.transport)})` : ''}</span>
                  </div>
                </div>

                ${selectedRecord.errorDetail ? `
                  <div class="policy-banner is-error">
                    <div><strong>Delivery Diagnostic:</strong> <code>${escapeHtml(selectedRecord.errorDetail)}</code></div>
                  </div>
                ` : ''}

                <!-- SECTION 1: EXACT EMAIL SENT -->
                <div class="inspector-section">
                  <div class="inspector-section-head">
                    <h4 class="card-title" style="margin:0;">1. Exact Email Sent</h4>
                    <button type="button" class="btn btn-sm btn-outline" data-action="copy-inspector-email" data-outreach-id="${escapeHtml(selectedRecord.id)}">1-Click Copy Email</button>
                  </div>
                  <div class="inspector-subject-line">Subject: ${escapeHtml(selectedRecord.emailSubject || '(No subject recorded)')}</div>
                  <div class="inspector-reader-box" id="inspector-email-body">${escapeHtml(selectedRecord.emailBody || 'Sent before inspector logging enabled — metadata only')}</div>
                </div>

                <!-- SECTION 2: EXACT SAMPLE SENT -->
                <div class="inspector-section">
                  <div class="inspector-section-head">
                    <div class="btn-row" style="gap:8px;">
                      <h4 class="card-title" style="margin:0;">2. Exact Sample Sent</h4>
                      <span class="badge badge-gold">${escapeHtml(selectedRecord.sampleType || 'None')}</span>
                    </div>
                    <div class="btn-row">
                      ${(sampleObj?.plainText || briefObj?.diagnosis) ? `<button type="button" class="btn btn-sm btn-outline" data-action="copy-inspector-sample" data-outreach-id="${escapeHtml(selectedRecord.id)}">1-Click Copy Sample</button>` : ''}
                      ${hasPdf ? `<a class="btn btn-sm btn-gold" href="${escapeHtml(pdfBaseUrl)}" target="_blank" rel="noopener noreferrer" id="btn-inspector-preview-pdf">👁 Preview Attached PDF</a>` : ''}
                      ${hasPdf ? `<a class="btn btn-sm btn-outline" href="${escapeHtml(pdfDownloadUrl)}" download="${escapeHtml(selectedRecord.attachedFilename || 'sample-preview.pdf')}" id="btn-inspector-download-pdf">⬇ Download Sent PDF</a>` : ''}
                    </div>
                  </div>

                  ${briefObj && (briefObj.diagnosis || (briefObj.gaps || []).length > 0) ? `
                    <div class="inspector-sample-block is-full">
                      <span class="inspector-meta-key">Brand Pain-Point Diagnosis</span>
                      <div><strong>${escapeHtml(briefObj.diagnosis || '')}</strong></div>
                      ${(briefObj.gaps || []).length > 0 ? `<ul style="margin:4px 0 0 18px; padding:0;">${briefObj.gaps.map((g) => `<li>${escapeHtml(g)}</li>`).join('')}</ul>` : ''}
                      ${briefObj.quickWin ? `<div class="muted" style="margin-top:4px;"><strong>Quick Win:</strong> ${escapeHtml(briefObj.quickWin)}</div>` : ''}
                    </div>
                  ` : ''}

                  ${sampleObj && ((sampleObj.productDescriptions || []).length > 0 || (sampleObj.captionsAndHooks || []).length > 0 || (sampleObj.paidAds || []).length > 0 || sampleObj.whatsappScript || sampleObj.hashtags) ? `
                    <div class="inspector-sample-grid">
                      ${(sampleObj.productDescriptions || []).length > 0 ? `
                        <div class="inspector-sample-block is-full">
                          <span class="inspector-meta-key">CRO Product Spotlight</span>
                          <div style="white-space:pre-wrap;">${escapeHtml(sampleObj.productDescriptions.join('\n\n'))}</div>
                        </div>
                      ` : ''}
                      ${(sampleObj.captionsAndHooks || []).length > 0 ? `
                        <div class="inspector-sample-block">
                          <span class="inspector-meta-key">Viral Reels Script &amp; 3-Sec Hook</span>
                          <div style="white-space:pre-wrap;">${escapeHtml(sampleObj.captionsAndHooks.join('\n\n'))}</div>
                        </div>
                      ` : ''}
                      ${(sampleObj.paidAds || []).length > 0 ? `
                        <div class="inspector-sample-block">
                          <span class="inspector-meta-key">Direct-Response Paid Ad Copy</span>
                          <div style="white-space:pre-wrap;">${escapeHtml(sampleObj.paidAds.join('\n\n'))}</div>
                        </div>
                      ` : ''}
                      ${sampleObj.whatsappScript ? `
                        <div class="inspector-sample-block ${(sampleObj.paidAds || []).length > 0 ? 'is-full' : ''}">
                          <span class="inspector-meta-key">WhatsApp / DM Sales-Closing Scripts</span>
                          <div style="white-space:pre-wrap;">${escapeHtml(sampleObj.whatsappScript)}</div>
                        </div>
                      ` : ''}
                      ${sampleObj.hashtags ? `
                        <div class="inspector-sample-block is-full">
                          <span class="inspector-meta-key">Bonus Niche Hashtag Cluster</span>
                          <div class="mono" style="font-size:12px;">${escapeHtml(sampleObj.hashtags)}</div>
                        </div>
                      ` : ''}
                    </div>
                  ` : `
                    <div class="inspector-sample-block">
                      <span class="muted">${selectedRecord.legacyMetadataOnly ? 'Sent before inspector logging enabled — metadata only. You can still generate or download the brand preview PDF above if attached.' : 'No separate sample copy attached to this outreach message.'}</span>
                    </div>
                  `}
                </div>
              </article>
            ` : ''}
          </div>
        </section>
      `}
    </div>
  `;
}

/* ============================================================================
   TAB 02: MANUAL OUTREACH WINDOW + PAIN-POINT BRIEF + AI NEGOTIATION COACH
   ============================================================================ */
export function renderManualTab(state, ui) {
  const rawLeads = state.leads || [];
  const marketFilter = ui.workspaceMarket || 'ALL';
  const marketFiltered = marketFilter === 'INR'
    ? rawLeads.filter((l) => (l.currency || (l.market === 'IN' ? 'INR' : 'USD')) === 'INR')
    : marketFilter === 'USD'
      ? rawLeads.filter((l) => (l.currency || (l.market === 'IN' ? 'INR' : 'USD')) === 'USD')
      : rawLeads;

  const leads = [...marketFiltered].sort((a, b) => Number(Boolean(b.isHotLead)) - Number(Boolean(a.isHotLead)));
  const filter = ui.leadFilter || 'All';
  const query = String(ui.searchLeads || '').trim().toLowerCase();
  const statusFiltered = filter === 'All'
    ? leads
    : filter === 'Hot'
      ? leads.filter((l) => l.isHotLead)
      : leads.filter((l) => l.status === filter);
  const filtered = query
    ? statusFiltered.filter((l) =>
        `${l.name || ''} ${l.handle || ''} ${l.niche || ''} ${l.email || ''} ${l.channel || ''}`.toLowerCase().includes(query)
      )
    : statusFiltered;

  const pageSize = safeNumber(ui.leadsLimit, 20, { min: 5, max: 100 });
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(totalPages, safeNumber(ui.leadsPage, 1, { min: 1 }));
  const startIdx = (currentPage - 1) * pageSize;
  const pageItems = filtered.slice(startIdx, startIdx + pageSize);

  const cur = state.settings.activeCurrency || 'INR';
  const focusPlan = findPlanOrFocus(state.plans, null, cur);

  const sentOrBeyond = leads.filter((l) => l.status !== 'Pending').length;
  const closedCount = leads.filter((l) => l.status === 'Closed Won').length;
  const hotCount = leads.filter((l) => l.isHotLead && l.status !== 'Closed Won').length;

  const planOptionsHtml = (selectedId) => (state.plans || [])
    .map((p) => {
      const label = `${p.isFocus ? '★ ' : ''}${p.name} (${formatMoney(p.price, p.currency)})`;
      return `<option value="${escapeHtml(p.id)}" ${p.id === selectedId ? 'selected' : ''}>${escapeHtml(label)}</option>`;
    })
    .join('');

  return `
    <div class="tab-stage">
      ${renderHotLeadsBanner(state)}
      ${renderLivePaymentWarning(state, ui)}

      <div class="glass-page-head">
        <div class="studio-head-cluster">
          ${renderStudioEmblem('outreach', 'md')}
          <div>
            <h2 class="glass-page-title">Manual + AI Reply</h2>
            <p class="glass-page-sub">Policy-safe queue for Instagram, WhatsApp, LinkedIn &amp; Facebook — Pain-Point Briefs, 2-Page Preview PDFs, and Hinglish/English AI Closer.</p>
          </div>
        </div>
        <div class="btn-row">
          <button type="button" class="btn btn-sm btn-outline" data-action="open-fulfillment" data-client-id="">Build V2.2 Sales Pack</button>
          <button type="button" class="btn btn-sm btn-gold" data-action="copy-pricing-menu">Copy ${escapeHtml(cur)} Price Menu</button>
        </div>
      </div>

      <div class="grid-4">
        <div class="kpi-tile is-clickable-card" data-detail-type="kpi" data-detail-id="total-leads" data-tip-title="Policy-Safe DM Queue" data-tip-val="${leads.length} active prospect(s) · ${hotCount} Hot Lead(s) pinned"><div class="kpi-label">Total Leads</div><div class="kpi-value">${leads.length}</div><div class="kpi-note">${hotCount > 0 ? `${hotCount} Hot Lead(s) pinned` : 'Policy-safe DM queue'}</div></div>
        <div class="kpi-tile is-clickable-card" data-detail-type="kpi" data-detail-id="messages-sent" data-tip-title="Outbound Touches Logged" data-tip-val="${sentOrBeyond} of ${leads.length} leads contacted or negotiating"><div class="kpi-label">Messages Sent</div><div class="kpi-value is-amber">${sentOrBeyond}</div><div class="kpi-note">Sent · Talking · Won</div></div>
        <div class="kpi-tile is-clickable-card" data-detail-type="kpi" data-detail-id="closed-won" data-tip-title="Deals Closed Won" data-tip-val="${closedCount} closed toward ${safeNumber(state.settings.dailyClientGoal, 20)}/day target"><div class="kpi-label">Closed Won</div><div class="kpi-value is-green">${closedCount}</div><div class="kpi-note">Daily goal: ${safeNumber(state.settings.dailyClientGoal, 20)}</div></div>
        <div class="kpi-tile is-clickable-card" data-detail-type="kpi" data-detail-id="focus-plan" data-tip-title="Active Focus Offer (${escapeHtml(cur)})" data-tip-val="${escapeHtml(focusPlan?.name || 'Starter')} · ${escapeHtml(formatMoney(focusPlan?.price || 999, cur))}"><div class="kpi-label">Focus (${escapeHtml(cur)})</div><div class="kpi-value">${escapeHtml(formatMoney(focusPlan?.price || 999, cur))}</div><div class="kpi-note">${escapeHtml(focusPlan?.name || 'Starter')}</div></div>
      </div>

      <!-- Collapsible Add Lead Card -->
      <details class="accordion-card mt-md" ${leads.length === 0 || ui.showAddLeadForm ? 'open' : ''}>
        <summary>
          <span>+ Add New Prospect (Instagram · WhatsApp · LinkedIn · Facebook)</span>
          <span class="badge badge-gold">Genuine Lead</span>
        </summary>
        <div class="accordion-body">
          <form id="form-add-lead" class="form-grid form-grid-3" novalidate>
            <div class="field">
              <label for="lead-name">Client / Brand Name *</label>
              <input class="input" id="lead-name" name="name" placeholder="e.g. Nayaara Silk" required maxlength="80" />
            </div>
            <div class="field">
              <label for="lead-handle">Instagram ID / WhatsApp No. / LinkedIn *</label>
              <input class="input" id="lead-handle" name="handle" placeholder="@brandhandle or +91 98..." required maxlength="120" />
            </div>
            <div class="field">
              <label for="lead-niche">Business / Niche</label>
              <input class="input" id="lead-niche" name="niche" placeholder="e.g. Ethnic Wear, Skincare" maxlength="80" />
            </div>
            <div class="field">
              <label for="lead-email">Prospect Email (Optional — Auto Cold Email)</label>
              <input class="input mono" id="lead-email" name="email" type="email" placeholder="founder@brand.com" maxlength="120" />
            </div>
            <div class="field">
              <label for="lead-channel">DM Platform</label>
              <select class="select" id="lead-channel" name="channel">
                <option value="Instagram Cold DM">Instagram Cold DM</option>
                <option value="Non-Opt-In WhatsApp">Non-Opt-In WhatsApp</option>
                <option value="LinkedIn Cold DM">LinkedIn Cold DM</option>
                <option value="Facebook Page DM">Facebook Page DM</option>
              </select>
            </div>
            <div class="field">
              <label for="lead-market">Country &amp; Language</label>
              <select class="select" id="lead-market" name="market">
                <option value="IN" ${cur === 'INR' ? 'selected' : ''}>🇮🇳 India (₹ INR · Hinglish)</option>
                <option value="US" ${cur === 'USD' ? 'selected' : ''}>🇺🇸 USA ($ USD · US English)</option>
                <option value="UK">🇬🇧 UK ($ USD · British English)</option>
                <option value="UAE">🇦🇪 UAE ($ USD · Global English)</option>
              </select>
            </div>
            <div class="field">
              <label for="lead-plan">Target Plan</label>
              <select class="select" id="lead-plan" name="planId">
                ${planOptionsHtml(focusPlan?.id)}
              </select>
            </div>
            <div class="field" style="justify-content:flex-end;">
              <button type="submit" class="btn btn-gold btn-full" id="btn-submit-lead">+ Add Prospect to Queue</button>
            </div>
          </form>
        </div>
      </details>

      <!-- 300ms Debounced Search + Status Filter Chips -->
      <div class="glass-toolbar">
        <div class="glass-search-wrap">
          <span class="glass-search-ico" aria-hidden="true">⌕</span>
          <input
            type="search"
            class="glass-search-input"
            id="search-leads-input"
            data-debounced-search="leads"
            value="${escapeHtml(ui.searchLeads || '')}"
            placeholder="Search leads by brand, @handle, niche, email (300ms debounce)…"
            aria-label="Search leads"
          />
        </div>
        <div class="chip-row" style="margin:0;" role="group" aria-label="Filter leads by status">
          ${['All', 'Hot', 'Pending', 'Sent', 'Negotiating', 'Closed Won'].map((st) => `
            <button type="button" class="chip ${filter === st ? 'is-active' : ''}" data-action="filter-leads" data-filter="${escapeHtml(st)}">
              ${st === 'Closed Won' ? 'PAID' : escapeHtml(st)} (${st === 'All' ? leads.length : st === 'Hot' ? leads.filter((l) => l.isHotLead).length : leads.filter((l) => l.status === st).length})
            </button>
          `).join('')}
        </div>
      </div>

      <!-- Lead Cards (Dark-Glass Log Rows with Colored Status Pills) -->
      <div class="lead-list mt-md">
        ${pageItems.length === 0 ? `
          <div class="empty-state-box">
            ${renderStudioEmblem('outreach', 'lg')}
            <h3 class="empty-state-title">${query ? `No leads match "${escapeHtml(query)}"` : 'Your outreach queue is ready for its next genuine brand'}</h3>
            <p class="empty-state-desc">Run a Live Lead Hunt to discover real D2C brands automatically, or add a prospect manually above.</p>
            <div class="btn-row">
              ${query ? '<button type="button" class="btn btn-sm btn-outline" data-action="clear-search" data-target="leads">Clear Search</button>' : ''}
              <button type="button" class="btn btn-sm btn-gold" data-tab="global">Launch Live Lead Hunter ↗</button>
              ${!hasDemoRecords(state) ? '<button type="button" class="btn btn-sm btn-ghost" data-action="load-demo-data">Load Sample Data</button>' : ''}
            </div>
          </div>
        ` : pageItems.map((lead) => {
          const plan = findPlanOrFocus(state.plans, lead.planId, lead.currency);
          const variantIdx = ui.pitchVariants[lead.id] || 0;
          const pitch = buildOutreachPitch({ lead, plan, variantIndex: variantIdx });
          const flag = MARKET_FLAGS[lead.market] || '🌍';
          const brief = lead.painPointBrief || null;
          const addons = Array.isArray(lead.customAddons) ? lead.customAddons : [];
          const statusPillText = lead.status === 'Closed Won' ? 'PAID' : String(lead.status || 'PENDING').toUpperCase();
          return `
            <article class="lead-card is-clickable-card ${lead.isHotLead ? 'is-hot-lead' : ''}" data-lead-id="${escapeHtml(lead.id)}" data-detail-type="lead" data-detail-id="${escapeHtml(lead.id)}">
              <div class="lead-top">
                <div class="lead-identity">
                  <h3>${flag} ${escapeHtml(lead.name)}</h3>
                  <div class="lead-meta">
                    ${lead.isHotLead ? `<span class="badge badge-red">HOT · ${escapeHtml(lead.hotLeadReason || 'Active')}</span>` : ''}
                    <span class="badge">${escapeHtml(lead.niche)}</span>
                    <span class="badge badge-sky">${escapeHtml(lead.channel)}</span>
                    <span class="badge ${statusBadgeClass(lead.status)}">${escapeHtml(statusPillText)}</span>
                    ${isDemoItem(lead) ? '<span class="badge badge-amber">DEMO</span>' : '<span class="badge badge-green">GENUINE</span>'}
                    ${lead.email ? `<span class="badge badge-gold mono">${escapeHtml(lead.email)}</span>` : ''}
                    ${lead.website ? `<a class="badge badge-sky" href="${escapeHtml(lead.website)}" target="_blank" rel="noopener noreferrer">Website ↗</a>` : ''}
                    ${addons.map((a) => `<span class="badge badge-gold">+ ${escapeHtml(a.label)}</span>`).join('')}
                  </div>
                </div>
                <div class="field" style="min-width: 175px;">
                  <select class="inline-select" aria-label="Target plan for ${escapeHtml(lead.name)}" data-action="change-lead-plan" data-lead-id="${escapeHtml(lead.id)}">
                    ${planOptionsHtml(plan?.id)}
                  </select>
                </div>
              </div>

              ${brief?.brand_observation ? `
                <div class="pain-brief-box">
                  <div><strong>Observation:</strong> ${escapeHtml(brief.brand_observation)}</div>
                  ${Array.isArray(brief.revenue_leaks) && brief.revenue_leaks.length > 0
                    ? `<div class="muted mt-sm"><strong>Revenue Leaks:</strong> ${brief.revenue_leaks.slice(0, 2).map((lk) => escapeHtml(lk)).join(' · ')}</div>`
                    : ''}
                </div>
              ` : ''}

              <div class="handle-bar">
                <span class="handle-code">${escapeHtml(lead.handle)}</span>
                <button type="button" class="btn btn-sm btn-ghost" data-action="copy-text" data-copy="${escapeHtml(lead.handle)}" data-label="Client ID">Copy ID</button>
                <button type="button" class="btn btn-sm btn-gold" data-action="open-coach" data-lead-id="${escapeHtml(lead.id)}">Reply / AI Coach</button>
              </div>

              <div class="pitch-box">${escapeHtml(pitch)}</div>

              <div class="btn-row mt-sm">
                <button type="button" class="btn btn-sm btn-outline" data-action="copy-text" data-copy="${escapeHtml(pitch)}" data-label="DM Pitch Message">Copy DM</button>
                <a class="btn btn-sm btn-outline" href="/api/leads/${escapeHtml(lead.id)}/preview.pdf" target="_blank" rel="noopener noreferrer">2-Page Preview PDF ↗</a>
                <button type="button" class="btn btn-sm btn-ghost" data-action="diagnose-lead" data-lead-id="${escapeHtml(lead.id)}">Diagnose Leaks</button>
                <button type="button" class="btn btn-sm btn-ghost" data-action="rotate-pitch" data-lead-id="${escapeHtml(lead.id)}">Swap Pitch</button>
                ${lead.status === 'Pending' ? `<button type="button" class="btn btn-sm btn-emerald" data-action="mark-sent" data-lead-id="${escapeHtml(lead.id)}">✓ Mark Sent</button>` : ''}
                <button type="button" class="btn btn-sm btn-gold" data-action="takeover-hot-lead" data-lead-id="${escapeHtml(lead.id)}">Copy Pay Link</button>
                ${lead.status !== 'Closed Won' ? `<button type="button" class="btn btn-sm btn-emerald" data-action="deal-won" data-lead-id="${escapeHtml(lead.id)}">Deal Won → CRM</button>` : '<span class="badge badge-green">In CRM ✓</span>'}
                <button type="button" class="btn btn-sm btn-danger" data-action="delete-lead" data-lead-id="${escapeHtml(lead.id)}" title="Delete lead">✕</button>
              </div>
            </article>
          `;
        }).join('')}
      </div>

      ${filtered.length > pageSize ? `
        <div class="pagination-bar" aria-label="Leads pagination">
          <span>Showing <strong class="mono">${startIdx + 1}–${Math.min(startIdx + pageSize, filtered.length)}</strong> of <strong class="mono">${filtered.length}</strong> leads (Page ${currentPage}/${totalPages})</span>
          <div class="btn-row">
            <button type="button" class="btn btn-sm btn-ghost" data-action="paginate" data-scope="leads" data-page="${currentPage - 1}" ${currentPage <= 1 ? 'disabled' : ''}>← Prev</button>
            <button type="button" class="btn btn-sm btn-ghost" data-action="paginate" data-scope="leads" data-page="${currentPage + 1}" ${currentPage >= totalPages ? 'disabled' : ''}>Next →</button>
            <button type="button" class="btn btn-sm btn-outline" data-action="load-more" data-scope="leads">Load +20</button>
          </div>
        </div>
      ` : ''}
    </div>
  `;
}

/* ============================================================================
   MODAL: LIVE REPLY / AI NEGOTIATION COACH
   ============================================================================ */
export function renderCoachModalContent(state, ui) {
  const lead = (state.leads || []).find((l) => l.id === ui.activeCoachLeadId);
  if (!lead) return '<p class="muted">Select a lead to open AI Negotiation Coach.</p>';

  const plan = findPlanOrFocus(state.plans, ui.coachPlanId || lead.planId, lead.currency);
  const starter = findStarterPlan(state.plans, plan.currency);
  const stage = safeNumber(ui.coachResult?.stage || lead.stage, 1, { min: 1, max: 5 });
  const lang = ui.coachLanguage || lead.language || (plan.currency === 'INR' ? 'hinglish' : 'english_us');
  const keys = loadLocalApiKeys();
  const hasGeminiKey = Boolean(keys.GEMINI_API_KEY || ui.serverIntegrations?.gemini?.configured);

  const stages = [
    { n: 1, label: '01 Pitch' },
    { n: 2, label: '02 Sample' },
    { n: 3, label: '03 Value' },
    { n: 4, label: '04 Objection' },
    { n: 5, label: '05 Close' }
  ];

  const chips = [
    { label: 'Price zyada hai', text: 'Price zyada hai, thoda kam karo' },
    { label: 'Sample dikhao', text: 'Pehle sample dikhao, kaam kaisa hoga?' },
    { label: '+20 SKUs & Hindi captions', text: 'Can you also add extra 20 product descriptions + Hindi captions in this pack?' },
    { label: `${formatMoney(starter.price, starter.currency)} wala chahiye`, text: `${formatMoney(starter.price, starter.currency)} ${starter.name} wala chahiye` },
    { label: 'Advance kyun?', text: 'Advance kyun? Delivery ke baad payment nahi ho sakta?' },
    { label: 'Done, UPI bhejo', text: 'Done, UPI bhejo start karte hain' },
    { label: 'Too expensive (EN)', text: 'This feels expensive, can you send a sample first?' },
    { label: 'Not interested', text: 'Not interested right now, abhi nahi chahiye' }
  ];

  const planOptions = (state.plans || [])
    .map((p) => `<option value="${escapeHtml(p.id)}" ${p.id === plan.id ? 'selected' : ''}>${escapeHtml(`${p.isFocus ? '★ ' : ''}${p.name} — ${formatMoney(p.price, p.currency)}`)}</option>`)
    .join('');

  return `
    <div class="helper-hint">Paste the client's message or click a Quick Chip — AI Closer handles objections, never declines valid AI add-ons, quotes upgrades, and auto-saves add-ons to the PDF queue.</div>

    <div class="stage-bar" role="list" aria-label="Negotiation stage">
      ${stages.map((s) => `
        <div class="stage-step ${s.n < stage ? 'is-done' : s.n === stage ? 'is-current' : ''}" role="listitem">${escapeHtml(s.label)}</div>
      `).join('')}
    </div>

    <div class="form-grid">
      <div class="field">
        <label for="coach-plan-select">Target Plan</label>
        <select class="select" id="coach-plan-select" data-action="coach-plan-change">${planOptions}</select>
      </div>
      <div class="field">
        <label for="coach-lang-select">Reply Language</label>
        <select class="select" id="coach-lang-select" data-action="coach-lang-change">
          <option value="hinglish" ${lang === 'hinglish' ? 'selected' : ''}>🇮🇳 Hinglish (India)</option>
          <option value="english_us" ${lang === 'english_us' ? 'selected' : ''}>🇺🇸 English (US / Global)</option>
          <option value="english_uk" ${lang === 'english_uk' ? 'selected' : ''}>🇬🇧 British English (UK)</option>
        </select>
      </div>
    </div>

    <div class="mt-md">
      <label class="muted">Quick Objection &amp; Add-On Chips:</label>
      <div class="chip-row mt-sm">
        ${chips.map((c) => `
          <button type="button" class="chip" data-action="coach-chip" data-chip-text="${escapeHtml(c.text)}">${escapeHtml(c.label)}</button>
        `).join('')}
      </div>
    </div>

    <div class="field">
      <label for="coach-client-reply">Client's Reply</label>
      <textarea class="textarea" id="coach-client-reply" placeholder="Paste the client's reply here...">${escapeHtml(ui.coachClientReply ?? lead.lastClientReply ?? '')}</textarea>
    </div>

    <div class="btn-row mt-sm">
      <button type="button" class="btn btn-gold" id="btn-generate-coach" data-action="generate-coach" ${ui.coachLoading ? 'disabled' : ''}>
        ${ui.coachLoading ? 'Generating Reply…' : 'Generate Best Reply'}
      </button>
      <a class="btn btn-outline" href="/api/leads/${escapeHtml(lead.id)}/preview.pdf" target="_blank" rel="noopener noreferrer">2-Page Preview PDF ↗</a>
      <button type="button" class="btn btn-emerald" id="btn-coach-deal-won" data-action="deal-won" data-lead-id="${escapeHtml(lead.id)}">Deal Won → CRM</button>
    </div>
    <p class="muted mt-sm">${hasGeminiKey ? 'Live Gemini AI connected.' : 'Built-in zero-cost AI engine active (Gemini key optional in Settings).'}</p>

    ${ui.coachResult ? `
      <div class="coach-output-box" id="coach-output-box">
        <div class="card-header" style="margin-bottom:6px;">
          <div class="btn-row">
            <span class="badge badge-gold">${ui.coachResult.source === 'live_gemini' ? 'Live Gemini' : 'Built-In AI'}</span>
            <span class="badge badge-green">${safeNumber(ui.coachResult.wordCount, 0)} words (&lt;90 ✓)</span>
            <span class="badge badge-sky">Intent: ${escapeHtml(ui.coachResult.intent || 'closer')}</span>
            ${ui.coachResult.isHotLead ? '<span class="badge badge-red">PINNED HOT LEAD</span>' : ''}
            ${ui.coachResult.suggestedUpgradePrice ? `<span class="badge badge-gold">Upsell: ${escapeHtml(formatMoney(ui.coachResult.suggestedUpgradePrice, plan.currency))}</span>` : ''}
          </div>
          <button type="button" class="btn btn-sm btn-gold" data-action="copy-text" data-copy="${escapeHtml(ui.coachResult.reply)}" data-label="AI Coach Reply">Copy Reply</button>
        </div>
        ${(ui.coachResult.customAddons || []).length > 0 ? `
          <div class="btn-row" style="margin-bottom:8px;">
            <span class="muted">Saved to PDF Queue:</span>
            ${ui.coachResult.customAddons.map((a) => `<span class="badge badge-gold">+ ${escapeHtml(a.label)}</span>`).join('')}
          </div>
        ` : ''}
        <div class="coach-reply-text" id="coach-reply-text">${escapeHtml(ui.coachResult.reply)}</div>
        <div class="muted"><strong>Next Step:</strong> ${escapeHtml(ui.coachResult.nextAction || '')}</div>
      </div>
    ` : ''}
  `;
}

/* ============================================================================
   MODAL: DEDICATED 07. SERVICE FULFILLMENT AI AGENT
   ============================================================================ */
export function renderFulfillmentModalContent(state, ui) {
  const client = ui.fulfillmentClientId
    ? (state.crmClients || []).find((c) => c.id === ui.fulfillmentClientId)
    : null;

  const clientName = ui.fulfillmentDraft.clientName ?? client?.name ?? '';
  const niche = ui.fulfillmentDraft.niche ?? client?.niche ?? 'D2C Brand';
  const clientBrief = ui.fulfillmentDraft.clientBrief ?? client?.clientBrief ?? '';
  const targetAudience = ui.fulfillmentDraft.targetAudience ?? '';
  const tone = ui.fulfillmentDraft.tone ?? 'Premium & Conversion-Focused';
  const planId = ui.fulfillmentDraft.planId ?? client?.planId ?? findPlanOrFocus(state.plans, null, state.settings.activeCurrency)?.id;
  const language = ui.fulfillmentDraft.language ?? (client?.market === 'UK' ? 'english_uk' : client?.currency === 'USD' ? 'english_us' : 'hinglish');
  const pkg = ui.fulfillmentResult?.package || client?.deliveryPackage || null;
  const v = pkg?.v22 || null;

  const planOptions = (state.plans || [])
    .map((p) => `<option value="${escapeHtml(p.id)}" ${p.id === planId ? 'selected' : ''}>${escapeHtml(`${p.name} (${formatMoney(p.price, p.currency)})`)}</option>`)
    .join('');

  return `
    <div class="helper-hint">100% Autonomous Fulfillment: Paste the client's brief — Agent #7 builds Reels Scripts, Captions, Carousels, Paid Ads, DM Playbook, CRO Descriptions, Flows &amp; Custom Add-Ons into a Luxury Copy-Paste PDF + 1-Click Copy View.</div>

    <form id="form-fulfill-services" class="form-grid mt-md" novalidate>
      <div class="field">
        <label for="fulfill-client-name">Client / Brand Name *</label>
        <input class="input" id="fulfill-client-name" name="clientName" value="${escapeHtml(clientName)}" placeholder="e.g. Zari Craft Studio" required />
      </div>
      <div class="field">
        <label for="fulfill-niche">Business / Niche</label>
        <input class="input" id="fulfill-niche" name="niche" value="${escapeHtml(niche)}" placeholder="e.g. Ethnic Wear, Skincare" />
      </div>
      <div class="field">
        <label for="fulfill-plan">Client Plan</label>
        <select class="select" id="fulfill-plan" name="planId">${planOptions}</select>
      </div>
      <div class="field">
        <label for="fulfill-language">Output Language</label>
        <select class="select" id="fulfill-language" name="language">
          <option value="hinglish" ${language === 'hinglish' ? 'selected' : ''}>🇮🇳 Hinglish (India)</option>
          <option value="english_us" ${language === 'english_us' ? 'selected' : ''}>🇺🇸 US / Global English</option>
          <option value="english_uk" ${language === 'english_uk' ? 'selected' : ''}>🇬🇧 British English (UK)</option>
        </select>
      </div>
      <div class="field">
        <label for="fulfill-audience">Target Customers (Optional)</label>
        <input class="input" id="fulfill-audience" name="targetAudience" value="${escapeHtml(targetAudience)}" placeholder="e.g. Wedding shoppers, working women" />
      </div>
      <div class="field">
        <label for="fulfill-tone">Writing Tone (Optional)</label>
        <input class="input" id="fulfill-tone" name="tone" value="${escapeHtml(tone)}" placeholder="e.g. Friendly Hinglish, Luxury minimal" />
      </div>
      <div class="field" style="grid-column: 1 / -1;">
        <label for="fulfill-brief">Client Description / Brief *</label>
        <textarea class="textarea" id="fulfill-brief" name="clientBrief" rows="4" required placeholder="Products, pricing, USP, offers, and delivery details...">${escapeHtml(clientBrief)}</textarea>
      </div>
      <div class="btn-row" style="grid-column: 1 / -1;">
        <button type="submit" class="btn btn-gold" id="btn-run-fulfillment" ${ui.fulfillmentLoading ? 'disabled' : ''}>
          ${ui.fulfillmentLoading ? 'Generating Full V2.2 Pack…' : 'Generate Full V2.2 Sales Pack'}
        </button>
        ${client && pkg ? `<button type="button" class="btn btn-emerald" data-action="mark-delivered-100" data-client-id="${escapeHtml(client.id)}">✓ Mark 100% Delivered</button>` : ''}
      </div>
    </form>

    ${pkg ? `
      <div class="coach-output-box mt-md" id="fulfillment-output">
        <div class="card-header">
          <div class="btn-row">
            <span class="badge badge-green">V2.2 Sales Pack Ready ✓</span>
            <span class="badge badge-gold">${pkg.counts.reelsScripts || pkg.counts.captionsAndHooks} Reels · ${pkg.counts.paidAds || 0} Ads · ${pkg.counts.dmScripts || pkg.counts.salesScripts} DM Scripts · ${pkg.counts.croDescriptions || pkg.counts.descriptions} CRO${pkg.counts.customAddonsCount ? ` · +${pkg.counts.customAddonsCount} Add-Ons` : ''}</span>
          </div>
          <div class="btn-row">
            ${client ? `<a class="btn btn-sm btn-gold" href="/api/crm/${escapeHtml(client.id)}/pack.pdf" target="_blank" rel="noopener noreferrer">Download Luxury PDF ↗</a>` : ''}
            ${client ? `<a class="btn btn-sm btn-emerald" href="/api/crm/${escapeHtml(client.id)}/copy-view" target="_blank" rel="noopener noreferrer">1-Click Copy View ↗</a>` : ''}
            <button type="button" class="btn btn-sm btn-outline" data-action="copy-fulfillment-pack">Copy Text</button>
            <button type="button" class="btn btn-sm btn-ghost" data-action="download-fulfillment-pack">.md</button>
          </div>
        </div>

        ${v?.reelsScripts?.length ? `
          <details open class="mt-sm">
            <summary style="cursor:pointer; font-weight:600; color:#FFFFFF;">01. Viral Reels / Shorts Sales Scripts (${v.reelsScripts.length})</summary>
            <ol class="mt-sm" style="padding-left:20px; font-size:13px; color:var(--text-secondary);">
              ${v.reelsScripts.slice(0, 6).map((r) => `<li style="margin-bottom:8px;"><strong>${escapeHtml(r.id)} (${escapeHtml(r.angle)}):</strong> Hook: ${escapeHtml(r.hook0to3s)} | CTA: ${escapeHtml(r.cta)}</li>`).join('')}
            </ol>
          </details>
        ` : ''}

        ${v?.paidAds?.length ? `
          <details class="mt-sm">
            <summary style="cursor:pointer; font-weight:600; color:#FFFFFF;">02. Direct-Response Paid Ads Vault (${v.paidAds.length})</summary>
            <ol class="mt-sm" style="padding-left:20px; font-size:13px; color:var(--text-secondary);">
              ${v.paidAds.slice(0, 5).map((ad) => `<li style="margin-bottom:8px;"><strong>${escapeHtml(ad.id)} [${escapeHtml(ad.framework)}]:</strong> ${escapeHtml(ad.headline)} — ${escapeHtml(ad.primaryText)}</li>`).join('')}
            </ol>
          </details>
        ` : ''}

        <details class="mt-sm">
          <summary style="cursor:pointer; font-weight:600; color:#FFFFFF;">03. WhatsApp / DM Sales-Closing Playbook (${pkg.deliverables.salesScripts.length})</summary>
          <ol class="mt-sm" style="padding-left:20px; font-size:13px; color:var(--text-secondary);">
            ${pkg.deliverables.salesScripts.slice(0, 8).map((s) => `<li style="margin-bottom:6px;">${escapeHtml(s)}</li>`).join('')}
          </ol>
        </details>

        <details class="mt-sm">
          <summary style="cursor:pointer; font-weight:600; color:#FFFFFF;">04. CRO Product Descriptions (${pkg.deliverables.descriptions.length}) &amp; Hashtags (${pkg.deliverables.hashtags.length})</summary>
          <ol class="mt-sm" style="padding-left:20px; font-size:13px; color:var(--text-secondary);">
            ${pkg.deliverables.descriptions.slice(0, 6).map((d) => `<li style="margin-bottom:6px;">${escapeHtml(d)}</li>`).join('')}
          </ol>
          <div class="pitch-box mt-sm">${escapeHtml(pkg.deliverables.hashtags.join(' '))}</div>
        </details>

        ${v?.customAddonsSections?.length ? `
          <details open class="mt-sm">
            <summary style="cursor:pointer; font-weight:600; color:var(--emerald);">05. Custom Add-On Deliverables (${pkg.counts.customAddonsCount})</summary>
            ${v.customAddonsSections.map((grp) => `
              <div class="mt-sm">
                <strong>${escapeHtml(grp.label)} (${grp.items.length})</strong>
                <div class="pitch-box mt-sm">${escapeHtml(grp.items[0]?.copy || '')}</div>
              </div>
            `).join('')}
          </details>
        ` : ''}
      </div>
    ` : ''}
  `;
}

/* ============================================================================
   TAB 03: GLOBAL AI, LIVE LEAD HUNTER & 2-LAYER AUTONOMOUS AGENTS
   ============================================================================ */
export function renderGlobalTab(state, ui) {
  const dir = state.strategyDirective || {};
  const inFocus = findPlanOrFocus(state.plans, null, 'INR');
  const glFocus = findPlanOrFocus(state.plans, null, 'USD');
  const kpis = computeCrmKpis(state);

  const calc = calculateScaleMetrics({
    targetClientsPerDay: ui.calcTargetClients ?? state.settings.dailyClientGoal ?? 20,
    conversionRatePct: ui.calcConvPct ?? state.settings.conversionRatePct ?? 2.5,
    dailyCapPerInbox: ui.calcInboxCap ?? 35,
    manualDmTouchesPerDay: ui.calcManualTouches ?? 60,
    focusPlanInrPrice: inFocus?.price || 999,
    focusPlanUsdPrice: glFocus?.price || 99
  });

  const sprintGoal = safeNumber(state.settings.weeklySprintGoal, 10, { min: 1 });
  const sprintPct = Math.min(100, Math.round(safeDivide(kpis.realClosedCount * 100, sprintGoal, 0)));
  const reviews = state.reviews || [];
  const realReviews = reviews.filter((r) => !r.isSample);
  const avgRating = realReviews.length > 0
    ? (realReviews.reduce((s, r) => s + safeNumber(r.rating, 5), 0) / realReviews.length).toFixed(1)
    : null;
  const trustLine = realReviews.length > 0
    ? `Rated ${avgRating}★ across ${realReviews.length} verified client delivery(ies) — 48h turnaround + +10% extra copy.`
    : `48h turnaround + +10% extra copy volume + FREE 1-product sample before you pay.`;

  return `
    <div class="tab-stage">
      <div class="section-head">
        <div class="studio-head-cluster">
          ${renderStudioEmblem('agents', 'md')}
          <div>
            <span class="section-kicker">03 / AUTONOMOUS INTELLIGENCE · DIRECTIVE ${escapeHtml(dir.id || 'DIR-001')}</span>
            <h2 class="section-title">Live Lead Hunter &amp; <span class="obys-italic">7 Agents</span></h2>
            <p class="section-sub">Two-layer collective strategy brain broadcasting live directives to 7 independent execution agents — public business emails route to <strong>04 API Auto</strong> &amp; DM handles route to <strong>02 Outreach</strong>.</p>
          </div>
        </div>
        <div class="btn-row">
          <span class="badge ${ui.serverIntegrations?.leadSearch?.serperConfigured ? 'badge-green' : 'badge-amber'}">
            ${ui.serverIntegrations?.leadSearch?.serperConfigured ? 'Serper Google LIVE ✓' : 'Free OSM/Web Ready'}
          </span>
          <button type="button" class="btn btn-gold obys-magnetic" data-action="launch-hunt" data-hunt-id="ALL">Hunt All Markets ↗</button>
        </div>
      </div>

      <!-- LIVE INTERNET BUSINESS LEAD HUNTER -->
      <section class="card card-gold obys-reveal" id="live-lead-hunter-card">
        <div class="card-header">
          <div>
            <h3 class="card-title">Live Business Lead Hunter</h3>
            <span class="muted">Inspects public business websites via Serper / Tavily / OpenStreetMap — 100% policy-safe, zero fake leads.</span>
          </div>
          <span class="badge badge-gold">Auto-Router Active</span>
        </div>
        <form id="form-live-hunt" class="form-grid form-grid-3 mt-sm" novalidate>
          <div class="field">
            <label for="live-hunt-country">Target Country</label>
            <select class="select" id="live-hunt-country" name="country">
              <option value="IN">🇮🇳 India (₹ INR · Hinglish)</option>
              <option value="US">🇺🇸 USA ($ USD · Shopify/DTC)</option>
              <option value="UK">🇬🇧 UK ($ USD · British English)</option>
              <option value="UAE">🇦🇪 UAE ($ USD · Luxury Dubai)</option>
            </select>
          </div>
          <div class="field">
            <label for="live-hunt-niche">Target Business Niche</label>
            <input class="input" id="live-hunt-niche" name="niche" value="D2C Skincare &amp; Ethnic Boutiques" placeholder="e.g. Skincare, Jewellery, Candles" />
          </div>
          <div class="field">
            <label for="live-hunt-max">Max Businesses (1–15)</label>
            <input class="input" id="live-hunt-max" name="maxLeads" type="number" min="1" max="15" value="6" />
          </div>
          <div class="field" style="grid-column: 1 / -1;">
            <label for="live-hunt-query">Custom Search Query (Optional — leave blank for AI Market Analyst query)</label>
            <input class="input" id="live-hunt-query" name="customQuery" placeholder='e.g. "ayurvedic skincare" India online store "contact"' />
          </div>
          <div class="btn-row" style="grid-column: 1 / -1;">
            <button type="submit" class="btn btn-gold" id="btn-run-live-hunt" ${ui.liveHuntLoading ? 'disabled' : ''}>
              ${ui.liveHuntLoading ? 'Searching Real Businesses Live…' : 'Hunt Real Businesses Live'}
            </button>
            <button type="button" class="btn btn-outline" data-action="open-fulfillment" data-client-id="">Agent #7 Work Builder</button>
          </div>
        </form>
        ${ui.lastLiveHuntResult ? `
          <div class="pitch-box mt-md" id="live-hunt-result-box">
            <strong>${ui.lastLiveHuntResult.totalDiscovered > 0 ? 'REAL LEADS DISCOVERED:' : 'HUNT STATUS:'}</strong>
            ${escapeHtml(ui.lastLiveHuntResult.hint || '')}
            <div class="muted mt-sm">Providers: ${escapeHtml((ui.lastLiveHuntResult.providersTried || []).join(', '))} · Query: <code>${escapeHtml(ui.lastLiveHuntResult.query || '')}</code></div>
            ${(ui.lastLiveHuntResult.discoveredBusinesses || []).length > 0 ? `
              <div class="log-list mt-sm" style="max-height:180px;">
                ${ui.lastLiveHuntResult.discoveredBusinesses.map((b) => `
                  <div class="log-item">
                    <strong>${escapeHtml(b.name)}</strong> (${escapeHtml(b.niche)})
                    ${b.email ? `· <code>${escapeHtml(b.email)}</code>` : ''}
                    ${b.instagram ? `· <code>${escapeHtml(b.instagram)}</code>` : ''}
                    ${b.whatsapp ? `· <code>${escapeHtml(b.whatsapp)}</code>` : ''}
                    · <span class="badge badge-green">${escapeHtml((b.routedTo || []).join(' + '))}</span>
                  </div>
                `).join('')}
              </div>
            ` : ''}
          </div>
        ` : ''}
      </section>

      <!-- V4 LOCKED-TIER ASYNC PACK STUDIO (STARTER $99/₹999 & PRO $199/₹1,499) -->
      ${(() => {
        const ps = ui.packStudio || {};
        const pv = ps.preview || null;
        const job = ps.activeJob || null;
        const bp = pv?.brandProfile || null;
        const recentJobs = Array.isArray(ps.jobs) && ps.jobs.length ? ps.jobs : (state.generationJobs || []).slice(0, 5);
        return `
      <section class="card mt-md" id="v4-pack-studio-card">
        <div class="card-header">
          <div>
            <h3 class="card-title">V4 Locked-Tier Async Pack Studio (STARTER · PRO)</h3>
            <p class="card-subtitle">Zero timeouts · Smart Shopify Scraper + Manual Review Gate · Real Competitor Spy · &le;35% Similarity QA · Luxury PDF &amp; 1-Click Copy Web Portal</p>
          </div>
          <span class="badge badge-gold">Hard Count Lock ON</span>
        </div>

        <form id="form-v4-pack-scrape" class="form-grid" novalidate>
          <div class="field">
            <label for="v4-brand-name">Brand Name (Clean 1–4 words)</label>
            <input class="input" id="v4-brand-name" name="brandName" value="${escapeHtml(bp?.brand_name || ps.draft?.brandName || '')}" placeholder="e.g. Veda Botanics" />
          </div>
          <div class="field">
            <label for="v4-website">Storefront Website URL (Shopify / D2C)</label>
            <input class="input" id="v4-website" name="website" value="${escapeHtml(ps.draft?.website || '')}" placeholder="https://storefront.com" />
          </div>
          <div class="field">
            <label for="v4-tier">Locked Deliverable Tier</label>
            <select class="select" id="v4-tier" name="tier">
              <option value="STARTER" ${(ps.draft?.tier || 'STARTER') === 'STARTER' ? 'selected' : ''}>STARTER ($99 / ₹999) — 15 Reels · 15 Captions · 5 Carousels · 5 Ads · 10 DMs · 5 CRO · 7-Day Flash</option>
              <option value="PRO" ${ps.draft?.tier === 'PRO' ? 'selected' : ''}>PRO ($199 / ₹1,499) — 30 Reels · 30 Captions · 15 Carousels · 20 Ads · 30 CRO · 14 Flows · 25 DMs · 30-Day OS</option>
            </select>
          </div>
          <div class="field">
            <label for="v4-market">Market &amp; Currency</label>
            <select class="select" id="v4-market" name="marketMode">
              <option value="INDIA" ${(ps.draft?.marketMode || 'INDIA') === 'INDIA' ? 'selected' : ''}>India (₹ INR · UPI &amp; COD)</option>
              <option value="GLOBAL" ${ps.draft?.marketMode === 'GLOBAL' ? 'selected' : ''}>Global ($ USD · US / UK / UAE)</option>
            </select>
          </div>
          <div class="field">
            <label for="v4-lang">Copy Language Style</label>
            <select class="select" id="v4-lang" name="languageStyle">
              <option value="hinglish" ${(ps.draft?.languageStyle || 'hinglish') === 'hinglish' ? 'selected' : ''}>Hinglish (India D2C)</option>
              <option value="english_us" ${ps.draft?.languageStyle === 'english_us' ? 'selected' : ''}>English (US / Global)</option>
              <option value="english_uk" ${ps.draft?.languageStyle === 'english_uk' ? 'selected' : ''}>British English (UK)</option>
            </select>
          </div>
          <div class="field">
            <label for="v4-competitors">Competitor URLs (1–2 for PRO Spy Teardown)</label>
            <input class="input" id="v4-competitors" name="competitorUrls" value="${escapeHtml(ps.draft?.competitorUrls || '')}" placeholder="https://comp1.com, https://comp2.com" />
          </div>
          <div class="field" style="grid-column: 1 / -1;">
            <label for="v4-brief">Products / Offer Brief (Optional if Website URL provided)</label>
            <textarea class="textarea" id="v4-brief" name="clientBrief" rows="2" placeholder="Top SKUs, prices, USP, COD/UPI details...">${escapeHtml(ps.draft?.clientBrief || '')}</textarea>
          </div>
          <div class="btn-row" style="grid-column: 1 / -1;">
            <button type="submit" class="btn btn-outline" id="btn-v4-scrape-preview" ${ps.previewLoading ? 'disabled' : ''}>
              ${ps.previewLoading ? 'Scraping Storefront & Competitors…' : '1. Scrape & Review Brand Profile'}
            </button>
            <button type="button" class="btn btn-gold" id="btn-v4-start-job" data-action="v4-launch-pack-job" ${ps.jobLaunching ? 'disabled' : ''}>
              ${ps.jobLaunching ? 'Queueing Async Job…' : '2. Launch Async Generation (202)'}
            </button>
          </div>
        </form>

        ${pv ? `
          <div class="pitch-box mt-md" id="v4-scrape-review-box">
            <div class="card-header" style="margin-bottom:6px;">
              <strong>Scraped Brand Profile Review (${pv.skuCountFound || 0} Real SKUs Found)</strong>
              <span class="badge ${pv.needsManualReview ? 'badge-red' : 'badge-green'}">
                ${pv.needsManualReview ? 'MANUAL REVIEW REQUIRED' : 'CLEAN STOREFRONT ✓'}
              </span>
            </div>
            ${pv.needsManualReview ? `
              <div class="badge badge-red" style="display:block;margin-bottom:8px;white-space:normal;">
                Junk/Directory Filter Alert: ${escapeHtml((pv.reviewReasons || []).join(' | '))} — Edit the clean Brand Name &amp; Niche below before launching!
              </div>
            ` : ''}
            <div class="grid-2">
              <div class="field">
                <label for="v4-review-brand">Verified Clean Brand Name</label>
                <input class="input" id="v4-review-brand" value="${escapeHtml(bp?.brand_name || '')}" />
              </div>
              <div class="field">
                <label for="v4-review-niche">Verified Sub-Niche</label>
                <input class="input" id="v4-review-niche" value="${escapeHtml(bp?.niche || '')}" />
              </div>
            </div>
            <div class="muted mt-sm">
              Products: ${escapeHtml((bp?.products || []).slice(0, 8).map((p) => `${p.name}${p.price ? ` (${p.price})` : ''}`).join(' · '))}
              ${pv.competitorIntelligence ? `<br/>Competitor Mode: <strong>${escapeHtml(pv.competitorIntelligence.mode)}</strong> (${(pv.competitorIntelligence.competitors || []).length} scraped)` : ''}
            </div>
          </div>
        ` : ''}

        ${job ? `
          <div class="pitch-box mt-md" id="v4-active-job-box">
            <div class="card-header" style="margin-bottom:6px;">
              <strong>Active Job: ${escapeHtml(job.brandName || 'Pack')} · ${escapeHtml(job.tier)} (${escapeHtml(job.marketMode)})</strong>
              <span class="badge ${job.status === 'completed' ? 'badge-green' : job.status === 'failed' || job.status === 'needs_manual_review' ? 'badge-red' : 'badge-gold'}">${escapeHtml(String(job.status || '').toUpperCase())} · ${safeNumber(job.progressPercent, 0)}%</span>
            </div>
            <div class="muted">${escapeHtml(job.currentStep || '')}</div>
            <div style="height:8px;background:rgba(255,255,255,0.1);border-radius:999px;overflow:hidden;margin:10px 0;">
              <div style="height:100%;width:${safeNumber(job.progressPercent, 0)}%;background:linear-gradient(90deg,#f3dc8b,#d4af37);transition:width 0.3s ease;"></div>
            </div>
            ${job.errorLog ? `<div class="muted" style="color:#fca5a5;">${escapeHtml(job.errorLog)}</div>` : ''}
            ${job.status === 'completed' ? `
              <div class="muted mt-sm">
                QA Audit: <strong>${job.qaReport?.passed ? 'PASSED ✓' : 'CHECK'}</strong>
                · Max Similarity: <strong>${Math.round((job.qaReport?.maxPairwiseSimilarity || 0) * 100)}%</strong> (&le;35%)
                · Leaks: <strong>${safeNumber(job.qaReport?.leaksRemaining, 0)}</strong>
                · Assets Audited: <strong>${safeNumber(job.qaReport?.totalItemsAudited, 0)}</strong>
              </div>
              <div class="btn-row mt-sm">
                <a class="btn btn-sm btn-gold" href="${escapeHtml(job.portalUrl)}" target="_blank" rel="noopener">Open 1-Click Copy Portal</a>
                <a class="btn btn-sm btn-outline" href="${escapeHtml(job.pdfUrl)}" target="_blank" rel="noopener">Download Luxury PDF</a>
                <a class="btn btn-sm btn-ghost" href="${escapeHtml(job.samplePdfUrl)}" target="_blank" rel="noopener">2-Page Free Sample PDF</a>
              </div>
            ` : ''}
          </div>
        ` : ''}

        ${recentJobs.length > 0 ? `
          <div class="log-list mt-md" style="max-height:175px;">
            ${recentJobs.slice(0, 5).map((j) => {
              const token = j.shareToken || j.share_token;
              const name = j.brandName || j.brand_profile_json?.brand_name || j.raw_brand_name || 'Pack';
              const st = j.status || 'queued';
              const pct = j.progressPercent ?? j.progress_percent ?? 0;
              return `
                <div class="log-item" style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
                  <span><strong>${escapeHtml(name)}</strong> · ${escapeHtml(j.tier || 'STARTER')} · <span class="badge ${st === 'completed' ? 'badge-green' : st === 'failed' ? 'badge-red' : ''}">${escapeHtml(st)} (${pct}%)</span></span>
                  ${st === 'completed' && token ? `
                    <span class="btn-row">
                      <a class="btn btn-sm btn-outline" href="/pack/${escapeHtml(token)}" target="_blank" rel="noopener">Portal</a>
                      <a class="btn btn-sm btn-ghost" href="/pack/${escapeHtml(token)}/pdf" target="_blank" rel="noopener">PDF</a>
                      <a class="btn btn-sm btn-ghost" href="/pack/${escapeHtml(token)}/sample.pdf" target="_blank" rel="noopener">2p Sample</a>
                    </span>
                  ` : ''}
                </div>
              `;
            }).join('')}
          </div>
        ` : ''}
      </section>`;
      })()}

      <!-- PARALLEL COUNTRY HUNTS -->
      <section class="card mt-md">
        <div class="card-header">
          <h3 class="card-title">Parallel Country Hunts (India · USA · UK · UAE)</h3>
          <span class="badge">${(state.parallelHunts || []).length} Configured</span>
        </div>
        <div class="grid-2">
          ${(state.parallelHunts || []).map((h) => {
            const p = findPlanOrFocus(state.plans, h.targetPlanId, h.currency);
            return `
              <div class="inbox-card is-clickable-card" data-detail-type="hunt" data-detail-id="${escapeHtml(h.id)}">
                <div class="card-header" style="margin-bottom:2px;">
                  <strong>${MARKET_FLAGS[h.country] || '🌍'} ${escapeHtml(h.name)}</strong>
                  <span class="badge badge-gold">${escapeHtml(formatMoney(p?.price || 99, p?.currency || h.currency))}</span>
                </div>
                <div class="muted">${escapeHtml(h.niche)}</div>
                <div class="btn-row">
                  <span class="badge">Found: ${safeNumber(h.leadsFound, 0)}</span>
                  ${h.britishEnglish ? '<span class="badge badge-green">UK British EN ✓</span>' : ''}
                  <button type="button" class="btn btn-sm btn-outline" data-action="launch-hunt" data-hunt-id="${escapeHtml(h.id)}">Hunt +1 Lead</button>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      </section>

      <!-- LAYER 1 BRAIN -> LAYER 2 EXECUTION AGENTS -->
      <details class="accordion-card mt-md" open>
        <summary>
          <span>Layer 1 Strategy Brain (${escapeHtml(dir.id || 'DIR-001')}) → 7 Execution Agents</span>
          <span class="badge badge-green">All 7 Synced</span>
        </summary>
        <div class="accordion-body">
          <div class="btn-row" style="justify-content:space-between; margin-bottom:14px;">
            <span class="muted">Broadcast a fresh market &amp; quality directive to every independent agent simultaneously.</span>
            <div class="btn-row">
              <select class="inline-select" id="broadcast-market-select" aria-label="Broadcast focus market">
                <option value="ALL">All Markets</option>
                <option value="IN">India Focus</option>
                <option value="US">USA Focus</option>
                <option value="UK">UK British EN</option>
                <option value="UAE">UAE Luxury</option>
              </select>
              <button type="button" class="btn btn-sm btn-gold" id="btn-broadcast-directive" data-action="broadcast-directive">Broadcast Directive</button>
            </div>
          </div>
          <div class="pitch-box" style="margin-bottom:14px;">
            <strong>Active Strategy (${escapeHtml(dir.id)}):</strong> ${escapeHtml(dir.pricingAnchor)}<br/>
            <span class="muted">Quality Rule: ${escapeHtml(dir.qualitySpec)}</span>
          </div>
          <div class="grid-3">
            ${(state.executionAgents || []).map((a) => `
              <article class="inbox-card is-clickable-card" data-detail-type="agent" data-detail-id="${escapeHtml(a.id)}">
                <div class="card-header" style="margin-bottom:2px;">
                  <strong style="font-size:13.5px;">${escapeHtml(a.name)}</strong>
                  <span class="badge ${statusBadgeClass(a.status)}">${escapeHtml(a.status)}</span>
                </div>
                <div class="muted">${escapeHtml(a.outputSummary)}</div>
                <div class="btn-row">
                  <span class="badge badge-gold">${escapeHtml(a.syncedDirectiveId)}</span>
                  <span class="badge">Runs: ${safeNumber(a.runsToday, 0)}</span>
                  <button type="button" class="btn btn-sm btn-outline" data-action="run-agent" data-agent-id="${escapeHtml(a.id)}">Run</button>
                  <button type="button" class="btn btn-sm btn-ghost" data-action="toggle-agent" data-agent-id="${escapeHtml(a.id)}">${a.status === 'ACTIVE' ? 'Pause' : 'Resume'}</button>
                </div>
              </article>
            `).join('')}
          </div>
        </div>
      </details>

      <!-- 20/DAY SCALE CALCULATOR & EMAIL EXTRACTOR -->
      <details class="accordion-card">
        <summary>
          <span>20 Clients/Day Scale Calculator &amp; Website Email Extractor</span>
          <span class="badge badge-gold">${calc.requiredSafeInboxes} Safe Inboxes</span>
        </summary>
        <div class="accordion-body grid-2">
          <div>
            <h4 class="card-title" style="font-size:14px;">20 Paid Clients / Day Calculator</h4>
            <div class="chip-row mt-sm">
              ${[1, 1.5, 2.5, 4].map((rate) => `
                <button type="button" class="chip ${calc.conversionRatePct === rate ? 'is-active' : ''}" data-action="calc-rate" data-rate="${rate}">${rate}% Conv</button>
              `).join('')}
            </div>
            <div class="form-grid">
              <div class="field">
                <label for="calc-clients-input">Clients / Day Target</label>
                <input class="input" id="calc-clients-input" type="number" min="1" max="200" value="${calc.targetClientsPerDay}" data-action="calc-input" data-field="calcTargetClients" />
              </div>
              <div class="field">
                <label for="calc-cap-input">Emails / Inbox / Day</label>
                <input class="input" id="calc-cap-input" type="number" min="1" max="100" value="${calc.dailyCapPerInbox}" data-action="calc-input" data-field="calcInboxCap" />
              </div>
            </div>
            ${calc.capWarning ? `<p class="badge badge-red mt-sm">${escapeHtml(calc.capWarning)}</p>` : ''}
            <div class="grid-2 mt-sm">
              <div class="kpi-tile"><div class="kpi-label">Daily Touches</div><div class="kpi-value">${calc.requiredDailyTouches}</div></div>
              <div class="kpi-tile"><div class="kpi-label">Safe Inboxes</div><div class="kpi-value is-green">${calc.requiredSafeInboxes}</div></div>
            </div>
          </div>

          <div>
            <h4 class="card-title" style="font-size:14px;">Public Website Contact Email Extractor</h4>
            <p class="muted mt-sm">Paste any public business website URL to inspect and extract its public contact email safely.</p>
            <form id="form-extract-email" class="mt-sm" novalidate>
              <div class="field">
                <label for="extract-url-input">Brand Website URL</label>
                <input class="input" id="extract-url-input" name="url" type="url" placeholder="https://brand-website.com" required />
              </div>
              <button type="submit" class="btn btn-gold mt-sm">Find Contact Email</button>
            </form>
            ${ui.extractEmailResult ? `<div class="pitch-box mt-sm">${escapeHtml(ui.extractEmailResult)}</div>` : ''}
          </div>
        </div>
      </details>

      <!-- SPRINT TRACKER & REVIEWS -->
      <details class="accordion-card">
        <summary>
          <span>Weekly Sprint (${kpis.realClosedCount}/${sprintGoal}) &amp; Verified Social Proof</span>
          <span class="badge ${realReviews.length > 0 ? 'badge-green' : 'badge-amber'}">${realReviews.length > 0 ? `${avgRating}★ Verified` : 'Add Real Reviews'}</span>
        </summary>
        <div class="accordion-body grid-2">
          <div>
            <div class="progress-track"><div class="progress-fill is-green" style="width:${sprintPct}%"></div></div>
            <p class="kpi-note mt-sm">${sprintPct}% complete (${kpis.realClosedCount} genuine closed deals).</p>
            <div class="pitch-box mt-sm">${escapeHtml(trustLine)}</div>
            <button type="button" class="btn btn-gold mt-sm" data-action="copy-text" data-copy="${escapeHtml(trustLine)}" data-label="Trust Proof Line">Copy Proof Line</button>
          </div>
          <div>
            <form id="form-add-review" class="form-grid" novalidate>
              <div class="field"><label for="rev-client">Client Name *</label><input class="input" id="rev-client" name="clientName" placeholder="e.g. Meera Jewels" required /></div>
              <div class="field"><label for="rev-rating">Rating</label><select class="select" id="rev-rating" name="rating"><option value="5">★★★★★ (5)</option><option value="4">★★★★ (4)</option></select></div>
              <div class="field" style="grid-column:1 / -1;"><label for="rev-quote">Real Feedback *</label><input class="input" id="rev-quote" name="quote" placeholder="Verified client testimonial..." required /></div>
              <button type="submit" class="btn btn-outline">+ Save Real Review</button>
            </form>
            <div class="log-list mt-sm">
              ${reviews.map((r) => `
                <div class="log-item">
                  <div class="card-header" style="margin-bottom:2px;">
                    <strong>${escapeHtml(r.clientName)} (${'★'.repeat(safeNumber(r.rating, 5, { min: 1, max: 5 }))})</strong>
                    <div class="btn-row">
                      ${r.isSample ? '<span class="badge badge-amber">[SAMPLE]</span>' : '<span class="badge badge-green">VERIFIED</span>'}
                      <button type="button" class="btn btn-sm btn-danger" style="min-height:28px; padding:0 8px;" data-action="delete-review" data-review-id="${escapeHtml(r.id)}">✕</button>
                    </div>
                  </div>
                  <div>${escapeHtml(r.quote)}</div>
                </div>
              `).join('')}
            </div>
          </div>
        </div>
      </details>
    </div>
  `;
}

/* ============================================================================
   TAB 04: API AUTOMATION — 100% SELF-CONTAINED (ZERO REDIRECTS TO SETTINGS!)
   ============================================================================ */
export function renderApiTab(state, ui) {
  const inboxes = state.inboxes || [];
  const totalCap = inboxes.reduce((s, i) => s + safeNumber(i.dailyCap, 12), 0);
  const totalSent = inboxes.reduce((s, i) => s + safeNumber(i.sentToday, 0), 0);
  const demoEmailsActive = hasDemoEmails(state);
  const isLive = state.settings?.appMode === 'live';
  const outbox = state.emailOutboxQueue || [];
  const pendingOutbox = outbox.filter((r) => r.status === 'Pending');
  const sentOutbox = outbox.filter((r) => r.status === 'Sent');
  const pendingLeadEmails = (state.leads || []).filter((l) => l.status === 'Pending' && !isDemoItem(l) && l.email && l.email.includes('@')).length;
  const totalReadyToEmail = pendingOutbox.length + pendingLeadEmails;
  const ap = state.autoPilot || { enabled: false, intervalMinutes: 15, batchSizePerRun: 3, totalAutoSent: 0, lastRunSummary: '' };
  const origin = getAppOrigin();
  const keys = loadLocalApiKeys();
  const srv = ui.serverIntegrations || {};
  const hasSrvEmail = Boolean(srv.emailRelays?.gasHttpsRelay || srv.emailRelays?.brevoApi || srv.emailRelays?.resendApi || srv.emailRelays?.smtpFallback);

  const inboxErrors = inboxes.filter((ib) => ib.lastError);
  const outboxErrors = outbox.filter((o) => o.lastError);
  const latestRelayErr = inboxErrors[0]?.lastError || outboxErrors[0]?.lastError || (ap.lastRunSummary && /401|403|error|fail/i.test(ap.lastRunSummary) ? ap.lastRunSummary : '');
  const currentEmailsText = inboxes.map((ib) => ib.email).join('\n');
  const gasSnippet = buildAppsScriptSnippet(origin);

  return `
    <div class="tab-stage">
      <div class="section-head">
        <div class="studio-head-cluster">
          ${renderStudioEmblem('cashfree', 'md')}
          <div>
            <span class="section-kicker">04 / API &amp; EMAIL AUTOMATION</span>
            <h2 class="section-title">Cold Email Engine &amp; <span class="obys-italic">24/7 Autopilot</span></h2>
            <p class="section-sub">Everything for email automation stays right inside this page — Relay Setup, 1-Click Test Email, Prospect Queue, Auto-Pilot, Multi-Inbox Failover &amp; Webhooks.</p>
          </div>
        </div>
        <div class="btn-row">
          <button type="button" class="btn btn-sm ${isLive ? 'btn-emerald' : 'btn-gold'}" data-action="toggle-app-mode">
            ${isLive ? '● LIVE MODE ON' : 'Switch to ● LIVE Mode'}
          </button>
          <button type="button" class="btn btn-sm btn-outline" data-action="copy-gas-code">Copy Exact Code.gs</button>
        </div>
      </div>

      <!-- Mode & Relay Live Banner -->
      <div class="policy-banner ${isLive ? 'is-unlocked' : ''}">
        <div>
          ${isLive
            ? `<strong>● LIVE MODE ACTIVE:</strong> ${totalReadyToEmail} real prospect email(s) ready · Auto-Pilot: <strong>${ap.enabled ? 'RUNNING ●' : 'PAUSED'}</strong>${ui.marketWindow?.windowLabel ? ` · ${escapeHtml(ui.marketWindow.windowLabel)}` : ''}.`
            : '<strong>○ DRY / TRY MODE:</strong> Batches run safely in local simulation — zero real outbound emails are sent until you switch to LIVE.'}
        </div>
        <div class="btn-row">
          <span class="badge ${srv.emailRelays?.gasHttpsRelay ? 'badge-green' : 'badge-amber'}">GAS Relay: ${srv.emailRelays?.gasHttpsRelay ? 'Armed' : 'Not Set'}</span>
          <span class="badge ${srv.emailRelays?.brevoApi ? 'badge-green' : 'badge-amber'}">Brevo: ${srv.emailRelays?.brevoApi ? 'Key Set' : 'Optional'}</span>
          <span class="badge ${srv.emailRelays?.resendApi ? 'badge-green' : 'badge-amber'}">Resend: ${srv.emailRelays?.resendApi ? 'Key Set' : 'Optional'}</span>
        </div>
      </div>

      ${latestRelayErr ? `
        <div class="policy-banner is-error" id="relay-diagnostic-banner">
          <div>
            <strong>Relay Diagnostic Alert:</strong> <code>${escapeHtml(latestRelayErr)}</code>
            <div class="muted mt-sm">If GAS Relay returns <strong>401</strong>, make sure <strong>Line 1</strong> (<code>var RELAY_SECRET</code>) in Google Apps Script matches your Render <code>GAS_EMAIL_RELAY_SECRET</code>, then click <em>Deploy → Manage deployments → Edit → New version → Deploy</em>.</div>
          </div>
          <button type="button" class="btn btn-sm btn-gold" data-action="auto-heal-email">Auto-Heal Inboxes</button>
        </div>
      ` : ''}

      <!-- STEP 01: INLINE EMAIL RELAY & APPS SCRIPT QUICK-CONNECT (NO JUMPING TO SETTINGS!) -->
      <details class="accordion-card" id="api-inline-relay-drawer" ${latestRelayErr || !hasSrvEmail ? 'open' : ''}>
        <summary>
          <span>01 / Connect or Fix Email Relay Right Here (Gmail Apps Script · Resend · Brevo)</span>
          <span class="badge ${hasSrvEmail && !latestRelayErr ? 'badge-green' : 'badge-gold'}">${hasSrvEmail && !latestRelayErr ? 'Connected ✓' : 'Quick Setup'}</span>
        </summary>
        <div class="accordion-body grid-2">
          <form id="form-api-email-quick" class="inbox-card" novalidate>
            <strong style="color:#FFFFFF;">Live Relay Credentials (Saves &amp; Auto-Heals Immediately)</strong>
            <div class="field">
              <label for="quick-gas-url">GAS_EMAIL_RELAY_URL (Google Apps Script Web App)</label>
              <input class="input mono" id="quick-gas-url" name="GAS_EMAIL_RELAY_URL" type="url" value="${escapeHtml(keys.GAS_EMAIL_RELAY_URL || '')}" placeholder="https://script.google.com/macros/s/.../exec" />
            </div>
            <div class="field">
              <label for="quick-gas-secret">GAS_EMAIL_RELAY_SECRET (Server-Only · Matches Line 1 RELAY_SECRET)</label>
              <input class="input mono" id="quick-gas-secret" name="GAS_EMAIL_RELAY_SECRET" type="password" value="" placeholder="${srv.emailRelays?.gasHttpsRelay ? 'Set on server ✓ (leave blank to keep)' : 'Matches Line 1 of Code.gs'}" autocomplete="new-password" />
            </div>
            <div class="form-grid">
              <div class="field">
                <label for="quick-resend">RESEND_API_KEY (Server-Only · 100/day Free)</label>
                <input class="input mono" id="quick-resend" name="RESEND_API_KEY" type="password" value="" placeholder="${srv.emailRelays?.resendApi ? 'Set on server ✓ (leave blank to keep)' : 're_...'}" autocomplete="new-password" />
              </div>
              <div class="field">
                <label for="quick-brevo">BREVO_API_KEY (Server-Only · 300/day Free)</label>
                <input class="input mono" id="quick-brevo" name="BREVO_API_KEY" type="password" value="" placeholder="${srv.emailRelays?.brevoApi ? 'Set on server ✓ (leave blank to keep)' : 'xkeysib-...'}" autocomplete="new-password" />
              </div>
            </div>
            <div class="btn-row">
              <button type="submit" class="btn btn-sm btn-gold">Save &amp; Auto-Heal Relay</button>
              <button type="button" class="btn btn-sm btn-ghost" data-action="copy-render-env">Copy Env for Render</button>
            </div>
          </form>

          <div class="inbox-card">
            <div class="card-header" style="margin-bottom:4px;">
              <strong>Free Gmail Apps Script (<code>Code.gs</code>)</strong>
              <button type="button" class="btn btn-sm btn-outline" data-action="copy-gas-code">Copy Exact Code.gs</button>
            </div>
            <div class="muted">Put your Render <code>GAS_EMAIL_RELAY_SECRET</code> on <strong>Line 1 (<code>RELAY_SECRET</code>)</strong> — NOT Line 3! Then <em>Deploy → Manage deployments → Edit → Version: New version → Deploy</em>.</div>
            <pre class="code-snippet" style="max-height:175px; margin:0;">${escapeHtml(gasSnippet)}</pre>
          </div>
        </div>
      </details>

      <!-- STEP 02 & 03: TEST EMAIL + 24/7 AUTONOMOUS AUTO-PILOT -->
      <section class="grid-2 mt-md" id="live-email-control-center">
        <!-- 1-Click Real Test Email -->
        <article class="card card-gold">
          <div class="card-header">
            <h3 class="card-title">02 / Send 1 Real Test Email</h3>
            <span class="badge badge-gold">Instant Relay Check</span>
          </div>
          <p class="muted">Send 1 live diagnostic email to yourself to confirm Gmail Apps Script / Resend / Brevo delivers cleanly.</p>
          <form id="form-send-test-email" class="form-grid mt-sm" novalidate>
            <div class="field">
              <label for="test-to-email">Receive Test Email On *</label>
              <input class="input mono" id="test-to-email" name="toEmail" type="email" placeholder="yourpersonal@gmail.com" required />
            </div>
            <div class="field">
              <label for="test-from-inbox">Send From Inbox</label>
              <select class="select" id="test-from-inbox" name="inboxId">
                ${inboxes.map((ib) => `<option value="${escapeHtml(ib.id)}">${escapeHtml(`${ib.label} — ${ib.email}`)}</option>`).join('')}
              </select>
            </div>
            <div class="field" style="grid-column: 1 / -1;">
              <button type="submit" class="btn btn-gold btn-full" id="btn-send-test-email" ${ui.testEmailLoading ? 'disabled' : ''}>
                ${ui.testEmailLoading ? 'Sending Real Test Email…' : 'Send 1 Real Test Email Now'}
              </button>
            </div>
          </form>
          ${ui.lastTestEmailResult ? `
            <div class="pitch-box mt-sm" style="border-color:${ui.lastTestEmailResult.ok ? 'var(--emerald)' : 'var(--crimson)'};">
              <strong>${ui.lastTestEmailResult.ok ? 'LIVE DELIVERED ✓' : 'RELAY ERROR:'}</strong> ${escapeHtml(ui.lastTestEmailResult.message)}
            </div>
          ` : ''}
        </article>

        <!-- 24/7 Autonomous Auto-Pilot -->
        <article class="card">
          <div class="card-header">
            <h3 class="card-title">03 / 24/7 Autonomous Auto-Pilot</h3>
            <span class="badge ${ap.enabled && isLive ? 'badge-green' : 'badge-amber'}" id="autopilot-status-badge">
              ${ap.enabled && isLive ? '● RUNNING' : ap.enabled ? 'ARMED (DRY)' : 'PAUSED'}
            </span>
          </div>
          <p class="muted">${escapeHtml(ap.lastRunSummary || 'Automatically hunts real businesses, attaches 2-Page Preview PDFs, sends cold emails with failover, and runs +6h/+18h/+30h value-add follow-ups.')}</p>
          <form id="form-autopilot-config" class="form-grid form-grid-3 mt-sm" novalidate>
            <div class="field">
              <label for="ap-enabled">Auto-Pilot</label>
              <select class="select" id="ap-enabled" name="enabled">
                <option value="true" ${ap.enabled ? 'selected' : ''}>ON (24/7)</option>
                <option value="false" ${!ap.enabled ? 'selected' : ''}>Paused</option>
              </select>
            </div>
            <div class="field">
              <label for="ap-batch">Emails / Run</label>
              <input class="input" id="ap-batch" name="batchSizePerRun" type="number" min="1" max="15" value="${safeNumber(ap.batchSizePerRun, 3)}" />
            </div>
            <div class="field">
              <label for="ap-interval">Interval (Min)</label>
              <input class="input" id="ap-interval" name="intervalMinutes" type="number" min="5" max="180" value="${safeNumber(ap.intervalMinutes, 15)}" />
            </div>
            <div class="field">
              <label for="ap-autohunt">Auto-Hunt</label>
              <select class="select" id="ap-autohunt" name="autoHuntEnabled">
                <option value="true" ${ap.autoHuntEnabled !== false ? 'selected' : ''}>ON</option>
                <option value="false" ${ap.autoHuntEnabled === false ? 'selected' : ''}>OFF</option>
              </select>
            </div>
            <div class="field">
              <label for="ap-followup">Follow-Ups</label>
              <select class="select" id="ap-followup" name="autoFollowUpEnabled">
                <option value="true" ${ap.autoFollowUpEnabled !== false ? 'selected' : ''}>ON</option>
                <option value="false" ${ap.autoFollowUpEnabled === false ? 'selected' : ''}>OFF</option>
              </select>
            </div>
            <div class="field">
              <label for="ap-autoreply">AI Auto-Reply</label>
              <select class="select" id="ap-autoreply" name="autoReplyEnabled">
                <option value="true" ${ap.autoReplyEnabled !== false ? 'selected' : ''}>ON</option>
                <option value="false" ${ap.autoReplyEnabled === false ? 'selected' : ''}>Draft</option>
              </select>
            </div>
            <div class="btn-row" style="grid-column:1 / -1;">
              <button type="submit" class="btn btn-sm btn-gold">Save Auto-Pilot</button>
              <button type="button" class="btn btn-sm btn-emerald" id="btn-run-autopilot-now" data-action="run-autopilot-now">▶ Run Full Cycle</button>
              <button type="button" class="btn btn-sm btn-outline" data-action="run-followups-now">Send Due Follow-Ups</button>
              <span class="badge">Hunted ${safeNumber(ap.totalAutoHunted, 0)} · Sent ${safeNumber(ap.totalAutoSent, 0)} · FU ${safeNumber(ap.totalFollowUpsSent, 0)}</span>
            </div>
          </form>
          <div class="helper-hint mt-sm">
            <strong>Keep-Alive Cron URL (cron-job.org every 10–15 min):</strong>
            <div class="btn-row mt-sm">
              <code class="mono" style="font-size:11.5px; word-break:break-all;">${escapeHtml(origin)}/api/cron/tick</code>
              <button type="button" class="btn btn-sm btn-outline" data-action="copy-text" data-copy="${escapeHtml(origin)}/api/cron/tick" data-label="Cron URL">Copy Cron</button>
              <button type="button" class="btn btn-sm btn-ghost" data-action="copy-text" data-copy="${escapeHtml(origin)}/webhook/email-reply" data-label="Reply Webhook URL">Copy Reply Hook</button>
            </div>
          </div>
        </article>
      </section>

      <!-- REAL PROSPECT EMAIL QUEUE (WITH 300ms DEBOUNCED SEARCH & PAGINATION) -->
      ${(() => {
        const outboxQuery = String(ui.searchOutbox || '').trim().toLowerCase();
        const filteredOutbox = outboxQuery
          ? outbox.filter((r) => `${r.name || ''} ${r.email || ''} ${r.niche || ''} ${r.status || ''}`.toLowerCase().includes(outboxQuery))
          : outbox;
        const obSize = safeNumber(ui.outboxLimit, 20, { min: 5, max: 100 });
        const obPages = Math.max(1, Math.ceil(filteredOutbox.length / obSize));
        const obPage = Math.min(obPages, safeNumber(ui.outboxPage, 1, { min: 1 }));
        const obStart = (obPage - 1) * obSize;
        const obItems = filteredOutbox.slice(obStart, obStart + obSize);
        return `
      <section class="card mt-md" id="live-recipient-queue-card">
        <div class="card-header">
          <div class="studio-head-cluster is-tight">
            ${renderStudioEmblem('outreach', 'sm')}
            <div>
              <h3 class="card-title">Real Prospect Email Queue (Pending: ${pendingOutbox.length} · Sent: ${sentOutbox.length}${pendingLeadEmails > 0 ? ` · +${pendingLeadEmails} Leads` : ''})</h3>
              <span class="muted">LIVE MODE dispatches strictly to queued real business contacts — never fake demo emails.</span>
            </div>
          </div>
          <div class="btn-row">
            ${sentOutbox.length > 0 ? '<button type="button" class="btn btn-sm btn-ghost" data-action="clear-sent-recipients">Clear Sent</button>' : ''}
          </div>
        </div>

        <div class="grid-2">
          <form id="form-add-recipients" class="inbox-card" novalidate>
            <strong>Paste Real Prospect Emails (1 per line)</strong>
            <div class="field">
              <label for="recipients-textarea">Format: <code>email@brand.com</code> or <code>Brand Name, email@brand.com, Skincare, IN</code></label>
              <textarea class="textarea mono" id="recipients-textarea" name="emailsText" rows="4" placeholder="Aarav Silk, hello@aaravsilk.in, Ethnic Wear, IN&#10;founder@shopifybrand.com"></textarea>
            </div>
            <div class="form-grid">
              <div class="field"><label for="rec-niche">Default Niche</label><input class="input" id="rec-niche" name="niche" value="D2C Brand" /></div>
              <div class="field">
                <label for="rec-market">Default Market</label>
                <select class="select" id="rec-market" name="market">
                  <option value="IN">🇮🇳 India (INR)</option>
                  <option value="US">🇺🇸 USA (USD)</option>
                  <option value="UK">🇬🇧 UK (British EN)</option>
                  <option value="UAE">🇦🇪 UAE (Luxury)</option>
                </select>
              </div>
            </div>
            <button type="submit" class="btn btn-gold btn-full" id="btn-queue-recipients">+ Queue Real Prospect Emails</button>
          </form>

          <div class="inbox-card">
            <div class="card-header" style="margin-bottom:6px;">
              <strong>Queued Prospects (${filteredOutbox.length})</strong>
              <input type="search" class="glass-search-input" style="max-width:200px; min-height:32px; padding:0 10px;" data-debounced-search="outbox" value="${escapeHtml(ui.searchOutbox || '')}" placeholder="Filter outbox…" aria-label="Search outbox queue" />
            </div>
            <div class="log-list" style="max-height:240px;">
              ${obItems.length === 0 ? `
                <div class="empty-state-box" style="padding:18px;">
                  ${renderStudioEmblem('outreach', 'sm')}
                  <div class="muted">${outboxQuery ? `No queued contacts match "${escapeHtml(outboxQuery)}".` : 'No prospect emails queued yet. Paste real emails on the left or run a Live Hunt.'}</div>
                  ${outboxQuery ? '<button type="button" class="btn btn-sm btn-ghost" data-action="clear-search" data-target="outbox">Clear Search</button>' : '<button type="button" class="btn btn-sm btn-outline" data-tab="global">Open Lead Hunter ↗</button>'}
                </div>
              ` : obItems.map((r) => `
                <div class="log-item is-clickable-card" data-detail-type="email" data-detail-id="${escapeHtml(r.outreachLogId || r.id)}" style="display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:6px;">
                  <div style="min-width:0; flex:1;">
                    <strong>${escapeHtml(r.name)}</strong> <span class="mono">${escapeHtml(r.email)}</span>
                    <div class="muted">${escapeHtml(r.niche)} · ${escapeHtml(r.market)}${r.sentFrom ? ` · From ${escapeHtml(r.sentFrom)} (${escapeHtml(r.transport)})` : ''}${r.lastError ? ` · ⚠ ${escapeHtml(r.lastError)}` : ''}</div>
                  </div>
                  <div style="display:flex; align-items:center; gap:6px;">
                    <span class="badge ${r.status === 'Sent' ? 'badge-green' : 'badge-amber'}">${escapeHtml(r.status)}</span>
                    <button type="button" class="btn btn-sm btn-danger" style="min-height:28px; padding:0 8px;" data-action="delete-recipient" data-recipient-id="${escapeHtml(r.id)}">✕</button>
                  </div>
                </div>
              `).join('')}
            </div>
            ${filteredOutbox.length > obSize ? `
              <div class="pagination-bar" style="margin-top:8px; padding:6px 10px;">
                <span class="mono">${obStart + 1}–${Math.min(obStart + obSize, filteredOutbox.length)} / ${filteredOutbox.length}</span>
                <div class="btn-row">
                  <button type="button" class="btn btn-sm btn-ghost" data-action="paginate" data-scope="outbox" data-page="${obPage - 1}" ${obPage <= 1 ? 'disabled' : ''}>←</button>
                  <button type="button" class="btn btn-sm btn-ghost" data-action="paginate" data-scope="outbox" data-page="${obPage + 1}" ${obPage >= obPages ? 'disabled' : ''}>→</button>
                </div>
              </div>
            ` : ''}
          </div>
        </div>
      </section>`;
      })()}

      <!-- MULTI-INBOX ROTATION POOL + INLINE BULK REPLACE -->
      <section class="card mt-md">
        <div class="card-header">
          <div>
            <h3 class="card-title">04 / Sending Inboxes (${inboxes.length}) · Daily Pool: ${totalSent} / ${totalCap}</h3>
            <span class="muted">Edit any sender email &amp; safe cap right here — auto-failover rotates immediately on cap hit.</span>
          </div>
          <div class="btn-row">
            <select class="inline-select" id="batch-size-select" data-action="set-batch-size" aria-label="Email batch size">
              ${[1, 3, 6, 10, 15, 25].map((n) => `<option value="${n}" ${safeNumber(ui.emailBatchSize, 6) === n ? 'selected' : ''}>${isLive ? 'Live Batch' : 'Sandbox Batch'}: ${n}</option>`).join('')}
            </select>
            <button type="button" class="btn btn-sm btn-emerald" id="btn-fire-batch" data-action="fire-email-batch" data-batch-size="${safeNumber(ui.emailBatchSize, 6)}">${isLive ? `Send Live Batch (${totalReadyToEmail})` : `Simulate Batch (${safeNumber(ui.emailBatchSize, 6)})`}</button>
            <button type="button" class="btn btn-sm btn-outline" data-action="fire-async-email-batch" title="Queue non-blocking background email batch (HTTP 202)">Async Queue (202)</button>
            <button type="button" class="btn btn-sm btn-ghost" data-action="reset-inbox-caps">Reset Caps</button>
          </div>
        </div>

        ${demoEmailsActive ? '<div class="policy-banner"><div><strong>Demo Sender Emails Detected:</strong> Replace them inline below or use the Bulk Replace drawer right underneath.</div></div>' : ''}

        <div class="grid-3">
          ${inboxes.map((ib) => {
            const pct = Math.min(100, Math.round(safeDivide(ib.sentToday * 100, ib.dailyCap, 0)));
            const cardCls = ib.status === 'SENDING NOW' ? 'is-sending' : (ib.status.includes('CAP') || ib.status.includes('CIRCUIT')) ? 'is-capped' : '';
            const barCls = ib.status.includes('CAP') || ib.status.includes('CIRCUIT') ? 'is-red' : ib.status === 'SENDING NOW' ? 'is-green' : '';
            return `
              <form class="inbox-card is-clickable-card ${cardCls}" data-form="save-inbox" data-inbox-id="${escapeHtml(ib.id)}" data-detail-type="inbox" data-detail-id="${escapeHtml(ib.id)}" novalidate>
                <div class="card-header" style="margin-bottom:2px;">
                  <strong>${escapeHtml(ib.label)}</strong>
                  <span class="badge ${statusBadgeClass(ib.status)}">${escapeHtml(ib.status)}</span>
                </div>
                <div class="field">
                  <label>Sender Email ID</label>
                  <input class="input mono" name="email" type="email" value="${escapeHtml(ib.email)}" style="min-height:38px; font-size:12.5px;" required />
                </div>
                <div class="form-grid" style="grid-template-columns: 1fr 78px;">
                  <div class="field">
                    <label>Sent: <strong class="mono">${ib.sentToday}/${ib.dailyCap}</strong></label>
                    <div class="progress-track" style="margin-top:10px;"><div class="progress-fill ${barCls}" style="width:${pct}%"></div></div>
                  </div>
                  <div class="field">
                    <label>Cap</label>
                    <input class="input" name="dailyCap" type="number" min="1" max="100" value="${ib.dailyCap}" style="min-height:38px; padding:4px 8px;" />
                  </div>
                </div>
                <div class="btn-row">
                  <button type="submit" class="btn btn-sm btn-gold">Save</button>
                  ${inboxes.length > 1 ? `<button type="button" class="btn btn-sm btn-danger" data-action="delete-inbox" data-inbox-id="${escapeHtml(ib.id)}">Delete</button>` : ''}
                  <span class="muted">Health ${safeNumber(ib.health, 98)}%</span>
                </div>
                ${ib.dailyCap > 50 ? '<span class="badge badge-red">Cap &gt; 50 risks spam</span>' : ''}
                ${ib.lastError ? `<div class="muted" style="color:var(--crimson); font-size:11.5px;">⚠ ${escapeHtml(ib.lastError)}</div>` : ''}
              </form>
            `;
          }).join('')}
        </div>

        <!-- Inline Add & Bulk Replace Drawers -->
        <details class="accordion-card mt-md">
          <summary>
            <span>+ Add Single Sender Email or Bulk Replace All Sender Emails</span>
            <span class="badge badge-gold">Scale to 30+ IDs</span>
          </summary>
          <div class="accordion-body grid-2">
            <form id="form-add-inbox" class="inbox-card" novalidate>
              <strong style="color:#FFFFFF;">Add 1 New Sending Email</strong>
              <div class="field"><label for="inbox-email">New Email ID *</label><input class="input mono" id="inbox-email" name="email" type="email" placeholder="yourname@gmail.com" required /></div>
              <div class="form-grid">
                <div class="field">
                  <label for="inbox-provider">Relay</label>
                  <select class="select" id="inbox-provider" name="provider">
                    <option value="Gmail Apps Script (HTTPS 443)">Gmail Apps Script</option>
                    <option value="Brevo API (HTTPS 443)">Brevo API</option>
                    <option value="Resend API (HTTPS 443)">Resend API</option>
                    <option value="Zoho Mail (IPv4 Smart TLS)">Zoho SMTP</option>
                  </select>
                </div>
                <div class="field"><label for="inbox-cap">Daily Cap</label><input class="input" id="inbox-cap" name="dailyCap" type="number" min="1" max="100" value="${safeNumber(state.settings?.defaultEmailCap, 15)}" /></div>
              </div>
              <button type="submit" class="btn btn-sm btn-gold">+ Add Email</button>
            </form>

            <form id="form-replace-all-emails-inline" class="inbox-card" novalidate>
              <strong style="color:#FFFFFF;">Bulk Replace All Emails at Once (1 per line)</strong>
              <div class="field">
                <label for="inline-bulk-emails">Real Sender Emails</label>
                <textarea class="textarea mono" id="inline-bulk-emails" name="emailsText" rows="3" placeholder="sender1@gmail.com&#10;sender2@gmail.com">${escapeHtml(demoEmailsActive ? '' : currentEmailsText)}</textarea>
              </div>
              <input type="hidden" name="provider" value="Gmail Apps Script (HTTPS 443)" />
              <input type="hidden" name="dailyCap" value="${safeNumber(state.settings?.defaultEmailCap, 15)}" />
              <button type="submit" class="btn btn-sm btn-outline">Replace All Sender Emails</button>
            </form>
          </div>
        </details>

        <!-- Failover Audit Log -->
        <div class="mt-md">
          <div class="card-header">
            <h4 class="card-title" style="font-size:14px;">Auto-Failover Activity Log</h4>
            <div class="btn-row">
              <button type="button" class="btn btn-sm btn-outline" data-action="auto-heal-email">Auto-Heal</button>
              <button type="button" class="btn btn-sm btn-ghost" data-action="fire-email-error-test" ${isLive ? 'disabled title="Switch to DRY / TRY Mode to simulate failover"' : ''}>Test Error Switch</button>
            </div>
          </div>
          <div class="log-list" id="failover-log-list">
            ${(state.emailFailoverLog || []).slice(0, 8).map((log, idx) => `
              <div class="log-item is-clickable-card" data-detail-type="failover" data-detail-id="failover-${idx}">
                <code>[${escapeHtml(log.event)}]</code> ${escapeHtml(log.detail)}
              </div>
            `).join('')}
          </div>
        </div>
      </section>

      <!-- OFFICIAL WEBHOOKS DRAWER -->
      <details class="accordion-card mt-md">
        <summary>
          <span>05 / Official Webhooks (Instagram Comment-to-DM · WhatsApp Opt-In · Form · Cashfree Payments)</span>
          <span class="badge ${isLive ? 'badge-green' : 'badge-sky'}">${isLive ? '● LIVE Endpoints' : '4 Sandbox Simulators'}</span>
        </summary>
        <div class="accordion-body">
          ${isLive ? '<div class="helper-hint" style="margin-bottom:14px;">LIVE MODE active: Demo simulator buttons are disabled to keep production clean. Connect Meta &amp; Cashfree Payments directly to the POST endpoints below.</div>' : ''}
          <div class="grid-2">
            <div class="inbox-card">
              <strong>Instagram Comment-to-DM (Official Meta)</strong>
              <span class="muted">Keywords: SAMPLE, PRICE, HOOKS, SCRIPTS (24h window only)</span>
              <div class="code-snippet">POST ${escapeHtml(origin)}/webhook/meta/instagram</div>
              <form id="form-sim-ig" class="form-grid" novalidate>
                <input class="input" name="username" value="@d2c_founder_in" aria-label="IG username" />
                <input class="input" name="commentText" value="Send SAMPLE please!" aria-label="IG comment" />
                <button type="submit" class="btn btn-sm btn-outline" ${isLive ? 'disabled' : ''}>Test Trigger</button>
              </form>
            </div>

            <div class="inbox-card">
              <strong>WhatsApp Business Cloud API (Opt-In Only)</strong>
              <span class="muted">Cold non-opt-in sends automatically blocked</span>
              <div class="code-snippet">POST ${escapeHtml(origin)}/webhook/meta/whatsapp</div>
              <form id="form-sim-wa" class="form-grid" novalidate>
                <input class="input" name="phone" value="+91 98100 55210" aria-label="WA phone" />
                <select class="select" name="optIn" aria-label="Opt-in status">
                  <option value="true">Opted-In (Allowed)</option>
                  <option value="false">Non-Opt-In Cold (Blocked)</option>
                </select>
                <button type="submit" class="btn btn-sm btn-outline" ${isLive ? 'disabled' : ''}>Test Guard</button>
              </form>
            </div>

            <div class="inbox-card">
              <strong>Website Form Lead Capture</strong>
              <span class="muted">Instant queue insert + brochure response</span>
              <div class="code-snippet">POST ${escapeHtml(origin)}/webhook/new-lead</div>
              <form id="form-sim-lead" class="form-grid" novalidate>
                <input class="input" name="name" value="Aurelia Silk House" aria-label="Lead name" />
                <input class="input" name="handle" value="+91 99201 88412" aria-label="Lead handle" />
                <button type="submit" class="btn btn-sm btn-gold" ${isLive ? 'disabled' : ''}>Test Form Lead</button>
              </form>
            </div>

            <div class="inbox-card">
              <div class="studio-head-cluster is-tight">
                ${renderStudioEmblem('cashfree', 'sm')}
                <div>
                  <strong>Cashfree Payments Auto-Paid Sync</strong>
                  <div class="muted">HMAC-SHA256 verified · marks 50% Advance / 50% Final Paid in CRM</div>
                </div>
              </div>
              <div class="code-snippet">POST ${escapeHtml(origin)}/webhook/cashfree</div>
              <form id="form-sim-cashfree" class="form-grid" novalidate>
                <input class="input" name="handle" value="@aaravbotanicals.in" aria-label="Client handle" />
                <select class="select" name="paymentStage" aria-label="Payment stage">
                  <option value="advance">50% Advance Paid</option>
                  <option value="final">50% Final Paid</option>
                </select>
                <button type="submit" class="btn btn-sm btn-emerald" ${isLive ? 'disabled' : ''}>Test Paid Sync</button>
              </form>
            </div>
          </div>

          ${(state.webhookEvents || []).length > 0 ? `
            <div class="mt-md">
              <h4 class="card-title" style="font-size:13.5px; margin-bottom:6px;">Recent Webhook Events (Click any row for details)</h4>
              <div class="log-list" style="max-height:200px;">
                ${(state.webhookEvents || []).slice(0, 8).map((ev, idx) => `
                  <div class="log-item is-clickable-card" data-detail-type="webhook" data-detail-id="${escapeHtml(ev.id || `webhook-${idx}`)}">
                    <code>[${escapeHtml(ev.status || 'EVENT')}]</code> <strong>${escapeHtml(ev.channel || 'Webhook')}</strong> — ${escapeHtml(ev.summary || '')}
                  </div>
                `).join('')}
              </div>
            </div>
          ` : ''}
        </div>
      </details>
    </div>
  `;
}

/* ============================================================================
   TAB 05: CLIENT CRM, PAYMENT LEDGER, LUXURY PDFS & PORTAL
   ============================================================================ */
export function renderCrmTab(state, ui) {
  const kpis = computeCrmKpis(state);
  const rawClients = state.crmClients || [];
  const marketFilter = ui.workspaceMarket || 'ALL';
  const marketClients = marketFilter === 'INR'
    ? rawClients.filter((c) => (c.currency || 'INR') === 'INR')
    : marketFilter === 'USD'
      ? rawClients.filter((c) => (c.currency || 'INR') === 'USD')
      : rawClients;

  const query = String(ui.searchCrm || '').trim().toLowerCase();
  const clients = query
    ? marketClients.filter((c) =>
        `${c.name || ''} ${c.handle || ''} ${c.planName || ''} ${c.clientEmail || ''} ${c.market || ''}`.toLowerCase().includes(query)
      )
    : marketClients;

  const pageSize = safeNumber(ui.crmLimit, 20, { min: 5, max: 100 });
  const totalPages = Math.max(1, Math.ceil(clients.length / pageSize));
  const currentPage = Math.min(totalPages, safeNumber(ui.crmPage, 1, { min: 1 }));
  const startIdx = (currentPage - 1) * pageSize;
  const pageClients = clients.slice(startIdx, startIdx + pageSize);

  const planOptionsHtml = (selectedId) => (state.plans || [])
    .map((p) => `<option value="${escapeHtml(p.id)}" ${p.id === selectedId ? 'selected' : ''}>${escapeHtml(`${p.name} (${formatMoney(p.price, p.currency)})`)}</option>`)
    .join('');

  return `
    <div class="tab-stage">
      <div class="glass-page-head">
        <div class="studio-head-cluster">
          ${renderStudioEmblem('crm', 'md')}
          <div>
            <h2 class="glass-page-title">CRM &amp; Plans</h2>
            <p class="glass-page-sub">Track India (₹) and Global ($) revenue separately, issue Cashfree 50% advance/final links, and export Copy-Friendly Luxury PDFs.</p>
          </div>
        </div>
        <div class="btn-row">
          <button type="button" class="btn btn-sm btn-outline" data-tab="plans">Manage Pricing Plans →</button>
          <button type="button" class="btn btn-sm btn-outline" data-action="open-fulfillment" data-client-id="">New Client Pack (AI #7)</button>
          <button type="button" class="btn btn-sm btn-gold" id="btn-export-csv" data-action="export-csv">Export CSV ↓</button>
        </div>
      </div>

      <div class="grid-4">
        <div class="kpi-tile is-clickable-card" data-detail-type="kpi" data-detail-id="crm-inr" data-tip-title="India Booked Ledger (INR)" data-tip-val="Collected ${escapeHtml(formatMoney(kpis.inr.collected, 'INR'))} · Balance Due ${escapeHtml(formatMoney(kpis.inr.pending, 'INR'))}">
          <div class="kpi-label">India Booked (INR)</div>
          <div class="kpi-value">${escapeHtml(formatMoney(kpis.inr.booked, 'INR'))}</div>
          <div class="kpi-note">Received ${escapeHtml(formatMoney(kpis.inr.collected, 'INR'))} · Due ${escapeHtml(formatMoney(kpis.inr.pending, 'INR'))}</div>
        </div>
        <div class="kpi-tile is-clickable-card" data-detail-type="kpi" data-detail-id="crm-usd" data-tip-title="Global Booked Ledger (USD)" data-tip-val="Collected ${escapeHtml(formatMoney(kpis.usd.collected, 'USD'))} · Balance Due ${escapeHtml(formatMoney(kpis.usd.pending, 'USD'))}">
          <div class="kpi-label">Global Booked (USD)</div>
          <div class="kpi-value">${escapeHtml(formatMoney(kpis.usd.booked, 'USD'))}</div>
          <div class="kpi-note">Received ${escapeHtml(formatMoney(kpis.usd.collected, 'USD'))} · Due ${escapeHtml(formatMoney(kpis.usd.pending, 'USD'))}</div>
        </div>
        <div class="kpi-tile is-clickable-card" data-detail-type="kpi" data-detail-id="crm-combined" data-tip-title="Combined Booked Estimate" data-tip-val="FX Rate 1 USD = ₹${kpis.fxUsdToInr} · Collected Est. ${escapeHtml(formatMoney(kpis.combinedCollectedEstimateInr, 'INR'))}">
          <div class="kpi-label">Combined Est. (1 USD = ₹${kpis.fxUsdToInr})</div>
          <div class="kpi-value is-green">${escapeHtml(formatMoney(kpis.combinedBookedEstimateInr, 'INR'))}</div>
          <div class="kpi-note">Collected Est. ${escapeHtml(formatMoney(kpis.combinedCollectedEstimateInr, 'INR'))}</div>
        </div>
        <div class="kpi-tile is-clickable-card" data-detail-type="kpi" data-detail-id="crm-focus" data-tip-title="Primary Focus Plan Share" data-tip-val="${kpis.focusPlanSharePct}% of deals on Focus Tier · ${kpis.realClosedCount} genuine client(s)">
          <div class="kpi-label">Focus Plan Share</div>
          <div class="kpi-value is-amber">${kpis.focusPlanSharePct}%</div>
          <div class="kpi-note">${kpis.realClosedCount} genuine client(s)</div>
        </div>
      </div>

      <div class="glass-toolbar">
        <div class="glass-search-wrap">
          <span class="glass-search-ico" aria-hidden="true">⌕</span>
          <input
            type="search"
            class="glass-search-input"
            id="search-crm-input"
            data-debounced-search="crm"
            value="${escapeHtml(ui.searchCrm || '')}"
            placeholder="Search CRM clients by brand, @handle, plan, email (300ms debounce)…"
            aria-label="Search CRM clients"
          />
        </div>
        <span class="badge">${clients.length} client(s)</span>
      </div>

      <div class="crm-list mt-md" id="crm-client-list">
        ${pageClients.length === 0 ? `
          <div class="empty-state-box">
            ${renderStudioEmblem('crm', 'lg')}
            <h3 class="empty-state-title">${query ? `No clients match "${escapeHtml(query)}"` : 'No clients in CRM yet'}</h3>
            <p class="empty-state-desc">Close a prospect via <strong>Deal Won → CRM</strong> inside Manual + AI Reply, or build an instant client pack.</p>
            <div class="btn-row">
              ${query ? '<button type="button" class="btn btn-sm btn-outline" data-action="clear-search" data-target="crm">Clear Search</button>' : ''}
              <button type="button" class="btn btn-sm btn-gold" data-tab="manual">Open Outreach Queue ↗</button>
              <button type="button" class="btn btn-sm btn-outline" data-action="open-fulfillment" data-client-id="">Build Client Pack</button>
            </div>
          </div>
        ` : pageClients.map((c) => {
          const fin = calculateClientFinancials(c);
          const hasPack = Boolean(c.deliveryPackage);
          const addons = Array.isArray(c.customAddons) ? c.customAddons : [];
          const stageLabel = c.finalPaid
            ? '100% Unlocked & Handed Over'
            : (c.advancePaid && hasPack)
              ? 'Demo Sent · Awaiting Final 50%'
              : c.advancePaid
                ? 'Advance Paid · Build Demo'
                : 'Awaiting 50% Advance';
          const stageBadgeCls = c.finalPaid ? 'badge-green' : (c.advancePaid && hasPack) ? 'badge-gold' : 'badge-amber';
          return `
            <article class="crm-row-card is-clickable-card" data-crm-id="${escapeHtml(c.id)}" data-detail-type="client" data-detail-id="${escapeHtml(c.id)}">
              <div class="crm-row-grid">
                <div>
                  <div class="btn-row" style="gap:6px;">
                    <strong>${MARKET_FLAGS[c.market] || '🌍'} ${escapeHtml(c.name)}</strong>
                    ${c.isSample ? '<span class="badge badge-amber">DEMO</span>' : '<span class="badge badge-green">LIVE CLIENT</span>'}
                    <span class="badge ${stageBadgeCls}">${stageLabel}</span>
                    ${addons.map((a) => `<span class="badge badge-gold">+ ${escapeHtml(a.label)}</span>`).join('')}
                  </div>
                  <div class="mono muted mt-sm">${escapeHtml(c.handle)}${c.clientEmail ? ` · ${escapeHtml(c.clientEmail)}` : ''}</div>
                  <div class="muted mt-sm">${escapeHtml(c.deliverables)}</div>
                </div>

                <div>
                  <select class="inline-select" aria-label="CRM plan for ${escapeHtml(c.name)}" data-action="crm-change-plan" data-crm-id="${escapeHtml(c.id)}">
                    ${planOptionsHtml(c.planId)}
                  </select>
                  <div class="muted mt-sm">Price: <strong>${escapeHtml(formatMoney(fin.price, c.currency))}</strong> · Due: <strong style="color:${fin.balanceDue > 0 ? 'var(--amber)' : 'var(--emerald)'};">${escapeHtml(formatMoney(fin.balanceDue, c.currency))}</strong></div>
                </div>

                <div>
                  <div style="display:flex; justify-content:space-between; font-size:12px;">
                    <span class="muted">Progress</span>
                    <strong class="mono">${safeNumber(c.progress, 0)}%</strong>
                  </div>
                  <input class="range-slider" type="range" min="0" max="100" step="5" value="${safeNumber(c.progress, 0)}" data-action="crm-progress" data-crm-id="${escapeHtml(c.id)}" aria-label="Work progress for ${escapeHtml(c.name)}" />
                </div>

                <div class="btn-row">
                  <button type="button" class="toggle-pill ${c.advancePaid ? 'is-paid' : ''}" data-action="crm-toggle-advance" data-crm-id="${escapeHtml(c.id)}">
                    ${c.advancePaid ? '✓ 50% Adv Paid' : '50% Adv Pending'}
                  </button>
                  <button type="button" class="toggle-pill ${c.finalPaid ? 'is-paid' : ''}" data-action="crm-toggle-final" data-crm-id="${escapeHtml(c.id)}">
                    ${c.finalPaid ? '✓ 50% Final Paid' : '50% Final Pending'}
                  </button>
                </div>

                <div class="btn-row">
                  ${!c.advancePaid ? `<button type="button" class="btn btn-sm btn-outline" data-action="crm-advance-link" data-crm-id="${escapeHtml(c.id)}">50% Adv Link</button>` : ''}
                  ${!c.finalPaid ? `<button type="button" class="btn btn-sm btn-gold" data-action="crm-send-demo" data-crm-id="${escapeHtml(c.id)}">Build &amp; Send Demo</button>` : ''}
                  ${!c.finalPaid ? `<button type="button" class="btn btn-sm btn-emerald" data-action="crm-final-handover" data-crm-id="${escapeHtml(c.id)}">Final Paid → Handover</button>` : ''}
                  <a class="btn btn-sm btn-gold" href="/api/crm/${escapeHtml(c.id)}/pack.pdf" target="_blank" rel="noopener noreferrer">Luxury PDF ↗</a>
                  <a class="btn btn-sm btn-outline" href="/api/crm/${escapeHtml(c.id)}/copy-view" target="_blank" rel="noopener noreferrer">1-Click Copy View ↗</a>
                  ${c.portalToken ? `<a class="btn btn-sm btn-ghost" href="/portal/${escapeHtml(c.portalToken)}" target="_blank" rel="noopener noreferrer">Client Portal ↗</a>` : ''}
                  <button type="button" class="btn btn-sm ${hasPack ? 'btn-emerald' : 'btn-ghost'}" data-action="open-fulfillment" data-client-id="${escapeHtml(c.id)}">
                    ${hasPack ? 'Services Ready ✓' : 'AI #7 Builder'}
                  </button>
                  <button type="button" class="btn btn-sm btn-danger" data-action="delete-crm" data-crm-id="${escapeHtml(c.id)}" title="Delete client">✕</button>
                </div>
              </div>
            </article>
          `;
        }).join('')}
      </div>

      ${clients.length > pageSize ? `
        <div class="pagination-bar" aria-label="CRM pagination">
          <span>Showing <strong class="mono">${startIdx + 1}–${Math.min(startIdx + pageSize, clients.length)}</strong> of <strong class="mono">${clients.length}</strong> clients (Page ${currentPage}/${totalPages})</span>
          <div class="btn-row">
            <button type="button" class="btn btn-sm btn-ghost" data-action="paginate" data-scope="crm" data-page="${currentPage - 1}" ${currentPage <= 1 ? 'disabled' : ''}>← Prev</button>
            <button type="button" class="btn btn-sm btn-ghost" data-action="paginate" data-scope="crm" data-page="${currentPage + 1}" ${currentPage >= totalPages ? 'disabled' : ''}>Next →</button>
            <button type="button" class="btn btn-sm btn-outline" data-action="load-more" data-scope="crm">Load +20</button>
          </div>
        </div>
      ` : ''}
    </div>
  `;
}

/* ============================================================================
   TAB 06: STANDBY GROWTH MODULE — AI REELS, AUTO-POSTING & PAID ADS
   ============================================================================ */
export function renderReelsTab(state, ui) {
  const rg = state.reelsGrowth || {};
  const locked = !rg.approved;

  return `
    <div class="tab-stage">
      <div class="section-head">
        <div class="studio-head-cluster">
          ${renderStudioEmblem('reels', 'md')}
          <div>
            <span class="section-kicker">06 / STANDBY GROWTH ENGINE</span>
            <h2 class="section-title">AI Reels &amp; <span class="obys-italic">Paid Ads</span></h2>
            <p class="section-sub">Strictly locked by default until initial revenue flows — enforces 100% unique YouTube Shorts, 14–30 day IG repeat cooldown, and ≥10% Comment-to-DM ad gating.</p>
          </div>
        </div>
        <span class="badge ${locked ? 'badge-red' : 'badge-green'}" id="reels-lock-badge">
          ${locked ? 'LOCKED · STANDBY' : 'APPROVED · ACTIVE'}
        </span>
      </div>

      <section class="card card-gold">
        <div class="card-header">
          <h3 class="card-title">Monthly Budget &amp; Approval Guard</h3>
          <div class="chip-row" style="margin:0;">
            <button type="button" class="chip" data-action="set-reels-budget-preset" data-budget="7500">Starter ₹7.5k</button>
            <button type="button" class="chip" data-action="set-reels-budget-preset" data-budget="25000">Growth ₹25k</button>
            <button type="button" class="chip" data-action="set-reels-budget-preset" data-budget="55000">Global ₹55k+</button>
          </div>
        </div>
        <div class="helper-hint">Platform Policy: YouTube Shorts accepts <strong>100% unique non-repeating IDs only</strong> · Instagram allows controlled repeat after <strong>14–30 days</strong> · Paid Ads promote only reels with <strong>≥10% Comment-to-DM conversion</strong>.</div>
        <form id="form-reels-approve" class="form-grid form-grid-3 mt-md" novalidate>
          <div class="field">
            <label for="reels-budget-input">Monthly Budget (₹ INR)</label>
            <input class="input" id="reels-budget-input" name="monthlyBudgetInr" type="number" min="1000" step="500" value="${safeNumber(rg.monthlyBudgetInr, 7500)}" />
          </div>
          <div class="field">
            <label for="reels-cooldown-input">IG Repeat Cooldown (14–30 Days)</label>
            <input class="input" id="reels-cooldown-input" name="igCooldownDays" type="number" min="14" max="30" value="${safeNumber(rg.igCooldownDays, 21)}" />
          </div>
          <div class="field" style="justify-content:flex-end;">
            ${locked
              ? '<button type="submit" class="btn btn-gold btn-full" id="btn-approve-reels">Approve &amp; Unlock Reels + Ads</button>'
              : '<div class="btn-row"><button type="submit" class="btn btn-outline">Save Budget</button><button type="button" class="btn btn-danger" id="btn-lock-reels" data-action="lock-reels">Re-Lock</button></div>'}
          </div>
        </form>
      </section>

      <section class="mt-md">
        <div class="grid-3">
          ${(rg.reelsCatalog || []).length === 0 ? `
            <div class="card"><p class="muted">No demo reels loaded. Unlock above and queue your first unique Reel ID below.</p></div>
          ` : (rg.reelsCatalog || []).map((reel) => {
            const conv = computeCommentToDmPct(reel);
            const adEligible = conv >= safeNumber(rg.minAdConversionPct, 10);
            return `
              <article class="card">
                <div class="card-header">
                  <span class="badge badge-gold mono">${escapeHtml(reel.videoId)}</span>
                  <span class="badge ${adEligible ? 'badge-green' : 'badge-red'}">${conv}% Comment→DM</span>
                </div>
                <h4 style="margin:4px 0 6px; font-size:15px;">${escapeHtml(reel.title)}</h4>
                <div class="muted">YT Shorts: <strong>${reel.ytPosted ? 'Posted (Unique Lock)' : 'Unused'}</strong> · IG: <strong>${reel.lastIgPostedAt ? escapeHtml(reel.lastIgPostedAt.slice(0, 10)) : 'Never'}</strong></div>
                <div class="btn-row mt-md">
                  <button type="button" class="btn btn-sm btn-outline" data-action="queue-reel" data-platform="youtube_shorts" data-video-id="${escapeHtml(reel.videoId)}" ${locked ? 'disabled' : ''}>Queue YT Short</button>
                  <button type="button" class="btn btn-sm btn-outline" data-action="queue-reel" data-platform="instagram_reels" data-video-id="${escapeHtml(reel.videoId)}" ${locked ? 'disabled' : ''}>Queue IG Reel</button>
                  <button type="button" class="btn btn-sm ${reel.promoted ? 'btn-emerald' : 'btn-gold'}" data-action="promote-reel" data-video-id="${escapeHtml(reel.videoId)}" ${locked || reel.promoted ? 'disabled' : ''}>
                    ${reel.promoted ? 'Promoted ✓' : 'Boost Ad'}
                  </button>
                </div>
              </article>
            `;
          }).join('')}
        </div>

        <details class="accordion-card mt-md">
          <summary>
            <span>+ Queue New Reel &amp; Policy Activity Log</span>
            <span class="badge">${(rg.activityLog || []).length} Events</span>
          </summary>
          <div class="accordion-body">
            <form id="form-new-reel" class="form-grid form-grid-3" novalidate>
              <div class="field"><label for="new-reel-id">Video ID</label><input class="input" id="new-reel-id" name="videoId" placeholder="REEL-004" required /></div>
              <div class="field"><label for="new-reel-title">Reel Title</label><input class="input" id="new-reel-title" name="title" placeholder="5 WhatsApp Scripts..." required /></div>
              <div class="field">
                <label for="new-reel-platform">Platform</label>
                <div class="btn-row">
                  <select class="select" id="new-reel-platform" name="platform">
                    <option value="youtube_shorts">YouTube Shorts</option>
                    <option value="instagram_reels">Instagram Reels</option>
                  </select>
                  <button type="submit" class="btn btn-gold" ${locked ? 'disabled' : ''}>Queue</button>
                </div>
              </div>
            </form>
            <div class="log-list mt-md">
              ${(rg.activityLog || []).slice(0, 8).map((entry) => `<div class="log-item"><code>[${escapeHtml((entry.level || 'info').toUpperCase())}]</code> ${escapeHtml(entry.message)}</div>`).join('')}
            </div>
          </div>
        </details>
      </section>
    </div>
  `;
}

/* ============================================================================
   TAB 07: DYNAMIC FLEXIBLE PRICING MATRIX (INR + USD)
   ============================================================================ */
export function renderPlansTab(state, ui) {
  const cur = state.settings.activeCurrency || 'INR';
  const currencyPlans = (state.plans || []).filter((p) => p.currency === cur);
  const waMenu = buildWhatsappPricingMenu(state.plans, cur, state.settings);

  return `
    <div class="tab-stage">
      <div class="section-head">
        <div class="studio-head-cluster">
          ${renderStudioEmblem('plans', 'md')}
          <div>
            <span class="section-kicker">07 / OFFER ARCHITECTURE</span>
            <h2 class="section-title">Pricing Matrix <span class="obys-italic">(${escapeHtml(cur)})</span></h2>
            <p class="section-sub">Edit any tier name, price, or deliverables — changes sync instantly across Outreach pitches, AI Coach, CRM, PDF Generator &amp; WhatsApp Menus.</p>
          </div>
        </div>
        <button type="button" class="btn btn-gold obys-magnetic" data-action="copy-pricing-menu">Copy WhatsApp Price Menu</button>
      </div>

      <div class="grid-3">
        ${currencyPlans.map((p) => {
          const perAsset = safeDivide(p.price, Math.max(1, safeNumber(p.assetCount, 1)), 0);
          return `
            <form class="plan-card ${p.isFocus ? 'is-focus' : ''}" data-form="edit-plan" data-plan-id="${escapeHtml(p.id)}" novalidate>
              <div class="card-header" style="margin-bottom:4px;">
                <span class="badge ${p.isFocus ? 'badge-gold' : ''}">${p.isFocus ? '★ MAIN FOCUS' : 'TIER'}</span>
                <span class="muted mono">${escapeHtml(formatMoney(perAsset, p.currency))}/asset</span>
              </div>
              <div class="plan-price-display">${escapeHtml(formatMoney(p.price, p.currency))}</div>

              <div class="field"><label>Plan Name</label><input class="input" name="name" value="${escapeHtml(p.name)}" required /></div>
              <div class="form-grid">
                <div class="field"><label>Price (${escapeHtml(p.currency)})</label><input class="input" name="price" type="number" min="1" step="any" value="${p.price}" required /></div>
                <div class="field"><label>Total Assets</label><input class="input" name="assetCount" type="number" min="1" value="${safeNumber(p.assetCount, 20)}" required /></div>
              </div>
              <div class="field"><label>Deliverables</label><input class="input" name="deliverables" value="${escapeHtml(p.deliverables)}" required /></div>
              <div class="field"><label>FREE Bonus</label><input class="input" name="bonus" value="${escapeHtml(p.bonus)}" /></div>
              <div class="btn-row mt-sm">
                <button type="submit" class="btn btn-sm btn-gold">Save Plan</button>
                ${!p.isFocus ? `<button type="button" class="btn btn-sm btn-outline" data-action="set-focus-plan" data-plan-id="${escapeHtml(p.id)}">★ Set Focus</button>` : ''}
                ${currencyPlans.length > 1 ? `<button type="button" class="btn btn-sm btn-danger" data-action="delete-plan" data-plan-id="${escapeHtml(p.id)}">✕</button>` : ''}
              </div>
            </form>
          `;
        }).join('')}
      </div>

      <details class="accordion-card mt-md">
        <summary>
          <span>+ Add Custom / Monthly Retainer Plan &amp; Live WhatsApp Menu Preview</span>
          <span class="badge badge-gold">Instant Sync</span>
        </summary>
        <div class="accordion-body grid-2">
          <form id="form-add-plan" class="form-grid" novalidate>
            <input type="hidden" name="currency" value="${escapeHtml(cur)}" />
            <div class="field"><label for="new-plan-name">Plan Name *</label><input class="input" id="new-plan-name" name="name" placeholder="e.g. Monthly Retainer" required /></div>
            <div class="field"><label for="new-plan-price">Price (${escapeHtml(cur)}) *</label><input class="input" id="new-plan-price" name="price" type="number" min="1" placeholder="${cur === 'INR' ? '4999' : '499'}" required /></div>
            <div class="field"><label for="new-plan-assets">Assets</label><input class="input" id="new-plan-assets" name="assetCount" type="number" min="1" value="120" /></div>
            <div class="field"><label for="new-plan-bonus">FREE Bonus</label><input class="input" id="new-plan-bonus" name="bonus" value="FREE 100 Hashtags" /></div>
            <div class="field" style="grid-column:1 / -1;"><label for="new-plan-deliv">Deliverables *</label><input class="input" id="new-plan-deliv" name="deliverables" placeholder="50 Desc · 40 Hooks · 30 WA Scripts" required /></div>
            <button type="submit" class="btn btn-gold">+ Add Plan</button>
          </form>
          <div>
            <div class="pitch-box" id="wa-pricing-menu-preview">${escapeHtml(waMenu)}</div>
            <button type="button" class="btn btn-sm btn-outline mt-sm" data-action="copy-pricing-menu">Copy WhatsApp Menu</button>
          </div>
        </div>
      </details>
    </div>
  `;
}

/* ============================================================================
   TAB 08: MASTER SETTINGS CENTER — MODE · DATA · LAYOUT · RULES · VAULT
   ============================================================================ */
export function renderAppTab(state, ui) {
  const s = state.settings || {};
  const isLive = s.appMode === 'live';
  const inboxes = state.inboxes || [];
  const keys = loadLocalApiKeys();
  const demoEmailsActive = hasDemoEmails(state);
  const counts = countGenuineAndDemo(state);
  const kpis = computeCrmKpis(state);
  const layout = normalizeLayoutConfig(state.layoutConfig);
  const currentEmailsText = inboxes.map((ib) => ib.email).join('\n');
  const origin = getAppOrigin();
  const gasSnippet = buildAppsScriptSnippet(origin);
  const totalSent = inboxes.reduce((sum, ib) => sum + safeNumber(ib.sentToday, 0), 0);
  const totalCap = Math.max(1, inboxes.reduce((sum, ib) => sum + safeNumber(ib.dailyCap, 15), 0));
  const emailPct = Math.min(100, Math.round(safeDivide(totalSent * 100, totalCap, 0)));
  const rg = state.reelsGrowth || {};
  const reelsBudget = safeNumber(rg.monthlyBudgetInr, 7500);
  const reelsPct = rg.approved ? Math.min(100, Math.round(safeDivide(reelsBudget * 100, 55000, 14))) : 12;
  const sprintGoal = safeNumber(s.weeklySprintGoal, 10, { min: 1 });
  const sprintPct = Math.min(100, Math.round(safeDivide(kpis.realClosedCount * 100, sprintGoal, 0)));
  const backups = Array.isArray(ui.backups) && ui.backups.length > 0 ? ui.backups : (state.backups || []);
  const health = ui.healthData || {};
  const nightOn = ui.nightMode !== false;
  const apEnabled = Boolean(state.autoPilot?.enabled);

  return `
    <div class="tab-stage">
      <div class="glass-page-head">
        <div class="studio-head-cluster">
          ${renderStudioEmblem('settings', 'md')}
          <div>
            <h2 class="glass-page-title">Controls &amp; Settings</h2>
            <p class="glass-page-sub">Live usage guardrails, Glass switches, Automatic Daily Backups, Drag-and-Drop Layout, and Server-Only API Vault.</p>
          </div>
        </div>
        <div class="btn-row">
          <button type="button" class="btn btn-sm btn-outline" id="btn-app-install-guide" data-action="open-install-modal">Install App ↓</button>
          <button type="button" class="btn btn-sm btn-gold" data-action="run-backup-now" ${ui.backupRunning ? 'disabled' : ''}>${ui.backupRunning ? 'Backing up…' : 'Run Backup Snapshot'}</button>
        </div>
      </div>

      <!-- WIDE ANIMATED HORIZONTAL PROGRESS BARS (Exact V2 Controls Spec) -->
      <section class="wide-progress-grid" aria-label="Operational Guardrails">
        <article class="wide-progress-card" data-tip-title="Daily Safe Email Cap" data-tip-val="${totalSent} of ${totalCap} sent (${emailPct}%) across ${inboxes.length} inbox(es)">
          <div class="wide-progress-head">
            <span class="wide-progress-title">Daily Safe Email Cap</span>
            <span class="wide-progress-metric">${totalSent} / ${totalCap} (${emailPct}%)</span>
          </div>
          <div class="wide-progress-track">
            <div class="wide-progress-fill ${emailPct >= 90 ? 'is-crimson' : emailPct >= 70 ? 'is-amber' : 'is-emerald'}" style="width:${emailPct}%;"></div>
          </div>
          <span class="muted">${inboxes.length} inbox(es) · Auto-Failover switches instantly on cap hit</span>
        </article>

        <article class="wide-progress-card" data-tip-title="Monthly AI Reels Budget Gate" data-tip-val="${rg.approved ? `Unlocked · ₹${reelsBudget.toLocaleString('en-IN')}/mo cap` : 'Locked Standby — zero ad spend until approved'}">
          <div class="wide-progress-head">
            <span class="wide-progress-title">Monthly AI Reels Budget Gate</span>
            <span class="wide-progress-metric">${rg.approved ? `₹${reelsBudget.toLocaleString('en-IN')}/mo` : 'LOCKED STANDBY'}</span>
          </div>
          <div class="wide-progress-track">
            <div class="wide-progress-fill ${rg.approved ? 'is-emerald' : 'is-amber'}" style="width:${reelsPct}%;"></div>
          </div>
          <span class="muted">${rg.approved ? 'Approved for YT Shorts & IG Cooldown posting' : 'Standby until approved inside AI Reels & Ads'}</span>
        </article>

        <article class="wide-progress-card" data-tip-title="10-Client Weekly Sprint" data-tip-val="${kpis.realClosedCount} genuine deal(s) closed toward ${sprintGoal} weekly target (${sprintPct}%)">
          <div class="wide-progress-head">
            <span class="wide-progress-title">10-Client Weekly Sprint</span>
            <span class="wide-progress-metric">${kpis.realClosedCount} / ${sprintGoal} (${sprintPct}%)</span>
          </div>
          <div class="wide-progress-track">
            <div class="wide-progress-fill ${sprintPct >= 100 ? 'is-emerald' : ''}" style="width:${sprintPct}%;"></div>
          </div>
          <span class="muted">Genuine closed clients tracked separately from demo records</span>
        </article>
      </section>

      <!-- QUICK GLASS TOGGLE SWITCHES + PRODUCTION HARDENING & AUTOMATIC BACKUPS -->
      <section class="grid-2 mt-md" id="settings-hardening-card">
        <article class="card">
          <div class="card-header">
            <h3 class="card-title">Quick System Switches</h3>
            <span class="badge badge-gold">Instant Sync</span>
          </div>
          <div style="display:flex; flex-direction:column; gap:12px;">
            <div class="night-mode-row">
              <div>
                <strong style="font-size:13px;">Live Production Mode</strong>
                <div class="muted">OFF = Safe Try/Demo Sandbox · ON = Real APIs &amp; Cashfree</div>
              </div>
              <button type="button" class="glass-switch ${isLive ? 'is-on' : ''}" data-action="toggle-app-mode" role="switch" aria-checked="${isLive ? 'true' : 'false'}" aria-label="Toggle Live Mode">
                <span class="glass-switch-thumb" aria-hidden="true"></span>
              </button>
            </div>
            <div class="night-mode-row">
              <div>
                <strong style="font-size:13px;">24/7 Auto-Pilot &amp; Auto-Failover</strong>
                <div class="muted">Automated lead hunt, inbox failover rotation &amp; follow-ups</div>
              </div>
              <button type="button" class="glass-switch ${apEnabled ? 'is-on' : ''}" data-action="toggle-autopilot-quick" role="switch" aria-checked="${apEnabled ? 'true' : 'false'}" aria-label="Toggle Auto-Pilot">
                <span class="glass-switch-thumb" aria-hidden="true"></span>
              </button>
            </div>
            <div class="night-mode-row">
              <div>
                <strong style="font-size:13px;">Night Mode (Dark / Light Frosted Glass)</strong>
                <div class="muted">Persists automatically across reloads in localStorage</div>
              </div>
              <button type="button" class="glass-switch ${nightOn ? 'is-on' : ''}" data-action="toggle-night-mode" role="switch" aria-checked="${nightOn ? 'true' : 'false'}" aria-label="Toggle Night Mode">
                <span class="glass-switch-thumb" aria-hidden="true"></span>
              </button>
            </div>
          </div>
        </article>

        <article class="card">
          <div class="card-header">
            <div>
              <h3 class="card-title">20-Point Hardening &amp; 7-Day Daily Backups</h3>
              <span class="muted">Automatic daily snapshots (Supabase + Local) with 7-day rolling retention</span>
            </div>
            <button type="button" class="btn btn-sm btn-gold" data-action="run-backup-now" ${ui.backupRunning ? 'disabled' : ''}>Run Backup</button>
          </div>
          <div class="btn-row">
            <span class="badge ${health.checks?.redis?.connected ? 'badge-green' : 'badge-sky'}">Redis: ${health.checks?.redis?.connected ? 'Upstash LIVE' : 'Local TTL'}</span>
            <span class="badge ${health.checks?.supabase?.configured ? 'badge-green' : 'badge-sky'}">Supabase: ${health.checks?.supabase?.configured ? 'Connected' : 'Local Store'}</span>
            <span class="badge badge-green">Argon2id RBAC ✓</span>
            <span class="badge badge-green">Idempotency 24h ✓</span>
            <span class="badge badge-green">Circuit Breakers ✓</span>
          </div>
          <div class="log-list mt-sm" style="max-height:132px;">
            ${backups.length === 0 ? `
              <div class="muted">No snapshots created yet — click <strong>Run Backup</strong> to generate a downloadable snapshot right now.</div>
            ` : backups.slice(0, 7).map((b) => `
              <div class="log-item" style="display:flex; align-items:center; justify-content:space-between; gap:8px;">
                <span class="mono" style="font-size:11.5px;">${escapeHtml(b.id)} · ${escapeHtml(String(b.createdAt || '').slice(0, 16).replace('T', ' '))} · ${Math.round(safeNumber(b.sizeBytes, 0) / 1024)}KB</span>
                <a class="btn btn-sm btn-outline" href="/api/backups/${escapeHtml(b.id)}/download" download="${escapeHtml(b.id)}.json">Download ↓</a>
              </div>
            `).join('')}
          </div>
        </article>
      </section>

      <!-- SECTION A: GLOBAL MODE + GENUINE-ONLY DATA -->
      <section class="grid-2 mt-md" id="settings-mode-data-section">
        <article class="card ${isLive ? '' : 'card-gold'}" id="settings-mode-card">
          <div class="card-header">
            <h3 class="card-title">Global Environment Mode</h3>
            <span class="badge ${isLive ? 'badge-green' : 'badge-amber'}" id="settings-mode-badge">
              ${isLive ? '● LIVE MODE' : '○ DRY / TRY MODE'}
            </span>
          </div>
          <p class="muted">Switch cleanly between safe dry-run sandbox testing and real live production automation.</p>
          <div class="grid-2 mt-sm">
            <button type="button" class="btn ${!isLive ? 'btn-gold' : 'btn-ghost'}" id="btn-set-mode-demo" data-action="set-app-mode" data-mode="demo">
              DRY / TRY MODE
            </button>
            <button type="button" class="btn ${isLive ? 'btn-emerald' : 'btn-outline'}" id="btn-set-mode-live" data-action="set-app-mode" data-mode="live">
              ● LIVE MODE
            </button>
          </div>
          <div class="helper-hint mt-sm">
            ${isLive
              ? '<strong>LIVE MODE:</strong> Real APIs/webhooks active (Gemini, Gmail Relay / Brevo / Resend, Cashfree Payments, Stripe/Wise). Demo simulations blocked.'
              : '<strong>DRY / TRY MODE:</strong> Safe local sandbox — prevents accidental real outbound emails or live payment triggers.'}
          </div>
        </article>

        <article class="card" id="settings-data-card">
          <div class="card-header">
            <h3 class="card-title">Genuine-Only Data Architecture</h3>
            <span class="badge badge-gold">Zero Genuine Loss</span>
          </div>
          <p class="muted">Every record carries <code>isDemo: true</code> vs <code>false</code>. Clearing demo data never touches real leads, live clients, reviews, or saved keys.</p>
          <div class="btn-row mt-sm">
            <span class="badge badge-green">Genuine Leads: ${counts.genuineLeads}</span>
            <span class="badge badge-green">Genuine CRM: ${counts.genuineCrm}</span>
            <span class="badge badge-amber">Demo Leads: ${counts.demoLeads}</span>
            <span class="badge badge-amber">Demo CRM: ${counts.demoCrm}</span>
          </div>
          <div class="btn-row mt-md">
            <button type="button" class="btn btn-outline" id="btn-load-demo-data" data-action="load-demo-data">Load Demo Data</button>
            <button type="button" class="btn btn-gold" id="btn-clear-demo-data" data-action="confirm-clear-demo">Clear All Demo Data</button>
          </div>
        </article>
      </section>

      <!-- SECTION B: DRAG-AND-DROP LAYOUT CUSTOMIZER -->
      <section class="card mt-lg" id="settings-layout-card">
        <div class="card-header">
          <div>
            <h3 class="card-title">Drag-and-Drop Dashboard Layout Customizer</h3>
            <span class="muted">Drag rows by <strong>⋮⋮</strong> (or tap ↑ / ↓ on mobile) to reorder Overview charts and adjust workspace spacing.</span>
          </div>
          <button type="button" class="btn btn-sm btn-ghost" id="btn-layout-reset" data-action="layout-reset">Reset Default Layout</button>
        </div>

        <div class="grid-2 mt-sm">
          <div class="inbox-card">
            <strong style="color:#FFFFFF;">Visual Density &amp; Accent Restraint</strong>
            <div class="field">
              <label>Workspace Spacing</label>
              <div class="btn-row">
                <button type="button" class="btn btn-sm ${layout.density === 'spacious' ? 'btn-gold' : 'btn-ghost'}" data-action="layout-density" data-density="spacious">Spacious</button>
                <button type="button" class="btn btn-sm ${layout.density === 'compact' ? 'btn-gold' : 'btn-ghost'}" data-action="layout-density" data-density="compact">Compact</button>
              </div>
            </div>
            <div class="field">
              <label>Champagne Accent Intensity</label>
              <div class="btn-row">
                <button type="button" class="btn btn-sm ${layout.accentIntensity === 'minimal' ? 'btn-gold' : 'btn-ghost'}" data-action="layout-accent" data-accent="minimal">Minimal</button>
                <button type="button" class="btn btn-sm ${layout.accentIntensity === 'normal' ? 'btn-gold' : 'btn-ghost'}" data-action="layout-accent" data-accent="normal">Editorial</button>
                <button type="button" class="btn btn-sm ${layout.accentIntensity === 'vibrant' ? 'btn-gold' : 'btn-ghost'}" data-action="layout-accent" data-accent="vibrant">Bold Gold</button>
              </div>
            </div>
            <div class="helper-hint">Voice/Text tip: Tell the floating AI bar <em>"Switch to compact layout"</em> or <em>"Hide funnel widget"</em>.</div>
          </div>

          <div class="inbox-card">
            <strong style="color:#FFFFFF;">Overview Widgets Order &amp; Visibility</strong>
            <div style="display:flex; flex-direction:column; gap:8px;" id="settings-layout-list">
              ${layout.widgets.map((w, idx) => `
                <div class="layout-row" data-widget-id="${escapeHtml(w.id)}" data-dnd-group="settings">
                  <div style="display:flex; align-items:center; gap:8px; min-width:0; flex:1;">
                    <span class="drag-handle" draggable="true" data-drag-widget="${escapeHtml(w.id)}" title="Drag to reorder" aria-label="Drag ${escapeHtml(w.title)}">⋮⋮</span>
                    <span style="font-size:13px; font-weight:500; color:${w.visible ? '#FFFFFF' : 'var(--text-muted)'};">${escapeHtml(w.title)}</span>
                  </div>
                  <div style="display:flex; align-items:center; gap:6px;">
                    <button type="button" class="btn btn-sm btn-ghost" style="min-height:30px; padding:0 8px;" data-action="layout-move-widget" data-widget-id="${escapeHtml(w.id)}" data-dir="up" ${idx === 0 ? 'disabled' : ''} aria-label="Move ${escapeHtml(w.title)} up">↑</button>
                    <button type="button" class="btn btn-sm btn-ghost" style="min-height:30px; padding:0 8px;" data-action="layout-move-widget" data-widget-id="${escapeHtml(w.id)}" data-dir="down" ${idx === layout.widgets.length - 1 ? 'disabled' : ''} aria-label="Move ${escapeHtml(w.title)} down">↓</button>
                    <label style="display:inline-flex; align-items:center; gap:5px; font-size:12px; cursor:pointer; color:var(--text-secondary);">
                      <input type="checkbox" data-action="layout-toggle-checkbox" data-widget-id="${escapeHtml(w.id)}" ${w.visible ? 'checked' : ''} />
                      <span>${w.visible ? 'Show' : 'Hide'}</span>
                    </label>
                  </div>
                </div>
              `).join('')}
            </div>
          </div>
        </div>
      </section>

      <!-- SECTION C: DUAL-MARKET SCHEDULER & AUTOMATION RULES -->
      <section class="card mt-lg" id="settings-automation-card">
        <div class="card-header">
          <div>
            <h3 class="card-title">Dual-Market IST Scheduler &amp; Guardrails</h3>
            <span class="muted">IST 10 PM–6 AM hunts Global USD ($99/$999) · IST 9 AM–6 PM targets India UPI (₹999/₹1,499)</span>
          </div>
        </div>
        <form id="form-automation-rules" class="form-grid form-grid-3 mt-sm" novalidate>
          <div class="field">
            <label for="auto-market-mode">Dual-Market Schedule</label>
            <select class="select" id="auto-market-mode" name="marketMode">
              <option value="AUTO_TIMEZONE" ${(s.marketMode || 'AUTO_TIMEZONE') === 'AUTO_TIMEZONE' ? 'selected' : ''}>AUTO_TIMEZONE (IST Smart Split)</option>
              <option value="GLOBAL_USD" ${s.marketMode === 'GLOBAL_USD' ? 'selected' : ''}>GLOBAL_USD Only ($99 / $999)</option>
              <option value="INDIA_UPI" ${s.marketMode === 'INDIA_UPI' ? 'selected' : ''}>INDIA_UPI Only (₹999 / ₹1,499)</option>
            </select>
          </div>
          <div class="field">
            <label for="auto-default-cap">Safe Daily Cap / Inbox (10–45)</label>
            <input class="input" id="auto-default-cap" name="defaultEmailCap" type="number" min="1" max="50" value="${safeNumber(s.defaultEmailCap, 15)}" />
          </div>
          <div class="field">
            <label for="auto-default-lang">Default AI Language</label>
            <select class="select" id="auto-default-lang" name="defaultLanguage">
              <option value="hinglish" ${s.defaultLanguage === 'hinglish' ? 'selected' : ''}>🇮🇳 Hinglish (India)</option>
              <option value="english_us" ${s.defaultLanguage === 'english_us' ? 'selected' : ''}>🇺🇸 English (US / Global)</option>
              <option value="english_uk" ${s.defaultLanguage === 'english_uk' ? 'selected' : ''}>🇬🇧 British English (UK)</option>
            </select>
          </div>
          <div class="field">
            <label for="auto-warmup">Warm-Up Ramp-Up</label>
            <select class="select" id="auto-warmup" name="warmupRampEnabled">
              <option value="true" ${s.warmupRampEnabled !== false ? 'selected' : ''}>Enabled (10–15/day safe)</option>
              <option value="false" ${s.warmupRampEnabled === false ? 'selected' : ''}>Disabled (35–45/day warmed)</option>
            </select>
          </div>
          <div class="field">
            <label for="auto-uk-spelling">UK British-English Guard</label>
            <select class="select" id="auto-uk-spelling" name="enforceUkSpelling">
              <option value="true" ${s.enforceUkSpelling !== false ? 'selected' : ''}>Strict ON (colour, optimise)</option>
              <option value="false" ${s.enforceUkSpelling === false ? 'selected' : ''}>Off</option>
            </select>
          </div>
          <div class="field" style="justify-content:flex-end;">
            <button type="submit" class="btn btn-gold btn-full">Save Automation Rules</button>
          </div>
        </form>
      </section>

      <!-- STEP 1: SENDING EMAILS MANAGER -->
      <section class="card mt-lg" id="setup-emails-card">
        <div class="card-header">
          <div style="display:flex; align-items:center;">
            <span class="step-badge-circle">01</span>
            <div>
              <h3 class="card-title">Sending Emails Manager</h3>
              <span class="muted">Replace demo addresses with your real Gmail / Zoho / Domain sender emails</span>
            </div>
          </div>
          <span class="badge ${demoEmailsActive ? 'badge-amber' : 'badge-green'}">${demoEmailsActive ? 'Demo Emails Present' : 'Real Emails Ready ✓'}</span>
        </div>

        <div class="grid-2 mt-sm">
          <form id="form-replace-all-emails" class="inbox-card" novalidate>
            <strong style="color:#FFFFFF;">Bulk Replace All Sending Emails</strong>
            <div class="field">
              <label for="bulk-emails-textarea">Real Email IDs (1 per line)</label>
              <textarea class="textarea mono" id="bulk-emails-textarea" name="emailsText" rows="5" placeholder="myemail1@gmail.com&#10;myemail2@gmail.com">${escapeHtml(demoEmailsActive ? '' : currentEmailsText)}</textarea>
            </div>
            <div class="form-grid">
              <div class="field">
                <label for="bulk-emails-provider">Relay</label>
                <select class="select" id="bulk-emails-provider" name="provider">
                  <option value="Gmail Apps Script (HTTPS 443)">Gmail Apps Script (Free)</option>
                  <option value="Brevo API (HTTPS 443)">Brevo API (300/day Free)</option>
                  <option value="Resend API (HTTPS 443)">Resend API (100/day Free)</option>
                  <option value="Zoho Mail (IPv4 Smart TLS)">Zoho / Custom SMTP</option>
                </select>
              </div>
              <div class="field">
                <label for="bulk-emails-cap">Daily Limit</label>
                <input class="input" id="bulk-emails-cap" name="dailyCap" type="number" min="1" max="100" value="${safeNumber(s.defaultEmailCap, 15)}" />
              </div>
            </div>
            <button type="submit" class="btn btn-gold btn-full" id="btn-replace-all-emails">Replace All Emails</button>
          </form>

          <div class="inbox-card">
            <strong style="color:#FFFFFF;">Edit Individual Inboxes (${inboxes.length})</strong>
            <div class="log-list" style="max-height:310px;">
              ${inboxes.map((ib) => `
                <form data-form="save-inbox" data-inbox-id="${escapeHtml(ib.id)}" style="display:flex; flex-wrap:wrap; gap:6px; align-items:center; padding:8px; background:var(--bg-input); border-radius:4px; border:1px solid var(--border-subtle); min-width:0; max-width:100%;" novalidate>
                  <input class="input mono" name="email" type="email" value="${escapeHtml(ib.email)}" style="flex:1 1 180px; min-width:0; min-height:36px; font-size:12px;" required />
                  <div style="display:flex; gap:6px; align-items:center;">
                    <input class="input" name="dailyCap" type="number" min="1" max="100" value="${ib.dailyCap}" title="Daily Cap" style="width:62px; min-height:36px; padding:4px 6px;" />
                    <button type="submit" class="btn btn-sm btn-gold" style="min-height:36px;">Save</button>
                    ${inboxes.length > 1 ? `<button type="button" class="btn btn-sm btn-danger" style="min-height:36px;" data-action="delete-inbox" data-inbox-id="${escapeHtml(ib.id)}">✕</button>` : ''}
                  </div>
                </form>
              `).join('')}
            </div>
          </div>
        </div>
      </section>

      <!-- STEP 2: LIVE SERVER CREDENTIAL AUDIT & API VAULT -->
      <section class="card mt-lg" id="setup-apis-card">
        <div class="card-header">
          <div style="display:flex; align-items:center;">
            <span class="step-badge-circle">02</span>
            <div>
              <h3 class="card-title">Live Server Credential Audit &amp; API Vault</h3>
              <span class="muted">Green = Live on Render Server ✓ · Paste keys here for instant runtime test or copy all to Render Environment</span>
            </div>
          </div>
          <button type="button" class="btn btn-sm btn-gold" data-action="copy-render-env">Copy All Keys for Render</button>
        </div>

        ${(() => {
          const srv = ui.serverIntegrations || {};
          const badgeFor = (srvOk, localOk) => srvOk
            ? '<span class="badge badge-green">● Server Live ✓</span>'
            : localOk
              ? '<span class="badge badge-amber">Browser Only</span>'
              : '<span class="badge badge-red">Missing</span>';
          const hasSrvEmail = Boolean(srv.emailRelays?.gasHttpsRelay || srv.emailRelays?.brevoApi || srv.emailRelays?.resendApi || srv.emailRelays?.smtpFallback);
          const hasLocEmail = Boolean(keys.GAS_EMAIL_RELAY_URL || keys.BREVO_API_KEY || keys.RESEND_API_KEY || keys.SMTP_HOST);
          const hasSrvSearch = Boolean(srv.leadSearch?.serperConfigured || srv.leadSearch?.tavilyConfigured);
          const hasLocSearch = Boolean(keys.SERPER_API_KEY || keys.TAVILY_API_KEY);
          const hasSrvDb = Boolean(srv.persistence?.upstashRedisConfigured);
          const hasLocDb = Boolean(keys.UPSTASH_REDIS_REST_URL && keys.UPSTASH_REDIS_REST_TOKEN);
          const hasSrvCf = Boolean(srv.cashfree?.apiConfigured);
          const cfEnvLabel = String(srv.cashfree?.environment || s.cashfreeEnv || keys.CASHFREE_ENV || 'SANDBOX').toUpperCase();
          const hasSrvGlobalPay = Boolean(srv.globalPayments?.stripeConfigured || srv.globalPayments?.wiseConfigured);
          const hasLocGlobalPay = Boolean(keys.STRIPE_PAYMENT_LINK_URL || keys.WISE_PAYMENT_LINK_URL || s.stripeLinkBase || s.wiseLinkBase);
          const hasSrvMeta = Boolean(srv.meta?.instagramConfigured || srv.meta?.whatsappConfigured);

          return `
            <div class="pitch-box mt-sm" id="live-credential-audit-box">
              <strong>Live Render Server Status:</strong>
              <div class="btn-row mt-sm">
                <span class="badge ${srv.gemini?.configured ? 'badge-green' : 'badge-amber'}">Gemini AI: ${srv.gemini?.configured ? 'LIVE ✓' : 'Fallback'}</span>
                <span class="badge ${hasSrvSearch ? 'badge-green' : 'badge-amber'}">Lead Search: ${srv.leadSearch?.serperConfigured ? 'Serper ✓' : srv.leadSearch?.tavilyConfigured ? 'Tavily ✓' : 'Free OSM'}</span>
                <span class="badge ${hasSrvEmail ? 'badge-green' : 'badge-red'}">Email Relay: ${hasSrvEmail ? 'LIVE ✓' : 'MISSING'}</span>
                <span class="badge ${hasSrvCf ? 'badge-green' : 'badge-amber'}">Cashfree Payments: ${hasSrvCf ? `LIVE ✓ (${escapeHtml(cfEnvLabel)})` : 'UPI / Fallback'}</span>
                <span class="badge ${hasSrvGlobalPay ? 'badge-green' : 'badge-amber'}">Global USD: ${hasSrvGlobalPay ? 'Stripe/Wise ✓' : 'Link Missing'}</span>
                <span class="badge ${hasSrvMeta ? 'badge-green' : 'badge-amber'}">Meta IG/WA: ${hasSrvMeta ? 'LIVE ✓' : 'Manual Queue'}</span>
                <span class="badge ${hasSrvDb ? 'badge-green' : 'badge-amber'}">Cloud DB: ${hasSrvDb ? 'Upstash Redis ✓' : 'Local Disk'}</span>
              </div>
            </div>

            <div class="grid-2 mt-md">
              <form id="form-api-gemini" class="inbox-card" novalidate>
                <div class="card-header" style="margin-bottom:2px;">
                  <strong>1. Gemini AI API Key (Server-Only)</strong>
                  ${badgeFor(srv.gemini?.configured, false)}
                </div>
                <p class="muted">Pain-Point Diagnosis, AI Closer, Master Command Bar &amp; Agent #7. Stored strictly server-side.</p>
                <div class="field"><label for="api-gemini-key">GEMINI_API_KEY</label><input class="input mono" id="api-gemini-key" name="GEMINI_API_KEY" type="password" value="" placeholder="${srv.gemini?.configured ? 'Set on server ✓ (leave blank to keep)' : 'AIzaSy...'}" autocomplete="new-password" /></div>
                <div class="btn-row">
                  <button type="submit" class="btn btn-sm btn-gold">Save Gemini Key</button>
                  <button type="button" class="btn btn-sm btn-ghost" data-action="clear-gemini-key">Clear</button>
                </div>
              </form>

              <form id="form-api-leadsearch" class="inbox-card" novalidate>
                <div class="card-header" style="margin-bottom:2px;">
                  <strong>2. Live Lead Search APIs (Server-Only)</strong>
                  ${badgeFor(hasSrvSearch, false)}
                </div>
                <p class="muted">Google live brand discovery via <code>serper.dev</code> (2,500 free) &amp; <code>tavily.com</code> (1,000/mo free).</p>
                <div class="form-grid">
                  <div class="field"><label for="api-serper">SERPER_API_KEY</label><input class="input mono" id="api-serper" name="SERPER_API_KEY" type="password" value="" placeholder="${srv.leadSearch?.serperConfigured ? 'Set on server ✓' : 'Paste key...'}" autocomplete="new-password" /></div>
                  <div class="field"><label for="api-tavily">TAVILY_API_KEY</label><input class="input mono" id="api-tavily" name="TAVILY_API_KEY" type="password" value="" placeholder="${srv.leadSearch?.tavilyConfigured ? 'Set on server ✓' : 'Paste key...'}" autocomplete="new-password" /></div>
                </div>
                <button type="submit" class="btn btn-sm btn-gold mt-sm">Save Lead Search Keys</button>
              </form>

              <form id="form-api-email" class="inbox-card" novalidate>
                <div class="card-header" style="margin-bottom:2px;">
                  <strong>3. Cold Email Relays &amp; SMTP (Secrets Server-Only)</strong>
                  ${badgeFor(hasSrvEmail, hasLocEmail)}
                </div>
                <p class="muted">HTTPS relays (Gmail Apps Script · Brevo · Resend) work cleanly on Render Free without SMTP port blocks.</p>
                <div class="form-grid">
                  <div class="field"><label for="api-brevo">BREVO_API_KEY</label><input class="input mono" id="api-brevo" name="BREVO_API_KEY" type="password" value="" placeholder="${srv.emailRelays?.brevoApi ? 'Set on server ✓' : 'xkeysib-...'}" autocomplete="new-password" /></div>
                  <div class="field"><label for="api-resend">RESEND_API_KEY</label><input class="input mono" id="api-resend" name="RESEND_API_KEY" type="password" value="" placeholder="${srv.emailRelays?.resendApi ? 'Set on server ✓' : 're_...'}" autocomplete="new-password" /></div>
                </div>
                <div class="form-grid">
                  <div class="field"><label for="api-gas-url">GAS_EMAIL_RELAY_URL</label><input class="input mono" id="api-gas-url" name="GAS_EMAIL_RELAY_URL" type="url" value="${escapeHtml(keys.GAS_EMAIL_RELAY_URL || '')}" placeholder="https://script.google.com/..." /></div>
                  <div class="field"><label for="api-gas-secret">GAS_EMAIL_RELAY_SECRET</label><input class="input mono" id="api-gas-secret" name="GAS_EMAIL_RELAY_SECRET" type="password" value="" placeholder="${srv.emailRelays?.gasHttpsRelay ? 'Set on server ✓' : 'Relay secret...'}" autocomplete="new-password" /></div>
                </div>
                <details class="mt-sm">
                  <summary class="muted" style="cursor:pointer;">Optional Custom SMTP Credentials</summary>
                  <div class="form-grid mt-sm">
                    <div class="field"><label for="api-smtp-host">SMTP_HOST</label><input class="input mono" id="api-smtp-host" name="SMTP_HOST" value="${escapeHtml(keys.SMTP_HOST || '')}" placeholder="smtp.zoho.in" /></div>
                    <div class="field"><label for="api-smtp-port">SMTP_PORT</label><input class="input mono" id="api-smtp-port" name="SMTP_PORT" value="${escapeHtml(keys.SMTP_PORT || '465')}" /></div>
                    <div class="field"><label for="api-smtp-user">SMTP_USER</label><input class="input mono" id="api-smtp-user" name="SMTP_USER" value="${escapeHtml(keys.SMTP_USER || '')}" /></div>
                    <div class="field"><label for="api-smtp-pass">SMTP_PASS</label><input class="input mono" id="api-smtp-pass" name="SMTP_PASS" type="password" value="" placeholder="${srv.emailRelays?.smtpFallback ? 'Set on server ✓' : 'SMTP password...'}" autocomplete="new-password" /></div>
                  </div>
                </details>
                <button type="submit" class="btn btn-sm btn-gold mt-sm">Save Email &amp; SMTP APIs</button>
              </form>

              <form id="form-api-cashfree" class="inbox-card" novalidate>
                <div class="card-header" style="margin-bottom:2px;">
                  <strong>4. Cashfree Payments (INR · Stripe/Wise USD)</strong>
                  ${badgeFor(hasSrvCf || hasSrvGlobalPay, Boolean(keys.CASHFREE_APP_ID) || hasLocGlobalPay)}
                </div>
                <div class="field mt-sm">
                  <label for="cashfree-webhook-url">Cashfree Webhook URL (Read-Only · Paste in Cashfree Dashboard)</label>
                  <div style="display:flex; gap:8px; align-items:center;">
                    <input class="input mono" id="cashfree-webhook-url" type="text" value="${escapeHtml(origin)}/webhook/cashfree" readonly />
                    <button type="button" class="btn btn-sm btn-outline" data-action="copy-cashfree-webhook">Copy URL</button>
                  </div>
                </div>
                <div class="form-grid">
                  <div class="field"><label for="api-cf-id">CASHFREE_APP_ID (Client ID)</label><input class="input mono" id="api-cf-id" name="CASHFREE_APP_ID" value="${escapeHtml(keys.CASHFREE_APP_ID || '')}" placeholder="TEST..." /></div>
                  <div class="field"><label for="api-cf-sec">CASHFREE_SECRET_KEY (Server-Only)</label><input class="input mono" id="api-cf-sec" name="CASHFREE_SECRET_KEY" type="password" value="" placeholder="${srv.cashfree?.webhookConfigured ? 'Set on server ✓ (leave blank to keep)' : 'cfsk_...'}" autocomplete="new-password" /></div>
                </div>
                <div class="form-grid">
                  <div class="field">
                    <label for="api-cf-env">Cashfree Mode (CASHFREE_ENV)</label>
                    <select class="select" id="api-cf-env" name="CASHFREE_ENV">
                      <option value="SANDBOX" ${cfEnvLabel !== 'PRODUCTION' ? 'selected' : ''}>SANDBOX (Test API)</option>
                      <option value="PRODUCTION" ${cfEnvLabel === 'PRODUCTION' ? 'selected' : ''}>PRODUCTION (Live Payments)</option>
                    </select>
                  </div>
                  <div class="field"><label for="api-cf-ver">CASHFREE_API_VERSION</label><input class="input mono" id="api-cf-ver" name="CASHFREE_API_VERSION" value="${escapeHtml(keys.CASHFREE_API_VERSION || srv.cashfree?.apiVersion || '2026-01-01')}" placeholder="2026-01-01" /></div>
                </div>
                <div class="field"><label for="api-cf-fallback">Cashfree Fallback Payment Form URL (Optional — leave blank for live API links)</label><input class="input mono" id="api-cf-fallback" name="CASHFREE_PAYMENT_LINK_BASE" type="url" value="${escapeHtml(keys.CASHFREE_PAYMENT_LINK_BASE || s.cashfreeLinkBase || '')}" placeholder="https://payments.cashfree.com/forms/... (never merchant.cashfree.com or /webhook)" /></div>
                <div class="form-grid">
                  <div class="field"><label for="api-stripe-link">STRIPE_PAYMENT_LINK_URL</label><input class="input mono" id="api-stripe-link" name="STRIPE_PAYMENT_LINK_URL" type="url" value="${escapeHtml(keys.STRIPE_PAYMENT_LINK_URL || s.stripeLinkBase || '')}" placeholder="https://buy.stripe.com/..." /></div>
                  <div class="field"><label for="api-wise-link">WISE_PAYMENT_LINK_URL</label><input class="input mono" id="api-wise-link" name="WISE_PAYMENT_LINK_URL" type="url" value="${escapeHtml(keys.WISE_PAYMENT_LINK_URL || s.wiseLinkBase || '')}" placeholder="https://wise.com/pay/..." /></div>
                </div>
                <button type="submit" class="btn btn-sm btn-gold mt-sm">Save Cashfree &amp; Payment Keys</button>
              </form>

              <form id="form-api-meta" class="inbox-card" novalidate>
                <div class="card-header" style="margin-bottom:2px;">
                  <strong>5. Meta IG Comment-to-DM &amp; WhatsApp Cloud</strong>
                  ${badgeFor(hasSrvMeta, false)}
                </div>
                <p class="muted">Official Meta Graph API for 24h windows &amp; opt-in replies. Tokens stay strictly server-side.</p>
                <div class="form-grid">
                  <div class="field"><label for="api-meta-verify">META_VERIFY_TOKEN</label><input class="input mono" id="api-meta-verify" name="META_VERIFY_TOKEN" value="${escapeHtml(keys.META_VERIFY_TOKEN || '')}" /></div>
                  <div class="field"><label for="api-meta-secret">META_APP_SECRET (Server-Only)</label><input class="input mono" id="api-meta-secret" name="META_APP_SECRET" type="password" value="" placeholder="${srv.meta?.appSecretConfigured ? 'Set on server ✓' : 'Meta App Secret'}" autocomplete="new-password" /></div>
                </div>
                <div class="form-grid">
                  <div class="field"><label for="api-meta-ig">META_IG_ACCESS_TOKEN (Server-Only)</label><input class="input mono" id="api-meta-ig" name="META_IG_ACCESS_TOKEN" type="password" value="" placeholder="${srv.meta?.instagramConfigured ? 'Set on server ✓' : 'Paste IG token'}" autocomplete="new-password" /></div>
                  <div class="field"><label for="api-meta-wa-phone">META_WA_PHONE_NUMBER_ID</label><input class="input mono" id="api-meta-wa-phone" name="META_WA_PHONE_NUMBER_ID" value="${escapeHtml(keys.META_WA_PHONE_NUMBER_ID || '')}" /></div>
                </div>
                <div class="field"><label for="api-meta-wa">META_WA_ACCESS_TOKEN (Server-Only)</label><input class="input mono" id="api-meta-wa" name="META_WA_ACCESS_TOKEN" type="password" value="" placeholder="${srv.meta?.whatsappConfigured ? 'Set on server ✓' : 'Paste WA token'}" autocomplete="new-password" /></div>
                <button type="submit" class="btn btn-sm btn-gold">Save Meta Keys</button>
              </form>

              <form id="form-api-persistence" class="inbox-card" novalidate>
                <div class="card-header" style="margin-bottom:2px;">
                  <strong>6. Permanent Cloud DB (Upstash Redis)</strong>
                  ${badgeFor(hasSrvDb, Boolean(keys.UPSTASH_REDIS_REST_URL))}
                </div>
                <p class="muted">Prevents Render Free disk resets so leads, CRM, and client portals persist permanently.</p>
                <div class="field"><label for="api-upstash-url">UPSTASH_REDIS_REST_URL</label><input class="input mono" id="api-upstash-url" name="UPSTASH_REDIS_REST_URL" type="url" value="${escapeHtml(keys.UPSTASH_REDIS_REST_URL || '')}" placeholder="https://xxx.upstash.io" /></div>
                <div class="field"><label for="api-upstash-tok">UPSTASH_REDIS_REST_TOKEN (Server-Only)</label><input class="input mono" id="api-upstash-tok" name="UPSTASH_REDIS_REST_TOKEN" type="password" value="" placeholder="${hasSrvDb ? 'Set on server ✓ (leave blank to keep)' : 'Paste Redis REST token'}" autocomplete="new-password" /></div>
                <button type="submit" class="btn btn-sm btn-gold">Save Cloud DB Keys</button>
              </form>
            </div>
          `;
        })()}
      </section>

      <!-- STEP 3: AGENCY INFO, UPI, FX & OFFLINE BACKUP -->
      <section class="card mt-lg" id="setup-agency-card">
        <div class="card-header">
          <div style="display:flex; align-items:center;">
            <span class="step-badge-circle">03</span>
            <div>
              <h3 class="card-title">Agency Brand, UPI, Cashfree &amp; Global Links</h3>
              <span class="muted">Auto-fills across all AI Coach replies, Client Portals, and Luxury PDFs</span>
            </div>
          </div>
        </div>

        <form id="form-settings" class="form-grid form-grid-3 mt-sm" novalidate>
          <div class="field"><label for="set-agency">Agency Name</label><input class="input" id="set-agency" name="agencyName" value="${escapeHtml(s.agencyName || 'Content Studio')}" required /></div>
          <div class="field"><label for="set-upi">India UPI ID</label><input class="input" id="set-upi" name="upiId" value="${escapeHtml(s.upiId || 'contentstudio@upi')}" required /></div>
          <div class="field"><label for="set-cf-fallback">Cashfree Fallback Payment Form URL (Optional)</label><input class="input mono" id="set-cf-fallback" name="cashfreeLinkBase" type="url" value="${escapeHtml(s.cashfreeLinkBase || '')}" placeholder="https://payments.cashfree.com/forms/..." /></div>
          <div class="field">
            <label for="set-cf-env">Cashfree Mode</label>
            <select class="select" id="set-cf-env" name="cashfreeEnv">
              <option value="SANDBOX" ${String(s.cashfreeEnv || 'SANDBOX').toUpperCase() !== 'PRODUCTION' ? 'selected' : ''}>SANDBOX</option>
              <option value="PRODUCTION" ${String(s.cashfreeEnv || 'SANDBOX').toUpperCase() === 'PRODUCTION' ? 'selected' : ''}>PRODUCTION</option>
            </select>
          </div>
          <div class="field"><label for="set-stripe">Global Stripe Link ($99/$199)</label><input class="input mono" id="set-stripe" name="stripeLinkBase" type="url" value="${escapeHtml(s.stripeLinkBase || '')}" placeholder="https://buy.stripe.com/..." /></div>
          <div class="field"><label for="set-wise">Global Wise Link (USD)</label><input class="input mono" id="set-wise" name="wiseLinkBase" type="url" value="${escapeHtml(s.wiseLinkBase || '')}" placeholder="https://wise.com/pay/..." /></div>
          <div class="field"><label for="set-fx">1 USD → INR Rate</label><input class="input" id="set-fx" name="fxUsdToInr" type="number" min="1" max="500" step="0.5" value="${safeNumber(s.fxUsdToInr, 85)}" /></div>
          <div class="field"><label for="set-daily-goal">Daily Clients Goal</label><input class="input" id="set-daily-goal" name="dailyClientGoal" type="number" min="1" max="200" value="${safeNumber(s.dailyClientGoal, 20)}" /></div>
          <div class="field"><label for="set-sprint-goal">Weekly Sprint Target</label><input class="input" id="set-sprint-goal" name="weeklySprintGoal" type="number" min="1" max="100" value="${safeNumber(s.weeklySprintGoal, 10)}" /></div>
          <div class="btn-row" style="grid-column:1 / -1;">
            <button type="submit" class="btn btn-gold">Save Agency Info</button>
            <a class="btn btn-outline" href="/content-studio-standalone.html" download="content-studio-hybrid-os.html">Download Offline HTML ↓</a>
            <button type="button" class="btn btn-ghost" data-action="export-json-backup">Backup JSON ↓</button>
            <button type="button" class="btn btn-danger" data-action="confirm-reset-state">Restore Factory Defaults</button>
          </div>
        </form>
      </section>

      <details class="accordion-card mt-md">
        <summary>
          <span>Free Gmail Apps Script Code (Outbound Relay + 2-Page PDF + Reply Watcher)</span>
          <span class="badge badge-green">100% Free Gmail Automation</span>
        </summary>
        <div class="accordion-body">
          <div class="btn-row" style="justify-content:space-between; margin-bottom:10px;">
            <span class="muted"><strong>script.google.com</strong> → Paste → Put Render <code>GAS_EMAIL_RELAY_SECRET</code> on <strong>Line 1</strong> → Deploy → Web App (Anyone).</span>
            <button type="button" class="btn btn-sm btn-gold" data-action="copy-gas-code">Copy Exact Code.gs</button>
          </div>
          <pre class="code-snippet" style="margin:0;">${escapeHtml(gasSnippet)}</pre>
        </div>
      </details>
    </div>
  `;
}

/* ============================================================================
   PART 1B: UNIVERSAL IN-PLACE LIQUID-GLASS DETAIL POP-UP RENDERER
   - Strict XSS escaping on every single field (email bodies, briefs, files)
   - Sent Emails ALWAYS show: 1. Header Metadata, 2. Exact Subject + Full
     Personalized Email Body + Copy + Personalization Hooks, 3. Attached PDF
     Preview/Download + Inline Sample Copy (NEVER attachment-only!)
   ============================================================================ */
export function renderGlobalDetailModalContent(entityType, detail, _state = null) {
  const type = String(entityType || '').toLowerCase();
  if (!detail || typeof detail !== 'object') {
    return {
      title: 'Record Details',
      subtitle: 'No details available',
      html: '<div class="detail-section-box"><p class="muted" style="margin:0;">This record could not be loaded.</p></div>'
    };
  }

  // 1. SENT EMAIL / OUTREACH / OUTBOX (Mandatory 3-Section Full Personalized Email Viewer)
  if (type === 'email' || type === 'outbox') {
    const flag = MARKET_FLAGS[detail.market] || '🌍';
    const attachName = detail.attachmentName || detail.attachedFilename || '';
    const attachUrl = detail.attachmentUrl || detail.samplePdfUrl || '';
    const downloadUrl = attachUrl ? `${attachUrl}${attachUrl.includes('?') ? '&' : '?'}download=1` : '';
    const briefObj = detail.painPointBrief || null;
    const sampleObj = detail.sampleContent || null;
    const pNotes = Array.isArray(detail.personalizationNotes) ? detail.personalizationNotes : [];
    const fuStage = safeNumber(detail.followUpStage, 0);

    const hasSampleCopy = Boolean(
      sampleObj && (
        (sampleObj.productDescriptions || []).length > 0 ||
        (sampleObj.captionsAndHooks || []).length > 0 ||
        (sampleObj.paidAds || []).length > 0 ||
        sampleObj.whatsappScript ||
        sampleObj.hashtags
      )
    );

    return {
      title: `${flag} ${detail.brandName || 'Sent Email'}`,
      subtitle: `${detail.recipientEmail || detail.handle || 'Prospect'} · Full Personalized Email & Attachment`,
      html: `
        <!-- 1. HEADER METADATA -->
        <div class="detail-kv-grid">
          <div class="detail-kv-item">
            <span class="detail-kv-label">Recipient Email</span>
            <span class="detail-kv-val mono">${escapeHtml(detail.recipientEmail || detail.handle || '—')}</span>
          </div>
          <div class="detail-kv-item">
            <span class="detail-kv-label">From (Sender Inbox)</span>
            <span class="detail-kv-val mono">${escapeHtml(detail.sentFromInbox || 'Configured Relay')}</span>
          </div>
          <div class="detail-kv-item">
            <span class="detail-kv-label">Timestamp</span>
            <span class="detail-kv-val mono">${escapeHtml(detail.sentAt ? new Date(detail.sentAt).toLocaleString() : '—')}</span>
          </div>
          <div class="detail-kv-item">
            <span class="detail-kv-label">Market &amp; Niche</span>
            <span class="detail-kv-val">${escapeHtml(detail.market || 'IN')} · ${escapeHtml(detail.niche || 'D2C Brand')}</span>
          </div>
          <div class="detail-kv-item">
            <span class="detail-kv-label">Channel / Transport</span>
            <span class="detail-kv-val">${escapeHtml(detail.channel || 'Cold Email API')}${detail.transport ? ` (${escapeHtml(detail.transport)})` : ''}</span>
          </div>
          <div class="detail-kv-item">
            <span class="detail-kv-label">Status</span>
            <span class="detail-kv-val">
              <span class="badge ${inspectorStatusBadgeClass(detail.status)}">${escapeHtml(detail.status || 'SENT')}</span>
              ${fuStage > 0 ? `<span class="badge badge-gold" style="margin-left:4px;">Follow-Up #${fuStage}</span>` : ''}
            </span>
          </div>
        </div>

        ${detail.errorDetail ? `
          <div class="policy-banner is-error"><div><strong>Delivery Diagnostic:</strong> <code>${escapeHtml(detail.errorDetail)}</code></div></div>
        ` : ''}

        <!-- 2. PERSONALIZED EMAIL WRITTEN & SENT (PRIMARY FOCUS) -->
        <section class="detail-section-box">
          <div class="detail-section-head">
            <h3 class="detail-section-title">1. Personalized Email Written &amp; Sent</h3>
            <button type="button" class="btn btn-sm btn-gold" data-action="copy-modal-email">📋 1-Click Copy Email</button>
          </div>
          <div class="inspector-subject-line">Subject: ${escapeHtml(detail.emailSubject || '(No subject recorded)')}</div>
          <div class="inspector-reader-box" id="modal-email-body">${escapeHtml(detail.emailBody || 'Sent before inspector logging enabled — metadata only')}</div>

          ${(pNotes.length > 0 || briefObj?.diagnosis || (briefObj?.gaps || []).length > 0) ? `
            <div class="inspector-sample-block">
              <span class="inspector-meta-key">Personalization &amp; Pain-Point Hooks Used</span>
              ${pNotes.length > 0
                ? `<ul class="detail-notes-list">${pNotes.map((n) => `<li>${escapeHtml(n)}</li>`).join('')}</ul>`
                : `<div><strong>${escapeHtml(briefObj?.diagnosis || '')}</strong></div>
                   ${(briefObj?.gaps || []).length > 0 ? `<ul class="detail-notes-list">${briefObj.gaps.map((g) => `<li>${escapeHtml(g)}</li>`).join('')}</ul>` : ''}
                   ${briefObj?.quickWin ? `<div class="muted"><strong>Quick Win:</strong> ${escapeHtml(briefObj.quickWin)}</div>` : ''}`}
            </div>
          ` : ''}
        </section>

        <!-- 3. ATTACHED SAMPLE / PREVIEW (NEVER REPLACES EMAIL BODY) -->
        <section class="detail-section-box">
          <div class="detail-section-head">
            <div class="btn-row" style="gap:8px;">
              <h3 class="detail-section-title">2. Attached Sample / Preview</h3>
              <span class="badge badge-gold">${escapeHtml(detail.sampleType || (attachUrl ? '2-Page Custom Preview PDF' : 'None'))}</span>
            </div>
            <div class="btn-row">
              ${hasSampleCopy ? '<button type="button" class="btn btn-sm btn-outline" data-action="copy-modal-sample">📋 1-Click Copy Sample</button>' : ''}
              ${attachUrl ? `<a class="btn btn-sm btn-gold" href="${escapeHtml(attachUrl)}" target="_blank" rel="noopener noreferrer">👁 Preview Attached PDF</a>` : ''}
              ${attachUrl ? `<a class="btn btn-sm btn-outline" href="${escapeHtml(downloadUrl)}" download="${escapeHtml(attachName || 'sample-preview.pdf')}">⬇ Download Attachment</a>` : ''}
            </div>
          </div>

          ${attachName ? `<div class="muted mono" style="font-size:12px;">📎 Attachment: ${escapeHtml(attachName)}</div>` : ''}

          ${hasSampleCopy ? `
            <div class="inspector-sample-grid">
              ${(sampleObj.productDescriptions || []).length > 0 ? `
                <div class="inspector-sample-block is-full">
                  <span class="inspector-meta-key">CRO Product Spotlight</span>
                  <div style="white-space:pre-wrap;">${escapeHtml(sampleObj.productDescriptions.join('\n\n'))}</div>
                </div>` : ''}
              ${(sampleObj.captionsAndHooks || []).length > 0 ? `
                <div class="inspector-sample-block">
                  <span class="inspector-meta-key">Viral Reels Script &amp; 3-Sec Hook</span>
                  <div style="white-space:pre-wrap;">${escapeHtml(sampleObj.captionsAndHooks.join('\n\n'))}</div>
                </div>` : ''}
              ${(sampleObj.paidAds || []).length > 0 ? `
                <div class="inspector-sample-block">
                  <span class="inspector-meta-key">Direct-Response Paid Ad Copy</span>
                  <div style="white-space:pre-wrap;">${escapeHtml(sampleObj.paidAds.join('\n\n'))}</div>
                </div>` : ''}
              ${sampleObj.whatsappScript ? `
                <div class="inspector-sample-block is-full">
                  <span class="inspector-meta-key">WhatsApp / DM Sales-Closing Scripts</span>
                  <div style="white-space:pre-wrap;">${escapeHtml(sampleObj.whatsappScript)}</div>
                </div>` : ''}
              ${sampleObj.hashtags ? `
                <div class="inspector-sample-block is-full">
                  <span class="inspector-meta-key">Bonus Niche Hashtag Cluster</span>
                  <div class="mono" style="font-size:12px;">${escapeHtml(sampleObj.hashtags)}</div>
                </div>` : ''}
            </div>
          ` : `
            <div class="inspector-sample-block">
              <span class="muted">${attachUrl ? 'Use the Preview Attached PDF or Download Attachment buttons above to open the PDF sample.' : 'No separate sample attachment recorded for this message.'}</span>
            </div>
          `}
        </section>
      `
    };
  }

  // 2. LEAD DETAIL POP-UP
  if (type === 'lead') {
    const flag = MARKET_FLAGS[detail.market] || '🌍';
    const brief = detail.painPointBrief || null;
    const emails = Array.isArray(detail.linkedEmails) ? detail.linkedEmails : [];
    return {
      title: `${flag} ${detail.name || 'Prospect Lead'}`,
      subtitle: `${detail.channel || 'Outreach'} · ${detail.niche || 'D2C Brand'}`,
      html: `
        <div class="detail-kv-grid">
          <div class="detail-kv-item"><span class="detail-kv-label">Handle / Phone / ID</span><span class="detail-kv-val mono">${escapeHtml(detail.handle || '—')}</span></div>
          <div class="detail-kv-item"><span class="detail-kv-label">Email</span><span class="detail-kv-val mono">${escapeHtml(detail.email || '—')}</span></div>
          <div class="detail-kv-item"><span class="detail-kv-label">Status</span><span class="detail-kv-val"><span class="badge ${statusBadgeClass(detail.status)}">${escapeHtml(detail.status || 'Pending')}</span></span></div>
          <div class="detail-kv-item"><span class="detail-kv-label">Target Plan</span><span class="detail-kv-val">${escapeHtml(detail.targetPlan ? `${detail.targetPlan.name} (${formatMoney(detail.targetPlan.price, detail.targetPlan.currency)})` : 'Focus Plan')}</span></div>
        </div>
        ${brief ? `
          <section class="detail-section-box">
            <h3 class="detail-section-title">Brand Diagnosis &amp; Personalization Brief</h3>
            ${brief.brand_observation || brief.diagnosis ? `<p style="margin:0; font-size:13px;">${escapeHtml(brief.brand_observation || brief.diagnosis)}</p>` : ''}
            ${Array.isArray(brief.revenue_leaks || brief.gaps) && (brief.revenue_leaks || brief.gaps).length > 0 ? `<ul class="detail-notes-list">${(brief.revenue_leaks || brief.gaps).map((g) => `<li>${escapeHtml(g)}</li>`).join('')}</ul>` : ''}
            ${brief.tailored_angle || brief.quickWin ? `<div class="muted"><strong>Tailored Angle:</strong> ${escapeHtml(brief.tailored_angle || brief.quickWin)}</div>` : ''}
          </section>
        ` : ''}
        ${detail.lastClientReply || detail.lastAiReply ? `
          <section class="detail-section-box">
            <h3 class="detail-section-title">Latest Conversation</h3>
            ${detail.lastClientReply ? `<div class="inspector-sample-block"><span class="inspector-meta-key">Client Said</span><div>${escapeHtml(detail.lastClientReply)}</div></div>` : ''}
            ${detail.lastAiReply ? `<div class="inspector-sample-block"><span class="inspector-meta-key">AI Coach Suggested Reply</span><div>${escapeHtml(detail.lastAiReply)}</div></div>` : ''}
          </section>
        ` : ''}
        <section class="detail-section-box">
          <div class="detail-section-head">
            <h3 class="detail-section-title">Sent Emails to This Prospect (${emails.length})</h3>
            <button type="button" class="btn btn-sm btn-gold" data-action="open-coach" data-lead-id="${escapeHtml(detail.id)}" data-close-modal="global-detail-modal">Open AI Coach</button>
          </div>
          ${emails.length > 0
            ? emails.map((em) => `<button type="button" class="detail-link-row" data-action="open-detail-modal" data-detail-type="email" data-detail-id="${escapeHtml(em.id)}"><span><strong>${escapeHtml(em.emailSubject || em.recipientEmail)}</strong><br/><span class="muted mono">${escapeHtml(em.sentFromInbox || '')} · ${escapeHtml(em.sentAt ? new Date(em.sentAt).toLocaleString() : '')}</span></span><span class="badge ${inspectorStatusBadgeClass(em.status)}">${escapeHtml(em.status)}</span></button>`).join('')
            : '<span class="muted">No sent emails linked to this prospect yet.</span>'}
        </section>
      `
    };
  }

  // 3. CRM CLIENT DETAIL POP-UP
  if (type === 'client') {
    const flag = MARKET_FLAGS[detail.market] || '🌍';
    const fin = detail.financials || calculateClientFinancials(detail);
    const atts = Array.isArray(detail.attachments) ? detail.attachments : [];
    const emails = Array.isArray(detail.linkedEmails) ? detail.linkedEmails : [];
    const stageLabels = {
      AWAITING_ADVANCE: 'Stage 1 · Awaiting 50% Advance',
      ADVANCE_PAID_AWAITING_BRIEF: 'Stage 2 · Brief & Attachments',
      DEMO_PREVIEW_READY: 'Stage 3 · 30% Demo Ready',
      FINAL_PAID_UNLOCKED: 'Stage 4 · 100% Unlocked'
    };
    return {
      title: `${flag} ${detail.name || 'CRM Client'}`,
      subtitle: `${detail.planName || 'Package'} · ${stageLabels[detail.portalStage] || 'Active Deal'}`,
      html: `
        <div class="detail-kv-grid">
          <div class="detail-kv-item"><span class="detail-kv-label">Handle / Email</span><span class="detail-kv-val mono">${escapeHtml(detail.handle || '')}${detail.clientEmail ? ` · ${escapeHtml(detail.clientEmail)}` : ''}</span></div>
          <div class="detail-kv-item"><span class="detail-kv-label">Total Package</span><span class="detail-kv-val">${escapeHtml(formatMoney(fin.price, detail.currency))}</span></div>
          <div class="detail-kv-item"><span class="detail-kv-label">Collected / Due</span><span class="detail-kv-val">${escapeHtml(formatMoney(fin.collected, detail.currency))} paid · ${escapeHtml(formatMoney(fin.balanceDue, detail.currency))} due</span></div>
          <div class="detail-kv-item"><span class="detail-kv-label">Portal Stage</span><span class="detail-kv-val"><span class="badge ${detail.finalPaid ? 'badge-green' : 'badge-gold'}">${escapeHtml(stageLabels[detail.portalStage] || detail.portalStage || 'Active')}</span></span></div>
        </div>
        <section class="detail-section-box">
          <div class="detail-section-head">
            <h3 class="detail-section-title">Client Brief &amp; Reference Files</h3>
            ${detail.portalUrl ? `<a class="btn btn-sm btn-gold" href="${escapeHtml(detail.portalToken ? `/portal/${detail.portalToken}` : detail.portalUrl)}" target="_blank" rel="noopener noreferrer">Open 4-Stage Portal ↗</a>` : ''}
          </div>
          <div class="inspector-reader-box" style="max-height:220px;">${escapeHtml(detail.clientBrief || 'No client brief submitted yet.')}</div>
          ${detail.referenceLinks ? `<div class="muted" style="white-space:pre-wrap; font-size:12px;"><strong>Reference Links:</strong>\n${escapeHtml(detail.referenceLinks)}</div>` : ''}
          ${atts.length > 0 ? `
            <div style="display:flex; flex-direction:column; gap:6px;">
              ${atts.map((a) => `<a class="detail-link-row" href="${escapeHtml(a.downloadUrl || '#')}" target="_blank" rel="noopener noreferrer"><span>📎 <strong>${escapeHtml(a.originalName || 'file')}</strong> <span class="muted">(${Math.max(1, Math.round((a.sizeBytes || 0) / 1024))} KB)</span></span><span class="badge badge-gold">Download ↗</span></a>`).join('')}
            </div>
          ` : '<span class="muted" style="font-size:12px;">No reference files uploaded yet.</span>'}
        </section>
        ${emails.length > 0 ? `
          <section class="detail-section-box">
            <h3 class="detail-section-title">Related Sent Emails (${emails.length})</h3>
            ${emails.map((em) => `<button type="button" class="detail-link-row" data-action="open-detail-modal" data-detail-type="email" data-detail-id="${escapeHtml(em.id)}"><span><strong>${escapeHtml(em.emailSubject || em.recipientEmail)}</strong></span><span class="badge ${inspectorStatusBadgeClass(em.status)}">${escapeHtml(em.status)}</span></button>`).join('')}
          </section>
        ` : ''}
      `
    };
  }

  // 4. INBOX DETAIL POP-UP
  if (type === 'inbox') {
    const recents = Array.isArray(detail.recentSentEmails) ? detail.recentSentEmails : [];
    return {
      title: `📨 ${detail.label || 'Sending Inbox'}`,
      subtitle: `${detail.email || ''} · ${detail.provider || ''}`,
      html: `
        <div class="detail-kv-grid">
          <div class="detail-kv-item"><span class="detail-kv-label">Status</span><span class="detail-kv-val"><span class="badge ${statusBadgeClass(detail.status)}">${escapeHtml(detail.status || 'STANDBY')}</span></span></div>
          <div class="detail-kv-item"><span class="detail-kv-label">Daily Usage</span><span class="detail-kv-val mono">${safeNumber(detail.sentToday, 0)} / ${safeNumber(detail.dailyCap, 15)} (${safeNumber(detail.utilizationPct, 0)}%)</span></div>
          <div class="detail-kv-item"><span class="detail-kv-label">Health Score</span><span class="detail-kv-val">${safeNumber(detail.health, 98)}%</span></div>
          <div class="detail-kv-item"><span class="detail-kv-label">Transport</span><span class="detail-kv-val mono">${escapeHtml(detail.transport || 'auto')}</span></div>
        </div>
        ${detail.lastError ? `<div class="policy-banner is-error"><div><strong>Last Error:</strong> <code>${escapeHtml(detail.lastError)}</code></div></div>` : ''}
        <section class="detail-section-box">
          <h3 class="detail-section-title">Recent Emails Sent From This Inbox (${recents.length})</h3>
          ${recents.length > 0
            ? recents.map((em) => `<button type="button" class="detail-link-row" data-action="open-detail-modal" data-detail-type="email" data-detail-id="${escapeHtml(em.id)}"><span><strong>${escapeHtml(em.brandName)}</strong> — ${escapeHtml(em.emailSubject || em.recipientEmail)}</span><span class="badge ${inspectorStatusBadgeClass(em.status)}">${escapeHtml(em.status)}</span></button>`).join('')
            : '<span class="muted">No logged dispatches from this inbox yet.</span>'}
        </section>
      `
    };
  }

  // 5. AGENT / HUNT / PLAN / WEBHOOK / FAILOVER
  if (type === 'agent') {
    return {
      title: `🤖 ${detail.name || 'Execution Agent'}`,
      subtitle: `${detail.channel || 'Independent Agent'} · Synced ${detail.syncedDirectiveId || 'DIR-001'}`,
      html: `
        <div class="detail-kv-grid">
          <div class="detail-kv-item"><span class="detail-kv-label">Status</span><span class="detail-kv-val"><span class="badge ${statusBadgeClass(detail.status)}">${escapeHtml(detail.status || 'ACTIVE')}</span></span></div>
          <div class="detail-kv-item"><span class="detail-kv-label">Runs Today</span><span class="detail-kv-val mono">${safeNumber(detail.runsToday, 0)}</span></div>
          <div class="detail-kv-item"><span class="detail-kv-label">Directive</span><span class="detail-kv-val mono">${escapeHtml(detail.syncedDirectiveId || 'DIR-001')}</span></div>
          <div class="detail-kv-item"><span class="detail-kv-label">Last Run</span><span class="detail-kv-val mono">${escapeHtml(detail.lastRunAt ? new Date(detail.lastRunAt).toLocaleString() : '—')}</span></div>
        </div>
        <section class="detail-section-box">
          <h3 class="detail-section-title">Latest Output Summary</h3>
          <p style="margin:0; font-size:13px;">${escapeHtml(detail.outputSummary || 'Ready for execution.')}</p>
          ${detail.directive?.pricingAnchor ? `<div class="muted"><strong>Active Strategy Brief:</strong> ${escapeHtml(detail.directive.pricingAnchor)}</div>` : ''}
        </section>
      `
    };
  }

  if (type === 'hunt') {
    const flag = MARKET_FLAGS[detail.country] || '🌍';
    return {
      title: `${flag} ${detail.name || 'Country Hunt'}`,
      subtitle: `${detail.niche || ''} · ${detail.channelMix || ''}`,
      html: `
        <div class="detail-kv-grid">
          <div class="detail-kv-item"><span class="detail-kv-label">Market</span><span class="detail-kv-val">${escapeHtml(detail.country || 'IN')} (${escapeHtml(detail.currency || 'INR')})</span></div>
          <div class="detail-kv-item"><span class="detail-kv-label">Leads Found</span><span class="detail-kv-val mono">${safeNumber(detail.leadsFound, 0)} / ${safeNumber(detail.dailyTarget, 40)} target</span></div>
          <div class="detail-kv-item"><span class="detail-kv-label">Language</span><span class="detail-kv-val">${escapeHtml(detail.language || 'english')}</span></div>
          <div class="detail-kv-item"><span class="detail-kv-label">Target Plan</span><span class="detail-kv-val">${escapeHtml(detail.targetPlan ? `${detail.targetPlan.name} (${formatMoney(detail.targetPlan.price, detail.targetPlan.currency)})` : detail.targetPlanId || 'Focus')}</span></div>
        </div>
        <section class="detail-section-box">
          <h3 class="detail-section-title">Channel Mix</h3>
          <p style="margin:0; font-size:13px;">${escapeHtml(detail.channelMix || 'Cold Email + Policy-Safe Manual DM Queue')}</p>
        </section>
      `
    };
  }

  if (type === 'plan') {
    return {
      title: `💎 ${detail.name || 'Plan Tier'}`,
      subtitle: `${detail.currency === 'USD' ? 'Global (USD)' : 'India (INR)'} · ${escapeHtml(detail.formattedPrice || formatMoney(detail.price, detail.currency))}`,
      html: `
        <div class="detail-kv-grid">
          <div class="detail-kv-item"><span class="detail-kv-label">Unit Price</span><span class="detail-kv-val">${escapeHtml(formatMoney(detail.price, detail.currency))}</span></div>
          <div class="detail-kv-item"><span class="detail-kv-label">Deals</span><span class="detail-kv-val mono">${safeNumber(detail.dealsCount, 0)}</span></div>
          <div class="detail-kv-item"><span class="detail-kv-label">Booked</span><span class="detail-kv-val">${escapeHtml(formatMoney(detail.booked || 0, detail.currency))}</span></div>
          <div class="detail-kv-item"><span class="detail-kv-label">Collected</span><span class="detail-kv-val">${escapeHtml(formatMoney(detail.collected || 0, detail.currency))}</span></div>
        </div>
        <section class="detail-section-box">
          <h3 class="detail-section-title">Deliverables &amp; Bonuses</h3>
          <p style="margin:0; font-size:13px;">${escapeHtml(detail.deliverables || '')}</p>
          ${detail.bonus ? `<div class="muted"><strong>FREE Bonus:</strong> ${escapeHtml(detail.bonus)}</div>` : ''}
        </section>
      `
    };
  }

  if (type === 'webhook' || type === 'failover') {
    return {
      title: type === 'webhook' ? `⚡ Webhook: ${detail.status || 'EVENT'}` : `↻ Failover: ${detail.event || 'LOG'}`,
      subtitle: detail.at ? new Date(detail.at).toLocaleString() : '',
      html: `
        <div class="detail-kv-grid">
          <div class="detail-kv-item"><span class="detail-kv-label">${type === 'webhook' ? 'Channel' : 'From Inbox'}</span><span class="detail-kv-val">${escapeHtml(type === 'webhook' ? (detail.channel || 'Webhook') : (detail.fromInbox || '—'))}</span></div>
          <div class="detail-kv-item"><span class="detail-kv-label">${type === 'webhook' ? 'Status' : 'To Inbox'}</span><span class="detail-kv-val">${escapeHtml(type === 'webhook' ? (detail.status || 'OK') : (detail.toInbox || '—'))}</span></div>
          ${detail.ip ? `<div class="detail-kv-item"><span class="detail-kv-label">Source IP</span><span class="detail-kv-val mono">${escapeHtml(detail.ip)}</span></div>` : ''}
        </div>
        <section class="detail-section-box">
          <h3 class="detail-section-title">Event Payload Summary</h3>
          <div class="inspector-reader-box">${escapeHtml(detail.summary || detail.detail || 'Recorded event.')}</div>
        </section>
      `
    };
  }

  // 6. KPI / HEALTH MONITOR SUMMARY POP-UP
  const metrics = Array.isArray(detail.metrics) ? detail.metrics : [];
  const rows = Array.isArray(detail.rows) ? detail.rows : [];
  return {
    title: detail.title || 'Metric Breakdown',
    subtitle: detail.subtitle || '',
    html: `
      ${metrics.length > 0 ? `
        <div class="detail-kv-grid">
          ${metrics.map((m) => `<div class="detail-kv-item"><span class="detail-kv-label">${escapeHtml(m.label)}</span><span class="detail-kv-val mono">${escapeHtml(m.value)}</span></div>`).join('')}
        </div>
      ` : ''}
      ${rows.length > 0 ? `
        <section class="detail-section-box">
          <h3 class="detail-section-title">Related Live Records (Click any item to inspect)</h3>
          <div style="display:flex; flex-direction:column; gap:7px;">
            ${rows.map((r) => r.entityType && r.entityId
              ? `<button type="button" class="detail-link-row" data-action="open-detail-modal" data-detail-type="${escapeHtml(r.entityType)}" data-detail-id="${escapeHtml(r.entityId)}"><span>${escapeHtml(r.label)}</span><span class="badge badge-gold">${escapeHtml(r.value)}</span></button>`
              : `<div class="detail-link-row" style="cursor:default;"><span>${escapeHtml(r.label)}</span><span class="badge">${escapeHtml(r.value)}</span></div>`).join('')}
          </div>
        </section>
      ` : ''}
    `
  };
}

