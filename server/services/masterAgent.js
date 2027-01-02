import { isValidEmail, normalizeHandle, safeNumber } from '../lib/security.js';
import { getIntegrationStatus } from '../config/env.js';
import { findPlanOrFocus, formatMoney } from './aiCoach.js';
import { broadcastCollectiveDirective, runParallelHunt } from './agentsEngine.js';
import { autoHealEmailSystem, normalizeInboxStatuses } from './emailRotation.js';
import { syncPlanChangesToCrm } from './crmService.js';
import { DEFAULT_LAYOUT_WIDGETS, loadDemoData } from '../data/defaults.js';

const TAB_ALIASES = [
  { tab: 'analytics', re: /\b(analytics|dashboard|chart|charts|graph|graphs|stats|metrics|overview|report)\b/i },
  { tab: 'manual', re: /\b(manual|outreach|dm|coach|reply|leads|prospects|queue)\b/i },
  { tab: 'global', re: /\b(global|agent|agents|hunt|hunts|multi-?hunt|strategy|sprint|reviews|scale)\b/i },
  { tab: 'api', re: /\b(api|automation|inbox|inboxes|email rotation|failover|webhook|webhooks|autopilot|auto-pilot|relay|code\.gs|apps script)\b/i },
  { tab: 'crm', re: /\b(crm|payment|payments|ledger|clients|deals|revenue|csv|portal|pdf)\b/i },
  { tab: 'reels', re: /\b(reel|reels|shorts|ads|paid ads|youtube|instagram reels)\b/i },
  { tab: 'plans', re: /\b(plan|plans|pricing|price|prices|pack|packs|retainer)\b/i },
  { tab: 'app', re: /\b(setting|settings|setup|config|keys|api keys|layout|app|install|upi|vault)\b/i }
];

const WIDGET_ALIASES = [
  { id: 'widget-revenue-trend', re: /\b(revenue|profit|trend|area|line)\b/i },
  { id: 'widget-funnel', re: /\b(funnel|outreach|conversion|bar)\b/i },
  { id: 'widget-plan-mix', re: /\b(plan|mix|donut|sales mix|share)\b/i },
  { id: 'widget-inbox-health', re: /\b(inbox|health|cap|email)\b/i },
  { id: 'widget-velocity-gauge', re: /\b(velocity|gauge|sprint|20\/day|scale)\b/i }
];

const APP_NAVIGATION_MAP = [
  {
    keys: /\b(code\.gs|apps script|gas|relay|email error|smtp|brevo|resend|test email|autopilot|auto-pilot|cron)\b/i,
    tab: 'api',
    sectionId: 'api-inline-relay-drawer',
    location: '04 API Auto → Section 01 (Connect/Fix Email Relay & Copy Code.gs), Section 02 (Send 1 Real Test Email), Section 03 (24/7 Auto-Pilot)',
    summary: 'Email relay keys, exact Code.gs copy button, 1-click Test Email, Prospect Queue, and Auto-Pilot sab kuch 04 API Auto ke andar hi hai.'
  },
  {
    keys: /\b(sender email|demo email|change email|replace email|my email|inbox|inboxes|daily cap)\b/i,
    tab: 'api',
    sectionId: 'live-recipient-queue-card',
    location: '04 API Auto → Section 04 (Sending Inboxes & Bulk Replace) OR 08 Settings → 01 Sending Emails Manager',
    summary: 'Har inbox box mein seedha apna email edit karke Save dabayein, ya "+ Add / Bulk Replace All Sender Emails" khol kar saare demo emails 1 click mein replace karein.'
  },
  {
    keys: /\b(api key|api keys|credentials|serper|tavily|gemini key|upstash|redis|cashfree|stripe|wise|meta token|vault|env)\b/i,
    tab: 'app',
    sectionId: 'setup-apis-card',
    location: '08 Settings → 02 Live Server Credential Audit & API Vault',
    summary: 'Saari API keys (Gemini, Serper/Tavily, Email Relays, Cashfree/Stripe/Wise, Meta IG/WA, Upstash Redis) ek hi jagah 08 Settings → API Vault mein milti hain + "Copy All Keys for Render" button bhi wahin hai.'
  },
  {
    keys: /\b(upi|agency name|fx rate|usd rate|backup|standalone|offline html|install)\b/i,
    tab: 'app',
    sectionId: 'setup-agency-card',
    location: '08 Settings → 03 Agency Brand, UPI, Global Links & Backup',
    summary: 'Agency Name, India UPI ID, Global Stripe/Wise Links, USD→INR rate, aur Offline HTML / JSON backup sab 08 Settings → Section 03 mein hai.'
  },
  {
    keys: /\b(layout|drag|drop|reorder|widget|compact|spacious|theme|glow)\b/i,
    tab: 'app',
    sectionId: 'settings-layout-card',
    location: '08 Settings → Drag-and-Drop Dashboard Layout Customizer (or drag ⋮⋮ directly on 01 Overview)',
    summary: '01 Overview par charts ko ⋮⋮ handle se drag karein ya 08 Settings → Layout Customizer se order, show/hide, aur compact/spacious density set karein.'
  },
  {
    keys: /\b(hunt|lead hunt|find lead|serper|discover|real business|agents|strategy|directive|calculator|review)\b/i,
    tab: 'global',
    sectionId: 'live-lead-hunter-card',
    location: '03 Agents → Live Business Lead Hunter, Parallel Country Hunts & 7 Execution Agents',
    summary: 'Real businesses dhoondhne ke liye 03 Agents → Live Business Lead Hunter mein country & niche select karke "Hunt Real Businesses Live" dabayein.'
  },
  {
    keys: /\b(pdf|luxury pdf|copy view|deliverable|fulfillment|agent 7|portal|handover|advance link|csv|client work)\b/i,
    tab: 'crm',
    sectionId: 'crm-client-list',
    location: '05 CRM → Client Rows (Luxury PDF, 1-Click Copy View, Client Portal, AI #7 Builder & Export CSV)',
    summary: '05 CRM mein har client card par Luxury PDF, 1-Click Copy View, 50% Advance Link, Demo Preview Portal, aur AI #7 Service Builder buttons milte hain.'
  },
  {
    keys: /\b(dm|outreach|instagram|whatsapp|coach|objection|hot lead|preview pdf|pitch)\b/i,
    tab: 'manual',
    sectionId: 'main-content',
    location: '02 Outreach → Manual DM Queue, Pain-Point Briefs, 2-Page Preview PDF & AI Coach',
    summary: '02 Outreach mein cold IG/WA/LinkedIn leads, Pain-Point Revenue Leaks, 2-Page Preview PDF, aur Reply/AI Coach milta hai.'
  },
  {
    keys: /\b(plan|pricing|price|999|1499|499|99|retainer|whatsapp menu)\b/i,
    tab: 'plans',
    sectionId: 'main-content',
    location: '07 Plans → Dynamic Pricing Matrix (INR & USD)',
    summary: '07 Plans mein kisi bhi plan ka price, deliverables, ya Main Focus (★) change karein — sabhi pitches, AI Coach, CRM aur PDFs mein turant sync hota hai.'
  },
  {
    keys: /\b(reel|reels|shorts|paid ads|youtube|boost|standby)\b/i,
    tab: 'reels',
    sectionId: 'main-content',
    location: '06 Reels → AI Reels & Paid Ads (Standby Lock, YT Unique Guard & IG Cooldown)',
    summary: '06 Reels default LOCKED rehta hai jab tak aap Monthly Budget daal kar "Approve & Unlock" na karein.'
  }
];

/**
 * Live sanitized full-system diagnostic scanner (NEVER exposes raw API secrets/keys).
 */
export function buildSystemDiagnosticReport(state, env = null) {
  const integrations = env ? getIntegrationStatus(env) : null;
  const settings = state.settings || {};
  const isLive = settings.appMode === 'live';
  const ap = state.autoPilot || {};
  const inboxes = state.inboxes || [];
  const outbox = state.emailOutboxQueue || [];
  const leads = state.leads || [];
  const crm = state.crmClients || [];

  const pendingOutbox = outbox.filter((r) => r.status === 'Pending');
  const sentOutbox = outbox.filter((r) => r.status === 'Sent');
  const pendingRealLeadEmails = leads.filter((l) => l.status === 'Pending' && !l.isDemo && l.email && l.email.includes('@'));
  const circuitOpenInboxes = inboxes.filter((ib) => ib.status === 'CIRCUIT OPEN');
  const cappedInboxes = inboxes.filter((ib) => ib.status === 'CAP HIT · COOLDOWN');
  const demoSenderInboxes = inboxes.filter((ib) => /@contentstudio(\.in|-global\.com)$/i.test(String(ib.email || '')));
  const hotLeads = leads.filter((l) => l.isHotLead && l.status !== 'Closed Won');

  const rawErrors = [];
  for (const ib of inboxes) {
    if (ib.lastError) rawErrors.push(`${ib.label} (${ib.email}): ${ib.lastError}`);
  }
  for (const item of outbox) {
    if (item.lastError && rawErrors.length < 6) rawErrors.push(`Outbox (${item.email}): ${item.lastError}`);
  }
  if (ap.lastRunSummary && /401|403|error|fail|blocked|timeout/i.test(ap.lastRunSummary)) {
    rawErrors.unshift(`Auto-Pilot: ${ap.lastRunSummary}`);
  }

  const issues = [];
  const working = [];

  if (integrations) {
    if (integrations.gemini.configured) working.push('Gemini AI (Live)');
    else working.push('Gemini AI (Built-in Fallback active)');

    if (integrations.leadSearch.serperConfigured) working.push('Serper Google Lead Search');
    else if (integrations.leadSearch.tavilyConfigured) working.push('Tavily Lead Search');
    else issues.push({
      severity: 'medium',
      component: 'Lead Search',
      symptom: 'Serper/Tavily API key not set (running on free OpenStreetMap fallback only).',
      fix: '08 Settings → API Vault mein free SERPER_API_KEY (serper.dev, 2,500 free) add karein.'
    });

    if (integrations.persistence.upstashRedisConfigured) working.push('Upstash Cloud Redis DB');
    else issues.push({
      severity: 'medium',
      component: 'Cloud DB',
      symptom: 'Upstash Redis configured nahi hai — Render Free restart par local disk reset ho sakta hai.',
      fix: '08 Settings → API Vault → 6. Upstash Redis URL & Token daalein (and Render Environment mein save karein).'
    });

    const hasAnyEmailRelay = Boolean(
      integrations.emailRelays.gasHttpsRelay ||
      integrations.emailRelays.brevoApi ||
      integrations.emailRelays.resendApi ||
      integrations.emailRelays.smtpFallback
    );
    if (hasAnyEmailRelay) working.push('Email Relay Armed');
    else issues.push({
      severity: 'critical',
      component: 'Email Relay',
      symptom: 'Koi bhi Email Relay (Gmail Apps Script / Brevo / Resend / SMTP) configured nahi hai.',
      fix: '04 API Auto → Section 01 mein Gmail Apps Script URL + Secret ya Resend/Brevo key save karein.'
    });

    if (integrations.cashfree?.apiConfigured) working.push(`Cashfree Payments (${integrations.cashfree.environment || 'SANDBOX'})`);
    if (integrations.globalPayments.stripeConfigured || integrations.globalPayments.wiseConfigured || settings.stripeLinkBase || settings.wiseLinkBase) {
      working.push('Global USD Payment Links');
    } else {
      issues.push({
        severity: 'low',
        component: 'Global USD Payments',
        symptom: 'Global USD ($99/$999) ke liye Stripe ya Wise payment link set nahi hai.',
        fix: '08 Settings → Payments mein STRIPE_PAYMENT_LINK_URL ya WISE_PAYMENT_LINK_URL daalein.'
      });
    }
  }

  // Detect exact live runtime errors from inboxes / autopilot summary
  const combinedErrText = rawErrors.join(' | ');
  if (/GAS Relay returned 401/i.test(combinedErrText)) {
    issues.unshift({
      severity: 'critical',
      component: 'Gmail Apps Script Relay (401 Secret Mismatch)',
      symptom: 'GAS Relay 401 return kar raha hai — Apps Script ke Code.gs mein Line 1 (RELAY_SECRET) aapke Render GAS_EMAIL_RELAY_SECRET se match nahi kar raha (ya New version deploy nahi hua).',
      fix: 'script.google.com mein Line 1 `var RELAY_SECRET` par exact Render GAS_EMAIL_RELAY_SECRET daalein → Save → Deploy → Manage deployments → Edit → Version: New version → Deploy karein. Phir 04 API Auto mein 1 Test Email bhejein.'
    });
  }
  if (/Brevo HTTP 403|SMTP account is not yet activated/i.test(combinedErrText)) {
    issues.push({
      severity: 'high',
      component: 'Brevo Backup Relay (403 Hold)',
      symptom: 'Brevo account SMTP activation hold par hai (HTTP 403).',
      fix: 'Gmail Apps Script (free, 100/day per Gmail) primary use karein ya contact@brevo.com par activation approve karwayein, ya Resend API key add karein.'
    });
  }
  if (/ServiceLogin|HTML instead of JSON|403|404/i.test(combinedErrText) && /GAS|script\.google/i.test(combinedErrText)) {
    issues.push({
      severity: 'critical',
      component: 'Gmail Apps Script Access Permission',
      symptom: 'Apps Script Web App "Anyone" access par deployed nahi hai.',
      fix: 'Deploy → Manage deployments → Edit → Who has access: "Anyone" set karke New version deploy karein.'
    });
  }

  if (!isLive) {
    issues.push({
      severity: 'high',
      component: 'App Mode (DRY / TRY Sandbox)',
      symptom: 'System abhi DRY / TRY sandbox mode mein hai — real outbound emails aur Auto-Pilot sends paused hain.',
      fix: 'Top header mein "DRY / TRY" pill click karein ya mujhe bolein "Switch to Live Mode".'
    });
  }
  if (demoSenderInboxes.length > 0) {
    issues.push({
      severity: 'high',
      component: 'Demo Sender Emails',
      symptom: `${demoSenderInboxes.length} demo @contentstudio sender email(s) active hain — real relays inhe reject kar denge.`,
      fix: '04 API Auto → Section 04 (Sending Inboxes) mein apne real Gmail/domain emails save karein.'
    });
  }
  if (circuitOpenInboxes.length > 0) {
    issues.push({
      severity: 'high',
      component: 'Inbox Circuit Breaker',
      symptom: `${circuitOpenInboxes.length} inbox(es) consecutive failures ke baad CIRCUIT OPEN hain.`,
      fix: 'Relay fix karne ke baad mujhe bolein "Heal inboxes" ya 04 API Auto mein "Auto-Heal" button dabayein.'
    });
  }
  if (isLive && !ap.enabled) {
    issues.push({
      severity: 'medium',
      component: '24/7 Auto-Pilot Paused',
      symptom: 'Auto-Pilot scheduler abhi PAUSED hai.',
      fix: 'Mujhe bolein "Auto-Pilot ON karo" ya 04 API Auto → Section 03 mein Auto-Pilot ON save karein.'
    });
  }
  if (pendingOutbox.length + pendingRealLeadEmails.length === 0) {
    issues.push({
      severity: 'low',
      component: 'Real Email Queue Empty',
      symptom: 'Abhi 0 pending real prospect emails queued hain.',
      fix: '03 Agents → Live Lead Hunter run karein ya 04 API Auto → Real Prospect Email Queue mein client emails paste karein.'
    });
  }

  return {
    appMode: isLive ? 'live' : 'demo',
    marketMode: settings.marketMode || 'AUTO_TIMEZONE',
    activeCurrency: settings.activeCurrency || 'INR',
    autoPilotEnabled: Boolean(ap.enabled),
    autoPilotSummary: ap.lastRunSummary || 'Idle',
    totals: {
      inboxes: inboxes.length,
      circuitOpen: circuitOpenInboxes.length,
      capped: cappedInboxes.length,
      pendingEmails: pendingOutbox.length + pendingRealLeadEmails.length,
      sentEmails: sentOutbox.length + safeNumber(ap.totalAutoSent, 0),
      leads: leads.length,
      genuineLeads: leads.filter((l) => !l.isDemo).length,
      hotLeads: hotLeads.length,
      crmClients: crm.length
    },
    working,
    issues,
    recentErrors: rawErrors.slice(0, 5),
    integrations
  };
}

function isDiagnosticOrHelpQuestion(lower) {
  return (
    /\?$/.test(lower) ||
    /\b(error|errors|bug|bugs|issue|issues|problem|broken|fail|failed|failing|401|403|500|kyun|kyu|kya|kaise|kahan|kaha|kidhar|where|why|what|how|status|health|check|diagnose|diagnostic|working|nahi ja|nahi chal|nahi ho|not sending|not working|help|guide|batao|bata|samjhao|explain|find|locate|milega|milta|daalu|dalu|dalna)\b/i.test(lower)
  );
}

/**
 * Rich built-in Hinglish + English diagnostic & Q&A answer builder (zero API key required).
 */
export function buildLocalDiagnosticAnswer(rawCommand, state, env = null) {
  const lower = String(rawCommand || '').toLowerCase();
  const diag = buildSystemDiagnosticReport(state, env);

  // 1. Check if user is asking WHERE to find something or HOW to configure a specific area
  const isWhereOrHow = /\b(kahan|kaha|kidhar|where|kaise|how|milega|milta|daalu|dalu|dalna|change|edit|find|locate)\b/i.test(lower) &&
    !/\b(error|401|403|kyun nahi|not sending|not working|broken|fail|health|status|diagnose)\b/i.test(lower);

  if (isWhereOrHow) {
    const guide = APP_NAVIGATION_MAP.find((item) => item.keys.test(lower));
    if (guide) {
      return {
        reply: `📍 Location: ${guide.location}\n\n${guide.summary}\n(Maine aapke liye woh section open kar diya hai!)`,
        suggestedActions: [{ type: 'jump_section', tab: guide.tab, sectionId: guide.sectionId }],
        diagnostics: diag
      };
    }
  }

  // 2. Full Error / Health / "Email kyun nahi ja raha" / System Diagnostic report
  const lines = [];
  lines.push(`🩺 Live System Check — Mode: ${diag.appMode.toUpperCase()} | Market: ${diag.marketMode} | Auto-Pilot: ${diag.autoPilotEnabled ? 'ON' : 'PAUSED'}`);
  lines.push(`📊 Queue: ${diag.totals.pendingEmails} pending email(s) · ${diag.totals.sentEmails} sent · ${diag.totals.genuineLeads} genuine lead(s) · ${diag.totals.crmClients} CRM client(s) · ${diag.totals.inboxes} inbox(es).`);

  if (diag.working.length > 0) {
    lines.push(`✅ Working: ${diag.working.join(' · ')}`);
  }

  if (diag.issues.length === 0) {
    lines.push('🎉 Koi active error nahi mila! Sabhi configured systems healthy hain. Aap "Run Auto-Pilot" ya "Hunt leads" bol kar turant start kar sakte hain.');
  } else {
    lines.push(`\n⚠️ Active Issues / Blockers (${diag.issues.length}):`);
    diag.issues.slice(0, 4).forEach((iss, i) => {
      lines.push(`${i + 1}. [${iss.component}] ${iss.symptom}\n   → Fix: ${iss.fix}`);
    });
  }

  const suggestedActions = [];
  if (/\b(email|relay|gas|401|403|brevo|inbox|autopilot)\b/i.test(lower)) {
    suggestedActions.push({ type: 'jump_section', tab: 'api', sectionId: 'api-inline-relay-drawer' });
  } else if (/\b(lead|hunt|serper)\b/i.test(lower)) {
    suggestedActions.push({ type: 'jump_section', tab: 'global', sectionId: 'live-lead-hunter-card' });
  }

  return {
    reply: lines.join('\n'),
    suggestedActions,
    diagnostics: diag
  };
}

/**
 * Deterministic zero-cost Hinglish + English intent parser for the Floating Master AI Control Agent.
 * Guarantees 100% reliable command execution even with zero API key or offline.
 */
export function parseLocalCommand(rawCommand, state) {
  const cmd = String(rawCommand || '').trim();
  const lower = cmd.toLowerCase();
  if (!cmd) return [];

  const actions = [];

  // 0. Auto-Heal Inboxes & Auto-Pilot ON/OFF direct commands
  if (/\b(heal|auto-?heal|fix inbox|reset circuit|unblock inbox|inboxes? heal|inbox theek)\b/i.test(lower)) {
    actions.push({ type: 'auto_heal_inboxes' });
  }
  if (/\b(auto-?pilot|autopilot)\b.*\b(on|start|enable|chalu|shuru|activate)\b/i.test(lower) || /\b(start|enable|turn on)\b.*\b(auto-?pilot|autopilot)\b/i.test(lower)) {
    actions.push({ type: 'toggle_autopilot', enabled: true });
  } else if (/\b(auto-?pilot|autopilot)\b.*\b(off|stop|pause|band|disable)\b/i.test(lower) || /\b(stop|pause|disable|turn off)\b.*\b(auto-?pilot|autopilot)\b/i.test(lower)) {
    actions.push({ type: 'toggle_autopilot', enabled: false });
  }

  // 1. Global Mode switch (Live vs Dry/Try/Demo)
  if (/\b(live mode|go live|production mode|switch to live|live on|live karo|live chalu)\b/i.test(lower) && !/\b(kya|why|kyun|check|status)\b/i.test(lower)) {
    actions.push({ type: 'set_app_mode', mode: 'live' });
  } else if (/\b(demo mode|try mode|dry mode|dry run|sandbox|switch to demo|switch to try|switch to dry|demo on|try karo|dry karo)\b/i.test(lower) && !/\b(kya|why|kyun|check|status)\b/i.test(lower)) {
    actions.push({ type: 'set_app_mode', mode: 'demo' });
  }

  // 2. Clear Demo Data vs Load Demo Data
  if (/\b(clear|delete|remove|wipe|hatao|saaf)\b.*\b(demo|sample)\b/i.test(lower) || /\b(genuine only)\b/i.test(lower)) {
    actions.push({ type: 'clear_demo_data' });
  } else if (/\b(load|restore|add|inject)\b.*\b(demo|sample)\b/i.test(lower)) {
    actions.push({ type: 'load_demo_data' });
  }

  // 3. Currency & Dual-Market Mode switch
  if (/\b(auto\s*time\s*zone|auto\s*timezone|auto\s*market|ist\s*schedule)\b/i.test(lower)) {
    actions.push({ type: 'set_market_mode', marketMode: 'AUTO_TIMEZONE' });
  } else if (/\b(global\s*usd|global\s*market\s*mode|target\s*global|switch\s*to\s*global)\b/i.test(lower)) {
    actions.push({ type: 'set_market_mode', marketMode: 'GLOBAL_USD' });
  } else if (/\b(india\s*upi|india\s*market\s*mode|target\s*india|switch\s*to\s*india)\b/i.test(lower)) {
    actions.push({ type: 'set_market_mode', marketMode: 'INDIA_UPI' });
  } else if (/\b(usd|dollar|global currency|switch to usd)\b/i.test(lower) && !/\bplan\b/i.test(lower) && !/\b(error|kahan|where|why|kyun)\b/i.test(lower)) {
    actions.push({ type: 'set_currency', currency: 'USD' });
  } else if (/\b(inr|rupee|india currency|switch to inr)\b/i.test(lower) && !/\bplan\b/i.test(lower) && !/\b(error|kahan|where|why|kyun)\b/i.test(lower)) {
    actions.push({ type: 'set_currency', currency: 'INR' });
  }

  // 4. Plan Price Edit: e.g. "Change 999 plan to 1099", "Update Growth Pack price to 1199"
  const priceByOldNum = cmd.match(/(?:change|update|set|make|edit)\s+(?:₹|\$)?(\d+(?:\.\d+)?)\s*(?:plan|pack)?\s+(?:price\s+)?(?:to|ko|=)\s*(?:₹|\$)?(\d+(?:\.\d+)?)/i);
  const priceByName = cmd.match(/(?:change|update|set|make|edit)\s+(starter|growth|scale|global starter|global growth|global scale)\s*(?:pack|plan)?\s*(?:price\s+)?(?:to|ko|=)\s*(?:₹|\$)?(\d+(?:\.\d+)?)/i);
  if (priceByOldNum) {
    actions.push({
      type: 'update_plan_price',
      matchPrice: Number(priceByOldNum[1]),
      newPrice: Number(priceByOldNum[2])
    });
  } else if (priceByName) {
    actions.push({
      type: 'update_plan_price',
      matchName: priceByName[1].trim(),
      newPrice: Number(priceByName[2])
    });
  }

  // 5. Set Focus Plan: e.g. "Set 1499 as focus plan", "Make Scale Pack focus plan"
  const focusByPrice = cmd.match(/(?:set|make)\s+(?:₹|\$)?(\d+(?:\.\d+)?)\s*(?:plan|pack)?\s+(?:as\s+)?(?:default\s+)?focus/i);
  const focusByName = cmd.match(/(?:set|make)\s+(starter|growth|scale|global starter|global growth|global scale)\s*(?:pack|plan)?\s+(?:as\s+)?(?:default\s+)?focus/i);
  if (focusByPrice) {
    actions.push({ type: 'set_focus_plan', matchPrice: Number(focusByPrice[1]) });
  } else if (focusByName) {
    actions.push({ type: 'set_focus_plan', matchName: focusByName[1].trim() });
  }

  // 6. Rename Plan: e.g. "Rename Starter Pack to Basic Pack"
  const renameMatch = cmd.match(/rename\s+(.+?)\s+to\s+(.+)/i);
  if (renameMatch) {
    actions.push({ type: 'rename_plan', matchName: renameMatch[1].trim(), newName: renameMatch[2].trim() });
  }

  // 7. Add Lead: e.g. "Add lead Sharma Jewels @sharmajewels"
  const addLeadMatch = cmd.match(/\badd\s+(?:new\s+)?(?:lead|client|prospect)\s+(.+)/i);
  if (addLeadMatch) {
    const rest = addLeadMatch[1].trim();
    const handleMatch = rest.match(/(@[a-zA-Z0-9._-]+|\+?\d[\d\s-]{7,15}|https?:\/\/\S+|linkedin\.com\/\S+|fb\.com\/\S+|[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/);
    const handle = handleMatch ? handleMatch[1].trim() : `@${rest.toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 18)}`;
    const name = handleMatch
      ? rest.replace(handleMatch[0], '').replace(/[-,|]+/g, ' ').trim() || handle
      : rest;
    actions.push({ type: 'add_lead', name: name.slice(0, 80), handle: handle.slice(0, 120) });
  }

  // 8. Add Email Inbox: e.g. "Add email inbox sales@mybrand.com cap 20"
  const addInboxMatch = cmd.match(/\badd\s+(?:email\s+)?inbox\s+([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})(?:.*?\bcap\s*(\d+))?/i);
  if (addInboxMatch) {
    actions.push({
      type: 'add_inbox',
      email: addInboxMatch[1].trim(),
      dailyCap: addInboxMatch[2] ? Number(addInboxMatch[2]) : 15
    });
  }

  // 9. Run Lead Hunt
  if (/\b(run|launch|start|find)\b.*\b(hunt|leads)\b/i.test(lower) && !addLeadMatch && !/\b(kahan|where|kyun|why|error)\b/i.test(lower)) {
    let huntId = 'ALL';
    if (/\b(uk|britain|british)\b/i.test(lower)) huntId = 'hunt-uk-boutiques';
    else if (/\b(us|usa|shopify|america)\b/i.test(lower)) huntId = 'hunt-us-shopify';
    else if (/\b(uae|dubai|luxury)\b/i.test(lower)) huntId = 'hunt-uae-luxury';
    else if (/\b(india|in|d2c)\b/i.test(lower)) huntId = 'hunt-in-d2c';
    actions.push({ type: 'launch_hunt', huntId });
  }

  // 10. Broadcast Strategy Brief
  if (/\b(broadcast|update strategy|strategy brief|collective brief|directive)\b/i.test(lower)) {
    const focusMarket = /\buk\b/i.test(lower) ? 'UK' : /\busa?\b/i.test(lower) ? 'US' : /\buae\b/i.test(lower) ? 'UAE' : /\bindia\b/i.test(lower) ? 'IN' : 'ALL';
    actions.push({ type: 'broadcast_directive', focusMarket });
  }

  // 11. Layout Customization
  if (/\b(compact)\b.*\b(layout|mode|density|view)\b/i.test(lower) || /\bswitch to compact\b/i.test(lower)) {
    actions.push({ type: 'update_layout', density: 'compact' });
  } else if (/\b(spacious|comfortable|normal)\b.*\b(layout|mode|density|view)\b/i.test(lower)) {
    actions.push({ type: 'update_layout', density: 'spacious' });
  }

  if (/\b(vibrant|high glow|more gold|bright accent)\b/i.test(lower)) {
    actions.push({ type: 'update_layout', accentIntensity: 'vibrant' });
  } else if (/\b(minimal|subtle|calm)\b.*\b(glow|accent|background|liquid)\b/i.test(lower)) {
    actions.push({ type: 'update_layout', accentIntensity: 'minimal' });
  } else if (/\b(reset)\b.*\b(layout|widgets|dashboard)\b/i.test(lower)) {
    actions.push({ type: 'update_layout', reset: true });
  }

  const hideWidget = /\b(hide|chhupao|band karo)\b/i.test(lower) && /\b(widget|chart|graph|card|funnel|revenue|mix|inbox|velocity|gauge)\b/i.test(lower);
  const showWidget = /\b(show|dikhao|unhide|enable)\b/i.test(lower) && /\b(widget|chart|graph|card|funnel|revenue|mix|inbox|velocity|gauge)\b/i.test(lower);
  const moveTop = /\b(move|put|pin)\b.*\b(top|first)\b/i.test(lower);
  if (hideWidget || showWidget || moveTop) {
    const matchedWidget = WIDGET_ALIASES.find((w) => w.re.test(lower));
    if (matchedWidget) {
      if (hideWidget) actions.push({ type: 'update_layout', toggleWidget: { id: matchedWidget.id, visible: false } });
      else if (showWidget) actions.push({ type: 'update_layout', toggleWidget: { id: matchedWidget.id, visible: true } });
      if (moveTop) actions.push({ type: 'update_layout', moveToTop: matchedWidget.id });
    }
  }

  // 12. Tab Navigation (only when NOT a pure diagnostic/error question)
  const explicitNav = /\b(open|go to|switch to|show|kholo|jao|dikhao|tab|view)\b/i.test(lower);
  if (!isDiagnosticOrHelpQuestion(lower) && (explicitNav || actions.length === 0)) {
    for (const entry of TAB_ALIASES) {
      if (entry.re.test(lower)) {
        if (!actions.some((a) => a.type === 'set_app_mode' || a.type === 'update_plan_price' || a.type === 'set_focus_plan' || a.type === 'clear_demo_data' || a.type === 'load_demo_data' || a.type === 'add_lead' || a.type === 'add_inbox' || a.type === 'update_layout' || a.type === 'auto_heal_inboxes' || a.type === 'toggle_autopilot')) {
          actions.push({ type: 'navigate_tab', tab: entry.tab });
        } else if (/\b(kholo|open|go to)\b/i.test(lower) && entry.tab !== 'plans' && entry.tab !== 'api') {
          actions.push({ type: 'navigate_tab', tab: entry.tab });
        }
        break;
      }
    }
  }

  return actions;
}

/**
 * Executes a list of structured Master Agent actions directly against state cleanly and safely.
 */
export function executeAgentActions(state, actions = []) {
  const executed = [];
  const clientDirectives = {
    navigateTab: null,
    scrollToSection: null,
    openConfirmClearDemo: false
  };
  const validTabs = ['analytics', 'manual', 'global', 'api', 'crm', 'reels', 'plans', 'app'];

  for (const act of actions) {
    switch (act.type) {
      case 'navigate_tab': {
        if (validTabs.includes(act.tab)) {
          clientDirectives.navigateTab = act.tab;
          executed.push(`Switched view to "${act.tab}" tab.`);
        }
        break;
      }

      case 'jump_section': {
        if (validTabs.includes(act.tab)) {
          clientDirectives.navigateTab = act.tab;
          if (typeof act.sectionId === 'string' && act.sectionId.trim()) {
            clientDirectives.scrollToSection = act.sectionId.trim().slice(0, 80);
          }
          executed.push(`Navigated to "${act.tab}"${clientDirectives.scrollToSection ? ` → #${clientDirectives.scrollToSection}` : ''}.`);
        }
        break;
      }

      case 'auto_heal_inboxes': {
        const healRes = autoHealEmailSystem(state);
        for (const ib of (state.inboxes || [])) ib.lastError = '';
        clientDirectives.navigateTab = 'api';
        executed.push(`Auto-healed email inboxes (${healRes.healedCount || 0} recovered, errors cleared).`);
        break;
      }

      case 'toggle_autopilot': {
        if (!state.autoPilot) state.autoPilot = { enabled: false, intervalMinutes: 15, batchSizePerRun: 3 };
        state.autoPilot.enabled = Boolean(act.enabled);
        clientDirectives.navigateTab = 'api';
        executed.push(state.autoPilot.enabled ? 'Enabled 24/7 Auto-Pilot scheduler.' : 'Paused 24/7 Auto-Pilot scheduler.');
        break;
      }

      case 'set_app_mode': {
        const nextMode = act.mode === 'live' ? 'live' : 'demo';
        state.settings.appMode = nextMode;
        executed.push(
          nextMode === 'live'
            ? 'Activated LIVE MODE (real configured APIs enabled; demo simulations blocked).'
            : 'Switched to TRY / DEMO MODE (safe sandbox active; outbound APIs paused).'
        );
        break;
      }

      case 'set_currency': {
        const nextCur = act.currency === 'USD' ? 'USD' : 'INR';
        state.settings.activeCurrency = nextCur;
        executed.push(`Switched active currency to ${nextCur}.`);
        break;
      }

      case 'set_market_mode': {
        const nextMarket = ['AUTO_TIMEZONE', 'GLOBAL_USD', 'INDIA_UPI'].includes(act.marketMode)
          ? act.marketMode
          : 'AUTO_TIMEZONE';
        state.settings.marketMode = nextMarket;
        if (nextMarket === 'GLOBAL_USD') state.settings.activeCurrency = 'USD';
        if (nextMarket === 'INDIA_UPI') state.settings.activeCurrency = 'INR';
        executed.push(`Switched Dual-Market Scheduling Mode to ${nextMarket}.`);
        break;
      }

      case 'update_plan_price': {
        const nextPrice = safeNumber(act.newPrice, -1);
        if (nextPrice <= 0) break;
        const plan = act.matchPrice !== undefined
          ? state.plans.find((p) => Number(p.price) === Number(act.matchPrice))
          : state.plans.find((p) => p.name.toLowerCase().includes(String(act.matchName || '').toLowerCase()));
        if (plan) {
          const oldFormatted = formatMoney(plan.price, plan.currency);
          plan.price = Math.round(nextPrice * 100) / 100;
          syncPlanChangesToCrm(state, plan);
          broadcastCollectiveDirective(state, { focusMarket: plan.currency === 'INR' ? 'IN' : 'ALL' });
          executed.push(`Updated "${plan.name}" price from ${oldFormatted} → ${formatMoney(plan.price, plan.currency)} (synced everywhere).`);
        } else {
          executed.push('Could not find a matching plan to update price.');
        }
        break;
      }

      case 'set_focus_plan': {
        const plan = act.matchPrice !== undefined
          ? state.plans.find((p) => Number(p.price) === Number(act.matchPrice))
          : state.plans.find((p) => p.name.toLowerCase().includes(String(act.matchName || '').toLowerCase()));
        if (plan) {
          for (const p of state.plans) {
            if (p.currency === plan.currency) p.isFocus = p.id === plan.id;
          }
          broadcastCollectiveDirective(state, { focusMarket: plan.currency === 'INR' ? 'IN' : 'ALL' });
          executed.push(`Set "${plan.name}" (${formatMoney(plan.price, plan.currency)}) as Default Focus Plan (★).`);
        }
        break;
      }

      case 'rename_plan': {
        const plan = state.plans.find((p) => p.name.toLowerCase().includes(String(act.matchName || '').toLowerCase()));
        const cleanNew = String(act.newName || '').trim().slice(0, 60);
        if (plan && cleanNew) {
          const oldName = plan.name;
          plan.name = cleanNew;
          syncPlanChangesToCrm(state, plan);
          executed.push(`Renamed plan "${oldName}" → "${cleanNew}".`);
        }
        break;
      }

      case 'add_lead': {
        const name = String(act.name || '').trim();
        const handle = String(act.handle || '').trim();
        if (name && handle) {
          const norm = normalizeHandle(handle);
          const exists = state.leads.some((l) => normalizeHandle(l.handle) === norm);
          if (!exists) {
            const cur = state.settings.activeCurrency || 'INR';
            const plan = findPlanOrFocus(state.plans, null, cur);
            const nowIso = new Date().toISOString();
            state.leads.unshift({
              id: `lead-ai-${Date.now()}`,
              name: name.slice(0, 80),
              niche: String(act.niche || 'D2C Brand').trim(),
              channel: handle.startsWith('+') ? 'Non-Opt-In WhatsApp' : 'Instagram Cold DM',
              handle: handle.slice(0, 120),
              email: isValidEmail(handle) ? handle : '',
              market: cur === 'INR' ? 'IN' : 'US',
              currency: cur,
              language: cur === 'INR' ? 'hinglish' : 'english_us',
              britishEnglish: false,
              planId: plan.id,
              status: 'Pending',
              stage: 1,
              lastClientReply: '',
              lastAiReply: '',
              isDemo: false,
              isSample: false,
              createdAt: nowIso,
              updatedAt: nowIso
            });
            clientDirectives.navigateTab = 'manual';
            executed.push(`Added genuine lead "${name}" (${handle}) to Manual Outreach Queue.`);
          } else {
            executed.push(`Lead "${handle}" is already in Manual Queue (duplicate prevented).`);
          }
        }
        break;
      }

      case 'add_inbox': {
        const email = String(act.email || '').trim().toLowerCase();
        if (isValidEmail(email) && !state.inboxes.some((i) => i.email.toLowerCase() === email)) {
          const cap = safeNumber(act.dailyCap, 15, { min: 1, max: 100 });
          state.inboxes.push({
            id: `inbox-ai-${Date.now()}`,
            label: `Inbox #${state.inboxes.length + 1}`,
            email,
            provider: 'Gmail Apps Script (HTTPS 443)',
            transport: 'https_gas_relay',
            dailyCap: cap,
            sentToday: 0,
            health: 100,
            consecutiveFailures: 0,
            status: 'STANDBY QUEUE',
            cooldownUntil: null,
            lastError: ''
          });
          normalizeInboxStatuses(state.inboxes);
          clientDirectives.navigateTab = 'api';
          executed.push(`Added sending inbox ${email} (daily cap: ${cap}).`);
        }
        break;
      }

      case 'launch_hunt': {
        const isDemo = state.settings.appMode !== 'live';
        const res = runParallelHunt(state, act.huntId || 'ALL', { isDemo });
        executed.push(`Launched lead hunt (${act.huntId || 'ALL'}) — added ${res.addedLeads.length} lead(s).`);
        break;
      }

      case 'broadcast_directive': {
        const dir = broadcastCollectiveDirective(state, { focusMarket: act.focusMarket || 'ALL' });
        executed.push(`Broadcasted Collective Strategy Directive ${dir.id} to all 7 independent execution agents.`);
        break;
      }

      case 'clear_demo_data': {
        clientDirectives.openConfirmClearDemo = true;
        executed.push('Opened Clear All Demo Data confirmation (genuine records stay 100% safe).');
        break;
      }

      case 'load_demo_data': {
        loadDemoData(state);
        executed.push('Loaded sample/demo records (isDemo: true) without overwriting any genuine records.');
        break;
      }

      case 'update_layout': {
        if (!state.layoutConfig) {
          state.layoutConfig = {
            density: 'spacious',
            accentIntensity: 'normal',
            widgets: DEFAULT_LAYOUT_WIDGETS.map((w) => ({ ...w }))
          };
        }
        if (act.reset) {
          state.layoutConfig = {
            density: 'spacious',
            accentIntensity: 'normal',
            widgets: DEFAULT_LAYOUT_WIDGETS.map((w) => ({ ...w }))
          };
          executed.push('Reset dashboard layout & widget order to defaults.');
        }
        if (['compact', 'spacious'].includes(act.density)) {
          state.layoutConfig.density = act.density;
          executed.push(`Switched UI density to ${act.density}.`);
        }
        if (['normal', 'vibrant', 'minimal'].includes(act.accentIntensity)) {
          state.layoutConfig.accentIntensity = act.accentIntensity;
          executed.push(`Updated liquid accent glow intensity to ${act.accentIntensity}.`);
        }
        if (act.toggleWidget?.id) {
          const w = state.layoutConfig.widgets.find((item) => item.id === act.toggleWidget.id);
          if (w) {
            w.visible = Boolean(act.toggleWidget.visible);
            executed.push(`${w.visible ? 'Shown' : 'Hidden'} "${w.title}" dashboard widget.`);
            clientDirectives.navigateTab = 'analytics';
          }
        }
        if (act.moveToTop) {
          const idx = state.layoutConfig.widgets.findIndex((item) => item.id === act.moveToTop);
          if (idx > 0) {
            const [picked] = state.layoutConfig.widgets.splice(idx, 1);
            state.layoutConfig.widgets.unshift(picked);
            executed.push(`Moved "${picked.title}" to top of Analytics Dashboard.`);
            clientDirectives.navigateTab = 'analytics';
          }
        }
        break;
      }

      default:
        break;
    }
  }

  return { executed, clientDirectives };
}

/**
 * Super-Powered Master AI Co-Pilot & Control Agent:
 * - Diagnoses live server/email/relay/hunt/payment errors and explains exact fixes
 * - Answers ANY question in Hinglish or English (just like an embedded senior engineer)
 * - Guides users to the exact tab/section AND executes full-app control actions
 */
export async function runMasterAgentCommand({
  command,
  state,
  env = null,
  history = [],
  apiKey = '',
  model = 'gemini-2.5-flash',
  timeoutMs = 12000,
  fetchFn = globalThis.fetch
}) {
  const cleanCmd = String(command || '').trim();
  if (!cleanCmd) {
    return {
      ok: false,
      status: 400,
      error: 'Please type or speak a question or command for the Master AI Co-Pilot.'
    };
  }

  const diagnostics = buildSystemDiagnosticReport(state, env);
  let actions = [];
  let source = 'local_intent_engine';
  let aiReply = '';

  const cleanKey = String(apiKey || '').trim();
  if (cleanKey && typeof fetchFn === 'function') {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), safeNumber(timeoutMs, 12000, { min: 1000, max: 25000 }));
    try {
      const recentHistory = Array.isArray(history)
        ? history.slice(-6).map((h) => `${h.role === 'user' ? 'User' : 'AI'}: ${String(h.text || '').slice(0, 260)}`).join('\n')
        : '';

      const prompt = [
        'You are the Embedded Senior Full-Stack AI Co-Pilot & System Control Agent inside "Content Studio — Hybrid OS".',
        'You can BOTH: (1) answer ANY user question in clear Hinglish or English (matching the user language) — diagnosing live system errors, explaining exactly why emails/hunts/payments failed and how to fix them step by step, telling where any setting/feature is located, or giving content/sales strategy advice — AND (2) execute real UI/backend actions when requested.',
        '',
        'LIVE SYSTEM TELEMETRY (use these EXACT facts when answering — never invent fake status!):',
        JSON.stringify({
          appMode: diagnostics.appMode,
          marketMode: diagnostics.marketMode,
          activeCurrency: diagnostics.activeCurrency,
          autoPilotEnabled: diagnostics.autoPilotEnabled,
          autoPilotSummary: diagnostics.autoPilotSummary,
          totals: diagnostics.totals,
          workingSystems: diagnostics.working,
          activeIssues: diagnostics.issues,
          recentErrors: diagnostics.recentErrors,
          plans: (state.plans || []).map((p) => ({ name: p.name, currency: p.currency, price: p.price, isFocus: p.isFocus })),
          appTabs: {
            analytics: '01 Overview (Hero, KPIs, 5 Drag-and-Drop Charts)',
            manual: '02 Outreach (Manual IG/WA/LinkedIn DM Queue, Pain-Point Briefs, 2-Page Preview PDF, AI Coach)',
            global: '03 Agents (Live Business Lead Hunter, Country Hunts, 7 Autonomous Agents, Scale Calculator, Reviews)',
            api: '04 API Auto (01 Inline Email Relay + Copy Exact Code.gs, 02 Test Email, 03 24/7 Auto-Pilot, Prospect Queue, 04 Sending Inboxes & Bulk Replace, 05 Webhooks)',
            crm: '05 CRM (Clients, Advance/Demo/Final Payment Flow, Luxury PDF, 1-Click Copy View, Client Portal, CSV)',
            reels: '06 Reels (Standby AI Reels & Paid Ads, YT Unique Guard, IG Cooldown)',
            plans: '07 Plans (Dynamic India INR & Global USD Pricing Matrix + WhatsApp Menu)',
            app: '08 Settings (Live/Dry Mode, Clear/Load Demo, Drag-and-Drop Layout, Dual-Market Scheduler, API Vault, Agency Info & UPI)'
          }
        }),
        recentHistory ? `\nRECENT CHAT:\n${recentHistory}` : '',
        `\nUSER MESSAGE: "${cleanCmd.slice(0, 800)}"`,
        '',
        'Return ONLY valid JSON: {"reply":"clear helpful Hinglish/English response (can include bullet points and exact step-by-step fixes)","actions":[...]}',
        'Actions array can be empty [] for pure Q&A / diagnostics, OR include 1+ actions from:',
        '- {"type":"navigate_tab","tab":"analytics|manual|global|api|crm|reels|plans|app"}',
        '- {"type":"jump_section","tab":"api|app|global|crm|manual|plans|reels|analytics","sectionId":"api-inline-relay-drawer|setup-apis-card|setup-emails-card|setup-agency-card|settings-layout-card|live-lead-hunter-card|crm-client-list"}',
        '- {"type":"auto_heal_inboxes"}',
        '- {"type":"toggle_autopilot","enabled":true|false}',
        '- {"type":"set_app_mode","mode":"live|demo"}',
        '- {"type":"set_currency","currency":"INR|USD"}',
        '- {"type":"set_market_mode","marketMode":"AUTO_TIMEZONE|GLOBAL_USD|INDIA_UPI"}',
        '- {"type":"update_plan_price","matchPrice":999,"newPrice":1099} or {"type":"update_plan_price","matchName":"Growth","newPrice":1099}',
        '- {"type":"set_focus_plan","matchPrice":1499} or {"type":"set_focus_plan","matchName":"Scale"}',
        '- {"type":"rename_plan","matchName":"Starter","newName":"Basic"}',
        '- {"type":"add_lead","name":"Brand","handle":"@handle"}',
        '- {"type":"add_inbox","email":"a@b.com","dailyCap":15}',
        '- {"type":"launch_hunt","huntId":"ALL|hunt-in-d2c|hunt-us-shopify|hunt-uk-boutiques|hunt-uae-luxury"}',
        '- {"type":"broadcast_directive","focusMarket":"ALL|IN|US|UK|UAE"}',
        '- {"type":"clear_demo_data"} | {"type":"load_demo_data"}',
        '- {"type":"update_layout","density":"compact|spacious","accentIntensity":"normal|vibrant|minimal","reset":false,"toggleWidget":{"id":"widget-funnel","visible":false},"moveToTop":"widget-revenue-trend"}'
      ].join('\n');

      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(cleanKey)}`;
      const res = await fetchFn(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig: { temperature: 0.25, responseMimeType: 'application/json' }
        }),
        signal: controller.signal
      });
      if (res.ok) {
        const data = await res.json();
        const rawText = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('').trim();
        const parsed = JSON.parse(rawText.replace(/^```json\s*|\s*```$/g, ''));
        const replyStr = String(parsed?.reply || '').trim();
        const parsedActions = Array.isArray(parsed?.actions) ? parsed.actions : [];
        if (replyStr || parsedActions.length > 0) {
          actions = parsedActions;
          aiReply = replyStr;
          source = 'live_gemini_agent';
        }
      }
    } catch {
      // Fall back cleanly to local diagnostic + action engine
    } finally {
      clearTimeout(timer);
    }
  }

  // Local fallback if Gemini didn't produce an answer/actions
  if (source !== 'live_gemini_agent') {
    actions = parseLocalCommand(cleanCmd, state);
    if (actions.length === 0 || isDiagnosticOrHelpQuestion(cleanCmd.toLowerCase())) {
      const localQa = buildLocalDiagnosticAnswer(cleanCmd, state, env);
      aiReply = localQa.reply;
      if (actions.length === 0 && localQa.suggestedActions.length > 0) {
        actions = localQa.suggestedActions;
      }
      source = 'local_diagnostic_engine';
    }
  }

  const { executed, clientDirectives } = executeAgentActions(state, actions);

  return {
    ok: true,
    source,
    command: cleanCmd,
    actionsExecuted: executed,
    clientDirectives,
    diagnostics,
    reply: aiReply || (executed.length > 0 ? executed.join(' ') : buildLocalDiagnosticAnswer(cleanCmd, state, env).reply)
  };
}
