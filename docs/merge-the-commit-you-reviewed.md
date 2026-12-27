<!--
path: /guides/merge-the-commit-you-reviewed/
title: Merge only the commit you reviewed on GitHub | pull-desk
description: Someone pushes after you approved, and the merge takes a commit nobody looked at. Two branch rules against it, and how to send the commit along with gh or the GitHub API so the merge is refused.
updated: 2026-12-25
-->
# Merge only the commit you reviewed on GitHub

Send the commit you looked at along with the merge. GitHub then refuses when the branch has moved on:

```sh
gh pr merge 123 --squash --match-head-commit <full commit id>
```

Without that option the merge takes whatever is on the branch at that moment, also a commit that was pushed a second ago. With coding agents that happens often: they answer a comment by pushing while you still read.

## With the API

The [merge endpoint](https://docs.github.com/en/rest/pulls/pulls#merge-a-pull-request) has a parameter for it: `sha`, the "SHA that pull request head must match to allow merge". If it doesn't match, the answer is 409 and nothing is merged.

```sh
gh api -X PUT repos/OWNER/REPO/pulls/123/merge -f merge_method=squash -f sha=<full commit id>
```

Take the commit from where you read the code, not from a fresh request just before the merge. A fresh request only tells you what is there now, and that is the thing you haven't seen.

```sh
# before you start reading, not after
gh pr view 123 --json headRefOid --jq .headRefOid
```

## For the whole team: branch rules

Two settings under the branch protection or rulesets of the repository, both explained in [GitHub's documentation](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches):

- **Dismiss stale pull request approvals when new commits are pushed.** An approval ends when a push changes the diff. Good default. Every small push then needs a new approval.
- **Require approval of the most recent reviewable push.** Somebody other than the person who pushed last has to approve. This stops a person from approving, pushing and merging on their own.

These rules protect approvals. They don't help when no approval is required, for example when you merge the pull requests of your own agents. There only the commit in the merge itself helps.

An approval names a commit as well: the [review endpoint](https://docs.github.com/en/rest/pulls/reviews#create-a-review-for-a-pull-request) takes a `commit_id`.

## In pull-desk

The page keeps the commit it showed you. Approve and Merge send that one. When something is pushed, both are locked until you have opened the new commits:

![The merge dialog of pull-desk. It says: Something was pushed while you were deciding. The button Merge is off, another one says Show the new commits.](../site/img/pushed.webp)

It asks GitHub for the current commit before it sends anything, and sends `sha` with the merge for the moment in between. Code then has "Since your last visit" with only what is new. The rule can't be turned off. [More about what it sends](security.md).
