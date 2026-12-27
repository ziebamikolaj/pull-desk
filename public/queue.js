// The list of pull requests: what you can decide now, what is stuck, what can wait.
import { $, $$, esc, count, when, keep, focusKept } from '/util.js'
import { me, listData, outside, page, top, keys, help } from '/state.js'
import { drawListTop } from '/frame.js'
import * as C from '/compare.js'

export const groupOf = (p) => p.group ?? { ready: 'you', notes: 'you', blocked: 'stuck' }[p.state.key] ?? 'waiting'
const word = (s) => s.replace(/\s*\(.*$/s, '').replace(/[*_`]+/g, '')

export function drawList () {
  drawListTop()
  const l = listData; const [you, stuck, waiting] = ['you', 'stuck', 'waiting'].map((g) => l.open.filter((p) => groupOf(p) === g))
  const again = page.classList.contains('p-list'); const spot = again && eye(); const open = again && $('.done')?.open
  const group = (title, items, draw, none = '', hint = '') => items.length || none ? `<section><h2>${title}${items.length ? `<small>${items.length}</small>` : ''}</h2>${hint && items.length && !keep.get('met') ? `<p class="quiet hint">${hint}</p>` : ''}${items.length ? `<ul class="queue ${draw === line ? 'lines' : ''}">${items.map(draw).join('')}</ul>` : `<p class="quiet">${none}</p>`}</section>` : ''
  const draw = () => {
    page.className = 'p-list'
    page.innerHTML = `<h1 class="sr">Pull requests</h1>${l.open.length
      ? `<div class="groups"><div>${group('Ready for you', you, row, 'Nothing needs you right now.', 'You can decide these now, the oldest first.')}</div>${stuck.length || waiting.length ? `<div>${group('Stuck', stuck, row, '', 'Something broke or is still open, and nobody has pushed for a while.')}${group('Waiting', waiting, line, '', 'Drafts, running checks, or somebody else’s turn.')}</div>` : ''}</div>`
      : '<section class="none"><h2>Nothing to review</h2><p class="quiet">New pull requests show up here by themselves.</p></section>'}
      ${l.total > l.open.length ? `<p class="quiet">These are the newest ${l.open.length} of ${l.total} open pull requests.${outside(`https://github.com/${l.repo}`) ? ` <a href="https://github.com/${esc(l.repo)}/pulls" target="_blank" rel="noreferrer noopener">All of them on GitHub</a>` : ''}</p>` : ''}
      ${l.done.length ? `<details class="done" ${open ? 'open' : ''}><summary>Merged lately</summary><ul class="queue lines">${l.done.map((p) => `<li><a href="/${p.n}" data-go data-pr="${p.n}"><span class="t">${esc(p.title.text)}</span><span class="m">${by(p)}${when(p.merged)}</span><span class="n">#${p.n}</span></a></li>`).join('')}</ul></details>` : ''}`
  }
  again ? focusKept(draw) : draw()
  if (spot) back(spot)
  document.title = `${you.length ? `(${you.length}) ` : ''}${l.repo ?? 'Pull requests'} · pull-desk`
}
const by = (p) => p.by.login === me.login ? '' : `<span>${esc(p.by.login)}</span>`

function row (p) {
  const seen = keep.get('seen:' + p.n); const pushed = seen && seen.sha !== p.head; const notes = keep.get('drafts:' + p.n, []).length
  const why = [(p.why || groupOf(p) === 'stuck') && [p.state.key === 'blocked' ? 'bad' : '', p.why ?? p.state.say], p.changedSince && !p.why && ['', 'New commits since changes were asked for'], pushed && ['new', 'New commits since your visit'], notes && ['', `You have ${count(notes, 'unsent note')}`],
    p.risk.level && p.risk.level !== 'low' && ['risk', `${p.risk.level === 'high' ? 'High' : 'Medium'} risk`], ...p.risk.touches.map((t) => ['risk', word(t)]), p.open && !p.state.stop.some((x) => ['blocking', 'thread'].includes(x.key)) && ['', count(p.open, 'open comment')]].filter(Boolean)
  return `<li><a href="/${p.n}" data-go data-pr="${p.n}" class="${seen && !pushed ? 'read' : ''}"><div class="what"><span class="t">${esc(p.title.text)}</span><span class="m"><span>#${p.n}</span>${by(p)}<span>opened ${when(p.created)}</span>${p.screens ? `<span>${count(p.screens, 'screen')}</span>` : ''}${seen ? '' : '<span class="sr">not opened yet</span>'}</span>${p.note ? `<span class="says">${esc(p.note)}</span>` : ''}</div>
    <div class="why">${why.map(([c, t]) => `<span class="${c}">${esc(t)}</span>`).join('')}</div>
    <div class="size"><span><i class="p">+${p.add}</i> <i class="d">−${p.del}</i></span><span>${count(p.files, 'file')}</span></div>${p.shot ? C.thumb(p.shot) : ''}</a></li>`
}
const line = (p) => `<li><a href="/${p.n}" data-go data-pr="${p.n}"><span class="t" title="${esc(p.title.text)}">${esc(p.title.text)}</span><span class="m">${by(p)}<span>${esc(p.why ?? p.state.say)}</span></span><span class="n">#${p.n}</span></a></li>`

// ---- a refresh never moves what you are looking at
const links = () => $$('a[data-pr]', page).filter((a) => a.offsetParent)
function eye () { const a = document.activeElement?.closest?.('a[data-pr]') ?? links().find((x) => x.getBoundingClientRect().top >= top.offsetHeight); return a && { pr: a.dataset.pr, y: a.getBoundingClientRect().top } }
function back (spot) { const a = $(`a[data-pr="${spot.pr}"]`, page); if (a) scrollBy(0, a.getBoundingClientRect().top - spot.y) }

help.list = [['j k', 'Next or previous pull request'], ['Enter', 'Open it']]
let last = null
page.addEventListener('focusin', (e) => { const a = e.target.closest?.('a[data-pr]'); if (a) last = a.dataset.pr })
page.addEventListener('click', (e) => { const a = e.target.closest('.p-list a[data-pr]'); if (a) last = a.dataset.pr })
keys.list = (e, key = e.key) => {
  const d = { j: 1, k: -1 }[key]; if (!d) return
  const all = links(); const on = all.indexOf(document.activeElement?.closest?.('a[data-pr]')); const was = all.findIndex((a) => a.dataset.pr === last)
  const a = all[on >= 0 ? Math.max(0, Math.min(all.length - 1, on + d)) : Math.max(0, was)]
  if (a) { a.focus({ preventScroll: true }); a.scrollIntoView({ block: 'nearest' }) }
  return true
}
