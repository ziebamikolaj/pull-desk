// The demo on the website: built, served as plain files under a folder, and used like a visitor does.
import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { launch } from './browser.mjs'

const TYPES = { html: 'text/html', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', svg: 'image/svg+xml', png: 'image/png', webp: 'image/webp', woff2: 'font/woff2', json: 'application/json' }
const ROOT = path.join(import.meta.dirname, '..')

test('the demo runs in a tab, from files alone', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pull-desk-try-')); execFileSync('node', [path.join(ROOT, 'tools/try.mjs'), path.join(dir, 'pull-desk/try')])
  fs.copyFileSync(path.join(ROOT, 'site/404.html'), path.join(dir, 'pull-desk/404.html'))
  const missing = []
  const server = http.createServer((req, res) => { // as GitHub Pages does it
    let f = path.join(dir, new URL(req.url, 'http://x').pathname); if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html')
    const there = fs.existsSync(f); if (!there) missing.push(req.url)
    if (!there && !req.url.startsWith('/pull-desk/')) { res.writeHead(404); return res.end() }
    res.writeHead(there ? 200 : 404, { 'content-type': there ? TYPES[f.split('.').at(-1)] ?? 'text/plain' : 'text/html' }); res.end(fs.readFileSync(there ? f : path.join(dir, 'pull-desk/404.html')))
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve)); const home = `http://127.0.0.1:${server.address().port}`; const base = home + '/pull-desk/try'
  const b = await launch(); const c = await b.newContext({ viewport: { width: 1440, height: 900 } }); const p = await c.newPage()
  t.after(async () => { await b.close(); server.close(); fs.rmSync(dir, { recursive: true, force: true }) })
  const wrong = []; c.on('page', (x) => x.on('pageerror', (e) => wrong.push(e.message))); p.on('pageerror', (e) => wrong.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') wrong.push(m.text()) })
  c.on('request', (r) => { if (/^http/.test(r.url()) && !r.url().startsWith(home) && !r.url().startsWith('https://ziebamikolaj.github.io/pull-desk/')) wrong.push('asked elsewhere: ' + r.url()) })

  await p.goto(base + '/'); await p.waitForSelector('a[data-pr="214"]', { timeout: 15000 }).catch(() => assert.fail('no list: ' + JSON.stringify({ wrong, missing })))
  await p.click('a[data-pr="214"]'); await p.waitForSelector('h1:has-text("Tick off ingredients")'); assert.equal(p.url(), base + '/214')
  assert.equal(await p.evaluate(() => [...document.images].filter((i) => i.complete && !i.naturalWidth).length), 0, 'every picture is there')
  await p.click('nav.tabs a:has-text("Screens")'); await p.waitForSelector('text=The rest moved 116 px down', { timeout: 15000 }); assert.ok(p.url().startsWith(base + '/214/look'))

  const deep = p.url(); await p.reload(); await p.waitForSelector('text=The rest moved 116 px down', { timeout: 15000 }); assert.equal(p.url(), deep, 'a reload stays where one was')
  await p.goBack(); await p.waitForSelector('h1:has-text("Tick off ingredients")'); assert.equal(p.url(), base + '/214')

  await p.click('header.bar a.brand'); await p.waitForSelector('a[data-pr="211"]')
  const [apart] = await Promise.all([c.waitForEvent('page'), p.click('a[data-pr="211"]', { modifiers: ['ControlOrMeta'] })]); await apart.waitForSelector('h1:has-text("shared link")', { timeout: 15000 }); assert.equal(apart.url(), base + '/211'); await apart.close()

  await p.click('a[data-pr="214"]'); await p.waitForSelector('h1:has-text("Tick off ingredients")'); await p.click('.bar [data-act=merge]:not([disabled])')
  await p.click('#box button:text-is("Merge")'); await p.waitForSelector('#toast:has-text("Merged #214")', { timeout: 15000 })
  await p.goto(base + '/'); await p.waitForSelector('a[data-pr="214"]', { timeout: 15000 }) // nothing stays: a new visit starts from the beginning

  await p.goto(home + '/pull-desk/no-such-page'); await p.waitForSelector('h1'); assert.equal(new URL(p.url()).pathname, '/pull-desk/no-such-page', 'other missing pages stay missing')
  assert.deepEqual(wrong.filter((x) => !/status of 404/.test(x)), []); assert.deepEqual(missing.filter((x) => !/^\/pull-desk\/(?:try\/21[14]|no-such-page)/.test(x) && x !== '/favicon.ico'), [])
})
