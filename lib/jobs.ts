/**
 * Background jobs. Each run is short and resumable:
 *   runBroadcastSender  : sends the next batch of one queued or due broadcast
 *   runWorkflows        : runs every workflow step that is due
 * They run from the in-process scheduler (instrumentation.ts) and from
 * GET /api/cron/tick (for an external cron). A database lease stops two
 * app instances from running the same job at the same time.
 */
import crypto from "crypto"
import { sql } from "@/lib/db"
import { getSegmentSubscribers, batchSendBroadcast, nextQuotaReset, processDueEnrollments, type Block } from "@/lib/newsletter"
import { logActivity } from "@/lib/activity"

/** Run `fn` only if this process can take the named lease; returns null when another holder has it. */
export async function withLease<T>(name: string, ttlSeconds: number, fn: () => Promise<T>): Promise<T | null> {
  const holder = `${process.pid}-${crypto.randomBytes(6).toString("hex")}`
  const [got] = await sql`
    INSERT INTO job_leases (name, holder, expires_at)
    VALUES (${name}, ${holder}, NOW() + make_interval(secs => ${ttlSeconds}))
    ON CONFLICT (name) DO UPDATE SET holder = EXCLUDED.holder, expires_at = EXCLUDED.expires_at
      WHERE job_leases.expires_at < NOW()
    RETURNING name
  `
  if (!got) return null
  try {
    return await fn()
  } finally {
    await sql`DELETE FROM job_leases WHERE name = ${name} AND holder = ${holder}`.catch(() => {})
  }
}

export interface SenderResult {
  processed: number
  broadcastId?: number
  sent?: number
  failed?: number
  remaining?: number
  pausedUntil?: string
  error?: string
}

/** Send the next batch of the next broadcast that is sending now or scheduled and due. */
export async function runBroadcastSender(): Promise<SenderResult> {
  // A broadcast stuck in 'sending' with no progress for 3 hours means the sender stopped running: fail it
  // so it does not block the queue (it can be duplicated and resent; nobody already mailed gets it twice).
  await sql`
    UPDATE broadcasts SET status = 'failed', updated_at = NOW()
    WHERE status = 'sending' AND updated_at < NOW() - INTERVAL '3 hours'
      AND (paused_until IS NULL OR paused_until < NOW() - INTERVAL '3 hours')
  `

  const [broadcast] = await sql`
    SELECT * FROM broadcasts
    WHERE (status = 'sending' OR (status = 'scheduled' AND scheduled_at IS NOT NULL AND scheduled_at <= NOW()))
      AND (paused_until IS NULL OR paused_until <= NOW())
    ORDER BY CASE WHEN status = 'sending' THEN 0 ELSE 1 END, COALESCE(scheduled_at, updated_at)
    LIMIT 1
  `
  if (!broadcast) return { processed: 0 }

  const audience = await getSegmentSubscribers(broadcast.segment)
  if (broadcast.status === "scheduled") {
    if (audience.length === 0) {
      await sql`UPDATE broadcasts SET status = 'failed', updated_at = NOW() WHERE id = ${broadcast.id}`
      await logActivity("broadcast_failed", `"${broadcast.subject}" had no recipients in segment ${broadcast.segment}`)
      return { processed: 1, broadcastId: broadcast.id, sent: 0, error: "no recipients" }
    }
    await sql`
      UPDATE broadcasts SET status = 'sending', recipient_count = ${audience.length}, updated_at = NOW()
      WHERE id = ${broadcast.id}
    `
  }

  // Resume: skip everyone already processed by an earlier run.
  const done = await sql`SELECT subscriber_id FROM broadcast_sends WHERE broadcast_id = ${broadcast.id} AND status IN ('sent','failed')`
  const doneIds = new Set((done as { subscriber_id: number }[]).map((r) => r.subscriber_id))
  const remaining = audience.filter((s) => !doneIds.has(s.id))

  if (remaining.length === 0) {
    await sql`UPDATE broadcasts SET status = 'sent', sent_at = COALESCE(sent_at, NOW()), updated_at = NOW() WHERE id = ${broadcast.id}`
    await logActivity("broadcast_sent", `"${broadcast.subject}" finished: ${doneIds.size} processed`)
    return { processed: 1, broadcastId: broadcast.id, sent: 0, failed: 0, remaining: 0 }
  }

  if (broadcast.paused_until) await sql`UPDATE broadcasts SET paused_until = NULL WHERE id = ${broadcast.id}`

  const blocks: Block[] = typeof broadcast.blocks === "string" ? JSON.parse(broadcast.blocks) : broadcast.blocks || []
  const { sent, failed, firstError, stopped } = await batchSendBroadcast({
    broadcastId: broadcast.id,
    subject: broadcast.subject,
    subjectB: broadcast.subject_b,
    previewText: broadcast.preview_text || undefined,
    blocks,
    subscribers: remaining,
    label: `broadcast-${broadcast.id}`,
    fromName: broadcast.from_name,
    fromEmail: broadcast.from_email,
    replyTo: broadcast.reply_to,
  })

  const total = doneIds.size + sent + failed
  if (stopped === "quota") {
    const resumeAt = nextQuotaReset()
    await sql`UPDATE broadcasts SET paused_until = ${resumeAt.toISOString()}, updated_at = NOW() WHERE id = ${broadcast.id}`
    await logActivity(
      "broadcast_paused",
      `"${broadcast.subject}" hit the mail provider's daily limit after ${total}/${audience.length}; resumes after ${resumeAt.toISOString()}`,
    )
    return { processed: 1, broadcastId: broadcast.id, sent, failed, remaining: audience.length - total, pausedUntil: resumeAt.toISOString() }
  }
  if (total >= audience.length) {
    await sql`UPDATE broadcasts SET status = 'sent', sent_at = COALESCE(sent_at, NOW()), updated_at = NOW() WHERE id = ${broadcast.id}`
    await logActivity(
      "broadcast_sent",
      `"${broadcast.subject}" sent: ${total}/${audience.length} processed${firstError ? ` (first error: ${firstError.slice(0, 200)})` : ""}`,
    )
  } else {
    await sql`UPDATE broadcasts SET updated_at = NOW() WHERE id = ${broadcast.id}`
  }
  return { processed: 1, broadcastId: broadcast.id, sent, failed, remaining: Math.max(0, audience.length - total), error: firstError }
}

/** One scheduler tick: the sender (until nothing is left or a run stops early) and due workflow steps. */
export async function runTick(): Promise<{ sender: SenderResult[] | null; workflows: { processed: number; errors: number } | null }> {
  const sender = await withLease("broadcast-sender", 15 * 60, async () => {
    const results: SenderResult[] = []
    // Keep going while there is work, but stop after a few batches so a tick stays bounded.
    for (let i = 0; i < 5; i++) {
      const r = await runBroadcastSender()
      results.push(r)
      if (!r.processed || r.pausedUntil || (r.remaining ?? 0) === 0) break
    }
    return results
  })
  const workflows = await withLease("workflows", 10 * 60, () => processDueEnrollments({ limit: 200 }))
  return { sender, workflows }
}

/** Start the sender now (after "Send now") instead of waiting for the next tick. Never throws. */
export async function kickBroadcastSender(): Promise<void> {
  try {
    await runTick()
  } catch (err: any) {
    console.warn("[jobs] immediate send failed (the scheduler will retry):", err?.message)
  }
}
