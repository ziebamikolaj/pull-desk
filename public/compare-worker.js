// Finds what changed between two pictures and what only moved. Runs in a worker; the same functions run in the tests.
// A picture is { w, h, d }: one number per pixel (RGBA), row by row.

const FAR = 36 // summed over the channels: more than this is a different colour
const PALE = 3 // more than this is another shade, when a whole area has it
const CELL = 12
const PW = 16, PH = 6 // the patch that has to be found again to prove a move
const MOVES = 8

const gap = (u, v) => u === v ? 0 : Math.abs((u & 255) - (v & 255)) + Math.abs((u >> 8 & 255) - (v >> 8 & 255)) + Math.abs((u >> 16 & 255) - (v >> 16 & 255)) + Math.abs((u >>> 24) - (v >>> 24))
const far = (u, v) => u !== v && gap(u, v) > FAR

/** The whole answer: { same } or { items, moves }. An item is { kind, now, was, move, box, px, speck }: `now` are boxes on the new picture,
 *  `was` boxes on the old one, `move` how far the old picture has to go to line up here, `box` everything together, on the new picture. */
export function changes (a, b) {
  if (equal(a, b)) return { same: true, items: [], moves: [] }
  const ma = differs(a, b); const mb = differs(b, a) // 0 like before, 1 different, 2 and up: explained by the move with that mark
  shades(a, b, ma, mb)
  const moves = findMoves(a, b, ma, mb)
  const gone = boxes(ma, a.w, a.h); const fresh = boxes(mb, b.w, b.h)
  let items = pair(a, b, gone, fresh, moves)
  // a small part that went its own way is a change, a page that scrolled or made room is not
  const large = moves.filter((m) => m.large); const moved = (m) => ({ kind: 'moved', now: [m.box], was: [back(m)], move: [m.dx, m.dy], px: m.px })
  items.push(...moves.filter((m) => !m.large && !large.some((l) => Math.abs(l.dx - m.dx) + Math.abs(l.dy - m.dy) < 3)).map(moved))
  items.push(...faint(a, b, mb, moves, 14, 8, 96)) // a border in another shade
  if (!items.length) items = [...pair(a, b, boxes(ma, a.w, a.h, 1, 1), boxes(mb, b.w, b.h, 1, 1), moves), ...faint(a, b, mb, moves, 0, 1, 1)] // not equal, so there is something: down to one pixel
  if (!items.length) items = moves.map(moved)
  const all = group(items); const real = all.filter((i) => !(i.speck && (i.kind === 'new' || i.kind === 'gone') && large.some((m) => elsewhere(a, b, i, m))))
  return { same: false, items: real.length ? real : all, moves: large.map(({ dx, dy, px, box }) => ({ dx, dy, px, box })).sort((p, q) => q.px - p.px) }
}
/** Only "differs at the same place": fast, for pictures that are too big for the whole answer. */
export function simple (a, b) {
  if (equal(a, b)) return { same: true, items: [], moves: [] }
  const ma = differs(a, b); const mb = differs(b, a); shades(a, b, ma, mb)
  const w = Math.max(a.w, b.w); const h = Math.max(a.h, b.h); const m = new Uint8Array(w * h)
  for (const [p, q] of [[a, ma], [b, mb]]) for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) if (q[y * p.w + x]) m[y * w + x] = 1
  const found = (...few) => boxes(m, w, h, ...few).map((r) => ({ kind: 'changed', now: [r], was: [r], move: [0, 0], px: r.px }))
  let items = found(); if (!items.length) items = [...found(1, 1), ...faint(a, b, mb, [], 0, 1, 1)]
  return { same: false, simple: true, items: group(items), moves: [] }
}

const NEAR = 24
/** Pieces next to each other are one change: nobody wants to step through the four corners of a card. */
function group (l) {
  for (const i of l) { i.parts = [...i.now, ...i.was.map((r) => ({ ...r, x: r.x + i.move[0], y: r.y + i.move[1] }))]; i.box = around(i.parts) }
  for (let again = true; again;) {
    again = false
    for (let i = 0; i < l.length; i++) for (let j = i + 1; j < l.length; j++) {
      const p = l[i]; const q = l[j]; if (!touch(p.box, q.box, NEAR) || !p.parts.some((x) => q.parts.some((y) => touch(x, y, NEAR))) || p.kind === 'out' !== (q.kind === 'out')) continue
      const main = p.px >= q.px ? p : q
      l[i] = { kind: p.kind === q.kind ? p.kind : 'changed', now: [...p.now, ...q.now], was: [...p.was, ...q.was], move: main.move, parts: [...p.parts, ...q.parts], box: around([p.box, q.box]), px: p.px + q.px }
      l.splice(j--, 1); again = true
    }
  }
  for (const i of l) { i.speck = i.box.w * i.box.h < 1600; delete i.parts; delete i.box.px }
  return l.sort((p, q) => p.speck - q.speck || p.box.y - q.box.y || p.box.x - q.box.x) // from top to bottom, specks last
}
/** A speck on the edge of something that moved: in the other picture it is there to the pixel, and it has left that place, so nothing came or went.
 *  If it is still there too, this is a second one like it, and that is new. */
function elsewhere (a, b, { kind, box, move: [x, y] }, { dx, dy }) {
  const [p, q, ox, oy, sx, sy] = kind === 'new' ? [b, a, box.x, box.y, -dx, -dy] : [a, b, box.x - x, box.y - y, dx, dy]
  let left = false
  for (let j = oy; j < oy + box.h; j++) for (let i = ox; i < ox + box.w; i++) {
    const u = i + sx; const v = j + sy
    if (i < 0 || j < 0 || i >= p.w || j >= p.h || u < 0 || v < 0 || u >= q.w || v >= q.h || gap(p.d[j * p.w + i], q.d[v * q.w + u]) > PALE) return false
    if (u >= p.w || v >= p.h || gap(p.d[v * p.w + u], q.d[v * q.w + u]) > PALE) left = true
  }
  return left
}
const back = (m) => ({ ...m.box, x: m.box.x - m.dx, y: m.box.y - m.dy })
function equal (a, b) { if (a.w !== b.w || a.h !== b.h) return false; for (let i = 0; i < a.d.length; i++) if (a.d[i] !== b.d[i]) return false; return true }

function differs (p, q) {
  const m = new Uint8Array(p.w * p.h)
  for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) if (x >= q.w || y >= q.h || far(p.d[y * p.w + x], q.d[y * q.w + x])) m[y * p.w + x] = 1
  return m
}
/** White card -> pale grey: no pixel is far off, but nearly every pixel of a cell is a little off. */
function shades (a, b, ma, mb) {
  const w = Math.min(a.w, b.w); const h = Math.min(a.h, b.h)
  for (let cy = 0; cy + CELL <= h; cy += CELL) for (let cx = 0; cx + CELL <= w; cx += CELL) {
    if (!shaded(a, b, cx, cy, 0, 0)) continue
    for (let y = cy; y < cy + CELL; y++) for (let x = cx; x < cx + CELL; x++) { ma[y * a.w + x] = 1; mb[y * b.w + x] = 1 }
  }
}
/** Is this cell of the new picture another shade than the place it came from? */
function shaded (a, b, cx, cy, dx, dy) {
  let n = 0
  for (let y = cy; y < cy + CELL; y++) {
    for (let x = cx; x < cx + CELL; x++) {
      const xa = x - dx; const ya = y - dy; if (x >= b.w || y >= b.h || xa < 0 || ya < 0 || xa >= a.w || ya >= a.h) continue
      const u = a.d[ya * a.w + xa]; const v = b.d[y * b.w + x]; if (u !== v && gap(u, v) > PALE) n++
    }
    if (n < (y - cy + 1) * CELL * 0.8) return false
  }
  return n >= CELL * CELL * 0.9
}

// ---- moves
const grey = (m) => { const g = new Uint8Array(m.d.length); for (let i = 0; i < g.length; i++) { const v = m.d[i]; g[i] = ((v & 255) * 5 + (v >> 8 & 255) * 9 + (v >> 16 & 255) * 2) >> 4 } return g }
/** Rolling hash of the PW x PH patch that starts at every pixel. */
function hashes (g, w, h) {
  const out = new Int32Array(w * h); const M = 1000003; const N = 92821; let P = 1; let Q = 1
  for (let i = 1; i < PW; i++) P = Math.imul(P, M)
  for (let i = 0; i < PH; i++) Q = Math.imul(Q, N)
  const ring = Array.from({ length: PH }, () => new Int32Array(w)); const sum = new Int32Array(w)
  for (let y = 0; y < h; y++) {
    const row = ring[y % PH]; const old = row.slice(); let s = 0; const o = y * w
    for (let x = 0; x < w; x++) { if (x >= PW) s = (s - Math.imul(g[o + x - PW], P)) | 0; s = (Math.imul(s, M) + g[o + x]) | 0; if (x >= PW - 1) row[x - PW + 1] = s }
    for (let x = 0; x <= w - PW; x++) { sum[x] = (Math.imul(sum[x], N) + row[x] - Math.imul(old[x], Q)) | 0; if (y >= PH - 1) out[o - (PH - 1) * w + x] = sum[x] }
  }
  return out
}
function textured (g, w, x, y) { let k = 0; const o = y * w + x; for (let yy = 0; yy < PH; yy += 2) for (let xx = 1; xx < PW; xx++) if (Math.abs(g[o + yy * w + xx] - g[o + yy * w + xx - 1]) > 12) k++; return k >= 5 }

function findMoves (a, b, ma, mb) {
  let n = 0; for (const m of [ma, mb]) for (let i = 0; i < m.length; i++) n += m[i]
  if (n <= 400) return []
  const gb = grey(b); const ha = hashes(grey(a), a.w, a.h); const hb = hashes(gb, b.w, b.h)
  // patches of the new picture that are different here: where in the old one were they?
  const want = new Map(); const bits = new Uint8Array(1 << 20); const anchors = []
  for (let y = 0; y + PH <= b.h; y += 4) for (let x = 0; x + PW <= b.w; x += 8) {
    const i = y * b.w + x; if ((!mb[i + 3 * b.w + 8] && !mb[i + 4] && !mb[i + 5 * b.w + 12]) || !textured(gb, b.w, x, y)) continue
    const h = hb[i]; if (!want.has(h)) { want.set(h, []); bits[h >>> 12] = 1 } anchors.push([x, y, h])
  }
  for (let y = 0; y + PH <= a.h; y++) for (let x = 0; x + PW <= a.w; x++) { const h = ha[y * a.w + x]; if (bits[h >>> 12]) { const l = want.get(h); if (l && l.length < 12) l.push(x, y) } }
  const votes = new Map()
  for (const [x, y, h] of anchors) { const l = want.get(h); if (!l.length || l.length >= 12) continue; for (let k = 0; k < l.length; k += 2) { const key = (x - l[k] + 65536) * 262144 + (y - l[k + 1] + 131072); votes.set(key, (votes.get(key) ?? 0) + 2 / l.length) } }
  const moves = []
  for (const [k, v] of [...votes].sort((p, q) => q[1] - p[1])) { if (v < 6 || moves.length >= MOVES) break; const dx = Math.floor(k / 262144) - 65536; const dy = k % 262144 - 131072; if (dx || dy) moves.push({ dx, dy, mark: moves.length + 2 }) }
  for (const m of moves) spread(a, b, ma, mb, m, anchors.filter(([x, y, h]) => { const l = want.get(h); for (let k = 0; k < l.length; k += 2) if (x - l[k] === m.dx && y - l[k + 1] === m.dy) return true; return false }))
  const real = moves.filter((m) => m.px); for (const m of real) if (m.large) settle(a, b, ma, mb, m)
  return real
}

/** What a move needs besides equal pixels: that the thing left its old place, and that its new place was not taken before. */
function proof (a, b, ma, mb, { dx, dy }) {
  const aw = a.w; const bw = b.w
  const inA = (x, y) => x >= 0 && y >= 0 && x < a.w && y < a.h; const inB = (x, y) => x >= 0 && y >= 0 && x < b.w && y < b.h
  const ink = (p, x, y) => (x > 0 && far(p.d[y * p.w + x], p.d[y * p.w + x - 1])) || (y > 0 && far(p.d[y * p.w + x], p.d[(y - 1) * p.w + x]))
  // Did it leave its old place? If it is still there, the new one is a copy, and a copy is new. In a row of equal things the end of the row decides.
  const leaves = (x, y) => { for (let k = 0; k < 400; k++) { if (!inA(x, y)) return true; const v = ma[y * aw + x]; if (v) return v === 1; if (!inB(x, y)) return false; if (!inA(x - dx, y - dy)) return true; if (far(b.d[y * bw + x], a.d[(y - dy) * aw + x - dx])) return false; x -= dx; y -= dy } return false }
  const comes = (x, y) => { for (let k = 0; k < 400; k++) { if (!inB(x, y)) return true; const v = mb[y * bw + x]; if (v) return v === 1; if (!inA(x, y)) return false; if (!inB(x + dx, y + dy)) return true; if (far(a.d[y * aw + x], b.d[(y + dy) * bw + x + dx])) return false; x += dx; y += dy } return false }
  return { inA, inB, ink, leaves, comes }
}
/** A leftover that fits a large move in every pixel moved with it, the move only had no way to get there. */
function settle (a, b, ma, mb, m) {
  const { inA, inB, ink, leaves, comes } = proof(a, b, ma, mb, m); const { dx, dy } = m
  const go = (p, q, mark, sx, sy, inside, there) => {
    for (const r of boxes(mark, p.w, p.h)) {
      const list = []; let left = 0; let stayed = 0; let ok = true
      for (let y = r.y; ok && y < r.y + r.h; y++) for (let x = r.x; ok && x < r.x + r.w; x++) {
        const i = y * p.w + x; if (mark[i] !== 1) continue
        const u = x + sx; const v = y + sy; ok = inside(u, v) && gap(p.d[i], q.d[v * q.w + u]) <= PALE
        if (ok && ink(p, x, y)) there(u, v) ? left++ : stayed++
        list.push(i)
      }
      if (ok && left > 3 && left > stayed * 5) for (const i of list) mark[i] = m.mark
    }
  }
  go(b, a, mb, -dx, -dy, inA, leaves); go(a, b, ma, dx, dy, inB, comes)
}
/** Follows one move from the places that prove it over everything it explains, and marks those pixels. */
function spread (a, b, ma, mb, m, seeds) {
  const { dx, dy } = m; const cw = Math.ceil(b.w / CELL); const ch = Math.ceil(b.h / CELL); const aw = a.w; const bw = b.w
  const { inA, ink, leaves, comes } = proof(a, b, ma, mb, m)
  // per cell: 0 nothing differs here, 1 explained, 2 not explained, 3 the thing is also still where it was (or has another shade now), 4 one of several equal things is gone
  const known = new Uint8Array(cw * ch).fill(9); const inks = new Uint8Array(cw * ch)
  const judge = (c) => {
    if (known[c] !== 9) return known[c]
    const cx = c % cw; const cy = (c - cx) / cw; let n = 0, bad = 0, moved = 0, copy = 0, lost = 0
    for (let y = cy * CELL; y < Math.min(b.h, cy * CELL + CELL); y++) for (let x = cx * CELL; x < Math.min(b.w, cx * CELL + CELL); x++) {
      const xa = x - dx; const ya = y - dy; const i = y * bw + x; const j = ya * aw + xa; const has = inA(xa, ya)
      if (!mb[i] && !(has && ma[j])) continue
      n++; if (!has || far(b.d[i], a.d[j])) { bad++; continue }
      if (!ink(b, x, y)) continue
      if (mb[i] === 1) ma[j] === 1 || leaves(xa, ya) ? moved++ : copy++
      else if (ma[j] === 1) comes(x, y) ? moved++ : lost++
    }
    inks[c] = moved
    return known[c] = !n ? 0 : copy > moved ? 3 : lost > moved ? 4 : bad * 5 > n ? 2 : shaded(a, b, cx * CELL, cy * CELL, dx, dy) ? 3 : 1
  }
  const step = new Uint8Array(cw * ch).fill(255); const todo = []
  for (const [x, y] of seeds) for (const xx of [x + 4, x + 12]) { const c = Math.floor((y + 3) / CELL) * cw + Math.floor(xx / CELL); if (step[c] && judge(c) < 3) { step[c] = 0; todo.push(c) } }
  // it may cross two cells where nothing differs
  for (let q = 0; q < todo.length; q++) {
    const c = todo[q]; const x = c % cw; const y = (c - x) / cw
    for (const [u, v] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) { if (u < 0 || v < 0 || u >= cw || v >= ch) continue; const j = v * cw + u; const s = judge(j); if (s > 1) continue; const d = s === 1 ? 0 : step[c] + 1; if (d > 2 || step[j] <= d) continue; step[j] = d; todo.push(j) }
  }
  // one cell of margin, so that a cell with both a move and a change is split pixel by pixel
  const zone = new Uint8Array(cw * ch); let cells = 0; m.ink = 0
  for (let c = 0; c < zone.length; c++) {
    if (step[c] === 255) continue
    zone[c] = 1; if (step[c]) continue
    cells++; m.ink += inks[c]; const x = c % cw; const y = (c - x) / cw
    for (let j = Math.max(0, y - 1); j <= Math.min(ch - 1, y + 1); j++) for (let i = Math.max(0, x - 1); i <= Math.min(cw - 1, x + 1); i++) { judge(j * cw + i); zone[j * cw + i] = 1 }
  }
  let x0 = b.w, y0 = b.h, x1 = 0, y1 = 0; m.px = 0
  const explained = (each) => {
    for (let y = Math.max(0, dy); y < Math.min(b.h, a.h + dy); y++) for (let x = Math.max(0, dx); x < Math.min(b.w, a.w + dx); x++) {
      const c = Math.floor(y / CELL) * cw + Math.floor(x / CELL); if (!zone[c]) continue
      const i = y * bw + x; const j = (y - dy) * aw + x - dx; if ((mb[i] === 1 || ma[j] === 1) && !far(b.d[i], a.d[j])) each(i, j, known[c], x, y)
    }
  }
  explained((i, j, k) => { if (k !== 3 && mb[i] === 1) m.px++ })
  if (m.ink < Math.max(60, Math.min(4000, m.px * 0.1))) { m.px = 0; return } // plain areas fit on each other anywhere, that proves nothing
  explained((i, j, k, x, y) => {
    if (k !== 3 && mb[i] === 1) { mb[i] = m.mark; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y) }
    if (k < 3 && ma[j] === 1) ma[j] = m.mark
  })
  m.box = { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 }
  m.large = m.box.w * m.box.h >= b.w * b.h * 0.08 && cells >= 40
}

// ---- boxes and pairs
function boxes (m, w, h, least = 2, total = 4) {
  const cw = Math.ceil(w / CELL); const ch = Math.ceil(h / CELL); const n = new Uint16Array(cw * ch)
  for (let y = 0; y < h; y++) { const c = Math.floor(y / CELL) * cw; for (let x = 0; x < w; x++) if (m[y * w + x] === 1) n[c + Math.floor(x / CELL)]++ }
  const seen = new Uint8Array(n.length); const r = []
  for (let i = 0; i < n.length; i++) {
    if (n[i] < least || seen[i]) continue
    let x0 = cw, y0 = ch, x1 = 0, y1 = 0, px = 0; const todo = [i]; seen[i] = 1
    while (todo.length) {
      const k = todo.pop(); const x = k % cw; const y = (k - x) / cw; px += n[k]
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y)
      for (let dy = -1; dy <= 1; dy++) for (let dx = -2; dx <= 2; dx++) { const u = x + dx; const v = y + dy; if (u < 0 || v < 0 || u >= cw || v >= ch) continue; const j = v * cw + u; if (n[j] >= least && !seen[j]) { seen[j] = 1; todo.push(j) } }
    }
    if (px < total) continue
    const x = Math.max(0, x0 * CELL - 4); const y = Math.max(0, y0 * CELL - 4); r.push({ x, y, w: Math.min(w, (x1 + 1) * CELL + 4) - x, h: Math.min(h, (y1 + 1) * CELL + 4) - y, px })
  }
  return joined(r)
}
/** Boxes that touch are one change. */
function joined (r) {
  for (let again = true; again;) {
    again = false
    for (let i = 0; i < r.length; i++) for (let j = i + 1; j < r.length; j++) if (touch(r[i], r[j], 0)) { r[i] = around([r[i], r[j]]); r.splice(j--, 1); again = true }
  }
  return r.sort((p, q) => p.y - q.y || p.x - q.x)
}
const touch = (p, q, by) => p.x <= q.x + q.w + by && q.x <= p.x + p.w + by && p.y <= q.y + q.h + by && q.y <= p.y + p.h + by
export function around (l) { const x = Math.min(...l.map((r) => r.x)); const y = Math.min(...l.map((r) => r.y)); return { x, y, w: Math.max(...l.map((r) => r.x + r.w)) - x, h: Math.max(...l.map((r) => r.y + r.h)) - y, px: l.reduce((s, r) => s + (r.px ?? 0), 0) } }

/** Which move did the surroundings of this box make? */
function follow (a, b, moves, r, isNew) {
  const R = 48; let best = { dx: 0, dy: 0 }; let most = -1
  for (const s of [best, ...moves]) {
    let n = 0
    for (let y = Math.max(1, r.y - R); y < r.y + r.h + R; y += 2) for (let x = Math.max(1, r.x - R); x < r.x + r.w + R; x += 2) {
      const bx = isNew ? x : x + s.dx; const by = isNew ? y : y + s.dy; const ax = bx - s.dx; const ay = by - s.dy
      if (ax < 1 || ay < 0 || bx < 1 || by < 0 || ax >= a.w || ay >= a.h || bx >= b.w || by >= b.h) continue
      const v = b.d[by * b.w + bx]; if (far(v, b.d[by * b.w + bx - 1]) && !far(v, a.d[ay * a.w + ax])) n++
    }
    if (n > most * 1.1) { most = n; best = s }
  }
  return best
}
const middle = (r, s, p) => { const x = r.x + r.w / 2 + s.dx; const y = r.y + r.h / 2 + s.dy; return x >= 0 && y >= 0 && x < p.w && y < p.h }
/** One change = what went and what came at the same place, once the old picture is moved like its surroundings. */
function pair (a, b, gone, fresh, moves) {
  const l = fresh.map((r) => ({ s: follow(a, b, moves, r, true), now: r, was: [] }))
  for (const r of gone) {
    const s = follow(a, b, moves, r, false); const t = { ...r, x: r.x + s.dx, y: r.y + s.dy }
    const m = l.find((c) => c.now && c.s.dx === s.dx && c.s.dy === s.dy && touch(t, c.now, CELL)); if (m) m.was.push(r); else l.push({ s, now: null, was: [r] })
  }
  return l.map(({ s, now, was }) => {
    const px = (now?.px ?? 0) + was.reduce((n, r) => n + r.px, 0); const moved = s.dx || s.dy
    if (!now) return middle(was[0], s, b) ? { kind: 'gone', now: [], was, move: [s.dx, s.dy], px } : { kind: 'out', now: [], was, move: [0, 0], px } // out of the picture: look at it where it was
    return { kind: was.length ? 'changed' : moved && !middle(now, { dx: -s.dx, dy: -s.dy }, a) ? 'in' : 'new', now: [now], was, move: [s.dx, s.dy], px }
  })
}
/** Differences too weak to count pixel by pixel. With the lowest limits: anything at all, so that nobody reads "no difference" when there is one. */
function faint (a, b, mb, moves, above, least, total) {
  const m = new Uint8Array(b.w * b.h); const ways = [{ dx: 0, dy: 0 }, ...moves]
  for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) {
    const i = y * b.w + x; if (mb[i] === 1) continue
    m[i] = 1
    for (const { dx, dy } of ways) { const xa = x - dx; const ya = y - dy; if (xa >= 0 && ya >= 0 && xa < a.w && ya < a.h && gap(b.d[i], a.d[ya * a.w + xa]) <= above) { m[i] = 0; break } }
  }
  return boxes(m, b.w, b.h, least, total).map((r) => { const { dx, dy } = follow(a, b, moves, r, true); return { kind: 'faint', now: [r], was: [{ ...r, x: r.x - dx, y: r.y - dy }], move: [dx, dy], px: r.px } })
}

// ---- the worker
async function pixels (src) {
  const r = await fetch(src, { signal: AbortSignal.timeout(30000) }); if (!r.ok) throw new Error('picture')
  const i = await createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' })
  const x = new OffscreenCanvas(i.width, i.height).getContext('2d', { willReadFrequently: true }); x.drawImage(i, 0, 0)
  const p = { w: i.width, h: i.height, d: new Uint32Array(x.getImageData(0, 0, i.width, i.height).data.buffer) }; i.close(); return p
}
if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) {
  self.onmessage = async ({ data: { id, before, after } }) => {
    try {
      const [a, b] = await Promise.all([pixels(before), pixels(after)]); const size = { w: b.w, h: b.h, aw: a.w, ah: a.h }; postMessage({ id, loaded: true }) // the time limit counts from here, not from a slow network
      if (a.d.length + b.d.length > 2e6) postMessage({ id, first: { ...simple(a, b), ...size } }) // a big one may not finish in time
      postMessage({ id, done: a.d.length + b.d.length > 5e7 ? null : { ...changes(a, b), ...size } })
    } catch (e) { postMessage({ id, error: e.message }) }
  }
}
