// The comparison of two pictures, proven on made pairs with a known answer and on the real ones; then the Screens part of the page.
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fake } from './fake.mjs'
import { start } from './start.mjs'
import { launch, settle } from './browser.mjs'
import { changes, simple, around } from '../public/compare-worker.js'

let browser; let gh; let site
before(async () => { browser = await launch(); gh = await fake(); site = await start(gh) })
after(async () => { await browser.close(); site.stop(); gh.close() })
const open = async (t, where, o = {}, ready = '.frame') => {
  const c = await browser.newContext({ viewport: { width: 1440, height: 900 }, ...o }); const p = await c.newPage(); const errors = []; p.setDefaultTimeout(8000)
  p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' && !/40[49]/.test(m.text())) errors.push(m.text()) })
  t.after(async () => { await settle(c); await c.close() }); if (o.first) await o.first(p); await p.goto(site.base + where); await p.waitForSelector(ready)
  return { p, ok: () => assert.deepEqual(errors, []) }
}
const says = (p, re) => p.waitForFunction((s) => new RegExp(s).test(document.querySelector('.found')?.textContent), re.source)
const seam = (p) => p.getAttribute('.frame .bar', 'aria-valuenow').then(Number)
const query = (p) => Object.fromEntries(new URL(p.url()).searchParams)

// ---- the comparison itself, in plain numbers
const paper = (w, h, c = 0xfffafafa) => ({ w, h, d: new Uint32Array(w * h).fill(c) })
/** Something like a line of text: no two lines are alike, the same `seed` gives the same line. */
function line (p, x, y, w, h, seed, c = 0xff202020) {
  let r = seed * 7919 + 13
  for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) { r = (r * 1103515245 + 12345) & 0x7fffffff; if (r >> 16 & 1) p.d[j * p.w + i] = c }
  return p
}
const text = (p, shift = 0, from = 0) => { for (let k = 0; k < 20; k++) if (k * 40 + 20 + (k >= from ? shift : 0) < p.h - 20) line(p, 40, k * 40 + 20 + (k >= from ? shift : 0), 400, 14, k + 1); return p }
const covers = (l, x, y) => l.some((q) => x >= q.x && y >= q.y && x < q.x + q.w && y < q.y + q.h)

test('equal pixels are the same, one pixel is not', () => {
  assert.equal(changes(text(paper(600, 900)), text(paper(600, 900))).same, true)
  for (const c of [0xff000000, 0xfff9fafa]) for (const n of [1, 2, 3, 4, 40]) for (const f of [changes, simple]) {
    const b = text(paper(600, 900)); for (let i = 0; i < n; i++) b.d[310 * 600 + 500 + i] = c
    const r = f(text(paper(600, 900)), b); assert.equal(r.same, false); assert.equal(r.items.length, 1, `${f.name}, ${n} pixels`); assert.ok(covers(r.items[0].now, 500, 310))
  }
  const m = text(paper(600, 900), 36, 5); m.d[700 * 600 + 550] = 0xff000000; assert.ok(changes(text(paper(600, 900)), m).items.length)
})
test('what only moved is not a change, what changed inside it is', () => {
  const b = text(paper(600, 900), 36, 5); line(b, 40, 222, 400, 14, 99); const plain = changes(text(paper(600, 900)), b)
  assert.deepEqual([plain.moves[0].dx, plain.moves[0].dy], [0, 36]); assert.ok(covers(plain.items.flatMap((i) => i.now), 60, 228), 'the line that pushed the others down')
  assert.ok(!covers(plain.items.flatMap((i) => i.now), 60, 10 * 40 + 20 + 36 + 5), 'a line that only moved')
  line(b, 200, 10 * 40 + 20 + 36, 30, 14, 555, 0xff2020c0); const r = changes(text(paper(600, 900)), b); const hit = r.items.find((i) => covers(i.now, 210, 10 * 40 + 20 + 40))
  assert.ok(hit); assert.deepEqual(hit.move, [0, 36], 'the old picture is lined up with what moved')
})
test('a copy of something that is still there is new, a twin that vanished is gone', () => {
  const b = text(paper(600, 1000)); line(b, 40, 900, 400, 14, 3); const more = changes(text(paper(600, 1000)), b)
  assert.ok(covers(more.items.flatMap((i) => i.now), 60, 906)); assert.ok(covers(changes(b, text(paper(600, 1000))).items.flatMap((i) => i.was), 60, 906))
})
test('a small mark like the one in the next row is not explained away by a move further down', () => {
  const tick = (p, x, y) => { for (let j = 0; j < 14; j++) for (let i = 0; i < 14; i++) if (Math.abs(i - j) < 3 || Math.abs(i + j - 14) < 3) p.d[(y + j) * p.w + x + i] = 0xff2f8f2f; return p }
  const table = () => tick(text(paper(600, 900)), 500, 4 * 40 + 20) // row 5 has a mark, before and after
  const fewer = () => tick(text(paper(600, 900), -40, 12), 500, 4 * 40 + 20) // one row lower down is removed, the rest moves up
  const marked = (p) => tick(p, 500, 3 * 40 + 20)
  const came = changes(table(), marked(fewer())); assert.ok(covers(came.items.flatMap((i) => i.now), 507, 147), 'a mark appeared')
  const went = changes(marked(fewer()), table()); assert.ok(covers(went.items.flatMap((i) => i.was), 507, 147), 'a mark disappeared')
})
test('a large plain thing that moved, with little text on it, is still a move', () => {
  const page = (dy) => { const p = paper(900, 1000); for (let y = 100 + dy; y < 800 + dy; y++) for (let x = 60; x < 840; x++) p.d[y * 900 + x] = [0xffb0d0b0, 0xffd0b0b0, 0xffb0b0e0, 0xff90c0d0][Math.floor((y - 100 - dy) / 70) % 4]; for (let k = 0; k < 6; k++) line(p, 100, 140 + dy + k * 100, 300, 14, k + 1); return p }
  const r = changes(page(0), line(page(76), 60, 30, 400, 14, 50)); assert.deepEqual([r.moves[0]?.dx, r.moves[0]?.dy], [0, 76]); const now = r.items.flatMap((i) => i.now)
  assert.ok(covers(now, 70, 36), 'the new line'); assert.ok(!covers(now, 110, 346 + 76), 'text that only moved')
})
test('a move that nothing proves is not claimed',() => { // two flat colours, no text: anything fits anywhere
  const a = paper(600, 600); const b = paper(600, 600); for (let y = 100; y < 300; y++) for (let x = 100; x < 400; x++) b.d[y * 600 + x] = 0xffe0e0e0
  const r = changes(a, b); assert.equal(r.items.length, 1); assert.ok(covers(r.items[0].now, 110, 110) && covers(r.items[0].now, 390, 290)); assert.equal(typeof around, 'function')
})

// ---- made pages: name, before, after, where the change is in the new picture, where in the old one, how many changes at most
const rows = (n) => Array.from({ length: n }, (_, i) => i)
const row = (i, o) => `<div class="r" id="r${i}" style="height:44px;border:1px solid ${o.thin === i ? '#d2d2d2' : '#ddd'};border-radius:8px;padding:10px 14px;margin-bottom:8px;box-sizing:border-box;display:flex;gap:12px;background:${o.card === i ? o.shade : '#fff'}">${o.same ? '<span>Free slot</span>' : `<span>Row ${i + 1}: parcel ${i * 37 % 91} with ${['Anna', 'Piotr', 'Maria'][i % 3]}, <b id="w${i}" style="font-weight:400">${o.word === i ? 'canceled' : 'confirmed'}</b>${o.dot === i ? '' : `<i id="d${i}">.</i>`}</span>`}<button id="b${i}" style="margin-left:${o.btn === i ? '40px' : 'auto'};background:${o.red === i ? '#a02020' : '#24457a'};color:#fff;border:0;border-radius:6px;padding:0 12px">Edit</button></div>`
const html = (o) => `<body style="margin:0;font:15px/22px 'DejaVu Sans',sans-serif;background:${o.bg ?? '#fbfaf7'};color:#222"><div style="position:fixed;inset:0 0 auto;height:60px;border-bottom:1px solid #ddd;padding:18px 40px;box-sizing:border-box;background:#fff;z-index:2">Header Parcels Customers Files</div>
  <div style="padding:80px 40px 20px;transform:translateX(${o.sub ?? 0}px)">${o.banner ? '<div id="ban" style="background:#ffe9d6;height:32px;margin-bottom:8px;box-sizing:border-box;padding:4px 14px">New notice: three parcels were moved</div>' : ''}${(o.order ?? rows(o.rows ?? 18)).map((i) => row(i, o)).join('')}</div>
  ${o.veil ? `<div style="position:fixed;inset:0;background:#000a;z-index:3"></div><div style="position:fixed;z-index:4;left:400px;top:50%;transform:translateY(-50%);width:500px;background:#fff;border-radius:12px;padding:24px;box-sizing:border-box"><h2>Delete the parcel?</h2><p>This can not be undone.</p>${o.veil > 1 ? '<p id="more">Two paid parcels will be lost.</p>' : ''}<button>Cancel</button></div>` : ''}`
const small = { vw: 375, vh: 812 }; const sharp = { dpr: 2, vw: 800, vh: 700 }; const long = { vh: 8000, rows: 150 }
const MADE = [
  ['one letter', {}, { word: 9 }, '#w9', null, 2], ['a full stop', { dot: 12 }, {}, '#d12', null, 1], ['a card gets a shade', {}, { card: 5, shade: '#f3f3f3' }, '#r5', null, 1], ['the faintest shade there is', {}, { card: 5, shade: '#fefefe' }, '#r5', null, 2], ['the whole background', {}, { bg: '#f5f5f5' }, 'body', null, 1],
  ['a paler border', {}, { thin: 5 }, '#r5', null, 2], ['paler border and a word', {}, { thin: 5, word: 9 }, '#r5', null, 3], ['a banner pushes all down', {}, { banner: 1 }, '#ban', null, 3], ['banner and a word', {}, { banner: 1, word: 9 }, '#w9', null, 5], ['banner and a shade', {}, { banner: 1, card: 9, shade: '#f3f3f3' }, '#r9', null, 4],
  ['banner and a faint shade', {}, { banner: 1, card: 9, shade: '#fdfdfd' }, '#r9', null, 6], ['banner and a red button', {}, { banner: 1, red: 9 }, '#b9', null, 4], ['banner and a paler border', {}, { banner: 1, thin: 9 }, '#r9', null, 5], ['a button to the left', {}, { btn: 7 }, '#b7', null, 3], ['two rows swapped', {}, { order: [0, 1, 2, 3, 4, 8, 6, 7, 5, ...rows(18).slice(9)] }, '#r8', null, 4],
  ['one more equal row', { same: 1, rows: 6 }, { same: 1, rows: 7 }, '#r6', null, 2], ['one equal row less', { same: 1, rows: 7 }, { same: 1, rows: 6 }, null, '#r6', 2], ['a copy of a row', { rows: 8 }, { order: [...rows(8).slice(0, 7), 3].slice(0, 7).concat(7, 3) }, '.r:last-child', null, 2], ['a row doubled in the middle', { rows: 8 }, { order: [0, 1, 2, 3, 3, 4, 5, 6, 7] }, '.r:nth-child(5)', null, 4],
  ['one of two equal rows gone', { order: [0, 1, 2, 3, 3, 4, 5, 6, 7] }, { rows: 8 }, null, '.r:nth-child(5)', 4], ['a row gone', {}, { order: rows(18).filter((i) => i !== 5) }, null, '#r5', 4], ['scrolled', { rows: 40 }, { rows: 40, scroll: 173 }, null, null, 3], ['scrolled and a word', { rows: 40 }, { rows: 40, scroll: 173, word: 12 }, '#w12', null, 5],
  ['a third of a pixel', {}, { sub: 0.3 }, '.r', null, 9], ['one pixel', {}, { sub: 1 }, null, null, 9], ['a dialog with one more line', { veil: 1 }, { veil: 2 }, '#more', null, 4], ['twice as sharp', sharp, { ...sharp, word: 9 }, '#w9', null, 2], ['phone, one row less', { ...small, dpr: 2 }, { ...small, dpr: 2, order: rows(18).filter((i) => i !== 5) }, null, '#r5', 3], ['phone, word and banner', small, { ...small, word: 4, banner: 1 }, '#w4', null, 5], ['another height', { vh: 900 }, { vh: 1000 }, null, null, 2], ['8000 px long', long, { ...long, banner: 1, word: 90 }, '#w90', null, 5]
]
test('made pages: every change is found, and nothing is called equal', { timeout: 120000 }, async (t) => {
  const { p } = await open(t, '/11/look')
  const shoot = async (o, sel) => {
    const c = await browser.newContext({ viewport: { width: o.vw ?? 1440, height: o.vh ?? 1000 }, deviceScaleFactor: o.dpr ?? 1 }); const q = await c.newPage(); await q.setContent(html(o)); if (o.scroll) await q.evaluate((y) => scrollTo(0, y), o.scroll)
    const at = sel && await q.evaluate((s) => { const r = document.querySelector(s).getBoundingClientRect(); const d = devicePixelRatio; return { x: r.x * d, y: r.y * d, w: r.width * d, h: r.height * d } }, sel); const png = (await q.screenshot()).toString('base64'); await c.close(); return { png, at }
  }
  const meets = (l, q) => l.some((r) => r.x < q.x + q.w && q.x < r.x + r.w && r.y < q.y + q.h && q.y < r.y + r.h); const wrong = []
  for (const [name, a, b, now, was, most] of MADE) {
    const old = await shoot(a, was); const fresh = await shoot(b, now)
    const [r, quick] = await p.evaluate(async (l) => {
      const { changes, simple } = await import('/compare-worker.js'); const read = async (s) => { const i = new Image(); i.src = 'data:image/png;base64,' + s; await i.decode(); const c = new OffscreenCanvas(i.naturalWidth, i.naturalHeight).getContext('2d'); c.drawImage(i, 0, 0); return { w: i.naturalWidth, h: i.naturalHeight, d: new Uint32Array(c.getImageData(0, 0, i.naturalWidth, i.naturalHeight).data.buffer) } }
      const [x, y] = [await read(l[0]), await read(l[1])]; return [changes(x, y), simple(x, y)]
    }, [old.png, fresh.png])
    if (r.same || !r.items.length || !quick.items.length) wrong.push(`${name}: no difference`)
    if (r.items.length > most) wrong.push(`${name}: ${r.items.length} changes, ${most} are enough`)
    if (fresh.at && !meets(r.items.flatMap((i) => i.now), fresh.at)) wrong.push(`${name}: not found`)
    if (old.at && !meets(r.items.flatMap((i) => i.was), old.at)) wrong.push(`${name}: not found in the old picture`)
  }
  assert.deepEqual(wrong, [])
})

// ---- the page
test('the seam starts at the biggest change; next and previous go through them and on to the next screen', async (t) => {
  const { p, ok } = await open(t, '/1/look'); await says(p, /^2 changes$/); assert.equal(await seam(p), 25) // the red box, 300 to 420 of 1440
  await p.keyboard.press('n'); await says(p, /^1 of 2$/); assert.equal(await p.getAttribute('[data-zoom=full]', 'aria-pressed'), 'true'); assert.equal((await p.locator('.frame').boundingBox()).width, 1440)
  await p.keyboard.press('n'); await says(p, /^2 of 2$/); assert.equal(query(p).c, '2'); const spot = await p.locator('.spot i').boundingBox(); const pane = await p.locator('.pane').boundingBox(); assert.ok(spot.x > pane.x && spot.x + spot.width < pane.x + pane.width && spot.y > pane.y && spot.y + spot.height < pane.y + pane.height, 'the change is in view')
  for (const m of ['s', 'f', 'd']) { await p.keyboard.press(m); await says(p, /^2 of 2$/); assert.ok(await p.locator('.spot i').count()) }
  await p.keyboard.press('p'); await says(p, /^1 of 2$/); await p.keyboard.press('p'); await says(p, /^1 of 2$/); await p.keyboard.press('n'); await p.keyboard.press('n'); await says(p, /New screen/); assert.equal(query(p).c, undefined); ok()
})
test('the address leads to the same screen, width, mode and change', async (t) => {
  const { p, ok } = await open(t, '/1/look?s=form&w=1440&m=side&c=2'); await says(p, /^2 of 2$/); assert.equal(await p.locator('.pane').count(), 2); await p.keyboard.press('v'); await says(p, /same file/); assert.deepEqual(query(p), { s: 'form', w: '375', m: 'side' })
  await p.reload(); await says(p, /same file/); await p.goto(site.base + '/1/look?s=nothing&w=9&m=x&c=77'); await says(p, /^2 changes$/); ok()
})
test('the list says what there is to see', async (t) => {
  const { p, ok } = await open(t, '/11/look'); const at = (s) => p.locator('.screens button', { hasText: s }).locator('small')
  await p.waitForFunction(() => [...document.querySelectorAll('.screens small')].every((s) => s.textContent)); assert.match(await at('Product list').textContent(), /^\d+ changes?$/)
  assert.equal(await at('Same picture').textContent(), 'same picture twice'); assert.equal(await at('New dialog').textContent(), 'only after'); assert.equal(await at('Old table').textContent(), 'only before')
  await p.click('.screens >> text=Old table'); await says(p, /Only a “before”/); assert.equal(await p.locator('.kit .modes').count(), 0); assert.equal(await p.textContent('.stage .tag'), 'Before'); ok()
})
test('the list counts a screen that its thumbnail had compared before the open one was drawn', async (t) => {
  const slow = (p) => p.route('**/img/**', async (r) => { const res = await r.fetch(); const h = (await res.body()).readUInt32BE(20); if (h === 1000 || h === 1400) await new Promise((done) => setTimeout(done, 1500)); await r.fulfill({ response: res }).catch(() => {}) }) // the two heights of the screen that is open
  const { p, ok } = await open(t, '/11/look', { first: slow }); await says(p, /change/); const empty = p.locator('.screens button', { hasText: 'Empty list' }).locator('small')
  await p.waitForFunction(() => [...document.querySelectorAll('.screens button')].some((b) => b.textContent.includes('Empty list') && b.querySelector('small').textContent), null, { timeout: 3000 }).catch(() => {})
  assert.match(await empty.textContent(), /change|difference/); ok()
})
test('a thumbnail shows the changed part', async (t) => {
  const { p, ok } = await open(t, '/1', {}, '.strip .thumb.crop'); const w = await p.$eval('.strip .crop', (e) => e.querySelector('img').clientWidth / e.clientWidth); assert.ok(w > 1.5, 'closer than the whole screen')
  await p.click('.strip a'); await p.waitForSelector('.frame'); ok()
})
test('the line on a thumbnail can be pulled, and a click still opens the screen', async (t) => {
  const { p, ok } = await open(t, '/1', {}, '.strip .thumb.crop'); const at = () => p.$eval('.strip .crop', (e) => parseFloat(e.style.getPropertyValue('--at')) || 50); const box = await p.locator('.strip .crop').first().boundingBox(); const y = box.y + 30
  const cuts = () => p.$$eval('.strip .crop img', (all) => all.slice(0, 2).map((i) => getComputedStyle(i).clipPath)); const was = JSON.stringify(await cuts())
  await p.mouse.move(box.x + box.width / 2, y); await p.mouse.down(); await p.mouse.move(box.x + box.width * 0.6, y); await p.mouse.move(box.x + box.width * 0.8, y); await p.mouse.up()
  assert.ok(Math.abs(await at() - 80) < 1, 'the line is where the pointer let go'); assert.notEqual(JSON.stringify(await cuts()), was, 'and the pictures are cut there'); assert.equal(new URL(p.url()).pathname, '/1', 'pulling opens nothing')
  await p.click('nav.tabs a:has-text("Code")'); await p.click('nav.tabs a:has-text("Overview")'); await p.waitForSelector('.strip .crop'); assert.ok(Math.abs(await at() - 80) < 1, 'it stays there')
  await p.mouse.click(box.x + 20, y); await p.waitForSelector('.frame'); assert.equal(new URL(p.url()).pathname, '/1/look'); ok()
})
test('a finger pulls the handle of a thumbnail', async (t) => {
  const { p, ok } = await open(t, '/1', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }, '.strip .thumb.crop'); await p.locator('.strip .crop').first().scrollIntoViewIfNeeded(); const box = await p.locator('.strip .grip').first().boundingBox(); const all = await p.locator('.strip .crop').first().boundingBox()
  assert.ok(box.width >= 44); const cdp = await p.context().newCDPSession(p); const x = box.x + 22; const y = box.y + box.height / 2; const touch = (type, tx) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: tx, y }] })
  await touch('touchStart', x); for (let i = 1; i <= 5; i++) await touch('touchMove', x - all.width * 0.06 * i); await touch('touchEnd')
  assert.ok(Math.abs(await p.$eval('.strip .crop', (e) => parseFloat(e.style.getPropertyValue('--at'))) - 20) < 3); assert.equal(new URL(p.url()).pathname, '/1'); ok()
})
test('arrows move a zoomed picture before they change the screen', async (t) => {
  const { p, ok } = await open(t, '/1/look'); await says(p, /changes/); await p.click('[data-zoom=full]'); const left = () => p.$eval('.pane', (e) => e.scrollLeft); await p.$eval('.pane', (e) => e.scrollTo(0, 0))
  await p.keyboard.press('ArrowRight'); assert.ok(await left() > 0); assert.equal(query(p).s, 'form'); await p.$eval('.pane', (e) => e.scrollTo(9999, 0)); await p.keyboard.press('ArrowRight'); await says(p, /New screen/)
  await p.click('[data-zoom=fit]'); await p.keyboard.press('ArrowLeft'); await says(p, /changes/); ok()
})
test('the seam by keyboard, and side by side scrolls together', async (t) => {
  const { p, ok } = await open(t, '/1/look'); await says(p, /changes/); await p.focus('.frame .bar'); await p.keyboard.press('Home'); assert.equal(await seam(p), 0); await p.keyboard.press('PageUp'); assert.equal(await seam(p), 10); assert.equal(query(p).s, 'form')
  await p.keyboard.press('s'); await p.click('[data-zoom=full]'); await p.locator('.pane').first().evaluate((e) => e.scrollTo(200, 40)); await p.waitForFunction(() => [...document.querySelectorAll('.pane')].every((e) => e.scrollLeft === 200)); ok()
})
test('a note on a picture stays over a reload and goes out with the review', async (t) => {
  const { p, ok } = await open(t, '/1/look?s=form&c=2'); await says(p, /^2 of 2$/); const w = gh.writes.length; await p.keyboard.press('c'); await p.fill('.jots textarea', 'This blue box is new?'); await p.keyboard.press('Control+Enter'); await p.waitForSelector('.jots .note >> text=This blue box')
  assert.match(await p.textContent('.jots'), /Screens: Form, Desktop 1440, change 2/); const box = await p.locator('.jots').boundingBox(); const pane = await p.locator('.pane').boundingBox(); assert.ok(pane.x + pane.width <= box.x + 1, 'the note covers nothing')
  await p.reload(); await p.waitForSelector('.jots .note'); await p.keyboard.press('ArrowRight'); assert.equal(gh.writes.length, w)
  await p.keyboard.press('r'); await p.waitForSelector('dialog[open]'); await p.click('dialog button[value=COMMENT]'); for (let i = 0; i < 80 && gh.writes.length === w; i++) await p.waitForTimeout(50)
  assert.match(JSON.stringify(gh.writes.slice(w)), /Screens: Form, Desktop 1440, change 2.*This blue box is new\?/); ok()
})
test('phone: the phone picture over the whole width, a finger pulls only the handle, everything is big enough', async (t) => {
  const { p, ok } = await open(t, '/1/look', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }); assert.equal(query(p).w, '375'); assert.ok((await p.locator('.frame').boundingBox()).width >= 374)
  await p.selectOption('.pick', '0'); await p.click('.onewidth'); await says(p, /changes/); const at = await seam(p); const f = await p.locator('.frame').boundingBox(); await p.touchscreen.tap(f.x + f.width * 0.8, f.y + 60); assert.equal(await seam(p), 80); assert.notEqual(at, 80)
  assert.equal(await p.$eval('.frame', (e) => getComputedStyle(e).touchAction), 'auto'); assert.equal(await p.$eval('.frame .bar', (e) => e.offsetWidth), 44)
  assert.deepEqual(await p.$$eval('.look button, .look select', (l) => l.filter((b) => b.offsetWidth && (b.offsetHeight < 44 || b.offsetWidth < 40)).map((b) => b.outerHTML)), []); assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); ok()
})
test('without a worker, or with one that never answers, the simple comparison still counts', async (t) => {
  const none = await open(t, '/1/look', { first: (p) => p.addInitScript(() => { window.Worker = class { constructor () { throw new Error('no') } } }) }); await says(none.p, /^2 places differ$/); await none.p.keyboard.press('n'); await says(none.p, /^1 of 2$/); none.ok()
  const slow = await open(t, '/1/look', { first: (p) => p.addInitScript(() => { window.Worker = class { postMessage (m) { this.onmessage({ data: { id: m.id, loaded: true } }); this.onmessage({ data: { id: m.id, first: { simple: true, same: false, moves: [], w: 1440, h: 800, aw: 1440, ah: 800, items: [{ kind: 'changed', now: [], was: [], move: [0, 0], px: 9, box: { x: 10, y: 10, w: 20, h: 20 } }] } } }) } terminate () {} } }) })
  await slow.p.waitForSelector('.frame'); await says(slow.p, /^1 place differs$/); slow.ok()
})
test('a picture that does not load can be asked for again', async (t) => {
  let broken = true; const { p } = await open(t, '/1/look', { first: (q) => q.route('**/img/**', (r) => broken ? r.abort() : r.continue()) }, '[data-retry]'); broken = false; await p.click('[data-retry]'); await p.waitForSelector('.frame')
})
test('a sent note leaves the picture at once', async (t) => {
  const { p, ok } = await open(t, '/1/look?s=form'); await says(p, /changes/); const w = gh.writes.length; await p.keyboard.press('c'); await p.fill('.jots textarea', 'Sent once'); await p.keyboard.press('Control+Enter'); await p.waitForSelector('.jots .note >> text=Sent once')
  await p.keyboard.press('r'); await p.click('dialog button[value=COMMENT]'); for (let i = 0; i < 80 && gh.writes.length === w; i++) await p.waitForTimeout(50); await p.waitForSelector('#toast >> text=Review sent')
  await p.waitForFunction(() => !document.querySelector('.jots [data-draft]'), null, { timeout: 2000 }); ok()
})
test('a half-written note stays with its screen', async (t) => {
  const { p, ok } = await open(t, '/1/look?s=form'); await says(p, /changes/); await p.keyboard.press('c'); await p.fill('.jots textarea', 'TEXT FOR A')
  await p.click('.screens button >> nth=1'); await p.click('[data-act=shotnote]'); await p.waitForSelector('.jots textarea'); assert.equal(await p.inputValue('.jots textarea'), '')
  const kept = await p.evaluate(() => JSON.parse(localStorage.getItem('pd:drafts:1'))); assert.deepEqual(kept.map((d) => [d.body, d.shot.split('/').at(-1)]), [['TEXT FOR A', 'form']])
  await p.evaluate(() => localStorage.clear()); ok()
})
test('the change you step to is in the middle of every pane', async (t) => {
  for (const [viewport, mode] of [[{ width: 1440, height: 900 }, 's'], [{ width: 720, height: 450 }, 'w']]) {
    const { p, ok } = await open(t, '/11/look', { viewport }); await says(p, /change/); await p.keyboard.press(mode); await p.keyboard.press('n'); await says(p, /^1 of \d+$/)
    for (let k = 0; k < 9; k++) {
      const off = await p.$$eval('.pane', (l) => l.map((pane) => { const s = pane.querySelector('.spot i').getBoundingClientRect(); const q = pane.getBoundingClientRect()
        const miss = (at, size, scroll, max) => { const d = at - size / 2; return d > 3 ? scroll < max - 1 && d > 3 : d < -3 && scroll > 1 } // off centre although there was room to scroll
        return [miss(s.x + s.width / 2 - q.x, pane.clientWidth, pane.scrollLeft, pane.scrollWidth - pane.clientWidth), miss(s.y + s.height / 2 - q.y, pane.clientHeight, pane.scrollTop, pane.scrollHeight - pane.clientHeight)] }))
      assert.ok(off.every((x) => !x[0] && !x[1]), `${mode} at ${viewport.width}: ${await p.textContent('.found')} ${JSON.stringify(off)}`)
      const was = await p.textContent('.found'); await p.click('.steps [data-change="1"]'); await p.waitForFunction((w) => document.querySelector('.found')?.textContent !== w, was).catch(() => {}); await says(p, / of /).catch(() => {}); if (!/ of /.test(await p.textContent('.found'))) break
    }
    ok()
  }
})
