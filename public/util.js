import { marked, Lexer } from '/vendor/marked.js'
import DOMPurify from '/vendor/purify.js'

export const $ = (s, el = document) => el.querySelector(s)
export const $$ = (s, el = document) => [...el.querySelectorAll(s)]
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
export const count = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`

// An error has .status and .code when the server answered. Without a status nobody knows whether the request arrived.
async function ask (url, o, silent) {
  const r = await fetch(url, o).catch(() => { throw new Error(silent) })
  const j = await r.json().catch(() => ({ error: `The server answered ${r.status}.` }))
  if (r.status === 401) dispatchEvent(new Event('signedout'))
  if (!r.ok) throw Object.assign(new Error(j.error), { status: r.status, code: j.code, signIn: j.signIn, signOut: j.signOut })
  return j
}
export const get = (url) => ask(url, { headers: { accept: 'application/json' } }, 'The server is not answering.')
// the server refuses a change when somebody else signed in meanwhile
export const post = (url, body) => ask(url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-pull-desk': '1', ...(ctx.login ? { 'x-review-login': ctx.login } : {}) }, body: JSON.stringify(body) }, 'No answer. It may have arrived, so look before you send it again.')

const rel = new Intl.RelativeTimeFormat('en', { numeric: 'auto', style: 'long' })
export function ago (iso) {
  const s = (new Date(iso) - Date.now()) / 1000
  for (const [unit, size] of [['day', 86400], ['hour', 3600], ['minute', 60]]) if (Math.abs(s) >= size) return rel.format(Math.round(s / size), unit)
  return 'just now'
}
export const when = (iso) => `<time datetime="${esc(iso)}" title="${esc(new Date(iso).toLocaleString())}">${ago(iso)}</time>`
export const took = (a, b) => { if (!a || !b) return ''; const s = Math.max(0, Math.round((new Date(b) - new Date(a)) / 1000)); return s < 60 ? `${s} s` : `${Math.round(s / 60)} min` }

/** Remembered on this device only; a full or blocked storage never breaks the page. */
export const keep = {
  get (k, d = null) { try { return JSON.parse(localStorage.getItem('pd:' + k)) ?? d } catch { return d } },
  set (k, v) { try { v == null ? localStorage.removeItem('pd:' + k) : localStorage.setItem('pd:' + k, JSON.stringify(v)) } catch {} }
}

export const issueAt = (url, id) => url.replace('{id}', encodeURIComponent(id))
marked.setOptions({ gfm: true, breaks: false })
// Some texts make the parser start over at every letter, for minutes. One text gets a moment, all slow ones together a little more, and then a text is shown as it was written.
let until = Infinity; let spent = 0; const slow = new Set()
const onTime = () => { if (performance.now() > until) throw new Error('slow'); return false } // false: go on as usual
const inline = Lexer.prototype.inlineTokens; const links = (s) => s.split('](').length - 1
Lexer.prototype.inlineTokens = function (s, tokens) { if (links(s) * s.length > 3e7) throw new Error('slow'); return inline.call(this, s, tokens) } // it reads to the end once for each of them, in one go
marked.use({ tokenizer: { escape: onTime, space: onTime } }) // asked first for every piece of a line, and for every block
const ctx = { files: new Map(), n: 0, issueUrl: null, trackers: [], repo: '', login: '' }
/** What text can link to: `files` of the open PR (base name -> paths), and issues whose id looks like one in a title (`trackers`, as patterns), so that UTF-8 stays a word. */
export function know (o) { Object.assign(ctx, o) }

/** Looks once for each end: a pattern that finds none starts over at every "<!--". */
export function withoutComments (s) { let out = ''; let at = 0; for (;;) { const a = s.indexOf('<!--', at); const z = a < 0 ? -1 : s.indexOf('-->', a + 4); if (z < 0) return out + s.slice(at); out += s.slice(at, a); at = z + 3 } }
/** A text nested thousands of times stops the parser, and so does one that takes too long. It is shown as it was written, so that the rest of the page still opens. */
export function parsed (text) {
  if (slow.has(text)) return `<pre>${esc(text)}</pre>`
  const from = performance.now(); until = from + (spent > 1200 ? 60 : 400)
  try { return marked.parse(withoutComments(text)) } catch { spent += performance.now() - from; slow.add(text); return `<pre>${esc(text)}</pre>` } finally { until = Infinity }
}
/** Markdown from GitHub -> safe HTML, with file names, issues and PR numbers turned into links inside this page. */
export function md (text) {
  const t = document.createElement('template')
  t.innerHTML = DOMPurify.sanitize(parsed(text ?? ''), { FORBID_TAGS: ['style', 'form', 'button', 'textarea', 'select', 'option', 'dialog', 'iframe', 'svg', 'math'], FORBID_ATTR: ['style', 'id', 'class', 'name', 'form', 'popover', 'autofocus', 'required'], ALLOW_DATA_ATTR: false })
  for (const a of t.content.querySelectorAll('a[href]')) {
    const own = new RegExp(`^https://github\\.com/${ctx.repo.replace(/[.]/g, '\\.')}/pull/(\\d+)/?$`).exec(a.href)
    if (own) { a.setAttribute('href', '/' + own[1]); a.dataset.go = '' } else { a.target = '_blank'; a.rel = 'noreferrer noopener' }
  }
  for (const s of t.content.querySelectorAll('picture source')) s.remove()
  // pictures from other hosts are not let in by this page, so their words lead there
  for (const i of t.content.querySelectorAll('img, video')) {
    const src = i.getAttribute('src') ?? i.querySelector('source')?.getAttribute('src') ?? ''; if (/^\/(?!\/)/.test(src)) continue
    const text = i.getAttribute('alt')?.trim() || (i.tagName === 'IMG' ? 'Picture' : 'Video'); if (i.closest('a') || !/^https?:\/\//.test(src)) { i.replaceWith(i.closest('a') || i.getAttribute('alt') ? text : ''); continue }
    const a = document.createElement('a'); a.href = src; a.target = '_blank'; a.rel = 'noreferrer noopener'; a.textContent = text; i.replaceWith(a)
  }
  for (const i of t.content.querySelectorAll('img')) { i.loading = 'lazy'; i.removeAttribute('height'); if (!i.alt) i.alt = '' }
  for (const i of t.content.querySelectorAll('input')) { if (i.type !== 'checkbox') { i.remove(); continue } i.disabled = true; i.closest('li')?.classList.add('tick') }
  for (const x of t.content.querySelectorAll('table')) { const w = document.createElement('div'); w.className = 'wide'; x.replaceWith(w); w.append(x) }
  for (const c of t.content.querySelectorAll('code')) {
    if (c.closest('a, pre')) continue
    const m = /^([\w./()[\]@-]+\.\w+)(?::(\d+))?(?:-\d+)?$/.exec(c.textContent.trim()); const hit = m && fileOf(m[1])
    if (hit) { const a = document.createElement('a'); a.href = `/${ctx.n}/code`; a.dataset.file = hit; if (m[2]) a.dataset.line = m[2]; a.title = 'Show in Code'; c.replaceWith(a); a.append(c) }
  }
  const known = new RegExp(`(${ctx.issueUrl && ctx.trackers.length ? `(?<!\\w)(?:${ctx.trackers.join('|')})\\b|` : ''}(?<![\\w/&])#\\d+\\b)`)
  const walk = document.createTreeWalker(t.content, NodeFilter.SHOW_TEXT); const texts = []
  while (walk.nextNode()) if (!walk.currentNode.parentElement?.closest('a, code, pre')) texts.push(walk.currentNode)
  for (const n of texts) {
    const bits = n.data.split(known); if (bits.length < 2) continue
    n.replaceWith(...bits.map((b, i) => { if (i % 2 === 0) return b; const a = document.createElement('a'); a.textContent = b; if (/^#\d+$/.test(b)) { a.href = '/' + b.slice(1); a.dataset.go = '' } else { a.href = issueAt(ctx.issueUrl, b); a.target = '_blank'; a.rel = 'noreferrer noopener' } return a }))
  }
  const d = document.createElement('div'); d.append(t.content); return `<div class="md">${d.innerHTML}</div>`
}
export function fileOf (name) { const l = ctx.files.get(name.split('/').at(-1)); return l?.find((p) => p === name || p.endsWith('/' + name)) ?? null }

let timer
/** A short message. `undo` is a function and puts a button beside it ("Undo", or `label`). While a dialog is open, errors go into the dialog. */
export function toast (text, bad, { undo, label = 'Undo' } = {}) {
  const inBox = bad && $('#box[open] .wrong'); if (inBox) { inBox.textContent = text; inBox.scrollIntoView({ block: 'nearest' }); return }
  const t = $('#toast'); t.textContent = text; t.className = bad ? 'on bad' : 'on'
  if (undo) { const b = document.createElement('button'); b.textContent = label; b.onclick = () => { const held = t.contains(document.activeElement); t.className = ''; undo(); if (held && (document.activeElement === document.body || t.contains(document.activeElement))) $('#page').focus({ preventScroll: true }) }; t.append(b) }
  const hide = () => { clearTimeout(timer); timer = setTimeout(() => { if (t.matches(':hover, :focus-within')) hide(); else t.className = '' }, bad ? 9000 : undo ? 8000 : 3500) }; hide()
}

const KEYS = ['draft', 'thread', 'shot', 'job', 'path', 'pr']; const PLACES = KEYS.map((k) => `[data-${k}]`).join()
const sameData = (a, b) => { const k = Object.keys(a); return k.length === Object.keys(b).length && k.every((x) => a[x] === b[x]) }
/** Runs a redraw and puts the focus back on the same control: found by its id, its data attributes, its action or its address, inside the same note, thread, row or file.
    When the control is gone, the note, thread or file it was in gets the focus. A focus that `fn` sets itself stays. */
export function focusKept (fn) {
  const el = document.activeElement; if (!el || el === document.body || el.closest('#menu, #toast')) return fn()
  const data = { ...el.dataset }; const { id, tagName } = el; const href = el.getAttribute('href'); const text = el.textContent.trim(); const mark = el.selectionStart == null ? null : [el.selectionStart, el.selectionEnd]
  const homes = []; for (let x = el.parentElement?.closest(PLACES); x; x = x.parentElement?.closest(PLACES)) homes.push({ ...x.dataset })
  const back = () => {
    if (document.activeElement && document.activeElement !== document.body) return
    const home = homes.map((d) => $$(PLACES).find((x) => KEYS.every((k) => x.dataset[k] === d[k]))); const near = home.find(Boolean)
    const like = (r) => {
      const l = $$(tagName, r).filter((x) => x.checkVisibility() && !x.disabled); const by = (f) => l.find(f)
      if (Object.keys(data).length) { const hit = by((x) => sameData(x.dataset, data)) ?? (data.act && by((x) => x.dataset.act === data.act)); if (hit && !href) return hit }
      return href ? by((x) => x.getAttribute('href') === href && x.textContent.trim() === text) ?? by((x) => x.getAttribute('href') === href) : Object.keys(data).length ? null : text && by((x) => x.textContent.trim() === text)
    }
    let to = (id && document.getElementById(id)) || (homes.length ? home[0] && like(home[0]) : like(document)) || near || $('#page')
    // it was folded away meanwhile: the line that opens it gets the focus
    for (let d = to.closest('details:not([open])'); d && !to.checkVisibility(); d = d.parentElement.closest('details:not([open])')) if (d.parentElement.closest('details:not([open])') === null) to = $(':scope > summary', d)
    if (to === near && !to.matches('a, button, input, textarea, [tabindex]')) to.tabIndex = -1
    to.focus({ preventScroll: true }); if (mark && to.tagName === tagName) try { to.setSelectionRange(...mark) } catch {}
  }
  const r = fn(); if (r?.then) return r.finally(back); back(); return r
}
/** The letter that was meant, with Caps Lock taken out. */
export const letter = (e) => /^[a-z]$/i.test(e.key) && e.getModifierState?.('CapsLock') ? (e.shiftKey ? e.key.toUpperCase() : e.key.toLowerCase()) : e.key
