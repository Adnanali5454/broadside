import { NextResponse } from "next/server"
import { sql } from "@/lib/db"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"
export const revalidate = 3600 // cache 1 hour

export async function GET() {
  try {
    const [row] = await sql`
      SELECT COUNT(*)::int AS count FROM newsletter_subscribers WHERE status = 'active'
    `
    return NextResponse.json({ count: row?.count ?? 0 }, {
      headers: { "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400" },
    })
  } catch (err: any) {
    return NextResponse.json({ count: 0 })
  }
}
