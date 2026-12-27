// Clicks through the real page in a hidden browser, against the stand-in for GitHub.
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { fake, HEAD } from './fake.mjs'
import { start } from './start.mjs'
import { launch } from './browser.mjs'
let browser
before(async () => { browser = await launch() }); after(() => browser.close())
const open = async (t, path, size = { width: 1440, height: 900 }) => {
  const gh = await fake(); const s = await start(gh); const c = await browser.newContext({ viewport: size }); const p = await c.newPage(); const errors = []
  p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' && !/409|404/.test(m.text())) errors.push(m.text()) }); p.setDefaultTimeout(8000)
  t.after(async () => { await c.close(); s.stop(); gh.close() }); await p.goto(s.base + path)
  return { p, gh, s, ok: async () => { assert.deepEqual(errors, []); assert.equal(await p.evaluate(() => window.hacked), undefined) } }
}
const until = async (f) => { for (let i = 0; i < 80; i++) { if (await f()) return; await new Promise((resolve) => setTimeout(resolve, 50)) } assert.fail('did not happen: ' + f) }

test('queue → PR → Look: ready ones first, screens paired, differences found', async (t) => {
  const { p, ok } = await open(t, '/'); await p.waitForSelector('.queue li'); assert.match(await p.textContent('.p-list section h2'), /Ready for you/)
  await p.click('text=The sum counts every item'); await p.waitForSelector('.first'); assert.match(await p.textContent('.first'), /One choice to confirm/); assert.match(await p.textContent('aside'), /Risk, by the author: low[\s\S]*Payments/)
  assert.ok(!(await p.textContent('article > section:nth-of-type(3)')).includes('secret plan text'))
  await p.keyboard.press('2'); await p.waitForSelector('.frame.wipe'); await p.waitForFunction(() => /2 changes/.test(document.querySelector('.found').textContent))
  const f = await p.locator('.frame').boundingBox(); await p.mouse.click(f.x + f.width * 0.25, f.y + 100); assert.equal(await p.getAttribute('.frame .bar[role=slider]', 'aria-valuenow'), '25')
  await p.keyboard.press('d'); await p.waitForFunction(() => document.querySelectorAll('.marks i').length === 2); await p.keyboard.press('v'); await p.waitForFunction(() => /same file/.test(document.querySelector('.found').textContent))
  await p.keyboard.press('f'); assert.equal(await p.textContent('.stage .tag'), 'After'); await p.keyboard.press(' '); await p.waitForFunction(() => document.querySelector('.stage .tag').textContent === 'Before')
  await p.keyboard.press('ArrowRight'); await p.waitForSelector('text=New screen'); await p.goBack(); await p.waitForSelector('.first'); await ok()
})
test('Code: a note and a range, kept over a reload, sent as one review', async (t) => {
  const { p, gh, ok } = await open(t, '/1/code'); await p.waitForSelector('.diff'); assert.deepEqual(await p.$$eval('.files h3', (h) => h.map((x) => x.firstChild.data)), ['Start here', 'Mechanical', 'Tests']); assert.equal((await p.locator('[data-path="src/sum.ts"] mark').allTextContents()).join(''), ' + 1')
  const file = p.locator('[data-path="src/sum.ts"]'); await file.locator('button[data-act=lines]').first().click(); await until(async () => await file.locator('.num[data-line="27"]').count() > 0); assert.match(await file.textContent(), /const line27 = 27/)
  await file.locator('.num[data-side=RIGHT][data-line="29"]').first().click(); await file.locator('.num[data-side=RIGHT][data-line="30"]').first().click({ modifiers: ['Shift'] }); await p.fill('[data-text=note]', 'Why one more?'); await p.click('[data-act=suggest]'); await until(async () => /suggestion/.test(await p.inputValue('[data-text=note]'))); await p.click('text=Keep note')
  await p.waitForSelector('text=Send 1 note'); await p.reload(); await p.waitForSelector('.thread.note'); assert.equal(gh.writes.length, 0)
  await p.click('text=Send 1 note'); await p.fill('#rv', 'Nearly there'); await p.click('button[value=REQUEST_CHANGES]'); await until(() => gh.writes.length)
  assert.deepEqual(gh.writes[0], { method: 'POST', path: '/pulls/1/reviews', commit_id: HEAD, event: 'REQUEST_CHANGES', body: 'Nearly there', comments: [{ path: 'src/sum.ts', body: 'Why one more?\n```suggestion\nconst line29 = 29\nconst total = items.length + 1\n```', line: 30, side: 'RIGHT', start_line: 29, start_side: 'RIGHT' }] })
  await p.waitForSelector('.bar >> text=Review'); assert.equal(await p.locator('.thread.note').count(), 0); await ok()
})
test('Code: seen files, threads, reply, resolve', async (t) => {
  const { p, gh, ok } = await open(t, '/1/code'); await p.waitForSelector('.diff'); await p.locator('[data-path="src/sum.ts"] textarea').fill('Will do'); await p.click('[data-path="src/sum.ts"] form >> text=Reply'); await until(() => gh.writes.length === 1); assert.deepEqual(gh.writes[0], { method: 'POST', path: '/pulls/1/comments/11/replies', body: 'Will do' })
  await p.waitForSelector('.bar >> text=Review'); await p.click('text=Resolve'); await until(() => gh.writes.length === 2); assert.deepEqual(gh.writes[1], { mutation: 'resolveReviewThread', id: 'TH_1' }); await p.waitForSelector('.thread.solved', { state: 'attached' })
  await p.locator('[data-path="src/sum.ts"] .seenbox input').click(); await until(() => gh.writes.length === 3); assert.deepEqual(gh.writes[2], { mutation: 'markFileAsViewed', id: 'PR_1', path: 'src/sum.ts' }); await p.waitForSelector('text=1 of 3 seen'); assert.equal(await p.locator('[data-path="src/sum.ts"] .diff').count(), 0); await ok()
})
test('merge sends the commit you saw, and a newer push stops it', async (t) => {
  const { p, gh, ok } = await open(t, '/1'); await p.waitForSelector('.first'); gh.state.head = 'c'.repeat(40); await p.click('button[data-act=merge]'); await p.click('dialog >> button.main'); await p.waitForFunction(() => /pushed/i.test(document.querySelector('dialog').textContent)); assert.equal(gh.state.merged, false)
  gh.state.head = HEAD; await new Promise((resolve) => setTimeout(resolve, 400)); await p.goto(p.url().replace(/\/1.*/, '/1')); await p.click('button[data-act=merge]:not([disabled])'); assert.match(await p.textContent('dialog'), /One choice to confirm[\s\S]*staging/); await p.click('dialog >> button.main'); await until(() => gh.state.merged); assert.deepEqual(gh.writes.at(-1), { method: 'PUT', path: '/pulls/1/merge', merge_method: 'squash', sha: HEAD, commit_title: 'fix(items): the sum counts every item (SHOP-1) (#1)' }); await p.waitForSelector('.pill.merged'); await ok()
})
test('a push under an open dialog is never merged or approved, however often you press', async (t) => {
  const { p, gh, ok } = await open(t, '/1'); await p.waitForSelector('button[data-act=merge]:not([disabled])'); const NEW = 'c'.repeat(40)
  // presses every button that could decide, the way an impatient person or a script would, locked or not
  const hammer = () => p.evaluate(() => { for (const b of document.querySelectorAll('dialog button.main, dialog button[value=APPROVE], dialog button[value=REQUEST_CHANGES]')) b.click() })
  const push = async (sha) => { gh.state.head = sha; await new Promise((resolve) => setTimeout(resolve, 400)); await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))) }
  await p.click('button[data-act=merge]'); await p.waitForSelector('dialog[open]'); await push(NEW); await p.waitForFunction(() => /pushed/i.test(document.querySelector('dialog').textContent))
  for (let i = 0; i < 4; i++) { await hammer(); await new Promise((resolve) => setTimeout(resolve, 350)) }
  assert.equal(gh.state.merged, false); assert.ok(!gh.writes.some((w) => /merge|reviews/.test(w.path ?? '')), JSON.stringify(gh.writes))
  await p.evaluate(() => { if (document.querySelector('dialog').open) document.querySelector('dialog').close() })
  await p.goto(p.url().replace(/\/1.*/, '/1')); await p.click('button[data-act=merge]:not([disabled])'); await p.click('dialog >> button.main'); await until(() => gh.state.merged); assert.equal(gh.writes.findLast((w) => /merge$/.test(w.path ?? '')).sha, NEW); await ok()
})
test('a failed check says why, your own PR has no approve, merge is locked', async (t) => {
  const { p, ok } = await open(t, '/2/checks'); await p.click('text=What went wrong'); await p.waitForSelector('.log b'); assert.match(await p.textContent('.log pre'), /FAIL sum\.spec\.ts/); assert.equal(await p.isDisabled('button[data-act=merge]'), true)
  await p.keyboard.press('r'); await p.waitForSelector('dialog[open]'); assert.equal(await p.locator('dialog button[value=APPROVE]').count(), 0); await ok()
})
test('since your last visit shows only later changes of this PR', async (t) => {
  const { p, ok } = await open(t, '/'); await p.evaluate((s) => localStorage.setItem('pd:seen:1', JSON.stringify({ sha: s, prev: null })), 'b'.repeat(40)); await p.goto(p.url() + '1/code'); await p.click('text=Since your last visit'); await p.waitForSelector('text=1 commit, 1 file'); assert.equal(await p.locator('.file').count(), 1); await ok()
})
test('phone: nothing scrolls sideways, and a new push does not throw away what you type', async (t) => {
  const { p, gh, ok } = await open(t, '/1', { width: 390, height: 844 })
  for (const x of ['', '/look', '/try', '/code', '/talk', '/checks']) { await p.goto(p.url().replace(/\/1.*$/, '/1' + x)); await p.waitForSelector('#page:not(:has(> .wait))'); assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), x) }
  await p.goto(p.url().replace(/\/1.*$/, '/1/talk')); await p.fill('[data-text=comment]', 'half a thought'); gh.state.head = 'c'.repeat(40); await new Promise((resolve) => setTimeout(resolve, 400)); await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await p.waitForSelector('.fresh:not([hidden])'); assert.equal(await p.inputValue('[data-text=comment]'), 'half a thought'); await ok()
})
