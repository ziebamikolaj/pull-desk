// Turns what the PR says about itself into something a page can lay out. Pure functions, no network.
import { ENGLISH } from './words.mjs'
import { swap, withoutComments, unlinked } from './scan.mjs'
export { readCauses } from './causes.mjs'

// Everything sent from this page ends with MARK, so that it can be told apart from what agents write under the same login.
const MARK = '<!-- written-in-pull-desk -->'; const ASKED = '<!-- pull-desk:asked -->'
export const unmark = (text) => (text ?? '').replaceAll(ASKED, '').replaceAll(MARK, '').trimEnd()
export const mark = (text, asked) => `${unmark(text)}\n\n${asked ? ASKED + '\n' : ''}${MARK}`
/** Only at the very end: a quoted or pasted marker says nothing about who wrote the text around it. */
export const isMarked = (text) => (text ?? '').trimEnd().endsWith(MARK)
const isAsked = (text) => isMarked(text) && text.trimEnd().slice(0, -MARK.length).trimEnd().endsWith(ASKED)

/** "fix(cart): the sum is right (ABC-12)" -> its parts. Issue ids are looked for only when it is known what they look like: "UTF-8" is none. */
export function readTitle (title, pattern) {
  const m = /^(\w+)(?:\(([^)]*)\))?(!)?:\s*(.*)$/.exec(title) ?? [null, '', '', '', title]
  const issues = pattern ? [...new Set(title.match(new RegExp(`\\b(?:${pattern})\\b`, 'g')) ?? [])] : []
  const text = (pattern ? m[4].replace(new RegExp(`\\s*\\((?:(?:${pattern})(?:,\\s*)?)+\\)\\s*$`), '') : m[4]).trim()
  return { kind: m[1], scope: m[2] ?? '', breaking: Boolean(m[3]), text: text ? text[0].toUpperCase() + text.slice(1) : title, issues }
}

/** What a heading says without its emoji, number, bold and question mark. */
const heading = (s) => s.slice(0, 200).replace(/[*_`]/g, '').replace(/^[^\p{L}]+/u, '').replace(/[\s:?.!#]+$/, '').trim()
/** "None", "No, it is compatible", "N/A" under a heading that asks for trouble. "No longer takes X" is not one of them. */
const NOTHING = /^\W*(?:no(?:ne|pe|thing|t applicable)?|n\/?a)(?:\W*$|[.,;:!]\s|\s+(?:breaking|known|expected|changes)\b)/i
const saysNothing = (md) => { const text = plain(md.replace(/^[ \t]*[-*][ \t]+\[[ xX]\].*$/gm, '')).replace(/[*_]/g, ''); const boxes = ticks(md); return boxes.length && !/\p{L}/u.test(text) ? !boxes.some((b) => b.done && !NOTHING.test(plain(b.text))) : NOTHING.test(text) }
const keyOf = (title, words) => { const h = heading(title); return words.headings.find(([, re]) => re.test(h))?.[0] ?? null }
/** Above the first heading people write "Fixes #12", "Part 2 of 3" or a greeting. It is a note only when it asks for something, or stands out. */
const asksFirst = (md, words) => /^\s*(?:>|\*\*)/.test(md) || saysNotYet([{ title: '', md }], words) || readAfter([{ title: '', md }], words).length > 0
/** The level the description is divided by: "## " when there is one, else what its author used instead. */
function levelOf (lines) { let fence = false; const has = new Set(); for (const l of lines) { if (/^\s*(```|~~~)/.test(l)) fence = !fence; const m = !fence && /^(#{1,4})\s+\S/.exec(l); if (m) has.add(m[1].length) } return [2, 3, 1, 4].find((x) => has.has(x)) ?? 2 }

/** Splits the description at its headings, ignoring code blocks and anything folded in <details> (the plan lives there). */
export function readBody (body, words = ENGLISH) {
  // the line with this marker is the link to this very page, not a note of the author
  const text = withoutComments((body ?? '').replace(/\r/g, '').replace(/^<!-- pull-desk -->.*$/m, ''))
  const parts = [{ title: '', lines: [] }]; const lines = text.split('\n'); const level = new RegExp(`^#{${levelOf(lines)}}\\s+(\\S.*)$`)
  let fence = false; let depth = 0; const plan = []
  for (const line of lines) {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence
    const opens = fence ? 0 : (line.match(/<details\b/gi) ?? []).length
    const closes = fence ? 0 : (line.match(/<\/details>/gi) ?? []).length
    const h = !fence && depth === 0 && level.exec(line)
    if (h) parts.push({ title: h[1].trimEnd(), lines: [] })
    else parts.at(-1).lines.push(line)
    depth = Math.max(0, depth + opens - closes)
  }
  const out = { first: [], sections: [], plan: '', lead: '' }
  let seenKnown = false; const breaks = []
  for (const p of parts) {
    let md = p.lines.join('\n').trim()
    // the folded plan at the end belongs to the whole PR, not to the last section
    md = swap(md, [/<details>\s*<summary>/gi, /<\/summary>/gi, /<\/details>/gi], (all, s, inner) => {
      if (/\bplan\b/i.test(s)) { plan.push(inner.trim()); return '' }
      return all
    }).trim()
    let key = p.title ? keyOf(p.title, words) : null
    if (!md) { if (key) seenKnown = true; continue }
    // wherever it stands, this is to be read before merging
    if (key === 'breaking') { if (!saysNothing(md)) { breaks.push({ title: p.title, md }); continue } key = 'other' }
    if (key) seenKnown = true
    if (!p.title) out.lead = md
    if (!seenKnown && (p.title || asksFirst(md, words) || !parts.some((x) => keyOf(x.title, words) === 'summary'))) out.first.push({ title: p.title, md })
    else out.sections.push({ key: key ?? 'other', title: p.title, md, ...(p.title && !key ? { unknown: true } : {}) })
  }
  // notes stand before a summary. Without one, what comes first is the summary, not a warning
  if (!out.sections.some((s) => s.key === 'summary')) { out.sections = [...out.first.map((s) => ({ key: s.title ? 'other' : 'summary', ...s, ...(s.title ? { unknown: true } : {}) })), ...out.sections]; out.first = [] }
  out.first.push(...breaks); out.plan = plan.join('\n\n')
  return out
}

export const section = (body, key) => body.sections.filter((s) => s.key === key).map((s) => s.md).join('\n\n')

/** Markdown -> the words a row can show */
export const plain = (md) => unlinked(md ?? '').replace(/`+/g, '').replace(/\*\*|__/g, '').replace(/\s+/g, ' ').trim()
/** What the author's notes open with: their first bold sentence, else their first sentence. */
export function readNote (first) {
  const md = first.map((s) => s.md).join('\n\n').replace(/^[ \t]*>\s?/gm, '')
  const lead = /\*\*([^*]{12,}?)\*\*/.exec(md)?.[1] ?? /\S[\s\S]*?(?=\n\s*\n|\n\s*(?:[-*]|\d+\.)\s|$)/.exec(md.replace(/^#+\s.*$/gm, '').trim())?.[0]
  const text = plain((lead ?? '').replace(/^\s*(?:[-*]|\d+\.)\s+/, ''))
  const said = (/^.+?[.!?](?=\s+[\p{Lu}„“"]|$)/u.exec(text)?.[0] ?? text).replace(/[:,;]$/, '')
  return !said ? null : said.length <= 110 ? said : said.slice(0, 109).replace(/\s+\S*$/, '') + '…'
}
/** The words without their bold and italics, so that "Do **not** merge" reads as it looks. */
const bare = (s) => plain(`${s.title}\n${s.md}`).replace(/[*_]/g, '')
export const saysNotYet = (first, words = ENGLISH) => first.some((s) => words.notYet.test(bare(s)))
/** Outside the notes only the title and the start of a line count: "we do not merge the two lists" is no warning. */
export const opensNotYet = (title, lead, words = ENGLISH) => /^\W*(?:wip|do not merge|don['’]t merge)\b/i.test(title ?? '') || (lead ?? '').split('\n').some((l) => words.notYet.exec(plain(l).replace(/[*_]/g, '').replace(/^[^\p{L}]+/u, ''))?.index === 0)
/** The pull requests the author wants merged first ("Merge after #12 and #13"). */
export const readAfter = (first, words = ENGLISH) => [...new Set(first.flatMap((s) => [...bare(s).matchAll(words.mergeAfter)].flatMap((m) => m.at(-1).match(/\d+/g).map(Number))))]

/** Ticked "- [x]" and open "- [ ]" lines */
export const ticks = (md) => [...(md ?? '').matchAll(/^[ \t]*[-*][ \t]+\[([ xX])\][ \t]+(.+(?:\n(?!\s*[-*]\s|\s*\n|#).+)*)/gm)].map((m) => ({ done: m[1] !== ' ', text: m[2].split('\n').map((l) => l.trim()).join(' ').trim() }))

export function readRisk (body) {
  const md = section(body, 'risk')
  const danger = /Merge danger:\s*([\s\S]*?)(?=\n\s*\n|\n- \[|$)/i.exec(md)?.[1].trim() ?? ''
  const boxes = ticks(md)
  const rest = md.replace(/^[ \t]*[-*][ \t]+\[[ xX]\].*(?:\n(?!\s*[-*]\s|\s*\n|#).+)*/gm, '').trim()
  const word = (danger || rest).toLowerCase()
  const level = /^(very )?high\b/.test(word) ? 'high' : /^medium\b/.test(word) ? 'medium' : /^low\b/.test(word) ? 'low' : ''
  return { level, md: rest.replace(/^Merge danger:\s*$/im, '').trim(), touches: boxes.filter((b) => b.done && !/^none of the above/i.test(b.text)).map((b) => b.text) }
}

const ASSET = /https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/(?:blob|raw)\/([\w.-]+)\/([^\s"')>?]{1,500}\.(?:png|jpe?g|gif|webp|mp4|webm))(?:\?raw=true)?/gi
/** A "%" that is no escape ("after-100%.png") stays as it is written, instead of stopping everything. */
export const decoded = (s) => { try { return decodeURIComponent(s) } catch { return s } }
/** Pairs before-<screen>-<width>.png with after-<screen>-<width>.png, in the order the description shows them. */
export function readShots (md, branch) {
  const screens = new Map(); const seen = new Set()
  for (const m of (md ?? '').matchAll(ASSET)) {
    if (m[2] !== branch) continue
    const file = decoded(m[3])
    if (seen.has(file)) continue
    seen.add(file); add(screens, file)
  }
  return finish(screens)
}
/** The same, from a plain list of files (when the description has no pictures but the folder does). */
export function pairFiles (files) { const s = new Map(); for (const f of files) add(s, f); return finish(s) }

function add (screens, file) {
  const m = /^(?:(.*)\/)?(before|after)-(.+?)(?:-(\d{3,4}))?\.\w+$/i.exec(file)
  if (!m) return
  const [, dir = '', side, slug, width] = m
  const id = dir + '/' + slug
  if (!screens.has(id)) screens.set(id, { id, name: words(slug), sizes: new Map() })
  const sizes = screens.get(id).sizes; const w = width ? Number(width) : 0
  if (!sizes.has(w)) sizes.set(w, { width: w })
  sizes.get(w)[side.toLowerCase()] = file
}
const words = (slug) => { const s = slug.replace(/[-_]+/g, ' ').trim(); return s ? s[0].toUpperCase() + s.slice(1) : slug }
const finish = (screens) => [...screens.values()].map((s) => ({ ...s, sizes: [...s.sizes.values()].sort((a, b) => b.width - a.width) }))

/** The review bot's sticky comment: "## Verdict: ..." and what it lists as blocking. */
export function readVerdict (md) {
  const m = /^##\s*Verdict:\s*(.+)$/im.exec(md ?? '')
  if (!m) return null
  const text = m[1].trim()
  // "None." is often followed by what was checked to get there
  const part = (name) => { const x = new RegExp(`^###\\s*${name}\\s*$([\\s\\S]*?)(?=^###\\s|(?![\\s\\S]))`, 'im').exec(md)?.[1].trim() ?? ''; return /^[-*]?\s*None(?:\s+(?:reported|found|left))?\s*(?:[.:;,(]|\n|$)/i.test(x) && !isBlocking(x) ? '' : x }
  const ok = /^no (blocking )?(issues|problems)/i.test(text) || /^(ok|ready|looks good)/i.test(text); const blocking = part('Blocking')
  const items = blocking.split(/\n(?=[-*]\s)/).filter((x) => /^[-*]\s/.test(x)); const said = items.filter(isBlocking)
  return { text: text[0].toUpperCase() + text.slice(1), ok, blocking, minor: part('Minor'), unchecked: part('Not checked'), points: ok ? [] : said.length ? said : items.length ? items : [blocking], skipped: /latest push was not reviewed/i.test(md), md }
}
/** Settled only when every blocking point has its own thread and that thread is resolved. */
export function isSettled (verdict, threads) {
  if (verdict.ok) return true
  const left = threads.filter((t) => t.blocking); if (!left.length) return false
  if (!verdict.blocking) return left.every((t) => t.resolved)
  return verdict.points.every((point) => {
    const place = /`([^`\n]+?):(\d+)(?:-\d+)?`/.exec(point); if (!place) return false
    const i = left.findIndex((t) => t.path === place[1] && (t.was === Number(place[2]) || t.line === Number(place[2])))
    return i >= 0 && left.splice(i, 1)[0].resolved
  })
}

/** Patterns from the config; one that starts with "!" takes files out again. */
const made = new Map(); const re = (x) => made.get(x) ?? made.set(x, new RegExp(x, 'iu')).get(x)
const match = (list, file) => list.some((x) => x[0] !== '!' && re(x).test(file)) && !list.some((x) => x[0] === '!' && re(x.slice(1)).test(file))
const TESTS = /[._-](spec|test|tests|stories|e2e|cy)\.\w+$|(^|\/)(e2e|tests?|__tests__|specs?|testdata|fixtures)\/|(^|\/)(test_[^/]+|conftest)\.py$|(Tests?|Spec|IT)\.(java|kt|cs|scala|swift|php)$/
/** Which pile a file belongs to, so that reading starts where the decisions are. */
export function pile (file, config, guide) {
  if (match(config.generated, file)) return 'generated'
  if (TESTS.test(file)) return 'tests'
  if (/\.(mdx?|rst|adoc)$/.test(file) || /^docs?\//.test(file)) return 'docs'
  return placeIn(guide.decisions, file) >= 0 ? 'start' : placeIn(guide.mechanical, file) >= 0 ? 'mechanical' : 'code'
}
/** File names in a text and where they stand. Agents shorten: "`weekly-` and `monthly-view.tsx`", "the DTOs". */
function names (text) {
  const out = [...text.matchAll(/[\w@.()[\]/-]+/g)].flatMap((m) => { const file = /^.*[\w)\]-]\.\w+/.exec(m[0])?.[0]; return file ? [{ name: file.replace(/^[(./]+/, ''), at: m.index }] : [] })
  for (const m of text.matchAll(/`([\w-]+-)`,? \p{L}+ `[a-z\d]+-([\w.-]+\.\w+)`/gu)) out.push({ name: m[1] + m[2], at: m.index })
  for (const m of text.matchAll(/\bthe DTOs\b/gi)) out.push({ name: '.dto.ts', at: m.index, ending: true })
  return out.sort((a, b) => a.at - b.at).slice(0, 500)
}
const placeIn = (list, file) => list.find((x) => x.ending ? file.endsWith(x.name) : file === x.name || file.endsWith('/' + x.name))?.at ?? -1
/** "Where the decision is: ... Mechanical: ..." inside Changes, each up to the next label. */
export function readGuide (changes, words = ENGLISH) {
  const text = changes ?? ''
  const part = (re) => { const m = re.exec(text); if (!m) return []; const rest = text.slice(m.index + m[0].length); const end = words.next.exec(rest); return names(end ? rest.slice(0, end.index) : rest) }
  return { decisions: part(words.decisions), mechanical: part(words.mechanical), named: names(text) }
}
const PILES = ['start', 'code', 'mechanical', 'tests', 'docs', 'generated']
/** The author's own order first; what they did not name comes after it, the biggest change first. */
export function inOrder (files, guide) {
  const named = { start: guide.decisions, code: guide.named }
  const place = new Map(files.map((f) => { const i = named[f.pile] ? placeIn(named[f.pile], f.path) : -1; return [f, i < 0 ? 1e9 : i] })); const at = (f) => place.get(f)
  const size = (f) => f.pile === 'code' ? f.add + f.del : 0
  return [...files].sort((a, b) => PILES.indexOf(a.pile) - PILES.indexOf(b.pile) || at(a) - at(b) || size(b) - size(a) || a.path.localeCompare(b.path))
}
export const isSensitive = (file, config) => match(config.sensitive, file)
/** What the settings of this copy changed about a file, against what is usual: folded, or without its mark. */
export const setAside = (file, { sensitive, generated, usual }) => match(generated, file) && !match(usual.generated, file) ? 'folded' : match(usual.sensitive, file) && !match(sensitive, file) ? 'unmarked' : null

const NEWEST = (a, b) => String(b.startedAt ?? '').localeCompare(String(a.startedAt ?? ''))
const WHY = { CANCELLED: 'cancelled', TIMED_OUT: 'timed out' }
const RANK = { failed: 0, running: 1, ok: 2, skipped: 3 }
// a deploy of a fork that nobody has allowed yet is reported as a failure, but nothing ran and nothing is broken
const NOT_ALLOWED = /\bauthori[sz]ation (?:is )?required\b/i
/** One entry per check: a later run replaces an earlier one, and a skipped run never hides a real one. */
export function readChecks (nodes, { required = [], usual = {}, reports = {} } = {}) {
  const by = new Map()
  for (const c of [...nodes].sort(NEWEST)) {
    const wf = c.checkSuite?.workflowRun?.workflow?.name; const own = c.name ?? c.context
    const state = c.__typename === 'StatusContext'
      ? ({ SUCCESS: 'ok', PENDING: 'running', EXPECTED: 'running' }[c.state] ?? (NOT_ALLOWED.test(c.description) && !c.isRequired && !required.includes(own) ? 'skipped' : 'failed'))
      : c.status !== 'COMPLETED' ? 'running' : ['SUCCESS', 'NEUTRAL'].includes(c.conclusion) ? 'ok' : c.conclusion === 'SKIPPED' ? 'skipped' : 'failed'
    const item = { name: wf && own.length < 9 ? wf : own, state, required: Boolean(c.isRequired) || required.includes(own), job: c.databaseId ?? null, run: c.checkSuite?.workflowRun?.databaseId ?? null, url: c.detailsUrl ?? c.targetUrl ?? null, from: c.startedAt ?? null, to: c.completedAt ?? null, why: WHY[c.conclusion] ?? null, report: null }
    if (reports[wf] && item.run && ['ok', 'failed'].includes(state) && !item.why) item.report = reports[wf].replace('{run}', item.run)
    const key = `${wf ?? ''}/${own}`; const had = by.get(key)
    if (!had || (had.item.state === 'skipped' && state !== 'skipped')) by.set(key, { item, wf, own })
  }
  const all = [...by.values()]; const twice = new Set(all.map((x) => x.item.name).filter((x, i, list) => list.indexOf(x) !== i))
  return all.map(({ item, wf, own }) => { const name = wf && twice.has(item.name) ? `${wf} / ${own}` : item.name; return { ...item, name, usual: usual[name] ?? null } })
    .sort((a, b) => RANK[a.state] - RANK[b.state] || a.name.localeCompare(b.name))
}

export const isBlocking = (text) => /\*\*\[blocking\]\*\*|^\s*\[blocking\]|^\W*\w+ \(blocking\)/i.test(text ?? '')
/** Agents answer under a person's login, so only the marker tells a person's answer from theirs. */
export function turnOf ({ resolved, first, last, mine = false }) {
  if (resolved || !last) return null
  if (last.bot || last.here) return 'agent'
  // your account without the mark is you on github.com, or an agent that answers with your account: to a bot, or to what you wrote on this page
  if (last.me) return first?.here || first?.bot ? 'you' : 'agent'
  return mine || first?.me || last.author ? 'you' : 'agent'
}

/** Requests for changes that still count: an approval by the same person, or a dismissal, takes one back. */
export function readAsked (reviews, head, viewer) {
  const by = new Map()
  for (const r of reviews) {
    if (!r.author || r.author.__typename === 'Bot') continue
    if (r.state === 'CHANGES_REQUESTED' || (r.state === 'COMMENTED' && isAsked(r.body))) by.set(r.author.login, r)
    else if (r.state === 'APPROVED' || r.state === 'DISMISSED') by.delete(r.author.login)
  }
  const all = [...by.values()].sort((a, b) => b.submittedAt.localeCompare(a.submittedAt)).map((r) => ({ at: r.submittedAt, by: r.author.login, me: r.author.login === viewer, here: r.commit?.oid === head }))
  const now = all.find((x) => x.here)
  return { asked: now ? { at: now.at, by: now.by, me: now.me } : null, changedSince: !now && all.length > 0, others: all.filter((x) => !x.here && !x.me).map((x) => x.by) }
}

const many = (n, one, more) => n === 1 ? `1 ${one}` : `${n} ${more}`
const broke = (c) => c.name + (c.why === 'cancelled' ? ' was cancelled' : c.why === 'timed out' ? ' ran out of time' : ' failed')
const CONFLICTS = 'GitHub is checking for conflicts'
/** The one sentence about where the PR stands, and everything that stands in the way of a merge. */
export function readState ({ pr, checks, threads, verdict, first = [], asked = {}, required = [], reviewer = null, waits = [], branch = 'main', notYet = false, approvedByMe = false }) {
  const stop = []; const open = threads.filter((t) => !t.resolved); const add = (key, say, hard = false) => stop.push({ key, say, hard })
  if (pr.state === 'MERGED') return { key: 'merged', say: 'Merged', stop }
  if (pr.state === 'CLOSED') return { key: 'closed', say: 'Closed without merging', stop }
  const base = pr.baseRefName ?? branch
  if (pr.isDraft) add('draft', 'Still a draft', true)
  if (pr.mergeable === 'CONFLICTING') add('conflict', `Conflicts with ${base}`, true)
  for (const c of checks) if (c.state === 'failed') add('failed', broke(c), c.required)
  if (base !== branch) add('base', `Goes into ${base}, not ${branch}`)
  if (asked.asked) add('changes', asked.asked.me ? 'You asked for changes' : `${asked.asked.by} asked for changes`)
  else if (asked.others?.length) add('changes', `${asked.others[0]} asked for changes before the last push`)
  else if (pr.reviewDecision === 'CHANGES_REQUESTED' && !asked.changedSince) add('changes', 'Changes were requested')
  const blocking = open.filter((t) => t.blocking).length
  if (blocking) add('blocking', `${many(blocking, 'blocking comment is', 'blocking comments are')} open`)
  else if (verdict && !verdict.settled) add('blocking', `${reviewer?.name ?? 'The review'} found something to fix`)
  if (notYet) add('author', 'The author says: not yet')
  else if (waits.length) add('author', `The author says: merge after #${waits[0]}`)
  for (const c of checks) if (c.state === 'running') add('running', `${c.name} is running`, c.required)
  if (verdict && !verdict.current && !checks.some((c) => c.name === reviewer?.check && ['running', 'failed'].includes(c.state))) add('review', `${reviewer?.name ?? 'The review'} has not reviewed the last push`)
  const rest = open.filter((t) => !t.blocking); const yours = rest.filter((t) => t.turn === 'you').length; const people = rest.filter((t) => t.turn !== 'you' && t.person).length
  if (yours) add('thread', `${many(yours, 'comment waits', 'comments wait')} for your answer`)
  if (people) add('thread', `${many(people, 'comment on the code is', 'comments on the code are')} still open`)
  // GitHub has the last word. It doesn't say what is missing, the rules of the branch do.
  const unread = pr.reviewDecision === 'REVIEW_REQUIRED'
  if (pr.mergeStateStatus === 'BLOCKED' && !stop.some((s) => s.hard)) {
    const missing = required.filter((name) => !checks.some((c) => c.name === name || c.name.endsWith(' / ' + name)))
    if (missing.length) for (const name of missing) add('rules', `${name} has not run yet`, true)
    if (unread) add('approval', approvedByMe ? 'Needs another approval' : 'Needs an approval', true); else if (!missing.length) add('rules', `The rules of ${base} don’t allow it yet`, true)
  }
  if (pr.mergeStateStatus === 'BEHIND') add('rules', `The latest ${base} has to be brought in first`, true)
  if (pr.mergeable === 'UNKNOWN') add('running', CONFLICTS, true)
  const top = stop[0]
  if (!top) return first.length ? { key: 'notes', say: 'Read the notes first', stop } : { key: 'ready', say: 'Ready to merge', stop }
  return { key: top.key === 'draft' ? 'draft' : ['running', 'rules', 'base', 'approval'].includes(top.key) || (top.key === 'changes' && asked.asked) ? 'waiting' : 'blocked', say: top.say, stop }
}

const HOUR = 36e5
export const ago = (ms) => { const [n, w] = ms < HOUR ? [ms / 6e4, 'minute'] : ms < 48 * HOUR ? [ms / HOUR, 'hour'] : [ms / HOUR / 24, 'day']; const k = Math.max(1, Math.floor(n)); return `${k} ${w}${k === 1 ? '' : 's'} ago` }
/** Whose move it is: yours, nobody's (stuck: it broke and nobody pushed for two hours), or somebody else's. */
export function readGroup ({ state, threads, asked = {}, pushed, mine = false, approvedByMe = false, push = true, now = Date.now() }) {
  if (['merged', 'closed'].includes(state.key)) return { group: null, why: null }
  // GitHub checks for conflicts again after every merge; that must not make the whole queue jump
  const stop = state.stop.filter((s) => s.say !== CONFLICTS); const say = (key) => stop.filter((s) => s.key === key).map((s) => s.say).join(', ')
  // a comment you wrote a minute ago is not stuck, however old the last commit is
  const idle = now - Date.parse(pushed); const last = `last commit ${ago(idle)}`; const quiet = (from) => now - from > 2 * HOUR ? 'stuck' : 'waiting'; const still = quiet(Date.parse(pushed))
  const open = threads.filter((t) => !t.resolved); const answered = quiet(Math.max(Date.parse(pushed), ...open.map((t) => Date.parse(t.said) || 0))); const blocking = open.filter((t) => t.blocking); const yours = blocking.length > 0 && blocking.every((t) => t.turn === 'you')
  if (say('draft')) return { group: 'waiting', why: say('draft') }
  if (asked.asked) return { group: 'waiting', why: `${say('changes')} ${ago(now - Date.parse(asked.asked.at))}` }
  if (say('conflict')) return { group: 'stuck', why: `${say('conflict')}, ${last}` }
  const broken = stop.filter((s) => s.key === 'failed')
  if (broken.length) return { group: still, why: `${broken[0].say}${broken.length > 1 ? ` and ${broken.length - 1} more` : ''}, ${last}` }
  if (say('blocking') && !yours) return { group: answered, why: `${say('blocking')}, ${last}` }
  if (say('running')) return { group: 'waiting', why: say('running') }
  if (say('rules')) return { group: still, why: `${say('rules')}, ${last}` }
  // an approval is what is missing: yours, unless you wrote it or gave it already
  if (say('approval') && (mine || approvedByMe || !push)) return { group: 'waiting', why: say('approval') }
  if (yours) return { group: 'you', why: `${many(blocking.length, 'blocking comment waits', 'blocking comments wait')} for your answer` }
  if (say('base')) return { group: 'waiting', why: say('base') }
  if (say('thread') && !open.some((t) => t.turn === 'you')) return { group: answered, why: `${say('thread')}, ${last}` }
  if (!push && !open.some((t) => t.turn === 'you')) return { group: 'waiting', why: say('review') || say('author') || state.say } // who only reads can't decide it
  return { group: 'you', why: asked.changedSince ? 'Changed since you asked' : say('thread') || say('review') || say('author') || say('approval') || null }
}

const FOUND = /^\s*\d+:\d+\s+(error|warning)\s|^\[warn\] /
const BROKE = /^\s*(FAIL|×|✗|✘|✖)\s|Failed Tests \d|^\s*(\w*(Error|Exception)): |\berror TS\d+|^##\[error\]/
/** A build log is thousands of lines, and what broke is often in the middle. Keeps the lines that say it, with a few around them. */
export function readLog (all) {
  const lines = all.filter((l) => !/^\s*✓|^##\[(end)?group\]/.test(l)); const keep = new Set(); let file = -1
  // test runners repeat each failure in full at the end; that part says the most
  const end = lines.findIndex((l) => /Failed Tests \d/.test(l))
  lines.forEach((l, i) => {
    if (/^\S*\/\S+\.\w+$/.test(l)) file = i // linters print the file once, above everything they found in it
    if (FOUND.test(l)) { keep.add(i); if (file >= 0 && l[0] !== '[') keep.add(file) } else if (BROKE.test(l) && (end < 0 || i >= end || /^##\[error\]/.test(l))) for (let k = i - 1; k <= i + (/^##\[error\]/.test(l) ? 0 : 12); k++) if (k >= 0 && k < lines.length) keep.add(k)
  })
  if (!keep.size) return lines.slice(-60)
  const out = []; let last = -1
  for (const i of [...keep].sort((a, b) => a - b).slice(0, 240)) { if (last >= 0 && i > last + 1) out.push('⋯'); out.push(lines[i]); last = i }
  return out
}

/** Who approves right now: a later "changes requested" or a dismissal takes an approval back, a comment doesn't. */
export function approvals (reviews, head) {
  const last = new Map()
  for (const r of reviews) if (r.state !== 'COMMENTED' && r.state !== 'PENDING' && r.author) last.set(r.author.login, r)
  return [...last].filter(([, r]) => r.state === 'APPROVED').map(([login, r]) => ({ login: login.replace(/\[bot\]$/, ''), current: r.commit?.oid === head }))
}
