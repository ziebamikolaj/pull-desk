// Reads a patch, finds out what really changed, and turns it into rows of a table. Nothing here touches the page.
import hljs from '/vendor/hljs.js'
import { esc } from '/util.js'

// ---- reading
/** A patch as hunks of rows: `t` is ' ', '+' or '-', `o` and `n` the line numbers before and after, `s` the text. */
export function parse (patch) {
  const hunks = []; let h; let o; let n
  for (const line of (patch ?? '').split('\n')) {
    const full = !h || (o >= h.o + h.oc && n >= h.n + h.nc)
    const m = full && /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@ ?(.*)$/.exec(line)
    if (m) {
      h = { o: Number(m[1]), n: Number(m[3]), oc: Number(m[2] ?? 1), nc: Number(m[4] ?? 1), head: m[5], rows: [] }
      if (!h.oc) h.o++; if (!h.nc) h.n++ // git names the line before an empty side
      o = h.o; n = h.n; hunks.push(h); continue
    }
    if (line[0] === '\\') { if (h?.rows.length) h.rows.at(-1).bare = true; continue }
    if (full) continue
    const t = line[0] ?? ' '; const s = line.slice(1)
    if (t === '+') h.rows.push({ t, n: n++, s }); else if (t === '-') h.rows.push({ t, o: o++, s }); else if (t === ' ') h.rows.push({ t, o: o++, n: n++, s })
  }
  return hunks
}

// ---- which removed line became which added line
const split = (s) => s.match(/^\s|(?<=^\s+)\s|[\p{L}\p{N}_]+|\s+|[^\p{L}\p{N}_\s]/gu) ?? [] // the indent letter by letter, so that only the added part is marked
/** Which characters changed between two versions of a line; null when the lines have little in common. */
export function words (a, b) {
  const x = split(a); const y = split(b); if (!x.length || !y.length) return null
  let top = 0; while (top < x.length && top < y.length && x[top] === y[top]) top++
  let end = 0; while (end < x.length - top && end < y.length - top && x.at(-1 - end) === y.at(-1 - end)) end++
  // only the middle needs comparing, so long lines are cheap; a middle that is still huge counts as changed
  const r = x.length - end - top; const c = y.length - end - top; const w = c + 1; const small = r * c <= 4e6; const m = small ? new Uint16Array((r + 1) * w) : null
  if (small) for (let i = r - 1; i >= 0; i--) for (let j = c - 1; j >= 0; j--) m[i * w + j] = x[top + i] === y[top + j] ? m[(i + 1) * w + j + 1] + 1 : Math.max(m[(i + 1) * w + j], m[i * w + j + 1])
  const del = []; const add = []; let i = 0; let j = 0; let p = 0; let q = 0; let same = 0
  // two changed words with only a space between them read as one change
  const push = (l, s, from, to) => { const z = l.at(-1); if (z && !s.slice(z[1], from).trim()) z[1] = to; else l.push([from, to]) }
  const keep = () => { if (x[i].trim()) same += x[i].length; p += x[i++].length; q += y[j++].length }
  while (i < top) keep()
  while (i < top + r || j < top + c) {
    if (small && i < top + r && j < top + c && x[i] === y[j]) keep()
    else if (j >= top + c || (i < top + r && (!small || m[(i - top + 1) * w + j - top] >= m[(i - top) * w + j - top + 1]))) { push(del, a, p, p + x[i].length); p += x[i++].length } else { push(add, b, q, q + y[j].length); q += y[j++].length }
  }
  while (i < x.length) keep()
  const size = Math.max(a.replace(/\s/g, '').length, b.replace(/\s/g, '').length)
  return size && same / size > 0.35 ? { del, add } : null
}
function bag (s) { const m = new Map(); let size = 0; for (const t of split(s)) if (t.trim()) { m.set(t, (m.get(t) ?? 0) + t.length); size += t.length } return { m, size } }
function alike (a, b) { if (!a.size || !b.size) return 0; let same = 0; for (const [t, c] of a.m) same += Math.min(c, b.m.get(t) ?? 0); return same / Math.max(a.size, b.size) }
/** Pairs removed with added lines by how alike they are, keeping their order. */
export function align (dels, adds) {
  const cells = dels.length * adds.length; if (!cells) return []
  if (cells > 40000 && dels.length > 1 && adds.length > 1) { // very long rewrites: in slices
    const k = Math.min(dels.length, adds.length, Math.ceil(Math.sqrt(cells / 40000)) + 1); const cut = (l, i) => l.slice(Math.round(i * l.length / k), Math.round((i + 1) * l.length / k)); const out = []
    for (let i = 0; i < k; i++) out.push(...align(cut(dels, i), cut(adds, i)))
    return out
  }
  const x = dels.map((r) => bag(r.s)); const y = adds.map((r) => bag(r.s)); const w = y.length + 1
  const gain = new Float64Array(cells); const m = new Float64Array((x.length + 1) * w)
  for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--) {
    const g = (alike(x[i], y[j]) - 0.35) * (0.3 + Math.min(60, x[i].size) / 60); gain[i * y.length + j] = g
    m[i * w + j] = Math.max(m[(i + 1) * w + j], m[i * w + j + 1], g > 0 ? m[(i + 1) * w + j + 1] + g : 0)
  }
  const out = []
  for (let i = 0, j = 0; i < x.length && j < y.length;) {
    const g = gain[i * y.length + j]
    if (g > 0 && m[i * w + j] === m[(i + 1) * w + j + 1] + g) out.push([dels[i++], adds[j++]]); else if (m[(i + 1) * w + j] >= m[i * w + j + 1]) i++; else j++
  }
  return out
}
/** Marks what belongs together and which words changed in it. */
export function pair (hunks) {
  for (const { rows } of hunks) for (let i = 0; i < rows.length;) {
    if (rows[i].t === ' ') { i++; continue }
    const dels = []; const adds = []; while (rows[i]?.t === '-') dels.push(rows[i++]); while (rows[i]?.t === '+') adds.push(rows[i++])
    for (const [d, a] of align(dels, adds)) { const w = words(d.s, a.s); if (w) { d.pair = a; a.pair = d; d.w = w.del; a.w = w.add } }
  }
  return hunks
}

// ---- code that only went somewhere else
const letters = (s) => (s.match(/[\p{L}\p{N}]/gu) ?? []).length
/** Marks runs of 3 or more equal lines that were removed in one place and added in another, across all files. */
export function findMoves (files) {
  const gone = new Map(); const added = []
  for (const { path, hunks } of files) for (const { rows } of hunks) rows.forEach((r, i) => {
    const k = r.t === ' ' ? '' : r.s.trim(); if (!k) return
    const x = { r, k, path, rows, i }
    if (r.t === '+') added.push(x); else if (gone.has(k)) gone.get(k).push(x); else gone.set(k, [x])
  })
  if (added.length > 60000) return
  const free = (r, t) => r?.t === t && !r.moved && !(r.pair && r.pair.s.trim() === r.s.trim())
  for (const x of added) {
    if (!free(x.r, '+')) continue
    let best = null
    for (const y of (gone.get(x.k) ?? []).slice(0, 40)) {
      let len = 0; let size = 0; const a = (k) => x.rows[x.i + k]; const b = (k) => y.rows[y.i + k]
      while (free(a(len), '+') && free(b(len), '-') && a(len).s.trim() === b(len).s.trim()) size += letters(a(len++).s)
      while (len && !a(len - 1).s.trim()) len--
      if (len >= 3 && size >= 20 && len > (best?.len ?? 0)) best = { y, len }
    }
    if (!best) continue
    const { y, len } = best; const same = y.path === x.path
    for (let k = 0; k < len; k++) for (const r of [x.rows[x.i + k], y.rows[y.i + k]]) { r.moved = true; if (r.pair) { for (const z of [r.pair, r]) { delete z.w; delete z.pair } } }
    x.r.other = { path: y.path, line: y.r.o, side: 'LEFT', same }; y.r.other = { path: x.path, line: x.r.n, side: 'RIGHT', same }
  }
}

// ---- hidden lines
/** What is hidden before each part and after the last one. `whole` = nothing can be hidden, `total` = lines in the file when known. */
export function gaps (hunks, { whole = false, total = null } = {}) {
  if (whole || !hunks.length) return []
  const out = []
  hunks.forEach((h, i) => { const a = hunks[i - 1]; const from = a ? a.n + a.nc : 1; if (from < h.n) out.push({ from, to: h.n - 1, shift: h.o - h.n, below: i, title: h.head }) })
  const z = hunks.at(-1); const from = z.n + z.nc; let tail = 0; while (z.rows.at(-1 - tail)?.t === ' ') tail++
  // git shows 3 lines after a change: fewer means that the file ends there
  const ended = total == null ? tail < 3 || z.rows.at(-1).bare : from > total
  if (!ended) out.push({ from, to: total, shift: z.o + z.oc - from, below: hunks.length, title: '', end: true })
  return out
}
/** False when the file is not the one the patch was made from (something was pushed): then nothing may be opened. */
export const fits = (hunks, lines) => hunks.every((h) => h.rows.every((r) => r.n == null || lines[r.n - 1] === r.s))
/** Puts the unchanged lines `from` to `to` in their place. */
export function open (hunks, lines, from, to) {
  for (const g of gaps(hunks, { total: lines.length })) {
    const a = Math.max(from, g.from); const b = Math.min(to, g.to); if (a > b) continue
    const rows = lines.slice(a - 1, b).map((s, i) => ({ t: ' ', n: a + i, o: a + i + g.shift, s })); const k = rows.length; const above = hunks[g.below - 1]; const below = hunks[g.below]
    if (above && a === g.from) { above.rows.push(...rows); above.nc += k; above.oc += k; above.done = false } else if (below && b === g.to) {
      below.rows.unshift(...rows); below.nc += k; below.oc += k; below.n = a; below.o = a + g.shift; below.done = false
      if (below.head && rows.some((r) => r.s.startsWith(below.head))) below.head = ''
    } else hunks.splice(g.below, 0, { n: a, o: a + g.shift, nc: k, oc: k, head: '', rows })
    return open(hunks, lines, from, to)
  }
}

// ---- colours
const LANG = { ts: 'typescript', tsx: 'typescript', mts: 'typescript', js: 'javascript', mjs: 'javascript', cjs: 'javascript', jsx: 'javascript', json: 'json', css: 'css', scss: 'scss', md: 'markdown', mdx: 'markdown', yml: 'yaml', yaml: 'yaml', sql: 'sql', sh: 'bash', html: 'xml', svg: 'xml', py: 'python', go: 'go', rs: 'rust', diff: 'diff' }
export const language = (file) => LANG[file.split('.').at(-1)] ?? null
/** Colours a run of lines together (so a comment that spans lines stays a comment), then cuts it back into lines. */
export function paint (lines, lang) {
  if (!lines.length) return []
  if (!lang || !hljs.getLanguage(lang)) return lines.map(esc)
  let html; try { html = hljs.highlight(lines.join('\n'), { language: lang, ignoreIllegals: true }).value } catch { return lines.map(esc) }
  const open = []
  const out = html.split('\n').map((l) => {
    const start = open.join('')
    for (const m of l.matchAll(/<span[^>]*>|<\/span>/g)) m[0] === '</span>' ? open.pop() : open.push(m[0])
    return start + l + '</span>'.repeat(open.length)
  })
  return out.length === lines.length ? out : lines.map(esc)
}
/** Puts <mark> around character ranges of an already coloured line. */
export function mark (html, ranges) {
  if (!ranges?.length) return html
  let out = ''; let at = 0; let r = 0; let on = false
  for (const m of html.matchAll(/<[^>]+>|&[^;]+;|[\s\S]/gu)) {
    const x = m[0]
    if (x[0] === '<') { if (on) { out += '</mark>'; on = false } out += x; continue }
    const len = x[0] === '&' && x.length > 1 ? 1 : x.length
    while (r < ranges.length && at >= ranges[r][1]) r++
    const inside = r < ranges.length && at >= ranges[r][0]
    if (inside !== on) { out += inside ? '<mark>' : '</mark>'; on = inside }
    out += x; at += len
  }
  return out + (on ? '</mark>' : '')
}
const text = (r) => r.s.replace(/\r$/, '') // the browser would break the line at any other \r, see below
export function colour (h, lang) {
  if (h.done) return
  const olds = h.rows.filter((r) => r.t !== '+'); const news = h.rows.filter((r) => r.t !== '-')
  paint(olds.map(text), lang).forEach((x, i) => { olds[i].html = x }); paint(news.map(text), lang).forEach((x, i) => { news[i].html = x })
  for (const r of h.rows) r.html = mark(r.html.replace(/\r/g, '&#13;'), r.w)
  h.done = true
}

// ---- rows: `mode` is 'two' (split), 'one' (unified) or 'slim' (unified with one number, for phones)
/** The table as a flat list: { gap }, { h, l, r } in split and { h, r } in unified, where `h` is the hunk of the row. */
export function layout (hunks, mode, about) {
  const out = []; const hidden = new Map(gaps(hunks, about).map((g) => [g.below, g]))
  hunks.forEach((h, i) => {
    if (hidden.has(i)) out.push({ gap: hidden.get(i) })
    if (mode !== 'two') { for (const r of h.rows) out.push({ h, r }); return }
    for (let k = 0; k < h.rows.length;) {
      if (h.rows[k].t === ' ') { out.push({ h, l: h.rows[k], r: h.rows[k++] }); continue }
      const d = []; const a = []; while (h.rows[k]?.t === '-') d.push(h.rows[k++]); while (h.rows[k]?.t === '+') a.push(h.rows[k++])
      let x = 0; let y = 0
      while (x < d.length || y < a.length) { // both sides fill up on their own until the next pair, which shares a row
        let p = x; while (p < d.length && !d[p].pair) p++
        const q = p < d.length ? a.indexOf(d[p].pair, y) : a.length
        while (x < p || y < q) out.push({ h, l: x < p ? d[x++] : null, r: y < q ? a[y++] : null })
        if (p < d.length) out.push({ h, l: d[x++], r: a[y++] })
      }
    }
  })
  if (hidden.has(hunks.length)) out.push({ gap: hidden.get(hunks.length) })
  return out
}
/** The places a row stands for: [side, line], the one to write on first. */
export function places (x) {
  if (x.gap) return []
  if ('l' in x) return [x.r && ['RIGHT', x.r.n], x.l && ['LEFT', x.l.o]].filter(Boolean)
  return x.r.t === '-' ? [['LEFT', x.r.o]] : x.r.t === '+' ? [['RIGHT', x.r.n]] : [['RIGHT', x.r.n], ['LEFT', x.r.o]]
}
export const changed = (x) => !x.gap && [x.l, x.r].some((r) => r && r.t !== ' ')

const indent = (s) => { let n = 0; for (const c of s) { if (c === '\t') n += 2; else if (c === ' ') n++; else break } return n }
/** What the text of a line can't show: moved, or only the invisible end of the line changed. */
function said (r) {
  const p = r.pair; const cr = (x) => /\r$/.test(x.s); const bits = []
  if (r.bare && p && !p.bare) bits.push('no newline at the end'); if (p && cr(r) !== cr(p)) bits.push(cr(r) ? 'Windows line ending' : 'Unix line ending')
  if (!r.other) return bits.length ? `<span class="from">${bits.join(', ')}</span>` : ''
  const o = r.other; return `<button class="from" tabindex="-1" data-act="other" data-to="${esc(o.path)}" data-at="${o.line}" data-of="${o.side}">moved ${r.t === '+' ? 'from' : 'to'} ${o.same ? 'line ' : esc(o.path.split('/').at(-1)) + ':'}${o.line}</button>`
}
const kind = (r) => (r.t === '+' ? 'plus' : r.t === '-' ? 'minus' : '') + (r.moved ? ' moved' : '')
const num = (r, at, n) => `<td class="num ${kind(r)}" ${at}>${n ?? ''}</td>`
const src = (r, at) => { const i = indent(r.s); return `<td class="src ${kind(r)}" ${at}>${said(r)}<code${i ? ` style="--i:${i}"` : ''}>${r.html || ' '}</code></td>` }
const cell = (r, side) => { if (!r) return '<td class="num"></td><td class="void"></td>'; const n = side === 'LEFT' ? r.o : r.n; const at = `data-side="${side}" data-line="${n}"`; return num(r, at, n) + src(r, at) }
export const STEP = 40
function gapHtml ({ from, to, below, title, end }) {
  const size = to == null ? null : to - from + 1; const b = (from, to, dir, say) => `<button data-act="lines" data-from="${from}" data-to="${to}" data-dir="${dir}">${say}</button>`
  const all = size != null && size <= STEP * 1.5
  return (all ? b(from, to, below ? 'down' : 'up', `Show ${size === 1 ? '1 line' : size + ' lines'}`)
    : (below ? b(from, from + STEP - 1, 'down', `Show ${STEP} more${end ? '' : ' ↓'}`) : '') + (end ? '' : b(to - STEP + 1, to, 'up', `Show ${STEP} more ↑`)) + (size ? `<span>${size} lines hidden</span>` : '')) + (title ? `<code>${esc(title)}</code>` : '')
}
export const span = (mode) => ({ two: 4, one: 3, slim: 2 })[mode]
export function rowHtml (x, mode) {
  if (x.gap) return `<tr class="gap"><td colspan="${span(mode)}">${gapHtml(x.gap)}</td></tr>`
  if (mode === 'two') return `<tr>${cell(x.l, 'LEFT')}${cell(x.r, 'RIGHT')}</tr>`
  const { r } = x; const left = r.t === '-'; const at = `data-side="${left ? 'LEFT' : 'RIGHT'}" data-line="${left ? r.o : r.n}"`
  return `<tr>${mode === 'one' ? num(r, at, r.o) + num(r, at, r.n) : num(r, at, r.n ?? r.o)}${src(r, at)}</tr>`
}
const COLS = { two: '<col class="cn"><col><col class="cn"><col>', one: '<col class="cn"><col class="cn"><col>', slim: '<col class="cn"><col>' }
export const table = (rows, mode) => `<table class="diff ${mode}"><colgroup>${COLS[mode]}</colgroup><tbody>${rows}</tbody></table>`
/** How high a row will be, so that the page has its real length before it is drawn. `chars` = letters that fit on a line. */
export function height (x, chars) {
  if (x.gap) return 32
  const rest = (s) => Math.max(8, chars - Math.min(indent(s) + 2, chars * 0.4)); let k = 1
  for (const r of [x.l, x.r]) if (r && r.s.length > chars) k = Math.max(k, 1 + Math.ceil((r.s.length - chars) / rest(r.s)))
  return k * 20
}
