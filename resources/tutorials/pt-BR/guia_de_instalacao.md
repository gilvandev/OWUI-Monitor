# Guia de instalação do OWUI Monitor

O OWUI Monitor funciona junto com um [Open WebUI](https://github.com/open-webui/open-webui) já em operação. A instalação tem duas partes: subir o servidor do Monitor e instalar o filtro no Open WebUI.

## 1. Servidor do Monitor

### Opção A: Docker Compose (recomendado)

1. Clone o repositório:

    ```bash
    git clone https://github.com/gilvandev/OWUI-Monitor.git
    cd OWUI-Monitor
    ```

2. Crie o arquivo de configuração:

    ```bash
    cp .env.example .env
    ```

    Preencha `OPENWEBUI_DOMAIN`, `OPENWEBUI_API_KEY`, `ACCESS_TOKEN` e `API_KEY`. Para usar um PostgreSQL que já existe, descomente e preencha as variáveis `POSTGRES_*`. Sem `POSTGRES_HOST`, o compose cria um contêiner PostgreSQL próprio.

    Escreva comentários sempre em linhas próprias. Um comentário na mesma linha do valor vira parte do valor.

3. Suba os contêineres:

    ```bash
    docker compose up -d
    ```

    O compose usa a imagem `ghcr.io/gilvandev/owui-monitor:latest`. Para compilar localmente, use `docker compose up -d --build`.

4. Abra `http://<servidor>:7878` e entre com o `ACCESS_TOKEN`. Para mudar a porta, altere o número antes dos dois-pontos em `ports` no `docker-compose.yml`.

### Opção B: Vercel

1. Importe o repositório no Vercel.
2. Em **Settings > Environment Variables**, defina `OPENWEBUI_DOMAIN`, `OPENWEBUI_API_KEY`, `ACCESS_TOKEN`, `API_KEY` e, se quiser, as variáveis opcionais.
3. Em **Storage**, crie ou conecte um banco Postgres (Neon).
4. Faça um novo deploy. As tabelas são criadas na primeira requisição.

No plano gratuito do Vercel as conexões com o banco são lentas, e cada mensagem pode levar alguns segundos a mais.

### Qual endereço usar em `OPENWEBUI_DOMAIN`

O endereço precisa ser acessível a partir do contêiner do Monitor:

- o domínio público do Open WebUI, como `https://chat.exemplo.com`; ou
- `http://<IP da máquina na rede local>:<porta do Open WebUI>`, se os dois rodam na mesma máquina.

`http://127.0.0.1` não funciona, porque dentro do contêiner ele aponta para o próprio contêiner. O `http://` é obrigatório.

## 2. Filtro no Open WebUI

1. No Open WebUI, abra **Painel do administrador > Funções** e clique em **+**.
2. Cole o conteúdo de [`resources/functions/usage_monitor.py`](../../functions/usage_monitor.py) e salve.
3. Abra as válvulas (ícone de engrenagem) e preencha:
    - `api_endpoint`: endereço do Monitor acessível a partir do Open WebUI, por exemplo `http://192.168.0.10:7878`;
    - `api_key`: o mesmo valor de `API_KEY`.
4. Ative a função e, no menu **...**, marque **Global** para aplicá-la a todos os modelos.

A partir daí, cada resposta termina com uma linha cinza com tokens, imagens, custo, saldo e tempo. O usuário só aparece na página de usuários depois da primeira conversa.

Se você usava o filtro original (`openwebui_monitor.py`), desative-o antes de ativar este, para não cobrar duas vezes.

## 3. Cobrança de imagens

1. Na página **Modelos**, clique na coluna **Preço por imagem** do modelo e digite o valor. Deixe o campo vazio para voltar ao padrão.
2. Para definir um padrão para todos os modelos, use `COST_PER_IMAGE` no `.env`, por exemplo `COST_PER_IMAGE=0.25` ou `COST_PER_IMAGE=gpt-image-1:0.40,default:0.25`, e reinicie o Monitor. A coluna mostra esse padrão entre parênteses nos modelos sem preço próprio.
3. Confirme que a válvula `charge_images` do filtro está ativada.

O preço vale para o modelo **da conversa**, não para o motor de imagem configurado no Open WebUI. O preço salvo na página de modelos tem prioridade sobre `COST_PER_IMAGE`, e `0` deixa as imagens daquele modelo grátis.

## 4. Migração a partir do OpenWebUI Monitor

A porta, as rotas da API, o `.env` e o banco de dados são os mesmos do projeto original. A migração mantém usuários, saldos, preços e registros de uso.

### O que não muda

- Porta `7878` no host (`3000` dentro do contêiner).
- Rotas `/api/v1/inlet` e `/api/v1/outlet`, com as mesmas chaves `API_KEY` e `ACCESS_TOKEN`.
- Todas as variáveis do `.env` original.
- Banco `openwebui_monitor`, volume `postgres_data` e PostgreSQL 15. As tabelas ganham colunas novas na inicialização; nada é apagado.

### Passo a passo (Docker Compose)

1. Faça um backup. No painel antigo, use **Configurações > Migração de dados > Exportar**. Com o PostgreSQL do compose, guarde também um dump:

    ```bash
    docker compose exec db pg_dump -U postgres openwebui_monitor > backup_monitor.sql
    ```

2. Na pasta da instalação atual, troque a linha `image` do serviço `app` no `docker-compose.yml`:

    ```yaml
    image: ghcr.io/gilvandev/owui-monitor:latest
    ```

    Mantenha o restante do arquivo e o `.env` como estão. Se preferir usar o `docker-compose.yml` novo, copie-o para a **mesma pasta**: o Docker nomeia o volume pelo nome da pasta, e numa pasta diferente ele cria um banco vazio.

3. Atualize:

    ```bash
    docker compose pull
    docker compose up -d
    docker compose logs app | grep "Database initialized"
    ```

4. No Open WebUI, abra **Painel do administrador > Funções**, edite a função do Monitor que já existe e substitua todo o código pelo de [`usage_monitor.py`](../../functions/usage_monitor.py). Editar a função existente evita cobrança em dobro. As válvulas `api_endpoint`, `api_key` e `priority` têm os mesmos nomes e continuam preenchidas. Confira a válvula `language`, que agora aceita `pt`.

    Se você usava o par `openwebui_monitor_invisible.py` + `get_usage_button.py`, substitua o primeiro e desative o botão: o filtro novo mostra as estatísticas na própria resposta. Nesse caso, preencha de novo `api_endpoint` e `api_key`, porque o filtro invisível usava os nomes em maiúsculas.

### Diferenças de comportamento

| Item                        | Antes                                      | Agora                                                                  |
| --------------------------- | ------------------------------------------ | ---------------------------------------------------------------------- |
| `DELETE /api/v1/users/{id}` | Bloqueava o usuário                        | Apaga o usuário e todos os seus registros. Para bloquear, use `PATCH`  |
| Idioma padrão do painel     | Chinês                                     | Português do Brasil                                                    |
| Estatísticas no chat        | Barra de status acima da resposta          | Linha no fim da resposta (`display_position=status` restaura o antigo) |
| Monitor fora do ar          | Erro genérico                              | Mensagem clara; `allow_on_monitor_error` deixa a conversa seguir       |
| Imagem Docker               | `docker.io/variantconst/openwebui-monitor` | `ghcr.io/gilvandev/owui-monitor`                                       |

Se algum script seu chamava `DELETE /api/v1/users/{id}` para bloquear usuários, troque por `PATCH` com `{"deleted": true}` antes de atualizar.

### Voltar à versão anterior

Volte a linha `image` para `docker.io/variantconst/openwebui-monitor:latest` e rode `docker compose up -d`. As colunas e a tabela novas não atrapalham a versão antiga. Cole de volta o filtro antigo no Open WebUI.

## Problemas comuns

| Sintoma                                    | Causa provável                                                                           |
| ------------------------------------------ | ---------------------------------------------------------------------------------------- |
| "Token de acesso inválido" no login        | Comentário na mesma linha do `ACCESS_TOKEN` no `.env`, ou valor diferente do digitado    |
| "Não foi possível contatar o OWUI Monitor" | `api_endpoint` inacessível a partir do contêiner do Open WebUI                           |
| Página de modelos com "Falha ao carregar"  | `OPENWEBUI_DOMAIN` ou `OPENWEBUI_API_KEY` incorretos. A mensagem mostra o erro retornado |
| "Saldo insuficiente"                       | O saldo do usuário chegou a zero. Ajuste na página de usuários ou defina `INIT_BALANCE`  |
