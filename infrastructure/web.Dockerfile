# The landing page and the Studio build served by Caddy, which also proxies /api.
# Build from the repository root.
FROM node:24-bookworm-slim AS build
RUN corepack enable
WORKDIR /src
COPY . .
# The public address, for the landing page's canonical link and link preview. Optional.
ARG SITE_URL=""
RUN pnpm install --frozen-lockfile && pnpm --filter @rune/studio --filter @rune/marketing build

FROM caddy:2-alpine
COPY infrastructure/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /src/apps/studio/dist /srv
COPY --from=build /src/apps/marketing/dist /srv-site
