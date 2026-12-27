# Contributing

Thank you for looking into it. Small fixes are welcome without asking. Before you build something bigger, open an issue and describe what costs you time, so that nobody works for nothing.

## Start

You need Node 22.2 or newer.

```sh
git clone https://github.com/ziebamikolaj/pull-desk.git
cd pull-desk
npm ci --ignore-scripts
npm run demo
```

The demo runs on http://localhost:8804 with made-up pull requests. It needs no account and sends nothing, so click everything. There is no build step: change a file in `public/` and reload, change one in `src/` and start it again.

To see it on real pull requests, use a public repository and `--dry`:

```sh
node bin/pull-desk.mjs owner/repo --dry --port 8805
```

Without `--dry`, merge, approve and comment are real and done in your name.

## Test

```sh
npx playwright-core install --only-shell chromium   # once
npm test
```

The tests run the real server against a small stand-in for GitHub, and most of them in a real browser. They never talk to GitHub. `node --test test/code.test.mjs` runs one file. If a browser is there already, `CHROMIUM=/path/to/it npm test` uses that one.

Two more checks run on every pull request:

- `npm run check` looks for tokens, addresses, emails and home folders in the files, and whether the libraries in `public/` are the ones from `package-lock.json`. To look for your own private words too: `PRIVATE_WORDS="name,company" npm run check`.
- `npm run smoke` packs the package, installs it into an empty folder and runs the demo from there.

## Good to know before you change something

- [AGENTS.md](AGENTS.md) says where things are and which rules can't be traded. It is written for coding agents and just as true for people.
- [docs/api.md](docs/api.md) is what the server tells the page.
- **When it misreads something** (a heading in your language, an error of your test runner, a before/after table), the fix is mostly one pattern in `src/words.mjs`, `src/causes.mjs` or `src/pictures.mjs` and one test in `test/read.test.mjs`. These are the best first changes.
- **Libraries in the page** are copies. After an update in `package.json`, `npm run vendor` copies them again and writes their licenses.
- **Pictures**: `node test/shoot.mjs http://localhost:8804 /tmp/pictures` takes one of every page. Use only the demo for pictures in issues, documentation and pull requests.

## Pull requests

One purpose for each. The template has the headings that pull-desk reads, and every one of them is optional. Work with a coding agent if you like. Read what it wrote before you ask somebody else to, and say what you did not try.

What you contribute is under the [MIT license](LICENSE), like the rest.

## Publishing a version

For maintainers. Set the version in `package.json` and `package-lock.json` (`npm version --no-git-tag-version minor`), write it into [CHANGELOG.md](CHANGELOG.md), merge that, then tag the commit `v0.2.0` and push the tag. `.github/workflows/release.yml` tests and publishes, and says at its top what has to be set up once.
