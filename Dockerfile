# Two images from one file:
#   docker build .               -> web: the static app on nginx (default)
#   docker build --target api .  -> the optional lookup server

# Build: tests must pass or no image is produced, so the running version stays live.
FROM node:26-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
# The release this is (CI passes the tag's version, or "edge" for main) and its commit: shown in
# the app and written to /version.json. Left out, a build calls itself "dev".
ARG APP_VERSION=dev
ARG APP_COMMIT=
RUN npm test && npm run build && npm run build:server

# DB-IP Lite city and ASN databases (CC BY 4.0) for the lookup server.
# CI passes the current month, so the layer refreshes monthly.
FROM node:26-alpine AS geo
ARG GEO_MONTH=
COPY scripts/fetch-geo.mjs /fetch-geo.mjs
RUN node /fetch-geo.mjs /geo $GEO_MONTH

# Lookup server: one bundled file plus the databases, run as the node user.
FROM node:26-alpine AS api
WORKDIR /app
ENV NODE_ENV=production PORT=8787 GEO_DB_DIR=/app/data
COPY --from=build /app/dist-server/server.mjs ./server.mjs
COPY --from=geo /geo ./data
USER node
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO /dev/null http://127.0.0.1:8787/api/health || exit 1
CMD ["node", "server.mjs"]

# Web (default target). Set PACKETWALK_API_URL (e.g. http://packetwalk-api:8787)
# to forward /api to the lookup server; left empty, /api answers 503.
# Set OAUTH2_PROXY_URL (e.g. http://oauth2-proxy:4180) to make /api need sign-in.
FROM nginx:1.31-alpine AS web
ENV PACKETWALK_API_URL="" OAUTH2_PROXY_URL="" NGINX_ENTRYPOINT_LOCAL_RESOLVERS=1
COPY nginx/default.conf.template /etc/nginx/templates/default.conf.template
COPY nginx/security-headers.conf /etc/nginx/snippets/security-headers.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO /dev/null http://127.0.0.1/ || exit 1
