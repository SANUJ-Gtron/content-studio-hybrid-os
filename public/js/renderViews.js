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
  hasDemoEmails,
  hasDemoRecords,
  loadLocalApiKeys,
  safeDivide,
  safeNumber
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
  const demoExists = hasDemoRecords(state);

  return `
    <span class="ribbon-pill">Focus: <strong>★ ${escapeHtml(focus?.name || 'Growth')} (${escapeHtml(formatMoney(focus?.price || 999, cur))})</strong></span>
    <span class="ribbon-pill">Inbox: <strong>${escapeHtml(activeInbox ? `${activeInbox.label} (${activeInbox.sentToday}/${activeInbox.dailyCap})` : 'All Capped')}</strong></span>
    <span class="ribbon-pill">Sprint: <strong>${kpis.realClosedCount}/${safeNumber(state.settings.weeklySprintGoal, 10)}</strong></span>
    <span class="ribbon-pill">Reels: <strong>${reelsLocked ? 'LOCKED' : 'LIVE'}</strong></span>
    <span class="ribbon-pill">${offlineMode ? 'Mode: <strong>Offline</strong>' : 'Sync: <strong>Live ✓</strong>'}</span>
    <button type="button" class="badge badge-gold" style="cursor:pointer;" data-action="jump-setup" data-section="setup-apis-card">🔑 Setup &amp; APIs</button>
    <button type="button" class="badge badge-sky" style="cursor:pointer;" data-action="jump-setup" data-section="setup-emails-card">✉️ My Emails</button>
    ${demoExists ? '<button type="button" class="badge badge-amber" style="cursor:pointer;" data-action="confirm-clear-demo" id="btn-ribbon-clear-demo">🧹 Clear Demo</button>' : ''}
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
    ${renderQuickStartBar(state, ui)}

    <div class="section-head">
      <div>
        <h2 class="section-title">Daily DM Outreach &amp; AI Reply Closer</h2>
        <p class="section-sub">Simple 3-step kaam: ① Client ka ID aur Message copy karke DM bhejein → ② Client ka reply <strong>AI Coach</strong> mein paste karein → ③ Confirm hote hi <strong>Deal Won</strong> dabayein.</p>
      </div>
      <div class="btn-row">
        <button type="button" class="btn btn-outline" data-action="open-fulfillment" data-client-id="">🤖 Client ka Kaam Ready Karein</button>
        <button type="button" class="btn btn-gold" data-action="copy-pricing-menu">📋 Copy ${escapeHtml(cur)} Price List</button>
      </div>
    </div>

    <div class="grid-4">
      <div class="kpi-tile">
        <div class="kpi-label">Total Leads</div>
        <div class="kpi-value">${leads.length}</div>
        <div class="kpi-note">Safe manual DM queue</div>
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
        <div class="kpi-note">${escapeHtml(focusPlan?.name || 'Growth Pack')}</div>
      </div>
    </div>

    <!-- Clean Collapsible Add Lead Card (Open by default when queue empty or toggled) -->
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
          <div class="field">
            <button type="submit" class="btn btn-gold btn-full" id="btn-submit-lead">+ Add Client to Queue</button>
          </div>
        </form>
      </div>
    </details>

    <!-- Status Filter Chips -->
    <div class="chip-row" role="group" aria-label="Filter leads by status">
      ${['All', 'Pending', 'Sent', 'Negotiating', 'Closed Won'].map((st) => `
        <button type="button" class="chip ${filter === st ? 'is-active' : ''}" data-action="filter-leads" data-filter="${escapeHtml(st)}">
          ${escapeHtml(st)} (${st === 'All' ? leads.length : leads.filter((l) => l.status === st).length})
        </button>
      `).join('')}
    </div>

    <!-- Clean Lead Cards -->
    <div class="lead-list">
      ${filtered.length === 0 ? `
        <div class="card">
          <p class="muted">Abhi is list mein koi lead nahi hai. Upar <strong>➕ Naya Client Add Karein</strong> par click karke apna pehla client add karein.</p>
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
                  ${lead.isSample ? '<span class="badge badge-amber">DEMO</span>' : ''}
                </div>
              </div>
              <div class="field" style="min-width: 165px;">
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
              <button type="button" class="btn btn-sm btn-outline" data-action="copy-text" data-copy="${escapeHtml(pitch)}" data-label="Pitch Message">📋 Copy Message</button>
              <button type="button" class="btn btn-sm btn-ghost" data-action="quick-sample" data-lead-id="${escapeHtml(lead.id)}">✨ Copy Sample</button>
              <button type="button" class="btn btn-sm btn-ghost" data-action="rotate-pitch" data-lead-id="${escapeHtml(lead.id)}">🎲 Change Text</button>
              ${lead.status === 'Pending' ? `<button type="button" class="btn btn-sm btn-emerald" data-action="mark-sent" data-lead-id="${escapeHtml(lead.id)}">✓ Mark Sent</button>` : ''}
              ${lead.status !== 'Closed Won' ? `<button type="button" class="btn btn-sm btn-gold" data-action="deal-won" data-lead-id="${escapeHtml(lead.id)}">🏆 Deal Won</button>` : '<span class="badge badge-green">In CRM ✓</span>'}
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
    <div class="helper-hint">Client ne jo reply bheja hai use niche paste karein (ya kisi quick button par click karein) → AI turant clean jawab bana dega!</div>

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
      <label class="muted">Common Client Replies (1-Click Test):</label>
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
      <button type="button" class="btn btn-outline" data-action="quick-sample" data-lead-id="${escapeHtml(lead.id)}">✨ Free Sample Copy</button>
      <button type="button" class="btn btn-emerald" id="btn-coach-deal-won" data-action="deal-won" data-lead-id="${escapeHtml(lead.id)}">🏆 Deal Won → Push to CRM</button>
    </div>
    <p class="muted mt-sm">${hasGeminiKey ? '✨ Live Gemini API active hai.' : '⚡ Built-in Free AI active hai (Live Gemini key App → Setup & APIs mein daal sakte hain).'}</p>

    ${ui.coachResult ? `
      <div class="coach-output-box" id="coach-output-box">
        <div class="card-header" style="margin-bottom:6px;">
          <div class="btn-row">
            <span class="badge badge-gold">${ui.coachResult.source === 'live_gemini' ? '✨ Live Gemini' : '⚡ Built-In AI'}</span>
            <span class="badge badge-green">${safeNumber(ui.coachResult.wordCount, 0)} words (&lt;90 ✓)</span>
            <span class="badge badge-sky">Intent: ${escapeHtml(ui.coachResult.intent || 'closer')}</span>
          </div>
          <button type="button" class="btn btn-sm btn-gold" data-action="copy-text" data-copy="${escapeHtml(ui.coachResult.reply)}" data-label="AI Coach Reply">📋 Copy Reply</button>
        </div>
        <div class="coach-reply-text" id="coach-reply-text">${escapeHtml(ui.coachResult.reply)}</div>
        <div class="muted"><strong>Next Step:</strong> ${escapeHtml(ui.coachResult.nextAction || '')}</div>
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

  const planOptions = (state.plans || [])
    .map((p) => `<option value="${escapeHtml(p.id)}" ${p.id === planId ? 'selected' : ''}>${escapeHtml(`${p.name} (${formatMoney(p.price, p.currency)}) — ${p.deliverables}`)}</option>`)
    .join('');

  return `
    <div class="helper-hint">Customer ne apne business ke baare mein jo description diya hai use niche paste karein — <strong>AI Agent #7</strong> unke plan ke hisaab se saare Descriptions, Hooks, WhatsApp Scripts aur Hashtags ready kar dega!</div>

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
        <textarea class="textarea" id="fulfill-brief" name="clientBrief" rows="4" required placeholder="Client ke products, price range, special quality/USP, delivery speed, aur offers yahan likhein...">${escapeHtml(clientBrief)}</textarea>
      </div>
      <div class="btn-row" style="grid-column: 1 / -1;">
        <button type="submit" class="btn btn-gold" id="btn-run-fulfillment" ${ui.fulfillmentLoading ? 'disabled' : ''}>
          ${ui.fulfillmentLoading ? 'Services Ready Ho Rahi Hain…' : '🤖 Generate Ready-to-Deliver Services'}
        </button>
        ${client && pkg ? `<button type="button" class="btn btn-emerald" data-action="mark-delivered-100" data-client-id="${escapeHtml(client.id)}">✓ Mark 100% Delivered</button>` : ''}
      </div>
    </form>

    ${pkg ? `
      <div class="coach-output-box mt-md" id="fulfillment-output">
        <div class="card-header">
          <div class="btn-row">
            <span class="badge badge-green">✓ Client Pack Ready</span>
            <span class="badge badge-gold">${pkg.counts.descriptions} Desc · ${pkg.counts.captionsAndHooks} Hooks · ${pkg.counts.salesScripts} Scripts · ${pkg.counts.hashtags} Hashtags</span>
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
          <summary style="cursor:pointer; font-weight:700; color:var(--gold-bright);">4. FREE Bonus: Hashtags (${pkg.deliverables.hashtags.length}) &amp; CTA Sheet</summary>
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
        <h2 class="section-title">AI Agents &amp; Country Lead Hunts</h2>
        <p class="section-sub">Yahan aapke 7 AI Agents aur India/USA/UK/UAE Lead Hunts ek clean view mein hain.</p>
      </div>
      <div class="btn-row">
        <button type="button" class="btn btn-gold" data-action="launch-hunt" data-hunt-id="ALL">🚀 Find Leads (All Countries)</button>
      </div>
    </div>

    <!-- HERO CARD: DEDICATED AGENT #7 (Client Description -> Services) -->
    <section class="card card-gold">
      <div class="card-header">
        <div>
          <h3 class="card-title">🤖 Agent #7 — Customer Description se Services Ready Karein</h3>
          <p class="section-sub">Client ne apna brief bheja? Yahan paste karein aur unke plan ke saare Descriptions, Hooks, WA Scripts aur Hashtags 1 click mein bana lein.</p>
        </div>
        <button type="button" class="btn btn-gold" data-action="open-fulfillment" data-client-id="">Open Client Work Builder</button>
      </div>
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
  const origin = typeof window !== 'undefined' && window.location.origin !== 'null'
    ? window.location.origin
    : 'https://your-content-studio.onrender.com';

  return `
    ${renderQuickStartBar(state, ui)}

    <div class="section-head">
      <div>
        <h2 class="section-title">My Sending Emails &amp; Auto-Failover</h2>
        <p class="section-sub">Yahan apne cold email IDs edit/change karein. Jaise hi Inbox #1 ki daily limit poori hoti hai, system automatically Inbox #2 → #3 par switch ho jata hai.</p>
      </div>
      <div class="btn-row">
        <button type="button" class="btn btn-gold" data-action="jump-setup" data-section="setup-emails-card">✏️ Bulk Replace Demo Emails</button>
        <button type="button" class="btn btn-outline" data-action="jump-setup" data-section="setup-apis-card">🔑 Enter API Keys</button>
      </div>
    </div>

    ${demoEmailsActive ? `
      <div class="policy-banner">
        <div><strong>Demo Emails Abhi Dikhe Rahe Hain:</strong> Niche kisi bhi inbox mein apna real email likh kar <strong>💾 Save</strong> dabayein, ya upar <strong>✏️ Bulk Replace Demo Emails</strong> par click karke ek saath sab badal dein!</div>
      </div>
    ` : ''}

    <!-- MULTI-INBOX ROTATION CARDS WITH OBVIOUS SAVE & DELETE BUTTONS -->
    <section class="card">
      <div class="card-header">
        <div>
          <h3 class="card-title">Sending Inboxes (${inboxes.length}) · Daily Capacity: ${totalSent} / ${totalCap}</h3>
          <span class="muted">Har box mein apna email badlein aur <strong>Save</strong> dabayein</span>
        </div>
        <div class="btn-row">
          <select class="inline-select" id="batch-size-select" data-action="set-batch-size" aria-label="Email batch size">
            ${[4, 6, 10, 15, 25].map((n) => `<option value="${n}" ${safeNumber(ui.emailBatchSize, 6) === n ? 'selected' : ''}>Test Batch: ${n} emails</option>`).join('')}
          </select>
          <button type="button" class="btn btn-sm btn-emerald" id="btn-fire-batch" data-action="fire-email-batch" data-batch-size="${safeNumber(ui.emailBatchSize, 6)}">⚡ Fire Batch (${safeNumber(ui.emailBatchSize, 6)})</button>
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
                <input class="input" id="inbox-cap" name="dailyCap" type="number" min="1" max="100" value="15" style="max-width:96px;" />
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
            <button type="button" class="btn btn-sm btn-ghost" data-action="fire-email-error-test">🧪 Test Error Switch</button>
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
        <span>🔌 Advanced Webhooks (Instagram Comment-to-DM · WhatsApp Opt-In · Form · Razorpay)</span>
        <span class="badge badge-sky">4 Official Channels</span>
      </summary>
      <div class="accordion-body grid-2">
        <div class="inbox-card">
          <strong>Instagram Comment-to-DM (Official Meta)</strong>
          <span class="muted">Keywords: SAMPLE, PRICE, HOOKS, SCRIPTS (24h window only)</span>
          <div class="code-snippet">POST ${escapeHtml(origin)}/webhook/meta/instagram</div>
          <form id="form-sim-ig" class="form-grid" novalidate>
            <input class="input" name="username" value="@d2c_founder_in" aria-label="IG username" />
            <input class="input" name="commentText" value="Send SAMPLE please!" aria-label="IG comment" />
            <button type="submit" class="btn btn-sm btn-outline">🧪 Test Trigger</button>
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
            <button type="submit" class="btn btn-sm btn-outline">🧪 Test Guard</button>
          </form>
        </div>

        <div class="inbox-card">
          <strong>Website Form Lead Capture</strong>
          <span class="muted">Website form se aaya lead sidha queue mein add hota hai</span>
          <div class="code-snippet">POST ${escapeHtml(origin)}/webhook/new-lead</div>
          <form id="form-sim-lead" class="form-grid" novalidate>
            <input class="input" name="name" value="Aurelia Silk House" aria-label="Lead name" />
            <input class="input" name="handle" value="+91 99201 88412" aria-label="Lead handle" />
            <button type="submit" class="btn btn-sm btn-gold">🧪 Test Form Lead</button>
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
            <button type="submit" class="btn btn-sm btn-emerald">💳 Test Paid Sync</button>
          </form>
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
        return `
          <article class="crm-row-card" data-crm-id="${escapeHtml(c.id)}">
            <div class="crm-row-grid">
              <div>
                <div class="btn-row" style="gap:6px;">
                  <strong>${MARKET_FLAGS[c.market] || '🌍'} ${escapeHtml(c.name)}</strong>
                  ${c.isSample ? '<span class="badge badge-amber">DEMO</span>' : '<span class="badge badge-green">LIVE CLIENT</span>'}
                </div>
                <div class="mono muted mt-sm">${escapeHtml(c.handle)}</div>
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
                <button type="button" class="btn btn-sm ${hasPack ? 'btn-emerald' : 'btn-gold'}" data-action="open-fulfillment" data-client-id="${escapeHtml(c.id)}">
                  ${hasPack ? '📦 View Services ✓' : '🤖 Ready Services (AI #7)'}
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
   TAB 7 (APP): EASY ALL-IN-ONE SETUP HUB — EMAILS · API KEYS · AGENCY · GO LIVE
   ============================================================================ */
export function renderAppTab(state, ui) {
  const s = state.settings || {};
  const inboxes = state.inboxes || [];
  const keys = loadLocalApiKeys();
  const demoEmailsActive = hasDemoEmails(state);
  const currentEmailsText = inboxes.map((ib) => ib.email).join('\n');
  const origin = typeof window !== 'undefined' && window.location.origin !== 'null'
    ? window.location.origin
    : 'https://your-content-studio.onrender.com';

  return `
    <div class="section-head">
      <div>
        <h2 class="section-title">Easy Setup Hub — Apne Emails, API Keys &amp; UPI</h2>
        <p class="section-sub">Sab kuch ek hi jagah simple 3 steps mein! Yahan apne emails badlein, API keys daalein, aur demo data clear karein.</p>
      </div>
      <div class="btn-row">
        <button type="button" class="btn btn-gold" id="btn-clear-demo-data" data-action="confirm-clear-demo">🧹 Clear All Demo Data</button>
        <button type="button" class="btn btn-outline" id="btn-app-install-guide" data-action="open-install-modal">📲 Install App</button>
      </div>
    </div>

    <!-- ======================================================================
         STEP 1: APNE SENDING EMAILS YAHAN CHANGE KAREIN (DEMO EMAILS HATAO!)
         ====================================================================== -->
    <section class="card card-gold" id="setup-emails-card">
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
              <input class="input" id="bulk-emails-cap" name="dailyCap" type="number" min="1" max="100" value="15" />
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
         STEP 2: APNI API KEYS YAHAN DAALEIN (HAR API KA ALAG CLEAR BOX!)
         ====================================================================== -->
    <section class="card mt-lg" id="setup-apis-card">
      <div class="card-header">
        <div style="display:flex; align-items:center;">
          <span class="step-badge-circle">2</span>
          <div>
            <h3 class="card-title">Apni API Keys Yahan Daalein (Sab Ek Jagah!)</h3>
            <span class="muted">Keys aapke browser aur live session mein safely save hoti hain (GitHub par kabhi nahi jaati)</span>
          </div>
        </div>
        <button type="button" class="btn btn-sm btn-outline" data-action="copy-render-env">📋 Copy Keys for Render</button>
      </div>

      <div class="grid-2 mt-sm">
        <!-- 2A: Gemini AI Key -->
        <form id="form-api-gemini" class="inbox-card" novalidate>
          <div class="card-header" style="margin-bottom:2px;">
            <strong>✨ 1. Gemini AI API Key (FREE)</strong>
            <span class="badge ${keys.GEMINI_API_KEY ? 'badge-green' : 'badge-amber'}">${keys.GEMINI_API_KEY ? 'Connected ✓' : 'Optional'}</span>
          </div>
          <p class="muted">AI Reply Coach aur Agent #7 (Client ka kaam ready karne) ke liye. Free key milti hai <strong>aistudio.google.com</strong> se. Bina key ke bhi built-in AI chalta hai.</p>
          <div class="field">
            <label for="api-gemini-key">GEMINI_API_KEY</label>
            <input class="input mono" id="api-gemini-key" name="GEMINI_API_KEY" type="password" value="${escapeHtml(keys.GEMINI_API_KEY || '')}" placeholder="AIzaSy..." autocomplete="off" />
          </div>
          <div class="btn-row">
            <button type="submit" class="btn btn-sm btn-gold">💾 Save Gemini Key</button>
            <button type="button" class="btn btn-sm btn-ghost" data-action="clear-gemini-key">Clear</button>
          </div>
        </form>

        <!-- 2B: Email Sending API (Render Free Safe!) -->
        <form id="form-api-email" class="inbox-card" novalidate>
          <div class="card-header" style="margin-bottom:2px;">
            <strong>📧 2. Cold Email Sending API (Render Free Safe)</strong>
            <span class="badge ${(keys.GAS_EMAIL_RELAY_URL || keys.BREVO_API_KEY || keys.RESEND_API_KEY) ? 'badge-green' : 'badge-amber'}">${(keys.GAS_EMAIL_RELAY_URL || keys.BREVO_API_KEY || keys.RESEND_API_KEY) ? 'Connected ✓' : 'Pick Any 1'}</span>
          </div>
          <p class="muted">Render Free SMTP block karta hai — isliye niche me se <strong>koi 1 FREE option</strong> daalein:</p>
          <div class="field">
            <label for="api-brevo">Brevo API Key (300 emails/day FREE — brevo.com)</label>
            <input class="input mono" id="api-brevo" name="BREVO_API_KEY" type="password" value="${escapeHtml(keys.BREVO_API_KEY || '')}" placeholder="xkeysib-..." autocomplete="off" />
          </div>
          <div class="field">
            <label for="api-resend">Resend API Key (100 emails/day FREE — resend.com)</label>
            <input class="input mono" id="api-resend" name="RESEND_API_KEY" type="password" value="${escapeHtml(keys.RESEND_API_KEY || '')}" placeholder="re_..." autocomplete="off" />
          </div>
          <div class="field">
            <label for="api-gas-url">Ya Gmail Apps Script Relay URL (100% Free Gmail)</label>
            <input class="input mono" id="api-gas-url" name="GAS_EMAIL_RELAY_URL" type="url" value="${escapeHtml(keys.GAS_EMAIL_RELAY_URL || '')}" placeholder="https://script.google.com/macros/s/.../exec" />
          </div>
          <div class="field">
            <label for="api-gas-secret">Gmail Relay Secret (Optional)</label>
            <input class="input mono" id="api-gas-secret" name="GAS_EMAIL_RELAY_SECRET" type="password" value="${escapeHtml(keys.GAS_EMAIL_RELAY_SECRET || '')}" placeholder="my-secret-pass" autocomplete="off" />
          </div>
          <button type="submit" class="btn btn-sm btn-gold">💾 Save Email APIs</button>
        </form>

        <!-- 2C: Razorpay Keys -->
        <form id="form-api-razorpay" class="inbox-card" novalidate>
          <div class="card-header" style="margin-bottom:2px;">
            <strong>💳 3. Razorpay Payment Keys (Optional)</strong>
            <span class="badge ${keys.RAZORPAY_KEY_ID ? 'badge-green' : 'badge-amber'}">${keys.RAZORPAY_KEY_ID ? 'Connected ✓' : 'Optional'}</span>
          </div>
          <p class="muted">Razorpay Dashboard → Settings → API Keys &amp; Webhooks (Webhook URL: <code>${escapeHtml(origin)}/webhook/razorpay</code>)</p>
          <div class="form-grid">
            <div class="field"><label for="api-rzp-id">RAZORPAY_KEY_ID</label><input class="input mono" id="api-rzp-id" name="RAZORPAY_KEY_ID" value="${escapeHtml(keys.RAZORPAY_KEY_ID || '')}" placeholder="rzp_live_..." /></div>
            <div class="field"><label for="api-rzp-sec">RAZORPAY_KEY_SECRET</label><input class="input mono" id="api-rzp-sec" name="RAZORPAY_KEY_SECRET" type="password" value="${escapeHtml(keys.RAZORPAY_KEY_SECRET || '')}" autocomplete="off" /></div>
          </div>
          <div class="field"><label for="api-rzp-wh">RAZORPAY_WEBHOOK_SECRET</label><input class="input mono" id="api-rzp-wh" name="RAZORPAY_WEBHOOK_SECRET" type="password" value="${escapeHtml(keys.RAZORPAY_WEBHOOK_SECRET || '')}" autocomplete="off" /></div>
          <button type="submit" class="btn btn-sm btn-gold">💾 Save Razorpay Keys</button>
        </form>

        <!-- 2D: Meta Instagram & WhatsApp Keys -->
        <form id="form-api-meta" class="inbox-card" novalidate>
          <div class="card-header" style="margin-bottom:2px;">
            <strong>📱 4. Instagram &amp; WhatsApp Official API (Optional)</strong>
            <span class="badge ${(keys.META_IG_ACCESS_TOKEN || keys.META_WA_ACCESS_TOKEN) ? 'badge-green' : 'badge-amber'}">${(keys.META_IG_ACCESS_TOKEN || keys.META_WA_ACCESS_TOKEN) ? 'Connected ✓' : 'Later / Optional'}</span>
          </div>
          <p class="muted">Sirf Comment-to-DM aur Opt-In WhatsApp ke liye (Cold DM aap Manual tab se bina API ke kar sakte hain).</p>
          <div class="form-grid">
            <div class="field"><label for="api-meta-verify">META_VERIFY_TOKEN</label><input class="input mono" id="api-meta-verify" name="META_VERIFY_TOKEN" value="${escapeHtml(keys.META_VERIFY_TOKEN || '')}" placeholder="my-verify-token" /></div>
            <div class="field"><label for="api-meta-secret">META_APP_SECRET</label><input class="input mono" id="api-meta-secret" name="META_APP_SECRET" type="password" value="${escapeHtml(keys.META_APP_SECRET || '')}" autocomplete="off" /></div>
          </div>
          <div class="field"><label for="api-meta-ig">META_IG_ACCESS_TOKEN</label><input class="input mono" id="api-meta-ig" name="META_IG_ACCESS_TOKEN" type="password" value="${escapeHtml(keys.META_IG_ACCESS_TOKEN || '')}" autocomplete="off" /></div>
          <div class="field"><label for="api-meta-wa">META_WA_ACCESS_TOKEN</label><input class="input mono" id="api-meta-wa" name="META_WA_ACCESS_TOKEN" type="password" value="${escapeHtml(keys.META_WA_ACCESS_TOKEN || '')}" autocomplete="off" /></div>
          <button type="submit" class="btn btn-sm btn-gold">💾 Save Meta API Keys</button>
        </form>
      </div>

      <div class="helper-hint mt-md">
        <strong>Render Free par permanent save karne ka shortcut:</strong> Upar apni keys daal kar <strong>📋 Copy Keys for Render</strong> dabayein → Render Dashboard → Environment → Paste kar dein (aur <code>START_CLEAN=true</code> set kar dein taaki restart par demo data wapas na aaye).
      </div>
    </section>

    <!-- ======================================================================
         STEP 3: APNI AGENCY, UPI ID & BACKUP / INSTALL
         ====================================================================== -->
    <section class="card mt-lg" id="setup-agency-card">
      <div class="card-header">
        <div style="display:flex; align-items:center;">
          <span class="step-badge-circle">3</span>
          <div>
            <h3 class="card-title">Apni Agency Info, UPI ID &amp; Offline Backup</h3>
            <span class="muted">Aapka Naam aur UPI ID sabhi AI replies aur WhatsApp Price Menu mein auto-fill ho jata hai</span>
          </div>
        </div>
      </div>

      <form id="form-settings" class="form-grid form-grid-3 mt-sm" novalidate>
        <div class="field"><label for="set-agency">Agency Name</label><input class="input" id="set-agency" name="agencyName" value="${escapeHtml(s.agencyName || 'Content Studio')}" required /></div>
        <div class="field"><label for="set-upi">India UPI ID (50% Advance)</label><input class="input" id="set-upi" name="upiId" value="${escapeHtml(s.upiId || 'contentstudio@upi')}" required /></div>
        <div class="field"><label for="set-rzp">Global / Razorpay Link</label><input class="input" id="set-rzp" name="razorpayLinkBase" value="${escapeHtml(s.razorpayLinkBase || '')}" /></div>
        <div class="field"><label for="set-fx">1 USD → INR Rate</label><input class="input" id="set-fx" name="fxUsdToInr" type="number" min="1" max="500" step="0.5" value="${safeNumber(s.fxUsdToInr, 85)}" /></div>
        <div class="field"><label for="set-daily-goal">Daily Clients Goal</label><input class="input" id="set-daily-goal" name="dailyClientGoal" type="number" min="1" max="200" value="${safeNumber(s.dailyClientGoal, 20)}" /></div>
        <div class="field"><label for="set-sprint-goal">Weekly Sprint Target</label><input class="input" id="set-sprint-goal" name="weeklySprintGoal" type="number" min="1" max="100" value="${safeNumber(s.weeklySprintGoal, 10)}" /></div>
        <div class="btn-row" style="grid-column:1 / -1;">
          <button type="submit" class="btn btn-gold">💾 Save Agency Info</button>
          <a class="btn btn-outline" href="/content-studio-standalone.html" download="content-studio-hybrid-os.html">⬇ Download Offline HTML</a>
          <button type="button" class="btn btn-ghost" data-action="export-json-backup">⬇ Backup JSON</button>
          <button type="button" class="btn btn-danger" data-action="confirm-reset-state">♻ Restore Demo State</button>
        </div>
      </form>
    </section>

    <details class="accordion-card mt-md">
      <summary>
        <span>📄 Free Gmail Apps Script Code (Render Free par Free Gmail bhejne ke liye)</span>
        <span class="badge badge-green">Copy-Paste 5 Lines</span>
      </summary>
      <div class="accordion-body">
        <p class="muted"><strong>script.google.com</strong> par jaayein → New Project → ye code paste karein → Deploy → Web App (Anyone) → milne wala URL upar <strong>Step 2 → Gmail Apps Script Relay URL</strong> mein paste kar dein:</p>
        <div class="code-snippet">function doPost(e) {
  var d = JSON.parse(e.postData.contents);
  if (d.secret !== 'YOUR_RELAY_SECRET') return ContentService.createTextOutput('401');
  GmailApp.sendEmail(d.to, d.subject, d.text, { name: d.fromName });
  return ContentService.createTextOutput(JSON.stringify({ ok: true }));
}</div>
      </div>
    </details>
  `;
}
