// app/api/v1/events/route.ts
// Server-to-server events API: tell Broadside that something happened to a person
// ("purchase", "post_published", "trial_started") and it starts the matching workflows.
//
//   POST /api/v1/events
//   Authorization: Bearer $BROADSIDE_API_KEY
//   { "email": "ada@example.com", "event": "purchase", "name": "Ada", "tags": ["customer"], "confirmed": true, "data": { "plan": "pro" } }
import { NextResponse } from "next/server"
import { apiKeyAuthorized, apiKeyConfigured } from "@/lib/api-key"
import { normalizeEmail, normalizeTags } from "@/lib/subscribers"
import { signup } from "@/lib/signup"
import { processDueEnrollments, triggerWorkflow } from "@/lib/newsletter"
import { rateLimit } from "@/lib/rate-limit"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

const EVENT_RE = /^[a-z0-9][a-z0-9_.:-]{0,63}$/i

export async function POST(request: Request) {
  if (!apiKeyConfigured()) {
    return NextResponse.json({ error: "The events API is disabled. Set BROADSIDE_API_KEY (24+ characters) to enable it." }, { status: 503 })
  }
  if (!apiKeyAuthorized(request.headers.get("authorization"))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }
  const { success } = await rateLimit("api_v1_events", Number(process.env.EVENTS_RATE_LIMIT_PER_MINUTE) || 600, 60 * 1000)
  if (!success) return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429 })

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
  if (!body || typeof body !== "object") return NextResponse.json({ error: "JSON body required" }, { status: 400 })

  const email = normalizeEmail(body.email)
  if (!email) return NextResponse.json({ error: "A valid email is required" }, { status: 400 })
  const event = typeof body.event === "string" ? body.event.trim() : ""
  if (event && !EVENT_RE.test(event)) {
    return NextResponse.json({ error: "event must be 1-64 characters: letters, digits, _ . : -" }, { status: 400 })
  }
  const data = body.data && typeof body.data === "object" && !Array.isArray(body.data) ? body.data : {}
  if (JSON.stringify(data).length > 8_000) return NextResponse.json({ error: "data is too large (8 KB max)" }, { status: 400 })

  try {
    const result = await signup({
      email,
      name: typeof body.name === "string" ? body.name : null,
      source: typeof body.source === "string" && body.source.trim() ? body.source : "api",
      tags: normalizeTags(body.tags),
      confirmed: body.confirmed === true,
    })
    let enrolled = result.enrolled
    const status = result.subscriber.status
    // Event workflows run only for people who may receive email.
    if (event && status === "active") {
      const n = await triggerWorkflow("event", result.subscriber.id, { event, data })
      enrolled += n
      if (n > 0) await processDueEnrollments({ subscriberId: result.subscriber.id, limit: 10 }).catch(() => {})
    }
    return NextResponse.json({
      ok: true,
      subscriber: { id: result.subscriber.id, email: result.subscriber.email, status, created: result.subscriber.created },
      enrolled,
    })
  } catch (err) {
    console.error("[api v1 events]", err)
    return NextResponse.json({ error: "Could not record the event" }, { status: 500 })
  }
}
