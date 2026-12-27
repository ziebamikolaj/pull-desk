// Loads PRs from GitHub and shapes them for the page.
import { cached, glance, later, known, forget, source, GitHubError } from './github.mjs'
import { config } from './setup.mjs'
import { readPairs, localUrl } from './pictures.mjs'
import { readdress } from './scan.mjs'
import * as R from './read.mjs'

const [owner, name] = config.repo.split('/')
const REPO = `/repos/${config.repo}`
const vars = { owner, name }
const words = config.words; const reviewer = config.reviewer
const readTitle = (t) => R.readTitle(t, config.issuePattern)
/** The same description is read on every refresh, for everybody who looks, so what was read stays for a while. */
const once = (read) => { const had = new Map(); return (text) => { const key = text ?? ''; if (!had.has(key)) { if (had.size >= 200) had.delete(had.keys().next().value); had.set(key, read(key)) } return had.get(key) } }
const readBody = once((text) => R.readBody(text, words)); const pairsIn = once((text) => readPairs(text, words))

const CHECKS = (required) => `statusCheckRollup{contexts(first:100){nodes{__typename
  ... on CheckRun{databaseId name status conclusion startedAt completedAt detailsUrl ${required ? 'isRequired(pullRequestNumber:$n)' : ''} checkSuite{workflowRun{databaseId workflow{name}}}}
  ... on StatusContext{context state description targetUrl ${required ? 'isRequired(pullRequestNumber:$n)' : ''}}}}}`
const BASE = 'id number title body state isDraft createdAt updatedAt mergedAt additions deletions changedFiles headRefName headRefOid baseRefName isCrossRepository mergeable mergeStateStatus reviewDecision url viewerDidAuthor author{__typename login avatarUrl}'
const WHO = 'author{__typename login}'
const REVIEWS = `nodes{id author{__typename login avatarUrl} body state submittedAt url commit{oid}}`

/** What a branch asks for before a merge. Anybody who can read the repo can read its rules. */
const rules = (gh, who, branch) => cached(`${who}|rules`, 3600000, () => gh.get(`${REPO}/rules/branches/${path(branch)}`)
  .then((r) => r.filter((x) => x.type === 'required_status_checks').flatMap((x) => x.parameters.required_status_checks.map((c) => c.context)), () => []))
const path = (ref) => ref.split('/').map(encodeURIComponent).join('/')
const middle = (list) => list.sort((a, b) => a - b)[Math.floor(list.length / 2)]
const minutes = (from, to) => (Date.parse(to) - Date.parse(from)) / 6e4
/** How long each check normally takes, from the last merged PRs. */
const usual = (gh, who) => later(`${who}|usual`, 6 * 3600000, async () => {
  const d = await gh.query(`query($owner:String!,$name:String!){repository(owner:$owner,name:$name){usual:pullRequests(states:MERGED,last:20){nodes{commits(last:1){nodes{commit{${CHECKS(false)}}}}}}}}`, vars)
  const took = new Map()
  for (const p of d.repository.usual.nodes) for (const c of R.readChecks(p.commits.nodes[0]?.commit.statusCheckRollup?.contexts.nodes ?? [])) if (c.state === 'ok' && c.from && c.to) took.set(c.name, [...(took.get(c.name) ?? []), minutes(c.from, c.to)])
  return Object.fromEntries([...took].filter(([, m]) => m.length > 2).map(([name, m]) => [name, Math.max(1, Math.round(middle(m)))]))
}) ?? {}

/** path -> { sha, size } of everything on the screenshots branch */
const tree = (gh, who) => cached(`${who}|assets`, 30000, async () => {
  try {
    const t = await gh.get(`${REPO}/git/trees/${path(config.assetsBranch)}?recursive=1`)
    return new Map(t.tree.filter((x) => x.type === 'blob').map((x) => [x.path, x.sha]))
  } catch (e) { if (e.status === 404) return new Map(); throw e }
})
const NONE = new Map()
const assets = (gh, who) => config.assetsBranch ? tree(gh, who) : NONE
const imgUrl = (tree, file) => tree.has(file) ? `/img/${tree.get(file)}.${file.split('.').at(-1).toLowerCase()}` : null

function shots (body, issues, tree) {
  let list = config.assetsBranch ? R.readShots(body, config.assetsBranch) : []
  if (!list.length) list = issues.flatMap((id) => R.pairFiles([...tree.keys()].filter((f) => f.startsWith(id + '/'))))
  list = list.map((s) => ({ ...s, sizes: s.sizes.map((z) => ({ width: z.width, before: z.before && imgUrl(tree, z.before), after: z.after && imgUrl(tree, z.after), same: Boolean(z.before && z.after && tree.has(z.before) && tree.get(z.before) === tree.get(z.after)) })).filter((z) => z.before || z.after) })).filter((s) => s.sizes.length)
  if (list.length) return list
  const url = (x) => x ? ownImage(x, tree) ?? localUrl(x) : null
  return pairsIn(body).map((s) => ({ ...s, sizes: s.sizes.map((z) => ({ width: z.width, before: url(z.before), after: url(z.after), same: Boolean(z.before) && z.before === z.after })) }))
}
const ON_BRANCH = config.assetsBranch ? ['blob', 'raw'].map((k) => `https://github.com/${config.repo}/${k}/${config.assetsBranch}/`) : []
const ownImage = (url, tree) => { const p = ON_BRANCH.find((x) => url.startsWith(x)); return p ? imgUrl(tree, R.decoded(url.slice(p.length).split('?')[0])) : null }
/** Pictures in a text may live in a private repo, so the page has to fetch them through this server. */
const ownImages = (md, tree) => readdress(md, (url) => ownImage(url, tree) ?? localUrl(url))
/** Addresses in GitHub's answers come from other apps, and the page makes links of them. */
const web = (url) => /^https?:\/\//i.test(url ?? '') ? url : null

const short = (login) => login?.replace(/\[bot\]$/, '') ?? 'ghost'
const author = (a) => ({ login: short(a?.login), avatar: a?.avatarUrl ?? null, bot: a?.__typename === 'Bot' })
/** Only apps can be bots: a person who takes the name of one, or copies what it writes, gets nothing by it. */
const from = (c, login) => c.author?.__typename === 'Bot' && short(c.author.login) === login
const here = (c) => c.author?.__typename !== 'Bot' && R.isMarked(c.body)

/** `current`: the review bot looked at the commit that is on the branch now. */
function verdictOf (comments, threads, checks, pushed) {
  if (!reviewer) return null
  const c = [...comments].reverse().find((x) => from(x, reviewer.login) && /##\s*Verdict:/i.test(x.body)); if (!c) return null
  const v = R.readVerdict(c.body); const check = checks.find((x) => x.name === reviewer.check)
  const current = !v.skipped && (check && check.state !== 'skipped' ? check.state === 'ok' : c.updatedAt >= pushed)
  return { ...v, at: c.updatedAt, current, asked: v.points.length, settled: R.isSettled(v, threads) }
}
/** The parts of a thread that decide something, the same for the queue and the page. */
function turn (t, first, last, { me, author, mine }) {
  const who = (c) => c && { bot: c.author?.__typename === 'Bot', here: here(c), me: c.author?.login === me, author: Boolean(author) && c.author?.login === author }
  const blocking = R.isBlocking(first?.body); const resolved = t.isResolved
  return { resolved, blocking, path: t.path, line: t.line, was: t.originalLine, said: last?.createdAt ?? null, person: Boolean(first) && first.author?.__typename !== 'Bot', turn: R.turnOf({ resolved, mine, first: who(first), last: who(last) }) }
}
const sides = (p, me) => ({ me, author: p.author?.login, mine: p.viewerDidAuthor })
/** What can be edited here: written through this page, by the account that is signed in now. */
const own = (c, me) => here(c) && c.author?.login === me ? { mine: true, raw: R.unmark(c.body) } : { mine: false }
const thread = (t, people) => ({
  id: t.id, start: t.startLine, wasStart: t.originalStartLine ?? null, side: t.diffSide, outdated: t.isOutdated, resolvedBy: t.resolvedBy ? short(t.resolvedBy.login) : null, hunk: t.comments.nodes[0]?.diffHunk ?? '',
  ...turn(t, t.comments.nodes[0], t.comments.nodes.filter((c) => c.state !== 'PENDING').at(-1), people),
  comments: t.comments.nodes.map((c) => ({ id: c.databaseId, by: author(c.author), at: c.createdAt, md: R.unmark(c.body), url: c.url, draft: c.state === 'PENDING', ...own(c, people.me) }))
})
const nodesOf = (p) => (p.last ?? p.commits).nodes[0]?.commit.statusCheckRollup?.contexts.nodes ?? []
const pushedAt = (p) => p.commits.nodes.at(-1)?.commit.committedDate ?? p.createdAt

/** Everything about where a PR stands. The queue and the page read it the same way, so they can't disagree. */
function standing (p, { threads, body, required: ofBranch, times, me, push, waits, branch }) {
  const required = p.baseRefName === branch ? ofBranch : []
  const pushed = pushedAt(p); const checks = R.readChecks(nodesOf(p), { required, usual: times, reports: config.reports }).map((c) => ({ ...c, url: web(c.url) })); const reviews = p.reviews.nodes
  const verdict = verdictOf(p.comments.nodes, threads, checks, pushed); const { asked, changedSince, others } = R.readAsked(reviews, p.headRefOid, me)
  const approved = R.approvals(reviews, p.headRefOid); const approvedByMe = approved.some((a) => a.login === me)
  const state = R.readState({ pr: p, approvedByMe, checks, threads, verdict, first: body.first, asked: { asked, changedSince, others }, required, reviewer, waits, branch, notYet: R.saysNotYet(body.first, words) || R.opensNotYet(p.title, body.lead, words) })
  return { checks, verdict, state, ...R.readGroup({ state, threads, asked: { asked, changedSince }, pushed, mine: p.viewerDidAuthor, approvedByMe, push }), note: R.readNote(body.first), asked, changedSince, approved }
}

/** Whether a number named in "merge after #N" is a pull request that is still open. */
const isOpen = (gh, who, n) => cached(`${who}|open|${n}`, 30000, () => gh.get(`${REPO}/pulls/${n}`).then((p) => p.state === 'open', (e) => { if (e.status === 404) return false; throw e }))
/** A stacked PR is behind its own base, which the big query can't name in advance. */
const behindBase = (gh, who, base, head) => cached(`${who}|behind|${base}|${head}`, 60000, () => gh.get(`${REPO}/compare/${path(base)}...${head}?per_page=1`).then((c) => c.behind_by ?? 0, (e) => { if (notOurs(e)) return 0; throw e }))

/** The author's notes, and what stands above the first heading. */
const says = (body) => [...body.first, { title: '', md: body.lead }]
const waitsFor = (body, n) => R.readAfter(says(body), words).filter((x) => x !== n)
function card (p, tree, more) {
  const title = readTitle(p.title); const body = readBody(p.body); const list = shots(p.body, title.issues, tree); const risk = R.readRisk(body)
  const threads = p.reviewThreads.nodes.map((t) => turn(t, t.first?.nodes[0], t.last?.nodes[0], sides(p, more.me))); const { verdict, checks, ...now } = standing(p, { ...more, threads, body, waits: waitsFor(body, p.number).filter((x) => more.open.has(x)) })
  return {
    n: p.number, title, by: author(p.author), at: p.updatedAt, created: p.createdAt, merged: p.mergedAt, add: p.additions, del: p.deletions, files: p.changedFiles,
    ...now, checks: checks.map(({ name, state }) => ({ name, state })), open: threads.filter((t) => !t.resolved).length,
    decisions: body.first.length > 0, risk: { level: risk.level, touches: risk.touches }, head: p.headRefOid,
    screens: list.length, shot: list[0]?.sizes[0] ?? null
  }
}

/** The first and the last comment say whether a thread blocks and whose turn it is. Asked for by id and only where it matters: in the big query, for every PR on every refresh, it used up the hourly limit. */
async function ends (gh, prs) {
  const bad = (p) => { if (!reviewer) return false; const c = p.comments.nodes.findLast((x) => from(x, reviewer.login) && /##\s*Verdict:/i.test(x.body)); return Boolean(c) && !R.readVerdict(c.body).ok }
  const want = prs.flatMap((p) => { const all = bad(p); return p.reviewThreads.nodes.filter((t) => all || !t.isResolved) })
  for (let i = 0; i < want.length; i += 100) {
    const some = want.slice(i, i + 100)
    const d = await gh.query(`query($ids:[ID!]!){nodes(ids:$ids){... on PullRequestReviewThread{id first:comments(first:1){nodes{${WHO} body}} last:comments(last:1){nodes{${WHO} body createdAt}}}}}`, { ids: some.map((t) => t.id) })
    const by = new Map(d.nodes.filter(Boolean).map((t) => [t.id, t])); for (const t of some) Object.assign(t, by.get(t.id))
  }
}

const MOST = 50; const BATCH = 10
/** The newest open PRs. GitHub works out for each one whether it can be merged and gives up after ten seconds, so they are asked for in batches, side by side. */
async function openPrs (gh, ids, light) {
  const some = (list) => gh.query(`query($ids:[ID!]!){nodes(ids:$ids){... on PullRequest{${light}}}}`, { ids: list }).then((d) => d.nodes.filter(Boolean))
  const batch = (list) => some(list).catch((e) => { if (e.code !== 'down' || list.length < 2) throw e; const half = list.length >> 1; return Promise.all([some(list.slice(0, half)), some(list.slice(half))]).then((x) => x.flat()) })
  return (await Promise.all(Array.from({ length: Math.ceil(ids.length / BATCH) }, (_, i) => batch(ids.slice(i * BATCH, (i + 1) * BATCH))))).flat()
}
async function loadList (gh, who) {
  const { branch, push } = await access(gh, who)
  const LIGHT = `${BASE} commits(last:1){nodes{commit{committedDate ${CHECKS(false)}}}} ${reviewer ? `comments(last:100){nodes{${WHO} body updatedAt}}` : ''} reviews(last:30){${REVIEWS}} reviewThreads(first:100){nodes{id isResolved path line originalLine}}`
  const [d, tree, required] = await Promise.all([
    gh.query(`query($owner:String!,$name:String!){viewer{login} repository(owner:$owner,name:$name){
      open:pullRequests(states:OPEN,first:${MOST},orderBy:{field:CREATED_AT,direction:DESC}){totalCount nodes{id}}
      done:pullRequests(states:MERGED,first:12,orderBy:{field:UPDATED_AT,direction:DESC}){nodes{number title mergedAt author{__typename login avatarUrl}}}}}`, vars),
    assets(gh, who), rules(gh, who, branch)
  ])
  const prs = (await openPrs(gh, d.repository.open.nodes.map((p) => p.id), LIGHT)).filter((p) => p.state === 'OPEN')
  for (const p of prs) p.comments ??= { nodes: [] }
  await ends(gh, prs)
  const open = new Set(prs.map((p) => p.number))
  return {
    repo: config.repo, total: d.repository.open.totalCount,
    open: prs.map((p) => card(p, tree, { required, times: {}, me: d.viewer.login, push, open, branch })).sort((a, b) => a.created.localeCompare(b.created) || a.n - b.n),
    done: d.repository.done.nodes.map((p) => ({ n: p.number, title: readTitle(p.title), by: author(p.author), merged: p.mergedAt })).sort((a, b) => b.merged.localeCompare(a.merged))
  }
}

async function loadOne (gh, who, n) {
  const { branch, push } = await access(gh, who)
  const [d, tree, required, builds] = await Promise.all([
    gh.query(`query($owner:String!,$name:String!,$n:Int!,$branch:String!){viewer{login} repository(owner:$owner,name:$name){pullRequest(number:$n){${BASE}
      mergedBy{login} mergeCommit{oid} headRef{compare(headRef:$branch){aheadBy}}
      last:commits(last:1){nodes{commit{${CHECKS(true)}}}}
      commits(last:100){totalCount nodes{commit{oid messageHeadline committedDate}}}
      comments(last:100){nodes{id databaseId author{__typename login avatarUrl} body createdAt updatedAt url}}
      reviews(last:100){${REVIEWS}}
      reviewThreads(first:100){nodes{id isResolved isOutdated resolvedBy{login} path line startLine originalLine originalStartLine diffSide comments(first:60){nodes{databaseId author{__typename login avatarUrl} body createdAt url diffHunk state}}}}}}}`, { ...vars, n, branch })
      .catch((e) => { throw e.code === 'gone' ? new GitHubError(404, `There is no pull request #${n}.`, 'gone') : e }),
    assets(gh, who), rules(gh, who, branch), previews(gh, who, n)
  ])
  const p = d.repository.pullRequest; const me = d.viewer.login
  if (!p) throw new GitHubError(404, `There is no pull request #${n}.`, 'gone')
  const title = readTitle(p.title); const body = readBody(p.body); const img = (md) => ownImages(md, tree)
  const threads = p.reviewThreads.nodes.filter((t) => t.comments.nodes.length).map((t) => thread(t, sides(p, me)))
  for (const t of threads) for (const c of t.comments) c.md = img(c.md)
  const named = waitsFor(body, n).slice(0, 5)
  const [waits, behind] = await Promise.all([
    Promise.all(named.map((x) => isOpen(gh, who, x))).then((open) => named.filter((_, i) => open[i])),
    p.baseRefName === branch && !p.isCrossRepository ? p.headRef?.compare?.aheadBy ?? 0 : behindBase(gh, who, p.baseRefName, p.headRefOid)
  ])
  const quiet = (c) => config.quietBots.some((b) => from(c, b)) || (c.author?.__typename === 'Bot' && c.body.includes('<!-- pull-desk -->'))
  return {
    n, title, rawTitle: p.title, url: p.url, by: author(p.author), mine: p.viewerDidAuthor, fork: Boolean(p.isCrossRepository), at: p.updatedAt, created: p.createdAt, merged: p.mergedAt, mergedBy: p.mergedBy?.login ?? null, mergeCommit: p.mergeCommit?.oid ?? null,
    add: p.additions, del: p.deletions, files: p.changedFiles, branch: p.headRefName, base: p.baseRefName, head: p.headRefOid, draft: p.isDraft, behind,
    ...standing(p, { threads, body, required, times: usual(gh, who), me, push, waits, branch }), threads, preview: previewOf(p, builds),
    commits: p.commits.nodes.map((c) => ({ sha: c.commit.oid, title: c.commit.messageHeadline, at: c.commit.committedDate })), commitCount: p.commits.totalCount,
    first: body.first.map((s) => ({ ...s, md: img(s.md) })), sections: body.sections.map((s) => ({ ...s, md: img(s.md) })), plan: img(body.plan),
    left: R.ticks(R.section(body, 'release')).filter((x) => !x.done).map((x) => R.plain(x.text)),
    risk: R.readRisk(body), qa: R.ticks(R.section(body, 'qa')), shots: shots(p.body, title.issues, tree),
    talk: [
      ...p.comments.nodes.map((c) => ({ kind: 'comment', id: c.databaseId, by: author(c.author), at: c.createdAt, edited: c.updatedAt, md: img(R.unmark(c.body)), url: c.url, quiet: quiet(c), ...own(c, me) })),
      ...p.reviews.nodes.filter((r) => r.state !== 'PENDING' && (R.unmark(r.body) || r.state !== 'COMMENTED')).map((r) => ({ kind: 'review', id: r.id, by: author(r.author), at: r.submittedAt, md: img(R.unmark(r.body)), url: r.url, verdict: r.state, ...own(r, me) }))
    ].sort((a, b) => a.at.localeCompare(b.at))
  }
}

/** `quick`: the last known answer may do, marked `stale`. `fresh`: ask GitHub now, whatever is known. */
async function answer (key, ms, load, { quick, fresh } = {}) {
  if (fresh) forget(key)
  if (!quick) return cached(key, ms, load)
  const { value, stale } = await glance(key, ms, load); return stale ? { ...value, stale: true } : value
}
export const listPrs = (gh, who, how) => answer(`${who}|list|`, 8000, () => loadList(gh, who), how)
export const loadPr = (gh, who, n, how) => answer(`${who}|pr|${n}|main`, 6000, () => loadOne(gh, who, n), how)

const notOurs = (e) => e.status === 404 || e.status === 422
/** The files as GitHub has them now, with the commit they belong to: their links name it. */
const rawFiles = (gh, who, n) => cached(`${who}|pr|${n}|raw`, 600000, async () => {
  const all = () => gh.all(`${REPO}/pulls/${n}/files`); const named = (list) => /\/blob\/([0-9a-f]{40})\//.exec(list.find((f) => f.status !== 'removed')?.blob_url ?? '')?.[1]
  const list = await all(); const head = named(list)
  if (head) return { head, list }
  // only deletions, so no link names the commit: ask first and list again, so that the list is never older than the commit it is filed under
  const before = (await live(gh, n)).headRefOid
  return { head: before, list: await all() }
})
/** Asked for as soon as somebody opens the PR, so that Code doesn't start waiting only then. */
export const aheadOfTime = (gh, who, n) => { if (!known(`${who}|pr|${n}|raw`)) for (const load of [rawFiles, viewedFiles]) load(gh, who, n).catch(() => {}) }

export async function loadFiles (gh, who, n, want) {
  let [pr, raw, viewed] = await Promise.all([loadPr(gh, who, n), rawFiles(gh, who, n), viewedFiles(gh, who, n)])
  if (raw.head !== pr.head) { forget(`${who}|pr|${n}|`); [pr, raw, viewed] = await Promise.all([loadPr(gh, who, n), rawFiles(gh, who, n), viewedFiles(gh, who, n)]) }
  if (raw.head !== pr.head || (want && want !== pr.head)) throw moved()
  const guide = R.readGuide(pr.sections.filter((s) => s.key === 'changes').map((s) => s.md).join('\n'), words)
  return R.inOrder(raw.list.map((f) => ({ ...slim(f), pile: R.pile(f.filename, config, guide), sensitive: R.isSensitive(f.filename, config), set: R.setAside(f.filename, config), viewed: viewed.get(f.filename) ?? 'UNVIEWED' })), guide)
}
const slim = (f) => ({ path: f.filename, old: f.previous_filename ?? null, status: f.status, add: f.additions, del: f.deletions, patch: f.patch ?? null, sha: f.sha })
const viewedFiles = (gh, who, n) => cached(`${who}|pr|${n}|viewed`, 60000, async () => {
  const out = new Map(); let after = null
  do {
    const d = await gh.query('query($owner:String!,$name:String!,$n:Int!,$after:String){repository(owner:$owner,name:$name){pullRequest(number:$n){files(first:100,after:$after){pageInfo{hasNextPage endCursor} nodes{path viewerViewedState}}}}}', { ...vars, n, after })
    const f = d.repository.pullRequest?.files; if (!f) break
    for (const x of f.nodes) out.set(x.path, x.viewerViewedState)
    after = f.pageInfo.hasNextPage ? f.pageInfo.endCursor : null
  } while (after)
  return out
})

/** A whole file as the PR leaves it, for opening the lines between two changes. */
export async function fileLines (gh, who, n, file) {
  const f = (await loadFiles(gh, who, n)).find((x) => x.path === file)
  if (!f || f.status === 'removed') throw new GitHubError(404, 'This file is not part of the change.', 'gone')
  const b = await source(gh, config.repo, f.sha)
  if (b.length > 3e6 || b.includes(0)) throw new GitHubError(413, 'This file is too big to open here.')
  return b.toString('utf8').replace(/\n$/, '').split('\n')
}

/** What changed between two commits of a PR, limited to its own files (a merge of main brings others). */
export async function since (gh, who, n, sha, to) {
  const pr = await loadPr(gh, who, n); const end = to ?? pr.head
  return cached(`${who}|pr|${n}|since|${sha}|${end}`, 600000, async () => {
    const [files, c] = await Promise.all([loadFiles(gh, who, n), gh.get(`${REPO}/compare/${sha}...${end}?per_page=100`).catch((e) => { throw notOurs(e) ? new GitHubError(404, 'GitHub no longer has that commit.', 'gone') : e })]); const own = new Set(files.map((f) => f.path))
    return { from: sha, to: end, rewritten: c.status === 'diverged', commits: c.commits.length, files: (c.files ?? []).filter((f) => own.has(f.filename)).map(slim) }
  })
}

/** The part of a failed job's log that says what went wrong. */
export const failure = (gh, who, job) => cached(`${who}|log|${job}`, 300000, async () => {
  const [r, notes] = await Promise.all([gh.get(`${REPO}/actions/jobs/${job}/logs`, { raw: true }).catch((e) => { throw e.code === 'gone' ? new GitHubError(404, 'GitHub keeps no log of this run.', 'gone') : e }), gh.get(`${REPO}/check-runs/${job}/annotations`).catch(() => [])])
  const lines = (await r.text()).split('\n').map((l) => l.replace(/^\uFEFF?\d{4}-\d\d-\d\dT[\d:.]+Z ?/, '').replace(/\x1b\[[0-9;]*[A-Za-z]/g, '').slice(0, 1000).trimEnd())
  return { lines: R.readLog(lines), causes: R.readCauses(lines), notes: notes.filter((a) => a.annotation_level === 'failure' && a.path !== '.github').map((a) => ({ path: a.path, line: a.start_line, text: a.message })) }
})

/** Asked again every minute, so that somebody taken out of the repo stops getting what is cached. When GitHub doesn't answer, the last answer stands. */
const lastAccess = new Map()
export const access = (gh, who) => cached(`${who}|access`, 60000, async () => {
  const [me, repo] = await Promise.all([gh.get('/user'), gh.get(REPO).catch((e) => { throw e.status === 404 ? new GitHubError(403, 'This GitHub account can’t open the repository this page is for.', 'access', { other: true }) : e })])
  const value = {
    login: me.login, avatar: me.avatar_url, push: Boolean(repo.permissions?.push), branch: config.branch ?? repo.default_branch ?? 'main', secret: repo.private !== false, parent: repo.parent?.full_name ?? null,
    // what is allowed is told only to people who may merge; for others nothing depends on it
    mergeMethod: config.mergeMethod ?? ['squash', 'merge', 'rebase'].find((m) => repo[{ squash: 'allow_squash_merge', merge: 'allow_merge_commit', rebase: 'allow_rebase_merge' }[m]] !== false) ?? 'squash'
  }
  lastAccess.set(who, value); return value
}).catch((e) => { if (['down', 'quota'].includes(e.code) && lastAccess.has(who)) return lastAccess.get(who); lastAccess.delete(who); throw e })

// ---- previews and deploys, from what GitHub knows about deployments. Vercel, Netlify, Cloudflare and most others report there.
const DEPLOYMENT = 'environment commitOid createdAt latestStatus{state environmentUrl logUrl createdAt}'
const PREVIEW = /preview|review|\bpr\b|pull[ -]?request|branch/i
const STATE = { SUCCESS: 'ready', ACTIVE: 'ready', FAILURE: 'failed', ERROR: 'failed', INACTIVE: 'gone' }
const build = (d) => ({ name: d.environment ?? '', sha: d.commitOid, state: STATE[d.latestStatus?.state] ?? 'building', url: web(d.latestStatus?.environmentUrl), log: web(d.latestStatus?.logUrl), from: d.createdAt, at: d.latestStatus?.createdAt ?? d.createdAt })
const optional = (load) => load.catch((e) => { if (['down', 'quota', 'login'].includes(e.code)) throw e; return null }) // a token without the right to see deployments only has no previews
/** Every deployment of this PR, the newest first. Asked for apart from the PR, so that a missing right costs only the preview. */
const previews = (gh, who, n) => config.preview.url || config.preview.bot ? [] : cached(`${who}|pr|${n}|main|previews`, 15000, async () => {
  const d = await optional(gh.query(`query($owner:String!,$name:String!,$n:Int!){repository(owner:$owner,name:$name){pullRequest(number:$n){builds:timelineItems(itemTypes:[DEPLOYED_EVENT],last:30){nodes{... on DeployedEvent{deployment{${DEPLOYMENT}}}}}}}}`, { ...vars, n }))
  return (d?.repository?.pullRequest?.builds.nodes ?? []).map((x) => x.deployment).filter(Boolean).map(build).filter((x) => x.state !== 'gone' && !/^prod/i.test(x.name)).sort((a, b) => b.from.localeCompare(a.from))
})
function previewOf (p, builds) {
  const none = { url: null, at: null, old: false, log: null, name: null, others: [] }; const url = config.preview.url?.replace('{n}', p.number) ?? null
  if (config.preview.bot) {
    const c = p.comments.nodes.findLast((x) => from(x, config.preview.bot)); if (!c) return null
    const state = /is ready/i.test(c.body) ? 'ready' : /failed|error/i.test(c.body) ? 'failed' : 'building'
    return { ...none, state, url, at: c.updatedAt, old: state === 'ready' && c.updatedAt < pushedAt(p), log: /\[[^\][]*logs?\]\((https?:[^)\s]+)\)/i.exec(c.body)?.[1] ?? null }
  }
  if (url) return { ...none, state: 'ready', url }
  // one line per app: its newest build, or the last one that opened when the newest did not
  const apps = [...new Set(builds.map((b) => b.name))].map((name) => builds.filter((b) => b.name === name)).map(([now, ...before]) => now.state === 'ready' || now.sha === p.headRefOid ? now : before.find((b) => b.state === 'ready') ?? now)
    .filter((b) => b.state !== 'ready' || b.url).sort((a, b) => ['ready', 'building', 'failed'].indexOf(a.state) - ['ready', 'building', 'failed'].indexOf(b.state) || a.name.localeCompare(b.name))
  const [b, ...rest] = apps; if (!b) return null
  const title = (x) => x.name.replace(/^preview\s*[–—:/-]?\s*/i, '') || null
  return { state: b.state, url: b.url, at: b.state === 'building' ? null : b.at, old: b.state === 'ready' && b.sha !== p.headRefOid, log: b.log === b.url ? null : b.log, name: title(b), others: rest.map((x) => ({ name: title(x) ?? 'Preview', url: x.url, state: x.state })) }
}
/** The newest deployments that are no previews, and the one environment to follow: the configured one, else production, else staging, else the newest. */
const lately = (gh, who) => cached(`${who}|deployments`, 20000, async () => {
  const d = await optional(gh.query(`query($owner:String!,$name:String!){repository(owner:$owner,name:$name){builds:deployments(first:60,orderBy:{field:CREATED_AT,direction:DESC}){nodes{${DEPLOYMENT}}}}}`, vars))
  const all = (d?.repository?.builds?.nodes ?? []).map(build).filter((x) => !PREVIEW.test(x.name)); const names = [...new Set(all.map((x) => x.name))]
  const name = config.live.environment ?? names.find((x) => /^prod/i.test(x)) ?? names.find((x) => /stag/i.test(x)) ?? names[0]
  return { name: name ?? null, list: all.filter((x) => x.name === name) }
})
/** What /api/me says: who asks, and which parts of the page have something to show. */
export async function about (gh, who, me) {
  const { login, avatar, push, branch, mergeMethod } = me; const { live } = config
  const seen = live.workflow || (live.url && live.name) ? null : await lately(gh, who).catch(() => null)
  const name = live.name ?? seen?.name ?? (live.url ? 'the app' : null); const url = live.url ?? seen?.list.find((x) => x.url && ['ready', 'gone'].includes(x.state))?.url ?? null
  return {
    login, avatar, push, repo: config.repo, branch, mergeMethod, issueUrl: config.issueUrl, live: name && url ? { name, url } : null, deploys: Boolean(live.workflow || live.environment || seen?.list.length),
    // in a public repository everybody can read, and test accounts are not for everybody
    settings: config.file?.split(/[\\/]/).at(-1) ?? null, afterMerge: config.afterMerge, accounts: push ? config.accounts : [], reviewer: reviewer && { name: reviewer.name, login: reviewer.login, check: reviewer.check, ask: Boolean(reviewer.label) }
  }
}

/** The branch is deployed one push at a time, and a waiting deploy is dropped when the next push comes. So the first deploy that contains the merge counts, not only its own. */
export async function deploy (gh, who, n) {
  const pr = await loadPr(gh, who, n); const { branch } = await access(gh, who); const none = { state: null, from: null, to: null, url: null, job: null, usual: null, name: config.live.name ?? null, site: config.live.url ?? null }
  if (!pr.mergeCommit || pr.base !== branch) return none
  return cached(`${who}|deploy|${pr.mergeCommit}`, 10000, () => (config.live.workflow ? byWorkflow : byEnvironment)(gh, who, pr, branch, none))
}
async function byEnvironment (gh, who, pr, branch, none) {
  const { name, list } = await lately(gh, who); if (!name) return none
  const took = list.filter((x) => x.state !== 'building').map((x) => minutes(x.from, x.at)).filter((m) => m >= 1); const usual = took.length > 2 ? Math.round(middle(took)) : null
  const is = (state, x) => ({ state, from: x.from, to: state === 'running' ? null : x.at, url: x.log ?? x.url, job: null, usual, name: config.live.name ?? name, site: config.live.url ?? x.url })
  const since = list.filter((x) => x.from >= pr.merged).reverse(); let last = null
  for (const x of since.slice(0, 12)) if (await contains(gh, who, x.sha, pr.mergeCommit)) { if (['ready', 'gone'].includes(x.state)) return is('done', x); last = x }
  if (last) return is(last.state === 'building' ? 'running' : 'failed', last)
  return Date.now() - Date.parse(pr.merged) < 6e5 ? { ...none, state: 'waiting', from: pr.merged, usual, name: config.live.name ?? name } : none
}
async function byWorkflow (gh, who, pr, branch, none) {
  const RUNS = `${REPO}/actions/workflows/${config.live.workflow}/runs?branch=${encodeURIComponent(branch)}&event=push`
  const start = Date.parse(pr.merged); const day = `${new Date(start - 6e4).toISOString().slice(0, 19)}Z..${new Date(start + 864e5).toISOString().slice(0, 19)}Z`
  const [now, past] = await Promise.all([
    gh.get(`${RUNS}&per_page=100&created=${encodeURIComponent(day)}`),
    cached(`${who}|deploys`, 3600000, () => gh.get(`${RUNS}&per_page=12&status=success`))
  ])
  const took = past.workflow_runs.map((r) => minutes(r.created_at, r.updated_at)); const usual = took.length ? Math.round(middle(took)) : null
  const runs = []
  for (const r of [...now.workflow_runs].filter((x) => x.conclusion !== 'skipped').sort((a, b) => a.created_at.localeCompare(b.created_at))) if (await contains(gh, who, r.head_sha, pr.mergeCommit)) { runs.push(r); if (r.conclusion === 'success') break }
  const is = (state, r, job = null) => ({ ...none, state, from: r.run_started_at ?? r.created_at, to: r.status === 'completed' ? r.updated_at : null, url: web(r.html_url), job, usual })
  const good = runs.find((r) => r.conclusion === 'success'); if (good) return is('done', good)
  const going = runs.find((r) => r.status === 'in_progress'); if (going) return is('running', going)
  const next = runs.find((r) => r.status !== 'completed'); if (next) return is('waiting', next)
  const bad = runs.findLast((r) => r.conclusion !== 'cancelled') ?? runs.at(-1)
  if (bad) return is('failed', bad, await gh.get(`${REPO}/actions/runs/${bad.id}/jobs?per_page=50`).then((j) => j.jobs.find((x) => x.conclusion === 'failure')?.id ?? null, () => null))
  return Date.now() - start < 6e5 ? { ...none, state: 'waiting', from: pr.merged, usual } : none
}
const contains = async (gh, who, run, merge) => run === merge || cached(`${who}|contains|${merge}|${run}`, 864e5, () => gh.get(`${REPO}/compare/${merge}...${run}?per_page=1`).then((c) => ['ahead', 'identical'].includes(c.status), (e) => { if (notOurs(e)) return false; throw e }))

// ---- everything that changes something on GitHub
const moved = () => new GitHubError(409, 'The branch was modified: something was pushed after you opened this page. Nothing was sent. Look at the new commits first.', 'moved')
const live = async (gh, n) => {
  const d = await gh.query(`query($owner:String!,$name:String!,$n:Int!){repository(owner:$owner,name:$name){now:pullRequest(number:$n){id number title state isDraft headRefOid baseRefName mergedBy{login} mergeCommit{oid}}}}`, { ...vars, n })
  if (!d.repository.now) throw new GitHubError(404, `There is no pull request #${n}.`, 'gone')
  return d.repository.now
}
const already = (p) => new GitHubError(409, `${p.mergedBy?.login ?? 'Somebody'} has merged this already.`, 'merged')
/** What GitHub itself would write into the commit of the merge, following the settings of the repository. Null when it doesn't say: then it writes it as always, without the link. */
const textOf = (gh, n, method) => gh.query('query($owner:String!,$name:String!,$n:Int!,$how:PullRequestMergeMethod!){repository(owner:$owner,name:$name){pullRequest(number:$n){viewerMergeBodyText(mergeType:$how)}}}', { ...vars, n, how: method.toUpperCase() })
  .then((d) => d.repository.pullRequest?.viewerMergeBodyText ?? null, () => null)
/** The address of the page as the last line. Trailers such as Co-authored-by only count in the last paragraph, so it joins them there. */
export function signed (text, link) {
  const body = text.replaceAll('\r\n', '\n').trimEnd(); if (!body) return `Review: ${link}`
  const trailers = body.slice(body.lastIndexOf('\n\n') + 1).trim().split('\n').every((l) => /^[\w-]+: \S/.test(l))
  return `${body}${trailers ? '\n' : '\n\n'}Review: ${link}`
}
/** The pull request that brought a commit in, by the commit's id or its first letters. */
export const pullOf = (gh, who, commit) => cached(`${who}|commit|${commit}`, 60000, async () => {
  const list = await gh.get(`${REPO}/commits/${commit}/pulls`).catch((e) => { if ([404, 422].includes(e.status)) return []; throw e })
  const p = list.find((x) => x.merge_commit_sha?.startsWith(commit)) ?? list.find((x) => x.merged_at) ?? list[0]
  if (!p) throw new GitHubError(404, `No pull request brought in the commit ${commit.slice(0, 8)}.`, 'gone')
  return { n: p.number }
})
/** Refuses unless GitHub still has the commit that was on the screen. */
async function same (gh, n, head, base) {
  const now = await live(gh, n)
  if (now.state === 'MERGED') throw already(now)
  if (now.state === 'CLOSED') throw new GitHubError(409, 'This pull request is closed.', 'rules')
  if (now.headRefOid !== head) throw moved()
  if (base !== undefined && now.baseRefName !== base) throw new GitHubError(409, `This now goes into ${now.baseRefName}, not ${base}. Nothing was sent. Look again.`, 'moved')
}

export const act = {
  async review (gh, n, { event, body, notes, head, asked }, { who }) {
    if (!['COMMENT', 'APPROVE', 'REQUEST_CHANGES'].includes(event)) throw new GitHubError(400, 'Choose comment, approve or request changes.')
    const list = notes ?? []; const wants = event === 'REQUEST_CHANGES' || (event === 'COMMENT' && asked === true); let text = R.unmark(typeof body === 'string' ? body : '').trim()
    if (!Array.isArray(list) || list.some((c) => !c || typeof c.path !== 'string' || !(Number(c.line) > 0) || typeof c.body !== 'string' || !c.body.trim())) throw new GitHubError(400, 'A note has no text or no line.')
    if (event !== 'APPROVE' && !text && !list.length) throw new GitHubError(400, wants ? 'Say what should change.' : 'Write something first.')
    if (wants && !text) text = 'See the notes.'
    const at = sha(head)
    if (event !== 'COMMENT' || wants) await same(gh, n, at) // GitHub itself would take an approval for an older commit
    const comments = list.map((c) => ({ path: c.path, body: R.mark(c.body), line: Number(c.line), side: side(c), ...(c.start && Number(c.start) < Number(c.line) ? { start_line: Number(c.start), start_side: side(c) } : {}) }))
    try { return await gh.write('POST', `${REPO}/pulls/${n}/reviews`, { commit_id: at, event, ...(text ? { body: R.mark(text, wants) } : {}), comments }) } catch (e) {
      if (e.status !== 422) throw e
      if (/pending review/i.test(e.message)) throw new GitHubError(422, 'You have an unfinished review on GitHub. Send or delete it there first.', 'rules')
      const bad = await outside(gh, who, n, at, list)
      throw new GitHubError(422, bad ? `The note on ${bad.path.split('/').at(-1)}, line ${bad.line}, is outside the change, so GitHub took none of it.` : `GitHub refused the review: ${e.message}`, 'rules')
    }
  },
  comment: (gh, n, { body }) => gh.write('POST', `${REPO}/issues/${n}/comments`, { body: said(body) }),
  reply: (gh, n, { to, body }) => gh.write('POST', `${REPO}/pulls/${n}/comments/${id(to)}/replies`, { body: said(body) }),
  async edit (gh, n, { kind, id: which, body }, { me }) { const text = said(body); return gh.write('PATCH', await ours(gh, n, kind, which, me), { body: text }) },
  async remove (gh, n, { kind, id: which }, { me }) { return gh.write('DELETE', await ours(gh, n, kind, which, me)) },
  resolve: (gh, n, { thread, on }) => gh.mutate(`mutation($id:ID!){${on ? 'resolveReviewThread' : 'unresolveReviewThread'}(input:{threadId:$id}){thread{id}}}`, { id: String(thread) }),
  viewed: async (gh, n, { path, on, pr }) => gh.mutate(`mutation($id:ID!,$path:String!){${on ? 'markFileAsViewed' : 'unmarkFileAsViewed'}(input:{pullRequestId:$id,path:$path}){pullRequest{id}}}`, { id: pr, path: String(path) }),
  async merge (gh, n, { head, title, base }, { who, me, link }) {
    const at = sha(head); const line = need(title); const rebase = me.mergeMethod === 'rebase'
    const [text] = await Promise.all([link && !rebase ? textOf(gh, n, me.mergeMethod) : null, same(gh, n, at, base)])
    // `sha` makes GitHub refuse as well, when something is pushed in the moment between
    try { return await gh.write('PUT', `${REPO}/pulls/${n}/merge`, { merge_method: me.mergeMethod, sha: at, ...(rebase ? {} : { commit_title: line }), ...(text === null ? {} : { commit_message: signed(text, link) }) }) } catch (e) {
      if (e.status === 409) throw moved()
      const lost = e.code === 'down'; if (!lost && ![405, 422].includes(e.status)) throw e
      const now = await live(gh, n).catch(() => null)
      if (now?.state === 'MERGED') { if (lost && now.headRefOid === at) return { merged: true }; throw already(now) }
      if (lost) throw new GitHubError(502, now ? 'GitHub did not answer, and this is not merged so far. Wait a moment and look again.' : 'GitHub did not answer, so it is not known whether this was merged. Look again in a moment.', 'down')
      const why = await loadPr(gh, who, n, { fresh: true }).then((p) => p.state.stop.find((s) => s.hard)?.say, () => null)
      throw new GitHubError(e.status, `GitHub refuses the merge: ${why ?? e.message}`, 'rules')
    }
  },
  /** Opens a pull request that takes the merge back. It does not merge it. */
  async revert (gh, n) {
    const [now, d] = await Promise.all([live(gh, n), gh.query(`query($owner:String!,$name:String!){repository(owner:$owner,name:$name){back:pullRequests(states:OPEN,first:50,orderBy:{field:CREATED_AT,direction:DESC}){nodes{number headRefName}}}}`, vars)])
    if (now.state !== 'MERGED') throw new GitHubError(409, 'Only a merged pull request can be undone.', 'rules')
    const had = d.repository.back.nodes.find((p) => p.headRefName.startsWith(`revert-${n}-`)); if (had) return { n: had.number }
    const r = await gh.mutate('mutation($id:ID!,$body:String!){revertPullRequest(input:{pullRequestId:$id,body:$body}){revertPullRequest{number}}}', { id: now.id, body: R.mark(`Undoes #${n}, "${now.title}".`) })
      .catch((e) => { throw e.status === 422 ? new GitHubError(422, 'GitHub can’t undo this one by itself, probably because later changes touch the same lines.', 'rules') : e })
    return { n: r.revertPullRequest?.revertPullRequest?.number ?? null }
  },
  /** The workflow starts when the label is put on, so one that is still there has to go first. */
  async again (gh, n) {
    if (!reviewer?.label) throw new GitHubError(404, 'No review bot is set up here.')
    const now = await live(gh, n)
    if (now.state !== 'OPEN' || now.isDraft) throw new GitHubError(409, now.isDraft ? `${reviewer.name} does not review drafts. Mark it as ready first.` : 'This pull request is no longer open.', 'rules')
    await gh.write('DELETE', `${REPO}/issues/${n}/labels/${encodeURIComponent(reviewer.label)}`).catch((e) => { if (e.status !== 404) throw e })
    return gh.write('POST', `${REPO}/issues/${n}/labels`, { labels: [reviewer.label] })
  },
  update: (gh, n, { head }) => gh.write('PUT', `${REPO}/pulls/${n}/update-branch`, { expected_head_sha: sha(head) }).catch((e) => {
    if (e.status !== 422) throw e
    throw /expected.head|head.sha/i.test(e.message) ? moved() : new GitHubError(422, /conflict/i.test(e.message) ? 'Both branches changed the same lines. Somebody has to sort that out in the code.' : e.message, 'rules')
  }),
  rerun: (gh, n, { run }) => gh.write('POST', `${REPO}/actions/runs/${id(run)}/rerun-failed-jobs`),
  close: (gh, n, { on }) => gh.write('PATCH', `${REPO}/pulls/${n}`, { state: on ? 'closed' : 'open' }),
  draft: (gh, n, { on, pr }) => gh.mutate(`mutation($id:ID!){${on ? 'convertPullRequestToDraft' : 'markPullRequestReadyForReview'}(input:{pullRequestId:$id}){pullRequest{id}}}`, { id: pr })
}
const side = (c) => c.side === 'LEFT' ? 'LEFT' : 'RIGHT'
const need = (s) => { if (typeof s !== 'string' || !s.trim()) throw new GitHubError(400, 'Write something first.'); return s }
const said = (s) => { need(R.unmark(typeof s === 'string' ? s : '')); return R.mark(s) }
const id = (x) => { if (!/^\d+$/.test(String(x))) throw new GitHubError(400, 'Not an id.'); return String(x) }
const sha = (x) => { if (!/^[0-9a-f]{40}$/.test(String(x))) throw new GitHubError(400, 'Not a commit.'); return x }

/** The address of a comment, but only of one that was written through this page, on this PR, by the account that asks. Read from GitHub, never taken from the page. */
async function ours (gh, n, kind, which, me) {
  if (!['comment', 'line'].includes(kind)) throw new GitHubError(400, 'Not a comment.')
  const url = `${REPO}/${kind === 'line' ? 'pulls' : 'issues'}/comments/${id(which)}`; const c = await gh.get(url)
  const on = kind === 'line' ? c.pull_request_url?.endsWith(`${REPO}/pulls/${n}`) : c.issue_url?.endsWith(`${REPO}/issues/${n}`)
  if (!on || c.user?.type === 'Bot' || c.user?.login !== me.login || !R.isMarked(c.body)) throw new GitHubError(403, 'Only comments you wrote on this page can be changed here.', 'access')
  return url
}
/** The first note that stands on a line the change doesn't show. */
async function outside (gh, who, n, head, notes) {
  const files = await loadFiles(gh, who, n, head).catch(() => null); if (!files) return null
  return notes.find((c) => {
    const hunks = [...(files.find((f) => f.path === c.path)?.patch ?? '').matchAll(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/gm)].map((h) => side(c) === 'LEFT' ? [Number(h[1]), Number(h[2] ?? 1)] : [Number(h[3]), Number(h[4] ?? 1)])
    return !hunks.some(([from, count]) => c.line >= from && c.line < from + count)
  }) ?? null
}
export const nodeId = (gh, who, n) => cached(`${who}|node|${n}`, 3600000, async () => (await live(gh, n)).id)
