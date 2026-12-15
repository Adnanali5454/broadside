// GET /api/newsletter/track/open/:broadcastId/:subscriberId?sig=...
// 1x1 tracking pixel. Counts an open only when the signature matches, so nobody can
// inflate open rates by guessing ids. Always returns the pixel. Stores no IP address.
import { NextResponse } from "next/server"
import { sql } from "@/lib/db"
import { verifyOpenSignature } from "@/lib/newsletter"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

const PIXEL = Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64")

export async function GET(request: Request, { params }: { params: Promise<{ broadcastId: string; subscriberId: string }> }) {
  const { broadcastId: b, subscriberId: s } = await params
  const broadcastId = Number.parseInt(b, 10)
  const subscriberId = Number.parseInt(s, 10)
  const sig = new URL(request.url).searchParams.get("sig")

  if (Number.isFinite(broadcastId) && Number.isFinite(subscriberId) && verifyOpenSignature(broadcastId, subscriberId, sig)) {
    try {
      const [row] = await sql`
        UPDATE broadcast_sends SET opened_at = COALESCE(opened_at, NOW()), open_count = open_count + 1
        WHERE broadcast_id = ${broadcastId} AND subscriber_id = ${subscriberId}
        RETURNING open_count
      `
      if (row) {
        // Broadcast-level count is unique opens: only the first open of each recipient.
        if (row.open_count === 1) await sql`UPDATE broadcasts SET open_count = open_count + 1 WHERE id = ${broadcastId}`
        await sql`
          INSERT INTO email_events (event_type, broadcast_id, subscriber_id, user_agent)
          VALUES ('open', ${broadcastId}, ${subscriberId}, ${(request.headers.get("user-agent") || "").slice(0, 300) || null})
        `
      }
    } catch (err) {
      console.error("[track/open]", err instanceof Error ? err.message : err)
    }
  }

  return new NextResponse(new Uint8Array(PIXEL), {
    headers: { "Content-Type": "image/gif", "Cache-Control": "no-store, no-cache, must-revalidate, private", Pragma: "no-cache" },
  })
}
