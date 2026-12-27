// The Code tab in a real browser. The first test is the important one: every line on the page is compared with patches made up here.
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { fake } from './fake.mjs'
import { start } from './start.mjs'
import { launch, settle } from './browser.mjs'
let browser
before(async () => { browser = await launch() }); after(() => browser.close())
const until = async (f, say) => { for (let i = 0; i < 120; i++) { if (await f()) return; await new Promise((resolve) => setTimeout(resolve, 50)) } assert.fail('did not happen: ' + (say ?? f)) }

// ---- made-up files: a list of ['+' | '-' | ' ', text] becomes the old file, the new file and the patch between them
const diff = (ops) => {
  let o = 1; let n = 1; const rows = ops.map(([t, s]) => ({ t, s, o: t === '+' ? null : o++, n: t === '-' ? null : n++, at: [o - (t === '+' ? 0 : 1), n - (t === '-' ? 0 : 1)] }))
  const near = rows.map((_, i) => rows.slice(Math.max(0, i - 3), i + 4).some((r) => r.t !== ' ')); const out = []; const shownRows = []
  for (let i = 0; i < rows.length;) {
    if (!near[i]) { i++; continue }
    let e = i; while (near[e]) e++
    const part = rows.slice(i, e); const oc = part.filter((r) => r.t !== '+').length; const nc = part.filter((r) => r.t !== '-').length; const [a, b] = part[0].at
    out.push(`@@ -${oc ? a : a - 1},${oc} +${nc ? b : b - 1},${nc} @@ part ${i}`, ...part.map((r) => r.t + r.s)); shownRows.push(...part); i = e
  }
  return { rows, shown: shownRows, before: rows.filter((r) => r.t !== '+').map((r) => r.s), after: rows.filter((r) => r.t !== '-').map((r) => r.s), patch: out.join('\n') }
}
const file = (path, ops, more = {}) => { const d = diff(ops); return { ...d, path, old: null, status: 'modified', add: ops.filter(([t]) => t === '+').length, del: ops.filter(([t]) => t === '-').length, sha: 'x', pile: 'code', sensitive: false, viewed: 'UNVIEWED', ...more } }
const same = (l) => l.map((s) => [' ', s]); const gone = (l) => l.map((s) => ['-', s]); const added = (l) => l.map((s) => ['+', s])
const lines = (n, name = 'row') => Array.from({ length: n }, (_, i) => `const ${name}${i + 1} = ${i + 1}`)

const open = async (t, files, { path = '/1/code', width = 1440, height = 900, two = false, touch = false } = {}) => {
  const gh = await fake(); const s = await start(gh); const c = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch, permissions: ['clipboard-read', 'clipboard-write'] }); const p = await c.newPage(); const errors = []
  p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) }); p.setDefaultTimeout(8000)
  t.after(async () => { await settle(c); await c.close(); s.stop(); gh.close() }); await p.addInitScript((x) => { if (localStorage.getItem('pd:two') == null) localStorage.setItem('pd:two', JSON.stringify(x)) }, two)
  if (files) {
    await p.route('**/api/pr/1/files*', (r) => r.fulfill({ json: files.map(({ rows, shown, before, after, ...f }) => f) }))
    await p.route('**/api/pr/1/lines*', (r) => r.fulfill({ json: files.find((f) => f.path === new URL(r.request().url()).searchParams.get('path')).after }))
  }
  await p.goto(s.base + path); return { p, gh, s, ok: () => assert.deepEqual(errors, []) }
}
/** What stands on the page, per file: rows as [sign, old number, new number, text]; in split one list per side. */
const onPage = (p) => p.evaluate(() => Object.fromEntries([...document.querySelectorAll('.file')].map((el) => {
  const sign = (td) => (td.classList.contains('plus') ? '+' : td.classList.contains('minus') ? '-' : ' '); const say = (td) => { const s = td.querySelector('code').textContent; return s === ' ' ? '' : s }; const num = (td) => (td.textContent ? Number(td.textContent) : null)
  const all = [...el.querySelectorAll('table.diff > tbody > tr:not(.gap):not(.under)')].map((tr) => [...tr.children])
  if (all[0]?.length === 4) return [el.dataset.path, { left: all.filter((c) => !c[1].matches('.void')).map((c) => [sign(c[1]), num(c[0]), say(c[1])]), right: all.filter((c) => !c[3].matches('.void')).map((c) => [sign(c[3]), num(c[2]), say(c[3])]) }]
  return [el.dataset.path, all.map((c) => (c.length === 3 ? [sign(c[2]), num(c[0]), num(c[1]), say(c[2])] : [sign(c[1]), num(c[0]), say(c[1])]))]
})))
const text = (s) => (s === ' ' ? '' : s.replace(/\r$/, ''))
const compare = (got, rows, name) => {
  if (got.left) { assert.deepEqual(got.left, rows.filter((r) => r.t !== '+').map((r) => [r.t, r.o, text(r.s)]), name + ' left'); assert.deepEqual(got.right, rows.filter((r) => r.t !== '-').map((r) => [r.t, r.n, text(r.s)]), name + ' right') } else if (got[0]?.length === 4) assert.deepEqual(got, rows.map((r) => [r.t, r.o, r.n, text(r.s)]), name)
  else assert.deepEqual(got, rows.map((r) => [r.t, r.n ?? r.o, text(r.s)]), name)
}
/** Scrolls to every piece that is not drawn yet, the way a reader would. */
const drawAll = (p) => until(() => p.evaluate(() => { const l = [...document.querySelectorAll('.body > div:not(.under)')].filter((e) => !e.firstChild); l[0]?.scrollIntoView(); return !l.length }), 'every piece drawn')

let seed = 7; const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 65536) % n }
const WORDS = ['return', 'total', '<b>', '&amp;', '"x"', '}', 'if (a) {', '// note', '`${y}`', '/*', '*/', 'żółć', '👩‍🚀', '\tindent', 'item.count', '</script>', '==', '@@ -1,2 +3,4 @@', '\\ No newline', '--- a', '+++ b', '']
const someLine = () => ' '.repeat(rnd(5) * 2) + Array.from({ length: rnd(12) ? rnd(6) : 60 }, () => WORDS[rnd(WORDS.length)]).join(' ') + (rnd(15) ? '' : '\r')
const random = (k) => {
  const ops = []; for (let i = 0; i < 3 + rnd(12); i++) { ops.push(...same(Array.from({ length: rnd(25) }, someLine))); const d = Array.from({ length: rnd(8) }, someLine); ops.push(...gone(d), ...added(d.map((s) => (rnd(2) ? s : s + ' more')).filter(() => rnd(4))), ...added(Array.from({ length: rnd(5) }, someLine))) }
  const block = Array.from({ length: 3 + rnd(6) }, (_, i) => `moved_${k}_${i}(${i})`); ops.splice(rnd(ops.length), 0, ...gone(block)); ops.splice(rnd(ops.length), 0, ...added(block.map((s) => '  ' + s)))
  const f = file(`src/random-${k}.ts`, [...ops, ['+', 'end']]); if (!rnd(3)) f.patch += '\n\\ No newline at end of file'
  return f
}
const special = () => [
  file('src/new.ts', added(lines(900)), { status: 'added' }), file('src/gone.ts', gone(lines(400)), { status: 'removed' }), file('src/renamed.ts', [...same(lines(30)), ['-', 'a'], ['+', 'b'], ...same(lines(30, 'more'))], { status: 'renamed', old: 'src/was.ts' }),
  file('src/long.ts', [...same(lines(200)), ...gone(lines(300, 'x')), ...added(lines(350, 'y')), ...same(lines(200, 'z'))]),
  (() => { const f = file('src/end.ts', [...same(lines(9)), ['-', 'last'], ['+', 'last']]); f.patch = f.patch.replace('-last', '-last\n\\ No newline at end of file'); return f })(), file('src/one.ts', [['+', 'only']], { status: 'added' }), file('src/emptied.ts', gone(['only', '']))
]

for (const [name, o] of [['split', { width: 1800, two: true }], ['unified', {}], ['phone', { width: 390, height: 844 }]]) {
  test(`${name}: every line, side and number is the one in the patch, also after opening everything`, async (t) => {
    const files = [...special(), ...Array.from({ length: 18 }, (_, k) => random(k))]; const { p, ok } = await open(t, files, o); await p.waitForSelector('.diff')
    await p.evaluate(() => { for (const x of document.querySelectorAll('.twist[aria-expanded=false]')) x.click() }); await drawAll(p)
    let got = await onPage(p); for (const f of files) compare(got[f.path], f.shown, f.path)
    assert.ok(await p.locator('.moved').count() > 80)
    await p.evaluate(async () => { // presses every "Show" button, in any order, until nothing is hidden
      for (const el of document.querySelectorAll('.file')) for (let k = 0; k < 200; k++) {
        for (const x of el.querySelectorAll('.body > div:not(.under)')) x.draw(); const l = [...el.querySelectorAll('[data-act=lines]')]; if (!l.length) break
        const b = l[(k * 7) % l.length]; b.click(); while (b.isConnected) await new Promise((resolve) => setTimeout(resolve, 1))
      }
    }); await drawAll(p)
    got = await onPage(p); for (const f of files) compare(got[f.path], f.rows, f.path + ' opened'); assert.equal(await p.locator('.gap').count(), 0); ok()
  })
}
test('a file from a newer push is never mixed into the page', async (t) => {
  const f = file('src/a.ts', [...same(lines(80)), ['+', 'new'], ...same(lines(80, 'b'))]); f.after = ['pushed later', ...f.after]; const { p } = await open(t, [f]); await p.waitForSelector('.diff'); const was = await onPage(p)
  await p.click('[data-act=lines]'); await p.waitForSelector('#toast.bad'); assert.match(await p.textContent('#toast'), /not the one on the page/); assert.deepEqual(await onPage(p), was)
})
test('removed and added lines are paired by what they say, the same in split and in the marks', async (t) => {
  const para = (x) => `This is a long paragraph ${'with many words in it, '.repeat(120)}and ${x} at the end ${'and it goes on, '.repeat(60)}`
  const f = file('src/a.ts', [...same(lines(4)), ...gone(['const total = items.length', 'return format(total)', para('one')]), ...added(['// counts canceled items too', 'const unrelated = new Map()', 'const total = items.length + 1', 'return format(total, locale)', para('two')]), ...same(lines(4, 'z'))])
  const { p, ok } = await open(t, [f], { width: 1800, two: true }); await p.waitForSelector('.diff')
  const pairs = await p.$$eval('.diff tr', (l) => l.filter((r) => r.querySelector('mark')).map((r) => [r.children[0].textContent, r.children[2].textContent])); assert.deepEqual(pairs, [['5', '7'], ['6', '8'], ['7', '9']])
  assert.deepEqual(await p.$$eval('.diff td:has(mark)', (l) => l.map((x) => [...x.querySelectorAll('mark')].map((m) => m.textContent).join(''))), [' + 1', ', locale', 'one', 'two']); ok()
})
test('moved code says where it came from and goes there', async (t) => {
  const block = ['function sum (items) {', '  const total = items.length', '  return total', '}']; const a = file('src/a.ts', [...same(lines(10)), ...gone(block), ...same(lines(10, 'b'))]); const b = file('src/b.ts', [...same(lines(10)), ...added(block.map((s) => '  ' + s)), ...same(lines(10, 'b')), ['-', 'x'], ['+', 'y']])
  const { p, ok } = await open(t, [a, b]); await p.waitForSelector('.moved'); assert.deepEqual(await p.locator('.from').allTextContents(), ['moved to b.ts:11', 'moved from a.ts:11']); assert.equal(await p.locator('.src.moved').count(), 8)
  await p.click('text=moved from a.ts:11'); await p.waitForSelector('[data-path="src/a.ts"] .cur'); assert.equal(await p.getAttribute('.cur', 'data-line'), '11'); assert.equal(await p.getAttribute('.cur', 'data-side'), 'LEFT'); ok()
})
const three = () => [file('src/a.ts', [...same(lines(60)), ['-', 'old one'], ['+', 'new one'], ...same(lines(60, 'b')), ['+', 'second'], ...same(lines(60, 'c'))]), file('src/b.ts', [['+', 'function total () {'], ['+', '  return 1'], ['+', '}'], ...same(lines(60))]), file('src/c.ts', [...same(lines(20)), ['+', 'const target = 1']])]
const at = (p) => p.evaluate(() => { const c = document.activeElement; return c.matches('td') ? `${c.closest('.file').dataset.path}:${c.dataset.side === 'LEFT' ? '-' : ''}${c.dataset.line}` : c.id || c.className })
test('one cursor: n p, arrows, a range, c, and exactly one stop for Tab', async (t) => {
  const { p, ok } = await open(t, three()); await p.waitForSelector('.diff'); await until(async () => await p.locator('.diff td[tabindex="0"]').count() === 1); const go = async (k, want) => { await p.keyboard.press(k); await until(async () => await at(p) === want, `${k} → ${want}, but ${await at(p)}`) }
  await go('n', 'src/a.ts:-61'); await go('ArrowDown', 'src/a.ts:61'); await go('n', 'src/a.ts:122'); await go('n', 'src/b.ts:1'); await go('p', 'src/a.ts:122'); await go('n', 'src/b.ts:1'); await go('n', 'src/c.ts:21'); await p.keyboard.press('n'); await p.waitForSelector('text=That was the last change'); assert.equal(await at(p), 'src/c.ts:21')
  assert.equal(await p.locator('.diff [tabindex="0"]').count(), 1); assert.match(await p.getAttribute('.cur', 'aria-label'), /^Line 21, added: const target/); assert.equal(await p.locator('.files a[aria-current]').getAttribute('data-file'), 'src/c.ts')
  await go('p', 'src/b.ts:1'); await go('Shift+ArrowDown', 'src/b.ts:2'); await go('Shift+ArrowDown', 'src/b.ts:3'); assert.equal(await p.locator('.sel').count(), 2); await p.keyboard.press('c'); await p.waitForSelector('form.note'); assert.match(await p.textContent('form.note'), /lines 1–3/); assert.equal(await at(p), await p.evaluate(() => document.querySelector('[data-text=note]').className)); ok()
})
test('N goes to threads and notes, e to the next file nobody has seen', async (t) => {
  const { p, gh, ok } = await open(t, null); await p.waitForSelector('.thread'); await p.keyboard.press('Shift+N'); await until(async () => await at(p) === 'src/sum.ts:30')
  await p.keyboard.press('e'); await p.waitForSelector('text=1 of 3 seen'); await until(() => gh.writes.length === 1); assert.equal(gh.writes[0].path, 'src/sum.ts'); await p.keyboard.press('e'); await p.waitForSelector('text=2 of 3 seen'); await p.keyboard.press('e'); await p.waitForSelector('text=You have seen every file'); assert.equal(new Set(gh.writes.map((w) => w.path)).size, 3); ok()
})
test('search finds text in files that are not drawn and goes from hit to hit', async (t) => {
  const many = [...Array.from({ length: 12 }, (_, k) => file(`src/f${k}.ts`, added(lines(200, 'q')), { status: 'added' })), ...three()]; const { p, ok } = await open(t, many); await p.waitForSelector('.diff'); await p.keyboard.press('/'); assert.equal(await at(p), 'find')
  await p.keyboard.type('TARGET'); await p.waitForSelector('.hits >> text=1 line'); assert.deepEqual(await p.$$eval('.files a', (l) => l.map((a) => a.dataset.file)), ['src/c.ts']); await p.keyboard.press('Enter'); await until(() => p.evaluate(() => { const c = document.querySelector('.cur'); const r = c?.getBoundingClientRect(); return c?.dataset.line === '21' && r.top > 0 && r.bottom < innerHeight }))
  await p.fill('#find', 'second'); await p.keyboard.press('Enter'); await until(async () => await p.getAttribute('.cur', 'data-line') === '122'); await p.keyboard.press('Escape'); assert.equal(await p.locator('.files a').count(), 15); ok()
})
test('an address with a line opens hidden lines first, and a line can be copied as a link', async (t) => {
  const { p, ok } = await open(t, three(), { path: '/1/code#src/a.ts:90' }); await p.waitForSelector('.cur'); assert.equal(await p.getAttribute('.cur', 'data-line'), '90'); assert.match(await p.textContent('.cur'), /const b29 = 29/); assert.ok(await p.evaluate(() => { const r = document.querySelector('.cur').getBoundingClientRect(); return r.top > 100 && r.bottom < innerHeight - 100 }))
  assert.equal(await p.locator('.num[data-line="100"]').count() > 0 && await p.locator('[data-path="src/a.ts"] .gap').count() > 1, true); await p.keyboard.press('y'); await p.waitForSelector('text=Copied'); assert.match(await p.evaluate(() => navigator.clipboard.readText()), /\/1\/code#src\/a\.ts:90$/)
  await p.goto(p.url().replace(/#.*/, '#src/a.ts:-61')); await until(async () => await p.getAttribute('.cur', 'data-side') === 'LEFT'); await p.goto(p.url().replace(/#.*/, '#src/a.ts:999')); await p.waitForSelector('text=Line 999 is not in this file'); ok()
})
test('a file named beside a function opens at the function', async (t) => {
  const { p, ok } = await open(t, three()); await p.waitForSelector('.diff'); await p.evaluate(async () => { const { md } = await import('/util.js'); const d = document.createElement('div'); d.id = 'says'; d.innerHTML = md('- `b.ts`: `total()` counts them, `c.ts` has `target`'); document.querySelector('.pages').prepend(d) })
  await p.click('#says a[data-file="src/b.ts"]'); await until(async () => await at(p) === 'src/b.ts:1'); await p.evaluate(() => document.querySelector('#says a[data-file="src/c.ts"]').click()); await until(async () => await at(p) === 'src/c.ts:21'); ok()
})
test('opening lines goes both ways and keeps the code where it was', async (t) => {
  const f = file('src/a.ts', [['+', 'top'], ...same(lines(300)), ['+', 'low'], ...same(lines(90, 'z'))]); const { p, ok } = await open(t, [f, file('src/new.ts', added(lines(5)), { status: 'added' })]); await p.waitForSelector('.diff'); const gap = p.locator('.gap').first()
  assert.match(await gap.textContent(), /Show 40 more ↓Show 40 more ↑294 lines hidden/); assert.equal(await p.locator('[data-path="src/new.ts"] .gap').count(), 0)
  const y = (n) => p.evaluate((n) => document.querySelector(`.num[data-side=RIGHT][data-line="${n}"]`)?.getBoundingClientRect().top, n); let was = await y(4); await gap.locator('button').nth(0).click(); await until(async () => await y(44)); assert.equal(await y(4), was); assert.equal(await y(45), undefined)
  await p.locator('.gap').first().locator('button').nth(1).scrollIntoViewIfNeeded(); was = await y(299); await p.locator('.gap').first().locator('button').nth(1).click(); await until(async () => await y(259)); assert.ok(Math.abs(await y(299) - was) < 1.5); assert.equal(await y(258), undefined)
  const end = () => p.locator('.gap').last(); assert.match(await end().textContent(), /^Show 40 more87 lines hidden$/); await end().locator('button').click(); await p.click('text=Show 47 lines'); await until(async () => await p.locator('.gap').count() === 1); assert.match(await end().textContent(), /214 lines hidden/); ok()
})
test('resolving a thread keeps the place, the rows and half-typed text', async (t) => {
  const pad = Array.from({ length: 6 }, (_, k) => file(`src/f${k}.ts`, added(lines(120)), { status: 'added' })); const sum = file('src/sum.ts', [...same(lines(27)), ...added(lines(8, 'v')), ...same(lines(30, 'w'))]); const { p, gh, ok } = await open(t, [...pad, sum, file('src/z.ts', added(lines(200)), { status: 'added' })])
  await p.waitForSelector('.diff'); await p.evaluate(() => document.querySelector('.file:nth-of-type(7)').scrollIntoView()); await p.waitForSelector('.thread'); await p.waitForTimeout(300); await p.evaluate(() => { window.row = document.querySelector('[data-path="src/sum.ts"] .num[data-line="29"]'); window.y = row.getBoundingClientRect().top })
  await p.click('.thread >> text=Resolve'); await p.waitForSelector('.thread.solved', { state: 'attached' }); await until(() => gh.writes.length === 1); await p.waitForTimeout(400); assert.ok(await p.evaluate(() => row.isConnected && Math.abs(row.getBoundingClientRect().top - y) < 2)); ok()
})
test('the page has its real length before the code is drawn', async (t) => {
  const { p, ok } = await open(t, [...special(), ...Array.from({ length: 10 }, (_, k) => file(`src/wide${k}.ts`, added(Array.from({ length: 200 }, (_, i) => '  '.repeat(i % 9) + 'word '.repeat(i % 60))), { status: 'added' }))]); await p.waitForSelector('.diff'); const h = () => p.evaluate(() => document.documentElement.scrollHeight); const was = await h(); await drawAll(p); const now = await h(); assert.ok(Math.abs(now / was - 1) < 0.03, `${was} → ${now}`); ok()
})
test('what a file header says: changed since seen, deleted, newline at the end', async (t) => {
  const l = special(); l[3].viewed = 'DISMISSED'; const { p, ok } = await open(t, l); await p.waitForSelector('.diff'); assert.match(await p.textContent('[data-path="src/long.ts"] header'), /changed since you saw it/); assert.match(await p.textContent('.files [data-file="src/long.ts"]'), /new/); assert.match(await p.textContent('[data-path="src/renamed.ts"] header'), /was was\.ts/)
  await p.evaluate(() => document.querySelector('[data-path="src/end.ts"]').scrollIntoView()); await p.waitForSelector('text=no newline at the end'); ok()
})
test('one commit on its own, and back to everything', async (t) => {
  const { p, ok } = await open(t, null); await p.waitForSelector('.diff'); await p.evaluate(async () => { const { acts, pr } = await import('/state.js'); const b = document.createElement('button'); b.dataset.sha = pr.commits[1].sha; acts.commit(b) })
  await p.waitForSelector('button[aria-pressed=true] >> text=Commit aaaaaaa'); assert.equal(await p.locator('.file').count(), 1); assert.equal(await p.locator('.thread').count(), 0); await p.click('text=Everything'); await p.waitForSelector('.thread'); assert.equal(await p.locator('.file').count(), 3); ok()
})
test('selecting code in Split copies one side only', async (t) => {
  const { p, ok } = await open(t, [file('src/a.ts', [...same(lines(5)), ['-', 'const was = 1'], ['+', 'const is = 2'], ...same(lines(5, 'b'))])], { width: 1800, two: true }); await p.waitForSelector('.diff'); const box = (l) => p.locator(`.src[data-side=RIGHT][data-line="${l}"] code`).boundingBox()
  const a = await box(5); const b = await box(7); await p.mouse.move(a.x + 1, a.y + 10); await p.mouse.down(); await p.mouse.move(b.x + 100, b.y + 10, { steps: 5 }); await p.mouse.up(); await p.keyboard.press('Control+C'); const got = await p.evaluate(() => navigator.clipboard.readText()); assert.match(got, /^const row5 = 5\s+const is = 2\s+const b1/); assert.ok(!/was/.test(got)); ok()
})
test('phone: the list is folded, one number per line, Seen goes on to the next file', async (t) => {
  const { p, gh, ok } = await open(t, three(), { width: 390, height: 844, touch: true }); await p.waitForSelector('.diff'); assert.equal(await p.isVisible('.files .in'), false); assert.ok(await p.evaluate(() => document.querySelector('.file').getBoundingClientRect().top < 220)); assert.equal(await p.locator('.diff tr:not(.gap):not(.under)').first().locator('td').count(), 2)
  await p.click('.files >> text=Files'); await p.waitForSelector('.files .in', { state: 'visible' }); await p.click('.files a[data-file="src/b.ts"]'); await until(async () => !await p.isVisible('.files .in')); await until(() => p.evaluate(() => Math.abs(document.querySelector('[data-path="src/b.ts"]').getBoundingClientRect().top - document.querySelector('#top').offsetHeight) < 12))
  await p.click('[data-path="src/b.ts"] .seenbox'); await until(() => gh.writes.length === 1); await until(() => p.evaluate(() => { const r = document.querySelector('[data-path="src/c.ts"]').getBoundingClientRect(); return r.top > 0 && r.top < 700 })); assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  assert.deepEqual(await p.$$eval('.file button:not(.from), .seenbox, .files button', (l) => l.filter((x) => x.checkVisibility() && x.getBoundingClientRect().height < 43.5).map((x) => x.outerHTML.slice(0, 80))), []); ok()
})
test('phone: a long file name is whole in its header, and the list lies over the code also in landscape', async (t) => {
  const long = 'src/current-subscription-settings-section.service.ts'; const { p, ok } = await open(t, [file(long, added(lines(200)), { status: 'added' }), ...three()], { width: 390, height: 844, touch: true }); await p.waitForSelector('.diff')
  assert.ok(await p.evaluate(() => { const b = document.querySelector('.file .path b'); return b.scrollWidth <= b.clientWidth + 1 && b.textContent === 'current-subscription-settings-section.service.ts' && b.getBoundingClientRect().right <= document.querySelector('.file .seenbox').getBoundingClientRect().left }))
  await p.setViewportSize({ width: 844, height: 390 }); await p.evaluate(() => document.querySelector('.file:nth-of-type(3)').scrollIntoView()); await p.waitForTimeout(400)
  await p.evaluate(() => document.querySelector('.file:nth-of-type(3) [data-act=list]').click()); await p.waitForSelector('.files.unfolded')
  assert.ok(await p.evaluate(() => { const r = document.querySelector('.files').getBoundingClientRect(); return r.top >= 0 && r.top < 200 && r.bottom >= innerHeight - 1 })); ok()
})
