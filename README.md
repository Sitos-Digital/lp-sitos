# lp-sitos

Landing page da Sitos com captura de leads, métricas first-party, painel protegido e exportação em CSV/JSON.

O projeto é um servidor Node.js sem dependências externas. A interface usa HTML, CSS e JavaScript nativos, sem pixels, cookies de publicidade ou scripts de terceiros. Os eventos e leads ficam em arquivos JSONL no próprio servidor.

## O que está incluído

- Landing responsiva com posicionamento, serviços, processo, FAQ, contato e formulário de briefing.
- Métricas de visitas, sessões, CTAs, início de formulário, leads, scroll e cliques em WhatsApp/e-mail.
- Atribuição por UTM (`source`, `medium`, `campaign`, `content`, `term`), página, dispositivo e campanha.
- Painel em `/metricas` protegido por token, com períodos rápidos, gráfico e exportação CSV/JSON.
- API de eventos, leads e métricas, com validação, limite de requisições e cabeçalhos de segurança.
- Exportação local por CLI e API com BOM UTF-8, proteção contra fórmulas em planilhas e sem dados pessoais dos leads.
- Política de privacidade, página 404, `robots.txt`, sitemap e metadados sociais.
- Dockerfile de produção.

## Requisitos

- Node.js 24 ou superior.
- Nenhuma dependência de `npm install`.

## Rodando localmente

Para desenvolvimento rápido, o servidor gera um token temporário e o exibe no terminal:

```bash
npm run dev
```

Acesse:

- Landing: <http://localhost:4173>
- Painel: <http://localhost:4173/metricas>
- Saúde: <http://localhost:4173/api/health>

Para usar um token fixo, crie o `.env`:

```bash
cp .env.example .env
node -e "console.log(require('node:crypto').randomBytes(36).toString('base64url'))"
```

Coloque o valor gerado em `METRICS_TOKEN` dentro de `.env` e rode `npm run dev` novamente. O arquivo `.env` é carregado automaticamente e não deve ser versionado.

## Variáveis de ambiente

| Variável | Padrão | Descrição |
| --- | --- | --- |
| `PORT` | `4173` | Porta HTTP do servidor. |
| `HOST` | `0.0.0.0` | Interface de escuta. |
| `METRICS_TOKEN` | aleatório em dev | Token Bearer do painel e da API de métricas. Obrigatório com `NODE_ENV=production`. |
| `DATA_DIR` | `./var` | Diretório dos arquivos `events.jsonl` e `leads.jsonl`. |
| `TRUST_PROXY` | `0` | Use `1` somente atrás de proxy reverso confiável para respeitar `X-Forwarded-For`. |
| `NODE_ENV` | — | Use `production` em produção. |

## Como as métricas funcionam

O navegador gera um identificador aleatório de visitante no `localStorage` e um identificador de sessão no `sessionStorage`. Não são usados cookies. O IP não é gravado nos arquivos de eventos ou leads; ele é usado apenas em memória, com HMAC temporário, para limitar abuso.

O JavaScript envia eventos para `POST /api/events`. O formulário envia o briefing para `POST /api/leads`, que grava o lead e também registra um evento interno `lead_created` para o funil.

O rastreamento pode ser desativado por completo com:

- o sinal **Do Not Track** do navegador; ou
- o parâmetro `?no_track=1` na URL.

Nesses casos a landing e o formulário continuam funcionando, mas nenhum evento de navegação é enviado.

### Eventos aceitos

| Evento | Propriedades | Quando é enviado |
| --- | --- | --- |
| `page_view` | nenhuma | Primeira visualização da página na sessão. |
| `cta_click` | `placement`, `label`, `target` (opcional) | Clique em um CTA marcado com `data-track-cta`. |
| `form_start` | `form` | Primeiro foco em um campo do formulário. |
| `scroll_depth` | `percent`: `25`, `50`, `75` ou `100` | A sessão atinge cada marco de leitura. |
| `service_view` | `service` | Um card de serviço fica visível. |
| `faq_open` | `question` | Uma pergunta do FAQ é aberta. |
| `whatsapp_click` | `placement` | Clique em link de WhatsApp rastreado. |
| `email_click` | `placement` | Clique em link de e-mail rastreado. |

O evento interno `lead_created` é criado pelo servidor e não é aceito pelo allowlist público.

### Envelope de evento

```json
{
  "type": "cta_click",
  "visitor_id": "v_7e9e1f99-1c67-4a8e-9f2d-03db8c8ef2b1",
  "session_id": "s_40fe3479-9d85-4436-884c-8b90e92f9446",
  "page": "/",
  "utm": {
    "source": "instagram",
    "medium": "social",
    "campaign": "institucional"
  },
  "referrer_host": "instagram.com",
  "properties": {
    "placement": "hero",
    "label": "Tirar um projeto do papel",
    "target": "#contato"
  }
}
```

Regras importantes:

- Tipos de evento e propriedades são validados por allowlist no servidor.
- Identificadores aceitam de 8 a 80 caracteres (`A-Z`, `a-z`, `0-9`, `_`, `-`).
- UTMs são limitadas a 120 caracteres e caracteres seguros.
- O corpo máximo é de 32 KB.
- A origem precisa ser a mesma do site quando o cabeçalho `Origin` estiver presente.
- O limite padrão de eventos é de 180 requisições por IP a cada 10 minutos.

### Envelope de lead

```json
{
  "nome": "Ana Maria",
  "email": "ana@empresa.com",
  "empresa": "Empresa Exemplo",
  "whatsapp": "(45) 99807-0519",
  "tipo_projeto": "site",
  "mensagem": "Preciso de uma landing page para lançar um novo serviço.",
  "consentimento": true,
  "consent_version": "2026-12-01",
  "website": "",
  "visitor_id": "v_7e9e1f99-1c67-4a8e-9f2d-03db8c8ef2b1",
  "session_id": "s_40fe3479-9d85-4436-884c-8b90e92f9446",
  "page": "/",
  "utm": {
    "source": "instagram",
    "campaign": "institucional"
  },
  "referrer_host": "instagram.com"
}
```

`consentimento` precisa ser `true`. `website` é um honeypot oculto: se preenchido, a API responde com sucesso sem gravar o lead. O limite padrão é de 10 requisições de lead por IP a cada hora.

Leads são gravados em `var/leads.jsonl`, com acesso restrito ao servidor. Essa base contém dados pessoais e não deve ser exposta por HTTP nem versionada. As métricas agregadas não incluem nome, e-mail, telefone ou mensagem.

## Dicionário de métricas

Exports JSON e CSV incluem o período solicitado, o fuso `America/Sao_Paulo` e os numeradores/denominadores de cada taxa. Datas `from` e `to` são inclusivas e interpretadas no horário de São Paulo.

### Totais

| Métrica | Definição |
| --- | --- |
| `page_views` | Quantidade de eventos `page_view`. |
| `visitors` | Visitantes únicos (`visitor_id`) com pelo menos um `page_view`. |
| `sessions` | Sessões únicas (`session_id`) com pelo menos um `page_view`. |
| `cta_clicks` | Quantidade de eventos `cta_click`. |
| `form_starts` | Quantidade de eventos `form_start`. |
| `leads` | Quantidade de leads criados no período. |
| `whatsapp_clicks` | Quantidade de eventos `whatsapp_click`. |
| `email_clicks` | Quantidade de eventos `email_click`. |

### Taxas

| Taxa | Numerador | Denominador |
| --- | --- | --- |
| `cta_click` | Sessões únicas com `cta_click` | Sessões únicas com `page_view` |
| `form_start` | Sessões únicas com `form_start` | Sessões únicas com `page_view` |
| `form_completion` | Sessões únicas com lead | Sessões únicas com `form_start` |
| `page_to_lead` | Sessões únicas com lead | Sessões únicas com `page_view` |
| `scroll_75` | Sessões únicas com `scroll_depth >= 75` | Sessões únicas com `page_view` |

Se uma sessão gerar lead sem `page_view` ou `form_start` correspondente, a taxa pode ultrapassar 100%. Isso indica instrumentação parcial e deve ser investigado antes de usar o número como conversão oficial.

### Dimensões e séries

- `by_day`: visitas, sessões, CTAs, inícios de formulário e leads por dia, preenchendo dias vazios no período.
- `by_source`, `by_campaign`, `by_content`: agrupamento por UTM. Sem UTM, o rótulo é `(direto)`.
- `by_page`: agrupamento por caminho da página.
- `by_device`: `desktop`, `mobile` ou `tablet`, detectado pelo `User-Agent` no servidor.
- `top_ctas`: cliques e sessões por `placement` e `label`.
- `leads_by_project_type`: distribuição dos leads por tipo de projeto.
- `event_counts`: contagem bruta por tipo de evento no período.

### Atribuição

As UTMs são capturadas na sessão do navegador. Se uma mesma sessão receber novos parâmetros UTM, o valor mais recente prevalece nos eventos seguintes e no lead. Para campanhas separadas, use links com UTMs distintas e sessões novas.

## Painel de métricas

Acesse `/metricas` e informe o valor de `METRICS_TOKEN`.

- O token fica somente no `sessionStorage` da aba e é removido ao clicar em **Sair**.
- Os períodos rápidos cobrem 7, 30 ou 90 dias.
- O painel exibe KPIs, gráfico diário, taxas, origens, campanhas, páginas, CTAs, tipos de projeto e dispositivos.
- **Exportar CSV** baixa a visão agregada do período selecionado.
- **Exportar JSON** baixa o último conjunto carregado no painel.

## API

Todas as respostas JSON usam `Cache-Control: no-store` quando aplicável.

### `GET /api/health`

```json
{ "status": "ok", "service": "lp-sitos", "time": "2026-12-24T12:00:00.000Z" }
```

### `POST /api/events`

Recebe um evento. Retorna `202` com `{ "ok": true, "id": "evt_..." }`.

### `POST /api/leads`

Recebe um briefing. Retorna `201` com `{ "ok": true, "id": "lead_..." }`.

### `GET /api/metrics`

Requer `Authorization: Bearer <METRICS_TOKEN>`. Aceita `from` e `to` em `YYYY-MM-DD`.

```bash
curl -s \\
  -H "Authorization: Bearer $METRICS_TOKEN" \\
  "http://localhost:4173/api/metrics?from=2026-12-01&to=2026-12-31"
```

### `GET /api/metrics.csv`

Mesmos parâmetros e autenticação de `/api/metrics`. Retorna CSV com BOM UTF-8 e `Content-Disposition` de download.

```bash
curl -s \\
  -H "Authorization: Bearer $METRICS_TOKEN" \\
  -o metricas.csv \\
  "http://localhost:4173/api/metrics.csv?from=2026-12-01&to=2026-12-31"
```

### Exemplo manual de evento

```bash
curl -s -X POST http://localhost:4173/api/events \\
  -H 'Content-Type: application/json' \\
  -d '{
    "type": "page_view",
    "visitor_id": "visitor_manual_01",
    "session_id": "session_manual_01",
    "page": "/",
    "utm": { "source": "teste" },
    "properties": {}
  }'
```

## Exportação pela CLI

A CLI lê diretamente o diretório de dados, sem precisar do servidor no ar:

```bash
npm run metrics:export
npm run metrics:export -- --from 2026-12-01 --to 2026-12-31
npm run metrics:export -- --from 2026-12-01 --format json
npm run metrics:export -- --format csv --out ./exports/minhas-metricas.csv
npm run metrics:export -- --format csv --out -
```

Opções:

| Opção | Descrição |
| --- | --- |
| `--from YYYY-MM-DD` | Início inclusivo no fuso de São Paulo. |
| `--to YYYY-MM-DD` | Fim inclusivo no fuso de São Paulo. |
| `--format csv\|json` | Formato de saída. Padrão: `csv`. |
| `--out CAMINHO` | Arquivo de saída; `-` escreve na saída padrão. |
| `--data-dir CAMINHO` | Diretório com `events.jsonl` e `leads.jsonl`. Padrão: `./var`. |

Sem `--out`, o arquivo é salvo em `exports/sitos-metrics-AAAA-MM-DD.<formato>` com permissão restrita. O CSV usa BOM UTF-8, aspas quando necessário e prefixo `'` em células que começam com `=`, `+`, `-`, `@`, tab ou carriage return para neutralizar fórmulas.

## LGPD e privacidade

- O formulário exige consentimento explícito, desmarcado por padrão, e registra a versão `2026-12-01`.
- A navegação usa identificadores aleatórios first-party, sem cookies publicitários, pixels ou integrações de terceiros.
- `Do Not Track` e `?no_track=1` desligam o envio de eventos de navegação.
- O IP bruto não é persistido; é usado em memória apenas para rate limiting.
- As exportações de métricas são agregadas e não incluem PII.
- Para atender a uma solicitação de titular, localize o e-mail em `var/leads.jsonl` e remova ou anonimize o registro correspondente. Eventos possuem apenas identificadores aleatórios e `lead_id`; revise também o evento `lead_created` associado, se necessário.
- Defina uma política de retenção e faça backups criptografados com acesso restrito.
- Atualize o texto de `public/privacidade.html` se o responsável, os fornecedores ou as práticas de tratamento mudarem.

## Segurança

O servidor envia, por padrão:

- `Content-Security-Policy` restritiva, sem scripts ou estilos inline;
- `X-Content-Type-Options: nosniff`;
- `X-Frame-Options: DENY`;
- `Referrer-Policy: strict-origin-when-cross-origin`;
- `Permissions-Policy` bloqueando câmera, microfone e geolocalização;
- `Strict-Transport-Security` em produção ou atrás de HTTPS.

Boas práticas de operação:

- Use um `METRICS_TOKEN` longo, aleatório e exclusivo de produção.
- Sirva o site somente por HTTPS.
- Não exponha `var/`, `exports/`, `.env` ou backups.
- Mantenha permissões de diretório em `700` e de arquivos em `600`.
- Se o formulário for alvo de spam, adicione proteção no proxy/WAF sem incorporar scripts de terceiros à página.

## Deploy com Docker

```bash
docker build -t lp-sitos .
docker run -d \\
  --name lp-sitos \\
  --restart unless-stopped \\
  -p 127.0.0.1:4173:4173 \\
  -e METRICS_TOKEN="SEU_TOKEN_LONGO_E_ALEATORIO" \\
  -e TRUST_PROXY=1 \\
  -v lp-sitos-data:/app/var \\
  lp-sitos
```

O volume `/app/var` guarda eventos e leads. Faça backup dele e nunca o versione.

Exemplo de proxy reverso Nginx:

```nginx
server {
    listen 443 ssl http2;
    server_name www.sitos.digital;

    location / {
        proxy_pass http://127.0.0.1:4173;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Real-IP $remote_addr;
    }
}
```

Redirecione `sitos.digital` para `www.sitos.digital` no DNS/proxy, se esse for o domínio canônico. O sitemap e os metadados sociais já usam `https://www.sitos.digital`.

## Estrutura do projeto

```text
lp-sitos/
├── server.mjs                 # entrada do servidor
├── lib/
│   ├── app.mjs                # rotas, segurança e entrega estática
│   ├── metrics.mjs            # agregação, taxas e CSV
│   ├── rate-limit.mjs         # limite em memória
│   ├── store.mjs              # persistência JSONL
│   └── validation.mjs         # validação e sanitização
├── public/
│   ├── index.html             # landing page
│   ├── painel.html            # painel de métricas
│   ├── privacidade.html       # política de privacidade
│   ├── assets/                # CSS, JS, logos, ícones e OG image
│   └── robots.txt, sitemap.xml, site.webmanifest
├── scripts/export-metrics.mjs # exportação por CLI
├── test/                      # testes com node:test
└── var/, exports/             # dados e saídas locais (ignorados pelo Git)
```

## Testes e verificações

```bash
npm test
node --check server.mjs
for file in lib/*.mjs scripts/*.mjs public/assets/*.js; do node --check "$file"; done
```

A suíte cobre validação, sanitização, agregação por período/fuso, cálculo de taxas, CSV, ausência de PII nos agregados, API de eventos/leads/métricas, autenticação, rate limit, cabeçalhos de segurança, path traversal e CLI.

## Limites conhecidos

- A persistência em JSONL é adequada para uma única instância do servidor. Para múltiplas réplicas, migre eventos e leads para um banco transacional e o rate limit para um armazenamento compartilhado.
- O rate limiter é em memória e é reiniciado junto com o processo.
- O projeto não envia notificação por e-mail nem integra CRM automaticamente; os leads ficam em `var/leads.jsonl` para o fluxo escolhido pela operação.
- A landing não inclui área administrativa para editar conteúdo; textos e preços de posicionamento ficam em `public/index.html`.

## Personalização

- Cores e tokens visuais: `public/assets/base.css`.
- Seções e textos da landing: `public/index.html`.
- Estilos da landing: `public/assets/landing.css`.
- Painel: `public/painel.html`, `public/assets/dashboard.css` e `public/assets/dashboard.js`.
- Rastreamento e atribuição: `public/assets/analytics.js`.
- Validação e allowlist de eventos: `lib/validation.mjs`.
- Cálculo das métricas: `lib/metrics.mjs`.

Se o domínio ou os contatos mudarem, atualize também `public/sitemap.xml`, `public/robots.txt`, os metadados de `public/index.html` e os links de contato/rodapé.
