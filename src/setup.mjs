// The configuration of this running copy, read once. Everything that needs a repository imports it from here.
import { readConfig, ConfigError } from './config.mjs'
function read () { try { return readConfig() } catch (e) { if (!(e instanceof ConfigError)) throw e; console.error(e.message); process.exit(1) } }
export const config = read()
