// GET /api/admin/newsletter/subscribers/export: every subscriber as CSV
import { NextResponse } from "next/server"
import { sql } from "@/lib/db"
import { requireAdmin } from "@/lib/admin-auth"
import { sanitizeErrorMessage } from "@/lib/api-response"

export const dynamic = "force-dynamic"
export const runtime = 'nodejs'

export async function GET() {
  const authError = await requireAdmin()
  if (authError) return authError

  try {
    const rows = await sql`
      SELECT
        email,
        COALESCE(name, '') AS name,
        status,
        source,
        COALESCE(array_to_string(tags, ','), '') AS tags,
        confirmed,
        to_char(subscribed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS subscribed_at,
        COALESCE(to_char(unsubscribed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), '') AS unsubscribed_at
      FROM newsletter_subscribers
      ORDER BY subscribed_at DESC
    `

    const headers = ["email", "name", "status", "source", "tags", "confirmed", "subscribed_at", "unsubscribed_at"]
    const escape = (v: unknown) => {
      let s = String(v ?? "")
      // Spreadsheet formula guard: a cell starting with = + - @ is read as text.
      if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`
      if (/[",\n\r]/.test(s)) {
        return `"${s.replace(/"/g, '""')}"`
      }
      return s
    }

    const csvLines = [
      headers.join(","),
      ...(rows as any[]).map(row =>
        headers.map(h => escape(row[h])).join(",")
      ),
    ]
    const csv = csvLines.join("\r\n")

    return new NextResponse(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="subscribers-${new Date().toISOString().slice(0, 10)}.csv"`,
      },
    })
  } catch (err: any) {
    return NextResponse.json({ error: sanitizeErrorMessage(err) }, { status: 500 })
  }
}
