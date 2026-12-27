// Checks and what broke.
import { $, esc, get, ago, count, when, took, md, toast, fileOf, post, focusKept } from '/util.js'
import { me, pr, n, tab, page, live, unsent, outside, acts } from '/state.js'
import { reload } from '/app.js'

const logs = new Map() // job -> what was read; an open log stays open through a refresh
let read = false
const busy = new Map() // button -> what it says meanwhile
const min = (m) => `${Math.max(1, Math.round(m))} min`
function line (c) {
  const time = took(c.from, c.to); const usual = c.usual ? `, usually ${min(c.usual)}` : ''; const need = c.required ? ', required' : ''
  if (c.state === 'ok') return `Passed${time ? ` in ${time}` : ''}${need}`
  if (c.state === 'running') return `Running${c.from ? `, started ${ago(c.from)}` : ''}${usual}${need}`
  if (c.state === 'skipped') return c.required ? 'Skipped, though it is required' : 'Skipped'
  const why = { cancelled: 'Cancelled', 'timed out': 'Ran out of time' }[c.why]
  return why ? `${why}${time ? ` after ${time}` : ''}${usual}${need}` : `Failed${time ? ` in ${time}` : ''}${need}`
}
const out = (url, text) => !outside(url) ? '' : `<a class="btn" href="${esc(url)}" target="_blank" rel="noreferrer noopener">${text}</a>`
const btn = (act, key, text, more = '') => `<button type="button" class="btn" data-act="${act}" ${busy.has(key) ? 'disabled aria-busy="true"' : ''} ${more}>${busy.get(key) ?? text}</button>`
function row (c) {
  const open = logs.has(String(c.job)); const failed = c.state === 'failed'
  return `<section class="check ${c.state}" data-job="${esc(c.job ?? '')}"><div class="said"><h2>${esc(c.name)}</h2><p>${line(c)}</p></div><div class="row">${failed && c.job && c.run && c.why !== 'cancelled' ? `<button type="button" class="btn" data-act="log" aria-expanded="${open}">${open ? 'Hide what went wrong' : 'What went wrong'}</button>` : ''}${failed && c.run && live() && me.push ? btn('rerun', 'rerun:' + c.run, 'Run again', `data-run="${esc(c.run)}"`) : ''}${c.report ? out(c.report, 'Test report') : ''}${!c.url ? '' : failed ? out(c.url, 'Full log') : !outside(c.url) ? '' : `<a class="more" href="${esc(c.url)}" target="_blank" rel="noreferrer noopener">${c.job ? 'Log' : 'Open'}</a>`}</div>${open ? log(c) : ''}</section>`
}
const KIND = { lint: 'Lint', format: 'Formatting', types: 'Types', test: 'Tests', e2e: 'End-to-end tests', build: 'Build', install: 'Install' }
const spot = (path, l) => { const hit = fileOf(path); const text = esc(path.split('/').at(-1)) + (l ? ':' + l : ''); return hit ? `<a href="/${n}/code" data-file="${esc(hit)}" ${l ? `data-line="${l}"` : ''} title="${esc(path)}">${text}</a>` : `<b title="${esc(path)}">${text}</b>` }
const LOUD = /^##\[error\]|^\s*(FAIL|×|✗|✘|✖)\s|^\s*\w*Error: |error TS\d|^\s*\d+:\d+\s+(error|warning)\s|^\[warn\] /
function log (c) {
  const l = logs.get(String(c.job)); if (l === 'loading') return '<div class="log"><p class="quiet">Reading the log…</p></div>'
  if (l.error) return `<div class="log"><p class="bad">${esc(l.error)}</p></div>`
  const causes = l.causes ?? []; const kinds = [...new Set(causes.map((x) => x.kind))]
  const list = kinds.map((k) => { const of = causes.filter((x) => x.kind === k); return `<h3>${KIND[k] ?? 'Problem'}<small>${count(of.length, 'problem')}</small></h3><ul>${of.map((x) => `<li><p>${x.path ? spot(x.path, x.line) : ''} ${x.title && k !== 'lint' && k !== 'types' ? `<b>${esc(x.title)}</b>` : ''}</p>${x.text ? `<p class="cause">${esc(x.text)}${x.title && (k === 'lint' || k === 'types') ? ` <small>${esc(x.title)}</small>` : ''}</p>` : ''}${x.code ? `<pre>${esc(x.code)}</pre>` : ''}</li>`).join('')}</ul>` }).join('')
  const notes = causes.length ? '' : (l.notes ?? []).map((x) => `<p>${spot(x.path, x.line)} ${esc(x.text)}</p>`).join('')
  const raw = `<pre tabindex="0" aria-label="The part of the log that failed">${l.lines.map((x) => LOUD.test(x) ? `<b>${esc(x.replace('##[error]', ''))}</b>` : esc(x)).join('\n')}</pre>`
  return `<div class="log">${list}${notes}${causes.length ? `<details ${l.raw ? 'open' : ''}><summary>From the log</summary>${raw}</details>` : raw}</div>`
}
/** Whether there is a review bot to read or to ask. */
export function reviews () {
  const r = me.reviewer; if (!r) return null
  const v = pr.verdict; const ask = r.ask && live() && me.push && !pr.checks.some((c) => c.state === 'running' && c.name === r.check)
  return v || ask ? { v, ask, name: esc(r.name) } : null
}
function bot () {
  const { v, ask, name } = reviews() ?? {}
  if (!v && !ask) return ''
  return `<section class="bot"><div class="line1"><div class="said"><h2>${name}’s review</h2><p>${v ? `${esc(v.text)}. Updated ${when(v.at)}${v.current === false ? '. It has not looked at the last push.' : ''}` : `${name} has not reviewed this yet.`}</p></div>${ask ? `<div class="row">${btn('again-review', 'again', v ? `Ask ${name} to review again` : `Ask ${name} for a review`)}</div>` : ''}</div>${v ? `<details class="read" ${read ? 'open' : ''}><summary>Read it</summary>${md(v.md)}</details>` : ''}</section>`
}
export function drawChecks () {
  if (tab !== 'checks') return
  const tops = new Map([...page.querySelectorAll('.log')].map((x) => [x.closest('.check').dataset.job, [...x.querySelectorAll('pre')].map((p) => p.scrollTop)]))
  focusKept(() => { page.innerHTML = `<div class="checks"><h1 class="sr">Checks</h1>${pr.checks.map(row).join('') || '<p class="quiet">No checks have started for the last commit.</p>'}${bot()}</div>` })
  for (const [job, list] of tops) page.querySelectorAll(`[data-job="${job}"] .log pre`).forEach((p, i) => { p.scrollTop = list[i] ?? 0 })
}
page.addEventListener('toggle', (e) => { if (e.target.matches?.('.bot .read')) read = e.target.open; const l = e.target.closest?.('.log') && logs.get(e.target.closest('.check').dataset.job); if (l) l.raw = e.target.open }, true)

/** Asks once and says so until the page has caught up. */
async function ask (key, text, what, body, done, after) {
  if (busy.has(key)) return
  const forN = n; busy.set(key, text); drawChecks()
  try { await post(`/api/pr/${n}/${what}`, body); toast(unsent(done)); busy.set(key, after); setTimeout(async () => { if (forN === n) await Promise.resolve(reload()).catch(() => {}); busy.delete(key); if (forN === n) drawChecks() }, 4000) } catch (e) { busy.delete(key); toast(e.status ? e.message : 'No answer came back. Look at the checks in a moment before you try again.', true) }
  if (forN === n) drawChecks()
}
Object.assign(acts, {
  rerun: (a) => ask('rerun:' + a.dataset.run, 'Starting…', 'rerun', { run: a.dataset.run }, 'Running again', 'Started'),
  'again-review': () => ask('again', 'Asking…', 'again', {}, `${me.reviewer.name} is asked for a review`, 'Asked'),
  log: async (a) => {
    const job = a.closest('.check').dataset.job; const forN = n
    if (logs.has(job)) { logs.delete(job); return drawChecks() }
    logs.set(job, 'loading'); drawChecks()
    let l; try { l = await get(`/api/pr/${n}/log?job=${job}`) } catch (e) { l = { error: e.message } }
    if (logs.has(job)) logs.set(job, l); if (forN === n) drawChecks(); if (l.error) logs.delete(job)
  }
})
