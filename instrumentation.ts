/**
 * In-process scheduler. Every SCHEDULER_INTERVAL_SECONDS (default 60) the server runs one
 * job tick: the broadcast sender and due workflow steps. Set SCHEDULER=off to disable it
 * and call GET /api/cron/tick from an external cron instead (Bearer CRON_SECRET).
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return
  if (process.env.SCHEDULER === "off" || process.env.NODE_ENV === "test") return
  if (process.env.NEXT_PHASE === "phase-production-build") return

  const seconds = Math.max(15, Number(process.env.SCHEDULER_INTERVAL_SECONDS || 60))
  const { runTick } = await import("./lib/jobs")
  let running = false
  const tick = async () => {
    if (running) return
    running = true
    try {
      await runTick()
    } catch (err) {
      console.error("[scheduler] tick failed:", err instanceof Error ? err.message : err)
    } finally {
      running = false
    }
  }
  setTimeout(tick, 5_000)
  setInterval(tick, seconds * 1000)
  console.log(`[scheduler] running every ${seconds}s (set SCHEDULER=off to disable)`)
}
