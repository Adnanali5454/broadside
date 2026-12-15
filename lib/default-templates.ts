/** Starter email templates. Seeded on first boot (and from Templates > "Restore defaults"). */
import type { Block } from "@/lib/newsletter"

export interface TemplateSeed {
  name: string
  description: string
  category: string
  blocks: Block[]
}

const b = (prefix: string, blocks: Omit<Block, "id">[]): Block[] =>
  blocks.map((block, i) => ({ id: `tpl-${prefix}-${i + 1}`, ...block }) as Block)

export const DEFAULT_TEMPLATES: TemplateSeed[] = [
  {
    name: "Welcome",
    description: "First email for a new subscriber: say hello and set expectations",
    category: "welcome",
    blocks: b("wel", [
      { type: "heading", content: "Welcome aboard, {{first_name}}!", level: "h2", align: "left" },
      { type: "text", content: "Thanks for subscribing. Here is what to expect: one email a week, no spam, and you can leave any time with one click.", align: "left" },
      { type: "text", content: "Reply to this email and tell me what you would like to read about. I read every reply.", align: "left" },
      { type: "button", label: "Start with our best posts →", href: "https://example.com", align: "center", style: "primary" },
    ]),
  },
  {
    name: "Announcement",
    description: "A single update with one clear call to action",
    category: "newsletter",
    blocks: b("ann", [
      { type: "text", content: "Hi {{first_name}},", align: "left" },
      { type: "heading", content: "Quick update", level: "h2", align: "left" },
      { type: "text", content: "Write your announcement here. Keep it short: what changed, why it matters, what to do next.", align: "left" },
      { type: "button", label: "Learn more →", href: "https://example.com", align: "center", style: "primary" },
      { type: "divider" },
      { type: "text", content: "Best,\nThe team", align: "left" },
    ]),
  },
  {
    name: "Weekly Digest",
    description: "A roundup of links, updates and one highlighted read",
    category: "newsletter",
    blocks: b("dig", [
      { type: "text", content: "Hi {{first_name}},\n\nHere is what happened this week:", align: "left" },
      { type: "heading", content: "This week's highlights", level: "h2", align: "left" },
      { type: "text", content: "1. First highlight\n2. Second highlight\n3. Third highlight", align: "left" },
      { type: "divider" },
      { type: "heading", content: "Worth your time", level: "h3", align: "left" },
      { type: "columns", left: "<b>Read</b>\nA long read we loved this week.", right: "<b>Watch</b>\nA short video worth ten minutes." },
      { type: "button", label: "Read more →", href: "https://example.com", align: "left", style: "outline" },
      { type: "divider" },
      { type: "text", content: "Until next week,\nThe team", align: "left" },
    ]),
  },
  {
    name: "New Post",
    description: "Announce a new article, video or episode",
    category: "content",
    blocks: b("post", [
      { type: "text", content: "Hi {{first_name}},\n\nI just published something new that I think you will find useful:", align: "left" },
      { type: "heading", content: "Post title", level: "h2", align: "left" },
      { type: "text", content: "Two or three sentences on what the reader will learn.", align: "left" },
      { type: "button", label: "Read the full post →", href: "https://example.com", align: "center", style: "accent" },
    ]),
  },
  {
    name: "Product Launch",
    description: "Launch a product or feature with a quote and a strong CTA",
    category: "launch",
    blocks: b("launch", [
      { type: "heading", content: "It's here.", level: "h2", align: "center" },
      { type: "text", content: "After months of work, we are opening the doors today. Here is what you get:", align: "center" },
      { type: "text", content: "• Benefit one\n• Benefit two\n• Benefit three", align: "left" },
      { type: "quote", content: "The best tool we added this year.", author: "An early customer" },
      { type: "button", label: "Get early access →", href: "https://example.com", align: "center", style: "accent" },
    ]),
  },
  {
    name: "Re-engagement",
    description: "Win back subscribers who have not opened in a while",
    category: "re-engagement",
    blocks: b("re", [
      { type: "text", content: "Hi {{first_name}},", align: "left" },
      { type: "text", content: "We have not seen you open our emails in a while, and that is okay. Inboxes get busy.", align: "left" },
      { type: "text", content: "If you still want to hear from us, click below. If not, no hard feelings: the unsubscribe link is at the bottom.", align: "left" },
      { type: "button", label: "Yes, keep me subscribed", href: "https://example.com", align: "center", style: "primary" },
    ]),
  },
]
