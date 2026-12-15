// app/api/admin/newsletter/broadcasts/[id]/duplicate/route.ts
// Duplicate any broadcast as a new draft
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

    const [copy] = await sql`
      INSERT INTO broadcasts (
        subject, subject_b, preview_text, blocks, from_name, from_email, reply_to, segment, status
      ) VALUES (
        ${`${original.subject} (Copy)`},
        ${original.subject_b},
        ${original.preview_text},
        ${JSON.stringify(original.blocks || [])},
        ${original.from_name},
        ${original.from_email},
        ${original.reply_to},
        ${original.segment || "all"},
        'draft'
      )
      RETURNING *
    `
    return NextResponse.json({ broadcast: copy })
  } catch (err: any) {
    return NextResponse.json({ error: sanitizeErrorMessage(err) }, { status: 500 })
  }
}
