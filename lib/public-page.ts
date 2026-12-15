// lib/public-page.ts
// Small branded HTML pages for links that open in a browser (unsubscribe, confirm).
import { escapeHtml, safeUrl, type Brand } from "@/lib/newsletter"

export function publicPage(opts: {
  brand: Brand
  title: string
  /** Trusted HTML: callers escape every user value they place in it. */
  body: string
  status?: number
}): Response {
  const { brand } = opts
  const site = brand.siteUrl ? safeUrl(brand.siteUrl, "") : ""
  const initial = escapeHtml((brand.name.trim()[0] || "N").toUpperCase())
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<meta name="robots" content="noindex" />
<title>${escapeHtml(opts.title)} · ${escapeHtml(brand.name)}</title>
</head>
<body style="margin:0;background:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#111827;">
  <main style="max-width:480px;margin:72px auto;padding:40px 32px;background:#fff;border-radius:16px;box-shadow:0 1px 3px rgba(0,0,0,.08);text-align:center;">
    <div style="width:48px;height:48px;margin:0 auto 20px;border-radius:12px;background:${brand.color};color:${brand.accent};font-size:24px;font-weight:700;line-height:48px;">${initial}</div>
    <h1 style="font-size:22px;margin:0 0 12px;">${escapeHtml(opts.title)}</h1>
    ${opts.body}
    ${site ? `<p style="margin-top:28px;font-size:13px;"><a href="${escapeHtml(site)}" style="color:#6b7280;">Back to ${escapeHtml(brand.name)}</a></p>` : ""}
  </main>
</body>
</html>`
  return new Response(html, {
    status: opts.status ?? 200,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
  })
}

export const P = (text: string) => `<p style="font-size:15px;line-height:1.6;color:#4b5563;margin:0 0 8px;">${text}</p>`
