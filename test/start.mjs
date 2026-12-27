import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import net from 'node:net'
/** A port nobody uses, given out by the system. */
export const free = () => new Promise((resolve) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)) }) })
/** Everything a repo can set up, so that every part of the page has something to show. */
const CONFIG = {
  repo: 'acme/shop', timeZone: 'Europe/Berlin', issueUrl: 'https://tracker.example.com/browse/{id}', afterMerge: 'Merging to main deploys to staging.', live: { name: 'Staging', url: 'https://staging.example.com', workflow: 'deploy.yml' },
  preview: { url: 'https://pr{n}.preview.example.com', bot: 'shop-previews' }, accounts: [{ role: 'Customer', login: 'customer@example.com', password: 'only-in-previews' }], reviewer: { name: 'Claude', check: 'Claude review', label: 'claude-review' }, screenshots: { branch: 'pr-assets' }
}
/** Starts the real server against the stand-in, with a `gh` that hands out a test login. `config` replaces the whole one above. */
export async function start (gh, env = {}, config = CONFIG) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pull-desk-')); fs.writeFileSync(path.join(dir, 'gh'), '#!/bin/sh\necho tok-me\n', { mode: 0o755 }); fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify(config))
  const port = await free(); const base = `http://localhost:${port}`
  const p = spawn(process.execPath, [path.join(import.meta.dirname, '../src/server.mjs')], { cwd: dir, env: { PATH: dir + ':' + process.env.PATH, HOME: dir, PULL_DESK_CONFIG: path.join(dir, 'config.json'), PORT: port, PULL_DESK_GITHUB_API: gh.url, PULL_DESK_GITHUB_LOGIN: gh.url + '/login', PULL_DESK_GITHUB_WEB: gh.url, PULL_DESK_CACHE_MS: '200', PULL_DESK_CACHE: path.join(dir, 'cache'), ...env }, stdio: ['ignore', 'pipe', 'inherit'] })
  await new Promise((resolve, reject) => { p.stdout.once('data', resolve); p.once('exit', () => reject(new Error('server stopped'))) })
  return { base, port, stop: () => { p.kill(); fs.rmSync(dir, { recursive: true, force: true }) } }
}
