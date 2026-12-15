import { beforeAll, describe, expect, it } from "vitest"

beforeAll(() => {
  process.env.SESSION_SECRET = "u".repeat(40) // test-only value
  process.env.NEXT_PUBLIC_APP_URL = "https://news.example.com/"
})

const nl = () => import("@/lib/newsletter")
const brand = { name: "Acme Weekly", tagline: "", address: "1 Example St", siteUrl: "https://example.com", color: "#111827", accent: "#6366F1" }

describe("escaping and URLs", () => {
  it("escapes every HTML special character", async () => {
    const { escapeHtml } = await nl()
    expect(escapeHtml(`<a href="x">'&'</a>`)).toBe("&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;")
  })
  it("keeps only safe link schemes", async () => {
    const { safeUrl } = await nl()
    expect(safeUrl("https://a.test/x")).toBe("https://a.test/x")
    expect(safeUrl("mailto:a@example.com")).toBe("mailto:a@example.com")
    expect(safeUrl("/relative")).toBe("/relative")
    expect(safeUrl("javascript:alert(1)")).toBe("#")
    expect(safeUrl(" JaVaScRiPt:alert(1)")).toBe("#")
    expect(safeUrl("data:text/html,hi")).toBe("#")
    expect(safeUrl("//evil.test")).toBe("#")
    expect(safeUrl("", "fallback")).toBe("fallback")
  })
  it("builds URLs without a doubled slash", async () => {
    const { buildUnsubscribeUrl, appUrl } = await nl()
    expect(appUrl()).toBe("https://news.example.com")
    expect(buildUnsubscribeUrl("tok/1", 7)).toBe("https://news.example.com/api/newsletter/unsubscribe/tok%2F1?bid=7")
  })
  it("reads YouTube ids from all common URL shapes", async () => {
    const { youTubeId } = await nl()
    for (const u of ["https://www.youtube.com/watch?v=dQw4w9WgXcQ", "https://youtu.be/dQw4w9WgXcQ", "https://youtube.com/shorts/dQw4w9WgXcQ"]) {
      expect(youTubeId(u)).toBe("dQw4w9WgXcQ")
    }
    expect(youTubeId("https://vimeo.com/1")).toBeNull()
  })
})

describe("block rendering", () => {
  it("neutralises dangerous button and image URLs", async () => {
    const { renderBlock } = await nl()
    const btn = renderBlock({ id: "1", type: "button", label: "Go", href: "javascript:alert(1)" }, brand)
    expect(btn).not.toContain("javascript:")
    expect(btn).toContain('href="https://example.com"')
    const img = renderBlock({ id: "2", type: "image", src: "https://cdn.test/a.png", alt: `"><script>` }, brand)
    expect(img).toContain("&quot;&gt;&lt;script&gt;")
    expect(img).not.toContain("<script>")
  })
  it("renders a YouTube embed as a linked thumbnail", async () => {
    const { renderBlock } = await nl()
    const html = renderBlock({ id: "3", type: "embed", url: "https://youtu.be/dQw4w9WgXcQ" }, brand)
    expect(html).toContain("img.youtube.com/vi/dQw4w9WgXcQ")
    expect(html).toContain('href="https://youtu.be/dQw4w9WgXcQ"')
  })
  it("clamps spacer height and drops unknown blocks", async () => {
    const { renderBlock } = await nl()
    expect(renderBlock({ id: "4", type: "spacer", height: 99999 }, brand)).toContain("height:200px")
    expect(renderBlock({ id: "5", type: "nope" as any }, brand)).toBe("")
  })
  it("uses the brand colours", async () => {
    const { renderBlock } = await nl()
    expect(renderBlock({ id: "6", type: "button", label: "A", href: "https://x.test", style: "accent" }, brand)).toContain("background:#6366F1")
  })
})

describe("merge variables", () => {
  it("falls back to 'there' and derives the first name", async () => {
    const { subscriberVars } = await nl()
    expect(subscriberVars({ name: "  Ada  Lovelace ", email: "a@example.com" })).toEqual({ name: "Ada  Lovelace", first_name: "Ada", email: "a@example.com" })
    expect(subscriberVars({ name: null, email: "a@example.com" }).first_name).toBe("there")
  })
  it("escapes values in HTML fields and encodes them in links", async () => {
    const { applyVars } = await nl()
    const [text, btn] = applyVars(
      [
        { id: "1", type: "text", content: "Hi {{name}}" },
        { id: "2", type: "button", label: "For {{name}}", href: "https://x.test/?e={{email}}" },
      ],
      { name: "<img src=x onerror=alert(1)>", email: "a+b@example.com" },
    )
    expect(text.content).toBe("Hi &lt;img src=x onerror=alert(1)&gt;")
    expect(btn.label).not.toContain("<img")
    expect(btn.href).toBe("https://x.test/?e=a%2Bb%40example.com")
  })
  it("strips line breaks from subjects (header injection)", async () => {
    const { applyStr } = await nl()
    expect(applyStr("Hello {{name}}", { name: "x\r\nBcc: victim@example.com" })).toBe("Hello x Bcc: victim@example.com")
  })
})

describe("full email", () => {
  it("includes preheader, unsubscribe link, address and pixel", async () => {
    const { renderEmailHTML, renderEmailText } = await nl()
    const blocks = [{ id: "1", type: "heading" as const, content: "News" }, { id: "2", type: "button" as const, label: "Read", href: "https://x.test" }]
    const html = renderEmailHTML({ subject: "S <1>", previewText: "Peek", blocks, brand, unsubscribeUrl: "https://u.test/1", trackingPixelUrl: "https://p.test/o.gif" })
    expect(html).toContain("<title>S &lt;1&gt;</title>")
    expect(html).toContain("Peek")
    expect(html).toContain("https://u.test/1")
    expect(html).toContain("1 Example St")
    expect(html).toContain("https://p.test/o.gif")
    const text = renderEmailText(blocks, "https://u.test/1", brand)
    expect(text).toContain("NEWS")
    expect(text).toContain("Read: https://x.test")
    expect(text).toContain("https://u.test/1")
  })
})

describe("signed tracking links", () => {
  it("verifies its own signatures and rejects tampering", async () => {
    const { buildClickTrackingUrl, verifyClickSignature, buildTrackingPixelUrl, verifyOpenSignature, buildConfirmUrl } = await nl()
    const click = new URL(buildClickTrackingUrl(3, 9, "https://dest.test/a?b=1"))
    const url = click.searchParams.get("url")!
    const sig = click.searchParams.get("sig")
    expect(url).toBe("https://dest.test/a?b=1")
    expect(verifyClickSignature(3, 9, url, sig)).toBe(true)
    expect(verifyClickSignature(3, 9, "https://evil.test", sig)).toBe(false)
    expect(verifyClickSignature(3, 10, url, sig)).toBe(false)
    expect(verifyClickSignature(3, 9, url, null)).toBe(false)
    const open = new URL(buildTrackingPixelUrl(3, 9))
    expect(verifyOpenSignature(3, 9, open.searchParams.get("sig"))).toBe(true)
    expect(verifyOpenSignature(4, 9, open.searchParams.get("sig"))).toBe(false)
    expect(buildConfirmUrl("abc")).toMatch(/^https:\/\/news\.example\.com\/api\/newsletter\/confirm\/abc\?sig=[\w-]{22}$/)
  })
  it("signatures differ by purpose", async () => {
    const { signParts, verifyParts } = await import("@/lib/signing")
    expect(verifyParts(signParts("open", 1, 2), "click", 1, 2)).toBe(false)
    expect(verifyParts("short", "open", 1, 2)).toBe(false)
  })
})

describe("segments, errors and timing", () => {
  it("accepts only known segment shapes", async () => {
    const { isKnownSegment } = await nl()
    for (const s of ["all", "high_engagement", "inactive_90d", "tag:vip", "inactive:30", "resend:12"]) expect(isKnownSegment(s)).toBe(true)
    for (const s of ["", "everyone", "inactive:abc", "inactive:99999", "resend:x"]) expect(isKnownSegment(s)).toBe(false)
  })
  it("classifies provider errors", async () => {
    const { classifySendError } = await nl()
    expect(classifySendError("550 Daily sending quota exceeded")).toBe("quota")
    expect(classifySendError("421 Too many requests")).toBe("rate_limit")
    expect(classifySendError("550 mailbox unavailable")).toBe("other")
  })
  it("pauses until just after the next UTC midnight", async () => {
    const { nextQuotaReset } = await nl()
    expect(nextQuotaReset(new Date("2026-03-10T23:59:00Z")).toISOString()).toBe("2026-03-11T00:05:00.000Z")
  })
  it("reads step delays", async () => {
    const { stepDelayMs } = await nl()
    expect(stepDelayMs({ type: "wait", delay_minutes: 2 } as any)).toBe(120_000)
    expect(stepDelayMs({ type: "send_email" } as any)).toBe(0)
    expect(stepDelayMs(undefined)).toBe(0)
  })
})
