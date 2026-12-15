// lib/newsletter.ts
// Core newsletter utilities: block rendering, merge variables, signed tracking links,
// audience segments, the resumable batch sender and workflow enrollment.
import { sql } from "@/lib/db"
import { getMailTransporter, isMailConfigured } from "@/lib/mailer"
import { getSettings, type NewsletterSettings } from "@/lib/settings"
import { signParts, verifyParts } from "@/lib/signing"

// ─── TYPES ─────────────────────────────────────────────────────────────────

export type BlockType =
  | "text" | "heading" | "image" | "button"
  | "divider" | "quote" | "columns" | "spacer" | "embed"

export interface Block {
  id: string
  type: BlockType
  content?: string
  align?: "left" | "center" | "right"
  level?: "h2" | "h3"
  label?: string
  href?: string
  style?: "primary" | "accent" | "outline"
  src?: string
  alt?: string
  caption?: string
  author?: string
  left?: string
  right?: string
  height?: number
  url?: string
}

export interface Subscriber {
  id: number
  email: string
  name: string | null
  status: "active" | "unsubscribed" | "bounced" | "pending"
  source: string
  tags: string[]
  unsubscribe_token: string
  subscribed_at: string
}

export interface WorkflowStep {
  id: string
  type: "send_email" | "wait" | "condition" | "tag" | "untag"
  delay_minutes?: number
  label?: string
  subject?: string
  preview_text?: string
  blocks?: Block[]
  condition_field?: string
  condition_operator?: string
  condition_value?: string
  yes_next?: string
  no_next?: string
  tag?: string
}

export const WORKFLOW_TRIGGERS = ["subscribe", "tag_added", "event", "manual"] as const
export type WorkflowTrigger = (typeof WORKFLOW_TRIGGERS)[number]

// ─── ESCAPING ──────────────────────────────────────────────────────────────

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
}

/** Only http(s), mailto and tel links survive; anything else (javascript:, data:) becomes "#". */
export function safeUrl(value: string | undefined | null, fallback = "#"): string {
  const v = String(value ?? "").trim()
  if (!v) return fallback
  if (/^(https?:|mailto:|tel:)/i.test(v)) return v
  if (v.startsWith("/") && !v.startsWith("//")) return v
  return fallback
}

const HEX = /^#[0-9a-f]{6}$/i
const color = (value: string, fallback: string) => (HEX.test(value) ? value : fallback)

// ─── HTML RENDERER ─────────────────────────────────────────────────────────

const BODY_BG = "#F8F9FC"
const BORDER = "#E4E7EE"
const TEXT = "#1A2332"
const MUTED = "#6B7A99"
const SANS = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif"

export interface Brand {
  name: string
  tagline: string
  address: string
  siteUrl: string
  color: string
  accent: string
}

export function brandFromSettings(s: NewsletterSettings): Brand {
  return {
    name: s.newsletter_name || s.from_name || "Newsletter",
    tagline: s.newsletter_tagline || "",
    address: s.physical_address || "",
    siteUrl: s.site_url || appUrl(),
    color: color(s.brand_color, "#111827"),
    accent: color(s.accent_color, "#6366F1"),
  }
}

export function youTubeId(url: string): string | null {
  const m = url.match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/)
  return m ? m[1] : null
}

/**
 * Block text is written by the admin and may contain simple inline HTML (<b>, <a>, <br>),
 * so it is inserted as-is. Subscriber data only ever reaches it through applyVars, which
 * escapes every value. Attributes (href, src, alt) are always escaped here.
 */
export function renderBlock(block: Block, brand: Brand): string {
  const align = ["left", "center", "right"].includes(block.align || "") ? block.align : "left"

  switch (block.type) {
    case "heading": {
      const tag = block.level === "h3" ? "h3" : "h2"
      const size = block.level === "h3" ? "20px" : "26px"
      return `<${tag} style="font-family:Georgia,serif;font-size:${size};color:${brand.color};font-weight:normal;margin:0 0 14px;text-align:${align};line-height:1.3;">${block.content || ""}</${tag}>`
    }
    case "text":
      return `<p style="font-family:${SANS};font-size:15px;line-height:1.75;color:${TEXT};margin:0 0 16px;text-align:${align};">${(block.content || "").replace(/\n/g, "<br>")}</p>`

    case "button": {
      const bg = block.style === "accent" ? brand.accent : block.style === "outline" ? "transparent" : brand.color
      const fg = block.style === "outline" ? brand.color : "#FFFFFF"
      const border = block.style === "outline" ? `border:2px solid ${brand.color};` : ""
      return `<div style="text-align:${align};margin:20px 0;"><a href="${escapeHtml(safeUrl(block.href, brand.siteUrl || "#"))}" style="display:inline-block;background:${bg};color:${fg};${border}padding:13px 28px;border-radius:6px;font-family:${SANS};font-size:14px;font-weight:600;text-decoration:none;">${block.label || "Read more"}</a></div>`
    }
    case "image":
      if (!block.src) return ""
      return `<div style="margin:16px 0;text-align:center;"><img src="${escapeHtml(safeUrl(block.src, ""))}" alt="${escapeHtml(block.alt || "")}" style="max-width:100%;border-radius:6px;display:block;margin:0 auto;" />${
        block.caption ? `<p style="font-family:${SANS};font-size:12px;color:${MUTED};margin:6px 0 0;text-align:center;">${block.caption}</p>` : ""
      }</div>`

    case "embed": {
      // Email clients cannot play video: show the thumbnail, linked to the video.
      const url = safeUrl(block.url, "")
      if (!url) return ""
      const id = youTubeId(url)
      const inner = id
        ? `<img src="https://img.youtube.com/vi/${id}/hqdefault.jpg" alt="${escapeHtml(block.caption || "Watch the video")}" style="max-width:100%;border-radius:6px;display:block;margin:0 auto;" />`
        : `<span style="font-family:${SANS};font-size:14px;color:${brand.color};text-decoration:underline;">${escapeHtml(url)}</span>`
      return `<div style="margin:16px 0;text-align:center;"><a href="${escapeHtml(url)}">${inner}</a>${
        block.caption ? `<p style="font-family:${SANS};font-size:12px;color:${MUTED};margin:6px 0 0;">${block.caption}</p>` : ""
      }</div>`
    }
    case "quote":
      return `<div style="border-left:3px solid ${brand.accent};padding:12px 0 12px 20px;margin:20px 0;"><p style="font-family:Georgia,serif;font-style:italic;font-size:16px;line-height:1.65;color:#4b5563;margin:0 0 8px;">${block.content || ""}</p>${
        block.author ? `<p style="font-size:12px;color:${MUTED};margin:0;font-family:${SANS};">— ${block.author}</p>` : ""
      }</div>`

    case "divider":
      return `<hr style="border:none;border-top:1px solid ${BORDER};margin:20px 0;" />`

    case "spacer":
      return `<div style="height:${Math.min(Math.max(Number(block.height) || 16, 4), 200)}px;"></div>`

    case "columns": {
      const cell = `vertical-align:top;font-family:${SANS};font-size:14px;line-height:1.7;color:${TEXT};`
      return `<table width="100%" role="presentation" style="border-collapse:collapse;margin:16px 0;"><tr><td width="48%" style="${cell}padding-right:12px;">${(block.left || "").replace(/\n/g, "<br>")}</td><td width="4%"></td><td width="48%" style="${cell}padding-left:12px;">${(block.right || "").replace(/\n/g, "<br>")}</td></tr></table>`
    }
    default:
      return ""
  }
}

// ─── MERGE VARIABLES ───────────────────────────────────────────────────────

/** The variables every email can use: {{name}}, {{first_name}}, {{email}}. */
export function subscriberVars(sub: { name: string | null; email: string }): Record<string, string> {
  const name = (sub.name || "").trim()
  return { name: name || "there", first_name: name.split(/\s+/)[0] || "there", email: sub.email }
}

/** Replace {{key}} placeholders in a plain-text string (subjects, preview text). Line breaks are removed. */
export function applyStr(text: string, vars: Record<string, string>): string {
  let result = text
  for (const [key, val] of Object.entries(vars)) result = result.split(`{{${key}}}`).join(val)
  return result.replace(/[\r\n]+/g, " ")
}

const HTML_FIELDS = ["content", "label", "left", "right", "author", "caption"] as const
const URL_FIELDS = ["href", "url"] as const

/**
 * Replace {{key}} placeholders in every text-bearing field of every block.
 * Values are HTML-escaped in text fields and URL-encoded in links, so a subscriber
 * named `<script>` cannot inject markup into anyone's email.
 */
export function applyVars(blocks: Block[], vars: Record<string, string>): Block[] {
  return blocks.map((block) => {
    const b: Block = { ...block }
    for (const [key, val] of Object.entries(vars)) {
      const tag = `{{${key}}}`
      for (const f of HTML_FIELDS) if (b[f]) b[f] = (b[f] as string).split(tag).join(escapeHtml(val))
      for (const f of URL_FIELDS) if (b[f]) b[f] = (b[f] as string).split(tag).join(encodeURIComponent(val))
    }
    return b
  })
}

export function renderEmailHTML(opts: {
  subject: string
  previewText?: string
  blocks: Block[]
  brand: Brand
  unsubscribeUrl: string
  trackingPixelUrl?: string
}): string {
  const { brand } = opts
  const blocksHtml = opts.blocks.map((b) => renderBlock(b, brand)).join("\n")
  const site = brand.siteUrl ? escapeHtml(safeUrl(brand.siteUrl, "")) : ""
  const host = brand.siteUrl.replace(/^https?:\/\//, "").replace(/\/$/, "")
  const preheader = opts.previewText
    ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(opts.previewText)}${"&nbsp;&zwnj;".repeat(40)}</div>`
    : ""

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<meta name="x-apple-disable-message-reformatting" />
<title>${escapeHtml(opts.subject)}</title>
</head>
<body style="margin:0;padding:0;background:${BODY_BG};font-family:${SANS};">
${preheader}
<table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="background:${BODY_BG};padding:32px 16px;">
<tr><td align="center">
<table width="600" cellpadding="0" cellspacing="0" role="presentation" style="max-width:600px;width:100%;background:#FFFFFF;border-radius:4px;overflow:hidden;box-shadow:0 2px 16px rgba(0,0,0,0.06);">
<tr><td style="background:${brand.color};padding:28px 40px;">
${site ? `<a href="${site}" style="text-decoration:none;">` : ""}<div style="font-family:Georgia,serif;font-size:22px;color:${brand.accent};letter-spacing:-0.3px;">${escapeHtml(brand.name)}</div>${
    brand.tagline ? `<div style="font-size:12px;color:rgba(255,255,255,0.6);margin-top:4px;">${escapeHtml(brand.tagline)}</div>` : ""
  }${site ? "</a>" : ""}
</td></tr>
<tr><td style="padding:36px 40px;">
${blocksHtml}
</td></tr>
<tr><td style="background:${BODY_BG};padding:24px 40px;border-top:1px solid ${BORDER};">
<p style="font-size:11px;color:#9ca3af;line-height:1.6;margin:0;text-align:center;">
You're receiving this because you subscribed to ${escapeHtml(brand.name)}${host ? ` at <a href="${site}" style="color:${MUTED};">${escapeHtml(host)}</a>` : ""}.<br />
<a href="${escapeHtml(opts.unsubscribeUrl)}" style="color:${MUTED};">Unsubscribe</a>${brand.address ? `<br />${escapeHtml(brand.address)}` : ""}
</p>
${opts.trackingPixelUrl ? `<img src="${escapeHtml(opts.trackingPixelUrl)}" width="1" height="1" style="display:none;" alt="" />` : ""}
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`
}

/** A readable text/plain alternative, derived from the blocks (better deliverability than HTML only). */
export function renderEmailText(blocks: Block[], unsubscribeUrl: string, brand: Brand): string {
  const strip = (s?: string) =>
    (s || "")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<[^>]+>/g, "")
      .replace(/&nbsp;/g, " ")
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
  const lines: string[] = []
  for (const b of blocks) {
    if (b.type === "heading") lines.push(strip(b.content).toUpperCase())
    else if (b.type === "text") lines.push(strip(b.content))
    else if (b.type === "button") lines.push(`${strip(b.label)}: ${safeUrl(b.href, "")}`)
    else if (b.type === "quote") lines.push(`"${strip(b.content)}"${b.author ? ` — ${strip(b.author)}` : ""}`)
    else if (b.type === "columns") lines.push(strip(b.left), strip(b.right))
    else if (b.type === "image" && b.caption) lines.push(strip(b.caption))
    else if (b.type === "embed" && b.url) lines.push(safeUrl(b.url, ""))
    else if (b.type === "divider") lines.push("----")
  }
  lines.push("", `${brand.name}${brand.address ? ` · ${brand.address}` : ""}`, `Unsubscribe: ${unsubscribeUrl}`)
  return lines.filter((l, i, a) => !(l === "" && a[i - 1] === "")).join("\n\n").replace(/\n{3,}/g, "\n\n").trim()
}

// ─── URLS ──────────────────────────────────────────────────────────────────

export function appUrl(): string {
  return (process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000").replace(/\/$/, "")
}

export function buildUnsubscribeUrl(token: string, broadcastId?: number): string {
  return `${appUrl()}/api/newsletter/unsubscribe/${encodeURIComponent(token)}${broadcastId ? `?bid=${broadcastId}` : ""}`
}

export function buildTrackingPixelUrl(broadcastId: number, subscriberId: number): string {
  const sig = signParts("open", broadcastId, subscriberId)
  return `${appUrl()}/api/newsletter/track/open/${broadcastId}/${subscriberId}?sig=${sig}`
}

export function buildClickTrackingUrl(broadcastId: number, subscriberId: number, targetUrl: string): string {
  const sig = signParts("click", broadcastId, subscriberId, targetUrl)
  return `${appUrl()}/api/newsletter/track/click/${broadcastId}/${subscriberId}?url=${encodeURIComponent(targetUrl)}&sig=${sig}`
}

/** Tracking links are signed, so nobody can inflate counts or turn the click endpoint into an open redirect. */
export function verifyOpenSignature(broadcastId: number, subscriberId: number, sig: string | null): boolean {
  return verifyParts(sig, "open", broadcastId, subscriberId)
}

export function verifyClickSignature(broadcastId: number, subscriberId: number, url: string, sig: string | null): boolean {
  return verifyParts(sig, "click", broadcastId, subscriberId, url)
}

export function buildConfirmUrl(token: string): string {
  return `${appUrl()}/api/newsletter/confirm/${encodeURIComponent(token)}?sig=${signParts("confirm", token)}`
}

// ─── SEND ONE EMAIL ────────────────────────────────────────────────────────

export interface NewsletterMessage {
  to: string
  subject: string
  html: string
  text?: string
  unsubscribeUrl?: string
  settings?: NewsletterSettings
}

/**
 * Sends one email through the configured SMTP server, with RFC 8058 one-click
 * List-Unsubscribe headers (required by Gmail and Yahoo for bulk senders).
 */
export async function sendNewsletterEmail(message: NewsletterMessage): Promise<void> {
  const s = message.settings ?? (await getSettings())
  const fromEmail = s.from_email || process.env.MAIL_FROM_EMAIL || "no-reply@example.com"
  const fromName = (s.from_name || process.env.MAIL_FROM_NAME || "").replace(/["\r\n]/g, "")
  const headers: Record<string, string> = {}
  if (message.unsubscribeUrl) {
    headers["List-Unsubscribe"] = `<${message.unsubscribeUrl}>`
    headers["List-Unsubscribe-Post"] = "List-Unsubscribe=One-Click"
  }
  await getMailTransporter().sendMail({
    from: fromName ? `"${fromName}" <${fromEmail}>` : fromEmail,
    to: message.to,
    replyTo: s.reply_to || undefined,
    subject: message.subject,
    html: message.html,
    text: message.text,
    headers,
  })
  if (!isMailConfigured()) console.log(`[mail] not sent (SMTP_HOST unset): to=${message.to} subject="${message.subject}"`)
}

/** Render and send one personalised email to one subscriber (workflows, tests, re-engagement). */
export async function sendToSubscriber(opts: {
  subscriber: { id?: number; email: string; name: string | null; unsubscribe_token: string }
  subject: string
  previewText?: string
  blocks: Block[]
  broadcastId?: number
  extraVars?: Record<string, string>
  settings?: NewsletterSettings
}): Promise<void> {
  const settings = opts.settings ?? (await getSettings())
  const brand = brandFromSettings(settings)
  const vars = { ...(opts.extraVars || {}), ...subscriberVars(opts.subscriber) }
  const unsubscribeUrl = buildUnsubscribeUrl(opts.subscriber.unsubscribe_token, opts.broadcastId)
  // Variables first, then tracking: the click link signs the final, personalised URL.
  const personalised = applyVars(opts.blocks, vars)
  const blocks =
    opts.broadcastId && opts.subscriber.id
      ? personalised.map((b) =>
          b.type === "button" && b.href && /^https?:/i.test(b.href)
            ? { ...b, href: buildClickTrackingUrl(opts.broadcastId!, opts.subscriber.id!, b.href) }
            : b,
        )
      : personalised
  const subject = applyStr(opts.subject, vars)
  const previewText = opts.previewText ? applyStr(opts.previewText, vars) : undefined
  const html = renderEmailHTML({
    subject,
    previewText,
    blocks,
    brand,
    unsubscribeUrl,
    trackingPixelUrl:
      opts.broadcastId && opts.subscriber.id ? buildTrackingPixelUrl(opts.broadcastId, opts.subscriber.id) : undefined,
  })
  await sendNewsletterEmail({
    to: opts.subscriber.email,
    subject,
    html,
    text: renderEmailText(blocks, unsubscribeUrl, brand),
    unsubscribeUrl,
    settings,
  })
}

// ─── SEGMENTS ──────────────────────────────────────────────────────────────

const SUB_COLS = "ns.id, ns.email, ns.name, ns.status, ns.source, ns.tags, ns.unsubscribe_token, ns.subscribed_at"

/**
 * Audience for a broadcast. Segments:
 *   all, tag:<name>, high_engagement (5+ opens), inactive_90d or inactive:<days> (no open in that many days),
 *   resend:<broadcastId> (did not open that broadcast)
 * Only active, confirmed subscribers are ever returned.
 */
export async function getSegmentSubscribers(segment: string): Promise<Subscriber[]> {
  const base = `FROM newsletter_subscribers ns WHERE ns.status = 'active' AND ns.confirmed = true`
  if (segment === "all") {
    return sql.query(`SELECT ${SUB_COLS} ${base} ORDER BY ns.id`)
  }
  if (segment.startsWith("tag:")) {
    return sql.query(`SELECT ${SUB_COLS} ${base} AND $1 = ANY(ns.tags) ORDER BY ns.id`, [segment.slice(4)])
  }
  if (segment === "high_engagement") {
    return sql.query(
      `SELECT ${SUB_COLS} ${base}
         AND (SELECT COUNT(*) FROM broadcast_sends bs WHERE bs.subscriber_id = ns.id AND bs.opened_at IS NOT NULL) >= 5
       ORDER BY ns.id`,
    )
  }
  const inactive = segment === "inactive_90d" ? 90 : segment.startsWith("inactive:") ? Number.parseInt(segment.slice(9), 10) : NaN
  if (Number.isFinite(inactive) && inactive >= 1) {
    // Subscribed for at least N days and opened nothing in the last N days.
    return sql.query(
      `SELECT ${SUB_COLS} ${base}
         AND ns.subscribed_at < NOW() - make_interval(days => $1)
         AND NOT EXISTS (SELECT 1 FROM broadcast_sends bs WHERE bs.subscriber_id = ns.id
                          AND bs.opened_at IS NOT NULL AND bs.opened_at > NOW() - make_interval(days => $1))
       ORDER BY ns.id`,
      [inactive],
    )
  }
  if (segment.startsWith("resend:")) {
    const originalId = Number.parseInt(segment.slice(7), 10)
    if (!Number.isFinite(originalId)) return []
    return sql.query(
      `SELECT ${SUB_COLS} ${base}
         AND NOT EXISTS (SELECT 1 FROM broadcast_sends bs WHERE bs.subscriber_id = ns.id
                          AND bs.broadcast_id = $1 AND bs.opened_at IS NOT NULL)
       ORDER BY ns.id`,
      [originalId],
    )
  }
  return []
}

export function isKnownSegment(segment: string): boolean {
  return (
    ["all", "high_engagement", "inactive_90d"].includes(segment) ||
    /^tag:.{1,100}$/.test(segment) ||
    /^inactive:\d{1,4}$/.test(segment) ||
    /^resend:\d+$/.test(segment)
  )
}

// ─── BATCH SENDER ──────────────────────────────────────────────────────────
// Sends one broadcast in resumable batches. The job (lib/jobs.ts) calls it once per
// run with the subscribers not yet processed; each send is recorded in broadcast_sends,
// so a crash or restart never mails anyone twice.
//
// Provider limits: a daily-quota error stops the run without failing anyone (the job
// pauses the broadcast until the next UTC midnight), and a rate-limit error is retried
// once after a pause.

const num = (v: string | undefined, d: number) => (v && Number.isFinite(Number(v)) ? Number(v) : d)
export const SEND_DELAY_MS = () => num(process.env.SEND_DELAY_MS, 800)
export const MAX_PER_RUN = () => num(process.env.SEND_MAX_PER_RUN, 200)
const RATE_LIMIT_BACKOFF_MS = 2_000

export type SendErrorKind = "quota" | "rate_limit" | "other"

/** What a provider's send error means for the rest of the run. */
export function classifySendError(message: string): SendErrorKind {
  if (/daily (email )?sending quota|daily limit|quota (has been )?exceeded|reached your .*quota/i.test(message)) return "quota"
  if (/too many requests|rate limit|429|unusual sending activity|421 /i.test(message)) return "rate_limit"
  return "other"
}

/** When a paused broadcast may try again: 5 minutes past the next UTC midnight (when daily quotas reset). */
export function nextQuotaReset(now: Date = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 0, 5, 0))
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

export async function batchSendBroadcast(opts: {
  broadcastId: number
  subject: string
  subjectB?: string | null
  previewText?: string
  blocks: Block[]
  subscribers: { id: number; email: string; name: string | null; unsubscribe_token: string }[]
  label?: string
  delayMs?: number
  /** Per-broadcast sender overrides; empty values fall back to Settings. */
  fromName?: string | null
  fromEmail?: string | null
  replyTo?: string | null
}): Promise<{ sent: number; failed: number; firstError?: string; stopped?: "quota" | "rate_limit" }> {
  const base = await getSettings()
  const settings: NewsletterSettings = {
    ...base,
    from_name: opts.fromName || base.from_name,
    from_email: opts.fromEmail || base.from_email,
    reply_to: opts.replyTo || base.reply_to,
  }
  const capped = opts.subscribers.slice(0, MAX_PER_RUN())
  const delay = opts.delayMs ?? SEND_DELAY_MS()
  const label = opts.label || "batchSend"
  let sent = 0
  let failed = 0
  let firstError: string | undefined
  let stopped: "quota" | "rate_limit" | undefined

  for (let i = 0; i < capped.length; i++) {
    const sub = capped[i]
    // A/B subject test: odd subscriber ids get variant B.
    const subject = opts.subjectB && sub.id % 2 === 1 ? opts.subjectB : opts.subject
    const variant = opts.subjectB ? (sub.id % 2 === 1 ? "B" : "A") : null
    const message = {
      subscriber: sub,
      subject,
      previewText: opts.previewText,
      blocks: opts.blocks,
      broadcastId: opts.broadcastId,
      settings,
    }
    try {
      try {
        await sendToSubscriber(message)
      } catch (first: any) {
        if (classifySendError(String(first?.message ?? first)) !== "rate_limit") throw first
        await sleep(RATE_LIMIT_BACKOFF_MS)
        await sendToSubscriber(message)
      }
      await sql`
        INSERT INTO broadcast_sends (broadcast_id, subscriber_id, status, sent_at, variant)
        VALUES (${opts.broadcastId}, ${sub.id}, 'sent', NOW(), ${variant})
        ON CONFLICT (broadcast_id, subscriber_id) DO UPDATE SET status = 'sent', sent_at = NOW(), failed_reason = NULL
      `
      await sql`UPDATE broadcasts SET sent_count = sent_count + 1, updated_at = NOW() WHERE id = ${opts.broadcastId}`
      sent++
    } catch (err: any) {
      const reason = String(err?.message || "Unknown error").slice(0, 500)
      if (!firstError) firstError = reason
      const kind = classifySendError(reason)
      if (kind !== "other") {
        // Not this subscriber's fault: stop, leave them unsent, resume later.
        console.warn(`[${label}] stopping: ${kind} (${reason.slice(0, 120)})`)
        stopped = kind
        break
      }
      console.error(`[${label}] failed for subscriber ${sub.id}:`, reason)
      await sql`
        INSERT INTO broadcast_sends (broadcast_id, subscriber_id, status, failed_reason, variant)
        VALUES (${opts.broadcastId}, ${sub.id}, 'failed', ${reason}, ${variant})
        ON CONFLICT (broadcast_id, subscriber_id) DO UPDATE SET status = 'failed', failed_reason = ${reason}
      `.catch(() => {})
      await sql`UPDATE broadcasts SET failed_count = failed_count + 1, updated_at = NOW() WHERE id = ${opts.broadcastId}`.catch(() => {})
      failed++
    }
    if (i + 1 < capped.length && delay > 0) await sleep(delay)
  }

  return { sent, failed, firstError, stopped }
}

// ─── WORKFLOWS ─────────────────────────────────────────────────────────────

/**
 * Enrol one subscriber in every active workflow with this trigger.
 *   subscribe  : on sign-up (and on confirmation with double opt-in), if the welcome setting is on
 *   tag_added  : metadata.tag must equal trigger_config.tag (or the workflow has no tag filter)
 *   event      : metadata.event must equal trigger_config.event (posted to /api/v1/events)
 *   manual     : only through enrollInWorkflow (admin API)
 * Step 0 waits its own delay_minutes; a zero delay is sent by the next job run (or right
 * away when the caller runs processDueEnrollments for this subscriber).
 */
export async function triggerWorkflow(
  triggerType: WorkflowTrigger,
  subscriberId: number,
  metadata: Record<string, any> = {},
): Promise<number> {
  if (triggerType === "subscribe") {
    const s = await getSettings()
    if (s.welcome_workflow === "false") return 0
  }
  const rows = await sql`
    SELECT id, steps, trigger_config FROM email_workflows
    WHERE trigger = ${triggerType} AND status = 'active'
  `
  const workflows = (rows as any[]).filter((w) => {
    const cfg = w.trigger_config || {}
    if (triggerType === "tag_added") return !cfg.tag || cfg.tag === metadata.tag
    if (triggerType === "event") return !cfg.event || cfg.event === metadata.event
    return true
  })

  let enrolled = 0
  for (const wf of workflows) {
    const steps: WorkflowStep[] = Array.isArray(wf.steps) ? wf.steps : []
    if (steps.length === 0) continue
    const nextSendAt = new Date(Date.now() + stepDelayMs(steps[0]))
    // The partial unique index (one active enrollment per workflow and subscriber) makes this idempotent.
    const inserted = await sql`
      INSERT INTO workflow_enrollments (workflow_id, subscriber_id, current_step, status, next_send_at, metadata)
      VALUES (${wf.id}, ${subscriberId}, 0, 'active', ${nextSendAt.toISOString()}, ${JSON.stringify(metadata)})
      ON CONFLICT DO NOTHING
      RETURNING id
    `
    if (inserted.length) {
      await sql`UPDATE email_workflows SET enrolled = enrolled + 1 WHERE id = ${wf.id}`
      enrolled++
    }
  }
  return enrolled
}

/**
 * Enrol chosen subscribers in one workflow, whatever its trigger (how "manual" workflows start).
 * Only active subscribers are enrolled; people already in the workflow are skipped.
 */
export async function enrollInWorkflow(workflowId: number, subscriberIds: number[], metadata: Record<string, any> = {}): Promise<number> {
  const [wf] = await sql`SELECT id, steps, status FROM email_workflows WHERE id = ${workflowId}`
  if (!wf || wf.status !== "active") throw new Error("Workflow must exist and be active")
  const steps: WorkflowStep[] = Array.isArray(wf.steps) ? wf.steps : []
  if (steps.length === 0 || subscriberIds.length === 0) return 0
  const nextSendAt = new Date(Date.now() + stepDelayMs(steps[0])).toISOString()
  const inserted = await sql`
    INSERT INTO workflow_enrollments (workflow_id, subscriber_id, current_step, status, next_send_at, metadata)
    SELECT ${workflowId}, s.id, 0, 'active', ${nextSendAt}, ${JSON.stringify(metadata)}
    FROM newsletter_subscribers s
    WHERE s.id = ANY(${subscriberIds}::int[]) AND s.status = 'active'
    ON CONFLICT DO NOTHING
    RETURNING id
  `
  if (inserted.length) await sql`UPDATE email_workflows SET enrolled = enrolled + ${inserted.length} WHERE id = ${workflowId}`
  return inserted.length
}

/** How long to wait before running a step. Every step type may carry a delay; wait steps exist only for it. */
export function stepDelayMs(step: WorkflowStep | undefined): number {
  const minutes = Number(step?.delay_minutes) || 0
  return Math.max(0, Math.min(minutes, 60 * 24 * 365)) * 60_000
}

const MAX_RETRIES = 3

/** Does a condition step pass for this subscriber? */
export async function evaluateCondition(step: WorkflowStep, subscriberId: number, tags: string[]): Promise<boolean> {
  const field = step.condition_field || "tag"
  const value = step.condition_value || ""
  let result = false
  if (field === "tag") result = tags.includes(value)
  else if (field === "opened_any") {
    const [r] = await sql`SELECT 1 AS ok FROM broadcast_sends WHERE subscriber_id = ${subscriberId} AND opened_at IS NOT NULL LIMIT 1`
    result = Boolean(r)
  } else if (field === "clicked_any") {
    const [r] = await sql`SELECT 1 AS ok FROM broadcast_sends WHERE subscriber_id = ${subscriberId} AND clicked_at IS NOT NULL LIMIT 1`
    result = Boolean(r)
  }
  return step.condition_operator === "is_not" || step.condition_operator === "not" ? !result : result
}

/**
 * Run every workflow step that is due (optionally only for one subscriber, e.g. right after sign-up).
 * Each enrollment is claimed with a lease before it runs, so two overlapping runs never
 * send the same step twice.
 */
export async function processDueEnrollments(opts: { subscriberId?: number; limit?: number } = {}): Promise<{ processed: number; errors: number }> {
  const limit = opts.limit ?? 100
  const due = (await sql.query(
    `UPDATE workflow_enrollments e SET claimed_until = NOW() + INTERVAL '5 minutes'
     WHERE e.id IN (
       SELECT e2.id FROM workflow_enrollments e2
       JOIN email_workflows w ON w.id = e2.workflow_id AND w.status = 'active'
       JOIN newsletter_subscribers s ON s.id = e2.subscriber_id AND s.status = 'active'
       WHERE e2.status = 'active' AND e2.next_send_at <= NOW()
         AND (e2.claimed_until IS NULL OR e2.claimed_until < NOW())
         ${opts.subscriberId ? "AND e2.subscriber_id = $2" : ""}
       ORDER BY e2.next_send_at
       LIMIT $1
       FOR UPDATE OF e2 SKIP LOCKED)
     RETURNING e.id`,
    opts.subscriberId ? [limit, opts.subscriberId] : [limit],
  )) as { id: number }[]
  if (due.length === 0) return { processed: 0, errors: 0 }

  const settings = await getSettings()
  let processed = 0
  let errors = 0
  for (const { id } of due) {
    const [e] = await sql`
      SELECT e.id, e.workflow_id, e.subscriber_id, e.current_step, e.retry_count, w.steps,
             s.email, s.name, s.unsubscribe_token, s.tags
      FROM workflow_enrollments e
      JOIN email_workflows w ON w.id = e.workflow_id
      JOIN newsletter_subscribers s ON s.id = e.subscriber_id
      WHERE e.id = ${id}
    `
    if (!e) continue
    try {
      const steps: WorkflowStep[] = Array.isArray(e.steps) ? e.steps : []
      const step = steps[e.current_step]
      let nextIndex = e.current_step + 1

      if (step?.type === "send_email") {
        try {
          await sendToSubscriber({
            subscriber: { id: e.subscriber_id, email: e.email, name: e.name, unsubscribe_token: e.unsubscribe_token },
            subject: step.subject || "",
            previewText: step.preview_text || undefined,
            blocks: step.blocks || [],
            settings,
          })
        } catch (sendErr: any) {
          errors++
          const retries = (e.retry_count || 0) + 1
          if (retries <= MAX_RETRIES) {
            await sql`
              UPDATE workflow_enrollments
              SET next_send_at = NOW() + INTERVAL '30 minutes', retry_count = ${retries}, claimed_until = NULL
              WHERE id = ${e.id}
            `
          } else {
            await sql`UPDATE workflow_enrollments SET status = 'failed', completed_at = NOW(), claimed_until = NULL WHERE id = ${e.id}`
          }
          console.error(`[workflows] enrollment ${e.id} send failed (try ${retries}/${MAX_RETRIES}):`, sendErr?.message)
          continue
        }
      } else if (step?.type === "tag" && step.tag) {
        await sql`
          UPDATE newsletter_subscribers SET tags = array_append(COALESCE(tags, '{}'), ${step.tag}), updated_at = NOW()
          WHERE id = ${e.subscriber_id} AND NOT (${step.tag} = ANY(COALESCE(tags, '{}')))
        `
      } else if (step?.type === "untag" && step.tag) {
        await sql`UPDATE newsletter_subscribers SET tags = array_remove(tags, ${step.tag}), updated_at = NOW() WHERE id = ${e.subscriber_id}`
      } else if (step?.type === "condition") {
        const passed = await evaluateCondition(step, e.subscriber_id, e.tags || [])
        const target = passed ? step.yes_next : step.no_next
        if (target === "end") nextIndex = steps.length
        else if (target) {
          const idx = steps.findIndex((s) => s.id === target)
          if (idx >= 0) nextIndex = idx
        }
      }
      // "wait" steps do nothing: their delay was already served by next_send_at.

      const next = steps[nextIndex]
      if (!step || !next) {
        await sql`
          UPDATE workflow_enrollments SET status = 'completed', completed_at = NOW(), retry_count = 0, claimed_until = NULL
          WHERE id = ${e.id}
        `
        await sql`UPDATE email_workflows SET completed = completed + 1 WHERE id = ${e.workflow_id}`
      } else {
        const at = new Date(Date.now() + stepDelayMs(next))
        await sql`
          UPDATE workflow_enrollments
          SET current_step = ${nextIndex}, next_send_at = ${at.toISOString()}, retry_count = 0, claimed_until = NULL
          WHERE id = ${e.id}
        `
      }
      processed++
    } catch (err: any) {
      errors++
      await sql`UPDATE workflow_enrollments SET claimed_until = NULL WHERE id = ${e.id}`.catch(() => {})
      console.error(`[workflows] enrollment ${e.id}:`, err?.message)
    }
  }
  return { processed, errors }
}
