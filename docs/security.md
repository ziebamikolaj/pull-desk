<!--
path: /docs/safety/
title: What pull-desk sends and stores | pull-desk
description: What pull-desk can do with your GitHub access, which rules every merge and approval goes through, where your data goes and what is kept. In plain words, with the places in the code.
updated: 2026-12-25
-->
# What it sends and stores

It talks only to GitHub, with your own login, and only does what you click. There is no account, no telemetry and no server of ours. It can do on GitHub what your token allows, so treat a running copy like an open terminal with `gh`.

## What it can do on GitHub

These are all the writes there are. Each one follows a click.

- Send a review: comment, approve or request changes, with notes on lines
- Comment and answer. Edit and delete comments, but only those you wrote on this page
- Resolve a thread or open it again, mark a file as viewed
- Merge, bring a branch up to date, open a pull request that undoes a merge
- Run failed jobs again, put the label on that asks your review bot
- Close and open again, turn into a draft and back

It never pushes commits of its own and never merges by itself. They all go through one place, `act` in [`src/pr.mjs`](https://github.com/ziebamikolaj/pull-desk/blob/main/src/pr.mjs), so you can check this list.

With `--dry` none of them leaves your computer.

## The rules for a merge and an approval

- They send the commit that was on the screen. If something was pushed since, both are locked until you have opened the new commits. [Why this matters](merge-the-commit-you-reviewed.md)
- GitHub is asked for the current commit right before, and gets the commit along with the merge, so it refuses as well.
- When GitHub doesn't answer, the page says that it doesn't know, looks again, and keeps Merge locked until it does.
- Everything still open is listed in the merge dialog: failed checks, open comments, the author's notes, boxes that are not ticked.
- Your rights and the rules of the branch stay what they are on GitHub. pull-desk can't get around them.

## Protection against other pages and other people's text

- On your computer it listens on `127.0.0.1` only, and answers only under its own name.
- A write needs the origin of the page and a header that other sites can't send.
- It says which account the page was opened as. After a sign-in as somebody else, the write is refused.
- Descriptions and comments are other people's text. They go through [DOMPurify](https://github.com/cure53/DOMPurify), and the page allows no scripts from elsewhere.
- Pictures in texts are fetched only from GitHub's own addresses. Your token goes to GitHub and nowhere else.
- Another website can't read from it either: its requests are refused.
- The page can't be put into a frame.
- Settings in a clone may come from the branch you review. What they hide is said at the start and above the files. [More about that](configuration.md#settings-in-a-clone)

What it does not protect against: whoever can open `localhost:8804` on your computer acts as you, also a program or another account on it. Stop the server when you share the computer.

It can't protect the start itself: `npx` in a clone you don't trust may run code of that clone. [Start it from another folder there](getting-started.md#ways-to-start-it).

## What is kept, and where

| What | Where | How long |
| --- | --- | --- |
| Pictures from pull requests | `~/.cache/pull-desk` on the computer it runs on | 30 days after the last look. Delete it any time |
| Notes you have not sent, last visits, settings of the page | Your browser | Until you send or delete them |
| Your token, on your own computer | In memory | Until you stop it |
| Your token, on a [shared page](hosting.md) | An encrypted cookie in your browser | 30 days, or until you sign out |

Everything else, code too, is read from GitHub again and kept in memory for a short time.

Texts you send from here end with an invisible marker, `<!-- written-in-pull-desk -->`. It lets the page tell your words from those of an agent that uses your account. It is a hint and no proof: the agent could write it too.

## What it is made of

The npm package has no dependencies. Three libraries are included as files: [highlight.js](https://highlightjs.org), [marked](https://marked.js.org) and DOMPurify, plus two fonts. There is no build step, so the code you install is the code in the repository.

To try it with less trust: `npx github:ziebamikolaj/pull-desk --demo` needs no login, and `--dry` sends nothing.

## Found a problem?

Please report it in private, as described in [SECURITY.md](https://github.com/ziebamikolaj/pull-desk/blob/main/SECURITY.md).
