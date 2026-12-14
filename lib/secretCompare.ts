/**
 * Compare two strings without returning early on the first mismatch.
 * Digests are fixed-length, so the final XOR loop does not depend on
 * where the inputs differ. An empty or oversized value never matches,
 * which keeps a missing ASSISTANT_API_KEY from authenticating anyone.
 */
const MAX_SECRET_LENGTH = 512

export async function secretsMatch(
  provided: string | null | undefined,
  expected: string | null | undefined,
): Promise<boolean> {
  if (typeof provided !== 'string' || typeof expected !== 'string') return false
  if (!provided || !expected) return false
  if (provided.length > MAX_SECRET_LENGTH || expected.length > MAX_SECRET_LENGTH) return false

  const enc = new TextEncoder()
  const [left, right] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(provided)),
    crypto.subtle.digest('SHA-256', enc.encode(expected)),
  ])
  const a = new Uint8Array(left)
  const b = new Uint8Array(right)
  let mismatch = a.length ^ b.length
  const length = Math.max(a.length, b.length)
  for (let i = 0; i < length; i++) {
    mismatch |= (a[i] ?? 0) ^ (b[i] ?? 0)
  }
  return mismatch === 0
}
