// app/api/admin/newsletter/tags/route.ts
// Tag management: list, rename and delete tags across all subscribers
import { NextResponse } from "next/server"
import { sql } from "@/lib/db"
import { requireAdmin } from "@/lib/admin-auth"
import { triggerWorkflow } from "@/lib/newsletter"
import { sanitizeErrorMessage } from "@/lib/api-response"

export const dynamic = "force-dynamic"
export const runtime = 'nodejs'

// GET — list all unique tags with subscriber counts
export async function GET() {
  const authError = await requireAdmin()
  if (authError) return authError

  try {
    const rows = await sql`
      SELECT
        tag,
        COUNT(*)::int AS total_count,
        COUNT(*) FILTER (WHERE status = 'active')::int AS active_count
      FROM newsletter_subscribers, unnest(tags) AS tag
      GROUP BY tag
      ORDER BY active_count DESC, tag ASC
    `
    return NextResponse.json({ tags: rows })
  } catch (err: any) {
    return NextResponse.json({ error: sanitizeErrorMessage(err) }, { status: 500 })
  }
}

// PATCH — rename a tag across all subscribers
export async function PATCH(request: Request) {
  const authError = await requireAdmin()
  if (authError) return authError

  try {
    const body = await request.json().catch(() => ({}))
    const from = String(body.from ?? "").trim()
    const to = String(body.to ?? "").trim().slice(0, 100)
    if (!from || !to) return NextResponse.json({ error: "Both 'from' and 'to' are required" }, { status: 400 })
    if (from === to) return NextResponse.json({ error: "Tag names must differ" }, { status: 400 })

    // Remove both names, then add the new one, so a subscriber who had both keeps a single tag.
    const updated = await sql`
      UPDATE newsletter_subscribers
      SET tags = array_append(array_remove(array_remove(tags, ${from}), ${to}), ${to}), updated_at = NOW()
      WHERE ${from} = ANY(tags)
      RETURNING id, status
    `

    // The new tag is "added" for these subscribers, so tag_added workflows for it run.
    for (const sub of updated as { id: number; status: string }[]) {
      if (sub.status === "active") await triggerWorkflow("tag_added", sub.id, { tag: to }).catch(() => {})
    }

    return NextResponse.json({ updated: updated.length })
  } catch (err: any) {
    return NextResponse.json({ error: sanitizeErrorMessage(err) }, { status: 500 })
  }
}

// DELETE — remove a tag from every subscriber
export async function DELETE(request: Request) {
  const authError = await requireAdmin()
  if (authError) return authError

  try {
    const body = await request.json().catch(() => ({}))
    const tag = String(body.tag ?? "").trim()
    if (!tag) return NextResponse.json({ error: "Tag is required" }, { status: 400 })

    const removed = await sql`
      UPDATE newsletter_subscribers SET tags = array_remove(tags, ${tag}), updated_at = NOW()
      WHERE ${tag} = ANY(tags)
      RETURNING id
    `
    return NextResponse.json({ ok: true, removed: removed.length })
  } catch (err: any) {
    return NextResponse.json({ error: sanitizeErrorMessage(err) }, { status: 500 })
  }
}
