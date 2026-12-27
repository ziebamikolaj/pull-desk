// Opens a headless browser on a running copy. `npx playwright-core install chromium-headless-shell` once brings the browser itself;
// CHROMIUM names another one, and any headless shell Playwright has installed before will do.
import { chromium } from 'playwright-core'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
const cache = process.env.PLAYWRIGHT_BROWSERS_PATH || path.join(os.homedir(), process.platform === 'darwin' ? 'Library/Caches' : '.cache', 'ms-playwright')
const find = (d) => { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); if (f.isDirectory()) { const x = find(p); if (x) return x } else if (/^(chrome-)?headless[-_]shell(\.exe)?$/.test(f.name)) return p } }
function installed () {
  if (process.env.CHROMIUM) return process.env.CHROMIUM
  if (fs.existsSync(chromium.executablePath())) return undefined
  const shell = fs.existsSync(cache) && fs.readdirSync(cache).filter((d) => d.startsWith('chromium_headless_shell-')).sort().at(-1)
  return shell ? find(path.join(cache, shell)) : undefined
}
export const launch = () => chromium.launch({ executablePath: installed() })
/** Before a context closes: an answer that a route still reads must not fail the file after its last test. */
export const settle = async (c) => { for (const x of [c, ...c.pages()]) await x.unrouteAll({ behavior: 'ignoreErrors' }) }
