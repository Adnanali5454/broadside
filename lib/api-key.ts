// lib/api-key.ts
// Bearer-token check for the server-to-server API (/api/v1/*). The key lives in BROADSIDE_API_KEY.
import { timingSafeEqual, createHash } from "node:crypto"

export function apiKeyConfigured(): boolean {
  return (process.env.BROADSIDE_API_KEY || "").length >= 24
}

export function apiKeyAuthorized(authorization: string | null): boolean {
  const expected = process.env.BROADSIDE_API_KEY || ""
  if (expected.length < 24 || !authorization) return false
  const match = /^Bearer\s+(.+)$/i.exec(authorization.trim())
  if (!match) return false
  // Compare fixed-length digests so the comparison time does not depend on the key length.
  const a = createHash("sha256").update(match[1]).digest()
  const b = createHash("sha256").update(expected).digest()
  return timingSafeEqual(a, b)
}
