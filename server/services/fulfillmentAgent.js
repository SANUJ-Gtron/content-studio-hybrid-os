import { safeNumber } from '../lib/security.js';
import {
  cleanHumanCopy,
  enforceBritishEnglish,
  ensureLeadPainPointBrief,
  findPlanOrFocus
} from './aiCoach.js';

/**
 * Resolves exact V2.2 full-funnel deliverable counts from a plan's `matrix` (with smart regex fallback
 * for custom user-created plans so editing any plan in Plans Manager scales output automatically).
 */
export function parsePlanDeliverableCounts(plan = {}) {
  const m = plan?.matrix || null;
  const deliv = String(plan.deliverables || '');
  const bonus = String(plan.bonus || '');

  const extract = (regex, fallback) => {
    const match = deliv.match(regex) || bonus.match(regex);
    return match ? safeNumber(match[1], fallback, { min: 1, max: 80 }) : fallback;
  };

  if (m) {
    return {
      reelsScripts: safeNumber(m.reelsScripts, 10, { min: 1, max: 60 }),
      captions: safeNumber(m.captions, 10, { min: 1, max: 60 }),
      carousels: safeNumber(m.carousels, 3, { min: 0, max: 30 }),
      paidAds: safeNumber(m.paidAds, 5, { min: 0, max: 40 }),
      dmScripts: safeNumber(m.dmScripts, 10, { min: 1, max: 50 }),
      croDescriptions: safeNumber(m.croDescriptions, 5, { min: 1, max: 60 }),
      flashSaleDays: safeNumber(m.flashSaleDays, 5, { min: 0, max: 14 }),
      emailWaFlows: safeNumber(m.emailWaFlows, 0, { min: 0, max: 30 }),
      hashtags: safeNumber(m.hashtags, 30, { min: 10, max: 100 }),
      competitorBreakdown: Boolean(m.competitorBreakdown),
      calendar30Day: Boolean(m.calendar30Day),
      reviewScripts: Boolean(m.reviewScripts),
      hasCtaSheet: true,
      // Legacy aliases for V1/V2 UI parity
      descriptions: safeNumber(m.croDescriptions, 5, { min: 1, max: 60 }),
      scripts: safeNumber(m.dmScripts, 10, { min: 1, max: 50 })
    };
  }

  const reelsScripts = extract(/(\d+)\s*(?:viral\s*)?(?:reels?|shorts?|tiktok)/i, 10);
  const captions = extract(/(\d+)\s*(?:high-converting\s*)?(?:social\s*)?(?:caption|hook)/i, 10);
  const carousels = extract(/(\d+)\s*(?:multi-slide\s*)?carousel/i, 3);
  const paidAds = extract(/(\d+)\s*(?:direct-response\s*|meta\/ig\s*|paid\s*)?ad/i, 5);
  const dmScripts = extract(/(\d+)\s*(?:wa|whatsapp|dm)[\w\s&/-]*(?:script|repl|closing|playbook)/i, 10);
  const croDescriptions = extract(/(\d+)\s*(?:seo\/?cro\s*|cro\s*|seo\s*)?(?:product\s*)?(?:desc|description|asset)/i, 10);
  const flashSaleDays = extract(/(\d+)-day\s*(?:flash\s*)?sale/i, 5);
  const emailWaFlows = extract(/(\d+)\s*(?:email|wa|automated)\s*flow/i, 0);
  const hashtags = extract(/(\d+)\s*hashtag/i, 30);

  return {
    reelsScripts,
    captions,
    carousels,
    paidAds,
    dmScripts,
    croDescriptions,
    flashSaleDays,
    emailWaFlows,
    hashtags,
    competitorBreakdown: /competitor|teardown/i.test(`${deliv} ${bonus}`),
    calendar30Day: /30-day|calendar/i.test(`${deliv} ${bonus}`),
    reviewScripts: /review|ugc|referral/i.test(`${deliv} ${bonus}`),
    hasCtaSheet: true,
    descriptions: croDescriptions,
    scripts: dmScripts
  };
}

function extractBriefHighlights(briefText = '', niche = 'D2C Brand') {
  const cleaned = String(briefText || '').replace(/\s+/g, ' ').trim();
  const sentences = cleaned
    .split(/[.!?\n]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 6);

  const primaryOffer = sentences[0] || `Signature ${niche} collection crafted for daily buyers`;
  const secondaryBenefit = sentences[1] || 'Fast dispatch, dependable quality, and effortless ordering';
  const audienceHint = sentences[2] || 'quality-conscious shoppers looking for instant value';

  const rawKeywords = cleaned
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 4 && !['with', 'that', 'this', 'from', 'your', 'have', 'want', 'need', 'their', 'about', 'brand', 'store', 'client', 'make', 'more', 'very', 'good', 'best', 'will', 'they', 'into', 'also', 'here', 'only'].includes(w));

  const uniqueKeywords = [...new Set(rawKeywords)].slice(0, 14);
  return { cleaned, primaryOffer, secondaryBenefit, audienceHint, uniqueKeywords };
}

function buildHashtags(brandName, niche, keywords, count) {
  const slug = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
  const baseTags = [
    slug(brandName),
    ...String(niche || '').split(/[\s,&/]+/).map(slug),
    ...keywords.map(slug),
    'shopnow', 'trendingnow', 'smallbusiness', 'd2cbrand', 'bestseller', 'newarrival',
    'handpicked', 'dailyessentials', 'styleupgrade', 'limitedstock', 'customerfavorite',
    'directtoyou', 'qualityfirst', 'viralreels', 'musthave', 'giftideas', 'modernliving',
    'premiumcraft', 'fastdelivery', 'ordernow', 'smartshopping', 'authenticcraft',
    'trending2026', 'exclusivedrop', 'realresults', 'instashop', 'shoponline', 'brandstory',
    'everydayluxury', 'curatedstyle', 'toprated', 'valuepack', 'creatorschoice', 'reelsindia',
    'boutiquefinds', 'shoplocal', 'onlineshopping', 'glowup', 'freshdrop', 'signaturecollection',
    'handcrafted', 'artisanmade', 'trustedbrand', 'weekenddrop', 'wardrobeessentials',
    'homeupgrades', 'cleanbeauty', 'skincareroutine', 'giftguide', 'luxuryfeel', 'reelstips',
    'convertmore', 'shopsmall', 'directbuy', 'limiteddrop', 'editorspick', 'fastcheckout',
    'clientlove', 'brandupgrade', 'dailyritual', 'craftsmanship', 'modernluxury', 'viralhooks'
  ].filter((t) => t && t.length >= 3);

  const unique = [];
  const seen = new Set();
  for (const tag of baseTags) {
    if (seen.has(tag)) continue;
    seen.add(tag);
    unique.push(`#${tag}`);
    if (unique.length >= count) break;
  }
  let idx = 1;
  while (unique.length < count) {
    unique.push(`#${slug(brandName) || 'studio'}pick${idx}`);
    idx += 1;
  }
  return unique;
}

const pad2 = (n) => String(n).padStart(2, '0');

function buildCustomAddonDeliverables({ addons = [], clientName, niche, hl, isHinglish, isUk, fmt }) {
  const sections = [];

  for (const addon of addons || []) {
    const type = addon?.type || 'cro_descriptions';
    const count = safeNumber(addon?.count, 10, { min: 1, max: 60 });
    const items = [];

    if (type === 'hindi_bilingual') {
      const hindiHooks = [
        (i) => ({
          id: `HINDI #${pad2(i)}`,
          angle: 'हिंदी + Hinglish Viral Caption & Reel Hook',
          usageTip: 'Copy directly for Hindi/Bilingual Instagram Reels & WhatsApp Status',
          copy: `क्या आप अभी भी सामान्य ${niche} चुनकर पैसे खर्च कर रहे हैं?\n${clientName} के साथ पाएं असली क्वालिटी और तेज़ डिलीवरी।\n${hl.primaryOffer}.\nअभी DM में "PRICE" लिखें और आज का स्पेशल ऑफर पाएं!`,
          hashtags: `#${String(clientName).toLowerCase().replace(/[^a-z0-9]+/g, '')} #हिंदीरील्स #ऑनलाइनशॉपिंग #भारत #BestOffer`
        }),
        (i) => ({
          id: `HINDI #${pad2(i)}`,
          angle: 'हिंदी Direct Buyer Trust Caption',
          usageTip: 'Pin under product showcase Reel or WhatsApp Broadcast',
          copy: `ग्राहकों की पहली पसंद — ${clientName}!\nभरोसेमंद क्वालिटी, आसान UPI/COD पेमेंट और 48 घंटे में डिस्पैच।\nलिमिटेड स्टॉक उपलब्ध है — आज ही अपना ऑर्डर कन्फर्म करें।`,
          hashtags: `#${String(clientName).toLowerCase().replace(/[^a-z0-9]+/g, '')} #ट्रेंडिंग #शॉपनाउ #MadeInIndia #D2CIndia`
        })
      ];
      for (let i = 1; i <= count; i += 1) {
        items.push(hindiHooks[(i - 1) % hindiHooks.length](i));
      }
    } else if (type === 'cro_descriptions') {
      for (let i = 1; i <= count; i += 1) {
        items.push({
          id: `ADD-ON CRO #${pad2(i)}`,
          angle: `Extra SKU Conversion Description #${i}`,
          usageTip: 'Paste into Shopify / WooCommerce / Instagram Shop product page',
          copy: fmt(isHinglish
            ? `${clientName} Special SKU #${i}: ${hl.primaryOffer}. Rozana ke use aur premium finish ke liye banaya gaya — ${hl.secondaryBenefit}. Fast dispatch, verified quality aur easy UPI/COD checkout. Aaj hi apna stock lock karein.`
            : `${clientName} Featured SKU #${i}: ${hl.primaryOffer}. Engineered for standout everyday performance with ${hl.secondaryBenefit}. Verified quality checks, fast dispatch, and effortless checkout. Add to cart while this batch is in stock.`),
          hashtags: ''
        });
      }
    } else if (type === 'cold_emails') {
      const stages = ['Opener & Pain-Point Mirror', 'Value Proof & Mini Case', 'Objection Buster', 'Offer Breakdown', 'Urgency Reminder', 'Social Proof Note', 'Polite Loop Close'];
      for (let i = 1; i <= count; i += 1) {
        const label = stages[(i - 1) % stages.length];
        items.push({
          id: `EMAIL #${pad2(i)}`,
          angle: `Cold/Nurture Email — ${label}`,
          usageTip: `Send on Sequence Step #${i} in plain text for high inbox placement`,
          copy: fmt(`Subject: quick idea for your ${niche} buyers (#${i})\n\nHi {{first_name}},\n\nNoticed how ${clientName} solves ${hl.primaryOffer}. Most buyers hesitate only when benefits aren't crystal clear in the first 3 seconds.\n\nWith ${hl.secondaryBenefit}, we can show you an exact side-by-side preview in 24 hours. Reply YES if you'd like me to send it over.\n\n— ${clientName}`),
          hashtags: ''
        });
      }
    } else if (type === 'youtube_seo') {
      for (let i = 1; i <= count; i += 1) {
        items.push({
          id: `YT SEO #${pad2(i)}`,
          angle: `YouTube Video / Short SEO Title & Description #${i}`,
          usageTip: 'Paste into YouTube Studio Title + Description fields',
          copy: fmt(`Title: ${clientName} ${niche} Guide #${i} — Avoid This 1 Costly Buyer Mistake!\n\nDescription: Looking for reliable ${niche}? ${hl.primaryOffer}. In this video we break down why buyers choose ${clientName}: ${hl.secondaryBenefit}.\n\nShop direct: [Insert Store Link]\nWhatsApp / Support: [Insert Link]`),
          hashtags: `#${String(clientName).toLowerCase().replace(/[^a-z0-9]+/g, '')} #YouTubeShorts #${String(niche).toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 18)}`
        });
      }
    } else if (type === 'gbp_posts') {
      for (let i = 1; i <= count; i += 1) {
        items.push({
          id: `GBP POST #${pad2(i)}`,
          angle: `Google Business Profile Local Promo #${i}`,
          usageTip: 'Publish weekly on Google Business Profile with a bright product photo',
          copy: fmt(`New at ${clientName}! ${hl.primaryOffer}. Visit us or order online today for ${hl.secondaryBenefit}. Limited weekly batch open — tap Call Now or Message to reserve your pick!`),
          hashtags: ''
        });
      }
    } else {
      for (let i = 1; i <= count; i += 1) {
        items.push({
          id: `CUSTOM #${pad2(i)}`,
          angle: `${addon.label} — Asset #${i}`,
          usageTip: 'Ready-to-paste conversion block tailored to your custom add-on request',
          copy: fmt(`${clientName} Conversion Block #${i}: ${hl.primaryOffer}. Built to remove buyer hesitation with ${hl.secondaryBenefit} and a direct 1-tap call to action.`),
          hashtags: ''
        });
      }
    }

    sections.push({
      key: addon.key || `addon-${sections.length + 1}`,
      label: addon.label || 'Custom Add-On Pack',
      type,
      count: items.length,
      items
    });
  }

  return sections;
}

/**
 * V2.2 2-PAGE CUSTOM PREVIEW PACK BUILDER (Attached to Cold Emails & Manual DM Previews):
 * Contains:
 *   - Revenue-Leak Diagnosis (Brand Observation + 2–3 Revenue Leaks + Tailored Angle)
 *   - 1 Ready-to-Shoot Viral Reel Script (HOOK 0-3s -> VISUAL CUE -> SPOKEN SCRIPT -> CTA)
 *   - 1 High-Converting Paid Ad / Caption + Hashtags
 *   - 2 Word-for-Word DM Objection-Handling Replies ("Price?" & "Too expensive / Mehnga hai")
 */
export function buildTwoPagePreviewPack({ lead = {}, plan = {}, directive = null }) {
  const clientName = String(lead?.name || 'Your Brand').trim();
  const niche = String(lead?.niche || 'D2C Brand').trim();
  const market = String(lead?.market || (plan?.currency === 'USD' ? 'US' : 'IN')).toUpperCase();
  const currency = plan?.currency || lead?.currency || (market === 'IN' ? 'INR' : 'USD');
  const isUk = Boolean(lead?.britishEnglish || market === 'UK' || lead?.language === 'english_uk');
  const isHinglish = lead?.language === 'hinglish' || (currency === 'INR' && !isUk && lead?.language !== 'english_us' && lead?.language !== 'english_global');
  const fmt = (t) => (isUk ? enforceBritishEnglish(String(t || '')) : String(t || ''));
  const brief = ensureLeadPainPointBrief(lead);
  const cleanSummary = String(lead?.businessSummary || '').trim()
    || `signature ${niche} crafted for quality-conscious buyers with dependable fast dispatch`;
  const hl = extractBriefHighlights(cleanSummary, niche);
  const tags = buildHashtags(clientName, niche, hl.uniqueKeywords, 8).join(' ');

  const reelScript = isHinglish
    ? {
        id: 'PREVIEW REEL #01',
        angle: '3-Second Mistake-Fix Scroll-Stopper',
        usageTip: 'Shoot on phone in bright natural light (25–30 sec vertical 9:16)',
        hook0to3s: `"90% log ${niche} choose karte waqt ye 1 galti karte hain — ${clientName} ka difference 3 seconds mein dekhiye."`,
        visualCue: `Close-up slow reveal of ${clientName}'s signature ${niche} piece with bold gold/white on-screen hook text in center.`,
        spokenScriptAndOverlay: `[TEXT OVERLAY: "Why Smart Buyers Switch"]\n"Agar aapka purana ${niche} jaldi disappoint kar deta hai, toh ${clientName} try kijiye. ${hl.primaryOffer}. Har order verified quality aur fast pan-India dispatch ke saath aata hai."`,
        cta: `Comment "PRICE" aur hamari team aapko instant DM mein direct catalog + aaj ka offer bhej degi!`
      }
    : {
        id: 'PREVIEW REEL #01',
        angle: '3-Second Myth-Buster Scroll-Stopper',
        usageTip: 'Film vertically (20–30 sec) using existing product clips + voiceover',
        hook0to3s: fmt(`"Stop scrolling if your ${niche} still disappoints after week one — here is what ${clientName} buyers notice in 3 seconds."`),
        visualCue: fmt(`Tight product unboxing shot showing texture/detail of ${clientName}'s bestseller, then cut to quick lifestyle demo.`),
        spokenScriptAndOverlay: fmt(`[TEXT OVERLAY: "The 3-Second Quality Test"]\n"Most ${niche} looks good in photos and falls flat in daily use. ${clientName} built this specifically for buyers who want ${hl.secondaryBenefit} without overpaying."`),
        cta: fmt(`Comment "INFO" or tap the link in bio — we will send you the direct checkout link and today's bundle.`)
      };

  const paidAd = isHinglish
    ? {
        id: 'PREVIEW AD #01',
        funnelStage: 'Cold + Warm Retargeting',
        framework: 'PAS (Problem -> Agitate -> Solve)',
        usageTip: 'Run as Instagram Boost / Meta Advantage+ ad with your top product photo or Reel',
        headline: `${clientName} — Premium ${niche} | Fast Pan-India Delivery`,
        creativeOverlay: `UPGRADE YOUR ${niche.toUpperCase()} TODAY • UPI & COD OPEN`,
        primaryText: `Ordinary ${niche} kharid kar regret hota hai?\n\n${clientName} le kar aaya hai ${hl.primaryOffer} — crisp finish, zero hidden charges, aur fast dispatch.\n\nLimited stock batch live hai. Abhi Shop Now tap karein ya "ORDER" DM karein!`,
        hashtags: tags,
        cta: 'Shop Now / Send WhatsApp Message'
      }
    : {
        id: 'PREVIEW AD #01',
        funnelStage: 'Cold + Warm Retargeting',
        framework: 'PAS (Problem -> Agitate -> Solve)',
        usageTip: 'Pair with a crisp lifestyle photo or Reel clip on Meta / Instagram / TikTok Ads',
        headline: fmt(`${clientName} — Standout ${niche} Built for Daily Use`),
        creativeOverlay: fmt(`SKIP GENERIC ${niche.toUpperCase()} • FAST DISPATCH`),
        primaryText: fmt(`Tired of ${niche} that looks great online and disappoints in person?\n\n${clientName} pairs ${hl.primaryOffer} with ${hl.secondaryBenefit}.\n\nTap Shop Now to grab today's batch before top options sell out.`),
        hashtags: tags,
        cta: 'Shop Now'
      };

  const dmPlaybook = isHinglish
    ? [
        {
          id: 'PREVIEW DM #01',
          objective: 'Price Inquiry -> Instant Order Conversion',
          usageTip: 'Copy-paste whenever a prospect comments or DMs "Price?"',
          customerSays: '"Price kya hai?" / "PP please"',
          exactReply: `Hi! ${clientName} par ping karne ke liye thank you. Ye signature ${niche} piece abhi fresh stock mein hai aur fast pan-India dispatch + easy UPI/COD ke saath milta hai. Kya main aapko top 2 bestseller options aur aaj ka best price share karun?`,
          followUpNudge: `Hi! Bas quick check — kya main aapka preferred variant hold kar dun? Aaj ka dispatch batch shaam 6 baje close ho raha hai.`
        },
        {
          id: 'PREVIEW DM #02',
          objective: 'Price Objection ("Mehnga hai") Handler',
          usageTip: 'Use when a buyer hesitates on price to anchor quality without discounting blindly',
          customerSays: '"Thoda mehnga hai, kam hoga kya?"',
          exactReply: `Bilkul fair point hai! Market mein saste options jaldi kharab ho jaate hain — ${clientName} mein aapko durable finish, quality check aur hassle-free support milta hai. Agar aap aaj UPI se confirm karein toh priority dispatch include kar denge. Reserve kar dun?`,
          followUpNudge: `Agar aap pehle 1 piece try karna chahein toh starter option bhi open hai — link bheju?`
        }
      ]
    : [
        {
          id: 'PREVIEW DM #01',
          objective: 'Price Inquiry -> Fast Checkout Conversion',
          usageTip: 'Send immediately when a buyer comments or DMs "Price?" / "Details?"',
          customerSays: '"How much is this?" / "Send details"',
          exactReply: fmt(`Hi! Thanks for reaching out to ${clientName}. That ${niche} piece is in stock today and ships fast with our full quality check. Would you like me to share our top 2 customer-favorite options and the direct checkout link?`),
          followUpNudge: fmt(`Hey! Still happy to reserve your color before today's dispatch cutoff — want the direct link?`)
        },
        {
          id: 'PREVIEW DM #02',
          objective: '"Too Expensive" Objection Recovery',
          usageTip: 'Reframe value and quality without cutting margin',
          customerSays: '"Seems a bit expensive right now"',
          exactReply: fmt(`Totally fair! Most cheaper ${niche} options wear down fast and end up costing twice as much to replace. Every ${clientName} order is quality-checked and backed by quick support. Want to see our best-value starter option?`),
          followUpNudge: fmt(`If you'd like to grab a bundle deal later this week, just reply "BUNDLE" anytime!`)
        }
      ];

  return {
    id: `preview-${Date.now()}`,
    mode: 'preview',
    generatedAt: new Date().toISOString(),
    source: 'v22_preview_engine',
    agentName: '2. Sample Maker & Competitor Spy',
    directiveId: directive?.id || 'DIR-001',
    clientName,
    niche,
    market,
    currency,
    planId: plan?.id || '',
    planName: plan?.name || (currency === 'USD' ? 'AI Sales Accelerator Pack ($99)' : 'Complete AI Sales-Booster Pro Pack (₹1,499)'),
    language: isHinglish ? 'hinglish' : isUk ? 'english_uk' : 'english_us',
    britishEnglishApplied: isUk,
    painPointBrief: brief,
    counts: {
      reelsScripts: 1,
      paidAds: 1,
      dmScripts: 2,
      captions: 1,
      carousels: 0,
      croDescriptions: 0,
      flashSaleDays: 0,
      emailWaFlows: 0,
      hashtags: 8
    },
    v22: {
      reelsScripts: [reelScript],
      captions: [],
      carousels: [],
      paidAds: [paidAd],
      dmPlaybook,
      croCopy: null,
      flashSaleAndFlows: null,
      competitorAndCalendar: null,
      customAddonsSections: []
    }
  };
}

/**
 * V2.2 ZERO-COST DETERMINISTIC FULL-FUNNEL AI FULFILLMENT ENGINE:
 * Generates 100% of every deliverable promised in the active tier (`₹999`, `₹1,499`, `$99`, `$999`)
 * PLUS any persisted `customAddons` — zero manual video editing or graphic design bottlenecks.
 */
export function buildFallbackServicePackage({
  clientName = 'Client Brand',
  niche = 'D2C Store',
  clientBrief = '',
  targetAudience = '',
  tone = 'Premium & Conversion-Focused',
  plan = {},
  directive = null,
  language = 'hinglish',
  britishEnglish = false,
  customAddons = [],
  painPointBrief = null
}) {
  const counts = parsePlanDeliverableCounts(plan);
  const hl = extractBriefHighlights(clientBrief, niche);
  const audience = String(targetAudience || '').trim() || hl.audienceHint;
  const isUk = Boolean(britishEnglish || language === 'english_uk');
  const isHinglish = language === 'hinglish' && !isUk;
  const fmt = (t) => (isUk ? enforceBritishEnglish(String(t || '')) : String(t || ''));
  const hashtags = buildHashtags(clientName, niche, hl.uniqueKeywords, counts.hashtags);
  const pickTagChunk = (idx, size = 6) => {
    const out = [];
    for (let j = 0; j < size; j += 1) {
      out.push(hashtags[(idx * 3 + j) % hashtags.length]);
    }
    return out.join(' ');
  };

  // 1. VIRAL REELS / SHORTS / TIKTOK SALES SCRIPTS
  const reelAngles = [
    '3-Second Buyer Mistake Hook',
    'Behind-the-Scenes Quality Proof',
    'Problem -> Instant Solution Reveal',
    'Customer Reaction & Social Proof',
    'Myth-Buster Comparison',
    'Unboxing & Detail Close-Up',
    'Urgency / Limited-Batch Drop'
  ];
  const reelsScripts = [];
  for (let i = 1; i <= counts.reelsScripts; i += 1) {
    const angle = reelAngles[(i - 1) % reelAngles.length];
    if (isHinglish) {
      reelsScripts.push({
        id: `REEL #${pad2(i)}`,
        angle,
        usageTip: `Post at peak evening hours (7–9 PM IST) with trending subtle audio (20–30 sec)`,
        hook0to3s: `"${i % 2 === 0 ? `Stop scrolling agar aap ${niche} kharidne wale hain` : `90% buyers ${niche} mein ye 1 mistake karte hain`} — ${clientName} ka difference dekhiye."`,
        visualCue: `Tight 3-second close-up of ${clientName}'s signature ${niche} piece, crisp natural lighting, bold on-screen text centered above waist level.`,
        spokenScriptAndOverlay: `[ON-SCREEN: "${angle}"]\n"${hl.primaryOffer}. Specially ${audience} ke liye design kiya gaya hai. ${hl.secondaryBenefit} — bina quality compromise kiye. Ek baar try karoge toh repeat order pakka hai."`,
        cta: `Comment "PRICE" abhi — hum turant DM mein direct link aur aaj ka offer bhej denge!`
      });
    } else {
      reelsScripts.push({
        id: `REEL #${pad2(i)}`,
        angle: fmt(angle),
        usageTip: fmt(`Film 9:16 vertical (20–30 sec) using crisp product close-ups + caption overlay`),
        hook0to3s: fmt(`"${i % 2 === 0 ? `Stop scrolling if your current ${niche} still disappoints after week one` : `The 3-second test every ${niche} buyer should run before checking out`} — watch ${clientName}."`),
        visualCue: fmt(`Open on high-contrast product texture shot for 2.5 seconds, then cut to quick hands-on use case highlighting standout finish.`),
        spokenScriptAndOverlay: fmt(`[ON-SCREEN: "${angle}"]\n"${hl.primaryOffer}. Built for ${audience} who expect ${hl.secondaryBenefit}. No filler, just clean craftsmanship that shows up on day one."`),
        cta: fmt(`Comment "INFO" or tap the link in bio to claim today's batch before it sells out.`)
      });
    }
  }

  // 2. HIGH-CONVERTING SOCIAL CAPTIONS + HASHTAGS
  const captionAngles = ['Urgency & Benefit Story', 'Educational Mini-Hook', 'Buyer Objection Breaker', 'Direct Offer Spotlight', 'Founder Craft Story'];
  const captions = [];
  for (let i = 1; i <= counts.captions; i += 1) {
    const angle = captionAngles[(i - 1) % captionAngles.length];
    const copy = isHinglish
      ? `${i % 2 === 0 ? `Aapka ${niche} upgrade sirf 1 click door hai.` : `Why repeat buyers choose ${clientName}:`}\n\n${hl.primaryOffer}.\n${hl.secondaryBenefit} — specially curated for ${audience}.\n\nLimited stock live hai. Comment "PRICE" ya bio link tap karke abhi order lock karein!`
      : fmt(`${i % 2 === 0 ? `Upgrade your ${niche} without paying inflated retail markups.` : `Why ${audience} keep coming back to ${clientName}:`}\n\n${hl.primaryOffer}.\n${hl.secondaryBenefit}.\n\nTap the link in bio or comment "LINK" and we will send direct checkout details right away.`);
    captions.push({
      id: `CAPTION #${pad2(i)}`,
      angle: fmt(angle),
      usageTip: `Pair with Reel #${pad2(((i - 1) % reelsScripts.length) + 1)} or product carousel`,
      copy,
      hashtags: pickTagChunk(i, 7),
      cta: isHinglish ? 'Comment "PRICE" for instant DM catalog + offer.' : fmt('Comment "LINK" for direct checkout + bundle offer.')
    });
  }

  // 3. MULTI-SLIDE CAROUSEL COPY DECKS
  const carousels = [];
  for (let i = 1; i <= counts.carousels; i += 1) {
    const title = fmt(isHinglish
      ? `${clientName}: 5 Reasons Buyers Switch to Our ${niche} (#${i})`
      : `${clientName}: The Smart Buyer's ${niche} Checklist (#${i})`);
    const slides = isHinglish
      ? [
          `Slide 1 (Cover Hook): "${niche} kharidne se pehle ye 3 cheezein zaroor check karein ->"`,
          `Slide 2 (The Problem): "Ordinary options photos mein achhe lagte hain par daily use mein jaldi fade ho jaate hain."`,
          `Slide 3 (The Fix): "${clientName} delivers: ${hl.primaryOffer}."`,
          `Slide 4 (Proof & Value): "${hl.secondaryBenefit} + fast pan-India UPI & COD dispatch."`,
          `Slide 5 (Direct CTA): "Comment 'CATALOG' ya WhatsApp par ping karein — instant top-seller list paayein!"`
        ]
      : [
          fmt(`Slide 1 (Cover Hook): "Before buying your next ${niche}, check these 3 details ->"`),
          fmt(`Slide 2 (The Leak): "Most mass-market options cut corners where buyers notice in week two."`),
          fmt(`Slide 3 (The ${clientName} Standard): "${hl.primaryOffer}."`),
          fmt(`Slide 4 (Why Buyers Stay): "${hl.secondaryBenefit} — tailored for ${audience}."`),
          fmt(`Slide 5 (Direct CTA): "Save this checklist & tap link in bio to shop today's drop."`)
        ];
    carousels.push({
      id: `CAROUSEL #${pad2(i)}`,
      title,
      usageTip: 'Drop each slide line onto a clean Canva/IG slide template (1080x1350 portrait)',
      slides,
      caption: fmt(isHinglish
        ? `Swipe karke dekhiye ${clientName} alag kyun hai! Save karein aur comment "PRICE" karein.`
        : `Swipe through to see why ${audience} switch to ${clientName}. Save for later & tap bio to shop.`),
      hashtags: pickTagChunk(i + 5, 6)
    });
  }

  // 4. DIRECT-RESPONSE PAID ADS VAULT (PAS / AIDA — Cold, Warm, Retargeting)
  const adStages = ['Cold Prospecting (PAS)', 'Cold Discovery (AIDA)', 'Warm Engagement Retargeting (PAS)', 'Cart / DM Abandoner Retargeting (AIDA)'];
  const paidAds = [];
  for (let i = 1; i <= counts.paidAds; i += 1) {
    const stageStr = adStages[(i - 1) % adStages.length];
    const framework = stageStr.includes('PAS') ? 'PAS' : 'AIDA';
    const primaryText = isHinglish
      ? (framework === 'PAS'
          ? `Purane ${niche} options par paisa waste karke thak gaye?\n\nCheap alternatives pehle hafte mein hi apna charm kho dete hain.\n\n${clientName} solve karta hai ye problem: ${hl.primaryOffer}. ${hl.secondaryBenefit}.\n\nUPI & COD open hai — abhi Shop Now tap karein!`
          : `Attention ${audience}: ${clientName} ka fresh ${niche} drop live hai!\n\n${hl.primaryOffer} — har piece quality-checked aur fast pan-India dispatch ke saath.\n\nLimited stock available. Aaj hi apna order lock karein!`)
      : fmt(framework === 'PAS'
          ? `Tired of ${niche} that looks sharp in ads and disappoints at your doorstep?\n\nLow-grade materials waste money and force constant replacements.\n\n${clientName} fixes that from day one: ${hl.primaryOffer}. ${hl.secondaryBenefit}.\n\nTap Shop Now to grab yours while today's batch is still in stock.`
          : `Meet ${clientName}'s signature ${niche} — built specifically for ${audience}.\n\n${hl.primaryOffer}. Enjoy ${hl.secondaryBenefit} with fast, tracked dispatch.\n\nOverstock never lasts long — tap Shop Now to claim your favorite color today.`);

    paidAds.push({
      id: `AD #${pad2(i)}`,
      funnelStage: fmt(stageStr),
      framework,
      usageTip: `Test on Meta / Instagram / Google Ads with clean product visual + bold creative overlay`,
      headline: fmt(`${clientName} ${niche} — ${i % 2 === 0 ? 'Fast Dispatch & Direct Value' : 'Upgrade Your Collection Today'}`),
      creativeOverlay: fmt(isHinglish ? `LIMITED BATCH • FAST PAN-INDIA DISPATCH` : `DIRECT FROM ${clientName.toUpperCase()} • FAST SHIPPING`),
      primaryText,
      cta: isHinglish ? 'Shop Now / Send Message' : 'Shop Now'
    });
  }

  // 5. WHATSAPP & IG DM SALES-CLOSING & OBJECTION-HANDLING PLAYBOOK
  const dmScenariosIn = [
    { obj: 'First Inquiry ("Price?")', says: '"Price kya hai?" / "PP"', reply: `Hi! ${clientName} mein swagat hai. ${hl.primaryOffer} abhi ready stock mein hai. ${hl.secondaryBenefit}. Kya main aapko top 2 bestseller options aur aaj ka price share karun?`, nudge: `Hi! Aaj ka dispatch batch 6 PM tak open hai — kya aapka variant reserve kar dun?` },
    { obj: 'Price Objection ("Mehnga hai")', says: '"Thoda mehnga hai, discount milega?"', reply: `Samajhta hoon! Market ke saste pieces jaldi kharab ho jaate hain, jabki ${clientName} mein durable finish aur full quality check milta hai. Aaj UPI se lock karne par priority dispatch include kar denge — kaunsa option final karein?`, nudge: `Starter combo option bhi open hai agar aap pehle 1 piece test karna chahein — details bheju?` },
    { obj: 'Delay Objection ("Soch ke batata hoon")', says: '"Soch ke batata hoon / I will check later"', reply: `Bilkul aaram se dekh lijiye! Bas itna bata dun ki ${clientName} ke is batch mein limited pieces bache hain. Kya main aapke liye 12 ghante ke liye 1 piece hold pe rakh dun?`, nudge: `Hi! Aapka held ${niche} piece abhi available hai — checkout link share karun?` },
    { obj: 'COD / Trust Check', says: '"Original hai na? COD available hai?"', reply: `100% genuine ${clientName} quality — dispatch se pehle har order verify hota hai. COD aur instant UPI dono available hain, aur dispatch hote hi tracking link WhatsApp par aata hai. Apna Pincode share karenge?`, nudge: `Aapke pincode par express delivery check karke abhi bata deta hoon!` },
    { obj: 'Send Details / Catalog Request', says: '"Send full details / catalog"', reply: `Zaroor! ${clientName} ke top-selling ${niche} collection mein ${hl.primaryOffer} milta hai (${hl.secondaryBenefit}). Batayein aapko daily-wear chahiye ya gifting/festive, main exact best match share karta hoon!`, nudge: `Top 3 bestsellers photo + price ke saath ready hain — bhej doon?` },
    { obj: 'Comment-to-DM Trigger Reply', says: 'Commented "PRICE" / "LINK" on Reel', reply: `Hey! Aapne hamari ${clientName} Reel par comment kiya tha — thanks! Ye raha exact item jiske baare mein aapne poocha: ${hl.primaryOffer}. Direct order link abhi bheju?`, nudge: `Reel wala special offer aaj raat tak valid hai — link bheju?` },
    { obj: '3-Step Payment Follow-Up (Step 1)', says: 'Asked for UPI/Link but has not paid yet (2h)', reply: `Hi! Bas quick reminder — aapka ${clientName} order link active hai. Jaise hi confirm hoga, hum aapka parcel aaj ke priority dispatch slot mein daal denge!`, nudge: `UPI ya COD mein se jo convenient ho bata dijiye.` },
    { obj: 'Post-Purchase Upsell / Repeat Order', says: 'Order delivered successfully', reply: `Thank you for ordering from ${clientName}! Hope aapko apna ${niche} piece pasand aaya. Repeat customers ke liye next order par special combo privilege open hai — naya drop dekhna chahenge?`, nudge: `Agar aapko pasand aaya toh ek quick 2-line review share karenge?` }
  ];

  const dmScenariosEn = [
    { obj: 'Price Inquiry ("Price?")', says: '"How much is this?" / "Price?"', reply: fmt(`Hi! Thanks for messaging ${clientName}. ${hl.primaryOffer} is in stock today with ${hl.secondaryBenefit}. Would you like our top 2 customer-favorite picks and the direct checkout link?`), nudge: fmt(`Happy to hold your favorite color before today's dispatch cutoff — want the direct link?`) },
    { obj: 'Too Expensive Objection', says: '"It feels a bit too expensive"', reply: fmt(`Totally hear you! Cheaper ${niche} options tend to wear down fast and cost more to replace. Every ${clientName} order is quality-checked for daily use. Would our starter bundle fit better today?`), nudge: fmt(`Want me to send our best-value bundle comparison?`) },
    { obj: '"I\'ll Think About It" Recovery', says: '"Let me think about it and get back to you"', reply: fmt(`No rush at all! Just a quick heads-up that our current ${niche} batch is moving fast — would you like me to note your preferred color so I can message you if stock gets low?`), nudge: fmt(`Quick note — just a few pieces left in the option you liked. Want the link?`) },
    { obj: '"Send Details" Conversion', says: '"Can you send more details?"', reply: fmt(`Gladly! ${clientName}'s signature ${niche} solves everyday frustration with ${hl.primaryOffer} and ${hl.secondaryBenefit}. Are you shopping for yourself or a gift? I'll point you straight to the best match.`), nudge: fmt(`Let me know which style catches your eye and I'll drop the direct link!`) },
    { obj: 'Trust & Delivery Assurance', says: '"How fast do you ship? What if it doesn\'t fit?"', reply: fmt(`Great question! Orders ship fast with full tracking right to your inbox, and our support team responds same-day if you ever need an exchange. Ready for me to share your checkout link?`), nudge: fmt(`We dispatch today's orders in the next few hours if you want priority processing.`) },
    { obj: 'Comment-to-DM Trigger Flow', says: 'Commented "INFO" / "LINK" on Reel/Post', reply: fmt(`Hey! Saw your comment on our ${clientName} Reel — thank you! Here are the quick details on ${hl.primaryOffer}. Want the direct link to grab today's offer?`), nudge: fmt(`Our Reel feature bundle stays open through tonight — shout if you'd like the link!`) },
    { obj: 'Abandoned Inquiry Nudge', says: 'Clicked link / went silent for 6 hours', reply: fmt(`Hi! Noticed you were checking out ${clientName}'s ${niche} lineup earlier — did any question come up on sizing, color, or shipping? Happy to help in 30 seconds.`), nudge: fmt(`Just reply with any question and I'll sort it right away.`) },
    { obj: 'Post-Purchase Upsell & Cross-Sell', says: 'Completed first order', reply: fmt(`Thank you for your ${clientName} order! Since you picked our signature ${niche}, we unlocked an exclusive add-on bundle for existing buyers for the next 24h. Want a quick peek?`), nudge: fmt(`Also, once your order arrives, we'd love a quick 1-line review!`) }
  ];

  const dmPlaybook = [];
  const baseScenarios = isHinglish ? dmScenariosIn : dmScenariosEn;
  for (let i = 1; i <= counts.dmScripts; i += 1) {
    const sc = baseScenarios[(i - 1) % baseScenarios.length];
    dmPlaybook.push({
      id: `DM SCRIPT #${pad2(i)}`,
      objective: i <= baseScenarios.length ? sc.obj : `${sc.obj} (Variation ${Math.ceil(i / baseScenarios.length)})`,
      usageTip: 'Copy ONLY the Exact Reply box into WhatsApp Business / Instagram DM Quick Replies',
      customerSays: sc.says,
      exactReply: sc.reply,
      followUpNudge: sc.nudge
    });
  }

  // 6. CRO PRODUCT DESCRIPTIONS + IG BIO + LANDING HERO + FAQs
  const productDescriptions = [];
  for (let i = 1; i <= counts.croDescriptions; i += 1) {
    const copy = isHinglish
      ? `${clientName} Edition #${pad2(i)}: ${hl.primaryOffer}.\nSpecially ${audience} ke liye craft kiya gaya — ${hl.secondaryBenefit}.\n• Verified Quality Finish\n• Fast Pan-India Dispatch (UPI & COD Open)\n• Limited Batch Stock — Aaj hi order lock karein.`
      : fmt(`${clientName} Edition #${pad2(i)}: ${hl.primaryOffer}.\nDesigned specifically for ${audience} who expect standout finish and ${hl.secondaryBenefit}.\n• Quality-Checked Before Dispatch\n• Fast Tracked Delivery & Responsive Support\n• Limited Batch Available — Tap Add to Cart Today.`);
    productDescriptions.push({
      id: `CRO #${pad2(i)}`,
      title: fmt(`${clientName} — High-Converting ${niche} Product Copy #${pad2(i)}`),
      usageTip: 'Paste directly into Shopify, WooCommerce, Amazon/Catalog, or WhatsApp Catalog',
      copy,
      trustBlock: isHinglish ? 'Verified Quality • Easy UPI/COD • Priority Dispatch' : fmt('Quality-Checked • Fast Tracked Dispatch • Dedicated Support')
    });
  }

  const croCopy = {
    igBioRewrite: isHinglish
      ? `${clientName} | ${niche}\n✨ ${hl.primaryOffer.slice(0, 62)}\n🚚 Fast Pan-India Dispatch · UPI & COD Open\n👇 Comment "PRICE" on Reels or Tap to Order`
      : fmt(`${clientName} | ${niche}\n✨ ${hl.primaryOffer.slice(0, 62)}\n🚚 Fast Tracked Shipping · Direct-to-You Pricing\n👇 Shop Today's Drop Below`),
    landingHero: {
      headline: fmt(`${clientName}: Upgrade Your ${niche} Without the Guesswork`),
      subheadline: fmt(`${hl.primaryOffer}. Built for ${audience} with ${hl.secondaryBenefit}.`),
      ctaButton: isHinglish ? 'Shop Bestsellers — UPI & COD Open' : 'Shop the Collection Today',
      trustStrip: isHinglish ? 'Quality-Checked • Pan-India Express Dispatch • Instant WhatsApp Support' : 'Quality-Checked • Fast Tracked Shipping • Easy Checkout'
    },
    productDescriptions,
    faqs: [
      { q: fmt(`How fast does ${clientName} ship?`), a: fmt(`Orders are quality-checked and dispatched quickly with live tracking sent straight to your inbox/WhatsApp.`) },
      { q: fmt(`What makes ${clientName}'s ${niche} different?`), a: fmt(`${hl.primaryOffer} paired with ${hl.secondaryBenefit} — zero inflated middleman markups.`) },
      { q: fmt(`How do I pick the right option?`), a: fmt(`Message us on DM/WhatsApp with your preference and we will recommend your exact best match in under 2 minutes.`) }
    ]
  };

  // 7. FLASH SALE CAMPAIGN KIT & AUTOMATED EMAIL / WHATSAPP FLOWS
  const flashSaleDays = [];
  const saleThemes = [
    'Day 1 — Teaser & Early-Access Waitlist',
    'Day 2 — Official Flash Sale Launch',
    'Day 3 — Bestseller Spotlight & Social Proof',
    'Day 4 — Bundle & Save Value Push',
    'Day 5 — Behind-the-Scenes & FAQ Clearing',
    'Day 6 — Low-Stock Alert (24 Hours Left)',
    'Day 7 — Final Call / Doors Closing Tonight'
  ];
  for (let d = 1; d <= counts.flashSaleDays; d += 1) {
    const theme = saleThemes[(d - 1) % saleThemes.length];
    flashSaleDays.push({
      id: `SALE DAY ${d}`,
      theme: fmt(theme),
      usageTip: 'Post 3 quick Stories (Hook -> Product -> Poll/Link Sticker) + send Broadcast message',
      storySequence: fmt(isHinglish
        ? `Story 1: "Big ${clientName} Drop Alert! 🔥"\nStory 2: Showcase ${hl.primaryOffer} with price tag.\nStory 3: Poll sticker — "Want early-bird link? YES / SEND DM"`
        : `Story 1: "${theme} at ${clientName}!"\nStory 2: Quick demo of ${hl.primaryOffer} with benefit callouts.\nStory 3: Link Sticker / Poll — "Grab today's offer? YES / DM ME"`),
      broadcastCopy: fmt(isHinglish
        ? `Hi! ${clientName} Flash Sale Day ${d} live hai — ${hl.primaryOffer}. Priority dispatch & special bundle sirf aaj ke batch ke liye. Order link chahiye toh "YES" reply karein!`
        : `Hi from ${clientName}! ${theme} is live now: ${hl.primaryOffer}. Tap below or reply "YES" to grab today's featured bundle before stock resets.`)
    });
  }

  const emailWaFlows = [];
  if (counts.emailWaFlows > 0) {
    const flowBlueprints = [
      { seq: 'Welcome Buyer Sequence (Email/WA #1)', subj: `welcome to ${clientName} — your starter perk inside`, body: `Thanks for joining ${clientName}! ${hl.primaryOffer}. Here is our #1 customer-favorite pick to start with today.` },
      { seq: 'Welcome Buyer Sequence (Email/WA #2)', subj: `why ${audience} switch to ${clientName}`, body: `Most ${niche} options disappoint after week one. Here is how we built ${hl.secondaryBenefit} into every order.` },
      { seq: 'Welcome Buyer Sequence (Email/WA #3)', subj: `top 3 bestsellers right now`, body: `Not sure where to start? These 3 signature ${clientName} pieces have our highest repeat-order rate.` },
      { seq: 'Welcome Buyer Sequence (Email/WA #4)', subj: `quick question about your ${niche} pick`, body: `Need help choosing the best color or variant? Hit reply and our team will match you in 60 seconds.` },
      { seq: 'Welcome Buyer Sequence (Email/WA #5)', subj: `your welcome perk expires tonight`, body: `Quick reminder to claim your first-order ${clientName} priority slot before midnight.` },
      { seq: 'Abandoned Cart Recovery (#1 — +1 Hour)', subj: `still thinking about your ${clientName} pick?`, body: `We saved your cart so you don't lose your spot. Complete checkout in 1 tap whenever you're ready.` },
      { seq: 'Abandoned Cart Recovery (#2 — +12 Hours)', subj: `quick answer before you order`, body: `Have a question on shipping or quality? Every ${clientName} piece includes ${hl.secondaryBenefit}.` },
      { seq: 'Abandoned Cart Recovery (#3 — +24 Hours)', subj: `low stock alert on your saved item`, body: `Our current ${niche} batch is moving fast — tap below to lock your order before restock.` },
      { seq: 'Abandoned Cart Recovery (#4 — +48 Hours)', subj: `final reminder — releasing your cart tonight`, body: `Last heads-up! We are releasing held items back to general stock tonight. Tap to complete in 30 seconds.` },
      { seq: 'Win-Back & Flash Sale Broadcast (#1)', subj: `we missed you at ${clientName}`, body: `Fresh ${niche} arrivals just landed — take first look as a past subscriber.` },
      { seq: 'Win-Back & Flash Sale Broadcast (#2)', subj: `48-hour VIP bundle drop`, body: `Mix & match your favorite ${clientName} picks with priority dispatch through tomorrow.` },
      { seq: 'Win-Back & Flash Sale Broadcast (#3)', subj: `back in stock: our #1 bestseller`, body: `Our fastest-selling ${niche} item is finally restocked in limited quantity.` },
      { seq: 'Win-Back & Flash Sale Broadcast (#4)', subj: `customer spotlight + new arrivals`, body: `See why buyers keep reordering from ${clientName} — plus 2 fresh additions this week.` },
      { seq: 'Win-Back & Flash Sale Broadcast (#5)', subj: `last call for this month's batch`, body: `Closing this month's express dispatch window tonight — grab your favorites before cutoff.` }
    ];
    for (let i = 0; i < Math.min(counts.emailWaFlows, flowBlueprints.length); i += 1) {
      const fb = flowBlueprints[i];
      emailWaFlows.push({
        id: `FLOW #${pad2(i + 1)}`,
        sequenceType: fmt(fb.seq),
        usageTip: 'Load into Klaviyo, Mailchimp, Shopify Email, or WhatsApp Business Broadcasts',
        subject: fmt(fb.subj),
        copy: fmt(`Hi {{first_name}},\n\n${fb.body}\n\nShop direct: [Insert Checkout Link]\n— ${clientName}`)
      });
    }
  }

  // 8. COMPETITOR TEARDOWN, OFFER PSYCHOLOGY, 30-DAY CALENDAR & REVIEW/UGC SCRIPTS
  let competitorAndCalendar = null;
  if (counts.competitorBreakdown || counts.calendar30Day || counts.reviewScripts) {
    const postingCalendar30Day = [];
    const calFormats = ['Viral Reel (Mistake Hook)', 'Carousel Checklist', 'Paid Ad Test / Story Poll', 'Customer Proof Caption', 'Behind-the-Scenes Reel', 'Flash Offer / Bundle Push'];
    for (let day = 1; day <= 30; day += 1) {
      postingCalendar30Day.push({
        day: `Day ${pad2(day)}`,
        format: calFormats[(day - 1) % calFormats.length],
        assetRef: day % 2 === 1 ? `REEL #${pad2(((day - 1) % reelsScripts.length) + 1)}` : `CAPTION #${pad2(((day - 1) % captions.length) + 1)}`,
        goal: day % 5 === 0 ? 'Direct Flash Conversion / DM Close' : 'Reach + Comment-to-DM Lead Capture'
      });
    }

    competitorAndCalendar = {
      competitorTeardown: [
        {
          competitor: `Typical ${niche} Competitor #1 (Visual-Only Page)`,
          weakness: fmt(`Posts aesthetic photos with 1-line feature captions and zero 3-second Reel hooks.`),
          winningAngle: fmt(`${clientName} wins by leading every Reel with a 3-second problem/mistake hook + "Comment PRICE/INFO" trigger.`)
        },
        {
          competitor: `Typical ${niche} Competitor #2 (Slow DM Responder)`,
          weakness: fmt(`Replies only with a bare number ("₹1,999") causing 70%+ prospects to ghost immediately.`),
          winningAngle: fmt(`${clientName} deploys our 20-script DM Playbook anchoring value, trust & urgency before asking to reserve.`)
        },
        {
          competitor: `Typical ${niche} Competitor #3 (No Retargeting Funnel)`,
          weakness: fmt(`Relies only on cold organic reach with zero PAS retargeting ads or 7-day flash sale pushes.`),
          winningAngle: fmt(`${clientName} turns warm viewers into buyers using our Paid Ads Vault + Flash Sale Broadcast Kit.`)
        }
      ],
      offerPsychology: [
        fmt(`Tiered Bundle Anchor: Pair 1 signature ${niche} item with a complementary add-on at 15% bundle savings to raise Average Order Value.`),
        fmt(`Batch Scarcity Trigger: Frame weekly restocks around real batch cutoffs ("Dispatch closes 6 PM today") instead of fake countdown timers.`),
        fmt(`Frictionless DM Checkout: Always offer 2 clear options ("Option A vs Option B") in DMs to make buying a simple tap instead of open-ended thinking.`)
      ],
      postingCalendar30Day,
      reviewAndUgcScripts: [
        {
          id: 'UGC #01',
          objective: 'Post-Delivery 5-Star Review Request (WhatsApp / Email)',
          copy: fmt(isHinglish
            ? `Hi {{name}}! Ummeed hai aapka ${clientName} order safely pahunch gaya hoga. Agar aapko quality pasand aayi ho toh 10 seconds nikal kar ek short review / photo share karenge? Agle order par hamari taraf se priority perk milega!`
            : `Hi {{name}}! Hope your ${clientName} order arrived safely. If you're loving it, would you mind sharing a quick 1-line review or photo? As a thank-you, we'll unlock a VIP perk on your next order!`)
        },
        {
          id: 'UGC #02',
          objective: 'Customer Referral Script (Turn 1 Buyer Into 2)',
          copy: fmt(isHinglish
            ? `Hey {{name}} — thank you for loving ${clientName}! Agar aap kisi friend ko refer karein jo ${niche} pasand karta hai, dono ko next order par special combo bonus milega. Bas unhe apna naam mention karne ko bol dijiyega!`
            : `Hey {{name}} — thank you for the kind words! Refer any friend who loves ${niche} and both of you unlock a special bundle bonus on your next ${clientName} order — just have them mention your name in DM!`)
        }
      ]
    };
  }

  // 9. DYNAMIC CUSTOM ADD-ON SECTIONS (Persisted from AI Closer Upsell Engine!)
  const customAddonsSections = buildCustomAddonDeliverables({
    addons: customAddons,
    clientName,
    niche,
    hl,
    isHinglish,
    isUk,
    fmt
  });

  // Backward-compatible flat arrays for V1/V2 UI & Markdown consumers
  const descriptions = productDescriptions.map((d) => cleanHumanCopy(d.copy, { maxWords: 65, britishEnglish: isUk }));
  const captionsAndHooks = reelsScripts.map((r) => cleanHumanCopy(`${r.id}: ${r.hook0to3s} CTA: ${r.cta}`, { maxWords: 60, britishEnglish: isUk }));
  const salesScripts = dmPlaybook.map((s) => cleanHumanCopy(`${s.id} (${s.objective}): "${s.exactReply}"`, { maxWords: 65, britishEnglish: isUk }));

  const ctaSheet = isHinglish
    ? [
        'Comment "PRICE" — instant DM mein direct catalog + aaj ka offer bhejenge.',
        'Comment "SAMPLE" — 2-page brand preview + real quality proof paayein.',
        'Bio link tap karein ya WhatsApp par "ORDER" bhejein — express dispatch.',
        'Limited batch stock — apna preferred variant aaj hi reserve karein.',
        'Save this Reel for later & share with a friend who loves standout quality.'
      ]
    : [
        fmt('Comment "INFO" and we will DM you the catalog and current bundle immediately.'),
        fmt('Tap the link in bio to reserve your favorite color before this drop closes.'),
        fmt('Reply "READY" on WhatsApp/DM for priority dispatch within 24–48 hours.'),
        fmt('Save this post for your next upgrade and share it with a friend.'),
        fmt('Order today to lock in direct-from-brand bundle pricing.')
      ];

  const customAddonsItemCount = customAddonsSections.reduce((sum, s) => sum + s.items.length, 0);

  return {
    id: `pkg-${Date.now()}`,
    mode: 'full',
    generatedAt: new Date().toISOString(),
    source: 'zero_cost_fulfillment_engine',
    agentName: '7. Service Fulfillment Agent (V2.2 Full-Funnel Suite)',
    directiveId: directive?.id || 'DIR-001',
    clientName,
    niche,
    planId: plan.id || '',
    planName: plan.name || 'AI Sales Accelerator Pack',
    currency: plan.currency || (isHinglish ? 'INR' : 'USD'),
    price: plan.price || (isHinglish ? 999 : 99),
    language: isHinglish ? 'hinglish' : isUk ? 'english_uk' : 'english_us',
    britishEnglishApplied: isUk,
    clientBrief: hl.cleaned || `${clientName} (${niche})`,
    targetAudience: audience,
    tone,
    painPointBrief: painPointBrief || null,
    customAddons: Array.isArray(customAddons) ? customAddons : [],
    counts: {
      reelsScripts: reelsScripts.length,
      captions: captions.length,
      carousels: carousels.length,
      paidAds: paidAds.length,
      dmScripts: dmPlaybook.length,
      croDescriptions: productDescriptions.length,
      flashSaleDays: flashSaleDays.length,
      emailWaFlows: emailWaFlows.length,
      customAddonsCount: customAddonsItemCount,
      // Backward-compatible keys
      descriptions: descriptions.length,
      captionsAndHooks: captionsAndHooks.length,
      salesScripts: salesScripts.length,
      hashtags: hashtags.length,
      ctaLines: ctaSheet.length
    },
    v22: {
      reelsScripts,
      captions,
      carousels,
      paidAds,
      dmPlaybook,
      croCopy,
      flashSaleAndFlows: { flashSaleDays, emailWaFlows },
      competitorAndCalendar,
      customAddonsSections
    },
    deliverables: {
      descriptions,
      captionsAndHooks,
      salesScripts,
      hashtags,
      ctaSheet
    }
  };
}

/**
 * Formats a complete V2.2 generated service package into a clean Markdown handoff document.
 */
export function formatDeliveryPackAsMarkdown(pkg) {
  if (!pkg) return '';
  const v = pkg.v22 || {};
  const lines = [
    `# ${pkg.clientName} — Content Studio Delivery Package`,
    `Plan: ${pkg.planName} | Language: ${pkg.language} | Quality Directive: ${pkg.directiveId}`,
    `Generated By: ${pkg.agentName} (${pkg.source}) on ${pkg.generatedAt}`,
    '',
    `## Client Brief`,
    pkg.clientBrief || 'N/A',
    ''
  ];

  if (Array.isArray(v.reelsScripts) && v.reelsScripts.length > 0) {
    lines.push(`## 01. Viral Reels / Shorts / TikTok Sales Scripts (${v.reelsScripts.length})`);
    for (const r of v.reelsScripts) {
      lines.push(`### ${r.id} — ${r.angle}`);
      lines.push(`- **HOOK (0–3s):** ${r.hook0to3s}`);
      lines.push(`- **VISUAL CUE:** ${r.visualCue}`);
      lines.push(`- **SPOKEN SCRIPT / OVERLAY:** ${r.spokenScriptAndOverlay}`);
      lines.push(`- **CTA:** ${r.cta}`);
      lines.push('');
    }
  }

  if (Array.isArray(v.captions) && v.captions.length > 0) {
    lines.push(`## 02. High-Converting Captions (${v.captions.length})`);
    for (const c of v.captions) {
      lines.push(`### ${c.id} — ${c.angle}`);
      lines.push(c.copy);
      if (c.hashtags) lines.push(`Hashtags: ${c.hashtags}`);
      lines.push('');
    }
  }

  if (Array.isArray(v.carousels) && v.carousels.length > 0) {
    lines.push(`## 03. Multi-Slide Carousel Copy Decks (${v.carousels.length})`);
    for (const car of v.carousels) {
      lines.push(`### ${car.id} — ${car.title}`);
      for (const s of car.slides) lines.push(`- ${s}`);
      lines.push(`Caption: ${car.caption}`);
      lines.push('');
    }
  }

  if (Array.isArray(v.paidAds) && v.paidAds.length > 0) {
    lines.push(`## 04. Direct-Response Paid Ads Vault (${v.paidAds.length})`);
    for (const ad of v.paidAds) {
      lines.push(`### ${ad.id} — ${ad.funnelStage} [${ad.framework}]`);
      lines.push(`Headline: ${ad.headline}`);
      lines.push(`Creative Overlay: ${ad.creativeOverlay}`);
      lines.push(ad.primaryText);
      lines.push(`CTA: ${ad.cta}`);
      lines.push('');
    }
  }

  if (Array.isArray(v.dmPlaybook) && v.dmPlaybook.length > 0) {
    lines.push(`## 05. WhatsApp & IG DM Closing Playbook (${v.dmPlaybook.length})`);
    for (const dm of v.dmPlaybook) {
      lines.push(`### ${dm.id} — ${dm.objective}`);
      lines.push(`- **CUSTOMER SAYS:** ${dm.customerSays}`);
      lines.push(`- **EXACT REPLY:** ${dm.exactReply}`);
      if (dm.followUpNudge) lines.push(`- **FOLLOW-UP NUDGE:** ${dm.followUpNudge}`);
      lines.push('');
    }
  }

  if (v.croCopy?.productDescriptions?.length > 0) {
    lines.push(`## 06. CRO Product Descriptions & Bio/Landing Copy (${v.croCopy.productDescriptions.length})`);
    lines.push(`### Instagram Bio Rewrite`);
    lines.push(v.croCopy.igBioRewrite);
    lines.push('');
    for (const d of v.croCopy.productDescriptions) {
      lines.push(`### ${d.id} — ${d.title}`);
      lines.push(d.copy);
      lines.push('');
    }
  } else if (pkg.deliverables?.descriptions?.length) {
    lines.push(`## Product Descriptions (${pkg.deliverables.descriptions.length})`);
    pkg.deliverables.descriptions.forEach((d, i) => lines.push(`${i + 1}. ${d}`));
    lines.push('');
  }

  if (v.flashSaleAndFlows?.flashSaleDays?.length > 0) {
    lines.push(`## 07. Flash Sale Campaign Kit (${v.flashSaleAndFlows.flashSaleDays.length} Days)`);
    for (const day of v.flashSaleAndFlows.flashSaleDays) {
      lines.push(`### ${day.id} — ${day.theme}`);
      lines.push(day.storySequence);
      lines.push(`Broadcast: ${day.broadcastCopy}`);
      lines.push('');
    }
  }

  if (v.flashSaleAndFlows?.emailWaFlows?.length > 0) {
    lines.push(`## 08. Automated Email & WhatsApp Revenue Flows (${v.flashSaleAndFlows.emailWaFlows.length})`);
    for (const fl of v.flashSaleAndFlows.emailWaFlows) {
      lines.push(`### ${fl.id} — ${fl.sequenceType}`);
      lines.push(`Subject: ${fl.subject}`);
      lines.push(fl.copy);
      lines.push('');
    }
  }

  if (v.competitorAndCalendar) {
    lines.push(`## 09. Competitor Teardown, Offer Blueprint & 30-Day Calendar`);
    for (const c of v.competitorAndCalendar.competitorTeardown || []) {
      lines.push(`- **${c.competitor}:** Leak: ${c.weakness} | Edge: ${c.winningAngle}`);
    }
    lines.push('');
    for (const day of v.competitorAndCalendar.postingCalendar30Day || []) {
      lines.push(`- ${day.day}: ${day.format} (${day.assetRef}) -> ${day.goal}`);
    }
    lines.push('');
  }

  if (Array.isArray(v.customAddonsSections) && v.customAddonsSections.length > 0) {
    lines.push(`## 10. Custom Add-On Deliverables`);
    for (const sec of v.customAddonsSections) {
      lines.push(`### ${sec.label} (${sec.items.length})`);
      for (const item of sec.items) {
        lines.push(`- **${item.id}** (${item.angle}): ${item.copy}`);
      }
      lines.push('');
    }
  }

  if (pkg.deliverables?.hashtags?.length) {
    lines.push(`## Niche Hashtag Bank (${pkg.deliverables.hashtags.length})`);
    lines.push(pkg.deliverables.hashtags.join(' '));
    lines.push('');
  }

  return lines.join('\n');
}

/**
 * Dedicated Service Fulfillment AI Agent (V2.2 Full-Funnel Suite):
 * Uses Live Gemini API (structured JSON enrichment, strict timeout) when an API key is provided,
 * and seamlessly merges into the complete matrix + Custom Add-Ons so delivery NEVER drops sections or hangs.
 */
export async function runServiceFulfillmentAgent({
  client = null,
  clientName,
  niche,
  clientBrief,
  targetAudience = '',
  tone = 'Premium & Conversion-Focused',
  planId,
  plans = [],
  currency = 'INR',
  directive = null,
  language = 'hinglish',
  britishEnglish = false,
  customAddons = null,
  apiKey = '',
  model = 'gemini-2.5-flash',
  timeoutMs = 15000,
  fetchFn = globalThis.fetch
}) {
  const resolvedName = String(clientName || client?.name || 'Client Brand').trim();
  const resolvedBrief = String(clientBrief || client?.clientBrief || '').trim();
  if (!resolvedBrief) {
    return {
      ok: false,
      status: 400,
      error: 'Please enter the customer/client description or brief so the Fulfillment Agent can build their services.'
    };
  }

  const resolvedCurrency = client?.currency || currency || 'INR';
  const plan = findPlanOrFocus(plans, planId || client?.planId, resolvedCurrency);
  const resolvedUk = Boolean(britishEnglish || client?.market === 'UK' || language === 'english_uk');
  const resolvedLang = resolvedUk ? 'english_uk' : (language || (resolvedCurrency === 'INR' ? 'hinglish' : 'english_us'));
  const resolvedAddons = Array.isArray(customAddons) ? customAddons : (Array.isArray(client?.customAddons) ? client.customAddons : []);

  const fallbackPkg = buildFallbackServicePackage({
    clientName: resolvedName,
    niche: niche || client?.niche || 'D2C Brand',
    clientBrief: resolvedBrief,
    targetAudience,
    tone,
    plan,
    directive,
    language: resolvedLang,
    britishEnglish: resolvedUk,
    customAddons: resolvedAddons,
    painPointBrief: client?.painPointBrief || null
  });

  const cleanKey = String(apiKey ?? '').trim();
  if (!cleanKey || typeof fetchFn !== 'function') {
    return {
      ok: true,
      package: fallbackPkg,
      markdown: formatDeliveryPackAsMarkdown(fallbackPkg)
    };
  }

  const prompt = [
    'You are the dedicated Service Fulfillment AI Agent for Content Studio (100% AI-generated full-funnel sales scripts, Reels hooks, paid ads, CRO descriptions & DM closing playbooks).',
    `Client Name: ${resolvedName} | Niche: ${niche || client?.niche || 'D2C Brand'}`,
    `Customer Brief: "${resolvedBrief.slice(0, 1500)}"`,
    targetAudience ? `Target Audience: ${targetAudience}` : '',
    `Brand Tone: ${tone}`,
    `Language: ${resolvedLang === 'hinglish' ? 'Natural Roman Hinglish (or crisp Indian English)' : resolvedUk ? 'Strict British English (colour, optimise, catalogue, organisation, analyse)' : 'Clear persuasive US/Global English'}`,
    `Plan: ${plan.name} (${plan.deliverables})`,
    resolvedAddons.length > 0 ? `Custom Add-Ons to honor: ${resolvedAddons.map((a) => a.label).join(', ')}` : '',
    directive?.qualitySpec ? `Quality Directive (${directive.id}): ${directive.qualitySpec}` : '',
    `Return ONLY valid JSON matching this schema (no code fences, zero fake revenue guarantees):`,
    `{"reelHooks":["5 ultra-punchy 3-second scroll-stopper hooks"],"paidAdBodies":["3 direct-response PAS/AIDA ad copies"],"dmClosers":["3 word-for-word Price/Objection DM replies"],"descriptions":["5 CRO product descriptions"]}`
  ].filter(Boolean).join('\n');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), safeNumber(timeoutMs, 15000, { min: 2000, max: 45000 }));

  try {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(cleanKey)}`;
    const response = await fetchFn(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.55, responseMimeType: 'application/json' }
      }),
      signal: controller.signal
    });

    if (!response.ok) {
      return {
        ok: true,
        package: { ...fallbackPkg, fallbackReason: `Gemini HTTP ${response.status} — fulfilled via zero-cost engine` },
        markdown: formatDeliveryPackAsMarkdown(fallbackPkg)
      };
    }

    const data = await response.json();
    const rawJson = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('').trim();
    const parsed = JSON.parse(rawJson.replace(/^```json\s*|\s*```$/g, ''));

    // Enrich top cards of our complete matrix with Gemini's live tailored copy while keeping exact tier counts!
    const livePkg = structuredClone(fallbackPkg);
    livePkg.source = 'live_gemini_fulfillment_agent';

    if (Array.isArray(parsed?.reelHooks)) {
      parsed.reelHooks.slice(0, livePkg.v22.reelsScripts.length).forEach((hook, idx) => {
        const clean = cleanHumanCopy(String(hook || ''), { maxWords: 35, britishEnglish: resolvedUk });
        if (clean) livePkg.v22.reelsScripts[idx].hook0to3s = `"${clean.replace(/^["']|["']$/g, '')}"`;
      });
    }
    if (Array.isArray(parsed?.paidAdBodies)) {
      parsed.paidAdBodies.slice(0, livePkg.v22.paidAds.length).forEach((adText, idx) => {
        const clean = cleanHumanCopy(String(adText || ''), { maxWords: 90, britishEnglish: resolvedUk });
        if (clean) livePkg.v22.paidAds[idx].primaryText = clean;
      });
    }
    if (Array.isArray(parsed?.dmClosers)) {
      parsed.dmClosers.slice(0, livePkg.v22.dmPlaybook.length).forEach((dm, idx) => {
        const clean = cleanHumanCopy(String(dm || ''), { maxWords: 70, britishEnglish: resolvedUk });
        if (clean) livePkg.v22.dmPlaybook[idx].exactReply = clean;
      });
    }
    if (Array.isArray(parsed?.descriptions)) {
      parsed.descriptions.slice(0, livePkg.v22.croCopy.productDescriptions.length).forEach((desc, idx) => {
        const clean = cleanHumanCopy(String(desc || ''), { maxWords: 75, britishEnglish: resolvedUk });
        if (clean) {
          livePkg.v22.croCopy.productDescriptions[idx].copy = clean;
          livePkg.deliverables.descriptions[idx] = clean;
        }
      });
    }

    return { ok: true, package: livePkg, markdown: formatDeliveryPackAsMarkdown(livePkg) };
  } catch (err) {
    const recovered = {
      ...fallbackPkg,
      fallbackReason: err?.name === 'AbortError'
        ? 'Gemini timed out — fulfilled via zero-cost engine'
        : 'Gemini JSON fallback — fulfilled via zero-cost engine'
    };
    return { ok: true, package: recovered, markdown: formatDeliveryPackAsMarkdown(recovered) };
  } finally {
    clearTimeout(timer);
  }
}
