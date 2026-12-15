// GET   /api/admin/newsletter/settings : current settings (+ whether SMTP is configured)
// PATCH /api/admin/newsletter/settings : save any subset of the keys in lib/settings.ts
import { NextResponse } from "next/server"
import { requireAdmin } from "@/lib/admin-auth"
import { SETTING_KEYS, cleanSetting, getSettings, saveSettings, type SettingKey } from "@/lib/settings"
import { isMailConfigured } from "@/lib/mailer"
import { logActivity } from "@/lib/activity"
import { sanitizeErrorMessage } from "@/lib/api-response"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

export async function GET() {
  const authError = await requireAdmin()
  if (authError) return authError
  try {
    return NextResponse.json({ ...(await getSettings()), mail_configured: isMailConfigured() })
  } catch (err) {
    console.error("[settings GET]", err)
    return NextResponse.json({ error: sanitizeErrorMessage(err) }, { status: 500 })
  }
}

export async function PATCH(request: Request) {
  const authError = await requireAdmin()
  if (authError) return authError
  try {
    const body = await request.json().catch(() => null)
    if (!body || typeof body !== "object") return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 })
    const values: Partial<Record<SettingKey, string>> = {}
    for (const key of SETTING_KEYS) {
      if (!(key in body)) continue
      const r = cleanSetting(key, body[key])
      if ("error" in r) return NextResponse.json({ error: r.error }, { status: 400 })
      values[key] = r.value
    }
    await saveSettings(values)
    await logActivity("settings_saved", `Saved: ${Object.keys(values).join(", ") || "nothing"}`)
    return NextResponse.json({ ok: true, settings: await getSettings() })
  } catch (err) {
    console.error("[settings PATCH]", err)
    return NextResponse.json({ error: sanitizeErrorMessage(err) }, { status: 500 })
  }
}
