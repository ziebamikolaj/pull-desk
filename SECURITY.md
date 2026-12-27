# Security

## Report a problem

Please report it in private: [open a security advisory](https://github.com/ziebamikolaj/pull-desk/security/advisories/new). Don't open an issue for it.

Say what somebody could do, how, and on which version. We try to answer within a week. Only the newest version gets fixes.

## What pull-desk can do with your account

It acts as you on GitHub, so it is worth knowing how it treats your login.

**On your computer** it uses `GITHUB_TOKEN`, `GH_TOKEN` or the login of the `gh` command, in this order. The token stays in the memory of the process and goes to `api.github.com`, and to `github.com` for pictures in descriptions of a private repository. The page itself never gets it. The server listens on `127.0.0.1` only. Everybody who can use that address on your computer acts as you, also other accounts on the same computer.

**Hosted**, everybody signs in with their own GitHub account. The token is in a cookie that is encrypted with `PULL_DESK_KEY` (AES-256-GCM, `HttpOnly`, `Secure`, `SameSite=Lax`, 30 days). The server stores no tokens. The sign-in asks for the `repo` scope, because GitHub's OAuth apps have no smaller one that can merge in private repositories. Whoever has `PULL_DESK_KEY` and a cookie has the token in it: keep the key out of the repository. A new key signs everybody out.

**What stays on the disk** is a cache of pictures in `~/.cache/pull-desk` (or `PULL_DESK_CACHE`), readable by your user only. Code is never written there. It holds pictures from private repositories, and can be deleted at any time. Nothing is sent anywhere but GitHub, and there is no telemetry.

**In a clone you don't trust**, don't start it with `npx`. `npx` prefers `node_modules/.bin/pull-desk` of the folder you are in and follows its `.npmrc`, so a hostile clone could run its own code with your login in reach. That happens before pull-desk starts, so it can't prevent it. Use `npx github:ziebamikolaj/pull-desk owner/repo` in another folder, or install it with `npm install -g pull-desk`.

**The settings of a clone** are those of the branch that is checked out. After `gh pr checkout` the author of the pull request wrote `pull-desk.config.json`. It can't run code or send your token anywhere, but it can fold files, take the "sensitive" mark off and name another repository. pull-desk prints the file it uses and what it hides, and says it above the files. To decide without it, start in another folder.

## What has to stay true

A way around one of these is a security problem, whatever it takes:

- A merge or an approval sends exactly the commit that was on the screen.
- A change needs the page's own origin and its header. Another website can't make one.
- What people write in pull requests can't run as code in the page. It goes through DOMPurify, and the page's policy allows no scripts from elsewhere.
- Pictures are fetched only from GitHub's own hosts, also after a redirect, and the token goes to `github.com` alone.
- Hosted, nobody sees anything of a repository that their own GitHub account can't open. That is checked again every minute, so access that was taken away can last up to a minute.
- With `--dry`, nothing is sent.
- One pull request can't stop the page for everybody, whatever is in its description.

Not covered: somebody who already controls your computer or your GitHub account, and what the authors of a pull request put into its preview, which opens as its own site.
