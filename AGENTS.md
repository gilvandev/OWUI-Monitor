# AGENTS.md - OWUI Monitor

## Project overview

OWUI Monitor is a Next.js 14 (App Router) application that tracks Open WebUI usage, user balances, model prices and generated-image charges. It is a maintained fork of VariantConst/OpenWebUI-Monitor.

- TypeScript (strict), raw SQL on PostgreSQL via `pg` / `@vercel/postgres`
- Tailwind CSS + shadcn/ui + antd
- i18next with `pt-BR` (default), `en`, `es`, `zh` in `locales/<lang>/common.json`
- pnpm 10
- Open WebUI filter: `resources/functions/usage_monitor.py` (Python, httpx)

## Commands

```bash
pnpm dev              # dev server
pnpm build            # production build
pnpm exec tsc --noEmit
pnpm lint
pnpm format
pnpm db:push          # create/migrate tables (scripts/init-db.ts)
python -m py_compile resources/functions/usage_monitor.py
```

No test suite is configured.

## Code style

Prettier: 4 spaces, no semicolons, single quotes, ES5 trailing commas. Use the `@/` path alias. Components in PascalCase, utilities in kebab-case, DB tables/columns in snake_case.

## Architecture

- `app/api/v1/inlet`, `app/api/v1/outlet`: called by the filter, authenticated with `API_KEY`.
- All other `app/api/v1/*` routes: dashboard, authenticated with `ACCESS_TOKEN` (`middleware.ts`, `lib/auth.ts`).
- Public API contract: `docs/openapi.yaml` (validate with `npx @redocly/cli lint docs/openapi.yaml`) and `docs/API.md`. Update both when a route, parameter or response changes.
- `lib/db/client.ts`: `query()` for single statements, `withTransaction()` for multi-statement work (never send `BEGIN` through `query()`, it uses a random pooled connection), `ensureSchema()` for lazy table creation and migrations.
- `lib/db/users.ts`: user helpers, including `purgeUser()` (hard delete of a user and all dependent rows).
- `lib/utils/cost-config.ts`: parses `COST_ON_INLET` and `COST_PER_IMAGE` (`0.1` or `model:price,default:price`).
- `lib/utils/message-text.ts`: extracts billable text from message content (string or part list), dropping reasoning blocks, the filter footer and base64 data.

### Tables

- `users(id, email, name, role, balance, created_at, deleted)` — `deleted` means blocked.
- `model_prices(id, name, base_model_id, input_price, output_price, per_msg_price, image_price, updated_at)` — `image_price` NULL means "use COST_PER_IMAGE".
- `user_usage_records(..., input_tokens, output_tokens, cost, balance_after, image_count, image_cost)`
- `image_charges(image_key PK, user_id, created_at)` — one row per billed image hash, prevents double billing.
- `settings(key PK, value, updated_at)` — dashboard settings as JSON text. `currency` = `{ code, rate }` (`lib/db/settings.ts`).

### Currency

All amounts in the database and the API are in US dollars. The display currency (`/api/v1/config/currency`) only changes presentation: `formatMoney()` converts with `toDisplay()`, and editors convert typed values back with `fromDisplay()` (`lib/currency.ts`). Never store converted values. Inlet/outlet responses include `currency` so the filter can format its footer.

New columns must be added both in the `CREATE TABLE` and as `ADD COLUMN IF NOT EXISTS` for existing databases.

### Outlet payload from the filter

```json
{
    "user": { "id": "", "name": "", "email": "", "role": "" },
    "body": {
        "model": "",
        "messages": [{ "role": "", "content": "", "usage": {} }]
    },
    "images": { "keys": ["sha256..."] }
}
```

### Open WebUI filter notes

- Never define a method named `request`, `inlet`, `outlet` or `stream` for helpers: Open WebUI ≥ 0.12 looks hooks up by name.
- The outlet runs on the backend and does not receive message `files`; the filter reads them through `open_webui.models.chats.Chats`.
- Per-request state goes in `__metadata__`, because the `Filter` instance is shared.

## Conventions

- API responses: `{ success: true, ... }` or `{ success: false, error, error_type }`.
- Every user-facing string goes through i18n; add new keys to all four locale files.
- Use parameterized queries. Identifiers that come from the client (sort fields) must go through an allowlist. Values interpolated into DDL (`DEFAULT ...`) must be validated numbers (`getDefaultPrices()`).
- Treat the outlet body as untrusted: Open WebUI users can send it through the legacy `/api/chat/completed` route. Never let client data lower a charge below zero or credit a balance.
- Return errors through `errorResponse()` / `PublicError` (`lib/utils/api-error.ts`) so database messages stay in the logs.
- Compare secrets with `safeEqual()` from `lib/auth.ts`; `verifyApiToken()` is async and must be awaited.
- Filter and group reports by `user_id`, not by `nickname` (user-editable and not unique).
- Format numbers, money and dates for display with `lib/format.ts`, not `toFixed()` or `dayjs().format()`.
