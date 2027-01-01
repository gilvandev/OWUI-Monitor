FROM node:24-alpine

LABEL org.opencontainers.image.source="https://github.com/gilvandev/OWUI-Monitor" \
      org.opencontainers.image.title="OWUI Monitor" \
      org.opencontainers.image.description="Monitoramento de uso, saldo e cobrança de imagens para o Open WebUI" \
      org.opencontainers.image.licenses="MIT"

WORKDIR /app

RUN apk add --no-cache \
    python3 \
    make \
    g++ \
    gcc \
    libc-dev \
    netcat-openbsd \
    postgresql-client

RUN corepack enable && corepack prepare pnpm@10 --activate

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./

RUN pnpm install --frozen-lockfile

COPY . .

RUN chmod +x start.sh

ENV NEXT_TELEMETRY_DISABLED=1
RUN pnpm build

EXPOSE 3000

CMD ["./start.sh"]
