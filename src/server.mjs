// pull-desk: one page per pull request. Local by default (acts as you, this computer only);
// with PULL_DESK_OAUTH_ID + PULL_DESK_OAUTH_SECRET + PULL_DESK_URL + PULL_DESK_KEY it runs on a server and everybody signs in with their own GitHub account.
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import crypto from 'node:crypto'
import { client, ownToken, blob, picture, sweep, forget, GitHubError, DRY, recorded } from './github.mjs'
import { config } from './setup.mjs'
import { told } from './config.mjs'
import * as P from './pr.mjs'
import { decoded } from './read.mjs'

const PORT = Number(process.env.PORT ?? 8804)
const OAUTH = process.env.PULL_DESK_OAUTH_ID ? { id: process.env.PULL_DESK_OAUTH_ID, secret: process.env.PULL_DESK_OAUTH_SECRET } : null
const LOGIN = process.env.PULL_DESK_GITHUB_LOGIN ?? 'https://github.com/login/oauth'
const HOSTED = Boolean(OAUTH)
if (HOSTED && !(OAUTH.secret && process.env.PULL_DESK_URL?.startsWith('https://') && process.env.PULL_DESK_KEY?.length >= 32)) throw new Error('A hosted page needs PULL_DESK_OAUTH_SECRET, PULL_DESK_URL (https) and PULL_DESK_KEY (32+ characters)')
const BIND = HOSTED ? (process.env.BIND ?? '0.0.0.0') : '127.0.0.1'
const ORIGINS = HOSTED ? [new URL(process.env.PULL_DESK_URL).origin] : [`http://localhost:${PORT}`, `http://127.0.0.1:${PORT}`]
const LINKS = HOSTED && config.commitLink // an address on one person's computer is no use to anybody else
const HOSTS = ORIGINS.map((o) => new URL(o).host)
const PUBLIC = path.join(import.meta.dirname, '..', 'public')
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', svg: 'image/svg+xml', woff2: 'font/woff2', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', mp4: 'video/mp4', webm: 'video/webm' }
const CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' https://avatars.githubusercontent.com data: blob:; media-src 'self'; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"

// ---- sign-in (hosted only): the GitHub token travels in a cookie only this server can read, nothing is stored here
const KEY = HOSTED ? crypto.createHash('sha256').update(process.env.PULL_DESK_KEY).digest() : null
const seal = (o) => { const iv = crypto.randomBytes(12); const c = crypto.createCipheriv('aes-256-gcm', KEY, iv); const b = Buffer.concat([c.update(JSON.stringify(o)), c.final()]); return Buffer.concat([iv, c.getAuthTag(), b]).toString('base64url') }
const unseal = (s) => { try { const b = Buffer.from(s, 'base64url'); const d = crypto.createDecipheriv('aes-256-gcm', KEY, b.subarray(0, 12)); d.setAuthTag(b.subarray(12, 28)); const o = JSON.parse(Buffer.concat([d.update(b.subarray(28)), d.final()])); return o.until > Date.now() ? o : null } catch { return null } }
const cookies = (req) => Object.fromEntries((req.headers.cookie ?? '').split(/;\s*/).filter(Boolean).map((c) => { const i = c.indexOf('='); return [c.slice(0, i), c.slice(i + 1)] }))
const cookie = (name, value, seconds) => `${name}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${seconds}`

async function session (req) {
  const token = HOSTED ? unseal(cookies(req)['__Host-pd'] ?? '')?.token : await ownToken()
  if (!token) throw new GitHubError(401, 'Sign in with GitHub first.', 'login')
  const gh = client(token); const who = crypto.createHash('sha256').update(token).digest('hex').slice(0, 16)
  const me = P.access(gh, who); me.catch(() => {}) // whoever needs it awaits it
  return { gh, who, me }
}
const safeNext = (s) => /^\/(?![/\\])[\w#/?=&.%-]*$/.test(s ?? '') ? s : '/'

async function signIn (url, req, res) {
  const go = (to, set) => { res.writeHead(302, { location: to, 'cache-control': 'no-store', ...(set ? { 'set-cookie': set } : {}) }); res.end() }
  if (url.pathname === '/login') {
    const state = crypto.randomBytes(24).toString('base64url')
    return go(LOGIN + '/authorize?' + new URLSearchParams({ client_id: OAUTH.id, scope: 'repo', state, redirect_uri: ORIGINS[0] + '/login/done' }), cookie('__Host-pd-in', seal({ state, next: safeNext(url.searchParams.get('next')), until: Date.now() + 600000 }), 600))
  }
  if (url.pathname === '/login/done') {
    const was = unseal(cookies(req)['__Host-pd-in'] ?? '')
    // an old tab, Cancel at GitHub, a code used twice: back to the page, which offers the next try
    const code = url.searchParams.get('code')
    if (!was || was.state !== url.searchParams.get('state') || !code) return go('/')
    const j = await fetch(LOGIN + '/access_token', { method: 'POST', headers: { accept: 'application/json', 'content-type': 'application/json' }, body: JSON.stringify({ client_id: OAUTH.id, client_secret: OAUTH.secret, code, redirect_uri: ORIGINS[0] + '/login/done' }), signal: AbortSignal.timeout(20000) }).then((r) => r.json()).catch(() => null)
    if (!j?.access_token) return go('/')
    const days = 30
    return go(was.next, [cookie('__Host-pd', seal({ token: j.access_token, until: Date.now() + days * 864e5 }), days * 86400), cookie('__Host-pd-in', '', 0)])
  }
}

// ---- small helpers
function send (req, res, status, type, body, headers = {}) {
  let b = Buffer.isBuffer(body) ? body : Buffer.from(body)
  const h = { 'content-type': type, 'x-content-type-options': 'nosniff', 'referrer-policy': 'same-origin', 'cross-origin-resource-policy': 'same-origin', 'content-security-policy': CSP, 'cache-control': 'no-store', ...headers }
  if (b.length > 1400 && /text|json|javascript|svg/.test(type) && /\bbr\b|gzip/.test(req.headers['accept-encoding'] ?? '')) { b = zlib.gzipSync(b, { level: 5 }); h['content-encoding'] = 'gzip'; h.vary = 'accept-encoding' }
  res.writeHead(status, { ...h, 'content-length': b.length }); res.end(req.method === 'HEAD' ? undefined : b)
}
async function readJson (req) {
  let size = 0; const parts = []
  for await (const c of req) { size += c.length; if (size > 1e6) throw new GitHubError(413, 'Too long.'); parts.push(c) }
  let b = null; try { b = JSON.parse(Buffer.concat(parts).toString() || '{}') } catch {}
  if (!b || typeof b !== 'object' || Array.isArray(b)) throw new GitHubError(400, 'Not JSON.')
  return b
}
function file (req, res, name) {
  const full = path.normalize(path.join(PUBLIC, name))
  if (!full.startsWith(PUBLIC + path.sep) || !fs.existsSync(full) || !fs.statSync(full).isFile()) return false
  const s = fs.statSync(full); const tag = `"${s.size.toString(36)}-${Math.round(s.mtimeMs).toString(36)}"`
  if (req.headers['if-none-match'] === tag) { res.writeHead(304, { etag: tag }); res.end(); return true }
  send(req, res, 200, TYPES[full.split('.').at(-1)] ?? 'application/octet-stream', fs.readFileSync(full), { etag: tag, 'cache-control': /\.woff2$/.test(name) ? 'max-age=31536000' : 'no-cache' })
  return true
}

async function api (url, req, res) {
  const json = (o, status = 200) => send(req, res, status, 'application/json; charset=utf-8', JSON.stringify(o))
  const { gh, who, me: asking } = await session(req)
  const parts = url.pathname.split('/').slice(2); const n = Number(parts[1]); const ask = url.searchParams; const one = parts[0] === 'pr' && Number.isInteger(n) && n > 0
  if (req.method === 'GET') {
    // the answer is fetched while the account is still being checked, but only sent when that went well
    const read = async (load) => { load.catch(() => {}); await asking; return json(await load) }
    const how = { quick: ask.has('quick'), fresh: ask.has('fresh') }; const commit = (name) => { const s = ask.get(name); if (!/^[0-9a-f]{40}$/.test(s ?? '')) throw new GitHubError(400, 'Not a commit.'); return s }
    if (parts[0] === 'me') { const me = await asking; return json({ ...await P.about(gh, who, me), dry: DRY, hosted: HOSTED, commitLink: LINKS, demo: process.env.PULL_DESK_DEMO === '1' }) }
    if (parts[0] === 'prs') return read(P.listPrs(gh, who, how))
    if (parts[0] === 'commit') { if (!/^[0-9a-f]{7,40}$/.test(parts[1] ?? '')) throw new GitHubError(400, 'Not a commit.'); return read(P.pullOf(gh, who, parts[1])) }
    if (parts[0] === 'recorded' && DRY) { await asking; return json(recorded) }
    if (one && !parts[2]) { P.aheadOfTime(gh, who, n); return read(P.loadPr(gh, who, n, how)) }
    if (one && parts[2] === 'files') return read(P.loadFiles(gh, who, n, ask.has('head') ? commit('head') : null))
    if (one && parts[2] === 'lines') return read(P.fileLines(gh, who, n, ask.get('path')))
    if (one && parts[2] === 'since') return read(P.since(gh, who, n, commit('sha'), ask.has('to') ? commit('to') : null))
    if (one && parts[2] === 'log') { const j = ask.get('job'); if (!/^\d+$/.test(j ?? '')) throw new GitHubError(400, 'Not a job.'); return read(P.failure(gh, who, j)) }
    if (one && parts[2] === 'deploy') return read(P.deploy(gh, who, n))
  }
  if (req.method === 'POST' && one && Object.hasOwn(P.act, parts[2] ?? '')) {
    // only this page may ask for a change: other sites can neither send this header nor claim this origin
    if (req.headers['x-pull-desk'] !== '1' || !ORIGINS.includes(req.headers.origin)) throw new GitHubError(403, 'This has to come from the page itself.')
    const b = await readJson(req); const me = await asking; let r
    // the page says whom it was opened as: after a sign-in as somebody else in another tab, nothing goes out under the new name
    const as = req.headers['x-review-login']
    if (as !== undefined && as !== me.login) throw new GitHubError(409, `You are signed in as ${me.login} now, not ${as}. Nothing was sent. Reload the page.`, 'who')
    if (['viewed', 'draft'].includes(parts[2])) b.pr = await P.nodeId(gh, who, n)
    try { r = await P.act[parts[2]](gh, n, b, { me, who, link: LINKS ? `${ORIGINS[0]}/${n}` : null }) } finally {
      // also after a refusal or a lost answer: what was known before may no longer be true
      if (parts[2] === 'viewed') forget(`|pr|${n}|viewed`); else { forget(`|pr|${n}|main`); forget('|list|'); forget(`|open|${n}`) }
    }
    console.log(new Date().toISOString(), me.login, parts[2], '#' + n, DRY ? '(dry run)' : '')
    return json({ ok: true, id: r?.id ?? null, ...(parts[2] === 'revert' ? { n: r.n } : {}) })
  }
  throw new GitHubError(404, 'Nothing here.')
}

const server = http.createServer(async (req, res) => {
  try {
    if (!URL.canParse(req.url, 'http://x')) throw new GitHubError(400, 'Not an address.')
    const url = new URL(req.url, 'http://x')
    if (url.pathname === '/health') return send(req, res, 200, 'application/json', JSON.stringify({ ok: true }))
    if (!HOSTS.includes(req.headers.host)) throw new GitHubError(421, 'Wrong address.')
    // another site can't read an answer, but asking alone tells it that this runs here and uses up the hourly limit
    if (/^\/(?:api|img|attach|pic)(?:\/|$)/.test(url.pathname) && !['same-origin', 'none', undefined].includes(req.headers['sec-fetch-site'])) throw new GitHubError(403, 'This has to come from the page itself.')
    if (HOSTED && url.pathname.startsWith('/login')) { await signIn(url, req, res); if (res.headersSent) return }
    if (HOSTED && url.pathname === '/logout' && req.method === 'POST' && ORIGINS.includes(req.headers.origin)) { res.writeHead(204, { 'set-cookie': cookie('__Host-pd', '', 0) }); return res.end() }
    if (url.pathname.startsWith('/api/')) return await api(url, req, res)
    if (!['GET', 'HEAD'].includes(req.method)) throw new GitHubError(405, 'Only reading here.')
    const img = /^\/img\/([0-9a-f]{40})\.(png|jpe?g|gif|webp|mp4|webm)$/.exec(url.pathname)
    if (img) { const { gh, me } = await session(req); await me; return send(req, res, 200, TYPES[img[2]], await blob(gh, config.repo, img[1]), { 'cache-control': 'private, max-age=31536000, immutable' }) }
    const att = /^\/attach\/([0-9a-f-]{36})$/.exec(url.pathname)
    if (att || url.pathname === '/pic') {
      const { gh, who, me } = await session(req); const { secret } = await me
      const a = await picture(gh, who, att ? `https://github.com/user-attachments/assets/${att[1]}` : url.searchParams.get('u') ?? '', secret)
      return send(req, res, 200, a.type, a.body, { 'cache-control': `private, max-age=${a.still ? 86400 : 60}` })
    }
    if (url.pathname !== '/' && file(req, res, decoded(url.pathname))) return
    if (!/\.[^/]*$|%/.test(url.pathname)) return void file(req, res, 'index.html') // the page itself says when there is nothing at an address
    throw new GitHubError(404, 'Nothing here.')
  } catch (e) {
    if (!(e instanceof GitHubError)) console.error(new Date().toISOString(), e)
    if (res.headersSent) return res.destroy()
    const status = e instanceof GitHubError ? e.status : 500
    send(req, res, status, 'application/json; charset=utf-8', JSON.stringify({ error: e instanceof GitHubError ? e.message : 'Something broke here. The server log has the details.', code: e instanceof GitHubError ? e.code : null, ...(e.more?.reset ? { reset: e.more.reset } : {}), signIn: HOSTED && status === 401, signOut: HOSTED && Boolean(e.more?.other) }))
  }
})
sweep(); setInterval(sweep, 864e5).unref()
/** Resolves when it listens. */
export const listening = new Promise((resolve) => {
  server.on('error', (e) => { console.error(e.code === 'EADDRINUSE' ? `Port ${PORT} is already in use, maybe by another pull-desk. Choose a different one: --port ${PORT + 1} (or PORT=${PORT + 1}).` : e.message); process.exit(1) })
  server.listen(PORT, BIND, () => { console.log(`pull-desk on http://${HOSTED ? BIND : 'localhost'}:${PORT} for ${config.repo}${HOSTED ? ' (GitHub sign-in)' : ''}${DRY ? ' (dry run: nothing is sent to GitHub)' : ''}`); if (process.env.PULL_DESK_DEMO !== '1') for (const line of told(config)) console.log(line); resolve(ORIGINS[0]) })
})
