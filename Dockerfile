# Compatibility targets for the original Docker build command.
# Compose builds each project's own Dockerfile and context.
FROM node:24-bookworm-slim AS runtime
WORKDIR /app
ARG APP_VERSION=local
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000 DATA_DIR=/data APP_VERSION=$APP_VERSION
COPY --chown=node:node qiaozora-backend/package.json ./
COPY --chown=node:node qiaozora-backend/src/ ./src/
RUN mkdir -p /data && chown node:node /data
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=3s CMD ["node", "-e", "fetch('http://127.0.0.1:' + process.env.PORT + '/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"]
CMD ["node", "src/server.js"]

FROM node:24-bookworm-slim AS frontend
WORKDIR /app
COPY --chown=node:node qiaozora-frontend/package.json ./
COPY --chown=node:node qiaozora-frontend/public/ ./public/
COPY --chown=node:node qiaozora-frontend/admin/ ./admin/
COPY --chown=node:node qiaozora-frontend/scripts/build.mjs qiaozora-frontend/scripts/serve.mjs ./scripts/
ARG FRONTEND_VERSION=0.3.0
ENV NODE_ENV=production QIAOZORA_FRONTEND_HOST=0.0.0.0 QIAOZORA_FRONTEND_PORT=8080 FRONTEND_VERSION=$FRONTEND_VERSION
USER node
RUN npm run build
EXPOSE 8080
CMD ["node", "scripts/serve.mjs", "--built"]
