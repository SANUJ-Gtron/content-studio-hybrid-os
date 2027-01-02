/* ============================================================================
   Content Studio — Bespoke Procedural 3D Metallic-Glass SVG Micro-Illustrations
   - 100% self-generated vector artwork (zero external images or placeholders)
   - Uses active theme variables (--glass-accent, --gold-bright) + specular
     faceted glass bevels for rich editorial agency depth across all cards &
     empty states
   ============================================================================ */

let studioSvgUid = 0;

function nextUid(prefix) {
  studioSvgUid = (studioSvgUid + 1) % 99999;
  return `${prefix}-${studioSvgUid}`;
}

/**
 * Generates an inline self-contained data-URI preview emblem (zero network calls)
 * for cursor/badge previews when an <img> tag is present.
 */
export const PROCEDURAL_STUDIO_EMBLEM_DATA_URI =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 200">' +
      '<defs>' +
        '<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">' +
          '<stop offset="0%" stop-color="#111C2D"/>' +
          '<stop offset="55%" stop-color="#0B111C"/>' +
          '<stop offset="100%" stop-color="#182233"/>' +
        '</linearGradient>' +
        '<linearGradient id="g" x1="0" y1="0" x2="1" y2="1">' +
          '<stop offset="0%" stop-color="#FFF2B8"/>' +
          '<stop offset="50%" stop-color="#ECD06F"/>' +
          '<stop offset="100%" stop-color="#9A7018"/>' +
        '</linearGradient>' +
      '</defs>' +
      '<rect width="320" height="200" rx="16" fill="url(#bg)"/>' +
      '<path d="M0 148 Q80 112 160 132 T320 118 L320 200 L0 200 Z" fill="rgba(236,208,111,0.12)"/>' +
      '<polygon points="160,34 218,74 196,144 124,144 102,74" fill="rgba(255,255,255,0.06)" stroke="url(#g)" stroke-width="2"/>' +
      '<polygon points="160,52 194,84 160,132 126,84" fill="url(#g)" opacity="0.9"/>' +
      '<circle cx="160" cy="84" r="7" fill="#0E1420"/>' +
    '</svg>'
  );

/**
 * Renders a crisp 3D metallic-glass SVG micro-illustration inside a luminous
 * liquid-glass medallion badge.
 * @param {'analytics'|'revenue'|'outreach'|'agents'|'cashfree'|'crm'|'plans'|'reels'|'settings'} kind
 * @param {'sm'|'md'|'lg'} [size='md']
 */
export function renderStudioEmblem(kind = 'analytics', size = 'md') {
  const id = nextUid(`em-${kind}`);
  const px = size === 'lg' ? 58 : size === 'sm' ? 36 : 46;
  const cls = `studio-emblem-badge is-${size} is-kind-${kind}`;

  const sharedDefs = `
    <defs>
      <linearGradient id="${id}-accent" x1="8%" y1="6%" x2="92%" y2="94%">
        <stop offset="0%" stop-color="#FFF5CE" stop-opacity="0.98"/>
        <stop offset="48%" stop-color="var(--glass-accent, #ECD06F)" stop-opacity="0.95"/>
        <stop offset="100%" stop-color="var(--gold, #9E7316)" stop-opacity="0.78"/>
      </linearGradient>
      <linearGradient id="${id}-glass" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.30"/>
        <stop offset="52%" stop-color="#FFFFFF" stop-opacity="0.06"/>
        <stop offset="100%" stop-color="#0B1220" stop-opacity="0.34"/>
      </linearGradient>
      <radialGradient id="${id}-glow" cx="35%" cy="28%" r="68%">
        <stop offset="0%" stop-color="var(--glass-accent, #ECD06F)" stop-opacity="0.40"/>
        <stop offset="100%" stop-color="var(--glass-accent, #ECD06F)" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect x="2" y="2" width="60" height="60" rx="16" fill="url(#${id}-glow)"/>
  `;

  let body = '';
  switch (kind) {
    case 'revenue':
      // 3D Metallic-Glass Stacked Columns + Luminous Coin Crown
      body = `
        <rect x="11" y="34" width="10" height="19" rx="3.5" fill="url(#${id}-glass)" stroke="rgba(255,255,255,0.28)" stroke-width="1.2"/>
        <rect x="26" y="23" width="11" height="30" rx="3.5" fill="url(#${id}-glass)" stroke="url(#${id}-accent)" stroke-width="1.35"/>
        <rect x="42" y="13" width="11" height="40" rx="3.5" fill="url(#${id}-accent)" opacity="0.92"/>
        <path d="M13 26 L28 17 L47 9" fill="none" stroke="#FFFFFF" stroke-width="1.8" stroke-linecap="round" opacity="0.82"/>
        <circle cx="47" cy="9" r="3" fill="#FFF7D6"/>
        <line x1="8" y1="54" x2="56" y2="54" stroke="rgba(255,255,255,0.22)" stroke-width="1.2" stroke-linecap="round"/>
      `;
      break;

    case 'outreach':
      // Sleek Liquid-Glass Envelope + Luminous Spark Wave (Manual + Sent Emails Inspector)
      body = `
        <rect x="9" y="19" width="46" height="31" rx="7" fill="url(#${id}-glass)" stroke="url(#${id}-accent)" stroke-width="1.6"/>
        <path d="M12 22 L32 37 L52 22" fill="none" stroke="url(#${id}-accent)" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M13 47 L25 36 M51 47 L39 36" stroke="rgba(255,255,255,0.26)" stroke-width="1.2" stroke-linecap="round"/>
        <path d="M48 7 L49.8 11.8 L54.6 13.6 L49.8 15.4 L48 20.2 L46.2 15.4 L41.4 13.6 L46.2 11.8 Z" fill="url(#${id}-accent)"/>
        <circle cx="17" cy="12" r="2.2" fill="#FFF3C4" opacity="0.8"/>
      `;
      break;

    case 'agents':
      // Glowing Multi-Agent Neural Signal Waves & Orbital Core
      body = `
        <ellipse cx="32" cy="32" rx="23" ry="10.5" transform="rotate(-24 32 32)" fill="none" stroke="url(#${id}-accent)" stroke-width="1.4" opacity="0.72"/>
        <ellipse cx="32" cy="32" rx="23" ry="10.5" transform="rotate(34 32 32)" fill="none" stroke="rgba(255,255,255,0.34)" stroke-width="1.2"/>
        <polygon points="32,17 44,24 44,40 32,47 20,40 20,24" fill="url(#${id}-glass)" stroke="url(#${id}-accent)" stroke-width="1.6"/>
        <circle cx="32" cy="32" r="6.5" fill="url(#${id}-accent)"/>
        <circle cx="30" cy="30" r="2.1" fill="#FFFFFF" opacity="0.85"/>
        <circle cx="51" cy="21" r="3" fill="url(#${id}-accent)"/>
        <circle cx="13" cy="43" r="2.4" fill="#FFFFFF" opacity="0.75"/>
      `;
      break;

    case 'cashfree':
      // Metallic Gold-Glass Payment Shield & Faceted Coin Core
      body = `
        <path d="M32 7 L52 15 V31 C52 43.5 43.5 52.8 32 57 C20.5 52.8 12 43.5 12 31 V15 Z" fill="url(#${id}-glass)" stroke="url(#${id}-accent)" stroke-width="1.8"/>
        <path d="M32 13 L46 18.8 V30.5 C46 39.6 40 46.8 32 50.2 C24 46.8 18 39.6 18 30.5 V18.8 Z" fill="rgba(255,255,255,0.06)" stroke="rgba(255,255,255,0.22)" stroke-width="1"/>
        <circle cx="32" cy="31" r="9.5" fill="url(#${id}-accent)" opacity="0.92"/>
        <path d="M27.8 31.2 L30.8 34.2 L36.6 28" fill="none" stroke="#0B111C" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
      `;
      break;

    case 'crm':
      // Faceted Liquid-Glass Client Pipeline Diamond
      body = `
        <polygon points="18,15 46,15 55,28 32,54 9,28" fill="url(#${id}-glass)" stroke="url(#${id}-accent)" stroke-width="1.7" stroke-linejoin="round"/>
        <polygon points="18,15 32,28 9,28" fill="rgba(255,255,255,0.16)"/>
        <polygon points="32,15 46,15 32,28" fill="url(#${id}-accent)" opacity="0.58"/>
        <polygon points="32,28 55,28 32,54" fill="url(#${id}-accent)" opacity="0.34"/>
        <line x1="9" y1="28" x2="55" y2="28" stroke="rgba(255,255,255,0.42)" stroke-width="1.1"/>
        <line x1="32" y1="15" x2="32" y2="54" stroke="rgba(255,255,255,0.28)" stroke-width="1.1"/>
      `;
      break;

    case 'plans':
      // Bespoke Metallic-Glass Offer Matrix Crest
      body = `
        <path d="M11 45 L15 21 L26 30 L32 14 L38 30 L49 21 L53 45 Z" fill="url(#${id}-glass)" stroke="url(#${id}-accent)" stroke-width="1.7" stroke-linejoin="round"/>
        <path d="M26 30 L32 14 L38 30 L32 39 Z" fill="url(#${id}-accent)" opacity="0.88"/>
        <rect x="12" y="48" width="40" height="4.5" rx="2.25" fill="url(#${id}-accent)"/>
        <circle cx="32" cy="11" r="2.5" fill="#FFF4C2"/>
      `;
      break;

    case 'reels':
      // Volumetric Glass Cinema Aperture & Play Prism
      body = `
        <rect x="9" y="14" width="46" height="36" rx="10" fill="url(#${id}-glass)" stroke="url(#${id}-accent)" stroke-width="1.6"/>
        <circle cx="32" cy="32" r="12" fill="rgba(255,255,255,0.06)" stroke="rgba(255,255,255,0.28)" stroke-width="1.2"/>
        <polygon points="28,25 40,32 28,39" fill="url(#${id}-accent)"/>
        <circle cx="16" cy="21" r="2" fill="#FFFFFF" opacity="0.65"/>
        <circle cx="48" cy="43" r="2" fill="url(#${id}-accent)" opacity="0.8"/>
      `;
      break;

    case 'settings':
      // Precision Glass Console Ring & Core
      body = `
        <circle cx="32" cy="32" r="20" fill="url(#${id}-glass)" stroke="url(#${id}-accent)" stroke-width="1.6" stroke-dasharray="9 4"/>
        <circle cx="32" cy="32" r="13" fill="rgba(255,255,255,0.05)" stroke="rgba(255,255,255,0.34)" stroke-width="1.3"/>
        <circle cx="32" cy="32" r="6" fill="url(#${id}-accent)"/>
        <circle cx="30" cy="30" r="1.9" fill="#FFFFFF"/>
      `;
      break;

    case 'analytics':
    default:
      // 3D Gold-Glass Analytics Prism & Ascending Spark Crystal
      body = `
        <polygon points="32,8 54,22 46,49 18,49 10,22" fill="url(#${id}-glass)" stroke="url(#${id}-accent)" stroke-width="1.65" stroke-linejoin="round"/>
        <polygon points="32,8 54,22 32,33" fill="rgba(255,255,255,0.14)"/>
        <polygon points="32,33 54,22 46,49" fill="url(#${id}-accent)" opacity="0.34"/>
        <path d="M18 40 L27 31 L34 35 L46 21" fill="none" stroke="url(#${id}-accent)" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
        <circle cx="46" cy="21" r="3.4" fill="#FFF7D6" stroke="var(--glass-accent, #ECD06F)" stroke-width="1.4"/>
      `;
      break;
  }

  return `
    <span class="${cls}" aria-hidden="true">
      <svg viewBox="0 0 64 64" width="${px}" height="${px}" class="studio-emblem-svg">
        ${sharedDefs}
        ${body}
      </svg>
    </span>
  `;
}
