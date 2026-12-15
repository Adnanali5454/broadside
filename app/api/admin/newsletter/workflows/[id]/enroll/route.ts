// POST /api/admin/newsletter/workflows/:id/enroll
// Enrol people in an active workflow by hand (this is how "manual" workflows start; it works for any trigger).
//   { "segment": "tag:vip" }                    everyone in a segment
//   { "emails": ["a@example.com", ...] }         specific addresses (max 10,000)
import { NextResponse } from "next/server"
import { sql } from "@/lib/db"
import { requireAdmin } from "@/lib/admin-auth"
import { logActivity } from "@/lib/activity"
import { sanitizeErrorMessage } from "@/lib/api-response"
import { enrollInWorkflow, getSegmentSubscribers, isKnownSegment } from "@/lib/newsletter"
import { normalizeEmail } from "@/lib/subscribers"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const authError = await requireAdmin()
  if (authError) return authError
  const id = Number.parseInt((await ctx.params).id, 10)
  if (!Number.isFinite(id) || id <= 0) return NextResponse.json({ error: "Invalid id" }, { status: 400 })

  const body = (await request.json().catch(() => ({}))) as { segment?: unknown; emails?: unknown }
  try {
    const [wf] = await sql`SELECT id, name, status FROM email_workflows WHERE id = ${id}`
    if (!wf) return NextResponse.json({ error: "Not found" }, { status: 404 })
    if (wf.status !== "active") return NextResponse.json({ error: "Activate the workflow before enrolling people" }, { status: 409 })

    let ids: number[] = []
    if (typeof body.segment === "string") {
      if (!isKnownSegment(body.segment)) return NextResponse.json({ error: "Unknown segment" }, { status: 400 })
      ids = (await getSegmentSubscribers(body.segment)).map((s) => s.id)
    } else if (Array.isArray(body.emails)) {
      if (body.emails.length > 10_000) return NextResponse.json({ error: "Max 10,000 emails per request" }, { status: 400 })
      const emails = body.emails.map(normalizeEmail).filter((e): e is string => Boolean(e))
      const rows = await sql`SELECT id FROM newsletter_subscribers WHERE email = ANY(${emails}::text[])`
      ids = (rows as { id: number }[]).map((r) => r.id)
    } else {
      return NextResponse.json({ error: "Provide segment or emails" }, { status: 400 })
    }

    const enrolled = await enrollInWorkflow(id, ids, { source: "manual" })
    await logActivity("workflow_enrolled", `Enrolled ${enrolled} subscribers in "${wf.name}"`)
    return NextResponse.json({ enrolled, matched: ids.length })
  } catch (err) {
    return NextResponse.json({ error: sanitizeErrorMessage(err) }, { status: 500 })
  }
}
