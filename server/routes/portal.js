import express from 'express';
import { escapeHtml, safeNumber } from '../lib/security.js';
import { findPlanOrFocus, formatMoney } from '../services/aiCoach.js';
import {
  buildUpiDeepLink,
  createCashfreePaymentLink,
  sanitizeCheckoutPaymentUrl
} from '../services/cashfreeService.js';
import { calculateClientFinancials } from '../services/crmService.js';
import {
  buildTwoPagePreviewPack,
  formatDeliveryPackAsMarkdown,
  runServiceFulfillmentAgent
} from '../services/fulfillmentAgent.js';
import {
  generateLuxuryVectorPdfBuffer,
  renderLuxuryCopyViewHtml
} from '../services/pdfGenerator.js';

function findClientByToken(state, token) {
  const clean = String(token || '').trim();
  if (!clean || clean.length < 8) return null;
  return (state.crmClients || []).find((c) => c.portalToken === clean) || null;
}

function sliceDemoItems(arr = []) {
  if (!Array.isArray(arr) || arr.length === 0) return { visible: [], lockedCount: 0 };
  const visibleCount = Math.min(arr.length, Math.max(2, Math.ceil(arr.length * 0.25)));
  return {
    visible: arr.slice(0, visibleCount),
    lockedCount: Math.max(0, arr.length - visibleCount)
  };
}

function renderPortalHtml({ client, state, env = {}, message = '', error = '', showUpiFallback = false }) {
  const agency = state.settings?.agencyName || 'Content Studio';
  const fin = calculateClientFinancials(client);
  const pkg = client.deliveryPackage || null;
  const isUnlocked = Boolean(client.finalPaid);
  const isDemoReady = Boolean(client.advancePaid && pkg && !isUnlocked);
  const stageBadge = isUnlocked
    ? '<span class="badge green">✓ 100% FULL HANDOVER UNLOCKED</span>'
    : isDemoReady
      ? '<span class="badge gold">🎬 LIVE DEMO PREVIEW (Pay Final 50% to Unlock All)</span>'
      : client.advancePaid
        ? '<span class="badge gold">⚙ 50% ADVANCE PAID · BUILDING DEMO PREVIEW</span>'
        : '<span class="badge amber">⏳ AWAITING 50% ADVANCE &amp; BRIEF</span>';

  const renderSection = (title, items = [], isHashtags = false) => {
    if (!items || items.length === 0) return '';
    if (isUnlocked) {
      return `
        <section class="card">
          <h3>${escapeHtml(title)} (${items.length} — 100% Unlocked)</h3>
          ${isHashtags
            ? `<div class="copy-box">${escapeHtml(items.join(' '))}</div>`
            : `<ol class="item-list">${items.map((x) => `<li>${escapeHtml(x)}</li>`).join('')}</ol>`}
        </section>
      `;
    }
    const { visible, lockedCount } = isHashtags
      ? { visible: items.slice(0, Math.min(10, items.length)), lockedCount: Math.max(0, items.length - 10) }
      : sliceDemoItems(items);
    return `
      <section class="card">
        <div class="row-between">
          <h3>${escapeHtml(title)}</h3>
          <span class="badge gold">Demo: ${visible.length} of ${items.length} Shown</span>
        </div>
        ${isHashtags
          ? `<div class="copy-box">${escapeHtml(visible.join(' '))} ${lockedCount > 0 ? `… (+${lockedCount} more locked)` : ''}</div>`
          : `<ol class="item-list">${visible.map((x) => `<li>${escapeHtml(x)}</li>`).join('')}</ol>`}
        ${lockedCount > 0 ? `
          <div class="locked-veil">
            <div class="locked-blur" aria-hidden="true">Premium conversion-tested deliverables prepared and ready for instant unlock once final 50% balance is settled.</div>
            <div class="locked-label">🔒 +${lockedCount} more ready item(s) locked until Final 50% payment (${escapeHtml(formatMoney(fin.balanceDue, client.currency))})</div>
          </div>
        ` : ''}
      </section>
    `;
  };

  // Strict checkout URL guard: NEVER link to Cashfree merchant landing page or webhook URL!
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
  // If we already have a verified checkout URL (Cashfree /links/..., Stripe, Wise), open it directly;
  // otherwise route via live on-demand /portal/:token/pay which mints a fresh Cashfree Checkout link!
  const effectivePayHref = directSavedUrl || `/portal/${encodeURIComponent(client.portalToken)}/pay`;
  const openInNewTab = Boolean(directSavedUrl);

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="theme-color" content="#0b0d10" />
  <title>${escapeHtml(client.name)} — ${escapeHtml(agency)} Client Portal</title>
  <style>
    :root { --bg:#0b0d10; --card:#13171e; --gold:#d4af37; --gold2:#f5d061; --text:#f5f7fa; --muted:#a4b0c2; --green:#22c55e; --amber:#f59e0b; --border:rgba(212,175,55,0.28); }
    * { box-sizing:border-box; }
    body { margin:0; font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif; background:radial-gradient(circle at top right, rgba(212,175,55,0.14), transparent 45%), var(--bg); color:var(--text); line-height:1.55; padding:20px 14px 60px; }
    .wrap { max-width:920px; margin:0 auto; }
    .hero { background:rgba(19,23,30,0.88); border:1px solid var(--border); border-radius:18px; padding:22px; margin-bottom:16px; }
    .brand { font-size:12px; letter-spacing:0.16em; text-transform:uppercase; color:var(--gold2); font-weight:700; }
    h1 { margin:6px 0 8px; font-size:24px; }
    h3 { margin:0 0 10px; font-size:17px; color:var(--gold2); }
    .muted { color:var(--muted); font-size:13.5px; }
    .card { background:rgba(19,23,30,0.82); border:1px solid rgba(255,255,255,0.09); border-radius:16px; padding:18px; margin-bottom:14px; }
    .card-gold { border-color:var(--border); }
    .row-between { display:flex; flex-wrap:wrap; justify-content:space-between; align-items:center; gap:8px; margin-bottom:8px; }
    .badge { display:inline-block; padding:4px 10px; border-radius:999px; font-size:12px; font-weight:700; }
    .badge.gold { background:rgba(212,175,55,0.16); color:var(--gold2); border:1px solid var(--border); }
    .badge.green { background:rgba(34,197,94,0.16); color:#86efac; border:1px solid rgba(34,197,94,0.35); }
    .badge.amber { background:rgba(245,158,11,0.16); color:#fcd34d; border:1px solid rgba(245,158,11,0.35); }
    .btn { display:inline-flex; align-items:center; justify-content:center; min-height:44px; padding:10px 18px; border-radius:12px; border:1px solid transparent; font-weight:700; font-size:14px; cursor:pointer; text-decoration:none; }
    .btn-gold { background:linear-gradient(135deg,#f5d061,#d4af37); color:#0b0d10; }
    .btn-outline { background:transparent; border-color:var(--border); color:var(--gold2); }
    .btn-row { display:flex; flex-wrap:wrap; gap:10px; margin-top:12px; }
    .item-list { margin:0; padding-left:20px; }
    .item-list li { margin-bottom:10px; color:#e5ebf3; font-size:14px; }
    .copy-box { background:#0b0d10; border:1px solid rgba(255,255,255,0.1); border-radius:10px; padding:12px; font-size:13.5px; color:#e5ebf3; word-break:break-word; }
    .locked-veil { position:relative; margin-top:12px; padding:16px; border-radius:12px; background:rgba(11,13,16,0.75); border:1px dashed var(--border); text-align:center; }
    .locked-blur { filter:blur(5px); opacity:0.4; user-select:none; pointer-events:none; font-size:13px; }
    .locked-label { margin-top:6px; font-weight:700; color:var(--gold2); font-size:13.5px; }
    textarea, input, select { width:100%; background:#0b0d10; color:var(--text); border:1px solid rgba(255,255,255,0.16); border-radius:10px; padding:10px 12px; font:inherit; margin-top:6px; }
    label { display:block; font-size:13px; font-weight:600; color:var(--muted); margin-top:10px; }
    .alert { padding:12px 14px; border-radius:12px; margin-bottom:14px; font-weight:600; font-size:13.5px; }
    .alert.ok { background:rgba(34,197,94,0.15); border:1px solid rgba(34,197,94,0.4); color:#bbf7d0; }
    .alert.err { background:rgba(239,68,68,0.15); border:1px solid rgba(239,68,68,0.4); color:#fecaca; }
    .kpi-grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(160px,1fr)); gap:10px; margin-top:12px; }
    .kpi { background:#0b0d10; border:1px solid rgba(255,255,255,0.08); border-radius:12px; padding:12px; }
    .kpi strong { display:block; font-size:18px; color:var(--gold2); }
  </style>
</head>
<body>
  <main class="wrap">
    <header class="hero">
      <div class="row-between">
        <span class="brand">${escapeHtml(agency)} — Client Delivery Portal</span>
        ${stageBadge}
      </div>
      <h1>${escapeHtml(client.name)}</h1>
      <p class="muted">Plan: <strong>${escapeHtml(client.planName)}</strong> (${escapeHtml(client.deliverables)})</p>
      <div class="kpi-grid">
        <div class="kpi"><span class="muted">Total Package</span><strong>${escapeHtml(formatMoney(fin.price, client.currency))}</strong></div>
        <div class="kpi"><span class="muted">50% Advance</span><strong>${client.advancePaid ? '✓ Paid' : 'Pending'}</strong></div>
        <div class="kpi"><span class="muted">50% Final Balance</span><strong>${client.finalPaid ? '✓ Paid' : escapeHtml(formatMoney(fin.balanceDue, client.currency))}</strong></div>
        <div class="kpi"><span class="muted">Delivery Status</span><strong>${safeNumber(client.progress, 0)}%</strong></div>
      </div>

      ${!isUnlocked ? `
        <div class="btn-row">
          <a class="btn btn-gold" href="${escapeHtml(effectivePayHref)}"${openInNewTab ? ' target="_blank" rel="noopener noreferrer"' : ''}>💳 ${!client.advancePaid ? `Pay 50% Advance (${escapeHtml(payAmountLabel)})` : `Pay Final 50% (${escapeHtml(payAmountLabel)}) & Unlock 100%`}</a>
          ${fallbackCfUrl && fallbackCfUrl !== directSavedUrl ? `<a class="btn btn-outline" href="${escapeHtml(fallbackCfUrl)}" target="_blank" rel="noopener noreferrer">🔗 Cashfree Quick Pay Form</a>` : ''}
          ${pkg ? `<a class="btn btn-outline" href="/portal/${escapeHtml(client.portalToken)}/copy-view">📋 1-Click Copy Preview</a>` : ''}
          <a class="btn btn-outline" href="/portal/${escapeHtml(client.portalToken)}/preview.pdf">📄 2-Page Preview PDF</a>
          ${client.currency === 'INR' && upiId ? `<span class="badge gold">India UPI ID: ${escapeHtml(upiId)}</span>` : ''}
        </div>
      ` : `
        <div class="btn-row">
          <a class="btn btn-gold" href="/portal/${escapeHtml(client.portalToken)}/pack.pdf">⬇ Download Luxury Copy-Paste PDF</a>
          <a class="btn btn-outline" href="/portal/${escapeHtml(client.portalToken)}/copy-view">📋 Open 1-Click Copy Web View</a>
          <a class="btn btn-outline" href="/portal/${escapeHtml(client.portalToken)}/download">⬇ Download Markdown (.md)</a>
        </div>
      `}
    </header>

    ${message ? `<div class="alert ok">${escapeHtml(message)}</div>` : ''}
    ${error ? `<div class="alert err">${escapeHtml(error)}</div>` : ''}

    ${!isUnlocked && showUpiFallback && client.currency === 'INR' && upiId ? `
      <section class="card card-gold" id="upi-instant-pay">
        <h3>⚡ Instant UPI Payment (${escapeHtml(payAmountLabel)})</h3>
        <p class="muted">Complete your ${!client.advancePaid ? '50% Advance' : 'Final 50% Balance'} directly via GPay, PhonePe, Paytm, or any UPI app:</p>
        <div class="copy-box">
          <strong>UPI ID:</strong> <code id="portal-upi-id">${escapeHtml(upiId)}</code> &nbsp;·&nbsp;
          <strong>Amount:</strong> ${escapeHtml(payAmountLabel)}
        </div>
        <div class="btn-row">
          <a class="btn btn-gold" href="${escapeHtml(upiDeepLink)}">📱 Open UPI App &amp; Pay ${escapeHtml(payAmountLabel)}</a>
          <button type="button" class="btn btn-outline" onclick="navigator.clipboard&&navigator.clipboard.writeText('${escapeHtml(upiId)}').then(()=>{this.textContent='✓ UPI ID Copied';})">📋 Copy UPI ID</button>
        </div>
      </section>
    ` : ''}

    ${!isUnlocked ? `
      <section class="card card-gold">
        <h3>📝 Submit / Refine Your Brand &amp; Product Description</h3>
        <p class="muted">Share your exact products, price range, USP, and offer — our AI Fulfillment Studio updates your deliverables automatically.</p>
        <form method="POST" action="/portal/${escapeHtml(client.portalToken)}/brief">
          <label for="brief-text">Your Brand / Product Description *</label>
          <textarea id="brief-text" name="clientBrief" rows="4" required placeholder="Describe your products, target buyers, USP, price range, and delivery speed...">${escapeHtml(client.clientBrief || '')}</textarea>
          <div class="btn-row">
            <button type="submit" class="btn btn-outline">✨ Save Brief &amp; Update Demo Preview</button>
          </div>
        </form>
      </section>
    ` : ''}

    ${pkg ? `
      ${renderSection('1. Product Descriptions', pkg.deliverables?.descriptions || [])}
      ${renderSection('2. Viral Captions & 3-Second Hooks', pkg.deliverables?.captionsAndHooks || [])}
      ${renderSection('3. WhatsApp / DM Sales Scripts', pkg.deliverables?.salesScripts || [])}
      ${renderSection('4. FREE Bonus: Niche Hashtag Bank', pkg.deliverables?.hashtags || [], true)}
      ${renderSection('5. FREE Bonus: High-Convert CTA Sheet', pkg.deliverables?.ctaSheet || [])}
    ` : `
      <section class="card">
        <h3>⏳ Deliverables In Preparation</h3>
        <p class="muted">Submit your brand description above and complete your 50% advance payment — your live Demo Preview will unlock right here automatically!</p>
      </section>
    `}

    ${isUnlocked ? `
      <section class="card card-gold">
        <h3>⭐ Share Your Verified Feedback</h3>
        <p class="muted">Loved your 48h delivery? Leave a quick verified review for ${escapeHtml(agency)}:</p>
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
            <button type="submit" class="btn btn-gold">⭐ Submit Verified Review</button>
          </div>
        </form>
      </section>
    ` : ''}
  </main>
</body>
</html>`;
}

export function createPortalRouter({ store, env, fetchFn = globalThis.fetch }) {
  const router = express.Router();

  // Client-facing Branded Portal (Demo Preview when Advance Paid; 100% Unlocked when Final Paid)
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

  // On-demand Cashfree Checkout Redirect: mints a fresh customer Cashfree Payment Link if missing/invalid,
  // and NEVER dumps the buyer on merchant.cashfree.com or a webhook URL!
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

  // Client updates their brand/product description -> Agent #7 immediately refreshes their Demo Preview!
  router.post('/:token/brief', async (req, res) => {
    const state = store.getState();
    const client = findClientByToken(state, req.params.token);
    if (!client) {
      return res.status(404).json({ ok: false, error: 'Portal link not found.' });
    }
    const brief = String(req.body?.clientBrief || '').trim().slice(0, 2000);
    if (!brief) {
      if (req.accepts('html') && !req.is('application/json')) {
        return res.redirect(`/portal/${encodeURIComponent(client.portalToken)}?err=${encodeURIComponent('Please enter your brand description.')}`);
      }
      return res.status(400).json({ ok: false, error: 'Brand description is required.' });
    }

    client.clientBrief = brief;
    const plan = findPlanOrFocus(state.plans, client.planId, client.currency);
    const fulfilled = await runServiceFulfillmentAgent({
      client,
      clientName: client.name,
      niche: client.niche || 'D2C Brand',
      clientBrief: brief,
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
    client.updatedAt = new Date().toISOString();
    store.update(() => {});

    if (req.accepts('html') && !req.is('application/json')) {
      return res.redirect(`/portal/${encodeURIComponent(client.portalToken)}?msg=${encodeURIComponent('Brief saved & your tailored Demo Preview is updated!')}`);
    }
    return res.json({ ok: true, client, package: client.deliveryPackage });
  });

  // 100% Unlocked Full Package Download (Strictly blocked until Final 50% Payment is settled!)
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

  // 2-Page Custom Brand Preview PDF (Available anytime during demo stage)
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

  // 100% Unlocked Luxury Copy-Paste PDF (Strictly blocked until Final 50% Payment is settled!)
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

  // Companion 1-Click Copy Web View (25% Demo Preview when advancePaid, 100% Unlocked when finalPaid)
  router.get('/:token/copy-view', (req, res) => {
    const state = store.getState();
    const client = findClientByToken(state, req.params.token);
    if (!client) {
      return res.status(404).send('<h1>Portal link not found</h1>');
    }
    const plan = findPlanOrFocus(state.plans, client.planId, client.currency);
    const pkg = client.deliveryPackage || buildTwoPagePreviewPack({ lead: client, plan, directive: state.strategyDirective });
    const isUnlocked = Boolean(client.finalPaid);
    const html = renderLuxuryCopyViewHtml({
      pkg,
      client,
      pdfUrl: isUnlocked ? `/portal/${encodeURIComponent(client.portalToken)}/pack.pdf` : `/portal/${encodeURIComponent(client.portalToken)}/preview.pdf`,
      isUnlocked,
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
