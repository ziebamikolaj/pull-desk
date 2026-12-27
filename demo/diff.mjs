/** Two versions of a file -> the patch GitHub would show, with three lines around each change. */
export function patchOf (before, after) {
  const a = before ? before.replace(/\n$/, '').split('\n') : []; const b = after ? after.replace(/\n$/, '').split('\n') : []
  const long = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1))
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) long[i][j] = a[i] === b[j] ? long[i + 1][j + 1] + 1 : Math.max(long[i + 1][j], long[i][j + 1])
  const ops = []; let i = 0; let j = 0
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) ops.push([' ', a[i++], j++])
    else if (i < a.length && (j >= b.length || long[i + 1][j] >= long[i][j + 1])) ops.push(['-', a[i++], j]); else ops.push(['+', b[j++], j])
  }
  const near = ops.map((_, k) => ops.slice(Math.max(0, k - 3), k + 4).some((o) => o[0] !== ' ')); const out = []; let from = 1; let to = 1
  for (let k = 0; k < ops.length;) {
    if (!near[k]) { from++; to++; k++; continue }
    const part = []; while (k < ops.length && near[k]) part.push(ops[k++])
    const old = part.filter((o) => o[0] !== '+').length; const now = part.filter((o) => o[0] !== '-').length
    out.push(`@@ -${old ? from : from - 1},${old} +${now ? to : to - 1},${now} @@`, ...part.map((o) => o[0] + o[1])); from += old; to += now
  }
  return out.join('\n')
}
