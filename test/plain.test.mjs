// An ordinary repo without any configuration, through the real page: nothing is missing, because nothing that is not there is mentioned.
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { plain, many, CONFIG } from './plain.mjs'
import { start } from './start.mjs'
import { launch } from './browser.mjs'
let browser
before(async () => { browser = await launch() }); after(() => browser.close())
async function open (t, path, more, prs, o = {}) {
  const gh = await plain(more, prs); const s = await start(gh, {}, CONFIG); const c = await browser.newContext({ viewport: { width: 1440, height: 900 }, ...o }); const p = await c.newPage(); p.setDefaultTimeout(6000); const errors = []
  p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' && !/404/.test(m.text())) errors.push(m.text()) })
  t.after(async () => { await c.close(); s.stop(); gh.close(); assert.deepEqual(errors, []) })
  const to = async (x) => { await p.goto(s.base + x); await p.waitForSelector('#page:not(:has(> .wait))'); assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'scrolls sideways: ' + x) }
  await to(path); return { p, gh, to, text: (q) => p.textContent(q).then((x) => x.replace(/\s+/g, ' ').trim()), tabs: () => p.$$eval('.tabs a', (l) => l.map((a) => a.firstChild.data)) }
}
const read = { info: { permissions: { push: false } } }

test('the queue and every part of every pull request, wide and on a phone', async (t) => {
  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    const { p, to, text, tabs } = await open(t, '/', {}, [], { viewport }); assert.match(await text('.bar'), /acme\/kit/); assert.match(await text('.groups'), /Ready for you/)
    for (const n of [3, 4, 5, 6, 7, 8]) for (const x of ['', '/code', '/talk']) { await to(`/${n}${x}`); assert.doesNotMatch(await text('body'), /Claude|staging|undefined|null|\bmain\b|Checks|Screens|Risk/) }
    await to('/3'); assert.deepEqual(await tabs(), ['Overview', 'Code', 'Comments']); assert.match(await text('.meta'), /priya/); assert.match(await text('.rest'), /^Test plan npm test Try the example from #12 by hand$/)
    await to('/3/try'); assert.match(await text('.try'), /^Try it Checked by hand1 point, 1 not checked npm test Not checked: Try the example from #12 by hand$/)
    await to('/4'); assert.deepEqual(await tabs(), ['Overview', 'Code', 'Comments']); assert.match(await text('.sum'), /The menu closes when you press Escape/); assert.doesNotMatch(await text('.over'), /Thank you/)
    await to('/5'); assert.match(await text('.sum'), /The author wrote no description/)
  }
})
test('merging into the default branch, whatever it is called', async (t) => {
  const { p, gh, text } = await open(t, '/3'); await p.click('.bar [data-act=merge]:not([disabled])'); assert.doesNotMatch(await text('dialog'), /anyway|trunk|main/); await p.click('dialog .btn.main'); await p.waitForSelector('.pill.merged'); assert.equal(gh.writes.at(-1).sha, gh.writes.at(-1).sha.slice(0, 40)); assert.equal(await p.locator('.ship *').count(), 0)
  await p.click('text=Undo this merge'); assert.match(await text('dialog'), /takes the change out of trunk again/)
})
test('a repo you can only read: you review, and nothing offers what GitHub would refuse', async (t) => {
  const { p, gh, to, text } = await open(t, '/3', read); assert.equal(await p.locator('[data-act=merge]').count(), 0); await p.click('[popovertarget=menu]'); assert.doesNotMatch(await text('#menu'), /draft|Close|Bring/); await p.keyboard.press('Escape')
  await p.click('.bar [data-act=review]'); await p.fill('#rv', 'Looks right'); await p.click('dialog [value=APPROVE]'); await p.waitForSelector('#toast.on'); assert.equal(gh.writes[0].event, 'APPROVE')
  await to('/7/talk'); assert.equal(await p.locator('.thread [data-act=resolve]').count(), 1); await p.click('[popovertarget=menu]'); assert.match(await text('#menu'), /Turn back into a draft/) // your own
})
test('no open pull request, and 200 of them', async (t) => {
  const none = await open(t, '/', { prs: () => [] }); assert.match(await none.text('#page'), /^Pull requests ?Nothing to review ?New pull requests show up here by themselves\.$/)
  const all = await open(t, '/', {}, many(194)); assert.equal(await all.p.locator('.queue a').count(), 200); assert.match(await all.text('.groups h2'), /^Ready for you ?199$/); await all.p.keyboard.press('j'); assert.equal(await all.p.evaluate(() => document.activeElement.dataset.pr), '3')
})
test('a number that is an issue leads to GitHub', async (t) => {
  const { p, text } = await open(t, '/12'); assert.match(await text('#page'), /There is no pull request 12/); assert.equal(await p.getAttribute('.door a[target]', 'href'), 'https://github.com/acme/kit/issues/12')
})
