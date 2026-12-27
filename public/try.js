// Try it: the running app with this change, accounts for it, and what the author did and did not check.
import { $$, esc, count, when, md } from '/util.js'
import { me, pr, page, live, outside } from '/state.js'
import { section, previews, unsigned } from '/overview.js'

const PICTURE = /!\[[^\]]*\]\([^)]*\)|<(?:img|video)\b[^>]*>|\[[^\]]*\]\([^)]*\.(?:png|jpe?g|gif|webp|mp4|webm)[^)]*\)|https?:\/\/\S+\.(?:png|jpe?g|gif|webp|mp4|webm)(?:\?raw=true)?/gi
/** The text without the picture tables, which Screens shows. A row where the author wrote words instead of a picture stays. */
export function aboutPictures (md) {
  const out = []; let table = []
  const flush = () => {
    const rows = table.map((l) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim())); const [head, rule, ...body] = rows; table = []
    if (!head) return
    const pics = new Set(body.flatMap((r) => r.map((c, i) => (c.match(PICTURE) ? i : -1)))); pics.delete(-1)
    const said = body.filter((r) => !pics.size || [...pics].some((i) => !r[i]?.match(PICTURE) && /\p{L}/u.test(r[i] ?? '')))
    if (said.length) out.push('', ...[head, rule, ...said].map((r) => `| ${r.map((c) => c.replace(PICTURE, 'picture')).join(' | ')} |`), '')
  }
  for (const l of md.split('\n')) { if (/^\s*\|/.test(l)) table.push(l); else { flush(); if (!l.match(PICTURE) || /\p{L}/u.test(l.replace(PICTURE, ''))) out.push(l) } }
  flush(); return out.join('\n')
}

export function drawTry () {
  const p = pr.preview; const out = 'target="_blank" rel="noreferrer noopener"'; const all = previews(); const ready = all.length > 0; const old = ready && p.old
  const say = !p ? '' : !live() ? `This change is ${pr.state.key === 'merged' ? 'merged' : 'closed'}, so there is no preview of it any more.` : { building: 'The preview is still building. This page updates by itself.', failed: 'The preview did not build.' }[p.state] ?? ''
  const done = pr.qa.filter((q) => q.done).length; const not = pr.qa.length - done; const qa = section('qa'); const never = section('known').filter((s) => /^not checked/i.test(s.title))
  const now = p && me.live?.url ? `<a class="btn" href="${esc(me.live.url)}" ${out}>Open ${esc(me.live.name)}${ready ? ', without this change' : ''}</a>` : ''; const log = p && p.state === 'failed' && live() && outside(p.log)
  const accounts = me.accounts?.length && ready
  page.innerHTML = `<article class="over try">
    <header class="head"><h1>Try it</h1>
      ${ready || now ? `<div class="open">${all.map((x, i) => `<a class="btn ${i ? '' : 'main'}" href="${esc(x.url)}" ${out}>${x.text}</a>`).join('')}${now}</div>` : ''}
      ${say ? `<p class="quiet">${say}${log ? ` <a href="${esc(log)}" ${out}>Open the build log</a>` : ''}</p>` : ''}
      ${old ? `<p class="old">Built ${p.at ? when(p.at) + ', ' : ''}before the last push. The newest commits are not in it.</p>` : ready && p.at ? `<p class="quiet">Built ${when(p.at)}.</p>` : ''}
      ${p || qa.length || never.length ? '' : '<p class="quiet">There is no preview of this change, and nothing is written about how it was tried.</p>'}</header>
    ${accounts ? `<div class="right"><aside><section><h2>Test accounts</h2><div class="accs">${me.accounts.map((a) => `<div class="acc"><h3>${esc(a.role)}</h3>${[a.login, a.password].filter(Boolean).map((x) => `<button data-copy="${esc(x)}" aria-label="Copy ${esc(x)}"><span>${esc(x)}</span><small>Copy</small></button>`).join('')}</div>`).join('')}</div><p class="quiet">They work only in the preview.</p></section></aside></div>` : ''}
    <div class="rest">${qa.length ? `<section class="qa"><h2>${pr.qa.length ? 'Checked by hand' : esc(qa[0].title)}${pr.qa.length ? `<small>${count(done, 'point')}${not ? `, ${not} not checked` : ''}</small>` : ''}</h2>${qa.map((s) => md(unsigned(s.md))).join('')}</section>` : ''}
      ${never.map((s) => `<section><h2>Not checked</h2>${md(unsigned(s.md))}</section>`).join('')}
      ${section('screenshots').map((s) => aboutPictures(unsigned(s.md))).filter((x) => x.trim()).map((x) => `<section><h2>About the screenshots</h2>${md(x)}</section>`).join('')}</div></article>`
  // the box alone is easy to miss, and "Not on a phone" already says it
  for (const li of $$('.qa li.tick', page)) if (!li.querySelector('input')?.checked && !/^\s*not\b/i.test(li.textContent)) { const b = document.createElement('b'); b.textContent = 'Not checked: '; (li.querySelector('input')?.nextSibling ?? li.firstChild).before(b) }
}
