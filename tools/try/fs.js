// The two settings files are there, a picture is only its name (see start.js), and there is no disk to keep anything on.
const gone = () => { throw Object.assign(new Error('There is no such file.'), { code: 'ENOENT' }) }
const TEXTS = Object.fromEntries(await Promise.all(['config.schema.json', 'demo/config.json'].map(async (f) => [f.split('/').at(-1), await fetch(new URL('../' + f, import.meta.url)).then((r) => r.text())])))
const name = (f) => String(f).split('/').at(-1)
export const readFileSync = (f) => TEXTS[name(f)] ?? (/\.png$/.test(name(f)) ? Object.assign(new Buffer(1), { from: name(f) }) : gone())
export const existsSync = () => false
const promises = new Proxy({}, { get: () => async () => gone() })
export default new Proxy({ readFileSync, existsSync, promises, mkdirSync () {}, rmSync () {}, writeFileSync () {}, readdirSync: () => [] }, { get: (o, k) => o[k] ?? gone })
