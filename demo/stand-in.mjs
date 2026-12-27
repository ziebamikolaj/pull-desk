// A small stand-in for GitHub: one repository, and a list of everything that was asked to change. `--demo` runs on it, and so do the tests.
//
// It gets a world: { repo, viewer, bots, prs(), files(n), sources, logs, tree, attachments, info, required, …hooks }. See world.mjs for one.
// What is written stays in memory, laid over the world, and is gone when the process ends. On `state` a test can switch on:
//   more[n]                     any fields to lay over a PR, as GitHub would send them
//   lose: true                  writes arrive, but the answer gets lost
//   refuse: { status, message } every write is refused until this is null again
//   said: [{ n, to, by, body }] what somebody else wrote meanwhile: `to` a thread id, or null for the conversation. n is 1 when left out
//   slow: ms                    writes take that long
//   files[n]                    the files of a PR instead of its own
//   gone: true                  the account was taken out of the repo
//   pulls[n]                    'open' | 'closed' as GET /pulls/n says it
//   down: true, quota: true     GitHub is not there; the hourly limit is used up
import http from 'node:http'
import crypto from 'node:crypto'

export const sha = (b) => crypto.createHash('sha1').update(b).digest('hex')
export const at = (hours) => new Date(Date.now() - hours * 36e5).toISOString().slice(0, 19) + 'Z'
/** A commit id for the k-th commit of a PR. */
export const commit = (n, k = 0) => (n.toString(16).padStart(4, '0') + k).repeat(8)
const now = () => at(0)
const strip = (x) => typeof x === 'string' ? x.replace(/\s*<!-- (?:written-in-pull-desk|pull-desk:asked) -->/g, '') : Array.isArray(x) ? x.map(strip) : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, strip(v)])) : x
const CLEAN = () => ({ more: {}, lose: false, refuse: null, said: [], slow: 0, down: false, quota: false, files: {}, gone: false, pulls: {} })

export async function standIn (world) {
  const { repo, viewer, bots = [], sources = {}, logs = {}, tree = {}, attachments = {}, info = {}, required = [] } = world; const link = `https://github.com/${repo}`
  const user = (login) => ({ __typename: bots.includes(login) ? 'Bot' : 'User', login, avatarUrl: null })
  const state = {}; const writes = []; const raw = []; const added = {}; const edited = new Map(); const settled = new Map(); const seen = new Map(); let ids = 9000
  const files = new Map([...Object.values(tree), ...Object.values(sources).map((x) => Buffer.from(x))].map((b) => [sha(b), b]))
  const clean = () => { Object.assign(state, CLEAN(), world.state?.()); Object.assign(added, { prs: [], comments: [], reviews: [], threads: [], replies: [] }); for (const x of [edited, settled, seen]) x.clear(); writes.length = raw.length = 0 }
  clean()

  function read (n) {
    const base = [...world.prs(state), ...added.prs].find((p) => p.number === n); if (!base) return null
    const p = structuredClone({ ...base, ...state.more[n] }); const of = (list) => list.filter((x) => x.n === n).map((x) => structuredClone(x.it))
    const lay = (c) => { const e = edited.get(c.databaseId); return e === null ? [] : [e ? { ...c, body: e, updatedAt: now() } : c] }
    p.comments.nodes = [...p.comments.nodes, ...of(added.comments)].flatMap(lay); p.reviews.nodes.push(...of(added.reviews)); p.reviewThreads.nodes.push(...of(added.threads))
    const meanwhile = (to) => state.said.flatMap((x, i) => (x.n ?? 1) === n && (x.to ?? null) === to ? [{ id: 'S' + i, databaseId: 8000 + i, author: user(x.by), body: x.body, createdAt: x.at ??= now(), updatedAt: x.at, url: link, diffHunk: '', state: 'SUBMITTED' }] : [])
    p.comments.nodes.push(...meanwhile(null))
    for (const t of p.reviewThreads.nodes) {
      t.comments.nodes.push(...meanwhile(t.id)); for (const r of added.replies) if (t.comments.nodes.some((c) => c.databaseId === r.to)) t.comments.nodes.push(r.it)
      t.comments.nodes = t.comments.nodes.flatMap(lay); if (settled.has(t.id)) { t.isResolved = settled.get(t.id); t.resolvedBy = t.isResolved ? user(viewer) : null }
    }
    return p
  }
  const all = () => [...world.prs(state), ...added.prs].map((p) => read(p.number))
  const filesOf = (n) => (state.files[n] ?? added.prs.find((p) => p.number === n)?.changed ?? world.files(n)).map((f) => ({ sha: sha(sources[f.filename] ?? f.filename), blob_url: `${link}/blob/${read(n)?.headRefOid}/${f.filename}`, ...f }))
  const say = (body, more) => { const id = ids++; return { id: 'N' + id, databaseId: id, author: user(viewer), body, createdAt: now(), updatedAt: now(), url: link, ...more } }
  const comment = (id) => { for (const p of all()) { for (const c of p.comments.nodes) if (c.databaseId === id) return { n: p.number, c, kind: 'issues' }; for (const t of p.reviewThreads.nodes) for (const c of t.comments.nodes) if (c.databaseId === id) return { n: p.number, c, kind: 'pulls' } } }
  const lay = (n, o) => { state.more[n] = { ...state.more[n], ...o } }

  /** Does what a write asks for. Returns [answer, status]. */
  function write (method, p, b) {
    const n = Number(/^\/(?:pulls|issues)\/(\d+)/.exec(p)?.[1]); let m
    if (p.endsWith('/merge')) {
      const q = read(n); if (b.sha !== (world.head?.(n, state) ?? q.headRefOid)) return [{ message: 'Head branch was modified. Review and try the merge again.' }, 409]
      if (q.mergeStateStatus === 'BLOCKED' || q.mergeable === 'CONFLICTING') return [{ message: 'Pull Request is not mergeable' }, 405]
      if (!world.merged?.(n, state)) lay(n, { state: 'MERGED', mergedAt: now(), mergedBy: user(viewer), mergeCommit: { oid: commit(n, 9) } })
      return [{ merged: true }]
    }
    if (p.endsWith('/reviews')) {
      const id = ids++; const kind = { APPROVE: 'APPROVED', REQUEST_CHANGES: 'CHANGES_REQUESTED', COMMENT: 'COMMENTED' }[b.event]; const list = filesOf(n)
      if (b.event !== 'COMMENT' && read(n).viewerDidAuthor) return [{ message: 'Unprocessable Entity', errors: ['Can not approve your own pull request'] }, 422]
      if (b.comments.some((c) => !list.some((f) => f.filename === c.path))) return [{ message: 'Unprocessable Entity', errors: ['Path could not be resolved'] }, 422]
      added.reviews.push({ n, it: { id: 'RV' + id, author: user(viewer), body: b.body ?? '', state: kind, submittedAt: now(), url: link, commit: { oid: b.commit_id } } })
      for (const c of b.comments) added.threads.push({ n, it: { id: 'TH_' + ids++, isResolved: false, isOutdated: false, resolvedBy: null, path: c.path, line: c.line, startLine: c.start_line ?? null, originalLine: c.line, originalStartLine: c.start_line ?? null, diffSide: c.side, comments: { nodes: [say(c.body, { diffHunk: list.find((f) => f.filename === c.path).patch.split('\n').slice(0, 9).join('\n'), state: 'SUBMITTED' })] } } })
      return [{ id }]
    }
    if ((m = /\/comments\/(\d+)\/replies$/.exec(p))) { const it = say(b.body, { diffHunk: '', state: 'SUBMITTED' }); added.replies.push({ to: Number(m[1]), it }); return [{ id: it.databaseId }, 201] }
    if (/^\/issues\/\d+\/comments$/.test(p)) { const it = say(b.body); added.comments.push({ n, it }); return [{ id: it.databaseId }, 201] }
    if ((m = /^\/(?:issues|pulls)\/comments\/(\d+)$/.exec(p))) { edited.set(Number(m[1]), method === 'DELETE' ? null : b.body); return [{ id: Number(m[1]) }] }
    if (method === 'DELETE' && /\/labels\//.test(p)) return [{ message: 'Label does not exist' }, 404]
    if (/\/labels$/.test(p)) world.labelled?.(n, state, added, read(n))
    if (p.endsWith('/update-branch')) { if (b.expected_head_sha !== read(n).headRefOid) return [{ message: 'expected head sha didn’t match current head ref.' }, 422]; if (read(n).mergeable === 'CONFLICTING') return [{ message: 'merge conflict between base and head' }, 422]; world.updated?.(n, lay, read(n)) }
    if ((m = /^\/actions\/runs\/(\d+)\/rerun-failed-jobs$/.exec(p))) world.rerun?.(Number(m[1]), lay, all())
    if (method === 'PATCH' && /^\/pulls\/\d+$/.test(p)) lay(n, { state: b.state === 'closed' ? 'CLOSED' : 'OPEN' })
    return [{ id: 1 }]
  }
  function mutate (query, v) {
    const what = /\{(\w+)\(/.exec(query)[1]; const of = () => all().find((p) => p.id === v.id)
    if (what === 'resolveReviewThread' || what === 'unresolveReviewThread') { const on = what[0] === 'r'; if (!world.settled?.(v.id, on, state)) settled.set(v.id, on) }
    if (/FileAsViewed$/.test(what)) seen.set(v.id + v.path, what[0] === 'm' ? 'VIEWED' : 'UNVIEWED')
    if (what === 'convertPullRequestToDraft') lay(of().number, { isDraft: true }); if (what === 'markPullRequestReadyForReview') lay(of().number, { isDraft: false, mergeStateStatus: 'CLEAN' })
    if (what === 'revertPullRequest') { const number = world.revert?.(of(), v.body, added, filesOf(of().number)) ?? 99; return { data: { revertPullRequest: { revertPullRequest: { number } } } } }
    return { data: {} }
  }

  const server = http.createServer(async (req, res) => {
    let body = ''; for await (const c of req) body += c; const b = body ? JSON.parse(body) : null; const [url, query] = req.url.split('?'); const q = new URLSearchParams(query)
    const json = (o, s = 200, h = {}) => { res.writeHead(s, { 'content-type': 'application/json', ...h }); res.end(s === 204 ? undefined : JSON.stringify(o)) }; const none = () => json({ message: 'Not Found' }, 404); const bytes = (x) => { res.writeHead(200, { 'content-length': x.length }); res.end(x) }
    if (url === '/login/access_token') return json(b.code === 'good' ? { access_token: 'tok-hosted' } : { error: 'bad' })
    if (world.web?.(url, req, res)) return
    if (url.startsWith('/user-attachments/')) return attachments[url.split('/').at(-1)] ? bytes(attachments[url.split('/').at(-1)]) : none()
    if (state.down) return json({ message: 'Bad gateway' }, 502)
    if (state.quota) return json({ message: 'API rate limit exceeded for user ID 1.' }, 403, { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(Math.floor(Date.parse('2026-12-24T14:20:00Z') / 1000)) })
    if (!/^Bearer tok-/.test(req.headers.authorization ?? '')) return json({ message: 'Bad credentials' }, 401)
    const outsider = state.gone || req.headers.authorization === 'Bearer tok-stranger'
    if (url === '/user') return json({ login: viewer, avatar_url: null }); if (outsider || (url !== '/graphql' && !`${url}/`.startsWith(`/repos/${repo}/`))) return none()
    const p = url.replace(`/repos/${repo}`, ''); const changes = url === '/graphql' ? /^\s*mutation/.test(b.query) : req.method !== 'GET'
    if (changes) {
      if (state.slow) await new Promise((resolve) => setTimeout(resolve, state.slow))
      const it = url === '/graphql' ? { mutation: /\{(\w+)\(/.exec(b.query)[1], ...b.variables } : { method: req.method, path: p, ...b }
      if (state.refuse) { const { status, message } = state.refuse; return json({ message }, status) }
      raw.push(it); writes.push(strip(it)); const [answer, status] = url === '/graphql' ? [mutate(b.query, b.variables)] : write(req.method, p, b)
      return state.lose ? req.socket.destroy() : json(answer, status)
    }
    if (url === '/graphql') {
      const answer = (o) => json({ data: { viewer: { login: viewer }, repository: o } }); const v = b.variables; const Q = b.query
      if (/builds:timelineItems/.test(Q)) return world.noDeployments ? json({ data: null, errors: [{ type: 'FORBIDDEN', message: 'Resource not accessible by personal access token' }] }) : answer({ pullRequest: { builds: { nodes: (world.previews?.(v.n, state) ?? []).map((deployment) => ({ deployment })) } } })
      if (/builds:deployments/.test(Q)) return answer({ builds: { nodes: world.deployments?.(all(), state) ?? [] } })
      if (/viewerViewedState/.test(Q)) return answer(!read(v.n) ? { pullRequest: null } : { pullRequest: { files: { pageInfo: { hasNextPage: false }, nodes: filesOf(v.n).map((f) => ({ path: f.filename, viewerViewedState: seen.get(read(v.n).id + f.filename) ?? f.viewed ?? 'UNVIEWED' })) } } })
      if (/nodes\(ids:\$ids\)\{\.\.\. on PullRequest\{/.test(Q)) { if (world.batch && !world.batch(v.ids)) { res.writeHead(502); return res.end() } const by = new Map(all().map((x) => [x.id, x])); return json({ data: { nodes: v.ids.map((id) => by.get(id) ?? null) } }) }
      if (/nodes\(ids/.test(Q)) { const by = new Map(all().flatMap((x) => x.reviewThreads.nodes).map((t) => [t.id, t])); return json({ data: { nodes: v.ids.map((id) => { const t = by.get(id); return t ? { id, first: { nodes: t.comments.nodes.slice(0, 1) }, last: { nodes: t.comments.nodes.slice(-1) } } : null }) } }) }
      if (/open:pullRequests/.test(Q)) { const list = all(); const open = list.filter((x) => x.state === 'OPEN'); return answer({ open: { totalCount: open.length, nodes: open }, done: { nodes: list.filter((x) => x.state === 'MERGED') } }) }
      if (/usual:pullRequests/.test(Q)) return answer({ usual: { nodes: (world.usual?.() ?? all().filter((x) => x.state === 'MERGED').map((x) => x.number)).map(read) } })
      if (/back:pullRequests/.test(Q)) return answer({ back: { nodes: all().filter((x) => x.state === 'OPEN') } })
      const it = read(v.n); if (!it) return json({ data: { repository: { pullRequest: null } }, errors: [{ type: 'NOT_FOUND', message: `Could not resolve to a PullRequest with the number of ${v.n}.` }] })
      if (/viewerMergeBodyText/.test(Q)) return answer({ pullRequest: { viewerMergeBodyText: it.mergeBody ?? '' } })
      return answer(/now:pullRequest/.test(Q) ? { now: it } : { pullRequest: it })
    }
    let m; const n = Number(/^\/pulls\/(\d+)\//.exec(p)?.[1])
    if (p === '') return json({ full_name: repo, private: true, default_branch: 'main', permissions: { push: true }, allow_squash_merge: true, allow_merge_commit: true, allow_rebase_merge: true, ...info })
    if ((m = /^\/pulls\/(\d+)$/.exec(p))) { const is = read(Number(m[1]))?.state; const s = state.pulls[m[1]] ?? (is && (is === 'OPEN' ? 'open' : 'closed')); return s ? json({ state: s }) : none() }
    if (p.startsWith('/git/trees/')) return json({ tree: Object.entries(tree).map(([f, x]) => ({ type: 'blob', path: f, sha: sha(x) })) })
    if (p.startsWith('/rules/branches/')) return json(required.length ? [{ type: 'required_status_checks', parameters: { required_status_checks: required.map((context) => ({ context })) } }] : [])
    if (p.startsWith('/git/blobs/')) { const x = files.get(p.split('/').at(-1)); return x ? bytes(x) : none() }
    if ((m = /^\/contents\/(.+)$/.exec(p))) { const x = world.contents?.(q.get('ref'), decodeURIComponent(m[1])); return x ? bytes(x) : none() }
    if (/^\/pulls\/\d+\/files$/.test(p)) return read(n) ? json(filesOf(n)) : none()
    if ((m = /^\/(?:issues|pulls)\/comments\/(\d+)$/.exec(p))) { const c = comment(Number(m[1])); return c && p.startsWith('/' + c.kind) ? json({ id: Number(m[1]), body: c.c.body, user: { login: c.c.author.login, type: c.c.author.__typename }, [c.kind === 'issues' ? 'issue_url' : 'pull_request_url']: `https://api.github.com/repos/${repo}/${c.kind}/${c.n}` }) : none() }
    if ((m = /^\/commits\/([0-9a-f]{7,40})\/pulls$/.exec(p))) return json(all().filter((x) => x.mergeCommit?.oid.startsWith(m[1])).map((x) => ({ number: x.number, merged_at: x.mergedAt, merge_commit_sha: x.mergeCommit.oid })))
    if (p.startsWith('/compare/')) return json(world.compare(p, filesOf, all))
    if ((m = /\/jobs\/(\d+)\/logs$/.exec(p))) { const l = logs[m[1]] ?? logs.other; if (!l) return none(); res.writeHead(200); return res.end(l.split('\n').map((x) => `2026-12-24T10:00:00.0000000Z ${x}`).join('\n')) }
    if (/\/annotations$/.test(p)) return json([])
    const more = world.get?.(p, q, state); if (more) return json(more)
    none()
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const url = `http://127.0.0.1:${server.address().port}`; if ('origin' in world) world.origin = url
  return { url, writes, raw, state, reset: clean, close: () => server.close() }
}
