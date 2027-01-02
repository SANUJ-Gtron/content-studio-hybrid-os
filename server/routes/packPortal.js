import express from 'express';
import { escapeHtml } from '../lib/security.js';
import { getJobByShareToken } from '../services/jobRunner.js';
import { buildTwoPageSampleFromPack } from '../services/packGenerator.js';
import { generateLuxuryVectorPdfBuffer, renderLuxuryCopyViewHtml } from '../services/pdfGenerator.js';

function safeSlug(name = 'brand') {
  return String(name || 'brand').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || 'brand';
}

export function createPackPortalRouter({ store }) {
  const router = express.Router();

  /**
   * GET /pack/:shareToken
   * Live 1-Click Copy Web View Client Portal (Dark & Gold luxury executive layout,
   * tabbed section navigation, search + product filter, 1-click Copy + Copied!,
   * localStorage Mark-as-Used progress tracker, Download Luxury PDF & 2-Page Sample PDF).
   */
  router.get('/:shareToken', (req, res) => {
    const token = String(req.params.shareToken || '').trim();
    const job = getJobByShareToken(store, token);
    if (!job) {
      return res.status(404).type('html').send(`<!DOCTYPE html><html><body style="font-family:sans-serif;background:#0e0e11;color:#fff;padding:48px;text-align:center;"><h1 style="color:#d4af37;">Pack Not Found</h1><p>This share link is invalid or expired.</p></body></html>`);
    }

    if (job.status !== 'completed' || !job.pack_content_json) {
      const pct = job.progress_percent || 0;
      const step = escapeHtml(job.current_step || 'Preparing your deliverables...');
      return res.status(202).type('html').send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta http-equiv="refresh" content="4" />
  <title>Building Your Pack (${pct}%)</title>
</head>
<body style="margin:0;font-family:sans-serif;background:#0e0e11;color:#f5f2eb;min-height:100vh;display:grid;place-items:center;padding:24px;">
  <div style="max-width:520px;width:100%;background:#151821;border:1px solid rgba(212,175,55,0.45);border-radius:16px;padding:28px;text-align:center;">
    <div style="color:#f3dc8b;font-size:11px;letter-spacing:2px;font-weight:700;text-transform:uppercase;">Content Studio · Live Generation</div>
    <h1 style="font-family:Georgia,serif;margin:10px 0 8px;">${escapeHtml(job.tier || 'STARTER')} Pack In Progress</h1>
    <p style="color:#cfc9bc;font-size:14px;margin:0 0 18px;">${step}</p>
    <div style="background:rgba(255,255,255,0.1);height:10px;border-radius:999px;overflow:hidden;margin-bottom:10px;">
      <div style="background:linear-gradient(90deg,#f3dc8b,#d4af37);height:100%;width:${pct}%;transition:width 0.3s ease;"></div>
    </div>
    <strong style="color:#d4af37;">${pct}% Complete</strong>
    <p style="font-size:12px;color:#8c877c;margin-top:12px;">Status: ${escapeHtml(job.status)} — auto-refreshing every 4 seconds.</p>
    ${job.error_log ? `<p style="color:#fca5a5;font-size:12.5px;margin-top:10px;">${escapeHtml(job.error_log)}</p>` : ''}
  </div>
</body>
</html>`);
    }

    const state = store.getState();
    const html = renderLuxuryCopyViewHtml({
      pkg: job.pack_content_json,
      shareToken: token,
      pdfUrl: `/pack/${encodeURIComponent(token)}/pdf`,
      samplePdfUrl: `/pack/${encodeURIComponent(token)}/sample.pdf`,
      isUnlocked: true,
      settings: state.settings
    });
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.send(html);
  });

  /**
   * GET /pack/:shareToken/pdf
   * Downloads the full Luxury Copy-Paste Vector PDF for a completed generation job.
   */
  router.get('/:shareToken/pdf', async (req, res, next) => {
    try {
      const token = String(req.params.shareToken || '').trim();
      const job = getJobByShareToken(store, token);
      if (!job || job.status !== 'completed' || !job.pack_content_json) {
        return res.status(404).json({ ok: false, error: 'Completed pack not found for this share token.' });
      }
      const state = store.getState();
      const pdfBuf = await generateLuxuryVectorPdfBuffer({
        pkg: job.pack_content_json,
        mode: 'full',
        settings: state.settings
      });
      const slug = safeSlug(job.pack_content_json.clientName);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${slug}-${String(job.tier || 'starter').toLowerCase()}-growth-pack.pdf"`);
      res.setHeader('Cache-Control', 'no-store');
      res.send(pdfBuf);
    } catch (err) {
      next(err);
    }
  });

  /**
   * GET /pack/:shareToken/sample.pdf
   * Downloads the 2-Page Free Sample Teaser PDF (Brand Audit + 2 Custom Reels + 1 Paid Ad + 2 DM Scripts + Upgrade CTA).
   */
  router.get('/:shareToken/sample.pdf', async (req, res, next) => {
    try {
      const token = String(req.params.shareToken || '').trim();
      const job = getJobByShareToken(store, token);
      if (!job || job.status !== 'completed' || !job.pack_content_json) {
        return res.status(404).json({ ok: false, error: 'Completed pack not found for this share token.' });
      }
      const state = store.getState();
      const samplePkg = job.sample_pack_json || buildTwoPageSampleFromPack(job.pack_content_json);
      const pdfBuf = await generateLuxuryVectorPdfBuffer({
        pkg: samplePkg,
        mode: 'sample',
        settings: state.settings
      });
      const slug = safeSlug(job.pack_content_json.clientName);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${slug}-2page-free-sample.pdf"`);
      res.setHeader('Cache-Control', 'no-store');
      res.send(pdfBuf);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
