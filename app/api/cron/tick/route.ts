// GET /api/cron/tick: run one scheduler tick (broadcast sender + due workflow steps).
// For deployments that disable the in-process scheduler (SCHEDULER=off). Requires
// "Authorization: Bearer <CRON_SECRET>".
import { NextResponse } from "next/server"
import { cronAuthorized } from "@/lib/cron-auth"
import { runTick } from "@/lib/jobs"
import { sanitizeErrorMessage } from "@/lib/api-response"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

export async function GET(request: Request) {
  if (!cronAuthorized(request.headers.get("authorization"))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }
  try {
    return NextResponse.json(await runTick())
  } catch (err) {
    console.error("[cron/tick]", err)
    return NextResponse.json({ error: sanitizeErrorMessage(err) }, { status: 500 })
  }
}
