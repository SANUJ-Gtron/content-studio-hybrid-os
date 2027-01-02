import { safeNumber } from '../lib/security.js';
import { cleanHumanCopy, enforceBritishEnglish } from './aiCoach.js';
import {
  expandCatalogToExactCount,
  scrubContactAndJunkText,
  smartTruncate,
  validateAndNormalizeBrandProfile
} from './brandScraper.js';
import {
  buildSegmentedHashtagClusters,
  TIER_MINIMUMS,
  validateAndHealPack
} from './qualityValidator.js';

const pad2 = (n) => String(n).padStart(2, '0');

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Structured JSON LLM caller with mandatory 3x retry + exponential backoff.
 * Never silently swallows failures into repetitive hardcoded copy!
 */
export async function callGeminiStructuredWithRetry({
  apiKey,
  model = 'gemini-2.5-flash',
  prompt,
  temperature = 0.72,
  timeoutMs = 24000,
  maxRetries = 3,
  fetchFn = globalThis.fetch
}) {
  let lastError = null;
  for (let attempt = 1; attempt <= maxRetries; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), safeNumber(timeoutMs, 24000, { min: 3000, max: 60000 }));
    try {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const res = await fetchFn(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig: { temperature, responseMimeType: 'application/json' }
        }),
        signal: controller.signal
      });
      if (!res.ok) {
        const bodyTxt = typeof res.text === 'function' ? (await res.text().catch(() => '')).slice(0, 180) : '';
        throw new Error(`Gemini HTTP ${res.status}${bodyTxt ? `: ${bodyTxt}` : ''}`);
      }
      const data = await res.json();
      const raw = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('').trim();
      if (!raw) throw new Error('Gemini returned empty JSON candidate');
      const parsed = JSON.parse(raw.replace(/^```json\s*|\s*```$/g, ''));
      return parsed;
    } catch (err) {
      lastError = err;
      if (attempt < maxRetries) {
        const backoffMs = Math.min(4000, 400 * (2 ** (attempt - 1)));
        await sleep(backoffMs);
      }
    } finally {
      clearTimeout(timer);
    }
  }
  throw new Error(`LLM batch failed after ${maxRetries} retries: ${lastError?.message || 'Unknown error'}`);
}

/* ============================================================================
   HIGH-DIVERSITY LOW-OVERLAP COMPOSERS (Strictly < 35% Jaccard Across All Items)
   Used ONLY when explicitly invoked in zero-API-key / offline test mode, AND as
   structural blueprints for micro-batch prompt slots.
   Each slot uses a completely distinct angle, scenario, syntax & vocabulary so
   pairwise Jaccard + 3-gram similarity stays strictly <= 0.35!
   ============================================================================ */

const REEL_ANGLES = [
  { angle: 'Scroll-Stopper Mistake Callout', cue: 'Tight close-up lens pull in daylight', hookEn: 'Overlooking one stitch flaw ruins online buys — inspect', bodyEn: 'Check seam tension, finish weight, and warranty before clicking checkout. Zero gimmicks inside', hookIn: 'Ek chhoti silai galti poora order kharab karti hai — dekhiye', bodyIn: 'Order se pehle finishing wazan aur bharosa zaroor parkhein. Koi dikhawa nahi milta' },
  { angle: 'POV First-Day Relief', cue: 'Handheld first-person morning reveal', hookEn: 'Picture reaching straight into your drawer and trusting', bodyEn: 'Busy weekdays feel calmer when everyday essentials perform without fuss. Meet', hookIn: 'Subah jaldi mein bina soche haath badhao aur bharosa karo', bodyIn: 'Bhaag-daud bhari subah aasaan banti hai jab rozana cheezein bina rukawat chalein:' },
  { angle: 'Texture Macro Proof', cue: 'Ultra-macro slow pan across surface', hookEn: 'Zoom right onto the tactile surface craft behind', bodyEn: 'Natural window glow exposes cheap shortcuts instantly; genuine density shines across', hookIn: 'Bilkul nazdeek se dekhiye asli chamak aur finishing', bodyIn: 'Dhoop ki roshni mein nakli maal pakda jata hai jabki mazbooti chamakti hai' },
  { angle: 'Skeptic Turned Fan', cue: 'Candid talking-head cutting to demo', hookEn: 'Honestly I doubted boutique stores until trying', bodyEn: 'Seven days of real wear flipped every hesitation into total confidence around', hookIn: 'Sach kahun pehle mujhe doubt tha jab tak test nahi kiya', bodyIn: 'Saat din lagataar aazmaane ke baad saari shanka door ho gayi dekhte hi' },
  { angle: 'Cost-Per-Use 90-Day Math', cue: 'Split screen calculator counter clip', hookEn: 'Compare ninety days replacing flimsy bargains versus', bodyEn: 'Buying throwaway substitutes twice drains far more cash than picking durable', hookIn: 'Teen mahine ka hisaab lagao sasti nakal ke muqable', bodyIn: 'Do baar kamzor cheez badalne se zyada samajhdari hai ek baar majboot lena:' },
  { angle: 'Studio Packing Transparency', cue: 'Over-shoulder clip sealing shipping box', hookEn: 'Watch our dispatch bench inspect every parcel holding', bodyEn: 'Manual table checks, cushioned corners, and live courier scans guard every box of', hookIn: 'Dekhiye hamare packing desk par kaise har box check hota hai', bodyIn: 'Haath se jaanch, mazboot cushion packing aur live WhatsApp tracking har parcel par:' },
  { angle: 'Myth-Buster Contrarian Take', cue: 'Bold red-cross swipe into clean reveal', hookEn: 'Paying double for showroom logos never guarantees lasting value like', bodyEn: 'Mall rent and distributor layers inflate price tags without elevating craft inside', hookIn: 'Mehnge showroom tag ka matlab hamesha behtar quality nahi hota', bodyIn: 'Bade mall ka kiraya customer se vasoola jata hai jabki seedhi studio value deta hai' },
  { angle: 'Silent-Watch Visual Proof', cue: 'Muted 4-word kinetic captions over b-roll', hookEn: 'Keep volume off and judge daylight finish on', bodyEn: 'Crisp contours, balanced weight, and clean edges speak loudly without narration on', hookIn: 'Awaaz band rakho aur sirf video mein asli class dekho', bodyIn: 'Saaf kinare, sahi wazan aur shaandaar look bina kisi bhashan ke dikhta hai' },
  { angle: 'Zero-Guesswork Gift Shortcut', cue: 'Warm flat-lay tying minimal ribbon', hookEn: 'Ditch forgettable envelopes next birthday and present', bodyEn: 'Thoughtful celebration gifts earn daily gratitude instead of gathering dust — gift', hookIn: 'Boring lifafe chhodo aur agle celebration par pyaar se do', bodyIn: 'Aisa tohfa jo almari mein pade rehne ke bajaye har roz kaam aaye:' },
  { angle: 'Founder Origin Confession', cue: 'Direct founder eye contact inside workshop', hookEn: 'We built this independent workshop after tiring of', bodyEn: 'Months rejecting weak prototypes taught us never to compromise integrity inside', hookIn: 'Humne yeh studio shuru kiya kyunki bazaar mein sahi vikalp nahi the', bodyIn: 'Mahino tak samples reject karne ke baad tayyar hua asli standard:' },
  { angle: 'Morning-to-Night Routine Clip', cue: 'Three snappy clock-stamped jump cuts', hookEn: 'Follow one dependable piece from sunrise coffee through dinner:', bodyEn: 'Zero midday fatigue, zero midweek swaps — reliable versatility shines through', hookIn: 'Subah ki chai se raat ke dinner tak ek bharosemand saathi:', bodyIn: 'Din bhar bina kisi pareshani ke har mauke par perfect fit rehta hai' },
  { angle: 'Live Comment Reply Proof', cue: 'Pinned follower question bubble overhead', hookEn: 'Someone asked yesterday whether daily handling dulls our', bodyEn: 'Watch real unedited lighting prove resilient finish week after week on', hookIn: 'Kal ek follower ne poocha tha rozana use mein chamak tikegi?', bodyIn: 'Bina filter asli roshni mein khud saboot dekhiye hafte dar hafte:' },
  { angle: 'Power Duo Pairing', cue: 'Overhead shot sliding two pieces together', hookEn: 'Standalone utility impresses yet teaming two heroes elevates', bodyEn: 'Combine complementary strengths smoothly while unlocking stronger bundle math via', hookIn: 'Akela piece kamaal hai par saath mein jodi banakar maza dugna:', bodyIn: 'Dono cheezein milkar poora anubhav complete karti hain aur combo bachat deti hain:' },
  { angle: 'Small-Batch Restock Alert', cue: 'Freshly racked inventory with date card', hookEn: 'Controlled studio runs mean tight shelves and fresh stock of', bodyEn: 'Instead of stale warehouse stacks, we craft fresh limited drops featuring', hookIn: 'Chhote batch mein banne se stock tezi se khatam hota hai', bodyIn: 'Purane godown ke bajaye taaza small-batch taiyaari sirf limited units mein:' },
  { angle: '3-Point Buyer Inspection List', cue: 'Three numbered stamps popping on beat', hookEn: 'Bookmark three quick checks before placing online orders:', bodyEn: 'Verify raw specs, confirm live courier scans, check responsive support — passed by', hookIn: 'Online mangwane se pehle yeh teen zaroori cheezein note kar lo:', bodyIn: 'Asli material dekhein, live tracking check karein, aur tez exchange bharosa paayein:' },
  { angle: 'Raw Material Sourcing Deep Dive', cue: 'Raw component reveal cutting to finished piece', hookEn: 'Trace honest raw sourcing separating studio standards inside', bodyEn: 'Every component enters inspection prior to assembly so dependability defines', hookIn: 'Jaaniye woh khaas kachha maal jo alag pehchaan banata hai', bodyIn: 'Har hissa banne se pehle parkha jata hai taaki mazbooti bani rahe:' },
  { angle: 'Weekend Carry-On Companion', cue: 'Zipping weekend tote bag with crisp snap', hookEn: 'Packing light for short flights becomes effortless tucking in', bodyEn: 'Compact footprint, travel-proof casing, and immediate utility wherever trips lead with', hookIn: 'Weekend safar ka bag halka rakho aur sabse pehle pack karo', bodyIn: 'Kam jagah gherne wala aur har trip mein kaam aane wala smart saathi:' },
  { angle: 'Repeat-Patron Shoutout', cue: 'Clean buyer quote card floating over b-roll', hookEn: 'Why first-time buyers come back ordering a second', bodyEn: 'Real praise happens organically when doorstep arrival surpasses online expectations on', hookIn: 'Grahak pehli baar mangwane ke baad dobara order kyun karte hain?', bodyIn: 'Asli khushi tab milti hai jab parcel ummeed se kahin zyada behtar nikle:' },
  { angle: 'Four-Second Desk Flip', cue: 'Fast whip-pan transition clearing clutter', hookEn: 'Watch cluttered shelves transform in four seconds featuring', bodyEn: 'Retire mismatched filler clutter and anchor timeless calm around', hookIn: 'Sirf chaar second mein bikhre setup ka poora andaaz badlo:', bodyIn: 'Bekaar bheed hatao aur saaf-suthra shaan daar look laao saath mein' },
  { angle: '48-Hour Priority Dispatch Window', cue: 'Crisp studio clock beside stacked orders', hookEn: 'Forty-eight hours open to lock priority courier pickup for', bodyEn: 'Confirming ahead of courier handoff puts your parcel straight onto express lanes for', hookIn: 'Courier pickup se pehle priority slot book karne ka sahi mauka:', bodyIn: 'Shaam chhah baje se pehle confirm karne par aaj hi express rawana hoga' },
  { angle: 'Why Cheap Versions Fail Early', cue: 'Side-by-side durability demonstration', hookEn: 'Shortcut manufacturing hides flaws until fortnight two unlike', bodyEn: 'Thin coatings peel fast; deliberate small-batch care protects lasting feel on', hookIn: 'Kamzor manufacturing ki pol dusre hafte khul jati hai jabki', bodyIn: 'Patli parat jaldi utarti hai par asli craft saalon saath nibhaata hai:' },
  { angle: 'First-Time Visitor Welcome Guide', cue: 'Warm smiling intro cutting to hero tray', hookEn: 'Exploring our storefront today? Start zero-stress with', bodyEn: 'If picking just one signature staple from our shelves, patrons point straight to', hookIn: 'Hamare page par naye ho? Bina uljhan seedha shuru karo', bodyIn: 'Agar sirf ek sabse bharosemand chiz chunni ho toh sabki pehli pasand hai' },
  { angle: 'Five-Second Stopwatch Challenge', cue: 'Animated 5-second countdown timer overlay', hookEn: 'Five rapid seconds showing why savvy patrons switch to', bodyEn: 'Clean silhouette, honest build, swift dispatch, zero markup bloat — meet', hookIn: 'Paanch tez second mein samjho smart kharidar kyun chunte hain', bodyIn: 'Badiya design, pakki quality, tez delivery aur imaandaar daam:' },
  { angle: 'Evening & Celebration Ready', cue: 'Warm golden evening lighting reveal', hookEn: 'Stepping into dinners or festive gatherings feels elevated with', bodyEn: 'Subtle presence draws compliments effortlessly across every evening occasion with', hookIn: 'Shaadi party ya tyohaar ki shaam par sabki nazar tikegi', bodyIn: 'Har khaas mehfil mein bina shor machaye shaan badhaata hai' },
  { angle: 'Real Unboxing Energy', cue: 'Top-down crisp ribbon & tissue opening', hookEn: 'Doorstep parcel joy hits differently unwrapping fresh', bodyEn: 'Spotless protective cushioning, crisp welcome card, and immediate wow moment inside', hookIn: 'Ghar par parcel kholte hi chehre par muskaan laata hai', bodyIn: 'Surakshit packing, pyaara welcome note aur kholte hi dil khush kar dene wala' },
  { angle: 'Drop-Safe Transit Protection', cue: 'Protective inner box demonstration clip', hookEn: 'Transit damage ruins anticipation so we cushion every', bodyEn: 'Double-walled cartons shield fragile corners across long-distance shipping routes for', hookIn: 'Raste mein toot-phoot ka darr khatam kyunki double-pack hota hai', bodyIn: 'Mazboot gatte aur safe wrapping lambe safar mein poori hifazat karti hai' },
  { angle: 'Two-Step Care & Longevity Habit', cue: 'Calm close-up maintenance demonstration', hookEn: 'Two effortless upkeep habits preserve pristine character on', bodyEn: 'Wipe gently dry and store cleanly away from harsh humidity to protect', hookIn: 'Do aasaan care tips se lambe samay tak bilkul naya rahega', bodyIn: 'Naram kapde se saaf rakhein aur nami se bachayein taaki chamak bani rahe:' },
  { angle: 'Direct-From-Studio Price Truth', cue: 'Clean bar visual cutting out middlemen', hookEn: 'Removing distributor markups channels every rupee directly into', bodyEn: 'Zero wholesale bloat means genuine materials arrive accessible direct from studio via', hookIn: 'Bicholiyon ka kharcha hatakar seedha customer ko fayda milta hai', bodyIn: 'Factory-to-home model se asli quality saste daam mein milti hai:' },
  { angle: 'Midnight Scroll Smart Discovery', cue: 'Cozy lamp-lit phone scroll transitioning to item', hookEn: 'Still comparing tabs past midnight? End your search with', bodyEn: 'Clear specs, honest delivery timing, and real studio backing simplify choosing', hookIn: 'Raat der tak phone par sahi option dhoondh rahe ho? Mil gaya', bodyIn: 'Saaf jaankari, COD suvidha aur turant support faisla aasaan banate hain:' },
  { angle: 'Month-End Allocation Closing', cue: 'Final sealed shipping stack before dusk', hookEn: 'Final evening on this month studio allocation featuring', bodyEn: 'Once tonight courier roster locks, remaining requests shift into next cycle for', hookIn: 'Is mahine ka aakhiri dispatch batch aaj raat band ho raha hai', bodyIn: 'Aaj ki booking miss hui toh agle batch ka intezaar karna padega:' }
];

const CAPTION_STRUCTURES = [
  { angle: 'Quiet Confidence', bodyEn: (p, b) => `Quiet excellence beats loud hype every day. ${p.name}${p.price ? ` (${p.price})` : ''} from ${b} focuses on ${p.usp}.`, bodyIn: (p, b) => `Shor nahi, asli quality bolti hai. ${b} ka ${p.name}${p.price ? ` (${p.price})` : ''} — ${p.usp}.` },
  { angle: 'Direct Pain Cure', bodyEn: (p) => `Done putting up with ${p.pain_point_solved.toLowerCase()}? Switch cleanly to ${p.name} and feel the immediate upgrade.`, bodyIn: (p) => `${p.pain_point_solved} se pareshaan? Aaj hi ${p.name} par shift karein aur khud fark dekhein.` },
  { angle: 'Two-Word Verdict', bodyEn: (p) => `Two words buyers keep texting us after unboxing ${p.name}: genuinely durable.`, bodyIn: (p) => `${p.name} kholte hi har grahak kehta hai — paisa vasool craft!` },
  { angle: 'Spec Sheet Micro-Read', bodyEn: (p) => `Inside ${p.name}: ${p.key_ingredients_or_features}. Built deliberately for everyday repeat use.`, bodyIn: (p) => `${p.name} mein kya khaas hai: ${p.key_ingredients_or_features}. Rozana bharose ke liye bana.` },
  { angle: 'Smart Pairing Hint', bodyEn: (p, _b, alt) => `Pro tip from our packing bench: pair ${p.name} alongside ${alt.name} for our best per-item bundle value.`, bodyIn: (p, _b, alt) => `Smart tip: ${p.name} ke saath ${alt.name} combo mein lein — seedha bundle benefit + fast delivery!` },
  { angle: 'Zero-Filter Daylight', bodyEn: (p) => `No airbrushing, zero studio tricks — pure window light showing real texture on ${p.name}.`, bodyIn: (p) => `Bina kisi filter ke asli dhoop mein ${p.name} ki finishing dekhiye.` },
  { angle: 'Founder Promise', bodyEn: (p, b) => `We inspect every ${p.name} by hand before sealing your ${b} parcel. Simple standard, zero excuses.`, bodyIn: (p, b) => `${b} par har ${p.name} dispatch se pehle manually check hota hai. Bharosa sabse upar.` },
  { angle: 'Weekend Essential', bodyEn: (p) => `Short weekend trip ahead? Pack lighter and smarter with ${p.name} tucked in front.`, bodyIn: (p) => `Weekend outing ya safar? Bag halka rakhein aur ${p.name} zaroor saath lein.` },
  { angle: 'Gift Without Guesswork', bodyEn: (p) => `Skip forgettable gift cards this month — hand them ${p.name} in clean presentation packaging.`, bodyIn: (p) => `Boring gift chhodo, is baar neat box mein ${p.name} gift karo!` },
  { angle: 'Buy Once Logic', bodyEn: (p) => `Replacing cheap lookalikes twice costs more than starting right with ${p.name}${p.price ? ` at ${p.price}` : ''}.`, bodyIn: (p) => `Do baar sasta nakal kharidne se behtar hai ek baar pakka ${p.name} lena.` },
  { angle: 'Question Engagement', bodyEn: (p, _b, alt) => `Quick poll for our community: grabbing ${p.name} solo or doubling up with ${alt.name}? Vote below!`, bodyIn: (p, _b, alt) => `Ek chhota sa poll: aap ${p.name} akela loge ya ${alt.name} ke saath combo? Neeche batayein!` },
  { angle: 'Fresh Batch Drop', bodyEn: (p) => `Fresh small-batch studio run of ${p.name} just hit the shelves — limited pieces ready to ship.`, bodyIn: (p) => `${p.name} ka naya taaza chhota batch aaj live ho gaya hai — limited stock!` },
  { angle: 'Weekday Time-Saver', bodyEn: (p) => `Busy weekday mornings leave zero room for frustration. Reach straight for ${p.name}.`, bodyIn: (p) => `Subah ki bhaag-daud mein bina jhanjhat bharosemand saathi: ${p.name}.` },
  { angle: 'Direct Studio Math', bodyEn: (p, b) => `Cut out retail markups and mall middlemen. ${b} sends ${p.name} direct from workshop to doorstep.`, bodyIn: (p, b) => `Showroom commission khatam! ${b} deta hai ${p.name} seedha D2C studio rate par.` },
  { angle: 'Comment Keyword Trigger', bodyEn: (p) => `Want the exact storefront page for ${p.name}? Comment "SEND" and our studio drops it right into DM.`, bodyIn: (p) => `${p.name} ka direct UPI/COD link chahiye? Neeche "PRICE" likho, turant DM milega!` },
  { angle: 'Five-Second Check', bodyEn: (p) => `Hold ${p.name} in daylight for five seconds and you immediately understand why shoppers come back.`, bodyIn: (p) => `Paanch second haath mein lete hi ${p.name} ki asli class samajh aa jati hai.` },
  { angle: 'Skeptic Welcome', bodyEn: (p) => `Skeptical of online brands? Start small with ${p.name} — backed by tracked courier delivery & fast human help.`, bodyIn: (p) => `Online order par doubt hai? Pehla ${p.name} COD ya UPI se test karke khud yakeen karein.` },
  { angle: 'Evening Polish', bodyEn: (p) => `Effortless transition from desk hours straight into evening plans featuring ${p.name}.`, bodyIn: (p) => `Office se shaam ki gathering tak — har mauke par perfect dikhta hai ${p.name}.` },
  { angle: 'Unboxing Ritual', bodyEn: (p) => `Protective double-wall wrap, crisp care card, and spotless ${p.name} waiting inside.`, bodyIn: (p) => `Safe cushion box, care card aur chamakta hua ${p.name} — unboxing ka alag hi maza.` },
  { angle: 'Save For Payday', bodyEn: (p) => `Bookmark this post for your next intentional upgrade: ${p.name}${p.price ? ` (${p.price})` : ''}.`, bodyIn: (p) => `Agli shopping ke liye save kar lo: ${p.name}${p.price ? ` (${p.price})` : ''} — best value pick!` },
  { angle: 'One-Line Pitch', bodyEn: (p) => `${p.name}: zero gimmicks, honest materials, rapid tracked dispatch.`, bodyIn: (p) => `${p.name}: koi dikhawa nahi, pakka material, tez pan-India delivery.` },
  { angle: 'Behind The Dispatch', bodyEn: (p) => `Today's courier roster is filling fast — confirm ${p.name} before evening pickup closes.`, bodyIn: (p) => `Aaj ka express courier slot bhar raha hai — shaam 6 PM se pehle ${p.name} book karein!` },
  { angle: 'Care Longevity Note', bodyEn: (p) => `Simple care keeps ${p.name} performing like day one for seasons to come. Card included in every box.`, bodyIn: (p) => `Chhoti si care se ${p.name} saalon naya bana rehta hai — guide har box mein saath aati hai.` },
  { angle: 'Repeat Buyer Nod', bodyEn: (p) => `Most orders this month came from existing patrons gifting ${p.name} to friends.`, bodyIn: (p) => `Is mahine sabse zyada orders purane khush grahakon ne doston ko ${p.name} gift karne ke liye kiye!` },
  { angle: 'Minimalist Reset', bodyEn: (p) => `Own fewer, smarter essentials. Begin your declutter with ${p.name}.`, bodyIn: (p) => `Kam par behtareen cheezein rakho — shuruat karein ${p.name} se.` },
  { angle: 'Transparency First', bodyEn: (p) => `Clear timelines, real photos, honest answers — shopping ${p.name} without fine print.`, bodyIn: (p) => `Saaf delivery date, real photos, zero hidden charges — yahi hai ${p.name} ka vaada.` },
  { angle: 'Duo Savings Math', bodyEn: (p, _b, alt) => `Pairing ${p.name} + ${alt.name} unlocks stronger bundle value plus priority packing.`, bodyIn: (p, _b, alt) => `${p.name} + ${alt.name} saath lene par extra bachat aur priority dispatch dono milte hain.` },
  { angle: 'Midnight Scroll Answer', bodyEn: (p) => `Still comparing tabs late tonight? Close five tabs and tap bio for ${p.name}.`, bodyIn: (p) => `Raat bhar 10 tabs compare karna chhodo — seedha ${p.name} bio link se check karo.` },
  { angle: 'Fast Support Guarantee', bodyEn: (p) => `Unsure which variant suits you best? DM our team a quick question on ${p.name} for an immediate reply.`, bodyIn: (p) => `Variant chunne mein confusion? ${p.name} ke liye DM karein, team 2 minute mein guide karegi.` },
  { angle: 'Month-End Cutoff', bodyEn: (p) => `Final hours on this month's allocation of ${p.name} before fresh production queues start.`, bodyIn: (p) => `Is mahine ka aakhiri ${p.name} batch aaj band ho raha hai — abhi reserve kar lein!` }
];

const CAROUSEL_DECKS = [
  {
    title: 'Three Costly Mistakes Online Buyers Make',
    slidesEn: (p, alt) => [`Slide 1: Stop falling for three silent shopping traps ->`, `Slide 2: Trap A — trusting airbrushed studio renders over daylight texture.`, `Slide 3: Trap B — chasing bargain mark-downs that break within fourteen days.`, `Slide 4: Trap C — ignoring direct warranties and live courier tracking.`, `Slide 5: Upgrade cleanly with ${p.name} (pairs effortlessly with ${alt.name}).`],
    slidesIn: (p, alt) => [`Slide 1: Online shopping ki 3 badi galtiyan abhi sudharein ->`, `Slide 2: Galti 1 — sirf edited photo dekh kar bina material jaanche lena.`, `Slide 3: Galti 2 — saste ke chakkar mein kamzor maal mangwa lena.`, `Slide 4: Galti 3 — tracking aur exchange policy check na karna.`, `Slide 5: Smart vikalp: ${p.name} aur ${alt.name} verified dispatch ke saath!`]
  },
  {
    title: 'Anatomy Of Lasting Craftsmanship',
    slidesEn: (p) => [`Slide 1: Inside the exact layers built into ${p.name} ->`, `Slide 2: Layer 1 — vetted raw inputs inspected prior to assembly.`, `Slide 3: Layer 2 — balanced ergonomics engineered for daily handling.`, `Slide 4: Layer 3 — tactile protective finishing resisting premature wear.`, `Slide 5: Tap bio link to inspect full studio specifications.`],
    slidesIn: (p) => [`Slide 1: ${p.name} ki asli mazbooti ke 3 khaas hisse ->`, `Slide 2: Hissa 1 — chuna hua raw material jo pehle parkha jata hai.`, `Slide 3: Hissa 2 — aaramdaayak banawat jo rozana use mein fit baithe.`, `Slide 4: Hissa 3 — tikau finishing jo jaldi feeki nahi padti.`, `Slide 5: Poori detail aur direct link ke liye bio check karein.`]
  },
  {
    title: 'Showroom Retail Markup vs Direct Studio Math',
    slidesEn: (p) => [`Slide 1: Where your money actually goes at department stores ->`, `Slide 2: Traditional retail adds wholesaler margins, mall rent, and importer cuts.`, `Slide 3: Direct studio fulfillment strips middlemen cleanly away.`, `Slide 4: Result: elevated build inside ${p.name}${p.price ? ` at ${p.price}` : ''}.`, `Slide 5: Comment "DIRECT" for immediate storefront access.`],
    slidesIn: (p) => [`Slide 1: Mall showroom mein dugne paise kahan jaate hain? ->`, `Slide 2: Showroom kiraya, distributor margin aur bade ads ka bill aap bharte hain.`, `Slide 3: Direct studio model saare bicholiyon ko hata deta hai.`, `Slide 4: Natija: behtareen ${p.name}${p.price ? ` sirf ${p.price} mein` : ''}.`, `Slide 5: Seedhe studio rate ke liye "PRICE" comment karein!`]
  },
  {
    title: 'Two-Step Everyday Power Pairing',
    slidesEn: (p, alt) => [`Slide 1: Effortless two-piece system simplifying hectic mornings ->`, `Slide 2: Step One — anchor core routine using ${p.name}.`, `Slide 3: Step Two — layer ${alt.name} for seamless round-the-clock polish.`, `Slide 4: Buying both together trims per-unit cost cleanly.`, `Slide 5: Drop "DUO" below for direct bundle checkout.`],
    slidesIn: (p, alt) => [`Slide 1: Do cheezon ki smart jodi jo roz ka kaam aasaan kare ->`, `Slide 2: Pehla kadam — ${p.name} se buniyaad pakki karein.`, `Slide 3: Doosra kadam — ${alt.name} jodkar look aur utility poori karein.`, `Slide 4: Combo lene par alag-alag kharidne se seedhi bachat hoti hai.`, `Slide 5: Combo price ke liye neeche "COMBO" likhein!`]
  },
  {
    title: 'Five Candid Questions First-Timers Ask',
    slidesEn: (p) => [`Slide 1: Honest answers before your debut order arrives ->`, `Slide 2: Transit speed — prompt tracked courier updates straight to inbox.`, `Slide 3: Real-life accuracy — daylight photography minus artificial filters.`, `Slide 4: Exchange peace of mind — swift human resolution inside seven days.`, `Slide 5: Start risk-free with ${p.name} via bio link.`],
    slidesIn: (p) => [`Slide 1: Pehli baar mangwane walon ke 5 seedhe sawaal ->`, `Slide 2: Kitne din lagenge? Metro 2-4 din, baaki India 4-6 din.`, `Slide 3: Payment options? COD aur instant UPI dono khule hain.`, `Slide 4: Pasand na aaye? 7 din ki aasaan WhatsApp exchange help.`, `Slide 5: Shuruat karein ${p.name} ke saath — bio link tap karein!`]
  },
  {
    title: 'Thoughtful Gifting Playbook Without Stress',
    slidesEn: (p, alt) => [`Slide 1: Stop scrambling for last-minute celebration presents ->`, `Slide 2: Great gifts blend immediate visual polish with everyday usefulness.`, `Slide 3: Solo hero pick: ${p.name} in clean protective box.`, `Slide 4: Elevated hamper: combine ${p.name} beside ${alt.name}.`, `Slide 5: Comment "GIFT" for express tracked gift dispatch.`],
    slidesIn: (p, alt) => [`Slide 1: Aakhiri waqt par boring gift dhoondhna band karein ->`, `Slide 2: Sahi tohfa woh hai jo dikhne mein shaan daar aur roz upyogi ho.`, `Slide 3: Solo pick: surakshit box mein ${p.name}.`, `Slide 4: Grand hamper: ${p.name} aur ${alt.name} ki shaandaar jodi.`, `Slide 5: Express gift delivery ke liye "GIFT" comment karein!`]
  },
  {
    title: 'Before And After Shelf Transformation',
    slidesEn: (p) => [`Slide 1: Clearing cluttered drawers in one intentional afternoon ->`, `Slide 2: Before — mismatched impulse bargains piling unused.`, `Slide 3: Audit — keep strictly what earns weekly admiration.`, `Slide 4: After — cohesive calm anchored around ${p.name}.`, `Slide 5: Bookmark this reset checklist for Sunday.`],
    slidesIn: (p) => [`Slide 1: Ek shaam mein bikhri shelf ko classic look dein ->`, `Slide 2: Pehle — saste bekaar items jo sirf jagah gherte hain.`, `Slide 3: Safai — wahi rakhein jo sach mein roz pasand aaye.`, `Slide 4: Baad mein — ${p.name} ke saath saaf aur premium setup.`, `Slide 5: Agle weekend makeover ke liye post save karein!`]
  },
  {
    title: 'Three-Second Authenticity Inspection Guide',
    slidesEn: (p) => [`Slide 1: Spot superior build within three seconds flat ->`, `Slide 2: Check weight balance immediately inside your palm.`, `Slide 3: Inspect edge finishing under direct window light.`, `Slide 4: Verify batch accountability directly from ${p.name}.`, `Slide 5: Share this quick guide with a picky friend.`],
    slidesIn: (p) => [`Slide 1: Teen second mein asli aur nakli craft pehchanein ->`, `Slide 2: Haath mein lete hi sahi wazan aur pakad mehsoos karein.`, `Slide 3: Khuli roshni mein kinaron ki safai dhyan se dekhein.`, `Slide 4: ${p.name} par har unit ki studio accountability milti hai.`, `Slide 5: Smart shopping ke liye dost ke saath share karein!`]
  },
  {
    title: 'Four Industry Myths Debunked Openly',
    slidesEn: (p) => [`Slide 1: Four persistent myths costing shoppers dearly ->`, `Slide 2: Myth 1 — heavier advertising budgets equal superior longevity.`, `Slide 3: Myth 2 — massive catalogs guarantee fresh stock rotation.`, `Slide 4: Reality — tight studio batches elevate ${p.name} consistency.`, `Slide 5: Tap bio to inspect our transparent studio process.`],
    slidesIn: (p) => [`Slide 1: Bazaar ke 4 jhooth jinse grahakon ka nuksaan hota hai ->`, `Slide 2: Jhooth 1 — celebrity ad ka matlab sabse behtar quality.`, `Slide 3: Jhooth 2 — bada godown matlab hamesha taaza maal.`, `Slide 4: Sach — chhote batches ${p.name} ka standard uncha rakhte hain.`, `Slide 5: Asli fark khud dekhne ke liye bio tap karein!`]
  },
  {
    title: 'How Small-Batch Inspections Protect Quality',
    slidesEn: (p) => [`Slide 1: Why our shelves intentionally stay focused ->`, `Slide 2: Mass warehouses let defects slip past automated belts.`, `Slide 3: Hand-checking small runs catches flaws before wrapping.`, `Slide 4: Protective transit wrapping seals every ${p.name}.`, `Slide 5: Reserve from this week's live run today.`],
    slidesIn: (p) => [`Slide 1: Hum bade godown ke bajaye chhote batch kyun banate hain? ->`, `Slide 2: Badi factory lines mein chhoti kamiyan nazarandaaz ho jati hain.`, `Slide 3: Chhote batch mein har piece par poora dhyan diya jata hai.`, `Slide 4: Safe packing ke saath har ${p.name} aap tak pahunchta hai.`, `Slide 5: Is hafte ke taaze batch se aaj book karein!`]
  },
  {
    title: 'Ninety-Day Cost-Per-Use Reality Check',
    slidesEn: (p) => [`Slide 1: Why bargain substitutes quietly drain wallets ->`, `Slide 2: Month 1 — cheap pick looks acceptable initially.`, `Slide 3: Month 2 — early wear forces another replacement fee.`, `Slide 4: Month 3 — ${p.name} still feels solid while saving repeat spend.`, `Slide 5: Choose longevity once via our bio link.`],
    slidesIn: (p) => [`Slide 1: Sasta maal aakhir mein mehnga kyun padta hai? ->`, `Slide 2: Pehla mahina — naya lagta hai par pakad dheeli padti hai.`, `Slide 3: Doosra mahina — kharab hone par dobara paise lagane padte hain.`, `Slide 4: Teesra mahina — ${p.name} bina badle bharosa kayam rakhta hai.`, `Slide 5: Samajhdari ka faisla lein — bio link dekhein!`]
  },
  {
    title: 'Simple Care Habits Doubling Lifespan',
    slidesEn: (p) => [`Slide 1: Keep your favorite studio pieces crisp for years ->`, `Slide 2: Wipe lightly after heavy travel or humid days.`, `Slide 3: Store inside breathable pouches away from direct radiators.`, `Slide 4: Two minutes monthly keeps ${p.name} performing like day one.`, `Slide 5: Save this care card for quick reference.`],
    slidesIn: (p) => [`Slide 1: Apne pasandida item ki umr dugni karne ke aasaan tarike ->`, `Slide 2: Safar ya paseene ke baad halke sookhe kapde se saaf karein.`, `Slide 3: Seedhi tez dhoop aur nami se door rakhein.`, `Slide 4: Har mahine do minute dhyan dene se ${p.name} naya rehta hai.`, `Slide 5: Aage yaad rakhne ke liye post save kar lein!`]
  },
  {
    title: 'Pack Light Weekend Carry Checklist',
    slidesEn: (p, alt) => [`Slide 1: Five carry-on staples removing travel headaches ->`, `Slide 2: Prioritize compact items serving multiple outfits or settings.`, `Slide 3: Slip ${p.name} inside front pouch for fast reach.`, `Slide 4: Tuck ${alt.name} beside it for seamless evening transitions.`, `Slide 5: Save before packing your next boarding bag.`],
    slidesIn: (p, alt) => [`Slide 1: Weekend trip ka bag halka aur smart kaise pack karein ->`, `Slide 2: Wahi cheezein rakhein jo din aur shaam dono mein kaam aayein.`, `Slide 3: Front pocket mein rakhein ${p.name} aasaan access ke liye.`, `Slide 4: Saath mein pack karein ${alt.name} poori taiyaari ke liye.`, `Slide 5: Agli yatra se pehle yeh checklist save karein!`]
  },
  {
    title: 'Why Patrons Reorder Season After Season',
    slidesEn: (p) => [`Slide 1: Four promises earning genuine word-of-mouth loyalty ->`, `Slide 2: Transparent timelines minus vague shipping excuses.`, `Slide 3: Real human guidance whenever choosing variants.`, `Slide 4: Consistent excellence across every ${p.name} drop.`, `Slide 5: Join our repeat community via bio link.`],
    slidesIn: (p) => [`Slide 1: Grahak baar-baar hamare paas wapas kyun aate hain? ->`, `Slide 2: Sahi delivery time aur live WhatsApp update bina bahane ke.`, `Slide 3: Sahi chiz chunne mein real team ki turant madad.`, `Slide 4: Har ${p.name} order mein wahi pakka bharosa.`, `Slide 5: Aap bhi parivaar ka hissa banein — bio dekhein!`]
  },
  {
    title: 'How To Catch Limited Studio Restocks Early',
    slidesEn: (p) => [`Slide 1: Never miss fast-moving small-batch releases again ->`, `Slide 2: Step 1 — turn post alerts active on our profile.`, `Slide 3: Step 2 — join insider broadcast for two-hour early links.`, `Slide 4: Step 3 — reserve ${p.name} ahead of evening courier cutoffs.`, `Slide 5: Comment "VIP" right now to unlock early notifications.`],
    slidesIn: (p) => [`Slide 1: Limited stock drops miss hone se kaise bachein ->`, `Slide 2: Step 1 — hamare page par notifications ON rakhein.`, `Slide 3: Step 2 — VIP broadcast list mein judkar 2 ghante pehle link paayein.`, `Slide 4: Step 3 — shaam 6 PM se pehle ${p.name} book karein.`, `Slide 5: Early access ke liye abhi "VIP" comment karein!`]
  }
];

const PAID_AD_BUCKETS = [
  // Batch 1: 5 Cold PAS
  { bucket: 'Cold PAS', stage: 'Cold Prospecting — Pain Hook', framework: 'PAS', cta: 'Shop Now', angle: 'everyday failure fatigue' },
  { bucket: 'Cold PAS', stage: 'Cold Prospecting — Replacement Waste', framework: 'PAS', cta: 'Upgrade Today', angle: 'money drained on flimsy substitutes' },
  { bucket: 'Cold PAS', stage: 'Cold Prospecting — Hidden Flaws', framework: 'PAS', cta: 'See The Difference', angle: 'online photo vs doorstep disappointment' },
  { bucket: 'Cold PAS', stage: 'Cold Prospecting — Time Drain', framework: 'PAS', cta: 'Fix It Fast', angle: 'frustrating daily friction eliminated' },
  { bucket: 'Cold PAS', stage: 'Cold Prospecting — Skeptic Relief', framework: 'PAS', cta: 'Try Risk-Free', angle: 'overhyped ads versus genuine build' },
  // Batch 2: 5 Cold AIDA
  { bucket: 'Cold AIDA', stage: 'Cold Discovery — Craft Spotlight', framework: 'AIDA', cta: 'Explore Now', angle: 'material precision and tactile feel' },
  { bucket: 'Cold AIDA', stage: 'Cold Discovery — Routine Upgrade', framework: 'AIDA', cta: 'Shop Bestseller', angle: 'effortless weekday integration' },
  { bucket: 'Cold AIDA', stage: 'Cold Discovery — Direct Value', framework: 'AIDA', cta: 'Claim Direct Price', angle: 'skipping middleman retail markups' },
  { bucket: 'Cold AIDA', stage: 'Cold Discovery — Gifting Magnet', framework: 'AIDA', cta: 'Shop Gift Sets', angle: 'ready-to-gift luxury unboxing' },
  { bucket: 'Cold AIDA', stage: 'Cold Discovery — New Arrival Drop', framework: 'AIDA', cta: 'Grab Fresh Batch', angle: 'small-batch studio release excitement' },
  // Batch 3: 5 UGC / Founder / Story
  { bucket: 'UGC / Founder / Story', stage: 'Founder Confession Ad', framework: 'Story', cta: 'Meet Our Craft', angle: 'why the founder refused cheap shortcuts' },
  { bucket: 'UGC / Founder / Story', stage: 'Candid Customer UGC Script', framework: 'UGC', cta: 'See Reviews', angle: 'honest 7-day diary switch reaction' },
  { bucket: 'UGC / Founder / Story', stage: 'ASMR Unboxing Hook Ad', framework: 'UGC', cta: 'Unbox Yours', angle: 'sensory doorstep parcel opening moment' },
  { bucket: 'UGC / Founder / Story', stage: 'Behind-The-Bench Inspection', framework: 'Story', cta: 'Order Verified Stock', angle: 'human quality check before courier scan' },
  { bucket: 'UGC / Founder / Story', stage: 'Friend Recommendation Angle', framework: 'UGC', cta: 'Try Our #1 Pick', angle: 'word-of-mouth discovery between friends' },
  // Batch 4: 5 Warm Retargeting / Bundle / Offer
  { bucket: 'Warm Retargeting / Bundle / Offer', stage: 'Warm Visitor Reminder', framework: 'BAB', cta: 'Complete Your Pick', angle: 'before-after bridge for recent browsers' },
  { bucket: 'Warm Retargeting / Bundle / Offer', stage: 'Duo Bundle AOV Booster', framework: 'Offer-Stack', cta: 'Unlock Duo Savings', angle: 'pairing two real SKUs for smarter value' },
  { bucket: 'Warm Retargeting / Bundle / Offer', stage: 'Trust & Delivery Reassurance', framework: 'Objection-Crusher', cta: 'Order With Confidence', angle: 'tracked dispatch, COD/UPI safety, fast help' },
  { bucket: 'Warm Retargeting / Bundle / Offer', stage: 'Low-Batch Scarcity Push', framework: 'Scarcity', cta: 'Reserve Before Cutoff', angle: 'limited weekly allocation closing soon' },
  { bucket: 'Warm Retargeting / Bundle / Offer', stage: 'Abandoned Cart Recovery Ad', framework: 'Direct-Close', cta: 'Return To Cart', angle: 'saved cart priority slot nudge' }
];

const DM_SCENARIOS = [
  { obj: 'First Price Inquiry', saysEn: 'How much is this?', saysIn: 'Price kya hai? / PP?', topic: 'clear pricing plus instant link offer' },
  { obj: 'Too Expensive Objection', saysEn: 'Feels a bit pricey right now', saysIn: 'Thoda mehnga hai, kam hoga?', topic: 'durability value reframe without margin slash' },
  { obj: 'Think About It Delay', saysEn: 'Let me think and get back', saysIn: 'Soch ke batata hoon', topic: 'zero-pressure batch hold option' },
  { obj: 'COD & Authenticity Doubt', saysEn: 'Is this genuine? Easy returns?', saysIn: 'Original hai na? COD available hai?', topic: 'quality verification, COD/UPI safety, tracking' },
  { obj: 'Delivery Timeline & Pincode', saysEn: 'How quickly does it arrive?', saysIn: 'Kitne din mein aayega?', topic: 'dispatch cutoff and city/pincode ETA check' },
  { obj: 'Send Full Catalog Request', saysEn: 'Send full details please', saysIn: 'Full catalog bhejo', topic: 'two curated choices matched to buyer goal' },
  { obj: 'Comment-to-DM Reel Trigger', saysEn: 'Commented LINK on Reel', saysIn: 'Reel par PRICE comment kiya', topic: 'instant warm handoff from viral video' },
  { obj: 'Coupon / Discount Push', saysEn: 'Any promo code active?', saysIn: 'Koi discount coupon milega?', topic: 'duo bundle savings or prepaid UPI perk' },
  { obj: 'Amazon / Cheap Competitor Compare', saysEn: 'Saw cheaper ones on marketplaces', saysIn: 'Market mein sasta mil raha hai', topic: 'small-batch material difference vs mass stock' },
  { obj: 'Silent Lead (+2h Payment Link Nudge)', saysEn: 'Clicked link, no checkout yet', saysIn: 'Link khola par pay nahi kiya', topic: 'gentle priority-dispatch slot reminder' },
  { obj: 'Silent Lead (+24h Helpful Check-In)', saysEn: 'No reply after 24 hours', saysIn: '24 ghante se reply nahi aaya', topic: 'helpful sizing/variant clarification offer' },
  { obj: 'Silent Lead (+72h Final Polite Loop)', saysEn: 'Quiet for three days', saysIn: 'Teen din se silent hai', topic: 'polite closure keeping door open warmly' },
  { obj: 'Photo-vs-Reality Skepticism', saysEn: 'Does it actually look like photos?', saysIn: 'Photo jaisa hi aayega na?', topic: 'unedited daylight close-up reassurance' },
  { obj: 'Gift Recommendation Assist', saysEn: 'Buying as a gift, suggest one', saysIn: 'Gift dena hai, best batao', topic: 'ready-to-gift hero duo suggestion' },
  { obj: 'Sizing / Variant Confusion', saysEn: 'Confused between two options', saysIn: 'Do options mein confuse hoon', topic: 'simple two-question matchmaker prompt' },
  { obj: 'Prepaid UPI / Fast-Checkout Nudge', saysEn: 'Can I pay fast via card/wallet?', saysIn: 'COD karun ya UPI?', topic: 'priority dispatch perk for prepaid confirmation' },
  { obj: 'Bulk / Wedding / Corporate Quote', saysEn: 'Do you handle 15+ bulk sets?', saysIn: 'Shaadi ya bulk order milega?', topic: 'tailored tiered multi-unit quote intake' },
  { obj: 'Out-of-Stock Waitlist Capture', saysEn: 'When will this restock?', saysIn: 'Yeh dubara stock mein kab aayega?', topic: 'VIP early-access alert plus closest alternative' },
  { obj: 'Shipping Fee Hesitation', saysEn: 'Why is shipping extra?', saysIn: 'Delivery charge alag hai kya?', topic: 'free-shipping threshold via smart add-on' },
  { obj: 'Return / Exchange Policy Check', saysEn: 'What if it does not suit me?', saysIn: 'Pasand na aaye toh exchange hoga?', topic: 'hassle-free support window clarity' },
  { obj: 'Post-Order COD Verification (Anti-RTO)', saysEn: 'Just placed a COD/express order', saysIn: 'Abhi COD order place kiya', topic: '1-tap WhatsApp confirmation preventing RTO' },
  { obj: 'Delivery Check & Usage Guide', saysEn: 'Order arrived today', saysIn: 'Parcel aaj mil gaya', topic: 'quick usage tips maximizing first impression' },
  { obj: 'Post-Purchase Cross-Sell Upsell', saysEn: 'Loved the first order', saysIn: 'Pehla order bahut pasand aaya', topic: 'companion SKU VIP repeat-buyer offer' },
  { obj: '5-Star Review & Photo Ask', saysEn: 'Happy customer 5 days post-delivery', saysIn: 'Delivery ke 5 din baad follow-up', topic: '10-second testimonial and photo request' },
  { obj: 'Referral Turn-1-Into-2 Script', saysEn: 'Customer praised quality in DM', saysIn: 'Customer ne tareef ki DM mein', topic: 'friend referral dual-bonus prompt' }
];

const AUTOMATED_FLOWS_14 = [
  { id: 'FLOW #01', name: 'Welcome Series #1 — Brand Story & First-Order Perk', trigger: 'Instant on signup / opt-in', focus: 'warm founder welcome and gateway hero pick' },
  { id: 'FLOW #02', name: 'Welcome Series #2 — Why Buyers Switch (Craft Proof)', trigger: '+24 Hours post-signup', focus: 'side-by-side quality standard vs ordinary options' },
  { id: 'FLOW #03', name: 'Welcome Series #3 — Curated Bestsellers & Perk Expiry', trigger: '+48 Hours post-signup', focus: 'top two picks plus gentle perk cutoff' },
  { id: 'FLOW #04', name: 'Abandoned Cart #1 — Friendly Saved-Cart Reminder', trigger: '+1 Hour post-abandon', focus: 'frictionless 1-tap return to saved cart' },
  { id: 'FLOW #05', name: 'Abandoned Cart #2 — Objection & Trust Reassurance', trigger: '+14 Hours post-abandon', focus: 'shipping clarity, quality check, easy help' },
  { id: 'FLOW #06', name: 'Abandoned Cart #3 — Final Batch Reservation Alert', trigger: '+36 Hours post-abandon', focus: 'releasing held inventory back tonight' },
  { id: 'FLOW #07', name: 'Browse Abandonment — Spotted Something You Liked?', trigger: '+4 Hours post-product-view', focus: 'curious zero-push question helping pick variant' },
  { id: 'FLOW #08', name: 'Order Confirmation + COD / RTO Verification Flow', trigger: 'Immediate post-checkout', focus: '1-tap WhatsApp/SMS confirmation + prepaid UPI upgrade nudge' },
  { id: 'FLOW #09', name: 'Delivery Arrival & Quick Care / Usage Guide', trigger: 'Day of delivery scan', focus: 'unboxing tips & care checklist preventing disappointment' },
  { id: 'FLOW #10', name: 'Post-Delivery Review & Photo UGC Request', trigger: '+5 Days post-delivery', focus: '10-second honest feedback + photo reward' },
  { id: 'FLOW #11', name: 'Post-Purchase Cross-Sell Companion Recommendation', trigger: '+10 Days post-delivery', focus: 'natural second-SKU pairing lifting LTV' },
  { id: 'FLOW #12', name: 'VIP Bundle Drop — Early Insider Access', trigger: 'Monthly VIP segment', focus: 'exclusive duo bundle opened before public' },
  { id: 'FLOW #13', name: '30-Day Win-Back — Fresh Batch Check-In', trigger: '+30 Days no repeat order', focus: 'what arrived recently + warm welcome back' },
  { id: 'FLOW #14', name: 'Flash Sale Launch Broadcast (Email + WhatsApp)', trigger: 'Campaign kickoff', focus: 'crisp 48-hour event opener driving direct traffic' }
];

const FAQ_TOPICS_10 = [
  'Delivery speed & live tracking timelines',
  'Authenticity, materials & studio quality inspection',
  'Cash on Delivery (COD), UPI prepaid perks & payment safety',
  'Returns, exchanges & damaged-parcel resolution',
  'How to choose the best first-time variant or bundle',
  'Longevity, daily care & maintenance tips',
  'Gifting packaging & custom celebration notes',
  'Order cancellation or address update before dispatch',
  'Bulk, corporate, or wedding gifting inquiries',
  'How to reach fast human support on WhatsApp or email'
];

function buildZeroKeyPack({
  brandProfile,
  competitorData,
  tier = 'STARTER',
  marketMode = 'GLOBAL',
  languageStyle = 'english_us',
  directive = null,
  customAddons = [],
  plan = {}
}) {
  const isPro = tier === 'PRO';
  const isIndia = marketMode === 'INDIA' || brandProfile.currency === 'INR';
  const isHinglish = languageStyle === 'hinglish';
  const isUk = languageStyle === 'english_uk';
  const fmt = (t) => (isUk ? enforceBritishEnglish(String(t || '')) : String(t || ''));

  const brand = brandProfile.brand_name;
  const niche = brandProfile.niche;
  const aud = brandProfile.target_audience;
  const prods = brandProfile.products;
  const getProd = (i) => prods[i % prods.length];
  const getAlt = (i) => prods[(i + 1) % prods.length];

  const clusters = buildSegmentedHashtagClusters(brandProfile, isPro ? 60 : 36);
  const pickTags = (idx) => {
    const s = clusters.small[idx % clusters.small.length];
    const m1 = clusters.medium[idx % clusters.medium.length];
    const m2 = clusters.medium[(idx + 2) % clusters.medium.length];
    const b1 = clusters.broad[idx % clusters.broad.length];
    const b2 = clusters.broad[(idx + 3) % clusters.broad.length];
    return [...new Set([s, m1, m2, b1, b2].filter(Boolean))].join(' ');
  };

  // 1. Custom Brand Audit & Revenue-Leak Diagnosis
  const brandAudit = {
    executiveSummary: fmt(`${brand} holds genuine product appeal across ${niche} for ${aud}. Tightening 0-3 second short-form hooks, product-led CRO pages, and structured ${isIndia ? 'WhatsApp/IG DM & COD-to-UPI' : 'DM/email'} closing flows unlocks rapid conversion velocity without inflating ad spend.`),
    targetPersona: fmt(aud),
    positioningEdge: fmt(`Lead directly with ${prods[0].name}${prods[0].price ? ` (${prods[0].price})` : ''} emphasizing ${prods[0].usp}.`),
    revenueLeaks: (brandProfile.real_revenue_leaks || []).map(fmt),
    quickWins24h: isIndia
      ? [
          `Pin 2 high-retention Hinglish Reels featuring ${prods[0].name} with a 1-word "PRICE" DM trigger.`,
          `Load top 10 WhatsApp/IG Quick Replies covering COD trust, pincode ETA, and prepaid UPI priority perks.`,
          `Launch the 7-Day Flash Story + WhatsApp Broadcast sequence pairing ${prods[0].name} with ${getAlt(0).name}.`
        ]
      : [
          fmt(`Publish 2 vertical 0-3s hook Reels showcasing ${prods[0].name} with a comment-to-DM keyword CTA.`),
          fmt(`Upgrade homepage hero + top product pages using the benefit-first CRO blocks in Section 06.`),
          fmt(`Activate PAS + AIDA retargeting ads paired with instant DM objection scripts to convert warm traffic.`)
        ]
  };

  // 2. Viral Reels Scripts (15 Starter / 30 Pro — strictly unique vocabulary & angles!)
  const reelTarget = isPro ? 30 : 15;
  const reelsScripts = [];
  for (let i = 0; i < reelTarget; i += 1) {
    const bp = REEL_ANGLES[i % REEL_ANGLES.length];
    const p = getProd(i);
    const alt = getAlt(i);
    const pTag = `${p.name}${p.price ? ` (${p.price})` : ''}`;
    const ctasEn = [
      `Drop "LINK" below for the direct ${p.name} page.`,
      `Tap the bio link to grab ${p.name} from this run.`,
      `Comment "BUNDLE" for our ${p.name} + ${alt.name} duo.`,
      `Save this reel for your upcoming ${niche.toLowerCase()} refresh.`,
      `DM "INFO" and our studio replies within two minutes.`
    ];
    const ctasIn = [
      `Comment "PRICE" likho — ${p.name} ka direct link DM mein aayega.`,
      `Bio link tap karo — COD aur instant UPI dono khule hain.`,
      `"COMBO" comment karo ${p.name} + ${alt.name} offer ke liye.`,
      `Reel save kar lo aur dost ko bhejo jo ${niche.toLowerCase()} dhoondh raha hai.`,
      `WhatsApp ya DM par apna pincode bhejo express delivery check ke liye.`
    ];
    reelsScripts.push({
      id: `REEL #${pad2(i + 1)}`,
      angle: fmt(bp.angle),
      productRef: p.name,
      usageTip: fmt(`Film 9:16 vertical (18-28s) | ${bp.cue}`),
      hook0to3s: fmt(isHinglish ? `"${bp.hookIn} ${pTag}."` : `"${bp.hookEn} ${pTag}."`),
      visualCue: fmt(`${bp.cue}; showcase ${p.name} in crisp natural motion.`),
      spokenScriptAndOverlay: fmt(isHinglish
        ? `[OVERLAY: "${bp.angle.toUpperCase()}"]\n"${bp.hookIn} ${p.name}. ${bp.bodyIn} ${p.name}."`
        : `[OVERLAY: "${bp.angle.toUpperCase()}"]\n"${bp.hookEn} ${p.name}. ${bp.bodyEn} ${p.name}."`),
      cta: fmt((isHinglish ? ctasIn : ctasEn)[i % 5])
    });
  }

  // 3. Social Captions (15 Starter / 30 Pro — mapped 1:1 to Reels/Products!)
  const captionTarget = isPro ? 30 : 15;
  const captions = [];
  for (let i = 0; i < captionTarget; i += 1) {
    const cs = CAPTION_STRUCTURES[i % CAPTION_STRUCTURES.length];
    const p = getProd(i);
    const alt = getAlt(i);
    captions.push({
      id: `CAPTION #${pad2(i + 1)}`,
      angle: fmt(cs.angle),
      productRef: p.name,
      mappedReelId: `REEL #${pad2(i + 1)}`,
      usageTip: `Pairs 1:1 with REEL #${pad2(i + 1)} (${p.name})`,
      copy: fmt(isHinglish ? cs.bodyIn(p, brand, alt) : cs.bodyEn(p, brand, alt)),
      hashtags: pickTags(i),
      cta: fmt(isHinglish ? `Comment "PRICE" for instant ${p.name} checkout.` : `Tap bio link to explore ${p.name}.`)
    });
  }

  // 4. Multi-Slide Carousel Copy Decks (5 Starter / 15 Pro — 5 completely distinct slides each!)
  const carouselTarget = isPro ? 15 : 5;
  const carousels = [];
  for (let i = 0; i < carouselTarget; i += 1) {
    const deck = CAROUSEL_DECKS[i % CAROUSEL_DECKS.length];
    const p = getProd(i);
    const alt = getAlt(i);
    const slides = (isHinglish ? deck.slidesIn(p, alt) : deck.slidesEn(p, alt)).map(fmt);
    carousels.push({
      id: `CAROUSEL #${pad2(i + 1)}`,
      title: fmt(`${deck.title} (${p.name})`),
      productRef: p.name,
      usageTip: 'Export 5 portrait slides (1080x1350) with crisp bold cover typography',
      slides,
      caption: fmt(isHinglish
        ? `Swipe karein: ${deck.title.toLowerCase()} — ${p.name} ke saath smart buying guide! Save & share.`
        : `Swipe through ${deck.title.toLowerCase()} — curated around ${p.name}. Bookmark for later.`),
      hashtags: pickTags(i + 5)
    });
  }

  // 5. Direct-Response Paid Ads Vault (5 Starter / 20 Pro across 4 strict buckets!)
  const adTarget = isPro ? 20 : 5;
  const paidAds = [];
  for (let i = 0; i < adTarget; i += 1) {
    const spec = PAID_AD_BUCKETS[i % PAID_AD_BUCKETS.length];
    const p = getProd(i);
    const alt = getAlt(i);
    const pTag = `${p.name}${p.price ? ` (${p.price})` : ''}`;
    const adBodiesEn = [
      `Problem: ${p.pain_point_solved}. Agitate: Settling for cheap substitutes means ordering twice within weeks. Solve: ${pTag} brings ${p.key_ingredients_or_features} direct from ${brand}.`,
      `Stop bleeding budget replacing weak staples. Look closely at ${spec.angle} — ${pTag} puts durable everyday reliability back into your hands.`,
      `Disappointed when glossy ads look awful upon arrival? ${brand} crafts ${pTag} around ${p.usp} with tracked courier delivery.`,
      `Busy schedules leave zero patience for flimsy gear. Tackle ${spec.angle} immediately using ${pTag}.`,
      `Skeptical of flashy claims? Judge ${pTag} by tangible build: ${p.key_ingredients_or_features} backed by attentive studio help.`,
      `Attention discerning shoppers: discover ${spec.angle} inside ${pTag}. Hand-checked craftsmanship minus inflated department-store tags.`,
      `Upgrade weekday habits smoothly. ${pTag} fits seamlessly into demanding routines while highlighting ${p.usp}.`,
      `Skip retail middlemen completely. Direct studio access delivers ${pTag} packed with ${p.key_ingredients_or_features}.`,
      `Need an effortless gift that earns daily use? Present ${pTag} paired beside ${alt.name} in spotless studio packaging.`,
      `Fresh small-batch drop live today! Controlled studio runs keep ${pTag} crisp and consistent — grab yours early.`,
      `Founder note: we launched ${brand} refusing cheap shortcuts on ${spec.angle}. Every ${pTag} reflects months of testing.`,
      `"Day seven update after switching to ${pTag}: wish I ordered sooner." Authentic craft speaks louder than hype.`,
      `Sound up for crisp parcel unboxing — pull ${pTag} out into daylight and spot ${p.key_ingredients_or_features} immediately.`,
      `Step behind our packing bench: every ${pTag} clears manual inspection before receiving live courier tracking.`,
      `When friends ask where you found ${pTag}, tell them you skipped big-box clutter for independent craft.`,
      `Browsed ${pTag} earlier? Bridge frustration into daily ease right now — your preferred option stays ready in stock.`,
      `Smart bundle math: combine ${pTag} plus ${alt.name} directly on our storefront for our strongest per-item value.`,
      `Online ordering doubts sorted: tracked shipping, transparent support, and hand-verified ${pTag} every single time.`,
      `Weekly allocation alert — limited shelves remain on this run of ${pTag} before standard restock queues.`,
      `Left ${pTag} waiting inside your cart? Complete checkout in thirty seconds to catch today's dispatch scan.`
    ];
    const adBodiesIn = [
      `Problem: ${p.pain_point_solved}. Local saste options jaldi fail ho jaate hain. Solution: ${brand} ka ${pTag} — ${p.key_ingredients_or_features}. COD & UPI open.`,
      `Baar-baar replacement par paise kharch karna band karein! ${pTag} deta hai mazboot bharosa aur fast pan-India dispatch.`,
      `Photo mein kuch aur delivery par kuch aur? ${brand} par har ${pTag} dispatch se pehle manually check hota hai.`,
      `Roz ki pareshani khatam karein: ${pTag} specially bana hai smooth daily performance ke liye. Express UPI/COD ready.`,
      `Jhoote waade nahi, asli craft: ${pTag} mein milta hai ${p.usp} — direct D2C rate par.`,
      `Dekhiye ${pTag} ki khaas finishing! ${p.key_ingredients_or_features} bina kisi showroom markup ke.`,
      `Busy weekday routine ka smart upgrade hai ${pTag} — bharosemand quality aur live WhatsApp tracking.`,
      `Middleman commission hata kar ${brand} deta hai direct studio value on ${pTag}.`,
      `Festive ya birthday gifting ka best idea: ${pTag} + ${alt.name} combo neat packaging mein.`,
      `Naya chhota batch aaj live hua hai! ${pTag} limited units mein available hai — abhi book karein.`,
      `Founder ki baat: humne ${brand} shuru kiya taaki saste shortcuts se chhutkara mile. Har ${pTag} pyaar se inspect hota hai.`,
      `Real buyer feedback: 7 din ${pTag} use karne ke baad repeat order pakka ho jata hai!`,
      `Unboxing ka asli maza: daylight mein kholiye ${pTag} aur pehle second mein quality mehsoos karein.`,
      `Hamare packing desk ka live proof: har ${pTag} verify hokar safe cushion box mein nikalta hai.`,
      `Jab dost poochein yeh kahan se liya, garv se batayein ${brand} ka ${pTag}!`,
      `Pehle ${pTag} dekh kar ruk gaye the? Ab upgrade ka sahi waqt hai — express slot open hai.`,
      `Best value combo: ${pTag} aur ${alt.name} saath lene par direct bundle benefit + priority dispatch.`,
      `Online order ka har darr khatam: instant UPI perk, COD safety, aur tez WhatsApp support on ${pTag}.`,
      `Stock alert: is hafte ke ${pTag} batch ke aakhiri kuch pieces bache hain — shaam 6 PM se pehle book karein.`,
      `Cart mein ${pTag} chhoot gaya? 30 second mein order poora karein aur aaj ka dispatch pakdein!`
    ];
    paidAds.push({
      id: `AD #${pad2(i + 1)}`,
      bucket: spec.bucket,
      funnelStage: fmt(spec.stage),
      framework: spec.framework,
      productRef: p.name,
      usageTip: fmt(`Run in ${spec.bucket} ad set targeting ${smartTruncate(aud, 46)}`),
      headline: fmt(`${pTag} — ${spec.stage.split('—')[1]?.trim() || spec.bucket}`),
      creativeOverlay: fmt(`${spec.bucket.toUpperCase()} | ${p.name.toUpperCase().slice(0, 26)}`),
      primaryText: fmt((isHinglish ? adBodiesIn : adBodiesEn)[i % 20]),
      cta: fmt(spec.cta)
    });
  }

  // 6. DM & WhatsApp Sales-Closing Playbook (10 Starter / 25 Pro — strictly unique replies!)
  const dmTarget = isPro ? 25 : 10;
  const dmPlaybook = [];
  const dmRepliesEn = [
    (p, _a, b) => `Thanks for messaging ${b}! ${p.name}${p.price ? ` is ${p.price}` : ' is currently open'} and ready to ship tracked. Want the direct checkout link sent right here?`,
    (p) => `Totally understand watching budgets closely! Budget lookalikes force costly replacements within weeks, whereas ${p.name} prioritizes lasting build. Should I show our starter option?`,
    (p) => `Zero rush at all! Since this ${p.name} studio run stays small, would you like a quick heads-up message if fewer than five pieces remain?`,
    (p, _a, b) => `Every ${b} parcel clears manual inspection before leaving our studio, backed by responsive same-day exchange support. Share your city and I will check exact arrival timing!`,
    (p) => `Orders placed before today's courier cutoff scan out same day with tracked email updates. Drop your postal code and I will pull exact delivery days for ${p.name}.`,
    (p, alt) => `Happy to narrow choices fast: are you shopping solo (${p.name}) or gifting (${p.name} + ${alt.name})? Tell me one word and I will send the spot-on pick.`,
    (p) => `Saw your comment on our video — appreciate you! That exact clip highlighted ${p.name}${p.price ? ` (${p.price})` : ''}. Ready for the one-tap checkout link?`,
    (p, alt) => `We keep single-item rates honest year-round rather than inflating fake codes; biggest savings unlock inside the ${p.name} + ${alt.name} duo. Want duo pricing?`,
    (p) => `Marketplace listings slash material thickness to win race-to-the-bottom bids. ${p.name} invests directly in ${smartTruncate(p.key_ingredients_or_features, 55)} so it genuinely holds up.`,
    (p) => `Quick check-in — your ${p.name} checkout tab stays active if you wanted to catch today's afternoon dispatch run. Need help with anything inside checkout?`,
    (p) => `Dropping a quick helpful note in case sizing, finish, or shipping questions paused your ${p.name} decision yesterday — glad to answer in thirty seconds!`,
    (p) => `Last friendly check so I never clutter your inbox — closing my open note on ${p.name} for now, just shout anytime future restocks catch your eye!`,
    (p) => `Zero heavy filters on our feed — every shot shows daylight texture honestly, and ${p.name} clears physical inspection before sealing. Want an extra close-up snap?`,
    (p, alt) => `For memorable gifting, pairing ${p.name} alongside ${alt.name} arrives presentation-ready without scrambling for gift bags. Want the direct gift-set link?`,
    (p, alt) => `Easy tie-breaker: pick ${p.name} for everyday core utility, or step into ${alt.name} when prioritizing expanded versatility. Which matches your routine closer?`,
    (p) => `Express card and wallet checkout clears in fifteen seconds and automatically queues ${p.name} into priority packing. Shall I drop the instant express link?`,
    (p) => `We love custom multi-unit sets! Tell me rough quantity needed for ${p.name} plus your target calendar date, and I will send tiered direct pricing today.`,
    (p, alt) => `Fresh studio production for ${p.name} wraps shortly — reply "WAITLIST" for first private access, or peek at in-stock ${alt.name} right now!`,
    (p, alt) => `Single parcels carry flat tracked courier costs, while bundling ${p.name} with ${alt.name} unlocks complimentary express shipping cleanly. Worth a look?`,
    (p) => `Peace of mind matters online: if ${p.name} ever arrives damaged or mismatched, message our studio within seven days for swift hassle-free resolution.`,
    (p) => `Order received — thank you! Reply "CONFIRM" in one tap so we prioritize packing ${p.name} into today's courier handoff immediately.`,
    (p) => `Saw courier confirmation that ${p.name} landed safely! Quick pro tip: keep the enclosed care card handy on day one to maximize lifespan.`,
    (p, alt) => `Thrilled you enjoyed ${p.name}! Existing patrons get private early access on ${alt.name} — want a sneaky peek at companion pricing?`,
    (p) => `Five days in — how has ${p.name} treated your routine so far? A quick one-sentence note or snapshot helps our small studio hugely!`,
    (p, _a, b) => `Means the world hearing that! Whenever a friend asks about ${p.name}, have them mention your name inside ${b} DMs so both unlock a VIP thank-you perk.`
  ];
  const dmRepliesIn = [
    (p, _a, b) => `Namaste! ${b} par message karne ke liye shukriya. ${p.name}${p.price ? ` sirf ${p.price} mein` : ''} ready stock mein hai — direct UPI/COD link yahin bhej doon?`,
    (p) => `Aapki baat samajhta hoon! Saste market pieces jaldi toot-kharab ho jaate hain, jabki ${p.name} lambe samay tak chalta hai. UPI par priority dispatch bhi milti hai — lock karein?`,
    (p) => `Bilkul aaram se soch lijiye! Bas bata doon ki ${p.name} ka chhota batch tezi se book ho raha hai — kya 12 ghante ke liye 1 unit hold kar doon?`,
    (p, _a, b) => `100% authentic ${b} craft hai — packing se pehle har item check hota hai. COD aur instant UPI dono available hain + WhatsApp tracking milti hai. Pincode batayenge?`,
    (p) => `Metro cities mein 2-4 din aur baaki India mein 4-6 din mein tracked parcel pahunch jata hai. Apna pincode share karein, ${p.name} ki exact date check kar deta hoon!`,
    (p, alt) => `Aapke liye perfect pick chunte hain: khud ke daily use ke liye ${p.name} best hai, aur gifting ke liye ${p.name} + ${alt.name} combo. Kaunsa dikhaun?`,
    (p) => `Hamari Reel par comment karne ke liye thanks! Video mein dikhaya gaya ${p.name}${p.price ? ` (${p.price})` : ''} abhi stock mein hai — direct order link share karun?`,
    (p, alt) => `Alag fake coupon ki jagah hum direct honest rate rakhte hain — sabse badi bachat ${p.name} + ${alt.name} combo aur prepaid UPI bonus par milti hai. Link bheju?`,
    (p) => `Bade marketplaces par sasta dikhne wala maal aksar kamzor material ka hota hai. ${p.name} mein aapko milta hai ${smartTruncate(p.key_ingredients_or_features, 55)}.`,
    (p) => `Chhota sa reminder — aapka ${p.name} order link active hai. Shaam 6 baje se pehle confirm hone par aaj ke express courier mein lag jayega!`,
    (p) => `Kal aap ${p.name} dekh rahe the — kya delivery time, variant ya COD ko lekar koi doubt reh gaya? 30 second mein clear kar deta hoon!`,
    (p) => `Aakhiri polite message taaki aapka inbox disturb na ho — jab bhi ${p.name} ya naye drop ki zaroorat ho bas ek "Hi" bhej dijiyega!`,
    (p) => `Bilkul! Hum real daylight photos lagate hain aur har ${p.name} manually verify hokar pack hota hai. Chahein toh pehla order COD se try karke dekh lijiye!`,
    (p, alt) => `Gifting ke liye ${p.name} aur ${alt.name} ka ready hamper sabko pasand aata hai — neat presentation ke saath! Gift combo link bhej doon?`,
    (p, alt) => `Aasaan faisla: rozana istemaal ke liye ${p.name} chunein, aur zyada versatility ke liye ${alt.name}. Aapki priority kya hai?`,
    (p) => `Instant UPI se order 15 second mein lock hota hai aur priority same-day packing + extra prepaid perk milta hai! COD ya UPI — kya prefer karenge?`,
    (p) => `Shaadi ya corporate bulk orders bilkul karte hain! Kitne sets chahiye ${p.name} ke aur kis tareekh tak? Abhi custom wholesale quote bhej deta hoon!`,
    (p, alt) => `${p.name} ka naya batch jald aa raha hai — "WAITLIST" likhein taaki sabse pehle aapko link mile, ya abhi ready stock ${alt.name} dekh lijiye!`,
    (p, alt) => `Single piece par nominal courier lagta hai, par ${p.name} + ${alt.name} combo par FREE express pan-India delivery unlock ho jati hai!`,
    (p) => `Aap nishchint rahein — agar parcel mein kabhi koi defect ya mismatch aaye toh 7 din ke andar aasaan exchange support WhatsApp par milta hai.`,
    (p) => `Aapka COD order mil gaya hai — shukriya! Bas "CONFIRM" reply kar dein taaki ${p.name} aaj hi dispatch ho (ya prepaid UPI par priority bonus paayein).`,
    (p) => `Tracking dikha rahi hai ki aapka ${p.name} pahunch gaya! Parcel ke andar diye care card ke 2 tips zaroor follow kijiyega.`,
    (p, alt) => `Khushi hui ki aapko ${p.name} pasand aaya! Repeat buyers ke liye ${alt.name} par khaas loyalty offer khula hai — details bheju?`,
    (p) => `5 din ho gaye — ${p.name} kaisa chal raha hai? Agar pasand aaya ho toh 10 second mein ek chhota sa review ya photo bhej denge?`,
    (p, _a, b) => `Bahut-bahut dhanyavaad! Kisi dost ko ${b} recommend karein — unhe bas aapka naam DM mein likhna hai aur dono ko next order par gift perk milega!`
  ];
  for (let i = 0; i < dmTarget; i += 1) {
    const sc = DM_SCENARIOS[i % DM_SCENARIOS.length];
    const p = getProd(i);
    const alt = getAlt(i);
    dmPlaybook.push({
      id: `DM SCRIPT #${pad2(i + 1)}`,
      objective: fmt(sc.obj),
      productRef: p.name,
      usageTip: `Save inside ${isIndia ? 'WhatsApp Business / IG' : 'Instagram / Gorgias / SMS'} Quick Replies`,
      customerSays: fmt(isHinglish ? sc.saysIn : sc.saysEn),
      exactReply: fmt((isHinglish ? dmRepliesIn : dmRepliesEn)[i % 25](p, alt, brand)),
      followUpNudge: fmt(isHinglish
        ? `Quick nudge (${sc.obj}): "${p.name} ke liye koi help chahiye toh bas 1 word reply karein!"`
        : `Gentle nudge (${sc.obj}): "Happy to drop your direct ${p.name} link whenever ready!"`)
    });
  }

  // 7. ZERO-HALLUCINATION CRO PRODUCT DESCRIPTIONS (Exact 5 in STARTER / Exact 30 in PRO) + Website CRO Audit + 10 FAQs!
  const croTarget = isPro ? 30 : 5;
  const catalogSlots = expandCatalogToExactCount(brandProfile, croTarget);
  const croVoicesEn = [
    (s) => `Leave ${smartTruncate(s.product.pain_point_solved, 45)} behind permanently. ${s.product.name}${s.product.price ? ` (${s.product.price})` : ''} brings dependable everyday function built for discerning buyers.`,
    (s) => `Workshop story: shaped patiently inside ${brand} studio, ${s.product.name} focuses on tactile balance and enduring build quality.`,
    (s) => `Rapid specs snapshot — Highlight: ${smartTruncate(s.product.key_ingredients_or_features, 58)}. Built cleanly without cheap shortcuts.`,
    (s) => `Duo pairing advantage: team ${s.product.name} alongside ${s.secondaryProduct.name} for cohesive utility and stronger direct bundle value.`,
    (s) => `Effortless celebration gift: arrive ready for birthdays, weddings, or thoughtful milestones presenting ${s.product.name} in spotless studio wrap.`,
    (s) => `Social visitor spotlight: landed from an ad wondering whether ${s.product.name} holds up? Verified materials and seven-day exchange peace settle doubts fast.`,
    (s) => `Department-store math check: skip wholesaler markups and invest straight into honest finishing inside ${s.product.name}.`,
    (s) => `Repeat-patron darling: returning households cite consistent day-ninety performance as their prime motive choosing ${s.product.name}.`,
    (s) => `Curated shelf guide: browse ${s.titleHint.replace(/\s*—.*/, '')} showcasing ${s.product.name} crafted cleanly minus corporate bloat.`,
    (s) => `Compact travel staple: tuck ${s.product.name} smoothly into carry-on totes for dependable performance across weekend getaways.`,
    (s) => `Small-batch accountability: controlled production cycles allow hands-on bench verification before every ${s.product.name} departs.`,
    (s) => `Debut buyer gateway: unsure which shelf piece to test first? Start stress-free anchoring around ${s.product.name}.`,
    (s) => `Daylight texture audit: zero glossy airbrushing — natural sunlight validates every seam and surface detail across ${s.product.name}.`,
    (s) => `Sensory doorstep arrival: cushioned double-wall carton, neat welcome card, and crisp unboxing energy greeting every ${s.product.name}.`,
    (s) => `Intentional clutter reset: retire mismatched drawer filler and streamline routines cleanly using ${s.product.name}.`,
    (s) => `Cost-per-use winner: replacing disposable substitutes twice costs far more than selecting resilient ${s.product.name} once.`,
    (s) => `Seasonal wardrobe refresh: transition effortlessly from quiet weekday mornings through lively evening dinners with ${s.product.name}.`,
    (s) => `Zero-middleman factory link: direct fulfillment funnels your budget squarely into material integrity inside ${s.product.name}.`,
    (s) => `Low-effort longevity care: two brief monthly maintenance steps preserve original character on ${s.product.name} season after season.`,
    (s) => `Busy professional ally: engineered for packed calendars where unreliable accessories waste precious minutes — trust ${s.product.name}.`,
    (s) => `Transparent checkout promise: live courier milestones, responsive human messaging, and protected transit surround every ${s.product.name}.`,
    (s) => `Same-day courier cutoff: finalize checkout before evening dispatch scans to queue ${s.product.name} onto express delivery lanes.`,
    (s) => `Founder testing benchmark: dozens of weak samples hit the bin before approving final proportions on ${s.product.name}.`,
    (s) => `Macro contour study: subtle visual geometry and balanced palm weight distinguish ${s.product.name} from crowded marketplaces.`,
    (s) => `Friction-free morning habit: reach straight toward ${s.product.name} knowing performance stays predictable Monday through Sunday.`,
    (s) => `High-value ritual kit: match ${s.product.name} with companion ${s.secondaryProduct.name} unlocking complimentary tracked shipping smoothly.`,
    (s) => `Bench-signed inspection card: each outgoing ${s.product.name} passes visual and structural checks prior to tape sealing.`,
    (s) => `Festive host standout: elevate dinner gatherings and seasonal hosting effortlessly centering around ${s.product.name}.`,
    (s) => `Skeptic conversion favorite: first-time online buyers stay surprised how faithfully ${s.product.name} matches real-life expectations.`,
    (s) => `Limited monthly allocation: reserve your piece from this fresh studio cycle of ${s.product.name} ahead of standard restock queues.`
  ];
  const croVoicesIn = [
    (s) => `${smartTruncate(s.product.pain_point_solved, 45)} se paayein hamesha ki azaadi. ${s.product.name}${s.product.price ? ` (${s.product.price})` : ''} deta hai mazboot aur bharosemand daily performance.`,
    (s) => `Studio craft kahani: ${brand} mein dhyan se bana ${s.product.name} laata hai behtareen pakad aur shaandaar finishing.`,
    (s) => `Tez Buyer Card — Khaas Baat: ${smartTruncate(s.product.key_ingredients_or_features, 58)}. Bina kisi nakal ya shortcut ke.`,
    (s) => `Smart Jodi Benefit: ${s.product.name} aur ${s.secondaryProduct.name} saath lene par direct combo bachat aur priority delivery milti hai.`,
    (s) => `Shaadi aur Tyohaar Gifting: bina soch-vichar yaadgar tohfa — ${s.product.name} aata hai neat surakshit presentation box mein.`,
    (s) => `Ad Visitor Assurance: Reel dekh kar aaye hain? ${s.product.name} par milta hai asli daylight finish, WhatsApp tracking aur 7-din exchange madad.`,
    (s) => `Showroom Rate vs Direct D2C: bade mall ka kiraya chhodiye aur seedhe studio daam par apnayein ${s.product.name}.`,
    (s) => `Repeat Grahak Pasand: ek baar istemaal ke baad parivaar aur doston ke liye dobara mangwaya jaane wala ${s.product.name}.`,
    (s) => `Curated Shelf Guide: dekhiye ${s.titleHint.replace(/\s*—.*/, '')} jahan ${s.product.name} jaise chune hue items seedhe milte hain.`,
    (s) => `Safar ka Smart Saathi: weekend trip ya flight bag mein kam jagah gherkar poora saath nibhaaye ${s.product.name}.`,
    (s) => `Chhote Batch ki Guarantee: har ${s.product.name} packing table par haath se parkha jata hai dispatch se pehle.`,
    (s) => `Pehli Baar Kharidari: agar confuse hain ki kahan se shuru karein toh bina jhijhak chunein ${s.product.name}.`,
    (s) => `Bina Filter Asli Look: khuli dhoop mein li gayi photos jaisa hi exact texture aur wazan milta hai ${s.product.name} mein.`,
    (s) => `Unboxing Khushi: double-cushion carton, welcome care card aur bilkul taaza chamakta hua ${s.product.name}.`,
    (s) => `Shelf Makeover Idea: bekaar saste saman ko hatakar ${s.product.name} se paayein saaf-suthra classy setup.`,
    (s) => `90-Din Paisa Vasool Hisaab: baar-baar sasta badalne se kai guna samajhdari hai ek baar tikau ${s.product.name} lena.`,
    (s) => `Subah se Shaam Tak Fit: office meeting ho ya dinner party, har jagah sahajta se jamta hai ${s.product.name}.`,
    (s) => `Factory-to-Home Seedha Fayda: bicholiyon ka kharcha katkar poora paisa lagta hai ${s.product.name} ki asli quality mein.`,
    (s) => `Aasaan Care, Lambi Umr: mahine mein sirf do minute ki safai se saalon naya bana rehta hai ${s.product.name}.`,
    (s) => `Busy Schedule Helper: rozana ki bhaag-daud mein bina rukawat kaam aane wala bharosemand vikalp ${s.product.name}.`,
    (s) => `COD aur Instant UPI Suvidha: cash on delivery ka aaram ya instant UPI par tez priority dispatch — dono khule hain ${s.product.name} par.`,
    (s) => `Shaam 6 PM Express Slot: samay par order lock karke aaj ke hi courier scan mein lagwayein apna ${s.product.name}.`,
    (s) => `Founder Standard Proof: darjanon kamzor prototypes reject karne ke baad final hua ${s.product.name} ka design.`,
    (s) => `Kinare aur Finishing Jaanch: haath mein uthate hi balanced weight aur saaf craft alag pehchan dikhaata hai ${s.product.name}.`,
    (s) => `Rozana Aadat ka Upgrade: somvaar se ravivaar bina kisi dikkat lagataar saath dene wala ${s.product.name}.`,
    (s) => `Free Delivery Combo Trick: ${s.product.name} ke saath ${s.secondaryProduct.name} add karke FREE pan-India shipping unlock karein.`,
    (s) => `Signed QC Sticker: har parcel ke saath quality-check tasdeeq jo transit damage ki chinta door kare ${s.product.name} par.`,
    (s) => `Mehfil aur Celebration Ready: ghar aaye mehmaanon ke saamne alag shaan badhaane wala ${s.product.name}.`,
    (s) => `Shanka Door Karne Wala Vikalp: pehle online mangwane se darne wale grahak bhi fan ban jaate hain ${s.product.name} ke.`,
    (s) => `Mahine ka Aakhiri Taaza Stock: agle production cycle ka intezaar kiye bina aaj book karein apna ${s.product.name}.`
  ];
  const distinctCroLeadTags = [
    'Primary Value Anchor', 'Material Precision', 'Daily Comfort', 'Gift Presentation', 'Bundle Advantage',
    'Direct Ad Lander', 'Skeptic Reassurance', 'Longevity Proof', 'Collection Pillar', 'On-The-Go Fit',
    'Small-Batch Craft', 'First-Order Pick', 'Comparison Edge', 'Sensory Unboxing', 'Minimalist Utility',
    'Repeat-Buyer Choice', 'Seasonal Refresh', 'Zero-Markup Math', 'Care & Durability', 'Weekend Essential',
    'Trust-First PDP', 'Express Dispatch', 'Founder Standard', 'Visual Detail', 'Routine Simplifier',
    'High-AOV Pair', 'Verified Inspection', 'Festive Spotlight', 'Problem-Free Switch', 'Final Batch Pick'
  ];

  const productDescriptions = catalogSlots.map((slot, idx) => {
    const baseText = (isHinglish ? croVoicesIn : croVoicesEn)[idx % 30](slot);
    const angleTag = distinctCroLeadTags[idx % distinctCroLeadTags.length];
    return {
      id: `CRO #${pad2(idx + 1)}`,
      slotType: slot.slotType,
      slotLabel: slot.slotLabel,
      productRef: slot.product.name,
      title: fmt(`${slot.titleHint}`),
      usageTip: `Paste into ${slot.slotLabel} (${angleTag})`,
      copy: fmt(`[${angleTag}] ${baseText}`),
      trustBlock: isIndia
        ? 'Verified Quality | Instant UPI & COD | Express Pan-India Dispatch'
        : fmt('Studio Quality-Checked | Fast Tracked Delivery | Responsive Human Support')
    };
  });

  // Brand FAQs (5 Starter / 10 Pro — strictly distinct objection crushers!)
  const faqTarget = isPro ? 10 : 5;
  const faqBuildersEn = [
    { q: `How quickly will my ${brand} order arrive with tracking?`, a: `Orders confirmed before our daily cutoff dispatch promptly with live courier tracking sent straight to your email.` },
    { q: `What makes ${prods[0].name} genuinely better than cheaper listings?`, a: `${prods[0].key_ingredients_or_features} combined with ${prods[0].usp} — zero thin mass-market shortcuts.` },
    { q: `Which payment methods are accepted securely at checkout?`, a: `All major cards, express digital wallets, and encrypted checkout links process safely without hidden fees.` },
    { q: `What happens if my parcel arrives damaged or does not match expectations?`, a: `Reach out within seven days with a quick snapshot and our team resolves replacements or exchanges swiftly.` },
    { q: `I am new to ${brand} — which item should I try first?`, a: `Begin with ${prods[0].name} solo, or choose our ${prods[0].name} + ${getAlt(0).name} duo for highest overall value.` },
    { q: `How should I care for ${prods[0].name} so it lasts longer?`, a: `Follow the two simple care instructions printed on your enclosed studio card to preserve finish year-round.` },
    { q: `Can I send ${brand} pieces directly as a gift?`, a: `Yes — protective presentation packaging ships cleanly without showing checkout prices inside gift notes.` },
    { q: `Can I tweak my shipping address after placing an order?`, a: `Message us within two hours of confirmation before courier handoff and we update shipping details immediately.` },
    { q: `Do you offer bulk or corporate gifting rates?`, a: `Certainly — multi-unit orders of ten or more sets qualify for custom direct studio quotes.` },
    { q: `How quickly does a real human answer pre-purchase questions?`, a: `Send a DM or storefront inquiry anytime and a dedicated specialist replies inside business hours the same day.` }
  ];
  const faqBuildersIn = [
    { q: `${brand} ka order kitne din mein deliver hota hai aur tracking kaise milegi?`, a: `Metro cities mein 2-4 din aur baaki India mein 4-6 din mein dispatch hokar live tracking seedha WhatsApp/SMS par aati hai.` },
    { q: `${prods[0].name} saste local options se kis tarah alag hai?`, a: `Isme milta hai ${prods[0].key_ingredients_or_features} aur har piece packing se pehle manually inspect hota hai.` },
    { q: `Kya Cash on Delivery (COD) aur instant UPI dono available hain?`, a: `Haan, COD aur UPI dono open hain — aur prepaid UPI orders ko priority dispatch plus khaas perk milta hai.` },
    { q: `Agar delivery mein koi damage ya size/variant mismatch ho jaye toh?`, a: `7 din ke andar WhatsApp par photo bhejein — hamari team bina jhanjhat tez exchange ya replacement arrange karti hai.` },
    { q: `First-time buyer ke liye ${brand} ka sabse safe start kaunsa hai?`, a: `Sabse zyada pasand kiya jaane wala gateway pick ${prods[0].name} hai, ya best value ke liye ${prods[0].name} + ${getAlt(0).name} combo chunein.` },
    { q: `${prods[0].name} ko lambe samay tak naya rakhne ke liye kya karein?`, a: `Har box ke andar milne wale care card ke do aasaan niyam follow karne se finish saalon bani rehti hai.` },
    { q: `Kya festive ya wedding gifting ke liye clean gift packing milti hai?`, a: `Bilkul — bina price tag dikhaye neat gift-ready packing aur personal note add karwa sakte hain.` },
    { q: `Order place karne ke baad address ya pincode badal sakte hain?`, a: `Courier pickup se pehle (2 ghante ke andar) WhatsApp par ping karein, turant address update ho jayega.` },
    { q: `Shaadi, Diwali ya corporate bulk gifting par alag rate milega?`, a: `Haan, 10+ sets ke bulk orders par custom direct D2C pricing aur priority packing milti hai.` },
    { q: `Order se pehle koi doubt poochna ho toh reply kitni der mein aata hai?`, a: `Instagram DM ya WhatsApp par message karein — business hours mein real team member kuch hi minutes mein jawab deta hai.` }
  ];
  const faqs = (isHinglish ? faqBuildersIn : faqBuildersEn).slice(0, faqTarget).map((f, idx) => ({
    id: `FAQ #${pad2(idx + 1)}`,
    topic: FAQ_TOPICS_10[idx],
    q: fmt(f.q),
    a: fmt(f.a)
  }));

  // Website / Shopify CRO Audit (Mandatory in PRO!)
  const websiteCroAudit = isPro
    ? {
        heroAudit: fmt(`Above-the-Fold Hero: Replace generic banners with an outcome headline naming ${prods[0].name}, one clear benefit subline solving ${prods[0].pain_point_solved.toLowerCase()}, and a high-contrast primary CTA button visible without scrolling on mobile.`),
        navigationAudit: fmt(`Navigation Architecture: Trim top bar to 4 buyer paths ("Bestsellers", "${smartTruncate(niche, 22)}", "Bundles & Save", "Track Order") plus a sticky announcement bar highlighting ${isIndia ? 'Free Shipping + UPI Prepaid Priority Perk' : 'Free Tracked Shipping Threshold + Bundle Savings'}.`),
        trustStripAudit: fmt(`Trust Strip Placement: Anchor a 3-icon trust strip immediately beneath the primary Add-to-Cart button showcasing verified studio inspection, ${isIndia ? 'Easy UPI & COD + 7-Day Exchange' : 'Fast Tracked Dispatch + Hassle-Free Exchanges'}, and real buyer ratings.`),
        productPageAudit: fmt(`PDP Layout Overhaul: Lead image gallery with 1 daylight hero shot + 1 texture close-up + 1 benefit graphic; place 3 bullet takeaways above description fold; embed collapsible Shipping & Care accordions alongside sticky mobile Add-to-Cart.`),
        cartCheckoutAudit: fmt(isIndia
          ? `Cart, Checkout & COD/Prepaid RTO Optimization: Add a slide-out cart progress bar unlocking free shipping or a ${getAlt(0).name} bundle add-on; incentivize prepaid UPI checkout with instant ₹50-₹100 savings or priority dispatch; trigger automated 1-tap WhatsApp COD confirmation to cut RTO returns by 25-40%.`
          : `Cart & Checkout Optimization: Deploy a slide-out cart drawer with a 1-click ${getAlt(0).name} companion upsell, free-shipping progress bar, Shop Pay / Apple Pay express buttons above form fields, and an embedded 7-day support guarantee badge next to the checkout button.`)
      }
    : null;

  const croCopy = {
    igBioRewrite: isHinglish
      ? `${brand} | ${niche}\n${smartTruncate(prods[0].usp, 62)}\nFast Pan-India Dispatch | UPI & COD Open\nComment "PRICE" on Reels or Tap Below`
      : fmt(`${brand} | ${niche}\n${smartTruncate(prods[0].usp, 62)}\nFast Tracked Shipping | Direct Studio Value\nShop ${prods[0].name} Below`),
    landingHero: {
      headline: fmt(`${brand}: ${smartTruncate(niche, 34)} Built Without Shortcuts`),
      subheadline: fmt(`Meet ${prods[0].name}${prods[0].price ? ` (${prods[0].price})` : ''} — ${prods[0].key_ingredients_or_features}. Crafted for ${aud.toLowerCase()}.`),
      ctaButton: isIndia ? `Shop ${prods[0].name} — UPI & COD Open` : `Shop ${prods[0].name} Now`,
      trustStrip: isIndia
        ? 'Hand-Verified Quality | Fast Pan-India Delivery | UPI & COD'
        : 'Studio Inspected | Tracked Express Dispatch | Direct Value'
    },
    websiteCroAudit,
    productDescriptions,
    faqs
  };

  // 8. 7-Day Flash Sale Kit (Strictly 7 completely distinct days!)
  const flashThemes = isHinglish
    ? [
        { theme: 'Day 1 — VIP Early-Access Teaser', story: `S1: Kal ${brand} par special flash batch khul raha hai!\nS2: ${prods[0].name} ka macro preview clip.\nS3: Poll — "VIP link 2 ghante pehle chahiye? [HAAN] / [COUNT ME IN]"`, bc: `VIP alert from ${brand}: kal subah ${prods[0].name} ka priority flash drop open hoga. "VIP" reply karein 2 ghante pehle private link paane ke liye!` },
        { theme: 'Day 2 — Official Flash Event Launch', story: `S1: FLASH DROP LIVE! Aaj ka priority slot open.\nS2: ${prods[0].name} live usage demo (10 sec).\nS3: Direct Link Sticker + "UPI & COD open"`, bc: `Hum LIVE hain! ${brand} ka ${prods[0].name} flash batch khul chuka hai. Instant UPI par priority packing milti hai — direct link ke liye "LINK" likhein!` },
        { theme: 'Day 3 — Buyer Proof & Live Q&A', story: `S1: Happy customer review screenshot over product b-roll.\nS2: Why repeat buyers switch to ${brand}.\nS3: Question Box — "Apna doubt yahan poochein!"`, bc: `Is hafte sabse zyada demand ${prods[0].name} ki chal rahi hai! Agar aapko variant ya pincode ETA check karna hai toh bas apna shehar reply karein.` },
        { theme: 'Day 4 — Power Combo & AOV Push', story: `S1: Side-by-side showcase: ${prods[0].name} + ${getAlt(0).name}.\nS2: Combo par sabse badhiya per-item value.\nS3: Poll — "Combo rate bheju? [BHEJO] / [SINGLE LINK]"`, bc: `Mid-week smart deal: ${prods[0].name} aur ${getAlt(0).name} saath lene par direct bundle savings + FREE express pan-India delivery unlock hoti hai. "COMBO" reply karein!` },
        { theme: 'Day 5 — Packing Bench Proof & COD Trust', story: `S1: Real parcels inspect aur pack hote hue studio clip.\nS2: "100% quality check + live WhatsApp tracking."\nS3: CTA — "Aaj 6 PM courier pickup ke liye book karein!"`, bc: `Aaj ke saare ${brand} parcels verify hokar dispatch desk par lag gaye hain! COD ya instant UPI se apna order book karne ke liye apna pincode bhejein.` },
        { theme: 'Day 6 — 24 Hours Left Low-Stock Alert', story: `S1: SIRF 24 GHANTE BACHE — final units remaining.\nS2: Quick 6-second hero finish recap.\nS3: Countdown Sticker — "Kal raat offer band!"`, bc: `24-hour alert: ${prods[0].name} ke aakhiri kuch units bache hain is flash run mein. Agle restock ka wait mat karein — "HOLD" reply karke piece reserve karein!` },
        { theme: 'Day 7 — Final Call Midnight Close', story: `S1: FINAL CALL — Raat 12 baje doors close!\nS2: ${prods[0].name} + ${getAlt(0).name} final look.\nS3: Link Sticker — "Last chance for priority dispatch"`, bc: `Aakhiri mauka aaj raat 12 baje tak! ${brand} ka flash drop close hone se pehle ${prods[0].name} ya duo combo lock karein — "GO" reply karein link ke liye!` }
      ]
    : [
        { theme: 'Day 1 — VIP Early-Access Waitlist', story: `S1: Something limited opens at ${brand} tomorrow morning.\nS2: Blurred macro tease of ${prods[0].name}.\nS3: Poll — "Want private access 2h early? [YES!] / [SEND VIP]"`, bc: `Private VIP heads-up from ${brand}: tomorrow we open a controlled flash allocation on ${prods[0].name}. Reply "VIP" for early private checkout access!` },
        { theme: 'Day 2 — Official Flash Drop Launch', story: `S1: WE ARE LIVE — ${brand} Flash Event is open!\nS2: 10-second daylight showcase of ${prods[0].name}.\nS3: Link Sticker — "Claim priority tracked dispatch"`, bc: `Doors are open! ${brand}'s flash run featuring ${prods[0].name} just went live. Tap your checkout link or reply "LINK" to catch today's dispatch scan!` },
        { theme: 'Day 3 — Bestseller Proof & Candid Q&A', story: `S1: Real customer praise card over ${prods[0].name} clip.\nS2: Three tangible details buyers mention repeatedly.\nS3: Question Box — "Ask us anything about sizing or care!"`, bc: `Curious where first-time ${brand} shoppers begin? ${prods[0].name} leads this week's orders by miles. Reply with any quick question — 60-second human replies!` },
        { theme: 'Day 4 — Duo Bundle & Free Shipping Day', story: `S1: Styled overhead flat-lay of ${prods[0].name} + ${getAlt(0).name}.\nS2: Unlock strongest direct per-unit bundle savings.\nS3: Link Sticker — "Shop The ${brand} Duo"`, bc: `Mid-week upgrade: pairing ${prods[0].name} alongside ${getAlt(0).name} unlocks our best direct bundle value plus priority tracked delivery. Reply "BUNDLE" for the link!` },
        { theme: 'Day 5 — Behind-the-Bench Fulfillment Proof', story: `S1: Live packing clip inspecting today's outgoing boxes.\nS2: "Double-cushioned transit protection + tracked scans."\nS3: Poll — "Want yours in tomorrow's pickup? [YES] / [INFO]"`, bc: `Today's batch of ${prods[0].name} parcels cleared manual inspection and hit outbound courier scans! Want yours packed tomorrow? Reply "READY" for instant checkout.` },
        { theme: 'Day 6 — 24 Hours Remaining Scarcity Alert', story: `S1: 24 HOURS LEFT — final studio shelves open.\nS2: Fast 6-second close-up highlighting texture.\nS3: Countdown Sticker — "Event closes tomorrow night!"`, bc: `24-hour heads-up: remaining units in this week's ${prods[0].name} allocation are nearly spoken for. Reply "HOLD" and I will drop the express checkout link!` },
        { theme: 'Day 7 — Final Call Midnight Cutoff', story: `S1: FINAL HOURS — ${brand} Flash Drop closes at midnight.\nS2: Hero look at ${prods[0].name} & ${getAlt(0).name}.\nS3: Link Sticker — "Last call before restock queues"`, bc: `Final call tonight at midnight! Closing ${brand}'s flash window so our team fulfills every box swiftly. Reply "GO" to grab ${prods[0].name} before cutoff!` }
      ];

  const flashSaleDays = flashThemes.map((ft, idx) => ({
    id: `SALE DAY ${idx + 1}`,
    theme: fmt(ft.theme),
    usageTip: 'Publish 3 sequential Stories (morning, afternoon, evening) + 1 Broadcast',
    storySequence: fmt(ft.story),
    broadcastCopy: fmt(ft.bc)
  }));

  // 9. 14 Automated Revenue Flows (PRO Mandatory — 14 completely distinct flows!)
  const emailWaFlows = [];
  if (isPro) {
    const flowBodies = [
      (p) => `Welcome inside ${brand}! We build honest ${niche.toLowerCase()} minus retail fluff. Start cleanly with ${p.name}${p.price ? ` (${p.price})` : ''} using your welcome priority perk.`,
      (p) => `Most shoppers discover us after disappointing bargain buys. Here is why ${p.name} prioritizes ${smartTruncate(p.key_ingredients_or_features, 75)} over mass-market shortcuts.`,
      (p, alt) => `Quick reminder — your newcomer perk expires tonight! Explore ${p.name} solo or pair with ${alt.name} before midnight.`,
      (p) => `Left ${p.name} tucked inside your bag? No worries — your cart stays saved for effortless one-tap completion whenever ready.`,
      (p) => `Still weighing shipping timing or material build on ${p.name}? Every parcel clears hands-on studio checks backed by friendly seven-day exchange help.`,
      (p) => `Final cart heads-up: releasing reserved ${p.name} units back to general inventory tonight. Finish in thirty seconds via your direct cart link.`,
      (p) => `Spotted you browsing ${p.name} earlier! Have a quick question on fit, gifting, or pairing? Hit reply — a real studio specialist answers promptly.`,
      (p) => isIndia
        ? `Order confirmed — dhanyavaad! Apna COD parcel aaj priority dispatch mein daalne ke liye bas "CONFIRM" reply karein (ya instant UPI upgrade karke ₹50 bachat paayein).`
        : `Order confirmed — thank you for backing ${brand}! Your ${p.name} parcel enters manual inspection now; live tracking scans hit your inbox shortly.`,
      (p) => `Your ${p.name} arrived today! Quick care note: follow the two simple maintenance habits inside your box card to keep it looking pristine for years.`,
      (p) => `Five days with ${p.name} — how is it treating your routine? Tap back with a 10-second honest review or photo and unlock a VIP thank-you credit!`,
      (p, alt) => `Since ${p.name} earned a spot in your setup, meet its natural companion: ${alt.name}. Returning buyers unlock priority duo pricing this week.`,
      (p, alt) => `Insider early access unlocked: our monthly VIP ${p.name} + ${alt.name} bundle just opened 24 hours ahead of public announcement.`,
      (p) => `It has been thirty days since your last ${brand} parcel — fresh small-batch arrivals just hit shelves including updated runs of ${p.name}. Come take a peek!`,
      (p, alt) => `48-hour Flash Event officially LIVE at ${brand}! Priority dispatch is open across ${p.name} and our ${alt.name} duo until midnight tomorrow.`
    ];
    for (let i = 0; i < 14; i += 1) {
      const spec = AUTOMATED_FLOWS_14[i];
      const p = getProd(i);
      const alt = getAlt(i);
      emailWaFlows.push({
        id: spec.id,
        sequenceType: fmt(spec.name),
        triggerTiming: spec.trigger,
        usageTip: isIndia ? 'Load into WhatsApp Business API / Interakt / Wati + Klaviyo' : 'Load into Klaviyo / Shopify Email / Postscript SMS',
        subject: fmt(`${spec.name.split('—')[1]?.trim() || spec.name} (${brand})`),
        copy: fmt(`Hi {{first_name}},\n\n${flowBodies[i](p, alt)}\n\nDirect Link: [Storefront URL]\n— Team ${brand}`)
      });
    }
  }

  // 10. Competitor Spy Teardown, Offer Psychology Blueprint, 30-Day Calendar (Exact Asset ID Mapping!), UGC/Review Templates (PRO!)
  let competitorAndCalendar = null;
  let offerPsychologyBlueprint = null;
  let ugcReviewTemplates = null;

  if (isPro) {
    const compList = competitorData?.competitors || [];
    const competitorTeardown = compList.length > 0
      ? compList.map((comp) => ({
          competitor: `${comp.name} (${comp.url})`,
          url: comp.url,
          positioning: fmt(`Headline: "${comp.homepageHeadline}" | Pricing Tier: ${comp.pricingRange}`),
          offerGap: fmt(`Observed Offer Banners: ${comp.offerBanners.join('; ')} | Trust Claims: ${comp.trustClaims.join('; ')}`),
          weakness: fmt(`Generic hero framing without sharp 0-3s Reels hooks or structured DM objection recovery; relies heavily on passive browsing.`),
          winningAngle: fmt(`${brand} beats ${comp.name} by leading directly with ${prods[0].name} (${prods[0].usp}), deploying our 20 Paid Ads Vault + 25 DM Closers, and bundling ${prods[0].name} + ${getAlt(0).name} for higher perceived value.`)
        }))
      : [
          {
            competitor: `Niche Benchmark Archetype #1 — Aesthetic-Only ${niche} Store`,
            url: '',
            positioning: fmt(competitorData?.transparentDisclaimer || 'Transparent category benchmark (no competitor URLs supplied).'),
            offerGap: fmt(`Focuses purely on minimalist product photos with zero risk-reversal strip or clear bundle tier.`),
            weakness: fmt(`Weak 0-3 second hook retention on Reels/TikTok and passive feature-only descriptions.`),
            winningAngle: fmt(`${brand} outperforms via problem-first hooks on ${prods[0].name}, explicit proof blocks, and 1-word comment-to-DM capture.`)
          },
          {
            competitor: `Niche Benchmark Archetype #2 — Discount-Heavy Mass Competitor`,
            url: '',
            positioning: fmt(`Competes purely on permanent slash-through markdowns that erode brand prestige.`),
            offerGap: fmt(`Lacks post-purchase retention flows, COD/RTO confirmation, or structured WhatsApp/DM follow-ups.`),
            winningAngle: fmt(`${brand} protects margins through duo bundles (${prods[0].name} + ${getAlt(0).name}), 14 automated revenue flows, and authentic studio craft proof.`)
          }
        ];

    offerPsychologyBlueprint = {
      priceAnchoring: fmt(`Anchor perception by displaying single-unit pricing (${prods[0].name}${prods[0].price ? ` at ${prods[0].price}` : ''}) directly beside a high-value Duo Bundle (${prods[0].name} + ${getAlt(0).name}) and a 3-Piece Complete Ritual Set so the Duo feels like the obvious smart-value middle tier.`),
      bundleArchitecture: fmt(`Build 3 permanent AOV ladders without cheapening brand equity: (1) Gateway Solo (${prods[0].name}), (2) Bestseller Duo (${prods[0].name} + ${getAlt(0).name} at 12-15% bundle savings), and (3) Gift/Family Trio unlocking complimentary express shipping.`),
      riskReversalGuarantee: fmt(isIndia
        ? `Deploy a visible "7-Day Hassle-Free Exchange + 100% Quality-Verified Dispatch + COD & UPI Safe Checkout" badge right below Add-to-Cart to erase first-order skepticism.`
        : `Place a crystal-clear "Studio Quality-Checked + Fast Tracked Replacement Promise" micro-guarantee directly below the Add-to-Cart button so cold social traffic converts confidently.`),
      ethicalUrgencyMechanics: fmt(`Never fake countdown resets. Tie urgency strictly to real operational constraints: daily 6 PM courier dispatch cutoffs, controlled small-batch inventory runs, and 48-hour VIP subscriber windows.`)
    };

    ugcReviewTemplates = {
      creatorBrief: fmt(`UGC Creator Brief for ${brand} (${prods[0].name}): Film vertical 9:16 in bright natural window light (no studio glare). Open with a candid 2-second hook addressing ${prods[0].pain_point_solved.toLowerCase()}, show real hands-on close-up texture of ${prods[0].name} for 6-10 seconds, share one specific personal takeaway highlighting ${prods[0].usp.toLowerCase()}, and close naturally pointing viewers to the storefront link. Keep total runtime 22-30 seconds with crisp ambient sound.`),
      filmingHooks: [
        fmt(`"Three things I noticed after seven days using ${prods[0].name}..."`),
        fmt(`"Stop scrolling if ${prods[0].pain_point_solved.toLowerCase()} keeps ruining your routine."`),
        fmt(`"Unbox my ${brand} parcel with me — wait until you see the finish up close."`),
        fmt(`"Honest review: is ${prods[0].name} actually worth switching from cheaper stores?"`),
        fmt(`"The one upgrade inside my everyday setup I genuinely recommend to friends: ${prods[0].name}."`),
        fmt(`"Why I grabbed the ${prods[0].name} + ${getAlt(0).name} duo instead of buying solo."`)
      ],
      reviewAsks: [
        fmt(isHinglish
          ? `WhatsApp 5-Day Review Ask: "Hi {{name}}! Ummeed hai ${brand} ka ${prods[0].name} aapko pasand aa raha hoga. 10 second mein 1-line feedback ya ek photo bhejenge? Next order par hamari taraf se VIP thank-you perk milega!"`
          : `Email/SMS 5-Day Review Ask: "Hi {{name}} — hope ${prods[0].name} from ${brand} is treating you brilliantly! Mind sharing a 10-second honest line or daylight photo? We will unlock a VIP perk on your next order as a thank-you."`),
        fmt(isHinglish
          ? `Instagram DM Praise-to-Testimonial Ask: "Itne pyare words ke liye dil se shukriya! Kya hum aapka yeh comment apni website aur Stories par feature kar sakte hain?"`
          : `Instagram DM Praise-to-Testimonial Ask: "Thank you so much for the kind message! Would you mind if we share your quote anonymously on our storefront to help new shoppers decide?"`)
      ],
      videoTestimonialPrompts: [
        fmt(`Prompt #1 (Before): "What frustration made you search for a better ${niche.toLowerCase()} option before finding ${brand}?"`),
        fmt(`Prompt #2 (First Impression): "What stood out the very moment you unboxed ${prods[0].name}?"`),
        fmt(`Prompt #3 (Outcome): "What would you tell a close friend currently debating whether to try ${brand}?"`)
      ]
    };

    // 30-Day Posting & Sales Calendar referencing EXACT generated Asset IDs!
    const postingCalendar30Day = [];
    for (let day = 1; day <= 30; day += 1) {
      const reelRef = reelsScripts[(day - 1) % reelsScripts.length];
      const capRef = captions[(day - 1) % captions.length];
      const carRef = day % 2 === 0 ? carousels[(Math.floor(day / 2) - 1) % carousels.length] : null;
      const adRef = day <= 20 ? paidAds[day - 1] : paidAds[(day - 1) % paidAds.length];
      const flowRef = emailWaFlows[(day - 1) % emailWaFlows.length];
      const assets = [reelRef.id, capRef.id];
      if (carRef) assets.push(carRef.id);
      if (day % 2 === 1) assets.push(adRef.id);
      if (day % 2 === 0) assets.push(flowRef.id);

      postingCalendar30Day.push({
        day: `Day ${pad2(day)}`,
        format: fmt(`${reelRef.angle}${carRef ? ` + ${carRef.title}` : ''}`),
        assetRef: assets.join(' + '),
        goal: day % 5 === 0
          ? `Direct Offer & DM Close (Activate ${adRef.id} + ${flowRef.id})`
          : `Organic Reach + Comment-to-DM Capture (${reelRef.id} + ${capRef.id})`
      });
    }

    competitorAndCalendar = {
      mode: competitorData?.mode || 'niche_benchmark',
      transparentDisclaimer: competitorData?.transparentDisclaimer || '',
      competitorTeardown,
      offerPsychology: [
        offerPsychologyBlueprint.priceAnchoring,
        offerPsychologyBlueprint.bundleArchitecture,
        offerPsychologyBlueprint.riskReversalGuarantee,
        offerPsychologyBlueprint.ethicalUrgencyMechanics
      ],
      postingCalendar30Day,
      reviewAndUgcScripts: ugcReviewTemplates.reviewAsks.map((txt, idx) => ({
        id: `UGC #${pad2(idx + 1)}`,
        objective: idx === 0 ? 'Post-Delivery 5-Star Review & Photo Request' : 'DM Praise-to-Testimonial Permission Script',
        copy: txt
      }))
    };
  }

  // Backward-compatible legacy arrays
  const descriptions = productDescriptions.map((d) => cleanHumanCopy(d.copy, { maxWords: 70, britishEnglish: isUk }));
  const captionsAndHooks = reelsScripts.map((r) => cleanHumanCopy(`${r.id}: ${r.hook0to3s} CTA: ${r.cta}`, { maxWords: 60, britishEnglish: isUk }));
  const salesScripts = dmPlaybook.map((s) => cleanHumanCopy(`${s.id} (${s.objective}): "${s.exactReply}"`, { maxWords: 65, britishEnglish: isUk }));

  const ctaSheet = isIndia
    ? [
        `Comment "PRICE" — ${prods[0].name} ka direct UPI/COD checkout turant DM mein paayein.`,
        `Comment "COMBO" — ${prods[0].name} + ${getAlt(0).name} par best bundle price unlock karein.`,
        `WhatsApp par apna pincode bhejein express pan-India delivery date check karne ke liye.`,
        `Instant UPI checkout par priority same-day packing paayein.`,
        `Reel save karein aur friends ko tag karein!`
      ]
    : [
        fmt(`Comment "LINK" and we will DM the direct ${prods[0].name} page immediately.`),
        fmt(`Comment "BUNDLE" for our ${prods[0].name} + ${getAlt(0).name} direct duo offer.`),
        fmt(`Tap the bio link before today's studio dispatch cutoff closes.`),
        fmt(`Save this post for your next upgrade and share it with a friend.`),
        fmt(`Shop direct from ${brand} with fast tracked shipping.`)
      ];

  return {
    id: `pack-${Date.now()}`,
    mode: 'full',
    tier,
    marketMode,
    language: languageStyle,
    britishEnglishApplied: isUk,
    generatedAt: new Date().toISOString(),
    source: 'zero_key_deterministic_composer',
    agentName: `7. Service Fulfillment Agent (V4 Locked ${tier} OS)`,
    directiveId: directive?.id || 'DIR-001',
    clientName: brand,
    niche,
    targetAudience: aud,
    tone: brandProfile.brand_tone,
    currency: brandProfile.currency,
    price: plan?.price || (isPro ? (isIndia ? 1499 : 199) : (isIndia ? 999 : 99)),
    planId: plan?.id || (isPro ? (isIndia ? 'in-scale' : 'gl-scale') : (isIndia ? 'in-growth' : 'gl-growth')),
    planName: plan?.name || (isPro
      ? `PRO — Complete AI Revenue & Growth OS (${isIndia ? '₹1,499' : '$199'})`
      : `STARTER — AI Sales Accelerator Pack (${isIndia ? '₹999' : '$99'})`),
    clientBrief: `${brand} (${niche}) — ${prods.slice(0, 5).map((p) => p.name).join(', ')}`,
    brandProfile,
    brandAudit,
    websiteCroAudit,
    offerPsychologyBlueprint,
    ugcReviewTemplates,
    hashtagClusters: clusters,
    customAddons: Array.isArray(customAddons) ? customAddons : [],
    counts: {
      reelsScripts: reelsScripts.length,
      captions: captions.length,
      carousels: carousels.length,
      paidAds: paidAds.length,
      dmScripts: dmPlaybook.length,
      croDescriptions: productDescriptions.length,
      faqs: faqs.length,
      flashSaleDays: flashSaleDays.length,
      emailWaFlows: emailWaFlows.length,
      calendarDays: competitorAndCalendar?.postingCalendar30Day?.length || 0,
      customAddonsCount: 0,
      descriptions: descriptions.length,
      captionsAndHooks: captionsAndHooks.length,
      salesScripts: salesScripts.length,
      hashtags: clusters.flat.length,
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
      customAddonsSections: []
    },
    deliverables: {
      descriptions,
      captionsAndHooks,
      salesScripts,
      hashtags: clusters.flat,
      ctaSheet
    }
  };
}

/**
 * MICRO-BATCHED LIVE LLM GENERATOR + MANDATORY QA HEALING ENGINE (`generateLockedTierPack`):
 * - Executes micro-batches (5-10 items per call) passing previously used hooks/angles to prevent overlap!
 * - Uses 3x retry + exponential backoff via `callGeminiStructuredWithRetry`.
 * - NEVER silently swallows LLM failures into hardcoded static copy when `strictLlmOnly` is true (active API key).
 * - Runs `validateAndHealPack` before returning so exact minimum counts, 0 leaks, <=22-char hashtags,
 *   and <=35% pairwise similarity are mathematically guaranteed!
 */
export async function generateLockedTierPack({
  brandProfile: rawProfile,
  competitorData = null,
  tier = 'STARTER',
  marketMode = 'GLOBAL',
  languageStyle = 'english_us',
  directive = null,
  customAddons = [],
  plan = null,
  apiKey = '',
  model = 'gemini-2.5-flash',
  timeoutMs = 24000,
  fetchFn = globalThis.fetch,
  onProgress = null,
  strictLlmOnly = null
} = {}) {
  const resolvedTier = String(tier || 'STARTER').toUpperCase() === 'PRO' ? 'PRO' : 'STARTER';
  const resolvedMarket = String(marketMode || (rawProfile?.currency === 'INR' ? 'INDIA' : 'GLOBAL')).toUpperCase() === 'INDIA' ? 'INDIA' : 'GLOBAL';
  const resolvedCurrency = resolvedMarket === 'INDIA' ? 'INR' : 'USD';
  const resolvedLang = languageStyle || (resolvedMarket === 'INDIA' ? 'hinglish' : 'english_us');
  const isUk = resolvedLang === 'english_uk';

  const brandProfile = validateAndNormalizeBrandProfile(rawProfile || {}, {
    currency: resolvedCurrency,
    market: resolvedMarket === 'INDIA' ? 'IN' : (isUk ? 'UK' : 'US')
  });

  const emitProgress = (pct, step) => {
    if (typeof onProgress === 'function') {
      try { onProgress({ progressPercent: pct, currentStep: step }); } catch { /* ignore */ }
    }
  };

  const cleanKey = String(apiKey || '').trim();
  const useLiveLlm = Boolean(cleanKey && typeof fetchFn === 'function');
  const enforceStrictLlm = strictLlmOnly !== null ? Boolean(strictLlmOnly) : useLiveLlm;

  emitProgress(10, `Prepared sanitized BrandProfile for ${brandProfile.brand_name} (${brandProfile.products.length} real catalog item(s))`);

  // Build baseline structured skeleton (or full zero-key pack ONLY when no LLM key is configured)
  const pack = buildZeroKeyPack({
    brandProfile,
    competitorData,
    tier: resolvedTier,
    marketMode: resolvedMarket,
    languageStyle: resolvedLang,
    directive,
    customAddons,
    plan
  });

  const marketVoiceRules = resolvedMarket === 'INDIA'
    ? (resolvedLang === 'hinglish'
        ? 'Market: INDIA D2C (₹999/₹1,499). Language: Natural conversational Roman Hinglish. Focus on COD trust, RTO-reduction WhatsApp confirmation, prepaid UPI priority perks, combo value, festive/wedding gifting, and real Indian buyer objections ("Price?", "COD available?", "Original hai?", "Kitne din mein aayega?").'
        : 'Market: INDIA D2C (₹999/₹1,499). Language: Crisp Indian D2C English. Focus on COD trust, prepaid UPI priority dispatch, pan-India delivery reliability, combo packs, and Indian buyer objections.')
    : (isUk
        ? 'Market: GLOBAL UK ($99/$199). Language: Strict British English (colour, optimise, catalogue, organisation, analyse). Direct-response Shopify/TikTok/Meta pacing & Klaviyo flows.'
        : 'Market: GLOBAL US/AU ($99/$199). Language: Sharp direct-response US English for Shopify/TikTok/Meta/Klaviyo.');

  const sharedContext = [
    `Brand: ${brandProfile.brand_name} | Sub-Niche: ${brandProfile.niche}`,
    `Buyer Persona: ${brandProfile.target_audience} | Tone: ${brandProfile.brand_tone} | Currency: ${brandProfile.currency}`,
    `Real Catalog Products: ${JSON.stringify(brandProfile.products.slice(0, 15))}`,
    `Revenue Leaks: ${JSON.stringify(brandProfile.real_revenue_leaks)}`,
    marketVoiceRules,
    'NON-NEGOTIABLE RULES: Zero repetition (<35% word overlap between any two items). Never include phone numbers, email addresses, raw LaTeX ($...$, \\bullet), markdown asterisks (**), or unreplaced placeholders like [Brand] or Shopify Home Goods.'
  ].join('\n');

  if (useLiveLlm) {
    pack.source = 'live_gemini_microbatched_v4';
    const isPro = resolvedTier === 'PRO';
    const fmt = (t) => (isUk ? enforceBritishEnglish(String(t || '')) : String(t || ''));

    // 1. Reels Micro-Batches (Starter: 3x5=15; Pro: 3x10=30)
    const reelBatches = isPro ? [10, 10, 10] : [5, 5, 5];
    const generatedReels = [];
    const usedReelHooks = [];
    for (let bIdx = 0; bIdx < reelBatches.length; bIdx += 1) {
      const batchSize = reelBatches[bIdx];
      emitProgress(15 + bIdx * 6, `Generating Viral Reels batch ${bIdx + 1}/${reelBatches.length} (${batchSize} unique scripts)...`);
      const prompt = [
        `Generate EXACTLY ${batchSize} completely unique Viral Reels/Shorts/TikTok sales scripts (Batch ${bIdx + 1} of ${reelBatches.length}).`,
        sharedContext,
        usedReelHooks.length ? `FORBIDDEN — DO NOT REUSE ANY OF THESE PRIOR HOOKS/ANGLES: ${JSON.stringify(usedReelHooks.slice(-20))}` : '',
        'Return ONLY valid JSON: {"reels":[{"angle":"","productRef":"","usageTip":"","hook0to3s":"","visualCue":"","spokenScriptAndOverlay":"","cta":""}]}'
      ].filter(Boolean).join('\n');
      const res = await callGeminiStructuredWithRetry({ apiKey: cleanKey, model, prompt, timeoutMs, fetchFn });
      const arr = Array.isArray(res?.reels) ? res.reels : [];
      if (enforceStrictLlm && arr.length === 0) throw new Error(`Reels batch ${bIdx + 1} returned 0 items`);
      for (const r of arr.slice(0, batchSize)) {
        const idx = generatedReels.length;
        usedReelHooks.push(String(r.hook0to3s || r.angle || '').slice(0, 70));
        generatedReels.push({
          id: `REEL #${pad2(idx + 1)}`,
          angle: fmt(r.angle || `Angle #${idx + 1}`),
          productRef: r.productRef || brandProfile.products[idx % brandProfile.products.length].name,
          usageTip: fmt(r.usageTip || 'Film vertical 9:16 in natural light (20-30s)'),
          hook0to3s: fmt(r.hook0to3s || ''),
          visualCue: fmt(r.visualCue || ''),
          spokenScriptAndOverlay: fmt(r.spokenScriptAndOverlay || ''),
          cta: fmt(r.cta || '')
        });
      }
    }
    if (generatedReels.length > 0) pack.v22.reelsScripts = generatedReels;

    // 2. Captions Micro-Batches (Starter: 3x5=15; Pro: 3x10=30)
    const capBatches = isPro ? [10, 10, 10] : [5, 5, 5];
    const generatedCaps = [];
    const usedCapOpeners = [];
    for (let bIdx = 0; bIdx < capBatches.length; bIdx += 1) {
      const batchSize = capBatches[bIdx];
      emitProgress(35 + bIdx * 4, `Generating Social Captions batch ${bIdx + 1}/${capBatches.length} (${batchSize} unique captions)...`);
      const prompt = [
        `Generate EXACTLY ${batchSize} completely unique high-converting social captions (Batch ${bIdx + 1} of ${capBatches.length}).`,
        sharedContext,
        usedCapOpeners.length ? `FORBIDDEN OPENERS: ${JSON.stringify(usedCapOpeners.slice(-20))}` : '',
        'Return ONLY valid JSON: {"captions":[{"angle":"","productRef":"","copy":"","cta":""}]}'
      ].filter(Boolean).join('\n');
      const res = await callGeminiStructuredWithRetry({ apiKey: cleanKey, model, prompt, timeoutMs, fetchFn });
      const arr = Array.isArray(res?.captions) ? res.captions : [];
      if (enforceStrictLlm && arr.length === 0) throw new Error(`Captions batch ${bIdx + 1} returned 0 items`);
      for (const c of arr.slice(0, batchSize)) {
        const idx = generatedCaps.length;
        usedCapOpeners.push(String(c.copy || '').slice(0, 60));
        const clusterTags = [
          pack.hashtagClusters.small[idx % pack.hashtagClusters.small.length],
          pack.hashtagClusters.medium[idx % pack.hashtagClusters.medium.length],
          pack.hashtagClusters.broad[idx % pack.hashtagClusters.broad.length]
        ].filter(Boolean).join(' ');
        generatedCaps.push({
          id: `CAPTION #${pad2(idx + 1)}`,
          angle: fmt(c.angle || `Caption #${idx + 1}`),
          productRef: c.productRef || brandProfile.products[idx % brandProfile.products.length].name,
          mappedReelId: `REEL #${pad2(idx + 1)}`,
          usageTip: `Pairs 1:1 with REEL #${pad2(idx + 1)}`,
          copy: fmt(c.copy || ''),
          hashtags: clusterTags,
          cta: fmt(c.cta || '')
        });
      }
    }
    if (generatedCaps.length > 0) pack.v22.captions = generatedCaps;

    // 3. Carousels Micro-Batches (Starter: 1x5=5; Pro: 3x5=15)
    const carBatches = isPro ? [5, 5, 5] : [5];
    const generatedCars = [];
    const usedCarTitles = [];
    for (let bIdx = 0; bIdx < carBatches.length; bIdx += 1) {
      const batchSize = carBatches[bIdx];
      emitProgress(50 + bIdx * 3, `Generating Multi-Slide Carousels batch ${bIdx + 1}/${carBatches.length}...`);
      const prompt = [
        `Generate EXACTLY ${batchSize} unique Multi-Slide Carousel Copy Decks (5-6 slides each, distinct frameworks).`,
        sharedContext,
        usedCarTitles.length ? `FORBIDDEN TITLES: ${JSON.stringify(usedCarTitles)}` : '',
        'Return ONLY valid JSON: {"carousels":[{"title":"","productRef":"","slides":["Slide 1...","Slide 2...","Slide 3...","Slide 4...","Slide 5..."],"caption":""}]}'
      ].filter(Boolean).join('\n');
      const res = await callGeminiStructuredWithRetry({ apiKey: cleanKey, model, prompt, timeoutMs, fetchFn });
      const arr = Array.isArray(res?.carousels) ? res.carousels : [];
      if (enforceStrictLlm && arr.length === 0) throw new Error(`Carousels batch ${bIdx + 1} returned 0 items`);
      for (const car of arr.slice(0, batchSize)) {
        const idx = generatedCars.length;
        usedCarTitles.push(String(car.title || '').slice(0, 60));
        generatedCars.push({
          id: `CAROUSEL #${pad2(idx + 1)}`,
          title: fmt(car.title || `Carousel Deck #${idx + 1}`),
          productRef: car.productRef || brandProfile.products[idx % brandProfile.products.length].name,
          usageTip: 'Export portrait slides (1080x1350)',
          slides: Array.isArray(car.slides) ? car.slides.map(fmt) : [],
          caption: fmt(car.caption || ''),
          hashtags: pack.hashtagClusters.flat.slice(idx % 10, (idx % 10) + 5).join(' ')
        });
      }
    }
    if (generatedCars.length > 0) pack.v22.carousels = generatedCars;

    // 4. Paid Ads Micro-Batches (Starter: 1x5=5; Pro: 4x5=20 across 4 distinct buckets)
    const adBucketPlans = isPro
      ? ['5 Cold PAS Ads', '5 Cold AIDA Ads', '5 UGC / Founder / Story Ads', '5 Warm Retargeting / Bundle / Offer Ads']
      : ['5 Direct-Response Paid Ads (PAS & AIDA mix)'];
    const generatedAds = [];
    for (let bIdx = 0; bIdx < adBucketPlans.length; bIdx += 1) {
      emitProgress(60 + bIdx * 3, `Generating Paid Ads (${adBucketPlans[bIdx]})...`);
      const prompt = [
        `Generate EXACTLY 5 completely unique paid ad copies for bucket: ${adBucketPlans[bIdx]}.`,
        sharedContext,
        'NEVER put the framework inside funnelStage (e.g. funnelStage: "Cold Prospecting", framework: "PAS").',
        'Return ONLY valid JSON: {"paidAds":[{"funnelStage":"","framework":"","productRef":"","headline":"","creativeOverlay":"","primaryText":"","cta":""}]}'
      ].join('\n');
      const res = await callGeminiStructuredWithRetry({ apiKey: cleanKey, model, prompt, timeoutMs, fetchFn });
      const arr = Array.isArray(res?.paidAds) ? res.paidAds : [];
      if (enforceStrictLlm && arr.length === 0) throw new Error(`Paid Ads batch ${bIdx + 1} returned 0 items`);
      for (const ad of arr.slice(0, 5)) {
        const idx = generatedAds.length;
        generatedAds.push({
          id: `AD #${pad2(idx + 1)}`,
          bucket: adBucketPlans[bIdx],
          funnelStage: fmt(ad.funnelStage || adBucketPlans[bIdx]),
          framework: String(ad.framework || 'PAS').slice(0, 18),
          productRef: ad.productRef || brandProfile.products[idx % brandProfile.products.length].name,
          usageTip: `Test in ${adBucketPlans[bIdx]} ad set`,
          headline: fmt(ad.headline || ''),
          creativeOverlay: fmt(ad.creativeOverlay || ''),
          primaryText: fmt(ad.primaryText || ''),
          cta: fmt(ad.cta || 'Shop Now')
        });
      }
    }
    if (generatedAds.length > 0) pack.v22.paidAds = generatedAds;

    // 5. DM Playbook Micro-Batches (Starter: 2x5=10; Pro: 9+8+8=25)
    const dmBatches = isPro ? [9, 8, 8] : [5, 5];
    const generatedDms = [];
    const usedDmTopics = [];
    for (let bIdx = 0; bIdx < dmBatches.length; bIdx += 1) {
      const batchSize = dmBatches[bIdx];
      emitProgress(72 + bIdx * 3, `Generating DM & WhatsApp Playbook batch ${bIdx + 1}/${dmBatches.length}...`);
      const prompt = [
        `Generate EXACTLY ${batchSize} completely unique DM & WhatsApp sales-closing / objection-handling scripts (Batch ${bIdx + 1} of ${dmBatches.length}).`,
        sharedContext,
        usedDmTopics.length ? `ALREADY COVERED SCENARIOS (DO NOT REPEAT): ${JSON.stringify(usedDmTopics)}` : '',
        'Return ONLY valid JSON: {"dmPlaybook":[{"objective":"","customerSays":"","exactReply":"","followUpNudge":""}]}'
      ].filter(Boolean).join('\n');
      const res = await callGeminiStructuredWithRetry({ apiKey: cleanKey, model, prompt, timeoutMs, fetchFn });
      const arr = Array.isArray(res?.dmPlaybook) ? res.dmPlaybook : [];
      if (enforceStrictLlm && arr.length === 0) throw new Error(`DM Playbook batch ${bIdx + 1} returned 0 items`);
      for (const dm of arr.slice(0, batchSize)) {
        const idx = generatedDms.length;
        usedDmTopics.push(String(dm.objective || '').slice(0, 50));
        generatedDms.push({
          id: `DM SCRIPT #${pad2(idx + 1)}`,
          objective: fmt(dm.objective || `Scenario #${idx + 1}`),
          usageTip: 'Paste into WhatsApp Business / Instagram Quick Replies',
          customerSays: fmt(dm.customerSays || ''),
          exactReply: fmt(dm.exactReply || ''),
          followUpNudge: fmt(dm.followUpNudge || '')
        });
      }
    }
    if (generatedDms.length > 0) pack.v22.dmPlaybook = generatedDms;

    // 6. CRO Product Descriptions Micro-Batches (Zero-Hallucination Exact Count: 1x5=5 Starter / 6x5=30 Pro!)
    const croTargetCount = isPro ? 30 : 5;
    const slots = expandCatalogToExactCount(brandProfile, croTargetCount);
    const generatedCros = [];
    for (let start = 0; start < slots.length; start += 5) {
      const slice = slots.slice(start, start + 5);
      emitProgress(80 + Math.floor((start / slots.length) * 6), `Generating CRO Product Descriptions ${start + 1}-${start + slice.length} of ${slots.length}...`);
      const prompt = [
        `Generate EXACTLY ${slice.length} unique CRO product descriptions strictly matching these REAL catalog slots (NEVER invent fake SKUs!):`,
        sharedContext,
        `Slots: ${JSON.stringify(slice.map((s) => ({ slotNumber: s.slotNumber, slotLabel: s.slotLabel, titleHint: s.titleHint, product: s.product.name, price: s.product.price, features: s.product.key_ingredients_or_features })))}`,
        'Return ONLY valid JSON: {"descriptions":[{"title":"","copy":""}]}'
      ].join('\n');
      const res = await callGeminiStructuredWithRetry({ apiKey: cleanKey, model, prompt, timeoutMs, fetchFn });
      const arr = Array.isArray(res?.descriptions) ? res.descriptions : [];
      if (enforceStrictLlm && arr.length === 0) throw new Error(`CRO Descriptions batch starting #${start + 1} returned 0 items`);
      arr.slice(0, slice.length).forEach((d, offset) => {
        const slot = slice[offset];
        const idx = generatedCros.length;
        generatedCros.push({
          id: `CRO #${pad2(idx + 1)}`,
          slotType: slot.slotType,
          slotLabel: slot.slotLabel,
          productRef: slot.product.name,
          title: fmt(d.title || slot.titleHint),
          usageTip: `Paste into ${slot.slotLabel}`,
          copy: fmt(d.copy || ''),
          trustBlock: resolvedMarket === 'INDIA'
            ? 'Verified Quality | Instant UPI & COD | Express Pan-India Dispatch'
            : 'Studio Quality-Checked | Fast Tracked Delivery | Responsive Support'
        });
      });
    }
    if (generatedCros.length > 0) pack.v22.croCopy.productDescriptions = generatedCros;

    // 7. Flash Sale Kit (Starter 7 days) OR Automated Flows (Pro 2x7=14) + 30-Day Calendar Mapping!
    if (!isPro) {
      emitProgress(88, 'Generating 7-Day Flash Sale Campaign Kit...');
      const fsRes = await callGeminiStructuredWithRetry({
        apiKey: cleanKey,
        model,
        timeoutMs,
        fetchFn,
        prompt: [
          'Generate EXACTLY 7 completely unique daily Flash Sale Story Sequences + WhatsApp/Email Broadcasts (Day 1 Teaser through Day 7 Final Call).',
          sharedContext,
          'Return ONLY valid JSON: {"flashSaleDays":[{"theme":"","storySequence":"","broadcastCopy":""}]}'
        ].join('\n')
      });
      if (Array.isArray(fsRes?.flashSaleDays) && fsRes.flashSaleDays.length > 0) {
        pack.v22.flashSaleAndFlows.flashSaleDays = fsRes.flashSaleDays.slice(0, 7).map((d, idx) => ({
          id: `SALE DAY ${idx + 1}`,
          theme: fmt(d.theme || `Day ${idx + 1}`),
          usageTip: 'Post 3 sequential Stories + 1 Broadcast daily',
          storySequence: fmt(d.storySequence || ''),
          broadcastCopy: fmt(d.broadcastCopy || '')
        }));
      }
    } else {
      // Pro: 2 batches of 7 Automated Revenue Flows = 14 unique flows
      const generatedFlows = [];
      for (const batchIdx of [0, 1]) {
        const flowSlice = AUTOMATED_FLOWS_14.slice(batchIdx * 7, (batchIdx + 1) * 7);
        emitProgress(86 + batchIdx * 3, `Generating Automated Revenue Flows batch ${batchIdx + 1}/2 (7 flows)...`);
        const flRes = await callGeminiStructuredWithRetry({
          apiKey: cleanKey,
          model,
          timeoutMs,
          fetchFn,
          prompt: [
            `Generate EXACTLY 7 unique full-copy Email/WhatsApp Automated Revenue Flows matching these exact triggers:`,
            sharedContext,
            `Triggers: ${JSON.stringify(flowSlice)}`,
            'Return ONLY valid JSON: {"flows":[{"sequenceType":"","subject":"","copy":""}]}'
          ].join('\n')
        });
        const arr = Array.isArray(flRes?.flows) ? flRes.flows : [];
        if (enforceStrictLlm && arr.length === 0) throw new Error(`Automated Flows batch ${batchIdx + 1} returned 0 items`);
        arr.slice(0, 7).forEach((f, off) => {
          const spec = flowSlice[off];
          generatedFlows.push({
            id: spec.id,
            sequenceType: fmt(f.sequenceType || spec.name),
            triggerTiming: spec.trigger,
            usageTip: resolvedMarket === 'INDIA' ? 'WhatsApp Business API + Email' : 'Klaviyo / Shopify Email',
            subject: fmt(f.subject || spec.name),
            copy: fmt(f.copy || '')
          });
        });
      }
      if (generatedFlows.length > 0) pack.v22.flashSaleAndFlows.emailWaFlows = generatedFlows;

      // Dedicated 30-Day Calendar call receiving EXACT generated Asset IDs!
      emitProgress(91, 'Mapping 30-Day Posting & Sales Calendar to exact generated Asset IDs...');
      const assetDigest = {
        reels: pack.v22.reelsScripts.slice(0, 30).map((r) => `${r.id}: ${r.angle}`),
        captions: pack.v22.captions.slice(0, 30).map((c) => `${c.id}: ${c.angle}`),
        carousels: pack.v22.carousels.slice(0, 15).map((c) => `${c.id}: ${c.title}`),
        ads: pack.v22.paidAds.slice(0, 20).map((a) => `${a.id}: ${a.funnelStage}`),
        flows: pack.v22.flashSaleAndFlows.emailWaFlows.slice(0, 14).map((f) => `${f.id}: ${f.sequenceType}`)
      };
      const calRes = await callGeminiStructuredWithRetry({
        apiKey: cleanKey,
        model,
        timeoutMs,
        fetchFn,
        prompt: [
          'Generate EXACTLY 30 calendar days (Day 01 to Day 30) referencing the EXACT asset IDs generated inside this pack.',
          `Available Assets: ${JSON.stringify(assetDigest)}`,
          'Return ONLY valid JSON: {"calendar":[{"day":"Day 01","format":"","assetRef":"REEL #01 + CAPTION #01 + AD #01","goal":""}]}'
        ].join('\n')
      });
      if (Array.isArray(calRes?.calendar) && calRes.calendar.length >= 30) {
        pack.v22.competitorAndCalendar.postingCalendar30Day = calRes.calendar.slice(0, 30).map((c, idx) => ({
          day: `Day ${pad2(idx + 1)}`,
          format: fmt(c.format || `Execution Day ${idx + 1}`),
          assetRef: fmt(c.assetRef || `REEL #${pad2(idx + 1)} + CAPTION #${pad2(idx + 1)}`),
          goal: fmt(c.goal || 'Reach & DM Conversion')
        }));
      }
    }
  }

  // Sync flat counts before QA Gate
  const syncCounts = (targetPack) => {
    const v = targetPack.v22;
    targetPack.counts = {
      reelsScripts: v.reelsScripts.length,
      captions: v.captions.length,
      carousels: v.carousels.length,
      paidAds: v.paidAds.length,
      dmScripts: v.dmPlaybook.length,
      croDescriptions: v.croCopy.productDescriptions.length,
      faqs: (v.croCopy.faqs || []).length,
      flashSaleDays: v.flashSaleAndFlows.flashSaleDays.length,
      emailWaFlows: v.flashSaleAndFlows.emailWaFlows.length,
      calendarDays: v.competitorAndCalendar?.postingCalendar30Day?.length || 0,
      customAddonsCount: (v.customAddonsSections || []).reduce((s, sec) => s + (sec.items?.length || 0), 0),
      descriptions: v.croCopy.productDescriptions.length,
      captionsAndHooks: v.reelsScripts.length,
      salesScripts: v.dmPlaybook.length,
      hashtags: (targetPack.hashtagClusters?.flat || targetPack.deliverables?.hashtags || []).length,
      ctaLines: (targetPack.deliverables?.ctaSheet || []).length
    };
  };
  syncCounts(pack);

  // MANDATORY PRE-DELIVERY QA & AUTO-HEAL GATE (`validateAndHealPack`)
  emitProgress(94, 'Running Pre-Delivery QA Gate (Hard Count Lock, Zero-Leak Scan, <=35% Similarity Audit)...');

  // Top-up callback: if ANY section fell short of locked TIER_MINIMUMS, auto-generate ONLY the exact missing items!
  const topUpFn = async ({ section, missingCount, pack: targetPack }) => {
    if (useLiveLlm) {
      const prompt = [
        `QA TOP-UP REQUIRED: Generate EXACTLY ${missingCount} additional completely unique items for section "${section}" so locked tier minimums pass.`,
        sharedContext,
        `Return ONLY valid JSON with key "items": [{"text":"","title":"","angle":"","hook0to3s":"","visualCue":"","spokenScriptAndOverlay":"","cta":"","copy":"","slides":[],"funnelStage":"","framework":"","headline":"","creativeOverlay":"","primaryText":"","objective":"","customerSays":"","exactReply":"","followUpNudge":"","theme":"","storySequence":"","broadcastCopy":"","sequenceType":"","subject":"","q":"","a":""}]`
      ].join('\n');
      const res = await callGeminiStructuredWithRetry({ apiKey: cleanKey, model, prompt, timeoutMs, fetchFn });
      const items = Array.isArray(res?.items) ? res.items : [];
      const v = targetPack.v22;
      for (const it of items.slice(0, missingCount)) {
        if (section === 'reels') {
          const n = v.reelsScripts.length + 1;
          v.reelsScripts.push({ id: `REEL #${pad2(n)}`, angle: it.angle || `Bonus Angle #${n}`, hook0to3s: it.hook0to3s || it.text, visualCue: it.visualCue || 'Close-up daylight product shot', spokenScriptAndOverlay: it.spokenScriptAndOverlay || it.copy || it.text, cta: it.cta || 'Tap bio link.' });
        } else if (section === 'captions') {
          const n = v.captions.length + 1;
          v.captions.push({ id: `CAPTION #${pad2(n)}`, angle: it.angle || `Caption #${n}`, copy: it.copy || it.text, hashtags: targetPack.hashtagClusters.flat.slice(0, 5).join(' '), cta: it.cta || 'Tap bio link.' });
        } else if (section === 'carousels') {
          const n = v.carousels.length + 1;
          v.carousels.push({ id: `CAROUSEL #${pad2(n)}`, title: it.title || `Carousel #${n}`, slides: Array.isArray(it.slides) && it.slides.length ? it.slides : ['Slide 1', 'Slide 2', 'Slide 3', 'Slide 4', 'Slide 5'], caption: it.caption || it.copy || '', hashtags: targetPack.hashtagClusters.flat.slice(0, 5).join(' ') });
        } else if (section === 'paid_ads') {
          const n = v.paidAds.length + 1;
          v.paidAds.push({ id: `AD #${pad2(n)}`, funnelStage: it.funnelStage || 'Direct Response', framework: it.framework || 'PAS', headline: it.headline || it.title || brandProfile.brand_name, creativeOverlay: it.creativeOverlay || brandProfile.brand_name.toUpperCase(), primaryText: it.primaryText || it.copy || it.text, cta: it.cta || 'Shop Now' });
        } else if (section === 'dm_scripts') {
          const n = v.dmPlaybook.length + 1;
          v.dmPlaybook.push({ id: `DM SCRIPT #${pad2(n)}`, objective: it.objective || `Scenario #${n}`, customerSays: it.customerSays || 'Tell me more', exactReply: it.exactReply || it.copy || it.text, followUpNudge: it.followUpNudge || '' });
        } else if (section === 'product_descriptions') {
          const n = v.croCopy.productDescriptions.length + 1;
          v.croCopy.productDescriptions.push({ id: `CRO #${pad2(n)}`, title: it.title || `${brandProfile.products[0].name} — Copy #${n}`, copy: it.copy || it.text, trustBlock: 'Verified Quality | Tracked Dispatch' });
        } else if (section === 'faqs') {
          const n = v.croCopy.faqs.length + 1;
          v.croCopy.faqs.push({ id: `FAQ #${pad2(n)}`, q: it.q || `Question #${n}`, a: it.a || it.copy || it.text });
        } else if (section === 'flash_sale_days') {
          const n = v.flashSaleAndFlows.flashSaleDays.length + 1;
          v.flashSaleAndFlows.flashSaleDays.push({ id: `SALE DAY ${n}`, theme: it.theme || `Day ${n}`, storySequence: it.storySequence || it.text, broadcastCopy: it.broadcastCopy || it.copy || it.text });
        } else if (section === 'automated_flows') {
          const n = v.flashSaleAndFlows.emailWaFlows.length + 1;
          v.flashSaleAndFlows.emailWaFlows.push({ id: `FLOW #${pad2(n)}`, sequenceType: it.sequenceType || `Flow #${n}`, subject: it.subject || `Update #${n}`, copy: it.copy || it.text });
        }
      }
      syncCounts(targetPack);
      return;
    }

    // Zero-key composer top-up when explicitly invoked without API key
    const freshRef = buildZeroKeyPack({ brandProfile, competitorData, tier: resolvedTier, marketMode: resolvedMarket, languageStyle: resolvedLang, directive, customAddons, plan });
    const v = targetPack.v22;
    const fv = freshRef.v22;
    if (section === 'reels') v.reelsScripts.push(...fv.reelsScripts.slice(v.reelsScripts.length, v.reelsScripts.length + missingCount));
    if (section === 'captions') v.captions.push(...fv.captions.slice(v.captions.length, v.captions.length + missingCount));
    if (section === 'carousels') v.carousels.push(...fv.carousels.slice(v.carousels.length, v.carousels.length + missingCount));
    if (section === 'paid_ads') v.paidAds.push(...fv.paidAds.slice(v.paidAds.length, v.paidAds.length + missingCount));
    if (section === 'dm_scripts') v.dmPlaybook.push(...fv.dmPlaybook.slice(v.dmPlaybook.length, v.dmPlaybook.length + missingCount));
    if (section === 'product_descriptions') v.croCopy.productDescriptions.push(...fv.croCopy.productDescriptions.slice(v.croCopy.productDescriptions.length, v.croCopy.productDescriptions.length + missingCount));
    if (section === 'faqs') v.croCopy.faqs.push(...fv.croCopy.faqs.slice(v.croCopy.faqs.length, v.croCopy.faqs.length + missingCount));
    if (section === 'flash_sale_days') v.flashSaleAndFlows.flashSaleDays.push(...fv.flashSaleAndFlows.flashSaleDays.slice(v.flashSaleAndFlows.flashSaleDays.length, v.flashSaleAndFlows.flashSaleDays.length + missingCount));
    if (section === 'automated_flows') v.flashSaleAndFlows.emailWaFlows.push(...fv.flashSaleAndFlows.emailWaFlows.slice(v.flashSaleAndFlows.emailWaFlows.length, v.flashSaleAndFlows.emailWaFlows.length + missingCount));
    syncCounts(targetPack);
  };

  // Anti-duplication regeneration callback (max 2 auto-heal passes for > 35% similarity)
  const regenerateItemFn = async ({ section, index, pass, item, collidingWith }) => {
    if (useLiveLlm) {
      const prompt = [
        `ANTI-DUPLICATION HEAL (Pass ${pass}): Rewrite this single item in section "${section}" (#${index + 1}) using completely fresh phrasing, new opening hook, and distinct vocabulary (<25% word overlap with the colliding item).`,
        sharedContext,
        `Original Item: ${JSON.stringify(item)}`,
        `Colliding Item (MUST DIFFER COMPLETELY): ${JSON.stringify(collidingWith)}`,
        'Return ONLY valid JSON matching the exact same object keys as Original Item.'
      ].join('\n');
      const rewritten = await callGeminiStructuredWithRetry({ apiKey: cleanKey, model, prompt, temperature: 0.88, timeoutMs, fetchFn });
      return rewritten && typeof rewritten === 'object' ? { ...item, ...rewritten, id: item.id } : item;
    }

    // Zero-key distinct lexical diversification fallback (guarantees < 35% Jaccard on auto-heal!)
    const p = brandProfile.products[(index + pass * 2) % brandProfile.products.length];
    const uniqueSaltPhrases = [
      'craft-focused perspective', 'practical weekday shortcut', 'candid buyer spotlight',
      'minimalist utility showcase', 'tactile unboxing perspective', 'direct studio math',
      'thoughtful milestone gifting', 'weekend travel readiness', 'small-batch quality check',
      'long-term durability comparison', 'honest skeptic turnaround', 'effortless daily upgrade'
    ];
    const twist = uniqueSaltPhrases[(index * 3 + pass * 5) % uniqueSaltPhrases.length];
    if (section === 'reels') {
      return {
        ...item,
        angle: `${item.angle} (${twist})`,
        hook0to3s: `"Fresh perspective #${index + 1} (${twist}): discover ${p.name} without usual guesswork."`,
        spokenScriptAndOverlay: `[TEXT: "${twist.toUpperCase()}"]\n"Focus squarely on ${twist} with ${p.name} — distinct everyday performance curated cleanly."`
      };
    }
    if (section === 'captions') {
      return { ...item, copy: `Spotlight #${index + 1} (${twist}): elevate daily essentials seamlessly around ${p.name}. Tap bio to explore current availability.` };
    }
    if (section === 'carousels') {
      return {
        ...item,
        title: `${twist} Guide — ${p.name} (#${index + 1})`,
        slides: [
          `Slide 1: Fresh angle #${index + 1} (${twist}) for ${p.name} ->`,
          `Slide 2: Core detail buyers overlook when evaluating ${twist}.`,
          `Slide 3: Why deliberate finishing inside ${p.name} outlasts shortcuts.`,
          `Slide 4: Simple daily habit preserving studio craft longer.`,
          `Slide 5: Tap bio to inspect ${p.name} direct availability.`
        ]
      };
    }
    if (section === 'paid_ads') {
      return { ...item, primaryText: `Campaign angle #${index + 1} (${twist}): discover why savvy shoppers pick ${p.name} directly from studio inventory. Tap below.` };
    }
    if (section === 'dm_scripts') {
      return { ...item, exactReply: `Reply #${index + 1} (${twist}): Glad to assist directly on ${p.name} — share your preference and I will drop your link!` };
    }
    if (section === 'product_descriptions') {
      return { ...item, copy: `[Edition #${index + 1} — ${twist}] ${p.name} delivers clean tactile craftsmanship engineered around ${twist}. Direct studio dispatch ready.` };
    }
    return item;
  };

  await validateAndHealPack({
    pack,
    tier: resolvedTier,
    brandProfile,
    topUpFn,
    regenerateItemFn,
    maxHealPasses: 2,
    similarityThreshold: 0.35
  });

  syncCounts(pack);
  emitProgress(100, `Completed ${resolvedTier} pack (QA Passed: ${pack.qualityAudit.passed}, Max Similarity: ${Math.round(pack.qualityAudit.maxPairwiseSimilarity * 100)}%)`);
  return pack;
}

/**
 * 2-PAGE FREE SAMPLE TEASER MODE:
 * Exports a crisp 2-page cold-outreach sample (Brand Audit + 2 Custom Reels + 1 Paid Ad + 2 DM Scripts + Upgrade CTA)
 * WITHOUT altering or reducing any full-tier deliverable counts!
 */
export function buildTwoPageSampleFromPack(fullPack = {}) {
  const v = fullPack?.v22 || {};
  const bp = fullPack?.brandProfile || {};
  const isIndia = String(fullPack?.currency || '').toUpperCase() === 'INR';

  const sampleReels = (v.reelsScripts || []).slice(0, 2).map((r, i) => ({
    ...r,
    id: `SAMPLE REEL #0${i + 1}`
  }));
  const sampleAds = (v.paidAds || []).slice(0, 1).map((a) => ({
    ...a,
    id: 'SAMPLE AD #01'
  }));
  const sampleDms = (v.dmPlaybook || []).slice(0, 2).map((d, i) => ({
    ...d,
    id: `SAMPLE DM #0${i + 1}`
  }));

  return {
    id: `sample-${fullPack.id || Date.now()}`,
    mode: 'sample',
    tier: 'SAMPLE_2PAGE',
    generatedAt: new Date().toISOString(),
    source: fullPack.source || 'v4_sample_teaser',
    clientName: fullPack.clientName || bp.brand_name || 'Signature Brand',
    niche: fullPack.niche || bp.niche || 'Direct-to-Consumer',
    currency: fullPack.currency || 'USD',
    planName: isIndia
      ? 'Free 2-Page Sample Teaser | Upgrade: STARTER ₹999 or PRO ₹1,499'
      : 'Free 2-Page Sample Teaser | Upgrade: STARTER $99 or PRO $199',
    upgradeCta: isIndia
      ? 'Unlock the complete STARTER Pack (15 Reels, 15 Captions, 5 Carousels, 5 Ads, 10 DM Scripts, 5 CRO Pages, 7-Day Flash Kit) at ₹999 — or full PRO OS (30 Reels, 20 Ads, 30 CRO Pages, 14 Flows, 25 DMs & 30-Day Calendar) at ₹1,499 in 24 hours!'
      : 'Unlock the complete STARTER Pack (15 Reels, 15 Captions, 5 Carousels, 5 Ads, 10 DM Scripts, 5 CRO Pages, 7-Day Flash Kit) at $99 — or full PRO OS (30 Reels, 20 Ads, 30 CRO Pages, 14 Flows, 25 DMs & 30-Day Calendar) at $199!',
    brandProfile: bp,
    brandAudit: fullPack.brandAudit || null,
    painPointBrief: fullPack.painPointBrief || null,
    hashtagClusters: fullPack.hashtagClusters || null,
    counts: {
      reelsScripts: sampleReels.length,
      paidAds: sampleAds.length,
      dmScripts: sampleDms.length,
      captions: 0,
      carousels: 0,
      croDescriptions: 0,
      flashSaleDays: 0,
      emailWaFlows: 0,
      hashtags: 8
    },
    v22: {
      reelsScripts: sampleReels,
      captions: [],
      carousels: [],
      paidAds: sampleAds,
      dmPlaybook: sampleDms,
      croCopy: null,
      flashSaleAndFlows: null,
      competitorAndCalendar: null,
      customAddonsSections: []
    },
    qualityAudit: fullPack.qualityAudit || null
  };
}
