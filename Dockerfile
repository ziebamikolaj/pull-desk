# pull-desk for a server, where everybody signs in with their own GitHub account. compose.yaml shows how to run it.
# There is nothing to install or build: it has no dependencies at run time.
FROM node:24-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f

WORKDIR /app
COPY . .
RUN mkdir /cache && chown node:node /cache

ENV NODE_ENV=production PULL_DESK_CACHE=/cache
USER node
VOLUME /cache
EXPOSE 8804
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --start-interval=1s CMD wget -q -O /dev/null "http://127.0.0.1:${PORT:-8804}/health" || exit 1
ENTRYPOINT ["node", "/app/bin/pull-desk.mjs"]
