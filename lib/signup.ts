// lib/signup.ts
// One sign-up path shared by the public subscribe endpoint and the events API:
// upsert, double opt-in (when enabled), workflow triggers and the first workflow step.

import { getSettings } from "@/lib/settings"
import { upsertSubscriber, type UpsertResult } from "@/lib/subscribers"
import {
  brandFromSettings,
  buildConfirmUrl,
  buildUnsubscribeUrl,
  processDueEnrollments,
  renderEmailHTML,
  renderEmailText,
  sendNewsletterEmail,
  triggerWorkflow,
  type Block,
} from "@/lib/newsletter"
import { logActivity } from "@/lib/activity"

export interface SignupResult {
  subscriber: UpsertResult
  /** "confirm" when a confirmation email went out, "subscribed" when the address is active. */
  outcome: "confirm" | "subscribed" | "unchanged"
  enrolled: number
  /** Whether double opt-in applied to this sign-up. */
  doubleOptIn: boolean
}

export async function signup(opts: {
  email: string
  name?: string | null
  source?: string
  tags?: string[]
  /** Skip double opt-in (trusted server-to-server callers that already hold consent). */
  confirmed?: boolean
}): Promise<SignupResult> {
  const settings = await getSettings()
  const doubleOptIn = settings.double_opt_in === "true" && !opts.confirmed
  const sub = await upsertSubscriber({
    email: opts.email,
    name: opts.name,
    source: opts.source,
    tags: opts.tags,
    resubscribe: true,
    pending: doubleOptIn,
  })

  if (sub.status === "pending") {
    await sendConfirmationEmail(sub, settings)
    return { subscriber: sub, outcome: "confirm", enrolled: 0, doubleOptIn }
  }
  if (sub.status !== "active") return { subscriber: sub, outcome: "unchanged", enrolled: 0, doubleOptIn }

  let enrolled = 0
  if (sub.created || sub.reactivated) {
    enrolled += await triggerWorkflow("subscribe", sub.id)
    await logActivity("subscriber_joined", `${sub.email} subscribed (${opts.source || "website"})`)
  }
  for (const tag of sub.newTags) enrolled += await triggerWorkflow("tag_added", sub.id, { tag })
  // Send any zero-delay first step (the welcome email) now instead of waiting for the next scheduler tick.
  if (enrolled > 0) await processDueEnrollments({ subscriberId: sub.id, limit: 10 }).catch((e) => console.error("[signup] first step:", e))
  return { subscriber: sub, outcome: sub.created || sub.reactivated ? "subscribed" : "unchanged", enrolled, doubleOptIn }
}

/** Called by the confirmation link: pending becomes active and the subscribe workflows start. */
export async function startConfirmedSubscriber(subscriberId: number, tags: string[] = []): Promise<number> {
  let enrolled = await triggerWorkflow("subscribe", subscriberId)
  for (const tag of tags) enrolled += await triggerWorkflow("tag_added", subscriberId, { tag })
  if (enrolled > 0) await processDueEnrollments({ subscriberId, limit: 10 }).catch((e) => console.error("[confirm] first step:", e))
  return enrolled
}

export async function sendConfirmationEmail(
  sub: { email: string; unsubscribe_token: string },
  settings?: Awaited<ReturnType<typeof getSettings>>,
): Promise<void> {
  const s = settings ?? (await getSettings())
  const brand = brandFromSettings(s)
  const confirmUrl = buildConfirmUrl(sub.unsubscribe_token)
  const unsubscribeUrl = buildUnsubscribeUrl(sub.unsubscribe_token)
  const subject = `Please confirm your subscription to ${brand.name}`
  const blocks: Block[] = [
    { id: "h", type: "heading", content: "One more step" },
    {
      id: "t",
      type: "text",
      content: `Tap the button below to confirm that you want to receive ${brand.name}. If you did not sign up, ignore this email and you will not hear from us again.`,
    },
    { id: "b", type: "button", label: "Confirm my subscription", href: confirmUrl, style: "primary" },
  ]
  await sendNewsletterEmail({
    to: sub.email,
    subject,
    html: renderEmailHTML({ subject, previewText: "Confirm your email address", blocks, brand, unsubscribeUrl }),
    text: renderEmailText(blocks, unsubscribeUrl, brand),
    unsubscribeUrl,
    settings: s,
  })
}
