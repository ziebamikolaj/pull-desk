// The bar on top, the tabs, the menu and the dialog around everything.
import { $, esc, count, focusKept } from '/util.js'
import { me, pr, n, tab, drafts, page, top, box, live, tends, link, outside } from '/state.js'
import { drawOverview } from '/overview.js'
import { drawTry } from '/try.js'
import { drawLook } from '/look.js'
import { drawCode } from '/code.js'
import * as N from '/notes.js'
import { drawTalk } from '/talk.js'
import { drawChecks, reviews } from '/checks.js'

export const TABS = [['overview', 'Overview'], ['look', 'Screens'], ['try', 'Try it'], ['code', 'Code'], ['talk', 'Comments'], ['checks', 'Checks']]
/** A part this pull request has nothing for gets no tab. Its number stays free, so that 4 is always Code. */
export const has = (k) => k === 'look' ? pr.shots.length > 0 : k === 'try' ? Boolean(pr.preview) && live() : k === 'checks' ? pr.checks.length > 0 || Boolean(reviews()) : true
export const KIND = { feat: 'New', fix: 'Fix', chore: 'Upkeep', refactor: 'Refactor', docs: 'Docs', test: 'Tests', ci: 'CI', perf: 'Speed' }
export const pill = (s) => `<span class="pill ${s.key}">${esc(s.say)}</span>`
const BRIEF = { ready: 'Ready', notes: 'Read first', blocked: 'Blocked', waiting: 'Waiting', draft: 'Draft', merged: 'Merged', closed: 'Closed' }
const DOTS = '<svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8h.01M8 8h.01M13 8h.01" style="stroke-width:2.5"/></svg>'

export const OLD = 60000 // after a minute without an answer the page counts as out of date
const clock = (t) => new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
const late = () => link.missed > 1 || (link.at > 0 && Date.now() - link.at > OLD)
/** Why nothing may be decided right now, or ''. Merge and Approve only ever speak about what is on the screen. */
export const held = () => (pr.newer ? 'Look at the new commits first' : link.ended ? 'Sign in again first' : late() ? 'This page is not up to date' : pr.stale ? 'Loading the latest state' : '')
const news = () => {
  if (link.ended) return `<span class="news" role="status">Your sign-in has ended. ${me.hosted ? `<a href="/login?next=${encodeURIComponent(location.pathname + location.search)}">Sign in again</a>` : 'Run gh auth login, or start again with a new GITHUB_TOKEN.'}</span>`
  if (late() && link.why) return `<span class="news" role="status">${esc(link.why)}</span>`
  return late() ? `<span class="news" role="status">${link.at ? `Not updated since ${clock(link.at)}` : 'This may be out of date'}<span class="full">. Trying again.</span></span>` : ''
}

export function bar (inner) { return `<header class="bar"><a class="brand" href="/" data-go title="All pull requests${n ? ' (u)' : ''}"><img src="/icon.svg" alt="All pull requests" width="24" height="24"></a>${inner ?? ''}</header>` }
const more = `<button class="btn icon" popovertarget="menu" aria-label="More" title="More">${DOTS}</button>`
let drawnTop = ''
/** Puts the bar in place, but only when something in it changed: focus and the scrolled tabs stay as they are. */
function putTop (html) {
  if (html === drawnTop && top.firstElementChild?.dataset.own) return
  drawnTop = html; focusKept(() => { top.innerHTML = html }); top.firstElementChild.dataset.own = 1
  const nav = $('.tabs', top); const a = nav && $('[aria-current]', nav); if (a) nav.scrollLeft = a.offsetLeft - (nav.clientWidth - a.offsetWidth) / 2
}

/** The bar over the queue. */
export function drawListTop () {
  putTop(`<header class="bar"><a class="brand" href="/" data-go><img src="/icon.svg" alt="" width="24" height="24">pull-desk</a><span class="repo" title="${esc(me.repo)}">${esc(me.repo)}</span><span class="grow"></span>${news()}${me.demo ? '<span class="who">Demo<span class="full">, everything is made up</span></span>' : `${me.dry ? '<b class="dry">Dry run<span class="full">, nothing is sent</span></b>' : ''}<span class="who">${esc(me.login)}</span>`}${more}</header>`)
}
export function drawTop () {
  const broken = pr.checks.filter((c) => c.state === 'failed').length; const yours = pr.threads.filter((t) => !t.resolved && ('turn' in t ? t.turn === 'you' : true)).length; const fresh = N.newCount?.() ?? 0
  const num = { look: pr.shots.length ? `<small>${pr.shots.length}</small>` : '', code: `<small>${pr.files}</small>`, talk: (yours ? `<small class="hot">${yours}<span class="sr"> waiting for you</span></small>` : '') + (fresh ? `<small>${fresh} new</small>` : ''), checks: broken ? `<small class="hot">${broken}<span class="sr"> failed</span></small>` : '' }
  const why = held() || pr.state.stop.filter((s) => s.hard).map((s) => s.say).join(', '); const send = drafts.length ? `Send ${count(drafts.length, 'note')}` : live() ? 'Review' : ''
  const tabs = `<nav class="tabs" aria-label="Parts of this pull request">${TABS.map(([k, t], i) => (!has(k) && k !== tab ? '' : `<a href="/${n}${k === 'overview' ? '' : '/' + k}" data-go title="${t} (${i + 1})" ${k === tab ? 'aria-current="page"' : ''}>${t}${num[k] ?? ''}</a>`)).join('')}</nav>`
  const pushed = pr.more ? `${pr.more === 1 ? 'A new commit was' : pr.more + ' new commits were'} pushed. Show ${pr.more === 1 ? 'it' : 'them'}` : 'New commits were pushed. Show them'
  putTop(bar(`${tabs}<b class="title" title="${esc(pr.title.text)}">${esc(pr.title.text)}</b>${me.demo ? '<span class="dry demo">Demo</span>' : me.dry ? '<b class="dry">Dry run</b>' : ''}
    ${news() || `<span class="pill ${pr.state.key}" title="${esc(pr.state.say)}"><span class="full">${esc(pr.state.say)}</span><span class="brief">${BRIEF[pr.state.key] ?? esc(pr.state.say)}</span></span>`}
    ${send ? `<button class="btn" data-act="review" title="Write a review (r)">${send}</button>` : ''}
    ${live() && me.push ? `<button class="btn main" data-act="merge" ${why ? 'disabled' : ''} title="${esc(why)}">Merge</button>` : ''}${more}`) +
    `<div class="fresh" ${pr.newer ? '' : 'hidden'} role="status">${pr.newer ? `<button class="btn main" data-act="fresh">${pushed}</button>` : ''}</div>`)
}

// on Overview the title is in the bar only while the heading is out of sight
const eye = new IntersectionObserver(([x]) => document.body.classList.toggle('head-seen', x.isIntersecting), { rootMargin: '-52px 0px 0px' })
export function drawTab () {
  page.className = 'p-' + tab
  ;({ overview: drawOverview, look: drawLook, try: drawTry, code: drawCode, talk: drawTalk, checks: drawChecks })[tab]()
  N.restoreText(); eye.disconnect(); const h = tab === 'overview' && $('h1', page); document.body.classList.toggle('head-seen', Boolean(h)); if (h) eye.observe(h)
}

const menu = $('#menu')
menu.addEventListener('beforetoggle', (e) => {
  if (e.newState !== 'open') return
  const b = $('[popovertarget=menu]', top).getBoundingClientRect(); Object.assign(menu.style, { top: b.bottom + 4 + 'px', right: document.documentElement.clientWidth - b.right + 'px' })
  menu.innerHTML = `${pr ? `${outside(pr.url) ? `<a href="${esc(pr.url)}" target="_blank" rel="noreferrer noopener">Open on GitHub</a>` : ''}${me.hosted || !outside(pr.url) ? `<button data-copy="${esc(location.origin)}/${n}">Copy the link to this page</button>` : `<button data-copy="${esc(pr.url)}">Copy the link</button>`}<button data-copy="${esc(pr.branch)}">Copy the branch name</button><hr>
    ${live() && tends() ? `<button data-act="update">Bring in the latest ${esc(pr.base)}</button><button data-act="draft" data-on="${pr.draft ? '' : 1}">${pr.draft ? 'Mark as ready for review' : 'Turn back into a draft'}</button><hr><button class="danger" data-act="close">Close without merging</button><hr>` : pr.state.key === 'closed' && tends() ? '<button data-act="reopen">Open again</button><hr>' : ''}` : ''}<button data-act="keys">Keyboard shortcuts</button>${me.hosted ? '<button data-act="signout">Sign out</button>' : ''}`
})
menu.addEventListener('toggle', (e) => { if (e.newState === 'closed' && document.activeElement === document.body) $('[popovertarget=menu]', top)?.focus({ preventScroll: true }) })

/** Opens the dialog. Its heading needs id="box-title"; `.wrong` takes the errors. */
export function dialog (html) {
  box.innerHTML = html; const h = $('h2', box); if (h) h.id = 'box-title'
  if (!$('.wrong', box)) $('.ends', box)?.insertAdjacentHTML('beforebegin', '<p class="wrong" role="alert"></p>')
  if (!box.open) box.showModal(); N.restoreText(box)
}
let down = null; box.addEventListener('pointerdown', (e) => { down = e.target })
box.addEventListener('click', (e) => { if (e.target === box && down === box && e.detail < 2) box.close(); down = null })
