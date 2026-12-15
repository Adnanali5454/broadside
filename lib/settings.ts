/**
 * Newsletter settings: stored in the `newsletter_settings` table, edited in Admin > Settings.
 * Anything not saved yet falls back to the environment (MAIL_FROM_*), then to a neutral default.
 */
import { sql } from "@/lib/db"

export const SETTING_KEYS = [
  "from_name",
  "from_email",
  "reply_to",
  "newsletter_name",
  "newsletter_tagline",
  "physical_address",
  "site_url",
  "brand_color",
  "accent_color",
  "welcome_workflow",
  "double_opt_in",
] as const

export type SettingKey = (typeof SETTING_KEYS)[number]
export type NewsletterSettings = Record<SettingKey, string>

export function defaultSettings(): NewsletterSettings {
  return {
    from_name: process.env.MAIL_FROM_NAME || "",
    from_email: process.env.MAIL_FROM_EMAIL || "",
    reply_to: process.env.MAIL_REPLY_TO || "",
    newsletter_name: process.env.MAIL_FROM_NAME || "My Newsletter",
    newsletter_tagline: "",
    physical_address: "",
    site_url: process.env.NEXT_PUBLIC_APP_URL || "",
    brand_color: "#111827",
    accent_color: "#6366F1",
    welcome_workflow: "true",
    double_opt_in: "false",
  }
}

const LIMITS: Partial<Record<SettingKey, number>> = { physical_address: 300, newsletter_tagline: 200 }

/** Validate one setting. Returns the cleaned value, or an error message. */
export function cleanSetting(key: SettingKey, raw: unknown): { value: string } | { error: string } {
  const value = String(raw ?? "").trim().slice(0, LIMITS[key] ?? 200)
  if (/[\r\n]/.test(value)) return { error: `${key} cannot contain line breaks` }
  if ((key === "from_email" || key === "reply_to") && value && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
    return { error: `${key} must be an email address` }
  }
  if ((key === "brand_color" || key === "accent_color") && value && !/^#[0-9a-f]{6}$/i.test(value)) {
    return { error: `${key} must be a hex colour like #111827` }
  }
  if (key === "site_url" && value && !/^https?:\/\/[^\s]+$/i.test(value)) return { error: "site_url must start with http(s)://" }
  if ((key === "welcome_workflow" || key === "double_opt_in") && value !== "true" && value !== "false") {
    return { error: `${key} must be "true" or "false"` }
  }
  return { value }
}

export async function getSettings(): Promise<NewsletterSettings> {
  const result = defaultSettings()
  const rows = await sql`SELECT key, value FROM newsletter_settings`
  for (const row of rows as { key: string; value: string }[]) {
    if ((SETTING_KEYS as readonly string[]).includes(row.key) && row.value !== "") {
      result[row.key as SettingKey] = row.value
    }
  }
  return result
}

export async function saveSettings(values: Partial<Record<SettingKey, string>>): Promise<void> {
  for (const [key, value] of Object.entries(values)) {
    await sql`
      INSERT INTO newsletter_settings (key, value, updated_at) VALUES (${key}, ${value}, NOW())
      ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()
    `
  }
}
