// node tools/smoke.mjs: packs the package as npm would, installs it into an empty folder and runs its demo. Finds what the tests can't: a file missing from "files", a command that doesn't start.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import net from 'node:net'
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'

const ROOT = path.join(import.meta.dirname, '..'); const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pull-desk-smoke-'))
const npm = (cwd, ...args) => execFileSync('npm', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], shell: process.platform === 'win32' })
const port = await new Promise((resolve) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)) }) })
let demo
try {
  const [{ filename, files }] = JSON.parse(npm(ROOT, 'pack', '--json', '--pack-destination', dir))
  const names = files.map((f) => f.path)
  for (const must of ['LICENSE', 'THIRD-PARTY-NOTICES.md', 'README.md', 'config.schema.json', 'bin/pull-desk.mjs', 'public/index.html']) assert.ok(names.includes(must), `${must} is not in the package`)
  assert.deepEqual(names.filter((f) => /^(test|tools|\.github|docs|site)\/|research|CONTRACT|\.env/.test(f)), [])
  fs.writeFileSync(path.join(dir, 'package.json'), '{"private":true}'); npm(dir, 'install', '--ignore-scripts', '--no-audit', '--no-fund', '--offline', `./${filename}`)

  const command = path.join(dir, 'node_modules', 'pull-desk', 'bin', 'pull-desk.mjs'); const base = `http://localhost:${port}`
  // no login, no `gh`, no cache of somebody
  demo = spawn(process.execPath, [command, '--demo', '--port', String(port)], { cwd: dir, env: { HOME: dir, USERPROFILE: dir, SystemRoot: process.env.SystemRoot, TEMP: os.tmpdir() }, stdio: ['ignore', 'pipe', 'inherit'] })
  await new Promise((resolve, reject) => { demo.stdout.once('data', resolve); demo.once('exit', (code) => reject(new Error(`The demo stopped with ${code}.`))); setTimeout(() => reject(new Error('The demo did not start in 20 seconds.')), 20000).unref() })
  const get = async (at) => { const r = await fetch(base + at); assert.equal(r.status, 200, `${at} answered ${r.status}`); return r }
  assert.match(await (await get('/')).text(), /<script[^>]+app\.js/); for (const at of ['/app.js', '/vendor/purify.js', '/css/base.css', '/fonts/instrument-sans-latin-wght-normal.woff2']) await get(at)
  assert.equal((await (await get('/api/me')).json()).demo, true)
  const { open } = await (await get('/api/prs')).json(); assert.ok(open.length > 3)
  for (const { n } of open) { const p = await (await get(`/api/pr/${n}`)).json(); assert.equal(p.n, n); assert.ok((await (await get(`/api/pr/${n}/files?head=${p.head}`)).json()).length); for (const s of p.shots ?? []) for (const x of s.sizes) for (const at of [x.before, x.after]) if (at) await get(at) }
  console.log(`${filename}: ${names.length} files, the demo runs on Node ${process.versions.node} with ${open.length} pull requests.`)
} finally {
  if (demo?.exitCode === null) { const gone = new Promise((resolve) => demo.once('exit', resolve)); demo.kill(); await gone }
  fs.rmSync(dir, { recursive: true, force: true })
}
