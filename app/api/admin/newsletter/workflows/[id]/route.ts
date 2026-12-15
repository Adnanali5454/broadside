// GET / PATCH / DELETE /api/admin/newsletter/workflows/:id
import { NextResponse } from "next/server"
import { sql } from "@/lib/db"
import { requireAdmin } from "@/lib/admin-auth"
import { logActivity } from "@/lib/activity"
import { sanitizeErrorMessage } from "@/lib/api-response"
import { parseWorkflowInput } from "@/lib/workflow-input"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

type Ctx = { params: Promise<{ id: string }> }
async function idFrom(ctx: Ctx) {
  const id = Number.parseInt((await ctx.params).id, 10)
  return Number.isFinite(id) && id > 0 ? id : null
}

export async function GET(_req: Request, ctx: Ctx) {
  const authError = await requireAdmin()
  if (authError) return authError
  const id = await idFrom(ctx)
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 })
  const [wf] = await sql`SELECT * FROM email_workflows WHERE id = ${id}`
  if (!wf) return NextResponse.json({ error: "Not found" }, { status: 404 })
  return NextResponse.json({ workflow: wf })
}

export async function PATCH(request: Request, ctx: Ctx) {
  const authError = await requireAdmin()
  if (authError) return authError
  const id = await idFrom(ctx)
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 })
  try {
    const parsed = parseWorkflowInput(await request.json().catch(() => null), { requireName: false })
    if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 })
    const w = parsed.value
    const [existing] = await sql`SELECT * FROM email_workflows WHERE id = ${id}`
    if (!existing) return NextResponse.json({ error: "Not found" }, { status: 404 })
    const trigger = w.trigger ?? existing.trigger
    const config = w.trigger_config ?? existing.trigger_config ?? {}
    if (trigger === "tag_added" && !config.tag) return NextResponse.json({ error: "A tag_added workflow needs trigger_config.tag" }, { status: 400 })
    if (trigger === "event" && !config.event) return NextResponse.json({ error: "An event workflow needs trigger_config.event" }, { status: 400 })

    const [updated] = await sql`
      UPDATE email_workflows SET
        name           = ${w.name ?? existing.name},
        description    = ${w.description !== undefined ? w.description : existing.description},
        trigger        = ${trigger},
        trigger_config = ${JSON.stringify(config)}::jsonb,
        steps          = ${JSON.stringify(w.steps ?? existing.steps ?? [])}::jsonb,
        status         = ${w.status ?? existing.status},
        updated_at     = NOW()
      WHERE id = ${id}
      RETURNING *
    `
    // Pausing or editing steps never strands people: active enrollments resume on the step index they were on.
    return NextResponse.json({ workflow: updated })
  } catch (err) {
    return NextResponse.json({ error: sanitizeErrorMessage(err) }, { status: 500 })
  }
}

export async function DELETE(_req: Request, ctx: Ctx) {
  const authError = await requireAdmin()
  if (authError) return authError
  const id = await idFrom(ctx)
  if (!id) return NextResponse.json({ error: "Invalid id" }, { status: 400 })
  const [deleted] = await sql`DELETE FROM email_workflows WHERE id = ${id} RETURNING name`
  if (!deleted) return NextResponse.json({ error: "Not found" }, { status: 404 })
  await logActivity("workflow_deleted", `Workflow deleted: "${deleted.name}"`)
  return NextResponse.json({ ok: true })
}
