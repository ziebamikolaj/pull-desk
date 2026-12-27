// Pictures in a description: which ones may be fetched from here, and which two are the same screen before and after. No network.
import { ENGLISH } from './words.mjs'
import { IMAGE, swap, withoutComments, withoutCode } from './scan.mjs'

const decoded = (s) => { try { return decodeURIComponent(s) } catch { return s } }
const FILE = /\.(png|jpe?g|gif|webp|avif|mp4|webm|mov)$/i
/** What an address on one of GitHub's own hosts is, or null: nothing else is ever fetched. */
export function sourceOf (address) {
  let u; try { u = new URL(address) } catch { return null }
  if (u.protocol !== 'https:' || u.port || u.username || u.password) return null
  const p = u.pathname; let m
  if (u.host === 'github.com') {
    if ((m = /^\/user-attachments\/assets\/([0-9a-f-]{36})$/.exec(p))) return { kind: 'attachment', id: m[1], path: p }
    if (/^\/[\w-]+\/[\w.-]+\/assets\/\d+\/[0-9a-f-]{36}$/.test(p)) return { kind: 'attachment', path: p }
    if ((m = /^\/([\w-]+\/[\w.-]+)\/(?:blob|raw)\/(.+)$/.exec(p)) && FILE.test(p)) return { kind: 'file', repo: m[1], rest: decoded(m[2]), path: p.replace('/blob/', '/raw/') }
  }
  if (u.host === 'raw.githubusercontent.com' && FILE.test(p) && (m = /^\/([\w-]+\/[\w.-]+)\/(.+)$/.exec(p))) return { kind: 'file', repo: m[1], rest: decoded(m[2]).replace(/^refs\/heads\//, ''), url: u.origin + p }
  if (['user-images.githubusercontent.com', 'private-user-images.githubusercontent.com'].includes(u.host)) return { kind: 'open', url: u.origin + p + u.search }
  return null
}
/** The address of a picture on this server, or null when it is not one of GitHub's. */
export function localUrl (address) {
  const s = sourceOf(address); if (!s) return null
  return s.id ? `/attach/${s.id}` : `/pic?u=${encodeURIComponent(address)}`
}
/** What the bytes say they are. The name and the header are only claims. */
export function typeOf (b) {
  const at = (i, s) => b.subarray(i, i + s.length).equals(Buffer.from(s, 'latin1'))
  if (at(0, '\x89PNG\r\n\x1a\n')) return 'image/png'
  if (at(0, '\xff\xd8\xff')) return 'image/jpeg'
  if (at(0, 'GIF8')) return 'image/gif'
  if (at(0, 'RIFF') && at(8, 'WEBP')) return 'image/webp'
  if (at(4, 'ftyp')) return /^avi[fs]/.test(b.subarray(8, 12).toString('latin1')) ? 'image/avif' : at(8, 'qt') ? 'video/quicktime' : 'video/mp4'
  if (at(0, '\x1a\x45\xdf\xa3')) return 'video/webm'
  return null
}

// ---- pairs
const attr = (tag, name) => new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag)?.slice(1).find((x) => x !== undefined) ?? ''
const imagesIn = (s) => [...s.matchAll(IMAGE)].map((m) => m[2] ? { alt: m[1], url: m[2] } : { alt: attr(m[0], 'alt'), url: attr(m[0], 'src').replaceAll('&amp;', '&') }).filter((x) => sourceOf(x.url))
const textOf = (s) => s.replace(IMAGE, ' ').replace(/<[^<>]+>/g, ' ').replace(/\[([^\][]*)\]\((?:[^()\n]|\([^()\n]*\))*\)/g, '$1').replace(/[*_`#|]/g, ' ').replace(/\s+/g, ' ').trim()
const nice = (s) => { const x = s.slice(0, 200).replace(/[-_]+/g, ' ').replace(/^[\s:,.()/–—-]+|[\s:,.(/–—-]+$/g, '').replace(/\s+/g, ' '); return x ? x[0].toUpperCase() + x.slice(1) : '' }
const cellsOf = (line) => line.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((c) => c.trim())
/** 'before', 'after', 'both' or null */
const sideOf = (text, side) => { const b = side.before.test(text); const a = side.after.test(text); return b && a ? 'both' : b ? 'before' : a ? 'after' : null }

/** "login-before-1440.png" or the alt text "Before: login" -> side, screen, width */
function named (img, side) {
  const file = decoded(img.url.split(/[?#]/)[0].split('/').at(-1)); const own = FILE.test(file) ? file.replace(FILE, '').replace(/[-_]+/g, ' ') : ''
  for (const text of [img.alt.replace(FILE, '').replace(/[-_]+/g, ' '), own]) {
    const s = sideOf(text, side); if (!s || s === 'both') continue
    let rest = text.replace(side[s], ' '); const w = /(?:^|[\s@])(\d{3,4})(?:px|w)?\s*$/.exec(rest); if (w) rest = rest.slice(0, w.index)
    return { side: s, name: nice(rest), width: w ? Number(w[1]) : 0 }
  }
  return null
}

/** Before/after pairs from any description: by the names of the pictures, by the columns or rows of a table, by "Before" and "After" above them. Two pictures without any of this are never called a pair. */
export function readPairs (md, words = ENGLISH) {
  if (!/!\[|<img\b/i.test(md ?? '')) return []
  const { side, column } = words; const found = []; let heading = ''; let label = null; let block = 0; let turn = 0
  const isTitle = (h) => !h || words.headings.some(([, re]) => re.test(h.replace(/[:?.]$/, '')))
  const put = (o) => found.push({ width: 0, single: false, ...o })
  // an HTML table becomes the lines of a Markdown one
  const lines = swap(withoutCode(withoutComments((md ?? '').replace(/\r/g, ''))), [/<table\b/gi, /<\/table>/gi], (t) => '\n' + [...t.matchAll(/<tr\b[^<>]*>([\s\S]*?)(?=<\/tr>|<tr\b|<\/table>)/gi)].map((r) => '| ' + [...r[1].matchAll(/<t[hd]\b[^<>]*>([\s\S]*?)(?=<\/t[hd]>|<t[hd]\b|$)/gi)].map((c) => c[1].replace(/\s+/g, ' ').replaceAll('|', ' ')).join(' | ') + ' |').join('\n') + '\n').split('\n')

  function table (rows) {
    let cols = null; let head = []; const byRow = { before: null, after: null }
    for (const cells of rows) {
      if (cells.every((c) => /^:?-*:?$/.test(c))) continue
      const pics = cells.map(imagesIn)
      if (!pics.some((p) => p.length)) {
        const at = (s) => cells.findIndex((c) => sideOf(textOf(c), column) === s); const b = at('before'); const a = at('after')
        head = cells; cols = b >= 0 && a >= 0 ? { before: b, after: a } : null; continue
      }
      if (cols) {
        const other = cells.find((c, i) => i !== cols.before && i !== cols.after && !imagesIn(c).length && textOf(c)); const count = Math.max(pics[cols.before]?.length ?? 0, pics[cols.after]?.length ?? 0)
        const text = other ? textOf(other).slice(0, 300) : ''; const w = /[\s,(@x]*\b(\d{3,4})\s*(?:px|w)?\)?$/.exec(text); const title = nice(w ? text.slice(0, w.index) : text || (isTitle(heading) ? '' : heading)); const width = w ? Number(w[1]) : 0
        for (let i = 0; i < count; i++) { const key = width && title ? `t:${title}.${i}` : `t${++block}`; for (const s of ['before', 'after']) { const img = pics[cols[s]]?.[i]; if (img) put({ key, side: s, name: title, width, url: img.url, single: true }) } }
        continue
      }
      const first = sideOf(textOf(cells[0]), side)
      if (['before', 'after'].includes(first) && !pics[0].length) {
        if (first === 'before' || byRow.before === null) byRow.before = first === 'before' ? ++block : byRow.before ?? ++block
        pics.forEach((p, c) => p.forEach((img, i) => put({ key: `r${byRow.before}.${c}.${i}`, side: first, name: nice(textOf(head[c] ?? '')) || (isTitle(heading) ? '' : heading), url: img.url }))); continue
      }
      cells.forEach((c) => plainLine(c))
    }
  }
  /** From here on pictures are "before", "after", or by turns. "After" right behind "before" belongs to it. */
  const says = (s) => { if (s !== 'after' || label !== 'before') block++; label = s; turn = 0 }
  function plainLine (l) {
    if (!l.trim()) return
    const pics = imagesIn(l); const text = textOf(l); const s = text.split(' ').length <= 6 ? sideOf(text, side) : null
    if (s) says(s); else if (text && (/^\s*(#{1,6}\s|\*\*[^*]+\*\*:?\s*$|<summary)/i.test(l) || /:$/.test(text))) { heading = nice(text); label = null }
    for (const img of pics) {
      const n = named(img, side); if (n) { put({ ...n, key: `n:${n.name.toLowerCase()}`, name: n.name || (isTitle(heading) ? '' : heading), url: img.url }); continue }
      if (!label) continue
      const both = label === 'both'; put({ key: `l${block}.${both ? turn >> 1 : turn}`, side: both ? ['before', 'after'][turn % 2] : label, name: isTitle(heading) ? '' : heading, url: img.url }); turn++
    }
  }
  for (let i = 0; i < lines.length; i++) {
    if (/^\s*\|.*\|/.test(lines[i]) || (/\|/.test(lines[i]) && /^[\s|:-]+$/.test(lines[i + 1] ?? '') && /-/.test(lines[i + 1]))) {
      const rows = []; while (i < lines.length && /\|/.test(lines[i])) rows.push(cellsOf(lines[i++])); i--; table(rows)
    } else plainLine(lines[i])
  }

  // the same key twice with the same side and width is the next screen, not another picture of this one
  const screens = []; const open = new Map()
  for (const f of found) {
    let s = open.get(f.key); let size = s?.sizes.find((z) => z.width === f.width)
    if (!s || size?.[f.side]) { s = { name: f.name, single: false, sizes: [] }; size = null; open.set(f.key, s); screens.push(s) }
    if (!size) { size = { width: f.width }; s.sizes.push(size) }
    size[f.side] = f.url; s.single ||= f.single
  }
  // a lone "after" may be any picture, unless a pair or a table with both columns shows what the author means
  if (!screens.some((s) => s.single || s.sizes.some((z) => z.before && z.after))) return []
  const used = new Map(); let k = 0
  return screens.map((s) => {
    k++; const name = s.name || `Screen ${k}`; const slug = name.toLowerCase().replace(/[^\p{L}\d]+/gu, '-').replace(/^-|-$/g, '') || 'screen'; const times = (used.get(slug) ?? 0) + 1; used.set(slug, times)
    return { id: `text/${slug}${times > 1 ? '-' + times : ''}`, name: times > 1 ? `${name} (${times})` : name, sizes: s.sizes.sort((a, b) => b.width - a.width) }
  })
}
