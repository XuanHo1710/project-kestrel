# Debian, not Alpine: onnxruntime ships glibc binaries only.
FROM node:22-bookworm-slim AS base
WORKDIR /app
ENV ONNXRUNTIME_NODE_INSTALL=skip

FROM base AS production-deps
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund

FROM production-deps AS model
ENV MODEL_CACHE_DIR=/models
COPY scripts ./scripts
RUN node scripts/download-model.mjs

FROM base AS build
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY tsconfig.json nest-cli.json ./
COPY src ./src
RUN npm run build

FROM base
ENV NODE_ENV=production MODEL_CACHE_DIR=/models
COPY --from=production-deps /app/node_modules ./node_modules
COPY --from=model --chown=node:node /models /models
COPY --from=build /app/dist ./dist
COPY package.json ./
USER node
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=5s --start-period=30s --retries=5 \
  CMD node -e "fetch('http://localhost:'+(process.env.PORT||3000)+'/api/status').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "dist/main.js"]
