// As much of Node's Buffer as the server and the demo use.
const text = new TextEncoder(); const back = { utf8: new TextDecoder(), latin1: new TextDecoder('latin1') }
export class Buffer extends Uint8Array {
  static from (x, code) { return typeof x === 'string' ? code === 'latin1' ? super.from(x, (c) => c.charCodeAt(0)) : new Buffer(text.encode(x)) : new Buffer(x) }
  static isBuffer (x) { return x instanceof Buffer }
  static concat (list) { const all = new Buffer(list.reduce((n, b) => n + b.length, 0)); let i = 0; for (const b of list) { all.set(b, i); i += b.length } return all }
  static byteLength (x) { return text.encode(x).length }
  equals (b) { return this.length === b.length && this.every((x, i) => x === b[i]) }
  toString (code = 'utf8') { return back[code].decode(this) }
}
