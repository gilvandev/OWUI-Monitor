# ---- build: compilers are needed only for native modules ----
FROM node:24-alpine AS build

WORKDIR /app

RUN apk add --no-cache python3 make g++ gcc libc-dev

RUN corepack enable && corepack prepare pnpm@10 --activate

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile

COPY . .

ENV NEXT_TELEMETRY_DISABLED=1
RUN pnpm build

# ---- runtime ----
FROM node:24-alpine

LABEL org.opencontainers.image.source="https://github.com/gilvandev/OWUI-Monitor" \
      org.opencontainers.image.title="OWUI Monitor" \
      org.opencontainers.image.description="Monitoramento de uso, saldo e cobrança de imagens para o Open WebUI" \
      org.opencontainers.image.licenses="MIT"

WORKDIR /app

ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    COREPACK_HOME=/usr/local/share/corepack

RUN apk add --no-cache netcat-openbsd postgresql-client \
    && corepack enable && corepack prepare pnpm@10 --activate \
    && chmod -R a+rX /usr/local/share/corepack

# node_modules is kept whole: start.sh runs the TypeScript migration with tsx.
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/.next ./.next
COPY --from=build --chown=node:node /app/public ./public
COPY --from=build --chown=node:node /app/package.json /app/pnpm-lock.yaml /app/pnpm-workspace.yaml /app/next.config.js /app/tsconfig.json ./
COPY --from=build --chown=node:node /app/lib ./lib
COPY --from=build --chown=node:node /app/scripts ./scripts
COPY --from=build --chown=node:node --chmod=755 /app/start.sh ./start.sh

USER node

EXPOSE 3000

CMD ["./start.sh"]
