// POST /api/admin/newsletter/re-engagement
// Win-back campaign for subscribers who have not opened anything in N days (default 60).
//   { dry_run: true, days }            -> { cold_count }
//   { dry_run: false, days, subject }  -> queues a broadcast to segment inactive:<days>
// The broadcast is sent by the same resumable sender as every other broadcast.
import { NextResponse, after } from "next/server"
import { sql } from "@/lib/db"
import { requireAdmin } from "@/lib/admin-auth"
import { getSegmentSubscribers } from "@/lib/newsletter"
import { DEFAULT_TEMPLATES } from "@/lib/default-templates"
import { kickBroadcastSender } from "@/lib/jobs"
import { sanitizeErrorMessage } from "@/lib/api-response"
import { logActivity } from "@/lib/activity"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

export async function POST(request: Request) {
  const authError = await requireAdmin()
  if (authError) return authError

  const body = await request.json().catch(() => ({}))
  const dryRun = body.dry_run === true
  const days = Math.min(3650, Math.max(30, Number.parseInt(String(body.days ?? "60"), 10) || 60))
  const subject = String(body.subject || "").replace(/[\r\n]+/g, " ").trim().slice(0, 300) || "We miss you. Still interested?"
  const segment = `inactive:${days}`

  try {
    const cold = await getSegmentSubscribers(segment)
    if (dryRun) return NextResponse.json({ dry_run: true, cold_count: cold.length, days })
    if (cold.length === 0) return NextResponse.json({ ok: true, sent: 0, message: "No cold subscribers found" })

    const blocks = DEFAULT_TEMPLATES.find((t) => t.name === "Re-engagement")!.blocks
    const [broadcast] = await sql`
      INSERT INTO broadcasts (subject, preview_text, blocks, segment, status, recipient_count)
      VALUES (${subject}, ${"A quick check-in from us"}, ${JSON.stringify(blocks)}, ${segment}, 'sending', ${cold.length})
      RETURNING id
    `
    await logActivity("broadcast_queued", `Re-engagement campaign queued for ${cold.length} subscribers (inactive ${days} days)`)
    after(kickBroadcastSender)
    return NextResponse.json({ ok: true, queued: cold.length, sent: cold.length, broadcast_id: broadcast.id })
  } catch (err) {
    console.error("[re-engagement]", err)
    return NextResponse.json({ error: sanitizeErrorMessage(err) }, { status: 500 })
  }
}
