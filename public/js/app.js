import {
  apiFetch,
  buildWhatsappPricingMenu,
  calculateClientFinancials,
  computeCrmKpis,
  createLocalSeedState,
  debounce,
  escapeHtml,
  exportCrmCsvString,
  findPlanOrFocus,
  formatMoney,
  isValidEmail,
  loadLocalApiKeys,
  loadLocalLayout,
  localClearDemoData,
  localLoadDemoData,
  normalizeHandle,
  normalizeLayoutConfig,
  runLocalCoachFallback,
  runLocalFulfillmentFallback,
  runLocalMasterAgentCommand,
  safeDivide,
  safeNumber,
  safeStorageGet,
  safeStorageRemove,
  safeStorageSet,
  saveLocalApiKeys,
  saveLocalLayout,
  SERVER_ONLY_SECRET_KEYS,
  STORAGE_KEY_GEMINI,
  STORAGE_KEY_GUIDE_HIDDEN,
  STORAGE_KEY_LAYOUT,
  STORAGE_KEY_NIGHT_MODE,
  STORAGE_KEY_STATE,
  STORAGE_KEY_THEME_ACCENT
} from './clientEngine.js';
import {
  buildAppsScriptSnippet,
  renderAnalyticsTab,
  renderApiTab,
  renderAppTab,
  renderCoachModalContent,
  renderCrmTab,
  renderFulfillmentModalContent,
  renderGlobalDetailModalContent,
  renderGlobalTab,
  renderManualTab,
  renderOutreachInspectorTab,
  renderPlansTab,
  renderReelsTab,
  renderRevenueUsageTab,
  renderSkeletonWorkspace,
  renderStatusRibbon,
  TAB_BACKDROPS
} from './renderViews.js';
import { initLiquid3DBackground, setLiquid3DTheme } from './liquid3dBackground.js';
import { PROCEDURAL_STUDIO_EMBLEM_DATA_URI } from './studioVisuals.js';

const ui = {
  activeTab: 'analytics',
  offlineMode: false,
  guideHidden: safeStorageGet(STORAGE_KEY_GUIDE_HIDDEN, '0') === '1',
  themeAccent: safeStorageGet(STORAGE_KEY_THEME_ACCENT, 'amber') || 'amber',
  nightMode: safeStorageGet(STORAGE_KEY_NIGHT_MODE, '1') !== '0',
  workspaceMarket: 'ALL',
  overviewRangeDays: 14,
  overviewChannel: 'ALL',
  searchLeads: '',
  searchCrm: '',
  searchOutbox: '',
  leadsPage: 1,
  leadsLimit: 20,
  crmPage: 1,
  crmLimit: 20,
  outboxPage: 1,
  outboxLimit: 20,
  inspectorSearch: '',
  inspectorMarket: 'ALL',
  inspectorStatus: 'ALL',
  inspectorWithSample: false,
  inspectorPage: 1,
  inspectorSelectedId: null,
  inspectorSelectedRecord: null,
  inspectorMobileOpen: false,
  inspectorData: null,
  detailModal: { open: false, entityType: '', entityId: '', detail: null, loading: false },
  healthData: null,
  backups: [],
  backupRunning: false,
  showAddLeadForm: false,
  serverIntegrations: {},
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
  confirmAction: null,
  voiceListening: false,
  voiceRecognition: null,
  dragWidgetId: null,
  testEmailLoading: false,
  lastTestEmailResult: null,
  liveHuntLoading: false,
  lastLiveHuntResult: null,
  marketWindow: null,
  paymentWarnings: {},
  lastHotLeadCount: null,
  aiChatHistory: [],
  packStudio: {
    draft: { tier: 'STARTER', marketMode: 'INDIA', languageStyle: 'hinglish' },
    previewLoading: false,
    preview: null,
    jobLaunching: false,
    activeJob: null,
    jobs: []
  }
};

let appState = null;
let lastRenderedTab = null;

function playHotLeadChime() {
  try {
    const AudioCtx = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, now);
    osc.frequency.setValueAtTime(1318.5, now + 0.09);
    gain.gain.setValueAtTime(0.05, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.25);
    setTimeout(() => { try { ctx.close(); } catch { /* ignore */ } }, 350);
  } catch {
    // Silent fallback when audio is blocked or unsupported
  }
}

function hydrateServerEnvelope(res, { chimeOnIncrease = true } = {}) {
  if (!res || typeof res !== 'object') return;
  if (res.integrations) ui.serverIntegrations = res.integrations;
  if (res.marketWindow) ui.marketWindow = res.marketWindow;
  if (res.paymentWarnings) ui.paymentWarnings = res.paymentWarnings;
  const nextHot = typeof res.hotLeadsCount === 'number'
    ? res.hotLeadsCount
    : (res.state?.leads || appState?.leads || []).filter((l) => l.isHotLead && l.status !== 'Closed Won').length;
  if (chimeOnIncrease && ui.lastHotLeadCount !== null && nextHot > ui.lastHotLeadCount) {
    playHotLeadChime();
  }
  ui.lastHotLeadCount = nextHot;
}

function showToast(message, type = 'info') {
  const stack = document.getElementById('toast-stack');
  if (!stack) return;
  const toast = document.createElement('div');
  toast.className = `toast is-${type}`;
  toast.textContent = String(message || '');
  stack.appendChild(toast);
  setTimeout(() => toast.remove(), 4000);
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
    showToast(`${label} copied!`, 'success');
  } catch {
    showToast('Copy blocked by browser — select text manually.', 'warning');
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
  if (appState) safeStorageSet(STORAGE_KEY_STATE, JSON.stringify(appState));
}

function loadLocalMirror() {
  const raw = safeStorageGet(STORAGE_KEY_STATE, null);
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.plans)) {
        parsed.layoutConfig = normalizeLayoutConfig(parsed.layoutConfig);
        return parsed;
      }
    } catch {
      // Fallback cleanly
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

function openClearDemoConfirm() {
  openConfirmModal(
    'Clear 100% of demo/sample records (isDemo: true) across Analytics, Leads, CRM, Reviews, and Reels? All genuine live leads, real CRM clients, plans, emails, and API keys stay 100% untouched.',
    async () => {
      const res = await syncCall('/api/state/clear-demo', {
        method: 'POST',
        body: {},
        localMutator: (s) => {
          localClearDemoData(s);
          return { ok: true, state: s };
        }
      });
      if (res.ok) showToast('🧹 All demo data cleared! Genuine live data preserved 100%.', 'success');
    }
  );
}

function jumpToSetupSection(sectionId) {
  ui.activeTab = 'app';
  renderApp();
  setTimeout(() => {
    const target = document.getElementById(sectionId);
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, 40);
}

async function persistLayoutChange(nextLayout, toastMsg = '') {
  const normalized = saveLocalLayout(nextLayout);
  appState.layoutConfig = normalized;
  persistLocalMirror();
  renderApp();
  if (toastMsg) showToast(toastMsg, 'success');

  // Best-effort sync to backend without disturbing local smoothness
  const res = await apiFetch('/api/layout', { method: 'PUT', body: normalized });
  if (!res.offline && res.ok && res.state?.layoutConfig) {
    appState.layoutConfig = normalizeLayoutConfig(res.state.layoutConfig);
    saveLocalLayout(appState.layoutConfig);
  }
}

function reorderWidgets(sourceId, targetId) {
  if (!sourceId || !targetId || sourceId === targetId) return;
  const layout = normalizeLayoutConfig(appState.layoutConfig);
  const fromIdx = layout.widgets.findIndex((w) => w.id === sourceId);
  const toIdx = layout.widgets.findIndex((w) => w.id === targetId);
  if (fromIdx < 0 || toIdx < 0 || fromIdx === toIdx) return;
  const [moved] = layout.widgets.splice(fromIdx, 1);
  layout.widgets.splice(toIdx, 0, moved);
  persistLayoutChange(layout, `Moved "${moved.title}" — layout saved ✓`);
}

function moveWidgetByDelta(widgetId, dir) {
  const layout = normalizeLayoutConfig(appState.layoutConfig);
  const idx = layout.widgets.findIndex((w) => w.id === widgetId);
  if (idx < 0) return;
  const nextIdx = dir === 'up' ? idx - 1 : idx + 1;
  if (nextIdx < 0 || nextIdx >= layout.widgets.length) return;
  const [moved] = layout.widgets.splice(idx, 1);
  layout.widgets.splice(nextIdx, 0, moved);
  persistLayoutChange(layout, `Reordered "${moved.title}" ✓`);
}

function renderAiChatDrawerBody() {
  const bodyEl = document.getElementById('ai-cmd-drawer-body');
  if (!bodyEl) return;
  if (!ui.aiChatHistory.length) {
    bodyEl.innerHTML = `<div class="ai-chat-msg is-ai"><div class="ai-chat-meta">MASTER AI CO-PILOT · READY</div>Mujhse kuch bhi poochiye ya command dijiye — live server errors &amp; exact fixes, koi setting kahan milegi, ya seedha Auto-Pilot / Inboxes / Plans / Mode control karein!</div>`;
    return;
  }
  bodyEl.innerHTML = ui.aiChatHistory.map((m) => {
    if (m.role === 'user') {
      return `<div class="ai-chat-msg is-user">${escapeHtml(m.text)}</div>`;
    }
    const chips = Array.isArray(m.actionsExecuted) && m.actionsExecuted.length > 0
      ? `<div class="btn-row mt-sm">${m.actionsExecuted.map((a) => `<span class="badge badge-green">✓ ${escapeHtml(a)}</span>`).join('')}</div>`
      : '';
    const srcLabel = m.source === 'live_gemini_agent'
      ? 'LIVE GEMINI CO-PILOT'
      : 'DIAGNOSTIC ENGINE';
    return `<div class="ai-chat-msg is-ai"><div class="ai-chat-meta">${srcLabel}</div><div>${escapeHtml(m.text || 'Done!')}</div>${chips}</div>`;
  }).join('');
  bodyEl.scrollTop = bodyEl.scrollHeight;
}

function showAiCommandDrawer({ title, userText = '', reply = '', actionsExecuted = [], source = 'local_diagnostic_engine' } = {}) {
  const drawer = document.getElementById('ai-cmd-drawer');
  const titleEl = document.getElementById('ai-cmd-drawer-title');
  if (!drawer) return;
  if (titleEl && title) {
    titleEl.textContent = title;
  } else if (titleEl) {
    titleEl.textContent = source === 'live_gemini_agent'
      ? '✦ Master AI Co-Pilot (Live Gemini · Full System Access)'
      : '✦ Master AI Co-Pilot · Diagnostics & Control';
  }
  if (userText) {
    ui.aiChatHistory.push({ role: 'user', text: userText });
  }
  if (reply) {
    ui.aiChatHistory.push({ role: 'ai', text: reply, actionsExecuted, source });
  }
  if (ui.aiChatHistory.length > 16) {
    ui.aiChatHistory = ui.aiChatHistory.slice(-16);
  }
  renderAiChatDrawerBody();
  drawer.hidden = false;
}

async function executeMasterAiCommand(rawText) {
  const command = String(rawText || '').trim();
  if (!command) {
    showAiCommandDrawer();
    return;
  }

  const inputEl = document.getElementById('input-master-ai-cmd');
  const sendBtn = document.getElementById('btn-ai-cmd-send');
  if (sendBtn) sendBtn.disabled = true;

  const historySnapshot = ui.aiChatHistory.slice(-8).map((m) => ({ role: m.role, text: m.text }));
  let result = null;
  const res = await apiFetch('/api/agent/command', {
    method: 'POST',
    includeGeminiKey: true,
    timeoutMs: 16000,
    body: { command, history: historySnapshot }
  });

  if (!res.offline && res.ok && res.state) {
    appState = res.state;
    hydrateServerEnvelope(res);
    if (appState.layoutConfig) saveLocalLayout(appState.layoutConfig);
    persistLocalMirror();
    result = res;
  } else {
    ui.offlineMode = true;
    result = runLocalMasterAgentCommand(command, appState);
    if (appState.layoutConfig) saveLocalLayout(appState.layoutConfig);
    persistLocalMirror();
  }

  if (sendBtn) sendBtn.disabled = false;
  if (inputEl) inputEl.value = '';

  const directives = result?.clientDirectives || {};
  if (directives.navigateTab) {
    ui.activeTab = directives.navigateTab;
  }
  renderApp();

  if (directives.scrollToSection) {
    setTimeout(() => {
      const target = document.getElementById(directives.scrollToSection);
      if (target) {
        if (target.tagName === 'DETAILS') target.open = true;
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }, 60);
  } else if (directives.navigateTab) {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  showAiCommandDrawer({
    userText: command,
    reply: result?.reply || 'Command executed.',
    actionsExecuted: result?.actionsExecuted || [],
    source: result?.source || 'local_diagnostic_engine'
  });

  if (directives.openConfirmClearDemo) {
    openClearDemoConfirm();
  } else if ((result?.actionsExecuted || []).length > 0) {
    showToast(result.actionsExecuted[0], 'success');
  }
}

function stopVoiceRecognition() {
  ui.voiceListening = false;
  const micBtn = document.getElementById('btn-ai-voice-mic');
  const box = document.getElementById('ai-voice-transcript');
  if (micBtn) micBtn.classList.remove('is-listening');
  if (box) box.hidden = true;
  if (ui.voiceRecognition) {
    try { ui.voiceRecognition.stop(); } catch { /* ignore */ }
    ui.voiceRecognition = null;
  }
}

function toggleVoiceCommand() {
  if (ui.voiceListening) {
    stopVoiceRecognition();
    return;
  }

  const SpeechRec = typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition);
  if (!SpeechRec) {
    showToast('Voice mic is unavailable in this browser — type your command in the AI bar (works 100% offline too!).', 'warning');
    const inp = document.getElementById('input-master-ai-cmd');
    if (inp) inp.focus();
    return;
  }

  try {
    const recognition = new SpeechRec();
    const langPref = appState?.settings?.defaultLanguage || 'hinglish';
    recognition.lang = langPref === 'english_uk' ? 'en-GB' : langPref === 'english_us' ? 'en-US' : 'en-IN';
    recognition.interimResults = true;
    recognition.continuous = false;
    recognition.maxAlternatives = 1;

    ui.voiceRecognition = recognition;
    ui.voiceListening = true;

    const micBtn = document.getElementById('btn-ai-voice-mic');
    const box = document.getElementById('ai-voice-transcript');
    const liveText = document.getElementById('ai-voice-live-text');
    if (micBtn) micBtn.classList.add('is-listening');
    if (box) box.hidden = false;
    if (liveText) liveText.textContent = 'Listening… speak in English or Hinglish';

    let finalTranscript = '';
    recognition.onresult = (event) => {
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const piece = event.results[i][0]?.transcript || '';
        if (event.results[i].isFinal) finalTranscript += piece;
        else interim += piece;
      }
      const preview = (finalTranscript || interim).trim();
      if (liveText && preview) liveText.textContent = `"${preview}"`;
      const inp = document.getElementById('input-master-ai-cmd');
      if (inp && preview) inp.value = preview;
    };

    recognition.onerror = (event) => {
      const code = event?.error || 'unavailable';
      stopVoiceRecognition();
      const friendly = code === 'not-allowed'
        ? 'Microphone permission denied — allow mic access or type your command below.'
        : code === 'no-speech'
          ? 'No speech detected — tap the mic again or type your command.'
          : 'Voice input unavailable — type your command directly in the AI bar.';
      showToast(friendly, 'warning');
    };

    recognition.onend = () => {
      const spoken = finalTranscript.trim();
      stopVoiceRecognition();
      if (spoken) executeMasterAiCommand(spoken);
    };

    recognition.start();
  } catch {
    stopVoiceRecognition();
    showToast('Voice mic could not start — type your command directly in the AI bar.', 'warning');
  }
}

function setMobileSidebarOpen(open) {
  const sidebar = document.getElementById('glass-sidebar');
  const backdrop = document.getElementById('sidebar-backdrop');
  const trigger = document.getElementById('btn-mobile-drawer');
  const isOpen = Boolean(open);
  if (sidebar) {
    if (isOpen) sidebar.scrollTop = 0;
    sidebar.classList.toggle('is-open', isOpen);
  }
  if (backdrop) backdrop.hidden = !isOpen;
  if (trigger) trigger.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
}

function applyGlassThemeAndControls() {
  const validAccents = ['obsidian', 'graphite', 'amber', 'aurora'];
  const accent = validAccents.includes(ui.themeAccent) ? ui.themeAccent : 'amber';
  ui.themeAccent = accent;
  for (const a of validAccents) {
    document.body.classList.toggle(`theme-${a}`, a === accent);
  }
  document.body.classList.toggle('light-glass', !ui.nightMode);

  document.querySelectorAll('[data-glass-accent]').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.glassAccent === accent);
  });

  const nightToggle = document.getElementById('btn-night-mode-toggle');
  if (nightToggle) {
    nightToggle.classList.toggle('is-on', ui.nightMode);
    nightToggle.setAttribute('aria-checked', ui.nightMode ? 'true' : 'false');
  }

  document.querySelectorAll('[data-workspace-market]').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.workspaceMarket === ui.workspaceMarket);
  });

  setLiquid3DTheme(accent, ui.nightMode);
}

async function fetchHealthAndBackups() {
  const [hRes, bRes] = await Promise.all([
    apiFetch('/api/health', { method: 'GET', timeoutMs: 6000 }),
    apiFetch('/api/backups', { method: 'GET', timeoutMs: 6000 })
  ]);
  let changed = false;
  if (!hRes.offline && hRes.ok) {
    ui.healthData = hRes;
    changed = true;
  }
  if (!bRes.offline && bRes.ok && Array.isArray(bRes.backups)) {
    ui.backups = bRes.backups;
    changed = true;
  }
  if (changed && appState) renderApp();
}

async function fetchOutreachInspector({ showFeedback = false } = {}) {
  const isLive = appState?.settings?.appMode === 'live';
  const params = new URLSearchParams();
  if (ui.inspectorSearch) params.set('search', ui.inspectorSearch);
  if (ui.inspectorMarket && ui.inspectorMarket !== 'ALL') params.set('market', ui.inspectorMarket);
  if (ui.inspectorStatus && ui.inspectorStatus !== 'ALL') params.set('status', ui.inspectorStatus);
  if (ui.inspectorWithSample) params.set('withSample', 'true');
  params.set('page', String(safeNumber(ui.inspectorPage, 1, { min: 1 })));
  params.set('limit', '20');
  if (isLive) params.set('hideDemo', 'true');

  const res = await apiFetch(`/api/outreach-inspector?${params.toString()}`, { method: 'GET', timeoutMs: 7000 });
  if (!res.offline && res.ok && Array.isArray(res.items)) {
    ui.inspectorData = {
      items: res.items,
      total: res.total,
      page: res.page,
      totalPages: res.totalPages,
      summary: res.summary
    };
    if (!ui.inspectorSelectedId || !res.items.some((x) => x.id === ui.inspectorSelectedId)) {
      ui.inspectorSelectedId = res.items[0]?.id || null;
      ui.inspectorSelectedRecord = res.items[0] || null;
    } else {
      ui.inspectorSelectedRecord = res.items.find((x) => x.id === ui.inspectorSelectedId) || res.items[0] || null;
    }
    if (showFeedback) showToast(`Sent Emails & Samples refreshed (${res.total} record(s)) ✓`, 'success');
  } else {
    ui.inspectorData = null;
    if (showFeedback) showToast('Showing locally cached outreach logs.', 'info');
  }
  if (appState) renderApp();
}

/* --- Universal In-Place Liquid-Glass Detail Pop-Up Modal Engine --- */
function buildLocalEntityDetail(state, rawType, rawId) {
  if (!state) return null;
  const type = String(rawType || '').toLowerCase();
  const id = String(rawId || '').trim();
  if (!type || !id) return null;

  if (type === 'email' || type === 'outbox') {
    const pool = [...(ui.inspectorData?.items || []), ...(state.outreachLogs || [])];
    const direct = pool.find((x) => x && x.id === id);
    if (direct) return direct;
    const ob = (state.emailOutboxQueue || []).find((x) => x.id === id || (x.outreachLogId && x.outreachLogId === id));
    if (ob) {
      if (ob.outreachLogId) {
        const linked = pool.find((x) => x && x.id === ob.outreachLogId);
        if (linked) return linked;
      }
      const hasBody = Boolean(ob.emailBody && String(ob.emailBody).trim());
      return {
        id: ob.outreachLogId || ob.id,
        brandName: ob.name || ob.email || 'Queued Prospect',
        recipientEmail: ob.email || '',
        handle: ob.handle || '',
        niche: ob.niche || 'D2C Brand',
        market: ob.market || 'IN',
        channel: ob.sentFrom ? 'Cold Email API' : 'Queued Outbox',
        sentFromInbox: ob.sentFrom || 'Pending Rotation',
        sentAt: ob.sentAt || ob.addedAt || new Date().toISOString(),
        status: ob.replied ? 'REPLIED' : String(ob.status || 'PENDING').toUpperCase(),
        followUpStage: safeNumber(ob.followUpStage, 0),
        emailSubject: ob.emailSubject || ob.subject || (ob.status === 'Pending' ? `Pending personalized pitch for ${ob.name || ob.email}` : `Outreach to ${ob.name || ob.email}`),
        emailBody: hasBody ? ob.emailBody : (ob.status === 'Pending' ? 'This prospect is queued for the next Auto-Pilot or batch email dispatch. Once sent, the full personalized subject, body, and 2-Page Preview PDF appear here.' : 'Sent before inspector logging enabled — metadata only'),
        personalizationNotes: Array.isArray(ob.personalizationNotes) ? ob.personalizationNotes : [],
        painPointBrief: ob.painPointBrief || null,
        attachmentName: ob.attachmentName || '',
        attachmentUrl: ob.attachmentUrl || '',
        samplePdfUrl: ob.attachmentUrl || (ob.previewPdfAttached ? `/api/outreach-inspector/${encodeURIComponent(ob.id)}/sample.pdf` : ''),
        sampleType: ob.previewPdfAttached ? '2-Page Custom Preview PDF' : 'None',
        errorDetail: ob.lastError || ''
      };
    }
    return null;
  }

  if (type === 'lead') {
    const lead = (state.leads || []).find((l) => l.id === id);
    if (!lead) return null;
    const plan = findPlanOrFocus(state.plans, lead.planId, lead.currency);
    const linkedEmails = (state.outreachLogs || []).filter((e) => e.leadId === lead.id || (lead.email && e.recipientEmail === lead.email.toLowerCase()) || e.brandName === lead.name).slice(0, 8);
    return { ...lead, targetPlan: plan ? { id: plan.id, name: plan.name, price: plan.price, currency: plan.currency } : null, linkedEmails };
  }

  if (type === 'client') {
    const c = (state.crmClients || []).find((x) => x.id === id);
    if (!c) return null;
    const fin = calculateClientFinancials(c);
    const portalStage = c.finalPaid ? 'FINAL_PAID_UNLOCKED' : !c.advancePaid ? 'AWAITING_ADVANCE' : (!c.briefSubmitted && !c.deliveryPackage) ? 'ADVANCE_PAID_AWAITING_BRIEF' : 'DEMO_PREVIEW_READY';
    const linkedEmails = (state.outreachLogs || []).filter((e) => (c.clientEmail && e.recipientEmail === c.clientEmail.toLowerCase()) || e.brandName === c.name).slice(0, 8);
    return { ...c, financials: fin, portalStage, portalUrl: c.portalToken ? `/portal/${c.portalToken}` : '', linkedEmails };
  }

  if (type === 'inbox') {
    const ib = (state.inboxes || []).find((x) => x.id === id);
    if (!ib) return null;
    const cap = Math.max(1, safeNumber(ib.dailyCap, 15));
    const recentSentEmails = (state.outreachLogs || []).filter((e) => String(e.sentFromInbox || '').toLowerCase() === String(ib.email || '').toLowerCase()).slice(0, 8);
    return { ...ib, utilizationPct: Math.min(100, Math.round(safeDivide(ib.sentToday * 100, cap, 0))), recentSentEmails };
  }

  if (type === 'agent') {
    const ag = (state.executionAgents || []).find((x) => x.id === id);
    return ag ? { ...ag, directive: state.strategyDirective || null } : null;
  }

  if (type === 'hunt') {
    const h = (state.parallelHunts || []).find((x) => x.id === id);
    if (!h) return null;
    const plan = findPlanOrFocus(state.plans, h.targetPlanId, h.currency);
    return { ...h, targetPlan: plan ? { id: plan.id, name: plan.name, price: plan.price, currency: plan.currency } : null };
  }

  if (type === 'plan') {
    const p = (state.plans || []).find((x) => x.id === id);
    if (!p) return null;
    const deals = (state.crmClients || []).filter((c) => c.planId === p.id);
    const booked = deals.reduce((sum, c) => sum + safeNumber(c.price, p.price), 0);
    const collected = deals.reduce((sum, c) => sum + calculateClientFinancials(c).collected, 0);
    return { ...p, dealsCount: deals.length, booked, collected, formattedPrice: formatMoney(p.price, p.currency) };
  }

  if (type === 'webhook') {
    const list = state.webhookEvents || [];
    return list.find((x) => x.id === id) || (/^webhook-\d+$/.test(id) ? list[Number(id.split('-')[1])] : null);
  }

  if (type === 'failover') {
    const list = state.emailFailoverLog || [];
    return list.find((x) => x.id === id) || (/^failover-\d+$/.test(id) ? list[Number(id.split('-')[1])] : null);
  }

  if (type === 'kpi') {
    const kpis = computeCrmKpis(state);
    const inboxes = state.inboxes || [];
    const totalSent = inboxes.reduce((s, ib) => s + safeNumber(ib.sentToday, 0), 0);
    const totalCap = inboxes.reduce((s, ib) => s + safeNumber(ib.dailyCap, 15), 0);
    const outreach = state.outreachLogs || [];
    const clients = state.crmClients || [];
    return {
      title: `Live Metric: ${id.replace(/-/g, ' ').toUpperCase()}`,
      subtitle: 'Loading full live server breakdown…',
      metrics: [
        { label: 'India Booked', value: formatMoney(kpis.inr.booked, 'INR') },
        { label: 'Global Booked', value: formatMoney(kpis.usd.booked, 'USD') },
        { label: 'Emails Today', value: `${totalSent} / ${totalCap}` },
        { label: 'Total Deals', value: String(clients.length) }
      ],
      rows: outreach.slice(0, 4).map((e) => ({ label: `${e.brandName} — ${e.emailSubject || e.recipientEmail}`, value: e.status, entityType: 'email', entityId: e.id }))
    };
  }

  return null;
}

function renderDetailModalFromState() {
  const titleEl = document.getElementById('global-detail-title');
  const subEl = document.getElementById('global-detail-subtitle');
  const bodyEl = document.getElementById('global-detail-body');
  if (!titleEl || !subEl || !bodyEl) return;
  const rendered = renderGlobalDetailModalContent(ui.detailModal.entityType, ui.detailModal.detail, appState);
  titleEl.textContent = rendered.title;
  subEl.textContent = rendered.subtitle;
  bodyEl.innerHTML = rendered.html;
}

async function openGlobalDetailModal(entityType, entityId) {
  const type = String(entityType || '').trim().toLowerCase();
  const id = String(entityId || '').trim();
  if (!type || !id) return;

  const localDetail = buildLocalEntityDetail(appState, type, id);
  ui.detailModal = { open: true, entityType: type, entityId: id, detail: localDetail, loading: true };
  renderDetailModalFromState();
  openModal('global-detail-modal');

  const res = await apiFetch(`/api/details/${encodeURIComponent(type)}/${encodeURIComponent(id)}`, {
    method: 'GET',
    timeoutMs: 6000
  });
  if (
    !res.offline &&
    res.ok &&
    res.detail &&
    ui.detailModal.open &&
    ui.detailModal.entityType === type &&
    ui.detailModal.entityId === id
  ) {
    ui.detailModal.detail = res.detail;
    ui.detailModal.loading = false;
    renderDetailModalFromState();
  }
}

/* --- Master Render Loop --- */
function renderApp() {
  if (!appState) return;

  applyGlassThemeAndControls();

  const agencyTitle = document.getElementById('brand-agency-name');
  if (agencyTitle) agencyTitle.textContent = appState.settings?.agencyName || 'Content Studio';

  // Apply Density & Ambient Liquid Accent Classes
  const layout = normalizeLayoutConfig(appState.layoutConfig);
  appState.layoutConfig = layout;
  document.body.classList.toggle('density-compact', layout.density === 'compact');
  document.body.classList.toggle('density-spacious', layout.density !== 'compact');
  document.body.classList.toggle('accent-vibrant', layout.accentIntensity === 'vibrant');
  document.body.classList.toggle('accent-minimal', layout.accentIntensity === 'minimal');
  document.body.classList.toggle('accent-normal', layout.accentIntensity === 'normal');

  // Sync Top/Sidebar LIVE MODE vs TRY / DEMO Pill
  const isLive = appState.settings?.appMode === 'live';
  const modeBtn = document.getElementById('btn-mode-toggle');
  const modeLabel = document.getElementById('mode-pill-label');
  if (modeBtn) {
    modeBtn.classList.toggle('is-live', isLive);
    modeBtn.classList.toggle('is-demo', !isLive);
    modeBtn.setAttribute('aria-pressed', isLive ? 'true' : 'false');
  }
  if (modeLabel) {
    modeLabel.textContent = isLive ? 'LIVE MODE' : 'TRY / DEMO';
  }

  const cur = appState.settings?.activeCurrency || 'INR';
  document.querySelectorAll('.cur-btn').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.currency === cur);
  });

  document.querySelectorAll('[data-tab]').forEach((btn) => {
    const active = btn.dataset.tab === ui.activeTab;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-current', active ? 'page' : 'false');
  });

  const ribbon = document.getElementById('status-ribbon-content');
  if (ribbon) ribbon.innerHTML = renderStatusRibbon(appState, ui);

  const isTabChange = lastRenderedTab !== ui.activeTab;
  lastRenderedTab = ui.activeTab;

  const main = document.getElementById('main-content');
  if (main) {
    switch (ui.activeTab) {
      case 'analytics': main.innerHTML = renderAnalyticsTab(appState, ui); break;
      case 'revenue': main.innerHTML = renderRevenueUsageTab(appState, ui); break;
      case 'outreach-inspector': main.innerHTML = renderOutreachInspectorTab(appState, ui); break;
      case 'manual': main.innerHTML = renderManualTab(appState, ui); break;
      case 'global': main.innerHTML = renderGlobalTab(appState, ui); break;
      case 'api': main.innerHTML = renderApiTab(appState, ui); break;
      case 'crm': main.innerHTML = renderCrmTab(appState, ui); break;
      case 'reels': main.innerHTML = renderReelsTab(appState, ui); break;
      case 'plans': main.innerHTML = renderPlansTab(appState, ui); break;
      case 'app': main.innerHTML = renderAppTab(appState, ui); break;
      default: main.innerHTML = renderAnalyticsTab(appState, ui);
    }
    if (isTabChange) {
      const stage = main.querySelector('.tab-stage');
      if (stage) stage.classList.add('is-tab-entering');
    }
  }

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

  syncAmbientBackdrop(ui.activeTab);
  observeObysReveals({ isTabChange });
}

async function syncCall(path, { method = 'POST', body = {}, includeGeminiKey = false, extraHeaders = {}, localMutator = null } = {}) {
  let res = await apiFetch(path, { method, body, includeGeminiKey, extraHeaders });
  // Smoothly recover from brief Render restart 502/503/504 hiccups with one automatic retry
  if (!res.offline && !res.ok && [502, 503, 504].includes(Number(res.status))) {
    await new Promise((r) => setTimeout(r, 1400));
    res = await apiFetch(path, { method, body, includeGeminiKey, extraHeaders });
  }
  if (!res.offline) {
    ui.offlineMode = false;
    if (res.ok && res.state) {
      appState = res.state;
      ui.inspectorData = null;
      hydrateServerEnvelope(res);
      persistLocalMirror();
      renderApp();
      if (ui.activeTab === 'outreach-inspector') {
        fetchOutreachInspector();
      }
      return res;
    }
    hydrateServerEnvelope(res, { chimeOnIncrease: false });
    showToast(res.error || 'Request could not be completed.', 'error');
    return res;
  }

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

/**
 * Point 6: Optimistic UI helper — updates screen immediately on click/slide
 * and automatically rolls back to the exact prior snapshot with error toast on API failure.
 */
async function optimisticSyncCall(path, { method = 'PUT', body = {}, applyOptimistic, extraHeaders = {} } = {}) {
  const snapshot = appState ? JSON.parse(JSON.stringify(appState)) : null;
  if (typeof applyOptimistic === 'function' && appState) {
    applyOptimistic(appState);
    persistLocalMirror();
    renderApp();
  }
  const res = await apiFetch(path, { method, body, extraHeaders });
  if (!res.offline) {
    ui.offlineMode = false;
    if (res.ok && res.state) {
      appState = res.state;
      hydrateServerEnvelope(res);
      persistLocalMirror();
      renderApp();
      return res;
    }
    // Roll back cleanly to exact pre-mutation state on server rejection
    if (snapshot) {
      appState = snapshot;
      persistLocalMirror();
      renderApp();
    }
    showToast(res.error || 'Update failed — rolled back automatically.', 'error');
    return res;
  }
  ui.offlineMode = true;
  return { ok: true, offline: true, state: appState };
}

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
    existing.isDemo = false;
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
    isDemo: false,
    isSample: false,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
  state.crmClients.unshift(client);
  return { ok: true, deduplicated: false, client };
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
  const v = pkg?.v22 || {};
  const d = pkg?.deliverables || {};
  const lines = [
    `# ${pkg.clientName} — Content Studio V2.2 Sales Pack`,
    `Plan: ${pkg.planName} | Language: ${pkg.language} | Directive: ${pkg.directiveId}`
  ];
  if (Array.isArray(v.reelsScripts) && v.reelsScripts.length > 0) {
    lines.push('', '## Viral Reels & Shorts Sales Scripts');
    v.reelsScripts.forEach((r) => {
      lines.push(`### ${r.id} — ${r.angle || ''}\nHOOK (0–3s): ${r.hook0to3s || ''}\nVISUAL: ${r.visualCue || ''}\nSCRIPT: ${r.spokenScriptAndOverlay || ''}\nCTA: ${r.cta || ''}`);
    });
  }
  if (Array.isArray(v.paidAds) && v.paidAds.length > 0) {
    lines.push('', '## Paid Ads Conversion Vault');
    v.paidAds.forEach((ad) => {
      lines.push(`### ${ad.id} (${ad.framework || 'PAS'}): ${ad.headline || ''}\n${ad.primaryText || ''}`);
    });
  }
  if (Array.isArray(d.descriptions) && d.descriptions.length > 0) {
    lines.push('', '## CRO Product Descriptions', ...d.descriptions.map((x, i) => `${i + 1}. ${typeof x === 'string' ? x : (x.copy || x.text || '')}`));
  }
  if (Array.isArray(d.captionsAndHooks) && d.captionsAndHooks.length > 0) {
    lines.push('', '## Captions & Hooks', ...d.captionsAndHooks.map((c, i) => `${i + 1}. ${typeof c === 'string' ? c : (c.caption || c.text || '')}`));
  }
  if (Array.isArray(d.salesScripts) && d.salesScripts.length > 0) {
    lines.push('', '## WhatsApp / DM Closing Scripts', ...d.salesScripts.map((s, i) => `${i + 1}. ${typeof s === 'string' ? s : `${s.objection || ''}: ${s.reply || ''}`}`));
  }
  if (Array.isArray(v.customAddonsSections) && v.customAddonsSections.length > 0) {
    v.customAddonsSections.forEach((sec) => {
      lines.push('', `## Custom Add-On: ${sec.label}`, ...(sec.items || []).map((it) => `- ${it.id}: ${it.copy || ''}`));
    });
  }
  if (Array.isArray(d.hashtags) && d.hashtags.length > 0) {
    lines.push('', '## Hashtags', d.hashtags.join(' '));
  }
  if (Array.isArray(d.ctaSheet) && d.ctaSheet.length > 0) {
    lines.push('', '## CTA Sheet', ...d.ctaSheet.map((c) => `- ${c}`));
  }
  return lines.join('\n');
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
    hydrateServerEnvelope(res);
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

async function saveRuntimeKeys(partial, label) {
  const localSafe = { ...(partial || {}) };
  for (const secKey of SERVER_ONLY_SECRET_KEYS) {
    delete localSafe[secKey];
  }
  saveLocalApiKeys(localSafe);
  const nonEmptyPayload = {};
  for (const [k, v] of Object.entries(partial || {})) {
    if (String(v ?? '').trim().length > 0) nonEmptyPayload[k] = String(v).trim();
  }
  const res = await apiFetch('/api/integrations/runtime', { method: 'POST', body: nonEmptyPayload });
  if (!res.offline && res.ok) {
    if (res.state) {
      appState = res.state;
      persistLocalMirror();
    }
    hydrateServerEnvelope(res, { chimeOnIncrease: false });
  }
  renderApp();
  showToast(
    res.autoHealed
      ? `${label} saved server-side & inboxes auto-healed ✓`
      : `${label} saved strictly server-side ✓`,
    'success'
  );
}

/* --- Click Handler --- */
async function handleClick(e) {
  if (e.target.closest('#btn-mobile-drawer')) {
    const sidebar = document.getElementById('glass-sidebar');
    setMobileSidebarOpen(!(sidebar && sidebar.classList.contains('is-open')));
    return;
  }
  if (e.target.closest('#btn-close-sidebar') || e.target.closest('#sidebar-backdrop')) {
    setMobileSidebarOpen(false);
    return;
  }

  if (e.target.closest('#btn-ai-voice-mic')) {
    toggleVoiceCommand();
    return;
  }

  if (e.target.closest('#btn-close-ai-drawer')) {
    const drawer = document.getElementById('ai-cmd-drawer');
    if (drawer) drawer.hidden = true;
    return;
  }

  if (e.target.closest('#btn-toggle-ai-drawer')) {
    const drawer = document.getElementById('ai-cmd-drawer');
    if (drawer) {
      if (drawer.hidden) {
        showAiCommandDrawer();
      } else {
        drawer.hidden = true;
      }
    }
    return;
  }

  if (e.target.closest('#btn-clear-ai-chat')) {
    ui.aiChatHistory = [];
    renderAiChatDrawerBody();
    showToast('AI Co-Pilot chat cleared.', 'info');
    return;
  }

  const closeBtn = e.target.closest('[data-close-modal]');
  if (closeBtn) {
    if (closeBtn.dataset.closeModal === 'global-detail-modal') {
      ui.detailModal.open = false;
    }
    closeModal(closeBtn.dataset.closeModal);
    // Do not return early if button also triggers an action (e.g. Open AI Coach from Lead Modal)
    if (!closeBtn.dataset.action) return;
  }

  const tabBtn = e.target.closest('[data-tab]');
  if (tabBtn) {
    ui.activeTab = tabBtn.dataset.tab;
    ui.inspectorMobileOpen = false;
    setMobileSidebarOpen(false);
    renderApp();
    if (ui.activeTab === 'outreach-inspector') {
      fetchOutreachInspector();
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
    return;
  }

  const curBtn = e.target.closest('[data-currency]');
  if (curBtn) {
    const nextCur = curBtn.dataset.currency;
    const res = await optimisticSyncCall('/api/settings', {
      method: 'PUT',
      body: { activeCurrency: nextCur },
      applyOptimistic: (s) => { s.settings.activeCurrency = nextCur; }
    });
    if (res.ok) showToast(`Currency switched to ${nextCur === 'INR' ? 'India (₹ INR)' : 'Global ($ USD)'}.`, 'success');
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
      showToast('Browser menu → "Add to Home Screen" ya "Install App" use karein.', 'info');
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
  if (!actionEl) {
    // Zero Dead Clicks: clicking anywhere on a card/row (outside interactive child controls) opens the in-place Glass Pop-Up Modal
    if (!e.target.closest('button, a, input, select, textarea, label, summary, [data-tab], [data-close-modal], .drag-handle')) {
      const detailEl = e.target.closest('[data-detail-type][data-detail-id]');
      if (detailEl) {
        await openGlobalDetailModal(detailEl.dataset.detailType, detailEl.dataset.detailId);
      }
    }
    return;
  }
  const action = actionEl.dataset.action;

  switch (action) {
    case 'set-glass-accent': {
      const nextAccent = actionEl.dataset.glassAccent || 'amber';
      ui.themeAccent = ['obsidian', 'graphite', 'amber', 'aurora'].includes(nextAccent) ? nextAccent : 'amber';
      safeStorageSet(STORAGE_KEY_THEME_ACCENT, ui.themeAccent);
      applyGlassThemeAndControls();
      showToast(`Theme accent switched to ${ui.themeAccent.charAt(0).toUpperCase() + ui.themeAccent.slice(1)} ✓`, 'info');
      break;
    }

    case 'toggle-night-mode': {
      ui.nightMode = !ui.nightMode;
      safeStorageSet(STORAGE_KEY_NIGHT_MODE, ui.nightMode ? '1' : '0');
      applyGlassThemeAndControls();
      if (ui.activeTab === 'app') renderApp();
      showToast(ui.nightMode ? 'Night mode ON (Deep Dark Frosted Glass)' : 'Day mode ON (Crisp Light Frosted Glass)', 'info');
      break;
    }

    case 'set-workspace-market': {
      const nextMkt = ['ALL', 'INR', 'USD'].includes(actionEl.dataset.workspaceMarket) ? actionEl.dataset.workspaceMarket : 'ALL';
      ui.workspaceMarket = nextMkt;
      ui.leadsPage = 1;
      ui.crmPage = 1;
      setMobileSidebarOpen(false);
      if (nextMkt === 'INR' || nextMkt === 'USD') {
        await optimisticSyncCall('/api/settings', {
          method: 'PUT',
          body: { activeCurrency: nextMkt },
          applyOptimistic: (s) => { s.settings.activeCurrency = nextMkt; }
        });
      } else {
        renderApp();
      }
      showToast(`Workspace filter: ${nextMkt === 'ALL' ? 'All Markets' : nextMkt === 'INR' ? 'India (INR)' : 'Global (USD)'}`, 'info');
      break;
    }

    case 'set-overview-range': {
      ui.overviewRangeDays = safeNumber(actionEl.dataset.range, 14);
      renderApp();
      break;
    }

    case 'cycle-overview-channel': {
      const order = ['ALL', 'Email', 'Instagram', 'WhatsApp'];
      const idx = order.indexOf(ui.overviewChannel || 'ALL');
      ui.overviewChannel = order[(idx + 1) % order.length];
      renderApp();
      break;
    }

    case 'refresh-overview': {
      const main = document.getElementById('main-content');
      if (main) main.innerHTML = renderSkeletonWorkspace();
      const [stRes] = await Promise.all([
        apiFetch('/api/state', { method: 'GET', timeoutMs: 8000 }),
        fetchHealthAndBackups()
      ]);
      if (!stRes.offline && stRes.ok && stRes.state) {
        appState = stRes.state;
        hydrateServerEnvelope(stRes, { chimeOnIncrease: false });
        persistLocalMirror();
      }
      renderApp();
      showToast('Live telemetry refreshed ✓', 'success');
      break;
    }

    case 'paginate': {
      const scope = actionEl.dataset.scope;
      const nextPage = Math.max(1, safeNumber(actionEl.dataset.page, 1));
      if (scope === 'leads') ui.leadsPage = nextPage;
      if (scope === 'crm') ui.crmPage = nextPage;
      if (scope === 'outbox') ui.outboxPage = nextPage;
      if (scope === 'inspector') {
        ui.inspectorPage = nextPage;
        await fetchOutreachInspector();
        break;
      }
      renderApp();
      break;
    }

    case 'select-outreach-log': {
      const id = actionEl.dataset.outreachId;
      if (!id) break;
      ui.inspectorSelectedId = id;
      ui.inspectorMobileOpen = false;
      const existing = (ui.inspectorData?.items || appState?.outreachLogs || []).find((x) => x.id === id);
      if (existing) ui.inspectorSelectedRecord = existing;
      renderApp();
      await openGlobalDetailModal('email', id);
      if (ui.detailModal.detail && ui.detailModal.entityId === id) {
        ui.inspectorSelectedRecord = ui.detailModal.detail;
      }
      break;
    }

    case 'open-detail-modal': {
      const dType = actionEl.dataset.detailType || '';
      const dId = actionEl.dataset.detailId || '';
      if (!dType || !dId) break;
      await openGlobalDetailModal(dType, dId);
      break;
    }

    case 'copy-modal-email': {
      const d = ui.detailModal?.detail;
      if (!d) break;
      const fullText = `Subject: ${d.emailSubject || ''}\n\n${d.emailBody || ''}`.trim();
      await copyToClipboard(fullText, 'Full Personalized Email');
      break;
    }

    case 'copy-modal-sample': {
      const d = ui.detailModal?.detail;
      if (!d) break;
      const text = d.sampleContent?.plainText || d.emailBody || '';
      await copyToClipboard(text, 'Sent Sample Copy');
      break;
    }

    case 'close-inspector-mobile': {
      ui.inspectorMobileOpen = false;
      renderApp();
      break;
    }

    case 'toggle-inspector-sample-only': {
      ui.inspectorWithSample = !ui.inspectorWithSample;
      ui.inspectorPage = 1;
      await fetchOutreachInspector();
      break;
    }

    case 'refresh-outreach-inspector': {
      await fetchOutreachInspector({ showFeedback: true });
      break;
    }

    case 'clear-inspector-filters': {
      ui.inspectorSearch = '';
      ui.inspectorMarket = 'ALL';
      ui.inspectorStatus = 'ALL';
      ui.inspectorWithSample = false;
      ui.inspectorPage = 1;
      await fetchOutreachInspector();
      break;
    }

    case 'copy-inspector-email': {
      const id = actionEl.dataset.outreachId;
      const rec = (ui.inspectorSelectedRecord && ui.inspectorSelectedRecord.id === id)
        ? ui.inspectorSelectedRecord
        : (ui.inspectorData?.items || appState?.outreachLogs || []).find((x) => x.id === id);
      if (rec) {
        const text = `Subject: ${rec.emailSubject || ''}\n\n${rec.emailBody || ''}`.trim();
        await copyToClipboard(text, 'Sent Email');
      }
      break;
    }

    case 'copy-inspector-sample': {
      const id = actionEl.dataset.outreachId;
      const rec = (ui.inspectorSelectedRecord && ui.inspectorSelectedRecord.id === id)
        ? ui.inspectorSelectedRecord
        : (ui.inspectorData?.items || appState?.outreachLogs || []).find((x) => x.id === id);
      if (rec) {
        const parts = [];
        if (rec.painPointBrief?.diagnosis) parts.push(`Pain-Point Diagnosis: ${rec.painPointBrief.diagnosis}`);
        if (rec.sampleContent?.plainText) parts.push(rec.sampleContent.plainText);
        await copyToClipboard(parts.join('\n\n').trim() || rec.emailBody || '', 'Sent Sample Copy');
      }
      break;
    }

    case 'load-more': {
      const scope = actionEl.dataset.scope;
      if (scope === 'leads') ui.leadsLimit = Math.min(100, safeNumber(ui.leadsLimit, 20) + 20);
      if (scope === 'crm') ui.crmLimit = Math.min(100, safeNumber(ui.crmLimit, 20) + 20);
      if (scope === 'outbox') ui.outboxLimit = Math.min(100, safeNumber(ui.outboxLimit, 20) + 20);
      renderApp();
      break;
    }

    case 'clear-search': {
      const target = actionEl.dataset.target;
      if (target === 'leads') { ui.searchLeads = ''; ui.leadsPage = 1; }
      if (target === 'crm') { ui.searchCrm = ''; ui.crmPage = 1; }
      if (target === 'outbox') { ui.searchOutbox = ''; ui.outboxPage = 1; }
      if (target === 'inspector') { ui.inspectorSearch = ''; ui.inspectorPage = 1; await fetchOutreachInspector(); break; }
      renderApp();
      break;
    }

    case 'run-backup-now': {
      ui.backupRunning = true;
      renderApp();
      const res = await apiFetch('/api/backups/run', { method: 'POST', body: { label: 'manual-ui' }, timeoutMs: 12000 });
      ui.backupRunning = false;
      if (!res.offline && res.ok) {
        await fetchHealthAndBackups();
        showToast(`Backup snapshot saved (${res.backup?.id || 'ok'}) ✓`, 'success');
      } else {
        showToast(res.error || 'Backup requires online server connection.', 'warning');
      }
      renderApp();
      break;
    }

    case 'fire-async-email-batch': {
      const isLive = appState.settings?.appMode === 'live';
      const batchSize = safeNumber(ui.emailBatchSize, 6);
      const res = await apiFetch('/api/jobs/email-batch', {
        method: 'POST',
        body: { batchSize, liveMode: isLive, simulate: !isLive },
        timeoutMs: 10000
      });
      if (!res.offline && res.ok && res.jobId) {
        showToast(`Background email batch queued (${res.jobId}) — non-blocking HTTP 202 ✓`, 'success');
        setTimeout(async () => {
          const st = await apiFetch('/api/state', { method: 'GET', timeoutMs: 6000 });
          if (!st.offline && st.ok && st.state) {
            appState = st.state;
            persistLocalMirror();
            renderApp();
          }
        }, 1200);
      } else {
        showToast(res.error || 'Async background batch requires online server.', 'warning');
      }
      break;
    }

    case 'toggle-autopilot-quick': {
      const nextEnabled = !Boolean(appState.autoPilot?.enabled);
      const res = await optimisticSyncCall('/api/email/autopilot', {
        method: 'PUT',
        body: { enabled: nextEnabled },
        applyOptimistic: (s) => { s.autoPilot = { ...(s.autoPilot || {}), enabled: nextEnabled }; }
      });
      if (res.ok) showToast(nextEnabled ? '24/7 Auto-Pilot enabled ✓' : '24/7 Auto-Pilot paused.', 'info');
      break;
    }

    case 'toggle-app-mode':
    case 'set-app-mode': {
      const nextMode = action === 'set-app-mode'
        ? (actionEl.dataset.mode === 'live' ? 'live' : 'demo')
        : (appState.settings?.appMode === 'live' ? 'demo' : 'live');
      const res = await optimisticSyncCall('/api/settings', {
        method: 'PUT',
        body: { appMode: nextMode },
        applyOptimistic: (s) => { s.settings.appMode = nextMode; }
      });
      if (res.ok) {
        showToast(
          nextMode === 'live'
            ? '● LIVE MODE Activated — real configured APIs armed, demo simulations blocked.'
            : '○ TRY / DEMO MODE Active — safe sandbox enabled, outbound sends paused.',
          nextMode === 'live' ? 'success' : 'info'
        );
      }
      break;
    }

    case 'set-market-mode':
    case 'cycle-market-mode': {
      const order = ['AUTO_TIMEZONE', 'GLOBAL_USD', 'INDIA_UPI'];
      const currentMode = appState.settings?.marketMode || 'AUTO_TIMEZONE';
      const nextMarketMode = action === 'set-market-mode'
        ? (order.includes(actionEl.dataset.marketMode) ? actionEl.dataset.marketMode : 'AUTO_TIMEZONE')
        : order[(order.indexOf(currentMode) + 1) % order.length];
      const nextCurrency = nextMarketMode === 'GLOBAL_USD'
        ? 'USD'
        : nextMarketMode === 'INDIA_UPI'
          ? 'INR'
          : appState.settings?.activeCurrency;
      const body = nextMarketMode !== 'AUTO_TIMEZONE' && nextCurrency
        ? { marketMode: nextMarketMode, activeCurrency: nextCurrency }
        : { marketMode: nextMarketMode };
      const res = await syncCall('/api/settings', {
        method: 'PUT',
        body,
        localMutator: (s) => {
          s.settings.marketMode = nextMarketMode;
          if (nextMarketMode !== 'AUTO_TIMEZONE' && nextCurrency) s.settings.activeCurrency = nextCurrency;
          return { ok: true };
        }
      });
      if (res.ok) {
        const labels = {
          AUTO_TIMEZONE: '🕒 AUTO_TIMEZONE (IST 10 PM–6 AM Global USD · 9 AM–6 PM India UPI)',
          GLOBAL_USD: '🌍 GLOBAL_USD ($99 Accelerator / $999 Growth OS)',
          INDIA_UPI: '🇮🇳 INDIA_UPI (₹999 Starter / ₹1,499 Pro)'
        };
        showToast(`Market schedule: ${labels[nextMarketMode]}`, 'success');
      }
      break;
    }

    case 'ai-quick-cmd':
      await executeMasterAiCommand(actionEl.dataset.cmd || '');
      break;

    case 'load-demo-data': {
      const res = await syncCall('/api/state/load-demo', {
        method: 'POST',
        body: {},
        localMutator: (s) => { localLoadDemoData(s); return { ok: true, state: s }; }
      });
      if (res.ok) showToast('✨ Sample demo data loaded (genuine records untouched ✓).', 'success');
      break;
    }

    case 'layout-move-widget':
      moveWidgetByDelta(actionEl.dataset.widgetId, actionEl.dataset.dir);
      break;

    case 'layout-toggle-widget': {
      const layout = normalizeLayoutConfig(appState.layoutConfig);
      const w = layout.widgets.find((item) => item.id === actionEl.dataset.widgetId);
      if (w) {
        w.visible = actionEl.dataset.visible === 'true';
        await persistLayoutChange(layout, `${w.visible ? 'Shown' : 'Hidden'} "${w.title}"`);
      }
      break;
    }

    case 'layout-density': {
      const layout = normalizeLayoutConfig(appState.layoutConfig);
      layout.density = actionEl.dataset.density === 'compact' ? 'compact' : 'spacious';
      await persistLayoutChange(layout, `Layout density set to ${layout.density} ✓`);
      break;
    }

    case 'layout-accent': {
      const layout = normalizeLayoutConfig(appState.layoutConfig);
      layout.accentIntensity = ['minimal', 'normal', 'vibrant'].includes(actionEl.dataset.accent) ? actionEl.dataset.accent : 'normal';
      await persistLayoutChange(layout, `Liquid glow set to ${layout.accentIntensity} ✓`);
      break;
    }

    case 'layout-reset': {
      await persistLayoutChange(normalizeLayoutConfig(null), 'Dashboard layout reset to defaults ✓');
      break;
    }

    case 'toggle-guide':
      ui.guideHidden = !ui.guideHidden;
      safeStorageSet(STORAGE_KEY_GUIDE_HIDDEN, ui.guideHidden ? '1' : '0');
      renderApp();
      break;

    case 'jump-setup':
      jumpToSetupSection(actionEl.dataset.section || 'setup-emails-card');
      break;

    case 'copy-text':
      await copyToClipboard(actionEl.dataset.copy, actionEl.dataset.label || 'Text');
      break;

    case 'copy-pricing-menu': {
      const menu = buildWhatsappPricingMenu(appState.plans, appState.settings.activeCurrency, appState.settings);
      await copyToClipboard(menu, `${appState.settings.activeCurrency} Price Menu`);
      break;
    }

    case 'copy-gas-code': {
      const origin = typeof window !== 'undefined' && window.location.origin.startsWith('http')
        ? window.location.origin
        : 'https://contentcraft-content-studio.onrender.com';
      await copyToClipboard(buildAppsScriptSnippet(origin), 'Gmail Apps Script (Code.gs)');
      break;
    }

    case 'copy-cashfree-webhook': {
      const origin = typeof window !== 'undefined' && window.location.origin.startsWith('http')
        ? window.location.origin
        : 'https://contentcraft-content-studio.onrender.com';
      await copyToClipboard(`${origin}/webhook/cashfree`, 'Cashfree Webhook URL');
      break;
    }

    case 'copy-render-env': {
      const k = loadLocalApiKeys();
      const realSenders = (appState.inboxes || [])
        .map((ib) => String(ib.email || '').trim().toLowerCase())
        .filter((em) => em && !/@contentstudio(\.in|-global\.com)$/i.test(em));
      const origin = typeof window !== 'undefined' && window.location.origin.startsWith('http')
        ? window.location.origin
        : 'https://contentcraft-content-studio.onrender.com';
      const envMap = new Map([
        ['APP_BASE_URL', origin],
        ['AGENCY_NAME', appState.settings.agencyName || 'Content Studio'],
        ['DEFAULT_UPI_ID', appState.settings.upiId || 'contentstudio@upi'],
        ['CASHFREE_ENV', String(appState.settings.cashfreeEnv || k.CASHFREE_ENV || 'SANDBOX').toUpperCase()],
        ['CASHFREE_API_VERSION', String(k.CASHFREE_API_VERSION || '2026-01-01')],
        ['DEFAULT_FX_USD_TO_INR', String(appState.settings.fxUsdToInr || 85)],
        ['DEFAULT_APP_MODE', appState.settings.appMode || 'live'],
        ['DEFAULT_MARKET_MODE', appState.settings.marketMode || 'AUTO_TIMEZONE'],
        ['AUTOPILOT_ENABLED', appState.autoPilot?.enabled === false ? 'false' : 'true'],
        ['AUTOPILOT_AUTO_HUNT', appState.autoPilot?.autoHuntEnabled === false ? 'false' : 'true'],
        ['AUTOPILOT_AUTO_FOLLOWUP', appState.autoPilot?.autoFollowUpEnabled === false ? 'false' : 'true'],
        ['START_CLEAN', 'true']
      ]);
      if (realSenders.length > 0) {
        envMap.set('DEFAULT_SENDER_EMAILS', realSenders.join(','));
      }
      if (String(appState.settings.cashfreeLinkBase || '').trim()) {
        envMap.set('CASHFREE_PAYMENT_LINK_BASE', String(appState.settings.cashfreeLinkBase).trim());
      }
      if (String(appState.settings.stripeLinkBase || '').trim()) {
        envMap.set('STRIPE_PAYMENT_LINK_URL', String(appState.settings.stripeLinkBase).trim());
      }
      if (String(appState.settings.wiseLinkBase || '').trim()) {
        envMap.set('WISE_PAYMENT_LINK_URL', String(appState.settings.wiseLinkBase).trim());
      }
      for (const [envKey, val] of Object.entries(k)) {
        if (envKey === 'CASHFREE_SECRET_KEY') continue;
        if (String(val || '').trim()) envMap.set(envKey, String(val).trim());
      }
      const lines = [...envMap.entries()].map(([ek, ev]) => `${ek}=${ev}`);
      await copyToClipboard(lines.join('\n'), 'Render Environment Variables');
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
      showToast('Message variant updated.', 'info');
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

    case 'diagnose-lead': {
      const id = actionEl.dataset.leadId;
      const lead = appState.leads.find((l) => l.id === id);
      if (!lead) return;
      showToast(`🔬 Diagnosing revenue leaks for ${lead.name}…`, 'info');
      const res = await syncCall(`/api/leads/${encodeURIComponent(id)}/diagnose`, {
        method: 'POST',
        includeGeminiKey: true,
        body: {},
        localMutator: (s) => {
          const l = s.leads.find((x) => x.id === id);
          if (l) {
            l.painPointBrief = {
              brandObservation: `${l.name} has an engaging ${l.niche} catalog ready for higher conversion.`,
              revenueLeaks: [
                `Strong ${l.niche} product visuals, but opening 3-second Reel hooks miss scroll-stop tension.`,
                `Buyers commenting "Price?" or DMing often go cold without word-for-word objection replies.`,
                `Missing structured retargeting ad copy and flash-sale broadcasts to capture warm browsers.`
              ],
              tailoredAngle: `Unlock immediate orders in 24h via ready-to-paste Reel scripts, DM objection closers & paid ads.`,
              competitorHookInsight: `Top ${l.niche} brands are leading with problem-mirror 3s hooks to double DM replies.`
            };
          }
          return { ok: true };
        }
      });
      if (res.ok) showToast(`🔬 Revenue-leak brief ready for ${lead.name}!`, 'success');
      break;
    }

    case 'toggle-hot-lead': {
      const id = actionEl.dataset.leadId;
      const lead = appState.leads.find((l) => l.id === id);
      if (!lead) return;
      const nextHot = !lead.isHotLead;
      const res = await syncCall(`/api/leads/${encodeURIComponent(id)}/hot-toggle`, {
        method: 'POST',
        body: { isHotLead: nextHot },
        localMutator: (s) => {
          const l = s.leads.find((x) => x.id === id);
          if (l) {
            l.isHotLead = nextHot;
            if (!nextHot) l.hotLeadReason = '';
          }
          return { ok: true };
        }
      });
      if (res.ok) showToast(nextHot ? `🔥 Pinned ${lead.name} to Hot Leads.` : `✓ Dismissed hot pin for ${lead.name}.`, 'info');
      break;
    }

    case 'takeover-hot-lead': {
      const id = actionEl.dataset.leadId;
      const lead = appState.leads.find((l) => l.id === id);
      if (!lead) return;
      const res = await syncCall(`/api/leads/${encodeURIComponent(id)}/send-advance`, {
        method: 'POST',
        body: { sendEmail: false },
        localMutator: (s) => {
          const plan = findPlanOrFocus(s.plans, lead.planId, lead.currency);
          const isUsd = (plan?.currency || lead.currency) === 'USD';
          const fallbackPay = isUsd
            ? (s.settings?.stripeLinkBase || s.settings?.wiseLinkBase || s.settings?.cashfreeLinkBase || 'Configure Stripe/Wise or Cashfree link in Settings')
            : (s.settings?.cashfreeLinkBase || `upi://pay?pa=${encodeURIComponent(s.settings?.upiId || 'contentstudio@upi')}`);
          return {
            ok: true,
            paymentLink: {
              shortUrl: fallbackPay,
              formattedAmount: isUsd ? `$${Math.round((plan?.price || 99) / 2)}` : `₹${Math.round((plan?.price || 999) / 2)}`
            },
            portalUrl: ''
          };
        }
      });
      if (res.ok) {
        const payUrl = res.paymentLink?.shortUrl || '';
        const portalUrl = res.portalUrl || '';
        const copyBundle = portalUrl
          ? `Payment Link (${res.paymentLink?.formattedAmount || ''}): ${payUrl}\nBrief & Delivery Portal: ${portalUrl}`
          : `Payment Link (${res.paymentLink?.formattedAmount || ''}): ${payUrl}`;
        await copyToClipboard(copyBundle, 'Hot-Lead Payment Link');
        ui.activeCoachLeadId = id;
        ui.coachPlanId = lead.planId;
        ui.coachLanguage = lead.language || (lead.currency === 'INR' ? 'hinglish' : 'english_us');
        ui.coachClientReply = lead.lastClientReply || '';
        ui.coachResult = lead.lastAiReply
          ? { source: 'saved', intent: 'saved', stage: lead.stage, wordCount: lead.lastAiReply.split(/\s+/).length, reply: lead.lastAiReply, nextAction: 'Send payment link & lock 24h express slot.' }
          : null;
        openModal('coach-modal');
        renderApp();
        showToast(`🔥 Takeover ready for ${lead.name} — Payment Link copied!`, 'success');
      }
      break;
    }

    case 'mark-sent': {
      const id = actionEl.dataset.leadId;
      const res = await optimisticSyncCall(`/api/leads/${encodeURIComponent(id)}`, {
        method: 'PUT',
        body: { status: 'Sent', stage: 2 },
        applyOptimistic: (s) => {
          const l = s.leads.find((x) => x.id === id);
          if (l) { l.status = 'Sent'; l.stage = 2; }
        }
      });
      if (res.ok) showToast('Marked as Sent ✓', 'success');
      break;
    }

    case 'delete-lead': {
      const id = actionEl.dataset.leadId;
      const res = await syncCall(`/api/leads/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        body: null,
        localMutator: (s) => { s.leads = s.leads.filter((x) => x.id !== id); return { ok: true }; }
      });
      if (res.ok) showToast('Lead deleted.', 'info');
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
        showToast(res.deduplicated ? `CRM updated for ${lead.name} (no duplicate ✓).` : `🏆 Deal Won! ${lead.name} added to CRM.`, 'success');
      }
      break;
    }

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
      await copyToClipboard(ui.fulfillmentResult?.markdown || formatPkgQuick(pkg), `${pkg.clientName} Services Pack`);
      break;
    }

    case 'download-fulfillment-pack': {
      const client = ui.fulfillmentClientId ? appState.crmClients.find((c) => c.id === ui.fulfillmentClientId) : null;
      const pkg = ui.fulfillmentResult?.package || client?.deliveryPackage;
      if (!pkg) return;
      const slug = String(pkg.clientName || 'client').toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'client';
      downloadTextFile(`${slug}-content-studio-services.md`, ui.fulfillmentResult?.markdown || formatPkgQuick(pkg), 'text/markdown;charset=utf-8');
      showToast('Downloaded client service pack (.md).', 'success');
      break;
    }

    case 'mark-delivered-100': {
      const cid = actionEl.dataset.clientId;
      const res = await syncCall(`/api/crm/${encodeURIComponent(cid)}`, {
        method: 'PUT',
        body: { progress: 100 },
        localMutator: (s) => { const c = s.crmClients.find((x) => x.id === cid); if (c) c.progress = 100; return { ok: true }; }
      });
      if (res.ok) showToast('Marked 100% Delivered!', 'success');
      break;
    }

    case 'v4-launch-pack-job': {
      const formEl = document.getElementById('form-v4-pack-scrape');
      const fd = formEl ? Object.fromEntries(new FormData(formEl).entries()) : (ui.packStudio.draft || {});
      ui.packStudio.draft = { ...ui.packStudio.draft, ...fd };
      const revBrand = document.getElementById('v4-review-brand')?.value?.trim();
      const revNiche = document.getElementById('v4-review-niche')?.value?.trim();
      const baseProfile = ui.packStudio.preview?.brandProfile
        ? {
            ...ui.packStudio.preview.brandProfile,
            ...(revBrand ? { brand_name: revBrand } : {}),
            ...(revNiche ? { niche: revNiche } : {})
          }
        : null;
      const brandName = revBrand || fd.brandName || baseProfile?.brand_name || '';
      if (!brandName && !fd.website && !fd.clientBrief) {
        showToast('Enter a Brand Name, Website URL, or Product Brief first.', 'warning');
        return;
      }
      ui.packStudio.jobLaunching = true;
      renderApp();
      const res = await apiFetch('/api/jobs/start', {
        method: 'POST',
        includeGeminiKey: true,
        timeoutMs: 25000,
        body: {
          brandName,
          website: fd.website || '',
          tier: fd.tier || 'STARTER',
          marketMode: fd.marketMode || 'INDIA',
          languageStyle: fd.languageStyle || 'hinglish',
          competitorUrls: String(fd.competitorUrls || '').split(/[\n,]+/).map((s) => s.trim()).filter(Boolean),
          clientBrief: fd.clientBrief || '',
          brandProfile: baseProfile,
          competitorData: ui.packStudio.preview?.competitorIntelligence || null,
          approvedBrandProfile: Boolean(baseProfile)
        }
      });
      ui.packStudio.jobLaunching = false;
      if (!res.offline && res.ok && res.job) {
        ui.packStudio.activeJob = res.job;
        showToast(`Queued ${res.job.tier} async pack job — tracking live progress!`, 'success');
        renderApp();
        const pollId = res.job.id;
        const pollLoop = async () => {
          const st = await apiFetch(`/api/jobs/${encodeURIComponent(pollId)}/status`, { method: 'GET', timeoutMs: 12000 });
          if (!st.offline && st.ok && st.job) {
            ui.packStudio.activeJob = st.job;
            const listRes = await apiFetch('/api/jobs', { method: 'GET', timeoutMs: 10000 });
            if (!listRes.offline && listRes.ok && Array.isArray(listRes.jobs)) {
              ui.packStudio.jobs = listRes.jobs;
            }
            renderApp();
            if (['queued', 'scraping', 'generating', 'validating'].includes(st.job.status)) {
              setTimeout(pollLoop, 1500);
            } else if (st.job.status === 'completed') {
              showToast(`${st.job.tier} Pack Ready! Portal & Luxury PDF unlocked.`, 'success');
            } else if (st.job.status === 'needs_manual_review') {
              showToast('Job paused for manual brand review — edit name & click Launch.', 'warning');
            } else {
              showToast(st.job.errorLog || 'Pack generation failed.', 'error');
            }
          }
        };
        setTimeout(pollLoop, 1200);
      } else {
        showToast(res.error || 'Async pack generation requires online server.', 'warning');
        renderApp();
      }
      break;
    }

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
          for (const a of s.executionAgents) a.syncedDirectiveId = nextId;
          return { ok: true };
        }
      });
      if (res.ok) showToast(`All 7 agents updated to ${appState.strategyDirective.id}!`, 'success');
      break;
    }

    case 'run-agent': {
      const aid = actionEl.dataset.agentId;
      const res = await syncCall(`/api/agents/${encodeURIComponent(aid)}/run`, {
        method: 'POST',
        body: {},
        localMutator: (s) => {
          const a = s.executionAgents.find((x) => x.id === aid);
          if (a) { a.runsToday += 1; a.syncedDirectiveId = s.strategyDirective.id; }
          return { ok: true };
        }
      });
      if (res.ok) showToast('Agent step completed ✓', 'success');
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
      ui.liveHuntLoading = true;
      renderApp();
      const res = await syncCall('/api/hunts/launch', {
        method: 'POST',
        includeGeminiKey: true,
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
              isDemo: true,
              isSample: true,
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString()
            });
          }
          return { ok: true };
        }
      });
      ui.liveHuntLoading = false;
      if (res.liveHunt) {
        ui.lastLiveHuntResult = res.liveHunt;
        showToast(res.liveHunt.hint || `Found ${res.liveHunt.totalDiscovered || 0} real business(es)!`, res.liveHunt.totalDiscovered > 0 ? 'success' : 'info');
      } else if (res.ok) {
        showToast('New leads added to Queue ✓', 'success');
      }
      renderApp();
      break;
    }

    case 'lead-send-advance': {
      const id = actionEl.dataset.leadId;
      const res = await syncCall(`/api/leads/${encodeURIComponent(id)}/send-advance`, {
        method: 'POST',
        body: { sendEmail: true }
      });
      if (res.ok) {
        const payUrl = res.paymentLink?.shortUrl || '';
        const portalUrl = res.portalUrl || '';
        const copyBundle = `50% Advance (${res.paymentLink?.formattedAmount || ''}): ${payUrl}\nBrief & Demo Portal: ${portalUrl}`;
        await copyToClipboard(copyBundle, '50% Advance + Portal Link');
        showToast(`💳 50% Advance Link ready (${res.paymentLink?.mode === 'live_cashfree' ? 'Cashfree Live ✓' : 'UPI/Fallback'}) & copied!`, 'success');
      }
      break;
    }

    case 'calc-rate':
      ui.calcConvPct = safeNumber(actionEl.dataset.rate, 2.5);
      renderApp();
      break;

    case 'delete-review': {
      const rid = actionEl.dataset.reviewId;
      const res = await syncCall(`/api/reviews/${encodeURIComponent(rid)}`, {
        method: 'DELETE',
        body: null,
        localMutator: (s) => { s.reviews = s.reviews.filter((r) => r.id !== rid); return { ok: true }; }
      });
      if (res.ok) showToast('Review deleted.', 'info');
      break;
    }

    case 'fire-email-batch':
    case 'fire-email-error-test': {
      const isErrTest = action === 'fire-email-error-test';
      const isLive = appState.settings?.appMode === 'live' && !isErrTest;
      const batchSize = isErrTest ? 3 : safeNumber(ui.emailBatchSize, 6);
      const res = await syncCall('/api/email/send-batch', {
        method: 'POST',
        body: { batchSize, liveMode: isLive, simulate: !isLive, simulateFailureOnFirstInbox: isErrTest },
        localMutator: (s) => {
          if (isLive) {
            return { ok: false, error: 'Live email sending requires online server connection (Render).' };
          }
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
              s.emailFailoverLog.unshift({ at: new Date().toISOString(), event: 'TRANSPORT_FAILOVER', detail: `${cur.label} error -> switched to ${next?.label || 'queue'}.` });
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
          return { ok: true, modeUsed: 'demo_simulation', report: { sentCount: sent, failoverCount: failovers } };
        }
      });
      if (res.ok) {
        const rep = res.report || {};
        const modeTag = res.modeUsed === 'live' ? '🚀 LIVE SENT' : '🧪 SANDBOX';
        const transports = [...new Set((rep.sentItems || []).map((x) => x.transport).filter(Boolean))].join(', ');
        showToast(
          `${modeTag}: ${rep.sentCount ?? batchSize} email(s)${transports ? ` via ${transports}` : ''} (${rep.failoverCount ?? 0} failover).`,
          'success'
        );
      }
      break;
    }

    case 'delete-recipient': {
      const rid = actionEl.dataset.recipientId;
      const res = await syncCall(`/api/email/recipients/${encodeURIComponent(rid)}`, {
        method: 'DELETE',
        body: null,
        localMutator: (s) => {
          s.emailOutboxQueue = (s.emailOutboxQueue || []).filter((x) => x.id !== rid);
          return { ok: true };
        }
      });
      if (res.ok) showToast('Removed email from queue.', 'info');
      break;
    }

    case 'clear-sent-recipients': {
      const res = await syncCall('/api/email/recipients?scope=sent', {
        method: 'DELETE',
        body: null,
        localMutator: (s) => {
          s.emailOutboxQueue = (s.emailOutboxQueue || []).filter((x) => x.status === 'Pending');
          return { ok: true };
        }
      });
      if (res.ok) showToast('Cleared sent entries from queue ✓', 'info');
      break;
    }

    case 'run-autopilot-now': {
      const res = await apiFetch('/api/email/autopilot/run', { method: 'POST', timeoutMs: 25000, body: { forceRun: true, forceHunt: true } });
      if (!res.offline && res.ok) {
        if (res.state) {
          appState = res.state;
          hydrateServerEnvelope(res);
          persistLocalMirror();
          renderApp();
        }
        const ap = res.autoPilot || {};
        const anyActivity = (ap.sentCount || 0) + (ap.followUpsSent || 0) + (ap.huntedCount || 0) > 0;
        showToast(
          anyActivity
            ? `🤖 Auto-Pilot: hunted ${ap.huntedCount || 0}, sent ${ap.sentCount || 0} email(s), ${ap.followUpsSent || 0} follow-up(s)!`
            : `Auto-Pilot check: ${ap.summary || ap.reason || 'Idle (enable Auto-Pilot + LIVE MODE + relay)'}`,
          anyActivity ? 'success' : 'info'
        );
      } else {
        showToast(res.error || 'Auto-Pilot requires live backend connection.', 'warning');
      }
      break;
    }

    case 'run-followups-now': {
      const res = await syncCall('/api/email/followups/run', { method: 'POST', body: { maxCount: 5 } });
      if (res.ok) {
        const cnt = res.followUps?.sentCount || 0;
        showToast(cnt > 0 ? `📨 Sent ${cnt} +6h/+18h/+30h value-add follow-up(s) ✓` : 'No +6h/+18h/+30h value-add follow-ups due right now.', cnt > 0 ? 'success' : 'info');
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
      if (res.ok) showToast('Inbox counts reset to 0.', 'success');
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
      if (res.ok) showToast('Auto-heal completed ✓', 'success');
      break;
    }

    case 'delete-inbox': {
      const id = actionEl.dataset.inboxId;
      const res = await syncCall(`/api/email/inboxes/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        body: null,
        localMutator: (s) => {
          if (s.inboxes.length <= 1) return { ok: false, error: 'Kam se kam 1 inbox zaroori hai.' };
          s.inboxes = s.inboxes.filter((x) => x.id !== id);
          localNormalizeInboxes(s.inboxes);
          return { ok: true };
        }
      });
      if (res.ok) showToast('Email inbox deleted.', 'info');
      break;
    }

    case 'crm-advance-link': {
      const id = actionEl.dataset.crmId;
      const idemKey = `cs-adv-${id}-${Math.floor(Date.now() / 60000)}`;
      const res = await syncCall(`/api/crm/${encodeURIComponent(id)}/advance-link`, {
        method: 'POST',
        extraHeaders: { 'Idempotency-Key': idemKey },
        body: { sendEmail: true }
      });
      if (res.ok) {
        const payUrl = res.paymentLink?.shortUrl || '';
        const portalUrl = res.portalUrl || '';
        await copyToClipboard(`50% Advance (${res.paymentLink?.formattedAmount || ''}): ${payUrl}\nClient Portal: ${portalUrl}`, '50% Advance Link');
        showToast(`💳 50% Advance Link generated (${res.paymentLink?.mode === 'live_cashfree' ? 'Cashfree Live ✓' : 'UPI Fallback'})!`, 'success');
      }
      break;
    }

    case 'crm-send-demo': {
      const id = actionEl.dataset.crmId;
      showToast('🤖 Agent #7 building work & Demo Preview…', 'info');
      const res = await syncCall(`/api/crm/${encodeURIComponent(id)}/send-demo`, {
        method: 'POST',
        includeGeminiKey: true,
        body: { sendEmail: true }
      });
      if (res.ok) {
        const portalUrl = res.portalUrl || '';
        const finalUrl = res.finalPaymentLink?.shortUrl || '';
        await copyToClipboard(`Demo Preview Portal (first 25% unlocked): ${portalUrl}\nFinal 50% Balance Link (${res.finalPaymentLink?.formattedAmount || ''}): ${finalUrl}`, 'Demo Preview + Final Payment Link');
        showToast('🎬 Work Built + Demo Preview & Final 50% Link ready & copied!', 'success');
      }
      break;
    }

    case 'crm-final-handover': {
      const id = actionEl.dataset.crmId;
      const res = await syncCall(`/api/crm/${encodeURIComponent(id)}/final-handover`, {
        method: 'POST',
        body: { sendEmail: true }
      });
      if (res.ok) {
        const portalUrl = res.portalUrl || '';
        await copyToClipboard(`100% Full Handover Unlocked: ${portalUrl}\nDirect Download: ${res.downloadUrl || ''}`, '100% Full Handover Link');
        showToast('🎁 Final Paid! 100% Full Handover Portal unlocked & copied!', 'success');
      }
      break;
    }

    case 'crm-toggle-advance': {
      const id = actionEl.dataset.crmId;
      const client = appState.crmClients.find((c) => c.id === id);
      if (!client) return;
      const nextVal = !client.advancePaid;
      await optimisticSyncCall(`/api/crm/${encodeURIComponent(id)}`, {
        method: 'PUT',
        body: { advancePaid: nextVal },
        applyOptimistic: (s) => { const c = s.crmClients.find((x) => x.id === id); if (c) c.advancePaid = nextVal; }
      });
      break;
    }

    case 'crm-toggle-final': {
      const id = actionEl.dataset.crmId;
      const client = appState.crmClients.find((c) => c.id === id);
      if (!client) return;
      const nextVal = !client.finalPaid;
      await optimisticSyncCall(`/api/crm/${encodeURIComponent(id)}`, {
        method: 'PUT',
        body: { finalPaid: nextVal },
        applyOptimistic: (s) => { const c = s.crmClients.find((x) => x.id === id); if (c) c.finalPaid = nextVal; }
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
      if (res.ok) showToast('CRM client deleted.', 'info');
      break;
    }

    case 'export-csv':
      downloadTextFile('content-studio-crm-ledger.csv', exportCrmCsvString(appState.crmClients), 'text/csv;charset=utf-8');
      showToast('CRM CSV exported.', 'success');
      break;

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
      if (res.ok) showToast('AI Reels & Ads locked back to Standby.', 'warning');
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
      if (res.ok) showToast(`Promoted ${videoId} with Paid Ads!`, 'success');
      break;
    }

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
      if (res.ok) showToast('Main Focus Plan (★) updated everywhere!', 'success');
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

    case 'open-install-modal':
      openModal('install-modal');
      break;

    case 'clear-gemini-key':
      safeStorageRemove(STORAGE_KEY_GEMINI);
      saveLocalApiKeys({ GEMINI_API_KEY: '' });
      renderApp();
      showToast('Gemini key cleared (Built-in free AI active).', 'info');
      break;

    case 'export-json-backup':
      downloadTextFile('content-studio-backup.json', JSON.stringify(appState, null, 2), 'application/json');
      showToast('Backup JSON downloaded.', 'success');
      break;

    case 'confirm-clear-demo':
      openClearDemoConfirm();
      break;

    case 'confirm-reset-state':
      openConfirmModal('Restore full factory defaults (replaces current state)?', async () => {
        const res = await syncCall('/api/state/reset', {
          method: 'POST',
          body: {},
          localMutator: () => { appState = createLocalSeedState(); return { ok: true, state: appState }; }
        });
        if (res.ok) showToast('Factory defaults restored.', 'success');
      });
      break;

    default:
      break;
  }
}

/* --- Change Handler --- */
async function handleChange(e) {
  const el = e.target;
  const action = el.dataset.action;
  if (!action) return;

  switch (action) {
    case 'layout-toggle-checkbox': {
      const layout = normalizeLayoutConfig(appState.layoutConfig);
      const w = layout.widgets.find((item) => item.id === el.dataset.widgetId);
      if (w) {
        w.visible = Boolean(el.checked);
        await persistLayoutChange(layout, `${w.visible ? 'Shown' : 'Hidden'} "${w.title}"`);
      }
      break;
    }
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
      if (res.ok) showToast('Lead plan updated.', 'success');
      break;
    }
    case 'coach-plan-change': ui.coachPlanId = el.value; break;
    case 'coach-lang-change': ui.coachLanguage = el.value; break;
    case 'set-batch-size': ui.emailBatchSize = safeNumber(el.value, 6, { min: 1, max: 60 }); renderApp(); break;
    case 'inspector-market-change': {
      ui.inspectorMarket = el.value || 'ALL';
      ui.inspectorPage = 1;
      await fetchOutreachInspector();
      break;
    }
    case 'inspector-status-change': {
      ui.inspectorStatus = el.value || 'ALL';
      ui.inspectorPage = 1;
      await fetchOutreachInspector();
      break;
    }
    case 'crm-change-plan': {
      const id = el.dataset.crmId;
      const planId = el.value;
      const res = await syncCall(`/api/crm/${encodeURIComponent(id)}`, {
        method: 'PUT',
        body: { planId },
        localMutator: (s) => {
          const c = s.crmClients.find((x) => x.id === id);
          const p = s.plans.find((x) => x.id === planId);
          if (c && p) { c.planId = p.id; c.planName = p.name; c.price = p.price; c.currency = p.currency; c.deliverables = `${p.deliverables} + ${p.bonus}`; }
          return { ok: true };
        }
      });
      if (res.ok) showToast('CRM client plan updated.', 'success');
      break;
    }
    case 'crm-progress': {
      const id = el.dataset.crmId;
      const progress = safeNumber(el.value, 0, { min: 0, max: 100 });
      await optimisticSyncCall(`/api/crm/${encodeURIComponent(id)}`, {
        method: 'PUT',
        body: { progress },
        applyOptimistic: (s) => { const c = s.crmClients.find((x) => x.id === id); if (c) c.progress = progress; }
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

/* --- Form Submit Handler --- */
async function handleSubmit(e) {
  const form = e.target;
  if (!form || form.tagName !== 'FORM') return;
  e.preventDefault();

  // 0. Floating Master AI Control Agent Command Bar
  if (form.id === 'form-master-ai-cmd') {
    const inp = document.getElementById('input-master-ai-cmd');
    await executeMasterAiCommand(inp ? inp.value : '');
    return;
  }

  const data = Object.fromEntries(new FormData(form).entries());

  // 0B. Agent & Automation Rules Form
  if (form.id === 'form-automation-rules') {
    const defaultEmailCap = safeNumber(data.defaultEmailCap, 15, { min: 1, max: 50 });
    const warmupRampEnabled = data.warmupRampEnabled === 'true';
    const enforceUkSpelling = data.enforceUkSpelling === 'true';
    const defaultLanguage = ['hinglish', 'english_us', 'english_uk'].includes(data.defaultLanguage) ? data.defaultLanguage : 'hinglish';
    const marketMode = ['AUTO_TIMEZONE', 'GLOBAL_USD', 'INDIA_UPI'].includes(data.marketMode) ? data.marketMode : 'AUTO_TIMEZONE';
    const res = await syncCall('/api/settings', {
      method: 'PUT',
      body: { defaultEmailCap, warmupRampEnabled, enforceUkSpelling, defaultLanguage, marketMode },
      localMutator: (s) => {
        s.settings.defaultEmailCap = defaultEmailCap;
        s.settings.warmupRampEnabled = warmupRampEnabled;
        s.settings.enforceUkSpelling = enforceUkSpelling;
        s.settings.defaultLanguage = defaultLanguage;
        s.settings.marketMode = marketMode;
        return { ok: true };
      }
    });
    if (res.ok) showToast('🤖 Dual-Market Scheduler & Automation rules saved ✓', 'success');
    return;
  }

  // 0C. 1-Click Live Test Email Diagnostic
  if (form.id === 'form-send-test-email') {
    const toEmail = String(data.toEmail || '').trim().toLowerCase();
    if (!isValidEmail(toEmail)) {
      showToast('Please enter a valid recipient email address for the test email.', 'error');
      return;
    }
    ui.testEmailLoading = true;
    ui.lastTestEmailResult = null;
    renderApp();
    const res = await apiFetch('/api/email/send-test', {
      method: 'POST',
      timeoutMs: 18000,
      body: { toEmail, inboxId: data.inboxId || '' }
    });
    ui.testEmailLoading = false;
    if (!res.offline && res.state) {
      appState = res.state;
      persistLocalMirror();
    }
    if (!res.offline && res.ok) {
      const tr = res.delivery?.transport || 'relay';
      const msg = `Delivered to ${toEmail} from ${res.fromEmail} via ${tr} (${res.delivery?.messageId || 'ok'}). Check your Inbox / Spam folder!`;
      ui.lastTestEmailResult = { ok: true, message: msg };
      showToast(`✅ Real test email sent via ${tr}!`, 'success');
    } else {
      const errMsg = res.offline
        ? 'Offline mode active — open your live Render URL to send real emails.'
        : (res.error || 'Relay rejected test email.');
      ui.lastTestEmailResult = { ok: false, message: errMsg };
      showToast(`Test email failed: ${errMsg}`, 'error');
    }
    renderApp();
    return;
  }

  // 0D. Bulk Queue Real Prospect Emails
  if (form.id === 'form-add-recipients') {
    const emailsText = String(data.emailsText || '').trim();
    if (!emailsText) {
      showToast('Paste at least 1 real prospect email (1 per line).', 'error');
      return;
    }
    const res = await syncCall('/api/email/recipients', {
      method: 'POST',
      body: { emailsText, niche: data.niche || 'D2C Brand', market: data.market || 'IN' },
      localMutator: (s) => {
        if (!Array.isArray(s.emailOutboxQueue)) s.emailOutboxQueue = [];
        const lines = emailsText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
        let added = 0;
        for (const line of lines) {
          const parts = line.split(/[,\t|]+/).map((p) => p.trim()).filter(Boolean);
          const em = parts.find((p) => isValidEmail(p));
          if (!em || s.emailOutboxQueue.some((x) => x.email === em.toLowerCase())) continue;
          const rest = parts.filter((p) => p !== em);
          s.emailOutboxQueue.unshift({
            id: `outbox-${Date.now()}-${added + 1}`,
            name: rest[0] || em.split('@')[0],
            email: em.toLowerCase(),
            niche: rest[1] || data.niche || 'D2C Brand',
            market: rest[2] || data.market || 'IN',
            status: 'Pending',
            sentAt: null,
            sentFrom: '',
            transport: '',
            lastError: '',
            isDemo: false
          });
          added += 1;
        }
        return added > 0 ? { ok: true, added } : { ok: false, error: 'No new valid emails found.' };
      }
    });
    if (res.ok) showToast(`📬 Queued ${res.added || 1} real prospect email(s) ✓`, 'success');
    return;
  }

  // 0E. Auto-Pilot Scheduler Settings (Full Autonomous Mode: Auto-Hunt, Follow-Ups, Auto-Reply)
  if (form.id === 'form-autopilot-config') {
    const enabled = data.enabled === 'true';
    const autoHuntEnabled = data.autoHuntEnabled !== 'false';
    const autoFollowUpEnabled = data.autoFollowUpEnabled !== 'false';
    const autoReplyEnabled = data.autoReplyEnabled !== 'false';
    const batchSizePerRun = safeNumber(data.batchSizePerRun, 3, { min: 1, max: 15 });
    const intervalMinutes = safeNumber(data.intervalMinutes, 15, { min: 5, max: 180 });
    const res = await syncCall('/api/email/autopilot', {
      method: 'PUT',
      body: { enabled, autoHuntEnabled, autoFollowUpEnabled, autoReplyEnabled, batchSizePerRun, intervalMinutes },
      localMutator: (s) => {
        s.autoPilot = { ...(s.autoPilot || {}), enabled, autoHuntEnabled, autoFollowUpEnabled, autoReplyEnabled, batchSizePerRun, intervalMinutes };
        return { ok: true };
      }
    });
    if (res.ok) {
      showToast(
        enabled
          ? `🤖 Auto-Pilot ON: ${batchSizePerRun} emails/${intervalMinutes}m · Auto-Hunt ${autoHuntEnabled ? 'ON' : 'OFF'} · Follow-Ups ${autoFollowUpEnabled ? 'ON' : 'OFF'}!`
          : 'Auto-Pilot paused.',
        enabled ? 'success' : 'info'
      );
    }
    return;
  }

  // 0E-V4. Scrape & Review Brand Profile + Competitor URLs before launching Async Pack Job
  if (form.id === 'form-v4-pack-scrape') {
    ui.packStudio.draft = { ...ui.packStudio.draft, ...data };
    ui.packStudio.previewLoading = true;
    renderApp();
    const res = await apiFetch('/api/jobs/scrape-preview', {
      method: 'POST',
      includeGeminiKey: true,
      timeoutMs: 25000,
      body: {
        brandName: data.brandName || '',
        website: data.website || '',
        marketMode: data.marketMode || 'INDIA',
        clientBrief: data.clientBrief || '',
        competitorUrls: String(data.competitorUrls || '').split(/[\n,]+/).map((s) => s.trim()).filter(Boolean)
      }
    });
    ui.packStudio.previewLoading = false;
    if (!res.offline && res.ok) {
      ui.packStudio.preview = res;
      showToast(
        res.needsManualReview
          ? 'Review alert: Junk/directory text detected — edit clean Brand Name before launching!'
          : `Clean BrandProfile ready (${res.skuCountFound || 0} real SKUs extracted). Click Step 2 to generate!`,
        res.needsManualReview ? 'warning' : 'success'
      );
    } else {
      showToast(res.error || 'Storefront scraping requires online server.', 'warning');
    }
    renderApp();
    return;
  }

  // 0F. REAL Live Internet Business Lead Hunter Form
  if (form.id === 'form-live-hunt') {
    ui.liveHuntLoading = true;
    ui.lastLiveHuntResult = null;
    renderApp();
    const res = await apiFetch('/api/hunts/live-discover', {
      method: 'POST',
      includeGeminiKey: true,
      timeoutMs: 30000,
      body: {
        country: data.country || 'IN',
        niche: data.niche || '',
        customQuery: data.customQuery || '',
        maxLeads: safeNumber(data.maxLeads, 6, { min: 1, max: 15 })
      }
    });
    ui.liveHuntLoading = false;
    if (!res.offline && res.ok) {
      if (res.state) {
        appState = res.state;
        persistLocalMirror();
      }
      if (res.integrations) ui.serverIntegrations = res.integrations;
      ui.lastLiveHuntResult = res.liveHunt || { totalDiscovered: 0, hint: 'Completed.' };
      showToast(
        ui.lastLiveHuntResult.totalDiscovered > 0
          ? `🔍 Found ${ui.lastLiveHuntResult.totalDiscovered} real business(es): ${ui.lastLiveHuntResult.addedEmailCount} email + ${ui.lastLiveHuntResult.addedManualCount} DM queue!`
          : (ui.lastLiveHuntResult.hint || 'No new contacts returned — add free SERPER_API_KEY in Settings.'),
        ui.lastLiveHuntResult.totalDiscovered > 0 ? 'success' : 'info'
      );
    } else {
      ui.lastLiveHuntResult = { totalDiscovered: 0, hint: res.error || 'Live internet hunting requires online Render server.' };
      showToast(ui.lastLiveHuntResult.hint, 'warning');
    }
    renderApp();
    return;
  }

  // 1. Bulk Replace All Demo Emails With User's Real Emails (Settings OR inline inside API Auto)
  if (form.id === 'form-replace-all-emails' || form.id === 'form-replace-all-emails-inline') {
    const emailsText = String(data.emailsText || '').trim();
    const list = [...new Set(emailsText.split(/[\n,;]+/).map((x) => x.trim().toLowerCase()).filter(Boolean))];
    if (list.length === 0) {
      showToast('Kam se kam 1 valid email ID likhein (har line mein ek).', 'error');
      return;
    }
    const bad = list.find((em) => !isValidEmail(em));
    if (bad) {
      showToast(`Galat email format: ${bad}`, 'error');
      return;
    }
    const dailyCap = safeNumber(data.dailyCap, 15, { min: 1, max: 100 });
    const provider = String(data.provider || 'Gmail Apps Script (HTTPS 443)');
    const res = await syncCall('/api/email/inboxes/replace-all', {
      method: 'POST',
      body: { emails: list, provider, dailyCap },
      localMutator: (s) => {
        s.inboxes = list.map((email, idx) => ({
          id: `inbox-user-${Date.now()}-${idx + 1}`,
          label: `Inbox #${idx + 1}`,
          email,
          provider,
          transport: 'https_gas_relay',
          dailyCap,
          sentToday: 0,
          health: 100,
          consecutiveFailures: 0,
          status: idx === 0 ? 'SENDING NOW' : 'STANDBY QUEUE',
          cooldownUntil: null,
          lastError: ''
        }));
        localNormalizeInboxes(s.inboxes);
        return { ok: true };
      }
    });
    if (res.ok) showToast(`Saare demo emails replaced — ${list.length} real sender email(s) saved ✓`, 'success');
    return;
  }

  // 2. Save Individual Inbox Email & Daily Cap (Explicit Save Button!)
  if (form.dataset.form === 'save-inbox') {
    const id = form.dataset.inboxId;
    const email = String(data.email || '').trim();
    const dailyCap = safeNumber(data.dailyCap, 15, { min: 1, max: 100 });
    if (!isValidEmail(email)) {
      showToast('Please enter a valid email address.', 'error');
      return;
    }
    const res = await syncCall(`/api/email/inboxes/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: { email, dailyCap },
      localMutator: (s) => {
        const ib = s.inboxes.find((x) => x.id === id);
        if (ib) { ib.email = email; ib.dailyCap = dailyCap; }
        localNormalizeInboxes(s.inboxes);
        return { ok: true };
      }
    });
    if (res.ok) {
      showToast(dailyCap > 50 ? `Saved ${email} (⚠ Cap > 50 spam risk)` : `Saved ${email} (Cap: ${dailyCap}/day) ✓`, dailyCap > 50 ? 'warning' : 'success');
    }
    return;
  }

  // 3. Save API Key Forms (Gemini / Lead Search / Email / Cashfree / Meta / Cloud DB)
  if (form.id === 'form-api-gemini') {
    await saveRuntimeKeys({ GEMINI_API_KEY: String(data.GEMINI_API_KEY || '').trim() }, 'Gemini AI Key');
    return;
  }
  if (form.id === 'form-api-leadsearch') {
    await saveRuntimeKeys({
      SERPER_API_KEY: String(data.SERPER_API_KEY || '').trim(),
      TAVILY_API_KEY: String(data.TAVILY_API_KEY || '').trim()
    }, 'Lead Search API Keys');
    return;
  }
  if (form.id === 'form-api-persistence') {
    await saveRuntimeKeys({
      UPSTASH_REDIS_REST_URL: String(data.UPSTASH_REDIS_REST_URL || '').trim(),
      UPSTASH_REDIS_REST_TOKEN: String(data.UPSTASH_REDIS_REST_TOKEN || '').trim()
    }, 'Upstash Cloud DB Keys');
    return;
  }
  if (form.id === 'form-api-email' || form.id === 'form-api-email-quick') {
    await saveRuntimeKeys({
      BREVO_API_KEY: String(data.BREVO_API_KEY || '').trim(),
      RESEND_API_KEY: String(data.RESEND_API_KEY || '').trim(),
      GAS_EMAIL_RELAY_URL: String(data.GAS_EMAIL_RELAY_URL || '').trim(),
      GAS_EMAIL_RELAY_SECRET: String(data.GAS_EMAIL_RELAY_SECRET || '').trim(),
      ...(form.id === 'form-api-email' ? {
        SMTP_HOST: String(data.SMTP_HOST || '').trim(),
        SMTP_PORT: String(data.SMTP_PORT || '465').trim(),
        SMTP_USER: String(data.SMTP_USER || '').trim(),
        SMTP_PASS: String(data.SMTP_PASS || '').trim()
      } : {})
    }, 'Email Relay Keys');
    return;
  }
  if (form.id === 'form-api-cashfree') {
    const cfAppId = String(data.CASHFREE_APP_ID || '').trim();
    const cfSecret = String(data.CASHFREE_SECRET_KEY || '').trim();
    const cfEnv = String(data.CASHFREE_ENV || 'SANDBOX').trim().toUpperCase() === 'PRODUCTION' ? 'PRODUCTION' : 'SANDBOX';
    const cfApiVer = String(data.CASHFREE_API_VERSION || '2026-01-01').trim() || '2026-01-01';
    const cfFallback = String(data.CASHFREE_PAYMENT_LINK_BASE || '').trim();
    const stripeLink = String(data.STRIPE_PAYMENT_LINK_URL || '').trim();
    const wiseLink = String(data.WISE_PAYMENT_LINK_URL || '').trim();
    await saveRuntimeKeys({
      CASHFREE_APP_ID: cfAppId,
      ...(cfSecret ? { CASHFREE_SECRET_KEY: cfSecret } : {}),
      CASHFREE_ENV: cfEnv,
      CASHFREE_API_VERSION: cfApiVer,
      CASHFREE_PAYMENT_LINK_BASE: cfFallback,
      STRIPE_PAYMENT_LINK_URL: stripeLink,
      WISE_PAYMENT_LINK_URL: wiseLink
    }, 'Cashfree & Global Payment Keys');
    // Clear secret input from DOM immediately so CASHFREE_SECRET_KEY never stays in page HTML
    const secretEl = form.querySelector('input[name="CASHFREE_SECRET_KEY"]');
    if (secretEl) secretEl.value = '';
    await syncCall('/api/settings', {
      method: 'PUT',
      body: {
        cashfreeEnv: cfEnv,
        ...(cfFallback ? { cashfreeLinkBase: cfFallback } : {}),
        ...(stripeLink ? { stripeLinkBase: stripeLink } : {}),
        ...(wiseLink ? { wiseLinkBase: wiseLink } : {})
      },
      localMutator: (s) => {
        s.settings.cashfreeEnv = cfEnv;
        if (cfFallback) s.settings.cashfreeLinkBase = cfFallback;
        if (stripeLink) s.settings.stripeLinkBase = stripeLink;
        if (wiseLink) s.settings.wiseLinkBase = wiseLink;
        return { ok: true };
      }
    });
    return;
  }
  if (form.id === 'form-api-meta') {
    await saveRuntimeKeys({
      META_VERIFY_TOKEN: String(data.META_VERIFY_TOKEN || '').trim(),
      META_APP_SECRET: String(data.META_APP_SECRET || '').trim(),
      META_IG_ACCESS_TOKEN: String(data.META_IG_ACCESS_TOKEN || '').trim(),
      META_WA_ACCESS_TOKEN: String(data.META_WA_ACCESS_TOKEN || '').trim(),
      META_WA_PHONE_NUMBER_ID: String(data.META_WA_PHONE_NUMBER_ID || '').trim()
    }, 'Meta Instagram & WhatsApp Keys');
    return;
  }

  if (form.id === 'form-add-lead') {
    const name = String(data.name || '').trim();
    const handle = String(data.handle || '').trim();
    if (!name || !handle) {
      showToast('Client Name aur Handle/Phone dono zaroori hain.', 'error');
      return;
    }
    const res = await syncCall('/api/leads', {
      method: 'POST',
      body: data,
      localMutator: (s) => {
        if (s.leads.some((l) => normalizeHandle(l.handle) === normalizeHandle(handle))) {
          return { ok: false, error: `"${handle}" pehle se list mein hai.` };
        }
        const cur = data.market === 'IN' ? 'INR' : 'USD';
        const p = findPlanOrFocus(s.plans, data.planId, cur);
        s.leads.unshift({
          id: `lead-${Date.now()}`,
          name,
          niche: String(data.niche || 'D2C Brand').trim(),
          channel: data.channel || 'Instagram Cold DM',
          handle,
          email: isValidEmail(String(data.email || '').trim()) ? String(data.email || '').trim().toLowerCase() : '',
          market: data.market || 'IN',
          currency: cur,
          language: data.market === 'IN' ? 'hinglish' : data.market === 'UK' ? 'english_uk' : 'english_us',
          britishEnglish: data.market === 'UK',
          planId: p.id,
          status: 'Pending',
          stage: 1,
          lastClientReply: '',
          lastAiReply: '',
          isDemo: false,
          isSample: false,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString()
        });
        return { ok: true };
      }
    });
    if (res.ok) {
      ui.showAddLeadForm = false;
      showToast(`Added genuine lead "${name}" to Queue ✓`, 'success');
    }
    return;
  }

  if (form.id === 'form-fulfill-services') {
    const clientName = String(data.clientName || '').trim();
    const clientBrief = String(data.clientBrief || '').trim();
    if (!clientName || !clientBrief) {
      showToast('Client Name aur Customer Description dono zaroori hain.', 'error');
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
      showToast(`Agent #7 ne ${clientName} ki poori services ready kar di!`, 'success');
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
      showToast(`Agent #7 ne ${clientName} ki poori services ready kar di!`, 'success');
    }
    renderApp();
    return;
  }

  if (form.id === 'form-add-inbox') {
    const email = String(data.email || '').trim();
    const dailyCap = safeNumber(data.dailyCap, 15, { min: 1, max: 100 });
    if (!isValidEmail(email)) {
      showToast('Please enter a valid email address.', 'error');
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
          health: 100,
          consecutiveFailures: 0,
          status: 'STANDBY QUEUE',
          cooldownUntil: null,
          lastError: ''
        });
        localNormalizeInboxes(s.inboxes);
        return { ok: true };
      }
    });
    if (res.ok) showToast(`Added ${email} to sending pool ✓`, 'success');
    return;
  }

  if (form.id === 'form-sim-ig' || form.id === 'form-sim-wa' || form.id === 'form-sim-lead' || form.id === 'form-sim-cashfree') {
    if (appState.settings?.appMode === 'live') {
      showToast('Demo simulations are blocked in LIVE MODE. Switch to TRY / DEMO Mode to test.', 'warning');
      return;
    }
  }
  if (form.id === 'form-sim-ig') {
    const res = await syncCall('/api/webhooks/simulate/instagram', { method: 'POST', body: data });
    if (res.ok) showToast(res.simulation?.triggered ? `IG Triggered (${res.simulation.keyword})!` : res.simulation?.reason || 'Processed.', 'success');
    return;
  }
  if (form.id === 'form-sim-wa') {
    const res = await syncCall('/api/webhooks/simulate/whatsapp', { method: 'POST', body: { phone: data.phone, optIn: data.optIn === 'true', within24hWindow: true } });
    if (res.ok) showToast('WhatsApp Opt-In verified ✓', 'success');
    return;
  }
  if (form.id === 'form-sim-lead') {
    const res = await syncCall('/api/webhooks/simulate/new-lead', { method: 'POST', body: data });
    if (res.ok) showToast('Form lead captured & brochure ready ✓', 'success');
    return;
  }
  if (form.id === 'form-sim-cashfree') {
    const res = await syncCall('/api/webhooks/simulate/cashfree', { method: 'POST', body: { type: 'PAYMENT_LINK_EVENT', link_status: 'PAID', ...data } });
    if (res.ok) showToast(`Cashfree synced ${data.handle} in CRM ✓`, 'success');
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
    if (res.ok) showToast(`AI Reels & Ads APPROVED (₹${monthlyBudgetInr.toLocaleString('en-IN')}/mo)!`, 'success');
    return;
  }

  if (form.id === 'form-new-reel') {
    const videoId = String(data.videoId || '').trim();
    const title = String(data.title || '').trim();
    if (!videoId || !title) { showToast('Enter Video ID & Title.', 'error'); return; }
    const res = await syncCall('/api/reels/queue', {
      method: 'POST',
      body: { platform: data.platform, videoId, title },
      localMutator: (s) => localQueueReel(s, data.platform, videoId, title)
    });
    if (res.ok) showToast(`Queued ${videoId} ✓`, 'success');
    return;
  }

  if (form.dataset.form === 'edit-plan') {
    const pid = form.dataset.planId;
    const price = safeNumber(data.price, -1);
    if (price <= 0 || !String(data.name || '').trim()) {
      showToast('Plan name and positive price (> 0) required.', 'error');
      return;
    }
    const res = await syncCall(`/api/plans/${encodeURIComponent(pid)}`, {
      method: 'PUT',
      body: { name: data.name, price, assetCount: safeNumber(data.assetCount, 20, { min: 1 }), deliverables: data.deliverables, bonus: data.bonus },
      localMutator: (s) => {
        const p = s.plans.find((x) => x.id === pid);
        if (p) {
          p.name = data.name.trim(); p.price = price; p.assetCount = safeNumber(data.assetCount, 20, { min: 1 });
          p.deliverables = data.deliverables.trim(); p.bonus = String(data.bonus || '').trim();
          for (const c of s.crmClients) {
            if (c.planId === p.id) { c.planName = p.name; c.price = p.price; c.deliverables = `${p.deliverables} + ${p.bonus}`; }
          }
        }
        return { ok: true };
      }
    });
    if (res.ok) showToast(`Saved ${data.name} everywhere ✓`, 'success');
    return;
  }

  if (form.id === 'form-add-plan') {
    const price = safeNumber(data.price, -1);
    if (!String(data.name || '').trim() || price <= 0 || !String(data.deliverables || '').trim()) {
      showToast('Plan name, positive price, and deliverables required.', 'error');
      return;
    }
    const res = await syncCall('/api/plans', {
      method: 'POST',
      body: { ...data, price, assetCount: safeNumber(data.assetCount, 30, { min: 1 }), isRetainer: /retainer|month/i.test(data.name) },
      localMutator: (s) => {
        s.plans.push({
          id: `plan-${Date.now()}`, currency: data.currency || 'INR', name: data.name.trim(), price,
          assetCount: safeNumber(data.assetCount, 30, { min: 1 }), deliverables: data.deliverables.trim(),
          bonus: String(data.bonus || 'FREE Hashtags').trim(), deliveryHours: 48, edgeNote: '+10% extra copy', isFocus: false, isRetainer: /retainer|month/i.test(data.name)
        });
        return { ok: true };
      }
    });
    if (res.ok) showToast(`Added plan "${data.name}" ✓`, 'success');
    return;
  }

  if (form.id === 'form-add-review') {
    const res = await syncCall('/api/reviews', {
      method: 'POST',
      body: { clientName: data.clientName, rating: safeNumber(data.rating, 5, { min: 1, max: 5 }), quote: data.quote },
      localMutator: (s) => {
        if (!String(data.clientName || '').trim() || !String(data.quote || '').trim()) return { ok: false, error: 'Name & feedback required.' };
        s.reviews.unshift({ id: `rev-${Date.now()}`, clientName: data.clientName.trim(), market: 'IN', rating: safeNumber(data.rating, 5), quote: data.quote.trim(), isDemo: false, isSample: false, createdAt: new Date().toISOString() });
        return { ok: true };
      }
    });
    if (res.ok) showToast('Saved verified review ✓', 'success');
    return;
  }

  if (form.id === 'form-extract-email') {
    const url = String(data.url || '').trim();
    if (!url) return;
    const res = await apiFetch('/api/hunts/extract-email', { method: 'POST', body: { url } });
    ui.extractEmailResult = !res.offline && res.ok
      ? (res.emails.length > 0 ? `Found email(s): ${res.emails.join(', ')}` : `No public email found on ${res.url}.`)
      : (res.error || 'Could not inspect URL.');
    renderApp();
    return;
  }

  if (form.id === 'form-settings') {
    const cfEnv = String(data.cashfreeEnv || 'SANDBOX').trim().toUpperCase() === 'PRODUCTION' ? 'PRODUCTION' : 'SANDBOX';
    const res = await syncCall('/api/settings', {
      method: 'PUT',
      body: {
        agencyName: data.agencyName,
        upiId: data.upiId,
        cashfreeLinkBase: data.cashfreeLinkBase,
        cashfreeEnv: cfEnv,
        stripeLinkBase: data.stripeLinkBase,
        wiseLinkBase: data.wiseLinkBase,
        fxUsdToInr: safeNumber(data.fxUsdToInr, 85, { min: 1, max: 500 }),
        dailyClientGoal: safeNumber(data.dailyClientGoal, 20, { min: 1, max: 200 }),
        weeklySprintGoal: safeNumber(data.weeklySprintGoal, 10, { min: 1, max: 100 })
      },
      localMutator: (s) => {
        s.settings.agencyName = data.agencyName || s.settings.agencyName;
        s.settings.upiId = data.upiId || s.settings.upiId;
        s.settings.cashfreeLinkBase = data.cashfreeLinkBase ?? s.settings.cashfreeLinkBase;
        s.settings.cashfreeEnv = cfEnv;
        s.settings.stripeLinkBase = data.stripeLinkBase ?? s.settings.stripeLinkBase;
        s.settings.wiseLinkBase = data.wiseLinkBase ?? s.settings.wiseLinkBase;
        s.settings.fxUsdToInr = safeNumber(data.fxUsdToInr, 85, { min: 1, max: 500 });
        s.settings.dailyClientGoal = safeNumber(data.dailyClientGoal, 20, { min: 1, max: 200 });
        s.settings.weeklySprintGoal = safeNumber(data.weeklySprintGoal, 10, { min: 1, max: 100 });
        return { ok: true };
      }
    });
    if (res.ok) showToast('Agency Info, UPI, Cashfree & Global Links saved ✓', 'success');
  }
}

/* --- Safe Grip-Handle Drag-and-Drop Widget Reordering (Never Hijacks Normal Clicks/Scrolls!) --- */
function bindWidgetDragAndDrop() {
  document.addEventListener('dragstart', (e) => {
    const handle = e.target.closest('.drag-handle[data-drag-widget]');
    if (!handle) return;
    const widgetId = handle.dataset.dragWidget;
    ui.dragWidgetId = widgetId;
    const card = handle.closest('[data-widget-id]');
    if (card) card.classList.add('is-dragging');
    if (e.dataTransfer) {
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', widgetId);
    }
  });

  document.addEventListener('dragover', (e) => {
    if (!ui.dragWidgetId) return;
    const target = e.target.closest('[data-widget-id]');
    if (!target || target.dataset.widgetId === ui.dragWidgetId) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
    document.querySelectorAll('.is-drag-over').forEach((el) => {
      if (el !== target) el.classList.remove('is-drag-over');
    });
    target.classList.add('is-drag-over');
  });

  document.addEventListener('dragleave', (e) => {
    const target = e.target.closest('[data-widget-id]');
    if (target && !target.contains(e.relatedTarget)) {
      target.classList.remove('is-drag-over');
    }
  });

  document.addEventListener('drop', (e) => {
    if (!ui.dragWidgetId) return;
    const target = e.target.closest('[data-widget-id]');
    const sourceId = ui.dragWidgetId;
    ui.dragWidgetId = null;
    document.querySelectorAll('.is-dragging, .is-drag-over').forEach((el) => {
      el.classList.remove('is-dragging', 'is-drag-over');
    });
    if (!target) return;
    e.preventDefault();
    const targetId = target.dataset.widgetId;
    if (sourceId && targetId && sourceId !== targetId) {
      reorderWidgets(sourceId, targetId);
    }
  });

  document.addEventListener('dragend', () => {
    ui.dragWidgetId = null;
    document.querySelectorAll('.is-dragging, .is-drag-over').forEach((el) => {
      el.classList.remove('is-dragging', 'is-drag-over');
    });
  });
}

/* --- Ultra-Lightweight 60fps Liquid-Glass Motion, Autonomous 3D Backdrop & Hover Popover Engine --- */
let obysRevealObserver = null;
let currentBgUrl = PROCEDURAL_STUDIO_EMBLEM_DATA_URI;

function syncAmbientBackdrop(tab) {
  const entry = TAB_BACKDROPS[tab] || TAB_BACKDROPS.analytics;
  const backdrop = document.getElementById('glass-backdrop');
  if (backdrop) {
    backdrop.dataset.activeTab = tab || 'analytics';
  }
  const revealTag = document.getElementById('obys-cursor-reveal-tag');
  if (revealTag && entry?.label) {
    revealTag.textContent = entry.label;
  }
}

function observeObysReveals({ isTabChange = false } = {}) {
  const main = document.getElementById('main-content');
  if (!main) return;
  const vh = typeof window !== 'undefined' ? (window.innerHeight || 900) : 900;
  // Auto-enhance every major liquid-glass block across ALL pages with staggered scroll animation
  const candidates = main.querySelectorAll('.card, .kpi-tile, .plan-card, .lead-card, .crm-row-card, .accordion-card, .quickstart-bar');
  candidates.forEach((el, idx) => {
    if (!isTabChange) {
      const rect = el.getBoundingClientRect();
      // Same-tab state update (e.g. clicking Run on an agent): never hide/blink already-visible cards!
      if (rect.top < vh + 60) {
        el.classList.add('obys-reveal', 'is-visible', 'is-instant');
        return;
      }
    }
    if (!el.classList.contains('obys-reveal')) {
      el.classList.add('obys-reveal');
      if (!el.style.getPropertyValue('--stagger')) {
        el.style.setProperty('--stagger', String(idx % 4));
      }
    }
  });

  // Also ensure any pre-marked .obys-reveal elements already on screen don't blink on same-tab updates
  if (!isTabChange) {
    main.querySelectorAll('.obys-reveal:not(.is-visible)').forEach((el) => {
      if (el.getBoundingClientRect().top < vh + 60) {
        el.classList.add('is-visible', 'is-instant');
      }
    });
  }

  const nodes = main.querySelectorAll('.obys-reveal:not(.is-visible)');
  if (!nodes.length) return;
  if (typeof window === 'undefined' || !('IntersectionObserver' in window) || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    nodes.forEach((n) => n.classList.add('is-visible'));
    return;
  }
  if (!obysRevealObserver) {
    obysRevealObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible');
            obysRevealObserver.unobserve(entry.target);
          }
        }
      },
      { rootMargin: '0px 0px -18px 0px', threshold: 0.03 }
    );
  }
  nodes.forEach((n) => obysRevealObserver.observe(n));
}

function runObysPreloader() {
  const el = document.getElementById('obys-preloader');
  const numEl = document.getElementById('obys-preloader-num');
  if (!el || !numEl) return;

  try {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || window.sessionStorage.getItem('cs_obys_preloader_seen') === '1') {
      el.hidden = true;
      return;
    }
    window.sessionStorage.setItem('cs_obys_preloader_seen', '1');
  } catch {
    el.hidden = true;
    return;
  }

  el.hidden = false;
  let dismissed = false;
  const dismiss = () => {
    if (dismissed) return;
    dismissed = true;
    numEl.textContent = '100';
    el.classList.add('is-leaving');
    setTimeout(() => { el.hidden = true; }, 520);
  };
  el.addEventListener('click', dismiss, { once: true });

  const start = performance.now();
  const duration = 520;
  const tick = (now) => {
    if (dismissed) return;
    const progress = Math.min(1, (now - start) / duration);
    const eased = 1 - Math.pow(1 - progress, 3);
    const val = Math.round(eased * 100);
    numEl.textContent = String(val).padStart(2, '0');
    if (progress < 1) {
      requestAnimationFrame(tick);
    } else {
      setTimeout(dismiss, 90);
    }
  };
  requestAnimationFrame(tick);
}

function bindObysAmbientAndCursorReveal() {
  if (typeof window === 'undefined' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    return;
  }

  const stage = document.getElementById('obys-ambient-stage');
  const glow = document.getElementById('obys-cursor-glow');
  const reveal = document.getElementById('obys-cursor-reveal');
  const revealImg = document.getElementById('obys-cursor-reveal-img');
  const revealTag = document.getElementById('obys-cursor-reveal-tag');
  const finePointer = window.matchMedia('(pointer: fine)').matches;

  let scrollYNorm = 0;
  let targetX = window.innerWidth * 0.5;
  let targetY = window.innerHeight * 0.4;
  let curX = targetX;
  let curY = targetY;
  let revealVisible = false;
  let rafId = 0;

  const scheduleFrame = () => {
    if (!rafId) rafId = requestAnimationFrame(step);
  };

  const step = () => {
    rafId = 0;
    const dx = targetX - curX;
    const dy = targetY - curY;
    curX += dx * 0.14;
    curY += dy * 0.14;

    if (stage) {
      const px = finePointer ? ((curX / Math.max(1, window.innerWidth)) - 0.5) * -18 : 0;
      const py = (finePointer ? ((curY / Math.max(1, window.innerHeight)) - 0.5) * -14 : 0) - scrollYNorm * 22;
      stage.style.setProperty('--bg-px', `${px.toFixed(1)}px`);
      stage.style.setProperty('--bg-py', `${py.toFixed(1)}px`);
    }

    if (finePointer && glow) {
      glow.style.transform = `translate3d(${curX.toFixed(1)}px, ${curY.toFixed(1)}px, 0)`;
    }

    if (finePointer && reveal) {
      const tilt = Math.max(-7, Math.min(7, dx * 0.14));
      const scale = revealVisible ? 1 : 0.84;
      const preferRight = curX < window.innerWidth * 0.68;
      const rawX = preferRight ? curX + 195 : curX - 195;
      const offsetX = Math.min(window.innerWidth - 175, Math.max(175, rawX));
      const offsetY = Math.min(window.innerHeight - 130, Math.max(120, curY + 12));
      reveal.style.transform = `translate3d(${offsetX.toFixed(1)}px, ${offsetY.toFixed(1)}px, 0) scale(${scale}) rotate(${tilt.toFixed(2)}deg)`;
    }

    if (Math.abs(dx) > 0.35 || Math.abs(dy) > 0.35) {
      scheduleFrame();
    }
  };

  // GPU-only scroll parallax across Mobile, Tablet & PC
  window.addEventListener('scroll', () => {
    const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    scrollYNorm = Math.min(1, Math.max(0, window.scrollY / maxScroll));
    scheduleFrame();
  }, { passive: true });

  if (!finePointer) return;

  let activeBtn = null;
  document.addEventListener('pointermove', (e) => {
    targetX = e.clientX;
    targetY = e.clientY;
    if (glow && !glow.classList.contains('is-on')) glow.classList.add('is-on');

    // Interactive Hover-Reveal Preview (strictly procedural data-URI, zero external image requests)
    const hoverTrigger = e.target.closest('.obys-hover-media');
    if (hoverTrigger && reveal && revealImg) {
      const label = hoverTrigger.dataset.revealLabel || '';
      if (revealImg.getAttribute('src') !== currentBgUrl) {
        revealImg.setAttribute('src', currentBgUrl);
      }
      if (revealTag) revealTag.textContent = label;
      revealVisible = true;
      reveal.classList.add('is-active');
    } else if (revealVisible && reveal) {
      revealVisible = false;
      reveal.classList.remove('is-active');
    }

    // Subtle magnetic CTA micro-interaction
    const btn = e.target.closest('.obys-magnetic');
    if (activeBtn && activeBtn !== btn) {
      activeBtn.style.transform = '';
      activeBtn = null;
    }
    if (btn && !btn.disabled) {
      activeBtn = btn;
      const rect = btn.getBoundingClientRect();
      const bx = Math.max(-5, Math.min(5, ((e.clientX - rect.left) / rect.width - 0.5) * 10));
      const by = Math.max(-4, Math.min(4, ((e.clientY - rect.top) / rect.height - 0.5) * 8));
      btn.style.transform = `translate3d(${bx.toFixed(1)}px, ${(by - 2).toFixed(1)}px, 0) scale(1.035)`;
    }

    scheduleFrame();
  }, { passive: true });

  document.addEventListener('pointerleave', () => {
    if (reveal) { revealVisible = false; reveal.classList.remove('is-active'); }
    if (glow) glow.classList.remove('is-on');
  }, { passive: true });

  document.addEventListener('pointerout', (e) => {
    if (activeBtn && (!e.relatedTarget || !activeBtn.contains(e.relatedTarget))) {
      activeBtn.style.transform = '';
      activeBtn = null;
    }
  }, { passive: true });
}

function bindDebouncedSearchAndChartTooltips() {
  const applyDebouncedSearch = debounce((scope, val, inputId) => {
    if (scope === 'leads') { ui.searchLeads = val; ui.leadsPage = 1; }
    if (scope === 'crm') { ui.searchCrm = val; ui.crmPage = 1; }
    if (scope === 'outbox') { ui.searchOutbox = val; ui.outboxPage = 1; }
    if (scope === 'inspector') {
      ui.inspectorSearch = val;
      ui.inspectorPage = 1;
      fetchOutreachInspector().then(() => {
        if (inputId) {
          const nextInput = document.getElementById(inputId) || document.querySelector('[data-debounced-search="inspector"]');
          if (nextInput) {
            nextInput.focus();
            try { nextInput.setSelectionRange(val.length, val.length); } catch { /* ignore */ }
          }
        }
      });
      return;
    }
    renderApp();
    if (inputId) {
      const nextInput = document.getElementById(inputId) || document.querySelector(`[data-debounced-search="${scope}"]`);
      if (nextInput) {
        nextInput.focus();
        try { nextInput.setSelectionRange(val.length, val.length); } catch { /* ignore */ }
      }
    }
  }, 300);

  document.addEventListener('input', (e) => {
    const inp = e.target.closest('[data-debounced-search]');
    if (!inp) return;
    applyDebouncedSearch(inp.dataset.debouncedSearch, inp.value || '', inp.id || '');
  });

  const tip = document.getElementById('glass-chart-tooltip');
  if (!tip) return;

  let activeTipNode = null;
  document.addEventListener('pointermove', (e) => {
    if (e.pointerType && e.pointerType !== 'mouse' && e.pointerType !== 'pen') {
      if (!tip.hidden) tip.hidden = true;
      return;
    }
    const node = e.target.closest('[data-tip-title]');
    if (!node) {
      if (!tip.hidden) tip.hidden = true;
      activeTipNode = null;
      return;
    }
    if (node !== activeTipNode) {
      activeTipNode = node;
      const title = node.getAttribute('data-tip-title') || '';
      const val = node.getAttribute('data-tip-val') || '';
      tip.innerHTML = `<div class="glass-tip-head">${escapeHtml(title)}</div><div class="glass-tip-body mono">${escapeHtml(val)}</div>`;
    }
    if (tip.hidden) tip.hidden = false;
    const tipW = Math.min(340, tip.offsetWidth || 240);
    const tipH = tip.offsetHeight || 54;
    const x = Math.min(window.innerWidth - tipW - 14, Math.max(12, e.clientX + 16));
    const y = e.clientY - tipH - 14 > 12 ? (e.clientY - tipH - 14) : Math.min(window.innerHeight - tipH - 14, e.clientY + 18);
    tip.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`;
  }, { passive: true });

  document.addEventListener('pointerleave', () => {
    if (!tip.hidden) tip.hidden = true;
    activeTipNode = null;
  }, { passive: true });
}

/* --- Boot --- */
async function init() {
  initLiquid3DBackground({ accent: ui.themeAccent, isNight: ui.nightMode });
  applyGlassThemeAndControls();
  runObysPreloader();
  document.addEventListener('click', handleClick);
  document.addEventListener('change', handleChange);
  document.addEventListener('submit', handleSubmit);
  bindWidgetDragAndDrop();
  bindObysAmbientAndCursorReveal();
  bindDebouncedSearchAndChartTooltips();

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      ['coach-modal', 'fulfillment-modal', 'install-modal', 'confirm-modal', 'global-detail-modal'].forEach(closeModal);
      ui.detailModal.open = false;
      setMobileSidebarOpen(false);
      if (ui.inspectorMobileOpen) {
        ui.inspectorMobileOpen = false;
        renderApp();
      }
      const drawer = document.getElementById('ai-cmd-drawer');
      if (drawer) drawer.hidden = true;
    }
    if ((e.key === 'Enter' || e.key === ' ') && e.target.closest('.brand-cluster')) {
      e.preventDefault();
      ui.activeTab = 'analytics';
      renderApp();
    }
  });
  document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) {
        backdrop.hidden = true;
        if (backdrop.id === 'global-detail-modal') ui.detailModal.open = false;
      }
    });
  });

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    ui.deferredInstallPrompt = e;
  });

  if ('serviceWorker' in navigator && window.location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }

  const res = await apiFetch('/api/state', { method: 'GET', timeoutMs: 7000 });
  if (!res.offline && res.ok && res.state) {
    appState = res.state;
    hydrateServerEnvelope(res, { chimeOnIncrease: false });
    ui.offlineMode = false;
  } else {
    appState = loadLocalMirror();
    ui.lastHotLeadCount = (appState.leads || []).filter((l) => l.isHotLead && l.status !== 'Closed Won').length;
    ui.offlineMode = true;
  }

  // Hydrate persisted custom localStorage layout so reload always preserves drag-and-drop order
  if (safeStorageGet(STORAGE_KEY_LAYOUT, null)) {
    appState.layoutConfig = loadLocalLayout();
  } else {
    appState.layoutConfig = normalizeLayoutConfig(appState.layoutConfig);
  }
  persistLocalMirror();
  renderApp();

  // Non-blocking hydration of live /api/health & 7-day automatic backups
  if (!ui.offlineMode) {
    fetchHealthAndBackups().catch(() => {});
  }
}

init();
