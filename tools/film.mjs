// node tools/film.mjs [name]...: films the README's moving pictures from the demo, light and dark. Needed only after a change to the pages.
// Starts its own demos from port 8950 on, needs a browser (see test/browser.mjs) and ffmpeg.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync, spawn } from 'node:child_process'
import { launch } from '../test/browser.mjs'

const ROOT = path.join(import.meta.dirname, '..'); const OUT = path.join(ROOT, 'site/img'); const only = process.argv.slice(2)
const SIZE = { width: 1200, height: 720 }; const STEP = 0.04 // seconds a frame of a movement is shown
const POINTER = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="26" height="30" viewBox="0 0 26 30"><path d="M3 2v21l5.500-5 3.500 8.500 4-1.700-3.500-8.300H20z" fill="#111" stroke="#fff" stroke-width="2" stroke-linejoin="round"/></svg>')

/** One film: every picture is kept once, with how long it is shown, so a quiet moment costs nothing. */
async function camera (page, dir) {
  const frames = []; let at = { x: 620, y: 560 }
  const show = () => page.evaluate(({ at, src }) => {
    let i = document.querySelector('#film-pointer')
    if (!i) { i = new Image(); i.id = 'film-pointer'; i.src = src; i.style.cssText = 'position:fixed;margin:0;border:0;z-index:99;pointer-events:none;background:none;overflow:visible;inset:auto;padding:0' ; i.popover = 'manual' }
    // a dialog lies above everything, so the pointer has to go on top of it again
    const host = document.querySelector('dialog[open]') ?? document.body; if (i.parentNode !== host) host.append(i); if (!i.matches(':popover-open')) i.showPopover()
    i.style.left = at.x + 'px'; i.style.top = at.y + 'px'
  }, { at, src: POINTER })
  const shot = async (seconds) => { await show(); const b = await page.screenshot(); const last = frames.at(-1); if (last?.b.equals(b)) last.s += seconds; else frames.push({ b, s: seconds }) }
  const to = async (x, y, { steps = 11, drag } = {}) => { const from = at; for (let i = 1; i <= steps; i++) { const k = i / steps; const e = k < 0.5 ? 2 * k * k : 1 - (2 - 2 * k) ** 2 / 2; at = { x: from.x + (x - from.x) * e, y: from.y + (y - from.y) * e }; await page.mouse.move(at.x, at.y); if (drag) await page.waitForTimeout(16); await shot(STEP) } }
  const calm = async () => { await page.waitForSelector('#page:not(:has(> .wait))'); await page.waitForTimeout(450) }
  const middle = async (what) => { const l = typeof what === 'string' ? page.locator(what).first() : what; const r = await l.boundingBox(); return [r.x + Math.min(r.width / 2, 130), r.y + r.height / 2] }
  return {
    hold: shot, to, calm,
    click: async (what, wait = calm) => { await to(...await middle(what)); await shot(0.18); await page.mouse.down(); await page.mouse.up(); await wait() },
    drag: async (what, xs) => { const [x, y] = await middle(what); await to(x, y); await page.mouse.down(); for (const k of xs) await to(k, y, { steps: 16, drag: true }); await page.mouse.up() },
    save (file) {
      const list = frames.map((f, i) => { const n = `${String(i).padStart(4, '0')}.png`; fs.writeFileSync(path.join(dir, n), f.b); return `file '${n}'\nduration ${f.s.toFixed(3)}` }).join('\n')
      fs.writeFileSync(path.join(dir, 'list'), `${list}\nfile '${String(frames.length - 1).padStart(4, '0')}.png'\n`)
      execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'concat', '-i', path.join(dir, 'list'), '-fps_mode', 'vfr', '-vf', 'split[a][b];[a]palettegen=max_colors=160:stats_mode=full[p];[b][p]paletteuse=dither=none:diff_mode=rectangle', '-loop', '0', file])
      console.log(path.basename(file), `${frames.length} frames, ${frames.reduce((s, f) => s + f.s, 0).toFixed(1)} s, ${Math.round(fs.statSync(file).size / 1024)} kB`)
    }
  }
}

const FILMS = {
  // from the list to a decision, and on to the next one
  async tour (page, c, base) {
    await page.goto(base + '/'); await c.calm(); await c.hold(1.3)
    await c.click('text=Tick off ingredients while you cook'); await c.hold(1.2)
    await c.click('.bar >> text=Screens'); await c.hold(0.7)
    const box = await page.locator('.frame').first().boundingBox(); await c.drag('.frame .bar', [box.x + box.width * 0.86, box.x + box.width * 0.5]); await c.hold(0.9)
    await c.click('button >> text=Differences'); await c.hold(1.8)
    await c.click('.bar [data-act=merge]', () => page.waitForTimeout(500)); await c.hold(1)
    await c.click('dialog button.main'); await page.waitForSelector('#toast:has-text("Merged")'); await c.hold(2.6)
  },
  async broke (page, c, base) {
    await page.goto(base + '/208/checks'); await c.calm(); await c.hold(1)
    await c.click(page.locator('button', { hasText: /^What went wrong/ }).nth(1), async () => { await page.locator('button', { hasText: /^Hide what went wrong/ }).waitFor(); await page.waitForTimeout(400) }); await c.hold(3.2)
  },
  // somebody pushes while the merge dialog is open
  async pushed (page, c, base) {
    await page.goto(base + '/214'); await c.calm(); await c.hold(0.8)
    await c.click('.bar [data-act=merge]', () => page.waitForTimeout(500)); await c.hold(1); await c.to(818, 455); await c.hold(0.5)
    const next = { sha: 'c'.repeat(40), title: 'Ticks also in the cooking view', at: new Date().toISOString() }
    await page.route(/\/api\/pr\/214(\?|$)/, async (r) => { const a = await r.fetch(); const j = await a.json(); await r.fulfill({ response: a, json: { ...j, head: next.sha, commits: [...j.commits, next], commitCount: j.commitCount + 1 } }) })
    await page.locator('dialog .held:not(:empty)').waitFor({ timeout: 60000 }); await page.waitForTimeout(300); await c.hold(3.2)
  }
}

const b = await launch(); let port = Number(process.env.PORT ?? 8950)
async function film (name, colorScheme) {
  const at = port++; const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pull-desk-film-')) // its own demo, because a merge changes it
  const demo = spawn(process.execPath, [path.join(ROOT, 'bin/pull-desk.mjs'), '--demo', '--port', String(at)], { stdio: ['ignore', 'pipe', 'inherit'] })
  try {
    await new Promise((resolve, reject) => { demo.stdout.on('data', (d) => /Made-up data/.test(d) && resolve()); demo.on('exit', () => reject(new Error('The demo did not start.'))) })
    const context = await b.newContext({ viewport: SIZE, colorScheme }); const page = await context.newPage(); const c = await camera(page, dir)
    await FILMS[name](page, c, `http://localhost:${at}`); c.save(path.join(OUT, `${name}${colorScheme === 'dark' ? '-dark' : ''}.gif`)); await context.close()
  } finally { demo.kill(); fs.rmSync(dir, { recursive: true, force: true }) }
}
try { await Promise.all(Object.keys(FILMS).filter((n) => !only.length || only.includes(n)).flatMap((n) => ['light', 'dark'].map((s) => film(n, s)))) } finally { await b.close() }
