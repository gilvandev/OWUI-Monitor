# OWUI Monitor (English)

OWUI Monitor is a usage-tracking and balance-management dashboard for [Open WebUI](https://github.com/open-webui/open-webui). It is a maintained fork of [OpenWebUI Monitor](https://github.com/VariantConst/OpenWebUI-Monitor). The main documentation is in Brazilian Portuguese: see the [README](../../../README.md) and the [installation guide](../pt-BR/guia_de_instalacao.md).

The dashboard and the filter are also available in English, Spanish and Chinese (language menu in the header; `language` valve in the filter).

## Quick start

```bash
git clone https://github.com/gilvandev/OWUI-Monitor.git
cd OWUI-Monitor
cp .env.example .env   # set OPENWEBUI_DOMAIN, OPENWEBUI_API_KEY, ACCESS_TOKEN, API_KEY
docker compose up -d
```

Then, in Open WebUI, go to **Admin Panel > Functions**, add [`resources/functions/usage_monitor.py`](../../functions/usage_monitor.py), set the `api_endpoint` and `api_key` valves, set `language` to `en`, and enable it globally.

## What this fork adds

- Brazilian Portuguese translation (now the default language).
- Permanent deletion of a user and all their records (`DELETE /api/v1/users/{id}`).
- Image billing: the filter detects images generated in a response and the Monitor adds `COST_PER_IMAGE` per image to the token cost. Each image is billed once.
- Fixes for the open issues of the original project (Open WebUI 0.12 `request` hook conflict, blank models page, user search, 413 errors, list content, reasoning tokens, `start.sh` database name and port, `.env` inline comments, and others).

## New environment variable

| Variable         | Description                                                                              | Default |
| ---------------- | ---------------------------------------------------------------------------------------- | ------- |
| `COST_PER_IMAGE` | Price per generated image. Fixed (`0.25`) or per model (`gpt-image-1:0.40,default:0.25`) | `0`     |
