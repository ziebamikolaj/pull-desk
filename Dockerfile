# pull-desk for a server, where everybody signs in with their own GitHub account. compose.yaml shows how to run it.
# There is nothing to install or build: it has no dependencies at run time.
FROM node:26-alpine@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33

WORKDIR /app
COPY . .
RUN mkdir /cache && chown node:node /cache

ENV NODE_ENV=production PULL_DESK_CACHE=/cache
USER node
VOLUME /cache
EXPOSE 8804
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --start-interval=1s CMD wget -q -O /dev/null "http://127.0.0.1:${PORT:-8804}/health" || exit 1
ENTRYPOINT ["node", "/app/bin/pull-desk.mjs"]
