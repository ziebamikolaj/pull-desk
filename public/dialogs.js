// Merge, review and the other dialogs. They decide about the commit that was on the screen when they opened, never about one pushed since.
import { $, $$, esc, count, keep, toast, focusKept } from '/util.js'
import { me, pr, n, drafts, box, set, live, link, acts, submits, help } from '/state.js'
import { attempt, change, reload, onward, lineUp, lookAgain, doubt, markMerged } from '/app.js'
import { dialog, held, TABS } from '/frame.js'
import { notesHtml, elsewhere } from '/overview.js'
import { sendReview, notesList, keepText, grow } from '/notes.js'

const ends = (yes) => `<p class="held" role="alert"></p><p class="wrong" role="alert"></p><div class="ends"><button type="button" class="btn" data-act="shut">Cancel</button>${yes}</div>`
const heading = (text) => `<h2 id="box-title" tabindex="-1" autofocus>${text}</h2>`
const line = () => me.mergeMethod === 'rebase' ? pr.rawTitle : `${pr.rawTitle} (#${n})`
/** Everything the merge dialog says about the pull request. When it changes, the dialog has to be read again. */
const facts = () => JSON.stringify([pr.state.stop, pr.base, pr.first, pr.left, pr.rawTitle, drafts.map((d) => [d.id, d.body])])

export function mergeBox () { if (!live() || !me.push || held()) return; drawMerge(line()); lineUp() }
function drawMerge (text, again) {
  const soft = pr.state.stop.filter((s) => s.key !== 'notes'); const left = Array.isArray(pr.left) ? pr.left : []; const away = elsewhere(); const any = soft.length || away ? ' anyway' : ''
  dialog(`<form data-act="domerge" data-head="${pr.head}" data-base="${esc(pr.base ?? '')}" data-facts="${esc(facts())}" ${again ? `data-again="${Date.now()}"` : ''}>${heading(`Merge “${esc(pr.title.text)}”?`)}
    ${soft.length || left.length || away ? `<ul class="stops">${away ? `<li class="hard">${away}</li>` : ''}${soft.map((s) => `<li class="${s.hard ? 'hard' : ''}">${esc(s.say)}</li>`).join('')}${left.map((x) => `<li>Not ticked yet: ${esc(x)}</li>`).join('')}</ul>` : ''}
    ${pr.first.length ? `<h3>The author’s notes</h3><div class="author" tabindex="0" role="region" aria-label="The author’s notes">${notesHtml()}</div>` : ''}
    ${drafts.length ? `<h3>You have ${count(drafts.length, 'note')} you haven’t sent</h3>${notesList()}` : ''}
    ${me.mergeMethod === 'rebase' ? `<input type="hidden" id="mt" value="${esc(text)}">` : `<label for="mt">${me.mergeMethod === 'merge' ? 'Title of the merge commit' : 'Title of the commit'}</label><textarea id="mt" rows="2" required>${esc(text)}</textarea>`}
    <p class="quiet">${count(pr.files, 'file')}, <i class="p">+${pr.add}</i> <i class="d">−${pr.del}</i>. ${pr.commitCount > 1 && me.mergeMethod === 'squash' ? `All ${count(pr.commitCount, 'commit')} become one. ` : ''}${pr.base === me.branch ? esc(me.afterMerge) : ''}${me.commitLink && me.mergeMethod !== 'rebase' ? ' The commit links back to this page.' : ''}</p>
    ${ends(drafts.length ? `<button class="btn" data-decides value="plain">Merge without them</button><button class="btn main" data-decides value="notes">Send notes and merge${any}</button>` : `<button class="btn main" data-decides value="plain">Merge${any}</button>`)}</form>`)
  const t = $('textarea#mt', box); if (t) grow(t); boxNews()
}
export function reviewBox () {
  const typing = matchMedia('(pointer:fine)').matches
  dialog(`<form data-act="send" data-head="${pr.head}"><h2 id="box-title" tabindex="-1" ${typing ? '' : 'autofocus'}>Your review</h2>${drafts.length ? notesList() : `<p class="quiet">To write on a line, open Code and ${typing ? 'press + next to it' : 'tap its number'}.</p>`}
    <label for="rv">Message</label><textarea id="rv" rows="4" data-text="review" placeholder="${drafts.length ? 'Optional' : 'What do you think?'}" ${typing ? 'autofocus' : ''}></textarea>
    ${live() ? pr.mine ? '<p class="quiet">This is your own pull request, so GitHub has no Approve for it.</p>' : '' : '<p class="quiet">This pull request is finished. A comment still arrives.</p>'}
    ${ends(!live() ? '<button class="btn main" value="COMMENT">Comment</button>' : pr.mine ? '<button class="btn" value="COMMENT">Comment</button><button class="btn main" data-decides value="ASK">Ask for changes</button>' : '<button class="btn" value="COMMENT">Comment</button><button class="btn" data-decides value="REQUEST_CHANGES">Ask for changes</button><button class="btn main" data-decides value="APPROVE" title="Ctrl+Shift+Enter">Approve <kbd>Ctrl ⇧ ↵</kbd></button>')}</form>`)
  boxNews(); if (live()) lineUp()
}

/** Keeps an open dialog honest: called after every answer from GitHub and every change of the connection. */
export function boxNews () {
  let f = $('form[data-head]', box); if (!box.open || !f || !pr || f.dataset.going) return
  const merging = f.dataset.act === 'domerge'
  if (merging && !live()) return over()
  if (merging && !pr.newer && f.dataset.head === pr.head && f.dataset.facts !== facts()) { const t = $('#mt', f); const own = t.value !== t.defaultValue ? t.value : line(); const said = $('.wrong', f).textContent; focusKept(() => drawMerge(own, true)); f = $('form', box); $('.wrong', f).textContent = said }
  const why = pr.newer || f.dataset.head !== pr.head ? 'new' : held(); const hard = merging && (!me.push || pr.state.stop.some((s) => s.hard))
  const html = why === 'new' ? 'Something was pushed while you were deciding.<button type="button" class="btn" data-act="fresh">Show the new commits</button>' : why ? esc(why) + '.' : f.dataset.again ? 'This changed while you were deciding. Look at it again.' : ''
  const p = $('.held', f); if (p.dataset.now !== html) { p.dataset.now = html; p.innerHTML = html }
  for (const b of $$('[data-decides]', f)) { const had = b === document.activeElement; b.disabled = Boolean(why) || Boolean(hard); if (had && b.disabled) ($('.held button', f) ?? $('h2', f)).focus({ preventScroll: true }) }
}
/** Somebody else finished it while the merge dialog was open. */
function over () {
  const who = pr.mergedBy && pr.mergedBy !== me.login ? esc(pr.mergedBy) : ''
  dialog(`${heading(pr.state.key === 'merged' ? 'Already merged' : 'Already closed')}<p>${pr.state.key === 'merged' ? (who ? `${who} merged it while you were deciding.` : 'It was merged while you were deciding.') : 'It was closed while you were deciding.'}</p>${drafts.length ? `<p>Your ${count(drafts.length, 'note')} can still be sent.</p>` : ''}<div class="ends"><button class="btn main" data-act="shut">Close</button></div>`)
  $('h2', box).focus()
}
const stopped = (f) => { boxNews(); return !f.isConnected || !box.open || Boolean(pr.newer) || f.dataset.head !== pr.head || Boolean(held()) }
// boxNews waits while a form is on its way, so a look in between has to lift that for a moment
const lookIn = (f) => { delete f.dataset.going; const no = stopped(f); if (f.isConnected) f.dataset.going = 1; return no }

submits.domerge = async (f, { text, value }) => {
  if (Date.now() - Number(f.dataset.again ?? 0) < 1000 || lookIn(f)) return
  const forN = n; const { head, base } = f.dataset; const button = $(`[data-decides][value="${value ?? 'plain'}"]`, f)
  if (value === 'notes') {
    if (!await sendReview({ event: 'COMMENT', body: '', head })) return
    if (n !== forN || !box.open || !f.isConnected) return toast('Your notes are sent. Nothing was merged.')
    if (pr.newer || f.dataset.head !== pr.head || held()) return
  }
  if (button) button.textContent = 'Merging…'
  const { ok, error } = await attempt('merge', { head, base, title: text }); if (n !== forN) return toast(ok ? `Merged #${forN}` : error?.message ?? '', !ok)
  if (ok) return done()
  if (!error || link.ended) return error && toast(error.message, true)
  // a refusal or a lost answer proves nothing about the pull request, so look before saying anything
  const lost = !error.status || error.status >= 500 || error.code === 'down'; if (lost) toast('No answer. Checking whether it was merged.', true)
  const now = await look(lost ? 4 : 1); if (n !== forN) return
  if (!now) { doubt(); return toast('No answer. It may have been merged. This page keeps asking, and Merge stays locked until it knows.', true) }
  if (lost && now.state.key === 'merged' && (!now.mergedBy || now.mergedBy === me.login)) return done()
  if (!live()) { delete f.dataset.going; return over() }
  if (pr.newer) return toast('', true)
  toast(lost ? 'GitHub did not answer, and it is not merged. You can try again.' : error.message, true)
}
const done = async () => { markMerged(); if (box.open) box.close(); await onward('Merged') }
/** Asks GitHub itself, a few times when it is not reachable or may still be working on it. */
async function look (times) {
  let p = null; const forN = n
  for (let i = 0; i < times; i++) { if (i) await new Promise((resolve) => setTimeout(resolve, 1000 * i)); try { p = await reload(true); if (forN !== n || p.state.key === 'merged' || p.head !== pr.head) break } catch {} }
  return p
}

const SAID = { COMMENT: 'Review sent', ASK: 'Changes requested', REQUEST_CHANGES: 'Changes requested', APPROVE: 'Approved' }
submits.send = async (f, { text, value }) => {
  const event = value || 'COMMENT'; if (event !== 'COMMENT' && lookIn(f)) return
  const forN = n; if (!await sendReview({ event: event === 'ASK' ? 'COMMENT' : event, asked: event === 'ASK', body: text, head: f.dataset.head })) return
  if (n !== forN) return
  keepText('review', ''); if (box.open) box.close(); await onward(SAID[event])
}

const ALWAYS = [['1 – 6', TABS.map((x) => x[1]).join(', ')], ['r', 'Write a review'], ['u', 'Back to all pull requests'], ['?', 'This list'], ['Ctrl Enter', 'Send what you are writing'], ['Ctrl Shift Enter', 'Approve, in the review']]
const PARTS = { list: ['All pull requests', [['j k', 'Next and previous'], ['Enter', 'Open']]], look: ['Screens', []], code: ['Code', []], talk: ['Comments', []] }
export const keysBox = () => dialog(`${heading('Keyboard shortcuts')}<dl class="keys">${ALWAYS.map(row).join('')}</dl>${Object.entries(PARTS).map(([k, [name, own]]) => { const l = help[k] ?? own; return l.length ? `<h3>${name}</h3><dl class="keys">${l.map(row).join('')}</dl>` : '' }).join('')}
  <label class="check1"><input type="checkbox" data-act="nokeys" ${keep.get('nokeys') ? '' : 'checked'}>Shortcuts with a single key</label><div class="ends"><button class="btn" data-act="shut">Close</button></div>`)
const row = ([k, t]) => `<dt>${esc(k)}</dt><dd>${esc(t)}</dd>`

Object.assign(acts, {
  shut: () => box.close(), merge: mergeBox, review: reviewBox, keys: keysBox,
  nokeys: (a) => { keep.set('nokeys', a.checked ? null : 1) },
  update: async () => { if (await change('update', { head: pr.head }, `Bringing in the latest ${pr.base}`)) lookAgain(4000) },
  draft: async (a, { on }) => { if (await change('draft', { on }, on ? 'Now a draft' : 'Ready for review')) await reload(true).catch(() => {}) },
  close: () => dialog(`<form data-act="doclose">${heading(`Close #${n} without merging?`)}<p>The branch stays, and you can open it again.</p>${ends('<button class="btn danger">Close it</button>')}</form>`),
  reopen: async () => { if (await change('close', { on: false }, 'Open again')) { set({ listData: null }); await reload(true).catch(() => {}) } }
})
submits.doclose = async () => { if (await change('close', { on: true }, 'Closed')) { box.close(); set({ listData: null }); await reload(true).catch(() => {}) } }
