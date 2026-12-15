// GET /api/admin/newsletter/analytics: growth, engagement events, top broadcasts, recent activity
import { NextResponse } from "next/server"
import { sql } from "@/lib/db"
import { requireAdmin } from "@/lib/admin-auth"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

export async function GET() {
  const authError = await requireAdmin()
  if (authError) return authError

  try {
    // Subscriber growth — all 12 weeks, even weeks with 0 subscribers
    const growthRows = await sql`
      WITH weeks AS (
        SELECT generate_series(
          date_trunc('week', NOW() - INTERVAL '11 weeks'),
          date_trunc('week', NOW()),
          '1 week'::interval
        ) AS week
      )
      SELECT
        w.week,
        COUNT(ns.id) AS count
      FROM weeks w
      LEFT JOIN newsletter_subscribers ns
        ON date_trunc('week', ns.subscribed_at) = w.week
      GROUP BY w.week
      ORDER BY w.week
    `

    // Subscribers added in last 30 days
    const recentSubRows = await sql`
      SELECT COUNT(*) AS count
      FROM newsletter_subscribers
      WHERE subscribed_at >= NOW() - INTERVAL '30 days'
      AND status = 'active'
    `

    // Event summary — totals for last 30 days
    const eventRows = await sql`
      SELECT event_type, COUNT(*) AS count
      FROM email_events
      WHERE created_at >= NOW() - INTERVAL '30 days'
      GROUP BY event_type
    `

    // Daily events — last 14 days (for sparkline)
    const dailyRows = await sql`
      SELECT
        DATE(created_at) AS day,
        event_type,
        COUNT(*) AS count
      FROM email_events
      WHERE created_at >= NOW() - INTERVAL '14 days'
      GROUP BY 1, 2
      ORDER BY 1, 2
    `

    // Top 5 broadcasts by open rate (sent only)
    const topBroadcastRows = await sql`
      SELECT
        id, subject, sent_at,
        recipient_count, sent_count, open_count, click_count,
        CASE
          WHEN sent_count > 0
          THEN ROUND((open_count::numeric / sent_count) * 100, 1)
          ELSE 0
        END AS open_rate
      FROM broadcasts
      WHERE status = 'sent'
        AND sent_count > 0
      ORDER BY open_rate DESC
      LIMIT 5
    `

    // Recent events — last 20
    const recentEventRows = await sql`
      SELECT
        ee.event_type,
        ee.created_at,
        ns.email,
        b.subject AS broadcast_subject,
        ee.metadata
      FROM email_events ee
      LEFT JOIN newsletter_subscribers ns ON ns.id = ee.subscriber_id
      LEFT JOIN broadcasts b ON b.id = ee.broadcast_id
      ORDER BY ee.created_at DESC
      LIMIT 20
    `

    // Build event summary map
    const eventSummary: Record<string, number> = {}
    for (const row of eventRows) {
      eventSummary[row.event_type] = parseInt(row.count)
    }

    return NextResponse.json({
      subscriber_growth: growthRows.map((r: any) => ({
        week: r.week,
        count: parseInt(r.count),
      })),
      new_subscribers_30d: parseInt(recentSubRows[0]?.count ?? "0"),
      event_summary: {
        opens:       eventSummary["open"]        ?? 0,
        clicks:      eventSummary["click"]       ?? 0,
        unsubscribes: eventSummary["unsubscribe"] ?? 0,
      },
      daily_events: dailyRows.map((r: any) => ({
        day:        r.day,
        event_type: r.event_type,
        count:      parseInt(r.count),
      })),
      top_broadcasts: topBroadcastRows.map((r: any) => ({
        id:               r.id,
        subject:          r.subject,
        sent_at:          r.sent_at,
        recipient_count:  parseInt(r.recipient_count),
        sent_count:       parseInt(r.sent_count),
        open_count:       parseInt(r.open_count),
        click_count:      parseInt(r.click_count),
        open_rate:        parseFloat(r.open_rate),
      })),
      recent_events: recentEventRows.map((r: any) => ({
        event_type:        r.event_type,
        created_at:        r.created_at,
        email:             r.email,
        broadcast_subject: r.broadcast_subject,
        metadata:          r.metadata,
      })),
    })
  } catch (err) {
    console.error("[newsletter/analytics GET]", err)
    return NextResponse.json({ error: "Failed to load analytics" }, { status: 500 })
  }
}
