// GET  /api/admin/newsletter/broadcasts : list (optionally ?status=draft|scheduled|sending|sent|failed)
// POST /api/admin/newsletter/broadcasts : create a draft or scheduled broadcast
import { NextResponse } from "next/server"
import { sql } from "@/lib/db"
import { requireAdmin } from "@/lib/admin-auth"
import { logActivity } from "@/lib/activity"
import { sanitizeErrorMessage } from "@/lib/api-response"
import { parseBroadcastInput } from "@/lib/broadcast-input"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

const STATUSES = ["draft", "scheduled", "sending", "sent", "failed"]

export async function GET(request: Request) {
  const authError = await requireAdmin()
  if (authError) return authError

  const status = new URL(request.url).searchParams.get("status") || "all"
  try {
    const rows = STATUSES.includes(status)
      ? await sql`SELECT * FROM broadcasts WHERE status = ${status} ORDER BY created_at DESC LIMIT 200`
      : await sql`SELECT * FROM broadcasts ORDER BY created_at DESC LIMIT 200`
    return NextResponse.json({ broadcasts: rows })
  } catch (err) {
    console.error("[broadcasts GET]", err)
    return NextResponse.json({ error: sanitizeErrorMessage(err) }, { status: 500 })
  }
}

export async function POST(request: Request) {
  const authError = await requireAdmin()
  if (authError) return authError

  try {
    const parsed = parseBroadcastInput(await request.json().catch(() => null), { requireSubject: true })
    if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 })
    const b = parsed.value

    const [broadcast] = await sql`
      INSERT INTO broadcasts
        (subject, subject_b, preview_text, blocks, from_name, from_email, reply_to, segment, status, scheduled_at)
      VALUES
        (${b.subject}, ${b.subject_b ?? null}, ${b.preview_text ?? null}, ${JSON.stringify(b.blocks ?? [])},
         ${b.from_name ?? null}, ${b.from_email ?? null}, ${b.reply_to ?? null},
         ${b.segment ?? "all"}, ${b.status ?? "draft"}, ${b.scheduled_at ?? null})
      RETURNING *
    `
    await logActivity("broadcast_created", `Broadcast created: "${b.subject}"`)
    return NextResponse.json({ broadcast })
  } catch (err) {
    console.error("[broadcasts POST]", err)
    return NextResponse.json({ error: sanitizeErrorMessage(err) }, { status: 500 })
  }
}
