# For coding agents

pull-desk is a review page for GitHub pull requests. Node 22 or newer, ES modules, no build step, no framework, no dependencies at run time. People: see [CONTRIBUTING.md](CONTRIBUTING.md).

## Commands

- `npm ci --ignore-scripts` once.
- `npm run demo`: made-up data on http://localhost:8804, no account, no network. Use this to look at a change.
- `node bin/pull-desk.mjs owner/repo --dry --port 8805`: a real public repository, nothing is sent. **Never run it without `--dry` or `--demo`: merge, approve and comment are real and act as the person whose computer this is.**
- `npm test` runs everything, one file: `node --test test/read.test.mjs`. The browser tests need `npx playwright-core install --only-shell chromium` once.
- `npm run check`: nothing private in the files, vendored copies up to date. `npm run smoke`: the package as npm would pack it.
- `node test/shoot.mjs http://localhost:8804 <folder>`: pictures of every page, wide and phone, light and dark. Look at them after a change to the page.

## Where things are

- `bin/pull-desk.mjs` command line. `src/server.mjs` serves, signs in, checks every request. `src/github.mjs` is the only file that talks to GitHub, with the cache. `src/pr.mjs` loads and changes. `src/read.mjs`, `src/causes.mjs`, `src/pictures.mjs`, `src/scan.mjs`, `src/words.mjs` understand text and are pure functions. `src/config.mjs` reads the config, `config.schema.json` is the only list of its keys.
- `public/`, one file per part: `app.js` moves between pages and keeps them current, `state.js` holds what parts share (change it only with `set()`), then `frame queue overview look try code talk checks dialogs notes`, and `css/` in the same way.
- `demo/stand-in.mjs` is a small GitHub for the demo and the tests. `test/fake.mjs` is the world of the tests, `demo/world.mjs` the one of the demo.
- What the server tells the page: [docs/api.md](docs/api.md). Change it together with the code.

## Rules that can't be traded for anything

1. A merge or an approval sends exactly the commit that was on the screen (`head`). Never fetch the newest one to make it work.
2. Every change goes through `act` in `src/pr.mjs` and through `gh.write` or `gh.mutate`, so that `--dry` stops it. It needs the page's origin and header.
3. Text from GitHub is other people's text. Plain text goes into HTML only through `esc()`, Markdown only through `md()` with DOMPurify, both in `public/util.js`.
4. No scripts, fonts or pictures from other servers, no telemetry, no loosened content security policy.
5. Nothing is stored on the server except the cache of pictures: no code, no tokens, also not in a log.
6. Pictures are fetched only from GitHub's hosts, and the token goes to GitHub alone.
7. No description may keep the server busy. A pattern that looks for an end (`<!-- … -->`, `[…]`) stops at its own beginning, or uses `swap` in `src/scan.mjs`. `test/slow.test.mjs` tries it with 65,000 characters.

## How to write it

- No semicolons, two spaces, small functions. Comments only for what the code can't say, such as why.
- No new dependency at run time. A library for the page is a copy in `public/vendor`, made by `npm run vendor`. Don't edit those copies.
- Nothing about one company, language, bot, host or branch name in the code. It is found out from GitHub, or it is a key in the config with a default that suits everybody.
- A feature without data is absent: `null` or an empty list, no empty box, no word about what is missing.
- Words on the page: short, plain, sentence case. Say what happened and what to do next. No exclamation marks, no emoji.
- Test what you change, next to the tests of the same part. For a bug, first a test that fails. Use made-up names: `acme/shop`, `priya`, `example.com`.
- Pages have to work at 390 and 1440 pixels, in light and dark, and with the keyboard.

## Pull requests

Use the headings of [the template](.github/pull_request_template.md): pull-desk reads them. Name the file with the decision. Put before/after pictures from the demo under Screenshots when somebody can see the change. Leave a box open for what you did not try.
