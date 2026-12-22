<p align="center">
  <img src="docs/assets/banner.svg" alt="Broadside" width="100%" />
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-6366f1?style=flat-square" alt="MIT license" /></a>
  <img src="https://img.shields.io/badge/Next.js-16-000000?style=flat-square&logo=nextdotjs&logoColor=white" alt="Next.js 16" />
  <img src="https://img.shields.io/badge/PostgreSQL-16-336791?style=flat-square&logo=postgresql&logoColor=white" alt="PostgreSQL" />
  <img src="https://img.shields.io/badge/email-any%20SMTP-f59e0b?style=flat-square" alt="Any SMTP provider" />
  <img src="https://img.shields.io/badge/one--click%20unsubscribe-RFC%208058-0ea5e9?style=flat-square" alt="RFC 8058 one-click unsubscribe" />
  <img src="https://img.shields.io/badge/tests-46-22c55e?style=flat-square" alt="Tests" />
</p>

<h3 align="center">Your own newsletter and email campaign platform. Your list, your database, any SMTP server.</h3>

<p align="center">
A block email editor, broadcasts with A/B subjects, automated workflows, segments, double opt-in,<br/>
signed open and click tracking, an embeddable sign-up widget and an events API. One Next.js app and one Postgres database.
</p>

---

## See it in action

<p align="center">
  <img src="docs/assets/hero.png" alt="Broadside hero" width="100%">
</p>

### Demo video

<p align="center">
  <a href="docs/assets/demo.mp4"><img src="docs/assets/demo.gif" alt="Broadside demo: overview, broadcasts, block editor, workflows, subscribers, analytics and templates" width="88%"></a>
  <br><sub>Screen recording (34 s). Click for the full-quality MP4. Walks through the overview, a broadcast in the block editor, workflows, subscriber search, tags, templates and analytics.</sub>
</p>

### Animated walkthrough

<p align="center">
  <a href="docs/assets/walkthrough.mp4"><img src="docs/assets/walkthrough.gif" alt="Broadside animated walkthrough" width="88%"></a>
  <br><sub>Feature walkthrough. Click for the MP4.</sub>
</p>

### Screenshots

<table>
<tr><td width="50%"><a href="docs/assets/01-overview.png"><img src="docs/assets/01-overview.png" alt="Overview"></a><br><b>Overview</b><br><sub>Subscribers, open rate, active workflows and recent broadcasts.</sub></td><td width="50%"><a href="docs/assets/02-broadcasts.png"><img src="docs/assets/02-broadcasts.png" alt="Broadcasts"></a><br><b>Broadcasts</b><br><sub>Drafts, scheduled and sent campaigns with open and click rates.</sub></td></tr>
<tr><td width="50%"><a href="docs/assets/03-editor.png"><img src="docs/assets/03-editor.png" alt="Block email editor"></a><br><b>Block email editor</b><br><sub>Blocks, variables, A/B subject lines and a live preview.</sub></td><td width="50%"><a href="docs/assets/04-workflows.png"><img src="docs/assets/04-workflows.png" alt="Workflows"></a><br><b>Workflows</b><br><sub>Subscribe, tag or event triggers with waits and conditions.</sub></td></tr>
<tr><td width="50%"><a href="docs/assets/05-subscribers.png"><img src="docs/assets/05-subscribers.png" alt="Subscribers"></a><br><b>Subscribers</b><br><sub>Search, filter by status, engagement and tag; import and export CSV.</sub></td><td width="50%"><a href="docs/assets/06-analytics.png"><img src="docs/assets/06-analytics.png" alt="Analytics"></a><br><b>Analytics</b><br><sub>Growth, opens, clicks and top broadcasts by open rate.</sub></td></tr>
<tr><td width="50%"><a href="docs/assets/07-templates.png"><img src="docs/assets/07-templates.png" alt="Templates"></a><br><b>Templates</b><br><sub>Starter templates for welcome, digest, launch and win-back.</sub></td><td></td></tr>
</table>

### How it works

A subscriber joins through the sign-up widget or the API, double opt-in confirms them, and from then on broadcasts and workflows send through any SMTP server you configure. Opens and clicks flow back through signed tracking links.

```mermaid
flowchart LR
  A[Sign-up widget / API / CSV import] --> B{Double opt-in?}
  B -- yes --> C[Confirmation email]
  C --> D[(Active subscriber<br/>Postgres)]
  B -- no --> D
  D --> E[Broadcast<br/>segment + A/B subject]
  D --> F[Workflow<br/>trigger, wait, condition]
  E --> G[Scheduler + send queue]
  F --> G
  G --> H[Your SMTP server]
  H --> I[Inbox]
  I -- signed open + click links --> J[Tracking endpoints]
  J --> K[Analytics]
  I -- one-click unsubscribe --> D
```

<sub>All media above was captured from a local run against seeded dummy data (fake names, `example.com` addresses). No SMTP server is configured in the recording, so nothing was sent; the send, open and click numbers shown come from seeded rows.</sub>

## Table of contents

- [See it in action](#see-it-in-action)
- [Why Broadside](#why-broadside)
- [What you get](#what-you-get)
- [How it works](#how-it-works)
- [Quick start](#quick-start)
- [Configuration](#configuration)
- [Your first newsletter in ten minutes](#your-first-newsletter-in-ten-minutes)
- [The email editor](#the-email-editor)
- [Broadcasts](#broadcasts)
- [Segments](#segments)
- [Workflows (automations)](#workflows-automations)
- [Collecting subscribers](#collecting-subscribers)
- [Events API](#events-api)
- [Deliverability](#deliverability)
- [Tracking and analytics](#tracking-and-analytics)
- [The scheduler](#the-scheduler)
- [Data model](#data-model)
- [Security and privacy](#security-and-privacy)
- [Testing](#testing)
- [Deployment](#deployment)
- [Project layout](#project-layout)
- [Known limits](#known-limits)
- [Roadmap](#roadmap)
- [Contributing](#contributing)
- [License and credit](#license-and-credit)

---

## Why Broadside

Hosted newsletter tools price by list size, keep your audience in their database, and lock automations behind higher tiers. Broadside is a small, readable codebase that sends through whatever SMTP service you already pay for, so a list of 50,000 costs what your email provider charges and nothing more.

| | Hosted newsletter SaaS | Broadside |
|---|---|---|
| **Pricing** | Grows with every subscriber | Free software. You pay your SMTP provider per email |
| **Where the list lives** | Vendor's cloud | Your Postgres, next to the rest of your data |
| **Sending** | Vendor's shared IPs | Your provider and your domain (SES, Postmark, Mailgun, Brevo, your own server) |
| **Automations** | Paid tiers | Included: welcome series, tag and event triggers, waits, conditions |
| **A/B subject tests** | Paid tiers | Included on every broadcast |
| **Events from your app** | Integrations marketplace | One authenticated `POST /api/v1/events` |
| **Code** | Closed | MIT, plain TypeScript you can read in an afternoon |

---

## What you get

**Admin (`/admin/email`)**, eight tabs in one screen:
- **Overview:** subscribers, average open rate, active workflows, recent broadcasts.
- **Broadcasts:** drafts, scheduled, sending and sent campaigns with open, click and unsubscribe counts, per-link click reports, duplicate, and a one-click *resend to non-openers*.
- **Workflows:** visual step editor for automated sequences (send email, wait, tag, untag) with four triggers, plus starter recipes.
- **Subscribers:** search, filter by status and tag, add by hand, bulk delete, CSV import (up to 10,000 rows per file) and CSV export.
- **Tags:** counts per tag, rename (merging duplicates) and delete.
- **Templates:** six starter templates (Welcome, Announcement, Weekly Digest, New Post, Product Launch, Re-engagement) and your own saved designs.
- **Analytics:** 12-week subscriber growth, events by type, daily activity, open rate per broadcast.
- **Settings:** sender identity, newsletter name and tagline, postal address, website, header and accent colours, double opt-in and the welcome workflow switch.

**Sending engine**
- Resumable batch sender: a broadcast that is interrupted (deploy, crash, quota) carries on where it stopped, and nobody gets the same broadcast twice (one row per recipient, unique per broadcast).
- Provider quota and rate-limit errors are recognised: the broadcast pauses until just after the next UTC midnight instead of burning through failures.
- Pace control (`SEND_DELAY_MS`, `SEND_MAX_PER_RUN`) to stay inside your provider's limits.
- Every email has an HTML part, a plain-text part, a hidden preheader, your postal address and an unsubscribe link.

**Audience**
- Public sign-up endpoint with CORS for any site, a honeypot field, per-IP rate limits and an identical answer for new and existing addresses (it cannot be used to test who is on your list).
- Optional double opt-in with signed confirmation links.
- A drop-in JavaScript widget (4 KB, no dependencies) and plain HTML forms both work.
- Tags, segments, and an events API for your own application.

---

## How it works

```mermaid
flowchart LR
    W[Widget / HTML form] -->|POST /api/newsletter/subscribe| S[signup]
    APP[Your app] -->|POST /api/v1/events, Bearer key| S
    S -->|double opt-in?| C[Confirmation email]
    C -->|signed link, POST| A[Active subscriber]
    S --> A
    A -->|subscribe, tag_added, event| WF[Workflow enrollments]
    ADM[Admin /admin/email] -->|create, schedule, send| B[Broadcasts]
    T[Scheduler tick] --> SND[Batch sender]
    T --> WFR[Due workflow steps]
    B --> SND
    WF --> WFR
    SND -->|SMTP| M[Inboxes]
    WFR -->|SMTP| M
    M -->|signed pixel and links| TR[Open / click tracking]
    M -->|List-Unsubscribe-Post| U[One-click unsubscribe]
    S & SND & WFR & TR & U --> DB[(Postgres)]
```

Every sign-up, from the widget, a form, the admin or the events API, goes through one function (`lib/signup.ts`): it creates or updates the subscriber, applies double opt-in, starts the matching workflows and sends any zero-delay first step (the welcome email) immediately. Everything else runs on the scheduler: one tick sends the next batch of the next broadcast and runs every workflow step that has come due.

---

## Quick start

New to this? Follow the [step-by-step guide](docs/STEP_BY_STEP.md). It starts from an empty computer.

**Requirements:** Node.js 22+, PostgreSQL 14+ (16 recommended), or Docker.

```bash
git clone https://github.com/Adnanali5454/broadside.git
cd broadside
cp .env.example .env          # set ADMIN_PASSWORD, SESSION_SECRET and NEXT_PUBLIC_APP_URL
docker compose up -d db       # or point DATABASE_URL at your own Postgres
npm ci
npm run dev                   # http://localhost:3000/admin
```

The schema creates itself on the first request and the six starter templates are added automatically. Sign in with `ADMIN_PASSWORD`. Without `SMTP_HOST`, emails are printed to the server log instead of sent, so you can try every flow safely.

**Everything in Docker:**

```bash
docker compose --profile full up --build
```

---

## Configuration

Server settings are environment variables; `.env.example` documents every one. Newsletter details (name, sender, colours, address, double opt-in) are edited in **Settings** and stored in the database.

| Variable | Required | Default | What it does |
|---|---|---|---|
| `DATABASE_URL` | yes | | Postgres connection string. Add `?sslmode=require` for managed databases. |
| `ADMIN_PASSWORD` | yes | | The single admin's password for `/admin`. |
| `SESSION_SECRET` | yes | | 32+ random characters. Signs the admin cookie and every tracking and confirmation link. |
| `NEXT_PUBLIC_APP_URL` | yes | `http://localhost:3000` | Public origin used inside emails. Must be reachable by your subscribers. |
| `NEXT_PUBLIC_APP_NAME` | no | `Broadside` | Browser tab title for the admin. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` | for real sending | | Your SMTP provider. Without `SMTP_HOST`, emails are logged. |
| `MAIL_FROM_EMAIL`, `MAIL_FROM_NAME`, `MAIL_REPLY_TO` | no | | Sender defaults until you save them in Settings. |
| `SEND_DELAY_MS` | no | `800` | Pause between two emails of a broadcast. |
| `SEND_MAX_PER_RUN` | no | `200` | Emails per sender run (one run per scheduler tick). |
| `SCHEDULER` | no | `on` | `off` disables the built-in scheduler (use an external cron instead). |
| `SCHEDULER_INTERVAL_SECONDS` | no | `60` | Tick interval, minimum 15. |
| `CRON_SECRET` | no | | Enables `GET /api/cron/tick` with `Authorization: Bearer <secret>` (16+ characters). |
| `BROADSIDE_API_KEY` | no | | Enables the events API. 24+ random characters. |
| `EVENTS_RATE_LIMIT_PER_MINUTE` | no | `600` | Events API rate limit. |
| `SUBSCRIBE_RATE_LIMIT_PER_HOUR` | no | `5` | Public sign-ups per IP per hour. |
| `DATABASE_POOL_MAX` | no | `10` | Maximum Postgres connections. |
| `TEST_DATABASE_URL` | tests only | | A throwaway database for the integration tests. |

---

## Your first newsletter in ten minutes

1. **Settings:** enter your newsletter name, From name and address (on a domain you have verified with your SMTP provider), a reply-to, your postal address (required by anti-spam law in most countries) and your brand colours.
2. **Workflows:** open the *Welcome* recipe, write the first email, set the status to **active**. New subscribers now get it the moment they join.
3. **Collect:** paste the [widget](#collecting-subscribers) on your site, or import a CSV in **Subscribers**.
4. **Broadcasts → New:** pick a template, write, preview on desktop and mobile, send yourself a test.
5. **Send now** or **Schedule**. Watch opens and clicks arrive in **Broadcasts** and **Analytics**.

---

## The email editor

A block editor with a live preview that uses your brand settings, so what you see is what subscribers get.

| Block | What it renders |
|---|---|
| `heading` | H2 or H3 in your header colour |
| `text` | A paragraph. Simple inline HTML (`<b>`, `<i>`, `<a>`, `<br>`) is allowed |
| `button` | A call-to-action button: primary, accent or outline style |
| `image` | Responsive image with alt text and an optional caption |
| `embed` | A video link. YouTube links render as a clickable thumbnail, since email clients cannot play video |
| `quote` | A pull quote with an optional author |
| `columns` | Two side-by-side columns |
| `divider`, `spacer` | Layout helpers |

**Merge variables** work in subjects, preview text and every block: `{{name}}`, `{{first_name}}` and `{{email}}` (an unknown name becomes "there"). Values are HTML-escaped in text and URL-encoded in links, so a subscriber who signs up as `<script>` cannot inject markup into anyone's email, and line breaks are stripped from subjects so a name cannot inject email headers.

---

## Broadcasts

| Action | What happens |
|---|---|
| **Save draft** | Stored, editable, nothing sent. |
| **Schedule** | Sent by the scheduler at the chosen time (must be in the future). The audience is counted when sending starts, so late sign-ups are included. |
| **Send now** | Marked *sending*; the sender starts immediately and continues on every tick until done. |
| **Send test** | One email to an address you choose, rendered for a sample reader. Limited to 30 per hour. |
| **A/B subject** | Give a second subject: half the audience (by subscriber id) gets each. Sends, opens and clicks per variant are returned by `GET /api/admin/newsletter/broadcasts/:id` (`variants`). |
| **Duplicate** | A new draft with the same content. |
| **Resend to non-openers** | A new draft aimed at active subscribers who did not open the original. |
| **Re-engagement** | A ready-made win-back campaign to everyone with no open in N days (30 to 3,650). A dry run shows the count first. |

Only drafts and scheduled broadcasts can be edited, and a broadcast that is sending cannot be deleted. A broadcast stuck in *sending* with no progress for three hours is marked failed so it never blocks the queue; duplicating it and sending again only reaches people who have not received it.

---

## Segments

| Segment | Audience (always active, confirmed subscribers only) |
|---|---|
| `all` | Everyone |
| `tag:<name>` | Subscribers with that tag |
| `high_engagement` | 5 or more opens |
| `inactive_90d` | No open in 90 days |
| `inactive:<days>` | No open in that many days |
| `resend:<broadcastId>` | Did not open that broadcast |

Pending (unconfirmed), unsubscribed and bounced addresses are never included, whatever the segment.

---

## Workflows (automations)

A workflow is a trigger plus an ordered list of steps.

**Triggers**

| Trigger | Starts when |
|---|---|
| `subscribe` | A new or returning subscriber becomes active (after confirmation when double opt-in is on). Switch off globally with *Welcome workflow* in Settings. |
| `tag_added` | A subscriber gains a tag (from a sign-up, an import, the admin or the API). Optionally only a specific tag. |
| `event` | Your app posts an event to the [events API](#events-api). Optionally only a specific event name. |
| `manual` | Only when you enrol people: `POST /api/admin/newsletter/workflows/:id/enroll` with `{"segment": "tag:vip"}` or `{"emails": [...]}` (works for any active workflow). |

**Steps:** `send_email` (subject, preview text, blocks), `wait` (minutes, hours or days), `tag`, `untag`, and `condition` (branch on a tag, *opened any* or *clicked any*; available through the API).

Guarantees:
- A subscriber is never enrolled twice in the same workflow at the same time (a partial unique index enforces it).
- Each due step is claimed with a short lease before it runs, so two overlapping scheduler runs never send the same step twice.
- A failed send is retried three times, 30 minutes apart, then the enrollment is marked failed.
- Unsubscribing cancels every active enrollment.

---

## Collecting subscribers

**Embeddable widget.** Paste this anywhere (a blog, a landing page, a docs site):

```html
<div id="broadside-signup"></div>
<script src="https://news.example.com/widget/newsletter-signup.js"
        data-source="blog-footer"
        data-title="Get the weekly email"
        data-description="One short email every Friday. No spam."
        data-button="Subscribe"
        data-color="#111827"
        data-tags="blog"></script>
```

Every attribute is optional. `data-name="false"` hides the name field, `data-target` renders into another element, `data-success` and `data-note` change the messages. When double opt-in is on, the widget tells people to check their inbox.

**Plain HTML form** (works without JavaScript):

```html
<form method="POST" action="https://news.example.com/api/newsletter/subscribe">
  <input type="email" name="email" required />
  <input type="text" name="name" />
  <input type="text" name="_gotcha" style="display:none" tabindex="-1" autocomplete="off" />
  <button>Subscribe</button>
</form>
```

**From your own code:**

```bash
curl -X POST https://news.example.com/api/newsletter/subscribe \
  -H 'Content-Type: application/json' \
  -d '{"email":"ada@example.com","name":"Ada","source":"pricing-page","tags":"trial"}'
# {"ok":true,"confirm":false}
```

Public callers may attach up to five tags. The answer is the same whether the address was new, already subscribed or pending.

**Double opt-in.** Turn it on in Settings. New sign-ups are stored as *pending* and receive a confirmation email. The link is signed, and opening it shows a button: confirmation happens on a `POST`, so mail scanners that prefetch links never confirm anyone. Pending subscribers receive nothing else until they confirm.

**Import.** CSV with `email`, optional `name` and `tags` columns, up to 10,000 rows. Existing addresses are skipped, new ones start the subscribe workflows.

---

## Events API

Tell Broadside that something happened to a person in your product, and the matching `event` workflows start.

```bash
curl -X POST https://news.example.com/api/v1/events \
  -H "Authorization: Bearer $BROADSIDE_API_KEY" \
  -H 'Content-Type: application/json' \
  -d '{
        "email": "ada@example.com",
        "event": "purchase",
        "name": "Ada Lovelace",
        "tags": ["customer"],
        "confirmed": true,
        "data": { "plan": "pro" }
      }'
```

```json
{ "ok": true, "subscriber": { "id": 42, "email": "ada@example.com", "status": "active", "created": true }, "enrolled": 2 }
```

| Field | Required | Notes |
|---|---|---|
| `email` | yes | Creates the subscriber if needed. |
| `event` | no | 1 to 64 characters: letters, digits, `_ . : -`. Without it the call only creates or tags the subscriber. |
| `name`, `tags`, `source` | no | Tags can start `tag_added` workflows. |
| `confirmed` | no | `true` skips double opt-in when your app already has consent. Otherwise the person gets a confirmation email and event workflows wait until they are active. |
| `data` | no | Any JSON object up to 8 KB, stored on the enrollment. |

The API is off until `BROADSIDE_API_KEY` is set, compares keys in constant time, and is rate limited.

---

## Deliverability

Broadside does what it can inside the message; the rest is DNS on your sending domain.

- **One-click unsubscribe (RFC 8058):** every email carries `List-Unsubscribe` and `List-Unsubscribe-Post` headers, which Gmail and Yahoo require from bulk senders. A one-click `POST` from the mail client unsubscribes immediately; a person following the link sees a confirmation page first.
- **Plain-text part and preheader** on every email.
- **Postal address** in the footer from Settings.
- **Pacing and quota pauses** so a provider limit never turns into thousands of failures.
- **Your job:** verify the domain with your provider and publish SPF, DKIM and a DMARC policy. Use a From address on that domain.

---

## Tracking and analytics

- **Opens:** a 1x1 pixel per recipient. Only the first open per recipient counts towards a broadcast's open rate. No IP address is stored.
- **Clicks:** every button link is rewritten to a redirect that records the click. A click also counts as an open when images were blocked.
- **Signed links:** pixel and click URLs carry an HMAC signature that covers the broadcast, the subscriber and (for clicks) the destination. A forged pixel counts nothing, and an altered click link goes to your home page, so the redirect can never be used to send people elsewhere.
- **Reports:** per broadcast (sent, failed, opens, clicks, unsubscribes, clicks per link, and per-variant results through the API) and overall (growth, events, daily activity).

Apple Mail Privacy Protection and some corporate scanners load pixels automatically, so open rates are an indication, not a fact; clicks are the more reliable signal.

---

## The scheduler

By default the server runs a tick every `SCHEDULER_INTERVAL_SECONDS` (60): the broadcast sender (up to five runs) and then every due workflow step (up to 200). Each part holds a database lease while it runs, so several app instances can share one database without double sends.

Prefer an external cron (serverless hosting, or one worker among many)? Set `SCHEDULER=off` and `CRON_SECRET`, then call:

```bash
curl -H "Authorization: Bearer $CRON_SECRET" https://news.example.com/api/cron/tick
```

---

## Data model

| Table | Holds |
|---|---|
| `newsletter_subscribers` | Email (unique), name, status (`active`, `pending`, `unsubscribed`, `bounced`), source, tags, unsubscribe token, timestamps |
| `broadcasts` | Subject (and B variant), preview text, blocks, sender overrides, segment, status, schedule, counters |
| `broadcast_sends` | One row per recipient: status, variant, failure reason, open and click counts |
| `email_events` | Opens, clicks and unsubscribes with time and user agent (no IP) |
| `email_templates` | Starter and saved designs |
| `email_workflows` | Trigger, trigger config, steps, status, enrolled and completed counts |
| `workflow_enrollments` | Subscriber, current step, next run time, lease, retries, event data |
| `newsletter_settings` | Key-value settings edited in the admin |
| `activity_log` | Admin and system actions (imports, sends, confirmations) |
| `job_leases`, `rate_limits` | Scheduler leases and rate-limit counters |

Everything is created on first use by `lib/schema.ts`.

---

## Security and privacy

- **Admin:** a single owner signs in with `ADMIN_PASSWORD`; the session is an HMAC-signed, `httpOnly`, `sameSite=lax` cookie. Every admin page and API route checks it.
- **Validation:** broadcasts, workflows, settings and imports are validated on the server (types, sizes, emails, colours, segments, schedule times).
- **Email injection:** merge values are escaped, links are limited to `http(s)`, `mailto` and `tel`, and header values are stripped of line breaks.
- **Signed links** for tracking and confirmation; constant-time comparison everywhere a secret is checked.
- **Abuse:** honeypot and per-IP rate limits on sign-up, rate limits on test sends and the events API, CSV export protected against formula injection.
- **Privacy:** no IP addresses are stored with events, the sign-up endpoint does not reveal who is subscribed, and unsubscribes take effect immediately and stop every workflow.

Please report vulnerabilities privately as described in [SECURITY.md](SECURITY.md).

---

## Testing

```bash
npm run typecheck
npm test                                                          # unit tests
TEST_DATABASE_URL=postgres://app:app@localhost:5432/broadside_test npm test   # plus integration tests
```

46 tests. Unit: HTML escaping and link safety, block rendering, merge-variable escaping and header-injection stripping, full email rendering (preheader, unsubscribe, address, pixel, plain text), signed links and tamper detection, segments, provider error classification, quota pause timing, and validation of broadcasts, workflows, settings, tags and API keys. Integration, against a real Postgres with mail captured: single and double opt-in end to end, welcome email on sign-up, workflow waits and completion, re-subscribing, honeypot, HTML form posts, rate limits, a scheduled A/B broadcast sent to completion, variant assignment, manual workflow enrollment, open and click tracking with forged-link rejection, one-click unsubscribe stopping workflows, and the events API. CI runs typecheck, both suites against a Postgres service, and a production build.

---

## Deployment

Broadside is a standard Next.js server (`output: "standalone"`).

- **Docker:** `docker build -t broadside .` then run with your `.env`; the image serves on port 3000.
- **Any Node host:** `npm ci && npm run build && npm start`.
- **Serverless hosts:** work with a managed Postgres; set `SCHEDULER=off` and call `/api/cron/tick` every minute from the host's cron.

Put it behind HTTPS on a subdomain such as `news.example.com` and set `NEXT_PUBLIC_APP_URL` to that origin. Changing `SESSION_SECRET` later invalidates tracking and confirmation links in emails already sent.

---

## Project layout

```
app/
  admin/email/                    the admin (page.tsx): overview, broadcasts, editor, workflows, subscribers, tags, templates, analytics, settings
  api/admin/newsletter/           admin API: broadcasts, send, test, duplicate, resend, clicks, re-engagement,
                                  subscribers, import, export, tags, templates, workflows, enroll, settings, analytics
  api/newsletter/                 public: subscribe, confirm, unsubscribe, track/open, track/click, subscriber-count
  api/v1/events/                  events API (Bearer key)
  api/cron/tick/                  external scheduler entry point
public/widget/                    embeddable sign-up widget
lib/
  newsletter.ts                   rendering, merge variables, signed links, segments, batch sender, workflows
  signup.ts                       the one sign-up path (double opt-in, triggers, first step)
  subscribers.ts                  upsert, unsubscribe, normalisation
  jobs.ts, instrumentation.ts     leases, broadcast sender, tick, in-process scheduler
  settings.ts, schema.ts          settings and the self-creating schema
  broadcast-input.ts, workflow-input.ts   server-side validation
  signing.ts, api-key.ts, public-page.ts, default-templates.ts
tests/                            Vitest: unit and Postgres integration
```

---

## Known limits

- One admin account; no team roles.
- Bounces and complaints are not read back from providers yet: mark bounced addresses by hand or through the API you build on `newsletter_subscribers.status`.
- Condition steps and manual enrollment have no buttons in the UI yet; use the workflows API.
- A/B results are available through the API; the admin shows broadcast totals.
- Click tracking covers button blocks; links inside text blocks are sent as written.
- Sending is sequential within one sender run: right for lists up to the low hundreds of thousands, not for millions per hour.

---

## Roadmap

- [ ] Bounce and complaint webhooks for SES, Postmark and Mailgun that mark subscribers automatically
- [ ] Condition steps in the workflow editor
- [ ] Track links inside text blocks
- [ ] Public archive page of past issues with RSS
- [ ] Subscriber preference centre (topics instead of all-or-nothing)
- [ ] Multiple admins with roles

---

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Keep `npm run typecheck` and `npm test` green, add a test beside any change to rendering, sending, tracking or sign-up, and never commit real subscriber data.

---

## License and credit

Released under the [MIT License](LICENSE). Copyright © 2026 **Syed Ali Adnan**.

You are free to use, modify and distribute this software, including commercially. If you use Broadside or build on it, please credit **Syed Ali Adnan** with a link to [github.com/Adnanali5454](https://github.com/Adnanali5454) and keep the copyright notice in copies of the code.
