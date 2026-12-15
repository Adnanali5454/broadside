// app/api/admin/newsletter/broadcasts/[id]/clicks/route.ts
// Per-URL click breakdown for a sent broadcast (a "click map")
import { NextResponse } from "next/server"
import { sql } from "@/lib/db"
import { requireAdmin } from "@/lib/admin-auth"
import { sanitizeErrorMessage } from "@/lib/api-response"

export const dynamic = "force-dynamic"
export const runtime = 'nodejs'

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const authError = await requireAdmin()
  if (authError) return authError

  const { id } = await params
  const broadcastId = parseInt(id)
  if (isNaN(broadcastId)) return NextResponse.json({ error: "Invalid id" }, { status: 400 })

  try {
    // Aggregate clicks by URL from email_events metadata
    const rows = await sql`
      SELECT
        metadata->>'url' AS url,
        COUNT(*)::int     AS clicks,
        COUNT(DISTINCT subscriber_id)::int AS unique_clicks
      FROM email_events
      WHERE broadcast_id = ${broadcastId}
        AND event_type = 'click'
        AND metadata->>'url' IS NOT NULL
      GROUP BY metadata->>'url'
      ORDER BY clicks DESC
      LIMIT 25
    `

    // Total click count for this broadcast
    const [broadcast] = await sql`SELECT click_count::int AS total FROM broadcasts WHERE id = ${broadcastId}`
    if (!broadcast) return NextResponse.json({ error: "Broadcast not found" }, { status: 404 })

    return NextResponse.json({ urls: rows, total_clicks: broadcast.total ?? 0 })
  } catch (err: any) {
    return NextResponse.json({ error: sanitizeErrorMessage(err) }, { status: 500 })
  }
}
