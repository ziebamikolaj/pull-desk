// What stands around the code: the workflow people copy, the pull request template, the check for private data.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import * as R from '../src/read.mjs'
const ROOT = path.join(import.meta.dirname, '..'); const text = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8')
const folder = (t) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'pull-desk-repo-')); t.after(() => fs.rmSync(d, { recursive: true, force: true })); return d }

/** Runs the script of the workflow with a `gh` that keeps the descriptions in a file. */
function linker (t, bodies, env = {}) {
  const d = folder(t); const store = path.join(d, 'store.json'); fs.writeFileSync(store, JSON.stringify({ bodies, writes: 0 }))
  fs.writeFileSync(path.join(d, 'gh'), `#!${process.execPath}
const fs = require('node:fs'); const s = JSON.parse(fs.readFileSync(${JSON.stringify(store)})); const a = process.argv.slice(2); const n = /pulls\\/(\\d+)$/.exec(a.find((x) => x.startsWith('repos/')))?.[1]
if (process.env.BROKEN === n) process.exit(1)
if (!n) console.log(Object.keys(s.bodies).join('\\n')); else if (a.includes('PATCH')) { s.bodies[n] = fs.readFileSync(0, 'utf8'); s.writes++; fs.writeFileSync(${JSON.stringify(store)}, JSON.stringify(s)) } else console.log(s.bodies[n] ?? '')
`, { mode: 0o755 })
  const script = text('examples/pull-desk-link.yml').split(/^ {8}run: \|\n/m)[1].replace(/^ {10}/gm, '').replace('sleep 1', ':')
  return { run: (n, more = {}) => spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', script], { encoding: 'utf8', env: { PATH: `${d}:${process.env.PATH}`, GH_REPO: 'acme/shop', PULL_DESK_URL: 'https://review.example.com/', NUMBER: n ? String(n) : '', ...env, ...more } }), get: () => JSON.parse(fs.readFileSync(store)) }
}
const LINK = (n) => `<!-- pull-desk --><a href="https://review.example.com/${n}">Open in pull-desk</a>`
test('the link is put on top once, comes back after a rewrite, and is no note of the author', { skip: process.platform === 'win32' }, (t) => {
  const body = '## Summary\r\n\r\nTwo clicks, `$(id)` "one" item.\r\n'; const w = linker(t, { 7: body, 8: null, 9: '    code\n\ntext' })
  assert.equal(w.run(7).status, 0); assert.equal(w.get().bodies[7], `${LINK(7)}\n\n## Summary\n\nTwo clicks, \`$(id)\` "one" item.`)
  assert.equal(w.run(7).status, 0); assert.equal(w.get().writes, 1) // the second time there is nothing to do
  assert.deepEqual(R.readBody(w.get().bodies[7]), R.readBody(body.trimEnd()))
  w.run(8); assert.equal(w.get().bodies[8].trimEnd(), LINK(8)); w.run(8); assert.equal(w.get().writes, 2)
  w.run(9); assert.equal(w.get().bodies[9], `${LINK(9)}\n\n    code\n\ntext`)
  const moved = linker(t, { 7: `New text\n${LINK(7)}\nmore` }); moved.run(7); assert.equal(moved.get().bodies[7], `${LINK(7)}\n\nNew text\nmore`)
})
test('all open pull requests at once, and one that can’t be read is never overwritten', { skip: process.platform === 'win32' }, (t) => {
  const w = linker(t, { 1: 'a', 2: 'b', 3: 'c' }); const r = w.run(null, { BROKEN: '2' }); assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /::warning::#2/)
  assert.deepEqual(w.get().bodies, { 1: `${LINK(1)}\n\na`, 2: 'b', 3: `${LINK(3)}\n\nc` }); assert.notEqual(w.run(2, { BROKEN: '2' }).status, 0)
  const long = linker(t, { 1: 'x'.repeat(65530) }); assert.match(long.run(1).stdout, /no room/); assert.equal(long.get().writes, 0)
})

test('the pull request template, left empty, asks for nothing; filled in, every part is found', () => {
  const template = text('.github/pull_request_template.md'); const empty = R.readBody(template)
  assert.deepEqual(empty.first, []); assert.equal(R.saysNotYet(empty.first), false); assert.deepEqual(R.readShots(template), []); assert.equal(R.readRisk(empty).level, '')
  assert.ok(empty.sections.every((s) => s.key !== 'other'), JSON.stringify(empty.sections))
  const keys = [...template.replace(/<!--[\s\S]*?-->/g, '').matchAll(/^## .+$/gm)].map((m) => R.readBody(`## Summary\n\nx\n\n${m[0]}\n\nx`).sections.at(-1).key); assert.deepEqual(keys, ['summary', 'changes', 'screenshots', 'risk', 'tests', 'qa'])
  const full = R.readBody(template.replace('Where the decision is:', 'Where the decision is: `rank.ts`').replace('Mechanical:', 'Mechanical: `index.ts`').replace('Merge danger:', 'Merge danger: low. Only a label.'))
  const guide = R.readGuide(R.section(full, 'changes')); assert.deepEqual([guide.decisions.map((x) => x.name), guide.mechanical.map((x) => x.name)], [['rank.ts'], ['index.ts']]); assert.equal(R.readRisk(full).level, 'low')
})

test('the check for private data finds it and never says what it was', (t) => {
  const d = folder(t); const f = path.join(d, 'x.txt'); const run = (body, words = '') => { fs.writeFileSync(f, body); return spawnSync(process.execPath, [path.join(ROOT, 'tools/check-private.mjs'), f], { encoding: 'utf8', env: { PRIVATE_WORDS: words } }) }
  // put together here, so that this file passes the check itself
  for (const [body, says] of [['ghp_' + 'a1'.repeat(18), 'a token'], ['x\n' + [10, 20, 30, 40].join('.'), 'an IP address'], ['jo' + '@corp.io', 'an email address'], ['/home/' + 'jo/x', 'a home folder'], ['-----BEGIN ' + 'RSA PRIVATE KEY-----', 'a private key']]) { const r = run(body); assert.equal(r.status, 1, says); assert.ok(r.stderr.includes(says)); assert.ok(!r.stderr.includes(body)) }
  assert.equal(run('127.0.0.1 1.2.3 me@example.com /home/you/x').status, 0)
  const r = run('The Wölfchen server', 'other, wolfchen'); assert.equal(r.status, 1); assert.match(r.stderr, /:1 holds private word 2/); assert.doesNotMatch(r.stderr, /w.lfchen/i)
})
