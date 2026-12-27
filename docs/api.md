<!--
path: /docs/api/
title: The local API of pull-desk | pull-desk
description: What the pull-desk server answers to its own page. Read the queue, a pull request, its files, screenshots, checks and failure logs as JSON on localhost, for scripts and for people who change the page.
updated: 2026-12-27
-->
# The API behind the page

The page gets everything from the server under `/api`, as JSON. You need this when you change the page, or when a script of yours wants the queue: who has to do what, and why, is worked out on the server.

```sh
npx github:ziebamikolaj/pull-desk acme/shop &
curl -s localhost:8804/api/prs | jq -r '.open[] | select(.group == "you") | "#\(.n) \(.title.text)"'
```

It is not a public interface with promises. Until version 1.0 a field can change with any minor version, and the [changelog](https://github.com/ziebamikolaj/pull-desk/blob/main/CHANGELOG.md) says so.

**What is not there is absent.** The page shows a part only when there is something in it. So a feature without data or configuration is `null` or an empty list, never half there.

Times are ISO dates in UTC. `md` is Markdown as somebody wrote it: other people's text, so clean it before you show it as HTML.

## Reading

| Address | What it is |
| --- | --- |
| `GET /api/me` | Who asks, and what this copy is set up for |
| `GET /api/prs` | The queue |
| `GET /api/pr/N` | One pull request |
| `GET /api/pr/N/files?head=SHA` | Its files, in reading order |
| `GET /api/pr/N/lines?path=PATH` | One of its files in full, as a list of lines |
| `GET /api/pr/N/since?sha=SHA` | What changed after that commit. `&to=SHA` ends it earlier |
| `GET /api/pr/N/log?job=ID` | What broke in a failed job |
| `GET /api/pr/N/deploy` | The deploy after the merge |
| `GET /api/recorded` | Only with `--dry`: everything that would have been sent |
| `GET /img/SHA.png`, `/attach/ID`, `/pic?u=URL` | Pictures from GitHub, for the reader's eyes only |
| `GET /health` | `{ "ok": true }`, without a login and under any host name |

`/api/prs` and `/api/pr/N` keep an answer for a few seconds. With `?fresh=1` they ask GitHub again. With `?quick=1` they may give the last known answer at once, marked with `stale: true`.

### GET /api/me

```js
{
  login, avatar,
  push,                   // may this account merge, label and edit here
  repo: 'acme/shop',
  branch: 'main',         // the default branch, asked from GitHub
  mergeMethod: 'squash',  // or 'merge', 'rebase'
  settings: 'pull-desk.config.json' | null,   // the file with the settings, when there is one
  issueUrl: 'https://…/{id}' | null,
  live: { name: 'Production', url } | null,   // where the default branch runs
  deploys: true,          // whether GET /api/pr/N/deploy has something to say
  afterMerge: 'One sentence.' | null,
  accounts: [{ role, login, password }],      // for the preview, only for people who may push
  reviewer: { name, login, check, ask } | null, // an AI review bot. ask: it can be asked again
  commitLink: true,       // a merge writes the address of this page into the commit
  dry, hosted, demo
}
```

### GET /api/prs

`{ repo, total, open, done }`. `open` holds the newest 50 open pull requests, the oldest of them first. `total` is how many there are on GitHub. `done` is what was merged lately.

A row has, among others:

| Field | |
| --- | --- |
| `n`, `title`, `by`, `created`, `head` | `title` is taken apart: `{ kind, scope, breaking, text, issues }` |
| `group`, `why` | `you`, `stuck` or `waiting`, and one sentence that says why |
| `state` | `{ key, say, stop }`. `key`: `ready notes waiting blocked draft merged closed`. `stop` lists all that stands in the way; `hard` means that GitHub refuses the merge too |
| `note` | the first sentence of what the author wants to be known before merging |
| `risk`, `approved`, `asked`, `changedSince`, `open` | `open` counts the comments on the code that are not resolved |
| `screens`, `shot` | how many screens have pictures, and the first of them |

### GET /api/commit/SHA

`{ n }`: the pull request that brought the commit in. At least the first 7 letters of its id. The page at `/commit/SHA` leads there.

### GET /api/pr/N

The same fields, except that `screens`, `shot` and `open` are replaced by the things themselves, and `files` is a number here too. In addition:

| Field | |
| --- | --- |
| `first`, `sections`, `plan`, `left` | the description, divided. `sections[].key`: `summary changes risk tests screenshots qa release known other`. `unknown: true`: a heading that is none of these. What breaks for others is in `first`, wherever it stood |
| `shots` | `[{ id, name, sizes: [{ width, before, after, same }] }]`. `width` is `0` when it isn't known. `before` or `after` can be `null` |
| `checks` | with `job` for `/log`, how long it usually takes (`usual`), and `why` when it was cancelled or timed out |
| `verdict` | what the review bot said last. `null` without `reviewer` |
| `threads` | comments on the code. `turn` is `you` when an answer is expected from the reader, else `agent` |
| `talk` | the conversation and the reviews, by time |
| `preview` | `{ state, url, at, old, log, name, others }` or `null`. `state`: `ready building failed`. `old`: built from an earlier commit |
| `head`, `base`, `behind`, `commits`, `fork`, `mine` | `head` is what every approval and merge has to name |

### Files, logs, deploys

- A file is `{ path, old, status, add, del, patch, sha, pile, sensitive, set, viewed }`. `pile` says why it stands where it stands: `start code mechanical tests docs generated`. `patch` is `null` when GitHub sends none. `set` is `folded` or `unmarked` when only the settings of this copy did that, else `null`.
- A log is `{ lines, causes, notes }`. `causes` is what broke, as `{ kind, title, path, line, text, code }`, and `lines` is the part of the log around it.
- A deploy is `{ state, from, to, url, job, usual, name, site }`. `state`: `waiting running done failed`, or `null` when there is nothing to say.

## Changing something

`POST /api/pr/N/ACTION` with a JSON body. These are real: they act on GitHub as you, except with `--dry` or `--demo`.

| Action | Body |
| --- | --- |
| `review` | `{ event, body, notes, head, asked }`. `event`: `COMMENT APPROVE REQUEST_CHANGES` |
| `merge` | `{ head, title, base }` |
| `comment`, `reply`, `edit`, `remove` | `{ body }`, `{ to, body }`, `{ kind, id, body }`, `{ kind, id }` |
| `resolve`, `viewed` | `{ thread, on }`, `{ path, on }` |
| `update`, `rerun`, `again` | `{ head }`, `{ run }`, `{}`: bring in the base branch, run failed checks again, ask the review bot again |
| `draft`, `close`, `revert` | `{ on }`, `{ on }`, `{}`. `revert` opens a pull request and answers with its number |

Only the page can send them. The request needs the header `x-pull-desk: 1` and the page's own `Origin`, so that no other website can act as you. Reading needs no header, but a request that a browser sends from another website is refused. The page also sends `x-review-login`, the account it was opened as, and a change under another account is refused.

`merge`, `update`, an approval and a request for changes name the commit that was on the screen as `head`. When GitHub has a newer one, nothing is sent and the answer is `409` with the code `moved`.

## Errors

`{ error, code }` with a matching status. `error` is a sentence for people. `code` is for the page:

| Code | |
| --- | --- |
| `login` | not signed in, or GitHub no longer takes the login |
| `access` | this account may not see or do it |
| `gone` | it isn't on GitHub |
| `moved` | something was pushed since the page was opened. Nothing was sent |
| `merged` | somebody merged it already |
| `rules` | GitHub or the rules of the branch refuse it |
| `quota` | GitHub's hourly limit is used up. `reset` says until when, if GitHub said so |
| `who` | the page was opened as somebody else |
| `down` | GitHub did not answer. After a change it may have arrived all the same, so look before you send it again |
