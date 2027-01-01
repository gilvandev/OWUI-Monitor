FROM node:24-alpine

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
