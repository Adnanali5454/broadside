// POST /api/admin/newsletter/subscribers/import
// Body: { rows: [{ email, name?, tags? }], source?: string } (the admin parses the CSV in the browser).
// Existing addresses are skipped (never re-subscribed); new ones run the subscribe workflows.
import { NextResponse } from "next/server"
import { requireAdmin } from "@/lib/admin-auth"
import { triggerWorkflow } from "@/lib/newsletter"
import { normalizeEmail, normalizeTags, upsertSubscriber } from "@/lib/subscribers"
import { logActivity } from "@/lib/activity"
import { sanitizeErrorMessage } from "@/lib/api-response"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

export async function POST(request: Request) {
  const authError = await requireAdmin()
  if (authError) return authError

  try {
    const body = await request.json().catch(() => ({}))
    const rows = body.rows as { email?: string; name?: string; tags?: string | string[] }[]
    const source = String(body.source || "import").trim().slice(0, 60) || "import"
    if (!Array.isArray(rows) || rows.length === 0) return NextResponse.json({ error: "rows array required" }, { status: 400 })
    if (rows.length > 10_000) return NextResponse.json({ error: "Max 10,000 subscribers per import" }, { status: 400 })

    let imported = 0
    let skipped = 0
    let failed = 0
    const seen = new Set<string>()
    for (const row of rows) {
      const email = normalizeEmail(row?.email)
      if (!email || seen.has(email)) { skipped++; continue }
      seen.add(email)
      try {
        const sub = await upsertSubscriber({ email, name: row.name ?? null, source, tags: normalizeTags(row.tags) })
        if (!sub.created) { skipped++; continue }
        imported++
        await triggerWorkflow("subscribe", sub.id).catch(() => {})
      } catch {
        failed++
      }
    }

    await logActivity("subscribers_imported", `Imported ${imported} subscribers (${skipped} skipped, ${failed} failed) from ${source}`)
    return NextResponse.json({ imported, skipped, failed, total: rows.length })
  } catch (err) {
    console.error("[subscriber import]", err)
    return NextResponse.json({ error: sanitizeErrorMessage(err) }, { status: 500 })
  }
}
