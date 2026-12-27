// node test/shoot.mjs <base> <out> [number]... : pictures of every part, wide and phone, light and dark, for looking at them.
// Without numbers it takes the first pull request with screenshots and the first without. ONLY=list-phone,7-code picks by the start of the name, FULL=1 takes the whole page.
import fs from 'node:fs'
import { launch } from './browser.mjs'
const [base, out, ...asked] = process.argv.slice(2); fs.mkdirSync(out, { recursive: true })
const { open } = await (await fetch(base + '/api/prs')).json(); const numbers = asked.length ? asked : [...new Set([open.find((p) => p.screens), open.find((p) => !p.screens)].filter(Boolean).map((p) => p.n))]
const PARTS = ['', 'look', 'try', 'code', 'talk', 'checks']; const only = process.env.ONLY?.split(',')
const LOOKS = [['', { width: 1440, height: 900 }, 'light'], ['-dark', { width: 1440, height: 900 }, 'dark'], ['-phone', { width: 390, height: 844 }, 'light'], ['-phone-dark', { width: 390, height: 844 }, 'dark']]
const jobs = [['list', '/'], ...numbers.flatMap((n) => PARTS.map((x) => [`${n}-${x || 'over'}`, `/${n}${x && '/' + x}`]))].flatMap(([name, url]) => LOOKS.map(([more, viewport, colorScheme]) => ({ name: name + more, url, viewport, colorScheme }))).filter((j) => !only || only.some((x) => j.name.startsWith(x)))
const b = await launch()
await Promise.all([0, 1, 2].map(async () => { for (let j; (j = jobs.shift());) {
  const c = await b.newContext({ viewport: j.viewport, colorScheme: j.colorScheme }); const p = await c.newPage()
  p.on('pageerror', (e) => console.log(j.name, 'ERROR', e.message)); p.on('console', (m) => m.type() === 'error' && console.log(j.name, 'console', m.text()))
  await p.goto(base + j.url); await p.waitForSelector('#page:not(:has(> .wait))', { timeout: 15000 }).catch(() => console.log(j.name, 'still waiting')); await p.waitForLoadState('networkidle').catch(() => {}); await p.waitForTimeout(700)
  const over = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth); if (over > 0) console.log(j.name, 'sideways scroll', over)
  await p.screenshot({ path: `${out}/${j.name}.png`, fullPage: Boolean(process.env.FULL) }); await c.close()
} })); await b.close()
