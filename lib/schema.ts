import { sql } from "@/lib/db"
import { DEFAULT_TEMPLATES } from "@/lib/default-templates"

/** Idempotent schema. Every statement must be safe to run on every boot. */
export async function initializeSchema(): Promise<void> {
  await sql`CREATE EXTENSION IF NOT EXISTS pgcrypto`

  await sql`
    CREATE TABLE IF NOT EXISTS newsletter_subscribers (
      id SERIAL PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      name TEXT,
      source TEXT NOT NULL DEFAULT 'website',
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','pending','unsubscribed','bounced')),
      confirmed BOOLEAN NOT NULL DEFAULT true,
      tags TEXT[] NOT NULL DEFAULT '{}',
      unsubscribe_token TEXT NOT NULL DEFAULT gen_random_uuid()::text,
      subscribed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      confirmed_at TIMESTAMPTZ,
      unsubscribed_at TIMESTAMPTZ,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`
  await sql`CREATE UNIQUE INDEX IF NOT EXISTS idx_subscribers_unsub_token ON newsletter_subscribers(unsubscribe_token)`
  await sql`CREATE INDEX IF NOT EXISTS idx_subscribers_status ON newsletter_subscribers(status)`
  await sql`CREATE INDEX IF NOT EXISTS idx_subscribers_tags ON newsletter_subscribers USING GIN (tags)`

  await sql`
    CREATE TABLE IF NOT EXISTS broadcasts (
      id SERIAL PRIMARY KEY,
      subject TEXT NOT NULL,
      subject_b TEXT,
      preview_text TEXT,
      blocks JSONB NOT NULL DEFAULT '[]',
      from_name TEXT,
      from_email TEXT,
      reply_to TEXT,
      segment TEXT NOT NULL DEFAULT 'all',
      status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','scheduled','sending','sent','failed')),
      scheduled_at TIMESTAMPTZ,
      sent_at TIMESTAMPTZ,
      paused_until TIMESTAMPTZ,
      recipient_count INTEGER NOT NULL DEFAULT 0,
      sent_count INTEGER NOT NULL DEFAULT 0,
      failed_count INTEGER NOT NULL DEFAULT 0,
      open_count INTEGER NOT NULL DEFAULT 0,
      click_count INTEGER NOT NULL DEFAULT 0,
      unsubscribe_count INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`
  await sql`CREATE INDEX IF NOT EXISTS idx_broadcasts_queue ON broadcasts(status, scheduled_at) WHERE status IN ('scheduled','sending')`

  await sql`
    CREATE TABLE IF NOT EXISTS broadcast_sends (
      id SERIAL PRIMARY KEY,
      broadcast_id INTEGER NOT NULL REFERENCES broadcasts(id) ON DELETE CASCADE,
      subscriber_id INTEGER NOT NULL REFERENCES newsletter_subscribers(id) ON DELETE CASCADE,
      status TEXT NOT NULL DEFAULT 'sent',
      variant TEXT,
      failed_reason TEXT,
      sent_at TIMESTAMPTZ,
      opened_at TIMESTAMPTZ,
      clicked_at TIMESTAMPTZ,
      open_count INTEGER NOT NULL DEFAULT 0,
      click_count INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (broadcast_id, subscriber_id)
    )`
  await sql`CREATE INDEX IF NOT EXISTS idx_sends_subscriber ON broadcast_sends(subscriber_id)`
  await sql`CREATE INDEX IF NOT EXISTS idx_sends_opened ON broadcast_sends(subscriber_id, opened_at) WHERE opened_at IS NOT NULL`

  // Raw open / click / unsubscribe events for analytics (one row per event).
  await sql`
    CREATE TABLE IF NOT EXISTS email_events (
      id BIGSERIAL PRIMARY KEY,
      event_type TEXT NOT NULL,
      broadcast_id INTEGER REFERENCES broadcasts(id) ON DELETE CASCADE,
      subscriber_id INTEGER REFERENCES newsletter_subscribers(id) ON DELETE CASCADE,
      user_agent TEXT,
      metadata JSONB NOT NULL DEFAULT '{}',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`
  await sql`CREATE INDEX IF NOT EXISTS idx_events_broadcast ON email_events(broadcast_id, event_type)`
  await sql`CREATE INDEX IF NOT EXISTS idx_events_created ON email_events(created_at)`

  await sql`
    CREATE TABLE IF NOT EXISTS email_templates (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT,
      category TEXT NOT NULL DEFAULT 'newsletter',
      blocks JSONB NOT NULL DEFAULT '[]',
      is_default BOOLEAN NOT NULL DEFAULT false,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`

  await sql`
    CREATE TABLE IF NOT EXISTS email_workflows (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT,
      trigger TEXT NOT NULL DEFAULT 'subscribe' CHECK (trigger IN ('subscribe','tag_added','event','manual')),
      trigger_config JSONB NOT NULL DEFAULT '{}',
      steps JSONB NOT NULL DEFAULT '[]',
      status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','paused')),
      enrolled INTEGER NOT NULL DEFAULT 0,
      completed INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`

  await sql`
    CREATE TABLE IF NOT EXISTS workflow_enrollments (
      id SERIAL PRIMARY KEY,
      workflow_id INTEGER NOT NULL REFERENCES email_workflows(id) ON DELETE CASCADE,
      subscriber_id INTEGER NOT NULL REFERENCES newsletter_subscribers(id) ON DELETE CASCADE,
      current_step INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','completed','failed','cancelled')),
      next_send_at TIMESTAMPTZ,
      claimed_until TIMESTAMPTZ,
      retry_count INTEGER NOT NULL DEFAULT 0,
      metadata JSONB NOT NULL DEFAULT '{}',
      completed_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`
  // One active enrollment per workflow and subscriber; finished ones may re-enrol.
  await sql`CREATE UNIQUE INDEX IF NOT EXISTS idx_enrollments_active ON workflow_enrollments(workflow_id, subscriber_id) WHERE status = 'active'`
  await sql`CREATE INDEX IF NOT EXISTS idx_enrollments_due ON workflow_enrollments(status, next_send_at)`

  await sql`
    CREATE TABLE IF NOT EXISTS newsletter_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`

  await sql`
    CREATE TABLE IF NOT EXISTS activity_log (
      id BIGSERIAL PRIMARY KEY,
      action TEXT NOT NULL,
      detail TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`

  // Lease rows for background jobs, so two app instances never run the same job at once.
  await sql`
    CREATE TABLE IF NOT EXISTS job_leases (
      name TEXT PRIMARY KEY,
      holder TEXT NOT NULL,
      expires_at TIMESTAMPTZ NOT NULL
    )`

  const [{ c }] = await sql`SELECT COUNT(*)::int AS c FROM email_templates WHERE is_default = true`
  if (c === 0) await seedDefaultTemplates()
}

export async function seedDefaultTemplates(): Promise<number> {
  let seeded = 0
  for (const t of DEFAULT_TEMPLATES) {
    const [exists] = await sql`SELECT 1 FROM email_templates WHERE is_default = true AND name = ${t.name}`
    if (exists) continue
    await sql`
      INSERT INTO email_templates (name, description, category, blocks, is_default)
      VALUES (${t.name}, ${t.description}, ${t.category}, ${JSON.stringify(t.blocks)}, true)
    `
    seeded++
  }
  return seeded
}
