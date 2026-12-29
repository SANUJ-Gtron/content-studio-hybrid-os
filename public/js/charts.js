/* ============================================================================
   Content Studio — Hybrid OS | Animated Real-Time SVG Analytics Charts (V2)
   - Zero external CDN dependencies (works offline & in standalone HTML!)
   - 100% crash-proof on empty / zero-record genuine states (never NaN/Infinity)
   - Strict INR vs USD currency separation (never mixes raw currency figures)
   ============================================================================ */

import {
  calculateScaleMetrics,
  computeCrmKpis,
  escapeHtml,
  findPlanOrFocus,
  formatMoney,
  safeDivide,
  safeNumber
} from './clientEngine.js';

const PLAN_PALETTE = ['#f5d061', '#34d399', '#60a5fa', '#d4af37', '#fbbf24', '#a78bfa', '#f472b6'];

/**
 * Bundled crisp inline editorial vector art for the Studio Hero Banner.
 */
export function renderEditorialHeroSvg() {
  return `
    <svg class="studio-hero-art" viewBox="0 0 260 170" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <defs>
        <linearGradient id="heroGoldLine" x1="0" y1="0" x2="260" y2="170" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stop-color="#F7E08B" stop-opacity="0.95"/>
          <stop offset="55%" stop-color="#D4AF37" stop-opacity="0.65"/>
          <stop offset="100%" stop-color="#34D399" stop-opacity="0.35"/>
        </linearGradient>
      </defs>
      <circle cx="196" cy="76" r="56" stroke="url(#heroGoldLine)" stroke-width="1.2" stroke-dasharray="4 5"/>
      <circle cx="196" cy="76" r="36" stroke="url(#heroGoldLine)" stroke-width="1"/>
      <path d="M22 146 C 72 110, 128 128, 174 68 C 192 44, 218 32, 248 24" stroke="url(#heroGoldLine)" stroke-width="2" stroke-linecap="round"/>
      <path d="M196 36 L200 48 L212 52 L200 56 L196 68 L192 56 L180 52 L192 48 Z" fill="#F7E08B" fill-opacity="0.85"/>
      <rect x="44" y="34" width="66" height="4" rx="2" fill="#D4AF37" fill-opacity="0.45"/>
      <rect x="44" y="45" width="46" height="3" rx="1.5" fill="#F7E08B" fill-opacity="0.3"/>
      <rect x="44" y="55" width="56" height="3" rx="1.5" fill="#34D399" fill-opacity="0.35"/>
      <circle cx="174" cy="68" r="4" fill="#F7E08B"/>
      <circle cx="122" cy="116" r="3.5" fill="#34D399"/>
    </svg>
  `;
}

/**
 * 1. Revenue & Profit Trend (Animated Area/Line Chart)
 * Strictly separates INR and USD. Renders clean 0 baseline when empty.
 */
export function renderRevenueTrendChart(state, currency = 'INR') {
  const cur = currency === 'USD' ? 'USD' : 'INR';
  const rawSeries = Array.isArray(state.analyticsSeries) ? state.analyticsSeries : [];
  const kpis = computeCrmKpis(state);

  let points = [];
  if (rawSeries.length > 0) {
    points = rawSeries.map((pt, idx) => ({
      label: String(pt.label || `D${idx + 1}`).slice(0, 6),
      booked: safeNumber(cur === 'USD' ? pt.usdBooked : pt.inrBooked, 0, { min: 0 }),
      collected: safeNumber(cur === 'USD' ? pt.usdCollected : pt.inrCollected, 0, { min: 0 })
    }));
  } else {
    // Derive from genuine CRM clients if present, else clean 7-day zero baseline
    const matchingClients = (state.crmClients || []).filter((c) => (c.currency || 'INR') === cur);
    const bookedNow = cur === 'USD' ? kpis.usd.booked : kpis.inr.booked;
    const collectedNow = cur === 'USD' ? kpis.usd.collected : kpis.inr.collected;
    const labels = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Today'];
    points = labels.map((label, idx) => ({
      label,
      booked: idx === labels.length - 1 && matchingClients.length > 0 ? bookedNow : 0,
      collected: idx === labels.length - 1 && matchingClients.length > 0 ? collectedNow : 0
    }));
  }

  const maxVal = Math.max(
    1,
    ...points.map((p) => Math.max(p.booked, p.collected))
  );
  const allZero = points.every((p) => p.booked === 0 && p.collected === 0);

  const W = 520;
  const H = 190;
  const padL = 44;
  const padR = 16;
  const padT = 18;
  const padB = 30;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const stepX = points.length > 1 ? plotW / (points.length - 1) : plotW;

  const toX = (i) => Number((padL + i * stepX).toFixed(1));
  const toY = (v) => Number((padT + plotH - (allZero ? 0 : safeDivide(v, maxVal, 0) * plotH)).toFixed(1));

  const bookedCoords = points.map((p, i) => [toX(i), toY(p.booked)]);
  const collectedCoords = points.map((p, i) => [toX(i), toY(p.collected)]);

  const bookedLine = bookedCoords.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x},${y}`).join(' ');
  const collectedLine = collectedCoords.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x},${y}`).join(' ');
  const baseY = padT + plotH;
  const bookedArea = `${bookedLine} L${toX(points.length - 1)},${baseY} L${toX(0)},${baseY} Z`;

  const gridLines = [0, 0.5, 1].map((ratio) => {
    const y = Number((padT + plotH - ratio * plotH).toFixed(1));
    const val = allZero ? 0 : Math.round(maxVal * ratio);
    return `
      <line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" stroke="rgba(255,255,255,0.08)" stroke-dasharray="3 4"/>
      <text x="${padL - 6}" y="${y + 4}" text-anchor="end" fill="#8b95a7" font-size="10" font-family="monospace">${escapeHtml(val === 0 ? '0' : cur === 'USD' ? `$${val}` : `₹${val}`)}</text>
    `;
  }).join('');

  const totalBooked = points.reduce((s, p) => s + p.booked, 0);
  const totalCollected = points.reduce((s, p) => s + p.collected, 0);

  return `
    <div class="chart-wrap" data-chart="revenue-trend">
      <svg class="chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Revenue and Profit Trend (${cur})">
        <defs>
          <linearGradient id="revAreaGold" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#D4AF37" stop-opacity="0.38"/>
            <stop offset="100%" stop-color="#D4AF37" stop-opacity="0.02"/>
          </linearGradient>
        </defs>
        ${gridLines}
        <path d="${bookedArea}" fill="url(#revAreaGold)"/>
        <path d="${bookedLine}" fill="none" stroke="#F5D061" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" class="chart-line-anim"/>
        <path d="${collectedLine}" fill="none" stroke="#34D399" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="5 3" class="chart-line-anim"/>
        ${points.map((p, i) => `
          <g>
            <circle cx="${bookedCoords[i][0]}" cy="${bookedCoords[i][1]}" r="4" fill="#0B0D10" stroke="#F5D061" stroke-width="2">
              <title>${escapeHtml(p.label)}: Booked ${escapeHtml(formatMoney(p.booked, cur))} · Collected ${escapeHtml(formatMoney(p.collected, cur))}</title>
            </circle>
            <circle cx="${collectedCoords[i][0]}" cy="${collectedCoords[i][1]}" r="3.2" fill="#34D399">
              <title>${escapeHtml(p.label)} Collected: ${escapeHtml(formatMoney(p.collected, cur))}</title>
            </circle>
            <text x="${bookedCoords[i][0]}" y="${H - 8}" text-anchor="middle" fill="#a8b3c4" font-size="10.5">${escapeHtml(p.label)}</text>
          </g>
        `).join('')}
      </svg>
    </div>
    <div class="chart-legend mt-sm">
      <span><i class="legend-dot" style="background:#F5D061;"></i>Booked (${cur}): <strong class="mono">${escapeHtml(formatMoney(totalBooked, cur))}</strong></span>
      <span><i class="legend-dot" style="background:#34D399;"></i>Collected (${cur}): <strong class="mono">${escapeHtml(formatMoney(totalCollected, cur))}</strong></span>
    </div>
    ${allZero ? '<div class="empty-chart-note mt-sm">Genuine workspace is at <strong>0</strong> — ready for your first live deal! Close a client or run a Live Hunt to animate your revenue curve.</div>' : ''}
  `;
}

/**
 * 2. Outreach-to-Close Funnel (Animated Bar/Funnel Chart)
 * Tracks Touches Sent → Replies → Samples → Negotiating → Paid Clients.
 */
export function renderOutreachFunnelChart(state) {
  const leads = state.leads || [];
  const crm = state.crmClients || [];
  const inboxes = state.inboxes || [];
  const series = Array.isArray(state.analyticsSeries) ? state.analyticsSeries : [];

  const inboxSent = inboxes.reduce((s, ib) => s + safeNumber(ib.sentToday, 0, { min: 0 }), 0);
  const seriesTouches = series.reduce((s, pt) => s + safeNumber(pt.touches, 0, { min: 0 }), 0);
  const seriesReplies = series.reduce((s, pt) => s + safeNumber(pt.replies, 0, { min: 0 }), 0);

  const leadsTouched = leads.filter((l) => l.status !== 'Pending').length;
  const leadsReplied = leads.filter((l) => Boolean(l.lastClientReply) || l.status === 'Negotiating' || l.status === 'Closed Won').length;
  const samplesSent = leads.filter((l) => safeNumber(l.stage, 1) >= 2).length;
  const negotiating = leads.filter((l) => l.status === 'Negotiating' || safeNumber(l.stage, 1) >= 4).length;
  const paidClients = crm.filter((c) => c.advancePaid || c.finalPaid).length;

  const stages = [
    { label: 'Touches', count: Math.max(leadsTouched + inboxSent, seriesTouches), color: '#60a5fa' },
    { label: 'Replies', count: Math.max(leadsReplied, seriesReplies), color: '#fbbf24' },
    { label: 'Samples', count: Math.max(samplesSent, Math.min(leadsReplied, samplesSent)), color: '#d4af37' },
    { label: 'Talking', count: negotiating, color: '#f5d061' },
    { label: 'Paid', count: paidClients, color: '#34d399' }
  ];

  const maxCount = Math.max(1, ...stages.map((st) => st.count));
  const allZero = stages.every((st) => st.count === 0);

  const W = 500;
  const H = 185;
  const padL = 16;
  const padR = 16;
  const padT = 26;
  const padB = 34;
  const plotH = H - padT - padB;
  const slotW = (W - padL - padR) / stages.length;
  const barW = Math.min(54, slotW * 0.56);

  return `
    <div class="chart-wrap" data-chart="outreach-funnel">
      <svg class="chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Outreach to Close Funnel">
        <line x1="${padL}" y1="${padT + plotH}" x2="${W - padR}" y2="${padT + plotH}" stroke="rgba(255,255,255,0.12)"/>
        ${stages.map((st, idx) => {
          const cx = padL + idx * slotW + slotW / 2;
          const x = Number((cx - barW / 2).toFixed(1));
          const ratio = allZero ? 0 : safeDivide(Math.sqrt(Math.max(0, st.count)), Math.sqrt(maxCount), 0);
          const h = allZero ? 4 : (st.count === 0 ? 4 : Math.max(14, Math.round(ratio * plotH)));
          const y = padT + plotH - h;
          const pctOfTop = stages[0].count > 0 ? Math.round(safeDivide(st.count * 100, stages[0].count, 0)) : 0;
          return `
            <g>
              <rect x="${x}" y="${y}" width="${barW}" height="${h}" rx="7" fill="${st.color}" fill-opacity="${allZero ? '0.28' : '0.86'}" class="chart-bar-anim" style="animation-delay:${idx * 0.08}s;">
                <title>${escapeHtml(st.label)}: ${st.count} (${pctOfTop}%)</title>
              </rect>
              <text x="${cx}" y="${y - 7}" text-anchor="middle" fill="#f3f5f8" font-size="12" font-weight="700" font-family="monospace">${st.count}</text>
              <text x="${cx}" y="${H - 12}" text-anchor="middle" fill="#a8b3c4" font-size="11">${escapeHtml(st.label)}</text>
            </g>
          `;
        }).join('')}
      </svg>
    </div>
    ${allZero ? '<div class="empty-chart-note mt-sm">Funnel is clean at <strong>0</strong> — add a genuine lead or send your first DM to track live conversion stages.</div>' : `
      <div class="chart-legend mt-sm">
        <span>Close Rate (Paid / Touches): <strong class="mono">${stages[0].count > 0 ? safeDivide(paidClients * 100, stages[0].count, 0).toFixed(1) : '0.0'}%</strong></span>
        <span>Active Manual Queue: <strong class="mono">${leads.length}</strong></span>
      </div>
    `}
  `;
}

/**
 * 3. Plan Sales Mix (Animated SVG Donut Chart)
 * Tracks ₹499 vs ₹999 ★ vs ₹1,499 vs Global $49/$99/$199 deal share.
 */
export function renderPlanMixDonutChart(state) {
  const crm = state.crmClients || [];
  const plans = state.plans || [];

  const countsByPlan = new Map();
  for (const c of crm) {
    const plan = plans.find((p) => p.id === c.planId);
    const key = plan ? plan.id : (c.planId || c.planName || 'custom');
    const label = plan
      ? `${plan.isFocus ? '★ ' : ''}${plan.name} (${formatMoney(plan.price, plan.currency)})`
      : `${c.planName || 'Custom'} (${formatMoney(c.price, c.currency || 'INR')})`;
    const prev = countsByPlan.get(key) || { key, label, count: 0 };
    prev.count += 1;
    countsByPlan.set(key, prev);
  }

  const slices = [...countsByPlan.values()].sort((a, b) => b.count - a.count);
  const totalDeals = crm.length;

  const size = 168;
  const cx = size / 2;
  const cy = size / 2;
  const r = 58;
  const circumference = 2 * Math.PI * r;

  let offset = 0;
  const segmentsSvg = totalDeals === 0
    ? `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="rgba(212,175,55,0.22)" stroke-width="18" stroke-dasharray="6 6"/>`
    : slices.map((sl, idx) => {
        const frac = safeDivide(sl.count, totalDeals, 0);
        const len = frac * circumference;
        const color = PLAN_PALETTE[idx % PLAN_PALETTE.length];
        const seg = `
          <circle
            cx="${cx}"
            cy="${cy}"
            r="${r}"
            fill="none"
            stroke="${color}"
            stroke-width="18"
            stroke-dasharray="${len.toFixed(2)} ${(circumference - len).toFixed(2)}"
            stroke-dashoffset="${(-offset).toFixed(2)}"
            transform="rotate(-90 ${cx} ${cy})"
          >
            <title>${escapeHtml(sl.label)}: ${sl.count} deal(s) (${Math.round(frac * 100)}%)</title>
          </circle>
        `;
        offset += len;
        return seg;
      }).join('');

  return `
    <div style="display:flex; flex-wrap:wrap; align-items:center; justify-content:center; gap:16px;" data-chart="plan-mix">
      <svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" role="img" aria-label="Plan Sales Mix Donut Chart" style="flex-shrink:0;">
        <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="rgba(255,255,255,0.06)" stroke-width="18"/>
        ${segmentsSvg}
        <text x="${cx}" y="${cy - 4}" text-anchor="middle" fill="#f7e08b" font-size="22" font-weight="800" font-family="monospace">${totalDeals}</text>
        <text x="${cx}" y="${cy + 14}" text-anchor="middle" fill="#a8b3c4" font-size="11">${totalDeals === 1 ? 'Closed Deal' : 'Closed Deals'}</text>
      </svg>

      <div style="flex:1 1 180px; min-width:0; display:flex; flex-direction:column; gap:8px;">
        ${totalDeals === 0 ? `
          <div class="empty-chart-note">0 closed deals right now. Close a lead via <strong>🏆 Deal Won</strong> to see your ₹999 ★ vs $99 ★ sales mix.</div>
        ` : slices.map((sl, idx) => {
          const pct = Math.round(safeDivide(sl.count * 100, totalDeals, 0));
          const color = PLAN_PALETTE[idx % PLAN_PALETTE.length];
          return `
            <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; font-size:12.5px;">
              <span style="min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">
                <i class="legend-dot" style="background:${color};"></i>${escapeHtml(sl.label)}
              </span>
              <strong class="mono" style="flex-shrink:0; color:var(--gold-light);">${sl.count} (${pct}%)</strong>
            </div>
          `;
        }).join('')}
      </div>
    </div>
  `;
}

/**
 * 4. Multi-Inbox Health & Safe-Cap Utilization (Horizontal Progress Bar Chart)
 */
export function renderInboxHealthChart(state) {
  const inboxes = state.inboxes || [];
  if (inboxes.length === 0) {
    return '<div class="empty-chart-note">No sending inboxes configured yet. Add your emails in Settings.</div>';
  }

  const totalSent = inboxes.reduce((s, ib) => s + safeNumber(ib.sentToday, 0, { min: 0 }), 0);
  const totalCap = inboxes.reduce((s, ib) => s + safeNumber(ib.dailyCap, 15, { min: 1 }), 0);
  const overallPct = Math.min(100, Math.round(safeDivide(totalSent * 100, totalCap, 0)));

  return `
    <div style="display:flex; flex-direction:column; gap:10px;" data-chart="inbox-health">
      <div style="display:flex; justify-content:space-between; font-size:12px; color:var(--text-secondary);">
        <span>Pool Utilization (${inboxes.length} IDs)</span>
        <strong class="mono" style="color:var(--gold-light);">${totalSent} / ${totalCap} (${overallPct}%)</strong>
      </div>
      ${inboxes.slice(0, 8).map((ib) => {
        const cap = Math.max(1, safeNumber(ib.dailyCap, 15));
        const sent = safeNumber(ib.sentToday, 0, { min: 0 });
        const pct = Math.min(100, Math.round(safeDivide(sent * 100, cap, 0)));
        const barCls = ib.status?.includes('CAP') || ib.status?.includes('CIRCUIT')
          ? 'is-red'
          : ib.status === 'SENDING NOW'
            ? 'is-green'
            : '';
        const pillCls = ib.status === 'SENDING NOW'
          ? 'badge-green'
          : ib.status?.includes('CAP') || ib.status?.includes('CIRCUIT')
            ? 'badge-red'
            : 'badge-amber';
        return `
          <div style="display:flex; flex-direction:column; gap:4px;">
            <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; font-size:12px;">
              <span class="mono" style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap; min-width:0;">${escapeHtml(ib.label)} · ${escapeHtml(ib.email)}</span>
              <span style="display:inline-flex; align-items:center; gap:6px; flex-shrink:0;">
                <span class="badge ${pillCls}" style="font-size:10px; padding:2px 7px;">${escapeHtml(ib.status || 'STANDBY')}</span>
                <strong class="mono">${sent}/${cap}</strong>
              </span>
            </div>
            <div class="progress-track">
              <div class="progress-fill ${barCls}" style="width:${pct}%;"></div>
            </div>
          </div>
        `;
      }).join('')}
      ${inboxes.length > 8 ? `<div class="muted">+ ${inboxes.length - 8} more inbox(es) in API Auto tab</div>` : ''}
    </div>
  `;
}

/**
 * 5. Weekly 10-Client Sprint & 20/Day Scale Velocity Gauge (Dual Animated Radial Rings)
 */
export function renderVelocityGaugeWidget(state) {
  const kpis = computeCrmKpis(state);
  const sprintGoal = safeNumber(state.settings?.weeklySprintGoal, 10, { min: 1 });
  const realDeals = safeNumber(kpis.realClosedCount, 0, { min: 0 });
  const sprintPct = Math.min(100, Math.round(safeDivide(realDeals * 100, sprintGoal, 0)));

  const inFocus = findPlanOrFocus(state.plans, null, 'INR');
  const glFocus = findPlanOrFocus(state.plans, null, 'USD');
  const totalInboxCap = (state.inboxes || []).reduce((s, ib) => s + safeNumber(ib.dailyCap, 15, { min: 1 }), 0);
  const calc = calculateScaleMetrics({
    targetClientsPerDay: safeNumber(state.settings?.dailyClientGoal, 20, { min: 1 }),
    conversionRatePct: safeNumber(state.settings?.conversionRatePct, 2.5, { min: 0.1 }),
    dailyCapPerInbox: safeNumber(state.settings?.defaultEmailCap, 35, { min: 1 }),
    manualDmTouchesPerDay: 60,
    focusPlanInrPrice: inFocus?.price || 999,
    focusPlanUsdPrice: glFocus?.price || 99
  });
  const capacityPct = Math.min(100, Math.round(safeDivide((totalInboxCap + 60) * 100, Math.max(1, calc.requiredDailyTouches), 0)));

  const renderRing = (pct, strokeColor, bigText, smallText, title, footer) => {
    const r = 42;
    const c = 2 * Math.PI * r;
    const dashOffset = Number((c - (pct / 100) * c).toFixed(2));
    return `
      <div class="gauge-card">
        <svg width="110" height="110" viewBox="0 0 110 110" role="img" aria-label="${escapeHtml(title)} ${pct}%">
          <circle cx="55" cy="55" r="${r}" fill="none" stroke="rgba(255,255,255,0.08)" stroke-width="10"/>
          <circle
            cx="55"
            cy="55"
            r="${r}"
            fill="none"
            stroke="${strokeColor}"
            stroke-width="10"
            stroke-linecap="round"
            stroke-dasharray="${c.toFixed(2)}"
            stroke-dashoffset="${dashOffset}"
            transform="rotate(-90 55 55)"
            style="transition: stroke-dashoffset 0.8s cubic-bezier(0.22,1,0.36,1);"
          />
          <text x="55" y="53" text-anchor="middle" fill="#f3f5f8" font-size="18" font-weight="800" font-family="monospace">${escapeHtml(bigText)}</text>
          <text x="55" y="69" text-anchor="middle" fill="#a8b3c4" font-size="10">${escapeHtml(smallText)}</text>
        </svg>
        <strong style="font-size:13px; margin-top:4px; color:var(--gold-light);">${escapeHtml(title)}</strong>
        <span class="muted">${escapeHtml(footer)}</span>
      </div>
    `;
  };

  return `
    <div class="gauge-grid" data-chart="velocity-gauge">
      ${renderRing(
        sprintPct,
        '#F5D061',
        `${realDeals}/${sprintGoal}`,
        `${sprintPct}% Sprint`,
        'Weekly Sprint Goal',
        realDeals === 0 ? 'Add genuine closed deals' : `${Math.max(0, sprintGoal - realDeals)} more to hit target`
      )}
      ${renderRing(
        capacityPct,
        '#34D399',
        `${capacityPct}%`,
        `${calc.targetClientsPerDay}/day Goal`,
        '20/Day Scale Velocity',
        `${totalInboxCap + 60} / ${calc.requiredDailyTouches} daily touches`
      )}
    </div>
  `;
}
