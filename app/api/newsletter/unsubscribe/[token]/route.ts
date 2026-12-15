// app/api/newsletter/unsubscribe/[token]/route.ts
// GET shows a confirmation page (link scanners prefetch GET, so it never unsubscribes on its own).
// POST unsubscribes: from that page's form, or as an RFC 8058 one-click request from the mail client.
import { sql } from "@/lib/db"
import { brandFromSettings, escapeHtml } from "@/lib/newsletter"
import { getSettings } from "@/lib/settings"
import { unsubscribeByToken } from "@/lib/subscribers"
import { publicPage, P } from "@/lib/public-page"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

type Ctx = { params: Promise<{ token: string }> }

function broadcastIdFrom(request: Request): number | null {
  const raw = new URL(request.url).searchParams.get("bid")
  const n = Number(raw)
  return raw && Number.isInteger(n) && n > 0 ? n : null
}

export async function GET(request: Request, { params }: Ctx) {
  const { token } = await params
  const brand = brandFromSettings(await getSettings())
  try {
    const [sub] = await sql`SELECT email, status FROM newsletter_subscribers WHERE unsubscribe_token = ${token}`
    if (!sub) return publicPage({ brand, title: "Link not recognised", body: P("This unsubscribe link is invalid or has expired."), status: 404 })
    if (sub.status === "unsubscribed") {
      return publicPage({ brand, title: "You are already unsubscribed", body: P(`${escapeHtml(sub.email)} will not receive emails from ${escapeHtml(brand.name)}.`) })
    }
    const bid = broadcastIdFrom(request)
    const action = `?confirm=1${bid ? `&amp;bid=${bid}` : ""}`
    return publicPage({
      brand,
      title: `Unsubscribe from ${brand.name}?`,
      body: `${P(`You will no longer receive emails at <strong>${escapeHtml(sub.email)}</strong>.`)}
        <form method="POST" action="${action}" style="margin-top:24px;">
          <button type="submit" style="background:${brand.color};color:#fff;border:0;padding:12px 28px;border-radius:8px;font-size:15px;cursor:pointer;">Yes, unsubscribe me</button>
        </form>`,
    })
  } catch (err) {
    console.error("[unsubscribe GET]", err)
    return publicPage({ brand, title: "Something went wrong", body: P("Please try again in a moment."), status: 500 })
  }
}

export async function POST(request: Request, { params }: Ctx) {
  const { token } = await params
  const bid = broadcastIdFrom(request)
  const fromPage = new URL(request.url).searchParams.get("confirm") === "1"
  try {
    const result = await unsubscribeByToken(token, bid)
    if (!fromPage) {
      // One-click (List-Unsubscribe-Post): the mail client only needs a 2xx.
      return new Response(result ? "Unsubscribed" : "Unknown token", { status: result ? 200 : 404 })
    }
    const brand = brandFromSettings(await getSettings())
    if (!result) return publicPage({ brand, title: "Link not recognised", body: P("This unsubscribe link is invalid or has expired."), status: 404 })
    return publicPage({
      brand,
      title: "You have been unsubscribed",
      body: P(`${escapeHtml(result.email)} will not receive any more emails from ${escapeHtml(brand.name)}.`),
    })
  } catch (err) {
    console.error("[unsubscribe POST]", err)
    return new Response("Error", { status: 500 })
  }
}
