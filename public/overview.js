// Overview: what the change does, whether anything is in the way, and what the author wants read first.
import { $, $$, esc, count, get, when, md, toast, issueAt } from '/util.js'
import { me, pr, n, tab, files, before, page, openThreads, live, tends, outside, set, acts, submits, box } from '/state.js'
import { go, change } from '/app.js'
import { KIND, dialog, has } from '/frame.js'
import * as C from '/compare.js'
import { aboutPictures } from '/try.js'

export const section = (key) => pr.sections.filter((s) => s.key === key)
const inside = (part, text) => `<a href="/${n}/${part}" data-go>${text}</a>`
const plain = (s) => String(s).replace(/[*_`]+/g, '').trim()
const list = (names) => names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
/** The lines an agent signs with say nothing about the change. */
const signed = (s) => s.replace(/(?:(?:^|\n)\s*(?:-{3,}|(?:🤖\s*)?(?:Generated|Created|Made|Written) (?:with|by|using) \[[^\]]+\]\([^)]*\)\.?|Co-authored-by: .+)[ \t]*)+\s*$/iu, '')
export const unsigned = (s) => { const at = s.length > 3000 ? s.indexOf('\n', s.length - 3000) : 0; return at < 0 ? s : s.slice(0, at) + signed(s.slice(at)) } // it stands at the end, and a long text would take long

export function drawOverview () {
  const sum = section('summary').map((s) => unsigned(s.md)).join('\n\n'); const [lead, more] = splitSummary(sum)
  const notes = pr.first.length > 0; const plan = pr.sections.find((s) => /^plan$/i.test(s.title)); const bot = botSays()
  const alone = !lead && pr.sections.some((s) => s.unknown) // nothing says "summary", so what is there takes its place
  const rest = pr.sections.filter((s) => ['known', 'loop', 'release', 'other'].includes(s.key) && s !== plan)
  page.innerHTML = `<article class="over${pr.shots.length ? ' shown' : notes && live() ? ' noted' : ''}">
    <header class="head"><h1>${esc(pr.title.text)}</h1>${meta()}</header>
    <div class="right">${way(bot)}${facts()}</div>
    ${lead ? `<section class="sum">${md(lead) + fold('More about this change', more)}</section>` : alone || notes ? '' : `<section class="sum"><p class="quiet">The author wrote no ${pr.sections.length ? 'summary' : 'description'}. Start with ${inside('code', 'Code')}.</p></section>`}
    ${pr.shots.length ? strip() : ''}
    ${!notes ? '' : live() ? `<section class="first" aria-labelledby="notes"><h2 id="notes">The author’s notes before merging</h2>${cut('notes', notesHtml())}</section>` : `<section class="past">${fold('The author’s notes before merging', notesHtml(), false, true)}</section>`}
    ${bot?.open && pr.verdict.blocking ? `<section class="ask" aria-labelledby="ask"><h2 id="ask">${esc(me.reviewer.name)} asked for ${bot.asked === 1 ? 'this fix' : 'these fixes'}</h2>${cut('ask', md(pr.verdict.blocking))}</section>` : ''}
    <div class="rest">
      ${section('changes').map((s) => fold('What changed', unsigned(s.md), true)).join('')}
      ${has('try') ? '' : section('qa').map((s) => fold(s.title, unsigned(s.md), true)).join('')}
      ${section('tests').map((s) => fold('Tests', unsigned(s.md))).join('')}
      ${pr.shots.length && has('try') ? '' : section('screenshots').map((s) => pr.shots.length ? fold('About the screenshots', aboutPictures(unsigned(s.md))) : fold(s.title, unsigned(s.md), true)).join('')}
      ${rest.map((s) => fold(s.title, unsigned(s.md), (alone && s.unknown) || s.key === 'known' || (s.key === 'release' && saysMore(s.md)))).join('')}
      ${plan ? fold('Plan', unsigned(plan.md), unsigned(plan.md).length < 600) : ''}${fold('The plan behind it', pr.plan)}
    </div></article>`
  $$('.cut', page).forEach(fit); stick($('.right', page))
  if (pr.state.key === 'merged' && me.deploys) follow()
}
const fold = (title, body, open, ready) => body?.trim() ? `<details class="fold" ${open ? 'open' : ''}><summary>${esc(title)}</summary>${ready ? body : md(body)}</details>` : ''
/** More in "Release" than ticked boxes: something is left to do or to know. */
const saysMore = (s) => unsigned(s).split('\n').some((l) => l.trim() && !/^\s*[-*]\s+\[[xX]\]|^\s*-{3,}\s*$/.test(l))
export const notesHtml = () => pr.first.map((s) => (s.title ? `<h3>${esc(plain(s.title))}</h3>` : '') + md(s.md)).join('')

function meta () {
  const t = pr.title; const at = before ? pr.commits.findIndex((c) => c.sha === before) : -1; const later = at < 0 ? 0 : pr.commits.length - 1 - at
  return `<p class="meta">${KIND[t.kind] ? `<span>${KIND[t.kind]}</span>` : ''}<span>#${n}</span><span>${esc(pr.by.login)}${pr.fork ? ', from a fork' : ''}</span><span>updated ${when(pr.at)}</span>${t.issues.map((i) => me.issueUrl ? `<a href="${esc(issueAt(me.issueUrl, i))}" target="_blank" rel="noreferrer noopener">${esc(i)}</a>` : `<span>${esc(i)}</span>`).join('')}${later ? inside('code', `${count(later, 'commit')} since your last visit`) : ''}</p>`
}

/** The first paragraph and its list, and the one that answers it ("Now ..."). The rest can wait. */
export function splitSummary (text) {
  const blocks = []; let fence = false
  for (const l of text.trim().split('\n')) { if (/^\s*(```|~~~)/.test(l)) fence = !fence; if (!l.trim() && !fence) blocks.push([]); else (blocks.at(-1) ?? (blocks.push([]), blocks[0])).push(l) }
  const all = blocks.filter((b) => b.length).map((b) => b.join('\n')); const isList = (b) => /^\s*([-*+]|\d+[.)])\s|^\s{2,}\S/.test(b ?? '')
  let to = Math.max(0, all.findIndex((b) => !/^\s*(#|\||<|!\[|```|~~~)/.test(b))) + 1
  if (/:\s*$/.test(all[to - 1])) to++ // "... the following updates:" is nothing without what follows
  while (isList(all[to])) to++
  if (/^Now\b/.test(all[to])) { to++; while (isList(all[to])) to++ }
  const more = all.slice(to).join('\n\n')
  return more.length < 200 && !/^\s*[|#]/m.test(more) ? [all.join('\n\n'), ''] : [all.slice(0, to).join('\n\n'), more]
}

// ---- where it stands
/** What the review bot asked for and who closed it. The bot itself never says "fixed", so neither does the page. */
function botSays () {
  const v = pr.verdict; if (!v || !me.reviewer) return null
  const name = esc(me.reviewer.name)
  const late = v.current === false; const points = v.asked ?? (v.ok || !v.blocking ? 0 : Math.max(1, (v.blocking.match(/^[-*] |^\d+[.)] /gm) ?? []).length))
  if (v.ok || !points) return { open: false, cls: late || !v.ok ? 'calm' : 'yes', html: v.ok ? `${name} found nothing blocking${late ? ', but has not seen the last push' : ''}` : `${name}: ${esc(v.text)}` }
  const threads = pr.threads.filter((t) => t.blocking); const left = threads.filter((t) => !t.resolved).length
  const settled = v.settled ?? (threads.length > 0 && !left); const who = [...new Set(threads.map((t) => t.resolvedBy).filter(Boolean))]
  const end = settled ? `${who.length ? esc(list(who)) : 'Somebody'} closed ${points === 1 ? 'it' : 'them'}` : left && left < points ? `${left} still open` : 'Still open'
  return { open: !settled && live(), asked: points, cls: settled ? 'calm' : live() ? 'no' : 'soft', html: `${name} asked for ${count(points, 'fix', 'fixes')}. ${threads.length ? inside('talk', end) : end}${late ? '. It has not seen the last push' : ''}` }
}
function headline () {
  const s = pr.state; const only = (k) => s.stop.length > 0 && s.stop.every((x) => x.key === k)
  if (s.key === 'merged') return `Merged${pr.mergedBy ? ` by ${esc(pr.mergedBy)}` : ''}, ${when(pr.merged)}`
  if (pr.newer) return 'New commits were pushed'
  if (s.key === 'blocked') return only('author') ? esc(s.say) : 'Fix before merging'
  return { closed: 'Closed without merging', draft: 'Draft', ready: 'Ready to merge', waiting: only('running') ? 'Waiting for checks' : only('approval') ? esc(s.say) : 'Not yet' }[s.key] ?? esc(s.say)
}
/** A merge into another branch puts nothing on the default one. Said once: the server's own stop wins. */
export const elsewhere = () => pr.base !== me.branch && !pr.state.stop.some((s) => s.key === 'base') ? `Goes into ${esc(pr.base)}, not ${esc(me.branch)}` : ''
function rows (bot) {
  const on = live(); const head = headline(); const out = []; const add = (cls, html) => out.push(`<li class="${cls}">${html}</li>`)
  if (on && elsewhere()) add('no', elsewhere())
  if (on) for (const s of pr.state.stop) {
    if (esc(s.say) === head || s.key === 'draft' || (s.key === 'blocking' && bot?.open) || (s.key === 'changes' && pr.asked)) continue
    add(['running', 'rules', 'approval'].includes(s.key) ? 'soft' : 'no', (s.key === 'thread' ? inside('talk', esc(s.say)) : esc(s.say)) + (s.key === 'failed' ? `. ${inside('checks', 'See what broke')}` : ''))
  }
  if (bot?.open) add(bot.cls, bot.html)
  if (pr.left?.length) add('soft', pr.left.length === 1 ? `Left open by the author: ${esc(plain(pr.left[0]))}` : `Left open by the author:<ul>${pr.left.map((x) => `<li>${esc(plain(x))}</li>`).join('')}</ul>`)
  if (on && pr.asked) add(pr.asked.me ? 'soft' : 'no', `${pr.asked.me ? 'You asked for changes' : pr.asked.by ? esc(pr.asked.by) + ' asked for changes' : 'Changes were asked for'} ${when(pr.asked.at)}`)
  if (on && pr.changedSince) add('calm', 'New commits since changes were asked for')
  const passed = pr.checks.filter((c) => c.state === 'ok' && c.name !== me.reviewer?.check).map((c) => c.name)
  if (passed.length) add('yes', passed.length > 4 ? inside('checks', `${passed.length} checks passed`) : `${esc(passed.join(', '))} passed`)
  else if (on && !pr.checks.length) add('calm', 'No checks have run')
  for (const c of pr.checks) if (on && c.required && c.state === 'skipped' && !pr.state.stop.some((s) => s.say.startsWith(c.name))) add('calm', `${esc(c.name)} was skipped`)
  const robot = me.reviewer; const its = robot?.check ? pr.checks.filter((c) => c.name === robot.check) : []
  if (bot && !bot.open) add(bot.cls, bot.html); else if (on && robot && !bot && !its.some((c) => c.state === 'running')) add('calm', its.some((c) => c.state === 'ok') ? `${esc(robot.name)}’s review ran, but left no result` : `${esc(robot.name)} has not reviewed it`)
  const said = pr.approved.map((a) => typeof a === 'string' ? { login: a, current: true } : a)
  for (const a of said) add(a.current ? 'yes' : 'calm', a.current ? `Approved by ${esc(a.login)}` : `${esc(a.login)} approved it before the last push`)
  if (on && !said.length && !pr.state.stop.some((s) => s.key === 'approval')) add('calm', 'No approval yet')
  const open = openThreads().filter((t) => !(t.blocking && bot?.open)).length
  if (open && !(on && pr.state.stop.some((s) => s.key === 'thread'))) add('soft', inside('talk', count(open, 'open comment')))
  if (on && pr.behind) add('calm', `<span>${count(pr.behind, 'commit')} behind ${esc(pr.base)}</span>${tends() ? '<button class="link" data-act="update">Update</button>' : ''}`)
  return out.join('')
}
function way (bot) {
  const merged = pr.state.key === 'merged'
  return `<section class="way"><h2>${headline()}${pr.stale ? '<small class="again">checking again</small>' : ''}</h2>
    ${merged && me.deploys ? '<div class="ship" aria-live="polite"></div>' : ''}
    <ul class="ways">${rows(bot)}</ul>
    ${previews().map((x) => `<a class="btn wide" href="${esc(x.url)}" target="_blank" rel="noreferrer noopener">${x.text}</a>`).join('')}${previews().length && pr.preview.old ? '<p class="quiet">Built before the last push</p>' : ''}
    ${merged && me.push ? '<button class="btn wide" data-act="undo">Undo this merge</button>' : ''}</section>`
}

/** Every running preview. With several of them each says which one it is. */
export function previews () {
  const p = pr.preview; if (!p || !live()) return []
  return [p, ...(p.others ?? [])].filter((x) => x.state === 'ready' && x.url).map((x) => ({ url: x.url, text: p.others?.length && x.name ? `Open ${esc(x.name)}` : 'Open the preview' }))
}

// ---- risk and size
/** The level stands in the heading; "low, but not fully two-way" stays whole. */
export const riskText = () => { const s = pr.risk.md.replace(/^\s*Merge danger:\s*/i, '').replace(/^(very )?(low|medium|high)\.\s*/i, '').trim(); return s ? s[0].toUpperCase() + s.slice(1) : '' }
export const PILES = [['start', 'Start here', 'Main part'], ['code', 'Code', 'Code'], ['mechanical', 'Mechanical', 'Routine'], ['tests', 'Tests', 'Tests'], ['docs', 'Docs', 'Docs'], ['generated', 'Generated', 'Generated']]
function facts () {
  const r = pr.risk; const sizes = files ? PILES.map(([k, , t]) => [k, t, files.filter((f) => f.pile === k).reduce((a, f) => a + f.add + f.del, 0)]).filter((x) => x[2]) : []
  return `<aside aria-label="Risk and size">${r.md || r.touches.length ? `<section><h2>Risk, by the author${r.level ? `: ${r.level}` : ''}</h2>${r.touches.length ? `<ul class="touch">${r.touches.map((x) => `<li>${esc(plain(x))}</li>`).join('')}</ul>` : ''}${riskText() ? cut('risk', md(riskText())) : ''}</section>` : ''}
    <section><h2>Lines changed</h2><p class="nums"><i class="p">+${pr.add}</i><i class="d">−${pr.del}</i><span>in ${count(pr.files, 'file')}</span></p>
    ${sizes.length ? `<div class="stack" aria-hidden="true">${sizes.map(([k, , x]) => `<i class="k-${k}" style="flex:${x}"></i>`).join('')}</div><ul class="piles">${sizes.map(([k, t, x]) => `<li><i class="k-${k}"></i>${t}<b>${x}</b></li>`).join('')}</ul>` : ''}</section></aside>`
}

// ---- screens
function strip () {
  const same = (s) => s.sizes.every((z) => z.same); const word = (s) => s.sizes.every((z) => !z.after) ? 'only before' : s.sizes.every((z) => !z.before) ? 'only after' : same(s) ? 'same picture' : ''
  const all = [...pr.shots.filter((s) => !same(s)), ...pr.shots.filter(same)]
  return `<section class="shots n${Math.min(all.length, 9)}" aria-labelledby="shots"><h2 id="shots">Screens<small>${all.length}</small>${inside('look', all.length > 4 ? `Compare all ${all.length}` : 'Compare')}</h2>
    <div class="strip">${all.map((s) => `<a href="/${n}/look?s=${encodeURIComponent(s.id)}" data-shot="${esc(s.id)}">${C.thumb(s.sizes[0], true)}<span class="cap">${esc(s.name)}${word(s) ? ` <em>${word(s)}</em>` : ''}</span></a>`).join('')}</div></section>`
}

// ---- long texts are cut until somebody wants them whole
const whole = new Set()
const cut = (key, html) => `<div class="cut" data-cut="${key}" tabindex="-1">${html}</div><button class="link all" data-act="whole" hidden>Show all</button>`
function fit (el) {
  const key = n + el.dataset.cut
  const look = () => { const long = !whole.has(key) && el.scrollHeight > 400; el.classList.toggle('short', long); el.nextElementSibling.hidden = !long }
  new ResizeObserver(look).observe(el); look()
  el.addEventListener('focusin', (e) => { if (e.target !== el && el.classList.contains('short') && e.target.getBoundingClientRect().bottom > el.getBoundingClientRect().bottom - 48) { whole.add(key); look() } })
}
acts.whole = (b) => { const el = b.previousElementSibling; whole.add(n + el.dataset.cut); el.classList.remove('short'); b.hidden = true; el.focus({ preventScroll: true }) }
/** A column taller than the window scrolls to its end before it sticks. */
function stick (el) { new ResizeObserver(() => el.style.setProperty('--h', el.offsetHeight + 'px')).observe(el) }

// ---- after the merge
let ship = null; let timer
const late = () => Date.now() - new Date(pr.merged) > 3 * 3600000
let early = 0
function follow () { if (ship?.n === n) drawShip(); else { ship = null; early = 0; askShip() } }
async function askShip () {
  clearTimeout(timer); const mine = n
  try { const d = await get(`/api/pr/${mine}/deploy`); if (mine !== n) return; ship = { ...d, n: mine } } catch { if (mine !== n) return; ship ??= { state: null, n: mine } }
  if (tab === 'overview') drawShip()
  // right after a merge GitHub may not know of it yet, so nothing is not an answer for the first two minutes
  const soon = ship.state === null && Date.now() - new Date(pr.merged) < 6e5 && early++ < 24
  if (soon || (['waiting', 'running'].includes(ship.state) && !late())) timer = setTimeout(function again () { if (mine !== n || !pr) return; document.hidden ? timer = setTimeout(again, 5000) : askShip() }, soon ? 5000 : 30000)
}
function drawShip () {
  const el = $('.ship', page); if (!el || !ship) return
  const name = esc(ship.name ?? 'the site'); const usual = ship.usual ? `, about ${count(Math.round(ship.usual), 'minute')}` : ''
  const line = { waiting: late() ? ['calm', `No deploy to ${name} was found for this merge`] : ['soft', `Waiting to deploy to ${name}${usual}`], running: ['soft', `Deploying to ${name}${usual}${ship.from ? `. Started ${when(ship.from)}` : ''}`], done: ['yes', `Deployed to ${name}${ship.to ? ` ${when(ship.to)}` : ''}`], failed: ['no', `The deploy to ${name} failed`] }[ship.state]
  if (!line) return
  const html = `<ul class="ways"><li class="${line[0]}">${line[1]}</li></ul>${ship.state === 'done' && ship.site ? `<a class="btn wide" href="${esc(ship.site)}" target="_blank" rel="noreferrer noopener">Open ${name}</a>` : ''}${ship.state === 'failed' && ship.job ? '<button class="btn wide" data-act="shiplog">See what broke</button>' : ''}${ship.state !== 'done' && outside(ship.url) ? `<a href="${esc(ship.url)}" target="_blank" rel="noreferrer noopener">Open the deploy on GitHub</a>` : ''}`
  if (el.dataset.now !== html) { el.dataset.now = html; el.innerHTML = html }
}
acts.shiplog = async (b) => {
  b.disabled = true
  try { const l = await get(`/api/pr/${n}/log?job=${ship.job}`); dialog(`<h2>The deploy failed</h2><div class="log"><pre>${l.lines.map(esc).join('\n')}</pre></div><div class="ends"><button class="btn" data-act="shut">Close</button></div>`) } catch (e) { toast(e.message, true) }
  b.disabled = false
}
acts.undo = () => dialog(`<form data-act="undo"><h2>Undo “${esc(pr.title.text)}”?</h2><p>This opens a pull request that takes the change out of ${esc(pr.base)} again. Nothing changes until you merge it.</p>
  ${riskText() ? `<h3>What the author wrote about the risk</h3><div class="author">${md(riskText())}</div>` : '<p class="quiet">The author wrote nothing about the risk of going back.</p>'}
  <div class="ends"><button type="button" class="btn" data-act="shut">Cancel</button><button class="btn main">Open the pull request</button></div></form>`)
submits.undo = async () => {
  const r = await change('revert', {}, 'Opened a pull request that undoes this merge'); if (!r) return
  box.close(); set({ listData: null }); if (r.n) go('/' + r.n)
}
