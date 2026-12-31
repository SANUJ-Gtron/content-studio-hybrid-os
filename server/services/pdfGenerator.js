import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';
import { escapeHtml } from '../lib/security.js';
import { formatMoney } from './aiCoach.js';
import { smartTruncate } from './brandScraper.js';
import { cleanDeliverableText, validateAndSanitizeDeliverablePack } from './qualityValidator.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const FONTS_DIR = path.resolve(__dirname, '../assets/fonts');

const FONT_PATHS = {
  serif: path.join(FONTS_DIR, 'FreeSerif.ttf'),
  serifBold: path.join(FONTS_DIR, 'FreeSerifBold.ttf'),
  sans: path.join(FONTS_DIR, 'FreeSans.ttf'),
  sansBold: path.join(FONTS_DIR, 'FreeSansBold.ttf')
};

const COLORS = {
  obsidian: '#0E0E11',
  obsidianSoft: '#181920',
  gold: '#D4AF37',
  goldLight: '#F3DC8B',
  goldMuted: '#8B7024',
  ivory: '#FAF9F6',
  white: '#FFFFFF',
  charcoal: '#1A1A1E',
  slate: '#4D515B',
  mutedText: '#6B707C',
  copyFill: '#F7F7F8',
  copyBorder: '#E5E2DC',
  cardBorder: '#E2DED5',
  pillBg: '#1A1A1E',
  pillText: '#F3DC8B',
  accentSubBg: '#FBF8F1'
};

function registerFonts(doc) {
  const hasSerif = fs.existsSync(FONT_PATHS.serif) && fs.existsSync(FONT_PATHS.serifBold);
  const hasSans = fs.existsSync(FONT_PATHS.sans) && fs.existsSync(FONT_PATHS.sansBold);

  if (hasSerif) {
    doc.registerFont('LuxurySerif', FONT_PATHS.serif);
    doc.registerFont('LuxurySerifBold', FONT_PATHS.serifBold);
  }
  if (hasSans) {
    doc.registerFont('BodySans', FONT_PATHS.sans);
    doc.registerFont('BodySansBold', FONT_PATHS.sansBold);
  }

  return {
    serif: hasSerif ? 'LuxurySerif' : 'Times-Roman',
    serifBold: hasSerif ? 'LuxurySerifBold' : 'Times-Bold',
    sans: hasSans ? 'BodySans' : 'Helvetica',
    sansBold: hasSans ? 'BodySansBold' : 'Helvetica-Bold'
  };
}

/**
 * Draws the Content Studio bespoke interlocking Gold Crest (diamond shield + fountain-pen nib + spark)
 * in pure PDF vector paths.
 */
function drawVectorGoldCrest(doc, cx, cy, size = 48) {
  const r = size / 2;
  doc.save();

  // Outer faceted diamond frame
  doc.moveTo(cx, cy - r)
    .lineTo(cx + r * 0.88, cy)
    .lineTo(cx, cy + r)
    .lineTo(cx - r * 0.88, cy)
    .closePath()
    .lineWidth(2)
    .strokeColor(COLORS.gold)
    .stroke();

  // Inner refined diamond
  const ri = r * 0.72;
  doc.moveTo(cx, cy - ri)
    .lineTo(cx + ri * 0.86, cy)
    .lineTo(cx, cy + ri)
    .lineTo(cx - ri * 0.86, cy)
    .closePath()
    .lineWidth(0.9)
    .strokeColor(COLORS.goldLight)
    .stroke();

  // Fountain-pen nib vector silhouette inside crest
  doc.moveTo(cx, cy - r * 0.56)
    .lineTo(cx + r * 0.28, cy + r * 0.04)
    .lineTo(cx + r * 0.12, cy + r * 0.44)
    .lineTo(cx - r * 0.12, cy + r * 0.44)
    .lineTo(cx - r * 0.28, cy + r * 0.04)
    .closePath()
    .fillColor(COLORS.gold)
    .fill();

  // Center nib slit & breather hole
  doc.moveTo(cx, cy - r * 0.52)
    .lineTo(cx, cy + r * 0.04)
    .lineWidth(1.2)
    .strokeColor(COLORS.obsidian)
    .stroke();
  doc.circle(cx, cy + r * 0.08, r * 0.08)
    .fillColor(COLORS.obsidian)
    .fill();

  // Editorial 4-point spark at top
  const sy = cy - r * 0.78;
  doc.moveTo(cx, sy - 4)
    .lineTo(cx + 2, sy)
    .lineTo(cx, sy + 4)
    .lineTo(cx - 2, sy)
    .closePath()
    .fillColor(COLORS.goldLight)
    .fill();

  doc.restore();
}

function sanitizePdfText(str = '') {
  // Strip raw LaTeX/math syntax, phone/email leaks, duplicated frameworks, markdown **, and non-BMP emojis
  return cleanDeliverableText(String(str ?? ''))
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '')
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function collectPackSections(pkg) {
  const v = pkg?.v22 || {};
  const sections = [];

  if (Array.isArray(v.reelsScripts) && v.reelsScripts.length > 0) {
    sections.push({
      id: 'sec-reels',
      anchor: 'reels',
      number: '01',
      title: 'VIRAL REELS & SHORTS SALES SCRIPTS',
      countLabel: `${v.reelsScripts.length} Scripts`,
      kind: 'reels',
      items: v.reelsScripts
    });
  }
  if (Array.isArray(v.captions) && v.captions.length > 0) {
    sections.push({
      id: 'sec-captions',
      anchor: 'captions',
      number: '02',
      title: 'HIGH-CONVERTING SOCIAL CAPTIONS',
      countLabel: `${v.captions.length} Captions`,
      kind: 'captions',
      items: v.captions
    });
  }
  if (Array.isArray(v.carousels) && v.carousels.length > 0) {
    sections.push({
      id: 'sec-carousels',
      anchor: 'carousels',
      number: '03',
      title: 'MULTI-SLIDE CAROUSEL COPY DECKS',
      countLabel: `${v.carousels.length} Carousels`,
      kind: 'carousels',
      items: v.carousels
    });
  }
  if (Array.isArray(v.paidAds) && v.paidAds.length > 0) {
    sections.push({
      id: 'sec-ads',
      anchor: 'ads',
      number: '04',
      title: 'PAID ADS CONVERSION VAULT (PAS / AIDA)',
      countLabel: `${v.paidAds.length} Ad Copies`,
      kind: 'ads',
      items: v.paidAds
    });
  }
  if (Array.isArray(v.dmPlaybook) && v.dmPlaybook.length > 0) {
    sections.push({
      id: 'sec-dm-playbook',
      anchor: 'dm-playbook',
      number: '05',
      title: 'WHATSAPP & DM CLOSING PLAYBOOK',
      countLabel: `${v.dmPlaybook.length} Closing Scripts`,
      kind: 'dm',
      items: v.dmPlaybook
    });
  }
  if (v.croCopy?.productDescriptions?.length > 0) {
    sections.push({
      id: 'sec-cro-copy',
      anchor: 'cro-copy',
      number: '06',
      title: 'CRO PRODUCT, BIO & LANDING COPY',
      countLabel: `${v.croCopy.productDescriptions.length} Descriptions + Bio`,
      kind: 'cro',
      croCopy: v.croCopy
    });
  }
  const hasFlash = (v.flashSaleAndFlows?.flashSaleDays?.length || 0) > 0;
  const hasFlows = (v.flashSaleAndFlows?.emailWaFlows?.length || 0) > 0;
  if (hasFlash || hasFlows) {
    sections.push({
      id: 'sec-flows',
      anchor: 'flows',
      number: '07',
      title: 'FLASH SALE KIT & AUTOMATED REVENUE FLOWS',
      countLabel: `${v.flashSaleAndFlows.flashSaleDays.length} Sale Days${hasFlows ? ` | ${v.flashSaleAndFlows.emailWaFlows.length} Flows` : ''}`,
      kind: 'flows',
      flashSaleDays: v.flashSaleAndFlows.flashSaleDays || [],
      emailWaFlows: v.flashSaleAndFlows.emailWaFlows || []
    });
  }
  if (v.competitorAndCalendar) {
    sections.push({
      id: 'sec-calendar',
      anchor: 'calendar',
      number: '08',
      title: 'COMPETITOR TEARDOWN & 30-DAY CALENDAR',
      countLabel: 'Audit | 30-Day Plan',
      kind: 'calendar',
      data: v.competitorAndCalendar
    });
  }
  if (Array.isArray(v.customAddonsSections) && v.customAddonsSections.length > 0) {
    const totalCustom = v.customAddonsSections.reduce((s, x) => s + (x.items?.length || 0), 0);
    sections.push({
      id: 'sec-addons',
      anchor: 'addons',
      number: '09',
      title: 'CUSTOM ADD-ON DELIVERABLES',
      countLabel: `${totalCustom} Custom Assets`,
      kind: 'addons',
      groups: v.customAddonsSections
    });
  }

  // Renumber sequentially (01, 02, 03...) so preview or starter packs never show gaps
  sections.forEach((sec, idx) => {
    sec.number = String(idx + 1).padStart(2, '0');
  });
  return sections;
}

/**
 * Generates a true selectable UTF-8 vector PDF buffer using PDFKit + bundled Unicode fonts
 * (supporting English, Hinglish, Hindi Devanagari `हिंदी`, and `₹` Rupee cleanly).
 *
 * - Page 1: Luxury Matte Obsidian (`#0E0E11`) & Gold (`#D4AF37`) Cover + Vector Crest + KPI Strip
 * - Page 2+: Crisp White/Ivory interior (`#FFFFFF`/`#FAF9F6`), dark charcoal text (`#1A1A1E`),
 *            11pt min body text, single-column copy-paste cards (zero mid-card splits!),
 *            clickable internal PDF TOC anchors, and running headers/footers (`Page X of Y`).
 */
export function generateLuxuryVectorPdfBuffer({
  pkg: rawPkg,
  client = null,
  mode = 'full',
  settings = {}
}) {
  // Always enforce quality validation & sanitization before rendering a single PDF byte!
  const pkg = rawPkg && !rawPkg.qualityAudit
    ? validateAndSanitizeDeliverablePack(structuredClone(rawPkg), rawPkg?.brandProfile || client?.brandProfile || null)
    : rawPkg;

  return new Promise((resolve, reject) => {
    const chunks = [];
    const doc = new PDFDocument({
      size: 'A4',
      margin: 0,
      bufferPages: true,
      info: {
        Title: `${sanitizePdfText(pkg?.clientName || client?.name || 'Client')} — Content Studio ${mode === 'preview' ? 'Custom Preview' : 'AI Sales-Booster Pack'}`,
        Author: sanitizePdfText(settings?.agencyName || 'Content Studio'),
        Subject: `${sanitizePdfText(pkg?.planName || 'AI Sales-Booster Growth Pack')} (Copy-Paste Ready)`,
        Creator: 'Content Studio Hybrid OS V3'
      }
    });

    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const fonts = registerFonts(doc);
    const pageW = doc.page.width;   // 595.28
    const pageH = doc.page.height;  // 841.89
    const marginX = 52;             // ~18.4mm
    const contentW = pageW - marginX * 2;
    const topSafe = 66;
    const bottomSafe = pageH - 58;

    const brandName = sanitizePdfText(pkg?.clientName || client?.name || 'Valued Brand');
    const planName = sanitizePdfText(pkg?.planName || client?.planName || 'AI Sales-Booster Growth Pack');
    const agencyName = sanitizePdfText(settings?.agencyName || 'Content Studio');
    const dateLabel = new Date(pkg?.generatedAt || Date.now()).toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric'
    });
    const sections = collectPackSections(pkg);
    const isPreview = mode === 'preview' || pkg?.mode === 'preview';

    // Track per-page section label for clean running headers
    const pageSections = ['COVER'];
    let currentSectionHeader = 'Quick-Start & Table of Contents';
    let cursorY = topSafe;

    // ------------------------------------------------------------------
    // PAGE 1 — LUXURY MATTE OBSIDIAN & GOLD COVER PAGE
    // ------------------------------------------------------------------
    doc.rect(0, 0, pageW, pageH).fill(COLORS.obsidian);

    // Subtle luxury architectural gold borders
    doc.rect(24, 24, pageW - 48, pageH - 48)
      .lineWidth(1.4)
      .strokeColor(COLORS.gold)
      .stroke();
    doc.rect(31, 31, pageW - 62, pageH - 62)
      .lineWidth(0.5)
      .strokeColor(COLORS.goldMuted)
      .stroke();

    // Top studio crest & brand line
    drawVectorGoldCrest(doc, pageW / 2, 108, 60);

    doc.font(fonts.sansBold)
      .fontSize(10.5)
      .fillColor(COLORS.goldLight)
      .text(`${agencyName.toUpperCase()}  •  HYBRID OS`, marginX, 152, {
        width: contentW,
        align: 'center',
        characterSpacing: 2.2
      });

    // Gold hairline divider
    doc.moveTo(pageW / 2 - 70, 178)
      .lineTo(pageW / 2 + 70, 178)
      .lineWidth(1)
      .strokeColor(COLORS.gold)
      .stroke();

    // Bold Serif Editorial Title
    const coverTitle = isPreview
      ? '2-Page Custom Brand\nConversion Preview'
      : 'AI Sales-Booster\nGrowth Pack';
    doc.font(fonts.serifBold)
      .fontSize(34)
      .fillColor(COLORS.white)
      .text(coverTitle, marginX, 200, {
        width: contentW,
        align: 'center',
        lineGap: 4
      });

    // Prepared Exclusively For block
    doc.font(fonts.sans)
      .fontSize(11)
      .fillColor('#B6B0A2')
      .text('PREPARED EXCLUSIVELY FOR', marginX, 314, {
        width: contentW,
        align: 'center',
        characterSpacing: 1.5
      });

    doc.font(fonts.serifBold)
      .fontSize(26)
      .fillColor(COLORS.gold)
      .text(brandName, marginX, 336, {
        width: contentW,
        align: 'center'
      });

    // Package Tier & Date Badge Pill
    const badgeText = `${planName}  •  ${dateLabel}`;
    doc.font(fonts.sansBold).fontSize(10.5);
    const badgeW = Math.min(contentW, Math.max(240, doc.widthOfString(badgeText) + 38));
    const badgeX = (pageW - badgeW) / 2;
    doc.roundedRect(badgeX, 384, badgeW, 30, 15)
      .fillColor(COLORS.obsidianSoft)
      .fill();
    doc.roundedRect(badgeX, 384, badgeW, 30, 15)
      .lineWidth(1)
      .strokeColor(COLORS.gold)
      .stroke();
    doc.fillColor(COLORS.goldLight)
      .text(badgeText, badgeX + 10, 393, { width: badgeW - 20, align: 'center' });

    // If Preview Mode (or painPointBrief exists), showcase concise Revenue-Leak Diagnosis right on Cover!
    const brief = pkg?.painPointBrief;
    if (brief?.brand_observation) {
      const diagY = 442;
      doc.roundedRect(marginX, diagY, contentW, 182, 10)
        .fillColor('#15171D')
        .fill();
      doc.roundedRect(marginX, diagY, contentW, 182, 10)
        .lineWidth(0.9)
        .strokeColor(COLORS.goldMuted)
        .stroke();

      doc.font(fonts.sansBold)
        .fontSize(10.5)
        .fillColor(COLORS.gold)
        .text('CUSTOM REVENUE-LEAK DIAGNOSIS', marginX + 18, diagY + 14, { width: contentW - 36 });

      doc.font(fonts.sans)
        .fontSize(10.5)
        .fillColor('#ECE8DF')
        .text(`Brand Note: ${sanitizePdfText(brief.brand_observation)}`, marginX + 18, diagY + 34, {
          width: contentW - 36,
          lineGap: 3
        });

      const leaks = Array.isArray(brief.revenue_leaks) ? brief.revenue_leaks.slice(0, 2) : [];
      let ly = doc.y + 8;
      for (let i = 0; i < leaks.length; i += 1) {
        doc.font(fonts.sans)
          .fontSize(10)
          .fillColor('#C9C3B4')
          .text(`• Leak ${i + 1}: ${sanitizePdfText(leaks[i])}`, marginX + 18, ly, {
            width: contentW - 36,
            lineGap: 2.5
          });
        ly = doc.y + 5;
      }
    }

    // Cover Bottom KPI Summary Strip
    const c = pkg?.counts || {};
    const kpiBoxes = isPreview
      ? [
          { num: '01', label: 'Viral Reel Script' },
          { num: '01', label: 'Paid Ad + Hooks' },
          { num: '02', label: 'DM Closers' },
          { num: '24H', label: 'Full Pack Delivery' }
        ]
      : [
          { num: String(c.reelsScripts || 0), label: 'Reels Scripts' },
          { num: String((c.captions || 0) + (c.carousels || 0)), label: 'Captions & Slides' },
          { num: String(c.paidAds || 0), label: 'Paid Ads' },
          { num: String(c.dmScripts || 0), label: 'DM Closers' },
          { num: String((c.croDescriptions || 0) + (c.emailWaFlows || 0) + (c.customAddonsCount || 0)), label: 'CRO & Flows' }
        ];

    const stripY = 656;
    const gap = 10;
    const boxW = (contentW - gap * (kpiBoxes.length - 1)) / kpiBoxes.length;
    kpiBoxes.forEach((box, idx) => {
      const bx = marginX + idx * (boxW + gap);
      doc.roundedRect(bx, stripY, boxW, 68, 8)
        .fillColor(COLORS.obsidianSoft)
        .fill();
      doc.roundedRect(bx, stripY, boxW, 68, 8)
        .lineWidth(0.9)
        .strokeColor(COLORS.gold)
        .stroke();
      doc.font(fonts.serifBold)
        .fontSize(21)
        .fillColor(COLORS.goldLight)
        .text(box.num, bx + 4, stripY + 12, { width: boxW - 8, align: 'center' });
      doc.font(fonts.sans)
        .fontSize(8.5)
        .fillColor('#D6D2C7')
        .text(box.label, bx + 4, stripY + 42, { width: boxW - 8, align: 'center' });
    });

    doc.font(fonts.sans)
      .fontSize(9.5)
      .fillColor('#9E988A')
      .text(
        '100% Selectable Copy-Paste Interior  |  Single-Column Mobile-Friendly Reading  |  Confidential',
        marginX,
        760,
        { width: contentW, align: 'center' }
      );

    // ------------------------------------------------------------------
    // INTERIOR HELPER ENGINE (Strict Light Background, Zero Mid-Card Splits!)
    // ------------------------------------------------------------------
    function startInteriorPage(sectionLabel = currentSectionHeader) {
      doc.addPage({ size: 'A4', margin: 0 });
      doc.rect(0, 0, pageW, pageH).fill(COLORS.ivory);
      currentSectionHeader = sectionLabel;
      pageSections.push(sectionLabel);
      cursorY = topSafe;
    }

    function ensureSpace(neededHeight, sectionLabel = currentSectionHeader) {
      if (cursorY + neededHeight > bottomSafe) {
        startInteriorPage(sectionLabel);
      }
    }

    function measureTextH(text, fontName, fontSize, width, lineGap = 4.5) {
      doc.font(fontName).fontSize(fontSize);
      return doc.heightOfString(sanitizePdfText(text), { width, lineGap });
    }

    function drawSectionDivider(sec) {
      // Never orphan a section header at the bottom of a page!
      ensureSpace(175, `${sec.number} | ${sec.title}`);
      currentSectionHeader = `${sec.number} | ${sec.title}`;
      pageSections[pageSections.length - 1] = currentSectionHeader;

      // Named PDF destination for clickable Page 2 Table of Contents!
      doc.addNamedDestination(sec.id);

      const y = cursorY;
      // Number pill
      doc.roundedRect(marginX, y, 34, 24, 5).fillColor(COLORS.gold).fill();
      doc.font(fonts.sansBold)
        .fontSize(11)
        .fillColor(COLORS.obsidian)
        .text(sec.number, marginX, y + 5, { width: 34, align: 'center' });

      // Serif heading
      doc.font(fonts.serifBold)
        .fontSize(16)
        .fillColor(COLORS.charcoal)
        .text(sec.title, marginX + 44, y + 2, { width: contentW - 44 });

      // Subtle gold accent rule
      doc.moveTo(marginX, y + 32)
        .lineTo(marginX + contentW, y + 32)
        .lineWidth(1.2)
        .strokeColor(COLORS.gold)
        .stroke();

      cursorY = y + 46;
    }

    /**
     * Renders a single-column Copy-Paste-First Content Card with exact height pre-measurement
     * so ZERO cards ever split mid-card across page breaks!
     *
     * Every block inside `copyBlocks` sits in a dedicated `#F7F7F8` Pure Copy Box containing
     * ONLY clean ready-to-paste copy (no meta instructions mixed inside).
     */
    function drawCopyCard({
      badge = 'ASSET #01',
      title = '',
      usageTip = '',
      copyBlocks = [], // [{ label: 'HOOK (0-3s)', text: '...' }]
      hashtagText = '',
      compact = false
    }) {
      const cardPad = compact ? 7.5 : 14;
      const innerW = contentW - cardPad * 2;
      const copyPadX = compact ? 10 : 13;
      const copyPadY = compact ? 4.5 : 11;
      const bodyFontSize = compact ? 9.2 : 11.2;
      const bodyLineGap = compact ? 1.8 : 4.8;

      const titleH = title ? measureTextH(title, fonts.sansBold, compact ? 10 : 11.5, innerW - 115, 2) : 0;
      const headerH = Math.max(compact ? 17 : 22, titleH + 2);
      const tipH = usageTip ? measureTextH(`Tip: ${usageTip}`, fonts.sans, 9.2, innerW, 2) + 4 : 0;

      const measuredBlocks = copyBlocks
        .filter((b) => sanitizePdfText(b.text))
        .map((b) => {
          const cleanText = compact
            ? sanitizePdfText(b.text).replace(/\n{2,}/g, '\n')
            : sanitizePdfText(b.text);
          const lblH = b.label ? (compact ? 11.5 : 15) : 0;
          const txtH = measureTextH(cleanText, fonts.sans, bodyFontSize, innerW - copyPadX * 2, bodyLineGap);
          const boxH = txtH + copyPadY * 2;
          return { label: b.label, text: cleanText, lblH, txtH, boxH };
        });

      let blocksTotalH = 0;
      for (const mb of measuredBlocks) {
        blocksTotalH += mb.lblH + mb.boxH + (compact ? 4 : 10);
      }

      let hashBoxH = 0;
      const cleanHash = sanitizePdfText(hashtagText);
      if (cleanHash) {
        hashBoxH = measureTextH(cleanHash, fonts.sans, compact ? 8.8 : 10, innerW - copyPadX * 2, compact ? 1.8 : 3) + (compact ? 11 : 18) + (compact ? 3 : 8);
      }

      const totalH = cardPad + headerH + tipH + (compact ? 3 : 6) + blocksTotalH + hashBoxH + (compact ? 2 : 6);

      // Guaranteed zero mid-card page break!
      if (totalH <= (bottomSafe - topSafe)) {
        ensureSpace(totalH + (compact ? 5 : 14));
      } else {
        ensureSpace(180);
      }

      const startY = cursorY;

      // White card shell with crisp subtle border
      doc.roundedRect(marginX, startY, contentW, totalH, 9)
        .fillColor(COLORS.white)
        .fill();
      doc.roundedRect(marginX, startY, contentW, totalH, 9)
        .lineWidth(0.9)
        .strokeColor(COLORS.cardBorder)
        .stroke();

      // Left subtle gold accent bar on card
      doc.rect(marginX, startY + 8, 3, totalH - 16)
        .fillColor(COLORS.gold)
        .fill();

      let y = startY + cardPad;

      // Card Header Bar: Pill badge + Title
      doc.font(fonts.sansBold).fontSize(compact ? 8 : 9);
      const pillW = Math.min(138, Math.max(76, doc.widthOfString(badge) + 16));
      doc.roundedRect(marginX + cardPad, y, pillW, compact ? 16 : 20, 4).fillColor(COLORS.pillBg).fill();
      doc.fillColor(COLORS.pillText).text(badge, marginX + cardPad, y + (compact ? 3.5 : 5), { width: pillW, align: 'center' });

      if (title) {
        doc.font(fonts.sansBold)
          .fontSize(compact ? 10 : 11.2)
          .fillColor(COLORS.charcoal)
          .text(sanitizePdfText(title), marginX + cardPad + pillW + 10, y + 2, {
            width: innerW - pillW - 10,
            lineGap: 2
          });
      }

      y += headerH + (compact ? 1.5 : 3);

      if (usageTip) {
        doc.font(fonts.sans)
          .fontSize(9.2)
          .fillColor(COLORS.mutedText)
          .text(`Tip: ${sanitizePdfText(usageTip)}`, marginX + cardPad, y, { width: innerW, lineGap: 2 });
        y += tipH;
      }

      y += compact ? 2 : 3;

      // Stacked Pure Copy Boxes (#F7F7F8) — ZERO multi-column tables!
      for (const mb of measuredBlocks) {
        if (mb.label) {
          doc.font(fonts.sansBold)
            .fontSize(compact ? 7.6 : 8.8)
            .fillColor(COLORS.goldMuted)
            .text(mb.label.toUpperCase(), marginX + cardPad, y, { width: innerW });
          y += mb.lblH;
        }

        doc.roundedRect(marginX + cardPad, y, innerW, mb.boxH, 7)
          .fillColor(COLORS.copyFill)
          .fill();
        doc.roundedRect(marginX + cardPad, y, innerW, mb.boxH, 7)
          .lineWidth(0.8)
          .strokeColor(COLORS.copyBorder)
          .stroke();

        doc.font(fonts.sans)
          .fontSize(bodyFontSize)
          .fillColor(COLORS.charcoal)
          .text(mb.text, marginX + cardPad + copyPadX, y + copyPadY, {
            width: innerW - copyPadX * 2,
            lineGap: bodyLineGap
          });

        y += mb.boxH + (compact ? 4 : 10);
      }

      // Separate Hashtag / CTA Sub-Box
      if (cleanHash) {
        const subH = hashBoxH - (compact ? 3 : 8);
        doc.roundedRect(marginX + cardPad, y, innerW, subH, 6)
          .fillColor(COLORS.accentSubBg)
          .fill();
        doc.roundedRect(marginX + cardPad, y, innerW, subH, 6)
          .lineWidth(0.7)
          .strokeColor(COLORS.copyBorder)
          .stroke();
        doc.font(fonts.sans)
          .fontSize(compact ? 8.8 : 9.8)
          .fillColor(COLORS.slate)
          .text(cleanHash, marginX + cardPad + copyPadX, y + (compact ? 4.5 : 8), {
            width: innerW - copyPadX * 2,
            lineGap: compact ? 1.8 : 3
          });
      }

      cursorY = startY + totalH + (compact ? 5.5 : 14);
    }

    // ------------------------------------------------------------------
    // PAGE 2 — QUICK-START + CLICKABLE TABLE OF CONTENTS (Full Pack)
    // OR COMPACT SINGLE-PAGE COPY-PASTE PREVIEW SHEET (2-Page Preview Mode!)
    // ------------------------------------------------------------------
    if (isPreview) {
      startInteriorPage('Custom 2-Page Copy-Paste Preview');

      doc.font(fonts.serifBold)
        .fontSize(14.5)
        .fillColor(COLORS.charcoal)
        .text(`Ready-to-Use Preview Assets for ${brandName}`, marginX, cursorY, { width: contentW });
      cursorY += 18;
      doc.font(fonts.sans)
        .fontSize(9.2)
        .fillColor(COLORS.slate)
        .text('Drag-select inside any grey box below to copy clean, ready-to-post copy immediately.', marginX, cursorY, { width: contentW });
      cursorY += 14;

      const v = pkg?.v22 || {};
      if (v.reelsScripts?.[0]) {
        const r = v.reelsScripts[0];
        drawCopyCard({
          badge: r.id,
          title: r.angle,
          compact: true,
          copyBlocks: [
            { label: 'HOOK (0-3s)', text: r.hook0to3s },
            { label: 'VISUAL CUE | SPOKEN SCRIPT | CTA', text: `${r.visualCue}\n${r.spokenScriptAndOverlay}\nCTA: ${r.cta}` }
          ]
        });
      }

      if (v.paidAds?.[0]) {
        const ad = v.paidAds[0];
        const cleanFw = sanitizePdfText(ad.framework || 'PAS');
        const cleanStage = sanitizePdfText(ad.funnelStage || 'Direct Response')
          .replace(new RegExp(`\\s*\\(\\s*${cleanFw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\)`, 'gi'), '')
          .trim();
        drawCopyCard({
          badge: ad.id,
          title: `${cleanStage || 'Paid Ad'} — ${cleanFw} Framework`,
          compact: true,
          copyBlocks: [
            { label: 'HEADLINE & AD PRIMARY COPY', text: `${ad.headline}\n${ad.primaryText}` }
          ],
          hashtagText: ad.hashtags || `CTA Button: ${ad.cta}`
        });
      }

      const previewDms = (v.dmPlaybook || []).slice(0, 2);
      if (previewDms.length > 0) {
        drawCopyCard({
          badge: 'DM SCRIPT #01 & #02',
          title: 'WhatsApp & Instagram Objection-Closing Replies',
          compact: true,
          copyBlocks: previewDms.map((dm) => ({
            label: `${dm.id} | CUSTOMER SAYS: ${dm.customerSays}`,
            text: dm.exactReply
          }))
        });
      }
    } else {
      // FULL PACK: Page 2 = Quick-Start Launch Guide + Clickable TOC!
      startInteriorPage('Quick-Start Launch Guide & Contents');

      // Quick-Start Box
      const qsY = cursorY;
      doc.roundedRect(marginX, qsY, contentW, 134, 10)
        .fillColor(COLORS.white)
        .fill();
      doc.roundedRect(marginX, qsY, contentW, 134, 10)
        .lineWidth(1.1)
        .strokeColor(COLORS.gold)
        .stroke();

      doc.font(fonts.serifBold)
        .fontSize(15)
        .fillColor(COLORS.charcoal)
        .text('How to Launch & Drive Sales in 15 Minutes', marginX + 16, qsY + 14, { width: contentW - 32 });

      const steps = [
        '1. Film 2 Reels today using Section 01 scripts (each takes under 3 minutes on a smartphone).',
        '2. Save Section 05 DM & WhatsApp replies into Instagram / WhatsApp Business Quick Replies.',
        '3. Launch 1–2 Paid Ads from Section 04 with your best product photo or Reel clip.',
        '4. Copy straight from any grey Pure Copy Box — zero notes mixed in, 100% paste-ready.'
      ];
      let sy = qsY + 40;
      for (const s of steps) {
        doc.font(fonts.sans)
          .fontSize(11)
          .fillColor(COLORS.charcoal)
          .text(s, marginX + 16, sy, { width: contentW - 32, lineGap: 3 });
        sy = doc.y + 4;
      }

      cursorY = qsY + 154;

      // Clickable Table of Contents
      doc.font(fonts.serifBold)
        .fontSize(18)
        .fillColor(COLORS.charcoal)
        .text('Table of Contents (Clickable Jump Links)', marginX, cursorY, { width: contentW });
      cursorY += 28;

      doc.moveTo(marginX, cursorY)
        .lineTo(marginX + contentW, cursorY)
        .lineWidth(1)
        .strokeColor(COLORS.gold)
        .stroke();
      cursorY += 14;

      for (const sec of sections) {
        ensureSpace(34, 'Table of Contents');
        const rowY = cursorY;

        doc.roundedRect(marginX, rowY, contentW, 28, 6)
          .fillColor(COLORS.white)
          .fill();
        doc.roundedRect(marginX, rowY, contentW, 28, 6)
          .lineWidth(0.7)
          .strokeColor(COLORS.cardBorder)
          .stroke();

        doc.font(fonts.sansBold)
          .fontSize(10.5)
          .fillColor(COLORS.goldMuted)
          .text(sec.number, marginX + 12, rowY + 7, { width: 26 });

        doc.font(fonts.sansBold)
          .fontSize(11)
          .fillColor(COLORS.charcoal)
          .text(sec.title, marginX + 42, rowY + 7, { width: contentW - 175 });

        doc.font(fonts.sans)
          .fontSize(9.8)
          .fillColor(COLORS.mutedText)
          .text(sec.countLabel, marginX + contentW - 132, rowY + 8, { width: 120, align: 'right' });

        // True internal clickable PDF anchor link!
        doc.goTo(marginX, rowY, contentW, 28, sec.id);

        cursorY += 35;
      }

      // Render every full section in clean single-column pages
      for (const sec of sections) {
        startInteriorPage(`${sec.number} | ${sec.title}`);
        drawSectionDivider(sec);

        if (sec.kind === 'reels') {
          for (const r of sec.items) {
            drawCopyCard({
              badge: r.id,
              title: r.angle,
              usageTip: r.usageTip,
              copyBlocks: [
                { label: 'HOOK (0-3s)', text: r.hook0to3s },
                { label: 'VISUAL CUE', text: r.visualCue },
                { label: 'SPOKEN SCRIPT / TEXT OVERLAY', text: r.spokenScriptAndOverlay },
                { label: 'CTA', text: r.cta }
              ]
            });
          }
        } else if (sec.kind === 'captions') {
          for (const cap of sec.items) {
            drawCopyCard({
              badge: cap.id,
              title: cap.angle,
              usageTip: cap.usageTip,
              copyBlocks: [
                { label: 'READY-TO-PASTE CAPTION', text: cap.copy }
              ],
              hashtagText: `${cap.hashtags || ''}${cap.cta ? `\nCTA: ${cap.cta}` : ''}`
            });
          }
        } else if (sec.kind === 'carousels') {
          for (const car of sec.items) {
            drawCopyCard({
              badge: car.id,
              title: car.title,
              usageTip: car.usageTip,
              copyBlocks: [
                { label: 'MULTI-SLIDE DECK COPY', text: (car.slides || []).join('\n') },
                { label: 'POST CAPTION', text: car.caption }
              ],
              hashtagText: car.hashtags || ''
            });
          }
        } else if (sec.kind === 'ads') {
          for (const ad of sec.items) {
            const cleanFw = sanitizePdfText(ad.framework || 'PAS');
            const cleanStage = sanitizePdfText(ad.funnelStage || 'Direct Response')
              .replace(new RegExp(`\\s*\\(\\s*${cleanFw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\)`, 'gi'), '')
              .trim();
            drawCopyCard({
              badge: ad.id,
              title: `${cleanStage || 'Paid Ad'} — ${cleanFw} Framework`,
              usageTip: ad.usageTip,
              copyBlocks: [
                { label: 'AD HEADLINE & CREATIVE OVERLAY', text: `Headline: ${ad.headline}\nOverlay: ${ad.creativeOverlay}` },
                { label: 'PRIMARY AD COPY (READY TO PASTE)', text: ad.primaryText }
              ],
              hashtagText: `Call-To-Action Button: ${ad.cta}`
            });
          }
        } else if (sec.kind === 'dm') {
          for (const dm of sec.items) {
            drawCopyCard({
              badge: dm.id,
              title: dm.objective,
              usageTip: dm.usageTip,
              copyBlocks: [
                { label: 'CUSTOMER SAYS', text: dm.customerSays },
                { label: 'EXACT COPY-PASTE REPLY', text: dm.exactReply },
                ...(dm.followUpNudge ? [{ label: 'FOLLOW-UP NUDGE (IF SILENT)', text: dm.followUpNudge }] : [])
              ]
            });
          }
        } else if (sec.kind === 'cro') {
          const cro = sec.croCopy;
          drawCopyCard({
            badge: 'IG BIO',
            title: 'Conversion-Focused Instagram Bio Rewrite',
            usageTip: 'Paste straight into Instagram / TikTok profile bio',
            copyBlocks: [{ label: 'BIO COPY', text: cro.igBioRewrite }]
          });
          if (cro.landingHero) {
            drawCopyCard({
              badge: 'HERO CRO',
              title: 'Homepage / Landing Page Above-the-Fold Copy',
              usageTip: 'Use for Shopify / website hero headline, subheadline & button',
              copyBlocks: [
                {
                  label: 'HERO SECTION COPY',
                  text: `${cro.landingHero.headline}\n\n${cro.landingHero.subheadline}\n\nCTA Button: ${cro.landingHero.ctaButton}\nTrust Strip: ${cro.landingHero.trustStrip}`
                }
              ]
            });
          }
          for (const prod of cro.productDescriptions || []) {
            drawCopyCard({
              badge: prod.id,
              title: prod.title,
              usageTip: prod.usageTip,
              copyBlocks: [{ label: 'CRO PRODUCT DESCRIPTION', text: prod.copy }],
              hashtagText: prod.trustBlock || ''
            });
          }
        } else if (sec.kind === 'flows') {
          for (const day of sec.flashSaleDays || []) {
            drawCopyCard({
              badge: day.id,
              title: day.theme,
              usageTip: day.usageTip,
              copyBlocks: [
                { label: 'DAILY STORY SEQUENCE', text: day.storySequence },
                { label: 'WHATSAPP / EMAIL BROADCAST COPY', text: day.broadcastCopy }
              ]
            });
          }
          for (const fl of sec.emailWaFlows || []) {
            drawCopyCard({
              badge: fl.id,
              title: fl.sequenceType,
              usageTip: fl.usageTip,
              copyBlocks: [
                { label: 'SUBJECT LINE', text: fl.subject },
                { label: 'EMAIL / WHATSAPP FLOW BODY', text: fl.copy }
              ]
            });
          }
        } else if (sec.kind === 'calendar') {
          const data = sec.data || {};
          for (let i = 0; i < (data.competitorTeardown || []).length; i += 1) {
            const cItem = data.competitorTeardown[i];
            drawCopyCard({
              badge: `COMP #0${i + 1}`,
              title: cItem.competitor,
              copyBlocks: [
                { label: 'COMPETITOR GAP & YOUR WINNING EDGE', text: `Weakness: ${cItem.weakness}\nWinning Angle: ${cItem.winningAngle}` }
              ]
            });
          }
          if (Array.isArray(data.offerPsychology) && data.offerPsychology.length > 0) {
            drawCopyCard({
              badge: 'OFFER OS',
              title: 'Offer Engineering & Pricing Psychology Blueprint',
              copyBlocks: [{ label: 'REVENUE LEVERS', text: data.offerPsychology.map((o, idx) => `${idx + 1}. ${o}`).join('\n') }]
            });
          }
          if (Array.isArray(data.postingCalendar30Day) && data.postingCalendar30Day.length > 0) {
            // Chunk into 3 clean 10-day cards so zero card overflows page height!
            for (let start = 0; start < data.postingCalendar30Day.length; start += 10) {
              const slice = data.postingCalendar30Day.slice(start, start + 10);
              drawCopyCard({
                badge: `DAYS ${start + 1}-${start + slice.length}`,
                title: `30-Day Posting & Sales Calendar (Week Block ${Math.floor(start / 10) + 1})`,
                copyBlocks: [
                  {
                    label: 'DAILY EXECUTION SCHEDULE',
                    text: slice.map((d) => `${d.day}: ${d.format} (${d.assetRef}) -> ${d.goal}`).join('\n')
                  }
                ]
              });
            }
          }
          for (const ugc of data.reviewAndUgcScripts || []) {
            drawCopyCard({
              badge: ugc.id,
              title: ugc.objective,
              copyBlocks: [{ label: 'COPY-PASTE MESSAGE', text: ugc.copy }]
            });
          }
        } else if (sec.kind === 'addons') {
          for (const group of sec.groups || []) {
            for (const item of group.items || []) {
              drawCopyCard({
                badge: item.id,
                title: `${group.label} — ${item.angle}`,
                usageTip: item.usageTip,
                copyBlocks: [{ label: 'READY-TO-PASTE ADD-ON COPY', text: item.copy }],
                hashtagText: item.hashtags || ''
              });
            }
          }
        }
      }
    }

    // ------------------------------------------------------------------
    // STAMP RUNNING HEADERS & FOOTERS (`Page X of Y`) ACROSS INTERIOR PAGES
    // ------------------------------------------------------------------
    const range = doc.bufferedPageRange();
    const totalPages = range.count;
    for (let idx = 1; idx < totalPages; idx += 1) {
      doc.switchToPage(range.start + idx);
      const secTitle = sanitizePdfText(pageSections[idx] || 'Sales Growth Pack');

      // Subtle Running Header
      doc.font(fonts.sansBold)
        .fontSize(8.5)
        .fillColor(COLORS.goldMuted)
        .text(`${brandName}`, marginX, 24, { width: contentW * 0.45, lineBreak: false });
      doc.font(fonts.sans)
        .fontSize(8.5)
        .fillColor(COLORS.mutedText)
        .text(smartTruncate(secTitle, 58), marginX + contentW * 0.45, 24, {
          width: contentW * 0.55,
          align: 'right',
          lineBreak: false
        });
      doc.moveTo(marginX, 40)
        .lineTo(marginX + contentW, 40)
        .lineWidth(0.6)
        .strokeColor(COLORS.copyBorder)
        .stroke();

      // Subtle Running Footer (`Page X of Y`)
      doc.moveTo(marginX, pageH - 42)
        .lineTo(marginX + contentW, pageH - 42)
        .lineWidth(0.6)
        .strokeColor(COLORS.copyBorder)
        .stroke();
      doc.font(fonts.sans)
        .fontSize(8.5)
        .fillColor(COLORS.mutedText)
        .text(`${agencyName} | Confidential Sales Pack`, marginX, pageH - 32, {
          width: contentW * 0.65,
          lineBreak: false
        });
      doc.font(fonts.sansBold)
        .fontSize(8.5)
        .fillColor(COLORS.charcoal)
        .text(`Page ${idx + 1} of ${totalPages}`, marginX + contentW * 0.65, pageH - 32, {
          width: contentW * 0.35,
          align: 'right',
          lineBreak: false
        });
    }

    doc.end();
  });
}

/**
 * Companion "1-Click Copy" Web View (mobile + desktop friendly, zero external CDN fonts/links):
 * Mirrors the Luxury Cover + Clean Light-Reading Interior + clickable TOC + 1-Tap Copy Button on EVERY card!
 */
export function renderLuxuryCopyViewHtml({
  pkg: rawPkg,
  client = null,
  pdfUrl = '',
  isUnlocked = true,
  finalPaymentUrl = '',
  settings = {}
}) {
  const pkg = rawPkg && !rawPkg.qualityAudit
    ? validateAndSanitizeDeliverablePack(structuredClone(rawPkg), rawPkg?.brandProfile || client?.brandProfile || null)
    : rawPkg;
  const brandName = sanitizePdfText(pkg?.clientName || client?.name || 'Valued Brand');
  const planName = sanitizePdfText(pkg?.planName || client?.planName || 'AI Sales-Booster Growth Pack');
  const agencyName = sanitizePdfText(settings?.agencyName || 'Content Studio');
  const sections = collectPackSections(pkg);
  const c = pkg?.counts || {};

  const renderCardHtml = ({ badge, title, usageTip = '', blocks = [], hashtags = '' }) => {
    const combinedCopy = blocks.map((b) => b.text).filter(Boolean).join('\n\n');
    const blocksHtml = blocks.map((b) => `
      <div class="copy-block-wrap">
        <div class="copy-block-head">
          <span class="block-label">${escapeHtml(b.label)}</span>
          <button type="button" class="copy-mini-btn" data-copy-text="${escapeHtml(b.text)}">📋 Copy</button>
        </div>
        <pre class="pure-copy-box">${escapeHtml(b.text)}</pre>
      </div>
    `).join('');

    return `
      <article class="deliverable-card">
        <div class="card-top">
          <div class="card-title-group">
            <span class="card-pill">${escapeHtml(badge)}</span>
            <h3>${escapeHtml(title)}</h3>
          </div>
          <button type="button" class="copy-card-btn" data-copy-text="${escapeHtml(combinedCopy)}">📋 Copy Card</button>
        </div>
        ${usageTip ? `<p class="usage-tip">Tip: ${escapeHtml(usageTip)}</p>` : ''}
        ${blocksHtml}
        ${hashtags ? `
          <div class="hash-subbox">
            <span>${escapeHtml(hashtags)}</span>
            <button type="button" class="copy-mini-btn" data-copy-text="${escapeHtml(hashtags)}"># Copy Tags</button>
          </div>
        ` : ''}
      </article>
    `;
  };

  const sectionsHtml = sections.map((sec) => {
    const limitForLock = (arr) => (isUnlocked ? arr : arr.slice(0, Math.max(1, Math.ceil(arr.length * 0.25))));
    let cardsHtml = '';

    if (sec.kind === 'reels') {
      const visible = limitForLock(sec.items);
      cardsHtml = visible.map((r) => renderCardHtml({
        badge: r.id,
        title: r.angle,
        usageTip: r.usageTip,
        blocks: [
          { label: 'HOOK (0-3s)', text: r.hook0to3s },
          { label: 'VISUAL CUE', text: r.visualCue },
          { label: 'SPOKEN SCRIPT / TEXT OVERLAY', text: r.spokenScriptAndOverlay },
          { label: 'CTA', text: r.cta }
        ]
      })).join('');
      if (!isUnlocked && sec.items.length > visible.length) {
        cardsHtml += `<div class="lock-banner">🔒 ${sec.items.length - visible.length} more Viral Reel Scripts unlock instantly upon final 50% balance payment.</div>`;
      }
    } else if (sec.kind === 'captions') {
      const visible = limitForLock(sec.items);
      cardsHtml = visible.map((cap) => renderCardHtml({
        badge: cap.id,
        title: cap.angle,
        usageTip: cap.usageTip,
        blocks: [{ label: 'READY-TO-PASTE CAPTION', text: cap.copy }],
        hashtags: cap.hashtags
      })).join('');
    } else if (sec.kind === 'carousels') {
      const visible = limitForLock(sec.items);
      cardsHtml = visible.map((car) => renderCardHtml({
        badge: car.id,
        title: car.title,
        usageTip: car.usageTip,
        blocks: [
          { label: 'MULTI-SLIDE DECK COPY', text: (car.slides || []).join('\n') },
          { label: 'POST CAPTION', text: car.caption }
        ],
        hashtags: car.hashtags
      })).join('');
    } else if (sec.kind === 'ads') {
      const visible = limitForLock(sec.items);
      cardsHtml = visible.map((ad) => renderCardHtml({
        badge: ad.id,
        title: `${ad.funnelStage} (${ad.framework})`,
        usageTip: ad.usageTip,
        blocks: [
          { label: 'HEADLINE & CREATIVE OVERLAY', text: `Headline: ${ad.headline}\nOverlay: ${ad.creativeOverlay}` },
          { label: 'PRIMARY AD COPY', text: ad.primaryText }
        ],
        hashtags: `CTA Button: ${ad.cta}`
      })).join('');
    } else if (sec.kind === 'dm') {
      const visible = limitForLock(sec.items);
      cardsHtml = visible.map((dm) => renderCardHtml({
        badge: dm.id,
        title: dm.objective,
        usageTip: dm.usageTip,
        blocks: [
          { label: 'CUSTOMER SAYS', text: dm.customerSays },
          { label: 'EXACT COPY-PASTE REPLY', text: dm.exactReply },
          ...(dm.followUpNudge ? [{ label: 'FOLLOW-UP NUDGE', text: dm.followUpNudge }] : [])
        ]
      })).join('');
    } else if (sec.kind === 'cro') {
      const cro = sec.croCopy;
      cardsHtml = [
        renderCardHtml({ badge: 'IG BIO', title: 'Instagram Bio Rewrite', blocks: [{ label: 'BIO COPY', text: cro.igBioRewrite }] }),
        ...limitForLock(cro.productDescriptions || []).map((d) => renderCardHtml({
          badge: d.id,
          title: d.title,
          usageTip: d.usageTip,
          blocks: [{ label: 'CRO PRODUCT DESCRIPTION', text: d.copy }],
          hashtags: d.trustBlock
        }))
      ].join('');
    } else if (sec.kind === 'flows') {
      cardsHtml = [
        ...limitForLock(sec.flashSaleDays || []).map((day) => renderCardHtml({
          badge: day.id,
          title: day.theme,
          usageTip: day.usageTip,
          blocks: [
            { label: 'STORY SEQUENCE', text: day.storySequence },
            { label: 'WHATSAPP / EMAIL BROADCAST', text: day.broadcastCopy }
          ]
        })),
        ...limitForLock(sec.emailWaFlows || []).map((fl) => renderCardHtml({
          badge: fl.id,
          title: fl.sequenceType,
          usageTip: fl.usageTip,
          blocks: [
            { label: 'SUBJECT LINE', text: fl.subject },
            { label: 'EMAIL / WHATSAPP BODY', text: fl.copy }
          ]
        }))
      ].join('');
    } else if (sec.kind === 'calendar') {
      const data = sec.data || {};
      cardsHtml = [
        ...(data.competitorTeardown || []).map((ct, idx) => renderCardHtml({
          badge: `COMP #0${idx + 1}`,
          title: ct.competitor,
          blocks: [{ label: 'WEAKNESS & WINNING ANGLE', text: `Leak: ${ct.weakness}\nYour Edge: ${ct.winningAngle}` }]
        })),
        renderCardHtml({
          badge: '30-DAY PLAN',
          title: '30-Day Posting & Sales Calendar',
          blocks: [{
            label: 'DAILY SCHEDULE',
            text: (isUnlocked ? data.postingCalendar30Day : (data.postingCalendar30Day || []).slice(0, 7))
              .map((d) => `${d.day}: ${d.format} (${d.assetRef}) -> ${d.goal}`).join('\n')
          }]
        }),
        ...(data.reviewAndUgcScripts || []).map((u) => renderCardHtml({
          badge: u.id,
          title: u.objective,
          blocks: [{ label: 'COPY-PASTE MESSAGE', text: u.copy }]
        }))
      ].join('');
    } else if (sec.kind === 'addons') {
      cardsHtml = (sec.groups || []).map((grp) => (
        limitForLock(grp.items || []).map((item) => renderCardHtml({
          badge: item.id,
          title: `${grp.label} — ${item.angle}`,
          usageTip: item.usageTip,
          blocks: [{ label: 'READY-TO-PASTE ADD-ON COPY', text: item.copy }],
          hashtags: item.hashtags
        })).join('')
      )).join('');
    }

    return `
      <section id="${escapeHtml(sec.anchor)}" class="pack-section">
        <div class="sec-head">
          <span class="sec-num">${escapeHtml(sec.number)}</span>
          <h2>${escapeHtml(sec.title)}</h2>
        </div>
        ${cardsHtml}
      </section>
    `;
  }).join('');

  const tocHtml = sections.map((s) => `
    <a class="toc-link" href="#${escapeHtml(s.anchor)}">
      <span><strong>${escapeHtml(s.number)}</strong> · ${escapeHtml(s.title)}</span>
      <span class="toc-count">${escapeHtml(s.countLabel)}</span>
    </a>
  `).join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(brandName)} — 1-Click Copy Sales Pack | ${escapeHtml(agencyName)}</title>
  <style>
    :root { --obsidian:#0e0e11; --gold:#d4af37; --gold-soft:#f3dc8b; --ivory:#faf9f6; --charcoal:#1a1a1e; --copy-bg:#f7f7f8; --border:#e5e2dc; }
    * { box-sizing:border-box; }
    body { margin:0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Noto Sans", "Noto Sans Devanagari", sans-serif; background:var(--ivory); color:var(--charcoal); line-height:1.58; }
    .cover-header { background:radial-gradient(circle at top right, rgba(212,175,55,0.16), transparent 55%), var(--obsidian); color:#fff; padding:32px 18px 28px; border-bottom:2px solid var(--gold); }
    .cover-inner { max-width:860px; margin:0 auto; }
    .brand-bar { display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:12px; margin-bottom:18px; }
    .brand-left { display:flex; align-items:center; gap:10px; }
    .crest { width:38px; height:38px; }
    .kicker { color:var(--gold-soft); font-size:11px; letter-spacing:1.8px; text-transform:uppercase; font-weight:700; }
    h1 { margin:4px 0 6px; font-family: Georgia, "Times New Roman", serif; font-size:clamp(24px, 4vw, 34px); color:#fff; line-height:1.15; }
    .sub { color:#d0cabd; margin:0 0 16px; font-size:14px; }
    .action-row { display:flex; flex-wrap:wrap; gap:10px; margin-bottom:18px; }
    .btn { display:inline-flex; align-items:center; gap:6px; padding:11px 16px; border-radius:10px; font-weight:700; font-size:13.5px; text-decoration:none; cursor:pointer; border:1px solid transparent; min-height:44px; }
    .btn-gold { background:linear-gradient(135deg, #f3dc8b, #d4af37); color:#0e0e11; }
    .btn-ghost { background:rgba(255,255,255,0.08); color:#fff; border-color:rgba(212,175,55,0.45); }
    .kpi-strip { display:grid; grid-template-columns:repeat(auto-fit, minmax(120px, 1fr)); gap:10px; }
    .kpi-tile { background:rgba(255,255,255,0.05); border:1px solid rgba(212,175,55,0.35); border-radius:10px; padding:10px 12px; text-align:center; }
    .kpi-tile strong { display:block; font-family:Georgia,serif; font-size:20px; color:var(--gold-soft); }
    .kpi-tile span { font-size:11.5px; color:#cfc9bc; }
    main { max-width:860px; margin:0 auto; padding:24px 16px 64px; }
    .qs-box, .toc-box { background:#fff; border:1px solid var(--border); border-radius:14px; padding:18px; margin-bottom:20px; }
    .qs-box { border-left:4px solid var(--gold); }
    .qs-box h2, .toc-box h2 { margin:0 0 10px; font-family:Georgia,serif; font-size:19px; color:var(--charcoal); }
    .qs-box ol { margin:0; padding-left:20px; font-size:14px; }
    .toc-grid { display:grid; gap:8px; }
    .toc-link { display:flex; justify-content:space-between; align-items:center; gap:10px; padding:11px 14px; border-radius:10px; background:var(--copy-bg); border:1px solid var(--border); color:var(--charcoal); text-decoration:none; font-size:13.5px; min-height:44px; }
    .toc-link:hover { border-color:var(--gold); background:#fffdf5; }
    .toc-count { font-size:12px; color:#6b707c; white-space:nowrap; }
    .pack-section { margin-top:28px; }
    .sec-head { display:flex; align-items:center; gap:10px; border-bottom:2px solid var(--gold); padding-bottom:8px; margin-bottom:16px; }
    .sec-num { background:var(--gold); color:#0e0e11; font-weight:800; padding:4px 9px; border-radius:6px; font-size:12px; }
    .sec-head h2 { margin:0; font-family:Georgia,serif; font-size:18px; }
    .deliverable-card { background:#fff; border:1px solid var(--border); border-left:4px solid var(--gold); border-radius:12px; padding:16px; margin-bottom:14px; }
    .card-top { display:flex; justify-content:space-between; align-items:flex-start; gap:10px; flex-wrap:wrap; margin-bottom:6px; }
    .card-title-group { display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
    .card-pill { background:var(--charcoal); color:var(--gold-soft); font-size:11px; font-weight:800; padding:4px 9px; border-radius:6px; }
    .card-title-group h3 { margin:0; font-size:15px; }
    .usage-tip { margin:4px 0 10px; font-size:12.5px; color:#6b707c; }
    .copy-block-wrap { margin-top:10px; }
    .copy-block-head { display:flex; justify-content:space-between; align-items:center; margin-bottom:4px; }
    .block-label { font-size:11px; font-weight:800; letter-spacing:0.6px; color:#8b7024; text-transform:uppercase; }
    .pure-copy-box { margin:0; background:var(--copy-bg); border:1px solid var(--border); border-radius:8px; padding:14px; font-family:inherit; font-size:14.5px; white-space:pre-wrap; word-break:break-word; color:var(--charcoal); }
    .hash-subbox { margin-top:10px; display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap; background:#fbf8f1; border:1px solid var(--border); border-radius:8px; padding:10px 12px; font-size:13px; color:#4d515b; }
    .copy-card-btn, .copy-mini-btn { background:#1a1a1e; color:#f3dc8b; border:none; border-radius:8px; padding:7px 12px; font-size:12px; font-weight:700; cursor:pointer; min-height:36px; }
    .copy-mini-btn { background:#fff; color:#1a1a1e; border:1px solid #d7d2c6; padding:5px 10px; min-height:32px; }
    .copy-card-btn:hover, .copy-mini-btn:hover { background:#d4af37; color:#0e0e11; }
    .lock-banner { background:#fff8e6; border:1px dashed #d4af37; border-radius:10px; padding:14px; font-size:13.5px; font-weight:600; color:#6b520c; }
    #copyToast { position:fixed; bottom:20px; left:50%; transform:translateX(-50%); background:#0e0e11; color:#f3dc8b; border:1px solid #d4af37; padding:10px 18px; border-radius:999px; font-size:13px; font-weight:700; opacity:0; pointer-events:none; transition:opacity 0.2s ease; z-index:99; }
    #copyToast.show { opacity:1; }
  </style>
</head>
<body>
  <header class="cover-header">
    <div class="cover-inner">
      <div class="brand-bar">
        <div class="brand-left">
          <svg class="crest" viewBox="0 0 64 64" aria-hidden="true">
            <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#F7E08B"/><stop offset="55%" stop-color="#D4AF37"/><stop offset="100%" stop-color="#9C7214"/></linearGradient></defs>
            <polygon points="32,4 58,32 32,60 6,32" fill="none" stroke="url(#g)" stroke-width="2.5"/>
            <polygon points="32,14 44,34 37,50 27,50 20,34" fill="url(#g)"/>
            <line x1="32" y1="15" x2="32" y2="35" stroke="#0E0E11" stroke-width="2"/>
            <circle cx="32" cy="37" r="2.6" fill="#0E0E11"/>
          </svg>
          <div>
            <div class="kicker">${escapeHtml(agencyName)} · 1-Click Copy Web View</div>
            <strong>${escapeHtml(planName)}</strong>
          </div>
        </div>
        <span class="kicker">${isUnlocked ? '100% UNLOCKED PACK' : '25% DEMO PREVIEW'}</span>
      </div>
      <h1>Prepared Exclusively For: ${escapeHtml(brandName)}</h1>
      <p class="sub">Every box below contains ONLY clean, ready-to-paste copy — tap any Copy button on phone or desktop.</p>
      <div class="action-row">
        ${pdfUrl ? `<a class="btn btn-gold" href="${escapeHtml(pdfUrl)}">⬇ Download Luxury Copy-Paste PDF</a>` : ''}
        <button type="button" id="copyAllPackBtn" class="btn btn-ghost">📋 Copy All Visible Copy</button>
        ${!isUnlocked && finalPaymentUrl ? `<a class="btn btn-gold" href="${escapeHtml(finalPaymentUrl)}" target="_blank" rel="noopener">💳 Pay Final 50% to Unlock 100%</a>` : ''}
      </div>
      <div class="kpi-strip">
        <div class="kpi-tile"><strong>${c.reelsScripts || 0}</strong><span>Viral Reels Scripts</span></div>
        <div class="kpi-tile"><strong>${(c.captions || 0) + (c.carousels || 0)}</strong><span>Captions & Carousels</span></div>
        <div class="kpi-tile"><strong>${c.paidAds || 0}</strong><span>Direct-Response Ads</span></div>
        <div class="kpi-tile"><strong>${c.dmScripts || 0}</strong><span>DM Closing Scripts</span></div>
        <div class="kpi-tile"><strong>${(c.croDescriptions || 0) + (c.customAddonsCount || 0)}</strong><span>CRO & Add-Ons</span></div>
      </div>
    </div>
  </header>

  <main>
    <div class="qs-box">
      <h2>How to Launch &amp; Drive Sales in 15 Minutes</h2>
      <ol>
        <li>Shoot 2 quick Reels today using <strong>Section 01</strong> (each script includes exact 0–3s hook, shot cue, spoken lines &amp; CTA).</li>
        <li>Load <strong>Section 05</strong> into Instagram &amp; WhatsApp Business Quick Replies so zero "Price?" inquiries go cold.</li>
        <li>Launch 1–2 Paid Ads from <strong>Section 04</strong> and run the Flash Sale Broadcasts from <strong>Section 07</strong>.</li>
      </ol>
    </div>

    <div class="toc-box">
      <h2>Jump to Any Section</h2>
      <div class="toc-grid">${tocHtml}</div>
    </div>

    <div id="packContainer">${sectionsHtml}</div>
  </main>

  <div id="copyToast" role="status" aria-live="polite">Copied!</div>

  <script>
    (function () {
      const toast = document.getElementById('copyToast');
      let toastTimer = null;
      function showToast(msg) {
        if (!toast) return;
        toast.textContent = msg;
        toast.classList.add('show');
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => toast.classList.remove('show'), 2000);
      }
      async function copyStr(txt) {
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) {
            await navigator.clipboard.writeText(txt);
          } else {
            const ta = document.createElement('textarea');
            ta.value = txt;
            document.body.appendChild(ta);
            ta.select();
            document.execCommand('copy');
            ta.remove();
          }
          showToast('Copied clean text to clipboard!');
        } catch {
          showToast('Select text inside the box to copy.');
        }
      }
      document.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-copy-text]');
        if (btn) {
          copyStr(btn.getAttribute('data-copy-text') || '');
        }
      });
      const copyAll = document.getElementById('copyAllPackBtn');
      if (copyAll) {
        copyAll.addEventListener('click', () => {
          const all = Array.from(document.querySelectorAll('.pure-copy-box')).map((el) => el.textContent).join('\\n\\n---\\n\\n');
          copyStr(all);
        });
      }
    })();
  </script>
</body>
</html>`;
}
