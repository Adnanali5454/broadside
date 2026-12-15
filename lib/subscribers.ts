/** Subscriber helpers shared by the public sign-up, the admin, CSV import and the events API. */
import { sql } from "@/lib/db"
import { isValidEmail } from "@/lib/utils"

export function normalizeEmail(value: unknown): string | null {
  const email = String(value ?? "").trim().toLowerCase()
  return isValidEmail(email) ? email : null
}

/** Tags from an array or a comma-separated string: trimmed, de-duplicated, max 50 of 100 chars. */
export function normalizeTags(value: unknown): string[] {
  const list = Array.isArray(value) ? value : typeof value === "string" ? value.split(",") : []
  const out: string[] = []
  for (const raw of list) {
    const t = String(raw ?? "").trim().slice(0, 100)
    if (t && !out.includes(t)) out.push(t)
  }
  return out.slice(0, 50)
}

export interface UpsertResult {
  id: number
  email: string
  status: string
  confirmed: boolean
  unsubscribe_token: string
  created: boolean
  /** True when an unsubscribed or bounced address was made active or pending again. */
  reactivated: boolean
  newTags: string[]
}

/**
 * Insert or update a subscriber by email. Never overwrites a known name with an empty one,
 * merges tags, and reports which tags are new (so tag_added workflows can run for them).
 *   resubscribe: an unsubscribed address becomes active again (admin or explicit sign-up)
 *   pending:     new or re-joining subscribers wait for double opt-in confirmation
 */
export async function upsertSubscriber(opts: {
  email: string
  name?: string | null
  source?: string
  tags?: string[]
  resubscribe?: boolean
  pending?: boolean
}): Promise<UpsertResult> {
  const name = opts.name?.trim().slice(0, 200) || null
  const source = (opts.source || "website").trim().slice(0, 60) || "website"
  const tags = opts.tags ?? []
  const status = opts.pending ? "pending" : "active"

  return sql.transaction(async (tx) => {
    const [existing] = await tx`SELECT id, status, tags FROM newsletter_subscribers WHERE email = ${opts.email} FOR UPDATE`
    if (!existing) {
      const [row] = await tx`
        INSERT INTO newsletter_subscribers (email, name, source, tags, status, confirmed, confirmed_at)
        VALUES (${opts.email}, ${name}, ${source}, ${tags}, ${status}, ${!opts.pending}, ${opts.pending ? null : new Date().toISOString()})
        RETURNING id, email, status, confirmed, unsubscribe_token
      `
      return { ...row, created: true, reactivated: false, newTags: tags }
    }
    const before: string[] = existing.tags || []
    const newTags = tags.filter((t) => !before.includes(t))
    const reactivate = opts.resubscribe && existing.status !== "active"
    const [row] = await tx`
      UPDATE newsletter_subscribers SET
        name = COALESCE(${name}, name),
        tags = ${[...before, ...newTags]},
        status = CASE WHEN ${Boolean(reactivate)} THEN ${status} ELSE status END,
        confirmed = CASE WHEN ${Boolean(reactivate)} THEN ${!opts.pending} ELSE confirmed END,
        unsubscribed_at = CASE WHEN ${Boolean(reactivate)} THEN NULL ELSE unsubscribed_at END,
        updated_at = NOW()
      WHERE id = ${existing.id}
      RETURNING id, email, status, confirmed, unsubscribe_token
    `
    return { ...row, created: false, reactivated: Boolean(reactivate), newTags }
  })
}

/** Mark a subscriber unsubscribed and stop their workflows. Returns false for an unknown token. */
export async function unsubscribeByToken(token: string, broadcastId?: number | null): Promise<{ email: string; changed: boolean } | null> {
  const [sub] = await sql`SELECT id, email, status FROM newsletter_subscribers WHERE unsubscribe_token = ${token}`
  if (!sub) return null
  if (sub.status === "unsubscribed") return { email: sub.email, changed: false }
  await sql`
    UPDATE newsletter_subscribers SET status = 'unsubscribed', unsubscribed_at = NOW(), updated_at = NOW()
    WHERE id = ${sub.id}
  `
  await sql`UPDATE workflow_enrollments SET status = 'cancelled' WHERE subscriber_id = ${sub.id} AND status = 'active'`
  const bid = broadcastId && Number.isFinite(broadcastId) ? broadcastId : null
  if (bid) {
    const [b] = await sql`UPDATE broadcasts SET unsubscribe_count = unsubscribe_count + 1 WHERE id = ${bid} RETURNING id`
    await sql`
      INSERT INTO email_events (event_type, broadcast_id, subscriber_id) VALUES ('unsubscribe', ${b ? bid : null}, ${sub.id})
    `
  } else {
    await sql`INSERT INTO email_events (event_type, subscriber_id) VALUES ('unsubscribe', ${sub.id})`
  }
  return { email: sub.email, changed: true }
}
