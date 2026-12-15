// GET / PATCH / DELETE /api/admin/newsletter/broadcasts/:id
import { NextResponse } from "next/server"
import { sql } from "@/lib/db"
import { requireAdmin } from "@/lib/admin-auth"
import { logActivity } from "@/lib/activity"
import { sanitizeErrorMessage } from "@/lib/api-response"
import { parseBroadcastInput } from "@/lib/broadcast-input"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

type Ctx = { params: Promise<{ id: string }> }

async function idFrom(ctx: Ctx): Promise<number | null> {
  const id = Number.parseInt((await ctx.params).id, 10)
  return Number.isFinite(id) && id > 0 ? id : null
}

export async function GET(_request: Request, ctx: Ctx) {
  const authError = await requireAdmin()
  if (authError) return authError
  const id = await idFrom(ctx)
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 })
  try {
    const [broadcast] = await sql`SELECT * FROM broadcasts WHERE id = ${id}`
    if (!broadcast) return NextResponse.json({ error: "Not found" }, { status: 404 })
    // A/B results: sends, opens and clicks per subject variant.
    const variants = await sql`
      SELECT COALESCE(variant, 'A') AS variant,
             COUNT(*) FILTER (WHERE status = 'sent')::int AS sent,
             COUNT(*) FILTER (WHERE opened_at IS NOT NULL)::int AS opened,
             COUNT(*) FILTER (WHERE clicked_at IS NOT NULL)::int AS clicked
      FROM broadcast_sends WHERE broadcast_id = ${id}
      GROUP BY 1 ORDER BY 1
    `
    return NextResponse.json({ broadcast, variants })
  } catch (err) {
    return NextResponse.json({ error: sanitizeErrorMessage(err) }, { status: 500 })
  }
}

export async function PATCH(request: Request, ctx: Ctx) {
  const authError = await requireAdmin()
  if (authError) return authError
  const id = await idFrom(ctx)
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 })

  try {
    const parsed = parseBroadcastInput(await request.json().catch(() => null), { requireSubject: false })
    if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 })
    const b = parsed.value

    const [existing] = await sql`SELECT * FROM broadcasts WHERE id = ${id}`
    if (!existing) return NextResponse.json({ error: "Not found" }, { status: 404 })
    if (existing.status !== "draft" && existing.status !== "scheduled") {
      return NextResponse.json({ error: `A ${existing.status} broadcast cannot be edited` }, { status: 409 })
    }
    const status = b.status ?? existing.status
    const scheduledAt = b.scheduled_at !== undefined ? b.scheduled_at : existing.scheduled_at
    if (status === "scheduled" && !scheduledAt) {
      return NextResponse.json({ error: "A scheduled broadcast needs scheduled_at" }, { status: 400 })
    }

    // Only fields present in the body change. The status guard in WHERE stops a race with "Send now".
    const [updated] = await sql`
      UPDATE broadcasts SET
        subject      = ${b.subject ?? existing.subject},
        subject_b    = ${b.subject_b !== undefined ? b.subject_b : existing.subject_b},
        preview_text = ${b.preview_text !== undefined ? b.preview_text : existing.preview_text},
        blocks       = ${b.blocks !== undefined ? JSON.stringify(b.blocks) : JSON.stringify(existing.blocks ?? [])}::jsonb,
        from_name    = ${b.from_name !== undefined ? b.from_name : existing.from_name},
        from_email   = ${b.from_email !== undefined ? b.from_email : existing.from_email},
        reply_to     = ${b.reply_to !== undefined ? b.reply_to : existing.reply_to},
        segment      = ${b.segment ?? existing.segment},
        status       = ${status},
        scheduled_at = ${status === "draft" && b.scheduled_at === undefined ? null : scheduledAt},
        updated_at   = NOW()
      WHERE id = ${id} AND status IN ('draft','scheduled')
      RETURNING *
    `
    if (!updated) return NextResponse.json({ error: "Broadcast changed while saving; reload and try again" }, { status: 409 })
    return NextResponse.json({ broadcast: updated })
  } catch (err) {
    return NextResponse.json({ error: sanitizeErrorMessage(err) }, { status: 500 })
  }
}

export async function DELETE(_request: Request, ctx: Ctx) {
  const authError = await requireAdmin()
  if (authError) return authError
  const id = await idFrom(ctx)
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 })
  try {
    const [deleted] = await sql`DELETE FROM broadcasts WHERE id = ${id} AND status <> 'sending' RETURNING subject`
    if (!deleted) {
      const [existing] = await sql`SELECT status FROM broadcasts WHERE id = ${id}`
      if (!existing) return NextResponse.json({ error: "Not found" }, { status: 404 })
      return NextResponse.json({ error: "Cannot delete a broadcast while it is sending" }, { status: 409 })
    }
    await logActivity("broadcast_deleted", `Deleted broadcast: "${deleted.subject}"`)
    return NextResponse.json({ ok: true })
  } catch (err) {
    return NextResponse.json({ error: sanitizeErrorMessage(err) }, { status: 500 })
  }
}
