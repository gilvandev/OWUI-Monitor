# OWUI Monitor

**Português (Brasil)** / [English](./resources/tutorials/en/README.md)

Painel de monitoramento de uso e gestão de saldo para o [Open WebUI](https://github.com/open-webui/open-webui). Um filtro instalado no Open WebUI envia cada conversa ao Monitor, que calcula o custo, desconta do saldo do usuário e mostra as estatísticas no fim de cada resposta.

Este projeto é um fork do [OpenWebUI Monitor](https://github.com/VariantConst/OpenWebUI-Monitor), que deixou de receber atualizações. Ele corrige os problemas abertos no projeto original e acrescenta:

- interface e filtro em português do Brasil (inglês, espanhol e chinês continuam disponíveis);
- exclusão definitiva de usuários, com todos os seus registros;
- cobrança de imagens geradas por qualquer modelo do Open WebUI.

## Funcionalidades

- Preço por modelo: por milhão de tokens de entrada e saída, ou valor fixo por mensagem.
- Saldo por usuário, descontado a cada resposta. O usuário sem saldo não consegue conversar.
- Cobrança de imagens: um preço por imagem gerada, definido por modelo na interface, é somado ao custo dos tokens.
- Painel com gráficos por modelo e por usuário, registros detalhados e exportação em CSV.
- Bloqueio de usuários e exclusão definitiva de todos os seus dados, um a um ou em massa.
- Definição de preços em massa: selecione vários modelos e aplique os mesmos preços de uma vez.
- Moeda de exibição e câmbio configuráveis no painel.
- Backup e restauração do banco em JSON.
- Teste de disponibilidade de todos os modelos com um clique.

## Instalação

Veja o [guia de instalação](./resources/tutorials/pt-BR/guia_de_instalacao.md). Em resumo, com Docker:

```bash
git clone https://github.com/gilvandev/OWUI-Monitor.git
cd OWUI-Monitor
cp .env.example .env   # edite os valores
docker compose up -d
```

O painel fica em `http://<servidor>:7878`. Depois, instale o filtro [`usage_monitor.py`](./resources/functions/usage_monitor.py) no Open WebUI.

### Atualização

```bash
git pull
docker compose pull   # ou: docker compose build
docker compose up -d
```

As tabelas novas e as colunas novas são criadas automaticamente na inicialização. Os dados existentes são preservados. Depois de atualizar o Monitor, cole a versão nova do filtro no Open WebUI.

### Migrando do OpenWebUI Monitor

A porta (`7878`), as rotas da API, as variáveis do `.env` e o banco (`openwebui_monitor`, PostgreSQL 15) são os mesmos. Basta trocar a imagem para `ghcr.io/gilvandev/owui-monitor:latest` e substituir o código do filtro. A única rota que mudou de comportamento é `DELETE /api/v1/users/{id}`, que agora exclui em vez de bloquear. Veja o [passo a passo da migração](./resources/tutorials/pt-BR/guia_de_instalacao.md#4-migração-a-partir-do-openwebui-monitor).

## API

A [documentação da API](./docs/API.md) descreve as rotas, a autenticação e exemplos de integração. A especificação OpenAPI está em [`docs/openapi.yaml`](./docs/openapi.yaml).

## Variáveis de ambiente

### Obrigatórias

| Variável            | Descrição                                                                          | Exemplo                    |
| ------------------- | ---------------------------------------------------------------------------------- | -------------------------- |
| `OPENWEBUI_DOMAIN`  | Endereço do Open WebUI acessível a partir do contêiner do Monitor                  | `https://chat.exemplo.com` |
| `OPENWEBUI_API_KEY` | API key do Open WebUI (Configurações > Conta > Chaves de API), para listar modelos | `sk-xxxxxxxx`              |
| `API_KEY`           | Chave usada pelo filtro para falar com o Monitor (menos de 56 caracteres)          | `minha-chave`              |
| `ACCESS_TOKEN`      | Senha do painel web                                                                | `minha-senha`              |

> No arquivo `.env`, escreva cada comentário em uma linha própria. Um comentário na mesma linha do valor (`ACCESS_TOKEN=123 # senha`) passa a fazer parte do valor e o login falha com "Token de acesso inválido".

### Opcionais

| Variável                           | Descrição                                                                                                                                          | Padrão |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| `DEFAULT_MODEL_INPUT_PRICE`        | Preço padrão de entrada por milhão de tokens                                                                                                       | `60`   |
| `DEFAULT_MODEL_OUTPUT_PRICE`       | Preço padrão de saída por milhão de tokens                                                                                                         | `60`   |
| `DEFAULT_MODEL_PER_MSG_PRICE`      | Preço padrão por mensagem. `-1` cobra por tokens                                                                                                   | `-1`   |
| `INIT_BALANCE`                     | Saldo inicial de cada usuário novo                                                                                                                 | `0`    |
| `COST_ON_INLET`                    | Valor descontado antecipadamente no início de cada mensagem. Fixo (`0.1`) ou por modelo (`gpt-4o:0.32,default:0.01`)                               | `0`    |
| `COST_PER_IMAGE`                   | Preço padrão por imagem gerada, para modelos sem preço próprio na página de modelos. Fixo (`0.25`) ou por modelo (`gpt-image-1:0.40,default:0.25`) | `0`    |
| `POSTGRES_HOST` e demais           | Banco PostgreSQL externo. Sem `POSTGRES_HOST`, o compose cria um contêiner próprio                                                                 | -      |
| `POSTGRES_URL`                     | String de conexão completa, alternativa às variáveis acima. Usa TLS e verifica o certificado do servidor                                           | -      |
| `POSTGRES_CA_CERT`                 | Certificado da CA (PEM) do banco, para `POSTGRES_URL` com certificado próprio. Aceita `\n` no lugar de quebras de linha                            | -      |
| `CURRENCY` e `EXCHANGE_RATE`       | Moeda (código ISO 4217, ex.: `BRL`) e câmbio iniciais, usados até a moeda ser salva no painel                                                      | `USD`  |
| `POSTGRES_SSL_REJECT_UNAUTHORIZED` | `false` desativa a verificação do certificado. Use só se não houver outra opção                                                                    | `true` |

## Moeda e câmbio

Preços, saldos e custos ficam guardados em **dólar (USD)**. Em **Configurações > Moeda e câmbio** você escolhe a moeda de exibição e quanto vale 1 USD nela (ex.: `BRL` com câmbio `5.50`). O painel e o rodapé do filtro passam a mostrar os valores convertidos, e os preços e saldos digitados no painel são convertidos de volta para dólar antes de salvar.

O câmbio só muda a exibição: ao trocá-lo, um saldo de US$ 10 continua valendo US$ 10 e passa a aparecer com o novo valor convertido. A API continua recebendo e devolvendo valores em dólar.

> Quem usava o projeto com valores já em reais (sem conversão) deve escolher `BRL` com câmbio `1`, ou converter os preços e saldos para dólar antes de definir o câmbio real.

## Válvulas do filtro

| Válvula                  | Descrição                                                                             | Padrão     |
| ------------------------ | ------------------------------------------------------------------------------------- | ---------- |
| `api_endpoint`           | Endereço do Monitor acessível a partir do Open WebUI, ex.: `http://192.168.0.10:7878` | -          |
| `api_key`                | Valor de `API_KEY`                                                                    | -          |
| `language`               | Idioma das mensagens: `pt`, `en`, `es` ou `zh`                                        | `pt`       |
| `display_position`       | `footer` (linha no fim da resposta) ou `status` (barra acima da resposta)             | `footer`   |
| `charge_images`          | Detecta imagens geradas e as informa ao Monitor                                       | ativado    |
| `allow_on_monitor_error` | Deixa a conversa seguir, sem cobrança, quando o Monitor estiver fora do ar            | desativado |
| `show_*`                 | Escolhe quais estatísticas aparecem (tokens, imagens, custo, saldo, tempo, tokens/s)  | ativados   |

## Cobrança de imagens

Qualquer modelo pode gerar imagens no Open WebUI: pelo botão "Gerar imagem", por ferramentas, ou pelo próprio modelo quando ele devolve imagens. O fluxo de cobrança é:

1. No `outlet`, o filtro procura as imagens da última resposta: arquivos anexados à mensagem (lidos do banco do Open WebUI, porque o `outlet` não os recebe), imagens em markdown servidas pelo próprio Open WebUI (`/api/v1/files/...`) ou em base64, e itens de imagem no `output`.
2. Cada imagem vira um hash, enviado ao Monitor junto com as mensagens.
3. O Monitor grava os hashes na tabela `image_charges` e cobra só os hashes novos. Por isso, clicar em "Continuar" ou regenerar o rodapé não cobra a mesma imagem duas vezes. O preço por imagem é o definido na coluna **Preço por imagem** da página de modelos; quando ele está vazio, vale `COST_PER_IMAGE`.
4. O valor das imagens é somado ao custo dos tokens e descontado do saldo. O registro de uso guarda a quantidade e o custo das imagens.

Links para imagens externas que o modelo apenas cita em markdown não são cobrados.

## Exclusão de usuários

Na página de usuários há duas ações:

- **Bloquear**: o usuário continua cadastrado, mas não consegue conversar. Pode ser desbloqueado.
- **Excluir definitivamente**: apaga o cadastro, o saldo, os registros de uso e as cobranças de imagens do usuário. A confirmação exige digitar o e-mail. Se a pessoa voltar a conversar, um cadastro novo é criado com `INIT_BALANCE`.

Marque vários usuários para bloquear, desbloquear ou excluir todos de uma vez. Na exclusão em massa, a confirmação exige digitar a quantidade de usuários selecionados.

A exclusão também está disponível pela API: `DELETE /api/v1/users/{id}` com `Authorization: Bearer <ACCESS_TOKEN>`. Veja a [documentação da API](./docs/API.md#bloquear-desbloquear-e-excluir).

## Problemas corrigidos do projeto original

| Issue    | Problema                                                                                  | Correção                                                                                |
| -------- | ----------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| #114     | No Open WebUI 0.12+, o método `request` do filtro era tratado como hook e quebrava o chat | O método HTTP do filtro se chama `post_monitor`                                         |
| #110     | A página de modelos ficava em branco                                                      | Ícones de modelo carregados sem `next/image` e com URL absoluta; erros aparecem na tela |
| #106     | A busca de usuários não encontrava "Sobrenome, Nome"                                      | Cada palavra é buscada separadamente em nome, e-mail e ID; `*` e `%` são ignorados      |
| #98      | "Falha ao obter dados de uso" com o banco vazio                                           | O painel aceita período vazio e mostra o erro em vez de travar                          |
| #93, #92 | Nenhuma mensagem passava quando o Monitor estava inacessível ou mal configurado           | Mensagens de erro claras e a válvula `allow_on_monitor_error`                           |
| #90      | Faltava separar tokens de entrada e saída                                                 | Registros, tabela e CSV mostram entrada e saída                                         |
| #74      | `413 Request Entity Too Large` em conversas longas                                        | O filtro envia só o texto necessário, sem imagens em base64 nem metadados               |
| #58      | `e.match is not a function` quando a mensagem tinha imagem e texto                        | O Monitor aceita conteúdo em lista                                                      |
| #54      | O `start.sh` usava o nome do usuário como banco e ignorava a porta                        | O `psql` conecta ao banco `postgres` e usa `POSTGRES_PORT`                              |
| #52      | As estatísticas sobrescreviam o "Pesquisou X sites"                                       | Por padrão elas vão para o rodapé da resposta, não para a barra de status               |
| #40      | O raciocínio dos modelos de pensamento era cobrado como entrada na mensagem seguinte      | Blocos de raciocínio são ignorados na contagem de entrada                               |
| #36      | "Token de acesso inválido" com comentário na mesma linha do `.env`                        | `.env.example` sem comentários inline e tokens com espaços removidos                    |

Outras correções: transações reais no desconto de saldo e na importação de backup (antes cada comando ia para uma conexão diferente do pool), ordenação de tabelas sem injeção de SQL, escape de nomes de modelo no gráfico, CSV com campos entre aspas, backup com o preço por mensagem e o status de bloqueio, e criação automática de tabelas também no Vercel.

## Segurança

- As chaves `API_KEY` e `ACCESS_TOKEN` são comparadas em tempo constante. Toda rota em `/api/v1` exige uma delas.
- O `outlet` descarta contagens de tokens inválidas (negativas, fracionárias ou acima de 10 milhões) e nunca credita saldo. Antes, um usuário do Open WebUI podia forjar um `usage` negativo e aumentar o próprio saldo.
- Com `COST_ON_INLET`, esse valor passa a ser a cobrança mínima por mensagem: o `outlet` não devolve a diferença quando a resposta custa menos.
- Com `POSTGRES_URL`, o certificado do banco é verificado (veja `POSTGRES_CA_CERT`).
- Erros internos não são enviados a quem chamou a API, e os logs não registram nomes nem e-mails dos usuários.
- O contêiner roda sem privilégios de root, e o painel envia cabeçalhos de segurança (CSP, `X-Frame-Options`, `nosniff`).

Para relatar uma vulnerabilidade, abra uma [issue](https://github.com/gilvandev/OWUI-Monitor/issues) sem detalhes de exploração e peça um canal privado.

## Licença

MIT. Baseado no trabalho de [VariantConst](https://github.com/VariantConst/OpenWebUI-Monitor) e colaboradores.
