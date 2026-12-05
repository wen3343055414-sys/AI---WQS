FROM node:24-bookworm-slim AS verify
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY src/ src/
COPY admin/ admin/
COPY scripts/ scripts/
COPY db/ db/
COPY tests/ tests/
RUN npm test && npm run build

FROM node:24-bookworm-slim AS runtime
WORKDIR /app
ARG APP_VERSION=local
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000 DATA_DIR=/data APP_VERSION=$APP_VERSION
COPY --from=verify --chown=node:node /app/package.json ./
COPY --from=verify --chown=node:node /app/src/ ./src/
RUN mkdir -p /data && chown node:node /data
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=3s --start-period=5s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:' + process.env.PORT + '/api/health').then(async r => process.exit(r.ok && (await r.json()).status === 'ok' ? 0 : 1)).catch(() => process.exit(1))"]
CMD ["node", "src/server.js"]
