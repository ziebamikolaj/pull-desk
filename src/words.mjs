// The words a description uses, in English. "words" in the config adds other languages or your own headings.
const HEADINGS = {
  summary: ['summary( by .*)?', 'description', 'overview', 'tl;?dr', 'about( this .*)?', 'what( and why| & why)?', 'why', 'what (does |did )?(this|the) (pr|pull request|change)( does?| do)?( / why we need it)?', 'motivation( and context)?', 'context', 'background', 'problem', 'purpose', 'goal'],
  changes: ['changes( made)?', 'what(’|\'|)?s? (has )?changed', '(key|main|proposed) changes', 'how', 'solution', 'approach', 'implementation( details| notes)?', 'fix'],
  risk: ['risks?( .*)?'],
  breaking: ['(potentially |potential )?breaking( changes?)?', '((does|is) this .*)?(introduces? )?(an? )?breaking changes?.*', 'backwards?[- ]incompatib.*'],
  tests: ['(automated |unit )?tests?( added| coverage)?'],
  screenshots: ['screen ?shots?( .*| ?/ ?.*)?', 'before ?(/|and|&|vs\\.?) ?after', '(visual|ui) changes', 'demo'],
  qa: ['(manual )?qa', 'test(ing)? (plan|steps|instructions|notes|done)', 'testing', '(how|steps) to (test|verify|review)( this)?', 'how (has|was) (this|it) (been )?tested', 'manual test(s|ing)', 'verification', 'validation'],
  release: ['release( notes?)?', 'changelog', 'deploy(ment)?( notes?| steps| plan)?', 'roll ?out( plan)?', 'after (the )?(merge|deploy|release)', 'post[- ]merge( steps)?'],
  known: ['known( .*)?', 'not (checked|tested)', 'not fixed.*', 'limitations', 'out of scope', 'follow[- ]?ups?', 'future work'],
  other: ['(type|kind) of change', 'what (type|kind) of (pr|pull request|change).*', '(pr |pull request |author |contributor )?checklist.*', '(related|linked|associated|closes|fixes|which) ?(issues?|tickets?|prs?|pull requests?)?.*', 'issues?', 'tickets?', 'links?', 'references?', 'notes', 'additional .*', 'reviewers?', 'documentation', 'docs', 'plan']
}
const LISTS = {
  notYet: ['(do not|don[\'’]t) merge\\b', '(merge only|only merge) (when|after|once)\\b', 'hold (the |this )?merge\\b', 'not ready (to merge|for merge)\\b', '(has|have)( not|n[\'’]t)( yet)? confirmed\\b', 'not confirmed\\b'],
  mergeAfter: ['merge (this |it )?(only )?after( PR)?', '(depends on|blocked by)( PR)?'],
  decisions: ['where (the decisions? (is|are)|to look)\\b'],
  mechanical: ['mechanical\\b'],
  before: ['before'],
  after: ['after']
}
const any = (list) => list.map((x) => `(?:${x})`).join('|')
const word = (x) => new RegExp(`(?<![\\p{L}\\d])(?:${x})(?![\\p{L}\\d])`, 'iu')
/** Compiled once at the start. A phrase has to begin a word; how it goes on is up to the pattern. */
export function wordsOf (own = {}) {
  const all = (key, list) => any([...list, ...own[key] ?? []])
  return {
    headings: Object.entries(HEADINGS).map(([key, list]) => [key, new RegExp(`^(?:${all(key, list)})$`, 'iu')]),
    notYet: new RegExp(`(?<!\\p{L})(?:${all('notYet', LISTS.notYet)})`, 'iu'),
    mergeAfter: new RegExp(`(?<!\\p{L})(?:${all('mergeAfter', LISTS.mergeAfter)}):? (#\\d+(?:(?:\\s*,\\s*(?:and\\s+)?|\\s+(?:and|und|et|y|e|i|oraz|och|en|&)\\s+)#\\d+)*)`, 'giu'),
    decisions: new RegExp(`(?<!\\p{L})(?:${all('decisions', LISTS.decisions)})`, 'iu'),
    mechanical: new RegExp(`(?:^|\\n)[ \\t*-]*(?:${all('mechanical', LISTS.mechanical)})`, 'iu'),
    next: new RegExp(`\\n(?:[ \\t]*[-*][ \\t]+)?(?:\\*\\*)?(?:${all('decisions', LISTS.decisions)}|${all('mechanical', LISTS.mechanical)}|(?:Smaller|Left out|Why|No file)\\b)|\\n\\*\\*[^\\n]|\\n#{2,4}\\s`, 'iu'),
    side: { before: word(all('before', LISTS.before)), after: word(all('after', LISTS.after)) },
    // "Old | New" says it only above two columns, not in the name of a picture
    column: { before: word(all('before', [...LISTS.before, 'old', 'current'])), after: word(all('after', [...LISTS.after, 'new', 'proposed'])) }
  }
}
export const ENGLISH = wordsOf()
