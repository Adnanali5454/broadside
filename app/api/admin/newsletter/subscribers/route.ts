// GET    /api/admin/newsletter/subscribers : list with search, filters and pagination
// POST   /api/admin/newsletter/subscribers : add one subscriber (runs subscribe + tag_added workflows)
// DELETE /api/admin/newsletter/subscribers : delete { ids: number[] } permanently
import { NextResponse } from "next/server"
import { sql } from "@/lib/db"
import { requireAdmin } from "@/lib/admin-auth"
import { triggerWorkflow } from "@/lib/newsletter"
import { normalizeEmail, normalizeTags, upsertSubscriber } from "@/lib/subscribers"
import { logActivity } from "@/lib/activity"
import { sanitizeErrorMessage } from "@/lib/api-response"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

export async function GET(request: Request) {
  const authError = await requireAdmin()
  if (authError) return authError

  const { searchParams } = new URL(request.url)
  const rawPage = Number.parseInt(searchParams.get("page") || "1", 10)
  const rawLimit = Number.parseInt(searchParams.get("limit") || "50", 10)
  const page = Math.max(1, Number.isNaN(rawPage) ? 1 : rawPage)
  const limit = Math.min(500, Math.max(1, Number.isNaN(rawLimit) ? 50 : rawLimit))
  const offset = (page - 1) * limit
  const search = searchParams.get("q")?.trim() || ""
  const status = searchParams.get("status") || "all"
  const source = searchParams.get("source") || ""
  const tag = searchParams.get("tag") || ""

  try {
    const params: unknown[] = []
    const conditions: string[] = []
    if (status !== "all") { params.push(status); conditions.push(`ns.status = $${params.length}`) }
    if (source) { params.push(source); conditions.push(`ns.source = $${params.length}`) }
    if (tag) { params.push(tag); conditions.push(`$${params.length} = ANY(ns.tags)`) }
    if (search) {
      params.push(`%${search.replace(/[\\%_]/g, (c) => `\\${c}`)}%`)
      conditions.push(`(ns.email ILIKE $${params.length} OR ns.name ILIKE $${params.length})`)
    }
    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : ""
    const listParams = [...params, limit, offset]
    const rows = await sql.query(
      `SELECT ns.id, ns.email, ns.name, ns.status, ns.source, ns.tags,
              ns.subscribed_at, ns.unsubscribed_at, ns.confirmed,
              COALESCE(opens.cnt, 0) AS opens
       FROM newsletter_subscribers ns
       LEFT JOIN (
         SELECT subscriber_id, COUNT(*)::int AS cnt FROM broadcast_sends
         WHERE opened_at IS NOT NULL GROUP BY subscriber_id
       ) opens ON opens.subscriber_id = ns.id
       ${where}
       ORDER BY ns.subscribed_at DESC, ns.id DESC
       LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
      listParams,
    )
    const [{ count }] = await sql.query(`SELECT COUNT(*)::int AS count FROM newsletter_subscribers ns ${where}`, params)
    const [stats] = await sql`
      SELECT
        COUNT(*) FILTER (WHERE status = 'active')::int       AS active,
        COUNT(*) FILTER (WHERE status = 'pending')::int      AS pending,
        COUNT(*) FILTER (WHERE status = 'unsubscribed')::int AS unsubscribed,
        COUNT(*) FILTER (WHERE status = 'bounced')::int      AS bounced,
        COUNT(*)::int                                         AS total
      FROM newsletter_subscribers
    `
    return NextResponse.json({ subscribers: rows, total: count, page, limit, stats })
  } catch (err) {
    console.error("[subscribers GET]", err)
    return NextResponse.json({ error: sanitizeErrorMessage(err) }, { status: 500 })
  }
}

export async function POST(request: Request) {
  const authError = await requireAdmin()
  if (authError) return authError

  try {
    const body = await request.json().catch(() => ({}))
    const email = normalizeEmail(body.email)
    if (!email) return NextResponse.json({ error: "Valid email required" }, { status: 400 })

    // Added by the owner, so it is confirmed and re-activates an unsubscribed address.
    const sub = await upsertSubscriber({
      email,
      name: body.name ? String(body.name) : null,
      source: body.source ? String(body.source) : "manual",
      tags: normalizeTags(body.tags),
      resubscribe: true,
    })
    if (sub.created || sub.reactivated) await triggerWorkflow("subscribe", sub.id)
    for (const tag of sub.newTags) await triggerWorkflow("tag_added", sub.id, { tag })

    const [subscriber] = await sql`
      SELECT id, email, name, status, source, tags, subscribed_at FROM newsletter_subscribers WHERE id = ${sub.id}
    `
    return NextResponse.json({ subscriber, created: sub.created })
  } catch (err) {
    console.error("[subscribers POST]", err)
    return NextResponse.json({ error: sanitizeErrorMessage(err) }, { status: 500 })
  }
}

export async function DELETE(request: Request) {
  const authError = await requireAdmin()
  if (authError) return authError

  try {
    const body = await request.json().catch(() => ({}))
    const ids = Array.isArray(body.ids) ? body.ids.map(Number).filter((n: number) => Number.isInteger(n) && n > 0) : []
    if (ids.length === 0) return NextResponse.json({ error: "ids array required" }, { status: 400 })
    const deleted = await sql`DELETE FROM newsletter_subscribers WHERE id = ANY(${ids}::int[]) RETURNING id`
    await logActivity("subscribers_deleted", `Deleted ${deleted.length} subscriber(s)`)
    return NextResponse.json({ deleted: deleted.length })
  } catch (err) {
    return NextResponse.json({ error: sanitizeErrorMessage(err) }, { status: 500 })
  }
}
