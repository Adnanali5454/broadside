/**
 * Admin audit trail: broadcasts sent, paused and failed, imports, settings changes.
 * Never throws, because an audit write must not fail the action it describes.
 */
import { sql } from "@/lib/db"

export async function logActivity(action: string, detail: string): Promise<void> {
  try {
    await sql`INSERT INTO activity_log (action, detail) VALUES (${action.slice(0, 80)}, ${detail.slice(0, 1000)})`
  } catch (err) {
    console.warn("[activity] write failed:", err instanceof Error ? err.message : err)
  }
}
