FROM node:22-alpine AS builder
WORKDIR /app

COPY package.json package-lock.json ./
COPY packages/shared/package.json ./packages/shared/package.json
COPY apps/api/package.json ./apps/api/package.json
RUN npm ci --workspace=@maharaja/shared --workspace=@maharaja/api --include-workspace-root=false

COPY packages/shared ./packages/shared
COPY apps/api ./apps/api
RUN npm run build:shared && npm run build:api

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=4000 SERVE_LEGACY_PUBLIC=false ENABLE_SWAGGER=false

COPY package.json package-lock.json ./
COPY packages/shared/package.json ./packages/shared/package.json
COPY apps/api/package.json ./apps/api/package.json
RUN npm ci --omit=dev --ignore-scripts --workspace=@maharaja/shared --workspace=@maharaja/api --include-workspace-root=false

COPY --from=builder /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder /app/apps/api/dist ./apps/api/dist
COPY schema.sql operations.sql cod.sql ./

USER node
EXPOSE 4000
HEALTHCHECK --interval=60s --timeout=10s --start-period=30s CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||4000)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "apps/api/dist/main.js"]
