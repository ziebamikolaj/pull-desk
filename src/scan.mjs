// Finding things in other people's text. A regular expression that looks for an end it never finds starts over at every place, and 65,000 characters
// then take seconds, for everybody who uses this server. So: what stands between two marks is found here, and a pattern never runs past its own beginning.

/** Replaces every stretch between `marks` (patterns with the g flag, in this order) by what `make` says about it. The parts between the marks are its arguments. */
export function swap (text, marks, make) {
  let out = ''; let from = 0
  const next = (re, at) => { re.lastIndex = at; return re.exec(text) }
  for (;;) {
    const found = []; let at = from
    for (const re of marks) { const m = next(re, at); if (!m) return out + text.slice(from); found.push(m); at = m.index + m[0].length } // no end from here means no end further on
    const parts = found.slice(1).map((m, i) => text.slice(found[i].index + found[i][0].length, m.index))
    out += text.slice(from, found[0].index) + make(text.slice(found[0].index, at), ...parts); from = at
  }
}
export const withoutComments = (text) => swap(text, [/<!--/g, /-->/g], () => '')
/** Without the code blocks. One that is never closed stays. */
export function withoutCode (text) {
  const out = []; let held = []; let end = null
  for (const line of text.split('\n')) {
    const mark = /^\s*(```|~~~)/.exec(line)?.[1]
    if (end) { held.push(line); if (mark === end) { end = null; held = [] } } else if (mark) { end = mark; held = [line] } else out.push(line)
  }
  return out.concat(held).join('\n')
}
/** What stands in a tag after its name. A "<" that begins no tag ("<10 rows") may be part of it. */
const TAG = '(?:[^<>]|<(?![a-z/!]))*'
/** `![alt](address "title")` and `<img …>`: the groups are alt and address. */
export const IMAGE = new RegExp(`!\\[([^\\][]*)\\]\\(\\s*<?([^\\s()<>]+)>?(?:\\s+["'][^)]{0,300})?\\)|<img\\b${TAG}>`, 'gi')
const LOADED = new RegExp(`(!\\[[^\\][]*\\]\\(\\s*<?|<(?:img|video|source)\\b${TAG}?\\bsrc\\s*=\\s*["']?)(https:\\/\\/[^\\s"'<>)]+)`, 'gi')
/** Changes the address of everything a text would load. `to` may say null: leave it. */
export const readdress = (md, to) => (md ?? '').replace(LOADED, (all, start, url) => start + (to(url.replaceAll('&amp;', '&')) ?? url))
/** The words of links stay, pictures and tags go. */
export const unlinked = (md) => md.replace(/!\[[^\][]*\]\((?:[^()\n]|\([^()\n]*\))*\)|<[^<>]+>/g, '').replace(/\[([^\][]+)\]\((?:[^()\n]|\([^()\n]*\))*\)/g, '$1')
