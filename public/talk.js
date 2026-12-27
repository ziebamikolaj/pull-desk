// Comments: threads and the conversation.
import { $, $$, esc, count, when, md, focusKept } from '/util.js'
import { pr, n, tab, drafts, writing, page, openThreads, live } from '/state.js'
import { forAgent, threadBox, draftBox, composer, codeOf, hunkBox, say, person, lines, agentLine, restoreText, sawTalk, showsNotes } from '/notes.js'

const SAID = { APPROVED: 'Approved', CHANGES_REQUESTED: 'Asked for changes', DISMISSED: 'This review was dismissed' }
const base = (p) => p.split('/').at(-1)
const span = (t) => { const end = t.line ?? t.was; const start = t.line ? t.start : t.wasStart; return end ? lines({ line: end, start }) : 'the whole file' }
const place = (t) => `<p class="whereat"><a href="/${n}/code" data-file="${esc(t.path)}" ${t.line ? `data-line="${t.line}"` : ''} title="${esc(t.path)}">${esc(base(t.path))}</a> <span>${span(t)}${t.outdated ? ', the code has changed since' : ''}</span></p>`
const thread = (t) => `<section class="about">${place(t)}${hunkBox(t)}${threadBox(t)}</section>`
const solved = (t) => `<section class="about">${place(t)}${threadBox(t)}</section>`
const rank = (t) => (t.turn === 'you' && !t.comments.at(-1).mine ? 0 : 2) + (t.blocking ? 0 : 1)
const mine = (d) => `<section class="about">${d.path ? `<p class="whereat"><a href="/${n}/code" data-file="${esc(d.path)}" data-line="${d.line}">${esc(base(d.path))}</a> <span>${lines(d)}</span></p>${codeOf(d)}` : ''}${d === writing ? composer() : draftBox(d)}</section>`

export function drawTalk () {
  if (tab !== 'talk') return
  const old = [...$$('details[open][data-fold], .solved > details[open]', page)].map((d) => d.dataset.fold ?? d.parentElement.dataset.thread)
  const open = [...openThreads()].sort((a, b) => rank(a) - rank(b)); const done = pr.threads.filter((t) => t.resolved); const quiet = pr.talk.filter((c) => c.quiet); const loud = pr.talk.filter((c) => !c.quiet)
  const notes = drafts.filter((d) => d.id !== writing?.id); const yours = open.filter((t) => rank(t) < 2).length; const sent = open.filter((t) => t.comments.at(-1).mine).length
  const fold = (name, title, html) => `<details class="folded" data-fold="${name}"><summary>${title}</summary>${html}</details>`
  focusKept(() => {
    page.innerHTML = `<div class="comments"><h1 class="sr">Comments</h1>
    <div class="threads">
    ${notes.length || writing ? `<section class="unsent"><h2>Your notes, not sent yet</h2>${writing ? mine(writing) : ''}${notes.map(mine).join('')}${notes.length ? `<div class="row"><button class="btn main" data-act="sendnotes">Send ${count(notes.length, 'note')}</button></div>` : ''}</section>` : ''}
    <h2>On the code<small>${open.length ? (yours && live() ? `${yours} waiting for you` : `${open.length} open`) : ''}</small></h2>
    ${sent > 1 && live() && forAgent() ? `<p class="hand">You answered ${count(sent, 'thread')}. A coding agent doesn’t see that by itself. <button type="button" class="link" data-copy="${esc(agentLine())}">Copy for your agent</button></p>` : ''}
    ${open.map(thread).join('') || `<p class="quiet">${done.length ? 'Every thread is resolved.' : 'Nobody has written on the code yet.'}</p>`}
    ${done.length ? fold('done', count(done.length, 'resolved thread'), done.map(solved).join('')) : ''}
    </div>
    <div class="conv"><h2>Conversation</h2>
    ${loud.map((c) => `<div class="thread">${SAID[c.verdict] ? `<p class="turn"><em class="${c.verdict === 'APPROVED' ? 'yes' : c.verdict === 'CHANGES_REQUESTED' ? 'hot' : ''}">${SAID[c.verdict]}</em></p>` : ''}${say(c, c.kind)}</div>`).join('') || '<p class="quiet">No comments yet.</p>'}
    <form class="write" data-act="comment"><textarea rows="3" data-text="comment" placeholder="Write a comment" aria-label="Write a comment"></textarea><div class="row"><button class="btn">Comment</button></div></form>
    ${quiet.length ? fold('auto', count(quiet.length, 'automatic comment'), quiet.map((c) => `<div class="thread"><div class="say">${person(c)}${md(c.md)}</div></div>`).join('')) : ''}
    ${fold('commits', count(pr.commitCount, 'commit'), `<ul class="commits">${[...pr.commits].reverse().map((c) => `<li><button type="button" class="link" data-act="commit" data-sha="${esc(c.sha)}">${esc(c.title)}</button><small>${esc(c.sha.slice(0, 8))}, ${when(c.at)}</small></li>`).join('')}</ul>`)}
    </div></div>`
    for (const k of old) { const d = $(`[data-fold="${CSS.escape(k)}"], [data-thread="${CSS.escape(k)}"] > details`, page); if (d) d.open = true }
    restoreText()
  })
  sawTalk(); showsNotes()
}
