// node scripts/draw-demo.mjs: draws demo/pictures from demo/pages.mjs. Needed only after a change to those pages.
import path from 'node:path'
import { launch } from '../test/browser.mjs'
import { screens, PICTURES } from '../demo/pages.mjs'
const b = await launch()
for (const [name, screen, width, height] of PICTURES) {
  const p = await b.newPage({ viewport: { width, height } }); await p.setContent(screens[screen])
  await p.screenshot({ path: path.join(import.meta.dirname, '../demo/pictures', name + '.png'), fullPage: true }); await p.close()
}
await b.close()
