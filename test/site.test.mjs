// The docs: up to date on the site, and what they promise is what the code does.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import * as R from '../src/read.mjs'
import { readPairs } from '../src/pictures.mjs'
const ROOT = path.join(import.meta.dirname, '..'); const text = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\r/g, '')
const DOCS = ['README.md', 'site/index.html', ...fs.readdirSync(path.join(ROOT, 'docs')).filter((f) => f.endsWith('.md')).map((f) => 'docs/' + f)]
const blocks = (f, lang) => [...text(f).matchAll(new RegExp('```' + lang + '\\n([\\s\\S]*?)```', 'g'))].map((m) => m[1])

test('the site is what the docs say, every link leads somewhere, every setting is described', () => {
  const r = spawnSync(process.execPath, [path.join(ROOT, 'tools/site.mjs'), '--check'], { encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr)
})

test('every command in the docs has only options that exist', () => {
  const help = spawnSync(process.execPath, [path.join(ROOT, 'bin/pull-desk.mjs'), '--help'], { encoding: 'utf8' }).stdout; let seen = 0
  for (const f of DOCS) for (const [line] of text(f).matchAll(/npx \S*pull-desk\b[^`<\n#]*/g)) for (const [o] of line.matchAll(/--[a-z]+/g)) { seen++; assert.ok(help.includes(o), `${f}: ${line.trim()}`) }
  assert.ok(seen > 5)
})

test('the description in the guide for agents is read as the guide says', () => {
  const [block, example] = blocks('docs/agents.md', 'md'); const body = R.readBody(example); const guide = R.readGuide(R.section(body, 'changes')); const risk = R.readRisk(body)
  assert.deepEqual(body.first.map((s) => s.title), ['Before merging']); assert.equal(R.readNote(body.first), 'Links that people already sent around stop working once.')
  assert.deepEqual(body.sections.map((s) => s.key), ['summary', 'changes', 'screenshots', 'risk', 'qa', 'release'])
  assert.deepEqual([guide.decisions, guide.mechanical].map((l) => l.map((x) => x.name)), [['share-link.ts', 'permissions.ts'], ['share-dialog.tsx']])
  assert.equal(risk.level, 'medium'); assert.deepEqual(risk.touches, ['Who may see what', 'Database migration'])
  assert.deepEqual(R.ticks(R.section(body, 'release')).map((x) => x.done), [false])
  const [pair, ...more] = readPairs(example); assert.deepEqual([pair.name, pair.sizes.length, more.length], ['Share dialog', 1, 0]); assert.ok(pair.sizes[0].width === 1440 && pair.sizes[0].before && pair.sizes[0].after)
  // the block for AGENTS.md names every heading the example has
  for (const s of [...body.first, ...body.sections]) assert.ok(block.includes('`## ' + s.title + '`'), s.title)
  assert.deepEqual(R.readAfter([{ title: '', md: /"(Merge after #\d+)"/.exec(block)[1] }]), [123])
})

test('every way to write a pair that the guide about screenshots names is one', () => {
  const pic = (name) => `![x](https://github.com/acme/shop/blob/pr-assets/${name}.png?raw=true)`; const both = (md) => { const [s] = readPairs(md); return Boolean(s?.sizes[0].before && s.sizes[0].after) }
  for (const [b, a] of [['Before', 'After'], ['Old', 'New'], ['Current', 'Proposed']]) assert.ok(both(`| ${b} | ${a} |\n| --- | --- |\n| ${pic('1')} | ${pic('2')} |`), b)
  assert.ok(both(`| | Cart |\n| --- | --- |\n| Before | ${pic('1')} |\n| After | ${pic('2')} |`)); assert.ok(both(`Before\n\n${pic('1')}\n\nAfter\n\n${pic('2')}`)); assert.ok(both(`${pic('cart-before-1440')}\n${pic('cart-after-1440')}`))
  assert.deepEqual(readPairs(`${pic('1')}\n${pic('2')}`), [])
  const uuid = '1a4de000-0000-4000-8000-000000000001'; const [cart, ...more] = readPairs(blocks('docs/screenshots.md', 'md')[0].replaceAll('…', uuid)); assert.deepEqual([cart.name, cart.sizes.map((s) => s.width), more.length], ['Cart', [1440, 390], 0])
})
