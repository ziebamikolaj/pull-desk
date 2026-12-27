<div align="center">

<img src="https://raw.githubusercontent.com/ziebamikolaj/pull-desk/main/public/icon.svg" width="56" height="56" alt="">

# pull-desk

**Your agents open ten pull requests a day. This is the desk you review them at.**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/ziebamikolaj/pull-desk/main/site/img/tour-dark.gif">
  <img src="https://raw.githubusercontent.com/ziebamikolaj/pull-desk/main/site/img/tour.gif" width="900" alt="A pull request reviewed in pull-desk: picked from the list, its page before and after compared with a slider, only the two real changes marked, merged, and the next pull request opens by itself.">
</picture>

### [Try it in your browser](https://ziebamikolaj.github.io/pull-desk/try/)

The real thing with made-up pull requests. Click anything, also Merge. Or on your computer:

```sh
npx pull-desk --demo
```

[Docs](https://ziebamikolaj.github.io/pull-desk/docs/) · [How it compares](docs/compare.md) · [Host it for your team](docs/hosting.md)

</div>

## On your own repository

```sh
npx pull-desk owner/repo      # any repository on github.com you can read
npx pull-desk                 # the repository of the clone you are in
```

You need Node.js 22 or newer and a GitHub login (`gh auth login` or `GITHUB_TOKEN`). There is nothing to add to the repository.

> [!IMPORTANT]
> Approve, comment and merge are real. Add `--dry` to look around without sending anything.

## See what changed, not what moved

Add one line at the top of a page and a screenshot diff turns everything below it red. pull-desk lines the two pictures up again, says "The rest moved 116 px down", and marks what is left.

| Compared at the same place | In pull-desk |
| :---: | :---: |
| <img src="https://raw.githubusercontent.com/ziebamikolaj/pull-desk/main/site/img/pair-naive.webp" width="420" alt="A recipe page where almost everything below the title is red, because it moved."> | <img src="https://raw.githubusercontent.com/ziebamikolaj/pull-desk/main/site/img/differences.webp" width="420" alt="The same page. Two blue frames mark the new progress bar and the boxes to tick, the rest is pale."> |

The screenshots come from the description, where you or your agent put them. [How it works](docs/moved-or-changed.md) · [A script that takes them](docs/screenshots.md)

## See what broke, not the whole log

A failed check opens at the file, the line and the message.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/ziebamikolaj/pull-desk/main/site/img/broke-dark.gif">
  <img src="https://raw.githubusercontent.com/ziebamikolaj/pull-desk/main/site/img/broke.gif" width="800" alt="One click on What went wrong shows rank.test.ts, line 12, the name of the test, what it expected and the code around it.">
</picture>

## Merge what you saw, and nothing else

Somebody, or some agent, pushes while your finger is on Merge. The button locks until you have looked at the new commits.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/ziebamikolaj/pull-desk/main/site/img/pushed-dark.gif">
  <img src="https://raw.githubusercontent.com/ziebamikolaj/pull-desk/main/site/img/pushed.gif" width="800" alt="The merge dialog is open. A new commit arrives, the dialog says that something was pushed while you were deciding, and Merge is locked.">
</picture>

Approve and merge always send exactly the commit on your screen. [Why that matters](docs/merge-the-commit-you-reviewed.md)

## Read the code in the order that matters

First the files where the author says the decision is. Then the rest. Mechanical changes, tests and generated files come last. Code that only moved says where it came from.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/ziebamikolaj/pull-desk/main/site/img/code-dark.webp">
  <img src="https://raw.githubusercontent.com/ziebamikolaj/pull-desk/main/site/img/code.webp" width="800" alt="Two functions in a new file have a grey background and the words: moved from format.ts:3, moved from shopping-total.ts:5.">
</picture>

## Every commit remembers its review

A shared copy writes the address of the review into the commit it merges. Months later, `git log` leads straight to the screenshots, the discussion and the reason.

```
feat(recipes): tick off ingredients while you cook (#214)

Review: https://review.example.com/214
```

For commits from before, `/commit/<id>` finds the pull request.

## Also

- **A list that says whose turn it is.** Ready for you, Stuck, Waiting, each with its reason.
- **"Since your last visit"** shows only what is new.
- **Comments** with whose turn each one is. Notes stay in your browser until you send them.
- **After the merge** it follows the deploy, and one button opens a revert.
- **Keyboard shortcuts, dark mode, and all of it on a phone.**

## Is it for you?

**Yes**, if you or your small team get many pull requests a day, a lot of them from Claude Code, Codex, Cursor or Copilot, and you want to decide faster without looking less closely.

**No**, if you want bugs found automatically, work in stacked pull requests, need one list over many repositories, or use GitLab or GitHub Enterprise Server.

pull-desk is an open source, self-hosted review page for GitHub pull requests. It puts before/after screenshots side by side, says which pull requests are ready for you and why, shows the code in reading order, points at what broke in a failed check, and merges only the commit you saw. It works with any language and has no AI in it: it helps a person review.

## Safe to try

- It talks only to GitHub, with your login. No telemetry, no server of ours.
- It does only what you click. It never merges by itself.
- Your computer keeps the pictures for 30 days, your browser the notes you haven't sent. Everything else stays on GitHub.

[Everything it sends and stores](docs/security.md)

## More

| | |
| --- | --- |
| [For your agents](docs/agents.md) | A block for AGENTS.md or CLAUDE.md, so that descriptions say where the decision is, what the risk is and what was not checked |
| [For a team](docs/hosting.md) | One shared copy with GitHub sign-in, and [a link on every pull request](docs/link.md) |
| [Settings](docs/configuration.md) | Your issue tracker, previews, your review bot, headings in another language. All optional |
| [Questions](docs/faq.md) | Short answers |

**Status:** version 0.1, young. Developed and tested on Linux with Chromium. Firefox, Safari, macOS and Windows have not been tried yet, so reports are welcome. Finding what broke works best for ESLint, Prettier, TypeScript, Vitest and Playwright.

**Working on it:** `npm ci --ignore-scripts`, `npm run demo`, `npm test`. Plain JavaScript, no framework, no build step. [CONTRIBUTING.md](CONTRIBUTING.md) says how.

[MIT license](LICENSE) · [Libraries and fonts inside](THIRD-PARTY-NOTICES.md) · [Report a security problem](SECURITY.md)
