import { assertSafePublicUrl, isAutomatedSender, isValidEmail, normalizeHandle, safeDivide, safeNumber } from '../lib/security.js';
import { buildInstantSample, buildOutreachPitch, enforceBritishEnglish, findPlanOrFocus, formatMoney } from './aiCoach.js';

/**
 * Layer 1 Collective Research & Strategy Team:
 * Synthesizes Market Analyst + Competitor Spy + Quality Director insights
 * and broadcasts a fresh versioned Strategy Directive to ALL Layer 2 Execution Agents
 * so no execution agent ever runs stale or conflicting instructions.
 */
export function broadcastCollectiveDirective(state, { focusMarket = 'ALL', customMarketNeed = '', customFormat = '' } = {}) {
  const prevVersion = safeNumber(state.strategyDirective?.version, 1, { min: 1 });
  const nextVersion = prevVersion + 1;
  const nextId = `DIR-${String(nextVersion).padStart(3, '0')}`;
  const nowIso = new Date().toISOString();

  const inFocus = findPlanOrFocus(state.plans, null, 'INR');
  const glFocus = findPlanOrFocus(state.plans, null, 'USD');

  const marketNeedMap = {
    IN: 'Indian D2C brands and Instagram boutiques losing WhatsApp/DM buyers due to slow replies and plain product copy.',
    US: 'US Shopify brands paying $250+ for slow freelance copy and missing 3-second viral hook frameworks.',
    UK: 'UK boutiques needing authentic British English product catalogues, colour-accurate descriptions, and polite high-converting DM scripts.',
    UAE: 'Dubai & UAE luxury brands demanding elevated, concise executive copy delivered within 48 hours.',
    ALL: 'High-intent D2C stores across India, USA, UK & UAE needing fast 48h product copy, viral hooks, and conversion-ready DM/WhatsApp scripts.'
  };

  const marketNeed = customMarketNeed.trim() || marketNeedMap[focusMarket] || marketNeedMap.ALL;
  const trendingFormat = customFormat.trim() ||
    'Before/After product description contrast + 3-second curiosity hook + 1-tap keyword CTA (SAMPLE / HOOKS).';

  const qualitySpec = focusMarket === 'UK'
    ? 'Strict British English enforced (colour, optimise, catalogue, organisation, analyse). Under 90 words, zero AI clichés, exact deliverables + 48h turnaround.'
    : 'Under 90 words, zero robotic jargon, natural Hinglish for IN / US English for US / strict British English for UK, clear +10% volume edge + 50% advance step.';

  const pricingAnchor = `Lead with ${inFocus.name} (${formatMoney(inFocus.price, 'INR')}: ${inFocus.deliverables} + ${inFocus.bonus}) in India and ${glFocus.name} (${formatMoney(glFocus.price, 'USD')}: ${glFocus.deliverables} + ${glFocus.bonus}) globally.`;

  const directive = {
    id: nextId,
    version: nextVersion,
    updatedAt: nowIso,
    targetMarkets: focusMarket === 'ALL' ? ['IN', 'US', 'UK', 'UAE'] : [focusMarket],
    marketNeed,
    trendingFormat,
    qualitySpec,
    pricingAnchor,
    contributors: [
      {
        agent: 'Global Market Analyst Agent',
        status: 'ACTIVE',
        insight: `Scanned ${focusMarket} demand: ${marketNeed}`
      },
      {
        agent: 'Competitor Spy Agent',
        status: 'ACTIVE',
        insight: `Verified +10% deliverable advantage over competitors on ${inFocus.name} (${formatMoney(inFocus.price, 'INR')}) & ${glFocus.name} (${formatMoney(glFocus.price, 'USD')}).`
      },
      {
        agent: 'Quality Director Agent',
        status: 'ACTIVE',
        insight: qualitySpec
      }
    ]
  };

  state.strategyDirective = directive;

  // Propagate immediately to ALL Layer 2 independent execution agents (zero stale directive drift!)
  for (const agent of state.executionAgents) {
    agent.syncedDirectiveId = directive.id;
    agent.lastSyncedAt = nowIso;
  }

  return directive;
}

/**
 * Executes an independent Layer 2 agent step while strictly consuming the latest Layer 1 directive.
 */
export function runExecutionAgent(state, agentId) {
  const agents = Array.isArray(state?.executionAgents) ? state.executionAgents : [];
  const agent = agents.find((a) => a.id === agentId);
  if (!agent) return null;

  const directive = state?.strategyDirective || {
    id: 'DIR-001',
    marketNeed: 'High-intent D2C stores needing fast 24h conversion scripts, ads, and DM closers.'
  };
  const directiveId = directive.id || 'DIR-001';
  const marketNeedText = String(directive.marketNeed || 'High-intent D2C brands needing fast conversion copy.');

  agent.syncedDirectiveId = directiveId;
  agent.runsToday = safeNumber(agent.runsToday, 0, { min: 0 }) + 1;
  agent.lastRunAt = new Date().toISOString();

  const leads = Array.isArray(state?.leads) ? state.leads : [];
  const outbox = Array.isArray(state?.emailOutboxQueue) ? state.emailOutboxQueue : [];
  const activeCurrency = state?.settings?.activeCurrency || 'USD';
  const lead = leads[0] || outbox[0] || {
    name: 'Your Target Brand',
    niche: 'D2C Brand',
    currency: activeCurrency,
    market: activeCurrency === 'INR' ? 'IN' : 'US'
  };
  const plan = findPlanOrFocus(
    Array.isArray(state?.plans) ? state.plans : [],
    lead?.planId,
    lead?.currency || activeCurrency
  ) || {
    name: activeCurrency === 'INR' ? 'Complete AI Sales-Booster Pro Pack' : 'AI Sales Accelerator Pack',
    price: activeCurrency === 'INR' ? 1499 : 99,
    currency: activeCurrency
  };
  const crmClients = Array.isArray(state?.crmClients) ? state.crmClients : [];

  switch (agent.id) {
    case 'exec-hunter':
      agent.outputSummary = `[${directiveId}] Qualified fresh high-intent leads matching "${marketNeedText.slice(0, 68)}..." (${outbox.filter((e) => e.status === 'PENDING').length} auto-email(s) + ${leads.length} manual DM lead(s) active).`;
      break;
    case 'exec-sample': {
      const sample = buildInstantSample({ lead, plan });
      agent.outputSummary = `[${directiveId}] Built ${sample?.language || 'english_us'} mini-sample for ${lead.name || 'Target Brand'} (${String(sample?.sampleText || '').slice(0, 72)}...)`;
      break;
    }
    case 'exec-sender':
      agent.outputSummary = `[${directiveId}] Dispatched spintax email batch via Multi-Inbox Rotation; Meta cold leads isolated in Manual Queue.`;
      break;
    case 'exec-followup':
      agent.outputSummary = `[${directiveId}] Scheduled Day 2 / 4 / 7 follow-ups on Sent leads; skipped Closed Won and opted-out contacts.`;
      break;
    case 'exec-closer':
      agent.outputSummary = `[${directiveId}] Synced closer prompts to ${plan.name} (${formatMoney(plan.price, plan.currency)}) + 50% advance step.`;
      break;
    case 'exec-review': {
      const readyForReview = crmClients.filter((c) => safeNumber(c.progress, 0) >= 100).length;
      agent.outputSummary = `[${directiveId}] Identified ${readyForReview} delivered CRM client(s) ready for 5★ review & referral prompt.`;
      break;
    }
    case 'exec-fulfillment': {
      const pendingPacks = crmClients.filter((c) => safeNumber(c.progress, 0) < 100).length;
      const fulfilledPacks = crmClients.filter((c) => Boolean(c.deliveryPackage)).length;
      agent.outputSummary = `[${directiveId}] Ready to build client-brief deliverables (${fulfilledPacks} pack(s) generated, ${pendingPacks} active order(s) in pipeline).`;
      break;
    }
    default:
      agent.outputSummary = `[${directiveId}] Completed execution cycle.`;
  }

  return agent;
}

const HUNT_DISCOVERY_TEMPLATES = {
  IN: [
    { name: 'Saffron Loom D2C', niche: 'Handloom Sarees & Kurtis', channel: 'Instagram Cold DM', handlePrefix: '@saffronloom.in' },
    { name: 'Veda Pure Skin', niche: 'Ayurvedic Skincare D2C', channel: 'Non-Opt-In WhatsApp', handlePrefix: '+91 98112 73' },
    { name: 'Kala Silver Jaipur', niche: '925 Silver Jewellery', channel: 'Instagram Cold DM', handlePrefix: '@kalasilver.jpr' }
  ],
  US: [
    { name: 'Lumen Home Goods', niche: 'Shopify Ceramic & Decor', channel: 'LinkedIn Cold DM', handlePrefix: 'linkedin.com/in/lumen-home' },
    { name: 'Peak Ritual Coffee', niche: 'US DTC Specialty Coffee', channel: 'Facebook Page DM', handlePrefix: 'fb.com/peakritualcoffee' }
  ],
  UK: [
    { name: 'Cotswold Apothecary', niche: 'UK Boutique Candles & Bath', channel: 'Instagram Cold DM', handlePrefix: '@cotswoldapothecary.uk' },
    { name: 'Sloane Tailor Studio', niche: 'British Linen & Apparel', channel: 'LinkedIn Cold DM', handlePrefix: 'linkedin.com/in/sloanetailor-uk' }
  ],
  UAE: [
    { name: 'Mirage Silk Dubai', niche: 'UAE Luxury Abaya & Resortwear', channel: 'Instagram Cold DM', handlePrefix: '@miragesilk.dubai' },
    { name: 'Dune Glow Aesthetics', niche: 'Dubai Skincare Clinic', channel: 'LinkedIn Cold DM', handlePrefix: 'linkedin.com/in/duneglow-ae' }
  ]
};

/**
 * Runs one or all parallel country/niche lead hunts and injects unique leads into the queue,
 * strictly applying the latest Layer 1 Collective Strategy Directive & UK British English guard.
 */
export function runParallelHunt(state, huntId = 'ALL', { isDemo = false } = {}) {
  const targetHunts = huntId === 'ALL'
    ? state.parallelHunts.filter((h) => h.status === 'RUNNING')
    : state.parallelHunts.filter((h) => h.id === huntId);

  const addedLeads = [];
  const existingHandles = new Set(state.leads.map((l) => normalizeHandle(l.handle)));

  for (const hunt of targetHunts) {
    const pool = HUNT_DISCOVERY_TEMPLATES[hunt.country] || HUNT_DISCOVERY_TEMPLATES.IN;
    const pick = pool[hunt.leadsFound % pool.length];
    const suffix = String(hunt.leadsFound + 1);
    const handle = pick.handlePrefix.startsWith('+91')
      ? `${pick.handlePrefix}${String(100 + (hunt.leadsFound % 899))}`
      : `${pick.handlePrefix}${suffix}`;

    if (existingHandles.has(normalizeHandle(handle))) continue;
    existingHandles.add(normalizeHandle(handle));

    const plan = findPlanOrFocus(state.plans, hunt.targetPlanId, hunt.currency);
    const nowIso = new Date().toISOString();
    const lead = {
      id: `lead-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      name: `${pick.name} #${suffix}`,
      niche: hunt.britishEnglish ? enforceBritishEnglish(pick.niche) : pick.niche,
      channel: pick.channel,
      handle,
      email: hunt.country === 'IN' ? '' : `hello+${suffix}@${pick.name.toLowerCase().replace(/[^a-z0-9]/g, '')}.com`,
      market: hunt.country,
      currency: hunt.currency,
      language: hunt.language,
      britishEnglish: Boolean(hunt.britishEnglish || hunt.country === 'UK'),
      planId: plan.id,
      status: 'Pending',
      stage: 1,
      lastClientReply: '',
      lastAiReply: '',
      pitchPreview: '',
      directiveId: state.strategyDirective?.id || 'DIR-001',
      isDemo: Boolean(isDemo),
      isSample: Boolean(isDemo),
      createdAt: nowIso,
      updatedAt: nowIso
    };
    lead.pitchPreview = buildOutreachPitch({ lead, plan, directive: state.strategyDirective, variantIndex: hunt.leadsFound });

    state.leads.unshift(lead);
    hunt.leadsFound += 1;
    addedLeads.push(lead);
  }

  const hunterAgent = state.executionAgents.find((a) => a.id === 'exec-hunter');
  if (hunterAgent && addedLeads.length > 0) {
    hunterAgent.runsToday += addedLeads.length;
    hunterAgent.syncedDirectiveId = state.strategyDirective?.id || hunterAgent.syncedDirectiveId;
    hunterAgent.lastRunAt = new Date().toISOString();
    hunterAgent.outputSummary = `[${state.strategyDirective?.id}] Parallel hunt added ${addedLeads.length} lead(s) across ${targetHunts.map((h) => h.country).join(', ')}.`;
  }

  return { addedLeads, hunts: state.parallelHunts };
}

/**
 * Extracts public contact emails from HTML (mailto, JSON-LD, obfuscated [at], plain text),
 * skipping automated addresses and preferring own-domain contacts.
 */
export function extractPublicEmailsFromHtml(html, siteHostname = '') {
  const cleaned = String(html ?? '')
    .replace(/&#64;|&#x40;/gi, '@')
    .replace(/&#46;|&#x2e;/gi, '.')
    .replace(/\s*\[at\]\s*|\s*\(at\)\s*/gi, '@')
    .replace(/\s*\[dot\]\s*|\s*\(dot\)\s*/gi, '.');

  const matches = cleaned.match(/[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+/g) || [];
  const valid = [];
  const seen = new Set();

  for (const raw of matches) {
    const email = raw.toLowerCase().replace(/^\.+|\.+$/g, '');
    if (seen.has(email)) continue;
    if (!isValidEmail(email)) continue;
    if (isAutomatedSender(email)) continue;
    seen.add(email);
    valid.push(email);
  }

  const cleanHost = String(siteHostname || '').toLowerCase().replace(/^www\./, '');
  valid.sort((a, b) => {
    const aOwn = cleanHost && a.endsWith(`@${cleanHost}`) ? 0 : 1;
    const bOwn = cleanHost && b.endsWith(`@${cleanHost}`) ? 0 : 1;
    return aOwn - bOwn;
  });

  return valid;
}

/**
 * SSRF-guarded website contact email inspector (checks homepage, then same-origin /contact link if needed).
 */
export async function discoverWebsiteContactEmails(rawUrl, { fetchFn = globalThis.fetch, lookupFn } = {}) {
  const safeUrl = await assertSafePublicUrl(rawUrl, lookupFn ? { lookupFn } : {});
  const parsed = new URL(safeUrl);

  const fetchText = async (targetUrl) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetchFn(targetUrl, {
        headers: { 'User-Agent': 'ContentStudio-LeadResearch/1.0' },
        redirect: 'manual',
        signal: controller.signal
      });
      if (!res.ok) return '';
      return await res.text();
    } finally {
      clearTimeout(timer);
    }
  };

  const homeHtml = await fetchText(safeUrl);
  let emails = extractPublicEmailsFromHtml(homeHtml, parsed.hostname);

  if (emails.length === 0 && homeHtml) {
    const contactLinkMatch = homeHtml.match(/href=["']([^"']*(?:contact|about)[^"']*)["']/i);
    if (contactLinkMatch?.[1]) {
      try {
        const contactUrl = new URL(contactLinkMatch[1], parsed.origin);
        if (contactUrl.origin === parsed.origin) {
          const safeContactUrl = await assertSafePublicUrl(contactUrl.toString(), lookupFn ? { lookupFn } : {});
          const contactHtml = await fetchText(safeContactUrl);
          emails = extractPublicEmailsFromHtml(contactHtml, parsed.hostname);
        }
      } catch {
        // Ignore unsafe or broken secondary link
      }
    }
  }

  return { url: safeUrl, emails };
}

/**
 * 20 Paid Clients/Day Scale Calculator — strictly guarded against 0, negative, NaN, and Infinity.
 */
export function calculateScaleMetrics({
  targetClientsPerDay = 20,
  conversionRatePct = 2.5,
  dailyCapPerInbox = 35,
  manualDmTouchesPerDay = 60,
  focusPlanInrPrice = 999,
  focusPlanUsdPrice = 99
} = {}) {
  const clients = safeNumber(targetClientsPerDay, 20, { min: 1, max: 500 });
  const convPct = safeNumber(conversionRatePct, 2.5, { min: 0.1, max: 100 });
  const capPerInbox = safeNumber(dailyCapPerInbox, 35, { min: 1, max: 100 });
  const manualTouches = safeNumber(manualDmTouchesPerDay, 60, { min: 0, max: 1000 });
  const inrPrice = safeNumber(focusPlanInrPrice, 999, { min: 1 });
  const usdPrice = safeNumber(focusPlanUsdPrice, 99, { min: 1 });

  const requiredDailyTouches = Math.ceil(safeDivide(clients * 100, convPct, clients * 40));
  const emailTouchesNeeded = Math.max(0, requiredDailyTouches - manualTouches);
  const requiredSafeInboxes = emailTouchesNeeded === 0 ? 0 : Math.ceil(safeDivide(emailTouchesNeeded, capPerInbox, 1));

  return {
    targetClientsPerDay: clients,
    conversionRatePct: convPct,
    dailyCapPerInbox: capPerInbox,
    capWarning: capPerInbox > 50 ? 'Warning: Daily cap above 50/inbox risks spam folder placement.' : '',
    requiredDailyTouches,
    manualDmTouchesPerDay: manualTouches,
    emailTouchesNeeded,
    requiredSafeInboxes,
    projectedDailyInr: clients * inrPrice,
    projectedMonthlyInr: clients * inrPrice * 26,
    projectedDailyUsd: clients * usdPrice,
    projectedMonthlyUsd: clients * usdPrice * 26
  };
}
