// POST /api/admin/newsletter/broadcasts/:id/send
// Validates, marks the broadcast 'sending' and returns at once. The sender job
// (lib/jobs.ts) delivers it in resumable batches; it is started right after the response.
import { NextResponse, after } from "next/server"
import { sql } from "@/lib/db"
import { requireAdmin } from "@/lib/admin-auth"
import { getSegmentSubscribers } from "@/lib/newsletter"
import { kickBroadcastSender } from "@/lib/jobs"
import { logActivity } from "@/lib/activity"
import { sanitizeErrorMessage } from "@/lib/api-response"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const authError = await requireAdmin()
  if (authError) return authError

  const { id: idStr } = await params
  const broadcastId = parseInt(idStr)
  if (isNaN(broadcastId)) return NextResponse.json({ error: "Invalid id" }, { status: 400 })

  try {
    // Atomically claim the broadcast — only drafts can be sent
    const updated = await sql`
      UPDATE broadcasts SET status = 'sending', updated_at = NOW()
      WHERE id = ${broadcastId} AND status IN ('draft','scheduled')
      RETURNING *
    `
    if (updated.length === 0) {
      const existing = await sql`SELECT status FROM broadcasts WHERE id = ${broadcastId}`
      if (existing.length === 0) return NextResponse.json({ error: "Broadcast not found" }, { status: 404 })
      return NextResponse.json({ error: "Broadcast already sent or in progress" }, { status: 409 })
    }
    const broadcast = updated[0]

    // Count subscribers to validate there are recipients
    const subscribers = await getSegmentSubscribers(broadcast.segment)
    if (subscribers.length === 0) {
      await sql`UPDATE broadcasts SET status = 'draft', updated_at = NOW() WHERE id = ${broadcastId}`
      return NextResponse.json({ error: "No active subscribers in this segment" }, { status: 400 })
    }

    // Store recipient count
    await sql`
      UPDATE broadcasts SET recipient_count = ${subscribers.length}, updated_at = NOW()
      WHERE id = ${broadcastId}
    `

    await logActivity("broadcast_queued", `"${broadcast.subject}" queued for ${subscribers.length} recipients`)
    // Start sending now rather than at the scheduler's next tick.
    after(kickBroadcastSender)

    return NextResponse.json({
      ok: true,
      status: "sending",
      total: subscribers.length,
    })
  } catch (err: any) {
    console.error("[broadcast/send]", err)
    await sql`
      UPDATE broadcasts SET status = 'failed', updated_at = NOW() WHERE id = ${broadcastId}
    `.catch(() => {})
    return NextResponse.json({ error: sanitizeErrorMessage(err) }, { status: 500 })
  }
}
