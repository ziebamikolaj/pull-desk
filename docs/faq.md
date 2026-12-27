<!--
path: /docs/faq/
title: Questions about pull-desk
description: Which languages does it work with, does it use AI, does it send code anywhere, where do the screenshots come from, does it work with GitHub Enterprise or GitLab. Short answers.
updated: 2026-12-27
-->
# Questions

## Which languages does it work with?

Any. It reads the diff, the description and the checks of a pull request, not the language.

## Does it use AI?

No. It helps a person review, also the pull requests that coding agents write. It doesn't read the code for you and needs no model or key. If you have a review bot, it can [show what the bot found](configuration.md#an-ai-review-bot).

## Do I have to install anything in my repository?

No. No app, no workflow, no file. `npx github:ziebamikolaj/pull-desk owner/repo` works on any repository on github.com that you can read.

## Does it send my code anywhere?

No. It talks to GitHub and to nobody else, with your own login. There is no telemetry. Here is [everything it sends and stores](security.md).

## How is it different from GitHub's own page?

It compares before/after screenshots and says what only moved, sorts files so that the decision comes first, shows the broken part of a failed log, and says for each pull request why it is or isn't ready for you. GitHub's page has much that this one doesn't: settings, labels, assignees, projects, every event in the timeline. You can switch at any time, because everything is stored on GitHub. [Longer comparison](compare.md).

## Where do the screenshots come from?

From the description of the pull request. pull-desk doesn't take them. A person can paste them, or [a script or an agent can make them](screenshots.md).

## Does it work without screenshots and special headings?

Yes. Parts without content are left out. The list, code, comments, checks and merging work on any pull request.

## Does it work with GitHub Enterprise or GitLab?

No. It works with repositories on github.com. GitHub Enterprise Server, GitLab and Bitbucket are not supported.

## Can it show several repositories in one list?

No. One running copy shows one repository. Start a second one with another `--port`.

## Can I merge by accident?

Every merge asks once more and lists what is still open. It merges only the commit you saw. With `--dry` nothing is sent at all.

## Does it support stacked pull requests and merge queues?

No. A pull request that goes into another branch is marked as such, and that's all. For stacks, [other tools are better](compare.md#when-something-else-fits-better). Merge queues are not handled.

## Can I use it on a phone?

Yes. Every part works at 390 px width. On your own computer it listens only there, so for the phone you need [a shared copy](hosting.md).

## What does it cost?

Nothing. It is open source under the MIT license, and there is no paid version.

## How finished is it?

It is young: version 0.1. It was developed and tested on Linux with Chromium. Firefox, Safari, macOS and Windows have not been tried yet. Reports are welcome in the [issues](https://github.com/ziebamikolaj/pull-desk/issues).
