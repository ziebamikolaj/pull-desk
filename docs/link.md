<!--
path: /docs/link-on-every-pull-request/
title: Put a pull-desk link on every pull request | pull-desk
description: A GitHub Actions workflow that puts a link to your review page at the top of every pull request description, for new ones and for those that are already open.
updated: 2026-12-25
-->
# A link on every pull request

Copy the workflow below to `.github/workflows/pull-desk-link.yml` on your default branch and change `PULL_DESK_URL`. From then on every new pull request starts with "Open in pull-desk". It needs [a shared pull-desk](hosting.md), because the link has to work for everybody.

**For the pull requests that are already open:** on GitHub open Actions, Review link, and press "Run workflow" once.

When somebody, or an agent, rewrites the description and the link gets lost, the workflow puts it back. pull-desk knows the line by its marker `<!-- pull-desk -->` and doesn't show it on its own page.

## The workflow

<!-- file: examples/pull-desk-link.yml -->
```yaml
# Puts a link to your hosted pull-desk on top of every pull request description, and puts it back when somebody,
# or an agent, rewrites the description. Copy it to .github/workflows/pull-desk-link.yml on the default branch
# and change the address. For the pull requests that are open already: Actions, Review link, Run workflow.
name: Review link

on:
  # "_target" so that it may also edit pull requests from forks. That is safe here: nothing of the pull request
  # is checked out or run, and its text never becomes part of the script.
  pull_request_target:
    types: [opened, edited, reopened]
  workflow_dispatch:
  # What other workflows open or edit with GITHUB_TOKEN starts nothing here. If yours do that, look at all of them now and then:
  # schedule: [{ cron: '17 */3 * * *' }]

permissions:
  pull-requests: write

# one at a time for each pull request
concurrency:
  group: review-link-${{ github.event.pull_request.number || 'all' }}

jobs:
  link:
    runs-on: ubuntu-latest
    timeout-minutes: 10
    env:
      PULL_DESK_URL: https://review.example.com
      GH_TOKEN: ${{ github.token }}
      GH_REPO: ${{ github.repository }}
      NUMBER: ${{ github.event.pull_request.number }}
    steps:
      - shell: bash
        run: |
          link () {
            # The text is read now, not taken from the event: it may have changed since.
            local was now
            was=$(gh api "repos/$GH_REPO/pulls/$1" --jq '.body // ""' | tr -d '\r') || return 1
            # pull-desk leaves out the line with this marker. It has to be HTML: GitHub reads no Markdown on a line that starts with a comment.
            now=$(printf '<!-- pull-desk --><a href="%s/%s">Open in pull-desk</a>\n\n' "${PULL_DESK_URL%/}" "$1"
              sed '/^<!-- pull-desk -->/d' <<< "$was" | sed '/[^[:space:]]/,$!d')
            if [ "$now" = "$was" ]; then return; fi
            if [ "${#now}" -gt 65536 ]; then echo "::warning::#$1 has no room left for the link"; return; fi
            # An edit made with this token starts no workflow, so this can't go round in circles.
            printf '%s' "$now" | gh api -X PATCH "repos/$GH_REPO/pulls/$1" -F body=@- --silent || return 1
            echo "#$1 has the link"
          }
          if [ -n "$NUMBER" ]; then link "$NUMBER"; exit; fi
          for n in $(gh api --paginate "repos/$GH_REPO/pulls?state=open&per_page=100" --jq '.[].number'); do
            link "$n" || echo "::warning::#$n was left as it is"
            sleep 1
          done
```
<!-- /file -->

## Is `pull_request_target` safe here?

Yes, as it is. That event may edit pull requests from forks, which is why it is needed. It becomes dangerous when a workflow runs code from the pull request. This one checks nothing out, and the description never becomes part of the script. Keep it that way when you change it.

## Without a server

Everybody who runs `npx github:ziebamikolaj/pull-desk` on the default port can use `http://localhost:8804/123`. That is a good bookmark, but not a link for a description that others read.
