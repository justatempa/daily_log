FROM node:20-alpine3.19 AS base
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

FROM base AS deps
RUN apk add --no-cache openssl
COPY package.json package-lock.json ./
# 可选 npm 镜像源（默认空=官方源，本地构建行为不变）；
# 服务器端部署时传 npmmirror，避开跨境拉包的龟速与偶发超时
ARG NPM_REGISTRY=""
RUN if [ -n "$NPM_REGISTRY" ]; then npm config set registry "$NPM_REGISTRY"; fi \
  && npm ci

FROM base AS builder
RUN apk add --no-cache openssl
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN mkdir -p public
ARG NPM_REGISTRY=""
ARG PRISMA_ENGINES_MIRROR=""
RUN if [ -n "$NPM_REGISTRY" ]; then npm config set registry "$NPM_REGISTRY"; fi \
  && if [ -n "$PRISMA_ENGINES_MIRROR" ]; then export PRISMA_ENGINES_MIRROR="$PRISMA_ENGINES_MIRROR"; fi \
  && npm run db:generate && npm run build

FROM node:20-alpine3.19 AS runner
WORKDIR /app
RUN apk add --no-cache openssl \
  && addgroup -g 1001 -S nodejs \
  && adduser -S -u 1001 -G nodejs nextjs

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=13003
ENV HOSTNAME=0.0.0.0
# 图片存储目录：容器内固定 /app/uploads，由宿主机挂载持久化
ENV UPLOAD_DIR=/app/uploads

COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static
COPY --from=builder /app/public ./public

# 预建图片目录，保证以 nextjs 用户运行时可直接写盘
RUN mkdir -p /app/uploads/images && chown -R nextjs:nodejs /app

USER nextjs
EXPOSE 13003
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "require('http').get('http://127.0.0.1:13003/login', r => process.exit(r.statusCode < 500 ? 0 : 1)).on('error', () => process.exit(1))"
CMD ["node","server.js"]
