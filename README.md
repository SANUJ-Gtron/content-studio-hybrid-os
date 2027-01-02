# Content Studio — Hybrid OS

Premium **Black & Gold** mobile/tablet/PC responsive web application & installable PWA for scaling a high-velocity Content Studio agency (product descriptions, viral captions/hooks, WhatsApp sales scripts, hashtag & CTA bonus packs) within a strict **₹1,000–₹2,000 MVP budget** on **Render Free / Vercel Free / Oracle Cloud Always Free**.

> **Scope Isolation:** This repository is strictly **Content Studio — Hybrid OS**. It contains zero code, pricing, copy, or workflows from any separate project.

---

## Key Modules

1. **Manual Outreach Window + Live AI Negotiation Coach (`Manual + AI Reply`)**
   - Strictly isolates cold Instagram DMs, non-opt-in WhatsApp, LinkedIn cold DMs, and Facebook Page DMs to a safe 1-click copy-paste workflow (zero unofficial scraping or ban risk).
   - Live Gemini API support (optional free-tier key) with an automatic **zero-cost built-in Hinglish / US English / UK British English negotiation engine** (<90 words, clear deliverables, +10% extra volume, FREE bonus, 48h delivery, 50% advance UPI/payment link, plus negated-intent opt-out detection).
   - 1-click **Deal Won** pushes closed clients into CRM with strict handle deduplication.

2. **Two-Layer Agent Architecture + Dedicated Service Fulfillment Agent #7 (`Global AI & Multi-Hunt`)**
   - **Layer 1 (Brain):** `Global Market Analyst`, `Competitor Spy`, and `Quality Director` publish versioned directives over a live Broadcast Bus.
   - **Layer 2 (7 Independent Hands):** `1. Hunter Agent`, `2. Sample Maker`, `3. Auto-Sender`, `4. Follow-Up Bot (Day 2/4/7)`, `5. AI Closer`, `6. Review Collector`, and **`7. Service Fulfillment Agent`** (reads the customer's exact business description/brief + ordered plan and generates complete ready-to-deliver product descriptions, viral hooks, WhatsApp/DM scripts, hashtag bank, and CTA sheet with 1-click `.md` export).
   - Parallel country hunts (India D2C, USA Shopify, UK Boutiques with strict British English guard, UAE Luxury), SSRF-protected website contact email extractor, 20 paid clients/day scale calculator, weekly 10-client sprint tracker, and `[SAMPLE]`-labeled social proof manager.

3. **Policy-Compliant API Automation & Multi-Inbox Auto-Failover (`API Automation`)**
   - **Multi-Inbox Cold Email Rotation:** Starts with 6 IDs and scales to 25–30+. Prioritizes **HTTPS Port-443 Relays** (Gmail Apps Script Relay, Brevo API, Resend API) to bypass Render Free SMTP port blocks, with IPv4 smart-TLS SMTP fallback, spintax uniqueness guard, failure circuit breaker, stalled queue auto-heal, and mandatory instant `CAP HIT · COOLDOWN` auto-failover (`#1 → #2 → #3...`).
   - Official Meta Graph API webhooks (`POST /webhook/meta/instagram`, `POST /webhook/meta/whatsapp`) enforcing keyword triggers (`SAMPLE`, `PRICE`, `HOOKS`, `SCRIPTS`), opt-in checks, and 24-hour messaging windows.
   - Website Lead Capture (`POST /webhook/new-lead`) & Cashfree Payments HMAC-SHA256 verified payment sync (`POST /webhook/cashfree`).

4. **Client CRM, Payment Ledger & CSV Export (`CRM & Payments`)**
   - Strictly separated **India (`₹ INR`)** and **Global (`$ USD`)** revenue totals plus an explicit configurable FX conversion estimate (`1 USD = ₹85`).
   - Work progress slider (`0–100%`), 50% Advance / 50% Final payment toggles, **Agent #7 Ready Services** studio launcher per client, and formula-safe RFC-4180 CSV export.

5. **Standby Growth Module (`AI Reels & Ads`)**
   - Strictly **LOCKED (`Pending Approval`)** by default (`reelsGrowth.approved === false`).
   - Enforces **100% non-repeating unique YouTube Shorts** (`videoId` + `contentHash` deduplication), **Instagram Reels smart-repeat cooldown (`14–30 days`)**, and **Paid Ads `≥10%` Comment-to-DM conversion gate**.

6. **Dynamic Flexible Pricing Manager (`Plans Manager`)**
   - Edit any INR/USD plan, add custom/retainer plans, or switch the Default Focus Plan (`★`) with instant sync across Lead dropdowns, AI Coach, Agent #7 Fulfillment counts, CRM, and 1-click WhatsApp Pricing Menu.

---

## Quick Start (Local)

```bash
npm install
npm run build
npm test
npm start
```

Open `http://localhost:3000` (or download `/content-studio-standalone.html` for 100% offline single-file usage).

## 1-Click Free Deploy on Render

1. Go to [Render Dashboard](https://dashboard.render.com) → **New** → **Blueprint**.
2. Connect this repository (`SANUJ-Gtron/content-studio-hybrid-os`). Render automatically detects `render.yaml` (`plan: free`, `/api/health`).
3. Add optional environment variables from `.env.example` (`GEMINI_API_KEY`, `GAS_EMAIL_RELAY_URL`, `BREVO_API_KEY`, `RESEND_API_KEY`, `CASHFREE_APP_ID`, `CASHFREE_SECRET_KEY`, `CASHFREE_ENV`, `CASHFREE_API_VERSION`, `CASHFREE_PAYMENT_LINK_BASE`, `META_APP_SECRET`, `META_VERIFY_TOKEN`).
4. Note on cold email on Render Free: Render blocks outbound SMTP ports (`25/465/587`), so use the built-in **Gmail Apps Script HTTPS Relay** (copyable in the **App** tab) or **Brevo / Resend** over HTTPS port 443.
