// GET /api/newsletter/track/click/:broadcastId/:subscriberId?url=...&sig=...
// Records a click and redirects. The signature covers the target URL, so this can never
// be used as an open redirect: an unsigned or altered link goes to the site home instead.
import { NextResponse } from "next/server"
import { sql } from "@/lib/db"
import { appUrl, verifyClickSignature } from "@/lib/newsletter"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

export async function GET(request: Request, { params }: { params: Promise<{ broadcastId: string; subscriberId: string }> }) {
  const { searchParams } = new URL(request.url)
  const rawUrl = searchParams.get("url") || ""
  const sig = searchParams.get("sig")
  const { broadcastId: b, subscriberId: s } = await params
  const broadcastId = Number.parseInt(b, 10)
  const subscriberId = Number.parseInt(s, 10)

  const valid =
    Number.isFinite(broadcastId) &&
    Number.isFinite(subscriberId) &&
    /^https?:\/\//i.test(rawUrl) &&
    verifyClickSignature(broadcastId, subscriberId, rawUrl, sig)
  if (!valid) return NextResponse.redirect(`${appUrl()}/`, { status: 302 })

  try {
    // A click proves an open even when images were blocked: count the open first if there was none.
    const [firstOpen] = await sql`
      UPDATE broadcast_sends SET opened_at = NOW(), open_count = open_count + 1
      WHERE broadcast_id = ${broadcastId} AND subscriber_id = ${subscriberId} AND opened_at IS NULL
      RETURNING id
    `
    if (firstOpen) await sql`UPDATE broadcasts SET open_count = open_count + 1 WHERE id = ${broadcastId}`
    const [row] = await sql`
      UPDATE broadcast_sends SET clicked_at = COALESCE(clicked_at, NOW()), click_count = click_count + 1
      WHERE broadcast_id = ${broadcastId} AND subscriber_id = ${subscriberId}
      RETURNING click_count
    `
    if (row) {
      if (row.click_count === 1) await sql`UPDATE broadcasts SET click_count = click_count + 1 WHERE id = ${broadcastId}`
      await sql`
        INSERT INTO email_events (event_type, broadcast_id, subscriber_id, user_agent, metadata)
        VALUES ('click', ${broadcastId}, ${subscriberId}, ${(request.headers.get("user-agent") || "").slice(0, 300) || null},
                ${JSON.stringify({ url: rawUrl.slice(0, 2000) })}::jsonb)
      `
    }
  } catch (err) {
    console.error("[track/click]", err instanceof Error ? err.message : err)
  }
  return NextResponse.redirect(rawUrl, { status: 302 })
}
