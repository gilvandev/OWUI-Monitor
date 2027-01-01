# API do OWUI Monitor

Referência para quem integra outros sistemas ao Monitor. A especificação completa, para Swagger UI, Postman ou geradores de cliente, está em [`openapi.yaml`](./openapi.yaml).

## Autenticação

Todas as rotas em `/api/v1` exigem o cabeçalho `Authorization: Bearer <chave>`. Há duas chaves, definidas no `.env`:

| Chave          | Rotas                              | Quem usa                        |
| -------------- | ---------------------------------- | ------------------------------- |
| `API_KEY`      | `/api/v1/inlet`, `/api/v1/outlet`  | O filtro do Open WebUI          |
| `ACCESS_TOKEN` | Todas as outras rotas em `/api/v1` | O painel web e scripts de admin |

Chave ausente ou errada devolve `401 {"error": "Unauthorized"}`. Variável não configurada no servidor devolve `500`. Qualquer rota em `/api/v1` que não seja do filtro exige o `ACCESS_TOKEN`, inclusive rotas inexistentes.

Nos exemplos abaixo:

```bash
MONITOR=http://localhost:7878
TOKEN=seu-access-token
KEY=sua-api-key
```

## Convenções

- Corpo e resposta em JSON (exceto a exportação CSV).
- Erros seguem `{"success": false, "error": "mensagem", "error_type": "TIPO"}`. Algumas rotas do painel devolvem só `{"error": "..."}`. Detalhes internos, como mensagens do banco, não vão na resposta; ficam só no log do servidor.
- JSON inválido no corpo devolve `400` com `error_type: "BAD_REQUEST"`.
- Valores monetários são sempre em **dólar (USD)**, independentemente da moeda de exibição configurada no painel. Preços de tokens são por **milhão** de tokens.
- Colunas decimais (`balance`, `cost`, `balance_after`, `image_cost`) vêm como **texto** nas listagens (`"9.9900"`). Converta com `Number()`/`float()`.
- Datas em ISO 8601.

## Rotas

### Filtro (`API_KEY`)

| Método | Rota             | Descrição                                                             |
| ------ | ---------------- | --------------------------------------------------------------------- |
| POST   | `/api/v1/inlet`  | Cria o usuário se necessário, aplica `COST_ON_INLET`, devolve o saldo |
| POST   | `/api/v1/outlet` | Calcula tokens e imagens, desconta do saldo e grava o registro        |

### Usuários (`ACCESS_TOKEN`)

| Método | Rota                         | Descrição                                     |
| ------ | ---------------------------- | --------------------------------------------- |
| GET    | `/api/v1/users`              | Lista paginada, com busca e ordenação         |
| PATCH  | `/api/v1/users/{id}`         | Bloqueia (`{"deleted": true}`) ou desbloqueia |
| DELETE | `/api/v1/users/{id}`         | Exclui o usuário e todos os seus registros    |
| PUT    | `/api/v1/users/{id}/balance` | Define o saldo (substitui, não soma)          |
| POST   | `/api/v1/users/bulk`         | Bloqueia, desbloqueia ou exclui vários        |

### Modelos (`ACCESS_TOKEN`)

| Método | Rota                             | Descrição                                     |
| ------ | -------------------------------- | --------------------------------------------- |
| GET    | `/api/v1/models`                 | Modelos do Open WebUI com os preços           |
| POST   | `/api/v1/models/price`           | Atualiza preços em lote, inclusive por imagem |
| POST   | `/api/v1/models/sync-price`      | Copia o preço do modelo base para um derivado |
| POST   | `/api/v1/models/sync-all-prices` | Copia os preços para todos os derivados       |
| POST   | `/api/v1/models/test`            | Envia uma mensagem de teste ao modelo         |

### Uso e backup (`ACCESS_TOKEN`)

| Método | Rota                            | Descrição                                  |
| ------ | ------------------------------- | ------------------------------------------ |
| GET    | `/api/v1/panel/usage`           | Totais por modelo e por usuário no período |
| GET    | `/api/v1/panel/records`         | Registros de uso paginados e filtráveis    |
| GET    | `/api/v1/panel/records/export`  | Todos os registros em CSV                  |
| GET    | `/api/v1/panel/database/export` | Backup completo em JSON                    |
| POST   | `/api/v1/panel/database/import` | Restaura um backup (substitui tudo)        |

### Configuração

| Método | Rota                      | Auth           | Descrição                              |
| ------ | ------------------------- | -------------- | -------------------------------------- |
| GET    | `/api/v1/config`          | `ACCESS_TOKEN` | Valida o token e devolve a `API_KEY`   |
| GET    | `/api/v1/config/key`      | `ACCESS_TOKEN` | Devolve a `API_KEY`                    |
| GET    | `/api/v1/config/currency` | `ACCESS_TOKEN` | Moeda de exibição e câmbio             |
| PUT    | `/api/v1/config/currency` | `ACCESS_TOKEN` | Define a moeda e o câmbio              |
| GET    | `/api/init`               | nenhuma        | Cria ou migra as tabelas (idempotente) |

## Exemplos

### Consultar o saldo de um usuário

```bash
curl -s "$MONITOR/api/v1/users?search=maria@exemplo.com" \
  -H "Authorization: Bearer $TOKEN"
```

```json
{
    "users": [
        {
            "id": "b1e2...",
            "email": "maria@exemplo.com",
            "name": "Maria Souza",
            "role": "user",
            "balance": "9.9900",
            "deleted": false,
            "created_at": "2027-01-01T02:04:58.223Z"
        }
    ],
    "total": 1,
    "page": 1,
    "pageSize": 20
}
```

A busca procura cada palavra no nome, no e-mail e no ID, em qualquer ordem: `maria souza` e `Souza, Maria` encontram a mesma pessoa. Parâmetros: `page`, `pageSize` (máx. 200), `search`, `deleted=true` para os bloqueados, `sortField` (`balance`, `name`, `email`, `role`, `created_at`) e `sortOrder` (`ascend`/`descend`).

### Recarregar o saldo

`PUT` substitui o valor. Para somar, leia o saldo atual primeiro:

```bash
curl -s -X PUT "$MONITOR/api/v1/users/b1e2.../balance" \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"balance": 50}'
```

Recarga mensal de todos os usuários para um valor fixo, em Python:

```python
import requests

MONITOR = "http://localhost:7878"
HEADERS = {"Authorization": "Bearer seu-access-token"}

page = 1
while True:
    data = requests.get(f"{MONITOR}/api/v1/users", headers=HEADERS,
                        params={"page": page, "pageSize": 200}).json()
    for user in data["users"]:
        requests.put(f"{MONITOR}/api/v1/users/{user['id']}/balance",
                     headers=HEADERS, json={"balance": 20}).raise_for_status()
    if page * 200 >= data["total"]:
        break
    page += 1
```

### Bloquear, desbloquear e excluir

```bash
# bloquear
curl -s -X PATCH "$MONITOR/api/v1/users/b1e2..." \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"deleted": true}'

# excluir definitivamente (não pode ser desfeito)
curl -s -X DELETE "$MONITOR/api/v1/users/b1e2..." -H "Authorization: Bearer $TOKEN"
```

O nome do campo é `deleted` por compatibilidade com o projeto original, mas ele significa **bloqueado**. A exclusão de verdade é o `DELETE`, que apaga o cadastro, os registros de uso e as cobranças de imagens. Se a pessoa voltar a conversar, um cadastro novo é criado com `INIT_BALANCE`.

> No OpenWebUI Monitor original, `DELETE /api/v1/users/{id}` apenas bloqueava. Scripts antigos que usavam essa rota para bloquear precisam passar a usar `PATCH`.

Para vários usuários de uma vez, use `POST /api/v1/users/bulk` com `action` igual a `block`, `unblock` ou `delete` e até 1000 IDs:

```bash
curl -s -X POST "$MONITOR/api/v1/users/bulk" \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"action": "block", "ids": ["b1e2...", "c3d4..."]}'
# {"success": true, "action": "block", "count": 2, "ids": ["b1e2...", "c3d4..."]}
```

IDs inexistentes são ignorados; `count` e `ids` trazem só os usuários afetados. A exclusão em massa roda numa única transação.

### Moeda e câmbio

```bash
curl -s -X PUT "$MONITOR/api/v1/config/currency" \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"code": "BRL", "rate": 5.5}'
# {"success": true, "currency": {"code": "BRL", "rate": 5.5}}
```

`code` é um código ISO 4217 e `rate` é quanto vale 1 USD nessa moeda (maior que 0, até 1.000.000; com `USD` é sempre `1`). A configuração só afeta a exibição: as rotas continuam recebendo e devolvendo dólares. O `inlet` e o `outlet` devolvem o campo `currency`, que o filtro usa para converter o custo e o saldo do rodapé. Antes de a moeda ser salva, valem as variáveis `CURRENCY` e `EXCHANGE_RATE` (padrão `USD`, `1`).

### Definir preços

```bash
curl -s -X POST "$MONITOR/api/v1/models/price" \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"updates": [
        {"id": "gpt-4o", "input_price": 2.5, "output_price": 10, "per_msg_price": -1, "image_price": 0.40},
        {"id": "flux", "input_price": 0, "output_price": 0, "per_msg_price": 0.05, "image_price": null}
      ]}'
```

`per_msg_price` igual ou maior que zero cobra um valor fixo por mensagem e ignora os preços de tokens. `-1` cobra por tokens.

`image_price` é o valor por imagem gerada nas conversas com o modelo:

| Valor enviado | Efeito                                                   |
| ------------- | -------------------------------------------------------- |
| número `>= 0` | Passa a ser o preço do modelo (`0` = imagens grátis)     |
| `null`        | Remove o preço do modelo; volta a valer `COST_PER_IMAGE` |
| campo ausente | Mantém o valor atual                                     |

Os preços precisam ficar entre `0` e `9999`; `per_msg_price` também aceita negativos, que indicam cobrança por tokens. Itens inválidos voltam com `success: false` sem interromper o lote, que aceita até 1000 itens.

`GET /api/v1/models` devolve `image_price` (`null` quando o modelo usa o padrão) e `default_image_price`, que é o valor de `COST_PER_IMAGE` para aquele modelo. O preço efetivo é `image_price ?? default_image_price`.

### Relatório de uso do mês

```bash
curl -s "$MONITOR/api/v1/panel/usage?startTime=2027-01-01T00:00:00-03:00&endTime=2027-01-31T23:59:59-03:00" \
  -H "Authorization: Bearer $TOKEN"
```

```json
{
    "models": [
        { "model_name": "gpt-4o", "total_count": 120, "total_cost": 3.42 }
    ],
    "users": [
        { "nickname": "Maria Souza", "total_count": 80, "total_cost": 2.1 }
    ],
    "timeRange": {
        "minTime": "2026-12-01T10:00:00.000Z",
        "maxTime": "2027-01-31T21:10:00.000Z"
    },
    "stats": { "totalTokens": 481000, "totalCalls": 120, "totalImages": 7 }
}
```

Cada item de `users` traz o `user_id` e o nome atual. O agrupamento é por `user_id`, então duas pessoas com o mesmo nome aparecem separadas.

`timeRange` sempre cobre todos os registros, independentemente do período pedido. Com o banco vazio, `minTime` e `maxTime` são `null`.

Para registros individuais, use `/api/v1/panel/records` com `page`, `pageSize` (máx. 200), `userIds` e `models` (listas separadas por vírgula; `users`, com nomes, continua aceito, mas dois usuários podem ter o mesmo nome), `startDate`, `endDate`, `sortField` (`use_time`, `cost`, `balance_after`, `input_tokens`, `tokens`, `image_count`) e `sortOrder`. Para planilhas, `/api/v1/panel/records/export` devolve todos os registros em CSV (UTF-8 com BOM, datas em UTC).

### Backup agendado

```bash
curl -s "$MONITOR/api/v1/panel/database/export" \
  -H "Authorization: Bearer $TOKEN" -o "monitor_$(date +%F).json"
```

O arquivo contém `users`, `model_prices`, `user_usage_records` e `image_charges`. A importação (`POST /api/v1/panel/database/import` com o mesmo JSON) **apaga todos os dados atuais** antes de restaurar, numa única transação. Backups do projeto original também são aceitos.

## Integrando sem o filtro

Outro sistema pode cobrar pelo Monitor chamando `inlet` antes e `outlet` depois de cada resposta, com a `API_KEY`.

```bash
# 1. antes de chamar o modelo: confere o saldo (e cria o usuário na primeira vez)
curl -s -X POST "$MONITOR/api/v1/inlet" \
  -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" \
  -d '{"user": {"id": "u-123", "name": "Maria", "email": "maria@exemplo.com"},
       "body": {"model": "gpt-4o"}}'
# {"success":true,"balance":9.99,...}  -> se balance <= 0, não chame o modelo

# 2. depois da resposta: cobra
curl -s -X POST "$MONITOR/api/v1/outlet" \
  -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" \
  -d '{"user": {"id": "u-123", "name": "Maria"},
       "body": {"model": "gpt-4o", "messages": [
         {"role": "user", "content": "Olá"},
         {"role": "assistant", "content": "Oi!", "usage": {"prompt_tokens": 9, "completion_tokens": 3}}
       ]},
       "images": {"keys": []}}'
```

```json
{
    "success": true,
    "inputTokens": 9,
    "outputTokens": 3,
    "imageCount": 0,
    "imageCost": 0,
    "totalCost": 0.0000525,
    "newBalance": 9.9899,
    "message": "Request successful"
}
```

Regras do `outlet`:

- `body.messages` é o histórico; a **última** mensagem é a resposta cobrada.
- Com `usage` na última mensagem, os tokens vêm dele (nomes OpenAI `prompt_tokens`/`completion_tokens` ou Responses `input_tokens`/`output_tokens`). Os valores precisam ser inteiros entre `0` e `10.000.000`; fora disso, o `usage` é descartado. Sem `usage` válido, o Monitor conta com o tokenizador do GPT-4: a saída é a última mensagem e a entrada é a soma das anteriores.
- O custo nunca é negativo e o `outlet` nunca devolve dinheiro ao saldo. Com `COST_ON_INLET`, o `outlet` cobra só o que passar desse valor, que funciona como cobrança mínima por mensagem.
- Resposta sem tokens de saída não paga tokens, mas as imagens novas continuam sendo cobradas (uma resposta só com imagem não tem texto).
- `images.keys` recebe um identificador por imagem gerada (até 100, com no máximo 128 caracteres cada). Só as chaves que o Monitor ainda não viu são cobradas. Por isso, use sempre o mesmo identificador para a mesma imagem, por exemplo um hash do arquivo.
- O saldo pode ficar negativo; o bloqueio acontece no próximo `inlet`.
- Se o usuário não existir (não passou pelo `inlet`), a chamada falha com `404` (`USER_NOT_FOUND`) e nada é cobrado. Um modelo sem preço e sem preço padrão válido devolve `422` (`NO_PRICE`).
- O preço por imagem é o `image_price` do modelo; sem ele, vale `COST_PER_IMAGE`.

## Efeitos colaterais a conhecer

- `GET /api/v1/models` consulta o Open WebUI e **cria** no banco os preços dos modelos novos, com os valores padrão ou os do modelo base.
- `POST /api/v1/models/test` envia uma mensagem real ao modelo pelo Open WebUI. Como passa pelo filtro, o teste é cobrado do dono da `OPENWEBUI_API_KEY`.
- `GET /api/v1/config` e `GET /api/v1/config/key` devolvem a `API_KEY` em texto. Proteja o `ACCESS_TOKEN` como uma senha de administrador.
