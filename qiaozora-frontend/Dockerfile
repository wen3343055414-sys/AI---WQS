FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY public/ public/
COPY admin/ admin/
COPY scripts/ scripts/
COPY tests/ tests/
ARG FRONTEND_VERSION
RUN npm test && FRONTEND_VERSION="$FRONTEND_VERSION" npm run build

FROM node:24-bookworm-slim AS runtime
WORKDIR /app
ARG FRONTEND_VERSION=0.3.0
ENV NODE_ENV=production QIAOZORA_FRONTEND_HOST=0.0.0.0 QIAOZORA_FRONTEND_PORT=8080 FRONTEND_VERSION=$FRONTEND_VERSION
COPY --from=build --chown=node:node /app/package.json ./
COPY --from=build --chown=node:node /app/scripts/serve.mjs ./scripts/
COPY --from=build --chown=node:node /app/public/api-client.js ./public/
COPY --from=build --chown=node:node /app/dist/ ./dist/
COPY --from=build --chown=node:node /app/dist-admin/ ./dist-admin/
USER node
EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=3s --start-period=5s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:' + process.env.QIAOZORA_FRONTEND_PORT + '/_health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"]
CMD ["node", "scripts/serve.mjs", "--built"]
