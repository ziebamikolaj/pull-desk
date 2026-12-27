// Everything that talks to GitHub. Reads and writes are separate functions, so a dry run can stop every write in one place.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { config } from './setup.mjs'
import { sourceOf, typeOf } from './pictures.mjs'

const API = process.env.PULL_DESK_GITHUB_API ?? 'https://api.github.com'
export const DRY = process.env.PULL_DESK_DRY === '1' // reads are real, writes are only recorded
export const recorded = []
const run = promisify(execFile)

/** `status` is what GitHub answered, `code` is what the page can act on. */
export class GitHubError extends Error {
  constructor (status, message, code = null, more = {}) { super(message); Object.assign(this, { status, code, more }) }
}

let localToken
/** On your own computer the page acts as you: GITHUB_TOKEN when it is set, else whoever is logged in to `gh`. The token stays in this process. */
export async function ownToken () {
  const given = process.env.GITHUB_TOKEN || process.env.GH_TOKEN; if (given) return given.trim()
  localToken ??= run('gh', ['auth', 'token', '--hostname', 'github.com']).then((r) => r.stdout.trim())
  try { return await localToken } catch (e) {
    localToken = undefined
    throw e.code === 'ENOENT' ? new GitHubError(401, 'pull-desk reads GitHub with your own login, and found none. Install the GitHub CLI (https://cli.github.com) and run `gh auth login`, or set GITHUB_TOKEN.', 'login') : new GitHubError(401, 'You are not signed in to GitHub. Run `gh auth login` first, or set GITHUB_TOKEN.', 'login')
  }
}

const clock = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: config.timeZone })
function quota (r) {
  const at = Number(r?.headers.get('x-ratelimit-reset')) * 1000
  if (r?.headers.get('x-ratelimit-remaining') === '0' && at) return new GitHubError(r.status === 200 ? 429 : r.status, `GitHub’s hourly limit is used up. It resets at ${clock.format(at)}.`, 'quota', { reset: new Date(at).toISOString() })
  return new GitHubError(429, 'GitHub asks us to slow down. Try again in a minute.', 'quota')
}
const DOWN = 'GitHub did not answer. Try again in a moment.'
async function call (token, method, url, { body, accept, raw } = {}) {
  let r
  try {
    r = await fetch(API + url, {
      method,
      headers: { authorization: 'Bearer ' + token, accept: accept ?? 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', 'user-agent': 'pull-desk', ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(30000)
    })
  } catch (e) { throw new GitHubError(502, DOWN, 'down') }
  if (!r.ok) {
    let m = ''
    try { const j = await r.json(); m = [j.message, ...(j.errors ?? []).map((x) => typeof x === 'string' ? x : x.message)].filter(Boolean).join('. ') } catch {}
    if (r.status === 429 || (r.status === 403 && (r.headers.get('x-ratelimit-remaining') === '0' || r.headers.has('retry-after') || /rate limit/i.test(m)))) throw quota(r)
    if (r.status === 401) throw new GitHubError(401, 'GitHub no longer accepts this login.', 'login')
    if (r.status >= 500) throw new GitHubError(502, DOWN, 'down')
    if (r.status === 403) throw new GitHubError(403, method === 'GET' ? 'Your GitHub account can’t open this.' : 'Your GitHub account is not allowed to do this.', 'access', { said: m })
    if (r.status === 404 || r.status === 410) throw new GitHubError(r.status, 'This is no longer on GitHub.', 'gone', { said: m })
    throw new GitHubError(r.status, m || `GitHub answered ${r.status}.`, null, { said: m })
  }
  if (raw) return r
  return r.status === 204 || r.status === 205 ? null : r.json().catch(() => null)
}

export function client (token) {
  // a lost answer to a write is not a "no": it may have arrived
  const unsure = (e) => { throw e.code === 'down' ? new GitHubError(502, 'GitHub did not answer, so this may or may not have arrived. Look before you send it again.', 'down') : e }
  const gql = async (query, variables) => {
    const r = await call(token, 'POST', '/graphql', { body: { query, variables }, raw: true }); const j = await r.json().catch(() => null)
    if (!j) throw new GitHubError(502, DOWN, 'down')
    const e = j.errors?.[0]; if (!e) return j.data
    if (e.type === 'RATE_LIMITED' || /rate limit/i.test(e.message)) throw quota(r)
    if (e.type === 'NOT_FOUND') throw new GitHubError(404, 'This is no longer on GitHub.', 'gone', { said: e.message })
    if (e.type === 'FORBIDDEN') throw new GitHubError(403, 'Your GitHub account is not allowed to do this.', 'access', { said: e.message })
    throw new GitHubError(j.data ? 422 : 502, e.message, j.data ? null : 'down', { said: e.message })
  }
  return {
    token,
    get: (url, o) => call(token, 'GET', url, o),
    query: gql,
    async mutate (query, variables) {
      if (DRY) { recorded.push({ mutation: /mutation\s*\([^)]*\)\s*\{\s*(\w+)/.exec(query)?.[1], variables }); return {} }
      return gql(query, variables).catch(unsure)
    },
    async write (method, url, body) {
      if (DRY) { recorded.push({ method, url, body }); return { dry: true, merged: true, id: 0 } }
      return call(token, method, url, { body }).catch(unsure)
    },
    /** Every page of a list: the first one says how many there are, the others come side by side. */
    async all (url) {
      const page = (p) => call(token, 'GET', `${url}${url.includes('?') ? '&' : '?'}per_page=100&page=${p}`, { raw: true })
      const first = await page(1); const last = Math.min(30, Number(/[?&]page=(\d+)[^>]*>;\s*rel="last"/.exec(first.headers.get('link') ?? '')?.[1] ?? 1))
      const rest = await Promise.all(Array.from({ length: last - 1 }, (_, i) => page(i + 2)))
      return (await Promise.all([first, ...rest].map((r) => r.json()))).flat()
    }
  }
}

// ---- cache: short for things that change, forever for things addressed by their content
const memory = new Map()
const LONGEST = Number(process.env.PULL_DESK_CACHE_MS ?? Infinity) // tests don't want to wait
function begin (key, ms, load) {
  const e = memory.get(key) ?? {}; memory.set(key, e)
  e.next = load().then((value) => { Object.assign(e, { has: true, failed: false, value, until: Date.now() + Math.min(ms, LONGEST), next: null }); return value },
    (err) => { e.next = null; e.failed = true; if (!e.has && memory.get(key) === e) memory.delete(key); throw err })
  if (memory.size > 600) for (const [k, x] of memory) if (!x.next && x.until < Date.now()) memory.delete(k)
  return e.next
}
export async function cached (key, ms, load) {
  const e = memory.get(key)
  return e?.has && e.until > Date.now() ? e.value : e?.next ?? begin(key, ms, load)
}
/** The last known answer at once, while a fresh one is fetched behind it. After a failed fetch it waits, so that the failure is seen. */
export async function glance (key, ms, load) {
  const e = memory.get(key); const next = cached(key, ms, load)
  if (!e?.has || e.failed || e.until > Date.now()) return { value: await next, stale: false }
  next.catch(() => {}); return { value: e.value, stale: true }
}
/** For things that are nice to have: what is known now, or nothing yet. Never makes anybody wait. */
export function later (key, ms, load) { const next = cached(key, ms, load); next.catch(() => {}); return memory.get(key)?.value ?? null }
export const known = (key) => memory.has(key)
/** An answer that is still on its way when this is called belongs to the time before, so nobody new gets it. */
export const forget = (part) => { for (const k of memory.keys()) if (k.includes(part)) memory.delete(k) }

const DIR = process.env.PULL_DESK_CACHE || path.join(process.env.XDG_CACHE_HOME || path.join(os.homedir(), '.cache'), 'pull-desk')
/** Pictures nobody opened for a month go; they come back from GitHub when somebody does. */
export async function sweep (days = 30) {
  for (const f of await fs.promises.readdir(DIR).catch(() => [])) {
    const p = path.join(DIR, f); const s = await fs.promises.stat(p).catch(() => null)
    if (s?.isFile() && /^[0-9a-f]{40}/.test(f) && Date.now() - Math.max(s.atimeMs, s.mtimeMs) > days * 864e5) await fs.promises.unlink(p).catch(() => {})
  }
}
const going = new Map()
/** From the disk, else loaded once, however many ask at the same time. */
async function kept (name, load) {
  const file = path.join(DIR, name)
  try { return await fs.promises.readFile(file) } catch {}
  if (!going.has(name)) going.set(name, (async () => {
    const b = await load()
    await fs.promises.mkdir(DIR, { recursive: true, mode: 0o700 })
    const tmp = file + '.' + process.pid + Math.random().toString(36).slice(2)
    await fs.promises.writeFile(tmp, b, { mode: 0o600 }); await fs.promises.rename(tmp, file)
    return b
  })().finally(() => going.delete(name)))
  return going.get(name)
}
const bytes = async (r) => limited(r.body ?? [], LARGEST)
/** A file by its git hash. Code is only passed on, never written to the disk. */
export async function source (gh, repo, sha) {
  if (!/^[0-9a-f]{40}$/.test(sha)) throw new GitHubError(400, 'Not a file id.')
  return gh.get(`/repos/${repo}/git/blobs/${sha}`, { accept: 'application/vnd.github.raw+json', raw: true }).then(bytes)
}
const onlyPicture = (b) => { if (!typeOf(b)) throw new GitHubError(415, 'Not a picture.'); return b }
/** Pictures are stored under their git hash, so a stored copy can never be out of date. */
export const blob = async (gh, repo, sha) => onlyPicture(await kept(sha, () => source(gh, repo, sha).then(onlyPicture)))

// ---- pictures from a description. Only from GitHub's own hosts, only pictures, only up to a size, and the token goes to GitHub alone.
const LARGEST = 40e6
const WEB = process.env.PULL_DESK_GITHUB_WEB ?? 'https://github.com' // the tests and the demo put their stand-in here
const FROM = (u) => u.origin === WEB || (u.protocol === 'https:' && !u.port && (/^(?:raw|user-images|private-user-images|objects|media)\.githubusercontent\.com$/.test(u.host) || /^github-production-user-asset-[\w-]+\.s3\.amazonaws\.com$/.test(u.host)))
async function limited (body, most) {
  let size = 0; const parts = []
  for await (const c of body) { size += c.length; if (size > most) throw new GitHubError(413, 'This file is too big to show here.'); parts.push(c) }
  return Buffer.concat(parts)
}
/** Follows redirects by hand: each step has to be on the list, and only the first one, at github.com, ever gets the token. */
async function open (address, token) {
  let u = new URL(address)
  for (let step = 0; step < 4; step++) {
    if (!FROM(u)) throw new GitHubError(415, 'This picture is not on GitHub.')
    const r = await fetch(u, { redirect: 'manual', headers: { 'user-agent': 'pull-desk', ...(token && step === 0 && u.origin === WEB ? { authorization: 'Bearer ' + token } : {}) }, signal: AbortSignal.timeout(30000) }).catch(() => { throw new GitHubError(502, DOWN, 'down') })
    if (r.status >= 300 && r.status < 400 && r.headers.get('location')) { await r.body?.cancel(); u = new URL(r.headers.get('location'), u); continue }
    if (r.ok && Number(r.headers.get('content-length') ?? 0) <= LARGEST) return bytes(r)
    await r.body?.cancel()
    throw r.ok ? new GitHubError(413, 'This file is too big to show here.') : r.status >= 500 ? new GitHubError(502, DOWN, 'down') : new GitHubError(404, 'This picture is no longer on GitHub.', 'gone')
  }
  throw new GitHubError(502, DOWN, 'down')
}
/** A file in the repository itself. A branch name may contain "/", so its end is tried out. */
async function inRepo (gh, repo, rest) {
  const parts = rest.split('/'); const enc = (l) => l.map(encodeURIComponent).join('/')
  for (let i = 1; i <= Math.min(4, parts.length - 1); i++) {
    try { return await bytes(await gh.get(`/repos/${repo}/contents/${enc(parts.slice(i))}?ref=${encodeURIComponent(parts.slice(0, i).join('/'))}`, { accept: 'application/vnd.github.raw+json', raw: true })) } catch (e) { if (e.status !== 404) throw e }
  }
  throw new GitHubError(404, 'This picture is no longer on GitHub.', 'gone')
}
/** A picture somebody put into a text. `secret`: the repository is private, so its pictures need the reader's own access and are kept for that reader only. */
export async function picture (gh, who, address, secret) {
  const s = sourceOf(address); if (!s) throw new GitHubError(400, 'Only pictures on GitHub are shown here.')
  const own = secret && s.kind !== 'open' && (s.kind === 'attachment' || s.repo === config.repo)
  const name = crypto.createHash('sha1').update(`${own || s.kind === 'open' ? who : ''}|${s.kind === 'open' ? s.url.split('?')[0] : s.url ?? s.path}`).digest('hex') + '.pic'
  const load = () => (own && s.kind === 'file' ? inRepo(gh, config.repo, s.rest) : open(s.url ?? WEB + s.path, own ? gh.token : null)).then(onlyPicture)
  // a file on a branch can change under the same address, so it is not kept
  const still = s.kind !== 'file' || /^[0-9a-f]{40}\//.test(s.rest); const body = still ? await kept(name, load) : await load()
  return { type: typeOf(body), body, still }
}
