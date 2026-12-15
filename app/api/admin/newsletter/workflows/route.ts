// GET  /api/admin/newsletter/workflows : list with live enrollment counts
// POST /api/admin/newsletter/workflows : create { name, trigger, trigger_config?, steps?, status? }
import { NextResponse } from "next/server"
import { sql } from "@/lib/db"
import { requireAdmin } from "@/lib/admin-auth"
import { logActivity } from "@/lib/activity"
import { sanitizeErrorMessage } from "@/lib/api-response"
import { parseWorkflowInput } from "@/lib/workflow-input"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

export async function GET() {
  const authError = await requireAdmin()
  if (authError) return authError
  try {
    const workflows = await sql`
      SELECT w.id, w.name, w.description, w.trigger, w.trigger_config, w.steps, w.status,
             w.enrolled, w.completed, w.created_at, w.updated_at,
             (COUNT(e.id) FILTER (WHERE e.status = 'active'))::int AS active_enrollments
      FROM email_workflows w
      LEFT JOIN workflow_enrollments e ON e.workflow_id = w.id
      GROUP BY w.id
      ORDER BY w.created_at ASC
    `
    return NextResponse.json({ workflows })
  } catch (err) {
    return NextResponse.json({ error: sanitizeErrorMessage(err) }, { status: 500 })
  }
}

export async function POST(request: Request) {
  const authError = await requireAdmin()
  if (authError) return authError
  try {
    const parsed = parseWorkflowInput(await request.json().catch(() => null), { requireName: true })
    if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 })
    const w = parsed.value
    const [wf] = await sql`
      INSERT INTO email_workflows (name, description, trigger, trigger_config, steps, status)
      VALUES (${w.name}, ${w.description ?? null}, ${w.trigger}, ${JSON.stringify(w.trigger_config ?? {})},
              ${JSON.stringify(w.steps ?? [])}, ${w.status ?? "draft"})
      RETURNING *
    `
    await logActivity("workflow_created", `Workflow created: "${w.name}"`)
    return NextResponse.json({ workflow: wf })
  } catch (err) {
    return NextResponse.json({ error: sanitizeErrorMessage(err) }, { status: 500 })
  }
}
