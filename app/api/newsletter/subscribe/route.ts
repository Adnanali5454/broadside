// app/api/newsletter/subscribe/route.ts
// Public sign-up endpoint. Used by the embeddable widget, your own forms and plain HTML forms.
import { NextResponse } from "next/server"
import { rateLimit, getClientIp } from "@/lib/rate-limit"
import { normalizeEmail, normalizeTags } from "@/lib/subscribers"
import { signup } from "@/lib/signup"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

/**
 * The widget (public/widget/newsletter-signup.js) posts here from other sites, so this endpoint
 * answers cross-origin requests. It reads and sets no cookies, and it is rate limited per IP.
 */
const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Max-Age": "86400",
}

const PUBLIC_TAG_LIMIT = 5

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS_HEADERS })
}

export async function POST(request: Request) {
  const res = await subscribe(request)
  for (const [k, v] of Object.entries(CORS_HEADERS)) res.headers.set(k, v)
  return res
}

async function readBody(request: Request): Promise<Record<string, unknown>> {
  const type = request.headers.get("content-type") || ""
  if (type.includes("application/x-www-form-urlencoded") || type.includes("multipart/form-data")) {
    const form = await request.formData()
    return Object.fromEntries([...form.entries()].map(([k, v]) => [k, typeof v === "string" ? v : ""]))
  }
  return (await request.json().catch(() => ({}))) as Record<string, unknown>
}

async function subscribe(request: Request): Promise<Response> {
  try {
    const limit = Number(process.env.SUBSCRIBE_RATE_LIMIT_PER_HOUR) || 5
    const { success } = await rateLimit(`newsletter_subscribe:${getClientIp(request)}`, limit, 60 * 60 * 1000)
    if (!success) {
      return NextResponse.json({ error: "Too many attempts. Please try again later." }, { status: 429 })
    }

    const body = await readBody(request)
    // Honeypot: bots fill every field. Pretend it worked.
    if (body._gotcha) return NextResponse.json({ ok: true })

    const email = normalizeEmail(body.email)
    if (!email) return NextResponse.json({ error: "Please provide a valid email address." }, { status: 400 })

    const name = typeof body.name === "string" ? body.name.trim().slice(0, 200) : ""
    const source = typeof body.source === "string" && body.source.trim() ? body.source.trim().slice(0, 60) : "website"
    // Public callers may add a few tags (for example the page they signed up on), never many.
    const tags = normalizeTags(body.tags).slice(0, PUBLIC_TAG_LIMIT)

    const result = await signup({ email, name, source, tags })
    // The same answer for new, existing and pending addresses, so the endpoint cannot be used to test membership.
    return NextResponse.json({ ok: true, confirm: result.doubleOptIn })
  } catch (error) {
    console.error("[newsletter subscribe]", error)
    return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 })
  }
}
