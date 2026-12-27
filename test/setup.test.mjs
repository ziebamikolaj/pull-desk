// A repository nobody has set up: what is found out from GitHub alone, and that nothing is there by half. Then the pictures, the command line and the demo.
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fake, HEAD } from './fake.mjs'
import { start, free } from './start.mjs'
import { commit, at } from '../demo/stand-in.mjs'
import { patchOf } from '../demo/diff.mjs'

const BARE = { repo: 'acme/shop' }; const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
const build = (environment, n, k, state, hours, url = `https://${n}-${k}.example.app`) => ({ environment, commitOid: commit(n, k), createdAt: at(hours + 0.1), latestStatus: { state, environmentUrl: url, logUrl: 'https://ci.example.com/log', createdAt: at(hours) } })
const on = async (t, world, config = BARE, env = {}) => { const gh = await fake(world); const s = await start(gh, env, config); t.after(() => { s.stop(); gh.close() }); return { gh, s, get: async (p) => { const r = await fetch(s.base + p); return { status: r.status, ...await r.json() } }, post: async (p, b) => { const r = await fetch(`${s.base}/api/pr/${p}`, { method: 'POST', headers: { origin: s.base, 'x-pull-desk': '1' }, body: JSON.stringify(b) }); return { status: r.status, ...await r.json() } } } }

test('without any configuration nothing is there by half', async (t) => {
  const { get, post } = await on(t, { info: { default_branch: 'trunk', allow_squash_merge: false, allow_merge_commit: false } })
  const me = await get('/api/me'); assert.deepEqual([me.repo, me.branch, me.issueUrl, me.live, me.deploys, me.afterMerge, me.accounts, me.reviewer, me.mergeMethod, me.demo], ['acme/shop', 'trunk', null, null, false, null, [], null, 'rebase', false])
  const p = await get('/api/pr/7'); assert.deepEqual([p.verdict, p.preview, p.title.issues, p.title.text, p.shots], [null, null, [], 'Two clicks add one item (SHOP-7)', []]); assert.equal((await get('/api/pr/4/deploy')).state, null)
  const list = await get('/api/prs'); assert.equal(list.total, list.open.length); assert.ok(list.open.every((x) => !x.verdict && !('preview' in x))); assert.equal((await post('7/again', {})).status, 404)
  assert.equal(p.state.stop.find((s) => s.key === 'base').say, 'Goes into main, not trunk') // the default branch is asked for, never assumed
})
test('the merge uses what the repository allows, and a rebase has no title', async (t) => {
  const { gh, post } = await on(t, { info: { allow_squash_merge: false, allow_merge_commit: false } }); assert.equal((await post('1/merge', { head: HEAD, title: 't', base: 'main' })).status, 200)
  assert.deepEqual(gh.writes, [{ method: 'PUT', path: '/pulls/1/merge', merge_method: 'rebase', sha: HEAD }])
  const own = await on(t, {}, { ...BARE, mergeMethod: 'merge' }); await own.post('1/merge', { head: HEAD, title: 't' }); assert.equal(own.gh.writes[0].merge_method, 'merge'); assert.equal(own.gh.writes[0].commit_title, 't')
})
test('previews come from the deployments: the newest one, whether it is old, and several apps', async (t) => {
  const { get } = await on(t, { previews: (n) => ({ 3: [build('Preview', 3, 0, 'SUCCESS', 1)], 4: [], 5: [build('Preview', 5, 1, 'SUCCESS', 3), build('Preview', 5, 0, 'FAILURE', 1)], 6: [build('Preview', 6, 1, 'SUCCESS', 3)], 7: [build('Preview – web', 7, 0, 'SUCCESS', 1), build('Preview – docs', 7, 0, 'IN_PROGRESS', 1)], 8: [build('Preview', 8, 0, 'SUCCESS', 1, 'javascript:alert(1)')], 9: [build('Production', 9, 0, 'SUCCESS', 1)] })[n] ?? [] })
  const of = async (n) => { const { preview: p } = await get('/api/pr/' + n); return p && [p.state, p.url, p.old, p.name, p.others.map((o) => `${o.name} ${o.state}`)] }
  assert.deepEqual(await of(3), ['ready', 'https://3-0.example.app', false, null, []]); assert.equal(await of(4), null); assert.deepEqual((await of(5)).slice(0, 1), ['failed']); assert.deepEqual((await of(6)).slice(0, 3), ['ready', 'https://6-1.example.app', true])
  assert.deepEqual(await of(7), ['ready', 'https://7-0.example.app', false, 'web', ['docs building']]); assert.equal(await of(8), null); assert.equal(await of(9), null)
})
test('an address with {n} is enough for a preview, and a token that may not see deployments costs only them', async (t) => {
  const a = await on(t, {}, { ...BARE, preview: { url: 'https://pr{n}.example.com' } }); assert.deepEqual(await a.get('/api/pr/3').then((p) => [p.preview.state, p.preview.url, p.preview.at]), ['ready', 'https://pr3.example.com', null])
  const b = await on(t, { noDeployments: true }); const p = await b.get('/api/pr/3'); assert.deepEqual([p.status, p.preview, (await b.get('/api/me')).live], [200, null, null])
})
test('the deploy after a merge, from the deployments', async (t) => {
  let state = 'IN_PROGRESS'; const { get } = await on(t, { deployments: () => [build('Preview', 50, 0, 'SUCCESS', 0.01), build('Production', 4, 9, state, 0.02), build('Staging', 4, 9, 'SUCCESS', 0.02), build('Production', 90, 9, 'SUCCESS', 40)] })
  const me = await get('/api/me'); assert.deepEqual([me.live, me.deploys], [{ name: 'Production', url: 'https://90-9.example.app' }, true])
  const d = async () => { await new Promise((resolve) => setTimeout(resolve, 250)); const x = await get('/api/pr/4/deploy'); return [x.state, x.name, x.site] }
  assert.deepEqual(await d(), ['running', 'Production', 'https://4-9.example.app']); state = 'FAILURE'; assert.equal((await d())[0], 'failed'); state = 'SUCCESS'; assert.equal((await d())[0], 'done')
})
test('a list of fifty is asked for in small parts, and a part that takes too long in halves', async (t) => {
  const asked = []; let slow = true
  const { get } = await on(t, { batch: (ids) => { asked.push(ids.length); if (slow && ids.length > 5) { slow = false; return false } return true } }); const l = await get('/api/prs')
  assert.equal(l.status, 200); assert.equal(l.open.length, l.total); assert.ok(asked.every((x) => x <= 10)); assert.ok(asked.includes(5), String(asked))
})
test('a pull request from a fork says so', async (t) => {
  const { gh, get } = await on(t, {}); assert.equal((await get('/api/pr/3')).fork, false); gh.state.more[3] = { isCrossRepository: true }; assert.equal((await get('/api/pr/3?fresh=1')).fork, true)
})
test('who only reads is not told that a pull request waits for them', async (t) => {
  const { get } = await on(t, { info: { private: false, permissions: { push: false } } }); const { open } = await get('/api/prs')
  for (const p of open.filter((x) => x.group === 'you')) assert.match(p.why, /answer/, '#' + p.n)
})
test('test accounts are only for people who may push: a public repository can be read by everybody', async (t) => {
  const config = { ...BARE, accounts: [{ role: 'x', login: 'y', password: 'z' }] }; assert.equal((await (await on(t, {}, config)).get('/api/me')).accounts.length, 1)
  const me = await (await on(t, { info: { private: false, permissions: { push: false } } }, config)).get('/api/me'); assert.deepEqual([me.push, me.accounts], [false, []])
})

const id = (k) => `00000000-0000-4000-8000-00000000000${k}`; const link = (k) => `https://github.com/user-attachments/assets/${id(k)}`
test('pictures from the description: pairs, in the text, and only what is a picture', async (t) => {
  const seen = []; const world = (secret) => ({ info: { private: secret }, attachments: { [id(1)]: PNG, [id(2)]: PNG, [id(3)]: Buffer.from('<svg onload="alert(1)">') }, web: (url, req) => { if (!url.startsWith('/repos') && url !== '/graphql' && url !== '/user') seen.push([url, req.headers.authorization ?? null]); return false } })
  const a = await on(t, world(false)); a.gh.state.more[3] = { body: `## Summary\n\nx ![chart](${link(1)})\n\n| Before | After |\n|---|---|\n| ![a](${link(1)}) | ![b](${link(2)}) |` }
  const p = await a.get('/api/pr/3'); assert.deepEqual(p.shots, [{ id: 'text/screen-1', name: 'Screen 1', sizes: [{ width: 0, before: `/attach/${id(1)}`, after: `/attach/${id(2)}`, same: false }] }]); assert.match(p.sections[0].md, /!\[chart\]\(\/attach\//)
  const see = async (s, u) => { const r = await fetch(s.base + u); return [r.status, r.headers.get('content-type')] }
  assert.deepEqual(await see(a.s, `/attach/${id(1)}`), [200, 'image/png']); assert.equal((await see(a.s, `/attach/${id(3)}`))[0], 415); assert.equal((await see(a.s, `/attach/${id(9)}`))[0], 404); assert.deepEqual(seen.map((x) => x[1]), [null, null, null]) // a public picture needs no token
  for (const u of ['http://169.254.169.254/x.png', 'https://evil.example/x.png', 'file:///etc/passwd', '', `${a.gh.url}/x.png`]) assert.equal((await see(a.s, '/pic?u=' + encodeURIComponent(u)))[0], 400, u)
  seen.length = 0; const b = await on(t, world(true)); assert.equal((await see(b.s, `/attach/${id(1)}`))[0], 200); assert.deepEqual(seen, [[`/user-attachments/assets/${id(1)}`, 'Bearer tok-me']])
})
test('a redirect never takes the token along, and leads only to GitHub', async (t) => {
  const got = []; const other = http.createServer((req, res) => { got.push(req.headers.authorization ?? null); res.end(PNG) }); await new Promise((resolve) => other.listen(0, '127.0.0.1', resolve)); t.after(() => other.close())
  const asked = []; const { s } = await on(t, { attachments: { [id(2)]: PNG }, web: (url, req, res) => {
    if (url.startsWith('/user-attachments')) asked.push([url.at(-1), req.headers.authorization ?? null])
    const to = { [id(1)]: `http://127.0.0.1:${other.address().port}/x.png`, [id(4)]: `/user-attachments/assets/${id(2)}`, [id(5)]: `/user-attachments/assets/${id(5)}` }[url.split('/').at(-1)]
    if (!to) return false; res.writeHead(302, { location: to }); res.end(); return true
  } })
  assert.equal((await fetch(`${s.base}/attach/${id(1)}`)).status, 415); assert.deepEqual(got, []) // not even asked
  asked.length = 0; assert.equal((await fetch(`${s.base}/attach/${id(4)}`)).status, 200); assert.deepEqual(asked, [['4', 'Bearer tok-me'], ['2', null]]); assert.equal((await fetch(`${s.base}/attach/${id(5)}`)).status, 502)
})
test('a picture in the private repository itself, on a branch with a slash', async (t) => {
  const { s } = await on(t, { contents: (ref, file) => ref === 'feature/x' && file === 'docs/after it.png' ? PNG : null }); const see = async (u) => (await fetch(s.base + '/pic?u=' + encodeURIComponent(u))).status
  assert.equal(await see('https://github.com/acme/shop/blob/feature/x/docs/after%20it.png?raw=true'), 200); assert.equal(await see('https://github.com/acme/shop/blob/main/none.png'), 404)
})

const BIN = path.join(import.meta.dirname, '../bin/pull-desk.mjs')
/** Runs the command in an empty home and folder, until it ends or says `until`. */
const cli = (args, { env = {}, until, gh } = {}) => new Promise((resolve) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pull-desk-')); if (gh) fs.writeFileSync(path.join(dir, 'gh'), gh, { mode: 0o755 })
  const p = spawn(process.execPath, [BIN, ...args], { cwd: dir, env: { PATH: dir, HOME: dir, ...env } }); let out = ''; const see = (x) => { out += x; if (until?.test(out)) resolve({ out, stop: () => new Promise((done) => { p.once('exit', done); p.kill() }) }) }
  p.stdout.on('data', see); p.stderr.on('data', see); p.on('exit', (code) => { fs.rmSync(dir, { recursive: true, force: true }); resolve({ out, code, stop () {} }) })
})
test('the command line says what is missing and what to do', async (t) => {
  const says = async (args, re, o, code = 1) => { const r = await cli(args, o); assert.match(r.out, re, args.join(' ')); assert.equal(r.code, code, args.join(' ')); assert.doesNotMatch(r.out, /\n\s+at /) }; const gh = await fake(); t.after(() => gh.close()); const api = { PULL_DESK_GITHUB_API: gh.url }
  await says(['--help'], /npx github:ziebamikolaj\/pull-desk --demo/, {}, 0); await says(['--version'], /^\d+\.\d+\.\d+\n$/, {}, 0); await says(['--prot', '1'], /Unknown option '--prot'[\s\S]*--help/); await says(['--port', '99999'], /is not a port/); await says([], /Which repository\?[\s\S]*owner\/name/); await says(['shop'], /Write it as owner\/name/)
  await says(['acme/shop'], /Install the GitHub CLI[\s\S]*GITHUB_TOKEN/); await says(['acme/shop'], /gh auth login/, { gh: '#!/bin/sh\nexit 1\n' }); await says(['acme/shop'], /no longer accepts this login[\s\S]*GITHUB_TOKEN/, { env: { ...api, GITHUB_TOKEN: 'bad' } }); await says(['acme/other'], /knows no repository acme\/other/, { env: { ...api, GITHUB_TOKEN: 'tok-me' } })
  const busy = http.createServer().listen(0, '127.0.0.1'); await new Promise((resolve) => busy.once('listening', resolve)); t.after(() => busy.close()); await says(['acme/shop', '--port', String(busy.address().port)], /already in use[\s\S]*--port \d+/, { env: { ...api, GITHUB_TOKEN: 'tok-me' } })
})
test('the demo: every state, every page has something, and a merge that is only made up', async () => {
  const port = await free(); const r = await cli(['--demo', '--port', String(port)], { env: { GITHUB_TOKEN: 'real-token', PULL_DESK_REPO: 'real/one', PULL_DESK_DRY: '1' }, until: /Made-up data/ }); const base = `http://localhost:${port}`; assert.ok(!('code' in r), r.out) // it runs, so what answers is this one
  try {
    const get = async (p) => { const x = await fetch(base + p); assert.equal(x.status, 200, p); return x.json() }; const post = (p, b) => fetch(`${base}/api/pr/${p}`, { method: 'POST', headers: { origin: base, 'x-pull-desk': '1' }, body: JSON.stringify(b) })
    const me = await get('/api/me'); assert.deepEqual([me.demo, me.dry, me.repo], [true, false, 'larder-demo/larder'])
    const { open, done } = await get('/api/prs'); assert.ok(open.length >= 8); assert.ok(done.length >= 3); for (const k of ['ready', 'notes', 'blocked', 'waiting', 'draft']) assert.ok(open.some((p) => p.state.key === k), k); for (const g of ['you', 'stuck', 'waiting']) assert.ok(open.some((p) => p.group === g), g)
    for (const { n } of open) { const p = await get('/api/pr/' + n); assert.ok((await get(`/api/pr/${n}/files`)).length, '#' + n); for (const s of p.shots) for (const z of s.sizes) for (const u of [z.before, z.after]) if (u) assert.equal((await fetch(base + u)).headers.get('content-type'), 'image/png'); for (const c of p.checks) if (c.state === 'failed') assert.ok((await get(`/api/pr/${n}/log?job=${c.job}`)).causes.length, c.name); if (p.preview) assert.equal((await fetch(p.preview.url)).status, 200) }
    const { head } = await get('/api/pr/214'); assert.equal((await post('214/merge', { head: 'f'.repeat(40), title: 't' })).status, 409); assert.equal((await post('214/merge', { head, title: 'Tick off', base: 'main' })).status, 200); const p = await get('/api/pr/214?fresh=1'); assert.deepEqual([p.state.key, p.mergedBy], ['merged', 'you']); assert.match((await get('/api/pr/214/deploy')).state, /waiting|running/)
    assert.equal((await get('/api/pr/212?fresh=1')).state.key, 'notes'); const { n } = await (await post('214/revert', {})).json(); assert.match((await get('/api/pr/' + n)).rawTitle, /^Revert "feat\(recipes\)/)
  } finally { await r.stop() }
})
test('the patches of the demo are what a diff would say', () => {
  assert.equal(patchOf('a\nb\nc\n', 'a\nx\nc\n'), '@@ -1,3 +1,3 @@\n a\n-b\n+x\n c'); assert.equal(patchOf('', 'a\n'), '@@ -0,0 +1,1 @@\n+a'); assert.equal(patchOf('a\n', ''), '@@ -1,1 +0,0 @@\n-a')
  assert.equal(patchOf('1\n2\n3\n4\n5\n6\n7\n8\n9\n', '1\n2\n3\n4\n5\n6\n7\n8\nx\n'), '@@ -6,4 +6,4 @@\n 6\n 7\n 8\n-9\n+x')
})
