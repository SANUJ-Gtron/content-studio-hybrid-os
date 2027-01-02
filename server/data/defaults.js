import { computeContentHash } from '../lib/security.js';
import { buildDemoOutreachLogs } from '../services/outreachInspector.js';

export function createInitialState(env = {}) {
  const nowIso = new Date().toISOString();
  const daysAgo = (d) => new Date(Date.now() - d * 86400 * 1000).toISOString();

  const plans = [
    // --- INDIA INSTANT-UPI OFFERS (INR — Cashfree Payments / Direct UPI Same-Day Settlement) ---
    {
      id: 'in-growth',
      tier: 'STARTER',
      tierKey: 'india_starter_999',
      currency: 'INR',
      name: 'STARTER — AI Sales Accelerator Pack',
      price: 999,
      assetCount: 63,
      deliverables: 'Brand Audit · 15 Viral Reels Scripts · 15 Social Captions · 5 Carousels · 5 Paid Ads (PAS/AIDA) · 10 DM/WA Closing Scripts · 5 CRO Product Desc + Bio/Hero · 7-Day Flash Sale Kit',
      bonus: 'FREE Niche Hashtag Clusters + Luxury Copy-Paste PDF + 1-Click Copy Web View',
      deliveryHours: 24,
      edgeNote: '24-Hour Express Delivery | Strictly Locked Starter Counts via Instant UPI',
      isFocus: true,
      isRetainer: false,
      matrix: {
        tier: 'STARTER',
        brandAudit: true,
        reelsScripts: 15,
        captions: 15,
        carousels: 5,
        paidAds: 5,
        dmScripts: 10,
        croDescriptions: 5,
        faqs: 5,
        flashSaleDays: 7,
        emailWaFlows: 0,
        hashtags: 36,
        competitorBreakdown: false,
        websiteCroAudit: false,
        offerPsychologyBlueprint: false,
        calendar30Day: false,
        reviewScripts: false,
        ugcReviewTemplates: false
      }
    },
    {
      id: 'in-scale',
      tier: 'PRO',
      tierKey: 'india_pro_1499',
      currency: 'INR',
      name: 'PRO — Complete AI Revenue & Growth OS',
      price: 1499,
      assetCount: 205,
      deliverables: 'Brand Audit · 30 Viral Reels Scripts · 30 Captions · 15 Carousels · Competitor Spy Teardown · 20 Paid Ads Vault · Full Website CRO + 30 Product Desc + 10 FAQs · 14 Email/WA Flows · 25 DM Playbook',
      bonus: 'FREE Offer Psychology Blueprint + 30-Day Posting & Sales Calendar + UGC/Review Templates + Niche Hashtags + Luxury PDF + 1-Click Copy Web View',
      deliveryHours: 24,
      edgeNote: 'Complete Agency-Grade Pro OS for just ₹500 extra | 24h Express UPI',
      isFocus: false,
      isRetainer: false,
      matrix: {
        tier: 'PRO',
        brandAudit: true,
        reelsScripts: 30,
        captions: 30,
        carousels: 15,
        paidAds: 20,
        dmScripts: 25,
        croDescriptions: 30,
        faqs: 10,
        flashSaleDays: 7,
        emailWaFlows: 14,
        hashtags: 60,
        competitorBreakdown: true,
        websiteCroAudit: true,
        offerPsychologyBlueprint: true,
        calendar30Day: true,
        reviewScripts: true,
        ugcReviewTemplates: true
      }
    },
    // --- GLOBAL MARKET OFFERS (USD — Stripe / Wise / International Payment Link) ---
    {
      id: 'gl-growth',
      tier: 'STARTER',
      tierKey: 'global_starter_99',
      currency: 'USD',
      name: 'STARTER — AI Sales Accelerator Pack',
      price: 99,
      assetCount: 63,
      deliverables: 'Brand Audit · 15 Viral Reels/Shorts/TikTok Scripts · 15 Captions · 5 Carousels · 5 Direct-Response Paid Ads (PAS/AIDA) · 10 DM & WA Closing Scripts · 5 CRO Product Desc + Bio/Hero · 7-Day Flash Sale Kit',
      bonus: 'FREE Niche Hashtag Clusters + Luxury Copy-Paste PDF + 1-Click Copy Web View',
      deliveryHours: 24,
      edgeNote: '24-Hour Express Delivery | High-Velocity Global Starter Offer',
      isFocus: true,
      isRetainer: false,
      matrix: {
        tier: 'STARTER',
        brandAudit: true,
        reelsScripts: 15,
        captions: 15,
        carousels: 5,
        paidAds: 5,
        dmScripts: 10,
        croDescriptions: 5,
        faqs: 5,
        flashSaleDays: 7,
        emailWaFlows: 0,
        hashtags: 36,
        competitorBreakdown: false,
        websiteCroAudit: false,
        offerPsychologyBlueprint: false,
        calendar30Day: false,
        reviewScripts: false,
        ugcReviewTemplates: false
      }
    },
    {
      id: 'gl-scale',
      tier: 'PRO',
      tierKey: 'global_pro_199',
      currency: 'USD',
      name: 'PRO — Complete AI Revenue & Growth OS',
      price: 199,
      assetCount: 205,
      deliverables: 'Brand Audit · 30 Viral Reels Scripts · 30 Captions · 15 Carousels · Competitor Spy Teardown · 20 Paid Ads Vault · Full Website/Shopify CRO + 30 Product Desc + 10 FAQs · 14 Email/WA Flows · 25 DM Playbook',
      bonus: 'FREE Offer Psychology Blueprint + 30-Day Posting & Sales Calendar + UGC/Review Templates + Niche Hashtags + Luxury PDF + 1-Click Copy Web View',
      deliveryHours: 48,
      edgeNote: '48-Hour Full Brand Overhaul | Locked Pro Tier Operating System',
      isFocus: false,
      isRetainer: false,
      matrix: {
        tier: 'PRO',
        brandAudit: true,
        reelsScripts: 30,
        captions: 30,
        carousels: 15,
        paidAds: 20,
        dmScripts: 25,
        croDescriptions: 30,
        faqs: 10,
        flashSaleDays: 7,
        emailWaFlows: 14,
        hashtags: 60,
        competitorBreakdown: true,
        websiteCroAudit: true,
        offerPsychologyBlueprint: true,
        calendar30Day: true,
        reviewScripts: true,
        ugcReviewTemplates: true
      }
    }
  ];

  const initialDirective = {
    id: 'DIR-001',
    version: 1,
    updatedAt: nowIso,
    targetMarkets: ['IN', 'US', 'UK', 'UAE'],
    marketNeed: 'D2C brands, Shopify stores, and Instagram boutiques losing daily orders to weak 3-second Reel hooks, feature-only captions, and ghosted "Price?" DMs.',
    trendingFormat: 'Pain-point-first personal opener + 2-page Custom Brand Preview PDF (1 Reel Script + 1 Ad/Caption + 2 DM Objection Replies) + 24h express delivery.',
    qualitySpec: 'Zero robotic spam or fake guarantees. Cold emails strictly 110–160 words; IG/WA DMs under 70 words; replies under 90 words; strict British English for UK; natural Hinglish/Indian English for India.',
    pricingAnchor: 'Global: $99 AI Sales Accelerator (24h) + $999 Complete AI Revenue OS (48h). India: ₹999 Instant Starter + ₹1,499 Complete Sales-Booster Pro (2x volume for +₹500) via instant UPI.',
    contributors: [
      {
        agent: 'Global Market Analyst Agent',
        status: 'ACTIVE',
        insight: 'IST 10 PM–6 AM targets US/UK/UAE ($99/$999 via Stripe/Wise); IST 9 AM–6 PM targets India D2C/local brands (₹999/₹1,499 via Instant UPI).'
      },
      {
        agent: 'Competitor Spy Agent',
        status: 'ACTIVE',
        insight: 'Diagnoses each lead\'s exact brand observation + 2–3 conversion leaks before outreach so every pitch feels founder-to-founder.'
      },
      {
        agent: 'Quality Director Agent',
        status: 'ACTIVE',
        insight: 'Enforces 100% AI-generated full-funnel scripts/copy packaged into Luxury Copy-Paste-Friendly PDFs + 1-Click Copy Web View.'
      }
    ]
  };

  const executionAgents = [
    {
      id: 'exec-hunter',
      order: 1,
      name: '1. Hunter Agent',
      channel: 'Multi-Country Lead Discovery + Pre-Pitch Pain-Point Diagnosis',
      status: 'ACTIVE',
      syncedDirectiveId: initialDirective.id,
      runsToday: 14,
      lastRunAt: nowIso,
      outputSummary: 'Qualified 14 high-intent brands with structured brand observations & revenue-leak briefs.'
    },
    {
      id: 'exec-sample',
      order: 2,
      name: '2. Sample Maker',
      channel: '2-Page Custom Preview PDF + Mini-Sample Generator (Hinglish / US / UK)',
      status: 'ACTIVE',
      syncedDirectiveId: initialDirective.id,
      runsToday: 11,
      lastRunAt: nowIso,
      outputSummary: 'Generated 11 tailored 2-page Custom Preview PDFs (1 Reel Script + 1 Ad + 2 DM Replies).'
    },
    {
      id: 'exec-sender',
      order: 3,
      name: '3. Auto-Sender',
      channel: 'Multi-Inbox Pain-Point Cold Email Rotation (2-Page PDF Attached + HTTPS Relay)',
      status: 'ACTIVE',
      syncedDirectiveId: initialDirective.id,
      runsToday: 28,
      lastRunAt: nowIso,
      outputSummary: 'Dispatched 28 pain-point-first emails (110–160 words) with attached 2-page Custom Preview PDFs.'
    },
    {
      id: 'exec-followup',
      order: 4,
      name: '4. Follow-Up Bot (+6h / +18h / +30h)',
      channel: '3-Step Value-Add Follow-Ups (DM Script -> Competitor Hook -> Polite Urgency)',
      status: 'ACTIVE',
      syncedDirectiveId: initialDirective.id,
      runsToday: 9,
      lastRunAt: nowIso,
      outputSummary: 'Dispatched value-add DM scripts & competitor hook insights; zero robotic "just checking in".'
    },
    {
      id: 'exec-closer',
      order: 5,
      name: '5. AI Closer',
      channel: 'Live Hinglish/English Negotiation + Dynamic Custom Add-On Upsell + Hot-Lead Pinning',
      status: 'ACTIVE',
      syncedDirectiveId: initialDirective.id,
      runsToday: 7,
      lastRunAt: nowIso,
      outputSummary: 'Closed deals & auto-quoted custom add-on upgrades (extra SKUs, bilingual Hindi, funnels).'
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
      niche: 'Soy Candles, Clean Skincare & Activewear',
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
      planId: 'in-scale',
      status: 'Pending',
      stage: 1,
      isHotLead: false,
      hotLeadReason: '',
      customAddons: [],
      painPointBrief: {
        brand_observation: 'Loved Aarav Botanicals clean saffron serum & Kumkumadi reels — strong studio visuals.',
        revenue_leaks: [
          'Reels open with slow product pans instead of a 3-second scroll-stopper hook causing early swipe-aways.',
          'Comments asking "Price?" go unanswered or get a plain price without trust/COD objection handling.',
          'No 7-day WhatsApp broadcast / flash-sale story push to convert warm followers.'
        ],
        tailored_angle: 'Turn their existing product clips into 20 high-retention Hinglish Reel scripts + 20 WhatsApp DM closers in 24h.',
        competitor_hook_insight: 'Top Indian Ayurvedic D2C brands open with "90% log skincare mein ye 1 galti karte hain" + Comment PRICE trigger.'
      },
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
      planId: 'in-scale',
      status: 'Negotiating',
      stage: 4,
      isHotLead: true,
      hotLeadReason: 'Active price/sample inquiry on WhatsApp',
      customAddons: [],
      painPointBrief: {
        brand_observation: 'Saw Kora Loom Jaipur festive handblock cotton suits — super crisp drape photography.',
        revenue_leaks: [
          'Captions list fabric specs instead of festive urgency & buyer scarcity triggers.',
          'Buyers asking "Price?" or "Mehnga hai" drop off without structured objection-handling replies.'
        ],
        tailored_angle: '24-hour Complete AI Sales-Booster Pro Pack (₹1,499) with 20 Reel scripts, 10 Meta ads & 20 WhatsApp closing replies.',
        competitor_hook_insight: 'Leading Jaipur ethnic boutiques pair 3-second styling transition hooks with instant WhatsApp COD scripts.'
      },
      lastClientReply: 'Price zyada hai, ₹999 wala chahiye ya pehle sample dikhao.',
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
      isHotLead: false,
      hotLeadReason: '',
      customAddons: [],
      painPointBrief: {
        brand_observation: 'Admired Mayfair Linen Co. coastal-colour organic bedding showcase — refined British aesthetic.',
        revenue_leaks: [
          'Product captions highlight thread count rather than sleep transformation and clear urgency CTAs.',
          'No retargeting PAS/AIDA paid ads or structured DM objection replies for high-ticket shoppers.'
        ],
        tailored_angle: '24h AI Sales Accelerator Pack ($99) in authentic British English with 15 Reel scripts, 5 paid ads & 10 DM closers.',
        competitor_hook_insight: 'Top UK home boutiques lead with tactile "hotel bed at home in 30 seconds" hooks + retargeting carousels.'
      },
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
      isHotLead: false,
      hotLeadReason: '',
      customAddons: [],
      painPointBrief: {
        brand_observation: 'Checked out Velour Glow Studio lip-oil shade drops — great packaging and clean UGC.',
        revenue_leaks: [
          'Short-form clips lack a sharp 3-second curiosity hook and on-screen CTA overlay.',
          'No 7-day flash sale story sequence or abandoned-cart recovery copy.'
        ],
        tailored_angle: '24h AI Sales Accelerator Pack ($99) unlocking 15 TikTok/Reel scripts, 5 paid ads & 7-day flash sale kit.',
        competitor_hook_insight: 'Fast-growing US beauty brands use 3-second "shade-test myth-buster" hooks + comment-to-DM flows.'
      },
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
      isHotLead: false,
      hotLeadReason: '',
      customAddons: [],
      painPointBrief: {
        brand_observation: 'Noticed Al Noor Oud Atelier signature royal oud bottles — standout luxury presentation.',
        revenue_leaks: [
          'High-intent Dubai buyers ask price in DMs and go cold without luxury objection-handling scripts.',
          'No full-funnel email/WhatsApp VIP drop flows or 20-angle paid ads vault.'
        ],
        tailored_angle: '48h Complete AI Revenue & Growth OS ($999) covering 30 Reel scripts, 20 ads, full CRO copy & 14 automated flows.',
        competitor_hook_insight: 'Luxury UAE fragrance houses pair "12-hour sillage test" hooks with VIP WhatsApp concierge scripts.'
      },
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

  const analyticsSeries = [
    { day: 'Day 1', label: 'Mon', inrBooked: 999, inrCollected: 500, usdBooked: 49, usdCollected: 49, touches: 42, replies: 7, isDemo: true },
    { day: 'Day 2', label: 'Tue', inrBooked: 1998, inrCollected: 1499, usdBooked: 99, usdCollected: 50, touches: 58, replies: 11, isDemo: true },
    { day: 'Day 3', label: 'Wed', inrBooked: 1499, inrCollected: 999, usdBooked: 99, usdCollected: 99, touches: 64, replies: 13, isDemo: true },
    { day: 'Day 4', label: 'Thu', inrBooked: 2498, inrCollected: 1998, usdBooked: 199, usdCollected: 100, touches: 72, replies: 15, isDemo: true },
    { day: 'Day 5', label: 'Fri', inrBooked: 2997, inrCollected: 2498, usdBooked: 99, usdCollected: 99, touches: 81, replies: 18, isDemo: true },
    { day: 'Day 6', label: 'Sat', inrBooked: 1998, inrCollected: 1499, usdBooked: 148, usdCollected: 148, touches: 68, replies: 14, isDemo: true },
    { day: 'Day 7', label: 'Sun', inrBooked: 2498, inrCollected: 1998, usdBooked: 199, usdCollected: 150, touches: 75, replies: 16, isDemo: true }
  ];

  const envSenderEmails = String(env.DEFAULT_SENDER_EMAILS || '')
    .split(/[\n,;]+/)
    .map((e) => e.trim().toLowerCase())
    .filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e));

  const bootInboxes = envSenderEmails.length > 0
    ? [...new Set(envSenderEmails)].map((email, idx) => ({
        id: `inbox-env-${idx + 1}`,
        label: `Inbox #${idx + 1}`,
        email,
        provider: env.GAS_EMAIL_RELAY_URL
          ? 'Gmail Apps Script (HTTPS 443)'
          : env.BREVO_API_KEY
            ? 'Brevo API (HTTPS 443)'
            : env.RESEND_API_KEY
              ? 'Resend API (HTTPS 443)'
              : 'Custom SMTP (IPv4 Port 465)',
        transport: env.GAS_EMAIL_RELAY_URL
          ? 'https_gas_relay'
          : env.BREVO_API_KEY
            ? 'brevo_api'
            : env.RESEND_API_KEY
              ? 'resend_api'
              : 'smtp_ipv4',
        dailyCap: 15,
        sentToday: 0,
        health: 100,
        consecutiveFailures: 0,
        status: idx === 0 ? 'SENDING NOW' : 'STANDBY QUEUE',
        cooldownUntil: null,
        lastError: ''
      }))
    : inboxes;

  const initial = {
    schemaVersion: 2,
    updatedAt: nowIso,
    settings: {
      agencyName: env.AGENCY_NAME || 'Content Studio',
      upiId: env.DEFAULT_UPI_ID || 'contentstudio@upi',
      cashfreeLinkBase: env.CASHFREE_PAYMENT_LINK_BASE || '',
      cashfreeEnv: env.CASHFREE_ENV || 'SANDBOX',
      stripeLinkBase: env.STRIPE_PAYMENT_LINK_URL || '',
      wiseLinkBase: env.WISE_PAYMENT_LINK_URL || '',
      marketMode: env.DEFAULT_MARKET_MODE || 'AUTO_TIMEZONE',
      activeCurrency: 'INR',
      appMode: env.DEFAULT_APP_MODE === 'live' ? 'live' : 'demo', // 'demo' (TRY / DEMO MODE) | 'live' (LIVE MODE)
      fxUsdToInr: env.DEFAULT_FX_USD_TO_INR || 85,
      dailyClientGoal: 20,
      weeklySprintGoal: 10,
      conversionRatePct: 2.5,
      defaultLanguage: 'hinglish',
      defaultEmailCap: 15,
      warmupRampEnabled: true,
      enforceUkSpelling: true
    },
    layoutConfig: {
      density: 'spacious',
      accentIntensity: 'normal',
      widgets: DEFAULT_LAYOUT_WIDGETS.map((w) => ({ ...w }))
    },
    plans,
    leads: leads.map((l) => ({ ...l, isDemo: true, isSample: true })),
    inboxes: bootInboxes,
    emailOutboxQueue: [],
    autoPilot: {
      enabled: Boolean(env.AUTOPILOT_ENABLED),
      autoHuntEnabled: env.AUTOPILOT_AUTO_HUNT !== false,
      autoFollowUpEnabled: env.AUTOPILOT_AUTO_FOLLOWUP !== false,
      autoReplyEnabled: env.AUTOPILOT_AUTO_REPLY !== false,
      intervalMinutes: env.AUTOPILOT_INTERVAL_MINUTES || 15,
      batchSizePerRun: env.AUTOPILOT_BATCH_SIZE || 3,
      huntCursor: 0,
      lastRunAt: null,
      lastHuntAt: null,
      lastCapResetDate: nowIso.slice(0, 10),
      lastRunSummary: 'Auto-Pilot ready. Connect email relay + turn Auto-Pilot ON to automatically hunt real leads, send pain-point pitches with 2-page PDF previews, follow up, and deliver client packs.',
      totalAutoSent: 0,
      totalFollowUpsSent: 0,
      totalAutoHunted: 0
    },
    emailFailoverLog: [
      {
        at: nowIso,
        event: 'SYSTEM_READY',
        fromInbox: bootInboxes[0]?.label || 'Inbox #1',
        toInbox: bootInboxes[1]?.label || 'Standby',
        detail: `${bootInboxes.length}-inbox safe rotation armed. HTTPS port-443 relays prioritized for Render Free compatibility.`,
        isDemo: envSenderEmails.length === 0
      }
    ],
    stalledEmailQueue: [],
    webhookEvents: [],
    strategyDirective: initialDirective,
    executionAgents,
    parallelHunts,
    generationJobs: [],
    outreachLogs: buildDemoOutreachLogs(plans, { agencyName: 'Content Studio' }),
    crmClients: crmClients.map((c) => ({ ...c, isDemo: true, isSample: true })),
    reviews: reviews.map((r) => ({ ...r, isDemo: true, isSample: true })),
    analyticsSeries,
    reelsGrowth: {
      ...reelsGrowth,
      youtubePostedRegistry: reelsGrowth.youtubePostedRegistry.map((x) => ({ ...x, isDemo: true })),
      instagramPostHistory: reelsGrowth.instagramPostHistory.map((x) => ({ ...x, isDemo: true })),
      reelsCatalog: reelsGrowth.reelsCatalog.map((x) => ({ ...x, isDemo: true })),
      activityLog: reelsGrowth.activityLog.map((x) => ({ ...x, isDemo: true }))
    }
  };

  if (env.START_CLEAN) {
    clearDemoData(initial);
  }
  return initial;
}

export const DEFAULT_LAYOUT_WIDGETS = [
  { id: 'widget-revenue-trend', title: 'Revenue & Profit Trend', visible: true },
  { id: 'widget-funnel', title: 'Outreach-to-Close Funnel', visible: true },
  { id: 'widget-plan-mix', title: 'Plan Sales Mix', visible: true },
  { id: 'widget-inbox-health', title: 'Multi-Inbox Health & Safe-Cap', visible: true },
  { id: 'widget-velocity-gauge', title: 'Weekly Sprint & 20/Day Velocity', visible: true }
];

function isRecordDemo(rec) {
  return Boolean(rec && (rec.isDemo === true || rec.isSample === true));
}

/**
 * Safely injects sample/demo records (isDemo: true) WITHOUT overwriting or duplicating
 * any genuine records (isDemo: false) or user settings/plans.
 */
export function loadDemoData(state, env = {}) {
  const fresh = createInitialState({ ...env, START_CLEAN: false });
  const nowIso = new Date().toISOString();

  const existingLeadHandles = new Set((state.leads || []).map((l) => String(l.handle || '').toLowerCase().trim()));
  for (const dl of fresh.leads) {
    if (!existingLeadHandles.has(String(dl.handle || '').toLowerCase().trim())) {
      state.leads.push(dl);
    }
  }

  const existingCrmHandles = new Set((state.crmClients || []).map((c) => String(c.handle || '').toLowerCase().trim()));
  for (const dc of fresh.crmClients) {
    if (!existingCrmHandles.has(String(dc.handle || '').toLowerCase().trim())) {
      state.crmClients.push(dc);
    }
  }

  const existingRevIds = new Set((state.reviews || []).map((r) => r.id));
  for (const dr of fresh.reviews) {
    if (!existingRevIds.has(dr.id)) {
      state.reviews.push(dr);
    }
  }

  if (!Array.isArray(state.outreachLogs)) state.outreachLogs = [];
  const existingOutIds = new Set(state.outreachLogs.map((o) => o.id));
  for (const dl of fresh.outreachLogs || []) {
    if (!existingOutIds.has(dl.id)) {
      state.outreachLogs.push(dl);
    }
  }

  if (!Array.isArray(state.analyticsSeries) || state.analyticsSeries.length === 0) {
    state.analyticsSeries = fresh.analyticsSeries;
  }

  if (state.reelsGrowth) {
    const existingReelIds = new Set((state.reelsGrowth.reelsCatalog || []).map((r) => r.videoId));
    for (const r of fresh.reelsGrowth.reelsCatalog) {
      if (!existingReelIds.has(r.videoId)) state.reelsGrowth.reelsCatalog.push(r);
    }
    const existingYtIds = new Set((state.reelsGrowth.youtubePostedRegistry || []).map((r) => r.videoId));
    for (const y of fresh.reelsGrowth.youtubePostedRegistry) {
      if (!existingYtIds.has(y.videoId)) state.reelsGrowth.youtubePostedRegistry.push(y);
    }
    const existingIgIds = new Set((state.reelsGrowth.instagramPostHistory || []).map((r) => r.videoId));
    for (const ig of fresh.reelsGrowth.instagramPostHistory) {
      if (!existingIgIds.has(ig.videoId)) state.reelsGrowth.instagramPostHistory.push(ig);
    }
  }

  state.updatedAt = nowIso;
  return state;
}

/**
 * Erases 100% of isDemo: true records across every tab, table, chart, and log
 * while NEVER deleting ANY genuine record (isDemo === false), custom plans, or saved settings.
 */
export function clearDemoData(state, { wipeAllLeadsAndClients = false } = {}) {
  const nowIso = new Date().toISOString();

  state.leads = wipeAllLeadsAndClients
    ? []
    : (state.leads || []).filter((l) => !isRecordDemo(l) && !/^lead-10[1-5]$/.test(l.id));

  state.crmClients = wipeAllLeadsAndClients
    ? []
    : (state.crmClients || []).filter((c) => !isRecordDemo(c));

  state.reviews = wipeAllLeadsAndClients
    ? []
    : (state.reviews || []).filter((r) => !isRecordDemo(r));

  state.outreachLogs = wipeAllLeadsAndClients
    ? []
    : (state.outreachLogs || []).filter((o) => !isRecordDemo(o));

  state.analyticsSeries = (state.analyticsSeries || []).filter((pt) => !isRecordDemo(pt));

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
  state.webhookEvents = (state.webhookEvents || []).filter((e) => !isRecordDemo(e));
  state.emailFailoverLog = (state.emailFailoverLog || []).filter((e) => !isRecordDemo(e));
  if (state.emailFailoverLog.length === 0) {
    state.emailFailoverLog = [
      {
        at: nowIso,
        event: 'CLEAN_LIVE_READY',
        fromInbox: state.inboxes?.[0]?.label || 'Inbox #1',
        toInbox: state.inboxes?.[1]?.label || 'Standby',
        detail: 'All demo data erased. Genuine live workspace ready.',
        isDemo: false
      }
    ];
  }

  // Zero out demo run counters on Layer 2 agents & Parallel Hunts
  for (const agent of state.executionAgents || []) {
    agent.runsToday = 0;
    agent.lastRunAt = nowIso;
    agent.outputSummary = `[${state.strategyDirective?.id || 'DIR-001'}] Ready for genuine live runs.`;
  }
  for (const hunt of state.parallelHunts || []) {
    hunt.leadsFound = state.leads.filter((l) => l.market === hunt.country).length;
  }

  // Remove ONLY demo reels items; preserve any genuine posted reels
  if (state.reelsGrowth) {
    state.reelsGrowth.approved = false;
    state.reelsGrowth.approvedAt = null;
    state.reelsGrowth.youtubePostedRegistry = (state.reelsGrowth.youtubePostedRegistry || []).filter((x) => !isRecordDemo(x));
    state.reelsGrowth.instagramPostHistory = (state.reelsGrowth.instagramPostHistory || []).filter((x) => !isRecordDemo(x));
    state.reelsGrowth.reelsCatalog = (state.reelsGrowth.reelsCatalog || []).filter((x) => !isRecordDemo(x));
    state.reelsGrowth.activityLog = [
      {
        at: nowIso,
        level: 'info',
        message: 'Demo reels cleared. Module remains LOCKED (Standby) until you approve a monthly budget.',
        isDemo: false
      }
    ];
  }

  state.updatedAt = nowIso;
  return state;
}

