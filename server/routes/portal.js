import path from 'node:path';
import express from 'express';
import { escapeHtml, safeNumber } from '../lib/security.js';
import { parseBriefRequest } from '../lib/multipartUpload.js';
import { findPlanOrFocus, formatMoney } from '../services/aiCoach.js';
import {
  buildUpiDeepLink,
  createCashfreePaymentLink,
  sanitizeCheckoutPaymentUrl
} from '../services/cashfreeService.js';
import { calculateClientFinancials } from '../services/crmService.js';
import { ensureClientPortalFields } from '../services/dealPipeline.js';
import {
  buildTwoPagePreviewPack,
  formatDeliveryPackAsMarkdown,
  runServiceFulfillmentAgent
} from '../services/fulfillmentAgent.js';
import {
  generateLuxuryVectorPdfBuffer,
  renderLuxuryCopyViewHtml
} from '../services/pdfGenerator.js';

const UPLOADS_ROOT = path.resolve(process.cwd(), 'data', 'uploads');

function findClientByToken(state, token) {
  const clean = String(token || '').trim();
  if (!clean || clean.length < 8) return null;
  return (state.crmClients || []).find((c) => c.portalToken === clean) || null;
}

/**
 * Strict 4-Stage Portal Lifecycle Resolver:
 *   1. AWAITING_ADVANCE            (!advancePaid)
 *   2. ADVANCE_PAID_AWAITING_BRIEF (advancePaid && !briefSubmitted && !deliveryPackage)
 *   3. DEMO_PREVIEW_READY          (advancePaid && (briefSubmitted || deliveryPackage) && !finalPaid)
 *   4. FINAL_PAID_UNLOCKED         (finalPaid)
 */
export function resolvePortalStage(client = {}) {
  if (client.finalPaid) return 'FINAL_PAID_UNLOCKED';
  if (!client.advancePaid) return 'AWAITING_ADVANCE';
  if (!client.briefSubmitted && !client.deliveryPackage) return 'ADVANCE_PAID_AWAITING_BRIEF';
  return 'DEMO_PREVIEW_READY';
}

/**
 * Strict 30% Visible / ~70% Locked-Folder Slicer.
 * Example: 10 items -> 3 visible, 7 strictly excluded from HTML DOM!
 */
export function sliceDemoItems(arr = []) {
  if (!Array.isArray(arr) || arr.length === 0) return { visible: [], lockedCount: 0 };
  const visibleCount = Math.min(arr.length, Math.max(1, Math.round(arr.length * 0.30)));
  return {
    visible: arr.slice(0, visibleCount),
    lockedCount: Math.max(0, arr.length - visibleCount)
  };
}

function normalizeFolderItemText(item) {
  if (typeof item === 'string') return item.trim();
  if (!item || typeof item !== 'object') return '';
  const parts = [];
  if (item.id && (item.title || item.angle || item.objective || item.funnelStage)) {
    parts.push(`${item.id} — ${item.title || item.angle || item.objective || item.funnelStage}`);
  } else if (item.title || item.angle || item.objective) {
    parts.push(item.title || item.angle || item.objective);
  }
  if (item.hook0to3s || item.hook) parts.push(`Hook: ${item.hook0to3s || item.hook}`);
  if (item.visualCue) parts.push(`Visual: ${item.visualCue}`);
  if (item.spokenScriptAndOverlay || item.script) parts.push(item.spokenScriptAndOverlay || item.script);
  if (Array.isArray(item.slides) && item.slides.length) parts.push(item.slides.join('\n'));
  if (item.headline) parts.push(`Headline: ${item.headline}`);
  if (item.primaryText) parts.push(item.primaryText);
  if (item.customerSays) parts.push(`Customer Says: ${item.customerSays}`);
  if (item.exactReply || item.reply) parts.push(`Exact Reply: ${item.exactReply || item.reply}`);
  if (item.followUpNudge) parts.push(`Follow-Up: ${item.followUpNudge}`);
  if (item.copy || item.text || item.body) parts.push(item.copy || item.text || item.body);
  if (item.cta) parts.push(`CTA: ${item.cta}`);
  return parts.filter(Boolean).join('\n').trim();
}

function buildPortalFolders(pkg = null) {
  if (!pkg || typeof pkg !== 'object') return [];
  const d = pkg.deliverables || {};
  const v = pkg.v22 || {};
  const folders = [];

  const pushFolder = (title, rawArr, isHashtags = false) => {
    if (!Array.isArray(rawArr) || rawArr.length === 0) return;
    const cleaned = rawArr.map(normalizeFolderItemText).filter(Boolean);
    if (cleaned.length > 0) folders.push({ title, items: cleaned, isHashtags });
  };

  pushFolder('1. Product Descriptions (CRO)', d.descriptions || v.croCopy?.productDescriptions || []);
  pushFolder('2. Viral Captions & 3-Second Hooks', d.captionsAndHooks || v.captions || []);
  if (Array.isArray(v.reelsScripts) && v.reelsScripts.length > 0) {
    pushFolder('3. Viral Reels / Shorts Scripts', v.reelsScripts);
  }
  if (Array.isArray(v.carousels) && v.carousels.length > 0) {
    pushFolder('4. Multi-Slide Carousel Decks', v.carousels);
  }
  if (Array.isArray(v.paidAds) && v.paidAds.length > 0) {
    pushFolder('5. Direct-Response Paid Ads (PAS / AIDA)', v.paidAds);
  }
  pushFolder('6. WhatsApp / DM Sales-Closing Scripts', d.salesScripts || v.dmPlaybook || []);
  if (Array.isArray(v.flashSaleAndFlows?.flashSaleDays) && v.flashSaleAndFlows.flashSaleDays.length > 0) {
    pushFolder('7. 7-Day Flash Sale Campaign Kit', v.flashSaleAndFlows.flashSaleDays);
  }
  pushFolder('8. FREE Bonus: Niche Hashtag Bank', d.hashtags || [], true);
  pushFolder('9. FREE Bonus: High-Convert CTA Sheet', d.ctaSheet || []);

  return folders;
}

function renderProgressBar(stage) {
  const stepOrder = {
    AWAITING_ADVANCE: 1,
    ADVANCE_PAID_AWAITING_BRIEF: 2,
    DEMO_PREVIEW_READY: 3,
    FINAL_PAID_UNLOCKED: 4
  };
  const current = stepOrder[stage] || 1;
  const steps = [
    { num: 1, label: 'Pay 50% Advance' },
    { num: 2, label: 'Submit Brief & Files' },
    { num: 3, label: 'Review Demo (30% Preview)' },
    { num: 4, label: 'Pay Final 50% & Download All' }
  ];
  return `
    <nav class="stepper" aria-label="Order Progress">
      ${steps.map((s) => {
        const cls = stage === 'FINAL_PAID_UNLOCKED' || s.num < current
          ? 'is-done'
          : (s.num === current ? 'is-active' : 'is-locked');
        const marker = stage === 'FINAL_PAID_UNLOCKED' || s.num < current ? '✓' : String(s.num);
        return `
          <div class="step ${cls}">
            <span class="step-dot">${marker}</span>
            <span class="step-text">${escapeHtml(s.label)}</span>
          </div>
        `;
      }).join('')}
    </nav>
  `;
}

function renderPortalHtml({ client, state, env = {}, message = '', error = '', showUpiFallback = false }) {
  ensureClientPortalFields(client);
  const agency = state.settings?.agencyName || 'Content Studio';
  const fin = calculateClientFinancials(client);
  const pkg = client.deliveryPackage || null;
  const stage = resolvePortalStage(client);
  const isUnlocked = stage === 'FINAL_PAID_UNLOCKED';
  const isDemoReady = stage === 'DEMO_PREVIEW_READY';
  const isAwaitingBrief = stage === 'ADVANCE_PAID_AWAITING_BRIEF';
  const isAwaitingAdvance = stage === 'AWAITING_ADVANCE';

  const stageBadge = isUnlocked
    ? '<span class="badge green">✓ 100% FULL HANDOVER UNLOCKED</span>'
    : isDemoReady
      ? '<span class="badge gold">🎬 LIVE DEMO PREVIEW (30% Unlocked · Pay Final 50% to Unlock All)</span>'
      : isAwaitingBrief
        ? '<span class="badge gold">📝 50% ADVANCE PAID · SUBMIT BRIEF &amp; FILES</span>'
        : '<span class="badge amber">⏳ STAGE 1 · AWAITING 50% ADVANCE</span>';

  // Strict checkout URL guard: Cashfree ONLY — NEVER legacy gateways or merchant.cashfree.com!
  const directSavedUrl = sanitizeCheckoutPaymentUrl(
    !client.advancePaid ? client.advancePaymentUrl : client.finalPaymentUrl
  );
  const fallbackCfUrl = sanitizeCheckoutPaymentUrl(
    state.settings?.cashfreeLinkBase || env?.CASHFREE_PAYMENT_LINK_BASE || process.env.CASHFREE_PAYMENT_LINK_BASE || ''
  );
  const payAmountNumeric = !client.advancePaid ? fin.half : (fin.balanceDue || fin.half);
  const payAmountLabel = formatMoney(payAmountNumeric, client.currency);
  const upiId = String(state.settings?.upiId || env?.DEFAULT_UPI_ID || '').trim();
  const upiDeepLink = client.currency === 'INR' && upiId
    ? buildUpiDeepLink({
        upiId,
        agencyName: agency,
        amount: payAmountNumeric,
        note: `${client.planName || 'Content Studio'} ${!client.advancePaid ? '50% Advance' : 'Final 50%'}`
      })
    : '';
  const effectivePayHref = directSavedUrl || `/portal/${encodeURIComponent(client.portalToken)}/pay`;
  const openInNewTab = Boolean(directSavedUrl);
  const attachments = Array.isArray(client.attachments) ? client.attachments : [];

  const folders = (isDemoReady || isUnlocked) ? buildPortalFolders(pkg) : [];

  const renderFolder = (folder) => {
    if (isUnlocked) {
      return `
        <section class="card folder-card is-unlocked">
          <div class="row-between">
            <h3>${escapeHtml(folder.title)}</h3>
            <span class="badge green">✓ ${folder.items.length} of ${folder.items.length} Unlocked</span>
          </div>
          ${folder.isHashtags
            ? `<div class="copy-wrap"><div class="copy-box">${escapeHtml(folder.items.join(' '))}</div><button type="button" class="btn-mini" data-copy-txt="${escapeHtml(folder.items.join(' '))}">Copy Hashtags</button></div>`
            : `<div class="deliverable-stack">${folder.items.map((txt, idx) => `
                <article class="deliverable-item">
                  <div class="row-between" style="margin-bottom:6px;">
                    <span class="item-idx">#${String(idx + 1).padStart(2, '0')}</span>
                    <button type="button" class="btn-mini" data-copy-txt="${escapeHtml(txt)}">Copy</button>
                  </div>
                  <div class="deliverable-text">${escapeHtml(txt)}</div>
                </article>
              `).join('')}</div>`}
        </section>
      `;
    }

    // STAGE 3: STRICT 30% VISIBLE / 70% LOCKED FOLDER — NEVER include hidden item text in HTML DOM!
    const { visible, lockedCount } = sliceDemoItems(folder.items);
    return `
      <section class="card folder-card">
        <div class="row-between">
          <h3>${escapeHtml(folder.title)}</h3>
          <span class="badge gold">Demo: ${visible.length} of ${folder.items.length} Shown (30%)</span>
        </div>
        ${folder.isHashtags
          ? `<div class="copy-box">${escapeHtml(visible.join(' '))}</div>`
          : `<div class="deliverable-stack">${visible.map((txt, idx) => `
              <article class="deliverable-item">
                <div class="row-between" style="margin-bottom:6px;">
                  <span class="item-idx">PREVIEW #${String(idx + 1).padStart(2, '0')}</span>
                </div>
                <div class="deliverable-text">${escapeHtml(txt)}</div>
              </article>
            `).join('')}</div>`}
        ${lockedCount > 0 ? `
          <div class="locked-folder" aria-label="Locked folder">
            <div class="locked-folder-ico" aria-hidden="true">🔒</div>
            <div class="locked-folder-copy">
              <strong>Locked Folder: +${lockedCount} more ready item${lockedCount === 1 ? '' : 's'} — Pay Final 50% Balance to Unlock &amp; Download</strong>
              <span class="muted">Remaining ${lockedCount} item${lockedCount === 1 ? '' : 's'} locked until Final 50% payment (${escapeHtml(formatMoney(fin.balanceDue, client.currency))}).</span>
            </div>
            <a class="btn btn-gold btn-sm" href="${escapeHtml(effectivePayHref)}"${openInNewTab ? ' target="_blank" rel="noopener noreferrer"' : ''}>Unlock Now ↗</a>
          </div>
        ` : ''}
      </section>
    `;
  };

  const renderBriefForm = (compact = false) => `
    <form method="POST" action="/portal/${escapeHtml(client.portalToken)}/brief" enctype="multipart/form-data" class="brief-form">
      <label for="brief-text">Detailed Brand, Product &amp; Goal Description * <span class="char-counter" id="brief-char-count">${(client.clientBrief || '').length} / 25,000 characters</span></label>
      <textarea id="brief-text" name="clientBrief" maxlength="25000" rows="${compact ? 5 : 9}" required placeholder="Describe your brand story, exact products, prices, target buyers, tone, bestsellers, offers, USP, objections you hear in DMs, and campaign goals in full detail (up to 25,000 characters)...">${escapeHtml(client.clientBrief || '')}</textarea>

      <label for="brief-links">Reference Links (Instagram, Website, Google Drive — Optional)</label>
      <textarea id="brief-links" name="referenceLinks" maxlength="4000" rows="2" placeholder="https://yourstore.com&#10;https://instagram.com/yourbrand&#10;https://drive.google.com/...">${escapeHtml(client.referenceLinks || '')}</textarea>

      <label for="brief-files">Reference Attachments (Up to 5 files · max 10 MB each · PNG, JPG, WEBP, PDF, DOC, DOCX, TXT, CSV)</label>
      <input id="brief-files" type="file" name="attachments" multiple accept=".png,.jpg,.jpeg,.webp,.pdf,.doc,.docx,.txt,.csv" />
      <div class="file-hint" id="brief-file-hint">Upload product photos, brand guidelines PDF, logo, or catalogue.</div>

      ${attachments.length > 0 ? `
        <div class="att-list">
          <div class="att-title">Uploaded Files (${attachments.length})</div>
          ${attachments.map((a) => `
            <div class="att-pill">📎 <span>${escapeHtml(a.originalName || 'file')}</span> <span class="mono muted">(${Math.max(1, Math.round((a.sizeBytes || 0) / 1024))} KB)</span></div>
          `).join('')}
        </div>
      ` : ''}

      <div class="btn-row">
        <button type="submit" class="btn btn-gold">${isAwaitingBrief ? '✨ Submit Brief &amp; Generate My 30% Demo Preview' : '✨ Save Updated Brief &amp; Refresh Demo'}</button>
      </div>
    </form>
  `;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="theme-color" content="#070B12" />
  <title>${escapeHtml(client.name)} — ${escapeHtml(agency)} Client Portal</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;600&display=swap" rel="stylesheet" />
  <style>
    :root {
      --bg:#070b12;
      --gold:#d4af37;
      --gold2:#f5d061;
      --text:#f8fafc;
      --text2:#e2e8f0;
      --muted:#94a3b8;
      --green:#34d399;
      --amber:#fbbf24;
      --glass:linear-gradient(135deg, rgba(255,255,255,0.085) 0%, rgba(15,22,34,0.34) 100%);
      --glass-card:linear-gradient(145deg, rgba(255,255,255,0.06) 0%, rgba(14,20,32,0.30) 100%);
      --border:rgba(255,255,255,0.16);
      --gold-border:rgba(212,175,55,0.38);
      --spring:cubic-bezier(0.22, 1, 0.36, 1);
    }
    * { box-sizing:border-box; }
    html, body { margin:0; padding:0; min-height:100vh; overflow-x:clip; }
    body {
      font-family:'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      background:#060a12;
      color:var(--text);
      line-height:1.58;
      padding:22px 14px 68px;
      position:relative;
    }
    .mono { font-family:'JetBrains Mono', ui-monospace, SFMono-Regular, monospace; font-variant-numeric:tabular-nums; }
    /* Obsidian Dusk Mountain & Lake Backdrop (Zero Autoplay · Interaction-Driven Parallax) */
    .portal-backdrop { position:fixed; inset:0; z-index:0; pointer-events:none; overflow:hidden; background:linear-gradient(180deg, #070d19 0%, #0e1a2d 42%, #132238 66%, #070c16 100%); }
    .portal-parallax { position:absolute; inset:-4%; will-change:transform; }
    .portal-backdrop svg { width:100%; height:100%; display:block; }
    .orb { position:absolute; border-radius:50%; filter:blur(90px); opacity:0.32; }
    .orb-gold { width:44vw; height:44vw; max-width:540px; max-height:540px; top:-10%; right:-6%; background:radial-gradient(circle, rgba(212,175,55,0.55), transparent 70%); }
    .orb-indigo { width:48vw; height:48vw; max-width:600px; max-height:600px; bottom:-16%; left:-10%; background:radial-gradient(circle, rgba(56,115,210,0.48), transparent 70%); }
    .wrap { position:relative; z-index:2; max-width:960px; margin:0 auto; display:flex; flex-direction:column; gap:16px; }
    .hero, .card {
      background:var(--glass);
      backdrop-filter:blur(22px) saturate(180%);
      -webkit-backdrop-filter:blur(22px) saturate(180%);
      border:1px solid var(--border);
      border-radius:20px;
      padding:22px;
      box-shadow:inset 0 1px 1px rgba(255,255,255,0.18), 0 22px 54px rgba(0,0,0,0.42);
      transition:transform 260ms var(--spring), border-color 220ms ease, box-shadow 260ms ease;
    }
    .card { background:var(--glass-card); padding:20px; }
    .card-gold { border-color:var(--gold-border); }
    @media (hover:hover) {
      .card:hover { transform:translate3d(0,-3px,0); border-color:rgba(245,208,97,0.34); }
    }
    .brand-row { display:flex; align-items:center; gap:10px; }
    .brand-logo { width:34px; height:34px; border-radius:10px; display:flex; align-items:center; justify-content:center; background:linear-gradient(145deg, rgba(212,175,55,0.22), rgba(15,22,34,0.4)); border:1px solid var(--gold-border); flex-shrink:0; }
    .brand { font-size:11.5px; letter-spacing:0.16em; text-transform:uppercase; color:var(--gold2); font-weight:700; }
    h1 { margin:10px 0 4px; font-size:clamp(22px, 3vw, 28px); letter-spacing:-0.02em; text-shadow:0 1px 2px rgba(0,0,0,0.45); }
    h3 { margin:0; font-size:16px; color:var(--gold2); }
    .muted { color:var(--muted); font-size:13px; }
    .row-between { display:flex; flex-wrap:wrap; justify-content:space-between; align-items:center; gap:10px; margin-bottom:10px; }
    .badge { display:inline-flex; align-items:center; gap:5px; padding:4px 11px; border-radius:999px; font-size:11.5px; font-weight:700; }
    .badge.gold { background:rgba(212,175,55,0.16); color:var(--gold2); border:1px solid var(--gold-border); }
    .badge.green { background:rgba(16,185,129,0.16); color:#6ee7b7; border:1px solid rgba(52,211,153,0.4); }
    .badge.amber { background:rgba(245,158,11,0.16); color:#fcd34d; border:1px solid rgba(251,191,36,0.4); }
    .badge.lock { background:rgba(148,163,184,0.12); color:#cbd5e1; border:1px solid rgba(255,255,255,0.14); }
    /* 4-Step Progress Bar */
    .stepper { display:grid; grid-template-columns:repeat(4, minmax(0, 1fr)); gap:8px; margin-top:16px; }
    .step { display:flex; align-items:center; gap:8px; padding:9px 10px; border-radius:12px; border:1px solid rgba(255,255,255,0.10); background:rgba(8,13,22,0.34); font-size:11.5px; font-weight:600; color:var(--muted); }
    .step-dot { width:22px; height:22px; border-radius:999px; display:inline-flex; align-items:center; justify-content:center; flex-shrink:0; font-family:'JetBrains Mono',monospace; font-size:11px; border:1px solid rgba(255,255,255,0.18); background:rgba(255,255,255,0.06); }
    .step.is-active { border-color:var(--gold-border); color:var(--text); background:rgba(212,175,55,0.14); }
    .step.is-active .step-dot { background:linear-gradient(135deg,#f5d061,#d4af37); color:#0b0d10; border-color:transparent; }
    .step.is-done { border-color:rgba(52,211,153,0.36); color:#a7f3d0; background:rgba(16,185,129,0.10); }
    .step.is-done .step-dot { background:#10b981; color:#052e16; border-color:transparent; }
    .kpi-grid { display:grid; grid-template-columns:repeat(auto-fit, minmax(150px, 1fr)); gap:10px; margin-top:14px; }
    .kpi { background:rgba(8,13,22,0.40); border:1px solid rgba(255,255,255,0.10); border-radius:13px; padding:12px 14px; }
    .kpi strong { display:block; margin-top:2px; font-size:17px; color:var(--gold2); font-family:'JetBrains Mono',monospace; }
    .btn { display:inline-flex; align-items:center; justify-content:center; gap:6px; min-height:44px; padding:10px 20px; border-radius:12px; border:1px solid transparent; font-weight:700; font-size:13.5px; cursor:pointer; text-decoration:none; transition:transform 200ms var(--spring), box-shadow 200ms ease; }
    .btn-sm { min-height:36px; padding:7px 14px; font-size:12.5px; }
    .btn:hover { transform:translate3d(0,-2px,0); }
    .btn-gold { background:linear-gradient(135deg,#f5d061,#d4af37); color:#0b0d10; box-shadow:0 8px 24px rgba(212,175,55,0.28); }
    .btn-outline { background:rgba(255,255,255,0.05); border-color:var(--gold-border); color:var(--gold2); }
    .btn-mini { padding:4px 10px; border-radius:8px; border:1px solid var(--gold-border); background:rgba(212,175,55,0.12); color:var(--gold2); font-size:11.5px; font-weight:600; cursor:pointer; }
    .btn-row { display:flex; flex-wrap:wrap; align-items:center; gap:10px; margin-top:14px; }
    .deliverable-stack { display:flex; flex-direction:column; gap:10px; }
    .deliverable-item { background:rgba(8,13,22,0.44); border:1px solid rgba(255,255,255,0.10); border-radius:13px; padding:13px 15px; }
    .deliverable-text { white-space:pre-wrap; font-size:13.5px; color:var(--text2); word-break:break-word; }
    .item-idx { font-family:'JetBrains Mono',monospace; font-size:10.5px; font-weight:700; letter-spacing:0.08em; color:var(--gold2); }
    .copy-box { background:rgba(8,13,22,0.44); border:1px solid rgba(255,255,255,0.10); border-radius:12px; padding:13px; font-size:13px; color:var(--text2); word-break:break-word; }
    .locked-folder { margin-top:12px; display:flex; flex-wrap:wrap; align-items:center; gap:12px; padding:15px 16px; border-radius:14px; background:rgba(9,14,24,0.68); backdrop-filter:blur(16px); border:1px dashed var(--gold-border); }
    .locked-folder-ico { font-size:22px; }
    .locked-folder-copy { flex:1 1 260px; display:flex; flex-direction:column; gap:2px; font-size:13px; color:var(--gold2); }
    .locked-stage-card { display:flex; align-items:center; gap:12px; opacity:0.80; border-style:dashed; }
    .locked-stage-card .ico { font-size:20px; }
    .brief-form label { display:flex; flex-wrap:wrap; justify-content:space-between; gap:6px; font-size:12.5px; font-weight:600; color:var(--text2); margin-top:14px; }
    .char-counter { font-family:'JetBrains Mono',monospace; font-size:11.5px; color:var(--gold2); }
    textarea, input[type="text"], input[type="file"], select {
      width:100%; margin-top:6px; padding:11px 13px; border-radius:12px;
      background:rgba(8,13,22,0.58); color:var(--text);
      border:1px solid rgba(255,255,255,0.16); font:inherit; font-size:13.5px;
    }
    textarea:focus, input:focus, select:focus { outline:none; border-color:var(--gold-border); }
    .file-hint { font-size:11.5px; color:var(--muted); margin-top:5px; }
    .att-list { margin-top:12px; display:flex; flex-direction:column; gap:6px; }
    .att-title { font-size:12px; font-weight:700; color:var(--gold2); }
    .att-pill { display:flex; align-items:center; gap:6px; font-size:12.5px; padding:7px 10px; border-radius:9px; background:rgba(255,255,255,0.05); border:1px solid rgba(255,255,255,0.10); }
    .alert { padding:12px 15px; border-radius:13px; font-weight:600; font-size:13px; backdrop-filter:blur(16px); }
    .alert.ok { background:rgba(16,185,129,0.18); border:1px solid rgba(52,211,153,0.45); color:#a7f3d0; }
    .alert.err { background:rgba(239,68,68,0.18); border:1px solid rgba(248,113,113,0.45); color:#fecaca; }
    details.refine-drawer summary { cursor:pointer; font-weight:600; color:var(--gold2); font-size:13.5px; list-style:none; display:flex; align-items:center; justify-content:space-between; }
    @media (max-width: 720px) {
      .stepper { grid-template-columns:1fr 1fr; }
      .hero, .card { padding:16px; border-radius:16px; }
    }
  </style>
</head>
<body>
  <div class="portal-backdrop" aria-hidden="true">
    <div class="portal-parallax" id="portal-parallax">
      <div class="orb orb-gold"></div>
      <div class="orb orb-indigo"></div>
      <svg viewBox="0 0 1440 900" preserveAspectRatio="xMidYMid slice">
        <defs>
          <linearGradient id="m1" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#1e2f4b"/><stop offset="100%" stop-color="#0b1322"/></linearGradient>
          <linearGradient id="m2" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#15233a"/><stop offset="100%" stop-color="#070c16"/></linearGradient>
          <linearGradient id="lake" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#132238" stop-opacity="0.72"/><stop offset="100%" stop-color="#050911" stop-opacity="0.96"/></linearGradient>
        </defs>
        <path d="M0 540 L180 410 L360 490 L570 330 L810 470 L1020 360 L1250 455 L1440 390 L1440 900 L0 900 Z" fill="url(#m1)" opacity="0.72"/>
        <path d="M0 610 L230 500 L470 570 L710 455 L960 560 L1210 470 L1440 540 L1440 900 L0 900 Z" fill="url(#m2)" opacity="0.88"/>
        <rect x="0" y="610" width="1440" height="290" fill="url(#lake)"/>
      </svg>
    </div>
  </div>

  <main class="wrap">
    <header class="hero">
      <div class="row-between">
        <div class="brand-row">
          <div class="brand-logo" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none">
              <path d="M12 2L20 7.5V16.5L12 22L4 16.5V7.5L12 2Z" stroke="#f5d061" stroke-width="1.6"/>
              <path d="M12 7L16 12L12 17L8 12L12 7Z" fill="#d4af37"/>
            </svg>
          </div>
          <div>
            <div class="brand">${escapeHtml(agency)} — Client Delivery Portal</div>
            <div class="muted" style="font-size:11.5px;">Liquid-Glass 4-Stage Secure Workspace</div>
          </div>
        </div>
        ${stageBadge}
      </div>

      <h1>${escapeHtml(client.name)}</h1>
      <p class="muted" style="margin:0;">Plan: <strong style="color:var(--text);">${escapeHtml(client.planName)}</strong> — ${escapeHtml(client.deliverables)}</p>

      ${renderProgressBar(stage)}

      <div class="kpi-grid">
        <div class="kpi"><span class="muted">Total Package</span><strong>${escapeHtml(formatMoney(fin.price, client.currency))}</strong></div>
        <div class="kpi"><span class="muted">50% Advance</span><strong>${client.advancePaid ? '✓ Paid' : escapeHtml(formatMoney(fin.half, client.currency))}</strong></div>
        <div class="kpi"><span class="muted">Final 50% Balance</span><strong>${client.finalPaid ? '✓ Paid' : escapeHtml(formatMoney(fin.balanceDue, client.currency))}</strong></div>
        <div class="kpi"><span class="muted">Turnaround</span><strong>${isUnlocked ? '100%' : '48h SLA'}</strong></div>
      </div>

      ${isAwaitingAdvance ? `
        <div class="btn-row">
          <a class="btn btn-gold" id="btn-pay-advance" href="${escapeHtml(effectivePayHref)}"${openInNewTab ? ' target="_blank" rel="noopener noreferrer"' : ''}>💳 Pay 50% Advance — ${escapeHtml(payAmountLabel)}</a>
          ${fallbackCfUrl && fallbackCfUrl !== directSavedUrl ? `<a class="btn btn-outline" href="${escapeHtml(fallbackCfUrl)}" target="_blank" rel="noopener noreferrer">🔗 Cashfree Quick Pay Form</a>` : ''}
          ${client.currency === 'INR' && upiId ? `<span class="badge gold">India UPI ID: ${escapeHtml(upiId)}</span>` : ''}
        </div>
      ` : ''}

      ${isDemoReady ? `
        <div class="btn-row">
          <a class="btn btn-gold" id="btn-pay-final" href="${escapeHtml(effectivePayHref)}"${openInNewTab ? ' target="_blank" rel="noopener noreferrer"' : ''}>💳 Pay Final 50% Balance (${escapeHtml(payAmountLabel)}) &amp; Unlock All Folders + Downloads</a>
          ${fallbackCfUrl && fallbackCfUrl !== directSavedUrl ? `<a class="btn btn-outline" href="${escapeHtml(fallbackCfUrl)}" target="_blank" rel="noopener noreferrer">🔗 Cashfree Quick Pay Form</a>` : ''}
          ${client.currency === 'INR' && upiId ? `<span class="badge gold">India UPI ID: ${escapeHtml(upiId)}</span>` : ''}
        </div>
      ` : ''}

      ${isUnlocked && pkg ? `
        <div class="btn-row">
          <a class="btn btn-gold" href="/portal/${escapeHtml(client.portalToken)}/pack.pdf">⬇ Download Luxury Copy-Paste PDF</a>
          <a class="btn btn-outline" href="/portal/${escapeHtml(client.portalToken)}/copy-view">📋 Open 1-Click Copy Web View</a>
          <a class="btn btn-outline" href="/portal/${escapeHtml(client.portalToken)}/download">⬇ Download Markdown (.md)</a>
        </div>
      ` : isUnlocked ? `
        <div class="alert ok" style="margin-top:16px;">✓ Final 50% payment confirmed! Your full deliverable folders and downloads are being finalized by our AI fulfillment studio. Check back shortly or trigger generation from the Admin CRM.</div>
      ` : ''}
    </header>

    ${message ? `<div class="alert ok">${escapeHtml(message)}</div>` : ''}
    ${error ? `<div class="alert err">${escapeHtml(error)}</div>` : ''}

    ${!isUnlocked && showUpiFallback && client.currency === 'INR' && upiId ? `
      <section class="card card-gold" id="upi-instant-pay">
        <h3>⚡ Instant UPI Payment (${escapeHtml(payAmountLabel)})</h3>
        <p class="muted">Complete your ${isAwaitingAdvance ? '50% Advance' : 'Final 50% Balance'} directly via GPay, PhonePe, Paytm, or any UPI app:</p>
        <div class="copy-box">
          <strong>UPI ID:</strong> <code class="mono" id="portal-upi-id">${escapeHtml(upiId)}</code> &nbsp;·&nbsp;
          <strong>Amount:</strong> <span class="mono">${escapeHtml(payAmountLabel)}</span>
        </div>
        <div class="btn-row">
          <a class="btn btn-gold" href="${escapeHtml(upiDeepLink)}">📱 Open UPI App &amp; Pay ${escapeHtml(payAmountLabel)}</a>
          <button type="button" class="btn btn-outline" data-copy-txt="${escapeHtml(upiId)}">📋 Copy UPI ID</button>
        </div>
      </section>
    ` : ''}

    ${isAwaitingAdvance ? `
      <section class="card locked-stage-card">
        <span class="ico">🔒</span>
        <div>
          <strong>Step 2 Locked — Unlimited Project Brief &amp; File Attachments</strong>
          <div class="muted">Unlocks immediately after your 50% advance payment (${escapeHtml(payAmountLabel)}) is confirmed.</div>
        </div>
      </section>
      <section class="card locked-stage-card">
        <span class="ico">🔒</span>
        <div>
          <strong>Step 3 Locked — 30% Live Demo Preview Folders</strong>
          <div class="muted">After submitting your brand brief &amp; reference files, your AI studio crafts custom deliverables and opens 30% preview folders here.</div>
        </div>
      </section>
      <section class="card locked-stage-card">
        <span class="ico">🔒</span>
        <div>
          <strong>Step 4 Locked — Final 50% Balance &amp; Full Downloads</strong>
          <div class="muted">Luxury PDF, 1-Click Copy Web View, and Markdown downloads unlock automatically upon final payment.</div>
        </div>
      </section>
    ` : ''}

    ${isAwaitingBrief ? `
      <section class="card card-gold" id="stage-2-brief-card">
        <div class="row-between">
          <h3>📝 Step 2 — Submit Your Unlimited Project Brief &amp; Attachments</h3>
          <span class="badge green">✓ 50% Advance Confirmed</span>
        </div>
        <p class="muted" style="margin-top:4px;">Share full details (up to 25,000 characters), reference links, and up to 5 files (10 MB each). Our studio builds your custom 30% demo preview right after you submit.</p>
        ${renderBriefForm(false)}
      </section>
      <section class="card locked-stage-card">
        <span class="ico">🔒</span>
        <div>
          <strong>Step 3 Locked — 30% Live Demo Preview</strong>
          <div class="muted">Unlocks automatically the moment you submit your project brief above.</div>
        </div>
      </section>
      <section class="card locked-stage-card">
        <span class="ico">🔒</span>
        <div>
          <strong>Step 4 Locked — Final 50% Balance &amp; Full Downloads</strong>
          <div class="muted">Unlocks 100% of folders &amp; downloads once Final 50% settles.</div>
        </div>
      </section>
    ` : ''}

    ${isDemoReady ? `
      ${folders.map(renderFolder).join('')}
      <section class="card">
        <details class="refine-drawer">
          <summary><span>📝 Refine Brief or Upload Additional Reference Files</span><span class="badge lock">Optional</span></summary>
          ${renderBriefForm(true)}
        </details>
      </section>
    ` : ''}

    ${isUnlocked ? `
      ${folders.map(renderFolder).join('')}
      <section class="card card-gold">
        <h3>⭐ Share Your Verified Feedback</h3>
        <p class="muted">Loved your delivery? Leave a quick verified review for ${escapeHtml(agency)}:</p>
        <form method="POST" action="/portal/${escapeHtml(client.portalToken)}/review">
          <label for="rev-rating">Rating</label>
          <select id="rev-rating" name="rating">
            <option value="5">★★★★★ (5 / 5 — Loved it!)</option>
            <option value="4">★★★★ (4 / 5 — Great work)</option>
            <option value="3">★★★ (3 / 5 — Good)</option>
          </select>
          <label for="rev-quote">Your Review *</label>
          <textarea id="rev-quote" name="quote" rows="3" required placeholder="How did our descriptions, hooks, or WhatsApp scripts help your brand?"></textarea>
          <div class="btn-row">
            <button type="submit" class="btn btn-gold">★ Submit Verified Review</button>
          </div>
        </form>
      </section>
    ` : ''}
  </main>

  <script>
    (function () {
      // Zero-autoplay interaction-driven parallax (auto-pauses RAF on idle!)
      var layer = document.getElementById('portal-parallax');
      var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (layer && !reduced) {
        var tx = 0, ty = 0, ts = 0, cx = 0, cy = 0, cs = 0, raf = 0;
        function tick() {
          cx += (tx - cx) * 0.1;
          cy += (ty - cy) * 0.1;
          cs += (ts - cs) * 0.1;
          layer.style.transform = 'translate3d(' + (cx * -14).toFixed(2) + 'px,' + (cy * -10 - cs * 22).toFixed(2) + 'px,0) scale(1.05)';
          if (Math.abs(tx - cx) > 0.001 || Math.abs(ty - cy) > 0.001 || Math.abs(ts - cs) > 0.001) {
            raf = requestAnimationFrame(tick);
          } else {
            raf = 0;
          }
        }
        function kick() { if (!raf) raf = requestAnimationFrame(tick); }
        window.addEventListener('pointermove', function (e) {
          tx = (e.clientX / Math.max(1, window.innerWidth)) - 0.5;
          ty = (e.clientY / Math.max(1, window.innerHeight)) - 0.5;
          kick();
        }, { passive: true });
        window.addEventListener('scroll', function () {
          ts = Math.min(1, window.scrollY / Math.max(1, window.innerHeight));
          kick();
        }, { passive: true });
      }

      // Live character counter (25,000 max)
      var ta = document.getElementById('brief-text');
      var counter = document.getElementById('brief-char-count');
      if (ta && counter) {
        ta.addEventListener('input', function () {
          counter.textContent = ta.value.length.toLocaleString() + ' / 25,000 characters';
        });
      }

      // Selected files preview
      var fileInp = document.getElementById('brief-files');
      var fileHint = document.getElementById('brief-file-hint');
      if (fileInp && fileHint) {
        fileInp.addEventListener('change', function () {
          if (!fileInp.files || !fileInp.files.length) return;
          var names = Array.prototype.slice.call(fileInp.files, 0, 5).map(function (f) { return f.name; }).join(', ');
          fileHint.textContent = fileInp.files.length + ' file(s) selected: ' + names;
        });
      }

      // 1-Click Copy Buttons (XSS-safe data-copy-txt attribute)
      document.addEventListener('click', function (e) {
        var btn = e.target.closest('[data-copy-txt]');
        if (!btn) return;
        var txt = btn.getAttribute('data-copy-txt') || '';
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(txt).then(function () {
            var old = btn.textContent;
            btn.textContent = '✓ Copied';
            setTimeout(function () { btn.textContent = old; }, 1400);
          }).catch(function () {});
        }
      });
    })();
  </script>
</body>
</html>`;
}

export function createPortalRouter({ store, env, fetchFn = globalThis.fetch }) {
  const router = express.Router();

  // Client-facing Branded 4-Stage Liquid-Glass Portal
  router.get('/:token', (req, res) => {
    const state = store.getState();
    const client = findClientByToken(state, req.params.token);
    if (!client) {
      return res.status(404).send('<h1>Portal link not found</h1><p>Please check your delivery link or contact Content Studio.</p>');
    }
    const msg = String(req.query?.msg || '').trim();
    const err = String(req.query?.err || '').trim();
    const showUpiFallback = String(req.query?.pay || '').toLowerCase() === 'upi';
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.status(200).send(renderPortalHtml({ client, state, env, message: msg, error: err, showUpiFallback }));
  });

  // On-demand Cashfree Checkout Redirect (never dumps buyers on merchant.cashfree.com or webhook URLs!)
  router.get('/:token/pay', async (req, res) => {
    const state = store.getState();
    const client = findClientByToken(state, req.params.token);
    if (!client) {
      return res.status(404).send('<h1>Portal link not found</h1><p>Please check your delivery link or contact Content Studio.</p>');
    }
    if (client.finalPaid) {
      return res.redirect(`/portal/${encodeURIComponent(client.portalToken)}?msg=${encodeURIComponent('This order is already 100% paid and unlocked!')}`);
    }

    const stage = !client.advancePaid ? 'advance' : 'final';
    const existingValid = sanitizeCheckoutPaymentUrl(stage === 'advance' ? client.advancePaymentUrl : client.finalPaymentUrl);
    if (existingValid && String(req.query?.refresh || '') !== '1') {
      return res.redirect(302, existingValid);
    }

    const plan = findPlanOrFocus(state.plans, client.planId, client.currency);
    const appBase = String(env?.APP_BASE_URL || `${req.protocol}://${req.get('host')}`).replace(/\/+$/, '');
    const portalUrl = `${appBase}/portal/${encodeURIComponent(client.portalToken)}`;

    const linkRes = await createCashfreePaymentLink({
      client,
      plan,
      stage,
      settings: state.settings,
      env,
      portalUrl,
      fetchFn
    });

    const checkoutUrl = sanitizeCheckoutPaymentUrl(linkRes?.shortUrl);
    if (checkoutUrl) {
      store.update((s) => {
        const target = findClientByToken(s, req.params.token);
        if (!target) return;
        if (stage === 'advance') target.advancePaymentUrl = checkoutUrl;
        else target.finalPaymentUrl = checkoutUrl;
        if (linkRes?.paymentLinkId) target.paymentLinkId = linkRes.paymentLinkId;
        target.updatedAt = new Date().toISOString();
      });
      return res.redirect(302, checkoutUrl);
    }

    const reason = linkRes?.fallbackReason || linkRes?.note || 'Online Cashfree checkout is temporarily unavailable — please pay using Instant UPI below.';
    return res.redirect(
      `/portal/${encodeURIComponent(client.portalToken)}?pay=upi&err=${encodeURIComponent(reason)}`
    );
  });

  // STAGE 2 -> STAGE 3: Unlimited Brief (25,000 chars) + Multipart File Attachments Upload
  router.post('/:token/brief', async (req, res) => {
    const state = store.getState();
    const client = findClientByToken(state, req.params.token);
    if (!client) {
      return res.status(404).json({ ok: false, error: 'Portal link not found.' });
    }
    ensureClientPortalFields(client);

    // STRICT GATE: Block brief submissions before 50% Advance is settled!
    if (!client.advancePaid && !client.finalPaid) {
      if (req.accepts('html') && !req.is('application/json') && !/^multipart\/form-data/i.test(String(req.get('content-type') || ''))) {
        return res.redirect(`/portal/${encodeURIComponent(client.portalToken)}?err=${encodeURIComponent('Please complete your 50% Advance payment before submitting your project brief.')}`);
      }
      return res.status(402).json({
        ok: false,
        code: 'ADVANCE_PAYMENT_REQUIRED',
        error: 'Please complete the 50% advance payment before submitting your project brief.'
      });
    }

    const parsed = await parseBriefRequest(req, { uploadDir: UPLOADS_ROOT, clientId: client.id });
    if (!parsed.ok) {
      if (req.accepts('html') && !req.is('application/json')) {
        return res.redirect(`/portal/${encodeURIComponent(client.portalToken)}?err=${encodeURIComponent(parsed.error || 'Upload rejected.')}`);
      }
      return res.status(parsed.status || 400).json({ ok: false, code: parsed.code || 'UPLOAD_ERROR', error: parsed.error });
    }

    const brief = String(parsed.fields?.clientBrief || '').trim().slice(0, 25000);
    const referenceLinks = String(parsed.fields?.referenceLinks || '').trim().slice(0, 4000);
    if (!brief) {
      if (req.accepts('html') && !req.is('application/json')) {
        return res.redirect(`/portal/${encodeURIComponent(client.portalToken)}?err=${encodeURIComponent('Please enter your brand description.')}`);
      }
      return res.status(400).json({ ok: false, error: 'Brand description is required.' });
    }

    client.clientBrief = brief;
    if (referenceLinks) client.referenceLinks = referenceLinks;
    if (parsed.files.length > 0) {
      client.attachments = [...(client.attachments || []), ...parsed.files].slice(-15);
    }
    client.briefSubmitted = true;

    const attachmentNames = (client.attachments || []).map((a) => a.originalName).filter(Boolean).join(', ');
    const enrichedBrief = [
      brief,
      client.referenceLinks ? `\n\nReference Links:\n${client.referenceLinks}` : '',
      attachmentNames ? `\n\nAttached Reference Files: ${attachmentNames}` : ''
    ].join('').trim();

    const plan = findPlanOrFocus(state.plans, client.planId, client.currency);
    const fulfilled = await runServiceFulfillmentAgent({
      client,
      clientName: client.name,
      niche: client.niche || 'D2C Brand',
      clientBrief: enrichedBrief,
      planId: plan.id,
      plans: state.plans,
      currency: client.currency,
      directive: state.strategyDirective,
      language: client.market === 'UK' ? 'english_uk' : client.currency === 'USD' ? 'english_us' : 'hinglish',
      britishEnglish: client.market === 'UK',
      apiKey: env?.GEMINI_API_KEY || '',
      model: env?.GEMINI_MODEL || 'gemini-2.5-flash',
      timeoutMs: Math.max(safeNumber(env?.GEMINI_TIMEOUT_MS, 12000), 12000),
      fetchFn
    });
    if (fulfilled.ok && fulfilled.package) {
      client.deliveryPackage = fulfilled.package;
      client.progress = Math.max(safeNumber(client.progress, 0), client.finalPaid ? 100 : 85);
    }
    client.fulfillmentStage = client.finalPaid ? 'delivered_full' : 'demo_sent';

    // Best-effort Final 50% Cashfree link minting if not already present (never blocks brief save)
    if (!client.finalPaid && !sanitizeCheckoutPaymentUrl(client.finalPaymentUrl)) {
      try {
        const appBase = String(env?.APP_BASE_URL || `${req.protocol}://${req.get('host')}`).replace(/\/+$/, '');
        const linkRes = await createCashfreePaymentLink({
          client,
          plan,
          stage: 'final',
          settings: state.settings,
          env,
          portalUrl: `${appBase}/portal/${encodeURIComponent(client.portalToken)}`,
          fetchFn
        });
        const cleanFinal = sanitizeCheckoutPaymentUrl(linkRes?.shortUrl);
        if (cleanFinal) client.finalPaymentUrl = cleanFinal;
      } catch {
        // Fallback smoothly to on-demand /portal/:token/pay
      }
    }

    client.updatedAt = new Date().toISOString();
    store.update(() => {});

    if (req.accepts('html') && !req.is('application/json')) {
      return res.redirect(`/portal/${encodeURIComponent(client.portalToken)}?msg=${encodeURIComponent('Brief & attachments saved! Your custom 30% Live Demo Preview is ready below.')}`);
    }
    return res.json({
      ok: true,
      client,
      stage: resolvePortalStage(client),
      attachments: client.attachments,
      package: client.deliveryPackage
    });
  });

  // 100% Unlocked Full Markdown Download (Strictly 402 until Final 50% Paid!)
  router.get('/:token/download', (req, res) => {
    const state = store.getState();
    const client = findClientByToken(state, req.params.token);
    if (!client) {
      return res.status(404).json({ ok: false, error: 'Portal link not found.' });
    }
    if (!client.finalPaid) {
      return res.status(402).json({
        ok: false,
        code: 'FINAL_PAYMENT_REQUIRED',
        error: 'Full package download unlocks automatically once the final 50% balance is paid.'
      });
    }
    if (!client.deliveryPackage) {
      return res.status(404).json({ ok: false, error: 'Delivery package not generated yet.' });
    }
    const md = formatDeliveryPackAsMarkdown(client.deliveryPackage);
    const safeFile = String(client.name || 'client').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'client';
    res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${safeFile}-full-handover.md"`);
    return res.status(200).send(md);
  });

  // 2-Page Custom Brand Preview PDF (kept available for agency reference links)
  router.get('/:token/preview.pdf', async (req, res) => {
    const state = store.getState();
    const client = findClientByToken(state, req.params.token);
    if (!client) {
      return res.status(404).json({ ok: false, error: 'Portal link not found.' });
    }
    try {
      const plan = findPlanOrFocus(state.plans, client.planId, client.currency);
      const previewPack = buildTwoPagePreviewPack({ lead: client, plan, directive: state.strategyDirective });
      const pdfBuf = await generateLuxuryVectorPdfBuffer({ pkg: previewPack, client, mode: 'preview', settings: state.settings });
      const safeFile = String(client.name || 'client').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'client';
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `inline; filename="${safeFile}-2page-preview.pdf"`);
      return res.status(200).send(pdfBuf);
    } catch (err) {
      return res.status(500).json({ ok: false, error: err?.message || 'Failed to render preview PDF.' });
    }
  });

  // 100% Unlocked Luxury Copy-Paste PDF (Strictly 402 until Final 50% Paid!)
  router.get('/:token/pack.pdf', async (req, res) => {
    const state = store.getState();
    const client = findClientByToken(state, req.params.token);
    if (!client) {
      return res.status(404).json({ ok: false, error: 'Portal link not found.' });
    }
    if (!client.finalPaid) {
      return res.status(402).json({
        ok: false,
        code: 'FINAL_PAYMENT_REQUIRED',
        error: 'Full Luxury Copy-Paste PDF unlocks automatically once the final 50% balance is paid.'
      });
    }
    if (!client.deliveryPackage) {
      return res.status(404).json({ ok: false, error: 'Delivery package not generated yet.' });
    }
    try {
      const pdfBuf = await generateLuxuryVectorPdfBuffer({
        pkg: client.deliveryPackage,
        client,
        mode: 'full',
        settings: state.settings
      });
      const safeFile = String(client.name || 'client').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'client';
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${safeFile}-sales-booster-pack.pdf"`);
      return res.status(200).send(pdfBuf);
    } catch (err) {
      return res.status(500).json({ ok: false, error: err?.message || 'Failed to generate Luxury PDF.' });
    }
  });

  // Companion 1-Click Copy Web View (Strictly 402 until Final 50% Paid so locked 70% can NEVER leak!)
  router.get('/:token/copy-view', (req, res) => {
    const state = store.getState();
    const client = findClientByToken(state, req.params.token);
    if (!client) {
      return res.status(404).send('<h1>Portal link not found</h1>');
    }
    if (!client.finalPaid) {
      return res.status(402).json({
        ok: false,
        code: 'FINAL_PAYMENT_REQUIRED',
        error: 'Full 1-Click Copy Web View unlocks automatically once the final 50% balance is paid.'
      });
    }
    if (!client.deliveryPackage) {
      return res.status(404).json({ ok: false, error: 'Delivery package not generated yet.' });
    }
    const html = renderLuxuryCopyViewHtml({
      pkg: client.deliveryPackage,
      client,
      pdfUrl: `/portal/${encodeURIComponent(client.portalToken)}/pack.pdf`,
      isUnlocked: true,
      finalPaymentUrl: client.finalPaymentUrl || '',
      settings: state.settings
    });
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.status(200).send(html);
  });

  // Client Verified 5-Star Review Submission (saves genuine isDemo: false review directly into agency state!)
  router.post('/:token/review', (req, res) => {
    const state = store.getState();
    const client = findClientByToken(state, req.params.token);
    if (!client) {
      return res.status(404).json({ ok: false, error: 'Portal link not found.' });
    }
    if (!client.finalPaid) {
      return res.status(403).json({ ok: false, error: 'Reviews open after final delivery handover.' });
    }
    const quote = String(req.body?.quote || '').trim().slice(0, 260);
    const rating = safeNumber(req.body?.rating, 5, { min: 1, max: 5 });
    if (!quote) {
      if (req.accepts('html') && !req.is('application/json')) {
        return res.redirect(`/portal/${encodeURIComponent(client.portalToken)}?err=${encodeURIComponent('Please enter your feedback message.')}`);
      }
      return res.status(400).json({ ok: false, error: 'Review quote is required.' });
    }
    const review = {
      id: `rev-portal-${Date.now()}`,
      clientName: client.name,
      market: client.market || 'IN',
      rating,
      quote,
      isDemo: false,
      isSample: false,
      createdAt: new Date().toISOString()
    };
    state.reviews.unshift(review);
    store.update(() => {});

    if (req.accepts('html') && !req.is('application/json')) {
      return res.redirect(`/portal/${encodeURIComponent(client.portalToken)}?msg=${encodeURIComponent('Thank you! Your verified review has been saved.')}`);
    }
    return res.status(201).json({ ok: true, review });
  });

  return router;
}
