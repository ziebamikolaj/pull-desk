// Threads, unsent notes and half-written text. The rule here: a typed word is never lost and never sent twice.
import { $, $$, esc, count, get, post, when, md, toast, focusKept, withoutComments } from '/util.js'
import { me, pr, n, tab, files, filesHead, drafts, seenOnly, writing, page, box, openFiles, set, live, tends, unsent, acts, submits } from '/state.js'
import { go, reload } from '/app.js'
import { drawTop } from '/frame.js'
import * as Code from '/code.js'
import * as Look from '/look.js'
import { drawTalk } from '/talk.js'
import { parse, pair, colour, language } from '/diff.js'

// ---- what this browser remembers
// Two tabs write into the same place, so every change reads first, changes one entry and writes back.
const kept = new Map() // what the browser refused to store; it lives as long as the tab
const load = (k) => { if (kept.has(k)) return kept.get(k); try { return JSON.parse(localStorage.getItem('pd:' + k)) } catch { return null } }
let told = false
function store (k, v) {
  const empty = v == null || (typeof v === 'object' && !Object.keys(v).length)
  try { empty ? localStorage.removeItem('pd:' + k) : localStorage.setItem('pd:' + k, JSON.stringify(v)); kept.delete(k); return true } catch {
    if (empty) kept.delete(k); else { kept.set(k, v); if (!told && words(k)) { told = true; toast('This browser can’t save notes. Send them before you close the page.', true) } }
    return false
  }
}
const words = (k) => /^(drafts|half):/.test(k)
addEventListener('beforeunload', (e) => { if ([...kept.keys()].some(words)) e.preventDefault() })

let tabId = ''; try { tabId = sessionStorage.getItem('pd:tab') ?? '' } catch {}
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7)
const nameTab = () => { tabId = newId(); try { sessionStorage.setItem('pd:tab', tabId) } catch {} }
if (!tabId) nameTab()
let others = null; let looked = 0 // the tabs that were open at that moment, null while unknown
/** Holds a lock as long as the tab is open, so another tab can tell text that is being typed from text somebody left behind. */
async function claim () {
  if (!navigator.locks) return
  const hold = () => new Promise((resolve) => navigator.locks.request('pd-tab-' + tabId, { ifAvailable: true }, (l) => { resolve(Boolean(l)); return l && new Promise(() => {}) }))
  if (await hold()) return
  await new Promise((resolve) => setTimeout(resolve, 500)); if (await hold()) return // the same tab, still closing after a reload
  const was = tabId; nameTab(); const h = halves(); for (const k of Object.keys(h)) if (k.endsWith('|' + was)) h[k.slice(0, -was.length) + tabId] = h[k]; store('half:' + n, h); await hold() // a duplicated tab
}
const look = async () => { if (!navigator.locks) return; const at = Date.now(); others = new Set((await navigator.locks.query()).held.map((l) => l.name.replace('pd-tab-', ''))); looked = at }
const claimed = claim().catch(() => {})

// ---- notes that are finished but not sent
const gone = new Set() // deleted or sent in this tab
const stored = () => (load('drafts:' + n) ?? []).filter((d) => !gone.has(d.id))
function change (fn) { const l = fn(stored()); store('drafts:' + n, l); set({ drafts: l }) }
const put = (d) => { gone.delete(d.id); change((l) => l.some((x) => x.id === d.id) ? l.map((x) => x.id === d.id ? d : x) : [...l, d]) }
const drop = (ids) => { for (const i of ids) gone.add(i); change((l) => l) }

// ---- text that is still being written: one entry per box and tab
const halves = () => load('half:' + n) ?? {}
function half (k) {
  const h = halves(); if (h[`${k}|${tabId}`]) return h[`${k}|${tabId}`]
  const left = leftBehind(h, k)[0]; if (!left) return null
  delete h[left[0]]; h[`${k}|${tabId}`] = { ...left[1], at: Date.now() }; store('half:' + n, h); return left[1]
}
/** What was being typed in tabs that are closed now, newest first. */
const leftBehind = (h, k) => !others && navigator.locks ? [] : Object.entries(h).filter(([id, x]) => { const [key, who] = split(id); return key === k && who !== tabId && (others ? !others.has(who) && x.at < looked : Date.now() - x.at > 60000) }).sort((a, b) => b[1].at - a[1].at)
const split = (id) => { const i = id.lastIndexOf('|'); return [id.slice(0, i), id.slice(i + 1)] }
export function keepText (k, v) {
  if (!n) return
  if (k === 'note') { if (!writing) return; set({ writing: { ...writing, body: v } }) }
  const h = halves(); const id = `${k}|${tabId}`
  if (v?.trim()) h[id] = { v, at: Date.now(), ...(k === 'note' ? { w: { ...writing, body: v } } : {}) }; else if (h[id]) delete h[id]; else return
  store('half:' + n, h)
}
export function restoreText (el = page) { for (const t of $$('textarea[data-text]', el)) { const k = t.dataset.text; if (!t.value.trim() && k !== 'note') t.value = half(k)?.v ?? t.value; grow(t); label(t) } }
export const grow = (t) => { t.style.height = 'auto'; if (t.scrollHeight) t.style.height = Math.min(420, t.scrollHeight + 2) + 'px' }

/** Called when a PR is opened: its notes, and the box that was open when the page was left. */
export function loadNotes () {
  const forN = n; $('.told')?.remove(); set({ drafts: n ? stored() : [], writing: null }); from = null; fresh = []; pending = []; ids = null
  if (!n) return
  editing.clear(); for (const k of Object.keys(halves())) if (k.startsWith('edit:') && k.endsWith('|' + tabId)) editing.add(split(k)[0].slice(5))
  reopen()
  claimed.then(look).then(() => { if (forN !== n) return; const had = writing; reopen(); const more = leftOpen(); if (writing !== had || more.length) show(writing, ...more); restoreText() }).catch(() => {})
}
/** Only one box can be open. Notes left open in other closed tabs become unsent notes, so they can be seen. */
function leftOpen () {
  const h = halves(); const l = leftBehind(h, 'note'); if (!l.length) return []
  for (const [id] of l) delete h[id]; store('half:' + n, h); toast(`${count(l.length, 'unfinished note')} from a closed tab ${l.length === 1 ? 'is' : 'are'} back.`)
  return l.map(([, x]) => keepNote(x.w, x.v)).filter(Boolean)
}
function reopen () {
  if (writing) return
  const w = half('note')?.w; if (!w) return
  set({ writing: w }); if (w.path) openFiles.add(w.path)
}

// ---- where a note belongs
const place = ({ path, side, line, start, head, code, screen, shot, width, change: c }) => shot ? { screen, shot, width, change: c ?? null } : { path, side, line, start: start && start < line ? start : null, head, code }
export const lines = (d) => d.start && d.start < d.line ? `lines ${d.start}–${d.line}` : `line ${d.line}`
const where = (d) => d.shot ? (Look.shotWhere?.(d) ?? `Screens: ${d.screen}${d.width ? ', ' + d.width + ' px' : ''}${d.change ? ', change ' + d.change : ''}`) : `${d.path.split('/').at(-1)}, ${lines(d)}`
const isOld = (d) => !d.shot && Boolean(d.head && filesHead && d.head !== filesHead)

const hunks = new Map()
function hunkWith (path, side, line) {
  const f = files?.find((x) => x.path === path); if (!f?.patch) return null
  const k = filesHead + path; if (!hunks.has(k)) hunks.set(k, parse(f.patch))
  return hunks.get(k).find((h) => rowsOf(h, side).some(([l]) => l === line))
}
const rowsOf = (h, side) => h.rows.filter((r) => r.t !== (side === 'LEFT' ? '+' : '-')).map((r) => [side === 'LEFT' ? r.o : r.n, r.s])
/** GitHub takes notes on changed lines and the few around them, not on lines opened in between. */
export const takesNote = (path, side, line) => Boolean(hunkWith(path, side, line))

let from = null
/** `range`: true = from the last line that was pressed, a number = the other end. */
export function startNote (c, range) {
  if (seenOnly) return toast('Switch to “Everything” to write a note.', true)
  const path = c.closest('.file').dataset.path; const line = Number(c.dataset.line); const side = c.dataset.side; const h = hunkWith(path, side, line)
  if (!h) return toast('GitHub takes notes only on changed lines and the few around them. Write this one under Comments.', true)
  let other = typeof range === 'number' ? range : range && from?.path === path && from.side === side ? from.line : line
  if (hunkWith(path, side, other) !== h) { other = line; toast('One note can’t cover two separate changes.', true) }
  if (!range) from = { path, side, line }
  const a = Math.min(line, other); const b = Math.max(line, other)
  write({ path, side, line: b, start: a, head: filesHead, code: rowsOf(h, side).filter(([l]) => l >= a && l <= b).map(([, s]) => s) })
}

/** Opens the box at a place, or closes it with null. Text that is being written comes along to the new place. */
export function write (o) {
  const old = writing; const typed = old?.body?.trim() ? old.body : ''
  if (o) {
    // a new note takes its text along to another line, never to another screen; a note that existed before stays where it is
    const along = old && !old.id && !o.id && old.shot === o.shot
    if (along) o = { ...o, body: typed || o.body }
    else if (typed && (old.id !== o.id || old.shot !== o.shot) && typed !== old.base) { keepNote(old, typed); toast('The note you were writing is kept.') }
    if (o.id && o.base == null) o = { ...o, base: o.body }
    if (!o.shot && !o.head) o = { ...o, head: filesHead }
    if (o.path) openFiles.add(o.path)
  }
  set({ writing: o ?? null })
  if (o) keepText('note', o.body ?? ''); else { const h = halves(); if (h['note|' + tabId]) { delete h['note|' + tabId]; store('half:' + n, h) } }
  show(old, o)
  const t = $('[data-text="note"]', page); if (o && t) { t.focus({ preventScroll: true }); t.setSelectionRange(t.value.length, t.value.length); t.closest('form').scrollIntoView({ block: 'nearest' }) }
}
/** Draws again what belongs to these notes, wherever they are on the screen. */
function show (...list) {
  if (!pr) return
  focusKept(() => {
    if (tab === 'code') for (const p of new Set(list.map((d) => d?.path).filter(Boolean))) Code.redraw(p)
    if (tab === 'look') Look.drawNotes?.()
    if (tab === 'talk') drawTalk()
    drawTop(); if (tab === 'talk' || tab === 'look') restoreText()
  })
}
const toLine = (d) => { if (tab === 'code' && d?.path && !isOld(d)) Code.focusLine?.(d.path, d.side, d.line) }

/** Another tab may have changed, sent or deleted the note meanwhile. Then both versions stay. */
function keepNote (w, text) {
  const now = w.id && stored().find((d) => d.id === w.id); let id = w.id ?? newId()
  if (w.id && !now && text.trim() === w.base?.trim()) { toast('This note was already sent or deleted in another tab.'); return null }
  if (w.id && now?.body !== w.base && now?.body !== text) { id = newId(); toast(now ? 'This note was changed in another tab too. Both are kept.' : 'The first version was already sent or deleted in another tab. This one is kept as a new note.') }
  const d = { id, ...place(w), body: text }; put(d); return d
}

// ---- how notes and threads look
const btn = (act, text, more = '') => `<button type="button" class="btn" data-act="${act}" ${more}>${text}</button>`
export const draftBox = (d) => writing?.id === d.id ? '' : `<div class="thread note" data-draft="${esc(d.id)}"><p class="by"><b>Your note, not sent yet</b> <span>${d.shot ? esc(where(d)) : lines(d)}</span>${d.refused ? '<em class="hot">GitHub did not take it</em>' : ''}</p>${md(d.body)}<div class="row">${btn('editnote', 'Edit')}${btn('dropnote', 'Delete')}${d.refused ? btn('ascomment', going.has('as:' + d.id) ? 'Sending…' : 'Send it as a comment', going.has('as:' + d.id) ? 'disabled' : '') : ''}</div></div>`
export const composer = () => `<form class="thread note" data-act="note"><p class="by"><b>${writing.id ? 'Edit your note' : 'New note'}</b> <span>${writing.shot ? esc(where(writing)) : lines(writing)}</span></p><textarea rows="3" data-text="note" placeholder="What should change here?" aria-label="Note on ${esc(where(writing))}">${esc(writing.body ?? '')}</textarea><div class="row"><button class="btn main">Keep note</button>${writing.side === 'RIGHT' && writing.code?.length ? btn('suggest', 'Suggest a change') : ''}${btn('nonote', 'Cancel')}<small>Notes go out together when you send the review.</small></div></form>`
/** The code a note or an old thread was written on. */
export const codeOf = (d) => d.code?.length ? `<table class="bit"><tbody>${d.code.slice(-8).map((s, i, l) => `<tr><td>${d.line - l.length + 1 + i}</td><td><code>${esc(s) || ' '}</code></td></tr>`).join('')}</tbody></table>` : ''

/** For the bottom of a file in Code: whatever has no line there any more. `placed` holds the ids that are already under a line, 'open' stands for the open box. */
export function underFile (path, placed = new Set()) {
  const t = seenOnly ? [] : pr.threads.filter((x) => x.path === path && !placed.has(x.id) && (!x.outdated || !x.resolved)); const d = drafts.filter((x) => x.path === path && !placed.has(x.id) && x.id !== writing?.id); const open = writing?.path === path && !placed.has('open')
  if (!t.length && !d.length && !open) return ''
  return `<div class="under older"><h3>${seenOnly ? 'Your notes here' : 'Written on older code'}</h3>${t.map((x) => (x.resolved ? '' : hunkBox(x)) + threadBox(x)).join('')}${d.map((x) => codeOf(x) + draftBox(x)).join('')}${open ? codeOf(writing) + composer() : ''}</div>`
}
/** All unsent notes, for the review and merge dialogs. What stood here is what gets sent, nothing else. */
export function notesList () {
  shown = new Map(drafts.map((d) => [d.id, d.body]))
  return `<ul class="drafts">${drafts.map((d) => `<li><b>${esc(where(d))}</b> ${esc(plain(d.body))}</li>`).join('')}${writing?.body?.trim() ? `<li class="quiet">The note you are still writing (${esc(where(writing))}) is not sent. Press “Keep note” first to send it too.</li>` : ''}</ul>`
}
let shown = new Map()
export const showsNotes = () => { shown = new Map(drafts.map((d) => [d.id, d.body])) }

const pic = (c) => c.by.avatar ? `<img src="${esc(c.by.avatar)}" alt="" width="20" height="20" loading="lazy">` : ''
const edited = (c) => c.edited && new Date(c.edited) - new Date(c.at) > 60000
/** The review bot under its own name. `github-actions` is every workflow of the repo, so there only what reads like a review is its. */
const nameOf = (c) => { const r = me?.reviewer; return r && c.by.login === r.login && (r.login !== 'github-actions' || /^##\s*Verdict\b/im.test(c.md) || pr.threads.some((t) => t.comments.includes(c))) ? `${r.name} review` : c.by.login }
export const person = (c) => `<p class="by">${pic(c)}<b>${esc(nameOf(c))}</b> <span>${when(c.at)}${edited(c) ? `, changed ${when(c.edited)}` : ''}</span>${isNew(c) ? '<em class="new">New</em>' : ''}</p>`
export const plain = (s) => { const x = withoutComments(s).replace(/```[\s\S]*?(```|$)/g, ' (code) ').replace(/^\s*(#+|>|[-*])\s+/gm, '').replace(/[*`]/g, '').replace(/(^|\s)_(\S(?:.*?\S)?)_(?=[\s.,:;]|$)/g, '$1$2').replace(/\s+/g, ' ').trim(); return x.length > 90 ? x.slice(0, 90) + '…' : x }

const editing = new Set()
/** One comment, with Edit and Delete when it was written here. */
export function say (c, kind) {
  const id = String(c.id); const mine = c.mine && !c.waiting && kind !== 'review' // a review can't be changed afterwards
  if (mine && editing.has(id)) return `<form class="say" data-act="editsay" data-say="${esc(id)}" data-kind="${kind}">${person(c)}<textarea rows="3" data-text="edit:${esc(id)}" aria-label="Edit your comment">${esc(half('edit:' + id)?.v ?? c.raw ?? c.md)}</textarea><div class="row"><button class="btn main" ${going.has('edit:' + id) ? 'disabled' : ''}>${going.has('edit:' + id) ? 'Saving…' : 'Save'}</button>${btn('noedit', 'Cancel')}</div></form>`
  return `<div class="say" data-say="${esc(id)}" data-kind="${kind}">${person(c)}${commits(md(c.md))}${mine ? `<div class="own"><button type="button" class="link" data-act="edit">Edit</button><button type="button" class="link" data-act="remove">Delete</button></div>` : ''}</div>`
}
/** "Fixed in 2aa18d97" leads to that commit. */
function commits (html) {
  if (!/\b[0-9a-f]{7,40}\b/.test(html)) return html
  const t = document.createElement('template'); t.innerHTML = html; const walk = document.createTreeWalker(t.content, NodeFilter.SHOW_TEXT); const l = []
  while (walk.nextNode()) if (!walk.currentNode.parentElement?.closest('a, pre')) l.push(walk.currentNode)
  for (const x of l) {
    const bits = x.data.split(/\b([0-9a-f]{7,40})\b/); if (bits.length < 2) continue
    x.replaceWith(...bits.map((b, i) => { const c = i % 2 && pr.commits.find((y) => y.sha.startsWith(b)); if (!c) return b; const a = document.createElement('button'); a.type = 'button'; a.className = 'link sha'; a.dataset.act = 'commit'; a.dataset.sha = c.sha; a.title = 'Show what this commit changed: ' + c.title; a.textContent = b; return a }))
  }
  return t.innerHTML
}
const TURN = { you: 'Waiting for you', agent: 'Not answered yet' }
export const agentLine = () => `Work through the open review threads on ${pr.url}: fix or answer each one.`
/** Your own pull request, or one that a bot opened: then a coding agent may be the one who reads the answers. */
export const forAgent = () => pr.mine || pr.by.bot
function turn (t) {
  if (t.resolved) return t.resolvedBy ? `<span>Resolved by ${esc(t.resolvedBy)}</span>` : ''
  const mine = t.comments.at(-1).mine
  return `${t.blocking ? '<em class="hot">Blocking</em>' : ''}${live() ? `<em class="${t.turn === 'you' && !mine ? 'you' : ''}">${mine ? t.comments.every((c) => c.mine) ? 'Waiting for a reply' : 'Answered, waiting for a reply' : TURN[t.turn] ?? ''}</em>${mine && forAgent() ? `<button type="button" class="link" data-copy="${esc(agentLine())}">Copy for your agent</button>` : ''}` : `<em class="you">${pr.state.key === 'merged' ? 'Merged' : 'Closed'} with this open</em>`}`
}
export const threadBox = (t) => `<div class="thread ${t.resolved ? 'solved' : ''}" data-thread="${esc(t.id)}">${t.resolved ? `<details><summary>Resolved: ${esc(plain(t.comments[0].md))}</summary>${inner(t)}</details>` : inner(t)}</div>`
function inner (t) {
  const on = going.has('reply:' + t.id); const off = on ? 'disabled aria-busy="true"' : ''
  return `<p class="turn">${turn(t)}</p>${t.comments.map((c) => say(c, 'line')).join('')}<form data-act="reply" data-to="${esc(t.comments[0].id)}"><textarea rows="1" data-text="reply:${esc(t.id)}" placeholder="Reply" aria-label="Reply" ${on ? 'readonly' : ''}></textarea><div class="row"><button class="btn" ${off}>${on ? 'Sending…' : 'Reply'}</button>${tends() ? `<button type="button" class="btn" data-act="resolve" data-on="${t.resolved ? '' : 1}" ${off}>${t.resolved ? 'Open again' : 'Resolve'}</button>` : ''}</div></form>`
}
/** Resolve never leaves typed words behind. */
function label (t) { const b = t.dataset.text?.startsWith('reply:') && $('[data-act="resolve"]', t.form); if (b && !b.disabled) b.textContent = b.dataset.on ? (t.value.trim() ? 'Reply and resolve' : 'Resolve') : (t.value.trim() ? 'Reply and open again' : 'Open again') }

const taller = new Map()
/** The lines a thread is about, all of them, with their numbers. */
export function hunkBox (t) {
  const h = parse(t.hunk)[0]; if (!h?.rows.length) return ''
  pair([h]); colour(h, language(t.path)); const side = t.side ?? 'RIGHT'; const at = (r) => side === 'LEFT' ? r.o : r.n
  const end = t.was ?? t.line; const start = t.wasStart ?? (t.start && t.line ? end - (t.line - t.start) : end)
  const about = h.rows.findIndex((r) => at(r) >= start && (side === 'LEFT' ? r.t !== '+' : r.t !== '-')); const first = Math.max(0, Math.min(about < 0 ? h.rows.length : about - 1, h.rows.length - 5) - (taller.get(t.id) ?? 0)); const rows = h.rows.slice(first)
  return `<div class="hunk" data-hunk="${esc(t.id)}">${first ? `<button type="button" class="link" data-act="taller">Show ${first > 20 ? '20 more lines' : count(first, 'more line')}</button>` : ''}<table><tbody>${rows.map((r) => `<tr class="${r.t === '+' ? 'plus' : r.t === '-' ? 'minus' : ''}${start < end && at(r) >= start && at(r) <= end ? ' in' : ''}"><td>${(r.t === '-' ? r.o : r.n) ?? ''}</td><td><code>${r.html || ' '}</code></td></tr>`).join('')}</tbody></table></div>`
}

// ---- what is new since the last visit
// a review without a word, sent by you, carries no mark that it came from here, and is still not news to you
const everything = () => [...pr.threads.flatMap((t) => t.comments), ...pr.talk.filter((c) => !c.quiet && !(c.by.login === me?.login && !clean(c.md)))]
const stamp = (c) => (edited(c) ? c.edited : c.at)
const newest = () => everything().map(stamp).sort().at(-1) ?? new Date().toISOString()
let since = { n: 0, at: null }
const isNew = (c) => !c.mine && !(c.by.login === me?.login && !clean(c.md)) && since.n === n && stamp(c) > since.at
export const newCount = () => { const at = load('talk:' + n); return at ? everything().filter((c) => !c.mine && stamp(c) > at).length : 0 }
/** The Comments tab was on the screen. */
export const sawTalk = () => { const t = newest(); if (load('talk:' + n) !== t) store('talk:' + n, t); fresh = []; $('.told')?.remove() }

let ids = null; let pending = []; let fresh = []
const key = (c) => c.id + stamp(c)
/** Called with every fresh answer: finds out what is new, and what arrived although no answer came. */
export function settle () {
  if (since.n !== n) { const at = load('talk:' + n); since = { n, at: at ?? newest() }; if (!at) store('talk:' + n, since.at) }
  pending = ids ? everything().filter((c) => !c.mine && !ids.has(key(c))) : []; ids = new Set(everything().map(key))
  for (const t of tries()) if (!going.has(t.key) && !going.has('review')) { if (arrived(pr, t)) landed(t); else if (Date.now() - t.at > 864e5) untry(t.id) }
}
/** Somebody is typing, so nothing moves. Say what came in and let them open it. */
export function announce () {
  fresh = [...fresh.filter((c) => !pending.some((x) => x.id === c.id)), ...pending]; pending = []; $('.told')?.remove(); if (!fresh.length) return
  document.body.insertAdjacentHTML('beforeend', `<div class="told" role="status"><button class="btn" data-act="shownews">${count(fresh.length, 'new comment')}. Show</button></div>`)
}

// ---- sending
const going = new Set()
/** Runs one action at a time per key, and the buttons say so while it lasts. */
async function doing (key, form, text, fn) {
  if (going.has(key)) return false
  going.add(key); const b = form ? $$('button', form) : []; const main = b.find((x) => x.type === 'submit' && x === document.activeElement) ?? b.find((x) => x.type === 'submit'); const was = main?.textContent; const area = form && $('textarea', form)
  for (const x of b) x.disabled = true
  if (main) { main.textContent = text; main.setAttribute('aria-busy', 'true') } if (area) area.readOnly = true
  try { return await fn() } finally { going.delete(key); for (const x of b) x.disabled = false; if (main) { main.textContent = was; main.removeAttribute('aria-busy') } if (area) { area.readOnly = false; label(area) } }
}
// A send whose answer got lost may have arrived. It is written down before it leaves, and looked up before it is sent again.
const tries = () => load('sent:' + n) ?? []
const untry = (id) => store('sent:' + n, tries().filter((t) => t.id !== id))
const clean = (s) => (s ?? '').replace(/<!-- written-in-pull-desk -->/g, '').replace(/\r/g, '').trim()
const byMe = (c) => c.mine || c.by.login === me?.login
const said = (p, t) => (t.what === 'reply' ? p.threads.find((x) => String(x.comments[0].id) === String(t.body.to))?.comments.slice(1) ?? [] : t.what === 'comment' ? p.talk.filter((c) => c.kind === 'comment') : p.talk.filter((c) => c.kind === 'review' && (!t.body.event || t.body.event === 'COMMENT' || c.verdict === { APPROVE: 'APPROVED', REQUEST_CHANGES: 'CHANGES_REQUESTED' }[t.body.event]))).filter((c) => byMe(c) && clean(c.raw ?? c.md) === clean(t.body.body))
const noted = (p, d) => p.threads.filter((x) => x.path === d.path && byMe(x.comments[0]) && clean(x.comments[0].raw ?? x.comments[0].md) === clean(d.body) && [x.line, x.was].includes(d.line))
const twins = (p, t) => (t.body.notes?.length ? t.body.notes.flatMap((d) => noted(p, d)).map((x) => x.id) : said(p, t).map((c) => c.id)).map(String)
const arrived = (p, t) => twins(p, t).some((i) => !t.had.includes(i))
function landed (t) { untry(t.id); const same = (t.ids ?? []).filter(([i, b]) => stored().find((d) => d.id === i)?.body === b).map(([i]) => i); if (same.length) { drop(same); if (tab === 'look') Look.drawNotes?.() } if (t.text && clean(halves()[`${t.text}|${tabId}`]?.v) === clean(t.said)) { keepText(t.text, ''); for (const x of $$(`textarea[data-text="${CSS.escape(t.text)}"]`)) x.value = '' } }
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const latest = async (forN) => { for (let i = 0; ; i++) { const p = await get(`/api/pr/${forN}?fresh=1`); if (!p.stale || i > 5) return p; await wait(700) } }

/** Sends one text. `text` = the box it came from, `ids` = the notes in it. Resolves when it is on GitHub, throws a plain sentence when it is not. */
async function deliver (what, body, { text, said: words, ids: of, key: k }) {
  const forN = n
  for (const before of tries().filter((t) => t.key === k)) {
    const came = arrived(await latest(forN), before); if (forN !== n) throw new Error('Nothing was sent.'); if (!came) { untry(before.id); continue }
    landed(before); if (JSON.stringify(before.body) === JSON.stringify(body)) return
    throw new Error('What you sent before did arrive. Look at it first, then send the rest.')
  }
  const t = { id: newId(), at: Date.now(), what, body, text, said: words, ids: of, key: k, had: [] }; t.had = twins(pr, t); store('sent:' + forN, [...tries(), t])
  try { await post(`/api/pr/${forN}/${what}`, body) } catch (e) {
    if (e.status && e.status < 500 && e.code !== 'down') { if (forN === n) untry(t.id); throw e }
    for (const ms of [500, 2000, 5000]) {
      await wait(ms); let p; try { p = await latest(forN) } catch { continue }
      if (forN !== n) throw e // another PR is open now; settle() looks when this one is opened again
      if (arrived(p, t)) return landed(t)
    }
    throw new Error('No answer came back. Your text is still here. Before it is sent again, this page checks whether it arrived.')
  }
  if (forN === n) landed(t); else { store('sent:' + forN, (load('sent:' + forN) ?? []).filter((x) => x.id !== t.id)); if (of?.length) { for (const [i] of of) gone.add(i); store('drafts:' + forN, (load('drafts:' + forN) ?? []).filter((d) => !gone.has(d.id))) } if (text) { const h = load('half:' + forN) ?? {}; if (clean(h[`${text}|${tabId}`]?.v) === clean(words)) { delete h[`${text}|${tabId}`]; store('half:' + forN, h) } } }
}
const dry = unsent
const again = () => Promise.resolve(reload()).catch(() => {})
const spoken = (body, id) => ({ id: id ?? 'new' + newId(), by: { login: me.login, avatar: me.avatar }, at: new Date().toISOString(), md: body, mine: true, waiting: true })

const forComment = (d) => `**${where(d)}**${/^https:/.test(location.origin) && d.shot && Look.shotUrl ? ` ([show](${Look.shotUrl(d)}))` : ''}${d.shot ? '' : `, \`${d.path}\`${d.code?.length ? `\n\n\`\`\`\`\n${d.code.join('\n')}\n\`\`\`\``  : ''}`}\n\n${d.body}`
/** Sends the unsent notes with a message. True when everything is on GitHub. What went out is gone from the list even if a later part fails. */
export async function sendReview ({ event = 'COMMENT', body = '', asked, head } = {}) {
  if (going.has('review')) return false
  going.add('review'); try { return navigator.locks ? await navigator.locks.request('pd-send-' + n, { ifAvailable: true }, (l) => l ? review() : (toast('Your notes are being sent from another tab.', true), false)) : await review() } finally { going.delete('review') }
  async function review () {
    const forN = n; const now = stored(); const seen = shown
    if (now.some((d) => seen.get(d.id) !== d.body)) { set({ drafts: now }); const l = $('.drafts', box); if (l) l.outerHTML = notesList(); else { showsNotes(); show(...now) } toast('Your notes changed in another tab. Look at them again before you send.', true); return false }
    set({ drafts: now }); const pics = now.filter((d) => d.shot); const code = now.filter((d) => !d.shot && !d.refused); const at = head ?? pr.head; const words = body.trim()
    if (now.length > pics.length + code.length) { toast('GitHub did not take one of your notes. Under Comments you can send it as a comment, or delete it.', true); return false }
    const text = [words, ...pics.map(forComment)].filter(Boolean).join('\n\n')
    if (!text && !now.length && event !== 'APPROVE') { toast(event === 'REQUEST_CHANGES' || asked ? 'Say what should change.' : seen.size ? 'These notes were already sent from another tab.' : 'Write something first.', true); return !now.length && seen.size > 0 && event === 'COMMENT' && !asked }
    // notes written on an older push go out against that push, so they land on the lines they were written for
    for (const h of new Set([...code.map((d) => d.head).filter((x) => x && x !== at), at])) {
      const last = h === at; const own = code.filter((d) => (d.head || at) === h); if (last && !text && !own.length && event === 'COMMENT') continue
      const req = { event: last ? event : 'COMMENT', head: h, notes: own.map(({ path, side, line, start, body: b }) => ({ path, side, line, start, body: b })), ...(last && (text || event === 'REQUEST_CHANGES' || asked) ? { body: text || 'See the notes.' } : {}), ...(last && asked ? { asked: true } : {}) }
      try { await deliver('review', req, { key: 'review', text: last && words ? 'review' : null, said: body, ids: [...own, ...(last ? pics : [])].map((d) => [d.id, d.body]) }) } catch (e) {
        if (forN === n && [404, 422].includes(e.status) && own.length && e.code !== 'moved') {
          const bad = last ? own.filter((d) => !takesNote(d.path, d.side, d.line)) : own
          if (bad.length) { for (const d of bad) put({ ...d, refused: true }); if (!box.open) show(...bad); toast(`GitHub did not take ${count(bad.length, 'note')}: ${bad.map(where).join(', ')}. Under Comments you can send ${bad.length === 1 ? 'it' : 'them'} as a comment.`, true); return false }
        }
        toast(e.message, true); return false
      }
    }
    if (forN === n) keepText('review', ''); toast(dry({ COMMENT: asked ? 'Changes requested' : 'Review sent', APPROVE: 'Approved', REQUEST_CHANGES: 'Changes requested' }[event])); return true
  }
}

async function reply (f, on) {
  const t = pr.threads.find((x) => x.id === f.closest('[data-thread]').dataset.thread); const area = $('textarea', f); const words = area.value.trim(); const k = 'reply:' + t.id
  if (!words && on == null) return area.focus()
  const had = f.contains(document.activeElement) // the buttons are disabled while it is sent, which drops the focus
  await doing(k, f, 'Sending…', async () => {
    if (words) {
      try { await deliver('reply', { to: f.dataset.to, body: words }, { key: k, text: k, said: words }) } catch (e) { return toast(e.message, true) }
      area.value = ''; const now = pr?.threads.find((x) => x.id === t.id); if (now && !now.comments.some((c) => byMe(c) && clean(c.raw ?? c.md) === words && c.id !== now.comments[0].id && Date.now() - new Date(c.at) < 60000)) now.comments.push(spoken(words)); if (now && on == null) now.turn = 'agent'
    }
    if (on == null) { toast(dry('Replied')); return }
    const now = pr?.threads.find((x) => x.id === t.id); if (!now) return
    now.resolved = on; try { await post(`/api/pr/${n}/resolve`, { thread: t.id, on }); toast(dry(words ? (on ? 'Replied and resolved' : 'Replied and opened again') : on ? 'Resolved' : 'Opened again')) } catch (e) { now.resolved = !on; toast(words ? `Your reply is sent. ${on ? 'Resolving' : 'Opening it again'} did not work: ${e.message}` : e.message, true) }
  })
  if (!pr?.threads.some((x) => x.id === t.id)) return
  show(t); await again()
  if (!had || document.activeElement !== document.body) return
  const h = $(`[data-thread="${CSS.escape(t.id)}"]`, page); if (h) (h.checkVisibility() ? $('summary, [data-act=resolve]', h) : h.closest('details:not([open])')?.querySelector(':scope > summary'))?.focus({ preventScroll: true })
}

Object.assign(acts, {
  suggest: () => { const t = $('[data-text="note"]'); t.value += `${t.value && !t.value.endsWith('\n') ? '\n' : ''}\`\`\`suggestion\n${writing.code.join('\n')}\n\`\`\``; keepText('note', t.value); grow(t); t.focus() },
  nonote: () => { const w = writing; write(null); toLine(w); if (w?.body?.trim() && w.body !== w.base) toast('Note thrown away.', false, { undo: () => { if (writing?.body?.trim()) show(keepNote(w, w.body)); else write(w) } }) },
  editnote: (a) => { const d = drafts.find((x) => x.id === a.closest('[data-draft]').dataset.draft); if (d) write({ ...d, base: d.body }) },
  dropnote: (a) => { const d = drafts.find((x) => x.id === a.closest('[data-draft]').dataset.draft); if (!d) return; const forN = n; drop([d.id]); show(d); toLine(d); toast('Note deleted.', false, { undo: () => { if (n === forN) { put(d); show(d); $(`[data-draft="${CSS.escape(d.id)}"] [data-act=editnote]`, page)?.focus() } else { gone.delete(d.id); store('drafts:' + forN, [...(load('drafts:' + forN) ?? []), d]) } } }) },
  ascomment: async (a) => { const d = drafts.find((x) => x.id === a.closest('[data-draft]').dataset.draft); if (!d) return; await doing('as:' + d.id, a.parentElement, 'Sending…', async () => { a.textContent = 'Sending…'; try { await deliver('comment', { body: forComment(d) }, { key: 'as:' + d.id, ids: [[d.id, d.body]] }); toast(dry('Comment sent')) } catch (e) { a.textContent = 'Send it as a comment'; toast(e.message, true) } }); show(d); await again() },
  sendnotes: async (a) => { a.disabled = true; a.textContent = 'Sending…'; const l = drafts; const ok = await sendReview(); show(...l); if (ok) await again() },
  resolve: (a, { on }) => reply(a.form, on),
  taller: (a) => { const id = a.closest('[data-hunk]').dataset.hunk; taller.set(id, (taller.get(id) ?? 0) + 20); const t = pr.threads.find((x) => x.id === id); a.closest('.hunk').outerHTML = hunkBox(t) },
  edit: (a) => { const s = a.closest('[data-say]'); editing.add(s.dataset.say); again1(s); $(`[data-text="edit:${CSS.escape(s.dataset.say)}"]`)?.focus() },
  noedit: (a) => { const s = a.closest('[data-say]'); const k = 'edit:' + s.dataset.say; const v = $('textarea', s).value; const c = find(s.dataset.say); editing.delete(s.dataset.say); keepText(k, ''); again1(s); if (c && clean(v) !== clean(c.raw ?? c.md)) toast('Your change was thrown away.', false, { undo: () => { editing.add(String(c.id)); keepText(k, v); const x = $(`[data-say="${CSS.escape(String(c.id))}"]`); if (x) again1(x) } }) },
  remove: (a) => { const s = a.closest('[data-say]'); a.parentElement.innerHTML = '<span>Delete it for everybody?</span><button type="button" class="link hot" data-act="reallyremove">Delete</button><button type="button" class="link" data-act="noremove">Keep it</button>'; $('[data-act="noremove"]', s).focus() },
  noremove: (a) => again1(a.closest('[data-say]')),
  reallyremove: async (a) => { const s = a.closest('[data-say]'); const id = s.dataset.say; const kind = s.dataset.kind; a.disabled = true; a.textContent = 'Deleting…'; try { await post(`/api/pr/${n}/remove`, { kind, id: Number(id) }) } catch (e) { if (e.status !== 404) { a.disabled = false; a.textContent = 'Delete'; return toast(e.message, true) } } toast(dry('Deleted')); const t = pr.threads.find((x) => x.comments.some((c) => String(c.id) === id)); if (t) { t.comments = t.comments.filter((c) => String(c.id) !== id); if (!t.comments.length) pr.threads.splice(pr.threads.indexOf(t), 1) } else pr.talk = pr.talk.filter((c) => String(c.id) !== id); show(t ?? {}); await again() },
  shownews: () => {
    const l = fresh; fresh = []; $('.told')?.remove(); const t = pr.threads.find((x) => l.some((c) => x.comments.some((y) => y.id === c.id)))
    if (tab === 'code' && t) { openFiles.add(t.path); show(t) } else if (tab === 'talk') show({}); else go(`/${n}/talk`)
    let i = 0; const look = () => { const el = l.map((c) => $(`[data-say="${CSS.escape(String(c.id))}"]`, page)).find(Boolean); if (el) { const d = el.closest('details'); if (d) d.open = true; el.tabIndex = -1; el.focus({ preventScroll: true }); el.scrollIntoView({ block: 'center' }) } else if (i++ < 20) setTimeout(look, 100) }; look()
  }
})
const find = (id) => everything().find((c) => String(c.id) === id)
const again1 = (s) => { const id = s.dataset.say; const c = find(id); if (!c) return; focusKept(() => { s.outerHTML = say(c, s.dataset.kind) }); const t = $(`[data-text="edit:${CSS.escape(id)}"]`); if (t) grow(t) }

submits.note = (f, { text }) => { if (!text) return void $('textarea', f).focus(); const w = writing; const d = keepNote(w, text); write(null); if (d) show(d); toLine(w) }
submits.reply = (f) => reply(f)
submits.comment = async (f, { text }) => {
  if (!text) return void $('textarea', f).focus()
  const forN = n; let ok = false
  await doing('comment', f, 'Sending…', async () => { try { await deliver('comment', { body: text }, { key: 'comment', text: 'comment', said: text }); ok = true; $('textarea', f).value = ''; toast(dry('Comment sent')) } catch (e) { toast(e.message, true) } })
  if (!ok || forN !== n) return
  pr.talk.push({ kind: 'comment', ...spoken(text) }); show({}); await again()
}
submits.editsay = async (f, { text }) => {
  const id = f.dataset.say; const k = 'edit:' + id; if (!text) return toast('An empty comment can’t be saved. Use Delete instead.', true)
  let ok = false; await doing(k, f, 'Saving…', async () => { try { await post(`/api/pr/${n}/edit`, { kind: f.dataset.kind, id: Number(id), body: text }); ok = true } catch (e) { toast(e.status ? e.message : 'No answer came back. Your text is still here, press Save again.', true) } })
  if (!ok) return
  editing.delete(id); keepText(k, ''); const c = find(id); if (c) { c.md = text; c.raw = text } toast(dry('Saved')); const s = $(`[data-say="${CSS.escape(id)}"]`); if (s) again1(s); await again()
}

document.addEventListener('input', (e) => { if (e.target.dataset?.text) label(e.target) })
// Escape closes a note only when nothing would be lost
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || e.isComposing || e.target.dataset?.text !== 'note') return
  e.stopPropagation(); e.preventDefault(); const w = writing
  if (!e.target.value.trim()) write(null); else e.target.blur()
  toLine(w)
}, true)
// another tab kept, sent or deleted a note
addEventListener('storage', (e) => {
  if (!n || !pr || (e.key && e.key !== 'pd:drafts:' + n)) return
  const was = drafts; const now = stored(); if (JSON.stringify(was) === JSON.stringify(now)) return
  set({ drafts: now }); const one = (l, d) => l.some((x) => JSON.stringify(x) === JSON.stringify(d)); const diff = [...was.filter((d) => !one(now, d)), ...now.filter((d) => !one(was, d))]
  const typing = document.activeElement?.matches?.('textarea[data-text]') && page.contains(document.activeElement)
  if (typing && tab === 'talk') return drawTop()
  const here = typing && document.activeElement.closest('.file')?.dataset.path; show(...diff.filter((d) => d.path !== here))
})
