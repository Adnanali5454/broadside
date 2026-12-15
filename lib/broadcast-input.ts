/** Validation for broadcast create/update bodies (admin API). */
import { isKnownSegment, type Block } from "@/lib/newsletter"
import { isValidEmail } from "@/lib/utils"

export interface BroadcastInput {
  subject?: string
  subject_b?: string | null
  preview_text?: string | null
  blocks?: Block[]
  from_name?: string | null
  from_email?: string | null
  reply_to?: string | null
  segment?: string
  status?: "draft" | "scheduled"
  scheduled_at?: string | null
}

const BLOCK_TYPES = new Set(["text", "heading", "image", "button", "divider", "quote", "columns", "spacer", "embed"])

/** Returns the cleaned fields present in `body`, or an error. Only drafts and schedules can be set here: sending has its own endpoint. */
export function parseBroadcastInput(body: any, { requireSubject }: { requireSubject: boolean }): { value: BroadcastInput } | { error: string } {
  if (!body || typeof body !== "object") return { error: "Invalid JSON body" }
  const out: BroadcastInput = {}
  const text = (v: unknown, max: number) => String(v ?? "").replace(/[\r\n]+/g, " ").trim().slice(0, max)

  if ("subject" in body || requireSubject) {
    out.subject = text(body.subject, 300)
    if (!out.subject) return { error: "Subject required" }
  }
  if ("subject_b" in body) out.subject_b = text(body.subject_b, 300) || null
  if ("preview_text" in body) out.preview_text = text(body.preview_text, 300) || null
  if ("from_name" in body) out.from_name = text(body.from_name, 120).replace(/"/g, "") || null
  for (const key of ["from_email", "reply_to"] as const) {
    if (key in body) {
      const v = text(body[key], 254)
      if (v && !isValidEmail(v)) return { error: `${key} must be an email address` }
      out[key] = v || null
    }
  }
  if ("blocks" in body) {
    if (!Array.isArray(body.blocks)) return { error: "blocks must be an array" }
    if (body.blocks.length > 200) return { error: "Too many blocks (max 200)" }
    for (const b of body.blocks) {
      if (!b || typeof b !== "object" || !BLOCK_TYPES.has(b.type)) return { error: `Unknown block type: ${b?.type}` }
    }
    if (JSON.stringify(body.blocks).length > 500_000) return { error: "Email content is too large" }
    out.blocks = body.blocks
  }
  if ("segment" in body) {
    const seg = String(body.segment || "all")
    if (!isKnownSegment(seg)) return { error: `Unknown segment: ${seg}` }
    out.segment = seg
  }
  if ("status" in body) {
    if (body.status !== "draft" && body.status !== "scheduled") return { error: "status must be draft or scheduled" }
    out.status = body.status
  }
  if ("scheduled_at" in body) {
    if (!body.scheduled_at) out.scheduled_at = null
    else {
      const d = new Date(body.scheduled_at)
      if (Number.isNaN(d.getTime())) return { error: "scheduled_at is not a valid date" }
      out.scheduled_at = d.toISOString()
    }
  }
  if (out.status === "scheduled") {
    if (!out.scheduled_at) return { error: "A scheduled broadcast needs scheduled_at" }
    if (new Date(out.scheduled_at).getTime() < Date.now() - 60_000) return { error: "scheduled_at is in the past" }
  }
  return { value: out }
}
