/**
 * Short HMAC signatures for links that land in people's inboxes (open pixels, click
 * redirects, confirmation links). Keyed with SESSION_SECRET, compared in constant time.
 */
import crypto from "crypto"

function key(): string {
  const s = process.env.SESSION_SECRET
  if (!s || s.length < 32) throw new Error("SESSION_SECRET must be set to at least 32 characters")
  return s
}

export function signParts(...parts: (string | number)[]): string {
  return crypto.createHmac("sha256", key()).update(parts.map(String).join("\u0000")).digest("base64url").slice(0, 22)
}

export function verifyParts(sig: string | null | undefined, ...parts: (string | number)[]): boolean {
  if (!sig || sig.length !== 22) return false
  const expected = Buffer.from(signParts(...parts))
  const given = Buffer.from(sig)
  return expected.length === given.length && crypto.timingSafeEqual(expected, given)
}
