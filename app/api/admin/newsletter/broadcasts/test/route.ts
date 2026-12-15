// POST /api/admin/newsletter/broadcasts/test
// Send a one-off test of the email being edited to one address, before broadcasting.
import { NextResponse } from "next/server"
import { requireAdmin } from "@/lib/admin-auth"
import { sendToSubscriber, type Block } from "@/lib/newsletter"
import { sanitizeErrorMessage } from "@/lib/api-response"
import { rateLimit } from "@/lib/rate-limit"
import { isValidEmail } from "@/lib/utils"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

export async function POST(request: Request) {
  const authError = await requireAdmin()
  if (authError) return authError

  try {
    const body = await request.json().catch(() => ({}))
    const subject = String(body.subject || "").trim()
    const testEmail = String(body.test_email || "").trim()
    if (!isValidEmail(testEmail)) return NextResponse.json({ error: "Valid test email required" }, { status: 400 })
    if (!subject) return NextResponse.json({ error: "Subject required" }, { status: 400 })
    if (!Array.isArray(body.blocks)) return NextResponse.json({ error: "blocks must be an array" }, { status: 400 })

    const { success } = await rateLimit("broadcast_test", 30, 60 * 60 * 1000)
    if (!success) return NextResponse.json({ error: "Too many test emails this hour" }, { status: 429 })

    await sendToSubscriber({
      // A test recipient: merge variables use sample values and the unsubscribe link is inert.
      subscriber: { email: testEmail, name: "Test Reader", unsubscribe_token: "test" },
      subject: `[TEST] ${subject}`,
      previewText: body.preview_text ? String(body.preview_text) : undefined,
      blocks: body.blocks as Block[],
    })
    return NextResponse.json({ ok: true })
  } catch (err) {
    console.error("[broadcast/test]", err)
    return NextResponse.json({ error: sanitizeErrorMessage(err) }, { status: 500 })
  }
}
