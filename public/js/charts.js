/* ============================================================================
   Content Studio — Hybrid OS | Frosted-Glass V2 Interactive SVG Charts
   - Smooth cubic-bezier spline area chart with glass hover tooltip triggers
   - Channel & Plan Split horizontal color-coded progress bars
   - Multi-Color Rounded-Top Stacked Bar Chart (Revenue & Usage tab)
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

const PLAN_PALETTE = ['#60A5FA', '#ECD06F', '#34D399', '#A78BFA', '#FB923C', '#2DD4BF', '#E5E7EB'];
const CHANNEL_STACK_COLORS = {
  email: '#60A5FA',
  instagram: '#A78BFA',
  whatsapp: '#34D399',
  direct: '#ECD06F'
};

function buildSmoothSplinePath(coords) {
  if (!Array.isArray(coords) || coords.length === 0) return '';
  if (coords.length === 1) return `M${coords[0][0]},${coords[0][1]}`;
  let d = `M${coords[0][0]},${coords[0][1]}`;
  for (let i = 0; i < coords.length - 1; i += 1) {
    const p0 = coords[Math.max(0, i - 1)];
    const p1 = coords[i];
    const p2 = coords[i + 1];
    const p3 = coords[Math.min(coords.length - 1, i + 2)];
    const cp1x = Number((p1[0] + (p2[0] - p0[0]) / 6).toFixed(1));
    const cp1y = Number((p1[1] + (p2[1] - p0[1]) / 6).toFixed(1));
    const cp2x = Number((p2[0] - (p3[0] - p1[0]) / 6).toFixed(1));
    const cp2y = Number((p2[1] - (p3[1] - p1[1]) / 6).toFixed(1));
    d += ` C${cp1x},${cp1y} ${cp2x},${cp2y} ${p2[0]},${p2[1]}`;
  }
  return d;
}

/**
 * Bundled crisp inline editorial vector art for standalone/fallback hero rendering.
 */
export function renderEditorialHeroSvg() {
  return `
    <svg class="studio-hero-art" viewBox="0 0 260 170" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <defs>
        <linearGradient id="heroGoldLine" x1="0" y1="0" x2="260" y2="170" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.85"/>
          <stop offset="55%" stop-color="#ECD06F" stop-opacity="0.72"/>
          <stop offset="100%" stop-color="#FFFFFF" stop-opacity="0.18"/>
        </linearGradient>
      </defs>
      <circle cx="192" cy="80" r="56" stroke="url(#heroGoldLine)" stroke-width="1" stroke-dasharray="3 5"/>
      <circle cx="192" cy="80" r="34" stroke="rgba(255,255,255,0.22)" stroke-width="1"/>
      <path d="M18 148 L244 22" stroke="url(#heroGoldLine)" stroke-width="1.4" stroke-linecap="round"/>
      <rect x="44" y="34" width="64" height="2" fill="rgba(255,255,255,0.45)"/>
      <rect x="44" y="44" width="44" height="2" fill="#ECD06F" fill-opacity="0.6"/>
      <circle cx="192" cy="80" r="3.5" fill="#ECD06F"/>
    </svg>
  `;
}

/**
 * 1. Daily Revenue & Outreach Smooth Spline Area Chart (Overview Row 2 Left)
 * Strictly separates INR and USD. Renders clean 0 baseline when empty.
 */
export function renderRevenueTrendChart(state, currency = 'INR', rangeDays = 14) {
  const cur = currency === 'USD' ? 'USD' : 'INR';
  const rawSeries = Array.isArray(state.analyticsSeries) ? state.analyticsSeries : [];
  const kpis = computeCrmKpis(state);
  const targetLen = rangeDays === 7 ? 7 : rangeDays === 30 ? 14 : 10;

  let points = [];
  if (rawSeries.length > 0) {
    const sliced = rawSeries.slice(-targetLen);
    points = sliced.map((pt, idx) => ({
      label: String(pt.label || `D${idx + 1}`).slice(0, 6),
      booked: safeNumber(cur === 'USD' ? pt.usdBooked : pt.inrBooked, 0, { min: 0 }),
      collected: safeNumber(cur === 'USD' ? pt.usdCollected : pt.inrCollected, 0, { min: 0 }),
      touches: safeNumber(pt.touches, 0, { min: 0 })
    }));
  } else {
    const matchingClients = (state.crmClients || []).filter((c) => (c.currency || 'INR') === cur);
    const bookedNow = cur === 'USD' ? kpis.usd.booked : kpis.inr.booked;
    const collectedNow = cur === 'USD' ? kpis.usd.collected : kpis.inr.collected;
    const touchesNow = (state.inboxes || []).reduce((s, ib) => s + safeNumber(ib.sentToday, 0, { min: 0 }), 0);
    const labels = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Today'];
    points = labels.map((label, idx) => ({
      label,
      booked: idx === labels.length - 1 && matchingClients.length > 0 ? bookedNow : 0,
      collected: idx === labels.length - 1 && matchingClients.length > 0 ? collectedNow : 0,
      touches: idx === labels.length - 1 ? touchesNow : 0
    }));
  }

  const maxVal = Math.max(
    1,
    ...points.map((p) => Math.max(p.booked, p.collected))
  );
  const allZero = points.every((p) => p.booked === 0 && p.collected === 0);

  const W = 580;
  const H = 215;
  const padL = 52;
  const padR = 18;
  const padT = 20;
  const padB = 32;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const stepX = points.length > 1 ? plotW / (points.length - 1) : plotW;

  const toX = (i) => Number((padL + i * stepX).toFixed(1));
  const toY = (v) => Number((padT + plotH - (allZero ? 0 : safeDivide(v, maxVal, 0) * plotH)).toFixed(1));

  const bookedCoords = points.map((p, i) => [toX(i), toY(p.booked)]);
  const collectedCoords = points.map((p, i) => [toX(i), toY(p.collected)]);

  const bookedSpline = buildSmoothSplinePath(bookedCoords);
  const collectedSpline = buildSmoothSplinePath(collectedCoords);
  const baseY = padT + plotH;
  const bookedArea = `${bookedSpline} L${toX(points.length - 1)},${baseY} L${toX(0)},${baseY} Z`;
  const collectedArea = `${collectedSpline} L${toX(points.length - 1)},${baseY} L${toX(0)},${baseY} Z`;

  const gridLines = [0, 0.33, 0.66, 1].map((ratio) => {
    const y = Number((padT + plotH - ratio * plotH).toFixed(1));
    const val = allZero ? 0 : Math.round(maxVal * ratio);
    return `
      <line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" stroke="rgba(255,255,255,0.08)" stroke-dasharray="2 4"/>
      <text x="${padL - 8}" y="${y + 4}" text-anchor="end" fill="#8b94a6" font-size="10" font-family="JetBrains Mono, monospace">${escapeHtml(val === 0 ? '0' : cur === 'USD' ? `$${val}` : `₹${val}`)}</text>
    `;
  }).join('');

  const totalBooked = points.reduce((s, p) => s + p.booked, 0);
  const totalCollected = points.reduce((s, p) => s + p.collected, 0);

  return `
    <div class="chart-wrap" data-chart="revenue-trend">
      <svg class="chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Daily Revenue and Outreach Trend (${cur})">
        <defs>
          <linearGradient id="revAreaGold" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="var(--glass-accent, #ECD06F)" stop-opacity="0.34"/>
            <stop offset="100%" stop-color="var(--glass-accent, #ECD06F)" stop-opacity="0.00"/>
          </linearGradient>
          <linearGradient id="revAreaEmerald" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#34D399" stop-opacity="0.22"/>
            <stop offset="100%" stop-color="#34D399" stop-opacity="0.00"/>
          </linearGradient>
        </defs>
        ${gridLines}
        <path d="${bookedArea}" fill="url(#revAreaGold)"/>
        <path d="${collectedArea}" fill="url(#revAreaEmerald)"/>
        <path d="${bookedSpline}" fill="none" stroke="var(--glass-accent, #ECD06F)" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" class="chart-line-anim"/>
        <path d="${collectedSpline}" fill="none" stroke="#34D399" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="chart-line-anim"/>
        ${points.map((p, i) => {
          const tipVal = `Booked ${formatMoney(p.booked, cur)} · Collected ${formatMoney(p.collected, cur)} · ${p.touches} touches`;
          return `
            <g class="chart-hover-node" data-tip-title="${escapeHtml(p.label)} (${cur})" data-tip-val="${escapeHtml(tipVal)}">
              <circle cx="${bookedCoords[i][0]}" cy="${bookedCoords[i][1]}" r="12" fill="transparent" style="cursor:pointer;"/>
              <circle cx="${bookedCoords[i][0]}" cy="${bookedCoords[i][1]}" r="4" fill="#0E131B" stroke="var(--glass-accent, #ECD06F)" stroke-width="2.2">
                <title>${escapeHtml(p.label)}: ${escapeHtml(tipVal)}</title>
              </circle>
              <circle cx="${collectedCoords[i][0]}" cy="${collectedCoords[i][1]}" r="3" fill="#34D399"/>
              <text x="${bookedCoords[i][0]}" y="${H - 8}" text-anchor="middle" fill="#8b94a6" font-size="10" font-family="JetBrains Mono, monospace">${escapeHtml(p.label)}</text>
            </g>
          `;
        }).join('')}
      </svg>
    </div>
    <div class="chart-legend mt-sm">
      <span><i class="legend-dot" style="background:var(--glass-accent, #ECD06F);"></i>Booked (${cur}): <strong class="mono">${escapeHtml(formatMoney(totalBooked, cur))}</strong></span>
      <span><i class="legend-dot" style="background:#34D399;"></i>Collected (${cur}): <strong class="mono">${escapeHtml(formatMoney(totalCollected, cur))}</strong></span>
    </div>
    ${allZero ? '<div class="empty-chart-note mt-sm">Workspace baseline is <strong>0</strong> — close your first live deal or run a Live Hunt to animate this spline.</div>' : ''}
  `;
}

/**
 * 1B. Channel & Plan Split (Overview Row 2 Right — Thin Color-Coded Progress Bars & Exact %)
 */
export function renderChannelAndPlanSplitWidget(state) {
  const leads = state.leads || [];
  const crm = state.crmClients || [];
  const outbox = state.emailOutboxQueue || [];

  const buckets = [
    {
      label: 'Cold Email Auto-Pilot',
      count: outbox.length + leads.filter((l) => l.email && l.email.includes('@')).length,
      color: '#60A5FA'
    },
    {
      label: 'Instagram Cold DM',
      count: leads.filter((l) => /instagram/i.test(String(l.channel || ''))).length,
      color: '#A78BFA'
    },
    {
      label: 'WhatsApp Direct',
      count: leads.filter((l) => /whatsapp/i.test(String(l.channel || ''))).length,
      color: '#34D399'
    },
    {
      label: 'LinkedIn / Facebook',
      count: leads.filter((l) => /linkedin|facebook/i.test(String(l.channel || ''))).length,
      color: '#FB923C'
    },
    {
      label: 'Closed CRM Packs',
      count: crm.length,
      color: '#ECD06F'
    }
  ];

  const total = buckets.reduce((sum, b) => sum + b.count, 0);

  return `
    <div class="split-list" data-chart="channel-plan-split">
      ${buckets.map((b) => {
        const pct = total > 0 ? Math.round(safeDivide(b.count * 100, total, 0)) : 0;
        return `
          <div class="split-bar-row" data-tip-title="${escapeHtml(b.label)}" data-tip-val="${b.count} active record(s) · ${pct}% of total mix">
            <div class="split-bar-head">
              <span class="split-bar-name">
                <i class="legend-dot" style="background:${b.color}; margin:0;"></i>
                ${escapeHtml(b.label)}
              </span>
              <span class="split-pct">${b.count} · ${pct}%</span>
            </div>
            <div class="split-track">
              <div class="split-fill" style="width:${pct}%; background:${b.color};"></div>
            </div>
          </div>
        `;
      }).join('')}
      ${total === 0 ? '<div class="empty-chart-note">No active channel touches yet — launch a Live Hunt or queue prospects to inspect channel mix.</div>' : ''}
    </div>
  `;
}

/**
 * 1C. Full-Width Multi-Color Rounded-Top Stacked Bar Chart (Revenue & Usage Tab)
 */
export function renderStackedChannelUsageChart(state, rangeDays = 14) {
  const rawSeries = Array.isArray(state.analyticsSeries) ? state.analyticsSeries : [];
  const inboxes = state.inboxes || [];
  const leads = state.leads || [];
  const crm = state.crmClients || [];
  const days = rangeDays === 7 ? 7 : rangeDays === 30 ? 14 : 10;

  let bars = [];
  if (rawSeries.length > 0) {
    bars = rawSeries.slice(-days).map((pt, idx) => {
      const touches = safeNumber(pt.touches, 0, { min: 0 });
      const replies = safeNumber(pt.replies, 0, { min: 0 });
      const closed = safeNumber(pt.closedDeals, 0, { min: 0 });
      const email = Math.round(touches * 0.55);
      const instagram = Math.max(0, touches - email);
      const whatsapp = replies;
      const direct = closed * 3;
      return {
        label: String(pt.label || `D${idx + 1}`).slice(0, 6),
        email,
        instagram,
        whatsapp,
        direct,
        total: email + instagram + whatsapp + direct
      };
    });
  } else {
    const emailToday = inboxes.reduce((s, ib) => s + safeNumber(ib.sentToday, 0, { min: 0 }), 0);
    const igToday = leads.filter((l) => /instagram/i.test(String(l.channel || ''))).length;
    const waToday = leads.filter((l) => /whatsapp/i.test(String(l.channel || ''))).length;
    const dealsToday = crm.length;
    const labels = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Today'];
    bars = labels.map((label, idx) => {
      const isLast = idx === labels.length - 1;
      const email = isLast ? emailToday : 0;
      const instagram = isLast ? igToday : 0;
      const whatsapp = isLast ? waToday : 0;
      const direct = isLast ? dealsToday : 0;
      return { label, email, instagram, whatsapp, direct, total: email + instagram + whatsapp + direct };
    });
  }

  const maxTotal = Math.max(1, ...bars.map((b) => b.total));
  const allZero = bars.every((b) => b.total === 0);

  const W = 760;
  const H = 230;
  const padL = 42;
  const padR = 16;
  const padT = 20;
  const padB = 34;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const slotW = plotW / Math.max(1, bars.length);
  const barW = Math.min(36, Math.max(14, slotW * 0.54));

  const gridLines = [0, 0.5, 1].map((ratio) => {
    const y = Number((padT + plotH - ratio * plotH).toFixed(1));
    const val = allZero ? 0 : Math.round(maxTotal * ratio);
    return `
      <line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" stroke="rgba(255,255,255,0.08)" stroke-dasharray="2 4"/>
      <text x="${padL - 8}" y="${y + 4}" text-anchor="end" fill="#8b94a6" font-size="10" font-family="JetBrains Mono, monospace">${val}</text>
    `;
  }).join('');

  return `
    <div class="chart-wrap stacked-bar-chart" data-chart="stacked-channel-usage">
      <svg class="chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Daily Multi-Channel Outreach and Conversions Stacked Bar Chart">
        ${gridLines}
        ${bars.map((b, idx) => {
          const cx = padL + idx * slotW + slotW / 2;
          const x = Number((cx - barW / 2).toFixed(1));
          let curBottom = padT + plotH;
          const segs = [
            { key: 'email', val: b.email, color: CHANNEL_STACK_COLORS.email },
            { key: 'instagram', val: b.instagram, color: CHANNEL_STACK_COLORS.instagram },
            { key: 'whatsapp', val: b.whatsapp, color: CHANNEL_STACK_COLORS.whatsapp },
            { key: 'direct', val: b.direct, color: CHANNEL_STACK_COLORS.direct }
          ].filter((s) => s.val > 0);

          const tipText = `Email ${b.email} · IG ${b.instagram} · WA ${b.whatsapp} · Deals ${b.direct}`;
          const rects = segs.length === 0
            ? `<rect x="${x}" y="${padT + plotH - 4}" width="${barW}" height="4" rx="2" fill="rgba(148,163,184,0.22)"/>`
            : segs.map((seg, sIdx) => {
                const h = Math.max(4, Math.round(safeDivide(seg.val, maxTotal, 0) * plotH));
                const y = Number((curBottom - h).toFixed(1));
                curBottom = y;
                const isTop = sIdx === segs.length - 1;
                return `<rect x="${x}" y="${y}" width="${barW}" height="${h}" rx="${isTop ? 5 : 1}" fill="${seg.color}" fill-opacity="0.92"/>`;
              }).join('');

          return `
            <g class="chart-hover-node" data-tip-title="${escapeHtml(b.label)} Activity" data-tip-val="${escapeHtml(tipText)}">
              <rect x="${Number((x - 4).toFixed(1))}" y="${padT}" width="${Number((barW + 8).toFixed(1))}" height="${plotH}" fill="transparent" style="cursor:pointer;"/>
              ${rects}
              <text x="${cx}" y="${H - 10}" text-anchor="middle" fill="#8b94a6" font-size="10" font-family="JetBrains Mono, monospace">${escapeHtml(b.label)}</text>
            </g>
          `;
        }).join('')}
      </svg>
    </div>
    <div class="chart-legend mt-sm">
      <span><i class="legend-dot" style="background:${CHANNEL_STACK_COLORS.email};"></i>Email Auto-Pilot</span>
      <span><i class="legend-dot" style="background:${CHANNEL_STACK_COLORS.instagram};"></i>Instagram Cold DM</span>
      <span><i class="legend-dot" style="background:${CHANNEL_STACK_COLORS.whatsapp};"></i>WhatsApp Replies</span>
      <span><i class="legend-dot" style="background:${CHANNEL_STACK_COLORS.direct};"></i>Paid Conversions</span>
    </div>
    ${allZero ? '<div class="empty-chart-note mt-sm">Zero usage recorded yet — send a batch or load demo data to view stacked channel bars.</div>' : ''}
  `;
}

/**
 * 2. Outreach-to-Close Funnel (Minimal Swiss Bar Chart)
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
    { label: 'Touches', count: Math.max(leadsTouched + inboxSent, seriesTouches), color: '#60A5FA' },
    { label: 'Replies', count: Math.max(leadsReplied, seriesReplies), color: '#A78BFA' },
    { label: 'Samples', count: Math.max(samplesSent, Math.min(leadsReplied, samplesSent)), color: '#94A3B8' },
    { label: 'Talking', count: negotiating, color: '#ECD06F' },
    { label: 'Paid', count: paidClients, color: '#34D399' }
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
  const barW = Math.min(44, slotW * 0.48);

  return `
    <div class="chart-wrap" data-chart="outreach-funnel">
      <svg class="chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Outreach to Close Funnel">
        <line x1="${padL}" y1="${padT + plotH}" x2="${W - padR}" y2="${padT + plotH}" stroke="rgba(255,255,255,0.12)"/>
        ${stages.map((st, idx) => {
          const cx = padL + idx * slotW + slotW / 2;
          const x = Number((cx - barW / 2).toFixed(1));
          const ratio = allZero ? 0 : safeDivide(Math.sqrt(Math.max(0, st.count)), Math.sqrt(maxCount), 0);
          const h = allZero ? 3 : (st.count === 0 ? 3 : Math.max(12, Math.round(ratio * plotH)));
          const y = padT + plotH - h;
          const pctOfTop = stages[0].count > 0 ? Math.round(safeDivide(st.count * 100, stages[0].count, 0)) : 0;
          return `
            <g class="chart-hover-node" data-tip-title="${escapeHtml(st.label)}" data-tip-val="${st.count} (${pctOfTop}% of top)">
              <rect x="${x}" y="${y}" width="${barW}" height="${h}" rx="5" fill="${st.color}" fill-opacity="${allZero ? '0.22' : '0.9'}" class="chart-bar-anim" style="animation-delay:${idx * 0.06}s;">
                <title>${escapeHtml(st.label)}: ${st.count} (${pctOfTop}%)</title>
              </rect>
              <text x="${cx}" y="${y - 8}" text-anchor="middle" fill="#FFFFFF" font-size="11.5" font-weight="600" font-family="JetBrains Mono, monospace">${st.count}</text>
              <text x="${cx}" y="${H - 12}" text-anchor="middle" fill="#8b94a6" font-size="10.5">${escapeHtml(st.label)}</text>
            </g>
          `;
        }).join('')}
      </svg>
    </div>
    ${allZero ? '<div class="empty-chart-note mt-sm">Funnel is clean at <strong>0</strong> — add a genuine lead or launch a Live Hunt to track live conversion stages.</div>' : `
      <div class="chart-legend mt-sm">
        <span>Close Rate: <strong class="mono">${stages[0].count > 0 ? safeDivide(paidClients * 100, stages[0].count, 0).toFixed(1) : '0.0'}%</strong></span>
        <span>Manual Queue: <strong class="mono">${leads.length}</strong></span>
      </div>
    `}
  `;
}

/**
 * 3. Plan Sales Mix (Architectural SVG Donut Ring)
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

  const size = 160;
  const cx = size / 2;
  const cy = size / 2;
  const r = 56;
  const circumference = 2 * Math.PI * r;

  let offset = 0;
  const segmentsSvg = totalDeals === 0
    ? `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="rgba(255,255,255,0.16)" stroke-width="14" stroke-dasharray="4 5"/>`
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
            stroke-width="14"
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
    <div style="display:flex; flex-wrap:wrap; align-items:center; justify-content:center; gap:20px;" data-chart="plan-mix">
      <svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" role="img" aria-label="Plan Sales Mix Donut Chart" style="flex-shrink:0;">
        <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="rgba(255,255,255,0.06)" stroke-width="14"/>
        ${segmentsSvg}
        <text x="${cx}" y="${cy - 3}" text-anchor="middle" fill="#FFFFFF" font-size="22" font-weight="600" font-family="JetBrains Mono, monospace">${totalDeals}</text>
        <text x="${cx}" y="${cy + 14}" text-anchor="middle" fill="#8b94a6" font-size="10.5">${totalDeals === 1 ? 'Closed Deal' : 'Closed Deals'}</text>
      </svg>

      <div style="flex:1 1 180px; min-width:0; display:flex; flex-direction:column; gap:10px;">
        ${totalDeals === 0 ? `
          <div class="empty-chart-note">0 closed deals right now. Mark a lead <strong>Deal Won</strong> to populate your live plan mix.</div>
        ` : slices.map((sl, idx) => {
          const pct = Math.round(safeDivide(sl.count * 100, totalDeals, 0));
          const color = PLAN_PALETTE[idx % PLAN_PALETTE.length];
          return `
            <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; font-size:12.5px;">
              <span style="min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--text-secondary);">
                <i class="legend-dot" style="background:${color};"></i>${escapeHtml(sl.label)}
              </span>
              <strong class="mono" style="flex-shrink:0;">${sl.count} (${pct}%)</strong>
            </div>
          `;
        }).join('')}
      </div>
    </div>
  `;
}

/**
 * 4. Multi-Inbox Health & Safe-Cap Utilization (Minimal Architectural Bars)
 */
export function renderInboxHealthChart(state) {
  const inboxes = state.inboxes || [];
  if (inboxes.length === 0) {
    return '<div class="empty-chart-note">No sending inboxes configured yet. Add your sender emails inside API &amp; Cashfree.</div>';
  }

  const totalSent = inboxes.reduce((s, ib) => s + safeNumber(ib.sentToday, 0, { min: 0 }), 0);
  const totalCap = inboxes.reduce((s, ib) => s + safeNumber(ib.dailyCap, 15, { min: 1 }), 0);
  const overallPct = Math.min(100, Math.round(safeDivide(totalSent * 100, totalCap, 0)));

  return `
    <div style="display:flex; flex-direction:column; gap:12px;" data-chart="inbox-health">
      <div style="display:flex; justify-content:space-between; font-size:12px; color:var(--text-secondary);">
        <span>Active Pool (${inboxes.length} IDs)</span>
        <strong class="mono">${totalSent} / ${totalCap} (${overallPct}%)</strong>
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
          <div style="display:flex; flex-direction:column; gap:5px;" data-tip-title="${escapeHtml(ib.label)} · ${escapeHtml(ib.status || 'STANDBY')}" data-tip-val="${escapeHtml(ib.email)} · ${sent}/${cap} sent (${pct}%) · Health ${safeNumber(ib.health, 98)}%">
            <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; font-size:12px;">
              <span class="mono" style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap; min-width:0; color:var(--text-primary);">${escapeHtml(ib.label)} · ${escapeHtml(ib.email)}</span>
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
      ${inboxes.length > 8 ? `<div class="muted">+ ${inboxes.length - 8} more inbox(es) in API &amp; Cashfree</div>` : ''}
    </div>
  `;
}

/**
 * 5. Weekly Sprint & 20/Day Scale Velocity Gauge (Minimalist Architectural Rings)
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
        <svg width="108" height="108" viewBox="0 0 110 110" role="img" aria-label="${escapeHtml(title)} ${pct}%">
          <circle cx="55" cy="55" r="${r}" fill="none" stroke="rgba(255,255,255,0.08)" stroke-width="6"/>
          <circle
            cx="55"
            cy="55"
            r="${r}"
            fill="none"
            stroke="${strokeColor}"
            stroke-width="6"
            stroke-linecap="round"
            stroke-dasharray="${c.toFixed(2)}"
            stroke-dashoffset="${dashOffset}"
            transform="rotate(-90 55 55)"
            style="transition: stroke-dashoffset 0.7s cubic-bezier(0.16,1,0.3,1);"
          />
          <text x="55" y="53" text-anchor="middle" fill="#FFFFFF" font-size="17" font-weight="600" font-family="JetBrains Mono, monospace">${escapeHtml(bigText)}</text>
          <text x="55" y="69" text-anchor="middle" fill="#8b94a6" font-size="9.5">${escapeHtml(smallText)}</text>
        </svg>
        <strong style="font-size:13px; margin-top:6px; font-weight:600;">${escapeHtml(title)}</strong>
        <span class="muted">${escapeHtml(footer)}</span>
      </div>
    `;
  };

  return `
    <div class="gauge-grid" data-chart="velocity-gauge">
      ${renderRing(
        sprintPct,
        'var(--glass-accent, #ECD06F)',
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
