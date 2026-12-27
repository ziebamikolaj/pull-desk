// Names for things, not secrets: in the demo nothing depends on these being the real SHA sums, only on them being the same each time.
const LENGTH = { sha1: 40, sha256: 64 }
export function createHash (kind) {
  const h = [0x811c9dc5, 0x9e3779b9, 0x85ebca6b, 0xc2b2ae35, 0x27d4eb2f, 0x165667b1, 0xd3a2646c, 0xfd7046c5]
  const it = { update (x) { for (const b of typeof x === 'string' ? new TextEncoder().encode(x) : x) for (let i = 0; i < 8; i++) h[i] = Math.imul(h[i] ^ (b + i), 0x01000193 + 2 * i) >>> 0; return it }, digest: () => h.map((n) => n.toString(16).padStart(8, '0')).join('').slice(0, LENGTH[kind]) }
  return it
}
export const randomBytes = (n) => crypto.getRandomValues(new Buffer(n))
export const randomUUID = () => crypto.randomUUID()
export default { createHash, randomBytes, randomUUID }
