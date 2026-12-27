<!--
path: /guides/review-agent-pull-requests/
title: How to review pull requests written by coding agents | pull-desk
description: Decide what needs you first, read the decision before the code, look at the screens, and merge only what you saw. With a block for AGENTS.md or CLAUDE.md that makes Claude Code, Codex, Cursor and Copilot write descriptions you can review from.
updated: 2026-12-25
-->
# How to review pull requests written by coding agents

Make the agent hand over what a reviewer needs, in the same form every time: what changed, where the decision is, before/after pictures, the risk, and what it did not check. Then review in that order and leave the mechanical part for last.

This works on GitHub's own page too. The block below is written so that people can read it and [pull-desk](getting-started.md) can lay it out.

## Put this into AGENTS.md or CLAUDE.md

```md
## Pull requests

Write the description for a person who has five minutes and was not in this conversation. Use these headings and leave out the ones that don't apply.

- `## Before merging`: only if the reviewer has to know or do something first. Start with that, in one bold sentence. If another pull request has to go first, write "Merge after #123".
- `## Summary`: what is different for the people who use it, and why. Two or three sentences, no file names.
- `## Changes`: a line that starts with "Where the decision is:" and names the one to three files where a choice was made, most important first, with the choice in a few words. Then a line that starts with "Mechanical:" with the files that only follow from it.
- `## Screenshots`: for every changed screen a table with the columns Screen, Before, After. Same width, same data, same state in both. Take "before" from the target branch before you start.
- `## Risk`: "Merge danger: low", "medium" or "high", then what could go wrong and how to undo it. Then a list with boxes, ticked where it applies: Who may see what, Database migration, Payments, Deleting data.
- `## Test plan`: what you tried by hand, as ticked boxes. Leave a box open for what you could not try. Never tick something you did not do.
- `## Release`: what somebody has to do after the merge, as open boxes.

Keep one purpose per pull request. When you move code, move it unchanged and change it in another commit.
When you answer a review comment, answer in its thread and say which commit fixes it.
```

Claude Code reads `CLAUDE.md`, and Codex, Cursor and Copilot read `AGENTS.md`. If you use both, write it once and point the other file to it.

## What comes out

```md
## Before merging

**Links that people already sent around stop working once.** The old links have no secret that can be taken back.

## Summary

Whoever once had the link could open the list even after sharing was turned off. Now every link has its own secret, and turning sharing off throws it away.

## Changes

- Where the decision is: `share-link.ts` (a secret per link, not per list), then `permissions.ts`.
- Mechanical: `share-dialog.tsx`.

## Screenshots

| Screen | Before | After |
| --- | --- | --- |
| Share dialog 1440 | ![before](https://github.com/acme/lists/blob/pr-assets/share/before-share-1440.png?raw=true) | ![after](https://github.com/acme/lists/blob/pr-assets/share/after-share-1440.png?raw=true) |

## Risk

Merge danger: medium. The migration drops a column, so a revert needs the backup.

- [x] Who may see what
- [x] Database migration
- [ ] Payments

## Test plan

- [x] Turn sharing off, open the old link in a private window
- [ ] On a phone

## Release

- [ ] Tell people that they have to share again
```

## A good order

1. **Pick what needs you.** Failed checks, conflicts and drafts are the author's turn. Oldest first among the rest.
2. **Read the notes and the summary.** If you disagree with what it does, stop here. The code doesn't matter yet.
3. **Look at the screens.** It is the fastest way to notice that something else changed as well.
4. **Read the files with the decision.** Much of the code follows from one choice. That choice is what you are asked about.
5. **Skim the mechanical part and the moved code.** Look for what does not fit the pattern.
6. **Check the open boxes.** What was not tried is where you should try.
7. **[Merge the commit you read](merge-the-commit-you-reviewed.md).** An agent may push while you review.

If a description names nothing that was not checked, ask: "What did you not check?" is a good first comment.

## What pull-desk does with it

![The list of pull requests in pull-desk. Under a title stands the author's most important note, next to it the risks, and small before/after pictures at the end of each row.](../site/img/queue.webp)

| In the description | On the page |
| --- | --- |
| Before merging | First sentence in the list, whole text before the merge |
| "Merge after #123" | A warning until #123 is merged |
| Where the decision is, Mechanical | The order of the files: Start here, Code, Mechanical, Tests |
| Screenshots | [Screens](screenshots.md), compared for you |
| Merge danger, ticked boxes | Risks next to the title |
| Open boxes in Release | Said again in the merge dialog |

None of it is required. Without it you get the plain description, the files sorted by size with tests and generated files last, and everything GitHub knows about checks and comments.

pull-desk does not read the code for you and runs no AI. The words and the ticks are the author's: a claim, not a proof.
