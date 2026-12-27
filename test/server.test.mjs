import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fake, HEAD } from './fake.mjs'
import { start } from './start.mjs'
let gh, me, hosted, dry
const URL_ = 'https://review.example.com'
before(async () => { gh = await fake(); [me, hosted, dry] = await Promise.all([start(gh), start(gh, { PULL_DESK_OAUTH_ID: 'id', PULL_DESK_OAUTH_SECRET: 's', PULL_DESK_URL: URL_, PULL_DESK_KEY: 'k'.repeat(32), BIND: '127.0.0.1' }), start(gh, { PULL_DESK_DRY: '1' })]) })
after(() => { me.stop(); hosted.stop(); dry.stop(); gh.close() })
/** fetch() can't set Host, so requests to the hosted copy go through http */
const ask = (port, path, { method = 'GET', headers = {}, body } = {}) => new Promise((resolve, reject) => { const r = http.request({ host: '127.0.0.1', port, path, method, headers }, async (res) => { let b = ''; for await (const c of res) b += c; resolve({ status: res.statusCode, headers: res.headers, body: b }) }); r.on('error', reject); r.end(body) })
const H = { host: 'review.example.com' }

test('another site or another address gets nothing', async () => {
  assert.equal((await ask(me.port, '/api/prs', { headers: { host: 'evil.example' } })).status, 421)
  const send = (headers) => ask(me.port, '/api/pr/1/comment', { method: 'POST', headers: { host: `localhost:${me.port}`, ...headers }, body: '{"body":"x"}' })
  assert.equal((await send({ origin: 'https://evil.example', 'x-pull-desk': '1' })).status, 403); assert.equal((await send({ origin: me.base })).status, 403); assert.equal((await send({ 'x-pull-desk': '1' })).status, 403)
  assert.equal(gh.writes.length, 0)
  // reading too: the answer stays closed to it anyway, but asking would show that this runs here and use up the limit
  const read = (path, site) => ask(me.port, path, { headers: { host: `localhost:${me.port}`, ...(site ? { 'sec-fetch-site': site } : {}) } })
  for (const path of ['/api/me', '/api/prs?fresh', `/img/${'a'.repeat(40)}.png`, '/pic?u=x', '/attach/00000000-0000-4000-8000-000000000001']) for (const site of ['cross-site', 'same-site']) assert.equal((await read(path, site)).status, 403, path)
  for (const site of ['same-origin', 'none', null]) { const r = await read('/api/me', site); assert.deepEqual([r.status, r.headers['cross-origin-resource-policy']], [200, 'same-origin']) } assert.equal((await read('/1', 'cross-site')).status, 200) // a link from elsewhere still opens the page
})
test('code is passed on and never written to the disk, pictures are', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pull-desk-')); const s = await start(gh, { PULL_DESK_CACHE: dir })
  try {
    const at = (p) => fetch(s.base + p); const r = await at('/api/pr/1/lines?path=src/sum.ts'); assert.equal(r.status, 200); assert.ok((await r.json()).length > 50)
    const file = (await (await at('/api/pr/1/files')).json()).find((f) => f.path === 'src/sum.ts'); assert.equal((await at(`/img/${file.sha}.png`)).status, 415); assert.deepEqual(fs.readdirSync(dir), [])
    const { shots } = await (await at('/api/pr/1')).json(); assert.equal((await at(shots[0].sizes[0].before)).status, 200); assert.equal(fs.readdirSync(dir).length, 1)
  } finally { s.stop(); fs.rmSync(dir, { recursive: true, force: true }) }
})
const NEW = 'c'.repeat(40); const MARK = '<!-- written-in-pull-desk -->'
const get = async (path, from = me) => { const r = await fetch(from.base + path); return { status: r.status, ...await r.json() } }
const post = async (path, b = {}, from = me) => { const r = await fetch(`${from.base}/api/pr/${path}`, { method: 'POST', headers: { origin: from.base, 'x-pull-desk': '1' }, body: JSON.stringify(b) }); return { status: r.status, ...await r.json() } }
const reset = () => gh.reset()
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

test('merge and approve carry the commit that was on the screen, or nothing is sent', async () => {
  reset(); gh.state.head = NEW
  for (const [what, b] of [['1/merge', { head: HEAD, title: 't' }], ['1/review', { event: 'APPROVE', head: HEAD }], ['1/review', { event: 'REQUEST_CHANGES', body: 'x', head: HEAD }], ['1/review', { event: 'COMMENT', asked: true, body: 'x', head: HEAD }]]) { const r = await post(what, b); assert.deepEqual([r.status, r.code], [409, 'moved'], what) }
  assert.equal(gh.writes.length, 0); assert.equal(gh.state.merged, false)
  // pushed in the moment between our look and the merge: GitHub refuses, because it gets the old commit
  gh.state.patch = { headRefOid: HEAD }; const late = await post('1/merge', { head: HEAD, title: 't' }); assert.equal(late.code, 'moved'); assert.equal(gh.writes.at(-1).sha, HEAD); assert.equal(gh.state.merged, false)
  reset(); assert.equal((await post('1/review', { event: 'APPROVE', head: HEAD })).status, 200); assert.equal(gh.writes[0].commit_id, HEAD)
  assert.equal((await post('1/merge', { head: HEAD, title: 't' })).status, 200); const twice = await post('1/merge', { head: HEAD, title: 't' }); assert.deepEqual([twice.code, twice.error], ['merged', 'tester has merged this already.']); assert.equal(gh.writes.filter((w) => w.method === 'PUT').length, 1)
})
test('a lost answer and a refusal are told apart', async () => {
  reset(); gh.state.lose = true; assert.equal((await post('1/merge', { head: HEAD, title: 't' })).status, 200); assert.equal(gh.state.merged, true)
  const c = await post('1/comment', { body: 'lost' }); assert.deepEqual([c.status, c.code], [502, 'down']); assert.match(c.error, /may or may not/)
  reset(); gh.state.refuse = { status: 405, message: 'Not mergeable' }; gh.state.patch = { mergeStateStatus: 'BLOCKED' }; const r = await post('1/merge', { head: HEAD, title: 't' }); assert.deepEqual([r.status, r.code, r.error], [405, 'rules', 'GitHub refuses the merge: E2E Tests has not run yet'])
  gh.state.refuse = { status: 422, message: 'line must be part of the diff' }; assert.match((await post('1/review', { event: 'COMMENT', head: HEAD, notes: [{ path: 'src/sum.ts', line: 30, body: 'in' }, { path: 'src/sum.ts', line: 3, body: 'out' }] })).error, /sum\.ts, line 3, is outside/)
  reset(); gh.state.quota = true; const q = await get('/api/pr/1?fresh=1'); assert.deepEqual([q.code, q.error, q.reset], ['quota', 'GitHub’s hourly limit is used up. It resets at 15:20.', '2026-12-24T14:20:00.000Z']); gh.state.quota = false
  gh.state.down = true; assert.equal((await get('/api/pr/1?fresh=1')).code, 'down'); reset(); assert.deepEqual((({ status, code, error }) => [status, code, error])(await get('/api/pr/99999')), [404, 'gone', 'There is no pull request #99999.'])
})
test('only your own comments, written here, can be edited or removed', async () => {
  reset(); assert.equal((await post('1/comment', { body: 'First' })).status, 200); assert.equal((await post('1/reply', { to: 11, body: 'Will do' })).status, 200); for (const w of gh.raw) assert.ok(w.body.endsWith(MARK)); assert.equal(gh.writes[0].body, 'First')
  // the same words by somebody else, a quoted marker, and what an agent wrote under your own login
  gh.state.said = [{ to: null, by: 'author', body: `Mine too\n\n${MARK}` }, { to: null, by: 'tester', body: `> ${MARK}\n\nquoted` }, { to: 'TH_1', by: 'tester', body: 'written by an agent' }]
  const p = await get('/api/pr/1?fresh=1'); const own = p.talk.filter((c) => c.mine); assert.deepEqual(own.map((c) => [c.raw, c.md]), [['First', 'First']]); const line = p.threads[0].comments.filter((c) => c.mine); assert.deepEqual(line.map((c) => c.raw), ['Will do']); gh.writes.length = 0
  const foreign = [...p.talk.filter((c) => c.kind === 'comment' && !c.mine).map((c) => ['comment', c.id]), ...p.threads[0].comments.filter((c) => !c.mine).map((c) => ['line', c.id])]; assert.ok(foreign.length >= 4)
  for (const [kind, id] of foreign) for (const what of ['edit', 'remove']) assert.deepEqual([(await post(`1/${what}`, { kind, id, body: 'hacked' })).status, gh.writes.length], [403, 0], `${what} ${id}`)
  assert.equal((await post('3/edit', { kind: 'comment', id: own[0].id, body: 'x' })).status, 403); assert.equal((await post('1/remove', { kind: 'line', id: own[0].id })).status, 404); assert.equal((await post('1/remove', { kind: '../x', id: 1 })).status, 400); assert.equal((await post('1/edit', { kind: 'comment', id: own[0].id, body: MARK })).status, 400); assert.equal(gh.writes.length, 0)
  assert.equal((await post('1/edit', { kind: 'comment', id: own[0].id, body: 'Second' })).status, 200); assert.equal((await post('1/remove', { kind: 'line', id: line[0].id })).status, 200)
  assert.deepEqual(gh.writes, [{ method: 'PATCH', path: `/issues/comments/${own[0].id}`, body: 'Second' }, { method: 'DELETE', path: `/pulls/comments/${line[0].id}` }]); assert.ok(gh.raw.at(-2).body.endsWith(MARK))
  const after = await get('/api/pr/1'); assert.deepEqual(after.talk.filter((c) => c.mine).map((c) => c.raw), ['Second']); assert.equal(after.threads[0].comments.some((c) => c.mine), false)
})
test('asking for changes on your own PR, and the next push brings it back', async () => {
  reset(); assert.equal((await post('15/review', { event: 'COMMENT', asked: true, head: (await get('/api/pr/15')).head, notes: [{ path: 'src/item.dto.ts', line: 3, body: 'Why?' }] })).status, 200)
  assert.equal(gh.writes[0].body, 'See the notes.'); assert.match(gh.raw[0].body, /<!-- pull-desk:asked -->\n<!-- written-in-pull-desk -->$/); assert.ok(gh.raw[0].comments[0].body.endsWith(MARK))
  const p = await get('/api/pr/15'); assert.equal(p.asked.by, 'tester'); assert.equal(p.group, 'waiting'); assert.equal(p.threads.at(-1).turn, 'agent'); gh.state.more[15] = { headRefOid: NEW }; const next = await get('/api/pr/15?fresh=1'); assert.equal(next.asked, null); assert.equal(next.changedSince, true)
  gh.writes.length = 0; assert.equal((await post('1/review', { event: 'COMMENT', head: HEAD, notes: [{ path: 'src/sum.ts', line: 30, body: 'only a note' }] })).status, 200); assert.equal('body' in gh.writes[0], false)
})
test('undo a merge, and ask Claude again', async () => {
  reset(); assert.equal((await post('1/revert')).code, 'rules'); assert.equal((await post('4/revert')).n, 99); assert.equal(gh.writes[0].mutation, 'revertPullRequest'); assert.equal(gh.writes[0].id, 'PR_4')
  gh.writes.length = 0; assert.equal((await post('12/again')).code, 'rules'); assert.equal((await post('4/again')).code, 'rules'); assert.equal(gh.writes.length, 0); assert.equal((await post('7/again')).status, 200); assert.deepEqual(gh.writes.map((w) => [w.method, w.path, w.labels]), [['DELETE', '/issues/7/labels/claude-review', undefined], ['POST', '/issues/7/labels', ['claude-review']]])
})
test('a dry run sends nothing at all, whatever is pressed', async () => {
  reset(); assert.equal((await post('1/comment', { body: 'mine' })).status, 200); const { id } = (await get('/api/pr/1')).talk.find((c) => c.mine); gh.writes.length = 0
  const all = [['1/comment', { body: 'x' }], ['1/reply', { to: 11, body: 'x' }], ['1/edit', { kind: 'comment', id, body: 'x' }], ['1/remove', { kind: 'comment', id }], ['1/resolve', { thread: 'TH_1', on: true }], ['1/viewed', { path: 'src/sum.ts', on: true }], ['1/review', { event: 'APPROVE', head: HEAD }], ['1/merge', { head: HEAD, title: 't' }], ['4/revert', {}], ['7/again', {}], ['1/update', { head: HEAD }], ['1/rerun', { run: 7 }], ['1/close', { on: true }], ['1/draft', { on: true }]]
  for (const [what, b] of all) assert.equal((await post(what, b, dry)).status, 200, what)
  assert.equal(gh.writes.length, 0); const r = await fetch(dry.base + '/api/recorded').then((x) => x.json()); assert.equal(r.length, all.length + 1); assert.equal((await fetch(me.base + '/api/recorded')).status, 404)
})
test('every way to change something needs the page\'s own origin and header', async () => {
  reset(); for (const what of ['edit', 'remove', 'revert', 'again', 'merge', 'review']) for (const headers of [{ origin: 'https://evil.example', 'x-pull-desk': '1' }, { origin: me.base }, { 'x-pull-desk': '1' }]) assert.equal((await fetch(`${me.base}/api/pr/4/${what}`, { method: 'POST', headers, body: '{}' })).status, 403, what)
  assert.equal(gh.writes.length, 0)
})
test('the last known state comes at once and says that it is old, and only when asked for', async () => {
  reset(); await get('/api/pr/1'); await get('/api/prs'); await wait(250); gh.state.head = NEW
  const old = await get('/api/pr/1?quick=1'); assert.deepEqual([old.stale, old.head], [true, HEAD]); const now = await get('/api/pr/1'); assert.deepEqual([now.stale, now.head], [undefined, NEW]); assert.equal((await get('/api/prs?quick=1')).stale, true)
  gh.state.head = HEAD; assert.equal((await get('/api/pr/1?fresh=1')).head, HEAD); gh.state.head = NEW; const f = await get(`/api/pr/1/files?head=${HEAD}`); assert.equal(f.code ?? 'cached', f.status === 409 ? 'moved' : 'cached')
  await wait(250); assert.deepEqual((({ status, code }) => [status, code])(await get(`/api/pr/1/files?head=${HEAD}`)), [409, 'moved']); assert.equal((await get('/api/pr/1/files')).status, 200)
  await wait(250); gh.state.down = true; assert.equal((await get('/api/pr/1?quick=1')).stale, true); await wait(100); assert.equal((await get('/api/pr/1?quick=1')).code, 'down'); reset(); assert.equal((await get('/api/pr/1?quick=1')).head, HEAD)
})
test('the deploy after a merge', async () => {
  for (const [state, job] of [['waiting', null], ['running', null], ['done', null], ['failed', 901]]) { reset(); gh.state.deploy = state; await wait(250); const d = await get('/api/pr/4/deploy'); assert.deepEqual([d.state, d.job, d.usual], [state, job, 24]) }
  assert.equal((await get('/api/pr/3/deploy')).state, null)
})
test('the queue says the same as the page', async () => {
  reset(); const { open } = await get('/api/prs?fresh=1'); const by = Object.fromEntries(open.map((p) => [p.n, p])); assert.deepEqual(open.map((p) => p.created), open.map((p) => p.created).sort())
  assert.deepEqual([1, 3, 5, 6, 7, 8, 9, 12, 13, 14].map((n) => by[n].group), ['you', 'you', 'stuck', 'waiting', 'you', 'waiting', 'you', 'waiting', 'stuck', 'waiting'])
  for (const n of [1, 3, 5, 6, 7, 8, 9, 13]) { const p = await get(`/api/pr/${n}`); assert.deepEqual([p.group, p.state.say, p.why, p.note], [by[n].group, by[n].state.say, by[n].why, by[n].note], '#' + n) }
  const seven = await get('/api/pr/7'); assert.deepEqual(seven.threads.map((t) => t.turn), [null, 'you', 'agent', 'agent', 'you']); assert.deepEqual([seven.verdict.asked, seven.verdict.settled, seven.verdict.current, seven.threads[0].resolvedBy], [2, false, true, 'tester'])
})
test('an unknown address gets the page, a missing file does not', async () => { assert.equal((await fetch(me.base + '/foo')).status, 200); for (const p of ['/foo.js', '/css/none.css']) assert.equal((await fetch(me.base + p)).status, 404) })
test('files outside public/ stay inside', async () => { for (const p of ['/../package.json', '/%2e%2e/config.json', '/..%2fsrc/server.mjs', '/vendor/..%2f..%2fconfig.json']) assert.equal((await ask(me.port, p, { headers: { host: `localhost:${me.port}` } })).status, 404) })
test('bad input is refused before it reaches GitHub', async () => {
  const send = (what, b) => fetch(`${me.base}/api/pr/1/${what}`, { method: 'POST', headers: { origin: me.base, 'x-pull-desk': '1' }, body: JSON.stringify(b) }).then((r) => r.status); const was = gh.writes.length
  assert.deepEqual(await Promise.all([send('comment', { body: ' ' }), send('merge', { head: 'x', title: 't' }), send('merge', { head: HEAD, title: '' }), send('reply', { to: '1/../2', body: 'x' }), send('review', { event: 'DELETE', head: HEAD }), send('review', { event: 'REQUEST_CHANGES', head: HEAD, notes: [{}] }), send('toString', {}), send('constructor', {})]), [400, 400, 400, 400, 400, 400, 404, 404])
  assert.equal(gh.writes.length, was)
})
test('hosted: nothing without signing in, and the whole way through GitHub', async () => {
  for (const p of ['/api/prs', '/api/pr/1', '/img/' + HEAD + '.png', '/attach/00000000-0000-0000-0000-000000000000']) assert.equal((await ask(hosted.port, p, { headers: H })).status, 401)
  const first = await ask(hosted.port, '/login?next=/1/look', { headers: H }); const state = new URL(first.headers.location).searchParams.get('state'); const temp = first.headers['set-cookie'][0].split(';')[0]
  assert.match(first.headers['set-cookie'][0], /HttpOnly; Secure; SameSite=Lax/)
  // a sign-in that can't be finished (an old tab, Cancel at GitHub, a used code) ends on the page, not on raw JSON
  for (const [path, headers] of [[`/login/done?code=good&state=${state}`, H], ['/login/done?code=good&state=other', { ...H, cookie: temp }], [`/login/done?error=access_denied&state=${state}`, { ...H, cookie: temp }], [`/login/done?code=used&state=${state}`, { ...H, cookie: temp }]]) { const r = await ask(hosted.port, path, { headers }); assert.deepEqual([r.status, r.headers.location, String(r.headers['set-cookie'] ?? '').includes('__Host-pd=')], [302, '/', false], path) }
  const done = await ask(hosted.port, `/login/done?code=good&state=${state}`, { headers: { ...H, cookie: temp } }); assert.equal(done.status, 302); assert.equal(done.headers.location, '/1/look')
  const cookie = done.headers['set-cookie'][0].split(';')[0]; assert.ok(!cookie.includes('tok-hosted'))
  const got = await ask(hosted.port, '/api/pr/1', { headers: { ...H, cookie } }); assert.equal(got.status, 200); assert.equal((await ask(hosted.port, '/api/me', { headers: { ...H, cookie: cookie.slice(0, -4) + 'AAAA' } })).status, 401)
  assert.equal((await ask(hosted.port, '/logout', { method: 'POST', headers: { ...H, origin: 'https://evil.example' } })).status, 405); assert.match((await ask(hosted.port, '/logout', { method: 'POST', headers: { ...H, origin: URL_ } })).headers['set-cookie'][0], /Max-Age=0/)
  const bad = await ask(hosted.port, '/login?next=//evil.example', { headers: H }); const t2 = bad.headers['set-cookie'][0].split(';')[0]; const s2 = new URL(bad.headers.location).searchParams.get('state')
  assert.equal((await ask(hosted.port, `/login/done?code=good&state=${s2}`, { headers: { ...H, cookie: t2 } })).headers.location, '/')
})
test('no address stops the server, and nonsense is the asker\'s fault', async () => {
  const one = await start(gh)
  try {
    const host = { host: `localhost:${one.port}` }
    for (const p of ['//', '//[', 'http://[']) assert.equal((await ask(one.port, p, { headers: host })).status, 400, p)
    assert.equal((await ask(one.port, '/health', { headers: host })).status, 200)
    assert.equal((await ask(one.port, '/%', { headers: host })).status, 404)
    for (const body of ['null', '5', '[]']) assert.equal((await ask(one.port, '/api/pr/1/comment', { method: 'POST', headers: { ...host, origin: one.base, 'x-pull-desk': '1' }, body })).status, 400, body)
  } finally { one.stop() }
})
test('an address with % survives the sign-in', async () => {
  const first = await ask(hosted.port, '/login?next=' + encodeURIComponent('/1/code#src%2Fsum.ts'), { headers: H }); const s = new URL(first.headers.location).searchParams.get('state')
  assert.equal((await ask(hosted.port, `/login/done?code=good&state=${s}`, { headers: { ...H, cookie: first.headers['set-cookie'][0].split(';')[0] } })).headers.location, '/1/code#src%2Fsum.ts')
})
test('a page that was opened as somebody else sends nothing', async () => {
  reset(); const send = (as) => fetch(`${me.base}/api/pr/1/review`, { method: 'POST', headers: { origin: me.base, 'x-pull-desk': '1', 'x-review-login': as }, body: JSON.stringify({ event: 'APPROVE', head: HEAD }) }).then(async (r) => ({ status: r.status, ...await r.json() }))
  const r = await send('priya'); assert.deepEqual([r.status, r.code, r.error], [409, 'who', 'You are signed in as tester now, not priya. Nothing was sent. Reload the page.']); assert.equal(gh.writes.length, 0)
  assert.equal((await send('tester')).status, 200); assert.equal(gh.writes.length, 1)
})
test('somebody taken out of the repo stops getting answers', async () => {
  reset(); await get('/api/pr/1'); await get('/api/prs'); await wait(250); gh.state.gone = true
  for (const p of ['/api/prs?quick=1', '/api/pr/1?quick=1']) assert.equal((await get(p)).status, 403, p)
  reset(); await wait(250); assert.equal((await get('/api/pr/1')).status, 200)
})
test('one broken % in a picture address stops nothing', async () => {
  reset(); gh.state.patch = { body: '## Summary\n\n![x](https://github.com/acme/shop/blob/pr-assets/SHOP-1/after-100%-1440.png?raw=true)' }
  assert.equal((await get('/api/prs?fresh=1')).status, 200); assert.equal((await get('/api/pr/1?fresh=1')).status, 200)
})
test('a pull request that goes into another branch says so, and counts against that branch', async () => {
  reset(); gh.state.patch = { baseRefName: 'fix/shop-0', mergeStateStatus: 'CLEAN' }
  const p = await get('/api/pr/1?fresh=1'); assert.deepEqual([p.state.key, p.state.say, p.state.stop[0].hard, p.group, p.behind], ['waiting', 'Goes into fix/shop-0, not main', false, 'waiting', 7])
  const row = (await get('/api/prs?fresh=1')).open.find((x) => x.n === 1); assert.deepEqual([row.state.say, row.group, row.why], [p.state.say, p.group, p.why])
  // the base changed under an open dialog: the merge names the branch it was shown for
  const late = await post('1/merge', { head: HEAD, title: 't', base: 'main' }); assert.deepEqual([late.status, late.code], [409, 'moved']); assert.equal(gh.writes.length, 0)
  assert.equal((await post('1/merge', { head: HEAD, title: 't', base: 'fix/shop-0' })).status, 200)
})
test('merge after #N counts while N is open, on the page and in the queue', async () => {
  reset(); gh.state.patch = { body: '## Before merging\n\nMerge after #5 and #4.\n\n## Summary\n\nx' }
  const p = await get('/api/pr/1?fresh=1'); assert.equal(p.state.say, 'The author says: merge after #5'); assert.equal((await get('/api/prs?fresh=1')).open.find((x) => x.n === 1).state.say, p.state.say)
  gh.state.patch.body = '## Before merging\n\nMerge after #4.\n\n## Summary\n\nx'; await wait(250); assert.equal((await get('/api/pr/1?fresh=1')).state.key, 'notes')
})
test('a pull request that only deletes files shows the new list after a push', async () => {
  reset(); const gone = (name) => ({ filename: name, status: 'removed', additions: 0, deletions: 1, patch: '@@ -1,1 +0,0 @@\n-x' }); gh.state.files[1] = [gone('a.ts')]
  const paths = (query = '') => fetch(me.base + '/api/pr/1/files' + query).then((r) => r.json()).then((list) => list.map((f) => f.path))
  assert.deepEqual(await paths(), ['a.ts'])
  gh.state.head = NEW; gh.state.files[1] = [gone('a.ts'), gone('b.ts')]; await wait(250)
  assert.deepEqual(await paths(`?head=${NEW}`), ['a.ts', 'b.ts'])
})
test('a review you sent with a message counts as yours, so it is no news to you', async () => {
  reset(); assert.equal((await post('15/review', { event: 'COMMENT', body: 'Looks good', head: (await get('/api/pr/15')).head })).status, 200)
  const sent = (await get('/api/pr/15?fresh=1')).talk.filter((c) => c.kind === 'review' && c.md === 'Looks good'); assert.deepEqual(sent.map((c) => c.mine), [true])
})
test('an account without access is not told which repository this is', async () => {
  reset(); gh.state.gone = true; await wait(250); const r = await get('/api/me'); reset(); await wait(250)
  assert.deepEqual([r.status, r.code, r.error], [403, 'access', 'This GitHub account can’t open the repository this page is for.'])
})
test('a merge on a shared copy writes the address of its page into the commit, and keeps what GitHub would write', async () => {
  const first = await ask(hosted.port, '/login?next=/', { headers: H }); const state = new URL(first.headers.location).searchParams.get('state'); const done = await ask(hosted.port, `/login/done?code=good&state=${state}`, { headers: { ...H, cookie: first.headers['set-cookie'][0].split(';')[0] } }); const cookie = done.headers['set-cookie'][0].split(';')[0]
  const merge = async (mergeBody) => { reset(); gh.state.patch = { mergeBody }; const r = await ask(hosted.port, '/api/pr/1/merge', { method: 'POST', headers: { ...H, cookie, origin: URL_, 'x-pull-desk': '1' }, body: JSON.stringify({ head: HEAD, title: 't' }) }); assert.equal(r.status, 200); return gh.writes.find((w) => w.method === 'PUT') }
  assert.equal((await merge('* one\r\n\r\n* two')).commit_message, '* one\n\n* two\n\nReview: https://review.example.com/1')
  assert.equal((await merge('* one\n\n---------\n\nCo-authored-by: A <a@example.com>')).commit_message, '* one\n\n---------\n\nCo-authored-by: A <a@example.com>\nReview: https://review.example.com/1')
  assert.equal((await merge('')).commit_message, 'Review: https://review.example.com/1')
  reset(); assert.equal((await post('1/merge', { head: HEAD, title: 't' })).status, 200); assert.equal('commit_message' in gh.writes.at(-1), false) // localhost is no address for anybody else
})
test('a commit leads to the pull request that brought it in', async () => {
  reset(); await post('1/merge', { head: HEAD, title: 't' }); for (const id of ['d'.repeat(40), 'd'.repeat(8)]) assert.equal((await get('/api/commit/' + id)).n, 1)
  assert.deepEqual([(await get('/api/commit/1234567')).status, (await get('/api/commit/abc')).status, (await get('/api/commit/..%2f..')).status], [404, 400, 400]); reset()
})
