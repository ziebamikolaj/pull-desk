#!/usr/bin/env node
// The command line. It only prepares the environment; src/server.mjs does the work and can also be started on its own.
const [major] = process.versions.node.split('.').map(Number)
if (major < 22) { console.error(`pull-desk needs Node 22 or newer, this is ${process.versions.node}. Get it at https://nodejs.org.`); process.exit(1) }
const { parseArgs } = await import('node:util')
const fs = await import('node:fs')
const os = await import('node:os')
const path = await import('node:path')
const { spawn } = await import('node:child_process')

const HELP = `pull-desk: a review page for GitHub pull requests, on your own computer.

  npx github:ziebamikolaj/pull-desk                 the repository of the folder you are in
  npx github:ziebamikolaj/pull-desk owner/repo      any repository you can read
  npx github:ziebamikolaj/pull-desk <address>       straight to one pull request
  npx github:ziebamikolaj/pull-desk --demo          made-up data, no account, no network

  --dry             read real pull requests, send nothing
  --port <number>   default 8804
  --open            open it in the browser
  --config <file>   default ./pull-desk.config.json, if there is one
  -h, --help
  -v, --version

It acts as you, with GITHUB_TOKEN or your \`gh\` login. Approve, comment and merge are real unless you use --dry.`
const stop = (text) => { console.error(text); process.exit(1) }

let args
try {
  args = parseArgs({ allowPositionals: true, options: { port: { type: 'string', short: 'p' }, open: { type: 'boolean', short: 'o' }, dry: { type: 'boolean' }, demo: { type: 'boolean' }, config: { type: 'string' }, help: { type: 'boolean', short: 'h' }, version: { type: 'boolean', short: 'v' } } })
} catch (e) { stop(`${e.message.split('. ')[0]}.\nSee npx github:ziebamikolaj/pull-desk --help.`) }
const { values: o, positionals } = args
if (o.help) { console.log(HELP); process.exit() }
if (o.version) { console.log(JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url))).version); process.exit() }
if (positionals.length > 1) stop('One repository at a time. Start a second one with another --port.')
if (o.port !== undefined && !(/^\d+$/.test(o.port) && o.port > 0 && o.port < 65536)) stop(`"${o.port}" is not a port. Use a number such as --port 8805.`)
if (o.demo && positionals.length) stop('--demo has its own made-up repository. Leave the name out.')

const env = process.env; const set = (name, value) => { if (value !== undefined) env[name] = value }
set('PORT', o.port); set('PULL_DESK_CONFIG', o.config); set('PULL_DESK_REPO', positionals[0]); if (o.dry) env.PULL_DESK_DRY = '1'
const wanted = /\/pull\/(\d+)/.exec(positionals[0] ?? '')?.[1]

if (o.demo) {
  const { standIn } = await import('../demo/stand-in.mjs'); const { world } = await import('../demo/world.mjs')
  const github = await standIn(world); const cache = fs.mkdtempSync(path.join(os.tmpdir(), 'pull-desk-demo-'))
  process.on('exit', () => fs.rmSync(cache, { recursive: true, force: true })); for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => process.exit())
  // nothing of the real setup may leak in: no token, no sign-in, no real repository
  for (const k of Object.keys(env)) if (/^(PULL_DESK_|GITHUB_TOKEN$|GH_TOKEN$)/.test(k)) delete env[k]
  Object.assign(env, { PULL_DESK_DEMO: '1', PULL_DESK_GITHUB_API: github.url, PULL_DESK_GITHUB_WEB: github.url, GITHUB_TOKEN: 'tok-demo', PULL_DESK_CACHE: cache, PULL_DESK_CONFIG: path.join(import.meta.dirname, '../demo/config.json') }); if (o.dry) env.PULL_DESK_DRY = '1'
}

const hosted = Boolean(env.PULL_DESK_OAUTH_ID); let me = null
if (!hosted) {
  // whatever is missing is said here, before there is a page
  const { config } = await import('../src/setup.mjs'); const { client, ownToken } = await import('../src/github.mjs'); const { access } = await import('../src/pr.mjs')
  try { me = await access(client(await ownToken()), 'start') } catch (e) {
    const more = { access: `GitHub knows no repository ${config.repo}, or your account can’t open it.\nIs the name right? Which account you use: gh auth status. For an organization with single sign-on, authorize the token there first.`, login: `${e.message}${env.GITHUB_TOKEN || env.GH_TOKEN ? '\nIt came from GITHUB_TOKEN. Set a new one, or unset it to use `gh`.' : ''}\nTo look around without an account: npx github:ziebamikolaj/pull-desk --demo` }[e.code]
    stop(more ?? e.message)
  }
  if (me.parent && !positionals.length) console.log(`${config.repo} is a fork. For the pull requests of the original: npx github:ziebamikolaj/pull-desk ${me.parent}`)
}
const { listening } = await import('../src/server.mjs')
const url = await listening + (wanted && !o.demo ? '/' + wanted : '')
if (o.demo) console.log('Made-up data. Click anything, also Merge. Everything is as before when you start it again.')
else if (me) console.log(`Signed in as ${me.login}. ${env.PULL_DESK_DRY === '1' ? 'Nothing you do is sent.' : 'Approve, comment and merge are real. To only look: --dry'}`)
if (wanted) console.log(url)
if (o.open) {
  const [command, ...rest] = { darwin: ['open'], win32: ['cmd', '/c', 'start', ''] }[process.platform] ?? ['xdg-open']
  spawn(command, [...rest, url], { stdio: 'ignore', detached: true }).on('error', () => console.log(`Could not open a browser. Go to ${url}`)).unref()
}
