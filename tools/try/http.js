// A server without a network: what listens is remembered by its port, and `local` asks it.
const servers = new Map(); let next = 4001
export function createServer (answer) {
  let port; const on = {}
  return { on (name, f) { on[name] = f; return this }, listen (p, _, done) { port = p || next++; servers.set(port, answer); queueMicrotask(done) }, address: () => ({ port }), close () { servers.delete(port) } }
}
export const listens = (port) => servers.has(port)
export function local (port, url, { method = 'GET', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const answer = servers.get(port); if (!answer) return reject(new TypeError('Nobody listens there.'))
    const h = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v])); const bytes = body == null ? [] : [Buffer.from(body)]
    const req = { method, url, headers: h, on (name, f) { if (name === 'data') for (const b of bytes) queueMicrotask(() => f(b)); if (name === 'end') queueMicrotask(f); return req }, async * [Symbol.asyncIterator] () { yield * bytes } }
    const res = {
      headersSent: false, statusCode: 200, own: {},
      setHeader (k, v) { res.own[k] = v }, writeHead (status, more) { res.statusCode = status; res.headersSent = true; Object.assign(res.own, more); return res },
      end (b) { res.headersSent = true; resolve(new Response([204, 304].includes(res.statusCode) ? null : b ?? '', { status: res.statusCode, headers: res.own })) },
      destroy () { reject(new TypeError('The answer broke off.')) }
    }
    Promise.resolve(answer(req, res)).catch(reject)
  })
}
export default { createServer }
