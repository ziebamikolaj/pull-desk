<!--
path: /guides/before-after-screenshots/
title: Before and after screenshots in a GitHub pull request | pull-desk
description: Put a table with Before and After columns into the pull request description. How to take matching pairs with Playwright, where to keep them when a script or an agent makes them, and what makes a pair useful.
updated: 2026-12-25
-->
# Before and after screenshots in a GitHub pull request

Put a table with the columns "Before" and "After" into the description, one row per screen. GitHub shows the pictures next to each other, and it needs no tool.

```md
## Screenshots

| Screen | Before | After |
| --- | --- | --- |
| Cart 1440 | <img width="420" alt="cart before" src="https://github.com/user-attachments/assets/…"> | <img width="420" alt="cart after" src="https://github.com/user-attachments/assets/…"> |
| Cart 390 | <img width="200" alt="cart before" src="https://github.com/user-attachments/assets/…"> | <img width="200" alt="cart after" src="https://github.com/user-attachments/assets/…"> |
```

You get the addresses by pasting a picture into the description box on GitHub. Doing it by hand is fine for one screen. For more, let a script do it.

## What makes a pair useful

Both pictures have to show the same thing, so that every difference comes from the change.

- **Same size.** One width for desktop and one for phone, for example 1440 and 390, and the whole page instead of what fits the window.
- **Same data.** The same account and the same content. A list with other entries looks like a change everywhere.
- **Same moment.** Fix the clock and turn animations off, or dates and spinners differ in every picture.
- **The state that changed.** If the change is about an error message, the picture shows the error message.
- **"Before" from the target branch**, not from your memory: take it before you start, or from a second copy of the repository.

A new screen has no before. Leave the cell empty or write "–".

## Take the pairs with Playwright

Save this as `pr-shots.mjs` and change the list of screens. It takes each screen at both widths.

```js
// node pr-shots.mjs before http://localhost:3000   with the target branch running
// node pr-shots.mjs after  http://localhost:3000   with your branch running
import { chromium } from 'playwright'

const SCREENS = { cart: '/cart', 'empty-cart': '/cart?items=0' }
const WIDTHS = [1440, 390]

const [side, base] = process.argv.slice(2)
if (!['before', 'after'].includes(side) || !base) throw new Error('Usage: node pr-shots.mjs before|after <address>')
const browser = await chromium.launch()
for (const width of WIDTHS) {
  const page = await browser.newPage({ viewport: { width, height: 900 }, reducedMotion: 'reduce', locale: 'en-US', timezoneId: 'UTC' })
  await page.clock.setFixedTime('2026-01-15T10:00:00Z')
  for (const [name, path] of Object.entries(SCREENS)) {
    await page.goto(new URL(path, base).href)
    await page.waitForLoadState('networkidle')
    await page.evaluate(() => document.fonts.ready)
    await page.screenshot({ path: `shots/${side}-${name}-${width}.png`, fullPage: true, animations: 'disabled' })
  }
  await page.close()
}
await browser.close()
```

It needs `npm install --save-dev playwright` and, once, `npx playwright install chromium`. If your page keeps a connection open, replace the wait for `networkidle` with a wait for something on the page.

## Where a script or an agent keeps the pictures

Pasting needs a person in a browser. A script can put the pictures on a branch of their own and link them from the description. The branch has no history in common with your code and never gets merged.

This takes the files from `shots/`, puts them on the branch `pr-assets` in a folder named after your branch, and prints the table:

```sh
#!/bin/sh
# sh pr-shots.sh
set -e
repo=$(gh repo view --json nameWithOwner --jq .nameWithOwner)
folder=$(git branch --show-current | tr / -)
dir=$(mktemp -d)
trap 'git worktree remove --force "$dir"; git branch --quiet -D pr-assets 2>/dev/null || true' EXIT
if git fetch --quiet origin pr-assets 2>/dev/null
then git worktree add --quiet --detach "$dir" FETCH_HEAD
else git worktree add --quiet --orphan -b pr-assets "$dir"
fi
mkdir -p "$dir/$folder"
cp shots/*.png "$dir/$folder/"
git -C "$dir" add .
git -C "$dir" diff --cached --quiet || git -C "$dir" commit --quiet -m "Screenshots for $folder"
git -C "$dir" push --quiet origin HEAD:refs/heads/pr-assets

link="https://github.com/$repo/blob/pr-assets/$folder"
echo "| Screen | Before | After |"
echo "| --- | --- | --- |"
for after in shots/after-*.png; do
  name=$(basename "$after" .png | cut -d- -f2-)
  before="–"
  [ -f "shots/before-$name.png" ] && before="![before $name]($link/before-$name.png?raw=true)"
  echo "| $name | $before | ![after $name]($link/after-$name.png?raw=true) |"
done
```

It needs Git 2.42 or newer and the GitHub CLI. In a public repository the pictures are public, so don't photograph real customer data.

GitHub also has [pull request artifacts](https://github.com/orgs/community/discussions/214960), in public preview since 7 December 2026: HTML or Markdown pages attached to a commit, with their own tab. pull-desk does not read those yet.

## What pull-desk makes of them

![The Screens part of pull-desk. Two changes are marked with a blue frame, everything that only moved is pale. A line above says: 2 changes, the rest moved 116 px down.](../site/img/screens.webp)

It finds the pairs in the description and compares them: wipe, side by side, flip, or only the differences. It steps through the changes and [keeps content that only moved apart from content that changed](moved-or-changed.md). Nothing has to be set up for that.

A pair is recognized by any of these:

- a table with the columns Before and After, Old and New, or Current and Proposed
- a table with a row "Before" and a row "After"
- the words "Before" and "After" above the pictures
- names or alt texts such as `cart-before-1440.png` and `cart-after-1440.png`

Two pictures without any of this are never called a pair. Pictures are shown only from GitHub's own addresses: pasted ones, and files in a repository.

If you keep pictures on a branch, `"screenshots": { "branch": "pr-assets" }` in the [configuration](configuration.md) also finds files named `before-<screen>-<width>.png` in a folder named after the issue id in the title.

Try it with made-up pull requests: `npx github:ziebamikolaj/pull-desk --demo`, then open "Tick off ingredients while you cook" and Screens.
