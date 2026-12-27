// One pull request must not stop the page for everybody: anybody can write 65,000 characters of anything into a description.
import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import * as R from '../src/read.mjs'
import { readPairs } from '../src/pictures.mjs'
import { readdress } from '../src/scan.mjs'
import { fake } from './fake.mjs'
import { start } from './start.mjs'

const MOST = 65000; const LIMIT = 250 // milliseconds. What is written badly takes seconds; what is written well about 30
const OPENERS = ['![', '![](', '[', '[](', '<', '<!--', '<img ', '<img src=', '<a ', '<table', '<table><tr><td>', '<details>', '<details><summary>', '`', '`a-', '**', '\n', '\n\n', '\n ', ' ', '\t', '\r', '- [ ] ', '\n- [x] a', '\n> ', '#', '\n## ', '## a\n', '|', '|\n', '```\n', '(', ')', '-', '\n-', 'a', 'a.', 'a-', '1', '.', '/', 'x', 'https://github.com/a/b/blob/c/', 'merge after #1, ', 'Merge danger:', 'where the decision is ']
const BEFORE = ['', '## Summary\n\n', '## ', '| Before | After |\n|---|---|\n| ', '- [ ] ']
const READERS = {
  readBody: (b) => R.readBody(b), readPairs, readShots: (b) => R.readShots(b, 'c'), readdress: (b) => readdress(b, () => null), readRisk: (b) => R.readRisk({ sections: [{ key: 'risk', md: b }] }), ticks: R.ticks, plain: R.plain,
  readNote: (b) => R.readNote([{ title: '', md: b }]), saysNotYet: (b) => R.saysNotYet([{ title: '', md: b }]), opensNotYet: (b) => R.opensNotYet('', b), readAfter: (b) => R.readAfter([{ title: '', md: b }]), readGuide: (b) => R.readGuide(b), isBlocking: R.isBlocking
}
for (const [name, read] of Object.entries(READERS)) {
  test(`${name} takes no time, whatever a text opens and never closes`, () => {
    for (const before of BEFORE) for (const part of OPENERS) for (const after of ['', 'x']) {
      const text = before + part.repeat(MOST / part.length) + after; const from = performance.now(); read(text); const took = performance.now() - from
      if (took > LIMIT) { const again = performance.now(); read(text); const ms = performance.now() - again; assert.ok(ms < LIMIT, `${JSON.stringify(before + part)}, repeated: ${Math.round(ms)} ms`) } // twice, so that a busy computer is no reason
    }
  })
}
test('the queue answers while such a pull request is in it', async (t) => {
  const gh = await fake(); const s = await start(gh, {}, { repo: 'acme/shop' }); t.after(() => { s.stop(); gh.close() })
  const ask = (path) => new Promise((resolve, reject) => { const from = performance.now(); http.get({ host: '127.0.0.1', port: s.port, path, agent: false, headers: { host: `localhost:${s.port}` } }, (r) => { r.resume(); r.on('end', () => resolve([r.statusCode, performance.now() - from])) }).on('error', reject) })
  for (const part of ['![', '[', '<!--', '\n']) {
    gh.state.more[3] = { body: part.repeat(MOST / part.length) }
    for (const path of ['/api/prs?fresh', '/api/pr/3?fresh']) { const [status, ms] = await ask(path); assert.equal(status, 200); assert.ok(ms < 1500, `${path} with ${JSON.stringify(part)}: ${Math.round(ms)} ms`) }
  }
})
test('long names in a description don’t slow down the order of many files', () => {
  const guide = R.readGuide('Where the decision is: ' + 'a.ts '.repeat(13000)); const files = Array.from({ length: 3000 }, (_, i) => ({ path: `src/f${i}.ts`, pile: 'code', add: i, del: 0 }))
  const from = performance.now(); assert.equal(R.inOrder(files, guide).length, 3000); assert.ok(performance.now() - from < 1000)
})
