/**
 * End-to-end flows against a throwaway Postgres (TEST_DATABASE_URL). Mail is captured, never sent.
 */
import { afterAll, beforeAll, beforeEach, expect, vi } from "vitest"
import { describif, itif, hasIntegrationDb } from "./setup"

const outbox: any[] = []
vi.mock("@/lib/mailer", () => ({
  isMailConfigured: () => true,
  getFromAddress: () => "test@example.com",
  getMailTransporter: () => ({ sendMail: async (m: any) => { outbox.push(m); return { messageId: String(outbox.length) } } }),
  sendMail: async (m: any) => { outbox.push(m) },
}))

const on = hasIntegrationDb()
const d = describif(on)
const it = itif(on)

process.env.SESSION_SECRET = "t".repeat(40) // test-only value
process.env.NEXT_PUBLIC_APP_URL = "https://news.example.com"
process.env.SEND_DELAY_MS = "0"
process.env.SCHEDULER = "off"

let sql: typeof import("@/lib/db").sql
let closeDb: typeof import("@/lib/db").closeDb
let settings: typeof import("@/lib/settings")
let signupLib: typeof import("@/lib/signup")
let nl: typeof import("@/lib/newsletter")
let jobs: typeof import("@/lib/jobs")
const ctx = (p: Record<string, string>) => ({ params: Promise.resolve(p) }) as any

beforeAll(async () => {
  if (!on) return
  ;({ sql, closeDb } = await import("@/lib/db"))
  settings = await import("@/lib/settings")
  signupLib = await import("@/lib/signup")
  nl = await import("@/lib/newsletter")
  jobs = await import("@/lib/jobs")
  await sql`SELECT 1` // creates the schema on first use
})
afterAll(async () => { if (on) await closeDb() })
beforeEach(async () => {
  if (!on) return
  outbox.length = 0
  await sql`TRUNCATE newsletter_subscribers, broadcasts, broadcast_sends, email_events, email_workflows, workflow_enrollments, newsletter_settings, activity_log, job_leases RESTART IDENTITY CASCADE`
  await sql`DELETE FROM rate_limits`.catch(() => {})
})

async function welcomeWorkflow(extra: Record<string, unknown> = {}) {
  await sql`
    INSERT INTO email_workflows (name, trigger, trigger_config, status, steps)
    VALUES ('Welcome', ${String(extra.trigger ?? "subscribe")}, ${JSON.stringify(extra.config ?? {})}, 'active',
      ${JSON.stringify([
        { type: "send_email", subject: "Welcome {{first_name}}", blocks: [{ id: "1", type: "text", content: "Hi {{name}}" }] },
        { type: "wait", delay_minutes: 60 },
        { type: "send_email", subject: "Day two", blocks: [{ id: "1", type: "text", content: "More" }] },
      ])})
  `
}

const post = (url: string, body: unknown, headers: Record<string, string> = {}) =>
  new Request(url, { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.9", ...headers }, body: JSON.stringify(body) })

d("sign-up", () => {
  it("single opt-in subscribes and sends the welcome email at once", async () => {
    await welcomeWorkflow()
    const { POST } = await import("@/app/api/newsletter/subscribe/route")
    const res = await POST(post("https://news.example.com/api/newsletter/subscribe", { email: "Ada@Example.com", name: "Ada Lovelace", tags: "blog" }))
    expect(res.status).toBe(200)
    expect(res.headers.get("access-control-allow-origin")).toBe("*")
    expect(await res.json()).toEqual({ ok: true, confirm: false })
    const [sub] = await sql`SELECT status, tags FROM newsletter_subscribers WHERE email = 'ada@example.com'`
    expect(sub.status).toBe("active")
    expect(sub.tags).toEqual(["blog"])
    expect(outbox).toHaveLength(1)
    expect(outbox[0].subject).toBe("Welcome Ada")
    expect(outbox[0].headers["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click")
    const [enr] = await sql`SELECT current_step, status FROM workflow_enrollments`
    expect(enr).toMatchObject({ current_step: 1, status: "active" }) // now serving the 60-minute wait
  })

  it("runs the rest of the workflow when its delays come due", async () => {
    await welcomeWorkflow()
    await signupLib.signup({ email: "w@example.com", name: "Wendy" })
    expect(outbox.map((m) => m.subject)).toEqual(["Welcome Wendy"])
    await sql`UPDATE workflow_enrollments SET next_send_at = NOW() - INTERVAL '1 second'`
    await nl.processDueEnrollments() // serves the wait
    await sql`UPDATE workflow_enrollments SET next_send_at = NOW() - INTERVAL '1 second'`
    await nl.processDueEnrollments() // sends day two and completes
    expect(outbox.map((m) => m.subject)).toEqual(["Welcome Wendy", "Day two"])
    const [enr] = await sql`SELECT status FROM workflow_enrollments`
    expect(enr.status).toBe("completed")
    const [wf] = await sql`SELECT enrolled, completed FROM email_workflows`
    expect(wf).toMatchObject({ enrolled: 1, completed: 1 })
  })

  it("an unsubscribed address can sign up again and is welcomed again", async () => {
    await welcomeWorkflow()
    const first = await signupLib.signup({ email: "back@example.com" })
    const subs = await import("@/lib/subscribers")
    await subs.unsubscribeByToken(first.subscriber.unsubscribe_token)
    const again = await signupLib.signup({ email: "back@example.com" })
    expect(again.outcome).toBe("subscribed")
    expect(again.subscriber.reactivated).toBe(true)
    expect(outbox.filter((m) => m.to === "back@example.com")).toHaveLength(2)
  })

  it("a second sign-up does not enrol twice and answers the same", async () => {
    await welcomeWorkflow()
    await signupLib.signup({ email: "b@example.com" })
    const again = await signupLib.signup({ email: "b@example.com" })
    expect(again.outcome).toBe("unchanged")
    const rows = await sql`SELECT id FROM workflow_enrollments`
    expect(rows).toHaveLength(1)
  })

  it("honeypot and invalid email are handled without creating rows", async () => {
    const { POST } = await import("@/app/api/newsletter/subscribe/route")
    expect((await POST(post("https://x.test/s", { email: "bot@example.com", _gotcha: "x" }))).status).toBe(200)
    expect((await POST(post("https://x.test/s", { email: "nope" }))).status).toBe(400)
    expect(await sql`SELECT id FROM newsletter_subscribers`).toHaveLength(0)
  })

  it("accepts a plain HTML form post", async () => {
    const { POST } = await import("@/app/api/newsletter/subscribe/route")
    const req = new Request("https://x.test/s", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: "email=form%40example.com&name=Form" })
    expect((await POST(req)).status).toBe(200)
    expect(await sql`SELECT id FROM newsletter_subscribers WHERE email = 'form@example.com'`).toHaveLength(1)
  })

  it("rate limits per IP", async () => {
    process.env.SUBSCRIBE_RATE_LIMIT_PER_HOUR = "2"
    const { POST } = await import("@/app/api/newsletter/subscribe/route")
    const codes = []
    for (let i = 0; i < 3; i++) codes.push((await POST(post("https://x.test/s", { email: `r${i}@example.com` }))).status)
    delete process.env.SUBSCRIBE_RATE_LIMIT_PER_HOUR
    expect(codes).toEqual([200, 200, 429])
  })
})

d("double opt-in", () => {
  it("holds the subscriber pending until the signed link is confirmed by POST", async () => {
    await settings.saveSettings({ double_opt_in: "true" })
    await welcomeWorkflow()
    const r = await signupLib.signup({ email: "c@example.com", tags: ["vip"] })
    expect(r.outcome).toBe("confirm")
    expect(outbox).toHaveLength(1)
    expect(outbox[0].subject).toMatch(/confirm/i)
    const link = /https:\/\/news\.example\.com\/api\/newsletter\/confirm\/[^"\s]+/.exec(outbox[0].html)![0].replace(/&amp;/g, "&")
    const url = new URL(link)
    const token = decodeURIComponent(url.pathname.split("/").pop()!)
    const route = await import("@/app/api/newsletter/confirm/[token]/route")

    // A wrong signature is refused, GET alone confirms nothing.
    expect((await route.GET(new Request(`https://x.test/c?sig=AAAAAAAAAAAAAAAAAAAAAA`), ctx({ token }))).status).toBe(404)
    expect((await route.GET(new Request(link), ctx({ token }))).status).toBe(200)
    expect((await sql`SELECT status FROM newsletter_subscribers`)[0].status).toBe("pending")

    // Pending subscribers never receive broadcasts.
    expect(await nl.getSegmentSubscribers("all")).toHaveLength(0)

    const res = await route.POST(new Request(link, { method: "POST" }), ctx({ token }))
    expect(res.status).toBe(200)
    const [sub] = await sql`SELECT status, confirmed FROM newsletter_subscribers`
    expect(sub).toMatchObject({ status: "active", confirmed: true })
    expect(outbox.map((m) => m.subject)).toContain("Welcome there")
    // Confirming twice is harmless.
    expect((await route.POST(new Request(link, { method: "POST" }), ctx({ token }))).status).toBe(200)
    expect(await sql`SELECT id FROM workflow_enrollments`).toHaveLength(1)
  })

  it("the public endpoint says confirm:true for new and existing addresses alike", async () => {
    await settings.saveSettings({ double_opt_in: "true" })
    const { POST } = await import("@/app/api/newsletter/subscribe/route")
    const a = await (await POST(post("https://x.test/s", { email: "d@example.com" }))).json()
    await sql`UPDATE newsletter_subscribers SET status = 'active' WHERE email = 'd@example.com'`
    const b = await (await POST(post("https://x.test/s", { email: "d@example.com" }))).json()
    expect(a).toEqual(b)
  })
})

d("broadcasts, tracking and unsubscribe", () => {
  async function seed(n: number) {
    for (let i = 1; i <= n; i++) await signupLib.signup({ email: `s${i}@example.com`, name: `Sub ${i}` })
    outbox.length = 0
  }

  it("sends a scheduled broadcast with A/B subjects, then tracks opens and clicks", async () => {
    await seed(4)
    const [b] = await sql`
      INSERT INTO broadcasts (subject, subject_b, blocks, segment, status, scheduled_at)
      VALUES ('Subject A {{first_name}}', 'Subject B', ${JSON.stringify([{ id: "1", type: "button", label: "Read", href: "https://dest.example.com/post?x=1" }])},
              'all', 'scheduled', NOW() - INTERVAL '1 minute')
      RETURNING id
    `
    const r1 = await jobs.runBroadcastSender()
    expect(r1.sent).toBe(4)
    await jobs.runBroadcastSender() // completes the broadcast
    const [done] = await sql`SELECT status, sent_count, recipient_count FROM broadcasts WHERE id = ${b.id}`
    expect(done).toMatchObject({ status: "sent", sent_count: 4, recipient_count: 4 })
    expect(new Set(outbox.map((m) => m.subject.startsWith("Subject A") ? "A" : m.subject))).toEqual(new Set(["A", "Subject B"]))
    expect(await jobs.runBroadcastSender()).toEqual({ processed: 0 })

    const msg = outbox.find((m) => m.to === "s1@example.com")
    const pixel = /https:\/\/news\.example\.com\/api\/newsletter\/track\/open\/[^"]+/.exec(msg.html)![0].replace(/&amp;/g, "&")
    const click = /https:\/\/news\.example\.com\/api\/newsletter\/track\/click\/[^"]+/.exec(msg.html)![0].replace(/&amp;/g, "&")
    const [bid, sid] = new URL(pixel).pathname.split("/").slice(-2)

    const open = await import("@/app/api/newsletter/track/open/[broadcastId]/[subscriberId]/route")
    const res = await open.GET(new Request(pixel), ctx({ broadcastId: bid, subscriberId: sid }))
    expect(res.headers.get("content-type")).toContain("image/gif")
    await open.GET(new Request(pixel), ctx({ broadcastId: bid, subscriberId: sid }))
    // A forged pixel counts nothing.
    await open.GET(new Request(pixel.replace(/sig=[^&]+/, "sig=AAAAAAAAAAAAAAAAAAAAAA")), ctx({ broadcastId: bid, subscriberId: sid }))

    const clk = await import("@/app/api/newsletter/track/click/[broadcastId]/[subscriberId]/route")
    const cr = await clk.GET(new Request(click), ctx({ broadcastId: bid, subscriberId: sid }))
    expect(cr.status).toBeGreaterThanOrEqual(300)
    expect(cr.headers.get("location")).toBe("https://dest.example.com/post?x=1")
    // Tampered destination: no open redirect.
    const evil = click.replace(encodeURIComponent("https://dest.example.com/post?x=1"), encodeURIComponent("https://evil.example.net"))
    const er = await clk.GET(new Request(evil), ctx({ broadcastId: bid, subscriberId: sid }))
    expect(er.headers.get("location")).not.toContain("evil")

    const [stats] = await sql`SELECT open_count, click_count FROM broadcasts WHERE id = ${b.id}`
    expect(stats).toMatchObject({ open_count: 1, click_count: 1 })
  })

  it("reports A/B results per variant and enrols people in manual workflows", async () => {
    await seed(3)
    await sql`INSERT INTO broadcasts (subject, subject_b, blocks, segment, status) VALUES ('A', 'B', '[]', 'all', 'sending')`
    await jobs.runBroadcastSender()
    const sends = await sql`SELECT variant FROM broadcast_sends ORDER BY subscriber_id`
    expect(sends.map((r: any) => r.variant)).toEqual(["B", "A", "B"])

    const [wf] = await sql`
      INSERT INTO email_workflows (name, trigger, status, steps) VALUES ('Manual', 'manual', 'active', ${JSON.stringify([{ type: "tag", tag: "nurtured" }])}) RETURNING id
    `
    const nl2 = await import("@/lib/newsletter")
    expect(await nl2.enrollInWorkflow(wf.id, [1, 2, 3, 999])).toBe(3)
    expect(await nl2.enrollInWorkflow(wf.id, [1])).toBe(0) // already enrolled
    await nl2.processDueEnrollments()
    const tagged = await sql`SELECT email FROM newsletter_subscribers WHERE 'nurtured' = ANY(tags)`
    expect(tagged).toHaveLength(3)
  })

  it("one-click unsubscribe works and stops future mail and workflows", async () => {
    await welcomeWorkflow()
    await seed(1)
    const [sub] = await sql`SELECT id, unsubscribe_token FROM newsletter_subscribers`
    const route = await import("@/app/api/newsletter/unsubscribe/[token]/route")
    const page = await route.GET(new Request("https://x.test/u"), ctx({ token: sub.unsubscribe_token }))
    expect(await page.text()).toContain("Yes, unsubscribe me")
    expect((await sql`SELECT status FROM newsletter_subscribers`)[0].status).toBe("active")

    const res = await route.POST(new Request("https://x.test/u", { method: "POST", body: "List-Unsubscribe=One-Click" }), ctx({ token: sub.unsubscribe_token }))
    expect(res.status).toBe(200)
    expect((await sql`SELECT status FROM newsletter_subscribers`)[0].status).toBe("unsubscribed")
    expect((await sql`SELECT status FROM workflow_enrollments`)[0].status).toBe("cancelled")
    expect(await nl.getSegmentSubscribers("all")).toHaveLength(0)
    expect((await route.POST(new Request("https://x.test/u", { method: "POST" }), ctx({ token: "nope" }))).status).toBe(404)
  })

  it("does not let a merge value inject HTML", async () => {
    await signupLib.signup({ email: "x@example.com", name: "<script>alert(1)</script>" })
    outbox.length = 0
    const [s] = await sql`SELECT id, email, name, unsubscribe_token FROM newsletter_subscribers`
    await nl.sendToSubscriber({ subscriber: s, subject: "Hi {{name}}", blocks: [{ id: "1", type: "text", content: "Hello {{name}}" }] })
    expect(outbox[0].html).not.toContain("<script>alert")
    expect(outbox[0].html).toContain("&lt;script&gt;")
  })
})

d("events API", () => {
  const key = "e".repeat(40)
  beforeAll(() => { process.env.BROADSIDE_API_KEY = key })

  it("rejects missing or wrong keys", async () => {
    const { POST } = await import("@/app/api/v1/events/route")
    expect((await POST(post("https://x.test/e", { email: "a@example.com" }))).status).toBe(401)
    expect((await POST(post("https://x.test/e", { email: "a@example.com" }, { authorization: "Bearer wrong" }))).status).toBe(401)
  })

  it("creates the subscriber and runs only matching event workflows", async () => {
    await welcomeWorkflow({ trigger: "event", config: { event: "purchase" } })
    await sql`INSERT INTO email_workflows (name, trigger, trigger_config, status, steps) VALUES ('Other', 'event', ${JSON.stringify({ event: "refund" })}, 'active', ${JSON.stringify([{ type: "tag", tag: "x" }])})`
    const { POST } = await import("@/app/api/v1/events/route")
    const res = await POST(post("https://x.test/e", { email: "buyer@example.com", event: "purchase", tags: ["customer"], data: { plan: "pro" } }, { authorization: `Bearer ${key}` }))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.subscriber).toMatchObject({ email: "buyer@example.com", status: "active", created: true })
    expect(body.enrolled).toBe(1)
    expect(outbox.map((m) => m.subject)).toContain("Welcome there")
    const [enr] = await sql`SELECT metadata FROM workflow_enrollments`
    expect(enr.metadata).toMatchObject({ event: "purchase", data: { plan: "pro" } })
  })

  it("validates the event name", async () => {
    const { POST } = await import("@/app/api/v1/events/route")
    const res = await POST(post("https://x.test/e", { email: "a@example.com", event: "bad name!" }, { authorization: `Bearer ${key}` }))
    expect(res.status).toBe(400)
  })
})
