// Moving around, buttons, forms and keys, and staying current. Each part of the page has its own file.
import { $, $$, esc, ago, get, post, keep, know, toast, focusKept, letter } from '/util.js'
import { me, pr, n, tab, files, filesError, listData, turn, before, writing, page, top, box, set, patches, live, link, unsent, outside, acts, submits, keys } from '/state.js'
import { drawList } from '/queue.js'
import { TABS, has, bar, drawTop, drawListTop, drawTab, OLD } from '/frame.js'
import { jump } from '/code.js'
import * as N from '/notes.js'
import { reviewBox, keysBox, boxNews } from '/dialogs.js'

const where = () => { const m = /^\/(\d+)(?:\/([a-z]+))?\/?$/.exec(location.pathname); return m ? { pr: Number(m[1]), tab: TABS.some((x) => x[0] === m[2]) ? m[2] : 'overview' } : { pr: 0, commit: /^\/commit\/([0-9a-f]{7,40})\/?$/i.exec(location.pathname)?.[1].toLowerCase(), lost: location.pathname !== '/' } }
const address = () => location.pathname + location.search
let shown = '' // the address that is drawn; empty while something loads
let first = true
let dead = false // no use asking again

/** `queue` in history.state: this visit came from the list, so after a decision the next one opens. */
export function go (url, { replace, queue } = {}) {
  const to = new URL(url, location.href); savePlace()
  if (to.href !== location.href) history[replace ? 'replaceState' : 'pushState']({ queue: queue ?? (n ? to.pathname.split('/')[1] === String(n) && Boolean(history.state?.queue) : Boolean(listData)) }, '', to)
  return route()
}
addEventListener('popstate', () => { if (address() !== shown) route() })

async function route () {
  const at = where(); const was = n; const mine = turn + 1; set({ turn: mine }); shown = ''; dead = false; clearTimeout(saving); want = 0
  if (box.open) box.close()
  $('#menu').hidePopover()
  try {
    if (at.commit) { page.className = ''; page.innerHTML = '<p class="wait">Loading…</p>'; const p = await get('/api/commit/' + at.commit); return mine === turn ? go('/' + p.n, { replace: true }) : undefined }
    if (at.lost) { set({ n: 0, pr: null, tab: '' }); dead = true; return gone('There is nothing at this address') }
    if (!at.pr) {
      set({ n: 0, pr: null, files: null, tab: '' }); N.loadNotes?.()
      const known = me && listData
      if (!known) { document.title = 'pull-desk'; top.innerHTML = bar(null); page.className = ''; page.innerHTML = '<p class="wait">Loading…</p>'; const [who, l] = await Promise.all([me ?? get('/api/me'), get('/api/prs?quick=1')]); if (mine !== turn) return; set({ me: who }); setList(l); if (!l.stale) sure() }
      drawList(); drawn(was); return plan(known || listData.stale ? 0 : 15000)
    }
    if (at.pr !== n || !pr) {
      set({ n: at.pr, tab: at.tab, pr: null, files: null, filesError: null, before: null, writing: null, drafts: keep.get('drafts:' + at.pr, []), seenOnly: false }); N.loadNotes?.()
      const early = ahead.get(n); ahead.delete(n); const ask = () => get(`/api/pr/${at.pr}?quick=1`)
      if (!early || !me) { const row = listData?.open.find((p) => p.n === n); top.innerHTML = bar(null); page.className = 'p-' + tab; page.innerHTML = `${row ? `<h1 class="loading">${esc(row.title.text)}</h1>` : ''}<p class="wait">Loading…</p>` }
      const [who, got] = await Promise.all([me ?? get('/api/me'), early ? early.then((p) => (p ? { ...p, stale: true } : ask())) : ask()]); if (mine !== turn) return
      set({ me: who, pr: got }); opened = Date.now(); know({ files: new Map(), n, issueUrl: me.issueUrl, trackers: trackers(), repo: me.repo, login: me.login })
      if (!got.stale) { sure(); noteVisit() } N.settle?.(); loadFiles()
    }
    set({ tab: at.tab }); document.title = `${pr.title.text} · #${n}`; drawTop(); drawTab(); drawn(); plan(pr.stale ? 0 : 15000)
  } catch (e) {
    if (e.status === 404 && !me) await get('/api/me').then((who) => set({ me: who }), () => {}) // the way to GitHub needs the name of the repo
    if (mine === turn) { fail(e); if (!dead) plan(5000) }
  }
}
/** A new page is on the screen: the place somebody left, else the top, and the focus where reading starts. */
function drawn (was) {
  shown = address(); if (!(tab === 'code' && location.hash)) backToPlace()
  if (!first) (was ? $(`a[data-pr="${was}"]`) ?? page : page).focus({ preventScroll: true })
  first = false
}
const door = (title, text, buttons) => { page.className = ''; page.innerHTML = `<div class="door"><h1>${title}</h1><p>${esc(text)}</p>${buttons}</div>` }
const gone = (title, text = 'The link may be wrong or cut off.', more = '') => { document.title = title; top.innerHTML = bar(null); door(esc(title), text, `<a class="btn" href="/" data-go>All pull requests</a>${more}`) }
function fail (e) {
  dead = Boolean(e.signIn || e.signOut || e.status === 404)
  if (e.signIn) { document.title = 'pull-desk'; top.innerHTML = ''; return door('<img src="/icon.svg" alt="" width="40" height="40">pull-desk', 'Every pull request, before and after, on one page.', `<a class="btn main big" href="/login?next=${encodeURIComponent(address())}">Sign in with GitHub</a>`) }
  if (e.status === 404 && where().commit) return gone('No pull request found', e.message)
  if (e.status === 404) { const url = me?.repo && outside(`https://github.com/${me.repo}/issues/${n}`); return gone(`There is no pull request ${n}`, url ? 'It may be an issue, or the link is wrong.' : undefined, url ? ` <a class="btn" href="${esc(url)}" target="_blank" rel="noreferrer noopener">Look for #${n} on GitHub</a>` : '') }
  top.innerHTML = bar(null); door('That didn’t load', e.message + (dead ? '' : ' This page tries again by itself.'), `<button class="btn" data-act="again">Try again</button>${e.signOut ? ' <button class="btn" data-act="signout">Use another account</button>' : ''}`)
}

// ---- the place on a page, kept in the browser's history
history.scrollRestoration = 'manual'
let saving; let want = 0; let until = 0
const label = (d) => d.dataset.key ?? $('summary', d)?.textContent.replace(/\d+/g, '').trim()
const sections = () => (tab === 'code' ? {} : Object.fromEntries($$('details', page).map((d) => [label(d), d.open])))
const putSections = (o) => { if (o && tab !== 'code') for (const d of $$('details', page)) { const v = o[label(d)]; if (v != null) d.open = v } }
function savePlace () { clearTimeout(saving); if (shown && !want) history.replaceState({ ...history.state, y: scrollY, open: sections() }, '') }
const saveSoon = () => { clearTimeout(saving); saving = setTimeout(savePlace, 250) }
function backToPlace () { putSections(history.state?.open); want = history.state?.y ?? 0; until = Date.now() + 5000; reach() }
function reach () { scrollTo(0, want); if (scrollY >= want - 2 || Date.now() > until) want = 0 }
new ResizeObserver(() => { if (want) reach() }).observe(page) // pictures and code arrive later than the page
for (const x of ['wheel', 'touchstart', 'keydown', 'pointerdown']) addEventListener(x, () => { want = 0 }, { passive: true, capture: true })
addEventListener('scroll', saveSoon, { passive: true }); document.addEventListener('toggle', saveSoon, true); addEventListener('pagehide', savePlace)

// ---- loading
let opened = 0; let dirty = false; let asked = 0
const merged = new Set(); const handled = new Map() // decided here, before GitHub's own lists know it
const trackers = () => [...new Set([pr, ...(listData?.open ?? [])].flatMap((p) => p.title.issues).map((id) => /^\w+-\d+$/.test(id) ? id.replace(/\d+$/, '\\d+') : id.replace(/[^\w\s]/g, '\\$&')))]
const setList = (l) => { const open = l.open.filter((p) => !merged.has(p.n)); set({ listData: { ...l, open, total: (l.total ?? 0) - (l.open.length - open.length) } }) }
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const ahead = new Map()
/** Asks for a pull request before somebody opens it. What comes of it counts as old until a fresh answer is there. */
function preload (k) { if (ahead.has(k) || k === n) return; const p = get('/api/pr/' + k).catch(() => null); ahead.set(k, p); setTimeout(() => { if (ahead.get(k) === p) ahead.delete(k) }, 60000); p.then((x) => x && get(`/api/pr/${k}/files?head=${x.head}`).catch(() => {})) }

async function loadFiles () {
  const { head } = pr; const forN = n; set({ filesError: null })
  try {
    const f = await get(`/api/pr/${n}/files?head=${head}`); if (forN !== n || pr?.head !== head) return
    set({ files: f, filesHead: head }); const by = new Map(); for (const x of f) { const b = x.path.split('/').at(-1); by.set(b, [...(by.get(b) ?? []), x.path]) }
    know({ files: by }); patches.clear()
  } catch (e) { if (forN !== n || pr?.head !== head) return; set({ filesError: e.message }); if (e.code === 'moved') plan(0) }
  redraw()
}
/** Remembers which commit you saw, so the next visit can show only what came after it. */
function noteVisit () { keep.set('met', 1); const s = keep.get('seen:' + n); if (s?.sha !== pr.head) { keep.set('seen:' + n, { sha: pr.head, prev: s?.sha ?? null }); set({ before: s?.sha ?? null }) } else set({ before: s.prev }); if (before && pr.commitCount <= 100 && !pr.commits.some((c) => c.sha === before)) set({ before: null }) }

const busyWriting = () => box.open || Boolean(writing) || $$('textarea', page).some((t) => t === document.activeElement || t.value.trim())
/** Draws the open part again without moving anything: place, open sections and focus stay. Waits while somebody writes. */
function redraw () {
  dirty = false; if (!pr || !shown || tab === 'look') return
  if (tab === 'code') return drawTab()
  if (busyWriting()) { dirty = true; return void N.announce?.() }
  focusKept(() => { const y = scrollY; const open = sections(); drawTab(); putSections(open); if (!want) scrollTo(0, y) })
}
box.addEventListener('close', () => { if (dirty) redraw() })

/** New data for the pull request on the screen. The commit on the page never changes here: a later push is only announced (`pr.newer`). */
function take (p) {
  const old = pr
  if (merged.has(p.n) && live(p)) return // GitHub is a moment behind its own answer
  if (p.head !== old.head && old.stale && Date.now() - opened < 6000 && !busyWriting()) { // the first answer was a kept one: the page is still loading
    set({ pr: p, files: null, seenOnly: false }); toast('Updated to a newer commit'); noteVisit(); N.settle?.(); drawTop(); loadFiles(); return tab === 'look' ? drawTab() : redraw()
  }
  if (p.head !== old.head) {
    const at = p.commits.findIndex((c) => c.sha === old.head); const lines = new Map(old.threads.map((t) => [t.id, t]))
    set({ pr: { ...old, stale: p.stale, newer: p.head, more: at < 0 ? 0 : p.commits.length - 1 - at, talk: p.talk, threads: p.threads.map((t) => { const o = lines.get(t.id); return o ? { ...t, line: o.line, start: o.start, outdated: o.outdated } : t }), ...(live(p) ? {} : { state: p.state, merged: p.merged, mergedBy: p.mergedBy }) } })
  } else { set({ pr: p }); if (old.stale && !p.stale) noteVisit() }
  N.settle?.(); drawTop(); boxNews()
  if (dirty || !same({ ...pr, stale: 0 }, { ...old, stale: 0 })) redraw()
}
/** Asks again now. `certain` goes past every cache. */
export async function reload (certain) {
  const mine = ++asked; const forN = n; const p = await get(`/api/pr/${n}${certain === true ? '?fresh=1' : ''}`)
  if (forN === n && pr && mine === asked) { sure(); take(p) } return p
}
/** The only way a later push gets on the page: with the new commits in front of the person. */
async function showNew () {
  const forN = n
  try {
    const p = await get(`/api/pr/${n}?fresh=1`); if (forN !== n) return
    if (box.open) box.close()
    sure(); asked++; const moved = p.head !== pr.head; set({ pr: p }); N.settle?.()
    if (!moved) { drawTop(); return drawTab() }
    noteVisit(); set({ files: null, seenOnly: false }); await go(`/${n}/code`); await loadFiles(); if (forN === n && before && files) await acts.since?.()
  } catch (e) { toast(e.message, true) }
}

// ---- doing things
const flying = new Set(); const ALONE = ['merge', 'review', 'close', 'draft', 'update']
/** Sends one change and says how it went: { ok } or { error }. The same one is never sent twice at once, and big ones never side by side. */
export async function attempt (what, body) {
  const k = ALONE.includes(what) ? 'alone' : what + JSON.stringify(body); if (flying.has(k)) return {}
  flying.add(k); document.body.classList.add('busy')
  try { return { ok: await post(`/api/pr/${n}/${what}`, body) } } catch (error) { if (error.signIn || error.code === 'login') error.message = 'Your sign-in has ended. What you wrote stays here.'; return { error } } finally { flying.delete(k); if (!flying.size) document.body.classList.remove('busy') }
}
/** The usual way: a toast when it worked, the reason when not. Returns the server's answer or false. */
export async function change (what, body, done) {
  const { ok, error } = await attempt(what, body)
  if (ok) { if (done) toast(unsent(done)); return ok }
  if (error) { toast(error.message, true); if (!link.ended) reload(true).catch(() => {}) }
  return false
}

const waiting = () => listData?.open.filter((p) => (p.group ?? (p.state.key === 'ready' ? 'you' : null)) === 'you' && p.n !== n && handled.get(p.n) !== p.head) ?? []
const nextOne = () => { const l = waiting(); return l.find((p) => p.created > pr.created) ?? l[0] }
/** A decision dialog opened: have the next one ready. */
export async function lineUp () { if (!history.state?.queue) return; const forN = n; try { setList(await get('/api/prs')) } catch {} if (forN === n && pr) { const x = nextOne(); if (x) preload(x.n) } }
/** After a merge or a review: the next one if this visit came from the queue, else stay. */
export async function onward (said) {
  const was = n; handled.set(n, pr.head)
  if (!history.state?.queue) { toast(unsent(said)); set({ listData: null }); return reload(true).catch(() => {}) }
  if (!listData) try { setList(await get('/api/prs')) } catch {}
  if (was !== n) return
  const left = waiting().length; const x = nextOne(); if (listData) setList(listData)
  toast(`${unsent(`${said} #${n}`)}. ${left ? `${left} left` : 'That was the last one'}`, false, { undo: () => go('/' + was, { queue: true }), label: 'Go back' })
  await go(x ? '/' + x.n : '/', { queue: true })
}
/** GitHub said it is merged, so it is, even when its lists need a moment. */
export function markMerged () { if (me.dry) return; merged.add(n); if (live()) set({ pr: { ...pr, state: { key: 'merged', say: 'Merged', stop: [] }, merged: new Date().toISOString(), mergedBy: me.login } }); drawTop(); redraw() }

const press = (el, word) => { const html = el?.innerHTML; el?.setAttribute('aria-busy', 'true'); if (el && word) el.textContent = word; return () => { el?.removeAttribute('aria-busy'); if (word && /…$/.test(el?.textContent)) el.innerHTML = html } }
document.addEventListener('submit', async (e) => {
  const f = e.target; const run = submits[f.dataset.act]; if (!run) return; e.preventDefault(); if (f.dataset.going) return
  f.dataset.going = 1; const done = press(e.submitter ?? $('button.main, button:not([type=button])', f), 'Sending…')
  try { await run(f, { text: $('#mt, textarea[data-text]', f)?.value.trim(), value: e.submitter?.value }) } finally { delete f.dataset.going; done(); if (pr) boxNews() }
})
document.addEventListener('click', async (e) => {
  const num = e.target.closest('.diff .num[data-line]'); if (num) return N.startNote(num, e.shiftKey)
  const a = e.target.closest('a, button, input[data-act]'); if (!a || e.defaultPrevented) return
  if (a.tagName === 'A' && (e.metaKey || e.ctrlKey || e.shiftKey || e.button)) return
  if (a.parentElement?.id === 'menu') $('#menu').hidePopover()
  if (a.dataset.go != null) { e.preventDefault(); return go(a.getAttribute('href')) }
  if (a.dataset.shot && a.tagName === 'A') { e.preventDefault(); set({ wantShot: a.dataset.shot }); return go(`/${n}/look`) }
  if (a.dataset.file) { e.preventDefault(); if (box.open) box.close(); if (tab !== 'code') go(`/${n}/code`); return void setTimeout(() => jump(a.dataset.file, a.dataset.line, a), 30) }
  if (a.dataset.copy) { try { await navigator.clipboard.writeText(a.dataset.copy); toast('Copied') } catch { toast('Your browser did not allow copying.', true) } return }
  if (a.classList.contains('add')) return N.startNote(a.closest('td'), e.shiftKey)
  const act = a.dataset.act; if (!act || a.form?.dataset.act === act || a.getAttribute('aria-busy') === 'true') return
  const r = acts[act]?.(a, { path: a.closest('.file')?.dataset.path, on: Boolean(a.dataset.on) })
  if (r?.then) { const done = press(a); r.finally(done) }
})
Object.assign(acts, {
  signout: async () => { await fetch('/logout', { method: 'POST' }); location.href = '/' },
  again: () => { set({ pr: null, listData: null }); return route() }, fresh: showNew, files: loadFiles
})
document.addEventListener('input', (e) => { const t = e.target; if (t.dataset?.text) { N.keepText(t.dataset.text, t.value); N.grow(t) } })
document.addEventListener('keydown', (e) => {
  if (e.isComposing) return
  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { // sends what is being written; a merge is never one key away
    const f = e.target.form ?? (box.open ? $('form', box) : null); if (!f || !submits[f.dataset.act]) return; e.preventDefault(); if (e.repeat || f.dataset.act === 'domerge') return
    if (!e.shiftKey) return f.requestSubmit()
    const yes = $('[value=APPROVE]', f); if (yes && !yes.disabled) f.requestSubmit(yes)
    return
  }
  const menu = $('#menu:popover-open'); if (menu) { const step = { ArrowDown: 1, ArrowUp: -1 }[e.key]; if (step) { e.preventDefault(); const l = $$('a, button', menu); const i = l.indexOf(document.activeElement); l.at(i < 0 ? (step > 0 ? 0 : -1) : (i + step) % l.length)?.focus() } return }
  if (box.open || e.metaKey || e.ctrlKey || e.altKey || e.target.closest?.('input:not([type=checkbox]), textarea, select')) return
  const key = letter(e); if (key.length === 1 && keep.get('nokeys')) return
  if (pr && /^[1-6]$/.test(key)) { const t = TABS[key - 1][0]; if (has(t)) go(`/${n}${t === 'overview' ? '' : '/' + t}`); return }
  if ((pr || (!n && listData)) && keys[n ? tab : 'list']?.(e, key)) return e.preventDefault()
  if (key === '?') return keysBox()
  if (key === 'u' && n) return go('/')
  if (key === 'r' && pr && live()) { e.preventDefault(); return reviewBox() }
})
let rest; for (const x of ['pointerover', 'focusin']) document.addEventListener(x, (e) => { clearTimeout(rest); const a = e.target.closest?.('a[data-pr]'); if (a && !n) rest = setTimeout(() => preload(Number(a.dataset.pr)), 100) })

// ---- staying current without disturbing somebody who is writing
let timer
const plan = (ms) => { clearTimeout(timer); timer = setTimeout(tick, ms) }
const news = () => { if (n && pr) { drawTop(); boxNews() } else if (!n && listData && me) drawListTop() }
/** Asks again soon: for the time after a change that GitHub needs a moment for. */
export const lookAgain = (ms = 3000) => plan(ms)
/** Nobody knows what became of the last change: nothing may be decided until GitHub answers. */
export const doubt = () => { link.missed = 2; news(); plan(3000) }
function sure () { const was = link.missed > 1 || link.ended || (link.at && Date.now() - link.at > OLD); Object.assign(link, { at: Date.now(), missed: 0, ended: false, why: '' }); if (was) news() }
async function tick () {
  clearTimeout(timer); if (document.hidden) return plan(15000)
  if (dead) return; if (!shown) return route()
  const mine = turn
  try {
    if (n) { await reload(); if (mine !== turn) return; if (!files && filesError && !pr.newer) loadFiles() } else {
      const l = await get('/api/prs'); if (mine !== turn) return; const old = listData; sure(); setList(l); if (!same({ ...old, stale: 0 }, { ...listData, stale: 0 })) drawList()
    }
    plan(15000)
  } catch (e) {
    if (mine !== turn) return
    if (e.signIn || e.code === 'login') link.ended = true; else { link.missed += e.code === 'quota' ? 2 : 1; link.why = e.code === 'quota' ? e.message : '' }
    news(); plan(link.ended || e.code === 'quota' ? 60000 : 5000)
  }
}
document.addEventListener('visibilitychange', () => { if (document.hidden) return; if (link.at && Date.now() - link.at > OLD) news(); tick() })
setInterval(() => { for (const t of $$('time[datetime]')) { const x = ago(t.dateTime); if (t.textContent !== x) t.textContent = x } if (link.at && Date.now() - link.at > OLD && !document.hidden) news() }, 30000)
addEventListener('online', () => tick())
addEventListener('signedout', () => { if (!link.ended) { link.ended = true; news() } })
route()
