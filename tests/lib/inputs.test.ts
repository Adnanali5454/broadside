import { describe, expect, it } from "vitest"
import { parseBroadcastInput } from "@/lib/broadcast-input"
import { parseWorkflowInput } from "@/lib/workflow-input"
import { cleanSetting, defaultSettings } from "@/lib/settings"
import { normalizeEmail, normalizeTags } from "@/lib/subscribers"
import { apiKeyAuthorized } from "@/lib/api-key"

const ok = <T,>(r: { value: T } | { error: string }): T => {
  if ("error" in r) throw new Error(r.error)
  return r.value
}

describe("broadcast input", () => {
  it("requires a subject on create and strips line breaks", () => {
    expect(parseBroadcastInput({}, { requireSubject: true })).toEqual({ error: "Subject required" })
    expect(ok(parseBroadcastInput({ subject: "A\r\nBcc: x" }, { requireSubject: true })).subject).toBe("A Bcc: x")
  })
  it("rejects unknown segments, block types and bad emails", () => {
    expect("error" in parseBroadcastInput({ subject: "s", segment: "everyone" }, { requireSubject: true })).toBe(true)
    expect("error" in parseBroadcastInput({ subject: "s", blocks: [{ id: "1", type: "script" }] }, { requireSubject: true })).toBe(true)
    expect("error" in parseBroadcastInput({ subject: "s", from_email: "nope" }, { requireSubject: true })).toBe(true)
  })
  it("only allows draft or scheduled, and schedules in the future", () => {
    expect("error" in parseBroadcastInput({ status: "sent" }, { requireSubject: false })).toBe(true)
    expect("error" in parseBroadcastInput({ status: "scheduled", scheduled_at: "2000-01-01T00:00:00Z" }, { requireSubject: false })).toBe(true)
    const future = new Date(Date.now() + 86_400_000).toISOString()
    expect(ok(parseBroadcastInput({ status: "scheduled", scheduled_at: future }, { requireSubject: false })).status).toBe("scheduled")
  })
  it("leaves absent fields out (PATCH semantics)", () => {
    expect(ok(parseBroadcastInput({ preview_text: "hi" }, { requireSubject: false }))).toEqual({ preview_text: "hi" })
  })
})

describe("workflow input", () => {
  it("validates trigger and its config", () => {
    expect("error" in parseWorkflowInput({ name: "W", trigger: "blog_published" }, { requireName: true })).toBe(true)
    expect("error" in parseWorkflowInput({ name: "W", trigger: "event", trigger_config: {} }, { requireName: true })).toBe(true)
    expect(ok(parseWorkflowInput({ name: "W", trigger: "event", trigger_config: { event: "purchase" } }, { requireName: true })).trigger_config).toEqual({ event: "purchase" })
  })
  it("validates steps", () => {
    expect("error" in parseWorkflowInput({ steps: [{ type: "exec" }] }, { requireName: false })).toBe(true)
    expect("error" in parseWorkflowInput({ steps: [{ type: "tag" }] }, { requireName: false })).toBe(true)
    expect("error" in parseWorkflowInput({ steps: [{ type: "wait", delay_minutes: -1 }] }, { requireName: false })).toBe(true)
    expect("error" in parseWorkflowInput({ steps: "x" }, { requireName: false })).toBe(true)
    expect(ok(parseWorkflowInput({ steps: [{ type: "send_email", subject: "Hi" }] }, { requireName: false })).steps).toHaveLength(1)
  })
  it("validates status", () => {
    expect("error" in parseWorkflowInput({ status: "running" }, { requireName: false })).toBe(true)
  })
})

describe("settings", () => {
  it("validates each kind of value", () => {
    expect(cleanSetting("from_email", "bad")).toHaveProperty("error")
    expect(cleanSetting("brand_color", "red")).toHaveProperty("error")
    expect(cleanSetting("brand_color", "#AbCdEf")).toEqual({ value: "#AbCdEf" })
    expect(cleanSetting("site_url", "ftp://x")).toHaveProperty("error")
    expect(cleanSetting("double_opt_in", "yes")).toHaveProperty("error")
    expect(cleanSetting("from_name", "A\nB")).toHaveProperty("error")
    expect(cleanSetting("from_name", "  Acme  ")).toEqual({ value: "Acme" })
  })
  it("has a default for every key", () => {
    const d = defaultSettings()
    expect(d.double_opt_in).toBe("false")
    expect(d.welcome_workflow).toBe("true")
  })
})

describe("subscriber helpers", () => {
  it("normalises emails", () => {
    expect(normalizeEmail("  Ada@Example.COM ")).toBe("ada@example.com")
    expect(normalizeEmail("not-an-email")).toBeNull()
    expect(normalizeEmail(undefined)).toBeNull()
  })
  it("normalises tags from strings and arrays", () => {
    expect(normalizeTags("a, b ,a,,c")).toEqual(["a", "b", "c"])
    expect(normalizeTags(["x", " x ", 3])).toEqual(["x", "3"])
    expect(normalizeTags(Array.from({ length: 80 }, (_, i) => `t${i}`))).toHaveLength(50)
    expect(normalizeTags({})).toEqual([])
  })
})

describe("API key", () => {
  it("requires a long configured key and an exact bearer match", () => {
    process.env.BROADSIDE_API_KEY = "short"
    expect(apiKeyAuthorized("Bearer short")).toBe(false)
    process.env.BROADSIDE_API_KEY = "k".repeat(32)
    expect(apiKeyAuthorized(`Bearer ${"k".repeat(32)}`)).toBe(true)
    expect(apiKeyAuthorized(`bearer ${"k".repeat(32)}`)).toBe(true)
    expect(apiKeyAuthorized(`Bearer ${"k".repeat(31)}`)).toBe(false)
    expect(apiKeyAuthorized("k".repeat(32))).toBe(false)
    expect(apiKeyAuthorized(null)).toBe(false)
  })
})
