export const sep = '/'
export const join = (...parts) => parts.filter(Boolean).join('/').replace(/\/+/g, '/')
export const normalize = (p) => p
export const resolve = (...parts) => join('/', ...parts)
export const dirname = (p) => p.split('/').slice(0, -1).join('/')
export const basename = (p) => p.split('/').at(-1)
export default { sep, join, normalize, resolve, dirname, basename }
