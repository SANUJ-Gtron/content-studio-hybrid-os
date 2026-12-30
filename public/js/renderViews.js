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
  renderEditorialHeroSvg,
  renderInboxHealthChart,
  renderOutreachFunnelChart,
  renderPlanMixDonutChart,
  renderRevenueTrendChart,
  renderVelocityGaugeWidget
} from './charts.js';

const MARKET_FLAGS = { IN: '🇮🇳', US: '🇺🇸', UK: '🇬🇧', UAE: '🇦🇪', EU: '🇪🇺' };

function statusBadgeClass(status) {
  switch (status) {
    case 'Closed Won':
    case 'SENDING NOW':
    case 'ACTIVE':
    case 'RUNNING':
      return 'badge-green';
    case 'Negotiating':
    case 'STANDBY QUEUE':
    case 'Sent':
      return 'badge-amber';
    case 'CAP HIT · COOLDOWN':
    case 'CIRCUIT OPEN':
    case 'PAUSED':
      return 'badge-red';
    default:
      return 'badge-gold';
  }
}

export function renderStatusRibbon(state, ui = {}) {
  const cur = state.settings.activeCurrency || 'INR';
  const isLive = state.settings.appMode === 'live';
  const focus = findPlanOrFocus(state.plans, null, cur);
  const kpis = computeCrmKpis(state);
  const activeInbox = (state.inboxes || []).find((i) => i.status === 'SENDING NOW');
  const reelsLocked = !state.reelsGrowth?.approved;
  const demoExists = hasDemoRecords(state);
  const hotCount = (state.leads || []).filter((l) => l.isHotLead).length;
  const mMode = state.settings?.marketMode || 'AUTO_TIMEZONE';
  const activeMarket = ui.marketWindow?.activeMarket || (cur === 'USD' ? 'GLOBAL_USD' : 'INDIA_UPI');

  return `
    <span class="ribbon-pill">${isLive ? '<strong style="color:var(--emerald);">● LIVE MODE</strong>' : '<strong style="color:var(--amber);">🧪 DRY / TRY</strong>'}</span>
    <button type="button" class="ribbon-pill" style="cursor:pointer;" data-action="cycle-market-mode" title="Click to switch AUTO_TIMEZONE / GLOBAL_USD / INDIA_UPI">
      🌐 Market: <strong>${escapeHtml(mMode === 'AUTO_TIMEZONE' ? `AUTO → ${activeMarket === 'GLOBAL_USD' ? 'Global $' : 'India ₹'}` : mMode)}</strong>
    </button>
    ${hotCount > 0 ? `<button type="button" class="badge badge-red" style="cursor:pointer;" data-tab="manual">🔥 ${hotCount} HOT LEAD${hotCount > 1 ? 'S' : ''}</button>` : ''}
    <span class="ribbon-pill">Focus: <strong>★ ${escapeHtml(focus?.name || 'Starter')} (${escapeHtml(formatMoney(focus?.price || 999, cur))})</strong></span>
    <span class="ribbon-pill">Inbox: <strong>${escapeHtml(activeInbox ? `${activeInbox.label} (${activeInbox.sentToday}/${activeInbox.dailyCap})` : 'All Capped')}</strong></span>
    <span class="ribbon-pill">Sprint: <strong>${kpis.realClosedCount}/${safeNumber(state.settings.weeklySprintGoal, 10)}</strong></span>
    <span class="ribbon-pill">Reels: <strong>${reelsLocked ? 'LOCKED' : 'LIVE'}</strong></span>
    <span class="ribbon-pill">${ui.offlineMode ? 'Sync: <strong>Local</strong>' : 'Sync: <strong>Live ✓</strong>'}</span>
    <button type="button" class="badge badge-gold" style="cursor:pointer;" data-action="jump-setup" data-section="setup-apis-card">🔑 APIs</button>
    <button type="button" class="badge badge-sky" style="cursor:pointer;" data-action="jump-setup" data-section="settings-layout-card">🧩 Layout</button>
    ${demoExists ? '<button type="button" class="badge badge-amber" style="cursor:pointer;" data-action="confirm-clear-demo" id="btn-ribbon-clear-demo">🧹 Clear Demo</button>' : ''}
  `;
}

export function renderHotLeadsBanner(state) {
  const hotLeads = (state.leads || []).filter((l) => l.isHotLead && l.status !== 'Closed Won');
  if (hotLeads.length === 0) return '';
  return `
    <section class="card hot-lead-banner mt-sm" id="hot-leads-pinned-banner" aria-label="Pinned Hot Leads Alert">
      <div class="card-header" style="margin-bottom:8px;">
        <div class="btn-row" style="gap:8px;">
          <span class="badge badge-red">🔥 HOT LEAD ALERT (${hotLeads.length})</span>
          <strong style="color:var(--gold-bright);">Positive Reply / Price or Add-On Inquiry — Ready for Instant Close!</strong>
        </div>
      </div>
      <div style="display:flex; flex-direction:column; gap:8px;">
        ${hotLeads.slice(0, 4).map((lead) => {
          const plan = findPlanOrFocus(state.plans, lead.planId, lead.currency);
          const addons = Array.isArray(lead.customAddons) ? lead.customAddons : [];
          return `
            <div class="inbox-card" style="border-color:rgba(245,158,11,0.45); background:rgba(239,68,68,0.08);">
              <div class="card-header" style="margin-bottom:4px;">
                <div class="btn-row" style="gap:6px;">
                  <strong>${MARKET_FLAGS[lead.market] || '🌍'} ${escapeHtml(lead.name)}</strong>
                  <span class="mono muted">${escapeHtml(lead.handle)}</span>
                  <span class="badge badge-amber">${escapeHtml(lead.hotLeadReason || 'Hot Inquiry')}</span>
                  ${addons.map((a) => `<span class="badge badge-gold">+ ${escapeHtml(a.label)}</span>`).join('')}
                </div>
                <div class="btn-row" style="gap:6px;">
                  <button type="button" class="btn btn-sm btn-gold" data-action="takeover-hot-lead" data-lead-id="${escapeHtml(lead.id)}">🔥 Take Over &amp; Copy Payment Link</button>
                  <button type="button" class="btn btn-sm btn-outline" data-action="open-coach" data-lead-id="${escapeHtml(lead.id)}">🤖 Reply Coach</button>
                  <button type="button" class="btn btn-sm btn-ghost" data-action="toggle-hot-lead" data-lead-id="${escapeHtml(lead.id)}" title="Dismiss hot pin">✓</button>
                </div>
              </div>
              ${lead.lastClientReply ? `<div class="muted" style="font-size:12.5px;">Client said: <em>"${escapeHtml(lead.lastClientReply.slice(0, 140))}"</em> · Target: <strong>${escapeHtml(plan?.name || '')} (${escapeHtml(formatMoney(lead.customUpgradePrice || plan?.price || 999, plan?.currency || lead.currency))})</strong></div>` : ''}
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
    <div class="policy-banner mt-sm" id="live-payment-warning-banner">
      <div>
        <strong>⚠️ LIVE Payment Setup Check:</strong>
        ${warnIn ? `<div>• ${escapeHtml(warnIn)}</div>` : ''}
        ${warnUs ? `<div>• ${escapeHtml(warnUs)}</div>` : ''}
      </div>
      <button type="button" class="btn btn-sm btn-gold" data-action="jump-setup" data-section="setup-apis-card">💳 Configure Payment Links</button>
    </div>
  `;
}

/* ============================================================================
   TAB 0 (FLAGSHIP LANDING): ANIMATED REAL-TIME ANALYTICS DASHBOARD
   ============================================================================ */
export function renderAnalyticsTab(state, ui) {
  const cur = state.settings.activeCurrency || 'INR';
  const isLive = state.settings.appMode === 'live';
  const kpis = computeCrmKpis(state);
  const counts = countGenuineAndDemo(state);
  const layout = normalizeLayoutConfig(state.layoutConfig);
  const visibleWidgets = layout.widgets.filter((w) => w.visible);
  const totalInboxSent = (state.inboxes || []).reduce((s, ib) => s + safeNumber(ib.sentToday, 0), 0);
  const totalInboxCap = (state.inboxes || []).reduce((s, ib) => s + safeNumber(ib.dailyCap, 15), 0);
  const demoExists = hasDemoRecords(state);
  const mMode = state.settings?.marketMode || 'AUTO_TIMEZONE';

  const renderWidgetBody = (widgetId) => {
    switch (widgetId) {
      case 'widget-revenue-trend': return renderRevenueTrendChart(state, cur);
      case 'widget-funnel': return renderOutreachFunnelChart(state);
      case 'widget-plan-mix': return renderPlanMixDonutChart(state);
      case 'widget-inbox-health': return renderInboxHealthChart(state);
      case 'widget-velocity-gauge': return renderVelocityGaugeWidget(state);
      default: return '<div class="empty-chart-note">Widget ready.</div>';
    }
  };

  return `
    ${renderHotLeadsBanner(state)}
    ${renderLivePaymentWarning(state, ui)}
    ${renderQuickStartBar(state, ui)}

    <!-- Luxury Obsidian-Gold Studio Editorial Hero Banner -->
    <section class="studio-hero-banner" aria-label="Content Studio Overview">
      ${renderEditorialHeroSvg()}
      <div style="position:relative; z-index:1; max-width:660px;">
        <div class="btn-row" style="margin-bottom:8px;">
          <span class="badge ${isLive ? 'badge-green' : 'badge-amber'}">${isLive ? '● LIVE PRODUCTION MODE' : '🧪 DRY / TRY MODE (SANDBOX)'}</span>
          <span class="badge badge-gold">Genuine: ${counts.totalGenuine} · Demo: ${counts.totalDemo}</span>
          ${ui.marketWindow?.windowLabel ? `<span class="badge badge-sky">${escapeHtml(ui.marketWindow.windowLabel)}</span>` : ''}
        </div>
        <h2 class="section-title" style="font-size:24px;">V2.2 Full-Funnel AI Sales Suite &amp; Command Center</h2>
        <p class="section-sub">Dual-Market IST Automation (<strong>$99 / $999 Global</strong> · <strong>₹999 / ₹1,499 India UPI</strong>), Pain-Point Preview PDFs, and 1-Click Copy Client Packs.</p>
        <div class="btn-row mt-sm" style="gap:6px;">
          <button type="button" class="btn btn-sm ${mMode === 'AUTO_TIMEZONE' ? 'btn-gold' : 'btn-ghost'}" data-action="set-market-mode" data-market-mode="AUTO_TIMEZONE">🕒 Auto IST</button>
          <button type="button" class="btn btn-sm ${mMode === 'GLOBAL_USD' ? 'btn-gold' : 'btn-ghost'}" data-action="set-market-mode" data-market-mode="GLOBAL_USD">🌍 Global USD ($99/$999)</button>
          <button type="button" class="btn btn-sm ${mMode === 'INDIA_UPI' ? 'btn-gold' : 'btn-ghost'}" data-action="set-market-mode" data-market-mode="INDIA_UPI">🇮🇳 India UPI (₹999/₹1,499)</button>
        </div>
      </div>
      <div class="btn-row" style="position:relative; z-index:1;">
        <button type="button" class="btn btn-gold" data-tab="manual">💬 Open Manual DM Queue</button>
        <button type="button" class="btn btn-outline" data-action="jump-setup" data-section="settings-layout-card">🧩 Customize Layout</button>
        ${demoExists
          ? '<button type="button" class="btn btn-sm btn-ghost" data-action="confirm-clear-demo">🧹 Clear Demo</button>'
          : '<button type="button" class="btn btn-sm btn-ghost" data-action="load-demo-data">✨ Load Demo</button>'}
      </div>
    </section>

    <!-- Live Top KPIs (Strict INR vs USD Separation) -->
    <div class="grid-4">
      <div class="kpi-tile">
        <div class="kpi-label">🇮🇳 India Booked (INR)</div>
        <div class="kpi-value">${escapeHtml(formatMoney(kpis.inr.booked, 'INR'))}</div>
        <div class="kpi-note">Collected: ${escapeHtml(formatMoney(kpis.inr.collected, 'INR'))} · Due: ${escapeHtml(formatMoney(kpis.inr.pending, 'INR'))}</div>
      </div>
      <div class="kpi-tile">
        <div class="kpi-label">🌍 Global Booked (USD)</div>
        <div class="kpi-value">${escapeHtml(formatMoney(kpis.usd.booked, 'USD'))}</div>
        <div class="kpi-note">Collected: ${escapeHtml(formatMoney(kpis.usd.collected, 'USD'))} · FX: ₹${kpis.fxUsdToInr}</div>
      </div>
      <div class="kpi-tile">
        <div class="kpi-label">📬 Active Leads</div>
        <div class="kpi-value is-amber">${(state.leads || []).length}</div>
        <div class="kpi-note">${counts.genuineLeads} genuine · ${counts.demoLeads} demo</div>
      </div>
      <div class="kpi-tile">
        <div class="kpi-label">⚡ Inbox Pool Today</div>
        <div class="kpi-value is-green">${totalInboxSent}/${totalInboxCap}</div>
        <div class="kpi-note">${(state.inboxes || []).length} safe sending IDs</div>
      </div>
    </div>

    <!-- Drag-and-Drop Customizable Analytics Widgets -->
    ${visibleWidgets.length === 0 ? `
      <section class="card mt-lg" style="text-align:center;">
        <p class="muted">All analytics widgets are currently hidden.</p>
        <button type="button" class="btn btn-gold mt-sm" data-action="layout-reset">↺ Restore Default Widgets</button>
      </section>
    ` : `
      <section class="dashboard-grid mt-lg" id="analytics-widget-grid" aria-label="Customizable Analytics Widgets">
        ${visibleWidgets.map((w, idx) => `
          <article
            class="card widget-card ${idx === 0 && visibleWidgets.length % 2 === 1 ? 'widget-wide' : ''}"
            data-widget-id="${escapeHtml(w.id)}"
            data-dnd-group="analytics"
          >
            <div class="card-header">
              <div style="display:flex; align-items:center; gap:8px; min-width:0;">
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
                <button type="button" class="btn btn-sm btn-ghost" style="min-height:32px; padding:2px 8px;" data-action="layout-move-widget" data-widget-id="${escapeHtml(w.id)}" data-dir="up" ${idx === 0 ? 'disabled' : ''} title="Move widget up" aria-label="Move ${escapeHtml(w.title)} up">↑</button>
                <button type="button" class="btn btn-sm btn-ghost" style="min-height:32px; padding:2px 8px;" data-action="layout-move-widget" data-widget-id="${escapeHtml(w.id)}" data-dir="down" ${idx === visibleWidgets.length - 1 ? 'disabled' : ''} title="Move widget down" aria-label="Move ${escapeHtml(w.title)} down">↓</button>
                <button type="button" class="btn btn-sm btn-ghost" style="min-height:32px; padding:2px 8px;" data-action="layout-toggle-widget" data-widget-id="${escapeHtml(w.id)}" data-visible="false" title="Hide widget" aria-label="Hide ${escapeHtml(w.title)}">✕</button>
              </div>
            </div>
            ${renderWidgetBody(w.id)}
          </article>
        `).join('')}
      </section>
    `}
  `;
}

/* ============================================================================
   GUIDED 4-STEP QUICK-START BAR (Visible & Clear — Collapsible Anytime)
   ============================================================================ */
export function renderQuickStartBar(state, ui) {
  if (ui.guideHidden) {
    return `
      <div style="display:flex; justify-content:flex-end; margin-bottom:10px;">
        <button type="button" class="btn btn-sm btn-ghost" data-action="toggle-guide">✨ Show Easy Setup Guide (Emails · APIs · Demo Clear)</button>
      </div>
    `;
  }

  const demoEmails = hasDemoEmails(state);
  const demoData = hasDemoRecords(state);
  const keys = loadLocalApiKeys();
  const hasAnyKey = Boolean(keys.GEMINI_API_KEY || keys.GAS_EMAIL_RELAY_URL || keys.BREVO_API_KEY || keys.RESEND_API_KEY || keys.RAZORPAY_KEY_ID || ui.serverIntegrations?.gemini?.configured || ui.serverIntegrations?.emailRelays?.brevoApi || ui.serverIntegrations?.emailRelays?.gasHttpsRelay);
  const customUpi = Boolean(state.settings?.upiId && state.settings.upiId !== 'contentstudio@upi');

  return `
    <section class="quickstart-bar" aria-label="Easy Setup Guide">
      <div class="quickstart-head">
        <div>
          <h2 class="quickstart-title">⚡ Easy Start Guide — 4 Simple Steps mein Ready Karein</h2>
          <span class="muted">Kisi bhi step par click karein — seedha wahi box khul jayega!</span>
        </div>
        <button type="button" class="btn btn-sm btn-ghost" data-action="toggle-guide">Hide Guide</button>
      </div>
      <div class="quickstart-steps">
        <button type="button" class="qs-step-btn ${!demoEmails ? 'is-done' : ''}" data-action="jump-setup" data-section="setup-emails-card">
          <span class="qs-step-num">${!demoEmails ? '✓' : '1'}</span>
          <span class="qs-step-text">
            <strong>✉️ Apne Emails Daalein</strong>
            <span>${demoEmails ? 'Demo emails hata kar apne lagayein' : 'Aapke emails set hain ✓'}</span>
          </span>
          <span class="badge ${!demoEmails ? 'badge-green' : 'badge-amber'}">${!demoEmails ? 'Done' : 'Edit →'}</span>
        </button>

        <button type="button" class="qs-step-btn ${hasAnyKey ? 'is-done' : ''}" data-action="jump-setup" data-section="setup-apis-card">
          <span class="qs-step-num">${hasAnyKey ? '✓' : '2'}</span>
          <span class="qs-step-text">
            <strong>🔑 API Keys Daalein</strong>
            <span>Gemini AI · Email Relay · Razorpay</span>
          </span>
          <span class="badge ${hasAnyKey ? 'badge-green' : 'badge-gold'}">${hasAnyKey ? 'Added' : 'Open →'}</span>
        </button>

        <button type="button" class="qs-step-btn ${customUpi ? 'is-done' : ''}" data-action="jump-setup" data-section="setup-agency-card">
          <span class="qs-step-num">${customUpi ? '✓' : '3'}</span>
          <span class="qs-step-text">
            <strong>🏢 Naam &amp; UPI Set Karein</strong>
            <span>${escapeHtml(state.settings?.upiId || 'contentstudio@upi')}</span>
          </span>
          <span class="badge ${customUpi ? 'badge-green' : 'badge-gold'}">${customUpi ? 'Done' : 'Edit →'}</span>
        </button>

        <button type="button" class="qs-step-btn ${!demoData ? 'is-done' : ''}" data-action="confirm-clear-demo">
          <span class="qs-step-num">${!demoData ? '✓' : '4'}</span>
          <span class="qs-step-text">
            <strong>🧹 Demo Data Clear Karein</strong>
            <span>${demoData ? 'Sample leads &amp; clients 1 click mein hatayein' : 'Clean live workspace ✓'}</span>
          </span>
          <span class="badge ${!demoData ? 'badge-green' : 'badge-amber'}">${!demoData ? 'Clean' : 'Clear'}</span>
        </button>
      </div>
    </section>
  `;
}

/* ============================================================================
   TAB 1: MANUAL OUTREACH WINDOW + REPLY / AI NEGOTIATION COACH
   ============================================================================ */
export function renderManualTab(state, ui) {
  const rawLeads = state.leads || [];
  // Always pin HOT LEADS at the top of the queue
  const leads = [...rawLeads].sort((a, b) => Number(Boolean(b.isHotLead)) - Number(Boolean(a.isHotLead)));
  const filter = ui.leadFilter || 'All';
  const filtered = filter === 'All'
    ? leads
    : filter === 'Hot'
      ? leads.filter((l) => l.isHotLead)
      : leads.filter((l) => l.status === filter);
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
    ${renderHotLeadsBanner(state)}
    ${renderLivePaymentWarning(state, ui)}
    ${renderQuickStartBar(state, ui)}

    <div class="section-head">
      <div>
        <h2 class="section-title">Daily DM Outreach, Pain-Point Pitches &amp; AI Closer</h2>
        <p class="section-sub">① Brand Observation &amp; Revenue Leaks dekhein → ② <strong>2-Page Preview PDF</strong> &amp; ultra-short DM copy karein → ③ Reply aate hi <strong>AI Coach</strong> ya <strong>🔥 Take Over</strong> se close karein!</p>
      </div>
      <div class="btn-row">
        <button type="button" class="btn btn-outline" data-action="open-fulfillment" data-client-id="">🤖 Build V2.2 Sales Pack</button>
        <button type="button" class="btn btn-gold" data-action="copy-pricing-menu">📋 Copy ${escapeHtml(cur)} Price List</button>
      </div>
    </div>

    <div class="grid-4">
      <div class="kpi-tile">
        <div class="kpi-label">Total Leads</div>
        <div class="kpi-value">${leads.length}</div>
        <div class="kpi-note">${hotCount > 0 ? `🔥 ${hotCount} Hot Lead(s) pinned` : 'Safe manual DM queue'}</div>
      </div>
      <div class="kpi-tile">
        <div class="kpi-label">Messages Sent</div>
        <div class="kpi-value is-amber">${sentOrBeyond}</div>
        <div class="kpi-note">Sent · Talking · Won</div>
      </div>
      <div class="kpi-tile">
        <div class="kpi-label">Closed Won</div>
        <div class="kpi-value is-green">${closedCount}</div>
        <div class="kpi-note">Daily goal: ${safeNumber(state.settings.dailyClientGoal, 20)} clients</div>
      </div>
      <div class="kpi-tile">
        <div class="kpi-label">Main Plan (${escapeHtml(cur)})</div>
        <div class="kpi-value">${escapeHtml(formatMoney(focusPlan?.price || 999, cur))}</div>
        <div class="kpi-note">${escapeHtml(focusPlan?.name || 'Instant Starter')}</div>
      </div>
    </div>

    <!-- Clean Collapsible Add Lead Card -->
    <details class="accordion-card mt-md" ${leads.length === 0 || ui.showAddLeadForm ? 'open' : ''}>
      <summary>
        <span>➕ Naya Client / Prospect Add Karein (Instagram · WhatsApp · LinkedIn · Facebook)</span>
        <span class="badge badge-gold">Click to Open / Close</span>
      </summary>
      <div class="accordion-body">
        <form id="form-add-lead" class="form-grid form-grid-3" novalidate>
          <div class="field">
            <label for="lead-name">Client / Brand Name *</label>
            <input class="input" id="lead-name" name="name" placeholder="e.g. Nayaara Silk" required maxlength="80" />
          </div>
          <div class="field">
            <label for="lead-handle">Instagram ID / WhatsApp No. / LinkedIn *</label>
            <input class="input" id="lead-handle" name="handle" placeholder="@brandhandle ya +91 98..." required maxlength="120" />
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
            <button type="submit" class="btn btn-gold btn-full" id="btn-submit-lead">+ Add Client to Queue</button>
          </div>
        </form>
      </div>
    </details>

    <!-- Status Filter Chips -->
    <div class="chip-row" role="group" aria-label="Filter leads by status">
      ${['All', 'Hot', 'Pending', 'Sent', 'Negotiating', 'Closed Won'].map((st) => `
        <button type="button" class="chip ${filter === st ? 'is-active' : ''}" data-action="filter-leads" data-filter="${escapeHtml(st)}">
          ${st === 'Hot' ? '🔥 Hot' : escapeHtml(st)} (${st === 'All' ? leads.length : st === 'Hot' ? leads.filter((l) => l.isHotLead).length : leads.filter((l) => l.status === st).length})
        </button>
      `).join('')}
    </div>

    <!-- Clean Lead Cards -->
    <div class="lead-list">
      ${filtered.length === 0 ? `
        <div class="card">
          <p class="muted"><strong>Ready for your first genuine live lead</strong> — run a Live Hunt or click <strong>➕ Naya Client / Prospect Add Karein</strong> above.</p>
        </div>
      ` : filtered.map((lead) => {
        const plan = findPlanOrFocus(state.plans, lead.planId, lead.currency);
        const variantIdx = ui.pitchVariants[lead.id] || 0;
        const pitch = buildOutreachPitch({ lead, plan, variantIndex: variantIdx });
        const flag = MARKET_FLAGS[lead.market] || '🌍';
        const brief = lead.painPointBrief || null;
        const addons = Array.isArray(lead.customAddons) ? lead.customAddons : [];
        return `
          <article class="lead-card ${lead.isHotLead ? 'is-hot-lead' : ''}" data-lead-id="${escapeHtml(lead.id)}">
            <div class="lead-top">
              <div class="lead-identity">
                <h3>${lead.isHotLead ? '🔥 ' : ''}${flag} ${escapeHtml(lead.name)}</h3>
                <div class="lead-meta">
                  ${lead.isHotLead ? `<span class="badge badge-red">HOT LEAD · ${escapeHtml(lead.hotLeadReason || 'Active')}</span>` : ''}
                  <span class="badge">${escapeHtml(lead.niche)}</span>
                  <span class="badge badge-sky">${escapeHtml(lead.channel)}</span>
                  <span class="badge ${statusBadgeClass(lead.status)}">${escapeHtml(lead.status)}</span>
                  ${isDemoItem(lead) ? '<span class="badge badge-amber">DEMO</span>' : '<span class="badge badge-green">GENUINE</span>'}
                  ${lead.email ? `<span class="badge badge-gold mono">${escapeHtml(lead.email)}</span>` : ''}
                  ${lead.website ? `<a class="badge badge-sky" href="${escapeHtml(lead.website)}" target="_blank" rel="noopener noreferrer">🌐 Site</a>` : ''}
                  ${addons.map((a) => `<span class="badge badge-gold">+ ${escapeHtml(a.label)}</span>`).join('')}
                </div>
              </div>
              <div class="field" style="min-width: 165px;">
                <select class="inline-select" aria-label="Target plan for ${escapeHtml(lead.name)}" data-action="change-lead-plan" data-lead-id="${escapeHtml(lead.id)}">
                  ${planOptionsHtml(plan?.id)}
                </select>
              </div>
            </div>

            ${brief?.brand_observation ? `
              <div class="pain-brief-box">
                <div><strong>🔍 Brand Observation:</strong> ${escapeHtml(brief.brand_observation)}</div>
                ${Array.isArray(brief.revenue_leaks) && brief.revenue_leaks.length > 0
                  ? `<div class="muted mt-sm"><strong>⚠ Revenue Leaks:</strong> ${brief.revenue_leaks.slice(0, 2).map((lk) => escapeHtml(lk)).join(' · ')}</div>`
                  : ''}
              </div>
            ` : ''}

            <div class="handle-bar">
              <span class="handle-code">${escapeHtml(lead.handle)}</span>
              <button type="button" class="btn btn-sm btn-ghost" data-action="copy-text" data-copy="${escapeHtml(lead.handle)}" data-label="Client ID">📋 Copy ID</button>
              <button type="button" class="btn btn-sm btn-gold" data-action="open-coach" data-lead-id="${escapeHtml(lead.id)}">🤖 Reply / AI Coach</button>
            </div>

            <div class="pitch-box">${escapeHtml(pitch)}</div>

            <div class="btn-row">
              <button type="button" class="btn btn-sm btn-outline" data-action="copy-text" data-copy="${escapeHtml(pitch)}" data-label="DM Pitch Message">📋 Copy DM</button>
              <a class="btn btn-sm btn-outline" href="/api/leads/${escapeHtml(lead.id)}/preview.pdf" target="_blank" rel="noopener noreferrer">📄 2-Page Preview PDF</a>
              <button type="button" class="btn btn-sm btn-ghost" data-action="diagnose-lead" data-lead-id="${escapeHtml(lead.id)}">🔬 Diagnose Leaks</button>
              <button type="button" class="btn btn-sm btn-ghost" data-action="rotate-pitch" data-lead-id="${escapeHtml(lead.id)}">🎲 Swap Text</button>
              ${lead.status === 'Pending' ? `<button type="button" class="btn btn-sm btn-emerald" data-action="mark-sent" data-lead-id="${escapeHtml(lead.id)}">✓ Mark Sent</button>` : ''}
              <button type="button" class="btn btn-sm btn-gold" data-action="takeover-hot-lead" data-lead-id="${escapeHtml(lead.id)}">💳 Copy Pay Link</button>
              ${lead.status !== 'Closed Won' ? `<button type="button" class="btn btn-sm btn-emerald" data-action="deal-won" data-lead-id="${escapeHtml(lead.id)}">🏆 Deal Won</button>` : '<span class="badge badge-green">In CRM ✓</span>'}
              <button type="button" class="btn btn-sm btn-danger" data-action="delete-lead" data-lead-id="${escapeHtml(lead.id)}" title="Delete lead">🗑</button>
            </div>
          </article>
        `;
      }).join('')}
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
  const hasGeminiKey = Boolean(keys.GEMINI_API_KEY);

  const stages = [
    { n: 1, label: '1. Pitch' },
    { n: 2, label: '2. Sample' },
    { n: 3, label: '3. Value' },
    { n: 4, label: '4. Objection' },
    { n: 5, label: '5. Close' }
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
    <div class="helper-hint">Client ka reply paste karein (ya Custom Add-On / Quick Chip dabayein) → AI Closer kabhi mana nahi karta, tailored upgrade quote karta hai aur add-ons ko automatically PDF queue mein save kar deta hai!</div>

    <div class="stage-bar" role="list" aria-label="Negotiation stage">
      ${stages.map((s) => `
        <div class="stage-step ${s.n < stage ? 'is-done' : s.n === stage ? 'is-current' : ''}" role="listitem">${escapeHtml(s.label)}</div>
      `).join('')}
    </div>

    <div class="form-grid">
      <div class="field">
        <label for="coach-plan-select">Client ka Plan</label>
        <select class="select" id="coach-plan-select" data-action="coach-plan-change">${planOptions}</select>
      </div>
      <div class="field">
        <label for="coach-lang-select">Jawab ki Language</label>
        <select class="select" id="coach-lang-select" data-action="coach-lang-change">
          <option value="hinglish" ${lang === 'hinglish' ? 'selected' : ''}>🇮🇳 Hinglish (India)</option>
          <option value="english_us" ${lang === 'english_us' ? 'selected' : ''}>🇺🇸 English (US / Global)</option>
          <option value="english_uk" ${lang === 'english_uk' ? 'selected' : ''}>🇬🇧 British English (UK)</option>
        </select>
      </div>
    </div>

    <div class="mt-md">
      <label class="muted">Common Client Replies &amp; Custom Add-On Upsells (1-Click Test):</label>
      <div class="chip-row mt-sm">
        ${chips.map((c) => `
          <button type="button" class="chip" data-action="coach-chip" data-chip-text="${escapeHtml(c.text)}">${escapeHtml(c.label)}</button>
        `).join('')}
      </div>
    </div>

    <div class="field">
      <label for="coach-client-reply">Client ka Reply Yahan Paste Karein</label>
      <textarea class="textarea" id="coach-client-reply" placeholder="Client ne jo message bheja hai yahan paste karein...">${escapeHtml(ui.coachClientReply ?? lead.lastClientReply ?? '')}</textarea>
    </div>

    <div class="btn-row mt-sm">
      <button type="button" class="btn btn-gold" id="btn-generate-coach" data-action="generate-coach" ${ui.coachLoading ? 'disabled' : ''}>
        ${ui.coachLoading ? 'Reply Ban Raha Hai…' : '⚡ Best Reply Banao'}
      </button>
      <a class="btn btn-outline" href="/api/leads/${escapeHtml(lead.id)}/preview.pdf" target="_blank" rel="noopener noreferrer">📄 2-Page Preview PDF</a>
      <button type="button" class="btn btn-emerald" id="btn-coach-deal-won" data-action="deal-won" data-lead-id="${escapeHtml(lead.id)}">🏆 Deal Won → Push to CRM</button>
    </div>
    <p class="muted mt-sm">${hasGeminiKey ? '✨ Live Gemini API active hai.' : '⚡ Built-in Free AI active hai (Live Gemini key Settings mein daal sakte hain).'}</p>

    ${ui.coachResult ? `
      <div class="coach-output-box" id="coach-output-box">
        <div class="card-header" style="margin-bottom:6px;">
          <div class="btn-row">
            <span class="badge badge-gold">${ui.coachResult.source === 'live_gemini' ? '✨ Live Gemini' : '⚡ Built-In AI'}</span>
            <span class="badge badge-green">${safeNumber(ui.coachResult.wordCount, 0)} words (&lt;90 ✓)</span>
            <span class="badge badge-sky">Intent: ${escapeHtml(ui.coachResult.intent || 'closer')}</span>
            ${ui.coachResult.isHotLead ? '<span class="badge badge-red">🔥 PINNED HOT LEAD</span>' : ''}
            ${ui.coachResult.suggestedUpgradePrice ? `<span class="badge badge-gold">Upsell Quote: ${escapeHtml(formatMoney(ui.coachResult.suggestedUpgradePrice, plan.currency))}</span>` : ''}
          </div>
          <button type="button" class="btn btn-sm btn-gold" data-action="copy-text" data-copy="${escapeHtml(ui.coachResult.reply)}" data-label="AI Coach Reply">📋 Copy Reply</button>
        </div>
        ${(ui.coachResult.customAddons || []).length > 0 ? `
          <div class="btn-row mb-sm" style="margin-bottom:8px;">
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
   MODAL: DEDICATED 7. SERVICE FULFILLMENT AI AGENT (V2.2 Full-Funnel Suite + Luxury PDF)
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
    <div class="helper-hint">100% Autonomous AI Fulfillment: Customer brief paste karein → <strong>AI Agent #7</strong> Reels Scripts, Captions, Carousels, Paid Ads, DM Playbook, CRO Copy, Flash Sale Flows &amp; Custom Add-Ons ready karke <strong>Luxury Copy-Paste PDF + 1-Click Copy View</strong> banata hai!</div>

    <form id="form-fulfill-services" class="form-grid" novalidate>
      <div class="field">
        <label for="fulfill-client-name">Client / Brand Name *</label>
        <input class="input" id="fulfill-client-name" name="clientName" value="${escapeHtml(clientName)}" placeholder="e.g. Zari Craft Studio" required />
      </div>
      <div class="field">
        <label for="fulfill-niche">Business / Niche</label>
        <input class="input" id="fulfill-niche" name="niche" value="${escapeHtml(niche)}" placeholder="e.g. Ethnic Wear, Skincare" />
      </div>
      <div class="field">
        <label for="fulfill-plan">Client ka Plan</label>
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
        <label for="fulfill-brief">Customer ka Description / Brief Yahan Paste Karein *</label>
        <textarea class="textarea" id="fulfill-brief" name="clientBrief" rows="4" required placeholder="Client ke products, price range, USP, offers aur delivery details likhein...">${escapeHtml(clientBrief)}</textarea>
      </div>
      <div class="btn-row" style="grid-column: 1 / -1;">
        <button type="submit" class="btn btn-gold" id="btn-run-fulfillment" ${ui.fulfillmentLoading ? 'disabled' : ''}>
          ${ui.fulfillmentLoading ? 'V2.2 Full-Funnel Pack Ban Raha Hai…' : '🤖 Generate Full V2.2 Sales Pack'}
        </button>
        ${client && pkg ? `<button type="button" class="btn btn-emerald" data-action="mark-delivered-100" data-client-id="${escapeHtml(client.id)}">✓ Mark 100% Delivered</button>` : ''}
      </div>
    </form>

    ${pkg ? `
      <div class="coach-output-box mt-md" id="fulfillment-output">
        <div class="card-header">
          <div class="btn-row">
            <span class="badge badge-green">✓ V2.2 Sales Pack Ready</span>
            <span class="badge badge-gold">${pkg.counts.reelsScripts || pkg.counts.captionsAndHooks} Reels · ${pkg.counts.paidAds || 0} Ads · ${pkg.counts.dmScripts || pkg.counts.salesScripts} DM Scripts · ${pkg.counts.croDescriptions || pkg.counts.descriptions} CRO${pkg.counts.customAddonsCount ? ` · +${pkg.counts.customAddonsCount} Add-Ons` : ''}</span>
          </div>
          <div class="btn-row">
            ${client ? `<a class="btn btn-sm btn-gold" href="/api/crm/${escapeHtml(client.id)}/pack.pdf" target="_blank" rel="noopener noreferrer">📄 Download Luxury PDF</a>` : ''}
            ${client ? `<a class="btn btn-sm btn-emerald" href="/api/crm/${escapeHtml(client.id)}/copy-view" target="_blank" rel="noopener noreferrer">📋 Open 1-Click Copy View</a>` : ''}
            <button type="button" class="btn btn-sm btn-outline" data-action="copy-fulfillment-pack">📋 Copy Text</button>
            <button type="button" class="btn btn-sm btn-ghost" data-action="download-fulfillment-pack">⬇ .md</button>
          </div>
        </div>

        ${v?.reelsScripts?.length ? `
          <details open class="mt-sm">
            <summary style="cursor:pointer; font-weight:700; color:var(--gold-bright);">01. Viral Reels / Shorts Sales Scripts (${v.reelsScripts.length})</summary>
            <ol class="mt-sm" style="padding-left:20px; font-size:13px; color:var(--text-secondary);">
              ${v.reelsScripts.slice(0, 6).map((r) => `<li style="margin-bottom:8px;"><strong>${escapeHtml(r.id)} (${escapeHtml(r.angle)}):</strong> Hook: ${escapeHtml(r.hook0to3s)} | CTA: ${escapeHtml(r.cta)}</li>`).join('')}
            </ol>
          </details>
        ` : ''}

        ${v?.paidAds?.length ? `
          <details class="mt-sm">
            <summary style="cursor:pointer; font-weight:700; color:var(--gold-bright);">02. Direct-Response Paid Ads Vault (${v.paidAds.length})</summary>
            <ol class="mt-sm" style="padding-left:20px; font-size:13px; color:var(--text-secondary);">
              ${v.paidAds.slice(0, 5).map((ad) => `<li style="margin-bottom:8px;"><strong>${escapeHtml(ad.id)} [${escapeHtml(ad.framework)}]:</strong> ${escapeHtml(ad.headline)} — ${escapeHtml(ad.primaryText)}</li>`).join('')}
            </ol>
          </details>
        ` : ''}

        <details class="mt-sm">
          <summary style="cursor:pointer; font-weight:700; color:var(--gold-bright);">03. WhatsApp / DM Sales-Closing Playbook (${pkg.deliverables.salesScripts.length})</summary>
          <ol class="mt-sm" style="padding-left:20px; font-size:13px; color:var(--text-secondary);">
            ${pkg.deliverables.salesScripts.slice(0, 8).map((s) => `<li style="margin-bottom:6px;">${escapeHtml(s)}</li>`).join('')}
          </ol>
        </details>

        <details class="mt-sm">
          <summary style="cursor:pointer; font-weight:700; color:var(--gold-bright);">04. CRO Product Descriptions (${pkg.deliverables.descriptions.length}) &amp; Hashtags (${pkg.deliverables.hashtags.length})</summary>
          <ol class="mt-sm" style="padding-left:20px; font-size:13px; color:var(--text-secondary);">
            ${pkg.deliverables.descriptions.slice(0, 6).map((d) => `<li style="margin-bottom:6px;">${escapeHtml(d)}</li>`).join('')}
          </ol>
          <div class="pitch-box mt-sm">${escapeHtml(pkg.deliverables.hashtags.join(' '))}</div>
        </details>

        ${v?.customAddonsSections?.length ? `
          <details open class="mt-sm">
            <summary style="cursor:pointer; font-weight:700; color:var(--emerald);">05. Custom Add-On Deliverables (${pkg.counts.customAddonsCount})</summary>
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
   TAB 2: GLOBAL AI & MULTI-HUNT (CLEAN & ORGANIZED)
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
    ${renderQuickStartBar(state, ui)}

    <div class="section-head">
      <div>
        <h2 class="section-title">Live Internet Lead Hunter &amp; 7 Autonomous AI Agents</h2>
        <p class="section-sub">Real businesses dhoondhta hai (Serper Google / Tavily / OpenStreetMap) → Public Emails sidha <strong>Auto Cold Email Queue</strong> mein + IG/WA/LinkedIn handles sidha <strong>Manual DM Queue</strong> mein!</p>
      </div>
      <div class="btn-row">
        <button type="button" class="btn btn-gold" data-action="launch-hunt" data-hunt-id="ALL">🚀 Hunt Leads Now</button>
      </div>
    </div>

    <!-- HERO CARD 1: REAL LIVE INTERNET BUSINESS LEAD HUNTER -->
    <section class="card card-gold" id="live-lead-hunter-card">
      <div class="card-header">
        <div>
          <h3 class="card-title">🔍 REAL Live Business Lead Hunter &amp; Auto Channel Router</h3>
          <p class="section-sub">Public business websites inspect karke real business emails, Instagram handles aur WhatsApp numbers nikalta hai (100% policy-safe, zero fake demo leads!)</p>
        </div>
        <span class="badge ${ui.serverIntegrations?.leadSearch?.serperConfigured ? 'badge-green' : 'badge-amber'}">
          ${ui.serverIntegrations?.leadSearch?.serperConfigured ? 'Serper Google LIVE ✓' : 'Free OSM/Web Ready · Add Serper for 10x'}
        </span>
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
          <input class="input" id="live-hunt-niche" name="niche" value="D2C Skincare &amp; Ethnic Boutiques" placeholder="e.g. Skincare, Jewellery, Ethnic Wear, Candles" />
        </div>
        <div class="field">
          <label for="live-hunt-max">Max Businesses (1–15)</label>
          <input class="input" id="live-hunt-max" name="maxLeads" type="number" min="1" max="15" value="6" />
        </div>
        <div class="field" style="grid-column: 1 / -1;">
          <label for="live-hunt-query">Custom Search Query (Optional — blank chhodein toh Market Analyst Agent khud smart query banata hai)</label>
          <input class="input" id="live-hunt-query" name="customQuery" placeholder='e.g. "ayurvedic skincare" India online store "contact"' />
        </div>
        <div class="btn-row" style="grid-column: 1 / -1;">
          <button type="submit" class="btn btn-gold" id="btn-run-live-hunt" ${ui.liveHuntLoading ? 'disabled' : ''}>
            ${ui.liveHuntLoading ? '🔍 Searching Real Businesses Live…' : '🔍 Hunt Real Businesses Live & Auto-Route'}
          </button>
          <button type="button" class="btn btn-outline" data-action="open-fulfillment" data-client-id="">🤖 Agent #7 Work Builder</button>
        </div>
      </form>
      ${ui.lastLiveHuntResult ? `
        <div class="pitch-box mt-sm" id="live-hunt-result-box">
          <strong>${ui.lastLiveHuntResult.totalDiscovered > 0 ? '✅ REAL LEADS DISCOVERED:' : 'ℹ️ HUNT STATUS:'}</strong>
          ${escapeHtml(ui.lastLiveHuntResult.hint || '')}
          <div class="muted mt-sm">Providers: ${escapeHtml((ui.lastLiveHuntResult.providersTried || []).join(', '))} · Query: <code>${escapeHtml(ui.lastLiveHuntResult.query || '')}</code></div>
          ${(ui.lastLiveHuntResult.discoveredBusinesses || []).length > 0 ? `
            <div class="log-list mt-sm" style="max-height:180px;">
              ${ui.lastLiveHuntResult.discoveredBusinesses.map((b) => `
                <div class="log-item">
                  <strong>${escapeHtml(b.name)}</strong> (${escapeHtml(b.niche)})
                  ${b.email ? `· 📧 <code>${escapeHtml(b.email)}</code>` : ''}
                  ${b.instagram ? `· 📸 <code>${escapeHtml(b.instagram)}</code>` : ''}
                  ${b.whatsapp ? `· 💬 <code>${escapeHtml(b.whatsapp)}</code>` : ''}
                  · <span class="badge badge-green">${escapeHtml((b.routedTo || []).join(' + '))}</span>
                </div>
              `).join('')}
            </div>
          ` : ''}
        </div>
      ` : ''}
    </section>

    <!-- PARALLEL COUNTRY HUNTS -->
    <section class="card mt-md">
      <div class="card-header">
        <h3 class="card-title">🌍 Country-Wise Lead Hunts (India · USA · UK · UAE)</h3>
        <span class="badge badge-gold">${(state.parallelHunts || []).length} Active</span>
      </div>
      <div class="grid-2">
        ${(state.parallelHunts || []).map((h) => {
          const p = findPlanOrFocus(state.plans, h.targetPlanId, h.currency);
          return `
            <div class="inbox-card">
              <div class="card-header" style="margin-bottom:2px;">
                <strong>${MARKET_FLAGS[h.country] || '🌍'} ${escapeHtml(h.name)}</strong>
                <span class="badge badge-green">${escapeHtml(formatMoney(p?.price || 99, p?.currency || h.currency))}</span>
              </div>
              <div class="muted">${escapeHtml(h.niche)}</div>
              <div class="btn-row">
                <span class="badge">Found: ${safeNumber(h.leadsFound, 0)}</span>
                ${h.britishEnglish ? '<span class="badge badge-gold">UK British EN ✓</span>' : ''}
                <button type="button" class="btn btn-sm btn-outline" data-action="launch-hunt" data-hunt-id="${escapeHtml(h.id)}">🎯 Hunt +1 Lead</button>
              </div>
            </div>
          `;
        }).join('')}
      </div>
    </section>

    <!-- CLEAN COLLAPSIBLE SECTIONS (Zero clutter!) -->
    <details class="accordion-card mt-md" open>
      <summary>
        <span>🧠 Layer 1 Strategy Brain (${escapeHtml(dir.id || 'DIR-001')}) → 7 Execution Agents</span>
        <span class="badge badge-green">All 7 Synced</span>
      </summary>
      <div class="accordion-body">
        <div class="btn-row" style="justify-content:space-between; margin-bottom:12px;">
          <span class="muted">Strategy Team naya plan/angle set karke sabhi 7 agents ko ek saath update karti hai.</span>
          <div class="btn-row">
            <select class="inline-select" id="broadcast-market-select" aria-label="Broadcast focus market">
              <option value="ALL">🌍 All Markets</option>
              <option value="IN">🇮🇳 India Focus</option>
              <option value="US">🇺🇸 USA Focus</option>
              <option value="UK">🇬🇧 UK British EN Focus</option>
              <option value="UAE">🇦🇪 UAE Luxury Focus</option>
            </select>
            <button type="button" class="btn btn-sm btn-gold" id="btn-broadcast-directive" data-action="broadcast-directive">📡 Update All Agents</button>
          </div>
        </div>
        <div class="pitch-box" style="margin-bottom:12px;">
          <strong>Active Strategy (${escapeHtml(dir.id)}):</strong> ${escapeHtml(dir.pricingAnchor)}<br/>
          <span class="muted">Quality Rule: ${escapeHtml(dir.qualitySpec)}</span>
        </div>
        <div class="grid-3">
          ${(state.executionAgents || []).map((a) => `
            <article class="inbox-card">
              <div class="card-header" style="margin-bottom:2px;">
                <strong style="font-size:13.5px;">${escapeHtml(a.name)}</strong>
                <span class="badge ${statusBadgeClass(a.status)}">${escapeHtml(a.status)}</span>
              </div>
              <div class="muted">${escapeHtml(a.outputSummary)}</div>
              <div class="btn-row">
                <span class="badge badge-gold">${escapeHtml(a.syncedDirectiveId)}</span>
                <span class="badge">Runs: ${safeNumber(a.runsToday, 0)}</span>
                <button type="button" class="btn btn-sm btn-outline" data-action="run-agent" data-agent-id="${escapeHtml(a.id)}">▶ Run</button>
                <button type="button" class="btn btn-sm btn-ghost" data-action="toggle-agent" data-agent-id="${escapeHtml(a.id)}">${a.status === 'ACTIVE' ? 'Pause' : 'Resume'}</button>
              </div>
            </article>
          `).join('')}
        </div>
      </div>
    </details>

    <details class="accordion-card">
      <summary>
        <span>📊 20 Clients/Day Calculator &amp; Website Contact Email Finder</span>
        <span class="badge badge-gold">${calc.requiredSafeInboxes} Safe Inboxes Needed</span>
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
          <h4 class="card-title" style="font-size:14px;">Website se Contact Email Nikalein (Safe Extractor)</h4>
          <p class="muted mt-sm">Kisi bhi brand ki website URL daalein — public business email nikal aayega.</p>
          <form id="form-extract-email" class="mt-sm" novalidate>
            <div class="field">
              <label for="extract-url-input">Brand Website URL</label>
              <input class="input" id="extract-url-input" name="url" type="url" placeholder="https://brand-website.com" required />
            </div>
            <button type="submit" class="btn btn-gold mt-sm">🔍 Find Contact Email</button>
          </form>
          ${ui.extractEmailResult ? `<div class="pitch-box mt-sm">${escapeHtml(ui.extractEmailResult)}</div>` : ''}
        </div>
      </div>
    </details>

    <details class="accordion-card">
      <summary>
        <span>⭐ Weekly 10-Client Sprint (${kpis.realClosedCount}/${sprintGoal}) &amp; Real Reviews</span>
        <span class="badge ${realReviews.length > 0 ? 'badge-green' : 'badge-amber'}">${realReviews.length > 0 ? `${avgRating}★ Verified` : 'Add Real Reviews'}</span>
      </summary>
      <div class="accordion-body grid-2">
        <div>
          <div class="progress-track"><div class="progress-fill is-green" style="width:${sprintPct}%"></div></div>
          <p class="kpi-note mt-sm">${sprintPct}% complete (${kpis.realClosedCount} real closed deals).</p>
          <div class="pitch-box mt-sm">${escapeHtml(trustLine)}</div>
          <button type="button" class="btn btn-gold mt-sm" data-action="copy-text" data-copy="${escapeHtml(trustLine)}" data-label="Trust Proof Line">📋 Copy Proof Line</button>
        </div>
        <div>
          <form id="form-add-review" class="form-grid" novalidate>
            <div class="field"><label for="rev-client">Client Name *</label><input class="input" id="rev-client" name="clientName" placeholder="e.g. Meera Jewels" required /></div>
            <div class="field"><label for="rev-rating">Rating</label><select class="select" id="rev-rating" name="rating"><option value="5">★★★★★ (5)</option><option value="4">★★★★ (4)</option></select></div>
            <div class="field" style="grid-column:1 / -1;"><label for="rev-quote">Real Feedback *</label><input class="input" id="rev-quote" name="quote" placeholder="Client ka real review..." required /></div>
            <button type="submit" class="btn btn-outline">+ Save Real Review</button>
          </form>
          <div class="log-list mt-sm">
            ${reviews.map((r) => `
              <div class="log-item">
                <div class="card-header" style="margin-bottom:2px;">
                  <strong>${escapeHtml(r.clientName)} (${'★'.repeat(safeNumber(r.rating, 5, { min: 1, max: 5 }))})</strong>
                  <div class="btn-row">
                    ${r.isSample ? '<span class="badge badge-amber">[SAMPLE]</span>' : '<span class="badge badge-green">VERIFIED</span>'}
                    <button type="button" class="btn btn-sm btn-danger" style="min-height:30px; padding:2px 8px;" data-action="delete-review" data-review-id="${escapeHtml(r.id)}">✕</button>
                  </div>
                </div>
                <div>${escapeHtml(r.quote)}</div>
              </div>
            `).join('')}
          </div>
        </div>
      </div>
    </details>
  `;
}

/* ============================================================================
   TAB 3: API AUTOMATION — SUPER-CLEAR EMAIL CHANGER + AUTO-FAILOVER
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
  const origin = typeof window !== 'undefined' && window.location.origin !== 'null'
    ? window.location.origin
    : 'https://your-content-studio.onrender.com';

  const inboxErrors = inboxes.filter((ib) => ib.lastError);
  const outboxErrors = outbox.filter((o) => o.lastError);
  const latestRelayErr = inboxErrors[0]?.lastError || outboxErrors[0]?.lastError || '';

  return `
    ${renderQuickStartBar(state, ui)}

    <div class="section-head">
      <div>
        <h2 class="section-title">Live Pain-Point Cold Email Engine &amp; 24/7 Auto-Pilot</h2>
        <p class="section-sub">Har cold email mein <strong>Pain-Point Diagnosis + Attached 2-Page Custom Brand Preview PDF</strong> jaata hai + <strong>+6h / +18h / +30h Value-Add Follow-Ups</strong>!</p>
      </div>
      <div class="btn-row">
        <button type="button" class="btn btn-gold" data-action="jump-setup" data-section="setup-emails-card">✏️ Bulk Replace Demo Emails</button>
        <button type="button" class="btn btn-outline" data-action="jump-setup" data-section="setup-apis-card">🔑 Enter API Keys</button>
      </div>
    </div>

    <div class="policy-banner ${isLive ? 'is-unlocked' : ''}">
      <div>
        ${isLive
          ? `<strong>● LIVE MODE ACTIVE:</strong> Real configured relays armed · <strong>${totalReadyToEmail}</strong> real prospect email(s) ready · Auto-Pilot: <strong>${ap.enabled ? 'ON ●' : 'PAUSED'}</strong>${ui.marketWindow?.windowLabel ? ` · ${escapeHtml(ui.marketWindow.windowLabel)}` : ''}.`
          : '<strong>🧪 DRY / TRY MODE (Safe Sandbox):</strong> All email batches and webhook tests run safely in local dry-run simulation — ZERO real outbound emails or live payments are triggered.'}
      </div>
      <button type="button" class="btn btn-sm ${isLive ? 'btn-ghost' : 'btn-emerald'}" data-action="toggle-app-mode">
        ${isLive ? 'Switch to Dry / Try Mode' : 'Switch to ● LIVE Mode'}
      </button>
    </div>

    ${(latestRelayErr || (isLive && totalReadyToEmail > 0 && safeNumber(ap.totalAutoSent, 0) === 0)) ? `
      <div class="policy-banner" id="relay-diagnostic-banner" style="border-color:rgba(239,68,68,0.55); background:rgba(239,68,68,0.1);">
        <div>
          <strong>⚠️ Email Relay Diagnostic:</strong>
          ${latestRelayErr
            ? `<span>Last relay response: <code>${escapeHtml(latestRelayErr)}</code> — Brevo use karne par aapke sabhi <code>DEFAULT_SENDER_EMAILS</code> Brevo → Senders &amp; IP mein <strong>Verified</strong> hone chahiye (ya free Gmail Apps Script Relay URL add karein).</span>`
            : `<span><strong>${totalReadyToEmail}</strong> real email(s) pending hain par abhi tak 0 send hue — niche <strong>"Send 1 Real Test Email"</strong> click karke exact Brevo/Relay status check karein!</span>`}
        </div>
      </div>
    ` : ''}

    ${demoEmailsActive ? `
      <div class="policy-banner">
        <div><strong>Demo Emails Abhi Dikhe Rahe Hain:</strong> Niche kisi bhi demo inbox ko delete karein ya apna real email save karein (demo <code>@contentstudio-global.com</code> emails Brevo reject kar dega!).</div>
      </div>
    ` : ''}

    <!-- ======================================================================
         LIVE COLD EMAIL CONTROL CENTER: TEST EMAIL · PROSPECT QUEUE · AUTO-PILOT
         ====================================================================== -->
    <section class="grid-2" id="live-email-control-center">
      <!-- 1. 1-Click Live Test Email Diagnostic -->
      <article class="card card-gold">
        <div class="card-header">
          <h3 class="card-title">🧪 Step 1: Send 1 Real Test Email (Verify Relay)</h3>
          <span class="badge badge-gold">Instant Check</span>
        </div>
        <p class="muted">Apna personal email daal kar 1 real test email bhejein — turant dikhega ki <strong>Gmail Apps Script</strong> ya <strong>Brevo API</strong> live deliver kar raha hai ya koi exact error aa raha hai.</p>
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
              ${ui.testEmailLoading ? 'Sending Real Test Email…' : '📨 Send 1 Real Test Email Now'}
            </button>
          </div>
        </form>
        ${ui.lastTestEmailResult ? `
          <div class="pitch-box mt-sm" style="border-color:${ui.lastTestEmailResult.ok ? 'var(--emerald)' : 'var(--crimson)'};">
            <strong>${ui.lastTestEmailResult.ok ? '✅ LIVE DELIVERED!' : '❌ RELAY ERROR:'}</strong> ${escapeHtml(ui.lastTestEmailResult.message)}
          </div>
        ` : ''}
      </article>

      <!-- 2. True 24/7 Full Autonomous Auto-Pilot Scheduler + Keep-Alive Cron URL -->
      <article class="card">
        <div class="card-header">
          <h3 class="card-title">🤖 Step 3: 24/7 Autonomous Auto-Pilot</h3>
          <span class="badge ${ap.enabled && isLive ? 'badge-green' : 'badge-amber'}" id="autopilot-status-badge">
            ${ap.enabled && isLive ? '● AUTO-PILOT RUNNING' : ap.enabled ? 'ARMED (Switch to LIVE)' : 'PAUSED'}
          </span>
        </div>
        <p class="muted">${escapeHtml(ap.lastRunSummary || 'Automatically hunts real businesses, sends cold emails with failover, follows up on Day 2/4/7, and replies with 50% Advance links.')}</p>
        <form id="form-autopilot-config" class="form-grid form-grid-3 mt-sm" novalidate>
          <div class="field">
            <label for="ap-enabled">Master Auto-Pilot</label>
            <select class="select" id="ap-enabled" name="enabled">
              <option value="true" ${ap.enabled ? 'selected' : ''}>● ON (24/7 Automated)</option>
              <option value="false" ${!ap.enabled ? 'selected' : ''}>Paused (Manual)</option>
            </select>
          </div>
          <div class="field">
            <label for="ap-batch">Emails / Run (1–15)</label>
            <input class="input" id="ap-batch" name="batchSizePerRun" type="number" min="1" max="15" value="${safeNumber(ap.batchSizePerRun, 3)}" />
          </div>
          <div class="field">
            <label for="ap-interval">Every (Minutes)</label>
            <input class="input" id="ap-interval" name="intervalMinutes" type="number" min="5" max="180" value="${safeNumber(ap.intervalMinutes, 15)}" />
          </div>
          <div class="field">
            <label for="ap-autohunt">Auto-Hunt Real Leads</label>
            <select class="select" id="ap-autohunt" name="autoHuntEnabled">
              <option value="true" ${ap.autoHuntEnabled !== false ? 'selected' : ''}>ON (Refill Queue)</option>
              <option value="false" ${ap.autoHuntEnabled === false ? 'selected' : ''}>OFF</option>
            </select>
          </div>
          <div class="field">
            <label for="ap-followup">Day 2/4/7 Follow-Ups</label>
            <select class="select" id="ap-followup" name="autoFollowUpEnabled">
              <option value="true" ${ap.autoFollowUpEnabled !== false ? 'selected' : ''}>ON (Auto Nudge)</option>
              <option value="false" ${ap.autoFollowUpEnabled === false ? 'selected' : ''}>OFF</option>
            </select>
          </div>
          <div class="field">
            <label for="ap-autoreply">AI Closer Auto-Reply</label>
            <select class="select" id="ap-autoreply" name="autoReplyEnabled">
              <option value="true" ${ap.autoReplyEnabled !== false ? 'selected' : ''}>ON (+ 50% Adv Link)</option>
              <option value="false" ${ap.autoReplyEnabled === false ? 'selected' : ''}>Draft Only</option>
            </select>
          </div>
          <div class="btn-row" style="grid-column:1 / -1;">
            <button type="submit" class="btn btn-gold">💾 Save Auto-Pilot</button>
            <button type="button" class="btn btn-emerald" id="btn-run-autopilot-now" data-action="run-autopilot-now">▶ Run Full Cycle</button>
            <button type="button" class="btn btn-outline" data-action="run-followups-now">📨 Send Due Follow-Ups</button>
            <span class="badge">Hunted: ${safeNumber(ap.totalAutoHunted, 0)} · Sent: ${safeNumber(ap.totalAutoSent, 0)} · FU: ${safeNumber(ap.totalFollowUpsSent, 0)}</span>
          </div>
        </form>
        <div class="helper-hint mt-sm">
          <strong>24/7 Keep-Alive Cron URL (cron-job.org every 10–15 min):</strong>
          <div class="btn-row mt-sm">
            <code class="mono" style="font-size:11.5px; word-break:break-all;">${escapeHtml(origin)}/api/cron/tick</code>
            <button type="button" class="btn btn-sm btn-outline" data-action="copy-text" data-copy="${escapeHtml(origin)}/api/cron/tick" data-label="Cron Keep-Alive URL">📋 Copy Cron</button>
            <button type="button" class="btn btn-sm btn-ghost" data-action="copy-text" data-copy="${escapeHtml(origin)}/webhook/email-reply" data-label="Inbound Email Reply Webhook">📋 Copy Reply Webhook</button>
          </div>
        </div>
      </article>
    </section>

    <!-- ======================================================================
         STEP 2: REAL PROSPECT EMAIL QUEUE (LIVE RECIPIENTS)
         ====================================================================== -->
    <section class="card mt-md" id="live-recipient-queue-card">
      <div class="card-header">
        <div>
          <h3 class="card-title">📬 Step 2: Real Prospect Email Queue (Pending: ${pendingOutbox.length} · Sent: ${sentOutbox.length}${pendingLeadEmails > 0 ? ` · +${pendingLeadEmails} from Leads` : ''})</h3>
          <span class="muted">LIVE MODE sirf yahan queued real prospect emails par bhejta hai (kabhi fake demo addresses par nahi bhejta!)</span>
        </div>
        <div class="btn-row">
          ${sentOutbox.length > 0 ? '<button type="button" class="btn btn-sm btn-ghost" data-action="clear-sent-recipients">🧹 Clear Sent</button>' : ''}
        </div>
      </div>

      <div class="grid-2">
        <form id="form-add-recipients" class="inbox-card" novalidate>
          <strong style="color:var(--gold-bright);">Paste Real Prospect Emails (1 per line)</strong>
          <div class="field">
            <label for="recipients-textarea">Format: <code>email@brand.com</code> ya <code>Brand Name, email@brand.com, Skincare, IN</code></label>
            <textarea class="textarea mono" id="recipients-textarea" name="emailsText" rows="4" placeholder="Aarav Silk, hello@aaravsilk.in, Ethnic Wear, IN&#10;founder@shopifybrand.com"></textarea>
          </div>
          <div class="form-grid">
            <div class="field">
              <label for="rec-niche">Default Niche</label>
              <input class="input" id="rec-niche" name="niche" value="D2C Brand" />
            </div>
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
          <strong style="color:var(--gold-bright);">Queued Prospects (${outbox.length})</strong>
          <div class="log-list" style="max-height:240px;">
            ${outbox.length === 0 ? `
              <div class="muted">Abhi koi real prospect email queued nahi hai. Left box mein client emails paste karke <strong>+ Queue Real Prospect Emails</strong> dabayein!</div>
            ` : outbox.slice(0, 30).map((r) => `
              <div class="log-item" style="display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:6px;">
                <div style="min-width:0; flex:1;">
                  <strong>${escapeHtml(r.name)}</strong> <span class="mono">${escapeHtml(r.email)}</span>
                  <div class="muted">${escapeHtml(r.niche)} · ${escapeHtml(r.market)}${r.sentFrom ? ` · Sent from ${escapeHtml(r.sentFrom)} (${escapeHtml(r.transport)})` : ''}${r.lastError ? ` · ⚠ ${escapeHtml(r.lastError)}` : ''}</div>
                </div>
                <div style="display:flex; align-items:center; gap:6px;">
                  <span class="badge ${r.status === 'Sent' ? 'badge-green' : 'badge-amber'}">${escapeHtml(r.status)}</span>
                  <button type="button" class="btn btn-sm btn-danger" style="min-height:30px; padding:2px 8px;" data-action="delete-recipient" data-recipient-id="${escapeHtml(r.id)}">✕</button>
                </div>
              </div>
            `).join('')}
          </div>
        </div>
      </div>
    </section>

    <!-- MULTI-INBOX ROTATION CARDS WITH OBVIOUS SAVE & DELETE BUTTONS -->
    <section class="card mt-md">
      <div class="card-header">
        <div>
          <h3 class="card-title">Sending Inboxes (${inboxes.length}) · Daily Capacity: ${totalSent} / ${totalCap}</h3>
          <span class="muted">Har box mein apna email badlein aur <strong>Save</strong> dabayein</span>
        </div>
        <div class="btn-row">
          <select class="inline-select" id="batch-size-select" data-action="set-batch-size" aria-label="Email batch size">
            ${[1, 3, 6, 10, 15, 25].map((n) => `<option value="${n}" ${safeNumber(ui.emailBatchSize, 6) === n ? 'selected' : ''}>${isLive ? 'Live Batch' : 'Sandbox Batch'}: ${n} emails</option>`).join('')}
          </select>
          <button type="button" class="btn btn-sm btn-emerald" id="btn-fire-batch" data-action="fire-email-batch" data-batch-size="${safeNumber(ui.emailBatchSize, 6)}">⚡ ${isLive ? `Send Live Batch (${totalReadyToEmail} ready)` : `Simulate Batch (${safeNumber(ui.emailBatchSize, 6)})`}</button>
          <button type="button" class="btn btn-sm btn-ghost" data-action="reset-inbox-caps">🔄 Reset Counts</button>
        </div>
      </div>

      <div class="grid-3">
        ${inboxes.map((ib) => {
          const pct = Math.min(100, Math.round(safeDivide(ib.sentToday * 100, ib.dailyCap, 0)));
          const cardCls = ib.status === 'SENDING NOW' ? 'is-sending' : (ib.status.includes('CAP') || ib.status.includes('CIRCUIT')) ? 'is-capped' : '';
          const barCls = ib.status.includes('CAP') || ib.status.includes('CIRCUIT') ? 'is-red' : ib.status === 'SENDING NOW' ? 'is-green' : '';
          return `
            <form class="inbox-card ${cardCls}" data-form="save-inbox" data-inbox-id="${escapeHtml(ib.id)}" novalidate>
              <div class="card-header" style="margin-bottom:2px;">
                <strong>${escapeHtml(ib.label)}</strong>
                <span class="badge ${statusBadgeClass(ib.status)}">${escapeHtml(ib.status)}</span>
              </div>
              <div class="field">
                <label>Sender Email ID</label>
                <input class="input mono" name="email" type="email" value="${escapeHtml(ib.email)}" style="min-height:38px; font-size:12.5px; color:var(--gold-bright);" required />
              </div>
              <div class="form-grid" style="grid-template-columns: 1fr 84px;">
                <div class="field">
                  <label>Sent: <strong class="mono">${ib.sentToday}/${ib.dailyCap}</strong></label>
                  <div class="progress-track" style="margin-top:10px;"><div class="progress-fill ${barCls}" style="width:${pct}%"></div></div>
                </div>
                <div class="field">
                  <label>Daily Cap</label>
                  <input class="input" name="dailyCap" type="number" min="1" max="100" value="${ib.dailyCap}" style="min-height:38px; padding:4px 8px;" />
                </div>
              </div>
              <div class="btn-row">
                <button type="submit" class="btn btn-sm btn-gold">💾 Save</button>
                ${inboxes.length > 1 ? `<button type="button" class="btn btn-sm btn-danger" data-action="delete-inbox" data-inbox-id="${escapeHtml(ib.id)}">🗑 Delete</button>` : ''}
                <span class="muted">Health ${safeNumber(ib.health, 98)}%</span>
              </div>
              ${ib.dailyCap > 50 ? '<span class="badge badge-red">⚠ Cap &gt; 50 risks spam</span>' : ''}
              ${ib.lastError ? `<div class="muted" style="color:var(--crimson); font-size:11.5px;">⚠ ${escapeHtml(ib.lastError)}</div>` : ''}
            </form>
          `;
        }).join('')}
      </div>

      <!-- Add New Inbox -->
      <details class="accordion-card mt-md">
        <summary>
          <span>➕ Naya Sending Email Add Karein (Scale to 25-30+ IDs)</span>
          <span class="badge badge-gold">Click to Add</span>
        </summary>
        <div class="accordion-body">
          <form id="form-add-inbox" class="form-grid form-grid-3" novalidate>
            <div class="field">
              <label for="inbox-email">New Email ID *</label>
              <input class="input" id="inbox-email" name="email" type="email" placeholder="yourname@gmail.com" required />
            </div>
            <div class="field">
              <label for="inbox-provider">Email Relay</label>
              <select class="select" id="inbox-provider" name="provider">
                <option value="Gmail Apps Script (HTTPS 443)">Gmail Apps Script (Free · Render Safe)</option>
                <option value="Brevo API (HTTPS 443)">Brevo API (300/day Free)</option>
                <option value="Resend API (HTTPS 443)">Resend API (100/day Free)</option>
                <option value="Zoho Mail (IPv4 Smart TLS)">Zoho Mail SMTP</option>
              </select>
            </div>
            <div class="field">
              <label for="inbox-cap">Daily Limit (10-45)</label>
              <div class="btn-row">
                <input class="input" id="inbox-cap" name="dailyCap" type="number" min="1" max="100" value="${safeNumber(state.settings?.defaultEmailCap, 15)}" style="max-width:96px;" />
                <button type="submit" class="btn btn-gold">+ Add Email</button>
              </div>
            </div>
          </form>
        </div>
      </details>

      <!-- Failover Audit Log -->
      <div class="mt-md">
        <div class="card-header">
          <h4 class="card-title" style="font-size:14px;">Auto-Failover Activity Log</h4>
          <div class="btn-row">
            <button type="button" class="btn btn-sm btn-outline" data-action="auto-heal-email">🩹 Auto-Heal</button>
            <button type="button" class="btn btn-sm btn-ghost" data-action="fire-email-error-test" ${isLive ? 'disabled title="Switch to TRY / DEMO Mode to run failover simulation"' : ''}>🧪 Test Error Switch</button>
          </div>
        </div>
        <div class="log-list" id="failover-log-list">
          ${(state.emailFailoverLog || []).slice(0, 8).map((log) => `
            <div class="log-item">
              <code>[${escapeHtml(log.event)}]</code> ${escapeHtml(log.detail)}
            </div>
          `).join('')}
        </div>
      </div>
    </section>

    <!-- CLEAN COLLAPSIBLE WEBHOOKS (Zero Developer Clutter!) -->
    <details class="accordion-card mt-md">
      <summary>
        <span>🔌 Official Webhooks (Instagram Comment-to-DM · WhatsApp Opt-In · Form · Razorpay)</span>
        <span class="badge ${isLive ? 'badge-green' : 'badge-sky'}">${isLive ? '● LIVE Endpoints Active' : '4 Sandbox Simulators Ready'}</span>
      </summary>
      <div class="accordion-body">
        ${isLive ? '<div class="helper-hint">LIVE MODE active: Demo webhook simulator buttons below are disabled to prevent test pollution. Use the live POST URLs directly with Meta &amp; Razorpay.</div>' : ''}
        <div class="grid-2">
          <div class="inbox-card">
            <strong>Instagram Comment-to-DM (Official Meta)</strong>
            <span class="muted">Keywords: SAMPLE, PRICE, HOOKS, SCRIPTS (24h window only)</span>
            <div class="code-snippet">POST ${escapeHtml(origin)}/webhook/meta/instagram</div>
            <form id="form-sim-ig" class="form-grid" novalidate>
              <input class="input" name="username" value="@d2c_founder_in" aria-label="IG username" />
              <input class="input" name="commentText" value="Send SAMPLE please!" aria-label="IG comment" />
              <button type="submit" class="btn btn-sm btn-outline" ${isLive ? 'disabled' : ''}>🧪 Test Trigger</button>
            </form>
          </div>

          <div class="inbox-card">
            <strong>WhatsApp Business Cloud API (Opt-In Only)</strong>
            <span class="muted">Cold non-opt-in sends automatically blocked (safe!)</span>
            <div class="code-snippet">POST ${escapeHtml(origin)}/webhook/meta/whatsapp</div>
            <form id="form-sim-wa" class="form-grid" novalidate>
              <input class="input" name="phone" value="+91 98100 55210" aria-label="WA phone" />
              <select class="select" name="optIn" aria-label="Opt-in status">
                <option value="true">Opted-In (Allowed)</option>
                <option value="false">Non-Opt-In Cold (Blocked)</option>
              </select>
              <button type="submit" class="btn btn-sm btn-outline" ${isLive ? 'disabled' : ''}>🧪 Test Guard</button>
            </form>
          </div>

          <div class="inbox-card">
            <strong>Website Form Lead Capture</strong>
            <span class="muted">Website form se aaya lead sidha queue mein add hota hai</span>
            <div class="code-snippet">POST ${escapeHtml(origin)}/webhook/new-lead</div>
            <form id="form-sim-lead" class="form-grid" novalidate>
              <input class="input" name="name" value="Aurelia Silk House" aria-label="Lead name" />
              <input class="input" name="handle" value="+91 99201 88412" aria-label="Lead handle" />
              <button type="submit" class="btn btn-sm btn-gold" ${isLive ? 'disabled' : ''}>🧪 Test Form Lead</button>
            </form>
          </div>

          <div class="inbox-card">
            <strong>Razorpay Auto-Paid Sync</strong>
            <span class="muted">Payment complete hote hi CRM mein Paid tick ho jata hai</span>
            <div class="code-snippet">POST ${escapeHtml(origin)}/webhook/razorpay</div>
            <form id="form-sim-rzp" class="form-grid" novalidate>
              <input class="input" name="handle" value="@aaravbotanicals.in" aria-label="Client handle" />
              <select class="select" name="paymentStage" aria-label="Payment stage">
                <option value="advance">50% Advance Paid</option>
                <option value="final">50% Final Paid</option>
              </select>
              <button type="submit" class="btn btn-sm btn-emerald" ${isLive ? 'disabled' : ''}>💳 Test Paid Sync</button>
            </form>
          </div>
        </div>
      </div>
    </details>
  `;
}

/* ============================================================================
   TAB 4: CLIENT CRM, PAYMENT LEDGER & AI AGENT #7 SERVICE BUILDER
   ============================================================================ */
export function renderCrmTab(state, ui) {
  const kpis = computeCrmKpis(state);
  const clients = state.crmClients || [];

  const planOptionsHtml = (selectedId) => (state.plans || [])
    .map((p) => `<option value="${escapeHtml(p.id)}" ${p.id === selectedId ? 'selected' : ''}>${escapeHtml(`${p.name} (${formatMoney(p.price, p.currency)})`)}</option>`)
    .join('');

  return `
    ${renderQuickStartBar(state, ui)}

    <div class="section-head">
      <div>
        <h2 class="section-title">Clients, Payments &amp; Service Delivery</h2>
        <p class="section-sub">India (₹) aur Global ($) revenue alag-alag track karein, 50% Advance/Final mark karein, aur <strong>AI Agent #7</strong> se client ka kaam ready karein.</p>
      </div>
      <div class="btn-row">
        <button type="button" class="btn btn-outline" data-action="open-fulfillment" data-client-id="">🤖 New Client Work (AI #7)</button>
        <button type="button" class="btn btn-gold" id="btn-export-csv" data-action="export-csv">⬇ Export CSV</button>
      </div>
    </div>

    <div class="grid-4">
      <div class="kpi-tile">
        <div class="kpi-label">🇮🇳 India Booked (INR)</div>
        <div class="kpi-value">${escapeHtml(formatMoney(kpis.inr.booked, 'INR'))}</div>
        <div class="kpi-note">Received: ${escapeHtml(formatMoney(kpis.inr.collected, 'INR'))} · Due: ${escapeHtml(formatMoney(kpis.inr.pending, 'INR'))}</div>
      </div>
      <div class="kpi-tile">
        <div class="kpi-label">🌍 Global Booked (USD)</div>
        <div class="kpi-value">${escapeHtml(formatMoney(kpis.usd.booked, 'USD'))}</div>
        <div class="kpi-note">Received: ${escapeHtml(formatMoney(kpis.usd.collected, 'USD'))} · Due: ${escapeHtml(formatMoney(kpis.usd.pending, 'USD'))}</div>
      </div>
      <div class="kpi-tile">
        <div class="kpi-label">Total Est. (1 USD = ₹${kpis.fxUsdToInr})</div>
        <div class="kpi-value is-green">${escapeHtml(formatMoney(kpis.combinedBookedEstimateInr, 'INR'))}</div>
        <div class="kpi-note">Received Est.: ${escapeHtml(formatMoney(kpis.combinedCollectedEstimateInr, 'INR'))}</div>
      </div>
      <div class="kpi-tile">
        <div class="kpi-label">★ Main Plan Share</div>
        <div class="kpi-value is-amber">${kpis.focusPlanSharePct}%</div>
        <div class="kpi-note">${kpis.realClosedCount} live client(s)</div>
      </div>
    </div>

    <div class="crm-list mt-lg" id="crm-client-list">
      ${clients.length === 0 ? `
        <div class="card"><p class="muted">Abhi koi client CRM mein nahi hai. Manual tab mein client close karke <strong>🏆 Deal Won</strong> dabayein.</p></div>
      ` : clients.map((c) => {
        const fin = calculateClientFinancials(c);
        const hasPack = Boolean(c.deliveryPackage);
        const addons = Array.isArray(c.customAddons) ? c.customAddons : [];
        const stageLabel = c.finalPaid
          ? '✅ 100% Unlocked & Handed Over'
          : (c.advancePaid && hasPack)
            ? '🎬 Demo Preview Sent (Awaiting Final 50%)'
            : c.advancePaid
              ? '⚙ Advance Paid (Build Demo Next)'
              : '⏳ Awaiting 50% Advance';
        const stageBadgeCls = c.finalPaid ? 'badge-green' : (c.advancePaid && hasPack) ? 'badge-gold' : 'badge-amber';
        return `
          <article class="crm-row-card" data-crm-id="${escapeHtml(c.id)}">
            <div class="crm-row-grid">
              <div>
                <div class="btn-row" style="gap:6px;">
                  <strong>${MARKET_FLAGS[c.market] || '🌍'} ${escapeHtml(c.name)}</strong>
                  ${c.isSample ? '<span class="badge badge-amber">DEMO</span>' : '<span class="badge badge-green">LIVE CLIENT</span>'}
                  <span class="badge ${stageBadgeCls}">${stageLabel}</span>
                  ${addons.map((a) => `<span class="badge badge-gold">+ ${escapeHtml(a.label)}</span>`).join('')}
                </div>
                <div class="mono muted mt-sm">${escapeHtml(c.handle)}${c.clientEmail ? ` · 📧 ${escapeHtml(c.clientEmail)}` : ''}</div>
                <div class="muted mt-sm">${escapeHtml(c.deliverables)}</div>
              </div>

              <div>
                <select class="inline-select" aria-label="CRM plan for ${escapeHtml(c.name)}" data-action="crm-change-plan" data-crm-id="${escapeHtml(c.id)}">
                  ${planOptionsHtml(c.planId)}
                </select>
                <div class="muted mt-sm">Price: <strong>${escapeHtml(formatMoney(fin.price, c.currency))}</strong> · Balance: <strong style="color:${fin.balanceDue > 0 ? 'var(--amber)' : 'var(--emerald)'};">${escapeHtml(formatMoney(fin.balanceDue, c.currency))}</strong></div>
              </div>

              <div>
                <div style="display:flex; justify-content:space-between; font-size:12px;">
                  <span>Work Done</span>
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
                ${!c.advancePaid ? `<button type="button" class="btn btn-sm btn-outline" data-action="crm-advance-link" data-crm-id="${escapeHtml(c.id)}">💳 50% Adv Link</button>` : ''}
                ${!c.finalPaid ? `<button type="button" class="btn btn-sm btn-gold" data-action="crm-send-demo" data-crm-id="${escapeHtml(c.id)}">🎬 Build &amp; Send Demo</button>` : ''}
                ${!c.finalPaid ? `<button type="button" class="btn btn-sm btn-emerald" data-action="crm-final-handover" data-crm-id="${escapeHtml(c.id)}">🎁 Final Paid → Handover</button>` : ''}
                <a class="btn btn-sm btn-gold" href="/api/crm/${escapeHtml(c.id)}/pack.pdf" target="_blank" rel="noopener noreferrer">📄 Luxury PDF</a>
                <a class="btn btn-sm btn-outline" href="/api/crm/${escapeHtml(c.id)}/copy-view" target="_blank" rel="noopener noreferrer">📋 1-Click Copy View</a>
                ${c.portalToken ? `<a class="btn btn-sm btn-ghost" href="/portal/${escapeHtml(c.portalToken)}" target="_blank" rel="noopener noreferrer">🔗 Portal</a>` : ''}
                <button type="button" class="btn btn-sm ${hasPack ? 'btn-emerald' : 'btn-ghost'}" data-action="open-fulfillment" data-client-id="${escapeHtml(c.id)}">
                  ${hasPack ? '📦 Services ✓' : '🤖 AI #7'}
                </button>
                <button type="button" class="btn btn-sm btn-danger" data-action="delete-crm" data-crm-id="${escapeHtml(c.id)}" title="Delete client">🗑</button>
              </div>
            </div>
          </article>
        `;
      }).join('')}
    </div>
  `;
}

/* ============================================================================
   TAB 5: STANDBY GROWTH MODULE — AI REELS, AUTO-POSTING & PAID ADS
   ============================================================================ */
export function renderReelsTab(state, ui) {
  const rg = state.reelsGrowth || {};
  const locked = !rg.approved;

  return `
    ${renderQuickStartBar(state, ui)}

    <div class="section-head">
      <div>
        <h2 class="section-title">AI Reels &amp; Paid Ads (Standby)</h2>
        <p class="section-sub">Jab tak aapka initial revenue start nahi hota, ye module <strong>LOCKED</strong> rehta hai taaki zero extra kharcha ho.</p>
      </div>
      <span class="badge ${locked ? 'badge-red' : 'badge-green'}" id="reels-lock-badge">
        ${locked ? '🔒 LOCKED · STANDBY (Pending Approval)' : '🔓 APPROVED · ACTIVE'}
      </span>
    </div>

    <section class="card card-gold">
      <div class="card-header">
        <h3 class="card-title">Monthly Budget &amp; Approval Control</h3>
        <div class="chip-row" style="margin:0;">
          <button type="button" class="chip" data-action="set-reels-budget-preset" data-budget="7500">Starter ₹7.5k</button>
          <button type="button" class="chip" data-action="set-reels-budget-preset" data-budget="25000">Growth ₹25k</button>
          <button type="button" class="chip" data-action="set-reels-budget-preset" data-budget="55000">Global ₹55k+</button>
        </div>
      </div>
      <div class="helper-hint">Rules: YouTube Shorts par sirf <strong>100% Unique</strong> reel jayegi · Instagram par top reels <strong>14–30 din cooldown</strong> ke baad repeat hongi · Paid Ads sirf <strong>≥10% Comment-to-DM</strong> reels par chalenge.</div>
      <form id="form-reels-approve" class="form-grid form-grid-3" novalidate>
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
            ? '<button type="submit" class="btn btn-gold btn-full" id="btn-approve-reels">🔓 Approve &amp; Start AI Reels &amp; Ads</button>'
            : '<div class="btn-row"><button type="submit" class="btn btn-outline">Save Budget</button><button type="button" class="btn btn-danger" id="btn-lock-reels" data-action="lock-reels">🔒 Re-Lock</button></div>'}
        </div>
      </form>
    </section>

    <section class="mt-md">
      <div class="grid-3">
        ${(rg.reelsCatalog || []).length === 0 ? `
          <div class="card"><p class="muted">Demo reels cleared. Jab aap Approve &amp; Start karein tab niche apna naya Reel ID add karke queue kar sakte hain.</p></div>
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
              <div class="muted">YT Shorts: <strong>${reel.ytPosted ? 'Already Posted (Unique Lock)' : 'Unused'}</strong> · IG: <strong>${reel.lastIgPostedAt ? escapeHtml(reel.lastIgPostedAt.slice(0, 10)) : 'Never'}</strong></div>
              <div class="btn-row mt-md">
                <button type="button" class="btn btn-sm btn-outline" data-action="queue-reel" data-platform="youtube_shorts" data-video-id="${escapeHtml(reel.videoId)}" ${locked ? 'disabled' : ''}>▶ Queue YT Short</button>
                <button type="button" class="btn btn-sm btn-outline" data-action="queue-reel" data-platform="instagram_reels" data-video-id="${escapeHtml(reel.videoId)}" ${locked ? 'disabled' : ''}>♻ Queue IG Reel</button>
                <button type="button" class="btn btn-sm ${reel.promoted ? 'btn-emerald' : 'btn-gold'}" data-action="promote-reel" data-video-id="${escapeHtml(reel.videoId)}" ${locked || reel.promoted ? 'disabled' : ''}>
                  ${reel.promoted ? '✓ Promoted' : '📣 Boost Ad'}
                </button>
              </div>
            </article>
          `;
        }).join('')}
      </div>

      <details class="accordion-card mt-md">
        <summary>
          <span>➕ Queue New Reel &amp; View Policy Log</span>
          <span class="badge">${(rg.activityLog || []).length} Logs</span>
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
  `;
}

/* ============================================================================
   TAB 6: DYNAMIC FLEXIBLE PRICING MANAGER (INR + USD)
   ============================================================================ */
export function renderPlansTab(state, ui) {
  const cur = state.settings.activeCurrency || 'INR';
  const currencyPlans = (state.plans || []).filter((p) => p.currency === cur);
  const waMenu = buildWhatsappPricingMenu(state.plans, cur, state.settings);

  return `
    ${renderQuickStartBar(state, ui)}

    <div class="section-head">
      <div>
        <h2 class="section-title">Pricing Plans Manager (${escapeHtml(cur)})</h2>
        <p class="section-sub">Kisi bhi plan ka price ya deliverables change karein — sabhi jagah (DM Pitch, AI Coach, CRM, WhatsApp Menu) turant update ho jayega.</p>
      </div>
      <button type="button" class="btn btn-gold" data-action="copy-pricing-menu">📋 Copy WhatsApp Price Menu</button>
    </div>

    <div class="grid-3">
      ${currencyPlans.map((p) => {
        const perAsset = safeDivide(p.price, Math.max(1, safeNumber(p.assetCount, 1)), 0);
        return `
          <form class="plan-card ${p.isFocus ? 'is-focus' : ''}" data-form="edit-plan" data-plan-id="${escapeHtml(p.id)}" novalidate>
            <div class="card-header" style="margin-bottom:4px;">
              <span class="badge ${p.isFocus ? 'badge-gold' : ''}">${p.isFocus ? '★ MAIN FOCUS PLAN' : 'PLAN'}</span>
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
              <button type="submit" class="btn btn-sm btn-gold">💾 Save Plan</button>
              ${!p.isFocus ? `<button type="button" class="btn btn-sm btn-outline" data-action="set-focus-plan" data-plan-id="${escapeHtml(p.id)}">★ Set Focus</button>` : ''}
              ${currencyPlans.length > 1 ? `<button type="button" class="btn btn-sm btn-danger" data-action="delete-plan" data-plan-id="${escapeHtml(p.id)}">🗑</button>` : ''}
            </div>
          </form>
        `;
      }).join('')}
    </div>

    <details class="accordion-card mt-md">
      <summary>
        <span>➕ Naya Custom / Monthly Retainer Plan Add Karein &amp; WhatsApp Menu Preview</span>
        <span class="badge badge-gold">Click to Open</span>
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
          <button type="button" class="btn btn-sm btn-outline mt-sm" data-action="copy-pricing-menu">📋 Copy WhatsApp Menu</button>
        </div>
      </div>
    </details>
  `;
}

/* ============================================================================
   TAB 7 (SETTINGS): MASTER SETTINGS CENTER — MODE · GENUINE DATA · LAYOUT · APIS
   ============================================================================ */
export function renderAppTab(state, ui) {
  const s = state.settings || {};
  const isLive = s.appMode === 'live';
  const inboxes = state.inboxes || [];
  const keys = loadLocalApiKeys();
  const demoEmailsActive = hasDemoEmails(state);
  const counts = countGenuineAndDemo(state);
  const layout = normalizeLayoutConfig(state.layoutConfig);
  const currentEmailsText = inboxes.map((ib) => ib.email).join('\n');
  const origin = typeof window !== 'undefined' && window.location.origin !== 'null'
    ? window.location.origin
    : 'https://your-content-studio.onrender.com';

  return `
    <div class="section-head">
      <div>
        <h2 class="section-title">Master Settings Center — Live Mode, Layout, Emails &amp; APIs</h2>
        <p class="section-sub">Control Global Mode, Genuine vs Demo data, drag-and-drop dashboard layout, automation guardrails, sending emails, and all API keys from one clean hub.</p>
      </div>
      <div class="btn-row">
        <button type="button" class="btn btn-outline" id="btn-app-install-guide" data-action="open-install-modal">📲 Install App</button>
      </div>
    </div>

    <!-- ======================================================================
         SECTION A: GLOBAL LIVE MODE VS TRY / DEMO MODE + GENUINE DATA MANAGER
         ====================================================================== -->
    <section class="grid-2" id="settings-mode-data-section">
      <!-- Live vs Try/Demo Switch -->
      <article class="card ${isLive ? '' : 'card-gold'}" id="settings-mode-card">
        <div class="card-header">
          <h3 class="card-title">⚡ Global Environment Mode</h3>
          <span class="badge ${isLive ? 'badge-green' : 'badge-amber'}" id="settings-mode-badge">
            ${isLive ? '● LIVE MODE' : '🧪 DRY / TRY MODE'}
          </span>
        </div>
        <p class="muted">Switch between safe Dry-Run sandbox testing and real live production execution across every tab and agent.</p>
        <div class="grid-2 mt-sm">
          <button type="button" class="btn ${!isLive ? 'btn-gold' : 'btn-ghost'}" id="btn-set-mode-demo" data-action="set-app-mode" data-mode="demo">
            🧪 DRY / TRY MODE
          </button>
          <button type="button" class="btn ${isLive ? 'btn-emerald' : 'btn-outline'}" id="btn-set-mode-live" data-action="set-app-mode" data-mode="live">
            ● LIVE MODE
          </button>
        </div>
        <div class="helper-hint mt-sm">
          ${isLive
            ? '<strong>LIVE MODE:</strong> Real configured APIs/webhooks active (Gemini, Gmail Relay/Brevo/Resend/SMTP, Meta, Razorpay, Stripe/Wise). Demo simulations are strictly blocked.'
            : '<strong>DRY / TRY MODE (Safe Sandbox):</strong> Safe dry-run mode for testing outreach, failover batches, lead hunts, and AI replies. Blocks accidental real outbound emails &amp; payment triggers until you switch to LIVE.'}
        </div>
      </article>

      <!-- Genuine-Only Data Control -->
      <article class="card" id="settings-data-card">
        <div class="card-header">
          <h3 class="card-title">🛡️ Genuine-Only Data Architecture</h3>
          <span class="badge badge-gold">Zero Genuine Loss</span>
        </div>
        <p class="muted">Every record is tagged <code>isDemo: true</code> vs <code>isDemo: false</code>. Clearing demo data NEVER deletes real leads, live clients, reviews, or saved keys.</p>
        <div class="btn-row mt-sm">
          <span class="badge badge-green">Genuine Leads: ${counts.genuineLeads}</span>
          <span class="badge badge-green">Genuine CRM: ${counts.genuineCrm}</span>
          <span class="badge badge-amber">Demo Leads: ${counts.demoLeads}</span>
          <span class="badge badge-amber">Demo CRM: ${counts.demoCrm}</span>
        </div>
        <div class="btn-row mt-md">
          <button type="button" class="btn btn-outline" id="btn-load-demo-data" data-action="load-demo-data">✨ Load Demo Data</button>
          <button type="button" class="btn btn-gold" id="btn-clear-demo-data" data-action="confirm-clear-demo">🧹 Clear All Demo Data (Genuine Only)</button>
        </div>
      </article>
    </section>

    <!-- ======================================================================
         SECTION B: DRAG-AND-DROP LAYOUT CUSTOMIZER + UI DENSITY & LIQUID GLOW
         ====================================================================== -->
    <section class="card mt-lg" id="settings-layout-card">
      <div class="card-header">
        <div>
          <h3 class="card-title">🧩 Drag-and-Drop Dashboard Layout Customizer</h3>
          <span class="muted">Drag rows by <strong>⋮⋮</strong> (or tap ↑ / ↓ on mobile) to reorder Analytics widgets, toggle visibility, and tune visual density. Saves automatically.</span>
        </div>
        <button type="button" class="btn btn-sm btn-ghost" id="btn-layout-reset" data-action="layout-reset">↺ Reset Default Layout</button>
      </div>

      <div class="grid-2 mt-sm">
        <!-- Density & Liquid Intensity Controls -->
        <div class="inbox-card">
          <strong style="color:var(--gold-bright);">Visual Density &amp; Liquid-Glass Intensity</strong>
          <div class="field">
            <label>Workspace Spacing</label>
            <div class="btn-row">
              <button type="button" class="btn btn-sm ${layout.density === 'spacious' ? 'btn-gold' : 'btn-ghost'}" data-action="layout-density" data-density="spacious">Spacious</button>
              <button type="button" class="btn btn-sm ${layout.density === 'compact' ? 'btn-gold' : 'btn-ghost'}" data-action="layout-density" data-density="compact">Compact</button>
            </div>
          </div>
          <div class="field">
            <label>Ambient Liquid-Flow Glow</label>
            <div class="btn-row">
              <button type="button" class="btn btn-sm ${layout.accentIntensity === 'minimal' ? 'btn-gold' : 'btn-ghost'}" data-action="layout-accent" data-accent="minimal">Minimal</button>
              <button type="button" class="btn btn-sm ${layout.accentIntensity === 'normal' ? 'btn-gold' : 'btn-ghost'}" data-action="layout-accent" data-accent="normal">Normal</button>
              <button type="button" class="btn btn-sm ${layout.accentIntensity === 'vibrant' ? 'btn-gold' : 'btn-ghost'}" data-action="layout-accent" data-accent="vibrant">Vibrant Gold</button>
            </div>
          </div>
          <div class="helper-hint">Tip: You can also tell the Floating AI Agent below: <em>"Switch to compact layout"</em> or <em>"Hide funnel widget"</em>.</div>
        </div>

        <!-- Draggable Widget Order & Show/Hide List -->
        <div class="inbox-card">
          <strong style="color:var(--gold-bright);">Analytics Widgets Order &amp; Visibility</strong>
          <div style="display:flex; flex-direction:column; gap:8px;" id="settings-layout-list">
            ${layout.widgets.map((w, idx) => `
              <div class="layout-row" data-widget-id="${escapeHtml(w.id)}" data-dnd-group="settings">
                <div style="display:flex; align-items:center; gap:8px; min-width:0; flex:1;">
                  <span class="drag-handle" draggable="true" data-drag-widget="${escapeHtml(w.id)}" title="Drag to reorder" aria-label="Drag ${escapeHtml(w.title)}">⋮⋮</span>
                  <span style="font-size:13px; font-weight:600; color:${w.visible ? 'var(--text-primary)' : 'var(--text-muted)'};">${escapeHtml(w.title)}</span>
                </div>
                <div style="display:flex; align-items:center; gap:6px;">
                  <button type="button" class="btn btn-sm btn-ghost" style="min-height:34px; padding:2px 8px;" data-action="layout-move-widget" data-widget-id="${escapeHtml(w.id)}" data-dir="up" ${idx === 0 ? 'disabled' : ''} aria-label="Move ${escapeHtml(w.title)} up">↑</button>
                  <button type="button" class="btn btn-sm btn-ghost" style="min-height:34px; padding:2px 8px;" data-action="layout-move-widget" data-widget-id="${escapeHtml(w.id)}" data-dir="down" ${idx === layout.widgets.length - 1 ? 'disabled' : ''} aria-label="Move ${escapeHtml(w.title)} down">↓</button>
                  <label style="display:inline-flex; align-items:center; gap:5px; font-size:12px; cursor:pointer;">
                    <input type="checkbox" data-action="layout-toggle-checkbox" data-widget-id="${escapeHtml(w.id)}" ${w.visible ? 'checked' : ''} />
                    <span>${w.visible ? 'Show' : 'Hidden'}</span>
                  </label>
                </div>
              </div>
            `).join('')}
          </div>
        </div>
      </div>
    </section>

    <!-- ======================================================================
         SECTION C: AGENT, DUAL-MARKET IST SCHEDULER & AUTOMATION RULES
         ====================================================================== -->
    <section class="card mt-lg" id="settings-automation-card">
      <div class="card-header">
        <div>
          <h3 class="card-title">🤖 Dual-Market Scheduler &amp; Automation Guardrails</h3>
          <span class="muted">IST 10 PM–6 AM automatically hunts Global USD ($99/$999) · IST 9 AM–6 PM targets India UPI (₹999/₹1,499)</span>
        </div>
      </div>
      <form id="form-automation-rules" class="form-grid form-grid-3 mt-sm" novalidate>
        <div class="field">
          <label for="auto-market-mode">Dual-Market Smart Schedule</label>
          <select class="select" id="auto-market-mode" name="marketMode">
            <option value="AUTO_TIMEZONE" ${(s.marketMode || 'AUTO_TIMEZONE') === 'AUTO_TIMEZONE' ? 'selected' : ''}>🕒 AUTO_TIMEZONE (IST Smart Split)</option>
            <option value="GLOBAL_USD" ${s.marketMode === 'GLOBAL_USD' ? 'selected' : ''}>🌍 GLOBAL_USD Only ($99 / $999)</option>
            <option value="INDIA_UPI" ${s.marketMode === 'INDIA_UPI' ? 'selected' : ''}>🇮🇳 INDIA_UPI Only (₹999 / ₹1,499)</option>
          </select>
        </div>
        <div class="field">
          <label for="auto-default-cap">Safe Daily Email Cap / Inbox (10–45)</label>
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
          <label for="auto-warmup">Warm-Up Ramp-Up Mode</label>
          <select class="select" id="auto-warmup" name="warmupRampEnabled">
            <option value="true" ${s.warmupRampEnabled !== false ? 'selected' : ''}>Enabled (10–15/day safe ramp)</option>
            <option value="false" ${s.warmupRampEnabled === false ? 'selected' : ''}>Disabled (Warmed 35–45/day)</option>
          </select>
        </div>
        <div class="field">
          <label for="auto-uk-spelling">UK British-English Guard</label>
          <select class="select" id="auto-uk-spelling" name="enforceUkSpelling">
            <option value="true" ${s.enforceUkSpelling !== false ? 'selected' : ''}>Strict ON (colour, optimise, catalogue)</option>
            <option value="false" ${s.enforceUkSpelling === false ? 'selected' : ''}>Off</option>
          </select>
        </div>
        <div class="field" style="justify-content:flex-end;">
          <button type="submit" class="btn btn-gold btn-full">💾 Save Automation Rules</button>
        </div>
      </form>
    </section>

    <!-- ======================================================================
         STEP 1: APNE SENDING EMAILS YAHAN CHANGE KAREIN (DEMO EMAILS HATAO!)
         ====================================================================== -->
    <section class="card card-gold mt-lg" id="setup-emails-card">
      <div class="card-header">
        <div style="display:flex; align-items:center;">
          <span class="step-badge-circle">1</span>
          <div>
            <h3 class="card-title">Apne Sending Emails Yahan Daalein (Demo Emails Change Karein)</h3>
            <span class="muted">Demo <code>@contentstudio.in</code> emails ko 1 click mein hata kar apne Gmail / Zoho / Domain emails lagayein</span>
          </div>
        </div>
        <span class="badge ${demoEmailsActive ? 'badge-amber' : 'badge-green'}">${demoEmailsActive ? '⚠ Demo Emails Active' : '✓ My Emails Ready'}</span>
      </div>

      <div class="grid-2 mt-sm">
        <!-- Fastest Bulk Replace Box -->
        <form id="form-replace-all-emails" class="inbox-card" novalidate>
          <strong style="color:var(--gold-bright);">Option A (Fastest): Saare Demo Emails Ek Saath Replace Karein</strong>
          <div class="field">
            <label for="bulk-emails-textarea">Apne Real Email IDs Likhein (Har line mein 1 email):</label>
            <textarea class="textarea mono" id="bulk-emails-textarea" name="emailsText" rows="5" placeholder="myemail1@gmail.com&#10;myemail2@gmail.com&#10;myemail3@gmail.com">${escapeHtml(demoEmailsActive ? '' : currentEmailsText)}</textarea>
          </div>
          <div class="form-grid">
            <div class="field">
              <label for="bulk-emails-provider">Email Kaise Bhejenge?</label>
              <select class="select" id="bulk-emails-provider" name="provider">
                <option value="Gmail Apps Script (HTTPS 443)">Gmail Apps Script (Free · Render Safe)</option>
                <option value="Brevo API (HTTPS 443)">Brevo API (300/day Free)</option>
                <option value="Resend API (HTTPS 443)">Resend API (100/day Free)</option>
                <option value="Zoho Mail (IPv4 Smart TLS)">Zoho / Custom SMTP</option>
              </select>
            </div>
            <div class="field">
              <label for="bulk-emails-cap">Daily Limit / Email</label>
              <input class="input" id="bulk-emails-cap" name="dailyCap" type="number" min="1" max="100" value="${safeNumber(s.defaultEmailCap, 15)}" />
            </div>
          </div>
          <button type="submit" class="btn btn-gold btn-full" id="btn-replace-all-emails">✅ Replace Demo Emails</button>
        </form>

        <!-- Individual Edit/Delete List -->
        <div class="inbox-card">
          <strong style="color:var(--gold-bright);">Option B: Ek-Ek Email Edit / Delete Karein (${inboxes.length})</strong>
          <div class="log-list" style="max-height:310px;">
            ${inboxes.map((ib) => `
              <form data-form="save-inbox" data-inbox-id="${escapeHtml(ib.id)}" style="display:flex; flex-wrap:wrap; gap:6px; align-items:center; padding:8px; background:var(--bg-input); border-radius:8px; border:1px solid var(--border-subtle); min-width:0; max-width:100%;" novalidate>
                <input class="input mono" name="email" type="email" value="${escapeHtml(ib.email)}" style="flex:1 1 180px; min-width:0; min-height:38px; font-size:12px;" required />
                <div style="display:flex; gap:6px; align-items:center;">
                  <input class="input" name="dailyCap" type="number" min="1" max="100" value="${ib.dailyCap}" title="Daily Cap" style="width:62px; min-height:38px; padding:4px 6px;" />
                  <button type="submit" class="btn btn-sm btn-gold" style="min-height:38px;">💾 Save</button>
                  ${inboxes.length > 1 ? `<button type="button" class="btn btn-sm btn-danger" style="min-height:38px;" data-action="delete-inbox" data-inbox-id="${escapeHtml(ib.id)}">🗑</button>` : ''}
                </div>
              </form>
            `).join('')}
          </div>
        </div>
      </div>
    </section>

    <!-- ======================================================================
         STEP 2: LIVE SERVER CREDENTIAL AUDIT + ALL APIS (EK JAGAH!)
         ====================================================================== -->
    <section class="card mt-lg" id="setup-apis-card">
      <div class="card-header">
        <div style="display:flex; align-items:center;">
          <span class="step-badge-circle">2</span>
          <div>
            <h3 class="card-title">Live Server Credential Audit &amp; All APIs (Sab Ek Jagah!)</h3>
            <span class="muted">Green = Render Server par LIVE &amp; Permanent ✓ · Amber = Browser session only / Missing (Render Environment mein daalna zaroori hai)</span>
          </div>
        </div>
        <button type="button" class="btn btn-sm btn-gold" data-action="copy-render-env">📋 Copy All Keys for Render</button>
      </div>

      ${(() => {
        const srv = ui.serverIntegrations || {};
        const badgeFor = (srvOk, localOk) => srvOk
          ? '<span class="badge badge-green">● Server Live ✓</span>'
          : localOk
            ? '<span class="badge badge-amber">⚠ Browser Only (Paste in Render)</span>'
            : '<span class="badge badge-red">✗ Missing</span>';
        const hasSrvEmail = Boolean(srv.emailRelays?.gasHttpsRelay || srv.emailRelays?.brevoApi || srv.emailRelays?.resendApi || srv.emailRelays?.smtpFallback);
        const hasLocEmail = Boolean(keys.GAS_EMAIL_RELAY_URL || keys.BREVO_API_KEY || keys.RESEND_API_KEY || keys.SMTP_HOST);
        const hasSrvSearch = Boolean(srv.leadSearch?.serperConfigured || srv.leadSearch?.tavilyConfigured);
        const hasLocSearch = Boolean(keys.SERPER_API_KEY || keys.TAVILY_API_KEY);
        const hasSrvDb = Boolean(srv.persistence?.upstashRedisConfigured);
        const hasLocDb = Boolean(keys.UPSTASH_REDIS_REST_URL && keys.UPSTASH_REDIS_REST_TOKEN);
        const hasSrvRzp = Boolean(srv.razorpay?.apiConfigured);
        const hasSrvGlobalPay = Boolean(srv.globalPayments?.stripeConfigured || srv.globalPayments?.wiseConfigured);
        const hasLocGlobalPay = Boolean(keys.STRIPE_PAYMENT_LINK_URL || keys.WISE_PAYMENT_LINK_URL || s.stripeLinkBase || s.wiseLinkBase);
        const hasSrvMeta = Boolean(srv.meta?.instagramConfigured || srv.meta?.whatsappConfigured);

        return `
          <div class="pitch-box mt-sm" id="live-credential-audit-box">
            <strong style="color:var(--gold-bright);">Live Render Server Status Check:</strong>
            <div class="btn-row mt-sm">
              <span class="badge ${srv.gemini?.configured ? 'badge-green' : 'badge-amber'}">Gemini AI: ${srv.gemini?.configured ? 'LIVE ✓' : 'Fallback'}</span>
              <span class="badge ${hasSrvSearch ? 'badge-green' : 'badge-amber'}">Lead Search: ${srv.leadSearch?.serperConfigured ? 'Serper ✓' : srv.leadSearch?.tavilyConfigured ? 'Tavily ✓' : 'Free OSM Only'}</span>
              <span class="badge ${hasSrvEmail ? 'badge-green' : 'badge-red'}">Email Relay: ${hasSrvEmail ? 'LIVE ✓' : 'MISSING ✗'}</span>
              <span class="badge ${hasSrvRzp ? 'badge-green' : 'badge-amber'}">Razorpay INR: ${hasSrvRzp ? 'LIVE ✓' : 'UPI Fallback'}</span>
              <span class="badge ${hasSrvGlobalPay ? 'badge-green' : 'badge-amber'}">Global USD: ${hasSrvGlobalPay ? 'Stripe/Wise ✓' : 'Link Missing'}</span>
              <span class="badge ${hasSrvMeta ? 'badge-green' : 'badge-amber'}">Meta IG/WA: ${hasSrvMeta ? 'LIVE ✓' : 'Manual Queue'}</span>
              <span class="badge ${hasSrvDb ? 'badge-green' : 'badge-amber'}">Cloud DB: ${hasSrvDb ? 'Upstash Redis ✓' : 'Ephemeral Disk'}</span>
            </div>
          </div>

          <div class="grid-2 mt-sm">
            <!-- 2A: Gemini AI Key -->
            <form id="form-api-gemini" class="inbox-card" novalidate>
              <div class="card-header" style="margin-bottom:2px;">
                <strong>✨ 1. Gemini AI API Key (FREE)</strong>
                ${badgeFor(srv.gemini?.configured, Boolean(keys.GEMINI_API_KEY))}
              </div>
              <p class="muted">Pain-Point Diagnosis, AI Closer, Master Command Bar aur Agent #7 Full-Funnel Packs ke liye. Free key: <strong>aistudio.google.com/apikey</strong></p>
              <div class="field">
                <label for="api-gemini-key">GEMINI_API_KEY</label>
                <input class="input mono" id="api-gemini-key" name="GEMINI_API_KEY" type="password" value="${escapeHtml(keys.GEMINI_API_KEY || '')}" placeholder="AIzaSy..." autocomplete="off" />
              </div>
              <div class="btn-row">
                <button type="submit" class="btn btn-sm btn-gold">💾 Save Gemini Key</button>
                <button type="button" class="btn btn-sm btn-ghost" data-action="clear-gemini-key">Clear</button>
              </div>
            </form>

            <!-- 2B: REAL Live Lead Hunting APIs (Serper / Tavily) -->
            <form id="form-api-leadsearch" class="inbox-card" novalidate>
              <div class="card-header" style="margin-bottom:2px;">
                <strong>🔍 2. Live Lead Hunting Search API (FREE)</strong>
                ${badgeFor(hasSrvSearch, hasLocSearch)}
              </div>
              <p class="muted">Google par live D2C/Shopify/IG brands dhoondhne ke liye. <strong>serper.dev</strong> par 2,500 FREE Google searches milti hain (no card!). Bina key ke Free OpenStreetMap chalta hai.</p>
              <div class="form-grid">
                <div class="field">
                  <label for="api-serper">SERPER_API_KEY (2,500 Free)</label>
                  <input class="input mono" id="api-serper" name="SERPER_API_KEY" type="password" value="${escapeHtml(keys.SERPER_API_KEY || '')}" placeholder="serper key..." autocomplete="off" />
                </div>
                <div class="field">
                  <label for="api-tavily">TAVILY_API_KEY (1,000/mo Free)</label>
                  <input class="input mono" id="api-tavily" name="TAVILY_API_KEY" type="password" value="${escapeHtml(keys.TAVILY_API_KEY || '')}" placeholder="tvly-..." autocomplete="off" />
                </div>
              </div>
              <button type="submit" class="btn btn-sm btn-gold mt-sm">💾 Save Lead Search Keys</button>
            </form>

            <!-- 2C: Email Sending API + SMTP Credentials -->
            <form id="form-api-email" class="inbox-card" novalidate>
              <div class="card-header" style="margin-bottom:2px;">
                <strong>📧 3. Cold Email Relays &amp; SMTP (Required)</strong>
                ${badgeFor(hasSrvEmail, hasLocEmail)}
              </div>
              <p class="muted">Render Free ke liye HTTPS relays (<strong>Brevo 300/day FREE</strong> · <strong>Gmail Apps Script</strong> · <strong>Resend 100/day FREE</strong>) sabse reliable hain:</p>
              <div class="form-grid">
                <div class="field">
                  <label for="api-brevo">Brevo API Key (300/day FREE)</label>
                  <input class="input mono" id="api-brevo" name="BREVO_API_KEY" type="password" value="${escapeHtml(keys.BREVO_API_KEY || '')}" placeholder="xkeysib-..." autocomplete="off" />
                </div>
                <div class="field">
                  <label for="api-resend">Resend API Key (100/day FREE)</label>
                  <input class="input mono" id="api-resend" name="RESEND_API_KEY" type="password" value="${escapeHtml(keys.RESEND_API_KEY || '')}" placeholder="re_..." autocomplete="off" />
                </div>
              </div>
              <div class="form-grid">
                <div class="field">
                  <label for="api-gas-url">Gmail Apps Script Relay URL</label>
                  <input class="input mono" id="api-gas-url" name="GAS_EMAIL_RELAY_URL" type="url" value="${escapeHtml(keys.GAS_EMAIL_RELAY_URL || '')}" placeholder="https://script.google.com/..." />
                </div>
                <div class="field">
                  <label for="api-gas-secret">Gmail Relay Secret</label>
                  <input class="input mono" id="api-gas-secret" name="GAS_EMAIL_RELAY_SECRET" type="password" value="${escapeHtml(keys.GAS_EMAIL_RELAY_SECRET || '')}" placeholder="optional" autocomplete="off" />
                </div>
              </div>
              <details class="mt-sm">
                <summary class="muted" style="cursor:pointer;">Optional Custom SMTP Credentials (Zoho / Workspace / VPS)</summary>
                <div class="form-grid mt-sm">
                  <div class="field"><label for="api-smtp-host">SMTP_HOST</label><input class="input mono" id="api-smtp-host" name="SMTP_HOST" value="${escapeHtml(keys.SMTP_HOST || '')}" placeholder="smtp.zoho.in" /></div>
                  <div class="field"><label for="api-smtp-port">SMTP_PORT</label><input class="input mono" id="api-smtp-port" name="SMTP_PORT" value="${escapeHtml(keys.SMTP_PORT || '465')}" placeholder="465" /></div>
                  <div class="field"><label for="api-smtp-user">SMTP_USER</label><input class="input mono" id="api-smtp-user" name="SMTP_USER" value="${escapeHtml(keys.SMTP_USER || '')}" placeholder="you@domain.com" /></div>
                  <div class="field"><label for="api-smtp-pass">SMTP_PASS</label><input class="input mono" id="api-smtp-pass" name="SMTP_PASS" type="password" value="${escapeHtml(keys.SMTP_PASS || '')}" autocomplete="off" /></div>
                </div>
              </details>
              <button type="submit" class="btn btn-sm btn-gold mt-sm">💾 Save Email &amp; SMTP APIs</button>
            </form>

            <!-- 2D: Razorpay INR + Global USD Stripe / Wise Payment Links -->
            <form id="form-api-razorpay" class="inbox-card" novalidate>
              <div class="card-header" style="margin-bottom:2px;">
                <strong>💳 4. Payments: Razorpay (INR) + Stripe / Wise (USD)</strong>
                ${badgeFor(hasSrvRzp || hasSrvGlobalPay, Boolean(keys.RAZORPAY_KEY_ID) || hasLocGlobalPay)}
              </div>
              <p class="muted">Webhook URL (Event: <code>payment_link.paid</code>): <code>${escapeHtml(origin)}/webhook/razorpay</code></p>
              <div class="form-grid">
                <div class="field"><label for="api-rzp-id">RAZORPAY_KEY_ID (India ₹)</label><input class="input mono" id="api-rzp-id" name="RAZORPAY_KEY_ID" value="${escapeHtml(keys.RAZORPAY_KEY_ID || '')}" placeholder="rzp_live_..." /></div>
                <div class="field"><label for="api-rzp-sec">RAZORPAY_KEY_SECRET</label><input class="input mono" id="api-rzp-sec" name="RAZORPAY_KEY_SECRET" type="password" value="${escapeHtml(keys.RAZORPAY_KEY_SECRET || '')}" autocomplete="off" /></div>
              </div>
              <div class="field"><label for="api-rzp-wh">RAZORPAY_WEBHOOK_SECRET</label><input class="input mono" id="api-rzp-wh" name="RAZORPAY_WEBHOOK_SECRET" type="password" value="${escapeHtml(keys.RAZORPAY_WEBHOOK_SECRET || '')}" autocomplete="off" /></div>
              <div class="form-grid">
                <div class="field"><label for="api-stripe-link">STRIPE_PAYMENT_LINK_URL ($99/$999)</label><input class="input mono" id="api-stripe-link" name="STRIPE_PAYMENT_LINK_URL" type="url" value="${escapeHtml(keys.STRIPE_PAYMENT_LINK_URL || s.stripeLinkBase || '')}" placeholder="https://buy.stripe.com/..." /></div>
                <div class="field"><label for="api-wise-link">WISE_PAYMENT_LINK_URL (Global USD)</label><input class="input mono" id="api-wise-link" name="WISE_PAYMENT_LINK_URL" type="url" value="${escapeHtml(keys.WISE_PAYMENT_LINK_URL || s.wiseLinkBase || '')}" placeholder="https://wise.com/pay/..." /></div>
              </div>
              <button type="submit" class="btn btn-sm btn-gold mt-sm">💾 Save Payment Keys &amp; Links</button>
            </form>

            <!-- 2E: Meta Instagram & WhatsApp Keys -->
            <form id="form-api-meta" class="inbox-card" novalidate>
              <div class="card-header" style="margin-bottom:2px;">
                <strong>📱 5. Meta IG Comment-to-DM &amp; WhatsApp Cloud API</strong>
                ${badgeFor(hasSrvMeta, Boolean(keys.META_IG_ACCESS_TOKEN || keys.META_WA_ACCESS_TOKEN))}
              </div>
              <p class="muted">Official IG Comment-to-DM &amp; Opt-In WhatsApp 24h AI Closer (Cold DMs always stay safely in Manual Queue).</p>
              <div class="form-grid">
                <div class="field"><label for="api-meta-verify">META_VERIFY_TOKEN</label><input class="input mono" id="api-meta-verify" name="META_VERIFY_TOKEN" value="${escapeHtml(keys.META_VERIFY_TOKEN || '')}" placeholder="my-verify-token" /></div>
                <div class="field"><label for="api-meta-secret">META_APP_SECRET</label><input class="input mono" id="api-meta-secret" name="META_APP_SECRET" type="password" value="${escapeHtml(keys.META_APP_SECRET || '')}" autocomplete="off" /></div>
              </div>
              <div class="form-grid">
                <div class="field"><label for="api-meta-ig">META_IG_ACCESS_TOKEN</label><input class="input mono" id="api-meta-ig" name="META_IG_ACCESS_TOKEN" type="password" value="${escapeHtml(keys.META_IG_ACCESS_TOKEN || '')}" autocomplete="off" /></div>
                <div class="field"><label for="api-meta-wa-phone">META_WA_PHONE_NUMBER_ID</label><input class="input mono" id="api-meta-wa-phone" name="META_WA_PHONE_NUMBER_ID" value="${escapeHtml(keys.META_WA_PHONE_NUMBER_ID || '')}" placeholder="1092837465..." /></div>
              </div>
              <div class="field"><label for="api-meta-wa">META_WA_ACCESS_TOKEN</label><input class="input mono" id="api-meta-wa" name="META_WA_ACCESS_TOKEN" type="password" value="${escapeHtml(keys.META_WA_ACCESS_TOKEN || '')}" autocomplete="off" /></div>
              <button type="submit" class="btn btn-sm btn-gold">💾 Save Meta API Keys</button>
            </form>

            <!-- 2F: Free Permanent Cloud DB (Upstash Redis REST — Stops Render Free Resets!) -->
            <form id="form-api-persistence" class="inbox-card" novalidate>
              <div class="card-header" style="margin-bottom:2px;">
                <strong>🗄️ 6. Free Permanent Cloud DB (Upstash Redis)</strong>
                ${badgeFor(hasSrvDb, hasLocDb)}
              </div>
              <p class="muted">Render Free sleep/redeploy par local disk reset kar deta hai. <strong>upstash.com</strong> se FREE Redis REST URL + Token daal dein — aapke leads, CRM &amp; client portals 100% permanent save rahenge!</p>
              <div class="field"><label for="api-upstash-url">UPSTASH_REDIS_REST_URL</label><input class="input mono" id="api-upstash-url" name="UPSTASH_REDIS_REST_URL" type="url" value="${escapeHtml(keys.UPSTASH_REDIS_REST_URL || '')}" placeholder="https://xxx.upstash.io" /></div>
              <div class="field"><label for="api-upstash-tok">UPSTASH_REDIS_REST_TOKEN</label><input class="input mono" id="api-upstash-tok" name="UPSTASH_REDIS_REST_TOKEN" type="password" value="${escapeHtml(keys.UPSTASH_REDIS_REST_TOKEN || '')}" autocomplete="off" /></div>
              <button type="submit" class="btn btn-sm btn-gold">💾 Save Cloud DB Keys</button>
            </form>
          </div>
        `;
      })()}

      <div class="helper-hint mt-md">
        <strong>IMPORTANT (Render Free par permanent save kaise karein):</strong> Browser mein save ki hui keys Render restart par reset ho jati hain! Upar apni keys bhar kar <strong>📋 Copy All Keys for Render</strong> dabayein → Render Dashboard → <strong>Environment</strong> → Paste &amp; Save karein!
      </div>
    </section>

    <!-- ======================================================================
         STEP 3: APNI AGENCY, UPI ID, STRIPE/WISE, FX RATE & BACKUP / INSTALL
         ====================================================================== -->
    <section class="card mt-lg" id="setup-agency-card">
      <div class="card-header">
        <div style="display:flex; align-items:center;">
          <span class="step-badge-circle">3</span>
          <div>
            <h3 class="card-title">Agency Info, India UPI, Global Stripe/Wise &amp; Offline Backup</h3>
            <span class="muted">Aapka Naam, India UPI ID aur Global USD Link sabhi AI replies, Client Portal aur PDFs mein auto-fill ho jata hai</span>
          </div>
        </div>
      </div>

      <form id="form-settings" class="form-grid form-grid-3 mt-sm" novalidate>
        <div class="field"><label for="set-agency">Agency Name</label><input class="input" id="set-agency" name="agencyName" value="${escapeHtml(s.agencyName || 'Content Studio')}" required /></div>
        <div class="field"><label for="set-upi">India UPI ID (Instant Settlement)</label><input class="input" id="set-upi" name="upiId" value="${escapeHtml(s.upiId || 'contentstudio@upi')}" required /></div>
        <div class="field"><label for="set-rzp">Razorpay Fallback Link</label><input class="input" id="set-rzp" name="razorpayLinkBase" value="${escapeHtml(s.razorpayLinkBase || '')}" /></div>
        <div class="field"><label for="set-stripe">Global Stripe Link ($99/$999)</label><input class="input mono" id="set-stripe" name="stripeLinkBase" type="url" value="${escapeHtml(s.stripeLinkBase || '')}" placeholder="https://buy.stripe.com/..." /></div>
        <div class="field"><label for="set-wise">Global Wise Link (USD)</label><input class="input mono" id="set-wise" name="wiseLinkBase" type="url" value="${escapeHtml(s.wiseLinkBase || '')}" placeholder="https://wise.com/pay/..." /></div>
        <div class="field"><label for="set-fx">1 USD → INR Rate</label><input class="input" id="set-fx" name="fxUsdToInr" type="number" min="1" max="500" step="0.5" value="${safeNumber(s.fxUsdToInr, 85)}" /></div>
        <div class="field"><label for="set-daily-goal">Daily Clients Goal</label><input class="input" id="set-daily-goal" name="dailyClientGoal" type="number" min="1" max="200" value="${safeNumber(s.dailyClientGoal, 20)}" /></div>
        <div class="field"><label for="set-sprint-goal">Weekly Sprint Target</label><input class="input" id="set-sprint-goal" name="weeklySprintGoal" type="number" min="1" max="100" value="${safeNumber(s.weeklySprintGoal, 10)}" /></div>
        <div class="btn-row" style="grid-column:1 / -1;">
          <button type="submit" class="btn btn-gold">💾 Save Agency Info</button>
          <a class="btn btn-outline" href="/content-studio-standalone.html" download="content-studio-hybrid-os.html">⬇ Download Offline HTML</a>
          <button type="button" class="btn btn-ghost" data-action="export-json-backup">⬇ Backup JSON</button>
          <button type="button" class="btn btn-danger" data-action="confirm-reset-state">♻ Restore Full Factory Defaults</button>
        </div>
      </form>
    </section>

    <details class="accordion-card mt-md">
      <summary>
        <span>📄 Free Gmail Apps Script Code (1. Outbound Relay + 2-Page PDF Attachment + 2. Auto-Reply Closer)</span>
        <span class="badge badge-green">100% Free Gmail Automation</span>
      </summary>
      <div class="accordion-body">
        <p class="muted"><strong>script.google.com</strong> → New Project → ye code paste karein → Deploy → Web App (Execute as: Me, Who has access: <strong>Anyone</strong>). <strong>Note:</strong> Code mein secret change karne ke baad <em>Deploy → Manage deployments → ✏️ Edit → Version: New version → Deploy</em> zaroor karein!</p>
        <div class="code-snippet">var RELAY_SECRET = 'YOUR_RELAY_SECRET';
var WEBHOOK_URL = '${escapeHtml(origin)}/webhook/email-reply';
var WEBHOOK_SECRET = 'YOUR_WEBHOOK_SECRET';

function doPost(e) {
  var d = JSON.parse(e.postData.contents);
  if (String(d.secret || '').trim() !== String(RELAY_SECRET || '').trim()) return ContentService.createTextOutput('401');
  var opts = { name: d.fromName || 'Content Studio' };
  if (d.attachments &amp;&amp; d.attachments.length) {
    opts.attachments = d.attachments.map(function (a) {
      return Utilities.newBlob(Utilities.base64Decode(a.contentBase64), a.mimeType || 'application/pdf', a.filename);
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
      method: 'post', contentType: 'application/json',
      headers: { 'X-Webhook-Secret': WEBHOOK_SECRET },
      payload: JSON.stringify({ fromEmail: m.getFrom(), subject: m.getSubject(), body: m.getPlainBody() })
    });
    m.markRead();
  });
}</div>
      </div>
    </details>
  `;
}
