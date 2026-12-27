// The before/after stage: both pictures at the same scale, four ways to look, and the changes one by one.
import { $, $$, esc, count, keep, focusKept } from '/util.js'

const MODES = [['wipe', 'Wipe', 'w'], ['side', 'Side by side', 's'], ['flip', 'Flip', 'f'], ['diff', 'Differences', 'd']]
const ZOOMS = [['fit', 'Fit'], ['width', 'Width'], ['full', '100%']]
// k: the change you are at (-1 = the whole picture), near: shown at 100% because of a change, want: a change to go to once it is known
const st = { of: null, i: 0, width: null, mode: keep.get('mode', 'wipe'), zoom: keep.get('zoom', 'fit'), at: 50, moved: false, after: true, k: -1, near: false, want: null }
let shots = []; let root = null; let turn = 0; let tell = () => {}; let notes = false
const phone = () => innerWidth <= 700

// ---- what is different: asked once per pair, answered by the worker
const LIMIT = 6000
const known = new Map(); const asked = new Map(); const waiting = []; let worker = null; let job = null; let timer
const pairOf = (z) => z?.before && z?.after ? `${z.before} ${z.after}` : null
/** What is known about this size right now: { same } or { items, moves, w, h }, or null. */
export const answer = (z) => z?.same ? { same: true, items: [], moves: [] } : known.get(pairOf(z)) ?? null
export function ask (z, first) {
  const id = pairOf(z); if (!id || answer(z)) return Promise.resolve(answer(z))
  if (!asked.has(id)) asked.set(id, new Promise((resolve) => waiting.push({ id, z, done: resolve })))
  if (first) { const i = waiting.findIndex((w) => w.id === id); if (i > 0) waiting.unshift(...waiting.splice(i, 1)) }
  const p = asked.get(id); next(); return p
}
function next () {
  if (job || !waiting.length) return
  job = waiting.shift()
  try {
    if (!worker) { worker = new Worker('/compare-worker.js', { type: 'module' }); worker.onmessage = heard; worker.onerror = (e) => { e.preventDefault(); drop(); byHand() } }
    worker.postMessage({ id: job.id, before: new URL(job.z.before, location.href).href, after: new URL(job.z.after, location.href).href })
  } catch { byHand() }
}
function heard ({ data }) {
  if (data.id !== job?.id) return
  if (data.loaded) { timer = setTimeout(() => { drop(); finish(job.first) }, LIMIT); return }
  if (data.first) { job.first = data.first; return }
  finish(data.error ? null : data.done ?? job.first)
}
const drop = () => { worker?.terminate(); worker = null }
function finish (r) {
  clearTimeout(timer); const j = job; job = null
  if (r) known.set(j.id, r); else asked.delete(j.id) // a picture that did not load is asked for again next time
  j.done(r ?? null); next()
}
/** Without a worker: only the simple comparison, it takes a moment on this thread. */
async function byHand () {
  try {
    const [{ simple }, a, b] = await Promise.all([import('/compare-worker.js'), load(job.z.before), load(job.z.after)])
    const px = (i) => { const c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(i, 0, 0); return { w: c.width, h: c.height, d: new Uint32Array(x.getImageData(0, 0, c.width, c.height).data.buffer) } }
    const p = px(a); const q = px(b); finish({ ...simple(p, q), w: q.w, h: q.h, aw: p.w, ah: p.h })
  } catch { finish(null) }
}
const biggest = (r) => r.items.reduce((m, i) => (!m || i.px > m.px ? i : m), null)

// ---- thumbnails
const seams = new Map() // where somebody left the line of a thumbnail, kept while the page draws itself again
/** The old half and the new half of a screen. Once compared, it shows the part that changed. With `grip` the line between them can be pulled. */
export function thumb (z, grip = false) {
  if (!z) return '<i class="thumb none"></i>'
  const cls = [z.width && z.width <= 480 && 'tall', !z.after && 'gone'].filter(Boolean).map((c) => ' ' + c).join('')
  const both = z.before && z.after && !z.same
  return `<i class="thumb${cls}"${both ? ` data-pair="${esc(pairOf(z))}"${grip && seams.has(pairOf(z)) ? ` style="--at:${seams.get(pairOf(z))}%"` : ''}` : ''}>${both || !z.after ? `<img src="${esc(z.before)}" alt="" loading="lazy">` : ''}${z.after ? `<img src="${esc(z.after)}" alt="" loading="lazy"${both ? ' class="half"' : ''}>` : ''}${both && grip ? '<b class="grip"></b>' : ''}</i>`
}
// A pull moves the line, a click still opens the screen. With a mouse the whole picture can be pulled, with a finger the handle.
let pulled = 0
document.addEventListener('pointerdown', (e) => {
  const t = e.target.closest?.('.thumb:has(.grip)'); const mouse = e.pointerType === 'mouse'; if (!t || e.button || (!mouse && !e.target.matches('.grip'))) return
  const from = e.clientX; let on = false; const r = t.getBoundingClientRect(); const stop = new AbortController(); const o = { signal: stop.signal }
  addEventListener('pointermove', (m) => {
    if (m.pointerId !== e.pointerId || (!on && Math.abs(m.clientX - from) < 4)) return
    if (!on) { on = true; t.classList.add('pull') }
    const at = Math.max(0, Math.min(100, (m.clientX - r.left) / r.width * 100)); t.style.setProperty('--at', at + '%'); seams.set(t.dataset.pair, at)
  }, o)
  for (const x of ['pointerup', 'pointercancel']) addEventListener(x, (u) => { if (u.pointerId !== e.pointerId) return; stop.abort(); t.classList.remove('pull'); if (on) pulled = u.timeStamp }, o)
})
document.addEventListener('click', (e) => { if (pulled && e.timeStamp - pulled < 100 && e.detail) { e.preventDefault(); e.stopPropagation() } pulled = 0 }, true)
document.addEventListener('dragstart', (e) => { if (e.target.closest?.('a')?.querySelector('.grip')) e.preventDefault() }) // else the browser would carry the link away
document.addEventListener('load', (e) => {
  const t = e.target.closest?.('.thumb[data-pair]'); if (!t || t.dataset.asked) return
  t.dataset.asked = 1; const [before, after] = t.dataset.pair.split(' '); const z = { before, after }; const r = answer(z)
  if (r) crop(t, r); else ask(z).then((x) => x && t.isConnected && crop(t, x))
}, true)
function crop (t, r) {
  const big = !r.same && biggest(r); if (!big || !t.clientHeight) return
  const [a, b] = $$('img', t); const shape = t.clientWidth / t.clientHeight; const W = Math.max(r.w, r.aw); const H = Math.max(r.h, r.ah)
  // the change with room around it, never less than a good part of the screen: a word alone says nothing
  let w = Math.min(W, Math.max(big.box.w * 1.2, W * (W <= 480 ? 0.8 : 0.4), big.box.h * 1.2 * shape)); let h = w / shape; if (h > H) { h = H; w = Math.min(W, h * shape) }
  const x = Math.max(0, Math.min(W - w, big.box.x + big.box.w / 2 - w / 2)); const y = Math.max(0, Math.min(H - h, big.box.y + big.box.h / 2 - h / 2))
  const put = (img, iw, dx, dy, left) => { const mid = `${(x - dx) / iw * 100}% + var(--at,50%)*${w / iw}`; img.style.cssText = `width:${iw / w * 100}%;left:${(dx - x) / w * 100}%;top:${(dy - y) / h * 100}%;clip-path:inset(0 ${left ? `calc(100% - (${mid}))` : 0} 0 ${left ? 0 : `calc(${mid})`})` }
  put(a, r.aw, ...big.move, true); put(b, r.w, 0, 0, false); t.classList.add('crop')
}

// ---- which screen
export const label = (w) => !w ? 'Other size' : w <= 480 ? `Phone ${w}` : w <= 1024 ? `Tablet ${w}` : `Desktop ${w}`
const sizeOf = (s) => s.sizes.find((z) => z.width === st.width) ?? (phone() && st.width == null ? s.sizes.find((z) => z.width && z.width <= 480) : null) ?? s.sizes[0]
/** Where you are. `change` counts from 1, null = the whole picture. */
export const here = () => { const s = shots[st.i]; return s && { id: s.id, name: s.name, width: sizeOf(s).width, mode: st.mode, change: st.k < 0 ? null : st.k + 1 } }
const option = (s, k) => `${k + 1}/${shots.length} ${s.name}${says(s) ? `, ${says(s)}` : ''}`
function says (s) {
  const z = sizeOf(s); const r = answer(z)
  if (s.sizes.every((x) => x.same)) return 'same picture twice'
  if (z.same) return z.width ? `same picture at ${z.width}` : 'same picture'
  if (!z.before) return 'only after'
  if (!z.after) return 'only before'
  return !r ? '' : r.same ? 'no difference' : r.simple ? `differs in ${count(r.items.length, 'place')}` : count(r.items.length, 'change')
}

/** `o`: { of: the pull request, s: screen, w: width, m: mode, c: change, notes: may write them }, `on` is called whenever the place changes. */
export function mount (el, list, o, on) {
  root = el; shots = list; tell = on; notes = o.notes
  if (st.of !== o.of) Object.assign(st, { of: o.of, i: 0, width: null, k: -1, near: false, want: null, moved: false, after: true })
  const i = o.s ? list.findIndex((s) => s.id === o.s || s.id.split('/').at(-1) === o.s) : -1
  if (i >= 0) Object.assign(st, { i, k: -1, near: false, moved: false, want: o.c ? o.c - 1 : null, width: list[i].sizes.some((z) => z.width === o.w) ? o.w : st.width })
  st.i = Math.min(st.i, list.length - 1); if (MODES.some((m) => m[0] === o.m)) st.mode = o.m
  root.innerHTML = `<div class="look"><h1 class="sr">Screens</h1>
    <nav class="screens" aria-label="Screens">${list.map((s, k) => `<button data-screen="${k}">${thumb(sizeOf(s))}<span>${esc(s.name)}</span><small></small></button>`).join('')}</nav>
    <div class="stagebox"><div class="kit" role="toolbar" aria-label="Compare"></div><div class="stage"></div><aside class="jots" aria-label="Your notes on this screen" hidden></aside></div></div>`
  $('.look', root).onclick = (e) => {
    const b = e.target.closest('button'); if (!b) return; const d = b.dataset
    if (d.screen) show({ i: Number(d.screen) })
    else if (d.mode) mode(d.mode)
    else if (d.zoom) zoom(d.zoom)
    else if (d.width) show({ width: Number(d.width) })
    else if (d.next) nextWidth()
    else if (d.step) step(Number(d.step))
    else if (d.change) stepChange(Number(d.change))
    else if (d.retry) draw()
  }
  $('.look', root).onchange = (e) => { if (e.target.id === 'pick') show({ i: Number(e.target.value) }) }
  const stage = $('.stage', root); let was = ''; let wait
  new ResizeObserver(() => { const now = stage.clientWidth + ' ' + stage.clientHeight; if (was && now !== was) { clearTimeout(wait); wait = setTimeout(() => stage.isConnected && draw(), 80) } was = now }).observe(stage)
  draw()
}
function show (o) {
  if (o.i != null || o.width != null) Object.assign(st, { k: -1, near: false, moved: false, after: true, want: null })
  Object.assign(st, o); draw()
}
const step = (d) => show({ i: (st.i + d + shots.length) % shots.length })
const mode = (m) => { keep.set('mode', m); show({ mode: m }) }
const zoom = (z) => { keep.set('zoom', z); show({ zoom: z, near: false, ...(z === 'fit' ? { k: -1 } : {}) }) }
function nextWidth () { const s = shots[st.i].sizes; if (s.length > 1) show({ width: s[(s.indexOf(sizeOf(shots[st.i])) + 1) % s.length].width }) }
/** Next or previous change; after the last one the next screen, seen whole first. */
function stepChange (d) {
  const z = sizeOf(shots[st.i]); const r = answer(z); if (pairOf(z) && !r) { if (d > 0) st.want = 0; return }
  const k = st.k + d; if (r && k >= 0 && k < r.items.length) return toChange(k)
  const i = st.i + d; if (i >= 0 && i < shots.length) show({ i })
}
function toChange (k) { Object.assign(st, { k, near: true, moved: false, after: true }); draw() }

export function key (e, k) {
  const m = MODES.find((x) => x[2] === k); const go = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] }[k]
  if (m) { if (!(phone() && m[0] === 'side')) mode(m[0]) }
  else if (go) return arrow(e, ...go)
  else if (k === 'n') stepChange(1)
  else if (k === 'p') stepChange(-1)
  else if (k === ' ') { if (e.target.closest('button, a, summary')) return false; if (st.mode === 'flip') flip(); else show({ mode: 'flip', after: false }) }
  else if (k === 'v') nextWidth()
  else if (k === 'z') zoom(ZOOMS[(ZOOMS.findIndex((z) => z[0] === (st.near ? 'full' : st.zoom)) + 1) % 3][0])
  else return false
  return true
}
/** Arrows move a picture that is larger than its window; only at its edge ← and → go to another screen, and not while the key is held. */
function arrow (e, x, y) {
  const p = $('.pane', root); if (!p) return false
  const room = x ? (x > 0 ? p.scrollWidth - p.clientWidth - p.scrollLeft : p.scrollLeft) : (y > 0 ? p.scrollHeight - p.clientHeight - p.scrollTop : p.scrollTop)
  if (room > 1) { p.scrollBy({ left: x * 80, top: y * 80 }); return true }
  if (y) return p.scrollHeight > p.clientHeight + 1
  if (!e.repeat || p.scrollWidth <= p.clientWidth + 1) step(x)
  return true
}

const cache = new Map()
function load (src) {
  if (!src) return Promise.resolve(null)
  if (!cache.has(src)) cache.set(src, new Promise((resolve, reject) => { const i = new Image(); i.onload = () => resolve(i); i.onerror = () => { cache.delete(src); reject(new Error('picture')) }; i.src = src }))
  return cache.get(src)
}

// ---- drawing
const group = (title, cls, items) => `<div class="seg ${cls}" role="group" aria-label="${title}">${items}</div>`
function tools (s, z, now) {
  focusKept(() => {
    const other = s.sizes[(s.sizes.indexOf(z) + 1) % s.sizes.length]
    $('.kit', root).innerHTML = `<div class="which"><button class="btn icon" data-step="-1" aria-label="Previous screen" title="Previous screen (←)">←</button><p><b>${esc(s.name)}</b> <span>${st.i + 1} of ${shots.length}</span></p><select class="pick" id="pick" aria-label="Screen">${shots.map((x, k) => `<option value="${k}"${k === st.i ? ' selected' : ''}>${esc(option(x, k))}</option>`).join('')}</select><button class="btn icon" data-step="1" aria-label="Next screen" title="Next screen (→)">→</button></div>
      ${now !== 'one' ? group('How to compare', 'modes', MODES.map(([k, t, h]) => `<button data-mode="${k}" aria-pressed="${k === now}" title="${t} (${h})">${t}</button>`).join('')) : ''}
      ${s.sizes.length > 1 ? group('Screen width', 'widths', s.sizes.map((x) => `<button data-width="${x.width}" aria-pressed="${x === z}" title="Next width (v)">${label(x.width)}</button>`).join('')) + `<button class="btn onewidth" data-next="1" aria-label="${label(z.width)}, show ${label(other.width)}">${label(z.width)}</button>` : ''}
      ${group('Zoom', 'zooms', ZOOMS.map(([k, t]) => `<button data-zoom="${k}" aria-pressed="${k === (st.near ? 'full' : st.zoom)}" title="Zoom (z)">${t}</button>`).join(''))}
      ${notes ? '<button class="btn" data-act="shotnote" title="Note on this picture (c)">Note</button>' : ''}`
  })
  $$('.screens button', root).forEach((b, k) => {
    b.setAttribute('aria-current', k === st.i); $('small', b).textContent = says(shots[k]); if (k !== st.i) return
    const l = b.parentElement; const p = l.getBoundingClientRect(); const q = b.getBoundingClientRect()
    if (q.top < p.top || q.bottom > p.bottom) l.scrollTop += q.top - p.top - 12
    if (q.left < p.left || q.right > p.right) l.scrollLeft += q.left - p.left - 12
  })
}
const way = ([dx, dy]) => [dy && `${Math.abs(dy)} px ${dy > 0 ? 'down' : 'up'}`, dx && `${Math.abs(dx)} px ${dx > 0 ? 'right' : 'left'}`].filter(Boolean).join(', ')
const KIND = { new: 'Only in the new picture', gone: 'Only in the old picture', in: 'Came into the picture', out: 'Moved out of the picture', faint: 'A faint change of colour' }
const number = (l, r) => r.simple ? `${count(l.length, 'place')} differ${l.length === 1 ? 's' : ''}` : count(l.length, 'change')
/** The line above the picture: how many changes, which one this is, and what happened to the rest. */
function found (z, r) {
  if (!pairOf(z)) { $('.found', root).textContent = z.after ? 'New screen, or nobody took a “before” picture' : 'Only a “before” picture'; return }
  const l = r?.items ?? []; const c = l[st.k]; const main = r?.moves[0]
  $('.found', root).textContent = !r ? '' : z.same ? 'Both pictures are the same file' : r.same ? 'No difference' : c ? `${st.k + 1} of ${l.length}` : number(l, r)
  const others = r?.moves.some((m) => Math.abs(m.dx - main.dx) + Math.abs(m.dy - main.dy) > 2)
  $('.aside', root).textContent = c ? (c.kind === 'moved' ? `Moved ${way(c.move)}` : [KIND[c.kind], way(c.move) && `“Before” is shifted ${way(c.move)} to line up`].filter(Boolean).join('. ')) : r?.simple ? 'Too large to tell what only moved' : main ? (others ? 'The rest only moved' : `The rest moved ${way([main.dx, main.dy])}`) : ''
  for (const d of [-1, 1]) {
    const b = $(`.steps [data-change="${d}"]`, root); const inside = st.k + d >= 0 && st.k + d < l.length; const screen = st.i + d >= 0 && st.i + d < shots.length
    const t = `${d > 0 ? 'Next' : 'Previous'} ${inside || !screen ? 'change' : 'screen'}`; b.disabled = !inside && !screen; b.title = `${t} (${d > 0 ? 'n' : 'p'})`; b.setAttribute('aria-label', t)
  }
}

async function draw () {
  const mine = ++turn; const s = shots[st.i]; const z = sizeOf(s); const stage = $('.stage', root)
  const now = !pairOf(z) ? 'one' : phone() && st.mode === 'side' ? 'wipe' : st.mode
  tools(s, z, now); tell(); let a, b
  const slow = setTimeout(() => { if (mine === turn) stage.innerHTML = '<p class="wait">Loading…</p>' }, 300)
  try { [a, b] = await Promise.all([load(z.before), load(z.after)]) } catch { if (mine === turn) stage.innerHTML = '<div class="wait"><p>A picture did not load.</p><button class="btn" data-retry="1">Try again</button></div>'; return } finally { clearTimeout(slow) }
  if (mine !== turn) return
  let r = answer(z); paint(s, z, now, a, b, r) // the picture first
  if (!r && pairOf(z)) {
    const wait = setTimeout(() => { if (mine === turn) $('.found', root).textContent = 'Comparing…' }, 400); r = await ask(z, true); clearTimeout(wait); if (mine !== turn) return
    if (r) paint(s, z, now, a, b, r); else $('.found', root).textContent = 'Could not compare them'
  }
  if (r && st.want != null) { const k = st.want; st.want = null; if (k < r.items.length) return toChange(k) }
  ahead()
}
/** The neighbours load now, the numbers in the list follow one by one. */
function ahead () {
  for (const s of [shots[st.i + 1], shots[st.i - 1]]) if (s) { const n = sizeOf(s); load(n.before).catch(() => {}); load(n.after).catch(() => {}); ask(n) }
  const list = shots
  const write = (s) => { const k = shots.indexOf(s); const el = list === shots && $$('.screens small', root)[k]; if (el) { el.textContent = says(s); $$('.pick option', root)[k].textContent = option(s, k) } }
  write(shots[st.i])
  // a thumbnail may have compared a screen before this ran: what is known is written, the rest is asked for
  for (const s of shots) if (says(s)) write(s); else if (!navigator.connection?.saveData) ask(sizeOf(s)).then(() => write(s))
}

function paint (s, z, mode, a, b, r) {
  const stage = $('.stage', root); const old = $('.pane', stage); const place = old && stage.dataset.of === s.id + z.width && [old.scrollLeft, old.scrollTop]
  const held = document.activeElement?.closest?.('.pane, .frame .bar')?.classList.contains('bar') ? '.frame .bar' : document.activeElement?.closest?.('.pane') ? '.pane' : null
  const c = r?.items[st.k]; const [dx, dy] = c?.move ?? [0, 0]
  const tag = (t, cls) => t ? `<span class="tag ${cls}">${t}</span>` : '<i></i>'
  const tags = { wipe: ['Before', 'After'], side: ['Before', 'After'], diff: ['Gone', 'New'], flip: st.after ? ['', 'After'] : ['Before', ''], one: a ? ['Before', ''] : ['', 'After'] }[mode]
  const to = (d, t) => pairOf(z) ? `<button class="btn icon" data-change="${d}">${t}</button>` : ''
  const pane = (name) => `<div class="pane" tabindex="0" role="group" aria-label="${name}"></div>`
  focusKept(() => {
    stage.innerHTML = `<div class="caps">${tag(tags[0], 'was')}<div class="steps">${to(-1, '‹')}<span class="found" aria-live="polite"></span>${to(1, '›')}<span class="aside"></span></div>${tag(tags[1], 'now')}</div>
      <div class="panes">${mode === 'side' ? pane('Before') + pane('After') : pane(mode === 'one' ? tags.join('') : 'Before and after')}</div>`
    found(z, r)
  })
  stage.dataset.mode = mode; stage.dataset.of = s.id + z.width

  const panes = $$('.pane', stage); const W = Math.max(a?.naturalWidth ?? 0, b?.naturalWidth ?? 0); const H = Math.max(a?.naturalHeight ?? 0, b?.naturalHeight ?? 0)
  const pad = phone() ? 0 : 32; const roomW = Math.max(120, panes[0].clientWidth - pad); const roomH = Math.max(80, panes[0].clientHeight - pad)
  const real = z.width && W > z.width * 1.4 ? z.width / W : 1 // a 2x screenshot counts as its real width
  const wide = Math.min(real, roomW / W); const fit = Math.min(wide, roomH / H); const how = st.near ? 'full' : phone() ? 'width' : st.zoom
  const scale = how === 'full' ? real : how === 'width' || fit < wide * 0.4 ? wide : fit // a very long page would only be a stripe
  const pic = (img, x = 0, y = 0) => `<img src="${esc(img.src)}" alt="${img === a ? 'Before' : 'After'}" draggable="false" style="width:${img.naturalWidth * scale}px;left:${x * scale}px;top:${y * scale}px">`
  const lay = (inner, cls) => `<div class="lay ${cls}">${inner}</div>`
  const box = (q, cls = '', inner = '') => `<i class="${cls}" style="left:${q.x * scale}px;top:${q.y * scale}px;width:${q.w * scale}px;height:${q.h * scale}px">${inner}</i>`
  const spot = c ? `<div class="spot">${box(c.box)}</div>` : ''
  const frame = (inner, cls = '') => `<div class="frame ${cls}" style="width:${W * scale}px;height:${H * scale}px">${inner}${spot}</div>`
  if (mode === 'one') panes[0].innerHTML = frame(pic(a ?? b))
  if (mode === 'side') { panes[0].innerHTML = frame(pic(a, dx, dy)); panes[1].innerHTML = frame(pic(b)) }
  if (mode === 'flip') { panes[0].innerHTML = frame(lay(pic(a, dx, dy), 'old') + lay(pic(b), 'new'), 'tap' + (st.after ? ' after' : '')); $('.frame', stage).onclick = flip }
  if (mode === 'diff') {
    const cut = (q, img, x, y) => `<img src="${esc(img.src)}" alt="" style="width:${img.naturalWidth * scale}px;left:${(x - q.x) * scale}px;top:${(y - q.y) * scale}px">`
    const meets = (p, q) => p.x < q.x + q.w && q.x < p.x + p.w && p.y < q.y + q.h && q.y < p.y + p.h
    const mark = (i) => [...i.was.map((q) => ({ ...q, x: q.x + i.move[0], y: q.y + i.move[1] })).filter((q) => !i.now.some((p) => meets(p, q))).map((q) => box(q, 'old', cut(q, a, ...i.move))), ...i.now.map((q) => box(q, 'new', cut(q, b, 0, 0)))]
    panes[0].innerHTML = frame(lay(pic(b), 'pale') + `<div class="marks">${(r?.items ?? []).flatMap(mark).join('')}</div>`)
  }
  if (mode === 'wipe') {
    if (!st.moved) { const m = c ?? (r && biggest(r)); st.at = m ? Math.max(4, Math.min(96, seam(m) / W * 100)) : 50 }
    panes[0].innerHTML = frame(lay(pic(a, dx, dy), 'left') + lay(pic(b), 'right') + '<div class="bar" role="slider" tabindex="0" aria-label="Seam between before and after" aria-valuemin="0" aria-valuemax="100"></div>', 'wipe'); wipe($('.frame', stage))
  }
  if (panes[1]) for (const [p, q] of [panes, [...panes].reverse()]) p.onscroll = () => { if (Math.abs(q.scrollLeft - p.scrollLeft) > 1 || Math.abs(q.scrollTop - p.scrollTop) > 1) q.scrollTo(p.scrollLeft, p.scrollTop) }
  if (c) for (const p of panes) { const f = $('.frame', p); p.scrollTo(f.offsetLeft + (c.box.x + c.box.w / 2) * scale - p.clientWidth / 2, f.offsetTop + (c.box.y + c.box.h / 2) * scale - p.clientHeight / 2) } else if (place) panes[0].scrollTo(...place)
  if (held) ($(held, stage) ?? panes[0]).focus({ preventScroll: true })
}
/** Through the middle of a change; beside something that is only in one picture, so that all of it can be seen. */
const seam = ({ kind, box }) => ['new', 'in'].includes(kind) ? box.x - 12 : ['gone', 'out'].includes(kind) ? box.x + box.w + 12 : box.x + box.w / 2
/** Only swaps the picture, so nothing blinks. */
function flip () {
  st.after = !st.after; const f = $('.frame.tap', root); if (!f) return draw()
  f.classList.toggle('after', st.after); const caps = $('.caps', root); const t = $('.tag', caps); const empty = $(':scope>i', caps)
  t.textContent = st.after ? 'After' : 'Before'; t.className = `tag ${st.after ? 'now' : 'was'}`; caps[st.after ? 'append' : 'prepend'](t); caps[st.after ? 'prepend' : 'append'](empty)
}

function wipe (f) {
  const bar = $('.bar', f)
  const put = (p, by) => { st.at = Math.max(0, Math.min(100, p)); if (by) st.moved = true; f.style.setProperty('--at', st.at + '%'); const v = Math.round(st.at); bar.setAttribute('aria-valuenow', v); bar.setAttribute('aria-valuetext', v <= 0 ? 'only after' : v >= 100 ? 'only before' : `${v}% before, the rest after`) }
  put(st.at)
  const move = (e) => { const r = f.getBoundingClientRect(); put((e.clientX - r.left) / r.width * 100, true) }
  // a mouse can pull anywhere; a finger pulls the handle, everywhere else it scrolls, zooms, or taps
  f.onpointerdown = (e) => { const mouse = e.pointerType === 'mouse'; if (e.button || (!mouse && e.target !== bar)) return; f.setPointerCapture(e.pointerId); f.onpointermove = move; if (mouse) move(e) }
  f.onpointerup = f.onpointercancel = () => { f.onpointermove = null }
  f.onclick = (e) => { if (e.target !== bar && e.pointerType !== 'mouse') move(e) }
  bar.onkeydown = (e) => { const d = { ArrowLeft: -2, ArrowDown: -2, ArrowRight: 2, ArrowUp: 2, PageDown: -10, PageUp: 10, Home: -100, End: 100 }[e.key]; if (d) { put(st.at + d, true); e.preventDefault(); e.stopPropagation() } }
}
