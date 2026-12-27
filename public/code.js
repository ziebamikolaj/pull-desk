// Code: the files in reading order, one cursor in them, and search.
import { $, $$, esc, count, get, post, keep, toast, focusKept } from '/util.js'
import { me, pr, n, tab, files, filesHead, filesError, before, drafts, seenOnly, sinceData, two, writing, page, top, set, outside, patches, openFiles, acts, keys, help } from '/state.js'
import { PILES } from '/overview.js'
import { go } from '/app.js'
import * as N from '/notes.js'
import * as D from '/diff.js'

const PIECE = 150 // rows drawn at a time
const views = new Map() // path -> { f, hunks, mode, items, where, pieces, total, el, body }
const shut = new Set(); let stamp = ''; let source = ''; let memo = {}
const mode = () => innerWidth <= 700 ? 'slim' : two && innerWidth > 1000 ? 'two' : 'one'

// ---- which files
export function shown () {
  const since = seenOnly ? sinceData : null
  if (memo.files !== files || memo.since !== since) memo = { files, since, list: since ? since.files.map((f) => ({ pile: 'code', viewed: 'UNVIEWED', ...files.find((x) => x.path === f.path), ...f })) : files }
  return memo.list
}
export const fileAt = (path) => shown()?.find((f) => f.path === path)
const ordered = () => PILES.flatMap(([k]) => shown().filter((f) => f.pile === k))
const isSeen = (f) => files.find((x) => x.path === f.path)?.viewed === 'VIEWED'
const folded = (f) => shut.has(f.path) || (!openFiles.has(f.path) && (isSeen(f) || f.pile === 'generated' || f.status === 'removed'))
const unfold = (path) => { shut.delete(path); openFiles.add(path) }
export const slug = (p) => 'f-' + p.replace(/[^\w-]/g, (c) => '_' + c.charCodeAt(0).toString(36))
const sectionOf = (path) => path && document.getElementById(slug(path))

// ---- the page
export function drawCode () {
  if (!files) {
    stamp = ''; page.innerHTML = `<h1 class="sr">Code</h1><div class="code"><nav class="files" aria-label="Files"></nav><div class="pages">${filesError ? `<p class="wait">${esc(filesError)}<br><button class="btn" data-act="files">Try again</button></p>` : '<p class="wait">Loading the files…</p>'}</div></div>`; return
  }
  const from = [n, filesHead, seenOnly ? sinceData.from + sinceData.to : ''].join(); const now = [from, mode(), ...shown().map((f) => f.path)].join('\n')
  if (now === stamp && $('.code .file', page)) return focusKept(refresh)
  if (from !== source) { views.clear(); cur = null; if (!source.startsWith(n + ',')) { shut.clear(); openFiles.clear(); search.q = '' } search = { q: search.q, hits: [], at: -1 }; source = from; read() }
  stamp = now; const list = ordered()
  focusKept(() => {
    page.innerHTML = `<h1 class="sr">Code</h1><div class="code"><nav class="files" aria-label="Files"><div class="prog"><button class="btn" data-act="list" aria-expanded="false">Files</button><b></b><i><u></u></i></div>
        <div class="in"><input id="find" type="search" placeholder="Find a file or text" aria-label="Find a file or text in the changes" autocomplete="off" spellcheck="false" value="${esc(search.q)}"><p class="hits" role="status"></p><div class="list"></div></div></nav>
      <div class="pages"><div class="tools"></div>${aside()}${list.map((f) => `<section class="file" id="${slug(f.path)}" data-path="${esc(f.path)}" tabindex="-1"><header></header></section>`).join('') || '<p class="wait">Nothing in these files changed.</p>'}</div></div>`
    eye?.disconnect(); eye = new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting) e.target.draw?.() }, { rootMargin: '1200px' })
    refresh(); for (const f of list) fill(sectionOf(f.path))
    if (search.q) find(search.q)
  })
  spy(); arrive()
}
/** Everything around the code: this leaves the code itself, the place and half-written text alone. */
function refresh () {
  const extra = sinceData?.commit
  $('.tools', page).innerHTML = `<div class="seg wideonly" role="group" aria-label="Layout"><button data-act="one" aria-pressed="${!two}">Unified</button><button data-act="two" aria-pressed="${two}">Split</button></div>
    ${(before && before !== pr.head) || extra ? `<div class="seg" role="group" aria-label="Which changes"><button data-act="all" aria-pressed="${!seenOnly}">Everything</button>${before && before !== pr.head ? `<button data-act="since" aria-pressed="${seenOnly && !extra}">Since your last visit</button>` : ''}${extra ? `<button aria-pressed="${seenOnly}" data-act="commit" data-sha="${esc(extra)}">Commit ${esc(extra.slice(0, 7))}</button>` : ''}</div>` : ''}
    <span class="hint ${seenOnly ? 'on' : ''}">${seenOnly ? `${sinceData.commits && !extra ? count(sinceData.commits, 'commit') + ', ' : ''}${count(sinceData.files.length, 'file')}. Notes can be written in “Everything”.` : keep.get('nokeys') ? '' : 'n next change, c note, e seen, ? for all keys'}</span>`
  drawList()
  for (const el of $$('.file', page)) { const f = fileAt(el.dataset.path); const h = head(f); const old = $('header', el); if (old.was !== h) { old.innerHTML = h; old.was = h } if (views.get(f.path)?.body) place(views.get(f.path)) }
}
/** The settings may come from the branch under review, so what they hide is said once, above the files. */
function aside () {
  const [folds, marks] = ['folded', 'unmarked'].map((k) => ordered().filter((f) => f.set === k)); const names = (l) => l.length > 3 ? count(l.length, 'file') : l.map((f) => f.path.split('/').at(-1)).join(', ')
  const said = [folds.length && `folds ${names(folds)}`, marks.length && `takes the “sensitive” mark off ${names(marks)}`].filter(Boolean)
  return said.length ? `<p class="quiet set">${esc(`${me.settings} ${said.join(' and ')}.`)}</p>` : ''
}
const open = (t) => !t.resolved && !t.outdated && t.line
function drawList () {
  const list = ordered(); const done = files.filter(isSeen).length; const q = search.q
  $('.prog b').textContent = `${done} of ${files.length} seen`; $('.prog u').style.width = done / files.length * 100 + '%'
  const link = (f) => {
    const t = pr.threads.filter((x) => x.path === f.path && !x.resolved).length + drafts.filter((x) => x.path === f.path).length; const parts = f.path.split('/'); const seen = isSeen(f); const hit = search.hits.filter((h) => h.path === f.path).length
    if (q && !hit && !f.path.toLowerCase().includes(q)) return ''
    return `<a href="${linkTo(f.path)}" data-file="${esc(f.path)}" class="${seen ? 'seen' : ''}" title="${esc(f.path)}"${f.path === here ? ' aria-current="true"' : ''}><span><b>${esc(parts.at(-1))}</b><small>${esc(parts.slice(-3, -1).join('/'))}</small></span>${hit ? `<i class="hit">${count(hit, 'line')}</i>` : ''}${t ? `<i class="talk" title="${count(t, 'open thread or note', 'open threads or notes')}">${t}</i>` : ''}${seen ? '<i class="tick" title="Seen">✓<span class="sr">seen</span></i>' : f.viewed === 'DISMISSED' ? '<i class="again" title="Changed since you saw it">new</i>' : ''}</a>`
  }
  $('.files .list').innerHTML = PILES.map(([k, t]) => { const l = list.filter((x) => x.pile === k).map(link).filter(Boolean); return l.length ? `<h3>${t}<small>${l.length}</small></h3>${l.join('')}` : '' }).join('') || '<p class="quiet">Nothing found.</p>'
  const at = search.at < 0 ? '' : `${search.at + 1} of `
  $('.files .hits').innerHTML = q.length > 1 ? `<span>${search.hits.length ? `${at}${count(search.hits.length, 'line')}` : 'Not in the changed text'}</span>${search.hits.length ? '<button class="btn icon" data-act="hit" data-on="" aria-label="Previous hit">↑</button><button class="btn icon" data-act="hit" data-on="1" aria-label="Next hit" title="Enter">↓</button>' : ''}` : ''
}
function head (f) {
  const parts = f.path.split('/'); const name = parts.pop(); const was = f.old?.split('/'); const isOpen = !folded(f)
  return `<button class="twist" data-act="twist" aria-expanded="${isOpen}" aria-label="${isOpen ? 'Fold' : 'Unfold'} ${esc(name)}">›</button><h2 class="path" title="${esc(f.path)}"><span>${parts.length ? esc(parts.join('/')) + '/' : ''}</span><b>${esc(name)}</b></h2>` +
    `${was ? `<em title="${esc(f.old)}">was ${esc(was.at(-1) === name ? was.slice(0, -1).join('/') : was.at(-1))}</em>` : f.status === 'added' ? '<em class="new">new file</em>' : f.status === 'removed' ? '<em>deleted</em>' : ''}${f.sensitive ? '<em class="hot">sensitive</em>' : ''}${f.set ? `<em title="Set in ${esc(me.settings)}">${f.set === 'folded' ? 'folded by your settings' : 'usually marked as sensitive'}</em>` : ''}${f.viewed === 'DISMISSED' && !isSeen(f) ? '<em class="again">changed since you saw it</em>' : ''}<span class="grow"></span><i class="p">+${f.add}</i><i class="d">−${f.del}</i>` +
    `<button class="btn icon narrow" data-act="list" aria-label="All files">☰</button><label class="seenbox" title="Seen, on to the next file: e"><input type="checkbox" data-act="seen" ${isSeen(f) ? 'checked' : ''}> Seen</label>`
}

// ---- one file: rows are drawn in pieces when they come near, and until then their place is kept
let eye
/** Reads all patches at once, because code can move from one file to another. */
function read () {
  for (const f of shown()) if (f.patch) views.set(f.path, { f, hunks: D.pair(D.parse(f.patch)) })
  D.findMoves([...views.values()].filter((v) => v.f.pile !== 'generated').map((v) => ({ path: v.f.path, hunks: v.hunks })))
}
function chars (m) { const w = ($('.pages')?.clientWidth ?? 900) - 66; return Math.floor((m === 'two' ? (w - 96) / 2 - 36 : m === 'one' ? w - 96 - 36 : w - 12) / 7.8) }
function measure (v) {
  const m = mode(); v.mode = m; v.items = D.layout(v.hunks, m, { whole: ['added', 'removed'].includes(v.f.status), total: v.total }); v.where = new Map(); v.pieces = []; const fit = chars(m)
  v.items.forEach((x, i) => { for (const [s, l] of D.places(x)) v.where.set(s + l, i) })
  for (let a = 0; a < v.items.length; a += PIECE) { const b = Math.min(v.items.length, a + PIECE); let h = 0; for (let i = a; i < b; i++) h += D.height(v.items[i], fit); v.pieces.push({ a, b, h }) }
}
const viewOf = (path) => { const v = views.get(path); if (v && (!v.items || v.mode !== mode())) measure(v); return v }
export function fill (el) {
  const f = fileAt(el.dataset.path); if (!f) return; $('.body', el)?.remove(); const v = viewOf(f.path); if (v) { v.f = f; v.body = null }
  if (folded(f)) return
  const body = document.createElement('div'); body.className = 'body'; el.append(body)
  if (!v) { body.innerHTML = `<p class="wait">${f.status === 'renamed' ? 'Only the name changed.' : 'This file is binary or too big to show here.'}${outside(pr.url) ? ` <a href="${esc(pr.url)}/files" target="_blank" rel="noreferrer noopener">Open on GitHub</a>` : ''}</p>${N.underFile(f.path, new Set())}`; return N.restoreText(el) }
  v.body = body
  for (const z of v.pieces) { z.el = document.createElement('div'); z.el.style.height = z.h + 'px'; z.el.draw = () => draw(v, z); z.drawn = false; body.append(z.el); eye.observe(z.el) }
  place(v)
}
const anchors = CSS.supports('overflow-anchor: auto')
function draw (v, z) {
  if (z.drawn) return; z.drawn = true; eye.unobserve(z.el); const rows = v.items.slice(z.a, z.b)
  for (const h of new Set(rows.map((x) => x.h))) if (h) D.colour(h, D.language(v.f.path))
  const above = !anchors && z.el.getBoundingClientRect().bottom < 0; const old = above ? z.el.offsetHeight : 0
  z.el.innerHTML = D.table(rows.map((x) => D.rowHtml(x, v.mode)).join(''), v.mode); z.el.style.height = ''; z.trs = [...$('tbody', z.el).children]; z.under = new Map()
  place(v, z); if (above) scrollBy(0, z.el.offsetHeight - old)
  if (cur?.path === v.f.path) mark(); stop(); if (search.q.length > 1) light()
}
/** Puts threads and notes under their lines. What did not change stays as it is, with the text somebody is typing in it. */
function place (v, only) {
  if (!v.body) return
  const { path } = v.f; const at = new Map(); const placed = new Set()
  const put = (side, line, id, html) => { const i = v.where.get(side + line); if (i == null) return; at.set(i, [...(at.get(i) ?? []), html]); placed.add(id) }
  if (!seenOnly) {
    for (const t of pr.threads) if (t.path === path && !t.outdated && t.line) put(t.side, t.line, t.id, () => N.threadBox(t))
    for (const d of drafts) if (d.path === path && d.head === filesHead) { if (d.id === writing?.id) placed.add(d.id); else put(d.side, d.line, d.id, () => N.draftBox(d)) }
    if (writing?.path === path && (writing.head ?? filesHead) === filesHead) put(writing.side, writing.line, 'open', () => N.composer())
  }
  const bare = (s) => s.replace(/<time[\s\S]*?<\/time>/g, '')
  for (const z of only ? [only] : v.pieces) {
    if (!z.drawn) continue
    for (const [i, tr] of z.under) if (!at.has(i)) { tr.remove(); z.under.delete(i) }
    for (const [i, l] of at) {
      if (i < z.a || i >= z.b) continue
      const html = l.map((f) => f()).join(''); let tr = z.under.get(i); if (tr?.was === bare(html)) continue
      if (!tr) { tr = document.createElement('tr'); tr.className = 'under'; z.trs[i - z.a].after(tr); z.under.set(i, tr) }
      tr.innerHTML = `<td colspan="${D.span(v.mode)}">${html}</td>`; tr.was = bare(html); N.restoreText(tr)
    }
  }
  if (only) return
  const html = N.underFile(path, placed); const old = $(':scope > .under', v.body)
  if (bare(html) !== (old?.was ?? '')) { old?.remove(); if (html) { v.body.insertAdjacentHTML('beforeend', html); const el = v.body.lastElementChild; el.was = bare(html); N.restoreText(el) } }
}
/** After a change to threads, notes or "seen" of one file. */
export const redraw = (path) => { const el = sectionOf(path); const f = el && fileAt(path); if (!f) return; focusKept(() => { const h = $('header', el); h.innerHTML = h.was = head(f); if (Boolean($('.body', el)) === folded(f)) fill(el); else if (views.get(path)?.body) place(views.get(path)); else fill(el); drawList() }) }

const pieceAt = (v, i) => v.pieces.find((z) => i < z.b)
const near = (v) => { for (const z of v.pieces) { if (z.drawn) continue; const r = z.el.getBoundingClientRect(); if (r.bottom > -600 && r.top < innerHeight + 600) draw(v, z) } }
/** The row of the page for a place, drawn if needed. */
function rowAt (v, i) { const z = pieceAt(v, i); draw(v, z); return z.trs[i - z.a] }
const cellIn = (v, tr, side) => $(v.mode === 'two' ? `.src[data-side="${side}"]` : '.src', tr)
function cellOf (path, side, line) { const v = viewOf(path); const i = v?.where.get(side + line); return i == null || !v.body ? null : cellIn(v, rowAt(v, i), side) }

// ---- hidden lines
export const linesOf = async (path) => { const k = `l:${filesHead}:${path}`; if (!patches.has(k)) patches.set(k, await get(`/api/pr/${n}/lines?path=${encodeURIComponent(path)}`)); return patches.get(k) }
async function whole (v) {
  if (seenOnly && sinceData.to !== filesHead) { toast('More lines can be shown in “Everything”.', true); return null }
  const all = await linesOf(v.f.path)
  if (!D.fits(v.hunks, all)) { toast('This file is not the one on the page any more. Show the new commits first.', true); return null }
  v.total = all.length; return all
}
/** Shows lines `a` to `b`, while the line `still` stays where it is on the screen. */
function openLines (v, all, a, b, still) {
  const at = still && cellOf(v.f.path, 'RIGHT', still); const y = at?.getBoundingClientRect().top
  D.open(v.hunks, all, a, b); measure(v); fill(sectionOf(v.f.path))
  const now = at && cellOf(v.f.path, 'RIGHT', still); if (now) scrollBy(0, now.getBoundingClientRect().top - y)
  near(v); if (search.q.length > 1) find(search.q)
}
/** The cell of a line, opened and drawn; null when the line is not in this file. */
export async function showLine (path, side, line) {
  line = Number(line); const f = fileAt(path); const v = viewOf(path); if (!f || !v) return null
  if (folded(f)) { unfold(path); redraw(path) }
  if (!v.where.has(side + line)) {
    if (['added', 'removed'].includes(f.status)) return null
    const all = await whole(v); if (!all || !$('.code')) return null
    const g = D.gaps(v.hunks, { total: all.length }).find((g) => { const x = side === 'LEFT' ? line - g.shift : line; return x >= g.from && x <= g.to }); if (!g) { measure(v); fill(sectionOf(path)); return null }
    const x = side === 'LEFT' ? line - g.shift : line; openLines(v, all, x - g.from < 20 ? g.from : x - 10, g.to - x < 20 ? g.to : x + 10)
  }
  return cellOf(path, side, line)
}

// ---- the cursor: one line, or a range of them
let cur = null // { path, side, line, start, base, head }
let here = null; let held = false // the file you are in; held = we moved there ourselves, so scrolling does not decide
const sides = (v, x) => (v.mode === 'two' ? D.places(x) : D.places(x).slice(0, 1))
export const linkTo = (path, side, line) => `/${n}/code#${encodeURI(path).replace(/[#()]/g, (c) => '%' + c.charCodeAt(0).toString(16))}${line ? `:${side === 'LEFT' ? '-' : ''}${line}` : ''}`
function stop () { if (!cur && !$('.diff td[tabindex="0"]', page)) { const v = views.get(here) ?? views.values().next().value; const z = v?.body && v.pieces.find((z) => z.drawn && v.items.slice(z.a, z.b).some(D.changed)); if (z) { const i = v.items.findIndex((x, i) => i >= z.a && D.changed(x)); cellIn(v, z.trs[i - z.a], sides(v, v.items[i])[0][0])?.setAttribute('tabindex', '0') } } }
function mark () {
  const had = document.activeElement?.closest?.('.diff td'); const own = had === document.activeElement
  for (const x of $$('.cur, .sel', page)) x.classList.remove('cur', 'sel'); for (const x of $$('.diff td[tabindex]', page)) { x.removeAttribute('tabindex'); x.removeAttribute('aria-label') } $('.at', page)?.remove()
  const v = cur && viewOf(cur.path); const i = v?.where.get(cur.side + cur.line); const z = i == null || !v.body ? null : pieceAt(v, i); if (!z?.drawn) return
  const { path, side, line } = cur; const c = cellIn(v, z.trs[i - z.a], side); if (!c) return
  for (let l = cur.start ?? line; l < line; l++) { const k = v.where.get(side + l); const p = k == null ? null : pieceAt(v, k); if (p?.drawn) cellIn(v, p.trs[k - p.a], side)?.classList.add('sel') }
  c.classList.add('cur'); c.tabIndex = 0; const r = v.items[i][side === 'LEFT' && v.mode === 'two' ? 'l' : 'r']
  c.setAttribute('aria-label', `Line ${line}${r.t === '+' ? ', added' : r.t === '-' ? ', removed' : ''}${r.moved ? ', moved' : ''}: ${r.s.trim() || 'empty'}`)
  const note = !seenOnly && N.takesNote(path, side, line) !== false
  c.insertAdjacentHTML('beforeend', `<span class="at">${note ? '<button data-act="noteline" title="c">Note</button>' : ''}<button data-copy="${esc(location.origin + linkTo(path, side, line))}" title="y">Copy link</button></span>`)
  if (own) c.focus({ preventScroll: true }) // the line had the focus before it was drawn again
}
/** Puts the cursor on a line that is in the page. `y` = where on the screen it should be (0 top, 1 bottom), or null to scroll only if needed. */
function land (path, side, line, { y = 0.3, start } = {}) {
  const c = cellOf(path, side, line); if (!c) return null
  cur = { path, side, line, start }; mark(); hold(path); const r = c.getBoundingClientRect(); const up = top.offsetHeight + 60
  if (y != null) scrollBy(0, r.top - Math.max(up, innerHeight * y)); else if (r.top < up) scrollBy(0, r.top - up); else if (r.bottom > innerHeight - 40) scrollBy(0, r.bottom - innerHeight + 40)
  c.focus({ preventScroll: true }); return c
}
export const focusLine = (path, side, line) => { const c = cellOf(path, side, Number(line)); if (!c) return; cur = { path, side, line: Number(line) }; mark(); c.focus({ preventScroll: true }) }

function hold (path) { held = true; if (here !== path) { here = path; current() } }
function current () { for (const a of $$('.files a[aria-current]')) a.removeAttribute('aria-current'); const a = here && $(`.files a[data-file="${CSS.escape(here)}"]`); if (!a) return; a.setAttribute('aria-current', 'true'); const box = a.closest('.files'); const r = a.getBoundingClientRect(); const b = box.getBoundingClientRect(); if (box.scrollHeight > box.clientHeight && (r.top < b.top + 60 || r.bottom > b.bottom - 20)) box.scrollTop += r.top - b.top - b.height / 3 }
function spy () { if (held || tab !== 'code') return; const all = $$('.file', page); const y = top.offsetHeight + 60; const el = all.findLast((x) => x.getBoundingClientRect().top <= y) ?? all[0]; const p = el?.dataset.path ?? null; if (p !== here) { here = p; current() } }
let waiting = false; addEventListener('scroll', () => { if (!waiting) { waiting = true; requestAnimationFrame(() => { waiting = false; spy() }) } }, { passive: true })
for (const t of ['wheel', 'touchmove', 'pointerdown', 'keydown']) addEventListener(t, (e) => { if (!e.key || /^(Page|Arrow|Home|End| )/.test(e.key)) held = false }, { passive: true, capture: true })

const visible = () => { const c = cur && cellOf(cur.path, cur.side, cur.line); const r = c?.getBoundingClientRect(); return r && r.bottom > top.offsetHeight && r.top < innerHeight }
/** Where the reader is: the cursor when it is on the screen, else the first row that is. */
function place0 () {
  if (visible()) return { path: cur.path, i: viewOf(cur.path).where.get(cur.side + cur.line), exact: true }
  const v = views.get(here); const y = top.offsetHeight + 44; if (!v?.body) return { path: here, i: -1 }
  near(v); for (const z of v.pieces) if (z.drawn) for (let k = 0; k < z.trs.length; k++) if (z.trs[k].getBoundingClientRect().top >= y) return { path: here, i: z.a + k }
  return { path: here, i: v.items.length }
}
/** The next or previous of what `list` finds in the open files. */
function walk (back, list, none) {
  const l = ordered().filter((f) => views.has(f.path) && !folded(f)).map((f) => f.path); if (!l.length) return toast(none); const at = place0(); let k = l.indexOf(at.path)
  if (k < 0) { const all = ordered().map((f) => f.path); k = l.findIndex((p) => all.indexOf(p) > all.indexOf(at.path)); if (k < 0) k = back ? l.length - 1 : l.length; else if (back) k--; at.i = back ? Infinity : -1 }
  for (; k >= 0 && k < l.length; k += back ? -1 : 1, at.i = back ? Infinity : -1, at.exact = true) {
    const v = viewOf(l[k]); const spots = list(v); const i = back ? spots.findLast((x) => x < at.i) : spots.find((x) => at.exact ? x > at.i : x >= at.i)
    if (i != null) { const s = sides(v, v.items[i]); const [side, line] = s.find(([s]) => v.items[i][s === 'LEFT' && v.mode === 'two' ? 'l' : 'r'].t !== ' ') ?? s[0]; return land(l[k], side, line) }
  }
  toast(none)
}
const changes = (v) => v.items.flatMap((x, i) => (D.changed(x) && !(i && D.changed(v.items[i - 1])) ? [i] : []))
const talks = (v) => seenOnly ? [] : [...new Set([...pr.threads.filter((t) => t.path === v.f.path && open(t)), ...drafts.filter((d) => d.path === v.f.path && d.head === filesHead)].map((t) => v.where.get(t.side + t.line)).filter((i) => i != null))].sort((a, b) => a - b)
/** One line up or down; with `range` the other end stays (`base`) and this one (`head`) moves, on the same side only. */
function step (d, range) {
  const v = viewOf(cur.path); const base = cur.base ?? cur.line
  for (let i = v.where.get(cur.side + (cur.head ?? cur.line)) + d; v.items[i]; i += d) {
    const s = sides(v, v.items[i]); const same = s.find(([x]) => x === cur.side); if (!s.length || (range && !same)) continue
    const [side, line] = same ?? s[0]; if (!range) return land(cur.path, side, line, { y: null })
    land(cur.path, side, Math.max(base, line), { y: null, start: Math.min(base, line) }); return Object.assign(cur, { base, head: line })
  }
}
/** The function that the text names beside a file: `sum.ts`, `total()` goes to total. */
function named (v, from) {
  const box = from?.closest?.('li, p, td, dd'); if (!box || !v) return null
  const all = [...box.querySelectorAll('code, a[data-file]')]; const i = all.indexOf(from); const after = []; const word = (x) => (x.matches('a') || x.closest('a') ? null : /^(?:[\w$]+\.)*([A-Za-z_$][\w$]{2,})(?:\(.*\))?$/.exec(x.textContent.trim())?.[1])
  for (const x of all.slice(i + 1)) { if (x.matches('a[data-file]')) break; if (word(x)) after.push(word(x)) }
  if (all.filter((x) => x.matches('a[data-file]')).length === 1) after.push(...all.slice(0, i).map(word).filter(Boolean).reverse())
  const rows = v.hunks.flatMap((h) => h.rows).filter((r) => r.n != null || v.f.status === 'removed')
  for (const w of after) {
    const x = w.replace(/\$/g, '\\$'); const uses = rows.filter((r) => new RegExp(`(?<![\\w$])${x}(?![\\w$])`).test(r.s)); if (!uses.length) continue
    const made = uses.filter((r) => new RegExp(`(function\\*?|const|let|class|interface|type|enum|def|func|fn)\\s+${x}(?![\\w$])|^\\s*(?:(?:public|private|protected|static|async|get|set|override|readonly)\\s+)*${x}\\s*(?:<[^>]*>)?\\([^;]*$`).test(r.s))
    const r = made.find((r) => r.t !== ' ') ?? made[0] ?? uses.find((r) => r.t !== ' ') ?? uses[0]; return r.n != null ? ['RIGHT', r.n] : ['LEFT', r.o]
  }
  return null
}
function toFile (path) { const el = sectionOf(path); if (!el) return; cur = null; mark(); hold(path); el.scrollIntoView(); el.focus({ preventScroll: true }); if (views.get(path)?.body) near(views.get(path)); stop() }
/** To a file, a line in it, or the function named beside the link `from`. */
export async function jump (path, line, from) {
  if (!fileAt(path) && seenOnly && files?.some((f) => f.path === path)) { set({ seenOnly: false }); drawCode() }
  const f = fileAt(path); if (!f || !sectionOf(path)) return
  closeList(); if (folded(f)) { unfold(path); redraw(path) }
  toFile(path); const [side, at] = line ? [String(line)[0] === '-' || from?.dataset?.side === 'LEFT' ? 'LEFT' : 'RIGHT', Math.abs(Number(line))] : named(viewOf(path), from) ?? []; if (!at) return
  try {
    if (!await showLine(path, side, at)) { if (views.has(path) && !$('#toast.on.bad')) toast(`Line ${at} is not in this file any more.`); return }
    const row = land(path, side, at, { y: 0.4 }).parentElement; row.classList.add('flash'); setTimeout(() => row.classList.remove('flash'), 1800)
  } catch (e) { toast(e.message, true) }
}
/** An address like /12/code#src/a.ts:30 opens at that line; :-30 is a line before the change. */
let arrived = ''
function arrive () {
  const at = location.href; if (!location.hash || arrived === at + filesHead) return; arrived = at + filesHead
  let s; try { s = decodeURIComponent(location.hash.slice(1)) } catch { return }
  const m = /^(.+?)(?::(-?\d+))?$/.exec(s); if (!m) return
  setTimeout(() => { if (tab === 'code' && location.href === at) fileAt(m[1]) || files?.some((f) => f.path === m[1]) ? jump(m[1], m[2]) : toast('That file is not part of this change any more.') }, 0)
}
addEventListener('hashchange', () => { if (tab === 'code' && files) { arrived = ''; arrive() } })

export async function markSeen (path, on) {
  const f = files.find((x) => x.path === path); if (!f) return; const old = f.viewed; const show = (x) => { f.viewed = x; const g = fileAt(path); if (g) g.viewed = x; openFiles.delete(path); shut.delete(path); if (x !== 'VIEWED') openFiles.add(path); redraw(path) }
  const el = sectionOf(path); const above = el?.getBoundingClientRect().top < top.offsetHeight; if (on && cur?.path === path) cur = null
  show(on ? 'VIEWED' : 'UNVIEWED'); if (above) el.scrollIntoView()
  try { await post(`/api/pr/${n}/viewed`, { path, on }) } catch (e) { show(old); toast(e.message, true) }
}
function onward (path) {
  const l = ordered().map((f) => f.path); const i = l.indexOf(path); const next = [...l.slice(i + 1), ...l.slice(0, Math.max(0, i))].find((p) => !isSeen(fileAt(p)))
  if (next) toFile(next); else toast('You have seen every file.')
}

// ---- search in names and in the text of all changes
let search = { q: '', hits: [], at: -1 }
function find (text) {
  const q = text.trim().toLowerCase(); const hits = []
  if (q.length > 1) for (const f of ordered()) for (const h of views.get(f.path)?.hunks ?? []) for (const r of h.rows) if (r.s.toLowerCase().includes(q)) hits.push({ path: f.path, side: r.t === '-' ? 'LEFT' : 'RIGHT', line: r.t === '-' ? r.o : r.n })
  search = { q, hits, at: q === search.q ? Math.min(search.at, hits.length - 1) : -1 }; drawList(); light()
}
let lit = 0; const light = () => { cancelAnimationFrame(lit); lit = requestAnimationFrame(colourHits) }
function colourHits () { // without touching the page
  if (!window.Highlight) return; const all = []; const { q } = search
  if (q.length > 1) for (const c of $$('.diff code', page)) {
    const s = c.textContent.toLowerCase(); if (!s.includes(q) || all.length > 3000) continue
    const w = document.createTreeWalker(c, NodeFilter.SHOW_TEXT); const texts = []; let at = 0; while (w.nextNode()) { texts.push([at, w.currentNode]); at += w.currentNode.length }
    const spot = (k) => { const [a, t] = texts.findLast(([a]) => a <= k); return [t, Math.min(t.length, k - a)] }
    for (let k = s.indexOf(q); k >= 0; k = s.indexOf(q, k + q.length)) { const r = document.createRange(); r.setStart(...spot(k)); r.setEnd(...spot(k + q.length)); all.push(r) }
  }
  CSS.highlights.set('find', new Highlight(...all))
}
async function hit (d) {
  const { hits, q } = search; if (!hits.length) { const f = q && ordered().find((f) => f.path.toLowerCase().includes(q)); if (f) jump(f.path); return }
  search.at = (search.at + d + hits.length + (search.at < 0 && d < 0 ? 1 : 0)) % hits.length; const h = hits[search.at]; const box = document.activeElement
  const f = fileAt(h.path); if (folded(f)) { unfold(h.path); redraw(h.path) }
  closeList(); land(h.path, h.side, h.line, { y: 0.4 }); drawList(); current(); if (box?.id === 'find' && innerWidth > 1000) box.focus({ preventScroll: true })
}
document.addEventListener('input', (e) => { if (e.target.id === 'find') find(e.target.value) })
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && $('.files.unfolded')) { e.preventDefault(); return closeList(true) }
  if (e.target.id !== 'find' || e.isComposing) return
  if (e.key === 'Enter') { e.preventDefault(); hit(e.shiftKey ? -1 : 1) } else if (e.key === 'Escape') { e.preventDefault(); if (e.target.value) { e.target.value = ''; find('') } else if (cur) cellOf(cur.path, cur.side, cur.line)?.focus(); else e.target.blur() }
})

// ---- the list on a small screen lies over the code
function closeList (back) { const f = $('.files.unfolded'); if (!f) return; f.classList.remove('unfolded'); document.body.classList.remove('listed'); for (const b of $$('.prog [data-act=list]')) b.setAttribute('aria-expanded', 'false'); if (back) (here && $('[data-act=list]', sectionOf(here)) || $('.prog .btn')).focus({ preventScroll: true }) }

// ---- mouse: one "+" that follows it, and a click that puts the cursor on a line
const plus = document.createElement('button'); plus.className = 'add'; plus.textContent = '+'; plus.tabIndex = -1; plus.title = 'Write a note (shift-click a second line for a range)'
document.addEventListener('mouseover', (e) => {
  const c = e.target.closest?.('.diff td[data-line]')?.parentElement && $(`.src[data-side="${e.target.closest('td').dataset.side}"]`, e.target.closest('tr')); if (!c || plus.parentElement === c) return
  const path = c.closest('.file')?.dataset.path; if (!path || seenOnly || N.takesNote(path, c.dataset.side, Number(c.dataset.line)) === false) return plus.remove()
  plus.setAttribute('aria-label', `Note on line ${c.dataset.line}`); c.append(plus)
})
document.addEventListener('click', (e) => {
  const c = e.target.closest?.('.diff td[data-line]'); if (!c || e.target.closest('button, a')) return
  const s = getSelection(); if (c.classList.contains('src') && !s.isCollapsed) return
  cur = { path: c.closest('.file').dataset.path, side: c.dataset.side, line: Number(c.dataset.line) }; mark(); if (c.classList.contains('src')) c.focus({ preventScroll: true })
})

// selecting code in Split takes only the side where it started
document.addEventListener('pointerdown', (e) => { const c = e.target.closest?.('.diff.two .src'); if (c) for (const t of $$('.diff.two', c.closest('.body'))) t.dataset.sel = c.dataset.side })

/** Draws the tab again and keeps the line at the top of the screen where it was. */
function keepPlace (fn) {
  const y = top.offsetHeight + 44; let spot = null; const v = views.get(here)
  if (v?.body) for (const z of v.pieces) if (z.drawn && !spot) for (let k = 0; k < z.trs.length; k++) { const t = z.trs[k].getBoundingClientRect().top; const p = D.places(v.items[z.a + k])[0]; if (t >= y && p) { spot = { p, t }; break } }
  const path = here; const at = sectionOf(path)?.getBoundingClientRect().top ?? 0; fn(); held = true
  const c = spot && spot.t < innerHeight && cellOf(path, ...spot.p); if (c) { scrollBy(0, c.getBoundingClientRect().top - spot.t); near(views.get(path)); scrollBy(0, c.getBoundingClientRect().top - spot.t) } else if (sectionOf(path) && at < y) sectionOf(path).scrollIntoView()
}
let width; addEventListener('resize', () => { const m = mode(); if (tab === 'code' && files && width && m !== width) keepPlace(drawCode); width = m }); width = mode()

const layout = (x) => { set({ two: x }); keep.set('two', x); keepPlace(drawCode) }
async function since (query, commit) {
  const forN = n
  try { const got = await get(`/api/pr/${n}/since?${query}`); if (forN !== n) return; set({ sinceData: { ...got, commit }, seenOnly: true }); if (tab === 'code') keepPlace(drawCode); else go(`/${n}/code`) } catch (x) { toast(x.message, true) }
}
const noteHere = () => { if (!visible()) walk(false, changes, 'There is no change to write on here.'); const c = cur && cellOf(cur.path, cur.side, cur.line); if (c) N.startNote(c, cur.start != null && cur.start < cur.line ? cur.start : false) }
Object.assign(acts, {
  one: () => layout(false), two: () => layout(true),
  all: () => { set({ seenOnly: false }); keepPlace(drawCode) },
  since: () => since(`sha=${before}`, null),
  commit: (a) => { const { sha } = a.dataset; const i = pr.commits.findIndex((c) => c.sha === sha); if (i < 1) return toast(i ? 'That commit is not part of this pull request any more.' : 'That is the first commit. “Everything” shows it with the rest.', true); return since(`sha=${pr.commits[i - 1].sha}&to=${sha}`, sha) },
  twist: (a, { path }) => { if (folded(fileAt(path))) unfold(path); else { shut.add(path); openFiles.delete(path) } const el = sectionOf(path); const above = el.getBoundingClientRect().top < top.offsetHeight; redraw(path); if (above) el.scrollIntoView() },
  seen: (a, { path }) => { const on = a.checked; markSeen(path, on); if (on && innerWidth <= 1000) onward(path) },
  lines: async (a, { path }) => {
    const { dir } = a.dataset; const from = Number(a.dataset.from); const to = Number(a.dataset.to); const own = document.activeElement === a; const v = views.get(path); a.disabled = true
    try { const all = await whole(v); if (!all) { a.disabled = false; return } openLines(v, all, from, to, dir === 'up' ? to + 1 : from - 1); const line = dir === 'up' ? to : from; if (from > all.length) toast('That was the end of the file.'); else if (own) focusLine(path, 'RIGHT', line) } catch (x) { a.disabled = false; toast(x.message, true) }
  },
  other: (a) => jump(a.dataset.to, (a.dataset.of === 'LEFT' ? '-' : '') + a.dataset.at),
  hit: (a, { on }) => hit(on ? 1 : -1),
  noteline: noteHere,
  list: (a) => { if ($('.files.unfolded')) return closeList(true); $('.files').classList.add('unfolded'); document.body.classList.add('listed'); $('.prog .btn').setAttribute('aria-expanded', 'true'); current(); ($('.files a[aria-current]') ?? $('.prog .btn')).focus({ preventScroll: true }) }
})

keys.code = (e, key = e.key) => {
  if (!files || !$('.file', page)) return false
  const line = document.activeElement?.closest?.('.diff td[data-line]'); const on = line && cur && line === document.activeElement; const k = key.toLowerCase(); const back = key !== k
  if (line && !cur) cur = { path: line.closest('.file').dataset.path, side: line.dataset.side, line: Number(line.dataset.line) }
  if (line && (key === 'ArrowDown' || key === 'ArrowUp')) { step(key === 'ArrowDown' ? 1 : -1, e.shiftKey); return true }
  if (line && mode() === 'two' && (key === 'ArrowLeft' || key === 'ArrowRight')) { const v = viewOf(cur.path); const p = D.places(v.items[v.where.get(cur.side + cur.line)]).find(([s]) => s === (key === 'ArrowLeft' ? 'LEFT' : 'RIGHT')); if (p) land(cur.path, ...p, { y: null }); return true }
  if (key === 'Enter' && line === document.activeElement && line) { noteHere(); return true }
  if (key === 'Escape' && cur?.start != null) { land(cur.path, cur.side, cur.line, { y: null }); return true }
  if (k === 'n') { if (e.shiftKey || back) walk(false, talks, 'No open thread or note below.'); else walk(false, changes, 'That was the last change.'); return true }
  if (k === 'p') { if (e.shiftKey || back) walk(true, talks, 'No open thread or note above.'); else walk(true, changes, 'That was the first change.'); return true }
  if (key === 'c') { noteHere(); return true }
  if (key === 'y') { $('.at [data-copy]', page)?.click(); return true }
  if (key === '/') { const f = $('#find'); if (innerWidth <= 1000 && !$('.files.unfolded')) acts.list(); f.focus(); f.select(); return true }
  if (key === 'e') { if (here) { markSeen(here, true); onward(here) } return true }
  if (key === 'j' || key === 'k') { const l = ordered().map((f) => f.path); const i = l.indexOf(here); toFile(l[Math.max(0, Math.min(l.length - 1, i + (key === 'j' ? 1 : -1)))]); return true }
  return false
}
help.code = [['n p', 'Next and previous change'], ['N P', 'Next and previous thread or note'], ['j k', 'Next and previous file'], ['e', 'Seen, on to the next file you have not seen'], ['↑ ↓', 'Line by line, with Shift for a range'], ['c', 'Write a note on the line'], ['y', 'Copy a link to the line'], ['/', 'Find a file or text']]
