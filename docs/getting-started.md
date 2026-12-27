<!--
path: /docs/
title: Get started with pull-desk
description: Open the pull requests of any GitHub repository in pull-desk with one command. No setup file, no account to create, a demo without network, and a dry run that sends nothing.
updated: 2026-12-25
-->
# Get started

Run this and open the address it prints. The demo has made-up pull requests, so you can click anything, also Merge.

```sh
npx github:ziebamikolaj/pull-desk --demo
```

Then your own repository:

```sh
npx github:ziebamikolaj/pull-desk owner/repo
```

pull-desk is an open source, self-hosted review page for GitHub pull requests. It puts before/after screenshots side by side, says which pull requests are ready for you and why, shows the code in reading order, points at what broke in a failed check, and merges only the commit you saw. It works with any language.

## What you need

- [Node.js](https://nodejs.org) 22 or newer.
- A GitHub login on this computer: either the [GitHub CLI](https://cli.github.com) after `gh auth login`, or a token in `GITHUB_TOKEN`. The demo needs neither.

There is nothing to add to the repository and no setup file to write.

## Ways to start it

| Command | What opens |
| --- | --- |
| `npx github:ziebamikolaj/pull-desk` | The repository of the folder you are in, when its `origin` is on GitHub |
| `npx github:ziebamikolaj/pull-desk owner/repo` | Any repository on github.com you can read |
| `npx github:ziebamikolaj/pull-desk https://github.com/owner/repo/pull/123` | That repository, with the address of this pull request |
| `npx github:ziebamikolaj/pull-desk --demo` | Made-up data, no account, no network |
| `npx github:ziebamikolaj/pull-desk owner/repo --dry` | Real pull requests, but nothing you do is sent |

**In a clone you don't trust**, for example after `gh pr checkout` of a stranger's pull request, start it from another folder: `npx github:ziebamikolaj/pull-desk owner/repo`. Inside the clone, `npx` runs `node_modules/.bin/pull-desk` and follows the `.npmrc` of that folder, if they are there, before pull-desk itself starts. Or install it once with `npm install -g pull-desk` and type `pull-desk` without `npx`.

It listens on `http://localhost:8804`, on this computer only. `--port 8805` picks another port, for example to open a second repository next to the first. `--open` opens the browser as well.

## Is it real when I click?

Yes. It acts as you: approvals, comments and merges go to GitHub at once. Use `--dry` while you get to know it. The page then says that it is a dry run, and `http://localhost:8804/api/recorded` lists what would have been sent.

## What you see

**The list** has three groups, oldest first:

- **Ready for you**: you can decide these now. A line next to each says what to know first: a risk the author named, a comment that waits for your answer, an approval that is missing.
- **Stuck**: something broke or is still open, and nobody has pushed for two hours.
- **Waiting**: drafts, running checks, or somebody else's turn.

It shows the newest 50 open pull requests and says so when there are more.

**A pull request** has up to six parts. A part without content is not shown.

| Part | What is in it |
| --- | --- |
| Overview | What the change does, whether something is in the way, what the author wants read first |
| Screens | [Before/after screenshots](screenshots.md) from the description: wipe, side by side, flip, or only the differences |
| Try it | The running preview, and what the author checked by hand |
| Code | Files in reading order, moved code marked, notes that stay in your browser until you send the review |
| Comments | Every thread, and whether it is your turn |
| Checks | What failed, with the lines of the log that say why |

Press `?` for the keyboard shortcuts.

## If it does not start

| It says | Do this |
| --- | --- |
| Which repository? | You are not in a clone from GitHub. Name one: `npx github:ziebamikolaj/pull-desk owner/repo` |
| Found no login | Run `gh auth login`, or set `GITHUB_TOKEN` |
| Your account can't open it | Check the name and the account with `gh auth status`. For an organization with single sign-on, authorize the token there first |
| Port 8804 is already in use | Another copy is running. Add `--port 8805` |

## Next

- [Make your agents write descriptions it can read](agents.md)
- [Change what it assumes](configuration.md), if you need to
- [What it sends and stores](security.md)
