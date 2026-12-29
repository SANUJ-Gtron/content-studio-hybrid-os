import {
  apiFetch,
  buildOutreachPitch,
  buildWhatsappPricingMenu,
  createLocalSeedState,
  escapeHtml,
  exportCrmCsvString,
  findPlanOrFocus,
  formatMoney,
  isValidEmail,
  normalizeHandle,
  runLocalCoachFallback,
  runLocalFulfillmentFallback,
  safeNumber,
  safeStorageGet,
  safeStorageRemove,
  safeStorageSet,
  STORAGE_KEY_GEMINI,
  STORAGE_KEY_STATE
} from './clientEngine.js';
import {
  renderApiTab,
  renderAppTab,
  renderCoachModalContent,
  renderCrmTab,
  renderFulfillmentModalContent,
  renderGlobalTab,
  renderManualTab,
  renderPlansTab,
  renderReelsTab,
  renderStatusRibbon
} from './renderViews.js';

const ui = {
  activeTab: 'manual',
  offlineMode: false,
  leadFilter: 'All',
  pitchVariants: {},
  activeCoachLeadId: null,
  coachPlanId: null,
  coachLanguage: null,
  coachClientReply: '',
  coachResult: null,
  coachLoading: false,
  fulfillmentClientId: null,
  fulfillmentDraft: {},
  fulfillmentResult: null,
  fulfillmentLoading: false,
  emailBatchSize: 6,
  calcTargetClients: 20,
  calcConvPct: 2.5,
  calcInboxCap: 35,
  calcManualTouches: 60,
  extractEmailResult: '',
  deferredInstallPrompt: null,
  confirmAction: null
};

let appState = null;

/* --- Toast Notifications (Zero browser alert/confirm/prompt popups!) --- */
function showToast(message, type = 'info') {
  const stack = document.getElementById('toast-stack');
  if (!stack) return;
  const toast = document.createElement('div');
  toast.className = `toast is-${type}`;
  toast.textContent = String(message || '');
  stack.appendChild(toast);
  setTimeout(() => {
    toast.remove();
  }, 3800);
}

async function copyToClipboard(text, label = 'Text') {
  const str = String(text ?? '');
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(str);
    } else {
      const ta = document.createElement('textarea');
      ta.value = str;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    showToast(`${label} copied to clipboard.`, 'success');
  } catch {
    showToast(`Copy blocked by browser permissions — select text manually.`, 'warning');
  }
}

function downloadTextFile(filename, content, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function persistLocalMirror() {
  if (appState) {
    safeStorageSet(STORAGE_KEY_STATE, JSON.stringify(appState));
  }
}

function loadLocalMirror() {
  const raw = safeStorageGet(STORAGE_KEY_STATE, null);
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.plans)) return parsed;
    } catch {
      // Fall through to fresh defaults
    }
  }
  return createLocalSeedState();
}

function openModal(id) {
  const el = document.getElementById(id);
  if (el) el.hidden = false;
}

function closeModal(id) {
  const el = document.getElementById(id);
  if (el) el.hidden = true;
}

function openConfirmModal(message, onConfirm) {
  const msgEl = document.getElementById('confirm-modal-message');
  if (msgEl) msgEl.textContent = message;
  ui.confirmAction = onConfirm;
  openModal('confirm-modal');
}

/* --- Master Render Loop --- */
function renderApp() {
  if (!appState) return;

  const agencyTitle = document.getElementById('brand-agency-name');
  if (agencyTitle) agencyTitle.textContent = appState.settings?.agencyName || 'Content Studio';

  // Sync currency buttons
  const cur = appState.settings?.activeCurrency || 'INR';
  document.querySelectorAll('.cur-btn').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.currency === cur);
  });

  // Sync desktop + mobile nav active state
  document.querySelectorAll('[data-tab]').forEach((btn) => {
    const active = btn.dataset.tab === ui.activeTab;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-current', active ? 'page' : 'false');
  });

  // Status ribbon
  const ribbon = document.getElementById('status-ribbon-content');
  if (ribbon) ribbon.innerHTML = renderStatusRibbon(appState, ui);

  // Main tab content
  const main = document.getElementById('main-content');
  if (main) {
    switch (ui.activeTab) {
      case 'manual':
        main.innerHTML = renderManualTab(appState, ui);
        break;
      case 'global':
        main.innerHTML = renderGlobalTab(appState, ui);
        break;
      case 'api':
        main.innerHTML = renderApiTab(appState, ui);
        break;
      case 'crm':
        main.innerHTML = renderCrmTab(appState);
        break;
      case 'reels':
        main.innerHTML = renderReelsTab(appState);
        break;
      case 'plans':
        main.innerHTML = renderPlansTab(appState);
        break;
      case 'app':
        main.innerHTML = renderAppTab(appState, ui);
        break;
      default:
        main.innerHTML = renderManualTab(appState, ui);
    }
  }

  // Re-render open modals if visible
  const coachModal = document.getElementById('coach-modal');
  if (coachModal && !coachModal.hidden) {
    const body = document.getElementById('coach-modal-body');
    const sub = document.getElementById('coach-modal-subtitle');
    const lead = (appState.leads || []).find((l) => l.id === ui.activeCoachLeadId);
    if (sub && lead) sub.textContent = `${lead.name} · ${lead.handle} · ${lead.channel}`;
    if (body) body.innerHTML = renderCoachModalContent(appState, ui);
  }

  const fulfillModal = document.getElementById('fulfillment-modal');
  if (fulfillModal && !fulfillModal.hidden) {
    const body = document.getElementById('fulfillment-modal-body');
    if (body) body.innerHTML = renderFulfillmentModalContent(appState, ui);
  }
}

/* --- Hybrid API + Local Fallback Mutation Helper --- */
async function syncCall(path, { method = 'POST', body = {}, includeGeminiKey = false, localMutator = null } = {}) {
  const res = await apiFetch(path, { method, body, includeGeminiKey });
  if (!res.offline) {
    ui.offlineMode = false;
    if (res.ok && res.state) {
      appState = res.state;
      persistLocalMirror();
      renderApp();
      return res;
    }
    showToast(res.error || 'Request could not be completed.', 'error');
    return res;
  }

  // Offline / Standalone HTML Mode — run deterministic local parity mutator!
  ui.offlineMode = true;
  if (typeof localMutator === 'function') {
    const localRes = localMutator(appState);
    if (localRes && localRes.ok === false) {
      showToast(localRes.error || 'Blocked by policy guard.', 'error');
      return localRes;
    }
    persistLocalMirror();
    renderApp();
    return localRes || { ok: true, state: appState };
  }
  return { ok: false, error: 'Offline mode active.' };
}

/* --- Local Parity Helpers for Standalone HTML Mode --- */
function localNormalizeInboxes(inboxes) {
  let active = false;
  for (const ib of inboxes) {
    if (ib.consecutiveFailures >= 3) {
      ib.status = 'CIRCUIT OPEN';
    } else if (ib.sentToday >= ib.dailyCap) {
      ib.status = 'CAP HIT · COOLDOWN';
    } else if (!active) {
      ib.status = 'SENDING NOW';
      active = true;
    } else {
      ib.status = 'STANDBY QUEUE';
    }
  }
}

function localDealWon(state, lead) {
  const plan = findPlanOrFocus(state.plans, lead.planId, lead.currency);
  const norm = normalizeHandle(lead.handle);
  lead.status = 'Closed Won';
  lead.stage = 5;
  const existing = state.crmClients.find((c) => normalizeHandle(c.handle) === norm);
  if (existing) {
    existing.planId = plan.id;
    existing.planName = plan.name;
    existing.price = plan.price;
    existing.currency = plan.currency;
    existing.deliverables = `${plan.deliverables} + ${plan.bonus}`;
    existing.isSample = false;
    existing.updatedAt = new Date().toISOString();
    return { ok: true, deduplicated: true, client: existing };
  }
  const client = {
    id: `crm-${Date.now()}`,
    name: lead.name,
    handle: lead.handle,
    currency: plan.currency,
    market: lead.market || 'IN',
    planId: plan.id,
    planName: plan.name,
    price: plan.price,
    deliverables: `${plan.deliverables} + ${plan.bonus}`,
    progress: 0,
    advancePaid: false,
    finalPaid: false,
    paymentLinkId: '',
    clientBrief: '',
    deliveryPackage: null,
    isSample: false,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
  state.crmClients.unshift(client);
  return { ok: true, deduplicated: false, client };
}

/* --- Action Dispatcher --- */
async function handleClick(e) {
  const closeBtn = e.target.closest('[data-close-modal]');
  if (closeBtn) {
    closeModal(closeBtn.dataset.closeModal);
    return;
  }

  const tabBtn = e.target.closest('[data-tab]');
  if (tabBtn) {
    ui.activeTab = tabBtn.dataset.tab;
    renderApp();
    window.scrollTo({ top: 0, behavior: 'smooth' });
    return;
  }

  const curBtn = e.target.closest('[data-currency]');
  if (curBtn) {
    const nextCur = curBtn.dataset.currency;
    const res = await syncCall('/api/settings', {
      method: 'PUT',
      body: { activeCurrency: nextCur },
      localMutator: (s) => { s.settings.activeCurrency = nextCur; return { ok: true }; }
    });
    if (res.ok) showToast(`Switched pricing focus to ${nextCur === 'INR' ? 'India (₹ INR)' : 'Global ($ USD)'}.`, 'success');
    return;
  }

  if (e.target.closest('#btn-open-install-modal')) {
    openModal('install-modal');
    return;
  }

  if (e.target.closest('#btn-trigger-pwa-install')) {
    if (ui.deferredInstallPrompt) {
      ui.deferredInstallPrompt.prompt();
      await ui.deferredInstallPrompt.userChoice;
      ui.deferredInstallPrompt = null;
      showToast('Install prompt launched!', 'success');
    } else {
      showToast('Use your browser menu → "Add to Home Screen" or "Install App".', 'info');
    }
    return;
  }

  if (e.target.closest('#confirm-modal-ok')) {
    closeModal('confirm-modal');
    if (typeof ui.confirmAction === 'function') {
      const fn = ui.confirmAction;
      ui.confirmAction = null;
      await fn();
    }
    return;
  }

  const actionEl = e.target.closest('[data-action]');
  if (!actionEl) return;
  const action = actionEl.dataset.action;

  switch (action) {
    case 'copy-text':
      await copyToClipboard(actionEl.dataset.copy, actionEl.dataset.label || 'Text');
      break;

    case 'copy-pricing-menu': {
      const menu = buildWhatsappPricingMenu(appState.plans, appState.settings.activeCurrency, appState.settings);
      await copyToClipboard(menu, `${appState.settings.activeCurrency} Pricing Menu`);
      break;
    }

    case 'filter-leads':
      ui.leadFilter = actionEl.dataset.filter;
      renderApp();
      break;

    case 'rotate-pitch': {
      const id = actionEl.dataset.leadId;
      ui.pitchVariants[id] = (ui.pitchVariants[id] || 0) + 1;
      renderApp();
      showToast('Generated fresh spintax pitch variant.', 'info');
      break;
    }

    case 'quick-sample': {
      const id = actionEl.dataset.leadId;
      const lead = appState.leads.find((l) => l.id === id);
      if (!lead) return;
      const res = await apiFetch('/api/ai/sample', { method: 'POST', body: { leadId: id } });
      const sampleText = res?.sample?.sampleText ||
        `FREE Mini-Sample for ${lead.name} (${lead.niche}):\n1. Desc: "${lead.name} signature ${lead.niche} — clean quality, fast dispatch. Order today."\n2. Hook: "Stop scrolling if your ${lead.niche} still looks average."`;
      await copyToClipboard(sampleText, `Free Sample for ${lead.name}`);
      break;
    }

    case 'mark-sent': {
      const id = actionEl.dataset.leadId;
      const res = await syncCall(`/api/leads/${encodeURIComponent(id)}`, {
        method: 'PUT',
        body: { status: 'Sent', stage: 2 },
        localMutator: (s) => {
          const l = s.leads.find((x) => x.id === id);
          if (l) { l.status = 'Sent'; l.stage = 2; }
          return { ok: true };
        }
      });
      if (res.ok) showToast('Lead marked as Sent.', 'success');
      break;
    }

    case 'delete-lead': {
      const id = actionEl.dataset.leadId;
      const res = await syncCall(`/api/leads/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        body: null,
        localMutator: (s) => { s.leads = s.leads.filter((x) => x.id !== id); return { ok: true }; }
      });
      if (res.ok) showToast('Lead removed from queue.', 'info');
      break;
    }

    case 'open-coach': {
      const id = actionEl.dataset.leadId;
      const lead = appState.leads.find((l) => l.id === id);
      if (!lead) return;
      ui.activeCoachLeadId = id;
      ui.coachPlanId = lead.planId;
      ui.coachLanguage = lead.language || (lead.currency === 'INR' ? 'hinglish' : 'english_us');
      ui.coachClientReply = lead.lastClientReply || '';
      ui.coachResult = lead.lastAiReply
        ? { source: 'saved', intent: 'saved', stage: lead.stage, wordCount: lead.lastAiReply.split(/\s+/).length, reply: lead.lastAiReply, nextAction: 'Send or regenerate.' }
        : null;
      openModal('coach-modal');
      renderApp();
      break;
    }

    case 'coach-chip': {
      ui.coachClientReply = actionEl.dataset.chipText || '';
      const ta = document.getElementById('coach-client-reply');
      if (ta) ta.value = ui.coachClientReply;
      await triggerCoachGeneration();
      break;
    }

    case 'generate-coach': {
      const ta = document.getElementById('coach-client-reply');
      if (ta) ui.coachClientReply = ta.value;
      await triggerCoachGeneration();
      break;
    }

    case 'deal-won': {
      const id = actionEl.dataset.leadId;
      const lead = appState.leads.find((l) => l.id === id);
      if (!lead) return;
      const planId = ui.activeCoachLeadId === id && ui.coachPlanId ? ui.coachPlanId : lead.planId;
      const res = await syncCall('/api/crm/deal-won', {
        method: 'POST',
        body: { leadId: id, planId },
        localMutator: (s) => {
          const l = s.leads.find((x) => x.id === id);
          if (!l) return { ok: false, error: 'Lead not found' };
          l.planId = planId;
          return localDealWon(s, l);
        }
      });
      if (res.ok) {
        closeModal('coach-modal');
        showToast(
          res.deduplicated
            ? `Updated existing CRM record for ${lead.name} (zero duplicates ✓).`
            : `🏆 Deal Won! ${lead.name} pushed directly to CRM & Payment Ledger.`,
          'success'
        );
      }
      break;
    }

    /* --- Dedicated Agent #7 Service Fulfillment Studio --- */
    case 'open-fulfillment': {
      const cid = actionEl.dataset.clientId || null;
      ui.fulfillmentClientId = cid || null;
      const client = cid ? appState.crmClients.find((c) => c.id === cid) : null;
      ui.fulfillmentDraft = client
        ? {
            clientName: client.name,
            niche: client.niche || 'D2C Brand',
            clientBrief: client.clientBrief || '',
            planId: client.planId,
            language: client.market === 'UK' ? 'english_uk' : client.currency === 'USD' ? 'english_us' : 'hinglish'
          }
        : {};
      ui.fulfillmentResult = client?.deliveryPackage ? { package: client.deliveryPackage, markdown: '' } : null;
      openModal('fulfillment-modal');
      renderApp();
      break;
    }

    case 'copy-fulfillment-pack': {
      const client = ui.fulfillmentClientId ? appState.crmClients.find((c) => c.id === ui.fulfillmentClientId) : null;
      const pkg = ui.fulfillmentResult?.package || client?.deliveryPackage;
      if (!pkg) return;
      const text = ui.fulfillmentResult?.markdown || formatPkgQuick(pkg);
      await copyToClipboard(text, `${pkg.clientName} Service Delivery Pack`);
      break;
    }

    case 'download-fulfillment-pack': {
      const client = ui.fulfillmentClientId ? appState.crmClients.find((c) => c.id === ui.fulfillmentClientId) : null;
      const pkg = ui.fulfillmentResult?.package || client?.deliveryPackage;
      if (!pkg) return;
      const text = ui.fulfillmentResult?.markdown || formatPkgQuick(pkg);
      const slug = String(pkg.clientName || 'client').toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'client';
      downloadTextFile(`${slug}-content-studio-services.md`, text, 'text/markdown;charset=utf-8');
      showToast('Downloaded ready-to-deliver client services (.md).', 'success');
      break;
    }

    case 'mark-delivered-100': {
      const cid = actionEl.dataset.clientId;
      await syncCall(`/api/crm/${encodeURIComponent(cid)}`, {
        method: 'PUT',
        body: { progress: 100 },
        localMutator: (s) => {
          const c = s.crmClients.find((x) => x.id === cid);
          if (c) c.progress = 100;
          return { ok: true };
        }
      });
      showToast('Marked 100% Delivered — ready for final 50% balance & review request!', 'success');
      break;
    }

    /* --- 2-Layer Strategy & Execution Agents --- */
    case 'broadcast-directive': {
      const marketEl = document.getElementById('broadcast-market-select');
      const focusMarket = marketEl ? marketEl.value : 'ALL';
      const res = await syncCall('/api/agents/broadcast', {
        method: 'POST',
        body: { focusMarket },
        localMutator: (s) => {
          const nextV = safeNumber(s.strategyDirective?.version, 1) + 1;
          const nextId = `DIR-${String(nextV).padStart(3, '0')}`;
          s.strategyDirective.version = nextV;
          s.strategyDirective.id = nextId;
          s.strategyDirective.updatedAt = new Date().toISOString();
          for (const a of s.executionAgents) a.syncedDirectiveId = nextId;
          return { ok: true, directive: s.strategyDirective };
        }
      });
      if (res.ok) showToast(`Broadcasted ${appState.strategyDirective.id} to all 7 independent execution agents!`, 'success');
      break;
    }

    case 'run-agent': {
      const aid = actionEl.dataset.agentId;
      await syncCall(`/api/agents/${encodeURIComponent(aid)}/run`, {
        method: 'POST',
        body: {},
        localMutator: (s) => {
          const a = s.executionAgents.find((x) => x.id === aid);
          if (a) { a.runsToday += 1; a.syncedDirectiveId = s.strategyDirective.id; }
          return { ok: true };
        }
      });
      showToast('Execution agent step completed (synced with latest directive).', 'success');
      break;
    }

    case 'toggle-agent': {
      const aid = actionEl.dataset.agentId;
      await syncCall(`/api/agents/${encodeURIComponent(aid)}/toggle`, {
        method: 'PUT',
        body: {},
        localMutator: (s) => {
          const a = s.executionAgents.find((x) => x.id === aid);
          if (a) a.status = a.status === 'ACTIVE' ? 'PAUSED' : 'ACTIVE';
          return { ok: true };
        }
      });
      break;
    }

    case 'launch-hunt': {
      const huntId = actionEl.dataset.huntId || 'ALL';
      const res = await syncCall('/api/hunts/launch', {
        method: 'POST',
        body: { huntId },
        localMutator: (s) => {
          const targets = huntId === 'ALL' ? s.parallelHunts : s.parallelHunts.filter((h) => h.id === huntId);
          for (const h of targets) {
            h.leadsFound += 1;
            const p = findPlanOrFocus(s.plans, h.targetPlanId, h.currency);
            s.leads.unshift({
              id: `lead-h-${Date.now()}-${h.leadsFound}`,
              name: `${h.country} Boutique #${h.leadsFound}`,
              niche: h.niche,
              channel: h.country === 'IN' ? 'Instagram Cold DM' : 'LinkedIn Cold DM',
              handle: `@${h.country.toLowerCase()}brand_${h.leadsFound}`,
              email: '',
              market: h.country,
              currency: h.currency,
              language: h.language,
              britishEnglish: h.britishEnglish,
              planId: p.id,
              status: 'Pending',
              stage: 1,
              lastClientReply: '',
              lastAiReply: '',
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString()
            });
          }
          return { ok: true };
        }
      });
      if (res.ok) showToast('Parallel Lead Hunt added fresh leads into Manual Queue!', 'success');
      break;
    }

    case 'calc-rate':
      ui.calcConvPct = safeNumber(actionEl.dataset.rate, 2.5);
      renderApp();
      break;

    case 'delete-review': {
      const rid = actionEl.dataset.reviewId;
      await syncCall(`/api/reviews/${encodeURIComponent(rid)}`, {
        method: 'DELETE',
        body: null,
        localMutator: (s) => { s.reviews = s.reviews.filter((r) => r.id !== rid); return { ok: true }; }
      });
      showToast('Review removed.', 'info');
      break;
    }

    /* --- Multi-Inbox Auto-Failover --- */
    case 'fire-email-batch':
    case 'fire-email-error-test': {
      const isErrTest = action === 'fire-email-error-test';
      const batchSize = isErrTest ? 3 : safeNumber(ui.emailBatchSize, 6);
      const res = await syncCall('/api/email/send-batch', {
        method: 'POST',
        body: { batchSize, simulateFailureOnFirstInbox: isErrTest },
        localMutator: (s) => {
          let failovers = 0;
          let sent = 0;
          for (let i = 0; i < batchSize; i += 1) {
            localNormalizeInboxes(s.inboxes);
            const cur = s.inboxes.find((x) => x.status === 'SENDING NOW');
            if (!cur) break;
            if (isErrTest && i === 0) {
              cur.consecutiveFailures = 3;
              cur.status = 'CIRCUIT OPEN';
              localNormalizeInboxes(s.inboxes);
              const next = s.inboxes.find((x) => x.status === 'SENDING NOW');
              s.emailFailoverLog.unshift({ at: new Date().toISOString(), event: 'TRANSPORT_FAILOVER', detail: `${cur.label} tripped circuit -> switched to ${next?.label || 'queue'}.` });
              failovers += 1;
              continue;
            }
            cur.sentToday += 1;
            sent += 1;
            if (cur.sentToday >= cur.dailyCap) {
              cur.status = 'CAP HIT · COOLDOWN';
              localNormalizeInboxes(s.inboxes);
              const next = s.inboxes.find((x) => x.status === 'SENDING NOW');
              s.emailFailoverLog.unshift({ at: new Date().toISOString(), event: 'CAP_HIT_AUTO_FAILOVER', detail: `${cur.label} hit cap (${cur.sentToday}/${cur.dailyCap}) -> auto-switched to ${next?.label || 'standby'}.` });
              failovers += 1;
            }
          }
          return { ok: true, report: { sentCount: sent, failoverCount: failovers } };
        }
      });
      if (res.ok) {
        const rep = res.report || {};
        showToast(`Dispatched ${rep.sentCount ?? batchSize} unique spintax emails (${rep.failoverCount ?? 0} auto-failover event(s)).`, 'success');
      }
      break;
    }

    case 'reset-inbox-caps': {
      const res = await syncCall('/api/email/reset-caps', {
        method: 'POST',
        body: {},
        localMutator: (s) => {
          for (const ib of s.inboxes) { ib.sentToday = 0; ib.consecutiveFailures = 0; }
          localNormalizeInboxes(s.inboxes);
          return { ok: true };
        }
      });
      if (res.ok) showToast('All inbox daily send counters reset to 0.', 'success');
      break;
    }

    case 'auto-heal-email': {
      const res = await syncCall('/api/email/auto-heal', {
        method: 'POST',
        body: {},
        localMutator: (s) => {
          for (const ib of s.inboxes) { ib.consecutiveFailures = 0; ib.health = Math.max(ib.health, 92); }
          s.stalledEmailQueue = [];
          localNormalizeInboxes(s.inboxes);
          return { ok: true };
        }
      });
      if (res.ok) showToast('Auto-heal complete: tripped circuits & parked leads recovered.', 'success');
      break;
    }

    /* --- CRM Actions --- */
    case 'crm-toggle-advance': {
      const id = actionEl.dataset.crmId;
      const client = appState.crmClients.find((c) => c.id === id);
      if (!client) return;
      await syncCall(`/api/crm/${encodeURIComponent(id)}`, {
        method: 'PUT',
        body: { advancePaid: !client.advancePaid },
        localMutator: (s) => { const c = s.crmClients.find((x) => x.id === id); if (c) c.advancePaid = !c.advancePaid; return { ok: true }; }
      });
      break;
    }

    case 'crm-toggle-final': {
      const id = actionEl.dataset.crmId;
      const client = appState.crmClients.find((c) => c.id === id);
      if (!client) return;
      await syncCall(`/api/crm/${encodeURIComponent(id)}`, {
        method: 'PUT',
        body: { finalPaid: !client.finalPaid },
        localMutator: (s) => { const c = s.crmClients.find((x) => x.id === id); if (c) c.finalPaid = !c.finalPaid; return { ok: true }; }
      });
      break;
    }

    case 'delete-crm': {
      const id = actionEl.dataset.crmId;
      const res = await syncCall(`/api/crm/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        body: null,
        localMutator: (s) => { s.crmClients = s.crmClients.filter((x) => x.id !== id); return { ok: true }; }
      });
      if (res.ok) showToast('CRM client removed.', 'info');
      break;
    }

    case 'export-csv': {
      const csv = exportCrmCsvString(appState.crmClients);
      downloadTextFile('content-studio-crm-ledger.csv', csv, 'text/csv;charset=utf-8');
      showToast('Exported CRM & Payment Ledger CSV.', 'success');
      break;
    }

    /* --- Reels & Ads Actions --- */
    case 'set-reels-budget-preset': {
      const inp = document.getElementById('reels-budget-input');
      if (inp) inp.value = actionEl.dataset.budget;
      break;
    }

    case 'lock-reels': {
      const res = await syncCall('/api/reels/approve', {
        method: 'POST',
        body: { approved: false },
        localMutator: (s) => { s.reelsGrowth.approved = false; return { ok: true }; }
      });
      if (res.ok) showToast('AI Reels & Ads re-locked to STANDBY.', 'warning');
      break;
    }

    case 'queue-reel': {
      const platform = actionEl.dataset.platform;
      const videoId = actionEl.dataset.videoId;
      const res = await syncCall('/api/reels/queue', {
        method: 'POST',
        body: { platform, videoId },
        localMutator: (s) => localQueueReel(s, platform, videoId)
      });
      if (res.ok) showToast(`Queued ${videoId} on ${platform === 'youtube_shorts' ? 'YouTube Shorts' : 'Instagram Reels'}!`, 'success');
      break;
    }

    case 'promote-reel': {
      const videoId = actionEl.dataset.videoId;
      const res = await syncCall('/api/reels/promote', {
        method: 'POST',
        body: { videoId },
        localMutator: (s) => {
          if (!s.reelsGrowth.approved) return { ok: false, error: 'Locked in standby.' };
          const r = s.reelsGrowth.reelsCatalog.find((x) => x.videoId === videoId);
          if (!r) return { ok: false, error: 'Reel not found.' };
          const pct = r.comments > 0 ? (r.dmsTriggered * 100) / r.comments : 0;
          if (pct < 10) return { ok: false, error: `Blocked: Comment-to-DM is ${pct.toFixed(1)}% (< 10% required).` };
          r.promoted = true;
          return { ok: true };
        }
      });
      if (res.ok) showToast(`Promoted winning reel ${videoId} with Paid Ads!`, 'success');
      break;
    }

    /* --- Plans Actions --- */
    case 'set-focus-plan': {
      const pid = actionEl.dataset.planId;
      const res = await syncCall(`/api/plans/${encodeURIComponent(pid)}/focus`, {
        method: 'POST',
        body: {},
        localMutator: (s) => {
          const target = s.plans.find((p) => p.id === pid);
          if (target) {
            for (const p of s.plans) {
              if (p.currency === target.currency) p.isFocus = p.id === target.id;
            }
          }
          return { ok: true };
        }
      });
      if (res.ok) showToast('Updated Default Focus Plan (★) across all modules!', 'success');
      break;
    }

    case 'delete-plan': {
      const pid = actionEl.dataset.planId;
      const res = await syncCall(`/api/plans/${encodeURIComponent(pid)}`, {
        method: 'DELETE',
        body: null,
        localMutator: (s) => {
          const target = s.plans.find((p) => p.id === pid);
          if (!target) return { ok: false, error: 'Plan not found' };
          if (s.plans.filter((p) => p.currency === target.currency).length <= 1) {
            return { ok: false, error: 'At least one plan must remain.' };
          }
          s.plans = s.plans.filter((p) => p.id !== pid);
          return { ok: true };
        }
      });
      if (res.ok) showToast('Plan deleted.', 'info');
      break;
    }

    /* --- App & Settings Actions --- */
    case 'open-install-modal':
      openModal('install-modal');
      break;

    case 'clear-gemini-key':
      safeStorageRemove(STORAGE_KEY_GEMINI);
      renderApp();
      showToast('Gemini API key cleared from browser. Zero-cost engine remains active.', 'info');
      break;

    case 'export-json-backup':
      downloadTextFile('content-studio-backup.json', JSON.stringify(appState, null, 2), 'application/json');
      showToast('Downloaded full workspace JSON backup.', 'success');
      break;

    case 'delete-inbox': {
      const id = actionEl.dataset.inboxId;
      const res = await syncCall(`/api/email/inboxes/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        body: null,
        localMutator: (s) => {
          if (s.inboxes.length <= 1) return { ok: false, error: 'At least one sending inbox must remain.' };
          s.inboxes = s.inboxes.filter((x) => x.id !== id);
          localNormalizeInboxes(s.inboxes);
          return { ok: true };
        }
      });
      if (res.ok) showToast('Inbox removed from rotation pool.', 'info');
      break;
    }

    case 'confirm-clear-demo':
      openConfirmModal(
        'Clear all starter demo leads, [SAMPLE] CRM entries, [SAMPLE] reviews, demo reels, and demo counters? Your Plans, Settings (UPI/FX), and any real clients you added will stay safe.',
        async () => {
          const res = await syncCall('/api/state/clear-demo', {
            method: 'POST',
            body: {},
            localMutator: (s) => {
              const nowIso = new Date().toISOString();
              s.leads = (s.leads || []).filter((l) => !l.isSample && !/^lead-10[1-5]$/.test(l.id));
              s.crmClients = (s.crmClients || []).filter((c) => !c.isSample);
              s.reviews = (s.reviews || []).filter((r) => !r.isSample);
              for (const ib of s.inboxes || []) {
                ib.sentToday = 0;
                ib.consecutiveFailures = 0;
                ib.cooldownUntil = null;
                ib.lastError = '';
                ib.health = 100;
              }
              localNormalizeInboxes(s.inboxes || []);
              s.stalledEmailQueue = [];
              s.webhookEvents = [];
              s.emailFailoverLog = [{ at: nowIso, event: 'CLEAN_LIVE_READY', detail: 'Demo data cleared. Ready for live production outreach.' }];
              for (const a of s.executionAgents || []) a.runsToday = 0;
              for (const h of s.parallelHunts || []) h.leadsFound = 0;
              if (s.reelsGrowth) {
                s.reelsGrowth.approved = false;
                s.reelsGrowth.youtubePostedRegistry = [];
                s.reelsGrowth.instagramPostHistory = [];
                s.reelsGrowth.reelsCatalog = [];
                s.reelsGrowth.activityLog = [{ at: nowIso, level: 'info', message: 'Demo reels cleared. Module remains LOCKED until budget approved.' }];
              }
              return { ok: true, state: s };
            }
          });
          if (res.ok) showToast('🧹 All demo data cleared! Workspace is clean & ready for live clients.', 'success');
        }
      );
      break;

    case 'confirm-reset-state':
      openConfirmModal('Restore starter demo leads, sample CRM entries, plans, and logs?', async () => {
        const res = await syncCall('/api/state/reset', {
          method: 'POST',
          body: {},
          localMutator: () => {
            appState = createLocalSeedState();
            return { ok: true, state: appState };
          }
        });
        if (res.ok) showToast('Workspace restored to starter demo defaults.', 'success');
      });
      break;

    default:
      break;
  }
}

function localQueueReel(state, platform, videoId, title = '') {
  const rg = state.reelsGrowth;
  if (!rg.approved) return { ok: false, error: 'AI Reels & Ads is LOCKED in Standby. Approve budget first.' };
  const entry = rg.reelsCatalog.find((r) => r.videoId === videoId);
  const resolvedTitle = title || entry?.title || videoId;

  if (platform === 'youtube_shorts') {
    if (rg.youtubePostedRegistry.some((x) => x.videoId.toLowerCase() === videoId.toLowerCase())) {
      return { ok: false, error: `BLOCKED: ${videoId} was already posted on YouTube Shorts (100% unique only).` };
    }
    const now = new Date().toISOString();
    rg.youtubePostedRegistry.unshift({ videoId, contentHash: `hash-${videoId.toLowerCase()}`, title: resolvedTitle, postedAt: now });
    if (entry) entry.ytPosted = true;
    rg.activityLog.unshift({ at: now, level: 'success', message: `Posted unique YouTube Short ${videoId}.` });
    return { ok: true };
  }
  const prev = rg.instagramPostHistory.find((x) => x.videoId.toLowerCase() === videoId.toLowerCase());
  if (prev) {
    const days = (Date.now() - new Date(prev.postedAt).getTime()) / (86400 * 1000);
    if (days < rg.igCooldownDays) {
      return { ok: false, error: `Instagram cooldown active for ${videoId}: ${Math.ceil(rg.igCooldownDays - days)} day(s) left.` };
    }
  }
  const now = new Date().toISOString();
  rg.instagramPostHistory.unshift({ videoId, title: resolvedTitle, postedAt: now });
  if (entry) entry.lastIgPostedAt = now;
  rg.activityLog.unshift({ at: now, level: 'success', message: `Queued Instagram Reel ${videoId}.` });
  return { ok: true };
}

function formatPkgQuick(pkg) {
  return [
    `# ${pkg.clientName} — Content Studio Delivery Package`,
    `Plan: ${pkg.planName} | Language: ${pkg.language} | Directive: ${pkg.directiveId}`,
    '', '## Product Descriptions', ...pkg.deliverables.descriptions.map((d, i) => `${i + 1}. ${d}`),
    '', '## Viral Captions & Hooks', ...pkg.deliverables.captionsAndHooks.map((c, i) => `${i + 1}. ${c}`),
    '', '## WhatsApp / DM Sales Scripts', ...pkg.deliverables.salesScripts.map((s, i) => `${i + 1}. ${s}`),
    '', '## FREE Hashtags', pkg.deliverables.hashtags.join(' '),
    '', '## FREE CTA Sheet', ...pkg.deliverables.ctaSheet.map((c) => `- ${c}`)
  ].join('\n');
}

async function triggerCoachGeneration() {
  const lead = appState.leads.find((l) => l.id === ui.activeCoachLeadId);
  if (!lead) return;
  ui.coachLoading = true;
  renderApp();

  const res = await apiFetch('/api/ai/coach', {
    method: 'POST',
    includeGeminiKey: true,
    body: {
      leadId: lead.id,
      planId: ui.coachPlanId || lead.planId,
      language: ui.coachLanguage || lead.language,
      clientReply: ui.coachClientReply || ''
    }
  });

  ui.coachLoading = false;
  if (!res.offline && res.ok) {
    appState = res.state;
    ui.coachResult = res.coach;
    persistLocalMirror();
  } else {
    ui.offlineMode = true;
    ui.coachResult = runLocalCoachFallback({
      state: appState,
      lead,
      clientReply: ui.coachClientReply,
      planId: ui.coachPlanId,
      language: ui.coachLanguage
    });
    lead.lastClientReply = ui.coachClientReply;
    lead.lastAiReply = ui.coachResult.reply;
    lead.stage = ui.coachResult.stage;
    if (lead.status === 'Pending' || lead.status === 'Sent') lead.status = 'Negotiating';
    persistLocalMirror();
  }
  renderApp();
}

async function handleChange(e) {
  const el = e.target;
  const action = el.dataset.action;
  if (!action) return;

  switch (action) {
    case 'change-lead-plan': {
      const id = el.dataset.leadId;
      const planId = el.value;
      const res = await syncCall(`/api/leads/${encodeURIComponent(id)}`, {
        method: 'PUT',
        body: { planId },
        localMutator: (s) => {
          const l = s.leads.find((x) => x.id === id);
          const p = s.plans.find((x) => x.id === planId);
          if (l && p) { l.planId = p.id; l.currency = p.currency; }
          return { ok: true };
        }
      });
      if (res.ok) showToast('Updated target plan & pitch for lead.', 'success');
      break;
    }

    case 'coach-plan-change':
      ui.coachPlanId = el.value;
      break;

    case 'coach-lang-change':
      ui.coachLanguage = el.value;
      break;

    case 'set-batch-size':
      ui.emailBatchSize = safeNumber(el.value, 6, { min: 1, max: 60 });
      renderApp();
      break;

    case 'update-inbox-email': {
      const id = el.dataset.inboxId;
      const email = String(el.value || '').trim();
      if (!isValidEmail(email)) {
        showToast('Please enter a valid sender email address.', 'error');
        renderApp();
        return;
      }
      const res = await syncCall(`/api/email/inboxes/${encodeURIComponent(id)}`, {
        method: 'PUT',
        body: { email },
        localMutator: (s) => {
          const ib = s.inboxes.find((x) => x.id === id);
          if (ib) ib.email = email;
          return { ok: true };
        }
      });
      if (res.ok) showToast(`Updated sender inbox email to ${email}.`, 'success');
      break;
    }

    case 'update-inbox-cap': {
      const id = el.dataset.inboxId;
      const dailyCap = safeNumber(el.value, 15, { min: 1, max: 100 });
      const res = await syncCall(`/api/email/inboxes/${encodeURIComponent(id)}`, {
        method: 'PUT',
        body: { dailyCap },
        localMutator: (s) => {
          const ib = s.inboxes.find((x) => x.id === id);
          if (ib) ib.dailyCap = dailyCap;
          localNormalizeInboxes(s.inboxes);
          return { ok: true };
        }
      });
      if (dailyCap > 50 || res?.warning) {
        showToast(`Warning: Daily cap ${dailyCap} is above the safe cold-email ceiling (50/day).`, 'warning');
      }
      break;
    }

    case 'crm-change-plan': {
      const id = el.dataset.crmId;
      const planId = el.value;
      await syncCall(`/api/crm/${encodeURIComponent(id)}`, {
        method: 'PUT',
        body: { planId },
        localMutator: (s) => {
          const c = s.crmClients.find((x) => x.id === id);
          const p = s.plans.find((x) => x.id === planId);
          if (c && p) { c.planId = p.id; c.planName = p.name; c.price = p.price; c.currency = p.currency; c.deliverables = `${p.deliverables} + ${p.bonus}`; }
          return { ok: true };
        }
      });
      showToast('CRM client plan updated.', 'success');
      break;
    }

    case 'crm-progress': {
      const id = el.dataset.crmId;
      const progress = safeNumber(el.value, 0, { min: 0, max: 100 });
      await syncCall(`/api/crm/${encodeURIComponent(id)}`, {
        method: 'PUT',
        body: { progress },
        localMutator: (s) => { const c = s.crmClients.find((x) => x.id === id); if (c) c.progress = progress; return { ok: true }; }
      });
      break;
    }

    case 'calc-input':
      ui[el.dataset.field] = safeNumber(el.value, 20, { min: 1, max: 500 });
      renderApp();
      break;

    default:
      break;
  }
}

async function handleSubmit(e) {
  const form = e.target;
  if (!form || form.tagName !== 'FORM') return;
  e.preventDefault();
  const fd = new FormData(form);
  const data = Object.fromEntries(fd.entries());

  if (form.id === 'form-add-lead') {
    const name = String(data.name || '').trim();
    const handle = String(data.handle || '').trim();
    if (!name || !handle) {
      showToast('Please enter both Client Name and Handle / Phone ID.', 'error');
      return;
    }
    const res = await syncCall('/api/leads', {
      method: 'POST',
      body: data,
      localMutator: (s) => {
        if (s.leads.some((l) => normalizeHandle(l.handle) === normalizeHandle(handle))) {
          return { ok: false, error: `Lead "${handle}" already exists in queue.` };
        }
        const cur = data.market === 'IN' ? 'INR' : 'USD';
        const p = findPlanOrFocus(s.plans, data.planId, cur);
        s.leads.unshift({
          id: `lead-${Date.now()}`,
          name,
          niche: String(data.niche || 'D2C Brand').trim(),
          channel: data.channel || 'Instagram Cold DM',
          handle,
          email: '',
          market: data.market || 'IN',
          currency: cur,
          language: data.market === 'IN' ? 'hinglish' : data.market === 'UK' ? 'english_uk' : 'english_us',
          britishEnglish: data.market === 'UK',
          planId: p.id,
          status: 'Pending',
          stage: 1,
          lastClientReply: '',
          lastAiReply: '',
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString()
        });
        return { ok: true };
      }
    });
    if (res.ok) showToast(`Added ${name} to Manual Outreach Queue.`, 'success');
    return;
  }

  if (form.id === 'form-fulfill-services') {
    const clientName = String(data.clientName || '').trim();
    const clientBrief = String(data.clientBrief || '').trim();
    if (!clientName || !clientBrief) {
      showToast('Please enter both Client Name and Customer Description / Brief.', 'error');
      return;
    }
    ui.fulfillmentDraft = { ...data };
    ui.fulfillmentLoading = true;
    renderApp();

    const res = await apiFetch('/api/agents/fulfill', {
      method: 'POST',
      includeGeminiKey: true,
      timeoutMs: 20000,
      body: {
        clientId: ui.fulfillmentClientId,
        clientName,
        niche: data.niche,
        clientBrief,
        targetAudience: data.targetAudience,
        tone: data.tone,
        planId: data.planId,
        language: data.language,
        britishEnglish: data.language === 'english_uk'
      }
    });

    ui.fulfillmentLoading = false;
    if (!res.offline && res.ok) {
      appState = res.state;
      ui.fulfillmentResult = { package: res.package, markdown: res.markdown };
      persistLocalMirror();
      showToast(`Agent #7 generated complete service pack for ${clientName}!`, 'success');
    } else {
      ui.offlineMode = true;
      const localRes = runLocalFulfillmentFallback({
        state: appState,
        clientName,
        niche: data.niche,
        clientBrief,
        targetAudience: data.targetAudience,
        tone: data.tone,
        planId: data.planId,
        language: data.language,
        britishEnglish: data.language === 'english_uk'
      });
      ui.fulfillmentResult = localRes;
      if (ui.fulfillmentClientId) {
        const c = appState.crmClients.find((x) => x.id === ui.fulfillmentClientId);
        if (c) {
          c.clientBrief = clientBrief;
          c.deliveryPackage = localRes.package;
          c.progress = Math.max(safeNumber(c.progress, 0), 85);
        }
      }
      persistLocalMirror();
      showToast(`Agent #7 generated complete service pack for ${clientName} (local engine)!`, 'success');
    }
    renderApp();
    return;
  }

  if (form.id === 'form-add-inbox') {
    const email = String(data.email || '').trim();
    const dailyCap = safeNumber(data.dailyCap, 15, { min: 1, max: 100 });
    if (!isValidEmail(email)) {
      showToast('Please enter a valid sender email address.', 'error');
      return;
    }
    const res = await syncCall('/api/email/inboxes', {
      method: 'POST',
      body: { email, provider: data.provider, dailyCap },
      localMutator: (s) => {
        s.inboxes.push({
          id: `inbox-${Date.now()}`,
          label: `Inbox #${s.inboxes.length + 1}`,
          email,
          provider: data.provider,
          transport: 'https_gas_relay',
          dailyCap,
          sentToday: 0,
          health: 99,
          consecutiveFailures: 0,
          status: 'STANDBY QUEUE',
          cooldownUntil: null,
          lastError: ''
        });
        localNormalizeInboxes(s.inboxes);
        return { ok: true };
      }
    });
    if (res.ok) {
      showToast(dailyCap > 50 ? `Added ${email} (⚠ Cap > 50/day warning!)` : `Added ${email} to rotation pool.`, dailyCap > 50 ? 'warning' : 'success');
    }
    return;
  }

  if (form.id === 'form-sim-ig') {
    const res = await syncCall('/api/webhooks/simulate/instagram', { method: 'POST', body: data });
    if (res.ok) showToast(res.simulation?.triggered ? `IG Triggered (${res.simulation.keyword}) -> DM sent!` : res.simulation?.reason || 'Processed IG webhook.', 'success');
    return;
  }

  if (form.id === 'form-sim-wa') {
    const res = await syncCall('/api/webhooks/simulate/whatsapp', {
      method: 'POST',
      body: { phone: data.phone, optIn: data.optIn === 'true', within24hWindow: true }
    });
    if (res.ok) showToast('WhatsApp Opt-In service reply verified ✓', 'success');
    return;
  }

  if (form.id === 'form-sim-lead') {
    const res = await syncCall('/api/webhooks/simulate/new-lead', { method: 'POST', body: data });
    if (res.ok) showToast(`Lead captured via /webhook/new-lead -> Brochure reply ready!`, 'success');
    return;
  }

  if (form.id === 'form-sim-rzp') {
    const res = await syncCall('/api/webhooks/simulate/razorpay', { method: 'POST', body: { event: 'payment_link.paid', ...data } });
    if (res.ok) showToast(`Razorpay synced ${data.handle} (${data.paymentStage}) in CRM ✓`, 'success');
    return;
  }

  if (form.id === 'form-reels-approve') {
    const monthlyBudgetInr = safeNumber(data.monthlyBudgetInr, 7500);
    const igCooldownDays = safeNumber(data.igCooldownDays, 21, { min: 14, max: 30 });
    const res = await syncCall('/api/reels/approve', {
      method: 'POST',
      body: { approved: true, monthlyBudgetInr, igCooldownDays },
      localMutator: (s) => {
        if (monthlyBudgetInr < 1000) return { ok: false, error: 'Budget must be at least ₹1,000.' };
        s.reelsGrowth.approved = true;
        s.reelsGrowth.monthlyBudgetInr = monthlyBudgetInr;
        s.reelsGrowth.igCooldownDays = igCooldownDays;
        return { ok: true };
      }
    });
    if (res.ok) showToast(`AI Reels & Ads APPROVED with ₹${monthlyBudgetInr.toLocaleString('en-IN')}/mo budget!`, 'success');
    return;
  }

  if (form.id === 'form-new-reel') {
    const videoId = String(data.videoId || '').trim();
    const title = String(data.title || '').trim();
    if (!videoId || !title) {
      showToast('Enter both Video ID and Title.', 'error');
      return;
    }
    const res = await syncCall('/api/reels/queue', {
      method: 'POST',
      body: { platform: data.platform, videoId, title },
      localMutator: (s) => localQueueReel(s, data.platform, videoId, title)
    });
    if (res.ok) showToast(`Queued ${videoId} cleanly!`, 'success');
    return;
  }

  if (form.dataset.form === 'edit-plan') {
    const pid = form.dataset.planId;
    const price = safeNumber(data.price, -1);
    if (price <= 0 || !String(data.name || '').trim()) {
      showToast('Plan name and a positive price (> 0) are required.', 'error');
      return;
    }
    const res = await syncCall(`/api/plans/${encodeURIComponent(pid)}`, {
      method: 'PUT',
      body: {
        name: data.name,
        price,
        assetCount: safeNumber(data.assetCount, 20, { min: 1 }),
        deliverables: data.deliverables,
        bonus: data.bonus
      },
      localMutator: (s) => {
        const p = s.plans.find((x) => x.id === pid);
        if (p) {
          p.name = data.name.trim();
          p.price = price;
          p.assetCount = safeNumber(data.assetCount, 20, { min: 1 });
          p.deliverables = data.deliverables.trim();
          p.bonus = String(data.bonus || '').trim();
          for (const c of s.crmClients) {
            if (c.planId === p.id) { c.planName = p.name; c.price = p.price; c.deliverables = `${p.deliverables} + ${p.bonus}`; }
          }
        }
        return { ok: true };
      }
    });
    if (res.ok) showToast(`Saved ${data.name} — synced across Queue, AI Coach, CRM & Menu!`, 'success');
    return;
  }

  if (form.id === 'form-add-plan') {
    const price = safeNumber(data.price, -1);
    if (!String(data.name || '').trim() || price <= 0 || !String(data.deliverables || '').trim()) {
      showToast('Enter plan name, positive price (> 0), and deliverables.', 'error');
      return;
    }
    const res = await syncCall('/api/plans', {
      method: 'POST',
      body: { ...data, price, assetCount: safeNumber(data.assetCount, 30, { min: 1 }), isRetainer: /retainer|month/i.test(data.name) },
      localMutator: (s) => {
        s.plans.push({
          id: `plan-${Date.now()}`,
          currency: data.currency || 'INR',
          name: data.name.trim(),
          price,
          assetCount: safeNumber(data.assetCount, 30, { min: 1 }),
          deliverables: data.deliverables.trim(),
          bonus: String(data.bonus || 'FREE Hashtags').trim(),
          deliveryHours: 48,
          edgeNote: '+10% extra copy vs competitors',
          isFocus: false,
          isRetainer: /retainer|month/i.test(data.name)
        });
        return { ok: true };
      }
    });
    if (res.ok) showToast(`Added custom plan "${data.name}"!`, 'success');
    return;
  }

  if (form.id === 'form-add-review') {
    const res = await syncCall('/api/reviews', {
      method: 'POST',
      body: { clientName: data.clientName, rating: safeNumber(data.rating, 5, { min: 1, max: 5 }), quote: data.quote },
      localMutator: (s) => {
        if (!String(data.clientName || '').trim() || !String(data.quote || '').trim()) {
          return { ok: false, error: 'Client name and quote required.' };
        }
        s.reviews.unshift({ id: `rev-${Date.now()}`, clientName: data.clientName.trim(), market: 'IN', rating: safeNumber(data.rating, 5), quote: data.quote.trim(), isSample: false, createdAt: new Date().toISOString() });
        return { ok: true };
      }
    });
    if (res.ok) showToast('Saved verified client review!', 'success');
    return;
  }

  if (form.id === 'form-extract-email') {
    const url = String(data.url || '').trim();
    if (!url) return;
    const res = await apiFetch('/api/hunts/extract-email', { method: 'POST', body: { url } });
    if (!res.offline && res.ok) {
      ui.extractEmailResult = res.emails.length > 0
        ? `Found ${res.emails.length} public contact email(s): ${res.emails.join(', ')}`
        : `Checked ${res.url} safely — no public non-noreply email found.`;
    } else {
      ui.extractEmailResult = res.error || 'Could not inspect URL (SSRF guard or offline).';
    }
    renderApp();
    return;
  }

  if (form.id === 'form-settings') {
    await syncCall('/api/settings', {
      method: 'PUT',
      body: {
        agencyName: data.agencyName,
        upiId: data.upiId,
        razorpayLinkBase: data.razorpayLinkBase,
        fxUsdToInr: safeNumber(data.fxUsdToInr, 85, { min: 1, max: 500 }),
        dailyClientGoal: safeNumber(data.dailyClientGoal, 20, { min: 1, max: 200 }),
        weeklySprintGoal: safeNumber(data.weeklySprintGoal, 10, { min: 1, max: 100 })
      },
      localMutator: (s) => {
        s.settings.agencyName = data.agencyName || s.settings.agencyName;
        s.settings.upiId = data.upiId || s.settings.upiId;
        s.settings.razorpayLinkBase = data.razorpayLinkBase || s.settings.razorpayLinkBase;
        s.settings.fxUsdToInr = safeNumber(data.fxUsdToInr, 85, { min: 1, max: 500 });
        s.settings.dailyClientGoal = safeNumber(data.dailyClientGoal, 20, { min: 1, max: 200 });
        s.settings.weeklySprintGoal = safeNumber(data.weeklySprintGoal, 10, { min: 1, max: 100 });
        return { ok: true };
      }
    });
    showToast('Agency settings saved & synced.', 'success');
    return;
  }

  if (form.id === 'form-gemini-key') {
    const key = String(data.geminiKey || '').trim();
    if (key) {
      safeStorageSet(STORAGE_KEY_GEMINI, key);
      showToast('Gemini API key saved safely in browser localStorage only.', 'success');
    } else {
      safeStorageRemove(STORAGE_KEY_GEMINI);
      showToast('Gemini key cleared — zero-cost engine active.', 'info');
    }
    renderApp();
  }
}

/* --- Boot Sequence --- */
async function init() {
  document.addEventListener('click', handleClick);
  document.addEventListener('change', handleChange);
  document.addEventListener('submit', handleSubmit);

  // Close modals on Escape key or backdrop click
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      ['coach-modal', 'fulfillment-modal', 'install-modal', 'confirm-modal'].forEach(closeModal);
    }
  });
  document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) backdrop.hidden = true;
    });
  });

  // PWA beforeinstallprompt capture
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    ui.deferredInstallPrompt = e;
  });

  // Register Service Worker safely when over http(s)
  if ('serviceWorker' in navigator && window.location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }

  // Hydrate live backend state with instant local mirror fallback
  const res = await apiFetch('/api/state', { method: 'GET', timeoutMs: 7000 });
  if (!res.offline && res.ok && res.state) {
    appState = res.state;
    ui.offlineMode = false;
    persistLocalMirror();
  } else {
    appState = loadLocalMirror();
    ui.offlineMode = true;
  }
  renderApp();
}

init();
