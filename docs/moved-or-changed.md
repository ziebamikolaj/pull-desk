<!--
path: /guides/moved-or-changed/
title: Screenshot diffs: tell moved content from real changes | pull-desk
description: One new line pushes everything below it down, and a pixel comparison calls the whole page changed. Why that happens, how to line the pictures up again, and when it cannot work.
updated: 2026-12-25
-->
# Tell moved content from real changes in a screenshot diff

A pixel comparison looks at the same place in both pictures. When something new appears near the top, everything below it stands somewhere else, so all of it counts as changed. The way out is to find out how far the content moved, line both pictures up by that distance, and compare again.

## The same pair, both ways

This is a recipe page. The change adds a progress bar and boxes to tick.

Compared at the same place, 34% of the pixels differ, spread over 946 of 1,191 rows. The two things that changed are in there somewhere:

![The recipe page with every pixel marked red that differs from the old picture at the same place. Almost everything below the title is red.](../site/img/pair-naive.webp)

After lining up what moved, two changes are left, and one sentence for the rest: it moved 116 px down.

![The same page in pull-desk. Two blue frames mark the new progress bar and the ingredients with boxes. Everything else is pale.](../site/img/differences.webp)

Both pictures come from the [demo](getting-started.md): `npx github:ziebamikolaj/pull-desk --demo`, pull request 214.

## How it works

pull-desk does this in your browser, without a model and without sending the pictures anywhere:

1. It marks every pixel that differs at the same place.
2. In the marked areas it takes small patches with some texture, 16 by 6 pixels, and looks for exactly the same patch in the old picture. Each hit votes for a distance.
3. A distance with enough votes is a move. It is followed from patch to patch as far as it explains what is there.
4. A move counts only when the thing also left its old place. If it is still there, the second one is a copy, and a copy is new.
5. What no move explains is a change. Neighboring pieces become one, sorted from top to bottom.

A small part that went its own way, such as a button that changed sides, is still listed as a change. A page that made room is not.

## When it does not work

- **Text that wraps differently.** A narrower column breaks lines elsewhere. The words are the same, the picture is not, so it counts as changed.
- **Resized content.** Something 5% larger matches nowhere.
- **Lossy pictures.** JPEG changes pixels everywhere. Use PNG.
- **Plain areas.** An empty white card fits on any other. Without an edge or text there is no proof that it moved.
- **Very large pairs.** Above 50 million pixels together, or when it takes longer than six seconds, only the comparison at the same place is shown.
- **Other data in the two pictures.** No tool can know that a new entry in a list is not part of the change. [Take both with the same data](screenshots.md).

## Other ways to get rid of the noise

- **Test tools** let you ignore regions or allow a threshold. That suits a test that has to pass or fail. A threshold also hides small real changes, so it is a poor fit for a person who wants to see them.
- [Applitools](https://applitools.com/docs/autonomous/content/topics/vertical-shifts.htm) has the same idea as an option in its visual tests: when a paragraph grows, it reports the paragraph and not what was pushed down below it.
- **Cropping** to the component that changed avoids the question. Storybook and similar tools do that well, but then nobody sees what the change did to the rest of the page.
- **Swipe and onion skin** on GitHub [work for image files in the diff](https://docs.github.com/en/repositories/working-with-files/using-files/working-with-non-code-files). They lay one picture over the other as it is.
