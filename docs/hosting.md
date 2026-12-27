<!--
path: /docs/self-host/
title: Self-host a GitHub pull request review page | pull-desk
description: Run one pull-desk for your team. Everybody signs in with their own GitHub account and acts as themselves. What to set, the OAuth app, a proxy in front, and what the server keeps.
updated: 2026-12-27
-->
# One pull-desk for a team

Run it on a server behind https, with a GitHub OAuth app for the sign-in. Everybody then acts as themselves, with their own rights, and the server keeps no logins. One running copy serves one repository.

If everybody is happy to run `npx github:ziebamikolaj/pull-desk` on their own computer, you don't need any of this.

## 1. Make the OAuth app

On GitHub: Settings of the organization (or your own), Developer settings, OAuth Apps, New OAuth App.

| Field | Value |
| --- | --- |
| Homepage URL | `https://review.example.com` |
| Authorization callback URL | `https://review.example.com/login/done` |

Keep the client id and make a client secret. If your organization restricts OAuth apps, an owner has to approve it.

## 2. Start it

These settings are needed, whichever way you start it:

```
PULL_DESK_REPO=acme/shop
PULL_DESK_URL=https://review.example.com
PULL_DESK_OAUTH_ID=<client id>
PULL_DESK_OAUTH_SECRET=<client secret>
PULL_DESK_KEY=<random characters, see below>
```

`PULL_DESK_KEY` encrypts the sign-in cookies and needs at least 32 characters. `openssl rand -hex 32` makes one. `PULL_DESK_OAUTH_ID` is what turns the sign-in on. Without an https address, the secret and the key it refuses to start.

### With Docker

Put the settings into a file named `.env` next to [compose.yaml](https://github.com/ziebamikolaj/pull-desk/blob/main/compose.yaml):

```sh
git clone https://github.com/ziebamikolaj/pull-desk.git
cd pull-desk
# write .env, then
docker compose up -d --build
```

It listens on `127.0.0.1:8804`, runs without root and can write only to its cache.

### Without Docker

You need Node.js 22 or newer. Put the settings into a file that only root can read, for example `/etc/pull-desk.env`, and add the line `BIND=127.0.0.1`. Then install it into a folder and start it with these settings:

```sh
mkdir -p /opt/pull-desk && cd /opt/pull-desk
npm install github:ziebamikolaj/pull-desk
set -a; . /etc/pull-desk.env; set +a
npx github:ziebamikolaj/pull-desk
```

As a systemd service:

```
[Unit]
Description=pull-desk
After=network-online.target

[Service]
DynamicUser=yes
CacheDirectory=pull-desk
Environment=PULL_DESK_CACHE=/var/cache/pull-desk
EnvironmentFile=/etc/pull-desk.env
WorkingDirectory=/opt/pull-desk
ExecStart=/usr/bin/node node_modules/pull-desk/bin/pull-desk.mjs
Restart=on-failure

[Install]
WantedBy=multi-user.target
```

A `pull-desk.config.json` in the working directory is read as usual.

## The commit links back

A merge through a shared copy adds one last line to the text GitHub would write anyway: `Review: https://review.example.com/214`. So every commit leads to its screenshots and its discussion. To turn it off, set `"commitLink": "off"` in the [settings](configuration.md). For commits without the line, open `/commit/<id>` with the first 7 letters or more.

## 3. Put a proxy in front

The proxy does https and has to pass the `Host` header on. Every other host name is refused with "Wrong address."

Caddy passes it on by itself:

```
review.example.com {
  reverse_proxy 127.0.0.1:8804
}
```

nginx needs a line for it:

```nginx
location / {
  proxy_pass http://127.0.0.1:8804;
  proxy_set_header Host $host;
}
```

`GET /health` answers `{"ok":true}` under any host name, for your monitoring. Without `BIND=127.0.0.1` it listens on every network interface, which you need only when the proxy runs on another machine.

## Who gets in

Everybody who can read the repository on GitHub with their account. That is asked again every minute, so somebody who leaves the organization is out soon after. For a public repository that means anybody with a GitHub account, each with only their own rights.

The OAuth app asks for the scope `repo`. GitHub has no smaller one that can review and merge in private repositories with an OAuth app. The token travels in an encrypted cookie that only this server can open. It is not written to the disk.

## What the server keeps

- Pictures from pull requests, in `PULL_DESK_CACHE`, for up to 30 days after somebody last looked at them.
- One line in the log for each action: time, login, what, which pull request. No texts.

Changing `PULL_DESK_KEY` signs everybody out. [All about safety](security.md).

## Update

With Docker: `git pull`, then `docker compose up -d --build`. Without: `npm install github:ziebamikolaj/pull-desk` in the folder, then restart the service. Notes people have not sent yet are in their browsers and stay.
