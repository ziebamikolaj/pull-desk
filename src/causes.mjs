const HOME = /^.*?\/_?work\/[^/\s]+\/[^/\s]+\//
const RULE = /\s*[─⎯━]+\s*$/
const FRAME = /^\s*>?\s*\d+\s*[|│]|^\s*[|│]\s*\^/
/** What broke, one entry per finding: the file, the line and the sentence that says it. For ESLint, Prettier, TypeScript, Vitest, Playwright, the build and the install. */
export function readCauses (lines) {
  const out = []; const seen = new Set()
  const add = (c) => { const k = [c.path, c.line, c.title, c.text].join('|'); if (!seen.has(k) && out.length < 60) { seen.add(k); out.push({ path: null, line: null, title: '', text: '', code: '', ...c, path: c.path?.replace(HOME, '').replace(/^\.\//, '') ?? null }) } }
  const tests = lines.findIndex((l) => /Failed Tests \d/.test(l)); let file = null
  for (let i = 0; i < lines.length && out.length < 60; i++) {
    const l = lines[i].replace(/^[@\w/-]+:[\w:-]+: /, ''); let m
    if (/^\/\S+\.\w+$/.test(l)) { file = l; continue }
    if (file && (m = /^\s+(\d+):\d+\s+(?:error|warning)\s+(.+?)(?:\s{2,}(\S+))?$/.exec(l))) { add({ kind: 'lint', path: file, line: Number(m[1]), text: m[2], title: m[3] ?? '' }); continue }
    if ((m = /^\[warn\] (\S.*\.\w+)$/.exec(l))) { add({ kind: 'format', path: m[1], text: 'Not formatted with Prettier' }); continue }
    if ((m = /^(\S+?\.[cm]?tsx?)(?:\((\d+),\d+\)|:(\d+):\d+)(?:: | - )error (TS\d+): (.*)$/.exec(l))) { add({ kind: 'types', path: m[1], line: Number(m[2] ?? m[3]), title: m[4], text: m[5] }); continue }
    if (i > tests && tests >= 0 && (m = /^\s*FAIL\s+(?:\|?([^/|]*?)\|?\s+)?(\S+\.\w+)(?: > (.*))?$/.exec(l))) { const b = block(lines, i + 1, (x) => /^\s*FAIL\s|^⎯{5}/.test(x)); add({ kind: 'test', path: m[2], line: spot(b, m[2]), title: m[3]?.replaceAll(' > ', ', ') ?? '', ...say(b) }); continue }
    if ((m = /^\s+\d+\) (?:\[([^\]]+)\] › )?(\S+):(\d+):\d+ › (.*)$/.exec(l))) { const b = block(lines, i + 1, (x) => /^\s+\d+\) (\[|\S+:\d+:\d+)|^\s+Retry #|^\s+\d+ (failed|flaky|passed)/.test(x)); add({ kind: 'e2e', path: m[2], line: spot(b, m[2]) ?? Number(m[3]), title: m[4].replace(RULE, '').trim().replaceAll(' › ', ', ') + (m[1] ? ` (${m[1]})` : ''), ...say(b) }); continue }
    if ((m = /^\.\/(\S+\.\w+):(\d+):\d+$/.exec(l)) && /^\S/.test(lines[i + 1] ?? '')) { add({ kind: 'build', path: m[1], line: Number(m[2]), text: lines[i + 1].replace(/^Error: /, ''), code: frame(block(lines, i + 2, (x) => !x.trim())) }); continue }
    if (/ERR_PNPM_(?!RECURSIVE)\w+/.test(l)) { const b = block(lines, i + 1, (x) => /^##\[error\]/.test(x), 40).join(' ').replace(/[×╰─▶│]+/g, ' ').replace(/\s+/g, ' ').trim(); add({ kind: 'install', title: /ERR_PNPM_\w+/.exec(l)[0], text: (b || l.trim()).slice(0, 400) }) }
  }
  return out
}
const block = (lines, from, end, most = 700) => { const b = []; for (let i = from; i < Math.min(lines.length, from + most) && !end(lines[i]); i++) b.push(lines[i]); return b }
/** The line of the test itself, not of the library that threw. */
const spot = (b, path) => { for (const l of b) { const m = /(?:❯|\bat)\s+(?:.*?[\s(])?(\S+?):(\d+):\d+\)?$/.exec(l); if (m && !/node_modules/.test(l) && m[1].endsWith(path.split('/').at(-1))) return Number(m[2]) } return null }
const frame = (b) => { const i = b.findIndex((l) => FRAME.test(l)); if (i < 0) return ''; const f = []; for (let k = i; k < b.length && (FRAME.test(b[k]) || (!b[k].trim() && FRAME.test(b[k + 1] ?? ''))); k++) if (b[k].trim()) f.push(b[k]); const cut = Math.min(...f.map((l) => /^\s*/.exec(l)[0].length)); return f.slice(0, 14).map((l) => l.slice(cut)).join('\n') }
function say (b) {
  const text = []
  for (const l of b.map((x) => x.trim())) {
    if (/^(Ignored nodes|Call log|❯|at |<|Error Context)|^\s*>?\s*\d+\s*\|/.test(l)) break
    if (!l && text.length && text.join(' ').length > 30) { if (/Error: .*(failed|equal|match|deeply)/.test(text.join(' ')) && text.length < 3) continue; break }
    if (l && !/^Click to debug|^\w*Error:$|^[-+] (Expected|Received)$/.test(l)) text.push(l.replace(/ This could be because the text is broken up.*$/, ''))
  }
  return { text: text.slice(0, 8).join('\n').replace(/^(AssertionError|TestingLibraryElementError|Error): /, '').slice(0, 600), code: frame(b) }
}
