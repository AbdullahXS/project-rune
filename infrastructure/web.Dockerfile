# The Studio build and the page at "/", served by Caddy, which also proxies /api.
# Build from the repository root.
FROM node:24-bookworm-slim AS build
RUN corepack enable
WORKDIR /src
COPY . .
# The public address, for the canonical link and link preview of the page at "/". Optional.
ARG SITE_URL=""
# Studio shows signing in, teams, links and publishing only where it is built for a server.
ENV VITE_RUNE_SERVER=1
RUN pnpm install --frozen-lockfile && pnpm --filter @rune/studio build
# The public page is not part of every copy of the source. Without it, "/" leads to Studio.
RUN if [ -f apps/marketing/package.json ]; then \
      pnpm --filter @rune/marketing build && cp -r apps/marketing/dist /site; \
    else cp -r infrastructure/site /site; fi

FROM caddy:2-alpine
COPY infrastructure/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /src/apps/studio/dist /srv
COPY --from=build /site /srv-site
