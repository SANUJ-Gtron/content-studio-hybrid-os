import {
  buildOutreachPitch,
  buildWhatsappPricingMenu,
  calculateClientFinancials,
  calculateScaleMetrics,
  computeCommentToDmPct,
  computeCrmKpis,
  escapeHtml,
  findPlanOrFocus,
  findStarterPlan,
  formatMoney,
  safeDivide,
  safeNumber,
  STORAGE_KEY_GEMINI,
  safeStorageGet
} from './clientEngine.js';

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

export function renderStatusRibbon(state, { offlineMode }) {
  const cur = state.settings.activeCurrency || 'INR';
  const focus = findPlanOrFocus(state.plans, null, cur);
  const kpis = computeCrmKpis(state);
  const activeInbox = (state.inboxes || []).find((i) => i.status === 'SENDING NOW');
  const reelsLocked = !state.reelsGrowth?.approved;
  const hasDemo = (state.leads || []).some((l) => l.isSample || /^lead-10[1-5]$/.test(l.id))
    || (state.crmClients || []).some((c) => c.isSample)
    || (state.reviews || []).some((r) => r.isSample);

  return `
    <span class="ribbon-pill">Focus: <strong>★ ${escapeHtml(focus?.name || 'Growth')} (${escapeHtml(formatMoney(focus?.price || 999, cur))})</strong></span>
    <span class="ribbon-pill">Directive: <strong>${escapeHtml(state.strategyDirective?.id || 'DIR-001')}</strong></span>
    <span class="ribbon-pill">Active Inbox: <strong>${escapeHtml(activeInbox ? `${activeInbox.label} (${activeInbox.sentToday}/${activeInbox.dailyCap})` : 'All Capped')}</strong></span>
    <span class="ribbon-pill">Sprint: <strong>${kpis.realClosedCount}/${safeNumber(state.settings.weeklySprintGoal, 10)}</strong></span>
    <span class="ribbon-pill">Reels/Ads: <strong>${reelsLocked ? 'LOCKED' : 'LIVE'}</strong></span>
    <span class="ribbon-pill">${offlineMode ? 'Mode: <strong>Offline / Standalone</strong>' : 'Sync: <strong>Live Backend ✓</strong>'}</span>
    ${hasDemo ? '<button type="button" class="badge badge-amber" style="cursor:pointer;" data-action="confirm-clear-demo" id="btn-ribbon-clear-demo">🧹 Clear Demo Data</button>' : ''}
  `;
}

/* ============================================================================
   TAB 1: MANUAL OUTREACH WINDOW + REPLY / AI NEGOTIATION COACH
   ============================================================================ */
export function renderManualTab(state, ui) {
  const leads = state.leads || [];
  const filter = ui.leadFilter || 'All';
  const filtered = filter === 'All' ? leads : leads.filter((l) => l.status === filter);
  const cur = state.settings.activeCurrency || 'INR';
  const focusPlan = findPlanOrFocus(state.plans, null, cur);

  const sentOrBeyond = leads.filter((l) => l.status !== 'Pending').length;
  const closedCount = leads.filter((l) => l.status === 'Closed Won').length;

  const planOptionsHtml = (selectedId) => (state.plans || [])
    .map((p) => {
      const label = `${p.isFocus ? '★ ' : ''}${p.name} (${formatMoney(p.price, p.currency)})`;
      return `<option value="${escapeHtml(p.id)}" ${p.id === selectedId ? 'selected' : ''}>${escapeHtml(label)}</option>`;
    })
    .join('');

  return `
    <div class="section-head">
      <div>
        <h2 class="section-title">Manual Outreach Window + AI Closer</h2>
        <p class="section-sub">Safe copy-paste DM queue for Instagram Cold DM, Non-Opt-In WhatsApp, LinkedIn Cold DM &amp; Facebook Page DM — zero ban risk.</p>
      </div>
      <div class="btn-row">
        <button type="button" class="btn btn-outline" data-action="open-fulfillment" data-client-id="">🤖 Agent #7: Build Client Services</button>
        <button type="button" class="btn btn-gold" data-action="copy-pricing-menu">📋 Copy ${escapeHtml(cur)} Pricing Menu</button>
      </div>
    </div>

    <div class="policy-banner">
      <div><strong>Anti-Ban Policy Guard Active:</strong> Cold Meta/LinkedIn DMs NEVER run via bots or scrapers. Copy ID → Copy personalized pitch → Paste client reply in <strong>AI Coach</strong> → Click <strong>Deal Won</strong>.</div>
      <span class="badge badge-gold">Directive ${escapeHtml(state.strategyDirective?.id || 'DIR-001')} Synced</span>
    </div>

    <div class="grid-4">
      <div class="kpi-tile">
        <div class="kpi-label">Queue Leads</div>
        <div class="kpi-value">${leads.length}</div>
        <div class="kpi-note">Manual cold DM pipeline</div>
      </div>
      <div class="kpi-tile">
        <div class="kpi-label">Pitches Sent</div>
        <div class="kpi-value is-amber">${sentOrBeyond}</div>
        <div class="kpi-note">Sent · Negotiating · Won</div>
      </div>
      <div class="kpi-tile">
        <div class="kpi-label">Closed Won</div>
        <div class="kpi-value is-green">${closedCount}</div>
        <div class="kpi-note">Daily goal: ${safeNumber(state.settings.dailyClientGoal, 20)} clients</div>
      </div>
      <div class="kpi-tile">
        <div class="kpi-label">Focus Plan (${escapeHtml(cur)})</div>
        <div class="kpi-value">${escapeHtml(formatMoney(focusPlan?.price || 999, cur))}</div>
        <div class="kpi-note">${escapeHtml(focusPlan?.name || 'Growth Pack')}</div>
      </div>
    </div>

    <!-- Quick Add Manual Lead Form -->
    <section class="card mt-md">
      <div class="card-header">
        <h3 class="card-title">Add Prospect to Manual Queue</h3>
        <span class="muted">Duplicates auto-blocked by Handle / Phone / ID</span>
      </div>
      <form id="form-add-lead" class="form-grid form-grid-3" novalidate>
        <div class="field">
          <label for="lead-name">Client / Brand Name *</label>
          <input class="input" id="lead-name" name="name" placeholder="e.g. Nayaara Ethnic Wear" required maxlength="80" />
        </div>
        <div class="field">
          <label for="lead-handle">Exact Handle / Phone / Profile ID *</label>
          <input class="input" id="lead-handle" name="handle" placeholder="@brandhandle or +91 98..." required maxlength="120" />
        </div>
        <div class="field">
          <label for="lead-niche">Niche / Industry</label>
          <input class="input" id="lead-niche" name="niche" placeholder="e.g. D2C Skincare, UK Boutique" maxlength="80" />
        </div>
        <div class="field">
          <label for="lead-channel">Manual Safe Channel</label>
          <select class="select" id="lead-channel" name="channel">
            <option value="Instagram Cold DM">Instagram Cold DM</option>
            <option value="Non-Opt-In WhatsApp">Non-Opt-In WhatsApp</option>
            <option value="LinkedIn Cold DM">LinkedIn Cold DM</option>
            <option value="Facebook Page DM">Facebook Page DM</option>
          </select>
        </div>
        <div class="field">
          <label for="lead-market">Market &amp; Tone</label>
          <select class="select" id="lead-market" name="market">
            <option value="IN" ${cur === 'INR' ? 'selected' : ''}>🇮🇳 India (INR · Hinglish)</option>
            <option value="US" ${cur === 'USD' ? 'selected' : ''}>🇺🇸 USA (USD · US English)</option>
            <option value="UK">🇬🇧 UK (USD · British English Enforced)</option>
            <option value="UAE">🇦🇪 UAE (USD · Global English)</option>
          </select>
        </div>
        <div class="field">
          <label for="lead-plan">Target Plan (Synced with Plans Manager)</label>
          <select class="select" id="lead-plan" name="planId">
            ${planOptionsHtml(focusPlan?.id)}
          </select>
        </div>
        <div class="field">
          <button type="submit" class="btn btn-gold btn-full" id="btn-submit-lead">+ Add Lead to Queue</button>
        </div>
      </form>
    </section>

    <!-- Filter Chips -->
    <div class="chip-row mt-md" role="group" aria-label="Filter leads by status">
      ${['All', 'Pending', 'Sent', 'Negotiating', 'Closed Won'].map((st) => `
        <button type="button" class="chip ${filter === st ? 'is-active' : ''}" data-action="filter-leads" data-filter="${escapeHtml(st)}">
          ${escapeHtml(st)} (${st === 'All' ? leads.length : leads.filter((l) => l.status === st).length})
        </button>
      `).join('')}
    </div>

    <!-- Lead Queue Cards -->
    <div class="lead-list">
      ${filtered.length === 0 ? `
        <div class="card">
          <p class="muted">No leads in "${escapeHtml(filter)}". Add a prospect above or launch a Parallel Lead Hunt in Global AI &amp; Multi-Hunt.</p>
        </div>
      ` : filtered.map((lead) => {
        const plan = findPlanOrFocus(state.plans, lead.planId, lead.currency);
        const variantIdx = ui.pitchVariants[lead.id] || 0;
        const pitch = buildOutreachPitch({ lead, plan, variantIndex: variantIdx });
        const flag = MARKET_FLAGS[lead.market] || '🌍';
        return `
          <article class="lead-card" data-lead-id="${escapeHtml(lead.id)}">
            <div class="lead-top">
              <div class="lead-identity">
                <h3>${flag} ${escapeHtml(lead.name)}</h3>
                <div class="lead-meta">
                  <span class="badge">${escapeHtml(lead.niche)}</span>
                  <span class="badge badge-sky">${escapeHtml(lead.channel)}</span>
                  <span class="badge ${statusBadgeClass(lead.status)}">${escapeHtml(lead.status)}</span>
                  ${lead.britishEnglish ? '<span class="badge badge-gold">UK British EN</span>' : ''}
                </div>
              </div>
              <div class="field" style="min-width: 170px;">
                <select class="inline-select" aria-label="Target plan for ${escapeHtml(lead.name)}" data-action="change-lead-plan" data-lead-id="${escapeHtml(lead.id)}">
                  ${planOptionsHtml(plan?.id)}
                </select>
              </div>
            </div>

            <div class="handle-bar">
              <span class="handle-code">${escapeHtml(lead.handle)}</span>
              <button type="button" class="btn btn-sm btn-ghost" data-action="copy-text" data-copy="${escapeHtml(lead.handle)}" data-label="Client ID">📋 Copy ID</button>
              <button type="button" class="btn btn-sm btn-gold" data-action="open-coach" data-lead-id="${escapeHtml(lead.id)}">🤖 Reply / AI Coach</button>
            </div>

            <div class="pitch-box">${escapeHtml(pitch)}</div>

            <div class="btn-row">
              <button type="button" class="btn btn-sm btn-outline" data-action="copy-text" data-copy="${escapeHtml(pitch)}" data-label="Outreach Message">📋 Copy Message</button>
              <button type="button" class="btn btn-sm btn-ghost" data-action="rotate-pitch" data-lead-id="${escapeHtml(lead.id)}">🎲 Variant</button>
              <button type="button" class="btn btn-sm btn-ghost" data-action="quick-sample" data-lead-id="${escapeHtml(lead.id)}">✨ Free Sample</button>
              ${lead.status === 'Pending' ? `<button type="button" class="btn btn-sm btn-emerald" data-action="mark-sent" data-lead-id="${escapeHtml(lead.id)}">✓ Mark Sent</button>` : ''}
              ${lead.status !== 'Closed Won' ? `<button type="button" class="btn btn-sm btn-gold" data-action="deal-won" data-lead-id="${escapeHtml(lead.id)}">🏆 Deal Won</button>` : '<span class="badge badge-green">In CRM ✓</span>'}
              <button type="button" class="btn btn-sm btn-danger" data-action="delete-lead" data-lead-id="${escapeHtml(lead.id)}" title="Remove lead">🗑</button>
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
  const hasGeminiKey = Boolean(safeStorageGet(STORAGE_KEY_GEMINI, ''));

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
    { label: `${formatMoney(starter.price, starter.currency)} wala chahiye`, text: `${formatMoney(starter.price, starter.currency)} ${starter.name} wala chahiye` },
    { label: 'Advance kyun?', text: 'Advance kyun? Delivery ke baad payment nahi ho sakta?' },
    { label: 'Done, UPI bhejo', text: 'Done, UPI bhejo start karte hain' },
    { label: 'Too expensive (EN)', text: 'This feels expensive, can you send a sample first?' },
    { label: 'Not interested (Exit)', text: 'Not interested right now, abhi nahi chahiye' }
  ];

  const planOptions = (state.plans || [])
    .map((p) => `<option value="${escapeHtml(p.id)}" ${p.id === plan.id ? 'selected' : ''}>${escapeHtml(`${p.isFocus ? '★ ' : ''}${p.name} — ${formatMoney(p.price, p.currency)}`)}</option>`)
    .join('');

  return `
    <div class="stage-bar" role="list" aria-label="Negotiation stage">
      ${stages.map((s) => `
        <div class="stage-step ${s.n < stage ? 'is-done' : s.n === stage ? 'is-current' : ''}" role="listitem">${escapeHtml(s.label)}</div>
      `).join('')}
    </div>

    <div class="form-grid">
      <div class="field">
        <label for="coach-plan-select">Active Plan (Auto-synced)</label>
        <select class="select" id="coach-plan-select" data-action="coach-plan-change">${planOptions}</select>
      </div>
      <div class="field">
        <label for="coach-lang-select">Reply Language / Spelling Mode</label>
        <select class="select" id="coach-lang-select" data-action="coach-lang-change">
          <option value="hinglish" ${lang === 'hinglish' ? 'selected' : ''}>🇮🇳 Hinglish (India Closer)</option>
          <option value="english_us" ${lang === 'english_us' ? 'selected' : ''}>🇺🇸 English (US / Global)</option>
          <option value="english_uk" ${lang === 'english_uk' ? 'selected' : ''}>🇬🇧 British English (UK Strict)</option>
        </select>
      </div>
    </div>

    <div class="mt-md">
      <label class="muted">Quick Objection Chips (1-Click Fill &amp; Generate):</label>
      <div class="chip-row mt-sm">
        ${chips.map((c) => `
          <button type="button" class="chip" data-action="coach-chip" data-chip-text="${escapeHtml(c.text)}">${escapeHtml(c.label)}</button>
        `).join('')}
      </div>
    </div>

    <div class="field">
      <label for="coach-client-reply">Paste Client's Exact Reply</label>
      <textarea class="textarea" id="coach-client-reply" placeholder="Paste what the client replied on Instagram / WhatsApp / LinkedIn...">${escapeHtml(ui.coachClientReply ?? lead.lastClientReply ?? '')}</textarea>
    </div>

    <div class="btn-row mt-sm">
      <button type="button" class="btn btn-gold" id="btn-generate-coach" data-action="generate-coach" ${ui.coachLoading ? 'disabled' : ''}>
        ${ui.coachLoading ? 'Generating…' : '⚡ Generate Conversion Reply'}
      </button>
      <button type="button" class="btn btn-outline" data-action="quick-sample" data-lead-id="${escapeHtml(lead.id)}">✨ Copy Instant Sample</button>
      <button type="button" class="btn btn-emerald" id="btn-coach-deal-won" data-action="deal-won" data-lead-id="${escapeHtml(lead.id)}">🏆 Deal Won → Push to CRM</button>
    </div>
    <p class="muted mt-sm">Engine: ${hasGeminiKey ? 'Live Gemini API (browser key) + Zero-Cost Fallback' : 'Zero-Cost Built-In Closer Engine (Add optional Gemini API key in App tab anytime)'}</p>

    ${ui.coachResult ? `
      <div class="coach-output-box" id="coach-output-box">
        <div class="card-header" style="margin-bottom:6px;">
          <div class="btn-row">
            <span class="badge badge-gold">${ui.coachResult.source === 'live_gemini' ? '✨ Live Gemini' : '⚡ Zero-Cost Engine'}</span>
            <span class="badge badge-green">${safeNumber(ui.coachResult.wordCount, 0)} words (&lt;90 ✓)</span>
            <span class="badge badge-sky">Intent: ${escapeHtml(ui.coachResult.intent || 'closer')}</span>
            ${ui.coachResult.britishEnglishApplied ? '<span class="badge badge-gold">British EN ✓</span>' : ''}
          </div>
          <button type="button" class="btn btn-sm btn-gold" data-action="copy-text" data-copy="${escapeHtml(ui.coachResult.reply)}" data-label="AI Coach Reply">📋 Copy Reply</button>
        </div>
        <div class="coach-reply-text" id="coach-reply-text">${escapeHtml(ui.coachResult.reply)}</div>
        <div class="muted"><strong>Next Step:</strong> ${escapeHtml(ui.coachResult.nextAction || '')}${ui.coachResult.fallbackReason ? ` · (${escapeHtml(ui.coachResult.fallbackReason)})` : ''}</div>
      </div>
    ` : ''}
  `;
}

/* ============================================================================
   MODAL: DEDICATED 7. SERVICE FULFILLMENT AI AGENT (Client Brief -> Services)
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
  const markdown = ui.fulfillmentResult?.markdown || '';

  const planOptions = (state.plans || [])
    .map((p) => `<option value="${escapeHtml(p.id)}" ${p.id === planId ? 'selected' : ''}>${escapeHtml(`${p.name} (${formatMoney(p.price, p.currency)}) — ${p.deliverables}`)}</option>`)
    .join('');

  return `
    <div class="policy-banner">
      <div><strong>Dedicated Agent #7:</strong> Paste the customer's exact business description, products, prices &amp; USP. Agent #7 generates their complete plan-matched service deliverables synced with Directive <strong>${escapeHtml(state.strategyDirective?.id || 'DIR-001')}</strong>.</div>
    </div>

    <form id="form-fulfill-services" class="form-grid" novalidate>
      <div class="field">
        <label for="fulfill-client-name">Client / Brand Name *</label>
        <input class="input" id="fulfill-client-name" name="clientName" value="${escapeHtml(clientName)}" placeholder="e.g. Zari Craft Studio" required />
      </div>
      <div class="field">
        <label for="fulfill-niche">Niche / Category</label>
        <input class="input" id="fulfill-niche" name="niche" value="${escapeHtml(niche)}" placeholder="e.g. Ethnic Wear, Skincare, UK Home Decor" />
      </div>
      <div class="field">
        <label for="fulfill-plan">Ordered Service Plan</label>
        <select class="select" id="fulfill-plan" name="planId">${planOptions}</select>
      </div>
      <div class="field">
        <label for="fulfill-language">Output Language &amp; Spelling</label>
        <select class="select" id="fulfill-language" name="language">
          <option value="hinglish" ${language === 'hinglish' ? 'selected' : ''}>🇮🇳 Hinglish (India)</option>
          <option value="english_us" ${language === 'english_us' ? 'selected' : ''}>🇺🇸 US / Global English</option>
          <option value="english_uk" ${language === 'english_uk' ? 'selected' : ''}>🇬🇧 British English (UK Strict)</option>
        </select>
      </div>
      <div class="field">
        <label for="fulfill-audience">Target Audience</label>
        <input class="input" id="fulfill-audience" name="targetAudience" value="${escapeHtml(targetAudience)}" placeholder="e.g. Indian wedding shoppers 22-40, US clean beauty buyers" />
      </div>
      <div class="field">
        <label for="fulfill-tone">Brand Voice / Tone</label>
        <input class="input" id="fulfill-tone" name="tone" value="${escapeHtml(tone)}" placeholder="e.g. Luxury minimal, Warm Hinglish, Bold direct" />
      </div>
      <div class="field" style="grid-column: 1 / -1;">
        <label for="fulfill-brief">Customer Description / Brief (Products, USP, Offers, Dispatch, Pricing) *</label>
        <textarea class="textarea" id="fulfill-brief" name="clientBrief" rows="4" required placeholder="Paste everything the customer told you about their business, products, special ingredients/materials, price range, COD/shipping speed, and goals...">${escapeHtml(clientBrief)}</textarea>
      </div>
      <div class="btn-row" style="grid-column: 1 / -1;">
        <button type="submit" class="btn btn-gold" id="btn-run-fulfillment" ${ui.fulfillmentLoading ? 'disabled' : ''}>
          ${ui.fulfillmentLoading ? 'Agent #7 Building Services…' : '🤖 Generate Ready-to-Deliver Services'}
        </button>
        ${client && pkg ? `<button type="button" class="btn btn-emerald" data-action="mark-delivered-100" data-client-id="${escapeHtml(client.id)}">✓ Mark 100% Delivered</button>` : ''}
      </div>
    </form>

    ${pkg ? `
      <div class="coach-output-box mt-md" id="fulfillment-output">
        <div class="card-header">
          <div class="btn-row">
            <span class="badge badge-green">✓ Service Pack Ready</span>
            <span class="badge badge-gold">${pkg.counts.descriptions} Desc · ${pkg.counts.captionsAndHooks} Hooks · ${pkg.counts.salesScripts} Scripts · ${pkg.counts.hashtags} Hashtags</span>
            <span class="badge badge-sky">${escapeHtml(pkg.source === 'live_gemini_fulfillment_agent' ? 'Live Gemini Agent' : 'Zero-Cost Agent')}</span>
          </div>
          <div class="btn-row">
            <button type="button" class="btn btn-sm btn-gold" data-action="copy-fulfillment-pack">📋 Copy Full Pack</button>
            <button type="button" class="btn btn-sm btn-outline" data-action="download-fulfillment-pack">⬇ Download .md</button>
          </div>
        </div>

        <details open class="mt-sm">
          <summary style="cursor:pointer; font-weight:700; color:var(--gold-bright);">1. Product Descriptions (${pkg.deliverables.descriptions.length})</summary>
          <ol class="mt-sm" style="padding-left:20px; font-size:13px; color:var(--text-secondary);">
            ${pkg.deliverables.descriptions.map((d) => `<li style="margin-bottom:6px;">${escapeHtml(d)}</li>`).join('')}
          </ol>
        </details>

        <details class="mt-sm">
          <summary style="cursor:pointer; font-weight:700; color:var(--gold-bright);">2. Viral Captions &amp; 3-Second Hooks (${pkg.deliverables.captionsAndHooks.length})</summary>
          <ol class="mt-sm" style="padding-left:20px; font-size:13px; color:var(--text-secondary);">
            ${pkg.deliverables.captionsAndHooks.map((c) => `<li style="margin-bottom:6px;">${escapeHtml(c)}</li>`).join('')}
          </ol>
        </details>

        <details class="mt-sm">
          <summary style="cursor:pointer; font-weight:700; color:var(--gold-bright);">3. WhatsApp / DM Sales Scripts (${pkg.deliverables.salesScripts.length})</summary>
          <ol class="mt-sm" style="padding-left:20px; font-size:13px; color:var(--text-secondary);">
            ${pkg.deliverables.salesScripts.map((s) => `<li style="margin-bottom:6px;">${escapeHtml(s)}</li>`).join('')}
          </ol>
        </details>

        <details class="mt-sm">
          <summary style="cursor:pointer; font-weight:700; color:var(--gold-bright);">4. FREE Bonus: Hashtag Bank (${pkg.deliverables.hashtags.length}) &amp; CTA Sheet</summary>
          <div class="pitch-box mt-sm">${escapeHtml(pkg.deliverables.hashtags.join(' '))}</div>
          <ul class="mt-sm" style="padding-left:20px; font-size:13px; color:var(--text-secondary);">
            ${pkg.deliverables.ctaSheet.map((c) => `<li>${escapeHtml(c)}</li>`).join('')}
          </ul>
        </details>
      </div>
    ` : ''}
  `;
}

/* ============================================================================
   TAB 2: GLOBAL AI & MULTI-HUNT (2-LAYER AGENTS + 20/DAY CALC + SPRINT/PROOF)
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
    ? `Rated ${avgRating}★ across ${realReviews.length} verified client delivery(ies) — 48h turnaround + +10% extra copy volume.`
    : `48h turnaround + +10% extra copy volume + FREE 1-product sample before you pay (Add verified client reviews below to unlock live ★ rating claims).`;

  return `
    <div class="section-head">
      <div>
        <h2 class="section-title">Global AI &amp; Multi-Hunt Command</h2>
        <p class="section-sub">Two-Layer Agent Architecture: Collective Strategy Brain broadcasts live directives to 7 Independent Execution Agents (including dedicated Client Service Fulfillment Agent #7).</p>
      </div>
      <div class="btn-row">
        <button type="button" class="btn btn-outline" data-action="open-fulfillment" data-client-id="">🤖 Launch Agent #7 (Fulfill Services)</button>
        <button type="button" class="btn btn-gold" data-action="launch-hunt" data-hunt-id="ALL">🚀 Launch All Parallel Hunts</button>
      </div>
    </div>

    <!-- LAYER 1: COLLECTIVE RESEARCH & STRATEGY TEAM (BRAIN) -->
    <section class="card card-gold">
      <div class="card-header">
        <div>
          <h3 class="card-title">Layer 1 — Collective Research &amp; Strategy Team (Brain)</h3>
          <span class="muted">Live Broadcast Bus · Directive <strong>${escapeHtml(dir.id || 'DIR-001')}</strong> (v${safeNumber(dir.version, 1)})</span>
        </div>
        <div class="btn-row">
          <select class="inline-select" id="broadcast-market-select" aria-label="Broadcast focus market">
            <option value="ALL">🌍 All Markets (IN/US/UK/UAE)</option>
            <option value="IN">🇮🇳 India D2C Focus</option>
            <option value="US">🇺🇸 USA Shopify Focus</option>
            <option value="UK">🇬🇧 UK British English Focus</option>
            <option value="UAE">🇦🇪 UAE Luxury Focus</option>
          </select>
          <button type="button" class="btn btn-sm btn-gold" id="btn-broadcast-directive" data-action="broadcast-directive">📡 Broadcast New Directive</button>
        </div>
      </div>

      <div class="grid-3">
        ${(dir.contributors || []).map((c) => `
          <div class="kpi-tile">
            <div class="card-header" style="margin-bottom:6px;">
              <strong style="font-size:13px; color:var(--gold-bright);">${escapeHtml(c.agent)}</strong>
              <span class="badge badge-green">${escapeHtml(c.status)}</span>
            </div>
            <div class="kpi-note">${escapeHtml(c.insight)}</div>
          </div>
        `).join('')}
      </div>

      <div class="pitch-box mt-md">
        <strong>Broadcasted Directive (${escapeHtml(dir.id)}):</strong>
        <br/>• <strong>Market Need:</strong> ${escapeHtml(dir.marketNeed)}
        <br/>• <strong>Trending Format:</strong> ${escapeHtml(dir.trendingFormat)}
        <br/>• <strong>Quality Bar:</strong> ${escapeHtml(dir.qualitySpec)}
        <br/>• <strong>Pricing Anchor:</strong> ${escapeHtml(dir.pricingAnchor)}
      </div>
    </section>

    <!-- LAYER 2: INDEPENDENT EXECUTION AGENTS (HANDS) -->
    <section class="mt-lg">
      <div class="card-header">
        <h3 class="card-title">Layer 2 — Independent Execution Agents (7 Autonomous Hands)</h3>
        <span class="badge badge-green">All Synced to ${escapeHtml(dir.id || 'DIR-001')}</span>
      </div>
      <div class="grid-3">
        ${(state.executionAgents || []).map((a) => `
          <article class="card ${a.id === 'exec-fulfillment' ? 'card-gold' : ''}">
            <div class="card-header">
              <strong style="font-size:14px; color:var(--text-primary);">${escapeHtml(a.name)}</strong>
              <span class="badge ${statusBadgeClass(a.status)}">${escapeHtml(a.status)}</span>
            </div>
            <div class="muted">${escapeHtml(a.channel)}</div>
            <div class="btn-row mt-sm">
              <span class="badge badge-gold">Directive: ${escapeHtml(a.syncedDirectiveId)}</span>
              <span class="badge">Runs: ${safeNumber(a.runsToday, 0)}</span>
            </div>
            <p class="kpi-note mt-sm">${escapeHtml(a.outputSummary)}</p>
            <div class="btn-row mt-sm">
              <button type="button" class="btn btn-sm btn-outline" data-action="run-agent" data-agent-id="${escapeHtml(a.id)}">▶ Run Step</button>
              <button type="button" class="btn btn-sm btn-ghost" data-action="toggle-agent" data-agent-id="${escapeHtml(a.id)}">${a.status === 'ACTIVE' ? 'Pause' : 'Resume'}</button>
              ${a.id === 'exec-fulfillment' ? `<button type="button" class="btn btn-sm btn-gold" data-action="open-fulfillment" data-client-id="">Open Studio</button>` : ''}
            </div>
          </article>
        `).join('')}
      </div>
    </section>

    <!-- PARALLEL COUNTRY HUNTS + SAFE WEBSITE EXTRACTOR -->
    <section class="mt-lg grid-2">
      <div class="card">
        <div class="card-header">
          <h3 class="card-title">Multiple Parallel Lead Hunts</h3>
          <span class="badge badge-gold">${(state.parallelHunts || []).length} Active</span>
        </div>
        <div class="crm-list">
          ${(state.parallelHunts || []).map((h) => {
            const p = findPlanOrFocus(state.plans, h.targetPlanId, h.currency);
            return `
              <div class="inbox-card">
                <div class="card-header" style="margin-bottom:4px;">
                  <strong>${MARKET_FLAGS[h.country] || '🌍'} ${escapeHtml(h.name)}</strong>
                  <span class="badge badge-green">${escapeHtml(formatMoney(p?.price || 99, p?.currency || h.currency))}</span>
                </div>
                <div class="muted">${escapeHtml(h.niche)} · ${escapeHtml(h.channelMix)}</div>
                <div class="btn-row">
                  <span class="badge">Leads Found: ${safeNumber(h.leadsFound, 0)}/${safeNumber(h.dailyTarget, 40)}</span>
                  ${h.britishEnglish ? '<span class="badge badge-gold">British EN Guard ✓</span>' : ''}
                  <button type="button" class="btn btn-sm btn-outline" data-action="launch-hunt" data-hunt-id="${escapeHtml(h.id)}">🎯 Hunt +1 Lead</button>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <h3 class="card-title">SSRF-Protected Website Contact Extractor</h3>
          <span class="badge badge-green">IPv4/IPv6 Guard ✓</span>
        </div>
        <p class="muted">Safely inspect a prospect's public website &amp; /contact page to extract business emails (blocks localhost, private IPs, metadata endpoints &amp; noreply loops).</p>
        <form id="form-extract-email" class="mt-sm" novalidate>
          <div class="field">
            <label for="extract-url-input">Prospect Public Website URL</label>
            <input class="input" id="extract-url-input" name="url" type="url" placeholder="https://example-boutique.com" required />
          </div>
          <button type="submit" class="btn btn-gold mt-sm">🔍 Extract Public Contact Emails</button>
        </form>
        ${ui.extractEmailResult ? `<div class="pitch-box mt-sm">${escapeHtml(ui.extractEmailResult)}</div>` : ''}

        <hr style="border:none; border-top:1px solid var(--border-subtle); margin:16px 0;" />
        <h4 class="card-title" style="font-size:14px;">20 Paid Clients / Day Scale Calculator</h4>
        <div class="chip-row mt-sm">
          ${[1, 1.5, 2.5, 4].map((rate) => `
            <button type="button" class="chip ${calc.conversionRatePct === rate ? 'is-active' : ''}" data-action="calc-rate" data-rate="${rate}">${rate}% Conv</button>
          `).join('')}
        </div>
        <div class="form-grid">
          <div class="field">
            <label for="calc-clients-input">Target Paid Clients / Day</label>
            <input class="input" id="calc-clients-input" type="number" min="1" max="200" value="${calc.targetClientsPerDay}" data-action="calc-input" data-field="calcTargetClients" />
          </div>
          <div class="field">
            <label for="calc-cap-input">Safe Cap / Inbox / Day</label>
            <input class="input" id="calc-cap-input" type="number" min="1" max="100" value="${calc.dailyCapPerInbox}" data-action="calc-input" data-field="calcInboxCap" />
          </div>
        </div>
        ${calc.capWarning ? `<p class="badge badge-red mt-sm">${escapeHtml(calc.capWarning)}</p>` : ''}
        <div class="grid-2 mt-sm">
          <div class="kpi-tile">
            <div class="kpi-label">Daily Touches Needed</div>
            <div class="kpi-value">${calc.requiredDailyTouches}</div>
            <div class="kpi-note">${calc.manualDmTouchesPerDay} Manual DM + ${calc.emailTouchesNeeded} Email</div>
          </div>
          <div class="kpi-tile">
            <div class="kpi-label">Safe Warmed Inboxes</div>
            <div class="kpi-value is-green">${calc.requiredSafeInboxes}</div>
            <div class="kpi-note">Currently configured: ${(state.inboxes || []).length}</div>
          </div>
          <div class="kpi-tile">
            <div class="kpi-label">Daily Goal (India Focus)</div>
            <div class="kpi-value">${escapeHtml(formatMoney(calc.projectedDailyInr, 'INR'))}</div>
            <div class="kpi-note">26d/mo: ${escapeHtml(formatMoney(calc.projectedMonthlyInr, 'INR'))}</div>
          </div>
          <div class="kpi-tile">
            <div class="kpi-label">Daily Goal (Global Focus)</div>
            <div class="kpi-value">${escapeHtml(formatMoney(calc.projectedDailyUsd, 'USD'))}</div>
            <div class="kpi-note">26d/mo: ${escapeHtml(formatMoney(calc.projectedMonthlyUsd, 'USD'))}</div>
          </div>
        </div>
      </div>
    </section>

    <!-- WEEKLY 10-CLIENT SPRINT TRACKER + RATINGS & SOCIAL PROOF -->
    <section class="mt-lg grid-2">
      <div class="card">
        <div class="card-header">
          <h3 class="card-title">Weekly 10-Client Sprint Tracker</h3>
          <span class="badge badge-gold">${kpis.realClosedCount} / ${sprintGoal} Real Deals</span>
        </div>
        <div class="progress-track">
          <div class="progress-fill is-green" style="width:${sprintPct}%"></div>
        </div>
        <p class="kpi-note mt-sm">${sprintPct}% complete toward your weekly sprint. Starter [SAMPLE] CRM records are excluded so only real closed deals count.</p>
        <div class="pitch-box mt-md">
          <strong>1-Click Trust Proof Line:</strong><br/>${escapeHtml(trustLine)}
        </div>
        <button type="button" class="btn btn-gold mt-sm" data-action="copy-text" data-copy="${escapeHtml(trustLine)}" data-label="Trust Proof Line">📋 Copy Trust Proof Line</button>
      </div>

      <div class="card">
        <div class="card-header">
          <h3 class="card-title">Ratings &amp; Social Proof Manager</h3>
          <span class="badge ${realReviews.length > 0 ? 'badge-green' : 'badge-amber'}">
            ${realReviews.length > 0 ? `${avgRating}★ (${realReviews.length} Verified)` : 'Starter [SAMPLE] Only'}
          </span>
        </div>
        <form id="form-add-review" class="form-grid" novalidate>
          <div class="field">
            <label for="rev-client">Real Client Name &amp; Niche *</label>
            <input class="input" id="rev-client" name="clientName" placeholder="e.g. Meera Jewels — D2C" required />
          </div>
          <div class="field">
            <label for="rev-rating">Rating (1-5★)</label>
            <select class="select" id="rev-rating" name="rating">
              <option value="5" selected>★★★★★ (5.0)</option>
              <option value="4">★★★★ (4.0)</option>
              <option value="3">★★★ (3.0)</option>
            </select>
          </div>
          <div class="field" style="grid-column:1 / -1;">
            <label for="rev-quote">Verified Client Testimonial *</label>
            <input class="input" id="rev-quote" name="quote" placeholder="Paste real client feedback from WhatsApp / Email..." required />
          </div>
          <button type="submit" class="btn btn-outline">+ Save Real Verified Review</button>
        </form>
        <div class="log-list mt-md">
          ${reviews.map((r) => `
            <div class="log-item">
              <div class="card-header" style="margin-bottom:4px;">
                <strong>${escapeHtml(r.clientName)} (${'★'.repeat(safeNumber(r.rating, 5, { min: 1, max: 5 }))})</strong>
                <div class="btn-row">
                  ${r.isSample ? '<span class="badge badge-amber">[SAMPLE]</span>' : '<span class="badge badge-green">VERIFIED</span>'}
                  <button type="button" class="btn btn-sm btn-danger" data-action="delete-review" data-review-id="${escapeHtml(r.id)}">✕</button>
                </div>
              </div>
              <div>${escapeHtml(r.quote)}</div>
            </div>
          `).join('')}
        </div>
      </div>
    </section>
  `;
}

/* ============================================================================
   TAB 3: API AUTOMATION CHANNELS + MULTI-INBOX SAFE ROTATION & AUTO-FAILOVER
   ============================================================================ */
export function renderApiTab(state, ui) {
  const inboxes = state.inboxes || [];
  const totalCap = inboxes.reduce((s, i) => s + safeNumber(i.dailyCap, 12), 0);
  const totalSent = inboxes.reduce((s, i) => s + safeNumber(i.sentToday, 0), 0);
  const origin = typeof window !== 'undefined' && window.location.origin !== 'null'
    ? window.location.origin
    : 'https://your-content-studio.onrender.com';

  return `
    <div class="section-head">
      <div>
        <h2 class="section-title">API Automation &amp; Multi-Inbox Auto-Failover</h2>
        <p class="section-sub">Strictly policy-compliant integrations: HTTPS port-443 cold email rotation (Render Free safe!), Meta Graph Comment-to-DM, Opt-In WhatsApp Cloud API, Form Webhook &amp; Razorpay Sync.</p>
      </div>
      <div class="btn-row">
        <button type="button" class="btn btn-emerald" id="btn-fire-batch" data-action="fire-email-batch" data-batch-size="${safeNumber(ui.emailBatchSize, 6)}">⚡ Fire Batch (${safeNumber(ui.emailBatchSize, 6)} Emails)</button>
        <button type="button" class="btn btn-outline" data-action="auto-heal-email">🩹 Auto-Heal Queue</button>
        <button type="button" class="btn btn-ghost" data-action="reset-inbox-caps">🔄 Reset Daily Caps</button>
      </div>
    </div>

    <div class="policy-banner">
      <div><strong>Render Free SMTP Fix Built-In:</strong> Prioritizes <strong>HTTPS Port-443 Relays</strong> (Gmail Apps Script · Brevo · Resend) before IPv4 Smart-TLS SMTP, with mandatory spintax uniqueness &amp; zero-downtime <code>CAP HIT · COOLDOWN</code> failover.</div>
      <span class="badge badge-gold">Daily Capacity: ${totalSent} / ${totalCap} (${inboxes.length} Inboxes)</span>
    </div>

    <!-- 1. MULTI-INBOX ROTATION & AI AUTO-FAILOVER -->
    <section class="card">
      <div class="card-header">
        <div>
          <h3 class="card-title">1. Multi-Inbox Cold Email Rotation &amp; AI Auto-Failover</h3>
          <span class="muted">Starts with 6 IDs · Scale unlimited to 25–30+ IDs · Instant #1 → #2 → #3 switch on cap hit or error</span>
        </div>
        <div class="btn-row">
          <select class="inline-select" id="batch-size-select" data-action="set-batch-size" aria-label="Email batch size">
            ${[4, 6, 10, 15, 25].map((n) => `<option value="${n}" ${safeNumber(ui.emailBatchSize, 6) === n ? 'selected' : ''}>Batch: ${n} unique emails</option>`).join('')}
          </select>
          <button type="button" class="btn btn-sm btn-danger" data-action="fire-email-error-test">🧪 Test Circuit Failover</button>
        </div>
      </div>

      <div class="grid-3">
        ${inboxes.map((ib) => {
          const pct = Math.min(100, Math.round(safeDivide(ib.sentToday * 100, ib.dailyCap, 0)));
          const cardCls = ib.status === 'SENDING NOW' ? 'is-sending' : (ib.status.includes('CAP') || ib.status.includes('CIRCUIT')) ? 'is-capped' : '';
          const barCls = ib.status.includes('CAP') || ib.status.includes('CIRCUIT') ? 'is-red' : ib.status === 'SENDING NOW' ? 'is-green' : '';
          return `
            <div class="inbox-card ${cardCls}" data-inbox-id="${escapeHtml(ib.id)}">
              <div class="card-header" style="margin-bottom:2px;">
                <strong>${escapeHtml(ib.label)}</strong>
                <div class="btn-row" style="gap:4px;">
                  <span class="badge ${statusBadgeClass(ib.status)}">${escapeHtml(ib.status)}</span>
                  ${inboxes.length > 1 ? `<button type="button" class="btn btn-sm btn-danger" style="min-height:28px; padding:2px 7px;" data-action="delete-inbox" data-inbox-id="${escapeHtml(ib.id)}" title="Remove inbox">✕</button>` : ''}
                </div>
              </div>
              <input class="input mono" type="email" value="${escapeHtml(ib.email)}" aria-label="Sender email for ${escapeHtml(ib.label)}" data-action="update-inbox-email" data-inbox-id="${escapeHtml(ib.id)}" style="min-height:36px; padding:4px 8px; font-size:12px; color:var(--gold-bright);" />
              <div class="muted">${escapeHtml(ib.provider)} · Health: <strong>${safeNumber(ib.health, 98)}%</strong></div>
              <div>
                <div class="card-header" style="margin-bottom:4px; font-size:12px;">
                  <span>Sent / Cap: <strong class="mono">${ib.sentToday} / ${ib.dailyCap}</strong></span>
                  <label style="display:inline-flex; align-items:center; gap:4px;">Cap:
                    <input type="number" min="1" max="100" value="${ib.dailyCap}" data-action="update-inbox-cap" data-inbox-id="${escapeHtml(ib.id)}" style="width:58px; min-height:32px; padding:2px 6px; border-radius:6px; border:1px solid var(--border-strong); background:var(--bg-input);" />
                  </label>
                </div>
                <div class="progress-track"><div class="progress-fill ${barCls}" style="width:${pct}%"></div></div>
              </div>
              ${ib.dailyCap > 50 ? '<span class="badge badge-red">⚠ Cap &gt; 50 risks spam</span>' : ''}
            </div>
          `;
        }).join('')}
      </div>

      <!-- Add Inbox Form -->
      <form id="form-add-inbox" class="form-grid form-grid-3 mt-md" novalidate>
        <div class="field">
          <label for="inbox-email">Add Sending Email ID (Scale to 25-30+)</label>
          <input class="input" id="inbox-email" name="email" type="email" placeholder="outreach7@yourdomain.com" required />
        </div>
        <div class="field">
          <label for="inbox-provider">Transport / Relay</label>
          <select class="select" id="inbox-provider" name="provider">
            <option value="Gmail Apps Script (HTTPS 443)">Gmail Apps Script (HTTPS 443 — Render Safe)</option>
            <option value="Brevo API (HTTPS 443)">Brevo API (HTTPS 443)</option>
            <option value="Resend API (HTTPS 443)">Resend API (HTTPS 443)</option>
            <option value="Zoho Mail (IPv4 Smart TLS)">Zoho Mail (IPv4 Smart TLS)</option>
            <option value="Custom SMTP (IPv4 Port 465)">Custom SMTP (IPv4 Port 465)</option>
          </select>
        </div>
        <div class="field">
          <label for="inbox-cap">Safe Daily Cap (10-15 warm-up, max 45)</label>
          <div class="btn-row">
            <input class="input" id="inbox-cap" name="dailyCap" type="number" min="1" max="100" value="15" style="max-width:96px;" />
            <button type="submit" class="btn btn-gold">+ Add Inbox</button>
          </div>
        </div>
      </form>

      <!-- Failover Audit Log -->
      <div class="mt-md">
        <h4 class="card-title" style="font-size:14px;">Live Failover &amp; Spintax Audit Log</h4>
        <div class="log-list mt-sm" id="failover-log-list">
          ${(state.emailFailoverLog || []).slice(0, 12).map((log) => `
            <div class="log-item">
              <code>[${escapeHtml(log.event)}]</code> ${escapeHtml(log.detail)}
              <span class="muted"> · ${escapeHtml((log.at || '').slice(11, 19))} UTC</span>
            </div>
          `).join('')}
        </div>
      </div>
    </section>

    <!-- 2, 3, 4, 5: POLICY-COMPLIANT WEBHOOK CHANNELS -->
    <section class="grid-2 mt-lg">
      <!-- 2. Instagram Comment-to-DM -->
      <div class="card">
        <div class="card-header">
          <h3 class="card-title">2. Instagram Comment-to-DM (Official API)</h3>
          <span class="badge badge-green">24h Window Enforced</span>
        </div>
        <p class="muted">Triggers ONLY when users comment keywords <strong>SAMPLE</strong>, <strong>PRICE</strong>, <strong>HOOKS</strong>, or <strong>SCRIPTS</strong> within 24 hours.</p>
        <div class="code-snippet">POST ${escapeHtml(origin)}/webhook/meta/instagram</div>
        <form id="form-sim-ig" class="form-grid mt-sm" novalidate>
          <div class="field">
            <label for="sim-ig-user">IG Username</label>
            <input class="input" id="sim-ig-user" name="username" value="@d2c_founder_in" />
          </div>
          <div class="field">
            <label for="sim-ig-comment">Comment Text</label>
            <input class="input" id="sim-ig-comment" name="commentText" value="Send SAMPLE please!" />
          </div>
          <button type="submit" class="btn btn-outline">🧪 Test IG Comment Trigger</button>
        </form>
      </div>

      <!-- 3. WhatsApp Business Cloud API -->
      <div class="card">
        <div class="card-header">
          <h3 class="card-title">3. WhatsApp Business Cloud API</h3>
          <span class="badge badge-amber">Opt-In Only</span>
        </div>
        <p class="muted">Strictly for opted-in utility updates &amp; 24h service window replies. Non-opt-in cold sends are automatically blocked and routed to Manual Queue.</p>
        <div class="code-snippet">POST ${escapeHtml(origin)}/webhook/meta/whatsapp</div>
        <form id="form-sim-wa" class="form-grid mt-sm" novalidate>
          <div class="field">
            <label for="sim-wa-phone">Phone Number</label>
            <input class="input" id="sim-wa-phone" name="phone" value="+91 98100 55210" />
          </div>
          <div class="field">
            <label for="sim-wa-optin">Opt-In Status</label>
            <select class="select" id="sim-wa-optin" name="optIn">
              <option value="true">Opted-In (Inside 24h Window)</option>
              <option value="false">Non-Opt-In Cold (Test Policy Block)</option>
            </select>
          </div>
          <button type="submit" class="btn btn-outline">🧪 Test WA Policy Guard</button>
        </form>
      </div>

      <!-- 4. Website / Form Lead Capture Webhook -->
      <div class="card">
        <div class="card-header">
          <h3 class="card-title">4. Website / Form Lead Capture Webhook</h3>
          <span class="badge badge-gold">Instant CRM + Brochure</span>
        </div>
        <div class="code-snippet">POST ${escapeHtml(origin)}/webhook/new-lead</div>
        <form id="form-sim-lead" class="form-grid mt-sm" novalidate>
          <div class="field">
            <label for="sim-lead-name">Form Lead Name</label>
            <input class="input" id="sim-lead-name" name="name" value="Aurelia Silk House" />
          </div>
          <div class="field">
            <label for="sim-lead-handle">Phone / Handle</label>
            <input class="input" id="sim-lead-handle" name="handle" value="+91 99201 88412" />
          </div>
          <button type="submit" class="btn btn-gold">🧪 Simulate Form Capture</button>
        </form>
      </div>

      <!-- 5. Razorpay Payment Links & Webhook Sync -->
      <div class="card">
        <div class="card-header">
          <h3 class="card-title">5. Razorpay Payment Link &amp; Webhook Sync</h3>
          <span class="badge badge-green">HMAC-SHA256 Verified</span>
        </div>
        <p class="muted"><code>payment_link.paid</code> automatically marks 50% Advance or 50% Final Paid in CRM without duplicates.</p>
        <div class="code-snippet">POST ${escapeHtml(origin)}/webhook/razorpay</div>
        <form id="form-sim-rzp" class="form-grid mt-sm" novalidate>
          <div class="field">
            <label for="sim-rzp-handle">Client Handle / Phone</label>
            <input class="input" id="sim-rzp-handle" name="handle" value="@aaravbotanicals.in" />
          </div>
          <div class="field">
            <label for="sim-rzp-stage">Payment Stage</label>
            <select class="select" id="sim-rzp-stage" name="paymentStage">
              <option value="advance">50% Advance Paid</option>
              <option value="final">50% Final Paid</option>
              <option value="full">100% Full Payment</option>
            </select>
          </div>
          <button type="submit" class="btn btn-emerald">💳 Simulate payment_link.paid</button>
        </form>
      </div>
    </section>

    ${(state.webhookEvents || []).length > 0 ? `
      <section class="card mt-lg">
        <h3 class="card-title">Recent Webhook Event Log</h3>
        <div class="log-list mt-sm">
          ${state.webhookEvents.slice(0, 10).map((e) => `
            <div class="log-item">
              <code>[${escapeHtml(e.status)}]</code> <strong>${escapeHtml(e.channel)}</strong>: ${escapeHtml(e.summary)}
            </div>
          `).join('')}
        </div>
      </section>
    ` : ''}
  `;
}

/* ============================================================================
   TAB 4: CLIENT CRM, PAYMENT LEDGER, FULFILLMENT AGENT #7 & CSV EXPORT
   ============================================================================ */
export function renderCrmTab(state) {
  const kpis = computeCrmKpis(state);
  const clients = state.crmClients || [];

  const planOptionsHtml = (selectedId) => (state.plans || [])
    .map((p) => `<option value="${escapeHtml(p.id)}" ${p.id === selectedId ? 'selected' : ''}>${escapeHtml(`${p.name} (${formatMoney(p.price, p.currency)})`)}</option>`)
    .join('');

  return `
    <div class="section-head">
      <div>
        <h2 class="section-title">Client CRM, Payments &amp; Service Delivery</h2>
        <p class="section-sub">INR &amp; USD kept strictly separated (zero mixed fake sums), auto-calculated 50%/50% balances, dedicated AI Agent #7 service fulfillment, and clean CSV export.</p>
      </div>
      <div class="btn-row">
        <button type="button" class="btn btn-outline" data-action="open-fulfillment" data-client-id="">🤖 Agent #7 Fulfillment Studio</button>
        <button type="button" class="btn btn-gold" id="btn-export-csv" data-action="export-csv">⬇ Export CSV</button>
      </div>
    </div>

    <!-- STRICTLY SEPARATED INR & USD KPI TILES -->
    <div class="grid-4">
      <div class="kpi-tile">
        <div class="kpi-label">🇮🇳 India Booked (INR)</div>
        <div class="kpi-value">${escapeHtml(formatMoney(kpis.inr.booked, 'INR'))}</div>
        <div class="kpi-note">Collected: ${escapeHtml(formatMoney(kpis.inr.collected, 'INR'))} · Due: ${escapeHtml(formatMoney(kpis.inr.pending, 'INR'))}</div>
      </div>
      <div class="kpi-tile">
        <div class="kpi-label">🌍 Global Booked (USD)</div>
        <div class="kpi-value">${escapeHtml(formatMoney(kpis.usd.booked, 'USD'))}</div>
        <div class="kpi-note">Collected: ${escapeHtml(formatMoney(kpis.usd.collected, 'USD'))} · Due: ${escapeHtml(formatMoney(kpis.usd.pending, 'USD'))}</div>
      </div>
      <div class="kpi-tile">
        <div class="kpi-label">Combined Est. (1 USD = ₹${kpis.fxUsdToInr})</div>
        <div class="kpi-value is-green">${escapeHtml(formatMoney(kpis.combinedBookedEstimateInr, 'INR'))}</div>
        <div class="kpi-note">Collected Est.: ${escapeHtml(formatMoney(kpis.combinedCollectedEstimateInr, 'INR'))}</div>
      </div>
      <div class="kpi-tile">
        <div class="kpi-label">★ Focus Plan Share</div>
        <div class="kpi-value is-amber">${kpis.focusPlanSharePct}%</div>
        <div class="kpi-note">${kpis.totalDeals} total (${kpis.realClosedCount} live + ${kpis.totalDeals - kpis.realClosedCount} sample)</div>
      </div>
    </div>

    <!-- Client Ledger -->
    <div class="crm-list mt-lg" id="crm-client-list">
      ${clients.length === 0 ? `
        <div class="card"><p class="muted">No clients yet. Close a lead in Manual Outreach and click "Deal Won".</p></div>
      ` : clients.map((c) => {
        const fin = calculateClientFinancials(c);
        const hasPack = Boolean(c.deliveryPackage);
        return `
          <article class="crm-row-card" data-crm-id="${escapeHtml(c.id)}">
            <div class="crm-row-grid">
              <div>
                <div class="btn-row" style="gap:6px;">
                  <strong>${MARKET_FLAGS[c.market] || '🌍'} ${escapeHtml(c.name)}</strong>
                  ${c.isSample ? '<span class="badge badge-amber">[SAMPLE]</span>' : '<span class="badge badge-green">LIVE CLIENT</span>'}
                </div>
                <div class="mono muted mt-sm">${escapeHtml(c.handle)}</div>
                <div class="muted mt-sm">${escapeHtml(c.deliverables)}</div>
              </div>

              <div>
                <select class="inline-select" aria-label="CRM plan for ${escapeHtml(c.name)}" data-action="crm-change-plan" data-crm-id="${escapeHtml(c.id)}">
                  ${planOptionsHtml(c.planId)}
                </select>
                <div class="muted mt-sm">Total: <strong>${escapeHtml(formatMoney(fin.price, c.currency))}</strong> · Balance Due: <strong style="color:${fin.balanceDue > 0 ? 'var(--amber)' : 'var(--emerald)'};">${escapeHtml(formatMoney(fin.balanceDue, c.currency))}</strong></div>
              </div>

              <div>
                <div style="display:flex; justify-content:space-between; font-size:12px;">
                  <span>Work Progress</span>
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
                <button type="button" class="btn btn-sm ${hasPack ? 'btn-emerald' : 'btn-gold'}" data-action="open-fulfillment" data-client-id="${escapeHtml(c.id)}">
                  ${hasPack ? '📦 View/Edit Services ✓' : '🤖 Ready Services (AI #7)'}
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
export function renderReelsTab(state) {
  const rg = state.reelsGrowth || {};
  const locked = !rg.approved;

  return `
    <div class="section-head">
      <div>
        <h2 class="section-title">AI Reels, Auto-Posting &amp; Paid Ads</h2>
        <p class="section-sub">Standby growth engine — strictly locked by default to protect your ₹1,000–₹2,000 MVP budget until revenue starts.</p>
      </div>
      <span class="badge ${locked ? 'badge-red' : 'badge-green'}" id="reels-lock-badge">
        ${locked ? '🔒 LOCKED · STANDBY (Pending Approval)' : '🔓 APPROVED · ACTIVE'}
      </span>
    </div>

    <div class="policy-banner ${locked ? 'is-locked' : 'is-unlocked'}">
      <div>
        ${locked
          ? '<strong>Zero Ad Spend Guard Active:</strong> AI video generation, auto-posting, and Paid Ads are hard-blocked while <code>reelsGrowth.approved === false</code>. Enter your monthly budget below and click <strong>Approve &amp; Start</strong> once clients start paying.'
          : `<strong>Growth Engine Approved:</strong> Monthly Budget <strong>${escapeHtml(formatMoney(rg.monthlyBudgetInr, 'INR'))}</strong> · YouTube Shorts = <strong>100% Unique Non-Repeating ONLY</strong> · Instagram Smart Repeat Cooldown = <strong>${safeNumber(rg.igCooldownDays, 21)} days</strong> · Paid Ads Gate = <strong>≥${safeNumber(rg.minAdConversionPct, 10)}% Comment-to-DM</strong>.`}
      </div>
    </div>

    <!-- Approval & Budget Controls -->
    <section class="card card-gold">
      <div class="card-header">
        <h3 class="card-title">Budget Approval &amp; Platform Policy Controls</h3>
        <div class="chip-row" style="margin:0;">
          <button type="button" class="chip" data-action="set-reels-budget-preset" data-budget="7500">Starter ₹7.5k (₹6k–8.5k)</button>
          <button type="button" class="chip" data-action="set-reels-budget-preset" data-budget="25000">Growth ₹25k (₹20k–30k)</button>
          <button type="button" class="chip" data-action="set-reels-budget-preset" data-budget="55000">Global Scale ₹55k+</button>
        </div>
      </div>

      <form id="form-reels-approve" class="form-grid form-grid-3" novalidate>
        <div class="field">
          <label for="reels-budget-input">Monthly Budget (INR)</label>
          <input class="input" id="reels-budget-input" name="monthlyBudgetInr" type="number" min="1000" step="500" value="${safeNumber(rg.monthlyBudgetInr, 7500)}" />
        </div>
        <div class="field">
          <label for="reels-cooldown-input">IG Smart Repeat Cooldown (14–30 days)</label>
          <input class="input" id="reels-cooldown-input" name="igCooldownDays" type="number" min="14" max="30" value="${safeNumber(rg.igCooldownDays, 21)}" />
        </div>
        <div class="field" style="justify-content:flex-end;">
          ${locked
            ? '<button type="submit" class="btn btn-gold btn-full" id="btn-approve-reels">🔓 Approve &amp; Start AI Reels &amp; Ads</button>'
            : '<div class="btn-row"><button type="submit" class="btn btn-outline">Save Budget</button><button type="button" class="btn btn-danger" id="btn-lock-reels" data-action="lock-reels">🔒 Re-Lock Standby</button></div>'}
        </div>
      </form>
    </section>

    <!-- Organic Reels Catalog, Deduplication Posting & >=10% Paid Ads Gate -->
    <section class="mt-lg">
      <div class="card-header">
        <h3 class="card-title">Reels Queue · YouTube Unique Guard vs Instagram Cooldown · Paid Ads Gate</h3>
      </div>

      <div class="grid-3">
        ${(rg.reelsCatalog || []).map((reel) => {
          const conv = computeCommentToDmPct(reel);
          const adEligible = conv >= safeNumber(rg.minAdConversionPct, 10);
          return `
            <article class="card">
              <div class="card-header">
                <span class="badge badge-gold mono">${escapeHtml(reel.videoId)}</span>
                <span class="badge ${adEligible ? 'badge-green' : 'badge-red'}">${conv}% Comment→DM ${adEligible ? '(≥10% ✓)' : '(<10% Blocked)'}</span>
              </div>
              <h4 style="margin:4px 0 6px; font-size:15px;">${escapeHtml(reel.title)}</h4>
              <div class="muted">Hash: <code>${escapeHtml(reel.contentHash)}</code> · Trigger: <strong>${escapeHtml(reel.triggerKeyword)}</strong></div>
              <div class="muted mt-sm">Views: ${safeNumber(reel.views, 0).toLocaleString()} · Comments: ${safeNumber(reel.comments, 0)} · DMs: ${safeNumber(reel.dmsTriggered, 0)}</div>
              <div class="btn-row mt-sm">
                <span class="badge ${reel.ytPosted ? 'badge-red' : 'badge-green'}">YT Shorts: ${reel.ytPosted ? 'Posted (Locked Unique)' : 'Unused'}</span>
                <span class="badge">${reel.lastIgPostedAt ? `IG Last: ${escapeHtml(reel.lastIgPostedAt.slice(0, 10))}` : 'IG: Never'}</span>
              </div>
              <div class="btn-row mt-md">
                <button type="button" class="btn btn-sm btn-outline" data-action="queue-reel" data-platform="youtube_shorts" data-video-id="${escapeHtml(reel.videoId)}" ${locked ? 'disabled' : ''}>▶ Queue YT Short</button>
                <button type="button" class="btn btn-sm btn-outline" data-action="queue-reel" data-platform="instagram_reels" data-video-id="${escapeHtml(reel.videoId)}" ${locked ? 'disabled' : ''}>♻ Queue IG Reel</button>
                <button type="button" class="btn btn-sm ${reel.promoted ? 'btn-emerald' : 'btn-gold'}" data-action="promote-reel" data-video-id="${escapeHtml(reel.videoId)}" ${locked || reel.promoted ? 'disabled' : ''}>
                  ${reel.promoted ? '✓ Promoted' : '📣 Boost Paid Ad'}
                </button>
              </div>
            </article>
          `;
        }).join('')}
      </div>

      <!-- Queue Brand-New Unique AI Reel -->
      <div class="card mt-md">
        <h4 class="card-title" style="font-size:14px;">Queue New Unique AI Reel (Tests Hash Dedup on YouTube Shorts)</h4>
        <form id="form-new-reel" class="form-grid form-grid-3 mt-sm" novalidate>
          <div class="field">
            <label for="new-reel-id">Video ID</label>
            <input class="input" id="new-reel-id" name="videoId" placeholder="e.g. REEL-004" required />
          </div>
          <div class="field">
            <label for="new-reel-title">Reel Title</label>
            <input class="input" id="new-reel-title" name="title" placeholder="e.g. 5 WhatsApp Scripts That Double COD Conversions" required />
          </div>
          <div class="field">
            <label for="new-reel-platform">Target Platform</label>
            <div class="btn-row">
              <select class="select" id="new-reel-platform" name="platform">
                <option value="youtube_shorts">YouTube Shorts (100% Unique)</option>
                <option value="instagram_reels">Instagram Reels (Cooldown)</option>
              </select>
              <button type="submit" class="btn btn-gold" ${locked ? 'disabled' : ''}>Queue</button>
            </div>
          </div>
        </form>
      </div>

      <div class="card mt-md">
        <h4 class="card-title" style="font-size:14px;">Reels Policy &amp; Ad Spend Guard Log</h4>
        <div class="log-list mt-sm">
          ${(rg.activityLog || []).slice(0, 10).map((entry) => `
            <div class="log-item">
              <code>[${escapeHtml((entry.level || 'info').toUpperCase())}]</code> ${escapeHtml(entry.message)}
            </div>
          `).join('')}
        </div>
      </div>
    </section>
  `;
}

/* ============================================================================
   TAB 6: DYNAMIC FLEXIBLE PRICING MANAGER (INR + USD + +10% EDGE)
   ============================================================================ */
export function renderPlansTab(state) {
  const cur = state.settings.activeCurrency || 'INR';
  const currencyPlans = (state.plans || []).filter((p) => p.currency === cur);
  const waMenu = buildWhatsappPricingMenu(state.plans, cur, state.settings);

  return `
    <div class="section-head">
      <div>
        <h2 class="section-title">Dynamic Flexible Pricing Manager (${escapeHtml(cur)})</h2>
        <p class="section-sub">Edit any plan's name, price, deliverables, or bonus — changes sync instantly to Manual Queue dropdowns, AI Coach replies, Agent #7 Fulfillment counts, CRM &amp; WhatsApp Pricing Menu.</p>
      </div>
      <div class="btn-row">
        <button type="button" class="btn btn-gold" data-action="copy-pricing-menu">📋 Copy WhatsApp Pricing Menu (${escapeHtml(cur)})</button>
      </div>
    </div>

    <div class="grid-3">
      ${currencyPlans.map((p) => {
        const perAsset = safeDivide(p.price, Math.max(1, safeNumber(p.assetCount, 1)), 0);
        return `
          <form class="plan-card ${p.isFocus ? 'is-focus' : ''}" data-form="edit-plan" data-plan-id="${escapeHtml(p.id)}" novalidate>
            <div class="card-header" style="margin-bottom:4px;">
              <span class="badge ${p.isFocus ? 'badge-gold' : ''}">${p.isFocus ? '★ DEFAULT FOCUS PLAN' : (p.isRetainer ? 'RETAINER' : 'STANDARD')}</span>
              <span class="muted mono">${escapeHtml(formatMoney(perAsset, p.currency))}/asset</span>
            </div>
            <div class="plan-price-display">${escapeHtml(formatMoney(p.price, p.currency))}</div>

            <div class="field">
              <label>Plan Name</label>
              <input class="input" name="name" value="${escapeHtml(p.name)}" required />
            </div>
            <div class="form-grid">
              <div class="field">
                <label>Price (${escapeHtml(p.currency)})</label>
                <input class="input" name="price" type="number" min="1" step="any" value="${p.price}" required />
              </div>
              <div class="field">
                <label>Total Assets</label>
                <input class="input" name="assetCount" type="number" min="1" value="${safeNumber(p.assetCount, 20)}" required />
              </div>
            </div>
            <div class="field">
              <label>Deliverables (+10% vs Market)</label>
              <input class="input" name="deliverables" value="${escapeHtml(p.deliverables)}" required />
            </div>
            <div class="field">
              <label>FREE Bonus Pack</label>
              <input class="input" name="bonus" value="${escapeHtml(p.bonus)}" />
            </div>
            <div class="btn-row mt-sm">
              <button type="submit" class="btn btn-sm btn-gold">💾 Save Plan</button>
              ${!p.isFocus ? `<button type="button" class="btn btn-sm btn-outline" data-action="set-focus-plan" data-plan-id="${escapeHtml(p.id)}">★ Set Focus</button>` : ''}
              ${currencyPlans.length > 1 ? `<button type="button" class="btn btn-sm btn-danger" data-action="delete-plan" data-plan-id="${escapeHtml(p.id)}">🗑</button>` : ''}
            </div>
          </form>
        `;
      }).join('')}
    </div>

    <!-- Add New Custom / Retainer Plan + Live WhatsApp Menu Preview -->
    <section class="grid-2 mt-lg">
      <div class="card">
        <h3 class="card-title">Add Custom or Monthly Retainer Plan (${escapeHtml(cur)})</h3>
        <form id="form-add-plan" class="form-grid mt-sm" novalidate>
          <input type="hidden" name="currency" value="${escapeHtml(cur)}" />
          <div class="field">
            <label for="new-plan-name">Plan Name *</label>
            <input class="input" id="new-plan-name" name="name" placeholder="e.g. Monthly Content Retainer" required />
          </div>
          <div class="field">
            <label for="new-plan-price">Price (${escapeHtml(cur)}) *</label>
            <input class="input" id="new-plan-price" name="price" type="number" min="1" placeholder="${cur === 'INR' ? '4999' : '499'}" required />
          </div>
          <div class="field">
            <label for="new-plan-assets">Total Asset Count</label>
            <input class="input" id="new-plan-assets" name="assetCount" type="number" min="1" value="120" />
          </div>
          <div class="field">
            <label for="new-plan-bonus">FREE Bonus Pack</label>
            <input class="input" id="new-plan-bonus" name="bonus" value="FREE 100 Hashtags + Weekly Strategy Call" />
          </div>
          <div class="field" style="grid-column:1 / -1;">
            <label for="new-plan-deliv">Deliverables *</label>
            <input class="input" id="new-plan-deliv" name="deliverables" placeholder="e.g. 50 Desc · 40 Captions/Hooks · 30 WA Scripts" required />
          </div>
          <div class="btn-row" style="grid-column:1 / -1;">
            <button type="submit" class="btn btn-gold">+ Add Custom Plan</button>
          </div>
        </form>
      </div>

      <div class="card">
        <div class="card-header">
          <h3 class="card-title">Live WhatsApp Pricing Menu Preview</h3>
          <button type="button" class="btn btn-sm btn-outline" data-action="copy-pricing-menu">📋 Copy Menu</button>
        </div>
        <div class="pitch-box" id="wa-pricing-menu-preview">${escapeHtml(waMenu)}</div>
      </div>
    </section>
  `;
}

/* ============================================================================
   TAB 7: APP, SETTINGS, RENDER FREE DEPLOY & INSTALLABLE PWA HUB
   ============================================================================ */
export function renderAppTab(state, ui) {
  const s = state.settings || {};
  const savedGeminiKey = safeStorageGet(STORAGE_KEY_GEMINI, '');
  const origin = typeof window !== 'undefined' && window.location.origin !== 'null'
    ? window.location.origin
    : 'https://your-content-studio.onrender.com';

  return `
    <div class="section-head">
      <div>
        <h2 class="section-title">App Settings, PWA Install &amp; Render Deploy</h2>
        <p class="section-sub">Configure agency UPI/FX details, optional browser-only Gemini API key, install as a mobile/desktop app, or deploy free on Render / Vercel / Oracle Cloud.</p>
      </div>
      <div class="btn-row">
        <button type="button" class="btn btn-gold" id="btn-app-install-guide" data-action="open-install-modal">📲 Install App Guide</button>
        <a class="btn btn-outline" href="/content-studio-standalone.html" download="content-studio-hybrid-os.html">⬇ Standalone HTML</a>
      </div>
    </div>

    <div class="grid-2">
      <!-- Agency Settings -->
      <section class="card">
        <h3 class="card-title">Agency &amp; Payment Configuration</h3>
        <form id="form-settings" class="form-grid mt-sm" novalidate>
          <div class="field">
            <label for="set-agency">Agency Name</label>
            <input class="input" id="set-agency" name="agencyName" value="${escapeHtml(s.agencyName || 'Content Studio')}" required />
          </div>
          <div class="field">
            <label for="set-upi">India UPI ID (50% Advance)</label>
            <input class="input" id="set-upi" name="upiId" value="${escapeHtml(s.upiId || 'contentstudio@upi')}" required />
          </div>
          <div class="field">
            <label for="set-rzp">Global / Razorpay Payment Link</label>
            <input class="input" id="set-rzp" name="razorpayLinkBase" value="${escapeHtml(s.razorpayLinkBase || '')}" />
          </div>
          <div class="field">
            <label for="set-fx">Explicit FX Rate (1 USD → INR)</label>
            <input class="input" id="set-fx" name="fxUsdToInr" type="number" min="1" max="500" step="0.5" value="${safeNumber(s.fxUsdToInr, 85)}" />
          </div>
          <div class="field">
            <label for="set-daily-goal">Daily Paid Clients Goal</label>
            <input class="input" id="set-daily-goal" name="dailyClientGoal" type="number" min="1" max="200" value="${safeNumber(s.dailyClientGoal, 20)}" />
          </div>
          <div class="field">
            <label for="set-sprint-goal">Weekly Sprint Target</label>
            <input class="input" id="set-sprint-goal" name="weeklySprintGoal" type="number" min="1" max="100" value="${safeNumber(s.weeklySprintGoal, 10)}" />
          </div>
          <div class="btn-row" style="grid-column:1 / -1;">
            <button type="submit" class="btn btn-gold">💾 Save Settings</button>
          </div>
        </form>
      </section>

      <!-- Browser-Only Optional Gemini API Key (Never Committed to GitHub) -->
      <section class="card card-gold">
        <div class="card-header">
          <h3 class="card-title">Live Gemini API Key (Optional · Free Tier)</h3>
          <span class="badge ${savedGeminiKey ? 'badge-green' : 'badge-amber'}">${savedGeminiKey ? 'Key Saved Locally ✓' : 'Zero-Cost Engine Active'}</span>
        </div>
        <p class="muted">Powers Live AI Negotiation Coach &amp; Agent #7 Service Fulfillment. Stored ONLY in your browser's private localStorage (never committed to GitHub). Without a key, our zero-cost built-in engines run seamlessly.</p>
        <form id="form-gemini-key" class="mt-sm" novalidate>
          <div class="field">
            <label for="gemini-key-input">Gemini API Key (from aistudio.google.com)</label>
            <input class="input mono" id="gemini-key-input" name="geminiKey" type="password" value="${escapeHtml(savedGeminiKey)}" placeholder="AIza..." autocomplete="off" />
          </div>
          <div class="btn-row mt-sm">
            <button type="submit" class="btn btn-gold">🔑 Save Key Locally</button>
            <button type="button" class="btn btn-danger" data-action="clear-gemini-key">Clear Key</button>
          </div>
        </form>

        <hr style="border:none; border-top:1px solid var(--border-subtle); margin:16px 0;" />
        <h4 class="card-title" style="font-size:14px;">Go Live Clean · Backup &amp; Reset</h4>
        <p class="muted mt-sm"><strong>Clear All Demo Data</strong> removes sample leads, <code>[SAMPLE]</code> CRM entries, <code>[SAMPLE]</code> reviews, demo logs &amp; demo counters while keeping your Plans, Settings (UPI/FX), and real clients untouched.</p>
        <div class="btn-row mt-sm">
          <button type="button" class="btn btn-gold" id="btn-clear-demo-data" data-action="confirm-clear-demo">🧹 Clear All Demo Data (Go Live)</button>
          <button type="button" class="btn btn-outline" data-action="export-json-backup">⬇ Backup JSON</button>
          <button type="button" class="btn btn-danger" data-action="confirm-reset-state">♻ Restore Demo State</button>
        </div>
      </section>
    </div>

    <!-- Render Free Deployment & Gmail Apps Script Port-443 Relay Guide -->
    <section class="card mt-lg">
      <div class="card-header">
        <h3 class="card-title">Render Free Deployment &amp; Port-443 Email Relay Blueprint</h3>
        <span class="badge badge-green">₹0 Hosting · render.yaml Ready</span>
      </div>
      <div class="grid-2">
        <div>
          <p class="muted"><strong>1-Click Render Free Deploy:</strong></p>
          <ol class="muted" style="padding-left:18px; line-height:1.7;">
            <li>Open <strong>dashboard.render.com</strong> → New → <strong>Blueprint</strong>.</li>
            <li>Connect repo <code>SANUJ-Gtron/content-studio-hybrid-os</code> (auto-reads <code>render.yaml</code>).</li>
            <li>Add optional env vars: <code>GEMINI_API_KEY</code>, <code>GAS_EMAIL_RELAY_URL</code> / <code>BREVO_API_KEY</code>, <code>RAZORPAY_WEBHOOK_SECRET</code>.</li>
            <li>Point webhooks to <code>${escapeHtml(origin)}/webhook/new-lead</code> &amp; <code>/webhook/razorpay</code>.</li>
          </ol>
        </div>
        <div>
          <p class="muted"><strong>Free Gmail Apps Script HTTPS Relay (Bypasses Render Free SMTP Block):</strong></p>
          <div class="code-snippet">function doPost(e) {
  var d = JSON.parse(e.postData.contents);
  if (d.secret !== 'YOUR_RELAY_SECRET') return ContentService.createTextOutput('401');
  GmailApp.sendEmail(d.to, d.subject, d.text, { name: d.fromName });
  return ContentService.createTextOutput(JSON.stringify({ ok: true }));
}</div>
        </div>
      </div>
    </section>
  `;
}
