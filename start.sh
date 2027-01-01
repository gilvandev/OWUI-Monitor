#!/bin/sh
set -e

DB_HOST="${POSTGRES_HOST:-db}"
DB_PORT="${POSTGRES_PORT:-5432}"
DB_USER="${POSTGRES_USER:-postgres}"
DB_NAME="${POSTGRES_DATABASE:-openwebui_monitor}"
export PGPASSWORD="${POSTGRES_PASSWORD}"

if [ -n "${POSTGRES_URL}" ]; then
  echo "POSTGRES_URL definido, pulando a criação do banco."
else
  echo "Aguardando o PostgreSQL em ${DB_HOST}:${DB_PORT}..."
  until nc -z "${DB_HOST}" "${DB_PORT}"; do
    sleep 1
  done
  echo "PostgreSQL disponível."

  # Conecta ao banco de manutenção "postgres": sem -d, o psql tenta um banco
  # com o mesmo nome do usuário e falha quando ele não existe.
  echo "Criando o banco ${DB_NAME} se não existir..."
  if ! psql -h "${DB_HOST}" -p "${DB_PORT}" -U "${DB_USER}" -d postgres -tAc \
      "SELECT 1 FROM pg_database WHERE datname = '${DB_NAME}'" | grep -q 1; then
    psql -h "${DB_HOST}" -p "${DB_PORT}" -U "${DB_USER}" -d postgres \
      -c "CREATE DATABASE \"${DB_NAME}\""
  fi
fi

# Binaries are called directly: the container runs as a non-root user and
# does not need pnpm/corepack at runtime.
echo "Inicializando as tabelas..."
./node_modules/.bin/tsx scripts/init-db.ts

echo "Iniciando a aplicação..."
exec ./node_modules/.bin/next start -p "${PORT:-3000}"
