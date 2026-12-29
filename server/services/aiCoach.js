import { safeNumber } from '../lib/security.js';

const BRITISH_REPLACEMENTS = [
  [/\bcolors\b/gi, 'colours'],
  [/\bcolor\b/gi, 'colour'],
  [/\bcolored\b/gi, 'coloured'],
  [/\bcoloring\b/gi, 'colouring'],
  [/\borganizations\b/gi, 'organisations'],
  [/\borganization\b/gi, 'organisation'],
  [/\borganize\b/gi, 'organise'],
  [/\borganized\b/gi, 'organised'],
  [/\banalyze\b/gi, 'analyse'],
  [/\banalyzed\b/gi, 'analysed'],
  [/\banalyzing\b/gi, 'analysing'],
  [/\boptimize\b/gi, 'optimise'],
  [/\boptimized\b/gi, 'optimised'],
  [/\boptimizing\b/gi, 'optimising'],
  [/\boptimization\b/gi, 'optimisation'],
  [/\bpersonalize\b/gi, 'personalise'],
  [/\bpersonalized\b/gi, 'personalised'],
  [/\bcatalogs\b/gi, 'catalogues'],
  [/\bcatalog\b/gi, 'catalogue'],
  [/\bcenters\b/gi, 'centres'],
  [/\bcenter\b/gi, 'centre'],
  [/\bprograms\b/gi, 'programmes'],
  [/\bprogram\b/gi, 'programme'],
  [/\bfavor\b/gi, 'favour'],
  [/\bfavorite\b/gi, 'favourite'],
  [/\bbehavior\b/gi, 'behaviour'],
  [/\bspecialized\b/gi, 'specialised'],
  [/\bcustomizing\b/gi, 'customising'],
  [/\bcustomize\b/gi, 'customise'],
  [/\bcustomized\b/gi, 'customised'],
  [/\bfinalize\b/gi, 'finalise'],
  [/\brecognize\b/gi, 'recognise'],
  [/\bprioritize\b/gi, 'prioritise'],
  [/\bmodernize\b/gi, 'modernise'],
  [/\bmaximize\b/gi, 'maximise'],
  [/\bminimize\b/gi, 'minimise']
];

function matchCase(source, target) {
  if (source === source.toUpperCase()) return target.toUpperCase();
  if (source[0] === source[0].toUpperCase()) {
    return target[0].toUpperCase() + target.slice(1);
  }
  return target;
}

/**
 * Enforces strict British English spelling for UK hunts & UK clients.
 * Prevents American spelling leakage (color -> colour, optimize -> optimise, analyze -> analyse).
 */
export function enforceBritishEnglish(text) {
  let out = String(text ?? '');
  for (const [pattern, replacement] of BRITISH_REPLACEMENTS) {
    out = out.replace(pattern, (m) => matchCase(m, replacement));
  }
  return out;
}

/**
 * Strips robotic AI buzzwords and trims replies cleanly under 90 words.
 */
export function cleanHumanCopy(text, { maxWords = 88, britishEnglish = false } = {}) {
  let out = String(text ?? '')
    .replace(/\b(synergy|leverage|turnkey|delve|game-changer|unlock your potential|revolutionize|revolutionise|seamless ecosystem|cutting-edge)\b/gi, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  if (britishEnglish) {
    out = enforceBritishEnglish(out);
  }

  const words = out.split(/\s+/).filter(Boolean);
  if (words.length > maxWords) {
    out = words.slice(0, maxWords).join(' ').replace(/[,;:-]+$/, '') + '.';
  }
  return out;
}

export function formatMoney(amount, currency = 'INR') {
  const n = safeNumber(amount, 0, { min: 0 });
  if (currency === 'USD') {
    return `$${n.toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
  }
  return `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
}

export function getCurrencyPlans(plans = [], currency = 'INR') {
  return plans.filter((p) => p.currency === currency);
}

export function findPlanOrFocus(plans = [], planId, currency = 'INR') {
  const exact = plans.find((p) => p.id === planId);
  if (exact) return exact;
  const sameCurrency = getCurrencyPlans(plans, currency);
  return sameCurrency.find((p) => p.isFocus) || sameCurrency[0] || plans[0];
}

export function findStarterPlan(plans = [], currency = 'INR') {
  const sameCurrency = getCurrencyPlans(plans, currency);
  if (sameCurrency.length === 0) return plans[0];
  return [...sameCurrency].sort((a, b) => a.price - b.price)[0];
}

/**
 * Classifies client reply intent with explicit negation support so polite rejections
 * ("not interested", "abhi nahi chahiye", "no thanks") are never treated as buying intent.
 */
export function detectReplyIntent(rawReply) {
  const text = String(rawReply ?? '').trim().toLowerCase();
  if (!text) return { intent: 'empty', stage: 1 };

  // Check explicit rejections / opt-out FIRST (negation safety guard)
  if (
    /\b(not interested|no thanks|no thank you|stop messaging|unsubscribe|remove me|don'?t contact|do not contact|nahi chahiye|abhi nahi|not needed|mat bhejo|band karo)\b/i.test(text)
  ) {
    return { intent: 'not_interested', stage: 4 };
  }

  // Ready to close / UPI / Payment link
  if (
    /\b(done|upi|bhejo|send link|payment link|ready to pay|let'?s start|lets start|book it|confirm|kar do|shuru karo|start karte|pay now|invoice|razorpay)\b/i.test(text)
  ) {
    return { intent: 'ready_to_close', stage: 5 };
  }

  // Asking why advance / trust concern
  if (
    /\b(advance kyun|why advance|pehle paisa|pay later|after delivery|trust|scam|fake|guarantee|refund|50%|half payment)\b/i.test(text)
  ) {
    return { intent: 'advance_objection', stage: 4 };
  }

  // Wants cheaper / starter tier (e.g. ₹499 or $49)
  if (
    /\b(499|starter|chhota|chota|small pack|basic plan|49\$|\$49|entry pack|try small|kam wala)\b/i.test(text)
  ) {
    return { intent: 'starter_request', stage: 4 };
  }

  // Price objection
  if (
    /\b(price zyada|mehenga|mahanga|costly|expensive|too much|budget tight|discount|kam karo|less price|out of budget|zyada hai)\b/i.test(text)
  ) {
    return { intent: 'price_objection', stage: 4 };
  }

  // Sample request
  if (
    /\b(sample|dikhao|example|portfolio|previous work|demo|show me|proof|kaisa hoga)\b/i.test(text)
  ) {
    return { intent: 'sample_request', stage: 2 };
  }

  // General interest / details / delivery
  if (
    /\b(details|tell me more|how does|price|pricing|rates|kitna|kya milega|deliverables|time|kab tak)\b/i.test(text)
  ) {
    return { intent: 'value_anchor', stage: 3 };
  }

  return { intent: 'value_anchor', stage: 3 };
}

/**
 * Generates a personalized, directive-aware outreach pitch with spintax variation.
 */
export function buildOutreachPitch({ lead, plan, directive, variantIndex = 0 }) {
  const currency = plan?.currency || lead?.currency || 'INR';
  const priceText = formatMoney(plan?.price || (currency === 'USD' ? 99 : 999), currency);
  const isHinglish = lead?.language === 'hinglish' || (currency === 'INR' && lead?.language !== 'english_us' && lead?.language !== 'english_uk');
  const isUk = Boolean(lead?.britishEnglish || lead?.market === 'UK' || lead?.language === 'english_uk');
  const brand = lead?.name || 'there';
  const niche = lead?.niche || 'your store';
  const deliverables = plan?.deliverables || '17 Desc · 14 Captions/Hooks · 17 WA Scripts';
  const bonus = plan?.bonus || 'FREE 30 Hashtags + CTA Sheet';
  const hours = plan?.deliveryHours || 48;

  if (isHinglish) {
    const variants = [
      `Hi ${brand} team! Aapke ${niche} page par products solid hain, par sharp hooks aur WhatsApp scripts se DM-to-order conversions fast badh sakte hain. Hamare ${plan?.name || 'Growth Pack'} (${priceText}) mein ${deliverables} (+10% extra copy) + ${bonus} milta hai — ${hours}h delivery. Kya aapke 1 product ka FREE sample bheju?`,
      `Hello ${brand}! ${niche} buyers 3 seconds mein decide karte hain. Hum aapke liye ${deliverables} (+10% extra volume) + ${bonus} sirf ${priceText} mein ${hours}h ke andar ready karke dete hain. Agar theek lage toh 1 FREE sample abhi share karun?`,
      `Namaste ${brand} team! Aapke ${niche} catalogue ke liye conversion-focused descriptions, hooks aur WhatsApp sales replies ready kar sakte hain — ${plan?.name || 'Growth Pack'} (${priceText}: ${deliverables} + ${bonus}, ${hours}h delivery). Ek quick FREE sample dekhna pasand karenge?`
    ];
    return cleanHumanCopy(variants[Math.abs(variantIndex) % variants.length], { maxWords: 85 });
  }

  const variantsEn = [
    `Hi ${brand} team — loved your ${niche} lineup. Sharper product copy and scroll-stopping hooks can lift buyer conversions fast. Our ${plan?.name || 'Global Growth'} (${priceText}) includes ${deliverables} (+10% extra volume) plus ${bonus}, delivered in ${hours}h. Open to a quick FREE sample for one of your products?`,
    `Hello ${brand}! Most ${niche} stores lose clicks on generic descriptions and slow DM replies. We deliver ${deliverables} (+10% extra copy vs standard packs) + ${bonus} for ${priceText} within ${hours}h. Can I send a tailored FREE mini-sample today?`,
    `Hi ${brand} — quick note on your ${niche} catalog. We help brands optimize product descriptions, viral hooks, and sales DM scripts in ${hours}h (${plan?.name || 'Global Growth'} at ${priceText}: ${deliverables} + ${bonus}). Want me to send 1 FREE sample right now?`
  ];
  const chosen = variantsEn[Math.abs(variantIndex) % variantsEn.length];
  return cleanHumanCopy(chosen, { maxWords: 85, britishEnglish: isUk });
}

/**
 * Generates an instant niche-specific mini-sample so the user can win skeptical leads in 3 seconds.
 */
export function buildInstantSample({ lead, plan }) {
  const brand = lead?.name || 'Your Brand';
  const niche = lead?.niche || 'D2C Products';
  const isUk = Boolean(lead?.britishEnglish || lead?.market === 'UK' || lead?.language === 'english_uk');
  const isHinglish = lead?.language === 'hinglish' || (plan?.currency === 'INR' && !isUk && lead?.language !== 'english_us');

  if (isHinglish) {
    return {
      language: 'hinglish',
      sampleText: [
        `FREE Mini-Sample for ${brand} (${niche}):`,
        `1. Product Desc: "${brand} ka signature ${niche} piece — daily comfort, zero compromise. Fast dispatch, easy checkout. Aaj hi apna order lock karein."`,
        `2. Reel/Post Hook: "90% buyers ye 1 mistake karte hain ${niche} choose karte waqt — dekhiye smart difference."`,
        `3. WA Closer Reply: "Hi! Ye piece abhi limited stock mein available hai. Kya main aapka size/variant reserve kar dun? COD & UPI dono open hain."`
      ].join('\n')
    };
  }

  const raw = [
    `FREE Mini-Sample for ${brand} (${niche}):`,
    `1. SEO Product Description: "Crafted for everyday buyers who value standout detail — ${brand}'s signature ${niche} piece pairs clean quality with fast dispatch. Order today to upgrade your catalog."`,
    `2. Viral Hook: "Stop scrolling if your ${niche} still looks like everyone else's — here is what converts buyers in 3 seconds."`,
    `3. DM Sales Script: "Thanks for reaching out! That piece is in stock today — would you like me to reserve your color and share the direct checkout link?"`
  ].join('\n');

  return {
    language: isUk ? 'english_uk' : 'english_us',
    sampleText: isUk ? enforceBritishEnglish(raw) : raw
  };
}

/**
 * Zero-cost built-in negotiation engine: strictly <90 words, clear deliverables, +10% extra edge,
 * FREE bonus, 48h delivery, and exact 50% advance UPI/payment step.
 */
export function buildFallbackCoachReply({ lead, clientReply, plans = [], settings = {}, directive = null }) {
  const currency = lead?.currency || settings?.activeCurrency || 'INR';
  const plan = findPlanOrFocus(plans, lead?.planId, currency);
  const starterPlan = findStarterPlan(plans, currency);
  const isUk = Boolean(lead?.britishEnglish || lead?.market === 'UK' || lead?.language === 'english_uk');
  const isHinglish = lead?.language === 'hinglish' || (plan?.currency === 'INR' && !isUk && lead?.language !== 'english_us' && lead?.language !== 'english_global');

  const { intent, stage } = detectReplyIntent(clientReply);
  const priceText = formatMoney(plan.price, plan.currency);
  const advanceAmount = formatMoney(Math.round(plan.price * 0.5), plan.currency);
  const starterPrice = formatMoney(starterPlan.price, starterPlan.currency);
  const starterAdvance = formatMoney(Math.round(starterPlan.price * 0.5), starterPlan.currency);
  const upiId = settings?.upiId || 'contentstudio@upi';
  const paymentLink = settings?.razorpayLinkBase || 'https://rzp.io/l/content-studio';
  const payStepIn = `50% advance (${advanceAmount}) UPI: ${upiId}`;
  const payStepGl = `50% deposit (${advanceAmount}) via ${paymentLink}`;
  const payStep = plan.currency === 'INR' ? payStepIn : payStepGl;
  const hours = plan.deliveryHours || 48;

  let reply = '';
  let nextAction = '';

  if (intent === 'not_interested') {
    reply = isHinglish
      ? `Bilkul koi baat nahi! Aapke time ke liye shukriya. Jab bhi future mein product descriptions, captions ya WhatsApp scripts chahiye hon, bas message kar dijiyega. Best wishes for ${lead?.name || 'your brand'}!`
      : `Completely understood — thank you for your time. Whenever you need fresh product copy, hooks, or DM scripts in the future, feel free to reach out. Wishing ${lead?.name || 'your team'} continued growth!`;
    nextAction = 'Respect opt-out — do not follow up further.';
  } else if (intent === 'ready_to_close') {
    reply = isHinglish
      ? `Awesome, let's start! ${plan.name} (${priceText}): ${plan.deliverables} (+10% extra copy) + ${plan.bonus}, ${hours}h delivery. Start karne ke liye ${payStep} par send karke screenshot share kar dijiye. Baaki 50% final delivery ke baad.`
      : `Wonderful, let's get started! ${plan.name} (${priceText}) includes ${plan.deliverables} (+10% extra volume) + ${plan.bonus}, delivered in ${hours}h. Please send the ${payStep} and share your product links — remaining 50% is due on delivery.`;
    nextAction = 'Collect 50% advance and click Deal Won to lock into CRM.';
  } else if (intent === 'advance_objection') {
    reply = isHinglish
      ? `Fair question! 50% advance (${advanceAmount}) sirf aapka ${hours}h priority slot lock karne ke liye hai — baaki 50% tab dena jab poora ${plan.name} (${plan.deliverables} + ${plan.bonus}) review kar lein. Pehle 1 FREE custom sample dekhenge?`
      : `Totally fair question! The 50% deposit (${advanceAmount}) reserves your dedicated ${hours}h turnaround slot, and the balance is due only after you review all ${plan.deliverables} + ${plan.bonus}. Would you like a quick FREE sample first so you feel 100% confident?`;
    nextAction = 'Send 1 free niche sample to build instant trust, then lock 50% advance.';
  } else if (intent === 'starter_request') {
    const starterPay = starterPlan.currency === 'INR'
      ? `50% advance (${starterAdvance}) UPI: ${upiId}`
      : `50% deposit (${starterAdvance}) via ${paymentLink}`;
    reply = isHinglish
      ? `Bilkul! ${starterPlan.name} (${starterPrice}) mein ${starterPlan.deliverables} (+10% extra) + ${starterPlan.bonus} milta hai (${hours}h delivery). Note: ${plan.name} (${priceText}) mein almost 2.5x volume milta hai. ${starterPlan.name} lock karne ke liye ${starterPay} share karun?`
      : `Of course! ${starterPlan.name} (${starterPrice}) gives you ${starterPlan.deliverables} (+10% extra) + ${starterPlan.bonus} in ${hours}h — while ${plan.name} (${priceText}) delivers nearly 2.5x more assets. Shall we lock ${starterPlan.name} with ${starterPay}?`;
    nextAction = `Close on ${starterPlan.name} (${starterPrice}) or upsell to ${plan.name} (${priceText}).`;
  } else if (intent === 'price_objection') {
    reply = isHinglish
      ? `Samajhta hoon! ${plan.name} (${priceText}) mein aapko market se +10% extra copy milti hai: ${plan.deliverables} + ${plan.bonus} (${hours}h delivery). Chota start chahiye toh ${starterPlan.name} (${starterPrice}) bhi open hai. Kaunsa pack aapke liye best rahega?`
      : `I hear you! ${plan.name} (${priceText}) includes +10% more volume than market packs: ${plan.deliverables} + ${plan.bonus} in ${hours}h. If you prefer a smaller test, ${starterPlan.name} (${starterPrice}) is also available. Which pack fits best today?`;
    nextAction = 'Anchor +10% value edge; offer Starter downsell only if needed.';
  } else if (intent === 'sample_request') {
    const mini = buildInstantSample({ lead, plan });
    reply = isHinglish
      ? `Zaroor! Ye raha quick sample:\n${mini.sampleText.split('\n')[1]}\nFull ${plan.name} (${priceText}) mein ${plan.deliverables} (+10% extra) + ${plan.bonus}, ${hours}h delivery. Start karne ke liye ${payStep} bheju?`
      : `Gladly! Here is a quick line for ${lead?.name || 'your brand'}:\n${mini.sampleText.split('\n')[1]}\nFull ${plan.name} (${priceText}) includes ${plan.deliverables} (+10% extra) + ${plan.bonus} in ${hours}h. Ready to lock your slot with ${payStep}?`;
    nextAction = 'Wait for sample reaction, then close with 50% advance.';
  } else {
    reply = isHinglish
      ? `${plan.name} (${priceText}) mein aapko ${plan.deliverables} (+10% extra copy) + ${plan.bonus} milta hai — ${hours}h delivery. Process simple hai: ${payStep}, baaki 50% delivery par. Kya main aaj ka slot book kar dun?`
      : `${plan.name} (${priceText}) delivers ${plan.deliverables} (+10% extra volume) + ${plan.bonus} within ${hours}h. Simple 2-step start: ${payStep}, balance on delivery. Shall I reserve today's slot for ${lead?.name || 'your brand'}?`;
    nextAction = 'Move prospect to Stage 5 Close with clear 50% advance step.';
  }

  const finalReply = cleanHumanCopy(reply, { maxWords: 88, britishEnglish: isUk });
  const wordCount = finalReply.split(/\s+/).filter(Boolean).length;

  return {
    source: 'zero_cost_fallback',
    intent,
    stage,
    wordCount,
    britishEnglishApplied: isUk,
    language: isHinglish ? 'hinglish' : isUk ? 'english_uk' : 'english_us',
    directiveId: directive?.id || 'DIR-001',
    planUsed: {
      id: plan.id,
      name: plan.name,
      price: plan.price,
      currency: plan.currency,
      advanceAmount
    },
    reply: finalReply,
    nextAction
  };
}

/**
 * Generates AI Coach reply via Live Gemini API (if API key provided in env or user session header)
 * with strict timeout and automatic zero-cost fallback so the coach NEVER breaks or hangs.
 */
export async function generateCoachReply({
  lead,
  clientReply,
  plans,
  settings,
  directive,
  apiKey = '',
  model = 'gemini-2.5-flash',
  timeoutMs = 10000,
  fetchFn = globalThis.fetch
}) {
  const fallback = buildFallbackCoachReply({ lead, clientReply, plans, settings, directive });
  const cleanKey = String(apiKey ?? '').trim();

  if (!cleanKey || typeof fetchFn !== 'function') {
    return fallback;
  }

  const currency = lead?.currency || settings?.activeCurrency || 'INR';
  const plan = findPlanOrFocus(plans, lead?.planId, currency);
  const starterPlan = findStarterPlan(plans, currency);
  const isUk = Boolean(lead?.britishEnglish || lead?.market === 'UK' || lead?.language === 'english_uk');
  const isHinglish = lead?.language === 'hinglish' || (plan?.currency === 'INR' && !isUk && lead?.language !== 'english_us' && lead?.language !== 'english_global');

  const prompt = [
    'You are the Senior Closer for Content Studio (product descriptions, captions/hooks, WhatsApp sales scripts).',
    `Language: ${isHinglish ? 'Natural crisp Hinglish (Roman Hindi + English)' : isUk ? 'Strict British English (use colour, optimise, catalogue, organisation, analyse)' : 'Clear concise English'}.`,
    `Client: ${lead?.name || 'Prospect'} (${lead?.niche || 'D2C Brand'}), Market: ${lead?.market || 'IN'}.`,
    `Recommended Plan: ${plan.name} at ${formatMoney(plan.price, plan.currency)} (${plan.deliverables}, +10% extra volume, Bonus: ${plan.bonus}, ${plan.deliveryHours || 48}h delivery).`,
    `Starter Option: ${starterPlan.name} at ${formatMoney(starterPlan.price, starterPlan.currency)} (${starterPlan.deliverables}, ${starterPlan.bonus}).`,
    `Payment step: 50% advance (${formatMoney(Math.round(plan.price * 0.5), plan.currency)}) via ${plan.currency === 'INR' ? `UPI ${settings?.upiId || 'contentstudio@upi'}` : settings?.razorpayLinkBase || 'payment link'}, 50% after delivery.`,
    directive?.qualitySpec ? `Quality Directive (${directive.id}): ${directive.qualitySpec}` : '',
    `Client just replied: "${String(clientReply || '').slice(0, 600)}"`,
    'RULES: Under 85 words. Crystal clear, warm, human, zero robotic buzzwords, zero confusion. If client says not interested / no thanks / nahi chahiye, politely thank them and exit without pushing. Otherwise clearly state deliverables, +10% edge, bonus, 48h delivery, and ONE clear next step. Output ONLY the reply text.'
  ].filter(Boolean).join('\n');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), safeNumber(timeoutMs, 10000, { min: 1000, max: 30000 }));

  try {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(cleanKey)}`;
    const response = await fetchFn(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.4, maxOutputTokens: 200 }
      }),
      signal: controller.signal
    });

    if (!response.ok) {
      return { ...fallback, fallbackReason: `Gemini HTTP ${response.status} — switched to zero-cost engine` };
    }

    const data = await response.json();
    const rawText = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join(' ').trim();
    if (!rawText) {
      return { ...fallback, fallbackReason: 'Empty Gemini response — switched to zero-cost engine' };
    }

    const cleaned = cleanHumanCopy(rawText, { maxWords: 88, britishEnglish: isUk });
    return {
      ...fallback,
      source: 'live_gemini',
      wordCount: cleaned.split(/\s+/).filter(Boolean).length,
      reply: cleaned
    };
  } catch (err) {
    return {
      ...fallback,
      fallbackReason: err?.name === 'AbortError'
        ? 'Gemini timed out — switched to zero-cost engine'
        : 'Gemini unreachable — switched to zero-cost engine'
    };
  } finally {
    clearTimeout(timer);
  }
}
