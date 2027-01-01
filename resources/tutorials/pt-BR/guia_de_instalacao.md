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

1. Defina `COST_PER_IMAGE` no `.env`, por exemplo `COST_PER_IMAGE=0.25` ou `COST_PER_IMAGE=gpt-image-1:0.40,default:0.25`, e reinicie o Monitor.
2. Confirme que a válvula `charge_images` do filtro está ativada.

O valor por imagem é escolhido pelo modelo da conversa. Com `default`, qualquer modelo sem preço próprio usa esse valor.

## Problemas comuns

| Sintoma                                    | Causa provável                                                                           |
| ------------------------------------------ | ---------------------------------------------------------------------------------------- |
| "Token de acesso inválido" no login        | Comentário na mesma linha do `ACCESS_TOKEN` no `.env`, ou valor diferente do digitado    |
| "Não foi possível contatar o OWUI Monitor" | `api_endpoint` inacessível a partir do contêiner do Open WebUI                           |
| Página de modelos com "Falha ao carregar"  | `OPENWEBUI_DOMAIN` ou `OPENWEBUI_API_KEY` incorretos. A mensagem mostra o erro retornado |
| "Saldo insuficiente"                       | O saldo do usuário chegou a zero. Ajuste na página de usuários ou defina `INIT_BALANCE`  |
