// What this copy is set up for. Zero config is the normal case: pull-desk.config.json only adds to what suits any repository.
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { wordsOf } from './words.mjs'

/** Something the person who starts it can fix. Shown without a stack. */
export class ConfigError extends Error {}
// Windows looks for `git` and `gh` in the current folder first, and that may be somebody else's clone. Node passes this wish on.
process.env.NoDefaultCurrentDirectoryInExePath = '1'
const FILE = 'pull-desk.config.json'
const SCHEMA = JSON.parse(fs.readFileSync(new URL('../config.schema.json', import.meta.url)))

const QUIET = ['vercel', 'netlify', 'cloudflare-workers-and-pages', 'codecov', 'coveralls', 'changeset-bot', 'sonarqubecloud', 'socket-security', 'pkg-pr-new', 'github-advanced-security', 'cla-assistant', 'linear', 'railway-app', 'render']
const SENSITIVE = ['(^|/)\\.github/(workflows|actions)/', '(^|/)migrations?/', '(^|/)(auth|authentication|authorization|permissions?|security|billing|payments?|checkout)(/|[.-][^/]*$)', '(^|/)(Dockerfile|docker-compose[^/]*\\.ya?ml)$', '(^|/)(infra|infrastructure|terraform|k8s|helm)/', '\\.(tf|sql)$', '(^|/)\\.env', '(^|/)(schema\\.prisma|CODEOWNERS)$']
const GENERATED = ['(^|/)(package-lock\\.json|npm-shrinkwrap\\.json|pnpm-lock\\.yaml|yarn\\.lock|bun\\.lockb?|deno\\.lock|Cargo\\.lock|Gemfile\\.lock|composer\\.lock|poetry\\.lock|uv\\.lock|Pipfile\\.lock|Podfile\\.lock|flake\\.lock|packages\\.lock\\.json|go\\.sum)$', '\\.(min\\.(js|css)|map|snap)$', '[._-](generated|gen|pb|pb2)\\.\\w+$', '(^|/)(__generated__|__snapshots__|generated|vendor|third_party|node_modules)/', '(^|/)(dist|build)/.*\\.(js|css|map)$']

// ---- the schema is the one truth about what may stand in the file, so it is also what checks it
const near = (a, b) => { const d = Array.from({ length: a.length + 1 }, (_, i) => [i]); for (let j = 0; j <= b.length; j++) d[0][j] = j; for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); return d[a.length][b.length] }
const typeOf = (v) => Array.isArray(v) ? 'array' : v === null ? 'null' : typeof v
const NAMES = { object: 'an object', array: 'a list', string: 'text' }
export function problems (value, rule = SCHEMA, at = '') {
  if (rule.$ref) rule = SCHEMA.definitions[rule.$ref.split('/').at(-1)]
  const where = at ? `"${at}"` : 'The file'
  if (rule.type && typeOf(value) !== rule.type) return [`${where} has to be ${NAMES[rule.type]}.`]
  if (rule.enum && !rule.enum.includes(value)) return [`${where} has to be one of: ${rule.enum.join(', ')}.`]
  if (rule.pattern && !new RegExp(rule.pattern).test(value)) return [`${where} does not look right: ${JSON.stringify(value)}.${rule.description ? ' ' + rule.description : ''}`]
  if (rule.format === 'regex') { try { new RegExp(value.replace(/^!/, ''), 'iu') } catch (e) { return [`${where} is not a regular expression: ${JSON.stringify(value)}. ${e.message.replace(/^.*: /, '')}.`] } }
  if (rule.type === 'array') return value.flatMap((v, i) => problems(v, rule.items, `${at}[${i}]`))
  if (rule.type !== 'object') return []
  const known = Object.keys(rule.properties ?? {}); const name = (k) => at ? `${at}.${k}` : k
  return [
    ...(rule.required ?? []).filter((k) => !(k in value)).map((k) => `"${name(k)}" is missing.`),
    ...Object.entries(value).flatMap(([k, v]) => {
      if (known.includes(k)) return problems(v, rule.properties[k], name(k))
      if (rule.additionalProperties) return problems(v, rule.additionalProperties, name(k))
      const like = known.map((x) => [near(k.toLowerCase(), x.toLowerCase()), x]).sort((a, b) => a[0] - b[0])[0]
      return [`"${name(k)}" is not a setting.${like && like[0] <= 3 ? ` Did you mean "${name(like[1])}"?` : ` There are: ${known.filter((x) => x !== '$schema').join(', ')}.`}`]
    })
  ]
}

/** "acme/shop", its address on GitHub, or a git remote -> "acme/shop" */
export function repoOf (text) {
  const m = /^(?:(?:https?:\/\/|ssh:\/\/|git:\/\/)?(?:[\w.-]+(?::[^@/]*)?@)?(?:www\.|ssh\.)?github\.com[\w-]*(?::\d+)?[/:])?([\w-]+)\/([\w.-]+?)(?:\.git)?(?:\/.*)?$/i.exec((text ?? '').trim())
  return m && !/^\.+$/.test(m[2]) ? `${m[1]}/${m[2]}` : null
}
const git = (...args) => { try { return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() } catch { return '' } }
/** Where the folder you are in came from, when that is GitHub. */
export function repoHere () { const url = git('remote', 'get-url', 'origin'); return /github\.com/i.test(url) ? repoOf(url) : null }

export function readConfig (env = process.env) {
  const file = path.resolve(env.PULL_DESK_CONFIG || FILE); let own = {}; let text = null
  try { text = fs.readFileSync(file, 'utf8') } catch (e) { if (env.PULL_DESK_CONFIG || e.code !== 'ENOENT') throw new ConfigError(`Can’t read ${file}: ${e.code === 'ENOENT' ? 'there is no such file' : e.message}.`) }
  if (text !== null) {
    try { own = JSON.parse(text) } catch (e) { throw new ConfigError(`${file} is not valid JSON: ${e.message}.`) }
    const bad = problems(own); if (bad.length) throw new ConfigError(`${file}:\n${bad.map((x) => '  ' + x).join('\n')}`)
  }
  const repo = env.PULL_DESK_REPO ? repoOf(env.PULL_DESK_REPO) : own.repo ?? repoHere()
  if (!repo) throw new ConfigError(env.PULL_DESK_REPO ? `"${env.PULL_DESK_REPO}" is not a repository. Write it as owner/name.` : 'Which repository? Run this inside a clone from GitHub, or name it: npx github:ziebamikolaj/pull-desk owner/name\nTo only look around with made-up data: npx github:ziebamikolaj/pull-desk --demo')
  const here = text !== null && own.repo && !env.PULL_DESK_REPO ? repoHere() : null
  const timeZone = env.PULL_DESK_TZ || own.timeZone
  try { new Intl.DateTimeFormat('en-GB', { timeZone }) } catch { throw new ConfigError(`"${timeZone}" is not a time zone. Write it like Europe/Berlin or UTC.`) }
  const pattern = own.issueUrl || own.screenshots?.branch ? own.issuePattern ?? '[A-Z][A-Z0-9]{1,9}-\\d+' : null
  return {
    repo, file: text === null ? null : file, instead: here && here.toLowerCase() !== repo.toLowerCase() ? here : null, branch: own.branch ?? null, timeZone, mergeMethod: own.mergeMethod ?? null, afterMerge: own.afterMerge ?? null, commitLink: own.commitLink !== 'off',
    issueUrl: own.issueUrl ?? null, issuePattern: pattern, live: own.live ?? {}, preview: own.preview ?? {}, accounts: own.accounts ?? [],
    reviewer: own.reviewer ? { login: 'github-actions', check: null, label: null, ...own.reviewer } : null,
    assetsBranch: own.screenshots?.branch ?? null, reports: own.reports ?? {},
    // what the file itself changed about which files are shown and marked: it may come from the branch under review, so the page says it
    own: { generated: own.generated ?? [], sensitive: own.sensitive ?? [], quietBots: own.quietBots ?? [] }, usual: { generated: GENERATED, sensitive: SENSITIVE },
    quietBots: [...QUIET, ...own.quietBots ?? []], sensitive: [...SENSITIVE, ...own.sensitive ?? []], generated: [...GENERATED, ...own.generated ?? []], words: wordsOf(own.words)
  }
}

/** What a settings file takes out of view, for whoever starts a copy: after `gh pr checkout` the file is the one of that branch. */
export function told ({ file, own, instead, repo }) {
  if (!file) return []
  const off = own.sensitive.filter((x) => x[0] === '!').map((x) => x.slice(1)); const say = (text, list) => list.length ? [`  ${text} ${list.map((x) => JSON.stringify(x)).join(', ')}`] : []
  return [`Settings from ${file}`, ...(instead ? [`  They name ${repo}, but this folder comes from ${instead}.`] : []), ...say('Folded as generated:', own.generated), ...say('Never marked as sensitive:', off), ...say('Comments folded from:', own.quietBots)]
}
