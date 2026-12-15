"use client"
// app/admin/email/page.tsx
// The Broadside dashboard: broadcasts, subscribers, workflows, templates,
// tags, analytics and settings in one client component.

import { useState, useEffect, useCallback, useRef, createContext, useContext } from "react"
import {
  Mail, Send, Users, Zap, BarChart2, Settings, Plus, Trash2,
  Play, Pause, Eye, ChevronRight, ArrowLeft, Search,
  Clock, Loader2, RefreshCw, TrendingUp, Upload, X, Copy,
  Type, Image, MousePointerClick,
  Minus, Quote, Columns, Maximize2, AlignLeft, AlignCenter, AlignRight,
  LayoutTemplate, Tag, Pencil, ExternalLink,
} from "lucide-react"
import { toast } from "sonner"

// ─── TYPES ─────────────────────────────────────────────────────────────────

type View = "overview" | "broadcasts" | "editor" | "workflows" | "workflow-editor" | "subscribers" | "settings" | "analytics" | "templates" | "tags"

interface Block {
  id: string
  type: "text" | "heading" | "image" | "button" | "divider" | "quote" | "columns" | "spacer" | "embed"
  content?: string
  align?: "left" | "center" | "right"
  level?: "h2" | "h3"
  label?: string
  href?: string
  style?: "primary" | "accent" | "outline"
  src?: string
  alt?: string
  caption?: string
  url?: string
  author?: string
  left?: string
  right?: string
  height?: number
}

interface Broadcast {
  id: number
  subject: string
  subject_b?: string | null
  preview_text: string | null
  blocks: Block[]
  status: "draft" | "scheduled" | "sending" | "sent" | "failed"
  segment: string
  scheduled_at: string | null
  sent_at: string | null
  recipient_count: number
  sent_count: number
  failed_count: number
  open_count: number
  click_count: number
  from_name: string | null
  from_email: string | null
  reply_to: string | null
  created_at: string
  /** Set while a send waits for the email provider's daily limit to reset. */
  paused_until?: string | null
}

interface Subscriber {
  id: number
  email: string
  name: string | null
  status: string
  source: string
  tags: string[]
  subscribed_at: string
  opens?: number
}

interface WorkflowStep {
  id: string
  type: "send_email" | "wait" | "condition" | "tag" | "untag"
  delay_minutes?: number
  label?: string
  subject?: string
  preview_text?: string
  blocks?: Block[]
  tag?: string
}

interface Workflow {
  id: number
  name: string
  description: string | null
  trigger: string
  trigger_config?: { tag?: string; event?: string } | null
  steps: WorkflowStep[]
  status: "draft" | "active" | "paused"
  enrolled: number
  completed: number
  active_enrollments?: number
}

interface NLSettings {
  from_name: string
  from_email: string
  reply_to: string
  welcome_workflow: string
  double_opt_in: string
  newsletter_name: string
  newsletter_tagline: string
  physical_address: string
  site_url: string
  brand_color: string
  accent_color: string
}

interface Template {
  id: number
  name: string
  description: string | null
  category: string
  is_default: boolean
  created_at: string
  blocks?: Block[]
}

interface AnalyticsData {
  subscriber_growth: { week: string; count: number }[]
  new_subscribers_30d: number
  event_summary: { opens: number; clicks: number; unsubscribes: number }
  daily_events: { day: string; event_type: string; count: number }[]
  top_broadcasts: {
    id: number; subject: string; sent_at: string
    recipient_count: number; sent_count: number; open_count: number; click_count: number; open_rate: number
  }[]
  recent_events: {
    event_type: string; created_at: string; email: string
    broadcast_subject: string | null; metadata: any
  }[]
}

// ─── BRAND (from Settings, used by the editor previews) ───────────────────

interface Brand { name: string; tagline: string; address: string; site: string; color: string; accent: string }
const DEFAULT_BRAND: Brand = { name: "Your newsletter", tagline: "", address: "", site: "", color: "#111827", accent: "#6366F1" }
const BrandContext = createContext<Brand>(DEFAULT_BRAND)

function PreviewHeader({ compact = false }: { compact?: boolean }) {
  const b = useContext(BrandContext)
  return (
    <div style={{ background: b.color, padding: compact ? "20px 40px" : "28px 40px", borderRadius: "4px 4px 0 0" }}>
      <div style={{ fontFamily: "Georgia, serif", fontSize: compact ? 18 : 22, color: b.accent }}>{b.name}</div>
      {b.tagline && <div style={{ fontSize: compact ? 10 : 12, color: "rgba(255,255,255,0.55)", marginTop: 3 }}>{b.tagline}</div>}
    </div>
  )
}

function PreviewFooter() {
  const b = useContext(BrandContext)
  const host = b.site.replace(/^https?:\/\//, "").replace(/\/$/, "")
  return (
    <div style={{ background: "#F8F9FC", padding: "16px 40px", textAlign: "center", borderTop: "1px solid #E4E7EE", borderRadius: "0 0 4px 4px" }}>
      <p style={{ fontSize: 11, color: "#9ca3af", lineHeight: 1.6 }}>
        Unsubscribe{host ? ` · ${host}` : ""}{b.address ? ` · ${b.address}` : ""}
      </p>
    </div>
  )
}

// ─── BLOCK DEFINITIONS ─────────────────────────────────────────────────────

const BLOCK_DEFS = [
  { type: "text",    Icon: Type,               label: "Paragraph",  desc: "Body text" },
  { type: "heading", Icon: Type,               label: "Heading",    desc: "H2 or H3" },
  { type: "button",  Icon: MousePointerClick,  label: "Button",     desc: "CTA link" },
  { type: "image",   Icon: Image,              label: "Image",      desc: "Photo/graphic" },
  { type: "embed",   Icon: Play,               label: "Embed",      desc: "YouTube/URL" },
  { type: "quote",   Icon: Quote,              label: "Quote",      desc: "Pull quote" },
  { type: "columns", Icon: Columns,            label: "2 Columns",  desc: "Side by side" },
  { type: "divider", Icon: Minus,              label: "Divider",    desc: "Horizontal rule" },
  { type: "spacer",  Icon: Maximize2,          label: "Spacer",     desc: "Blank space" },
] as const

function extractYouTubeId(url: string): string | null {
  const m = url.match(/(?:youtube\.com\/(?:watch\?v=|embed\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/)
  return m ? m[1] : null
}

function newBlock(type: Block["type"]): Block {
  const id = `b-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
  switch (type) {
    case "text":    return { id, type, content: "Write your content here...", align: "left" }
    case "heading": return { id, type, content: "Section Heading", level: "h2", align: "left" }
    case "button":  return { id, type, label: "Read the full post →", href: "https://example.com", align: "center", style: "primary" }
    case "image":   return { id, type, src: "", alt: "", caption: "" }
    case "quote":   return { id, type, content: "Key insight or compelling quote goes here.", author: "Author name" }
    case "divider": return { id, type }
    case "columns": return { id, type, left: "Left column content.", right: "Right column content." }
    case "spacer":  return { id, type, height: 20 }
    case "embed":   return { id, type, url: "", caption: "" }
    default:        return { id, type: "text", content: "" }
  }
}

// ─── HELPERS ───────────────────────────────────────────────────────────────

function fmtDate(d: string | null) {
  if (!d) return "—"
  return new Date(d).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })
}

function fmtDateTime(d: string | null) {
  if (!d) return "—"
  return new Date(d).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })
}

function openRate(b: Broadcast) {
  if (!b.recipient_count || b.status !== "sent") return "—"
  return `${((b.open_count / b.recipient_count) * 100).toFixed(1)}%`
}

function clickRate(b: Broadcast) {
  if (!b.recipient_count || b.status !== "sent") return "—"
  return `${((b.click_count / b.recipient_count) * 100).toFixed(1)}%`
}

function parseCSV(text: string): { email: string; name?: string }[] {
  const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean)
  const rows: { email: string; name?: string }[] = []
  for (const line of lines) {
    if (line.toLowerCase().startsWith("email")) continue // skip header
    const parts = line.split(",").map(p => p.trim().replace(/^"|"$/g, ""))
    const email = parts[0]
    if (!email || !email.includes("@")) continue
    const name = parts[1] || undefined
    rows.push({ email, name })
  }
  return rows
}

// ─── STATUS BADGE ──────────────────────────────────────────────────────────

function Badge({ status }: { status: string }) {
  const map: Record<string, string> = {
    sent:          "bg-green-100 text-green-700",
    active:        "bg-green-100 text-green-700",
    draft:         "bg-yellow-100 text-yellow-700",
    scheduled:     "bg-blue-100 text-blue-700",
    sending:       "bg-purple-100 text-purple-700",
    failed:        "bg-red-100 text-red-700",
    paused:        "bg-gray-100 text-gray-600",
    unsubscribed:  "bg-red-100 text-red-600",
    bounced:       "bg-orange-100 text-orange-700",
    open:          "bg-green-100 text-green-700",
    click:         "bg-blue-100 text-blue-700",
    unsubscribe:   "bg-red-100 text-red-600",
  }
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${map[status] || "bg-gray-100 text-gray-600"}`}>
      {status}
    </span>
  )
}

/** A broadcast's status, including a send paused by the provider's daily limit. */
function BroadcastStatus({ b }: { b: Pick<Broadcast, "status" | "paused_until"> }) {
  const pausedUntil = b.status === "sending" && b.paused_until ? new Date(b.paused_until) : null
  if (pausedUntil && pausedUntil.getTime() > Date.now()) {
    const when = pausedUntil.toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" })
    return (
      <span
        className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-amber-100 text-amber-800"
        title="The email provider's daily limit was reached. Nobody was skipped; the rest go out after it resets."
      >
        waiting for limit · continues {when}
      </span>
    )
  }
  return <Badge status={b.status} />
}

// ─── BLOCK CANVAS RENDERER ─────────────────────────────────────────────────

function BlockCanvas({
  block,
  selected,
  onSelect,
  onDelete,
  onMoveUp,
  onMoveDown,
  onUpdate,
}: {
  block: Block
  selected: boolean
  onSelect: () => void
  onDelete: () => void
  onMoveUp: () => void
  onMoveDown: () => void
  onUpdate: (b: Block) => void
}) {
  const u = (field: string, val: any) => onUpdate({ ...block, [field]: val })

  const toolbar = (
    <div className="absolute -top-7 right-0 flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity z-10">
      <button onClick={e => { e.stopPropagation(); onMoveUp() }} className="bg-[#111827] text-white text-xs px-1.5 py-0.5 rounded">↑</button>
      <button onClick={e => { e.stopPropagation(); onMoveDown() }} className="bg-[#111827] text-white text-xs px-1.5 py-0.5 rounded">↓</button>
      <button onClick={e => { e.stopPropagation(); onDelete() }} className="bg-red-500 text-white text-xs px-1.5 py-0.5 rounded">×</button>
    </div>
  )

  const editStyle = "outline-none border-none bg-transparent w-full resize-none"

  let content: React.ReactNode = null

  if (block.type === "text") {
    content = (
      <div style={{ textAlign: block.align }}>
        <textarea
          className={editStyle}
          value={block.content}
          onChange={e => u("content", e.target.value)}
          onClick={e => e.stopPropagation()}
          rows={3}
          style={{ fontFamily: "inherit", fontSize: 15, lineHeight: 1.75, color: "#374151", width: "100%" }}
        />
      </div>
    )
  } else if (block.type === "heading") {
    const fs = block.level === "h3" ? 20 : 26
    content = (
      <div style={{ textAlign: block.align }}>
        <input
          className={editStyle}
          value={block.content}
          onChange={e => u("content", e.target.value)}
          onClick={e => e.stopPropagation()}
          style={{ fontFamily: "Georgia, serif", fontSize: fs, color: "#111827", fontWeight: "normal" }}
        />
      </div>
    )
  } else if (block.type === "button") {
    const bg = block.style === "accent" ? "#6366F1" : block.style === "outline" ? "transparent" : "#111827"
    const color = block.style === "accent" ? "white" : block.style === "outline" ? "#111827" : "white"
    const border = block.style === "outline" ? "2px solid #111827" : "none"
    content = (
      <div style={{ textAlign: block.align }}>
        <input
          className={editStyle}
          value={block.label}
          onChange={e => u("label", e.target.value)}
          onClick={e => e.stopPropagation()}
          style={{ display: "inline-block", background: bg, color, border, padding: "12px 28px", borderRadius: 6, fontSize: 14, fontWeight: 600, cursor: "text", textAlign: "center", minWidth: 120 }}
        />
      </div>
    )
  } else if (block.type === "image") {
    content = block.src ? (
      <div style={{ textAlign: "center" }}>
        <img src={block.src} alt={block.alt || ""} style={{ maxWidth: "100%", borderRadius: 6 }} />
        {block.caption && <p style={{ fontSize: 12, color: "#9ca3af", marginTop: 6 }}>{block.caption}</p>}
      </div>
    ) : (
      <div
        className="border-2 border-dashed border-gray-200 rounded-lg p-8 text-center cursor-pointer"
        onClick={e => { e.stopPropagation(); onSelect() }}
      >
        <Image className="w-8 h-8 text-gray-300 mx-auto mb-2" />
        <p className="text-sm text-gray-400">Click to add image URL in properties panel →</p>
      </div>
    )
  } else if (block.type === "quote") {
    content = (
      <div style={{ borderLeft: "3px solid #6366F1", paddingLeft: 20 }}>
        <textarea
          className={editStyle}
          value={block.content}
          onChange={e => u("content", e.target.value)}
          onClick={e => e.stopPropagation()}
          rows={2}
          style={{ fontFamily: "Georgia, serif", fontStyle: "italic", fontSize: 16, color: "#4b5563", width: "100%" }}
        />
        <input
          className={editStyle}
          value={block.author || ""}
          onChange={e => u("author", e.target.value)}
          onClick={e => e.stopPropagation()}
          placeholder="— Attribution"
          style={{ fontSize: 12, color: "#9ca3af", marginTop: 4 }}
        />
      </div>
    )
  } else if (block.type === "divider") {
    content = <hr style={{ border: "none", borderTop: "1px solid #E4E7EE", margin: "8px 0" }} />
  } else if (block.type === "spacer") {
    content = <div style={{ height: block.height || 20, background: "rgba(0,0,0,0.03)", borderRadius: 4, display: "flex", alignItems: "center", justifyContent: "center" }}>
      <span style={{ fontSize: 11, color: "#d1d5db" }}>{block.height || 20}px space</span>
    </div>
  } else if (block.type === "columns") {
    content = (
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 20 }}>
        <textarea
          className={editStyle}
          value={block.left}
          onChange={e => u("left", e.target.value)}
          onClick={e => e.stopPropagation()}
          rows={3}
          style={{ fontSize: 14, lineHeight: 1.7, color: "#374151", borderRight: "1px dashed #e5e7eb", paddingRight: 12 }}
        />
        <textarea
          className={editStyle}
          value={block.right}
          onChange={e => u("right", e.target.value)}
          onClick={e => e.stopPropagation()}
          rows={3}
          style={{ fontSize: 14, lineHeight: 1.7, color: "#374151" }}
        />
      </div>
    )
  } else if (block.type === "embed") {
    const ytId = extractYouTubeId(block.url || "")
    content = ytId ? (
      <div style={{ textAlign: "center" }}>
        <div style={{ position: "relative", paddingBottom: "56.25%", height: 0, overflow: "hidden", borderRadius: 6, background: "#000" }}>
          <img src={`https://img.youtube.com/vi/${ytId}/hqdefault.jpg`} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover", borderRadius: 6 }} alt={block.caption || "Video"} />
          <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center" }}>
            <div style={{ width: 48, height: 48, background: "rgba(0,0,0,0.72)", borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center" }}>
              <span style={{ color: "white", fontSize: 18, marginLeft: 4 }}>▶</span>
            </div>
          </div>
        </div>
        {block.caption && <p style={{ fontSize: 12, color: "#9ca3af", marginTop: 6 }}>{block.caption}</p>}
      </div>
    ) : (
      <div
        className="border-2 border-dashed border-gray-200 rounded-lg p-8 text-center cursor-pointer"
        onClick={e => { e.stopPropagation(); onSelect() }}
      >
        <Play className="w-8 h-8 text-gray-300 mx-auto mb-2" />
        <p className="text-sm text-gray-400">Add YouTube URL in properties panel →</p>
      </div>
    )
  }

  return (
    <div
      className={`relative group py-1 cursor-pointer ${selected ? "outline outline-2 outline-[#6366F1] outline-offset-2 rounded" : ""}`}
      onClick={onSelect}
    >
      {toolbar}
      {content}
    </div>
  )
}

// ─── PROPERTIES PANEL ──────────────────────────────────────────────────────

function PropertiesPanel({ block, onUpdate }: { block: Block | null; onUpdate: (b: Block) => void }) {
  if (!block) return (
    <div className="flex flex-col items-center justify-center h-64 text-gray-400 text-sm p-6 text-center">
      <MousePointerClick className="w-8 h-8 mb-3 opacity-30" />
      Select a block to edit its properties
    </div>
  )

  const u = (field: string, val: any) => onUpdate({ ...block, [field]: val })

  const Align = () => (
    <div className="mt-1 flex gap-1">
      {(["left", "center", "right"] as const).map(a => {
        const icons = { left: AlignLeft, center: AlignCenter, right: AlignRight }
        const Icon = icons[a]
        return (
          <button key={a}
            onClick={() => u("align", a)}
            className={`flex-1 py-1.5 rounded border text-xs ${block.align === a ? "bg-[#111827] border-[#111827] text-white" : "border-gray-200 text-gray-500 hover:border-gray-300"}`}>
            <Icon className="w-3.5 h-3.5 mx-auto" />
          </button>
        )
      })}
    </div>
  )

  return (
    <div className="p-4 space-y-4 text-sm">
      <div className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-3">
        {block.type.toUpperCase()} PROPERTIES
      </div>

      {(block.type === "text" || block.type === "heading") && (
        <>
          <div>
            <label className="block text-xs text-gray-500 mb-1 font-medium">Alignment</label>
            <Align />
          </div>
          {block.type === "heading" && (
            <div>
              <label className="block text-xs text-gray-500 mb-1 font-medium">Level</label>
              <select className="w-full border border-gray-200 rounded-md px-2 py-1.5 text-sm"
                value={block.level} onChange={e => u("level", e.target.value)}>
                <option value="h2">H2 — Section heading</option>
                <option value="h3">H3 — Subsection</option>
              </select>
            </div>
          )}
        </>
      )}

      {block.type === "button" && (
        <>
          <div>
            <label className="block text-xs text-gray-500 mb-1 font-medium">Button Label</label>
            <input className="w-full border border-gray-200 rounded-md px-2 py-1.5 text-sm"
              value={block.label || ""} onChange={e => u("label", e.target.value)} />
          </div>
          <div>
            <label className="block text-xs text-gray-500 mb-1 font-medium">Link URL</label>
            <input className="w-full border border-gray-200 rounded-md px-2 py-1.5 text-sm"
              value={block.href || ""} onChange={e => u("href", e.target.value)} placeholder="https://..." />
          </div>
          <div>
            <label className="block text-xs text-gray-500 mb-1 font-medium">Style</label>
            <select className="w-full border border-gray-200 rounded-md px-2 py-1.5 text-sm"
              value={block.style} onChange={e => u("style", e.target.value as Block["style"])}>
              <option value="primary">Navy (Primary)</option>
              <option value="accent">Accent</option>
              <option value="outline">Outline</option>
            </select>
          </div>
          <div>
            <label className="block text-xs text-gray-500 mb-1 font-medium">Alignment</label>
            <Align />
          </div>
        </>
      )}

      {block.type === "image" && (
        <>
          <div>
            <label className="block text-xs text-gray-500 mb-1 font-medium">Image URL</label>
            <input className="w-full border border-gray-200 rounded-md px-2 py-1.5 text-sm"
              value={block.src || ""} onChange={e => u("src", e.target.value)} placeholder="https://..." />
          </div>
          <div>
            <label className="block text-xs text-gray-500 mb-1 font-medium">Alt Text</label>
            <input className="w-full border border-gray-200 rounded-md px-2 py-1.5 text-sm"
              value={block.alt || ""} onChange={e => u("alt", e.target.value)} />
          </div>
          <div>
            <label className="block text-xs text-gray-500 mb-1 font-medium">Caption</label>
            <input className="w-full border border-gray-200 rounded-md px-2 py-1.5 text-sm"
              value={block.caption || ""} onChange={e => u("caption", e.target.value)} />
          </div>
        </>
      )}

      {block.type === "quote" && (
        <div>
          <label className="block text-xs text-gray-500 mb-1 font-medium">Attribution</label>
          <input className="w-full border border-gray-200 rounded-md px-2 py-1.5 text-sm"
            value={block.author || ""} onChange={e => u("author", e.target.value)} />
        </div>
      )}

      {block.type === "spacer" && (
        <div>
          <label className="block text-xs text-gray-500 mb-1 font-medium">Height (px)</label>
          <input type="number" className="w-full border border-gray-200 rounded-md px-2 py-1.5 text-sm"
            value={block.height || 20} onChange={e => u("height", parseInt(e.target.value))} min={4} max={120} />
        </div>
      )}

      {block.type === "embed" && (
        <>
          <div>
            <label className="block text-xs text-gray-500 mb-1 font-medium">YouTube URL</label>
            <input className="w-full border border-gray-200 rounded-md px-2 py-1.5 text-sm"
              value={block.url || ""} onChange={e => u("url", e.target.value)} placeholder="https://youtube.com/watch?v=..." />
            <p className="text-[10px] text-gray-400 mt-1">Paste any YouTube link — it renders as a clickable thumbnail in the email.</p>
          </div>
          <div>
            <label className="block text-xs text-gray-500 mb-1 font-medium">Caption</label>
            <input className="w-full border border-gray-200 rounded-md px-2 py-1.5 text-sm"
              value={block.caption || ""} onChange={e => u("caption", e.target.value)} placeholder="Optional caption..." />
          </div>
        </>
      )}
    </div>
  )
}

// ─── EMAIL EDITOR ──────────────────────────────────────────────────────────

function EmailEditor({
  broadcast,
  onSave,
  onBack,
  knownTags = [],
}: {
  broadcast: Broadcast | null
  onSave: (data: { subject: string; subjectB: string; previewText: string; blocks: Block[]; segment: string }) => Promise<Broadcast>
  onBack: () => void
  knownTags?: string[]
}) {
  const [subject, setSubject]     = useState(broadcast?.subject || "")
  const [subjectB, setSubjectB]   = useState(broadcast?.subject_b || "")
  const [abEnabled, setAbEnabled] = useState(!!(broadcast?.subject_b))
  const [previewText, setPreview] = useState(broadcast?.preview_text || "")
  const [segment, setSegment]     = useState(broadcast?.segment || "all")
  const [blocks, setBlocks]       = useState<Block[]>(broadcast?.blocks || [])
  const [selected, setSelected]   = useState<string | null>(null)
  const [preview, setPreview2]    = useState(false)
  const [saving, setSaving]       = useState(false)
  const [sending, setSending]     = useState(false)
  const [showSendModal, setShowSendModal] = useState(false)
  const [showTestModal, setShowTestModal] = useState(false)
  const [testEmail, setTestEmail]         = useState("")
  const [sendingTest, setSendingTest]     = useState(false)
  const [sendMode, setSendMode]           = useState<"now" | "later">("now")
  const [scheduledAt, setScheduledAt]     = useState("")

  const selectedBlock = blocks.find(b => b.id === selected) ?? null

  const addBlock = (type: Block["type"]) => {
    const b = newBlock(type)
    setBlocks(prev => [...prev, b])
    setSelected(b.id)
  }
  const delBlock = (id: string) => { setBlocks(prev => prev.filter(b => b.id !== id)); setSelected(null) }
  const updBlock = (id: string, updated: Block) => setBlocks(prev => prev.map(b => b.id === id ? updated : b))
  const moveUp = (id: string) => setBlocks(prev => { const i = prev.findIndex(b => b.id === id); if (!i) return prev; const a = [...prev]; [a[i-1], a[i]] = [a[i], a[i-1]]; return a })
  const moveDown = (id: string) => setBlocks(prev => { const i = prev.findIndex(b => b.id === id); if (i >= prev.length-1) return prev; const a = [...prev]; [a[i], a[i+1]] = [a[i+1], a[i]]; return a })

  const handleSave = async () => {
    if (!subject.trim()) { toast.error("Subject line required"); return }
    setSaving(true)
    const isNew = !broadcast?.id
    try {
      await onSave({ subject, subjectB: abEnabled ? subjectB : "", previewText, blocks, segment })
      if (isNew) {
        toast.success("Draft saved — view in Broadcasts")
        onBack()
      } else {
        toast.success("Saved")
      }
    }
    catch { toast.error("Save failed") }
    finally { setSaving(false) }
  }

  const handleSendTest = async () => {
    if (!testEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(testEmail)) {
      toast.error("Valid test email required"); return
    }
    setSendingTest(true)
    try {
      const res = await fetch("/api/admin/newsletter/broadcasts/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subject, preview_text: previewText, blocks, test_email: testEmail }),
      })
      const data = await res.json().catch(() => ({ error: `Server error (${res.status})` }))
      if (!res.ok) throw new Error(data.error || `Server error (${res.status})`)
      toast.success(`Test sent to ${testEmail}`)
      setShowTestModal(false)
    } catch (err: any) {
      toast.error(err.message || "Failed to send test email")
    } finally {
      setSendingTest(false)
    }
  }

  const handleSend = async () => {
    setSending(true)
    setShowSendModal(false)
    try {
      const saved = await onSave({ subject, subjectB: abEnabled ? subjectB : "", previewText, blocks, segment })
      const id = broadcast?.id || saved?.id
      if (!id) { toast.error("Failed to save broadcast"); setSending(false); return }
      const res = await fetch(`/api/admin/newsletter/broadcasts/${id}/send`, { method: "POST" })
      const data = await res.json().catch(() => ({ error: `Server error (${res.status})` }))
      if (!res.ok) throw new Error(data.error || `Server error (${res.status})`)
      toast.success(`Sending to ${data.total} subscribers — check broadcasts list for progress`)
      onBack()
    } catch (err: any) {
      toast.error(err.message)
    } finally {
      setSending(false)
    }
  }

  const handleSchedule = async () => {
    if (!scheduledAt) { toast.error("Pick a date and time to schedule"); return }
    const scheduled = new Date(scheduledAt)
    if (scheduled <= new Date()) { toast.error("Scheduled time must be in the future"); return }
    setSending(true)
    setShowSendModal(false)
    try {
      const saved = await onSave({ subject, subjectB: abEnabled ? subjectB : "", previewText, blocks, segment })
      const id = broadcast?.id || saved?.id
      if (!id) { toast.error("Failed to save broadcast"); setSending(false); return }
      const res = await fetch(`/api/admin/newsletter/broadcasts/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "scheduled", scheduled_at: scheduled.toISOString() }),
      })
      const data = await res.json().catch(() => ({ error: `Server error (${res.status})` }))
      if (!res.ok) throw new Error(data.error || `Server error (${res.status})`)
      toast.success(`Scheduled for ${scheduled.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}`)
      onBack()
    } catch (err: any) {
      toast.error(err.message)
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="flex flex-col h-full">
      {/* Top bar */}
      <div className="flex items-center gap-3 px-4 py-3 bg-white border-b border-gray-200 flex-shrink-0">
        <button onClick={onBack} className="flex items-center gap-1 text-sm text-gray-500 hover:text-gray-700">
          <ArrowLeft className="w-4 h-4" /> Back
        </button>
        <div className="flex-1">
          <div className="flex items-center gap-2">
            <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${abEnabled ? "bg-[#6366F1] text-white" : "bg-gray-100 text-gray-400"}`}>A</span>
            <input
              className="flex-1 text-lg font-semibold text-[#111827] border-none outline-none placeholder-gray-300"
              value={subject}
              onChange={e => setSubject(e.target.value)}
              placeholder="Email subject line..."
            />
            <button
              className={`text-[10px] px-2 py-1 rounded border transition-colors ${abEnabled ? "border-[#6366F1] text-[#6366F1] bg-indigo-50" : "border-gray-200 text-gray-400 hover:border-gray-400"}`}
              onClick={() => setAbEnabled(v => !v)}
              title="Toggle A/B subject test"
            >
              A/B
            </button>
          </div>
          {abEnabled && (
            <div className="flex items-center gap-2 mt-1">
              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-[#111827] text-white">B</span>
              <input
                className="flex-1 text-sm font-medium text-[#111827] border-none outline-none placeholder-gray-300"
                value={subjectB}
                onChange={e => setSubjectB(e.target.value)}
                placeholder="Alternate subject (sent to 50% of subscribers)..."
              />
            </div>
          )}
          <div className="flex items-center gap-1 mt-0.5">
            <input
              className="flex-1 text-xs text-gray-400 border-none outline-none"
              value={previewText}
              onChange={e => setPreview(e.target.value)}
              placeholder="Preview text (shown in inbox below subject)..."
            />
            <select
              className="text-[10px] text-blue-600 bg-blue-50 border border-blue-200 rounded px-1 py-0.5 cursor-pointer"
              value=""
              onChange={e => {
                if (!e.target.value) return
                setSubject(prev => prev + e.target.value)
                e.target.value = ""
                toast.success("Variable added to subject")
              }}
            >
              <option value="">+ Variable</option>
              <option value="{{name}}">{"{{name}}"}</option>
              <option value="{{first_name}}">{"{{first_name}}"}</option>
            </select>
          </div>
        </div>
        <select
          value={segment}
          onChange={e => setSegment(e.target.value)}
          className="text-sm border border-gray-200 rounded-md px-2 py-1.5 text-gray-600"
        >
          <option value="all">All Subscribers</option>
          <option value="high_engagement">High Engagement</option>
          {knownTags.map(tag => (
            <option key={tag} value={`tag:${tag}`}>Tag: {tag}</option>
          ))}
        </select>
        <button
          onClick={() => setPreview2(!preview)}
          className={`flex items-center gap-1.5 text-sm px-3 py-1.5 rounded-md border ${preview ? "bg-gray-100 border-gray-300" : "border-gray-200 text-gray-600"}`}
        >
          <Eye className="w-4 h-4" />{preview ? "Edit" : "Preview"}
        </button>
        <button
          onClick={handleSave}
          disabled={saving}
          className="flex items-center gap-1.5 text-sm px-3 py-1.5 rounded-md border border-gray-200 text-gray-700 hover:bg-gray-50"
        >
          {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : "Save Draft"}
        </button>
        <button
          onClick={async () => {
            const name = prompt("Template name:", subject || "Untitled Template")
            if (!name?.trim()) return
            try {
              const res = await fetch("/api/admin/newsletter/templates", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ name, category: "newsletter", blocks }),
              })
              if (!res.ok) { const d = await res.json(); toast.error(d.error || "Failed"); return }
              toast.success(`Saved as template "${name}"`)
            } catch { toast.error("Failed to save template") }
          }}
          className="flex items-center gap-1.5 text-sm px-3 py-1.5 rounded-md border border-gray-200 text-gray-700 hover:bg-gray-50"
        >
          <LayoutTemplate className="w-4 h-4" /> Save as Template
        </button>
        <button
          onClick={() => setShowTestModal(true)}
          className="flex items-center gap-1.5 text-sm px-3 py-1.5 rounded-md border border-gray-200 text-gray-700 hover:bg-gray-50"
        >
          <Mail className="w-4 h-4" /> Send Test
        </button>
        <button
          onClick={() => {
            if (!broadcast?.id) { toast.error("Save the draft first"); return }
            setShowSendModal(true)
          }}
          disabled={sending || !broadcast?.id}
          className="flex items-center gap-1.5 text-sm px-4 py-1.5 rounded-md bg-[#6366F1] text-white font-semibold hover:bg-[#4F46E5] disabled:opacity-50"
        >
          {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <><Send className="w-4 h-4" />Send →</>}
        </button>
      </div>

      {preview ? (
        <div className="flex-1 overflow-y-auto bg-gray-100 p-8 flex justify-center">
          <div style={{ width: 600, maxWidth: "100%" }}>
            <PreviewHeader />
            <div style={{ background: "white", padding: "36px 40px" }}>
              {blocks.map(block => {
                if (block.type === "text") return <p key={block.id} style={{ fontSize: 15, lineHeight: 1.75, color: "#374151", marginBottom: 16, textAlign: block.align }}>{block.content}</p>
                if (block.type === "heading") return block.level === "h3"
                  ? <h3 key={block.id} style={{ fontFamily: "Georgia", fontSize: 20, color: "#111827", fontWeight: "normal", marginBottom: 12, textAlign: block.align }}>{block.content}</h3>
                  : <h2 key={block.id} style={{ fontFamily: "Georgia", fontSize: 26, color: "#111827", fontWeight: "normal", marginBottom: 14, textAlign: block.align }}>{block.content}</h2>
                if (block.type === "button") return (
                  <div key={block.id} style={{ textAlign: block.align, marginBottom: 20 }}>
                    <span style={{ display: "inline-block", background: block.style === "accent" ? "#6366F1" : "#111827", color: block.style === "accent" ? "white" : "white", padding: "12px 28px", borderRadius: 6, fontSize: 14, fontWeight: 600 }}>{block.label}</span>
                  </div>
                )
                if (block.type === "divider") return <hr key={block.id} style={{ border: "none", borderTop: "1px solid #E4E7EE", margin: "16px 0" }} />
                if (block.type === "spacer") return <div key={block.id} style={{ height: block.height }} />
                if (block.type === "quote") return (
                  <div key={block.id} style={{ borderLeft: "3px solid #6366F1", paddingLeft: 18, margin: "16px 0" }}>
                    <p style={{ fontStyle: "italic", fontSize: 16, color: "#4b5563", lineHeight: 1.65 }}>{block.content}</p>
                    {block.author && <p style={{ fontSize: 12, color: "#9ca3af", marginTop: 4 }}>— {block.author}</p>}
                  </div>
                )
                if (block.type === "image" && block.src) return (
                  <div key={block.id} style={{ textAlign: "center", marginBottom: 16 }}>
                    <img src={block.src} alt={block.alt} style={{ maxWidth: "100%", borderRadius: 6 }} />
                    {block.caption && <p style={{ fontSize: 12, color: "#9ca3af", marginTop: 6 }}>{block.caption}</p>}
                  </div>
                )
                if (block.type === "columns") return (
                  <div key={block.id} style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 20, marginBottom: 16 }}>
                    <p style={{ fontSize: 14, lineHeight: 1.7, color: "#374151" }}>{block.left}</p>
                    <p style={{ fontSize: 14, lineHeight: 1.7, color: "#374151" }}>{block.right}</p>
                  </div>
                )
                if (block.type === "embed") {
                  const ytId = extractYouTubeId(block.url || "")
                  return ytId ? (
                    <div key={block.id} style={{ textAlign: "center", marginBottom: 16 }}>
                      <a href={`https://www.youtube.com/watch?v=${ytId}`} target="_blank" rel="noreferrer" style={{ display: "block", position: "relative", paddingBottom: "56.25%", height: 0, overflow: "hidden", borderRadius: 6, background: "#000" }}>
                        <img src={`https://img.youtube.com/vi/${ytId}/hqdefault.jpg`} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }} alt={block.caption || "Watch video"} />
                        <span style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center" }}>
                          <span style={{ width: 56, height: 56, background: "rgba(0,0,0,0.72)", borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center" }}>
                            <span style={{ color: "white", fontSize: 22, marginLeft: 5 }}>▶</span>
                          </span>
                        </span>
                      </a>
                      {block.caption && <p style={{ fontSize: 12, color: "#9ca3af", marginTop: 6 }}>{block.caption}</p>}
                    </div>
                  ) : null
                }
                return null
              })}
            </div>
            <PreviewFooter />
          </div>
        </div>
      ) : (
        <div className="flex flex-1 overflow-hidden">
          {/* Left: Block palette */}
          <div className="w-52 border-r border-gray-200 overflow-y-auto flex-shrink-0 bg-white">
            <div className="p-3 border-b border-gray-100">
              <p className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-2">Add Blocks</p>
              <div className="grid grid-cols-2 gap-1.5">
                {BLOCK_DEFS.map(({ type, Icon, label }) => (
                  <button
                    key={type}
                    onClick={() => addBlock(type as Block["type"])}
                    className="flex flex-col items-center gap-1 p-2 rounded-lg border border-gray-100 hover:border-[#111827] hover:bg-[rgba(12,35,64,0.03)] transition-all text-center"
                  >
                    <Icon className="w-4 h-4 text-gray-400" />
                    <span className="text-xs text-gray-500">{label}</span>
                  </button>
                ))}
              </div>
            </div>
            <div className="p-3 border-b border-gray-100">
              <p className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-2">Variables</p>
              <div className="flex flex-wrap gap-1">
                {[
                  { tag: "{{name}}", desc: "Subscriber name" },
                  { tag: "{{first_name}}", desc: "First name" },
                  { tag: "{{email}}", desc: "Subscriber email" },
                ].map(({ tag, desc }) => (
                  <button
                    key={tag}
                    title={selectedBlock ? `Insert ${desc} into selected block` : `Copy ${desc}`}
                    onClick={() => {
                      if (selectedBlock) {
                        const field =
                          selectedBlock.type === "button" ? "label" :
                          selectedBlock.type === "columns" ? "left" :
                          "content"
                        const current = (selectedBlock as any)[field] || ""
                        updBlock(selectedBlock.id, { ...selectedBlock, [field]: current + tag })
                        toast.success(`Inserted ${tag}`)
                      } else {
                        navigator.clipboard.writeText(tag)
                        toast.success(`Copied ${tag}`)
                      }
                    }}
                    className="flex items-center gap-0.5 text-[10px] font-mono px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200 hover:bg-blue-100"
                  >
                    {selectedBlock ? <Plus className="w-2.5 h-2.5" /> : <Copy className="w-2.5 h-2.5" />}{tag}
                  </button>
                ))}
              </div>
              <p className="text-[10px] text-gray-400 mt-1.5">
                {selectedBlock ? "Click to insert into selected block." : "Select a block first, or click to copy."}
                {" "}Replaced per-subscriber when sent.
              </p>
            </div>
            <div className="p-3">
              <p className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-2">Blocks ({blocks.length})</p>
              {blocks.map((b, i) => (
                <div
                  key={b.id}
                  onClick={() => setSelected(b.id)}
                  className={`flex items-center gap-2 px-2 py-1.5 rounded cursor-pointer text-xs mb-0.5 ${selected === b.id ? "bg-[rgba(12,35,64,0.08)] text-[#111827] font-medium" : "text-gray-500 hover:bg-gray-50"}`}
                >
                  <span className="text-gray-300">{i + 1}</span>
                  <span className="truncate">{b.content?.slice(0, 22) || b.label || b.type}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Center: Canvas */}
          <div className="flex-1 overflow-y-auto bg-gray-100 p-8 flex justify-center">
            <div style={{ width: 600, maxWidth: "100%" }}>
            <PreviewHeader />
              <div className="bg-white" style={{ padding: "32px 40px", minHeight: 300 }}
                onClick={() => setSelected(null)}>
                {blocks.length === 0 && (
                  <div className="text-center py-16 text-gray-300">
                    <Mail className="w-10 h-10 mx-auto mb-3 opacity-40" />
                    <p className="text-sm">Click a block from the left panel to start building</p>
                  </div>
                )}
                {blocks.map(block => (
                  <BlockCanvas
                    key={block.id}
                    block={block}
                    selected={selected === block.id}
                    onSelect={() => setSelected(block.id)}
                    onDelete={() => delBlock(block.id)}
                    onMoveUp={() => moveUp(block.id)}
                    onMoveDown={() => moveDown(block.id)}
                    onUpdate={(b) => updBlock(block.id, b)}
                  />
                ))}
              </div>
            <PreviewFooter />
            </div>
          </div>

          {/* Right: Properties */}
          <div className="w-60 border-l border-gray-200 overflow-y-auto flex-shrink-0 bg-white">
            <PropertiesPanel block={selectedBlock} onUpdate={(b) => updBlock(b.id, b)} />
          </div>
        </div>
      )}

      {/* Test Email modal */}
      {showTestModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm mx-4 p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-semibold text-[#111827]">Send Test Email</h3>
              <button onClick={() => setShowTestModal(false)} className="text-gray-400 hover:text-gray-600"><X className="w-5 h-5" /></button>
            </div>
            <p className="text-sm text-gray-500 mb-4">
              Send a preview copy to verify the layout. Merge tags like{" "}
              <code className="text-xs bg-gray-100 px-1 rounded font-mono">{"{{name}}"}</code> will appear as-is.
            </p>
            <div>
              <label className="block text-xs font-medium text-gray-500 mb-1">Test Email Address</label>
              <input
                type="email"
                value={testEmail}
                onChange={e => setTestEmail(e.target.value)}
                onKeyDown={e => e.key === "Enter" && handleSendTest()}
                placeholder="you@example.com"
                className="w-full border border-gray-200 rounded-md px-3 py-2 text-sm focus:outline-none focus:border-[#111827]"
                autoFocus
              />
            </div>
            <div className="flex gap-3 mt-5">
              <button onClick={() => setShowTestModal(false)} className="flex-1 text-sm px-4 py-2 border border-gray-200 rounded-lg text-gray-600 hover:bg-gray-50">
                Cancel
              </button>
              <button
                onClick={handleSendTest}
                disabled={sendingTest}
                className="flex-1 flex items-center justify-center gap-2 text-sm px-4 py-2 bg-[#111827] text-white font-semibold rounded-lg hover:bg-[#1f2937] disabled:opacity-50"
              >
                {sendingTest ? <Loader2 className="w-4 h-4 animate-spin" /> : <><Send className="w-4 h-4" /> Send Test</>}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Send / Schedule modal */}
      {showSendModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md mx-4 p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-semibold text-[#111827]">Send or Schedule</h3>
              <button onClick={() => setShowSendModal(false)} className="text-gray-400 hover:text-gray-600"><X className="w-5 h-5" /></button>
            </div>

            {/* Readiness check */}
            <div className={`flex items-start gap-3 p-3 rounded-lg mb-4 ${subject.trim() && blocks.length > 0 ? "bg-green-50 border border-green-200" : "bg-amber-50 border border-amber-200"}`}>
              {subject.trim() && blocks.length > 0
                ? <><div className="w-4 h-4 rounded-full bg-green-500 flex-shrink-0 mt-0.5 flex items-center justify-center"><span className="text-white text-[9px] font-bold">✓</span></div><div><p className="text-sm font-medium text-green-800">Email looks good</p><p className="text-xs text-green-600 mt-0.5">Subject, content and segment are all set.</p></div></>
                : <><div className="w-4 h-4 rounded-full bg-amber-500 flex-shrink-0 mt-0.5" /><div><p className="text-sm font-medium text-amber-800">Check before sending</p><p className="text-xs text-amber-600 mt-0.5">{!subject.trim() ? "Subject line is empty. " : ""}{blocks.length === 0 ? "No content blocks added." : ""}</p></div></>
              }
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-gray-500 mb-1">Segment</label>
                <select
                  value={segment}
                  onChange={e => setSegment(e.target.value)}
                  className="w-full border border-gray-200 rounded-md px-3 py-2 text-sm"
                >
                  <option value="all">All Active Subscribers</option>
                  <option value="high_engagement">High Engagement (5+ opens)</option>
                  <option value="inactive_90d">Inactive 90+ Days (win-back)</option>
                  {knownTags.length > 0 && (
                    <optgroup label="── By Tag ──">
                      {knownTags.map(t => (
                        <option key={t} value={`tag:${t}`}>Tag: {t}</option>
                      ))}
                    </optgroup>
                  )}
                </select>
                <p className="text-[10px] text-gray-400 mt-0.5">For custom tags type tag:tagname directly</p>
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-500 mb-1">Send Time</label>
                <div className="flex gap-2 mb-2">
                  {(["now", "later"] as const).map(m => (
                    <button
                      key={m}
                      onClick={() => setSendMode(m)}
                      className={`flex-1 py-2 rounded-md border text-sm font-medium transition-colors ${sendMode === m ? "bg-[#111827] border-[#111827] text-white" : "border-gray-200 text-gray-600 hover:border-gray-300"}`}
                    >
                      {m === "now" ? "Send Now" : "Schedule"}
                    </button>
                  ))}
                </div>
                {sendMode === "later" && (
                  <input
                    type="datetime-local"
                    value={scheduledAt}
                    onChange={e => setScheduledAt(e.target.value)}
                    min={new Date(Date.now() + 5 * 60000).toISOString().slice(0, 16)}
                    className="w-full border border-gray-200 rounded-md px-3 py-2 text-sm focus:outline-none focus:border-[#111827]"
                  />
                )}
                <p className="text-xs text-gray-400 mt-1">
                  {sendMode === "now" ? "Processes immediately via your active email provider." : "Scheduled emails are processed every 5 minutes by a cron job."}
                </p>
              </div>
            </div>

            <div className="flex gap-3 mt-5">
              <button onClick={() => setShowSendModal(false)} className="flex-1 text-sm px-4 py-2 border border-gray-200 rounded-lg text-gray-600 hover:bg-gray-50">
                Cancel
              </button>
              <button
                onClick={sendMode === "now" ? handleSend : handleSchedule}
                disabled={sending || (sendMode === "later" && !scheduledAt)}
                className="flex-1 flex items-center justify-center gap-2 text-sm px-4 py-2 bg-[#6366F1] text-white font-semibold rounded-lg hover:bg-[#4F46E5] disabled:opacity-50"
              >
                {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : sendMode === "now" ? <><Send className="w-4 h-4" /> Send Now</> : <><Clock className="w-4 h-4" /> Schedule</>}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

// ─── WORKFLOW EDITOR ───────────────────────────────────────────────────────

function WorkflowEditor({
  workflow,
  onBack,
  onSave,
  onDelete,
}: {
  workflow: Workflow
  onBack: () => void
  onSave: (data: { name: string; description: string; trigger: string; trigger_config: Record<string, string> | null; steps: WorkflowStep[] }) => Promise<void>
  onDelete: () => Promise<void>
}) {
  const [wfName, setWfName]             = useState(workflow.name)
  const [wfDesc, setWfDesc]             = useState(workflow.description || "")
  const [trigger, setTrigger]           = useState(workflow.trigger)
  const [triggerTag, setTriggerTag]     = useState(workflow.trigger_config?.tag || workflow.trigger_config?.event || "")
  const [steps, setSteps]               = useState<WorkflowStep[]>(workflow.steps || [])
  const [selectedStepId, setSelectedStepId] = useState<string | null>(steps[0]?.id || null)
  const [saving, setSaving]             = useState(false)
  const [deleting, setDeleting]         = useState(false)
  const [selectedBlock, setSelectedBlock] = useState<string | null>(null)
  const [wfTemplates, setWfTemplates]   = useState<{ id: number; name: string; category: string }[]>([])
  const [loadingWfTpl, setLoadingWfTpl] = useState(false)

  const selectedStep    = steps.find(s => s.id === selectedStepId) ?? null
  const stepBlocks: Block[] = selectedStep?.type === "send_email" ? (selectedStep.blocks || []) : []
  const selectedBlockObj = stepBlocks.find(b => b.id === selectedBlock) ?? null

  // Load templates for template picker
  useEffect(() => {
    setLoadingWfTpl(true)
    fetch("/api/admin/newsletter/templates")
      .then(r => r.json())
      .then(d => setWfTemplates((d.templates || []).map((t: any) => ({ id: t.id, name: t.name, category: t.category }))))
      .catch(() => {})
      .finally(() => setLoadingWfTpl(false))
  }, [])

  const applyTemplate = async (templateId: number) => {
    if (!selectedStep || selectedStep.type !== "send_email") return
    try {
      const res = await fetch(`/api/admin/newsletter/templates/${templateId}`)
      if (!res.ok) { toast.error("Failed to load template"); return }
      const { template } = await res.json()
      const blocks: Block[] = template.blocks || []
      updateStepBlocks(selectedStep.id, blocks)
      if (template.name) updateStep(selectedStep.id, { subject: template.name })
      toast.success(`Template "${template.name}" applied`)
    } catch { toast.error("Failed to apply template") }
  }

  const updateStep = (id: string, patch: Partial<WorkflowStep>) =>
    setSteps(prev => prev.map(s => s.id === id ? { ...s, ...patch } : s))

  const updateStepBlocks = (id: string, blocks: Block[]) =>
    setSteps(prev => prev.map(s => s.id === id ? { ...s, blocks } : s))

  const addStep = (type: "send_email" | "wait" | "tag" | "untag") => {
    const id = `s-${Date.now()}`
    let step: WorkflowStep
    if (type === "send_email") step = { id, type, subject: "New Email", preview_text: "", blocks: [] }
    else if (type === "wait") step = { id, type, delay_minutes: 1440, label: "Wait 1 day" }
    else step = { id, type, tag: "" }
    setSteps(prev => [...prev, step])
    setSelectedStepId(id)
    setSelectedBlock(null)
  }

  const deleteStep = (id: string) => {
    setSteps(prev => {
      const next = prev.filter(s => s.id !== id)
      if (selectedStepId === id) setSelectedStepId(next[0]?.id || null)
      return next
    })
  }

  const moveStep = (id: string, dir: -1 | 1) => {
    setSteps(prev => {
      const i = prev.findIndex(s => s.id === id)
      if (i + dir < 0 || i + dir >= prev.length) return prev
      const a = [...prev]; [a[i], a[i + dir]] = [a[i + dir], a[i]]
      return a
    })
  }

  const addBlock  = (type: Block["type"]) => { if (!selectedStep || selectedStep.type !== "send_email") return; const b = newBlock(type); updateStepBlocks(selectedStep.id, [...stepBlocks, b]); setSelectedBlock(b.id) }
  const delBlock  = (id: string) => { if (!selectedStep || selectedStep.type !== "send_email") return; updateStepBlocks(selectedStep.id, stepBlocks.filter(b => b.id !== id)); setSelectedBlock(null) }
  const updBlock  = (id: string, updated: Block) => { if (!selectedStep || selectedStep.type !== "send_email") return; updateStepBlocks(selectedStep.id, stepBlocks.map(b => b.id === id ? updated : b)) }
  const moveBlockUp   = (id: string) => { if (!selectedStep || selectedStep.type !== "send_email") return; const i = stepBlocks.findIndex(b => b.id === id); if (i <= 0) return; const a = [...stepBlocks]; [a[i-1], a[i]] = [a[i], a[i-1]]; updateStepBlocks(selectedStep.id, a) }
  const moveBlockDown = (id: string) => { if (!selectedStep || selectedStep.type !== "send_email") return; const i = stepBlocks.findIndex(b => b.id === id); if (i >= stepBlocks.length-1) return; const a = [...stepBlocks]; [a[i], a[i+1]] = [a[i+1], a[i]]; updateStepBlocks(selectedStep.id, a) }

  const fmtDelay = (m: number) => {
    if (m >= 10080) return `${Math.round(m / 10080)}w`
    if (m >= 1440)  return `${Math.round(m / 1440)}d`
    if (m >= 60)    return `${Math.round(m / 60)}h`
    return `${m}m`
  }

  const handleSave = async () => {
    if (!wfName.trim()) { toast.error("Workflow name required"); return }
    if (trigger === "tag_added" && !triggerTag.trim()) { toast.error("Tag is required for tag_added trigger"); return }
    if (trigger === "event" && !triggerTag.trim()) { toast.error("Event name is required for the event trigger"); return }
    if (steps.length === 0) { toast.error("Add at least one step"); return }
    for (const s of steps) {
      if (s.type === "send_email" && !s.subject?.trim()) { toast.error("Every email step needs a subject"); return }
      if (s.type === "wait" && (!s.delay_minutes || s.delay_minutes < 1)) { toast.error("Wait steps need a delay ≥ 1 minute"); return }
      if ((s.type === "tag" || s.type === "untag") && !s.tag?.trim()) { toast.error(`${s.type === "tag" ? "Tag" : "Untag"} steps need a tag name`); return }
    }
    setSaving(true)
    const triggerConfig: Record<string, string> | null = trigger === "tag_added" ? { tag: triggerTag.trim() } : trigger === "event" ? { event: triggerTag.trim() } : null
    try { await onSave({ name: wfName, description: wfDesc, trigger, trigger_config: triggerConfig, steps }); toast.success("Workflow saved") }
    catch { toast.error("Save failed") }
    finally { setSaving(false) }
  }

  const handleDelete = async () => {
    if (!confirm(`Delete "${wfName}"? This cannot be undone.`)) return
    setDeleting(true)
    try { await onDelete() }
    catch { toast.error("Delete failed"); setDeleting(false) }
  }

  return (
    <div className="flex flex-col h-full">
      {/* Top bar */}
      <div className="flex items-center gap-3 px-4 py-3 bg-white border-b border-gray-200 flex-shrink-0">
        <button onClick={onBack} className="flex items-center gap-1 text-sm text-gray-500 hover:text-gray-700">
          <ArrowLeft className="w-4 h-4" /> Back
        </button>
        <div className="flex-1 min-w-0">
          <input
            className="w-full text-lg font-semibold text-[#111827] border-none outline-none placeholder-gray-300"
            value={wfName}
            onChange={e => setWfName(e.target.value)}
            placeholder="Workflow name..."
          />
          <div className="flex items-center gap-3 mt-0.5 flex-wrap">
            <select
              value={trigger}
              onChange={e => setTrigger(e.target.value)}
              className="text-xs text-gray-400 border-none outline-none bg-transparent"
            >
              <option value="subscribe">Trigger: New Subscriber</option>
              <option value="tag_added">Trigger: Tag Added</option>
              <option value="event">Trigger: API event</option>
              <option value="manual">Trigger: Manual only</option>
            </select>
            {(trigger === "tag_added" || trigger === "event") && (
              <input
                value={triggerTag}
                onChange={e => setTriggerTag(e.target.value)}
                placeholder={trigger === "event" ? "event name (e.g. post.published)" : "tag name (e.g. customer)"}
                className="text-xs border border-gray-200 rounded px-2 py-1 focus:outline-none focus:border-[#111827]"
                style={{ minWidth: 160 }}
              />
            )}
            <input
              value={wfDesc}
              onChange={e => setWfDesc(e.target.value)}
              placeholder="Optional description..."
              className="text-xs text-gray-400 border-none outline-none bg-transparent flex-1"
            />
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={handleDelete}
            disabled={deleting}
            className="flex items-center gap-1.5 text-xs text-red-500 hover:text-red-700 px-3 py-2 rounded-md border border-gray-200 hover:border-red-200 disabled:opacity-50"
          >
            <Trash2 className="w-3.5 h-3.5" /> Delete Workflow
          </button>
          <button
            onClick={handleSave}
            disabled={saving}
            className="flex items-center gap-2 bg-[#6366F1] text-white font-semibold px-4 py-2 rounded-lg text-sm hover:bg-[#4F46E5] disabled:opacity-50"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : "Save Workflow"}
          </button>
        </div>
      </div>

      {/* 3-column layout */}
      <div className="flex flex-1 overflow-hidden">
        {/* Left: Steps sidebar */}
        <div className="w-56 border-r border-gray-200 overflow-y-auto flex-shrink-0 bg-white">
          <div className="p-3 border-b border-gray-100">
            <p className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-2">Steps ({steps.length})</p>
            <div className="flex gap-1.5 flex-wrap">
              <button
                onClick={() => addStep("send_email")}
                className="flex-1 flex items-center justify-center gap-1 text-xs py-1.5 rounded border border-gray-200 hover:border-blue-300 hover:text-blue-600 text-gray-500"
              >
                <Mail className="w-3 h-3" /> Email
              </button>
              <button
                onClick={() => addStep("wait")}
                className="flex-1 flex items-center justify-center gap-1 text-xs py-1.5 rounded border border-gray-200 hover:border-amber-300 hover:text-amber-600 text-gray-500"
              >
                <Clock className="w-3 h-3" /> Wait
              </button>
              <button
                onClick={() => addStep("tag")}
                className="flex-1 flex items-center justify-center gap-1 text-xs py-1.5 rounded border border-gray-200 hover:border-green-300 hover:text-green-600 text-gray-500"
              >
                <Tag className="w-3 h-3" /> Tag
              </button>
              <button
                onClick={() => addStep("untag")}
                className="flex-1 flex items-center justify-center gap-1 text-xs py-1.5 rounded border border-gray-200 hover:border-red-300 hover:text-red-600 text-gray-500"
              >
                <X className="w-3 h-3" /> Untag
              </button>
            </div>
          </div>
          <div className="p-2 space-y-0.5">
            {steps.map((step, i) => (
              <div
                key={step.id}
                onClick={() => { setSelectedStepId(step.id); setSelectedBlock(null) }}
                className={`flex items-center gap-2 px-2 py-2 rounded-lg cursor-pointer group ${selectedStepId === step.id ? "bg-[rgba(12,35,64,0.08)]" : "hover:bg-gray-50"}`}
              >
                <div className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold flex-shrink-0 ${
                  step.type === "send_email" ? "bg-blue-100 text-blue-700" : step.type === "tag" ? "bg-green-100 text-green-700" : step.type === "untag" ? "bg-red-100 text-red-700" : "bg-amber-100 text-amber-700"
                }`}>{i + 1}</div>
                <div className="flex-1 min-w-0">
                  <p className={`text-xs font-medium truncate ${selectedStepId === step.id ? "text-[#111827]" : "text-gray-600"}`}>
                    {step.type === "send_email" ? (step.subject?.slice(0, 20) || "New Email")
                      : step.type === "tag" ? `Tag: ${step.tag || "(none)"}`
                      : step.type === "untag" ? `Untag: ${step.tag || "(none)"}`
                      : `Wait ${fmtDelay(step.delay_minutes || 1440)}`}
                  </p>
                  <p className="text-[10px] text-gray-400">{step.type === "send_email" ? "email" : step.type === "tag" ? "add tag" : step.type === "untag" ? "remove tag" : "delay"}</p>
                </div>
                <div className="flex gap-0.5 opacity-0 group-hover:opacity-100">
                  <button onClick={e => { e.stopPropagation(); moveStep(step.id, -1) }} className="text-gray-300 hover:text-gray-500 text-xs w-4 h-4 flex items-center justify-center">↑</button>
                  <button onClick={e => { e.stopPropagation(); moveStep(step.id, 1) }} className="text-gray-300 hover:text-gray-500 text-xs w-4 h-4 flex items-center justify-center">↓</button>
                  <button onClick={e => { e.stopPropagation(); deleteStep(step.id) }} className="text-gray-300 hover:text-red-400 text-xs w-4 h-4 flex items-center justify-center">×</button>
                </div>
              </div>
            ))}
            {steps.length === 0 && (
              <p className="text-xs text-gray-400 text-center py-8">No steps yet. Add above.</p>
            )}
          </div>
        </div>

        {/* Center + Right: Step editor */}
        <div className={`flex flex-1 overflow-hidden ${selectedStep?.type === "send_email" ? "bg-gray-100" : "bg-gray-50"}`}>
          {!selectedStep && (
            <div className="flex-1 flex flex-col items-center justify-center text-gray-400">
              <Zap className="w-10 h-10 opacity-20 mb-3" />
              <p className="text-sm">Select a step from the left, or add one</p>
            </div>
          )}

          {selectedStep?.type === "wait" && (
            <div className="flex-1 overflow-y-auto p-6 flex justify-center">
              <div className="w-full max-w-sm">
                <div className="bg-white rounded-xl border border-gray-200 p-6">
                  <div className="flex items-center gap-2 mb-4">
                    <Clock className="w-5 h-5 text-amber-500" />
                    <h3 className="font-semibold text-[#111827]">Wait Step</h3>
                  </div>
                  <div className="space-y-4">
                    <div>
                      <label className="block text-xs font-medium text-gray-500 mb-1">Delay (minutes)</label>
                      <input
                        type="number" min={1}
                        value={selectedStep.delay_minutes || 1440}
                        onChange={e => updateStep(selectedStep.id, { delay_minutes: parseInt(e.target.value) || 1 })}
                        className="w-full border border-gray-200 rounded-md px-3 py-2 text-sm focus:outline-none focus:border-[#111827]"
                      />
                      <div className="flex gap-1.5 mt-2 flex-wrap">
                        {[{ label: "1h", m: 60 }, { label: "6h", m: 360 }, { label: "1d", m: 1440 }, { label: "3d", m: 4320 }, { label: "7d", m: 10080 }, { label: "14d", m: 20160 }].map(p => (
                          <button
                            key={p.label}
                            onClick={() => updateStep(selectedStep.id, { delay_minutes: p.m, label: `Wait ${p.label}` })}
                            className={`text-xs px-2.5 py-1 rounded border ${(selectedStep.delay_minutes || 1440) === p.m ? "bg-amber-100 border-amber-300 text-amber-700" : "border-gray-200 text-gray-500 hover:border-gray-300"}`}
                          >{p.label}</button>
                        ))}
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-gray-500 mb-1">Label</label>
                      <input
                        value={selectedStep.label || ""}
                        onChange={e => updateStep(selectedStep.id, { label: e.target.value })}
                        placeholder="e.g. Wait 3 days"
                        className="w-full border border-gray-200 rounded-md px-3 py-2 text-sm focus:outline-none focus:border-[#111827]"
                      />
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {(selectedStep?.type === "tag" || selectedStep?.type === "untag") && (
            <div className="flex-1 overflow-y-auto p-6 flex justify-center">
              <div className="w-full max-w-sm">
                <div className="bg-white rounded-xl border border-gray-200 p-6">
                  <div className="flex items-center gap-2 mb-4">
                    <Tag className={`w-5 h-5 ${selectedStep.type === "tag" ? "text-green-500" : "text-red-500"}`} />
                    <h3 className="font-semibold text-[#111827]">{selectedStep.type === "tag" ? "Add Tag" : "Remove Tag"}</h3>
                  </div>
                  <div className="space-y-4">
                    <div>
                      <label className="block text-xs font-medium text-gray-500 mb-1">Tag Name</label>
                      <input
                        value={selectedStep.tag || ""}
                        onChange={e => updateStep(selectedStep.id, { tag: e.target.value })}
                        placeholder="e.g. engaged, vip, completed-welcome"
                        className="w-full border border-gray-200 rounded-md px-3 py-2 text-sm focus:outline-none focus:border-[#111827]"
                      />
                      <p className="text-[10px] text-gray-400 mt-1.5">
                        {selectedStep.type === "tag"
                          ? "This tag will be added to the subscriber when they reach this step."
                          : "This tag will be removed from the subscriber when they reach this step."}
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {selectedStep?.type === "send_email" && (
            <>
              {/* Block palette + list */}
              <div className="w-52 border-r border-gray-200 overflow-y-auto flex-shrink-0 bg-white">
                <div className="p-3 border-b border-gray-100">
                  <p className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-2">Add Blocks</p>
                  <div className="grid grid-cols-2 gap-1.5">
                    {BLOCK_DEFS.map(({ type, Icon, label }) => (
                      <button
                        key={type}
                        onClick={() => addBlock(type as Block["type"])}
                        className="flex flex-col items-center gap-1 p-2 rounded-lg border border-gray-100 hover:border-[#111827] hover:bg-[rgba(12,35,64,0.03)] text-center"
                      >
                        <Icon className="w-4 h-4 text-gray-400" />
                        <span className="text-xs text-gray-500">{label}</span>
                      </button>
                    ))}
                  </div>
                </div>
                {/* Template picker */}
                {wfTemplates.length > 0 && (
                  <div className="p-3 border-b border-gray-100">
                    <p className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-2">Load Template</p>
                    <select
                      className="w-full border border-gray-200 rounded-md px-2 py-1.5 text-xs focus:outline-none focus:border-[#111827] bg-white"
                      defaultValue=""
                      onChange={e => { if (e.target.value) { applyTemplate(parseInt(e.target.value)); e.target.value = "" } }}
                    >
                      <option value="" disabled>Choose template...</option>
                      {wfTemplates.map(t => (
                        <option key={t.id} value={t.id}>{t.name}</option>
                      ))}
                    </select>
                  </div>
                )}
                <div className="p-3">
                  <p className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-1">Subject</p>
                  <input
                    value={selectedStep.subject || ""}
                    onChange={e => updateStep(selectedStep.id, { subject: e.target.value })}
                    placeholder="Email subject..."
                    className="w-full border border-gray-200 rounded-md px-2 py-1.5 text-xs focus:outline-none focus:border-[#111827] mb-2"
                  />
                  <p className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-1">Preview Text</p>
                  <input
                    value={selectedStep.preview_text || ""}
                    onChange={e => updateStep(selectedStep.id, { preview_text: e.target.value })}
                    placeholder="Short summary..."
                    className="w-full border border-gray-200 rounded-md px-2 py-1.5 text-xs focus:outline-none focus:border-[#111827] mb-3"
                  />
                  <p className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-1">Blocks ({stepBlocks.length})</p>
                  {stepBlocks.map((b, i) => (
                    <div
                      key={b.id}
                      onClick={() => setSelectedBlock(b.id)}
                      className={`flex items-center gap-2 px-2 py-1.5 rounded cursor-pointer text-xs mb-0.5 ${selectedBlock === b.id ? "bg-[rgba(12,35,64,0.08)] text-[#111827] font-medium" : "text-gray-500 hover:bg-gray-50"}`}
                    >
                      <span className="text-gray-300">{i + 1}</span>
                      <span className="truncate">{b.content?.slice(0, 22) || b.label || b.type}</span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Canvas */}
              <div className="flex-1 overflow-y-auto p-8 flex justify-center">
                <div style={{ width: 560, maxWidth: "100%" }}>
                  <PreviewHeader compact />
                  <div className="bg-white" style={{ padding: "28px 40px", minHeight: 260 }} onClick={() => setSelectedBlock(null)}>
                    {stepBlocks.length === 0 && (
                      <div className="text-center py-12 text-gray-300">
                        <Mail className="w-8 h-8 mx-auto mb-2 opacity-40" />
                        <p className="text-xs">Add blocks from the left panel</p>
                      </div>
                    )}
                    {stepBlocks.map(block => (
                      <BlockCanvas
                        key={block.id}
                        block={block}
                        selected={selectedBlock === block.id}
                        onSelect={() => setSelectedBlock(block.id)}
                        onDelete={() => delBlock(block.id)}
                        onMoveUp={() => moveBlockUp(block.id)}
                        onMoveDown={() => moveBlockDown(block.id)}
                        onUpdate={b => updBlock(block.id, b)}
                      />
                    ))}
                  </div>
            <PreviewFooter />
                </div>
              </div>

              {/* Properties panel */}
              <div className="w-60 border-l border-gray-200 overflow-y-auto flex-shrink-0 bg-white">
                <PropertiesPanel block={selectedBlockObj} onUpdate={b => updBlock(b.id, b)} />
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

// ─── MAIN PAGE ─────────────────────────────────────────────────────────────

export default function NewsletterAdminPage() {
  const [view, setView]                   = useState<View>("overview")
  const [broadcasts, setBroadcasts]       = useState<Broadcast[]>([])
  const [subscribers, setSubscribers]     = useState<Subscriber[]>([])
  const [workflows, setWorkflows]         = useState<Workflow[]>([])
  const [editingBroadcast, setEditing]    = useState<Broadcast | null>(null)
  const [search, setSearch]               = useState("")
  const [subStats, setSubStats]           = useState({ total: 0, active: 0, unsubscribed: 0 })

  // Broadcast filter
  const [broadcastFilter, setBroadcastFilter] = useState<"all" | "sent" | "draft" | "scheduled">("all")

  // Selected workflow for step detail (overview expand)
  const [selectedWfId, setSelectedWfId]   = useState<number | null>(null)

  // Workflow being edited in workflow-editor view
  const [editingWorkflow, setEditingWorkflow] = useState<Workflow | null>(null)

  // Settings state
  const [settings, setSettings]           = useState<NLSettings>({ from_name: "", from_email: "", reply_to: "", welcome_workflow: "true", double_opt_in: "false", newsletter_name: "", newsletter_tagline: "", physical_address: "", site_url: "", brand_color: "#111827", accent_color: "#6366F1" })
  const [savingSettings, setSavingSettings] = useState(false)

  // Analytics state
  const [analytics, setAnalytics]         = useState<AnalyticsData | null>(null)
  const [loadingAnalytics, setLoadingAnalytics] = useState(false)

  // Templates state
  const [templates, setTemplates]         = useState<Template[]>([])
  const [loadingTemplates, setLoadingTemplates] = useState(false)

  // CSV import state
  const [showImport, setShowImport]       = useState(false)
  const [importRows, setImportRows]       = useState<{ email: string; name?: string }[]>([])
  const [importSource, setImportSource]   = useState("import")
  const [importing, setImporting]         = useState(false)
  const [importResult, setImportResult]   = useState<{ imported: number; skipped: number; failed: number } | null>(null)
  const fileInputRef                      = useRef<HTMLInputElement>(null)

  // New workflow state
  const [showNewWf, setShowNewWf]         = useState(false)
  const [newWfName, setNewWfName]         = useState("")
  const [newWfDesc, setNewWfDesc]         = useState("")
  const [newWfTrigger, setNewWfTrigger]   = useState("subscribe")
  const [newWfTagConfig, setNewWfTagConfig] = useState("")
  const [creatingWf, setCreatingWf]       = useState(false)

  // Add subscriber manually state
  const [showAddSub, setShowAddSub]       = useState(false)
  const [addSubEmail, setAddSubEmail]     = useState("")
  const [addSubName, setAddSubName]       = useState("")
  const [addingSubLoading, setAddingSubLoading] = useState(false)

  // Subscriber filter
  const [subFilter, setSubFilter]         = useState<"all" | "active" | "unsubscribed">("all")
  const [tagFilter, setTagFilter]         = useState<string>("")
  const [engagementFilter, setEngFilter]  = useState<"all" | "engaged" | "cold">("all")

  // Re-engagement
  const [reengPreview, setReengPreview]   = useState<{ cold_count: number } | null>(null)
  const [reengSubject, setReengSubject]   = useState("We miss you — still interested?")
  const [reengDays, setReengDays]         = useState("60")
  const [reengLoading, setReengLoading]   = useState(false)
  const [showReeng, setShowReeng]         = useState(false)

  const previewReeng = async () => {
    setReengLoading(true)
    try {
      const res = await fetch("/api/admin/newsletter/re-engagement", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dry_run: true, days: parseInt(reengDays) }),
      })
      const d = await res.json()
      if (!res.ok) throw new Error(d.error)
      setReengPreview(d)
    } catch (e: any) { toast.error(e.message) }
    finally { setReengLoading(false) }
  }

  const sendReeng = async () => {
    if (!reengPreview) { toast.error("Preview first"); return }
    if (!confirm(`Send re-engagement email to ${reengPreview.cold_count} cold subscribers?`)) return
    setReengLoading(true)
    try {
      const res = await fetch("/api/admin/newsletter/re-engagement", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dry_run: false, days: parseInt(reengDays), subject: reengSubject }),
      })
      const d = await res.json()
      if (!res.ok) throw new Error(d.error)
      toast.success(`Re-engagement sent to ${d.sent} subscribers`)
      setShowReeng(false)
      setReengPreview(null)
      await loadSubscribers()
    } catch (e: any) { toast.error(e.message) }
    finally { setReengLoading(false) }
  }

  // Tags tab state
  const [tags, setTags]                   = useState<{ tag: string; total_count: number; active_count: number }[]>([])
  const [loadingTags, setLoadingTags]     = useState(false)
  const [tagRenameFrom, setTagRenameFrom] = useState<string | null>(null)
  const [tagRenameTo, setTagRenameTo]     = useState("")
  const [tagSearch, setTagSearch]         = useState("")

  // Click URL breakdown modal
  const [clickDetails, setClickDetails]   = useState<{ url: string; clicks: number; unique_clicks: number }[] | null>(null)
  const [clickDetailsBid, setClickDetailsBid] = useState<number | null>(null)

  const loadBroadcasts = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/newsletter/broadcasts")
      if (res.ok) {
        const d = await res.json()
        setBroadcasts(d.broadcasts || [])
      } else {
        const d = await res.json().catch(() => ({}))
        console.error("[loadBroadcasts] API error:", res.status, d.error)
        toast.error(`Failed to load broadcasts: ${d.error || res.status}`)
      }
    } catch (err: any) {
      console.error("[loadBroadcasts] Network error:", err)
      toast.error(`Network error loading broadcasts: ${err.message}`)
    }
  }, [])

  const loadSubscribers = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/newsletter/subscribers?limit=100")
      if (res.ok) {
        const d = await res.json()
        setSubscribers(d.subscribers || [])
        if (d.stats) setSubStats(d.stats)
      } else {
        const d = await res.json().catch(() => ({}))
        toast.error(`Failed to load subscribers: ${d.error || res.status}`)
      }
    } catch (err: any) {
      toast.error(`Network error loading subscribers: ${err.message}`)
    }
  }, [])

  const loadWorkflows = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/newsletter/workflows")
      if (res.ok) {
        const d = await res.json()
        setWorkflows(d.workflows || [])
      } else {
        const d = await res.json().catch(() => ({}))
        toast.error(`Failed to load workflows: ${d.error || res.status}`)
      }
    } catch (err: any) {
      toast.error(`Network error loading workflows: ${err.message}`)
    }
  }, [])

  const loadSettings = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/newsletter/settings")
      if (res.ok) {
        const d = await res.json()
        setSettings(d)
      } else {
        const d = await res.json().catch(() => ({}))
        toast.error(`Failed to load settings: ${d.error || res.status}`)
      }
    } catch (err: any) {
      toast.error(`Network error loading settings: ${err.message}`)
    }
  }, [])

  const loadAnalytics = useCallback(async () => {
    setLoadingAnalytics(true)
    try {
      const res = await fetch("/api/admin/newsletter/analytics")
      if (res.ok) {
        const d = await res.json()
        setAnalytics(d)
      } else {
        const d = await res.json().catch(() => ({}))
        toast.error(`Failed to load analytics: ${d.error || res.status}`)
      }
    } catch (err: any) {
      toast.error(`Network error loading analytics: ${err.message}`)
    } finally {
      setLoadingAnalytics(false)
    }
  }, [])

  const loadTemplates = useCallback(async () => {
    setLoadingTemplates(true)
    try {
      const res = await fetch("/api/admin/newsletter/templates")
      if (res.ok) {
        const d = await res.json()
        setTemplates(d.templates || [])
      } else {
        const d = await res.json().catch(() => ({}))
        toast.error(`Failed to load templates: ${d.error || res.status}`)
      }
    } catch (e: any) {
      toast.error(`Network error: ${e.message}`)
    } finally {
      setLoadingTemplates(false)
    }
  }, [])

  const loadTags = useCallback(async () => {
    setLoadingTags(true)
    try {
      const res = await fetch("/api/admin/newsletter/tags")
      if (res.ok) { const d = await res.json(); setTags(d.tags || []) }
    } finally {
      setLoadingTags(false)
    }
  }, [])

  useEffect(() => {
    loadBroadcasts()
    loadSubscribers()
    loadWorkflows()
    loadSettings()
  }, [loadBroadcasts, loadSubscribers, loadWorkflows, loadSettings])

  // Load analytics when switching to analytics tab
  useEffect(() => {
    if (view === "analytics" && !analytics) loadAnalytics()
  }, [view, analytics, loadAnalytics])

  // Load templates when switching to templates tab
  useEffect(() => {
    if (view === "templates" && templates.length === 0) loadTemplates()
  }, [view, templates.length, loadTemplates])

  // Load tags when switching to tags tab
  useEffect(() => {
    if (view === "tags") loadTags()
  }, [view, loadTags])

  const saveBroadcast = async (data: { subject: string; subjectB: string; previewText: string; blocks: Block[]; segment: string }): Promise<Broadcast> => {
    const method  = editingBroadcast?.id ? "PATCH" : "POST"
    const url     = editingBroadcast?.id
      ? `/api/admin/newsletter/broadcasts/${editingBroadcast.id}`
      : "/api/admin/newsletter/broadcasts"
    const res = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ subject: data.subject, subject_b: data.subjectB || null, preview_text: data.previewText, blocks: data.blocks, segment: data.segment }),
    })
    const d = await res.json().catch(() => ({ error: `Server error (${res.status})` }))
    if (!res.ok) throw new Error(d.error || `Server error (${res.status})`)
    if (!editingBroadcast?.id) {
      setEditing(d.broadcast)
    }
    await loadBroadcasts()
    return d.broadcast
  }

  const deleteBroadcast = async (id: number) => {
    if (!confirm("Delete this broadcast?")) return
    await fetch(`/api/admin/newsletter/broadcasts/${id}`, { method: "DELETE" })
    await loadBroadcasts()
    toast.success("Deleted")
  }

  const deleteSubscriber = async (id: number, email: string) => {
    if (!confirm(`Delete subscriber ${email}?`)) return
    await fetch("/api/admin/newsletter/subscribers", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids: [id] }),
    })
    await loadSubscribers()
    toast.success("Subscriber deleted")
  }

  const toggleWorkflow = async (wf: Workflow) => {
    const newStatus = wf.status === "active" ? "paused" : "active"
    await fetch(`/api/admin/newsletter/workflows/${wf.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: newStatus }),
    })
    await loadWorkflows()
  }

  const saveWorkflow = async (data: { name: string; description: string; trigger: string; trigger_config: Record<string, string> | null; steps: WorkflowStep[] }) => {
    if (!editingWorkflow) return
    const res = await fetch(`/api/admin/newsletter/workflows/${editingWorkflow.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    })
    if (!res.ok) {
      const d = await res.json().catch(() => ({ error: `Server error (${res.status})` }))
      throw new Error(d.error || `Server error (${res.status})`)
    }
    await loadWorkflows()
  }

  const deleteWorkflow = async () => {
    if (!editingWorkflow) return
    await fetch(`/api/admin/newsletter/workflows/${editingWorkflow.id}`, { method: "DELETE" })
    await loadWorkflows()
    setView("workflows")
    setEditingWorkflow(null)
  }

  const handleSaveSettings = async () => {
    setSavingSettings(true)
    try {
      const res = await fetch("/api/admin/newsletter/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(settings),
      })
      if (!res.ok) throw new Error()
      toast.success("Settings saved")
    } catch {
      toast.error("Failed to save settings")
    } finally {
      setSavingSettings(false)
    }
  }

  const handleToggleAutomation = async (key: "welcome_workflow" | "double_opt_in") => {
    const newVal = settings[key] === "true" ? "false" : "true"
    const updated = { ...settings, [key]: newVal }
    setSettings(updated)
    try {
      const res = await fetch("/api/admin/newsletter/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ [key]: newVal }),
      })
      if (!res.ok) throw new Error()
      toast.success(`${newVal === "true" ? "Enabled" : "Disabled"} successfully`)
    } catch {
      toast.error("Failed to update setting")
      setSettings(settings) // revert
    }
  }

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = (ev) => {
      const text = ev.target?.result as string
      const rows = parseCSV(text)
      setImportRows(rows)
      setImportResult(null)
    }
    reader.readAsText(file)
  }

  const handleImport = async () => {
    if (!importRows.length) return
    setImporting(true)
    try {
      const res = await fetch("/api/admin/newsletter/subscribers/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rows: importRows, source: importSource }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error)
      setImportResult({ imported: data.imported, skipped: data.skipped, failed: data.failed })
      toast.success(`Imported ${data.imported} subscribers`)
      await loadSubscribers()
    } catch (err: any) {
      toast.error(err.message || "Import failed")
    } finally {
      setImporting(false)
    }
  }

  const handleAddSubscriber = async () => {
    if (!addSubEmail.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(addSubEmail)) {
      toast.error("Valid email required"); return
    }
    setAddingSubLoading(true)
    try {
      const res = await fetch("/api/admin/newsletter/subscribers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: addSubEmail.toLowerCase(), name: addSubName || undefined }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error)
      toast.success(`${addSubEmail} added`)
      setShowAddSub(false)
      setAddSubEmail("")
      setAddSubName("")
      await loadSubscribers()
    } catch (err: any) {
      toast.error(err.message || "Failed to add subscriber")
    } finally {
      setAddingSubLoading(false)
    }
  }

  const deleteTemplate = async (id: number, name: string) => {
    if (!confirm(`Delete template "${name}"?`)) return
    const res = await fetch(`/api/admin/newsletter/templates/${id}`, { method: "DELETE" })
    const data = await res.json()
    if (!res.ok) { toast.error(data.error || "Delete failed"); return }
    setTemplates(prev => prev.filter(t => t.id !== id))
    toast.success("Template deleted")
  }

  const handleCreateWorkflow = async () => {
    if (!newWfName.trim()) { toast.error("Workflow name required"); return }
    if ((newWfTrigger === "tag_added" || newWfTrigger === "event") && !newWfTagConfig.trim()) { toast.error(newWfTrigger === "event" ? "Event name is required" : "Tag is required for tag_added trigger"); return }
    setCreatingWf(true)
    try {
      const res = await fetch("/api/admin/newsletter/workflows", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: newWfName,
          description: newWfDesc || null,
          trigger: newWfTrigger,
          trigger_config: newWfTrigger === "tag_added" ? { tag: newWfTagConfig.trim() } : newWfTrigger === "event" ? { event: newWfTagConfig.trim() } : null,
          status: "draft",
          steps: [
            { id: `s-${Date.now()}-1`, type: "send_email", subject: "Welcome!", preview_text: "", blocks: [] },
            { id: `s-${Date.now()}-2`, type: "wait", delay_minutes: 4320, label: "Wait 3 days" },
          ],
        }),
      })
      if (!res.ok) {
        const d = await res.json().catch(() => ({ error: `Server error (${res.status})` }))
        throw new Error(d.error || `Server error (${res.status})`)
      }
      toast.success("Workflow created")
      setShowNewWf(false)
      setNewWfName("")
      setNewWfDesc("")
      setNewWfTrigger("subscribe")
      setNewWfTagConfig("")
      await loadWorkflows()
    } catch (err: any) {
      toast.error(err.message || "Failed to create workflow")
    } finally {
      setCreatingWf(false)
    }
  }

  const sentBroadcasts = broadcasts.filter(b => b.status === "sent")
  const avgOpenRate = sentBroadcasts.length
    ? (sentBroadcasts.reduce((sum, b) => sum + (b.recipient_count ? b.open_count / b.recipient_count : 0), 0) / sentBroadcasts.length * 100).toFixed(1)
    : "—"

  const brand: Brand = {
    name: settings.newsletter_name || DEFAULT_BRAND.name,
    tagline: settings.newsletter_tagline || "",
    address: settings.physical_address || "",
    site: settings.site_url || "",
    color: /^#[0-9a-f]{6}$/i.test(settings.brand_color) ? settings.brand_color : DEFAULT_BRAND.color,
    accent: /^#[0-9a-f]{6}$/i.test(settings.accent_color) ? settings.accent_color : DEFAULT_BRAND.accent,
  }

  if (view === "editor") return (
    <div className="-m-4 md:-m-8 h-screen flex flex-col overflow-hidden">
      <BrandContext.Provider value={brand}>
        <EmailEditor
          broadcast={editingBroadcast}
          onSave={saveBroadcast}
          onBack={() => { setView("broadcasts"); setEditing(null); loadBroadcasts() }}
          knownTags={[...new Set(subscribers.flatMap(s => s.tags || []))].sort()}
        />
      </BrandContext.Provider>
    </div>
  )

  if (view === "workflow-editor" && editingWorkflow) return (
    <div className="-m-4 md:-m-8 h-screen flex flex-col overflow-hidden">
      <BrandContext.Provider value={brand}>
        <WorkflowEditor
          workflow={editingWorkflow}
          onSave={saveWorkflow}
          onBack={() => { setView("workflows"); setEditingWorkflow(null); loadWorkflows() }}
          onDelete={deleteWorkflow}
        />
      </BrandContext.Provider>
    </div>
  )

  const navItems: { id: View; Icon: any; label: string }[] = [
    { id: "overview",     Icon: BarChart2,       label: "Overview"    },
    { id: "broadcasts",   Icon: Mail,            label: "Broadcasts"  },
    { id: "workflows",    Icon: Zap,             label: "Workflows"   },
    { id: "subscribers",  Icon: Users,           label: "Subscribers" },
    { id: "tags",         Icon: Tag,             label: "Tags"        },
    { id: "templates",    Icon: LayoutTemplate,  label: "Templates"   },
    { id: "analytics",    Icon: TrendingUp,      label: "Analytics"   },
    { id: "settings",     Icon: Settings,        label: "Settings"    },
  ]

  return (
    <div>
      {/* Page title */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-[#111827]">Newsletter</h1>
          <p className="text-sm text-gray-500 mt-0.5">{settings.newsletter_name || "Broadside"} · self-hosted newsletter</p>
        </div>
        {view === "broadcasts" && (
          <button
            onClick={() => { setEditing(null); setView("editor") }}
            className="flex items-center gap-2 bg-[#6366F1] text-white font-semibold px-4 py-2 rounded-lg text-sm hover:bg-[#4F46E5]"
          >
            <Plus className="w-4 h-4" /> Compose Email
          </button>
        )}
        {view === "workflows" && (
          <button
            onClick={() => setShowNewWf(true)}
            className="flex items-center gap-2 bg-[#6366F1] text-white font-semibold px-4 py-2 rounded-lg text-sm hover:bg-[#4F46E5]"
          >
            <Plus className="w-4 h-4" /> New Workflow
          </button>
        )}
        {view === "templates" && (
          <div className="flex items-center gap-2">
            <button
              onClick={async () => {
                const name = prompt("Template name:")
                if (!name?.trim()) return
                try {
                  const res = await fetch("/api/admin/newsletter/templates", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ name, category: "newsletter", blocks: [{ id: `b-${Date.now()}`, type: "text", content: "Write your content here...", align: "left" }] }),
                  })
                  if (!res.ok) { const d = await res.json(); toast.error(d.error || "Failed"); return }
                  toast.success("Template created")
                  loadTemplates()
                } catch { toast.error("Failed to create template") }
              }}
              className="flex items-center gap-2 bg-[#6366F1] text-white font-semibold px-4 py-2 rounded-lg text-sm hover:bg-[#4F46E5]"
            >
              <Plus className="w-4 h-4" /> New Template
            </button>
            <button
              onClick={async () => {
                try {
                  const res = await fetch("/api/admin/newsletter/templates/seed", { method: "POST" })
                  const d = await res.json()
                  if (!res.ok) { toast.error(d.error || "Failed"); return }
                  toast.success(d.message || "Default templates seeded")
                  loadTemplates()
                } catch { toast.error("Failed to seed templates") }
              }}
              className="flex items-center gap-2 border border-gray-200 text-gray-700 px-4 py-2 rounded-lg text-sm hover:bg-gray-50"
            >
              <RefreshCw className="w-4 h-4" /> Seed Defaults
            </button>
          </div>
        )}
        {view === "subscribers" && (
          <div className="flex items-center gap-2">
            <button
              onClick={() => setShowAddSub(true)}
              className="flex items-center gap-2 bg-[#111827] text-white px-4 py-2 rounded-lg text-sm font-semibold hover:bg-[#1f2937]"
            >
              <Plus className="w-4 h-4" /> Add Manually
            </button>
            <button
              onClick={() => { setShowImport(true); setImportRows([]); setImportResult(null) }}
              className="flex items-center gap-2 border border-gray-200 text-gray-700 px-4 py-2 rounded-lg text-sm hover:bg-gray-50"
            >
              <Upload className="w-4 h-4" /> Import CSV
            </button>
            <a
              href="/api/admin/newsletter/subscribers/export"
              download
              className="flex items-center gap-2 border border-gray-200 text-gray-700 px-4 py-2 rounded-lg text-sm hover:bg-gray-50"
            >
              <ChevronRight className="w-4 h-4 rotate-90" /> Export CSV
            </a>
          </div>
        )}
      </div>

      {/* Sub-nav tabs */}
      <div className="flex gap-0 border-b border-gray-200 mb-6 overflow-x-auto flex-nowrap">
        {navItems.map(({ id, Icon, label }) => (
          <button
            key={id}
            onClick={() => setView(id)}
            className={`flex items-center gap-1.5 px-4 py-2.5 text-sm font-medium border-b-2 -mb-px transition-colors ${
              view === id
                ? "border-[#111827] text-[#111827]"
                : "border-transparent text-gray-500 hover:text-gray-700"
            }`}
          >
            <Icon className="w-4 h-4" />{label}
          </button>
        ))}
      </div>

      {/* ── OVERVIEW ──────────────────────────────────────────── */}
      {view === "overview" && (
        <div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
            {[
              { label: "Total Subscribers", value: subStats.total?.toLocaleString() || "0", sub: `${subStats.active || 0} active`, color: "text-[#111827]" },
              { label: "Avg Open Rate",     value: avgOpenRate === "—" ? "—" : `${avgOpenRate}%`, sub: `${sentBroadcasts.length} sent broadcasts`,  color: "text-green-600" },
              { label: "Active Workflows",  value: String(workflows.filter(w => w.status === "active").length), sub: "auto-sending",  color: "text-[#111827]" },
              { label: "Broadcasts Sent",   value: String(sentBroadcasts.length), sub: "all time",  color: "text-[#111827]" },
            ].map((s, i) => (
              <div key={i} className="bg-white rounded-xl border border-gray-200 p-5">
                <p className="text-xs text-gray-400 uppercase tracking-wider mb-2">{s.label}</p>
                <p className={`text-3xl font-bold ${s.color}`}>{s.value}</p>
                <p className="text-xs text-gray-400 mt-1">{s.sub}</p>
              </div>
            ))}
          </div>

          <div className="grid md:grid-cols-2 gap-5">
            <div className="bg-white rounded-xl border border-gray-200">
              <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
                <h3 className="font-semibold text-[#111827]">Recent Broadcasts</h3>
                <button onClick={() => setView("broadcasts")} className="text-xs text-gray-400 hover:text-gray-600">View all →</button>
              </div>
              {broadcasts.slice(0, 4).map(b => (
                <div key={b.id} className="flex items-center justify-between px-5 py-3 border-b border-gray-50 last:border-0">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-gray-800 truncate">{b.subject}</p>
                    <p className="text-xs text-gray-400">{fmtDate(b.sent_at || b.created_at)}</p>
                  </div>
                  <div className="text-right ml-4">
                    <BroadcastStatus b={b} />
                    {b.status === "sent" && <p className="text-xs text-green-600 font-medium mt-1">{openRate(b)} opens</p>}
                  </div>
                </div>
              ))}
              {broadcasts.length === 0 && <p className="text-sm text-gray-400 px-5 py-4">No broadcasts yet.</p>}
            </div>

            <div className="bg-white rounded-xl border border-gray-200">
              <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
                <h3 className="font-semibold text-[#111827]">Workflows</h3>
                <button onClick={() => setView("workflows")} className="text-xs text-gray-400 hover:text-gray-600">View all →</button>
              </div>
              {workflows.map(wf => (
                <div key={wf.id} className="flex items-center justify-between px-5 py-3 border-b border-gray-50 last:border-0">
                  <div>
                    <p className="text-sm font-medium text-gray-800">{wf.name}</p>
                    <p className="text-xs text-gray-400">Trigger: {wf.trigger} · {wf.enrolled} enrolled</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge status={wf.status} />
                    <button onClick={() => toggleWorkflow(wf)} className="text-xs text-gray-400 hover:text-gray-600">
                      {wf.status === "active" ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              ))}
              {workflows.length === 0 && <p className="text-sm text-gray-400 px-5 py-4">No workflows yet.</p>}
            </div>
          </div>
        </div>
      )}

      {/* ── BROADCASTS ────────────────────────────────────────── */}
      {view === "broadcasts" && (
        <div>
          {/* Filter tabs */}
          <div className="flex gap-0 border-b border-gray-200 mb-4">
            {(["all", "sent", "draft", "scheduled"] as const).map(f => (
              <button
                key={f}
                onClick={() => setBroadcastFilter(f)}
                className={`px-4 py-2 text-sm font-medium border-b-2 -mb-px transition-colors ${
                  broadcastFilter === f
                    ? "border-[#111827] text-[#111827]"
                    : "border-transparent text-gray-500 hover:text-gray-700"
                }`}
              >
                {f.charAt(0).toUpperCase() + f.slice(1)}
                <span className="ml-1.5 text-xs text-gray-400">
                  ({f === "all" ? broadcasts.length : broadcasts.filter(b => b.status === f).length})
                </span>
              </button>
            ))}
          </div>
        <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
          <table className="w-full">
            <thead>
              <tr className="bg-gray-50 border-b border-gray-100">
                <th className="text-left text-xs font-semibold text-gray-400 uppercase tracking-wider px-5 py-3">Subject</th>
                <th className="text-left text-xs font-semibold text-gray-400 uppercase tracking-wider px-4 py-3">Status</th>
                <th className="text-left text-xs font-semibold text-gray-400 uppercase tracking-wider px-4 py-3">Recipients</th>
                <th className="text-left text-xs font-semibold text-gray-400 uppercase tracking-wider px-4 py-3">Open Rate</th>
                <th className="text-left text-xs font-semibold text-gray-400 uppercase tracking-wider px-4 py-3">Clicks</th>
                <th className="text-left text-xs font-semibold text-gray-400 uppercase tracking-wider px-4 py-3">Date</th>
                <th className="px-4 py-3"></th>
              </tr>
            </thead>
            <tbody>
              {broadcasts.filter(b => broadcastFilter === "all" || b.status === broadcastFilter).length === 0 && (
                <tr><td colSpan={7} className="text-center py-16 text-gray-400 text-sm">
                  {broadcastFilter === "all"
                    ? <><span>No broadcasts yet. </span><button onClick={() => { setEditing(null); setView("editor") }} className="text-[#111827] underline">Compose your first email →</button></>
                    : `No ${broadcastFilter} broadcasts.`}
                </td></tr>
              )}
              {broadcasts.filter(b => broadcastFilter === "all" || b.status === broadcastFilter).map(b => (
                <tr key={b.id} className="border-b border-gray-50 hover:bg-gray-50">
                  <td className="px-5 py-3 max-w-xs">
                    <p className="font-medium text-gray-800 truncate">{b.subject}</p>
                    {b.preview_text && <p className="text-xs text-gray-400 truncate">{b.preview_text}</p>}
                  </td>
                  <td className="px-4 py-3"><BroadcastStatus b={b} /></td>
                  <td className="px-4 py-3 text-sm text-gray-600">{b.recipient_count || "—"}</td>
                  <td className="px-4 py-3 text-sm font-semibold text-green-600">{openRate(b)}</td>
                  <td className="px-4 py-3 text-sm text-gray-600">{clickRate(b)}</td>
                  <td className="px-4 py-3 text-xs text-gray-400">{fmtDate(b.sent_at || b.created_at)}</td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-1">
                      {b.status !== "sent" && (
                        <button
                          onClick={() => { setEditing(b); setView("editor") }}
                          className="text-xs text-gray-500 hover:text-[#111827] px-2 py-1 rounded border border-gray-200 hover:border-gray-300"
                        >Edit</button>
                      )}
                      {b.status === "sent" && (
                        <button
                          onClick={async () => {
                            const res = await fetch(`/api/admin/newsletter/broadcasts/${b.id}/resend`, { method: "POST" })
                            const data = await res.json()
                            if (!res.ok) { toast.error(data.error || "Resend failed"); return }
                            await loadBroadcasts()
                            const newB = data.broadcast
                            setEditing(newB)
                            setView("editor")
                            toast.success("Resend draft created — non-openers will receive this")
                          }}
                          className="text-xs text-blue-500 hover:text-blue-700 px-2 py-1 rounded border border-gray-200 hover:border-blue-200 flex items-center gap-1"
                        ><RefreshCw className="w-3 h-3" /> Resend</button>
                      )}
                      {b.status === "sent" && (b.click_count ?? 0) > 0 && (
                        <button
                          onClick={async () => {
                            const res = await fetch(`/api/admin/newsletter/broadcasts/${b.id}/clicks`)
                            const data = await res.json()
                            if (!res.ok) { toast.error(data.error || "Failed to load clicks"); return }
                            setClickDetails(data.urls || [])
                            setClickDetailsBid(b.id)
                          }}
                          className="text-xs text-purple-500 hover:text-purple-700 px-2 py-1 rounded border border-gray-200 hover:border-purple-200 flex items-center gap-1"
                        ><ExternalLink className="w-3 h-3" /> Clicks</button>
                      )}
                      <button
                        onClick={async () => {
                          const res = await fetch(`/api/admin/newsletter/broadcasts/${b.id}/duplicate`, { method: "POST" })
                          const data = await res.json()
                          if (!res.ok) { toast.error(data.error || "Duplicate failed"); return }
                          await loadBroadcasts()
                          setEditing(data.broadcast)
                          setView("editor")
                          toast.success("Duplicate created as draft")
                        }}
                        className="text-xs text-gray-500 hover:text-[#111827] px-2 py-1 rounded border border-gray-200 hover:border-gray-300 flex items-center gap-1"
                      ><Copy className="w-3 h-3" /> Copy</button>
                      <button
                        onClick={() => deleteBroadcast(b.id)}
                        className="text-xs text-red-400 hover:text-red-600 px-2 py-1 rounded border border-gray-200 hover:border-red-200"
                      ><Trash2 className="w-3 h-3" /></button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      )}

      {/* ── WORKFLOWS ─────────────────────────────────────────── */}
      {view === "workflows" && (
        <div className="space-y-3">
          {workflows.map(wf => (
            <div key={wf.id} className="bg-white rounded-xl border border-gray-200 p-5">
              <div className="flex items-start justify-between">
                <div
                  className="flex-1 min-w-0 cursor-pointer"
                  onClick={() => setSelectedWfId(selectedWfId === wf.id ? null : wf.id)}
                >
                  <div className="flex items-center gap-3 mb-1">
                    <h3 className="font-semibold text-[#111827]">{wf.name}</h3>
                    <Badge status={wf.status} />
                    <ChevronRight className={`w-3.5 h-3.5 text-gray-400 transition-transform ${selectedWfId === wf.id ? "rotate-90" : ""}`} />
                  </div>
                  <p className="text-xs text-gray-400">Trigger: <span className="font-medium text-gray-600">{wf.trigger}</span> · {wf.steps?.length || 0} steps · {wf.enrolled} enrolled · {wf.completed} completed</p>
                  {wf.description && <p className="text-sm text-gray-500 mt-1">{wf.description}</p>}
                </div>
                <div className="flex items-center gap-2 ml-4">
                  <button
                    onClick={() => { setEditingWorkflow(wf); setView("workflow-editor") }}
                    className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-md border font-medium border-gray-200 text-gray-600 hover:bg-gray-50"
                  >
                    Edit
                  </button>
                  <button
                    onClick={() => toggleWorkflow(wf)}
                    className={`flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-md border font-medium ${
                      wf.status === "active"
                        ? "border-orange-200 text-orange-600 hover:bg-orange-50"
                        : "border-green-200 text-green-600 hover:bg-green-50"
                    }`}
                  >
                    {wf.status === "active" ? <><Pause className="w-3.5 h-3.5" /> Pause</> : <><Play className="w-3.5 h-3.5" /> Activate</>}
                  </button>
                </div>
              </div>

              {/* Step pills (always visible) */}
              {wf.steps && wf.steps.length > 0 && (
                <div className="mt-4 flex items-center gap-2 flex-wrap">
                  {wf.steps.map((step, i) => (
                    <div key={step.id} className="flex items-center gap-2">
                      <div className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border ${
                        step.type === "send_email" ? "bg-blue-50 border-blue-100 text-blue-700" :
                        step.type === "wait"       ? "bg-amber-50 border-amber-100 text-amber-700" :
                        step.type === "condition"  ? "bg-purple-50 border-purple-100 text-purple-700" :
                                                     "bg-gray-50 border-gray-100 text-gray-600"
                      }`}>
                        {step.type === "send_email" && <Mail className="w-3 h-3" />}
                        {step.type === "wait"       && <Clock className="w-3 h-3" />}
                        {step.type === "send_email" ? (step.subject?.slice(0, 28) || "Email") : step.label || step.type}
                      </div>
                      {i < wf.steps.length - 1 && <ChevronRight className="w-3.5 h-3.5 text-gray-300" />}
                    </div>
                  ))}
                </div>
              )}

              {/* Step detail panel (expanded) */}
              {selectedWfId === wf.id && wf.steps && wf.steps.length > 0 && (
                <div className="mt-4 border-t border-gray-100 pt-4 space-y-2">
                  {wf.steps.map((step, i) => (
                    <div key={step.id} className="flex gap-3 items-start">
                      <div className={`flex-shrink-0 w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold ${
                        step.type === "send_email" ? "bg-blue-100 text-blue-700" :
                        step.type === "wait"       ? "bg-amber-100 text-amber-700" :
                                                     "bg-gray-100 text-gray-500"
                      }`}>{i + 1}</div>
                      <div className="flex-1 min-w-0">
                        {step.type === "send_email" && (
                          <>
                            <p className="text-sm font-medium text-gray-800">{step.subject || "Untitled Email"}</p>
                            {step.preview_text && <p className="text-xs text-gray-400 mt-0.5 truncate">{step.preview_text}</p>}
                            {step.blocks && step.blocks.length > 0 && (
                              <p className="text-xs text-gray-400 mt-0.5">{step.blocks.length} block{step.blocks.length !== 1 ? "s" : ""}</p>
                            )}
                          </>
                        )}
                        {step.type === "wait" && (
                          <p className="text-sm text-amber-700">
                            {step.label || (step.delay_minutes
                              ? step.delay_minutes >= 1440
                                ? `Wait ${Math.round(step.delay_minutes / 1440)} day${Math.round(step.delay_minutes / 1440) !== 1 ? "s" : ""}`
                                : `Wait ${step.delay_minutes} minute${step.delay_minutes !== 1 ? "s" : ""}`
                              : "Wait")}
                          </p>
                        )}
                        {step.type !== "send_email" && step.type !== "wait" && (
                          <p className="text-sm text-gray-600">{step.type}</p>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
          {workflows.length === 0 && (
            <div className="bg-white rounded-xl border border-gray-200 p-16 text-center">
              <Zap className="w-10 h-10 text-gray-200 mx-auto mb-3" />
              <p className="text-gray-400 text-sm">No workflows yet.</p>
              <button onClick={() => setShowNewWf(true)} className="mt-3 text-sm text-[#111827] underline">Create your first workflow →</button>
            </div>
          )}

        </div>
      )}

      {/* ── SUBSCRIBERS ───────────────────────────────────────── */}
      {view === "subscribers" && (
        <div>
          <div className="flex items-center gap-3 mb-4 flex-wrap">
            <div className="relative flex-1 max-w-sm">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
              <input
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="Search by email or name..."
                className="w-full pl-9 pr-3 py-2 border border-gray-200 rounded-lg text-sm"
              />
            </div>
            {/* Status filter pills */}
            <div className="flex items-center gap-1">
              {([
                { key: "all"          as const, label: `All (${subStats.total || 0})` },
                { key: "active"       as const, label: `Active (${subStats.active || 0})` },
                { key: "unsubscribed" as const, label: `Unsubscribed (${subStats.unsubscribed || 0})` },
              ]).map(f => (
                <button
                  key={f.key}
                  onClick={() => setSubFilter(f.key)}
                  className={`px-3 py-1.5 rounded-full text-xs font-medium transition-colors ${
                    subFilter === f.key
                      ? "bg-[#111827] text-white"
                      : "bg-gray-100 text-gray-600 hover:bg-gray-200"
                  }`}
                >{f.label}</button>
              ))}
            </div>
            {/* Engagement filter */}
            <select
              value={engagementFilter}
              onChange={e => setEngFilter(e.target.value as "all" | "engaged" | "cold")}
              className="text-xs border border-gray-200 rounded-lg px-3 py-2 bg-white text-gray-600"
            >
              <option value="all">All engagement</option>
              <option value="engaged">Engaged (opened)</option>
              <option value="cold">Cold (never opened)</option>
            </select>
            {/* Tag filter */}
            {subscribers.length > 0 && (
              <select
                value={tagFilter}
                onChange={e => setTagFilter(e.target.value)}
                className="text-xs border border-gray-200 rounded-lg px-3 py-2 bg-white text-gray-600"
              >
                <option value="">All tags</option>
                {[...new Set(subscribers.flatMap(s => s.tags || []))].sort().map(t => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
            )}
            <button
              onClick={loadSubscribers}
              className="flex items-center gap-1.5 text-sm px-3 py-2 border border-gray-200 rounded-lg text-gray-600 hover:bg-gray-50"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Refresh
            </button>
          </div>

          <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
            <table className="w-full">
              <thead>
                <tr className="bg-gray-50 border-b border-gray-100">
                  <th className="text-left text-xs font-semibold text-gray-400 uppercase tracking-wider px-5 py-3">Subscriber</th>
                  <th className="text-left text-xs font-semibold text-gray-400 uppercase tracking-wider px-4 py-3">Status</th>
                  <th className="text-left text-xs font-semibold text-gray-400 uppercase tracking-wider px-4 py-3">Source</th>
                  <th className="text-left text-xs font-semibold text-gray-400 uppercase tracking-wider px-4 py-3">Tags</th>
                  <th className="text-left text-xs font-semibold text-gray-400 uppercase tracking-wider px-4 py-3">Opens</th>
                  <th className="text-left text-xs font-semibold text-gray-400 uppercase tracking-wider px-4 py-3">Joined</th>
                  <th className="px-4 py-3"></th>
                </tr>
              </thead>
              <tbody>
                {subscribers
                  .filter(s => {
                    if (subFilter !== "all" && s.status !== subFilter) return false
                    if (search && !s.email.toLowerCase().includes(search.toLowerCase()) && !(s.name || "").toLowerCase().includes(search.toLowerCase())) return false
                    if (tagFilter && !(s.tags || []).includes(tagFilter)) return false
                    if (engagementFilter === "engaged" && (s.opens ?? 0) === 0) return false
                    if (engagementFilter === "cold" && (s.opens ?? 0) > 0) return false
                    return true
                  })
                  .map(s => (
                    <tr key={s.id} className="border-b border-gray-50 hover:bg-gray-50">
                      <td className="px-5 py-3">
                        <p className="text-sm font-medium text-gray-800">{s.name || "—"}</p>
                        <p className="text-xs text-gray-400">{s.email}</p>
                      </td>
                      <td className="px-4 py-3"><Badge status={s.status} /></td>
                      <td className="px-4 py-3"><span className="text-xs text-gray-500 bg-gray-100 px-2 py-0.5 rounded-full">{s.source}</span></td>
                      <td className="px-4 py-3">
                        <div className="flex gap-1 flex-wrap">
                          {(s.tags || []).map(t => <span key={t} className="text-xs bg-blue-50 text-blue-600 px-1.5 py-0.5 rounded">{t}</span>)}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-sm text-gray-600">{s.opens ?? 0}</td>
                      <td className="px-4 py-3 text-xs text-gray-400">{fmtDate(s.subscribed_at)}</td>
                      <td className="px-4 py-3">
                        <button
                          onClick={() => deleteSubscriber(s.id, s.email)}
                          className="text-xs text-red-400 hover:text-red-600 px-2 py-1 rounded border border-gray-200 hover:border-red-200"
                        ><Trash2 className="w-3 h-3" /></button>
                      </td>
                    </tr>
                  ))
                }
                {subscribers.length === 0 && (
                  <tr><td colSpan={7} className="text-center py-12 text-gray-400 text-sm">No subscribers yet.</td></tr>
                )}
              </tbody>
            </table>
          </div>

          {/* Re-engagement campaign panel */}
          <div className="mt-6">
            <button
              onClick={() => { setShowReeng(v => !v); if (!showReeng && !reengPreview) previewReeng() }}
              className="flex items-center gap-2 text-sm text-[#6366F1] font-semibold hover:underline"
            >
              <Zap className="w-4 h-4" /> Re-engagement Campaign
            </button>
            {showReeng && (
              <div className="mt-3 p-4 bg-amber-50 border border-amber-200 rounded-xl space-y-3">
                <p className="text-sm text-gray-700">Send a win-back email to subscribers who haven't opened any email recently.</p>
                <div className="flex items-center gap-3 flex-wrap">
                  <div className="flex items-center gap-2">
                    <label className="text-xs text-gray-500">Inactivity period:</label>
                    <select
                      value={reengDays}
                      onChange={e => { setReengDays(e.target.value); setReengPreview(null) }}
                      className="text-xs border border-gray-200 rounded px-2 py-1 bg-white"
                    >
                      <option value="30">30 days</option>
                      <option value="60">60 days</option>
                      <option value="90">90 days</option>
                    </select>
                  </div>
                  <button
                    onClick={previewReeng}
                    disabled={reengLoading}
                    className="text-xs px-3 py-1.5 border border-gray-300 rounded-lg text-gray-600 hover:bg-white disabled:opacity-50"
                  >
                    {reengLoading ? "Checking…" : "Check count"}
                  </button>
                </div>
                {reengPreview && (
                  <>
                    <p className="text-sm font-semibold text-amber-800">
                      Found <strong>{reengPreview.cold_count}</strong> cold subscriber{reengPreview.cold_count !== 1 ? "s" : ""} inactive for {reengDays}+ days.
                    </p>
                    <div className="space-y-1">
                      <label className="text-xs text-gray-500">Email subject:</label>
                      <input
                        value={reengSubject}
                        onChange={e => setReengSubject(e.target.value)}
                        className="w-full text-sm border border-gray-200 rounded px-3 py-1.5"
                      />
                    </div>
                    {reengPreview.cold_count > 0 && (
                      <button
                        onClick={sendReeng}
                        disabled={reengLoading}
                        className="flex items-center gap-2 bg-[#6366F1] text-white text-sm font-semibold px-4 py-2 rounded-lg hover:bg-[#b8901f] disabled:opacity-50"
                      >
                        <Send className="w-4 h-4" /> {reengLoading ? "Sending…" : `Send to ${reengPreview.cold_count} subscribers`}
                      </button>
                    )}
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── ANALYTICS ─────────────────────────────────────────── */}
      {view === "analytics" && (
        <div>
          {loadingAnalytics && (
            <div className="flex items-center justify-center py-24">
              <Loader2 className="w-6 h-6 animate-spin text-gray-300" />
            </div>
          )}
          {!loadingAnalytics && analytics && (
            <div className="space-y-6">
              {/* KPI cards */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                {[
                  { label: "Opens (30d)",        value: analytics.event_summary.opens.toLocaleString(),        color: "text-green-600" },
                  { label: "Clicks (30d)",        value: analytics.event_summary.clicks.toLocaleString(),       color: "text-blue-600"  },
                  { label: "Unsubscribes (30d)",  value: analytics.event_summary.unsubscribes.toLocaleString(), color: "text-red-500"   },
                  { label: "New Subscribers (30d)", value: analytics.new_subscribers_30d.toLocaleString(),      color: "text-[#111827]" },
                ].map((s, i) => (
                  <div key={i} className="bg-white rounded-xl border border-gray-200 p-5">
                    <p className="text-xs text-gray-400 uppercase tracking-wider mb-2">{s.label}</p>
                    <p className={`text-3xl font-bold ${s.color}`}>{s.value}</p>
                  </div>
                ))}
              </div>

              {/* Subscriber growth chart */}
              <div className="bg-white rounded-xl border border-gray-200 p-5">
                <h3 className="font-semibold text-[#111827] mb-4">Subscriber Growth (Last 12 Weeks)</h3>
                {analytics.subscriber_growth.length === 0 ? (
                  <p className="text-sm text-gray-400 py-6 text-center">No subscriber data yet.</p>
                ) : (
                  <div className="flex items-end gap-2 h-32">
                    {(() => {
                      const maxCount = Math.max(...analytics.subscriber_growth.map(r => r.count), 1)
                      return analytics.subscriber_growth.map((r, i) => (
                        <div key={i} className="flex-1 flex flex-col items-center gap-1 group relative">
                          <div
                            className="w-full bg-[#111827] rounded-t hover:bg-[#6366F1] transition-colors"
                            style={{ height: `${Math.max(4, (r.count / maxCount) * 112)}px` }}
                          />
                          <span className="text-[10px] text-gray-400">{new Date(r.week).toLocaleDateString("en-US", { month: "short", day: "numeric" })}</span>
                          <div className="absolute -top-6 left-1/2 -translate-x-1/2 bg-gray-800 text-white text-xs px-1.5 py-0.5 rounded opacity-0 group-hover:opacity-100 whitespace-nowrap">
                            {r.count} new
                          </div>
                        </div>
                      ))
                    })()}
                  </div>
                )}
              </div>

              {/* Top broadcasts */}
              <div className="bg-white rounded-xl border border-gray-200">
                <div className="px-5 py-4 border-b border-gray-100">
                  <h3 className="font-semibold text-[#111827]">Top Broadcasts by Open Rate</h3>
                </div>
                {analytics.top_broadcasts.length === 0 ? (
                  <p className="text-sm text-gray-400 px-5 py-6">No sent broadcasts yet.</p>
                ) : (
                  <table className="w-full">
                    <thead>
                      <tr className="bg-gray-50 border-b border-gray-100">
                        <th className="text-left text-xs font-semibold text-gray-400 uppercase tracking-wider px-5 py-3">Subject</th>
                        <th className="text-left text-xs font-semibold text-gray-400 uppercase tracking-wider px-4 py-3">Sent</th>
                        <th className="text-left text-xs font-semibold text-gray-400 uppercase tracking-wider px-4 py-3">Opens</th>
                        <th className="text-left text-xs font-semibold text-gray-400 uppercase tracking-wider px-4 py-3">Clicks</th>
                        <th className="text-left text-xs font-semibold text-gray-400 uppercase tracking-wider px-4 py-3">Open Rate</th>
                      </tr>
                    </thead>
                    <tbody>
                      {analytics.top_broadcasts.map(b => (
                        <tr key={b.id} className="border-b border-gray-50 hover:bg-gray-50">
                          <td className="px-5 py-3 text-sm font-medium text-gray-800 max-w-xs truncate">{b.subject}</td>
                          <td className="px-4 py-3 text-sm text-gray-600">{b.sent_count}</td>
                          <td className="px-4 py-3 text-sm text-gray-600">{b.open_count}</td>
                          <td className="px-4 py-3 text-sm text-gray-600">{b.click_count}</td>
                          <td className="px-4 py-3">
                            <span className="text-sm font-semibold text-green-600">{b.open_rate}%</span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>

              {/* Recent events */}
              <div className="bg-white rounded-xl border border-gray-200">
                <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
                  <h3 className="font-semibold text-[#111827]">Recent Activity</h3>
                  <button onClick={loadAnalytics} className="flex items-center gap-1 text-xs text-gray-400 hover:text-gray-600">
                    <RefreshCw className="w-3 h-3" /> Refresh
                  </button>
                </div>
                {analytics.recent_events.length === 0 ? (
                  <p className="text-sm text-gray-400 px-5 py-6">No events tracked yet.</p>
                ) : (
                  <div>
                    {analytics.recent_events.map((ev, i) => (
                      <div key={i} className="flex items-center gap-3 px-5 py-3 border-b border-gray-50 last:border-0">
                        <Badge status={ev.event_type} />
                        <div className="flex-1 min-w-0">
                          <p className="text-sm text-gray-700 truncate">{ev.email || "Unknown"}</p>
                          {ev.broadcast_subject && <p className="text-xs text-gray-400 truncate">{ev.broadcast_subject}</p>}
                        </div>
                        <span className="text-xs text-gray-400 whitespace-nowrap">{fmtDateTime(ev.created_at)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
          {!loadingAnalytics && !analytics && (
            <div className="text-center py-24">
              <TrendingUp className="w-10 h-10 text-gray-200 mx-auto mb-3" />
              <p className="text-gray-400 text-sm">Could not load analytics.</p>
              <button onClick={loadAnalytics} className="mt-3 text-sm text-[#111827] underline">Try again</button>
            </div>
          )}
        </div>
      )}

      {/* ── SETTINGS ──────────────────────────────────────────── */}
      {view === "settings" && (
        <div className="max-w-xl space-y-5">
          <div className="bg-white rounded-xl border border-gray-200 p-5">
            <h3 className="font-semibold text-[#111827] mb-4">Sender Identity</h3>
            <div className="space-y-3">
              {([
                { label: "From Name",  field: "from_name"  as const, placeholder: "Acme Weekly" },
                { label: "From Email", field: "from_email" as const, placeholder: "newsletter@example.com" },
                { label: "Reply-To",   field: "reply_to"   as const, placeholder: "hello@example.com" },
              ] as const).map(f => (
                <div key={f.field}>
                  <label className="block text-xs font-medium text-gray-500 mb-1">{f.label}</label>
                  <input
                    value={settings[f.field]}
                    onChange={e => setSettings(prev => ({ ...prev, [f.field]: e.target.value }))}
                    placeholder={f.placeholder}
                    className="w-full border border-gray-200 rounded-md px-3 py-2 text-sm focus:outline-none focus:border-[#111827]"
                  />
                </div>
              ))}
              <div className="pt-1">
                <button
                  onClick={handleSaveSettings}
                  disabled={savingSettings}
                  className="flex items-center gap-2 bg-[#111827] text-white text-sm px-4 py-2 rounded-md hover:bg-[#1f2937] disabled:opacity-50"
                >
                  {savingSettings ? <Loader2 className="w-4 h-4 animate-spin" /> : "Save Changes"}
                </button>
              </div>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-gray-200 p-5">
            <h3 className="font-semibold text-[#111827] mb-4">Newsletter Branding</h3>
            <div className="space-y-3">
              {([
                { label: "Newsletter Name",    field: "newsletter_name"    as const, placeholder: "Acme Weekly" },
                { label: "Tagline",            field: "newsletter_tagline" as const, placeholder: "One useful idea, every Tuesday" },
                { label: "Physical Address",   field: "physical_address"   as const, placeholder: "123 Example Street, Springfield, ST 00000" },
                { label: "Website URL",        field: "site_url"           as const, placeholder: "https://example.com" },
                { label: "Header colour",      field: "brand_color"        as const, placeholder: "#111827" },
                { label: "Accent colour",      field: "accent_color"       as const, placeholder: "#6366F1" },
              ] as const).map(f => (
                <div key={f.field}>
                  <label className="block text-xs font-medium text-gray-500 mb-1">{f.label}</label>
                  <input
                    value={settings[f.field]}
                    onChange={e => setSettings(prev => ({ ...prev, [f.field]: e.target.value }))}
                    placeholder={f.placeholder}
                    className="w-full border border-gray-200 rounded-md px-3 py-2 text-sm focus:outline-none focus:border-[#111827]"
                  />
                </div>
              ))}
              <div className="pt-1">
                <button
                  onClick={handleSaveSettings}
                  disabled={savingSettings}
                  className="flex items-center gap-2 bg-[#111827] text-white text-sm px-4 py-2 rounded-md hover:bg-[#1f2937] disabled:opacity-50"
                >
                  {savingSettings ? <Loader2 className="w-4 h-4 animate-spin" /> : "Save Branding"}
                </button>
              </div>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-gray-200 p-5">
            <h3 className="font-semibold text-[#111827] mb-4">Automation</h3>
            {([
              { key: "double_opt_in"      as const, label: "Double opt-in",                            desc: "New subscribers must click a confirmation link before they receive anything" },
              { key: "welcome_workflow"   as const, label: "Welcome workflow for new subscribers",    desc: "Enroll every new subscriber in workflows with the Subscribe trigger" },
            ]).map(s => (
              <div key={s.key} className="flex items-start justify-between py-3 border-b border-gray-50 last:border-0">
                <div>
                  <p className="text-sm font-medium text-gray-700">{s.label}</p>
                  <p className="text-xs text-gray-400 mt-0.5">{s.desc}</p>
                </div>
                <button
                  onClick={() => handleToggleAutomation(s.key)}
                  className={`mt-0.5 relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${settings[s.key] === "true" ? "bg-green-500" : "bg-gray-300"}`}
                >
                  <span className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform shadow ${settings[s.key] === "true" ? "translate-x-4.5" : "translate-x-0.5"}`} />
                </button>
              </div>
            ))}
          </div>

          <div className="bg-amber-50 border border-amber-200 rounded-xl p-4">
            <p className="text-xs text-amber-700 font-medium mb-1">CAN-SPAM Compliance</p>
            <p className="text-xs text-amber-600">Every email includes an unsubscribe link and your physical address. All unsubscribes are processed immediately via the self-hosted unsubscribe route.</p>
          </div>
        </div>
      )}

      {/* ── TEMPLATES ─────────────────────────────────────────── */}
      {view === "templates" && (
        <div>
          {loadingTemplates && (
            <div className="flex items-center justify-center py-24">
              <Loader2 className="w-6 h-6 animate-spin text-gray-300" />
            </div>
          )}
          {!loadingTemplates && templates.length === 0 && (
            <div className="bg-white rounded-xl border border-gray-200 p-16 text-center">
              <LayoutTemplate className="w-10 h-10 text-gray-200 mx-auto mb-3" />
              <p className="text-gray-400 text-sm">No templates yet. Run the DB migration to seed default templates.</p>
              <button onClick={loadTemplates} className="mt-3 text-sm text-[#111827] underline">Reload</button>
            </div>
          )}
          {!loadingTemplates && templates.length > 0 && (
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {templates.map(t => (
                <div key={t.id} className="bg-white rounded-xl border border-gray-200 overflow-hidden flex flex-col">
                  {/* Preview thumbnail */}
                  <div className="h-32 bg-gradient-to-br from-[#111827] to-[#1a3a5c] flex items-center justify-center flex-shrink-0">
                    <div className="text-center">
                      <LayoutTemplate className="w-8 h-8 text-[#6366F1] mx-auto mb-1" />
                      <p className="text-xs text-white/60 font-medium">{t.category}</p>
                    </div>
                  </div>
                  <div className="p-4 flex flex-col flex-1">
                    <div className="flex items-start justify-between gap-2 mb-1">
                      <p className="text-sm font-semibold text-[#111827]">{t.name}</p>
                      {t.is_default && (
                        <span className="text-[10px] font-medium bg-[#111827]/10 text-[#111827] px-2 py-0.5 rounded-full flex-shrink-0">Default</span>
                      )}
                    </div>
                    {t.description && <p className="text-xs text-gray-400 mb-3 flex-1">{t.description}</p>}
                    <div className="flex items-center gap-2 mt-auto pt-3 border-t border-gray-100">
                      <button
                        onClick={async () => {
                          const res = await fetch(`/api/admin/newsletter/templates/${t.id}`)
                          if (!res.ok) { toast.error("Failed to load template"); return }
                          const { template } = await res.json()
                          setEditing({ id: 0, subject: t.name, preview_text: null, blocks: template.blocks || [], status: "draft", segment: "all", scheduled_at: null, sent_at: null, recipient_count: 0, sent_count: 0, failed_count: 0, open_count: 0, click_count: 0, from_name: null, from_email: null, reply_to: null, created_at: new Date().toISOString() } as Broadcast)
                          setView("editor")
                          toast.success(`Loaded "${t.name}" — edit and save as a new broadcast`)
                        }}
                        className="flex-1 text-xs font-semibold bg-[#6366F1] text-white px-3 py-2 rounded-lg hover:bg-[#4F46E5] text-center"
                      >Use Template</button>
                      {!t.is_default && (
                        <button
                          onClick={() => deleteTemplate(t.id, t.name)}
                          className="text-xs text-red-400 hover:text-red-600 px-2 py-2 rounded-lg border border-gray-200 hover:border-red-200"
                        ><Trash2 className="w-3.5 h-3.5" /></button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ── TAGS ──────────────────────────────────────────────── */}
      {view === "tags" && (
        <div>
          {loadingTags && (
            <div className="flex items-center justify-center py-24">
              <Loader2 className="w-6 h-6 animate-spin text-gray-300" />
            </div>
          )}
          {!loadingTags && (
            <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
              <div className="flex items-center gap-3 px-5 py-4 border-b border-gray-100">
                <div className="relative flex-1 max-w-xs">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                  <input
                    value={tagSearch}
                    onChange={e => setTagSearch(e.target.value)}
                    placeholder="Search tags…"
                    className="w-full pl-9 pr-3 py-2 text-sm border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#111827]/20"
                  />
                </div>
                <span className="text-xs text-gray-400 ml-auto">{tags.length} tag{tags.length !== 1 ? "s" : ""}</span>
              </div>
              {tags.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-20 text-center">
                  <Tag className="w-10 h-10 text-gray-200 mb-3" />
                  <p className="text-sm font-medium text-gray-400">No tags yet</p>
                  <p className="text-xs text-gray-300 mt-1">Tags are added to subscribers via workflows or the subscriber detail panel.</p>
                </div>
              ) : (
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-gray-100 bg-gray-50/60">
                      <th className="text-left px-5 py-3 text-xs font-medium text-gray-500">Tag</th>
                      <th className="text-right px-5 py-3 text-xs font-medium text-gray-500">Subscribers</th>
                      <th className="text-right px-5 py-3 text-xs font-medium text-gray-500">Active</th>
                      <th className="px-5 py-3" />
                    </tr>
                  </thead>
                  <tbody>
                    {tags
                      .filter(t => !tagSearch || t.tag.toLowerCase().includes(tagSearch.toLowerCase()))
                      .map(t => (
                        <tr key={t.tag} className="border-b border-gray-50 last:border-0 hover:bg-gray-50/40 transition-colors">
                          <td className="px-5 py-3 font-medium text-[#111827]">
                            {tagRenameFrom === t.tag ? (
                              <form
                                className="flex items-center gap-2"
                                onSubmit={async e => {
                                  e.preventDefault()
                                  if (!tagRenameTo.trim() || tagRenameTo === t.tag) { setTagRenameFrom(null); return }
                                  const res = await fetch("/api/admin/newsletter/tags", {
                                    method: "PATCH",
                                    headers: { "Content-Type": "application/json" },
                                    body: JSON.stringify({ from: t.tag, to: tagRenameTo.trim() }),
                                  })
                                  if (res.ok) { toast.success(`Renamed "${t.tag}" to "${tagRenameTo.trim()}"`); setTagRenameFrom(null); loadTags() }
                                  else { toast.error("Rename failed") }
                                }}
                              >
                                <input
                                  autoFocus
                                  value={tagRenameTo}
                                  onChange={e => setTagRenameTo(e.target.value)}
                                  className="border border-gray-200 rounded px-2 py-1 text-sm w-40 focus:outline-none focus:ring-2 focus:ring-[#111827]/20"
                                />
                                <button type="submit" className="text-xs bg-[#111827] text-white px-2 py-1 rounded hover:bg-[#1f2937]">Save</button>
                                <button type="button" onClick={() => setTagRenameFrom(null)} className="text-xs text-gray-400 hover:text-gray-600">Cancel</button>
                              </form>
                            ) : (
                              <span className="inline-flex items-center gap-1.5 bg-[#111827]/5 text-[#111827] px-2 py-0.5 rounded-full text-xs font-medium">
                                <Tag className="w-3 h-3" />{t.tag}
                              </span>
                            )}
                          </td>
                          <td className="px-5 py-3 text-right text-gray-600">{t.total_count}</td>
                          <td className="px-5 py-3 text-right text-gray-600">{t.active_count}</td>
                          <td className="px-5 py-3 text-right">
                            <div className="flex items-center justify-end gap-1">
                              <button
                                title="Rename tag"
                                onClick={() => { setTagRenameFrom(t.tag); setTagRenameTo(t.tag) }}
                                className="p-1.5 rounded-lg text-gray-400 hover:text-[#111827] hover:bg-gray-100 transition-colors"
                              ><Pencil className="w-3.5 h-3.5" /></button>
                              <button
                                title="Delete tag from all subscribers"
                                onClick={async () => {
                                  if (!confirm(`Remove tag "${t.tag}" from all ${t.total_count} subscriber(s)?`)) return
                                  const res = await fetch("/api/admin/newsletter/tags", {
                                    method: "DELETE",
                                    headers: { "Content-Type": "application/json" },
                                    body: JSON.stringify({ tag: t.tag }),
                                  })
                                  if (res.ok) { toast.success(`Removed tag "${t.tag}"`); loadTags() }
                                  else { toast.error("Delete failed") }
                                }}
                                className="p-1.5 rounded-lg text-gray-400 hover:text-red-500 hover:bg-red-50 transition-colors"
                              ><Trash2 className="w-3.5 h-3.5" /></button>
                            </div>
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              )}
            </div>
          )}
        </div>
      )}

      {/* ── CLICK DETAILS MODAL ───────────────────────────────── */}
      {clickDetails && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40" onClick={() => setClickDetails(null)}>
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg mx-4 p-6" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-semibold text-[#111827]">Click Map</h3>
              <button onClick={() => setClickDetails(null)} className="text-gray-400 hover:text-gray-600"><X className="w-5 h-5" /></button>
            </div>
            {clickDetails.length === 0 ? (
              <p className="text-sm text-gray-400 text-center py-8">No click data recorded yet.</p>
            ) : (
              <div className="space-y-3 max-h-96 overflow-y-auto">
                {clickDetails.map((row, i) => {
                  const max = clickDetails[0].clicks
                  const pct = max > 0 ? Math.round((row.clicks / max) * 100) : 0
                  return (
                    <div key={i} className="text-sm">
                      <div className="flex items-center justify-between mb-1">
                        <a href={row.url} target="_blank" rel="noopener noreferrer" className="text-[#111827] hover:underline truncate max-w-xs flex items-center gap-1">
                          <ExternalLink className="w-3 h-3 shrink-0" />
                          <span className="truncate">{row.url}</span>
                        </a>
                        <span className="text-xs text-gray-500 ml-2 shrink-0">{row.clicks} click{row.clicks !== 1 ? "s" : ""} · {row.unique_clicks} unique</span>
                      </div>
                      <div className="w-full bg-gray-100 rounded-full h-1.5">
                        <div className="bg-[#6366F1] h-1.5 rounded-full" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── CSV IMPORT MODAL ───────────────────────────────────── */}
      {showImport && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md mx-4 p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-semibold text-[#111827]">Import Subscribers</h3>
              <button onClick={() => setShowImport(false)} className="text-gray-400 hover:text-gray-600"><X className="w-5 h-5" /></button>
            </div>

            {!importResult ? (
              <>
                <p className="text-sm text-gray-500 mb-4">
                  Upload a CSV with columns: <code className="bg-gray-100 px-1 rounded text-xs">email</code> and optionally <code className="bg-gray-100 px-1 rounded text-xs">name</code>. One subscriber per row.
                </p>
                <div
                  className="border-2 border-dashed border-gray-200 rounded-xl p-8 text-center cursor-pointer hover:border-[#111827] transition-colors mb-4"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <Upload className="w-8 h-8 text-gray-300 mx-auto mb-2" />
                  <p className="text-sm text-gray-500">{importRows.length > 0 ? `${importRows.length} subscribers ready to import` : "Click to choose a CSV file"}</p>
                  {importRows.length > 0 && (
                    <p className="text-xs text-gray-400 mt-1">
                      {importRows.filter(r => r.name).length} with names · {importRows.filter(r => !r.name).length} email only
                    </p>
                  )}
                </div>
                <input ref={fileInputRef} type="file" accept=".csv,text/csv" className="hidden" onChange={handleFileSelect} />

                <div className="mb-4">
                  <label className="block text-xs font-medium text-gray-500 mb-1">Source Tag</label>
                  <select
                    value={importSource}
                    onChange={e => setImportSource(e.target.value)}
                    className="w-full border border-gray-200 rounded-md px-3 py-2 text-sm"
                  >
                    <option value="import">import</option>
                    <option value="manual">manual</option>
                    <option value="website">website</option>
                  </select>
                </div>

                <div className="flex gap-3">
                  <button onClick={() => setShowImport(false)} className="flex-1 text-sm px-4 py-2 border border-gray-200 rounded-lg text-gray-600 hover:bg-gray-50">
                    Cancel
                  </button>
                  <button
                    onClick={handleImport}
                    disabled={importRows.length === 0 || importing}
                    className="flex-1 flex items-center justify-center gap-2 text-sm px-4 py-2 bg-[#6366F1] text-white font-semibold rounded-lg hover:bg-[#4F46E5] disabled:opacity-50"
                  >
                    {importing ? <Loader2 className="w-4 h-4 animate-spin" /> : `Import ${importRows.length > 0 ? importRows.length : ""} Subscribers`}
                  </button>
                </div>
              </>
            ) : (
              <div className="text-center py-4">
                <div className="w-12 h-12 bg-green-100 rounded-full flex items-center justify-center mx-auto mb-3">
                  <Send className="w-6 h-6 text-green-600" />
                </div>
                <p className="text-lg font-semibold text-gray-800 mb-1">Import Complete</p>
                <p className="text-sm text-gray-500">
                  <span className="text-green-600 font-medium">{importResult.imported} imported</span> · {importResult.skipped} skipped (duplicate) · {importResult.failed} failed
                </p>
                <button
                  onClick={() => { setShowImport(false); setImportRows([]) }}
                  className="mt-4 text-sm px-6 py-2 bg-[#111827] text-white rounded-lg hover:bg-[#1f2937]"
                >
                  Done
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── NEW WORKFLOW MODAL ─────────────────────────────────── */}
      {showNewWf && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md mx-4 p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-semibold text-[#111827]">New Workflow</h3>
              <button onClick={() => setShowNewWf(false)} className="text-gray-400 hover:text-gray-600"><X className="w-5 h-5" /></button>
            </div>

            <div className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-gray-500 mb-1">Workflow Name <span className="text-red-400">*</span></label>
                <input
                  value={newWfName}
                  onChange={e => setNewWfName(e.target.value)}
                  placeholder="e.g. Welcome Sequence"
                  className="w-full border border-gray-200 rounded-md px-3 py-2 text-sm focus:outline-none focus:border-[#111827]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-500 mb-1">Description</label>
                <textarea
                  value={newWfDesc}
                  onChange={e => setNewWfDesc(e.target.value)}
                  placeholder="Optional description..."
                  rows={2}
                  className="w-full border border-gray-200 rounded-md px-3 py-2 text-sm focus:outline-none focus:border-[#111827] resize-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-500 mb-1">Trigger</label>
                <select
                  value={newWfTrigger}
                  onChange={e => setNewWfTrigger(e.target.value)}
                  className="w-full border border-gray-200 rounded-md px-3 py-2 text-sm"
                >
                  <option value="subscribe">New Subscriber</option>
                  <option value="tag_added">Tag Added</option>
                  <option value="event">API event</option>
                  <option value="manual">Manual only</option>
                </select>
                {(newWfTrigger === "tag_added" || newWfTrigger === "event") && (
                  <div className="mt-2">
                    <input
                      value={newWfTagConfig}
                      onChange={e => setNewWfTagConfig(e.target.value)}
                      placeholder={newWfTrigger === "event" ? "Event name (e.g. post.published)" : "Tag name to listen for (e.g. customer)"}
                      className="w-full border border-gray-200 rounded-md px-3 py-2 text-sm focus:outline-none focus:border-[#111827]"
                    />
                    <p className="text-[10px] text-gray-400 mt-1">{newWfTrigger === "event" ? "Fires when your app posts this event to /api/v1/events." : "This workflow fires when a subscriber receives this exact tag."}</p>
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-500 mb-2">Starter Template</label>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { icon: "👋", name: "Welcome",      desc: "Onboard new subs",    trigger: "subscribe" },
                    { icon: "📝", name: "New Post",     desc: "Event from your app", trigger: "event" },
                    { icon: "🛒", name: "Purchase",     desc: "Event from your app", trigger: "event" },
                    { icon: "🏷️", name: "Tag Action",   desc: "React to tags",       trigger: "tag_added" },
                    { icon: "🎯", name: "Nurture",       desc: "Convert readers",     trigger: "subscribe" },
                    { icon: "⚡", name: "Blank",         desc: "Start from scratch",  trigger: newWfTrigger },
                  ].map(t => (
                    <button
                      key={t.name}
                      type="button"
                      onClick={() => { setNewWfName(prev => prev || t.name + " Sequence"); setNewWfTrigger(t.trigger) }}
                      className="border border-gray-200 hover:border-[#111827] rounded-lg p-2.5 text-center transition-colors"
                    >
                      <div className="text-2xl mb-1">{t.icon}</div>
                      <div className="text-xs font-semibold text-gray-700">{t.name}</div>
                      <div className="text-[10px] text-gray-400 mt-0.5">{t.desc}</div>
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex gap-3 mt-6">
              <button onClick={() => setShowNewWf(false)} className="flex-1 text-sm px-4 py-2 border border-gray-200 rounded-lg text-gray-600 hover:bg-gray-50">
                Cancel
              </button>
              <button
                onClick={handleCreateWorkflow}
                disabled={creatingWf || !newWfName.trim()}
                className="flex-1 flex items-center justify-center gap-2 text-sm px-4 py-2 bg-[#6366F1] text-white font-semibold rounded-lg hover:bg-[#4F46E5] disabled:opacity-50"
              >
                {creatingWf ? <Loader2 className="w-4 h-4 animate-spin" /> : "Create Workflow"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── ADD SUBSCRIBER MODAL ───────────────────────────────── */}
      {showAddSub && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm mx-4 p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-semibold text-[#111827]">Add Subscriber</h3>
              <button onClick={() => setShowAddSub(false)} className="text-gray-400 hover:text-gray-600"><X className="w-5 h-5" /></button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-gray-500 mb-1">Email <span className="text-red-400">*</span></label>
                <input
                  type="email"
                  value={addSubEmail}
                  onChange={e => setAddSubEmail(e.target.value)}
                  onKeyDown={e => e.key === "Enter" && handleAddSubscriber()}
                  placeholder="subscriber@example.com"
                  className="w-full border border-gray-200 rounded-md px-3 py-2 text-sm focus:outline-none focus:border-[#111827]"
                  autoFocus
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-500 mb-1">Name (optional)</label>
                <input
                  value={addSubName}
                  onChange={e => setAddSubName(e.target.value)}
                  onKeyDown={e => e.key === "Enter" && handleAddSubscriber()}
                  placeholder="First Last"
                  className="w-full border border-gray-200 rounded-md px-3 py-2 text-sm focus:outline-none focus:border-[#111827]"
                />
              </div>
            </div>
            <div className="flex gap-3 mt-5">
              <button onClick={() => setShowAddSub(false)} className="flex-1 text-sm px-4 py-2 border border-gray-200 rounded-lg text-gray-600 hover:bg-gray-50">
                Cancel
              </button>
              <button
                onClick={handleAddSubscriber}
                disabled={addingSubLoading || !addSubEmail.trim()}
                className="flex-1 flex items-center justify-center gap-2 text-sm px-4 py-2 bg-[#111827] text-white font-semibold rounded-lg hover:bg-[#1f2937] disabled:opacity-50"
              >
                {addingSubLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : "Add Subscriber"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
