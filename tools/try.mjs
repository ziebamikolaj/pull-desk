// Writes site/try: the demo as plain files, for a host that can only serve files (GitHub Pages).
//   node tools/try.mjs [folder] [address]
// It is not a copy made to look alike. The page, the server and the stand-in for GitHub are the same files `--demo` runs;
// here all three run in the visitor's tab. An import map gives them small replacements for what Node has and a browser hasn't.
// Nothing leaves the tab, and after a reload everything is as before.
import fs from 'node:fs'
import path from 'node:path'

const ROOT = path.join(import.meta.dirname, '..')
const OUT = path.resolve(process.argv[2] ?? path.join(ROOT, 'site/try')); const BASE = process.argv[3] ?? '/pull-desk/try'
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8')
const write = (f, text) => { fs.mkdirSync(path.dirname(path.join(OUT, f)), { recursive: true }); fs.writeFileSync(path.join(OUT, f), text) }

fs.rmSync(OUT, { recursive: true, force: true })
for (const d of ['public', 'src', 'demo']) fs.cpSync(path.join(ROOT, d), path.join(OUT, d), { recursive: true })
fs.cpSync(path.join(ROOT, 'config.schema.json'), path.join(OUT, 'config.schema.json'))
fs.cpSync(path.join(ROOT, 'tools/try'), path.join(OUT, 'node'), { recursive: true })

// The page thinks it lives at the root of an address. `place` is `location` without the folder it really is in.
const scripts = fs.readdirSync(path.join(ROOT, 'public')).filter((f) => f.endsWith('.js')); let moved = 0
for (const f of scripts) {
  const s = read('public/' + f)
    .replace(/(?<![\w.$])location\.(?=(?:href|pathname|search|hash|origin)\b)/g, () => { moved++; return 'place.' })
    .replaceAll("new Worker('/", `new Worker('${BASE}/public/`).replaceAll('src="/icon.svg"', `src="${BASE}/public/icon.svg"`)
  write('public/' + f, s)
}
if (moved < 10) throw new Error('The page asks for its address in another way than before. Look at tools/try.mjs.')
for (const f of fs.readdirSync(path.join(ROOT, 'public/css'))) write('public/css/' + f, read('public/css/' + f).replaceAll('url(/', `url(${BASE}/public/`))

const here = `${BASE}/`; const pages = Object.fromEntries([...scripts, ...fs.readdirSync(path.join(ROOT, 'public/vendor')).filter((f) => f.endsWith('.js')).map((f) => 'vendor/' + f)].map((f) => ['/' + f, `${here}public/${f}`]))
const node = Object.fromEntries(fs.readdirSync(path.join(ROOT, 'tools/try')).filter((f) => f !== 'start.js').map((f) => ['node:' + f.slice(0, -3), `${here}node/${f}`]))
let html = read('public/index.html').replace(/(href|src)="\/(?!\/)/g, `$1="${here}public/`)
const app = `<script type="module" src="${here}public/app.js"></script>`; if (!html.includes(app)) throw new Error('public/index.html starts the page in another way than before.')
html = html.replace(app, `<script type="importmap">${JSON.stringify({ imports: { ...node, ...pages } })}</script>\n<script type="module">globalThis.BASE = ${JSON.stringify(BASE)}; await import(${JSON.stringify(here + 'node/start.js')})</script>`)
  .replace('<title>pull-desk</title>', '<title>pull-desk</title>\n<meta name="description" content="The demo of pull-desk, running in your browser. The pull requests are made up.">')
write('index.html', html)
console.log(`${path.relative(process.cwd(), OUT)}: the demo as files, for ${BASE}/`)
