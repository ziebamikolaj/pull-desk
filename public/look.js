// Screens: hands the pictures to compare.js, keeps the address of what you look at, and holds the notes on pictures.
import { $, focusKept } from '/util.js'
import { pr, n, wantShot, page, drafts, writing, set, live, acts, keys, help } from '/state.js'
import * as C from '/compare.js'
import * as N from '/notes.js'

const short = (id) => { const s = id.split('/').at(-1); return pr.shots.filter((x) => x.id.split('/').at(-1) === s).length > 1 ? id : s }
const query = (o) => '?' + Object.entries(o).filter(([, v]) => v).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&')

export function drawLook () {
  if (!pr.shots.length) { page.innerHTML = '<h1 class="sr">Screens</h1><p class="absent">This change has no screenshots.</p>'; return }
  const q = new URLSearchParams(location.search); const want = wantShot; set({ wantShot: null })
  C.mount(page, pr.shots, { of: n, notes: live(), ...(want ? { s: want } : { s: q.get('s'), w: Number(q.get('w')) || null, m: q.get('m'), c: Number(q.get('c')) || null }) }, moved)
  drawNotes()
}
/** The address always leads to what is on the screen. */
let shown = ''
function moved () {
  const h = C.here(); const url = `/${n}/look${query({ s: short(h.id), w: h.width, m: h.mode, c: h.change })}`
  if (location.pathname === `/${n}/look` && location.pathname + location.search !== url) try { history.replaceState(history.state, '', url) } catch {} // browsers refuse when it happens too often
  if (shown !== n + h.id) { shown = n + h.id; drawNotes() }
}

// ---- notes on a picture: notes.js writes and keeps them, here is only their place
export const shotWhere = (d) => `Screens: ${d.screen}${d.width ? `, ${C.label(d.width)}` : ''}${d.change ? `, change ${d.change}` : ''}`
export const shotUrl = (d) => `${location.origin}/${n}/look${query({ s: short(d.shot), w: d.width, c: d.change })}`
export function drawNotes () {
  const el = $('.jots', page); const id = C.here()?.id; if (!el || !id) return
  const html = drafts.filter((d) => d.shot === id).map(N.draftBox).join('') + (writing?.shot === id ? N.composer() : '')
  focusKept(() => { el.innerHTML = html; el.hidden = !html }); N.restoreText(el)
}
function note () {
  if (!live()) return
  const h = C.here(); if (writing?.shot === h.id) return void $('.jots textarea', page)?.focus()
  N.write({ screen: h.name, shot: h.id, width: h.width, change: h.change })
}
acts.shotnote = note

keys.look = (e, key) => { if (!pr.shots.length) return false; if (key === 'c') { note(); return true } return C.key(e, key) }
help.look = [['n p', 'Next and previous change'], ['← →', 'Move a zoomed picture, then the other screen'], ['space', 'Flip between before and after'], ['w s f d', 'Wipe, side by side, flip, differences'], ['v z', 'Other width, other zoom'], ['c', 'Note on this picture']]
