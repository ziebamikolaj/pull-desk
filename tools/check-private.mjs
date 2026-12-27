// Fails when a tracked file holds something that belongs to one person or one server: a token, an address, an email, a home folder, a private word.
// node tools/check-private.mjs [file]...   without files: everything git tracks
// --commits: also the names and addresses in the commits of this branch. Run it before the first push, what is pushed can't be taken back.
// PRIVATE_WORDS: your own words (names, hosts, projects), separated by commas or lines. They are never printed. They don't stand here
// as hashes either: a name is short enough to be guessed from its hash.
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'

const ROOT = path.join(import.meta.dirname, '..')
const commits = process.argv.includes('--commits'); const given = process.argv.slice(2).filter((a) => a !== '--commits')
const files = given.length ? given.map((f) => path.resolve(f)) : execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8' }).split('\0').filter(Boolean).map((f) => path.join(ROOT, f)).filter((f) => fs.existsSync(f))

/** "Żółw" and "zolw" are the same word. */
const flat = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').replace(/ł/gi, 'l').replace(/ß/g, 'ss').replace(/ø/gi, 'o').toLowerCase()
const words = (process.env.PRIVATE_WORDS ?? '').split(/[,\n]/).map((w) => flat(w.trim())).filter((w) => w.length > 2)
// where the project lives is public, also when that names its owner
const [, owner, project] = /github\.com\/([\w-]+)\/([\w-]+)/.exec(JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'))).repository.url)
const HOME = new RegExp(`${owner}(?:\\.github\\.io)?/${project}`, 'gi')

// made for documentation, this computer, and the made-up ones in the tests
const FINE_IP = /^(?:127\.|0\.0\.0\.0$|255\.|192\.0\.2\.|198\.51\.100\.|203\.0\.113\.|169\.254\.169\.254$|10\.0\.0\.5$)/
const FINE_MAIL = /@(?:[\w-]+\.)*(?:example\.(?:com|org|net|app)|example|invalid|test|localhost)$|@git(?:hub|lab)\.com$|^noreply@|@users\.noreply\.github\.com$/i
const FINE_HOME = /^(?:me|you|user|r|runner|node|name|sam|priya)$/i
const RULES = [
  ['a token', /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_\w{40,}|npm_[A-Za-z0-9]{36}|sk-[\w-]{32,}|xox[abprs]-[\w-]{20,}|AIza[\w-]{35}|AKIA[A-Z0-9]{16})\b/g],
  ['a private key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/g],
  ['a signed token', /\beyJ[\w-]{15,}\.eyJ[\w-]{15,}\.[\w-]{20,}/g],
  ['an IP address', /(?<![\w.-])(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)(?![\w-]|\.\d)/g, (m) => !FINE_IP.test(m[0])],
  ['an email address', /[\w.+-]+@[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}\b/gi, (m) => !FINE_MAIL.test(m[0])],
  ['a home folder', /(?:\/home\/|\/Users\/|\\Users\\)([\w.-]+)/g, (m) => !FINE_HOME.test(m[1])]
]
// other people's work: their names and addresses belong there
const THEIRS = /^(?:public\/vendor\/|THIRD-PARTY-NOTICES\.md$|package-lock\.json$)/

const found = []
for (const file of files) {
  const name = path.relative(ROOT, file).replaceAll('\\', '/'); const body = fs.readFileSync(file)
  const binary = body.includes(0); const text = body.toString(binary ? 'latin1' : 'utf8')
  const at = (i) => binary ? name : `${name}:${text.slice(0, i).split('\n').length}`
  // a word is named by its place in the list: the output of CI is public
  words.forEach((w, i) => { if (flat(name).includes(w)) found.push(`a file name holds private word ${i + 1}`) })
  if (words.length) text.replace(HOME, '').split('\n').forEach((line, i) => { const l = flat(line); words.forEach((w, k) => { if (l.includes(w)) found.push(`${binary ? name : `${name}:${i + 1}`} holds private word ${k + 1}`) }) })
  if (!binary && !THEIRS.test(name)) for (const [what, re, counts = () => true] of RULES) for (const m of text.matchAll(re)) if (counts(m)) found.push(`${at(m.index)} holds ${what}`)
}
if (commits) for (const line of execFileSync('git', ['log', '--format=%h%x09%an%x09%ae%x09%cn%x09%ce'], { cwd: ROOT, encoding: 'utf8' }).split('\n').filter(Boolean)) {
  const [hash, ...who] = line.split('\t'); if (who.some((x) => x.includes('@') && !FINE_MAIL.test(x))) found.push(`commit ${hash} holds an email address`)
  words.forEach((w, i) => { if (who.some((x) => flat(x.replaceAll(owner, '')).includes(w))) found.push(`commit ${hash} holds private word ${i + 1}`) })
}
if (found.length) { console.error([...new Set(found)].join('\n')); process.exit(1) }
console.log(`${files.length} files, nothing private found.${words.length ? '' : ' PRIVATE_WORDS is not set, so only tokens, addresses and folders were looked for.'}`)
