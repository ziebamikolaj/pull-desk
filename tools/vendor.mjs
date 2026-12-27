// The page loads nothing from other servers and has no build step, so the libraries and fonts it uses are copies in public/.
// npm run vendor           copies them from node_modules and writes THIRD-PARTY-NOTICES.md
// npm run vendor -- --check  only says whether they are the ones package-lock.json names
import fs from 'node:fs'
import path from 'node:path'

const ROOT = path.join(import.meta.dirname, '..'); const check = process.argv.includes('--check')
const font = (name) => ['latin', 'latin-ext'].map((x) => [`files/${name}-${x}-wght-normal.woff2`, `fonts/${name}-${x}-wght-normal.woff2`])
const PARTS = [
  { name: 'highlight.js', pack: '@highlightjs/cdn-assets', files: [['es/highlight.min.js', 'vendor/hljs.js']], license: 'BSD-3-Clause', text: 'LICENSE', home: 'https://github.com/highlightjs/highlight.js' },
  { name: 'marked', pack: 'marked', files: [['lib/marked.esm.js', 'vendor/marked.js']], license: 'MIT', text: 'LICENSE.md', home: 'https://github.com/markedjs/marked' },
  { name: 'DOMPurify', pack: 'dompurify', files: [['dist/purify.es.mjs', 'vendor/purify.js']], license: 'Apache-2.0', text: 'LICENSE', home: 'https://github.com/cure53/DOMPurify', note: 'Offered under Apache-2.0 or MPL-2.0. It is used here under Apache-2.0.' },
  { name: 'Instrument Sans', pack: '@fontsource-variable/instrument-sans', files: font('instrument-sans'), license: 'OFL-1.1', text: 'LICENSE', home: 'https://github.com/Instrument/instrument-sans' },
  { name: 'JetBrains Mono', pack: '@fontsource-variable/jetbrains-mono', files: font('jetbrains-mono'), license: 'OFL-1.1', text: 'LICENSE', home: 'https://github.com/JetBrains/JetBrainsMono' }
]
const from = (p, file) => path.join(ROOT, 'node_modules', p.pack, file)
// the source maps are not shipped, so nothing should point to them
const copy = (file) => /\.woff2$/.test(file) ? fs.readFileSync(file) : Buffer.from(fs.readFileSync(file, 'utf8').replace(/\n*\/\/# sourceMappingURL=.*\s*$/, '\n'))

const wanted = new Map(); const parts = []
for (const p of PARTS) {
  const { version } = JSON.parse(fs.readFileSync(from(p, 'package.json')))
  for (const [a, b] of p.files) wanted.set('public/' + b, copy(from(p, a)))
  const text = fs.readFileSync(from(p, p.text), 'utf8').replace(/\r/g, '').replace(/[ \t]+$/gm, '').replace(/^\n+/, '').trimEnd()
  parts.push(`## ${p.name}\n\n- Files: ${p.files.map(([, b]) => `\`public/${b}\``).join(', ')}\n- Copied from: \`${p.pack}\` ${version}\n- Home: ${p.home}\n- License: ${p.license}${p.note ? `. ${p.note}` : ''}\n\n\`\`\`\`text\n${text}\n\`\`\`\`\n`)
}
wanted.set('THIRD-PARTY-NOTICES.md', Buffer.from(`# Third-party notices\n\npull-desk is MIT licensed, see [LICENSE](LICENSE). It ships copies of the works below, which keep their own licenses.\nThis file is written by \`npm run vendor\`.\n\n${parts.join('\n')}`))

const old = [...wanted].filter(([file, body]) => { const f = path.join(ROOT, file); return !fs.existsSync(f) || !fs.readFileSync(f).equals(body) })
if (!check) for (const [file, body] of old) fs.writeFileSync(path.join(ROOT, file), body)
for (const [file] of old) console.log(check ? `${file} is not the one from node_modules` : `wrote ${file}`)
if (!old.length) console.log('Everything is up to date.')
if (check && old.length) { console.error('Run: npm ci --ignore-scripts && npm run vendor'); process.exit(1) }
