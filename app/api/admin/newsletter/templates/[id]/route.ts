// GET / PATCH / DELETE /api/admin/newsletter/templates/:id (default templates cannot be deleted)
import { NextResponse } from "next/server"
import { sql } from "@/lib/db"
import { requireAdmin } from "@/lib/admin-auth"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const authError = await requireAdmin()
  if (authError) return authError
  const { id: idStr } = await params
  const id = parseInt(idStr)
  if (isNaN(id)) return NextResponse.json({ error: "Invalid id" }, { status: 400 })
  const [template] = await sql`SELECT * FROM email_templates WHERE id = ${id}`
  if (!template) return NextResponse.json({ error: "Not found" }, { status: 404 })
  return NextResponse.json({ template })
}

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const authError = await requireAdmin()
  if (authError) return authError
  const { id: idStr } = await params
  const id = parseInt(idStr)
  if (isNaN(id)) return NextResponse.json({ error: "Invalid id" }, { status: 400 })
  const body = await req.json().catch(() => ({}))
  const { name, description, category, blocks } = body
  if (blocks !== undefined && !Array.isArray(blocks)) return NextResponse.json({ error: "blocks must be an array" }, { status: 400 })
  const [existing] = await sql`SELECT id FROM email_templates WHERE id = ${id}`
  if (!existing) return NextResponse.json({ error: "Not found" }, { status: 404 })
  const [updated] = await sql`
    UPDATE email_templates SET
      name        = COALESCE(${name        ?? null}, name),
      description = COALESCE(${description ?? null}, description),
      category    = COALESCE(${category    ?? null}, category),
      blocks      = COALESCE(${blocks      ? JSON.stringify(blocks) : null}::jsonb, blocks),
      updated_at  = NOW()
    WHERE id = ${id}
    RETURNING *
  `
  return NextResponse.json({ template: updated })
}

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const authError = await requireAdmin()
  if (authError) return authError
  const { id: idStr } = await params
  const id = parseInt(idStr)
  if (isNaN(id)) return NextResponse.json({ error: "Invalid id" }, { status: 400 })
  const [t] = await sql`SELECT is_default FROM email_templates WHERE id = ${id}`
  if (!t) return NextResponse.json({ error: "Not found" }, { status: 404 })
  if (t.is_default) return NextResponse.json({ error: "Cannot delete default templates" }, { status: 400 })
  await sql`DELETE FROM email_templates WHERE id = ${id}`
  return NextResponse.json({ ok: true })
}
