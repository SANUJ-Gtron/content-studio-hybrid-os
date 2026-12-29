import { computeContentHash } from '../lib/security.js';

export function createInitialState(env = {}) {
  const nowIso = new Date().toISOString();
  const daysAgo = (d) => new Date(Date.now() - d * 86400 * 1000).toISOString();

  const plans = [
    // --- INDIA (INR) — +10% extra volume vs competitors + FREE Hashtag & CTA Bonus ---
    {
      id: 'in-starter',
      currency: 'INR',
      name: 'Starter Pack',
      price: 499,
      assetCount: 18,
      deliverables: '6 Desc · 6 Captions · 6 WA Replies',
      bonus: 'FREE 15 Niche Hashtags',
      deliveryHours: 48,
      edgeNote: '+10% more copy than ₹500 market packs',
      isFocus: false,
      isRetainer: false
    },
    {
      id: 'in-growth',
      currency: 'INR',
      name: 'Growth Pack',
      price: 999,
      assetCount: 48,
      deliverables: '17 Desc · 14 Captions/Hooks · 17 WA Scripts',
      bonus: 'FREE 30 Hashtags + High-Convert CTA Sheet',
      deliveryHours: 48,
      edgeNote: '+10% extra volume vs competitors + CTA Bonus',
      isFocus: true,
      isRetainer: false
    },
    {
      id: 'in-scale',
      currency: 'INR',
      name: 'Scale Pack',
      price: 1499,
      assetCount: 78,
      deliverables: '28 Desc · 22 Captions · 28 WA Scripts',
      bonus: 'FREE 50 Hashtags + Brand Voice Guide',
      deliveryHours: 48,
      edgeNote: '+10% extra deliverables + full brand voice playbook',
      isFocus: false,
      isRetainer: false
    },
    // --- GLOBAL (USD) — +10% extra volume vs competitors + FREE Hashtag & CTA Bonus ---
    {
      id: 'gl-starter',
      currency: 'USD',
      name: 'Global Starter',
      price: 49,
      assetCount: 20,
      deliverables: '11 SEO Desc · 9 Hooks',
      bonus: 'FREE 25 Niche Hashtags',
      deliveryHours: 48,
      edgeNote: '+10% extra SEO assets vs $50 US/UK freelancers',
      isFocus: false,
      isRetainer: false
    },
    {
      id: 'gl-growth',
      currency: 'USD',
      name: 'Global Growth',
      price: 99,
      assetCount: 61,
      deliverables: '28 SEO Desc · 22 Viral Hooks · 11 DM Scripts',
      bonus: 'FREE 50 Hashtags + CTA Playbook',
      deliveryHours: 48,
      edgeNote: '+10% extra volume + conversion-tested DM scripts',
      isFocus: true,
      isRetainer: false
    },
    {
      id: 'gl-scale',
      currency: 'USD',
      name: 'Global Scale',
      price: 199,
      assetCount: 84,
      deliverables: '44 Assets · 28 Hooks · Full Funnel',
      bonus: 'FREE 75 Hashtags + Conversion Copy Audit',
      deliveryHours: 48,
      edgeNote: '+10% extra funnel assets + full conversion audit',
      isFocus: false,
      isRetainer: false
    }
  ];

  const initialDirective = {
    id: 'DIR-001',
    version: 1,
    updatedAt: nowIso,
    targetMarkets: ['IN', 'US', 'UK', 'UAE'],
    marketNeed: 'D2C brands, Shopify stores, and Instagram boutiques losing 60%+ buyer clicks due to weak product descriptions, generic captions, and slow WhatsApp/DM replies.',
    trendingFormat: '3-second curiosity hook + benefit-led product story + frictionless WhatsApp/DM keyword CTA.',
    qualitySpec: 'Under 90 words per pitch/reply, zero robotic AI clichés, crisp deliverables + 48h turnaround, strict British English spelling for UK clients (colour, optimise, catalogue, organisation), natural Hinglish for India.',
    pricingAnchor: 'Lead with Growth Focus Plan (₹999 INR / $99 USD) highlighting +10% extra copy volume + FREE Hashtags & CTA Bonus Pack + simple 50% advance start.',
    contributors: [
      {
        agent: 'Global Market Analyst Agent',
        status: 'ACTIVE',
        insight: 'India D2C skincare/ethnic wear & US/UK Shopify stores convert fastest on 48h turnkey copy bundles.'
      },
      {
        agent: 'Competitor Spy Agent',
        status: 'ACTIVE',
        insight: 'Market averages 15 desc at ₹1,000 / 25 desc at $100 with no WA scripts. Our +10% volume + FREE hashtag/CTA pack wins price comparisons.'
      },
      {
        agent: 'Quality Director Agent',
        status: 'ACTIVE',
        insight: 'Enforcing <90-word zero-confusion replies, UK British spelling guard, and 1 clear CTA per message.'
      }
    ]
  };

  const executionAgents = [
    {
      id: 'exec-hunter',
      order: 1,
      name: '1. Hunter Agent',
      channel: 'Multi-Country Lead Discovery + Website Contact Extractor',
      status: 'ACTIVE',
      syncedDirectiveId: initialDirective.id,
      runsToday: 14,
      lastRunAt: nowIso,
      outputSummary: 'Qualified 14 high-intent D2C & boutique leads across IN, US, UK, UAE.'
    },
    {
      id: 'exec-sample',
      order: 2,
      name: '2. Sample Maker',
      channel: 'Instant Niche Mini-Sample Generator (Hinglish / US / UK)',
      status: 'ACTIVE',
      syncedDirectiveId: initialDirective.id,
      runsToday: 11,
      lastRunAt: nowIso,
      outputSummary: 'Generated 11 tailored 2-desc + 2-hook micro-samples enforcing UK/Hinglish tone.'
    },
    {
      id: 'exec-sender',
      order: 3,
      name: '3. Auto-Sender',
      channel: 'Multi-Inbox Safe Cold Email Rotation (Spintax + HTTPS Relay)',
      status: 'ACTIVE',
      syncedDirectiveId: initialDirective.id,
      runsToday: 28,
      lastRunAt: nowIso,
      outputSummary: 'Dispatched 28 unique spintax emails; routed Meta cold leads strictly to Manual Queue.'
    },
    {
      id: 'exec-followup',
      order: 4,
      name: '4. Follow-Up Bot (Day 2 / 4 / 7)',
      channel: 'Non-Spammy Value Follow-Ups & Stalled Lead Auto-Heal',
      status: 'ACTIVE',
      syncedDirectiveId: initialDirective.id,
      runsToday: 9,
      lastRunAt: nowIso,
      outputSummary: 'Queued Day 2 & Day 4 value nudges; skipped opted-out and closed leads.'
    },
    {
      id: 'exec-closer',
      order: 5,
      name: '5. AI Closer',
      channel: 'Live Hinglish/English Negotiation + 50% Advance UPI/Razorpay',
      status: 'ACTIVE',
      syncedDirectiveId: initialDirective.id,
      runsToday: 7,
      lastRunAt: nowIso,
      outputSummary: 'Handled price & sample objections under 90 words with clear 50% advance step.'
    },
    {
      id: 'exec-review',
      order: 6,
      name: '6. Review Collector',
      channel: 'Post-Delivery 5★ Testimonial & Referral Trigger',
      status: 'ACTIVE',
      syncedDirectiveId: initialDirective.id,
      runsToday: 2,
      lastRunAt: nowIso,
      outputSummary: 'Monitoring 100%-complete CRM projects to request verified reviews.'
    },
    {
      id: 'exec-fulfillment',
      order: 7,
      name: '7. Service Fulfillment Agent',
      channel: 'Client-Brief → Complete Service Pack Builder (Descriptions, Hooks, WA Scripts & Bonus)',
      status: 'ACTIVE',
      syncedDirectiveId: initialDirective.id,
      runsToday: 4,
      lastRunAt: nowIso,
      outputSummary: 'Turns each customer description + ordered plan into ready-to-deliver product descriptions, captions, WhatsApp scripts, and hashtag packs.'
    }
  ];

  const parallelHunts = [
    {
      id: 'hunt-in-d2c',
      name: 'India D2C & Ethnic Boutiques',
      country: 'IN',
      currency: 'INR',
      language: 'hinglish',
      britishEnglish: false,
      niche: 'D2C Skincare, Ethnic Wear & Jewellery',
      targetPlanId: 'in-growth',
      channelMix: 'Instagram Cold DM + Non-Opt-In WhatsApp + Cold Email',
      status: 'RUNNING',
      leadsFound: 18,
      dailyTarget: 60
    },
    {
      id: 'hunt-us-shopify',
      name: 'USA Shopify & DTC Brands',
      country: 'US',
      currency: 'USD',
      language: 'english_us',
      britishEnglish: false,
      niche: 'Shopify Home Goods, Fitness & Beauty',
      targetPlanId: 'gl-growth',
      channelMix: 'Multi-Inbox Cold Email + LinkedIn Cold DM',
      status: 'RUNNING',
      leadsFound: 14,
      dailyTarget: 50
    },
    {
      id: 'hunt-uk-boutiques',
      name: 'UK Boutiques (British English)',
      country: 'UK',
      currency: 'USD',
      language: 'english_uk',
      britishEnglish: true,
      niche: 'UK Fashion Boutiques, Artisanal Home & Jewellery',
      targetPlanId: 'gl-growth',
      channelMix: 'Multi-Inbox Cold Email + Instagram Cold DM',
      status: 'RUNNING',
      leadsFound: 11,
      dailyTarget: 40
    },
    {
      id: 'hunt-uae-luxury',
      name: 'UAE Luxury Clinics & Perfumery',
      country: 'UAE',
      currency: 'USD',
      language: 'english_global',
      britishEnglish: false,
      niche: 'Dubai Aesthetics, Luxury Perfumes & Abaya Brands',
      targetPlanId: 'gl-scale',
      channelMix: 'LinkedIn Cold DM + Cold Email',
      status: 'RUNNING',
      leadsFound: 8,
      dailyTarget: 30
    }
  ];

  const leads = [
    {
      id: 'lead-101',
      name: 'Aarav Botanicals',
      niche: 'Ayurvedic Skincare D2C',
      channel: 'Instagram Cold DM',
      handle: '@aaravbotanicals.in',
      email: '',
      market: 'IN',
      currency: 'INR',
      language: 'hinglish',
      britishEnglish: false,
      planId: 'in-growth',
      status: 'Pending',
      stage: 1,
      lastClientReply: '',
      lastAiReply: '',
      createdAt: nowIso,
      updatedAt: nowIso
    },
    {
      id: 'lead-102',
      name: 'Kora Loom Jaipur',
      niche: 'Handblock Ethnic Wear',
      channel: 'Non-Opt-In WhatsApp',
      handle: '+91 98290 44120',
      email: '',
      market: 'IN',
      currency: 'INR',
      language: 'hinglish',
      britishEnglish: false,
      planId: 'in-growth',
      status: 'Negotiating',
      stage: 4,
      lastClientReply: 'Price zyada hai, ₹499 wala chahiye ya pehle sample dikhao.',
      lastAiReply: '',
      createdAt: nowIso,
      updatedAt: nowIso
    },
    {
      id: 'lead-103',
      name: 'Mayfair Linen Co.',
      niche: 'UK Boutique Bedding & Home',
      channel: 'LinkedIn Cold DM',
      handle: 'linkedin.com/in/claire-mayfair-linen',
      email: 'hello@mayfairlinenco.co.uk',
      market: 'UK',
      currency: 'USD',
      language: 'english_uk',
      britishEnglish: true,
      planId: 'gl-growth',
      status: 'Pending',
      stage: 1,
      lastClientReply: '',
      lastAiReply: '',
      createdAt: nowIso,
      updatedAt: nowIso
    },
    {
      id: 'lead-104',
      name: 'Velour Glow Studio',
      niche: 'US Shopify Cosmetics',
      channel: 'Facebook Page DM',
      handle: 'fb.com/velourglowstudio',
      email: 'founders@velourglow.com',
      market: 'US',
      currency: 'USD',
      language: 'english_us',
      britishEnglish: false,
      planId: 'gl-growth',
      status: 'Sent',
      stage: 2,
      lastClientReply: '',
      lastAiReply: '',
      createdAt: nowIso,
      updatedAt: nowIso
    },
    {
      id: 'lead-105',
      name: 'Al Noor Oud Atelier',
      niche: 'Dubai Luxury Perfumery',
      channel: 'Instagram Cold DM',
      handle: '@alnoor.oud.dubai',
      email: 'concierge@alnooroud.ae',
      market: 'UAE',
      currency: 'USD',
      language: 'english_global',
      britishEnglish: false,
      planId: 'gl-scale',
      status: 'Pending',
      stage: 1,
      lastClientReply: '',
      lastAiReply: '',
      createdAt: nowIso,
      updatedAt: nowIso
    }
  ];

  const inboxes = [
    {
      id: 'inbox-1',
      label: 'Inbox #1',
      email: 'outreach1@contentstudio.in',
      provider: 'Gmail Apps Script (HTTPS 443)',
      transport: 'https_gas_relay',
      dailyCap: 12,
      sentToday: 9,
      health: 99,
      consecutiveFailures: 0,
      status: 'SENDING NOW',
      cooldownUntil: null,
      lastError: ''
    },
    {
      id: 'inbox-2',
      label: 'Inbox #2',
      email: 'outreach2@contentstudio.in',
      provider: 'Brevo API (HTTPS 443)',
      transport: 'brevo_api',
      dailyCap: 12,
      sentToday: 0,
      health: 100,
      consecutiveFailures: 0,
      status: 'STANDBY QUEUE',
      cooldownUntil: null,
      lastError: ''
    },
    {
      id: 'inbox-3',
      label: 'Inbox #3',
      email: 'growth@contentstudio.in',
      provider: 'Resend API (HTTPS 443)',
      transport: 'resend_api',
      dailyCap: 15,
      sentToday: 0,
      health: 98,
      consecutiveFailures: 0,
      status: 'STANDBY QUEUE',
      cooldownUntil: null,
      lastError: ''
    },
    {
      id: 'inbox-4',
      label: 'Inbox #4',
      email: 'hello@contentstudio-global.com',
      provider: 'Google Workspace (HTTPS Relay)',
      transport: 'https_gas_relay',
      dailyCap: 15,
      sentToday: 0,
      health: 97,
      consecutiveFailures: 0,
      status: 'STANDBY QUEUE',
      cooldownUntil: null,
      lastError: ''
    },
    {
      id: 'inbox-5',
      label: 'Inbox #5',
      email: 'uk@contentstudio-global.com',
      provider: 'Zoho Mail (IPv4 Smart TLS)',
      transport: 'smtp_ipv4',
      dailyCap: 15,
      sentToday: 0,
      health: 96,
      consecutiveFailures: 0,
      status: 'STANDBY QUEUE',
      cooldownUntil: null,
      lastError: ''
    },
    {
      id: 'inbox-6',
      label: 'Inbox #6',
      email: 'scale@contentstudio-global.com',
      provider: 'Custom SMTP (IPv4 Port 465)',
      transport: 'smtp_ipv4',
      dailyCap: 15,
      sentToday: 0,
      health: 95,
      consecutiveFailures: 0,
      status: 'STANDBY QUEUE',
      cooldownUntil: null,
      lastError: ''
    }
  ];

  const crmClients = [
    {
      id: 'crm-sample-in-1',
      name: '[SAMPLE] Zari Craft Studio',
      handle: '@zaricraft.sample',
      currency: 'INR',
      market: 'IN',
      planId: 'in-growth',
      planName: 'Growth Pack',
      price: 999,
      deliverables: '17 Desc · 14 Captions/Hooks · 17 WA Scripts + FREE 30 Hashtags + High-Convert CTA Sheet',
      progress: 60,
      advancePaid: true,
      finalPaid: false,
      paymentLinkId: '',
      clientBrief: 'Handcrafted Banarasi & Zari festive ethnic wear for Indian wedding shoppers aged 22-40. USP: pure zari weaving, COD + fast 48h pan-India dispatch, ₹2,499-₹6,999 range.',
      deliveryPackage: null,
      isSample: true,
      createdAt: daysAgo(1),
      updatedAt: nowIso
    },
    {
      id: 'crm-sample-gl-1',
      name: '[SAMPLE] Solstice Candle Co.',
      handle: '@solsticecandle.sample',
      currency: 'USD',
      market: 'US',
      planId: 'gl-growth',
      planName: 'Global Growth',
      price: 99,
      deliverables: '28 SEO Desc · 22 Viral Hooks · 11 DM Scripts + FREE 50 Hashtags + CTA Playbook',
      progress: 100,
      advancePaid: true,
      finalPaid: true,
      paymentLinkId: '',
      clientBrief: 'Small-batch soy wax aromatherapy candles poured in Austin, TX. Vegan, 60-hour burn time, minimalist glass jars for home decor & gifting ($28-$48).',
      deliveryPackage: null,
      isSample: true,
      createdAt: daysAgo(2),
      updatedAt: nowIso
    }
  ];

  const reviews = [
    {
      id: 'rev-sample-1',
      clientName: '[SAMPLE] Rhea Malhotra — Ethnic Wear Brand',
      market: 'IN',
      rating: 5,
      quote: '[SAMPLE] 48 hours mein 17 product descriptions aur WhatsApp scripts mili — DM replies double fast ho gaye.',
      isSample: true,
      createdAt: daysAgo(2)
    },
    {
      id: 'rev-sample-2',
      clientName: '[SAMPLE] Oliver Grant — UK Boutique Founder',
      market: 'UK',
      rating: 5,
      quote: '[SAMPLE] Crisp British English product copy and high-converting hooks delivered ahead of schedule.',
      isSample: true,
      createdAt: daysAgo(3)
    }
  ];

  const sampleReel1Hash = computeContentHash(['REEL-001', '3 Hooks That Fix Dead Shopify Product Pages']);
  const sampleReel2Hash = computeContentHash(['REEL-002', 'Why Your Instagram Bio Loses WhatsApp Buyers']);
  const sampleReel3Hash = computeContentHash(['REEL-003', 'Before vs After: ₹999 Copy Rewrite Case Study']);

  const reelsGrowth = {
    approved: false, // STRICTLY LOCKED BY DEFAULT until revenue starts & user clicks Approve & Start
    approvedAt: null,
    monthlyBudgetInr: 7500,
    igCooldownDays: 21,
    minAdConversionPct: 10,
    youtubePostedRegistry: [
      {
        videoId: 'REEL-001',
        contentHash: sampleReel1Hash,
        title: '3 Hooks That Fix Dead Shopify Product Pages',
        postedAt: daysAgo(18)
      }
    ],
    instagramPostHistory: [
      {
        videoId: 'REEL-001',
        title: '3 Hooks That Fix Dead Shopify Product Pages',
        postedAt: daysAgo(25) // Older than 21-day cooldown -> eligible for smart recycle once approved!
      },
      {
        videoId: 'REEL-002',
        title: 'Why Your Instagram Bio Loses WhatsApp Buyers',
        postedAt: daysAgo(5) // Inside 21-day cooldown -> blocked from repeat until cooldown passes
      }
    ],
    reelsCatalog: [
      {
        videoId: 'REEL-001',
        contentHash: sampleReel1Hash,
        title: '3 Hooks That Fix Dead Shopify Product Pages',
        triggerKeyword: 'HOOKS',
        views: 14200,
        comments: 180,
        dmsTriggered: 26, // 14.4% Comment-to-DM (>= 10% -> eligible for Paid Ads after approval)
        promoted: false,
        lastIgPostedAt: daysAgo(25),
        ytPosted: true
      },
      {
        videoId: 'REEL-002',
        contentHash: sampleReel2Hash,
        title: 'Why Your Instagram Bio Loses WhatsApp Buyers',
        triggerKeyword: 'SCRIPTS',
        views: 8600,
        comments: 110,
        dmsTriggered: 7, // 6.4% Comment-to-DM (< 10% -> BLOCKED from Paid Ads!)
        promoted: false,
        lastIgPostedAt: daysAgo(5),
        ytPosted: false
      },
      {
        videoId: 'REEL-003',
        contentHash: sampleReel3Hash,
        title: 'Before vs After: ₹999 Copy Rewrite Case Study',
        triggerKeyword: 'SAMPLE',
        views: 11400,
        comments: 140,
        dmsTriggered: 19, // 13.6% Comment-to-DM (>= 10% -> eligible once approved)
        promoted: false,
        lastIgPostedAt: null,
        ytPosted: false
      }
    ],
    activityLog: [
      {
        at: nowIso,
        level: 'info',
        message: 'AI Reels & Ads is in STANDBY (LOCKED). Zero ad spend or AI video generation can run until you set a budget and click Approve & Start.'
      }
    ]
  };

  const initial = {
    schemaVersion: 1,
    updatedAt: nowIso,
    settings: {
      agencyName: env.AGENCY_NAME || 'Content Studio',
      upiId: env.DEFAULT_UPI_ID || 'contentstudio@upi',
      razorpayLinkBase: 'https://rzp.io/l/content-studio',
      activeCurrency: 'INR',
      fxUsdToInr: env.DEFAULT_FX_USD_TO_INR || 85,
      dailyClientGoal: 20,
      weeklySprintGoal: 10,
      conversionRatePct: 2.5,
      defaultLanguage: 'hinglish'
    },
    plans,
    leads: leads.map((l) => ({ ...l, isSample: true })),
    inboxes,
    emailFailoverLog: [
      {
        at: nowIso,
        event: 'SYSTEM_READY',
        fromInbox: 'Inbox #1',
        toInbox: 'Inbox #2',
        detail: '6-inbox safe rotation armed. HTTPS port-443 relays prioritized for Render Free compatibility.'
      }
    ],
    stalledEmailQueue: [],
    webhookEvents: [],
    strategyDirective: initialDirective,
    executionAgents,
    parallelHunts,
    crmClients,
    reviews,
    reelsGrowth
  };

  if (env.START_CLEAN) {
    clearDemoData(initial);
  }
  return initial;
}

/**
 * Removes all starter demo/sample leads, [SAMPLE] CRM records, [SAMPLE] reviews,
 * demo logs, demo counters, and demo reels records while preserving:
 * - User's agency settings (name, UPI, FX rate, goals)
 * - User's customized pricing plans & Focus Plan (★)
 * - Real non-sample leads, CRM clients, and verified reviews
 * - Layer 1/2 agent setup (reset to clean 0 runs) and Reels LOCKED standby guard
 */
export function clearDemoData(state, { wipeAllLeadsAndClients = false } = {}) {
  const nowIso = new Date().toISOString();

  state.leads = wipeAllLeadsAndClients
    ? []
    : (state.leads || []).filter((l) => !l.isSample && !/^lead-10[1-5]$/.test(l.id));

  state.crmClients = wipeAllLeadsAndClients
    ? []
    : (state.crmClients || []).filter((c) => !c.isSample);

  state.reviews = wipeAllLeadsAndClients
    ? []
    : (state.reviews || []).filter((r) => !r.isSample);

  // Reset demo inbox send counters cleanly without deleting configured inboxes
  let firstActive = false;
  for (const ib of state.inboxes || []) {
    ib.sentToday = 0;
    ib.consecutiveFailures = 0;
    ib.cooldownUntil = null;
    ib.lastError = '';
    ib.health = 100;
    if (!firstActive) {
      ib.status = 'SENDING NOW';
      firstActive = true;
    } else {
      ib.status = 'STANDBY QUEUE';
    }
  }

  state.stalledEmailQueue = [];
  state.webhookEvents = [];
  state.emailFailoverLog = [
    {
      at: nowIso,
      event: 'CLEAN_LIVE_READY',
      fromInbox: state.inboxes?.[0]?.label || 'Inbox #1',
      toInbox: state.inboxes?.[1]?.label || 'Standby',
      detail: 'Demo data cleared. Ready for live production outreach.'
    }
  ];

  // Zero out demo run counters on Layer 2 agents & Parallel Hunts
  for (const agent of state.executionAgents || []) {
    agent.runsToday = 0;
    agent.lastRunAt = nowIso;
    agent.outputSummary = `[${state.strategyDirective?.id || 'DIR-001'}] Ready for live production runs.`;
  }
  for (const hunt of state.parallelHunts || []) {
    hunt.leadsFound = 0;
  }

  // Clear demo reels history & catalog, keep strictly LOCKED until user approves
  if (state.reelsGrowth) {
    state.reelsGrowth.approved = false;
    state.reelsGrowth.approvedAt = null;
    state.reelsGrowth.youtubePostedRegistry = [];
    state.reelsGrowth.instagramPostHistory = [];
    state.reelsGrowth.reelsCatalog = [];
    state.reelsGrowth.activityLog = [
      {
        at: nowIso,
        level: 'info',
        message: 'Demo reels cleared. Module remains LOCKED (Standby) until you approve a monthly budget.'
      }
    ];
  }

  state.updatedAt = nowIso;
  return state;
}

