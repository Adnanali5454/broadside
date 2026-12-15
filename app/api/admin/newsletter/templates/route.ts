// GET / POST /api/admin/newsletter/templates
import { NextResponse } from "next/server"
import { sql } from "@/lib/db"
import { requireAdmin } from "@/lib/admin-auth"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

export async function GET() {
  const authError = await requireAdmin()
  if (authError) return authError
  const templates = await sql`SELECT id, name, description, category, blocks, is_default, created_at FROM email_templates ORDER BY is_default DESC, created_at ASC`
  return NextResponse.json({ templates })
}

export async function POST(request: Request) {
  const authError = await requireAdmin()
  if (authError) return authError
  const { name, description, category = "newsletter", blocks = [] } = await request.json().catch(() => ({}))
  if (!String(name ?? "").trim()) return NextResponse.json({ error: "Name required" }, { status: 400 })
  if (!Array.isArray(blocks)) return NextResponse.json({ error: "blocks must be an array" }, { status: 400 })
  const [t] = await sql`
    INSERT INTO email_templates (name, description, category, blocks)
    VALUES (${String(name).trim().slice(0, 200)}, ${description ? String(description).slice(0, 500) : null}, ${String(category).slice(0, 60)}, ${JSON.stringify(blocks)})
    RETURNING id, name, category, created_at
  `
  return NextResponse.json({ template: t })
}
