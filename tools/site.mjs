// node tools/site.mjs: writes the website into site/ from docs/*.md. The home page (site/index.html) and site/style.css are written by hand,
// site/img comes from tools/pictures.mjs. Header and footer of every page are taken from the home page.
// node tools/site.mjs --check: writes nothing, fails when something in site/ is out of date, a link leads nowhere or a setting is not documented.
import fs from 'node:fs'
import path from 'node:path'
import { Marked } from 'marked'
import hljs from '../public/vendor/hljs.js'
import { problems } from '../src/config.mjs'

const ROOT = path.join(import.meta.dirname, '..'); const SITE = path.join(ROOT, 'site')
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8'); const pkg = JSON.parse(read('package.json')); const schema = JSON.parse(read('config.schema.json'))
const HOME = pkg.homepage; const REPO = 'https://github.com/' + /github\.com\/([\w-]+\/[\w-]+)/.exec(pkg.repository.url)[1]
const bad = []; const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

// ---- what the left column lists, in this order
const GROUPS = [
  ['Start', ['getting-started', 'faq']],
  ['For your team', ['hosting', 'link', 'security']],
  ['Guides', ['screenshots', 'moved-or-changed', 'agents', 'merge-the-commit-you-reviewed']],
  ['Reference', ['configuration', 'api']],
  ['Alternatives', ['compare']]
]
const SHORT = { 'getting-started': 'Get started', configuration: 'Configuration', faq: 'Questions', hosting: 'One copy for a team', link: 'A link on every pull request', security: 'What it sends and stores', screenshots: 'Before/after screenshots', 'moved-or-changed': 'Moved or changed', agents: 'Pull requests by agents', 'merge-the-commit-you-reviewed': 'Merge what you reviewed', compare: 'Tools compared', api: 'Local API' }
const NEXT = { 'getting-started': ['agents', 'configuration'], configuration: ['hosting', 'agents'], faq: ['getting-started', 'compare'], hosting: ['link', 'security'], link: ['hosting', 'agents'], security: ['merge-the-commit-you-reviewed', 'hosting'], screenshots: ['moved-or-changed', 'agents'], 'moved-or-changed': ['screenshots', 'getting-started'], agents: ['screenshots', 'merge-the-commit-you-reviewed'], 'merge-the-commit-you-reviewed': ['agents', 'security'], compare: ['getting-started', 'moved-or-changed'], api: ['configuration', 'security'] }
const names = GROUPS.flatMap(([, l]) => l)

// ---- parts of the Markdown that are written from the code, so they can't be wrong
const cell = (s) => s.replace(/\|/g, '\\|').replace(/\{(\w+)\}|\S*<\w+>\S*\w|\[A-Z\]\S+/g, '`$&`')
const SAID = { 'live.url': 'Address of what runs there.', 'accounts[].role': 'What this account can do.', 'accounts[].login': 'Its login.', 'accounts[].password': 'Its password.' }
function keys () {
  const rows = []
  const walk = (o, at) => { for (const [k, v] of Object.entries(o.properties ?? {})) { if (k === '$schema') continue; const name = at + k; const kind = v.enum ? v.enum.map((x) => `\`${x}\``).join(', ') : v.$ref ? 'list of ' + (v.$ref.endsWith('patterns') ? 'patterns' : 'names') : { string: 'text', array: 'list', object: 'group' }[v.type]; rows.push(`| \`${name}\` | ${kind} | ${cell(v.description ?? SAID[name] ?? '')} |`); walk(v, name + '.'); if (v.items?.properties) walk(v.items, name + '[].') } }
  walk(schema, ''); return `| Key | Kind | What it does |\n| --- | --- | --- |\n${rows.join('\n')}`
}
const LANG = { yml: 'yaml' }
const filled = (md) => md
  .replace(/<!-- keys -->[\s\S]*?<!-- \/keys -->/, () => `<!-- keys -->\n${keys()}\n<!-- /keys -->`)
  .replace(/<!-- file: (\S+) -->[\s\S]*?<!-- \/file -->/g, (_, f) => `<!-- file: ${f} -->\n\`\`\`${LANG[f.split('.').at(-1)] ?? f.split('.').at(-1)}\n${read(f).trimEnd()}\n\`\`\`\n<!-- /file -->`)

const pages = names.map((name) => {
  const file = `docs/${name}.md`; const text = filled(read(file)); const head = /^<!--\n([\s\S]*?)\n-->\n/.exec(text)
  const meta = Object.fromEntries(head[1].split('\n').map((l) => { const i = l.indexOf(': '); return [l.slice(0, i), l.slice(i + 2)] }))
  const md = text.slice(head[0].length); return { name, file, text, md, ...meta, h1: /^# (.+)$/m.exec(md)[1] }
})
const byFile = new Map(pages.map((p) => [`${p.name}.md`, p]))

// ---- pictures: the real size, and the dark and the phone version when there is one
/** Width and height of a WebP file, from its first bytes. */
function sizeOf (file) {
  const b = fs.readFileSync(file); const kind = b.toString('latin1', 12, 16)
  if (kind === 'VP8 ') return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff]
  if (kind === 'VP8L') { const n = b.readUInt32LE(21); return [(n & 0x3fff) + 1, (n >> 14 & 0x3fff) + 1] }
  return [b.readUIntLE(24, 3) + 1, b.readUIntLE(27, 3) + 1]
}
function picture (name, alt, up, more = 'loading="lazy"') {
  const at = (n) => `${up}img/${n}.webp`; const has = (n) => fs.existsSync(path.join(SITE, 'img', n + '.webp')); const [w, h] = sizeOf(path.join(SITE, 'img', name + '.webp'))
  const source = (n, media) => { if (!has(n)) return ''; const [a, b] = sizeOf(path.join(SITE, 'img', n + '.webp')); return `<source media="${media}" srcset="${at(n)}" width="${a}" height="${b}">` }
  return `<picture>${source(name + '-phone-dark', '(max-width:600px) and (prefers-color-scheme:dark)')}${source(name + '-phone', '(max-width:600px)')}${source(name + '-dark', '(prefers-color-scheme:dark)')}<img src="${at(name)}" width="${w}" height="${h}" alt="${esc(alt)}" ${more}></picture>`
}

// ---- Markdown -> page
const slug = (s) => s.toLowerCase().replace(/<[^>]+>|[`*]/g, '').replace(/&\w+;|[^\p{L}\d\s_-]/gu, '').trim().replace(/\s/g, '-')
const relative = (from, to) => { const up = '../'.repeat(from.split('/').filter(Boolean).length); return up + to.replace(/^\//, '') || './' }
function html (page) {
  const seen = new Map()
  const link = (href) => { const m = /^([\w-]+\.md)(#.*)?$/.exec(href); if (!m) return href; const p = byFile.get(m[1]); if (!p) { bad.push(`${page.file}: ${href} is no page`); return href } return relative(page.path, p.path) + (m[2] ?? '') }
  const m = new Marked({ gfm: true, renderer: {
    heading ({ tokens, depth, text }) { let id = slug(text); const k = seen.get(id) ?? 0; seen.set(id, k + 1); if (k) id += '-' + k; return depth === 1 ? `<h1>${this.parser.parseInline(tokens)}</h1>\n` : `<h${depth} id="${id}"><a href="#${id}">${this.parser.parseInline(tokens)}</a></h${depth}>\n` },
    link ({ href, tokens }) { return `<a href="${esc(link(href))}">${this.parser.parseInline(tokens)}</a>` },
    image ({ href, text }) { const name = /^\.\.\/site\/img\/([\w-]+)\.webp$/.exec(href)?.[1]; if (!name) { bad.push(`${page.file}: the picture ${href} is not in site/img`); return '' } return picture(name, text, relative(page.path, '/')) },
    paragraph ({ tokens }) { const inner = this.parser.parseInline(tokens); return /^<picture>.*<\/picture>$/.test(inner) ? `<figure>${inner}</figure>\n` : `<p>${inner}</p>\n` },
    code ({ text, lang }) { const l = { yml: 'yaml', sh: 'bash', md: 'markdown' }[lang] ?? lang; const known = l && l !== 'markdown' && hljs.getLanguage(l); return `<pre${lang === 'md' ? ' class="wrap"' : ' tabindex="0"'}><code>${known ? hljs.highlight(text, { language: l }).value : esc(text)}</code></pre>\n` },
    codespan ({ text }) { return `<code${/^\S{1,18}$/.test(text) ? ' class="whole"' : ''}>${esc(text)}</code>` },
    html ({ text }) { return /^\s*<!--/.test(text) ? '' : text },
    table (t) {
      const names = t.header.map((c) => this.parser.parseInline(c.tokens)); const many = names.length > 2; const wide = many || t.rows.some((r) => /^`.{14,}`$/.test(r[0].text)) // one block per row on a phone
      return `<table${wide ? ` class="wide${many ? names[1] === 'Kind' ? ' keys' : '' : ' two'}"` : ''}><thead><tr>${names.map((x) => `<th scope="col">${x}</th>`).join('')}</tr></thead><tbody>${t.rows.map((r) => `<tr>${r.map((c, i) => `<td${many && i ? ` data-name="${esc(t.header[i].text)}"` : ''}>${this.parser.parseInline(c.tokens)}</td>`).join('')}</tr>`).join('')}</tbody></table>\n`
    }
  } })
  return m.parse(page.md)
}

// ---- the frame around it, from the home page. There the pictures stand between comments: <!-- picture: queue -->
const ALT = {
  wipe: 'The Screens part of a pull request in pull-desk. A blue line divides a recipe page: the old version on the left, the new one with a progress bar and boxes to tick on the right. Above it stands: 2 changes, the rest moved 116 px down.',
  screens: 'The Screens part of a pull request in pull-desk. Blue frames mark two changes on a recipe page: a new progress bar and boxes to tick. The rest is pale, and a line above says that it moved 116 px down.',
  'pair-naive': 'The recipe page with every pixel red that differs from the old picture at the same place. Almost everything below the title is red.',
  differences: 'The same page in pull-desk. Two blue frames mark the new progress bar and the ingredients with boxes. Everything else is pale.',
  queue: 'The list of pull requests in pull-desk. Next to each title stands the reason: medium risk, merge after another one, a comment that waits for an answer. At the end of a row is a small before/after picture.',
  code: 'The Code part. Two functions in a new file have a grey background and say: moved from format.ts:3, moved from shopping-total.ts:5.',
  checks: 'A failed check called Types and lint, opened. It names search-index.ts:9 with a type error and rank.ts:6 with a lint error.',
  pushed: 'The merge dialog. It says: Something was pushed while you were deciding. Merge is off, and a button says Show the new commits.'
}
const home = read('site/index.html').replace(/<!-- picture: ([\w-]+)( now)? -->[\s\S]*?<!-- \/picture -->/g, (_, name, now = '') => `<!-- picture: ${name}${now} -->${picture(name, ALT[name], '', now ? 'fetchpriority="high"' : 'loading="lazy"')}<!-- /picture -->`)
const part = (tag) => new RegExp(`<${tag} class="site">[\\s\\S]*?</${tag}>`).exec(home)[0]
const framed = (tag, page) => part(tag).replace(/(href|src)="(?!https?:|#)\.?\/?([^"]*)"/g, (_, a, to) => `${a}="${page.path === '*' ? HOME + to : relative(page.path, '/' + to)}"`)
  .replace(/ aria-current="page"/g, '').replace(new RegExp(`(<a href="${relative(page.path, page.path).replaceAll('.', '\\.')}")`), '$1 aria-current="page"')
const day = (d) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(d))
const text = (s) => s.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim()
function data (page, body) {
  const common = { '@context': 'https://schema.org', inLanguage: 'en', url: HOME.replace(/\/$/, '') + page.path, dateModified: page.updated }
  if (page.name !== 'faq') return { ...common, '@type': 'TechArticle', headline: page.h1, description: page.description, author: { '@type': 'Organization', name: 'pull-desk contributors', url: REPO }, about: { '@type': 'SoftwareApplication', name: 'pull-desk', url: HOME } }
  const all = body.split(/<h2 /).slice(1).map((x) => { const i = x.indexOf('</h2>'); return { '@type': 'Question', name: text(x.slice(x.indexOf('>') + 1, i)), acceptedAnswer: { '@type': 'Answer', text: text(x.slice(i + 5)) } } })
  return { ...common, '@type': 'FAQPage', name: page.h1, mainEntity: all }
}
const headOf = ({ title, description, url, up, json, robots }) => `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
${robots ? `<meta name="robots" content="${robots}">` : `<link rel="canonical" href="${url}">
<meta property="og:type" content="article">
<meta property="og:site_name" content="pull-desk">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${HOME}img/og.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="pull-desk: review GitHub pull requests on one page. Below it a page before and after a change, divided by a blue line.">
<meta name="twitter:card" content="summary_large_image">`}
<meta name="color-scheme" content="light dark">
<link rel="icon" href="${up}icon.svg" type="image/svg+xml">
<link rel="preload" href="${up}fonts/instrument-sans-latin-wght-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="${up}style.css">
${json ? `<script type="application/ld+json">${JSON.stringify(json).replace(/</g, '\\u003c')}</script>\n` : ''}</head>`
const list = (page) => GROUPS.map(([title, l]) => `<h2>${title}</h2><ul>${l.map((x) => { const p = byFile.get(x + '.md'); return `<li><a href="${relative(page.path, p.path)}"${p === page ? ' aria-current="page"' : ''}>${SHORT[x]}</a></li>` }).join('')}</ul>`).join('')
function whole (page) {
  const body = html(page); const near = NEXT[page.name].map((x) => byFile.get(x + '.md'))
  return `${headOf({ title: page.title, description: page.description, url: HOME.replace(/\/$/, '') + page.path, up: relative(page.path, '/'), json: data(page, body) })}
<body class="doc">
<a class="skip" href="#main">Skip to the text</a>
${framed('header', page)}
<div class="columns">
<nav class="list" aria-label="All pages">${list(page)}</nav>
<main id="main">
<details class="list"><summary>All pages</summary>${list(page)}</details>
<article>
${body.trim()}
</article>
<div class="after"><p>Read next: ${near.map((p) => `<a href="${relative(page.path, p.path)}">${SHORT[p.name]}</a>`).join(', ')}</p>
<p>Updated <time datetime="${page.updated}">${day(page.updated)}</time>. <a href="${REPO}/blob/main/${page.file}">This page on GitHub</a></p></div>
</main>
</div>
${framed('footer', page)}
</body>
</html>
`
}

// ---- for search engines and for models
const updated = pages.map((p) => p.updated).sort().at(-1); const url = (p) => HOME.replace(/\/$/, '') + p.path
const about = (re) => text(re.exec(home)?.[1] ?? '')
const definition = about(/<p class="lead">([\s\S]*?)<\/p>/); const second = about(/<p class="second">([\s\S]*?)<\/p>/)
const COMMANDS = 'npx pull-desk --demo          # made-up pull requests, no account, no network\nnpx pull-desk owner/repo      # any repository on github.com you can read\nnpx pull-desk owner/repo --dry   # the same, but nothing is sent'
const llms = `# pull-desk

> ${definition}

${second}

\`\`\`sh
${COMMANDS}
\`\`\`

- Needs Node.js 22 or newer and a GitHub login (\`gh auth login\` or \`GITHUB_TOKEN\`). The demo needs no login.
- Works with repositories on github.com. Not with GitHub Enterprise Server, GitLab or Bitbucket.
- Approve, comment and merge are real and act as the person who is logged in. With \`--dry\` nothing is sent.
- The before/after screenshots come from the description of the pull request.
- Version ${pkg.version}, tested on Linux with Chromium. Firefox, Safari, macOS and Windows have not been tried yet.
- One repository per running copy. It does not take screenshots, find bugs or handle stacked pull requests.
- MIT license. Source: ${REPO}

${GROUPS.map(([title, l]) => `## ${title}\n\n${l.map((x) => byFile.get(x + '.md')).map((p) => `- [${p.h1}](${url(p)}): ${p.description}`).join('\n')}`).join('\n\n')}

## Everything in one file

- [llms-full.txt](${HOME}llms-full.txt): the text of all pages above
`
const plain = (p) => p.md.replace(/<!-- \/?(?:keys|file)[^>]*-->\n?/g, '').replace(/\]\(([\w-]+\.md)(#[^)]*)?\)/g, (_, f, a) => `](${url(byFile.get(f))}${a ?? ''})`).replace(/!\[([^\]]*)\]\(\.\.\/site\/img\/([\w-]+\.webp)\)/g, (_, alt, f) => `![${alt}](${HOME}img/${f})`).trim()
const out = new Map([
  ...pages.map((p) => [`${p.path.slice(1)}index.html`, whole(p)]),
  ['404.html', `${headOf({ title: 'Nothing here | pull-desk', description: 'This page does not exist.', up: HOME, robots: 'noindex' }).replace('<head>\n', `<head>\n<script>
// The demo in /try/ makes its own addresses, such as /try/214/look. A reload asks for them here.
{ const m = /^(.*\\/try)(\\/.+)$/.exec(location.pathname); if (m) location.replace(m[1] + '/?at=' + encodeURIComponent(m[2] + location.search) + location.hash) }
</script>
`)}
<body>
${framed('header', { path: '*' })}
<main class="nothing"><h1>Nothing here</h1><p>This address leads nowhere. Start from the <a href="${HOME}">home page</a> or the <a href="${HOME}docs/">docs</a>.</p></main>
${framed('footer', { path: '*' })}
</body>
</html>
`],
  ['sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${[{ path: '/', updated }, ...pages].map((p) => `  <url><loc>${url(p)}</loc><lastmod>${p.updated}</lastmod></url>`).join('\n')}\n</urlset>\n`],
  ['robots.txt', `# Everybody is welcome: search engines, assistants and the crawlers that models learn from.\n# Crawlers read this file only at the top of a host, so it counts once the site has its own domain.\nUser-agent: *\nAllow: /\n\nSitemap: ${HOME}sitemap.xml\n`],
  ['llms.txt', llms],
  ['llms-full.txt', `# pull-desk, all pages\n\n${definition} ${second}\n\n${pages.map((p) => `---\n\nSource: ${url(p)}\nUpdated: ${p.updated}\n\n${plain(p)}`).join('\n\n')}\n`]
])
const copies = [['public/icon.svg', 'icon.svg'], ...['instrument-sans', 'jetbrains-mono'].map((f) => [`public/fonts/${f}-latin-wght-normal.woff2`, `fonts/${f}-latin-wght-normal.woff2`])]
/** The fonts may be passed on only together with their licence. */
const licences = read('THIRD-PARTY-NOTICES.md').split(/^(?=## )/m).filter((s) => /SIL OPEN FONT LICENSE/i.test(s)).map((s) => s.replace(/^`{3,}\w*\n?/gm, '').trim()).join('\n\n')
if ((licences.match(/^## /gm) ?? []).length !== 2) bad.push('THIRD-PARTY-NOTICES.md: the licences of the two fonts are not found')

// ---- write, or compare with what is there
const check = process.argv.includes('--check')
const put = (file, body) => {
  const full = path.join(ROOT, file); const now = fs.existsSync(full) ? fs.readFileSync(full) : null; if (now?.equals(Buffer.from(body))) return
  if (check) return bad.push(`${file} is out of date. Run: node tools/site.mjs`)
  fs.mkdirSync(path.dirname(full), { recursive: true }); fs.writeFileSync(full, body); console.log('wrote', file)
}
for (const p of pages) put(p.file, p.text)
put('site/index.html', home); for (const [file, body] of out) put('site/' + file, body)
put('site/fonts/LICENSE.txt', licences + '\n'); for (const [from, to] of copies) put('site/' + to, fs.readFileSync(path.join(ROOT, from)))

// ---- does everything lead somewhere, is everything said
const every = new Map([['index.html', home], ...[...out].filter(([f]) => f.endsWith('.html'))]); const ids = new Map([...every].map(([f, h]) => [f, new Set([...h.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]))])); const titles = new Map()
for (const [file, h] of every) {
  for (const [, to] of h.matchAll(/ (?:href|src|srcset)="([^"]*)"/g)) {
    const here = to.startsWith(HOME) ? '/' + to.slice(HOME.length) : to; if (/^(https?|mailto):/.test(here)) { if (/^http:/.test(here)) bad.push(`site/${file}: ${to} is not https`); continue }
    const u = new URL(here, 'http://x/' + file); const f = (u.pathname.slice(1) + (u.pathname.endsWith('/') ? 'index.html' : '')); const ok = every.has(f) || f === 'try/index.html' || fs.existsSync(path.join(SITE, f)) // try/ is built with the site, see try.mjs
    if (!ok) bad.push(`site/${file}: ${to} leads nowhere`); else if (u.hash && !ids.get(f)?.has(decodeURIComponent(u.hash.slice(1)))) bad.push(`site/${file}: ${to} has no such place`)
  }
  for (const img of h.match(/<img\b[^>]*>/g) ?? []) if (!/ alt="/.test(img) || !/ width="/.test(img)) bad.push(`site/${file}: a picture without alt or size: ${img.slice(0, 80)}`)
  const title = /<title>(.*?)<\/title>/.exec(h)?.[1]; if (titles.has(title)) bad.push(`site/${file} and site/${titles.get(title)} have the same title`); titles.set(title, file)
  if ((h.match(/<h1[ >]/g) ?? []).length !== 1) bad.push(`site/${file} needs exactly one h1`)
  const said = [...h.matchAll(/<script\b([^>]*)>/g)].filter((m) => !m[1].includes('ld+json')); if (said.length && file !== '404.html') bad.push(`site/${file} has a script`) // (404 leads a reload of the demo back into it)
  for (const [, j] of h.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) try { JSON.parse(j) } catch { bad.push(`site/${file}: the JSON-LD is broken`) }
}
for (const [, f, a] of read('README.md').matchAll(/\]\((?!https?:)([^)#]+)(#[^)]*)?\)/g)) if (!fs.existsSync(path.join(ROOT, f))) bad.push(`README.md: ${f}${a ?? ''} leads nowhere`)
const RAW = 'https://raw.githubusercontent.com/ziebamikolaj/pull-desk/main/' // whole addresses, so that the page on npm shows them too
for (const [, f] of read('README.md').matchAll(/(?:src|srcset)="([^"]+)"/g)) if (!f.startsWith(RAW) || !fs.existsSync(path.join(ROOT, f.slice(RAW.length)))) bad.push(`README.md: the picture ${f} is missing, or its address doesn't start with ${RAW}`)
if (!text(read('README.md')).includes(definition)) bad.push('README.md and the home page define pull-desk in different words')
for (const p of pages) for (const [, j] of p.text.matchAll(/```json\n([\s\S]*?)```/g)) try { bad.push(...problems(JSON.parse(j)).map((x) => `${p.file}: ${x}`)) } catch (e) { bad.push(`${p.file}: an example is not JSON: ${e.message}`) }
const code = ['src/server.mjs', 'src/github.mjs', 'src/config.mjs', 'bin/pull-desk.mjs'].map(read).join('\n'); const documented = byFile.get('configuration.md').text
const INSIDE = ['PULL_DESK_DEMO', 'PULL_DESK_GITHUB_API', 'PULL_DESK_GITHUB_WEB', 'PULL_DESK_GITHUB_LOGIN', 'PULL_DESK_CACHE_MS'] // for the demo and the tests
for (const v of new Set(code.match(/\bPULL_DESK_[A-Z_]*[A-Z]\b/g))) if (!INSIDE.includes(v) && !documented.includes('`' + v + '`')) bad.push(`docs/configuration.md doesn't mention ${v}`)

if (bad.length) { console.error([...new Set(bad)].join('\n')); process.exit(1) }
console.log(`${pages.length + 1} pages, every link inside them leads somewhere.`)
