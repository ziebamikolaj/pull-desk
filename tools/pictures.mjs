// node tools/pictures.mjs [name]...: takes every picture of the site and the README from the demo, light and dark. Needed only after a change to the pages.
// Starts its own demo on port 8940 (PORT) and needs a browser, see test/browser.mjs.
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { launch } from '../test/browser.mjs'

const ROOT = path.join(import.meta.dirname, '..'); const OUT = path.join(ROOT, 'site/img'); fs.mkdirSync(OUT, { recursive: true })
const PORT = process.env.PORT ?? '8940'; const BASE = `http://localhost:${PORT}`; const only = process.argv.slice(2)
const WIDE = { width: 1280, height: 800 }; const PHONE = { width: 390, height: 720 }

const demo = spawn(process.execPath, [path.join(ROOT, 'bin/pull-desk.mjs'), '--demo', '--port', PORT], { stdio: ['ignore', 'pipe', 'inherit'] })
await new Promise((resolve, reject) => { demo.stdout.on('data', (d) => /Made-up data/.test(d) && resolve()); demo.on('exit', () => reject(new Error('The demo did not start.'))) })
const b = await launch()

const calm = async (p) => { await p.waitForSelector('#page:not(:has(> .wait))'); await p.waitForLoadState('networkidle'); await p.evaluate(() => document.fonts.ready); await p.waitForTimeout(500) }
/** Where an element is, with room around it, never outside the window. */
const around = async (p, selector, room = 0) => { const v = p.viewportSize(); const r = await p.locator(selector).first().boundingBox(); const x = Math.max(0, r.x - room); const y = Math.max(0, r.y - room); return { x, y, width: Math.min(v.width, r.x + r.width + room) - x, height: Math.min(v.height, r.y + r.height + room) - y } }
const wrong = async (p) => { await p.locator('button', { hasText: /^What went wrong/ }).first().click(); await p.locator('button', { hasText: /^Hide what went wrong/ }).waitFor(); await p.waitForTimeout(300); const end = await p.locator('text=From the log').first().boundingBox(); return end.y + end.height + 8 }

// name, window, address, what to do and which part to keep
const SHOTS = [
  ['screens', WIDE, '/214/look?s=recipe&w=1440&m=diff'],
  ['screens-phone', { width: 390, height: 760 }, '/214/look?s=recipe&w=390&m=diff'],
  ['queue', { width: 1280, height: 1010 }, '/'],
  ['queue-phone', { width: 390, height: 640 }, '/'],
  ['code', WIDE, '/212/code', async () => ({ x: 0, y: 53, width: 1280, height: 650 })],
  ['code-phone', PHONE, '/212/code'],
  ['checks', WIDE, '/208/checks', async (p) => ({ x: 0, y: 64, width: 1024, height: await wrong(p) - 64 })],
  ['checks-phone', PHONE, '/208/checks', async (p) => ({ x: 0, y: 97, width: 390, height: Math.min(720, await wrong(p)) - 97 })],
  ['notes', WIDE, '/211'],
  ['notes-phone', PHONE, '/211'],
  ['pushed', WIDE, '/214', async (p) => { await pushed(p); return around(p, 'dialog', 32) }],
  ['differences', { width: 1280, height: 1000 }, '/214/look?s=recipe&w=1440&m=diff', async (p) => around(p, '.frame')],
  ['wipe', WIDE, '/214/look?s=recipe&w=1440&m=wipe', half],
  ['wipe-phone', { width: 390, height: 760 }, '/214/look?s=recipe&w=390&m=wipe', half]
]
/** The line between before and after in the middle, where both sides say something. It starts at the change. */
async function half (p) { await p.focus('.frame .bar'); for (const k of ['Home', ...Array(5).fill('PageUp')]) await p.keyboard.press(k); await p.evaluate(() => document.activeElement.blur()); await p.waitForTimeout(200) }
/** Somebody pushes while the merge dialog is open: from now on GitHub's answer names another commit. */
async function pushed (p) {
  await p.locator('[data-act=merge]').first().click(); await p.locator('dialog h2').waitFor()
  const next = { sha: 'c'.repeat(40), title: 'Ticks also in the cooking view', at: new Date().toISOString() }
  await p.route(/\/api\/pr\/214(\?|$)/, async (r) => { const a = await r.fetch(); const j = await a.json(); r.fulfill({ response: a, json: { ...j, head: next.sha, commits: [...j.commits, next], commitCount: j.commitCount + 1 } }) })
  await p.locator('dialog .held:not(:empty)').waitFor({ timeout: 90000 }); await p.waitForTimeout(200)
}

const webp = async (png, file, quality = 0.86) => {
  const p = await b.newPage(); const url = await p.evaluate(async ([data, q]) => { const i = new Image(); i.src = 'data:image/png;base64,' + data; await i.decode(); const c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight; c.getContext('2d').drawImage(i, 0, 0); return c.toDataURL('image/webp', q) }, [png.toString('base64'), quality])
  fs.writeFileSync(path.join(OUT, file), Buffer.from(url.split(',')[1], 'base64')); await p.close(); console.log(file, Math.round(fs.statSync(path.join(OUT, file)).size / 1024) + ' kB')
}

try {
  for (const [name, viewport, url, act] of SHOTS) {
    if (only.length && !only.includes(name)) continue
    for (const colorScheme of ['light', 'dark']) {
      const c = await b.newContext({ viewport, colorScheme, deviceScaleFactor: 2, hasTouch: viewport.width < 500 }); const p = await c.newPage()
      await p.goto(BASE + url); await calm(p); const clip = await act?.(p)
      await webp(await p.screenshot(clip ? { clip } : {}), `${name}${colorScheme === 'dark' ? '-dark' : ''}.webp`); await c.close()
    }
  }
  if (!only.length || only.includes('pair')) await pair()
  if (!only.length || only.includes('og')) await card()
} finally { await b.close(); demo.kill() }

/** The same two pictures compared pixel by pixel at the same place: red is everything that differs. For the guide about moved content. */
async function pair () {
  const read = (side) => fs.readFileSync(path.join(ROOT, `demo/pictures/recipe-${side}-1440.png`)); const p = await b.newPage(); await p.goto(BASE)
  const r = await p.evaluate(async ([before, after]) => {
    const { changes } = await import('/compare-worker.js')
    const load = async (d) => { const i = new Image(); i.src = 'data:image/png;base64,' + d; await i.decode(); const c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight; const x = c.getContext('2d'); x.drawImage(i, 0, 0); return { c, x, w: c.width, h: c.height, d: new Uint32Array(x.getImageData(0, 0, c.width, c.height).data.buffer) } }
    const a = await load(before); const z = await load(after); let red = 0; const out = z.x.getImageData(0, 0, z.w, z.h); const px = new Uint32Array(out.data.buffer)
    const rows = new Set(); for (let y = 0; y < z.h; y++) for (let x = 0; x < z.w; x++) { const i = y * z.w + x; const same = y < a.h && x < a.w && a.d[y * a.w + x] === z.d[i]; if (!same) { red++; rows.add(y); px[i] = 0xff2a2ce0 } else { const v = z.d[i]; const g = Math.round(255 - (255 - ((v & 255) + (v >> 8 & 255) + (v >> 16 & 255)) / 3) * 0.35); px[i] = 0xff000000 | g << 16 | g << 8 | g } }
    z.x.putImageData(out, 0, 0); const found = changes(a, { ...z, d: z.d })
    return { url: z.c.toDataURL('image/png'), red, all: z.w * z.h, w: z.w, h: z.h, rows: rows.size, items: found.items.map((i) => i.box), moves: found.moves }
  }, [read('before').toString('base64'), read('after').toString('base64')])
  console.log('same place:', r.red, 'of', r.all, 'pixels differ, in', r.rows, 'of', r.h, 'rows; pull-desk:', JSON.stringify(r.items), JSON.stringify(r.moves)); await p.close()
  await webp(Buffer.from(r.url.split(',')[1], 'base64'), 'pair-naive.webp', 0.8)
  for (const side of ['before', 'after']) await webp(read(side), `pair-${side}.webp`)
}

/** The picture other sites show with a link to this one. */
async function card () {
  const c = await b.newContext({ viewport: { width: 1200, height: 630 }, colorScheme: 'light' }); const shot = await c.newPage()
  await shot.setViewportSize({ width: 1100, height: 720 }); await shot.goto(BASE + '/214/look?s=recipe&w=1440&m=wipe'); await calm(shot); await half(shot); const png = (await shot.screenshot()).toString('base64'); await shot.setViewportSize({ width: 1200, height: 630 })
  await shot.evaluate((data) => {
    document.body.innerHTML = `<div class="og"><header><img src="/icon.svg" width="56" height="56" alt=""><b>pull-desk</b></header><h1>Review GitHub pull requests on one page</h1><img class="shot" src="data:image/png;base64,${data}" alt=""></div>`
    const s = document.createElement('style'); s.textContent = 'body{overflow:hidden}.og{position:relative;width:1200px;height:630px;background:var(--stage);padding:48px 56px}.og header{display:flex;align-items:center;gap:16px}.og b{font-size:36px;line-height:56px}.og h1{font-size:46px;line-height:52px;margin:16px 0 0;letter-spacing:-.02em}.og .shot{position:absolute;left:56px;top:204px;width:1088px;border-radius:12px 12px 0 0;box-shadow:0 12px 48px #0003}'; document.head.append(s)
  }, png)
  await shot.waitForTimeout(300); await shot.screenshot({ path: path.join(OUT, 'og.png') }); await c.close(); console.log('og.png', Math.round(fs.statSync(path.join(OUT, 'og.png')).size / 1024) + ' kB')
}
