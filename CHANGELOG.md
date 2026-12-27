# Changelog

All changes that matter to people who use pull-desk. Versions follow [semantic versioning](https://semver.org): until 1.0, a new minor version may change the config or the addresses under `/api`.

## Unreleased

- The demo runs in the browser, too: https://ziebamikolaj.github.io/pull-desk/try/
- The line on a screenshot in the overview can be pulled. A click still opens the comparison.

## 0.1.0

The first public version.

- A queue of the open pull requests in three groups: ready for you, stuck, waiting. Each row says why.
- Before/after screenshots side by side, from the description or from a branch, with real changes told apart from content that only moved.
- The code in reading order, moved code marked, and what is new since your last visit.
- Checks that show the part of the log that says what broke.
- Comments with whose turn it is, reviews with notes that wait in your browser until you send them.
- Merge and approve only the commit you saw.
- Works on any GitHub repository you can read, without configuration: `npx pull-desk owner/repo`. `--demo` needs no account, `--dry` sends nothing.
- Optional `pull-desk.config.json` with a JSON schema.
- Hosted mode with GitHub sign-in, a Dockerfile and a compose file.
- On a shared copy, the commit of a merge gets a last line with the address of its review, and `/commit/<id>` leads from any commit to its pull request.
- A workflow that puts a link to your hosted page on top of every pull request description.
