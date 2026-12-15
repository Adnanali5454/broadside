// POST /api/admin/newsletter/templates/seed: restore any missing starter templates.
import { NextResponse } from "next/server"
import { requireAdmin } from "@/lib/admin-auth"
import { seedDefaultTemplates } from "@/lib/schema"
import { sanitizeErrorMessage } from "@/lib/api-response"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

export async function POST() {
  const authError = await requireAdmin()
  if (authError) return authError
  try {
    const seeded = await seedDefaultTemplates()
    return NextResponse.json({ message: seeded ? `Restored ${seeded} starter templates` : "All starter templates already exist", seeded })
  } catch (err) {
    console.error("[templates seed]", err)
    return NextResponse.json({ error: sanitizeErrorMessage(err) }, { status: 500 })
  }
}
