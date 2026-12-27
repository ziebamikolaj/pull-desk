// What every part of the page shares. Other files read these names directly and change them only through set().
import { $, keep } from '/util.js'
export const page = $('#page'); export const top = $('#top'); export const box = $('#box')
export let me = undefined
export let pr = null
export let n = 0
export let tab = ''
export let files = null
export let filesHead = ''
export let listData = null
export let turn = 0
export let before = null
export let drafts = []
export let seenOnly = false
export let sinceData = null
export let two = keep.get('two', innerWidth >= 1700)
export let writing = null
export let wantShot = null
export let filesError = null // a sentence when the files did not load
const put = {
  me: (v) => { me = v },
  pr: (v) => { pr = v },
  n: (v) => { n = v },
  tab: (v) => { tab = v },
  files: (v) => { files = v },
  filesHead: (v) => { filesHead = v },
  listData: (v) => { listData = v },
  turn: (v) => { turn = v },
  before: (v) => { before = v },
  drafts: (v) => { drafts = v },
  seenOnly: (v) => { seenOnly = v },
  sinceData: (v) => { sinceData = v },
  two: (v) => { two = v },
  writing: (v) => { writing = v },
  wantShot: (v) => { wantShot = v },
  filesError: (v) => { filesError = v }
}
export function set (o) { for (const k of Object.keys(o)) put[k](o[k]) }
/** How the page is doing: `at` = last sure answer, `missed` = polls without one, `ended` = the sign-in is over, `why` = a better sentence than "Not updated since". */
export const link = { at: 0, missed: 0, ended: false, why: '' }
export const patches = new Map(); export const openFiles = new Set()
export const openThreads = () => pr.threads.filter((t) => !t.resolved)
export const live = (p = pr) => !['merged', 'closed'].includes(p.state.key)
/** Closing, drafts, bringing in the base and resolving: GitHub lets the author do these without write access. Merging needs `me.push`. */
export const tends = () => me.push || pr.mine
/** What a message about something sent ends with when nothing really left. The demo has said that once, in the bar. */
export const unsent = (said) => me.dry && !me.demo ? `${said} (dry run, not sent)` : said
/** An address outside this page, or '': the demo's pull requests are not on GitHub. */
export const outside = (url) => !url || (me.demo && /^https:\/\/(\w+\.)?github\.com\//.test(url)) ? '' : url

// Each part registers what its own buttons, forms and keys do:
//   acts['name'] = (button, { path, on }) => …      for data-act="name"
//   submits['name'] = (form, { text, value }) => …  for <form data-act="name">
//   keys['tab'] = (event, key) => true when it handled the key; `key` has Caps Lock taken out; the queue is keys.list
//   help['tab'] = [['n p', 'Next and previous change'], …]  its lines in the "?" dialog
export const acts = {}; export const submits = {}; export const keys = {}; export const help = {}

/** Things a part wants back when somebody returns to this page with Back, Forward or a reload. */
export const remember = (o) => history.replaceState({ ...history.state, part: { ...history.state?.part, ...o } }, '')
export const remembered = () => history.state?.part ?? {}
