/** Validation for workflow create/update bodies (admin API). */
import { WORKFLOW_TRIGGERS, type WorkflowStep } from "@/lib/newsletter"

const STEP_TYPES = new Set(["send_email", "wait", "condition", "tag", "untag"])
const STATUSES = new Set(["draft", "active", "paused"])

export interface WorkflowInput {
  name?: string
  description?: string | null
  trigger?: string
  trigger_config?: Record<string, string>
  steps?: WorkflowStep[]
  status?: string
}

export function parseWorkflowInput(body: any, { requireName }: { requireName: boolean }): { value: WorkflowInput } | { error: string } {
  if (!body || typeof body !== "object") return { error: "Invalid JSON body" }
  const out: WorkflowInput = {}
  if ("name" in body || requireName) {
    out.name = String(body.name ?? "").trim().slice(0, 200)
    if (!out.name) return { error: "Name required" }
  }
  if ("description" in body) out.description = String(body.description ?? "").trim().slice(0, 1000) || null
  if ("trigger" in body || requireName) {
    const t = String(body.trigger ?? "")
    if (!(WORKFLOW_TRIGGERS as readonly string[]).includes(t)) return { error: `trigger must be one of ${WORKFLOW_TRIGGERS.join(", ")}` }
    out.trigger = t
  }
  if ("trigger_config" in body) {
    const cfg = body.trigger_config && typeof body.trigger_config === "object" ? body.trigger_config : {}
    out.trigger_config = {}
    if (cfg.tag) out.trigger_config.tag = String(cfg.tag).trim().slice(0, 100)
    if (cfg.event) out.trigger_config.event = String(cfg.event).trim().slice(0, 100)
  }
  if (out.trigger === "tag_added" && "trigger_config" in body && !out.trigger_config?.tag) return { error: "A tag_added workflow needs trigger_config.tag" }
  if (out.trigger === "event" && "trigger_config" in body && !out.trigger_config?.event) return { error: "An event workflow needs trigger_config.event" }
  if ("steps" in body) {
    if (!Array.isArray(body.steps)) return { error: "steps must be an array" }
    if (body.steps.length > 100) return { error: "Too many steps (max 100)" }
    for (const s of body.steps) {
      if (!s || typeof s !== "object" || !STEP_TYPES.has(s.type)) return { error: `Unknown step type: ${s?.type}` }
      if ((s.type === "tag" || s.type === "untag") && !String(s.tag ?? "").trim()) return { error: `${s.type} steps need a tag` }
      if (s.delay_minutes !== undefined && (!Number.isFinite(Number(s.delay_minutes)) || Number(s.delay_minutes) < 0)) {
        return { error: "delay_minutes must be a positive number" }
      }
    }
    if (JSON.stringify(body.steps).length > 1_000_000) return { error: "Workflow is too large" }
    out.steps = body.steps
  }
  if ("status" in body) {
    if (!STATUSES.has(body.status)) return { error: "status must be draft, active or paused" }
    out.status = body.status
  }
  return { value: out }
}
