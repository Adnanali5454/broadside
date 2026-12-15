// app/api/admin/newsletter/broadcasts/[id]/resend/route.ts
// Create a new draft targeting subscribers who did NOT open the original broadcast
import { NextResponse } from "next/server"
import { sql } from "@/lib/db"
import { requireAdmin } from "@/lib/admin-auth"
import { sanitizeErrorMessage } from "@/lib/api-response"

export const dynamic = "force-dynamic"
export const runtime = 'nodejs'

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const authError = await requireAdmin()
  if (authError) return authError

  const { id } = await params
  const broadcastId = parseInt(id)
  if (isNaN(broadcastId)) return NextResponse.json({ error: "Invalid id" }, { status: 400 })

  try {
    const [original] = await sql`SELECT * FROM broadcasts WHERE id = ${broadcastId}`
    if (!original) return NextResponse.json({ error: "Broadcast not found" }, { status: 404 })
    if (original.status !== "sent") return NextResponse.json({ error: "Only sent broadcasts can be resent" }, { status: 400 })

    // A new draft with the same content and subject (non-openers never saw it), aimed at the
    // segment "resend:<originalId>", which resolves to active subscribers who did not open the original.
    const newSubject = original.subject

    const [newBroadcast] = await sql`
      INSERT INTO broadcasts (
        subject, subject_b, preview_text, blocks, from_name, from_email, reply_to,
        segment, status
      ) VALUES (
        ${newSubject},
        ${original.subject_b ?? null},
        ${original.preview_text},
        ${JSON.stringify(original.blocks || [])},
        ${original.from_name},
        ${original.from_email},
        ${original.reply_to},
        ${`resend:${broadcastId}`},
        'draft'
      )
      RETURNING *
    `

    return NextResponse.json({ broadcast: newBroadcast })
  } catch (err) {
    return NextResponse.json({ error: sanitizeErrorMessage(err) }, { status: 500 })
  }
}
