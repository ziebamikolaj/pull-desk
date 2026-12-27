<!--
path: /docs/configuration/
title: Configuration | pull-desk
description: Every setting of pull-desk with its default. The file is optional. Issue links, previews, deploys, an AI review bot, screenshots on a branch, and headings in other languages.
updated: 2026-12-27
-->
# Configuration

You don't need any. pull-desk asks GitHub for the default branch, the merge method, previews and deploys. Write a `pull-desk.config.json` only to add what it can't find out.

It is read from the folder you start in. `--config <file>` or `PULL_DESK_CONFIG` names another one. Every key is optional. A key it doesn't know stops it with a message, so a typo can't go unnoticed.

```json
{
  "$schema": "https://unpkg.com/pull-desk/config.schema.json",
  "repo": "acme/shop",
  "issueUrl": "https://tracker.example.com/issue/{id}",
  "afterMerge": "It goes to staging within ten minutes."
}
```

With `$schema` your editor completes the keys and marks mistakes. An example with every group is in [pull-desk.config.example.json](https://github.com/ziebamikolaj/pull-desk/blob/main/pull-desk.config.example.json).

## What people set most

### Links to your issue tracker

```json
{ "issueUrl": "https://tracker.example.com/issue/{id}" }
```

Ids such as `ABC-12` in titles become links. If yours look different, describe them in `issuePattern`.

### A preview it did not find

Vercel, Netlify, Cloudflare, Render and others report their deployments to GitHub, and those show up by themselves. If yours doesn't, give the address with `{n}` for the number of the pull request:

```json
{ "preview": { "url": "https://pr{n}.preview.example.com" } }
```

### An AI review bot

If a bot writes one summary comment per pull request, pull-desk can say whether it found something and whether it has seen the last push:

```json
{ "reviewer": { "name": "Claude", "login": "github-actions", "check": "Claude review", "label": "claude-review" } }
```

The comment has to contain `## Verdict: …` and `### Blocking`. A verdict that begins with "No blocking issues" or "Ready" counts as fine. `label` adds a button that makes the bot review again. pull-desk runs no AI itself.

### Files to watch, files to skip

```json
{ "sensitive": ["^src/checkout/", "!\\.test\\.ts$"], "generated": ["^src/api/client/"] }
```

These are regular expressions on the path. They add to the built-in ones: workflows, migrations, authentication, payments and infrastructure count as sensitive, lock files and build output as generated. A pattern that starts with `!` takes files out.

### Descriptions in another language

The headings it looks for are English. Add yours under `words`, here in German:

```json
{ "words": { "summary": ["zusammenfassung"], "risk": ["risiken"], "notYet": ["noch nicht mergen"], "before": ["vorher"], "after": ["nachher"] } }
```

## Settings in a clone

The file in a clone is the one of the branch that is checked out. After `gh pr checkout 12` it is what the author of #12 wrote, and it may fold files, take the "sensitive" mark off or name another repository. So pull-desk prints which file it uses and what that hides, and says above the files when one of them is concerned. For a stranger's pull request, start it from another folder with `npx github:ziebamikolaj/pull-desk owner/repo`, or name your own file with `--config`.

## Every key

<!-- keys -->
| Key | Kind | What it does |
| --- | --- | --- |
| `repo` | text | owner/name. An argument on the command line wins. Without both: the origin of the folder you are in. |
| `branch` | text | The branch pull requests normally go into. Default: the repository's default branch, asked from GitHub. |
| `timeZone` | text | Time zone for times in messages, for example Europe/Berlin. Default: the one of the computer it runs on. |
| `mergeMethod` | `squash`, `merge`, `rebase` | Default: the first of squash, merge, rebase that the repository allows. |
| `afterMerge` | text | One sentence for the merge dialog about what happens next, for example: "It goes to production within ten minutes." |
| `commitLink` | `on`, `off` | Whether the commit of a merge gets a last line with the address of its review page. Default: on for a shared copy. A copy on your own computer never adds it. |
| `issueUrl` | text | Address of an issue in your tracker, with `{id}`. Turns ids such as ABC-12 in titles into links. |
| `issuePattern` | text | What an issue id looks like, as a regular expression. Default: `[A-Z][A-Z0-9]{1,9}-\d+` |
| `live` | group | Where the default branch runs. Default: the newest deployment GitHub knows about that is not a preview. |
| `live.name` | text | For example Staging or Production. |
| `live.url` | text | Address of what runs there. |
| `live.workflow` | text | File name of the GitHub Actions workflow that deploys the default branch, for example deploy.yml. Shows the deploy after a merge. Without it GitHub's deployments are used. |
| `live.environment` | text | Name of the GitHub environment to follow, when there are several. |
| `preview` | group | The running preview of a pull request. Default: found through GitHub's deployments (Vercel, Netlify, Cloudflare, Render and others report there). |
| `preview.url` | text | Address with `{n}` for the number of the pull request. |
| `preview.bot` | text | Login of the bot whose comment says that the preview "is ready", "failed" or is still building. |
| `accounts` | list | Test accounts for the preview, shown to people who may push. Never put a real password here. |
| `accounts[].role` | text | What this account can do. |
| `accounts[].login` | text | Its login. |
| `accounts[].password` | text | Its password. |
| `reviewer` | group | An AI review bot that writes one summary comment with "## Verdict: …" and "### Blocking". Without this key nothing about it is shown. |
| `reviewer.name` | text | What to call it on the page, for example Claude. |
| `reviewer.login` | text | Login of the app that writes the comment. Default: github-actions. |
| `reviewer.check` | text | Name of the check it runs in. |
| `reviewer.label` | text | Label that makes it review again. Without it there is no button for that. |
| `screenshots` | group | Before/after pictures in the description are always found. This is for keeping them in a branch as well. |
| `screenshots.branch` | text | Branch with `before-<screen>-<width>.png` and `after-<screen>-<width>.png`, in a folder per issue id or linked from the description. |
| `reports` | group | Workflow name to the address of its report, with `{run}` for the id of the run. |
| `quietBots` | list of names | Bots whose comments are folded. |
| `sensitive` | list of patterns | Files to look at with extra care. Start one with ! to take files out. |
| `generated` | list of patterns | Files nobody has to read. Start one with ! to take files out. |
| `words` | group | Words your descriptions use, added to the English ones. Regular expressions, upper and lower case are the same. Headings have to match as a whole. |
| `words.summary` | list of patterns | Heading: what it does. |
| `words.changes` | list of patterns | Heading: what was changed. |
| `words.risk` | list of patterns | Heading: what could go wrong. |
| `words.breaking` | list of patterns | Heading: what stops working for others. Shown with the notes to read before merging. |
| `words.tests` | list of patterns | Heading: automated tests. |
| `words.screenshots` | list of patterns | Heading: pictures. |
| `words.qa` | list of patterns | Heading: what was checked by hand. |
| `words.release` | list of patterns | Heading: what to do for the release. |
| `words.known` | list of patterns | Heading: what is known to be missing. |
| `words.other` | list of patterns | Heading: nothing to read before merging, such as a checklist. |
| `words.notYet` | list of patterns | Phrases that mean: do not merge this yet. |
| `words.mergeAfter` | list of patterns | Phrases that stand before the #number of a pull request that has to go first. |
| `words.decisions` | list of patterns | Label in front of the files where the decision is. |
| `words.mechanical` | list of patterns | Label in front of the files that only follow. |
| `words.before` | list of patterns | How the old picture is called. |
| `words.after` | list of patterns | How the new picture is called. |
<!-- /keys -->

## Environment variables

| Name | What it does |
| --- | --- |
| `GITHUB_TOKEN`, `GH_TOKEN` | The login to use. Without one: your `gh` login |
| `PORT` | Same as `--port`. Default 8804 |
| `PULL_DESK_REPO` | Same as the argument `owner/repo` |
| `PULL_DESK_CONFIG` | Same as `--config` |
| `PULL_DESK_DRY` | `1` is the same as `--dry` |
| `PULL_DESK_TZ` | Same as `timeZone` in the file, and wins over it |
| `PULL_DESK_CACHE` | Folder for pictures. Default `~/.cache/pull-desk` |
| `PULL_DESK_URL`, `PULL_DESK_KEY`, `PULL_DESK_OAUTH_ID`, `PULL_DESK_OAUTH_SECRET`, `BIND` | Only for [a shared page with GitHub sign-in](hosting.md) |
