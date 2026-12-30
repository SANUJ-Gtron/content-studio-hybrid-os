import { isValidEmail, normalizeHandle, safeNumber } from '../lib/security.js';
import { findPlanOrFocus, formatMoney } from './aiCoach.js';
import { broadcastCollectiveDirective, runParallelHunt } from './agentsEngine.js';
import { normalizeInboxStatuses } from './emailRotation.js';
import { syncPlanChangesToCrm } from './crmService.js';
import { DEFAULT_LAYOUT_WIDGETS, loadDemoData } from '../data/defaults.js';

const TAB_ALIASES = [
  { tab: 'analytics', re: /\b(analytics|dashboard|chart|charts|graph|graphs|stats|metrics|overview|report)\b/i },
  { tab: 'manual', re: /\b(manual|outreach|dm|coach|reply|leads|prospects|queue)\b/i },
  { tab: 'global', re: /\b(global|agent|agents|hunt|hunts|multi-?hunt|strategy|sprint|reviews|scale)\b/i },
  { tab: 'api', re: /\b(api|automation|inbox|inboxes|email rotation|failover|webhook|webhooks)\b/i },
  { tab: 'crm', re: /\b(crm|payment|payments|ledger|clients|deals|revenue|csv)\b/i },
  { tab: 'reels', re: /\b(reel|reels|shorts|ads|paid ads|youtube|instagram reels)\b/i },
  { tab: 'plans', re: /\b(plan|plans|pricing|price|prices|pack|packs|retainer)\b/i },
  { tab: 'app', re: /\b(setting|settings|setup|config|keys|api keys|layout|app|install|upi)\b/i }
];

const WIDGET_ALIASES = [
  { id: 'widget-revenue-trend', re: /\b(revenue|profit|trend|area|line)\b/i },
  { id: 'widget-funnel', re: /\b(funnel|outreach|conversion|bar)\b/i },
  { id: 'widget-plan-mix', re: /\b(plan|mix|donut|sales mix|share)\b/i },
  { id: 'widget-inbox-health', re: /\b(inbox|health|cap|email)\b/i },
  { id: 'widget-velocity-gauge', re: /\b(velocity|gauge|sprint|20\/day|scale)\b/i }
];

/**
 * Deterministic zero-cost Hinglish + English intent parser for the Floating Master AI Control Agent.
 * Guarantees 100% reliable command execution even with zero API key or offline.
 */
export function parseLocalCommand(rawCommand, state) {
  const cmd = String(rawCommand || '').trim();
  const lower = cmd.toLowerCase();
  if (!cmd) return [];

  const actions = [];

  // 1. Global Mode switch (Live vs Dry/Try/Demo)
  if (/\b(live mode|go live|production mode|switch to live|live on|live karo|live chalu)\b/i.test(lower)) {
    actions.push({ type: 'set_app_mode', mode: 'live' });
  } else if (/\b(demo mode|try mode|dry mode|dry run|sandbox|switch to demo|switch to try|switch to dry|demo on|try karo|dry karo)\b/i.test(lower)) {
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
  } else if (/\b(usd|dollar|global currency|switch to usd)\b/i.test(lower) && !/\bplan\b/i.test(lower)) {
    actions.push({ type: 'set_currency', currency: 'USD' });
  } else if (/\b(inr|rupee|india currency|switch to inr)\b/i.test(lower) && !/\bplan\b/i.test(lower)) {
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

  // 7. Add Lead: e.g. "Add lead Sharma Jewels @sharmajewels" or "Add new lead Priya Boutique +91 9876543210"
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
  if (/\b(run|launch|start|find)\b.*\b(hunt|leads)\b/i.test(lower) && !addLeadMatch) {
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

  // 11. Layout Customization (density, accent, widget show/hide, move to top, reset)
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

  // 12. Tab Navigation (if explicitly requested or if no other mutation matched)
  const explicitNav = /\b(open|go to|switch to|show|kholo|jao|dikhao|tab|view)\b/i.test(lower);
  if (explicitNav || actions.length === 0) {
    for (const entry of TAB_ALIASES) {
      if (entry.re.test(lower)) {
        // Avoid navigating away if the user only asked to hide a widget on current page unless explicit tab name mentioned
        if (!actions.some((a) => a.type === 'set_app_mode' || a.type === 'update_plan_price' || a.type === 'set_focus_plan' || a.type === 'clear_demo_data' || a.type === 'load_demo_data' || a.type === 'add_lead' || a.type === 'add_inbox' || a.type === 'update_layout')) {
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
    openConfirmClearDemo: false
  };

  for (const act of actions) {
    switch (act.type) {
      case 'navigate_tab': {
        const validTabs = ['analytics', 'manual', 'global', 'api', 'crm', 'reels', 'plans', 'app'];
        if (validTabs.includes(act.tab)) {
          clientDirectives.navigateTab = act.tab;
          executed.push(`Switched view to "${act.tab}" tab.`);
        }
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
        // Always require user confirmation in UI before erasing data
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
 * Runs the Master AI Control Agent via Live Gemini API (structured JSON action array, 10s timeout)
 * with instant fallback to our deterministic Hinglish + English local action parser.
 */
export async function runMasterAgentCommand({
  command,
  state,
  apiKey = '',
  model = 'gemini-2.5-flash',
  timeoutMs = 10000,
  fetchFn = globalThis.fetch
}) {
  const cleanCmd = String(command || '').trim();
  if (!cleanCmd) {
    return {
      ok: false,
      status: 400,
      error: 'Please type or speak a command for the Master AI Agent.'
    };
  }

  let actions = [];
  let source = 'local_intent_engine';
  let aiReply = '';

  const cleanKey = String(apiKey || '').trim();
  if (cleanKey && typeof fetchFn === 'function') {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), safeNumber(timeoutMs, 10000, { min: 1000, max: 25000 }));
    try {
      const prompt = [
        'You are the Master AI Control Agent for Content Studio — Hybrid OS. Convert the user command (English or Hinglish) into structured JSON actions.',
        `Available tabs: analytics, manual, global, api, crm, reels, plans, app.`,
        `Current plans: ${state.plans.map((p) => `${p.name} (${p.currency} ${p.price})`).join(', ')}.`,
        `Current widgets: widget-revenue-trend, widget-funnel, widget-plan-mix, widget-inbox-health, widget-velocity-gauge.`,
        `User command: "${cleanCmd.slice(0, 400)}"`,
        'Return ONLY JSON: {"reply":"short friendly confirmation","actions":[...]} where each action is one of:',
        '- {"type":"navigate_tab","tab":"analytics|manual|global|api|crm|reels|plans|app"}',
        '- {"type":"set_app_mode","mode":"live|demo"}',
        '- {"type":"set_currency","currency":"INR|USD"}',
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
          generationConfig: { temperature: 0.1, responseMimeType: 'application/json' }
        }),
        signal: controller.signal
      });
      if (res.ok) {
        const data = await res.json();
        const rawText = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('').trim();
        const parsed = JSON.parse(rawText.replace(/^```json\s*|\s*```$/g, ''));
        if (Array.isArray(parsed?.actions) && parsed.actions.length > 0) {
          actions = parsed.actions;
          aiReply = String(parsed.reply || '').trim();
          source = 'live_gemini_agent';
        }
      }
    } catch {
      // Fall back cleanly to local parser
    } finally {
      clearTimeout(timer);
    }
  }

  if (actions.length === 0) {
    actions = parseLocalCommand(cleanCmd, state);
  }

  const { executed, clientDirectives } = executeAgentActions(state, actions);

  if (executed.length === 0) {
    return {
      ok: true,
      source,
      command: cleanCmd,
      actionsExecuted: [],
      clientDirectives,
      reply: 'Try commands like: "Switch to Live Mode", "Change 999 plan to 1099", "CRM kholo", "Add lead Aura Silk @aurasilk", "Hide funnel widget", or "Clear Demo Data".'
    };
  }

  return {
    ok: true,
    source,
    command: cleanCmd,
    actionsExecuted: executed,
    clientDirectives,
    reply: aiReply || executed.join(' ')
  };
}
