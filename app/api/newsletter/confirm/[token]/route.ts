// app/api/newsletter/confirm/[token]/route.ts
// Double opt-in confirmation. The link carries a signature, so a token alone cannot confirm an address.
// GET shows a button and POST confirms: mail scanners that prefetch links never confirm anyone.
import { sql } from "@/lib/db"
import { brandFromSettings, escapeHtml } from "@/lib/newsletter"
import { getSettings } from "@/lib/settings"
import { verifyParts } from "@/lib/signing"
import { startConfirmedSubscriber } from "@/lib/signup"
import { logActivity } from "@/lib/activity"
import { publicPage, P } from "@/lib/public-page"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

type Ctx = { params: Promise<{ token: string }> }

function signatureOk(request: Request, token: string): string | null {
  const sig = new URL(request.url).searchParams.get("sig")
  return sig && verifyParts(sig, "confirm", token) ? sig : null
}

export async function GET(request: Request, { params }: Ctx) {
  const { token } = await params
  const brand = brandFromSettings(await getSettings())
  const sig = signatureOk(request, token)
  if (!sig) return publicPage({ brand, title: "Link not recognised", body: P("This confirmation link is invalid."), status: 404 })
  const [sub] = await sql`SELECT email, status FROM newsletter_subscribers WHERE unsubscribe_token = ${token}`
  if (!sub) return publicPage({ brand, title: "Link not recognised", body: P("This confirmation link is invalid."), status: 404 })
  if (sub.status === "active") return publicPage({ brand, title: "You are subscribed", body: P(`${escapeHtml(sub.email)} is already confirmed. Thank you!`) })
  if (sub.status !== "pending") return publicPage({ brand, title: "Link expired", body: P("Please sign up again to receive this newsletter."), status: 410 })
  return publicPage({
    brand,
    title: `Confirm your subscription`,
    body: `${P(`Confirm that <strong>${escapeHtml(sub.email)}</strong> should receive ${escapeHtml(brand.name)}.`)}
      <form method="POST" action="?sig=${encodeURIComponent(sig)}" style="margin-top:24px;">
        <button type="submit" style="background:${brand.color};color:#fff;border:0;padding:12px 28px;border-radius:8px;font-size:15px;cursor:pointer;">Confirm subscription</button>
      </form>`,
  })
}

export async function POST(request: Request, { params }: Ctx) {
  const { token } = await params
  const brand = brandFromSettings(await getSettings())
  if (!signatureOk(request, token)) return publicPage({ brand, title: "Link not recognised", body: P("This confirmation link is invalid."), status: 404 })
  try {
    // Only a pending subscriber flips; a second click finds nothing to update.
    const [sub] = await sql`
      UPDATE newsletter_subscribers
         SET status = 'active', confirmed = true, confirmed_at = NOW(), updated_at = NOW()
       WHERE unsubscribe_token = ${token} AND status = 'pending'
       RETURNING id, email, tags
    `
    if (sub) {
      await startConfirmedSubscriber(sub.id, sub.tags || [])
      await logActivity("subscriber_confirmed", `${sub.email} confirmed their subscription`)
      return publicPage({ brand, title: "You are subscribed", body: P(`Thanks for confirming. ${escapeHtml(brand.name)} will arrive at ${escapeHtml(sub.email)}.`) })
    }
    const [existing] = await sql`SELECT email, status FROM newsletter_subscribers WHERE unsubscribe_token = ${token}`
    if (existing?.status === "active") return publicPage({ brand, title: "You are subscribed", body: P(`${escapeHtml(existing.email)} is already confirmed.`) })
    return publicPage({ brand, title: "Link expired", body: P("Please sign up again to receive this newsletter."), status: 410 })
  } catch (err) {
    console.error("[confirm POST]", err)
    return publicPage({ brand, title: "Something went wrong", body: P("Please try again in a moment."), status: 500 })
  }
}
