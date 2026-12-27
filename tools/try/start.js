// Starts the stand-in for GitHub, then the server, then the page, all in this tab. See tools/try.mjs.
import { local, listens } from 'node:http'
import { Buffer } from 'node:buffer'

const BASE = globalThis.BASE
Object.assign(globalThis, { Buffer, process: { env: { PORT: '8804', PULL_DESK_DEMO: '1', GITHUB_TOKEN: 'tok-demo', PULL_DESK_CONFIG: 'demo/config.json', PULL_DESK_CACHE: '/none' }, on () {}, exit () { throw new Error('The demo has stopped.') }, cwd: () => '/' } })
Object.defineProperty(Number.prototype, 'unref', { value () {} }) // in Node a timer is an object

// ---- the address: /pull-desk/try/214/look is /214/look for the page
const without = (p) => p === BASE ? '/' : p.startsWith(BASE + '/') ? p.slice(BASE.length) : p
globalThis.place = {
  get pathname () { return without(location.pathname) }, get search () { return location.search }, get hash () { return location.hash },
  get href () { return location.origin + this.pathname + location.search + location.hash }, set href (to) { location.href = BASE + to },
  get origin () { return location.origin + BASE } // only used to write links somebody can send
}
const full = (to) => { const u = new URL(to, place.href); return u.origin === location.origin && !u.pathname.startsWith(BASE + '/') ? BASE + u.pathname + u.search + u.hash : u.href }
for (const k of ['pushState', 'replaceState']) { const was = history[k].bind(history); history[k] = (state, _, to) => to === '' || to == null ? was(state, '') : was(state, '', full(to)) }
// a link opened in a new tab goes past the page's own handling
const outer = (e) => { const a = e.target.closest?.('a[href^="/"]'); return a && !a.getAttribute('href').startsWith(BASE + '/') ? a : null }
const apart = (e) => { const a = outer(e); if (a && (e.button === 1 || e.ctrlKey || e.metaKey || e.shiftKey)) { e.preventDefault(); e.stopPropagation(); open(full(a.getAttribute('href')), '_blank', 'noopener') } }
addEventListener('click', apart, true); addEventListener('auxclick', apart, true)
addEventListener('contextmenu', (e) => { const a = outer(e); if (!a) return; const was = a.getAttribute('href'); a.setAttribute('href', full(was)); addEventListener('pointerdown', () => a.setAttribute('href', was), { once: true, capture: true }) }, true)
// 404.html sends a reload of /try/214 here as /try/?at=/214
const at = new URLSearchParams(location.search).get('at'); if (at && /^\/(?!\/)/.test(at)) history.replaceState(null, '', at + location.hash)

// ---- what is asked of the server or of GitHub is answered in this tab
const real = globalThis.fetch.bind(globalThis)
globalThis.fetch = async (to, o) => {
  const u = String(to); if (u.startsWith('/') && !u.startsWith(BASE + '/')) return pictures(await local(8804, u, { ...o, headers: { ...o?.headers, host: 'localhost:8804', origin: 'http://localhost:8804' } }))
  const m = /^http:\/\/127\.0\.0\.1:(\d+)(.*)$/.exec(u); return m && listens(Number(m[1])) ? local(Number(m[1]), m[2], o) : real(to, o)
}
const { standIn } = await import('../demo/stand-in.mjs'); const { world } = await import('../demo/world.mjs')
// the pictures are files beside this one: their addresses in the answers are turned into those
const names = Object.keys(world.attachments); const files = Object.fromEntries(names.map((id) => [id, `${BASE}/demo/pictures/${world.attachments[id].from}`]))
async function pictures (r) { const t = await r.text(); return new Response(r.status === 204 ? null : t.replace(/\/attach\/([0-9a-f-]{36})/g, (all, id) => files[id] ?? all), { status: r.status, headers: r.headers }) }

const github = await standIn(world); Object.assign(process.env, { PULL_DESK_GITHUB_API: github.url, PULL_DESK_GITHUB_WEB: github.url })
await (await import('../src/server.mjs')).listening
await import('/app.js')
