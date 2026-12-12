# Integração oficial com a Eduzz — pesquisa documental

- **Data da coleta:** 16/11/2026 (todas as URLs abaixo foram acessadas nesta data).
- **Escopo:** somente leitura de documentação pública oficial da Eduzz. Nenhum código de integração foi escrito, nenhuma credencial da Eduzz foi usada e nenhum endpoint privado foi explorado.
- **Fontes aceitas:** portal de desenvolvedores (`developers.eduzz.com`), especificação OpenAPI publicada pelo próprio portal, central de ajuda (`ajuda.eduzz.com`), site institucional (`www.eduzz.com`), documentação da API legada (`api2.eduzz.com`) e o pacote npm oficial do escopo `@eduzz`. Resultados de terceiros (Zapier, agregadores de API, blogs) serviram apenas de pista e estão marcados como **não oficial** quando citados.

## 0. Legenda e método

| Marca | Significado |
|---|---|
| **[OFICIAL]** | Oficialmente documentado: há URL oficial e citação literal |
| **[PARCIAL]** | Existe menção oficial, mas incompleta, contraditória ou inferida de imagem/exemplo |
| **[NÃO ENCONTRADO]** | Procurei e não achei em fonte oficial; não assumir |

Método (reproduzível):

1. Baixei o `sitemap.xml` do portal (201 páginas) e todas as 201 páginas; extraí o texto visível.
2. Baixei a especificação OpenAPI oficial (`/api/openapi`, 814.722 bytes, SHA-256 `5d05c72e5bf5e5cb44e81d30f2f4b8a3592c2fd5587dde58cfd4115b8e407eb4`) e a analisei por script: 113 operações em 95 caminhos e 69 eventos de webhook.
3. Baixei 56 artigos da central de ajuda, incluindo **todos os 16** da categoria "Meu produto é um Evento", os de Developer Hub/Webhook e os de relatórios/exportação.
4. Li os Termos de Uso da API, os Termos de Uso gerais e a Política de Privacidade.
5. Conferi por script **121 citações literais** (82 de páginas e 39 de descrições da OpenAPI) contra o texto baixado: 0 falhas.

Os apêndices A–D (tabelas de endpoints, campos e eventos) foram gerados por script a partir da OpenAPI oficial, sem transcrição manual.

## 1. Resumo executivo

1. **Existe portal oficial e API pública atual.** O portal é `https://developers.eduzz.com` ("Developer Hub"/"DevHub"), a base da API é `https://api.eduzz.com` e o cadastro de aplicativos e webhooks é feito em `https://console.eduzz.com`. A especificação OpenAPI oficial está em `https://developers.eduzz.com/api/openapi`.
2. **O produto de ingressos é o "Eduzz Eventos", ainda chamado "Blinket" na API.** `blinket.com.br` redireciona para `www.eduzz.com/produtos/eventos`; a central de ajuda usa "Eduzz Eventos"; a API, os webhooks e a Política de Privacidade usam "Blinket".
3. **Há API oficial de participantes e check-in.** `GET /blinket/v1/attendance-list/by-event/:id` lista participantes (nome, e-mail, documento, telefone, `inviteKey`, status, fatura, comprador) e `PUT /blinket/v1/attendance-list/check-in` faz/desfaz check-in por `inviteKey`. Limite exibido: 30 requisições/minuto.
4. **Há 8 webhooks oficiais de ingresso** (`blinket.attendance_added`, `_assigned`, `_edited`, `_canceled`, `_checkin`, `blinket.attendances_printed`, `blinket.attendance_tag_changed`, `blinket.ticket_edited`) e 11 de fatura (`myeduzz.invoice_paid`, `_refunded`, `_chargeback`, `_canceled`, `_waiting_refund` etc.).
5. **Autenticidade do webhook:** cabeçalho `x-signature` = `hmac('sha256', chave_secreta, corpo_da_requisição)`. A codificação (hexadecimal) só aparece em captura de tela oficial, não em texto.
6. **Autenticação da API:** OAuth2 (authorization code para contas de terceiros; `client_credentials` para a própria conta) e "token pessoal" apenas para testes. Escopos por endpoint (`blinket_read`, `blinket_write`, `myeduzz_sales_read`, `webhook_read`, `webhook_write`...).
7. **O formato/conteúdo do QR Code do ingresso NÃO é documentado publicamente.** A ajuda só diz que o check-in oficial lê o QR Code ou busca por "código do ingresso, número da fatura ou CPF/CNPJ". Não é possível afirmar que o QR contém o `inviteKey`.
8. **Não há app nativo de check-in documentado.** O check-in oficial é uma "tela de Check-in" web, acessada por link enviado por e-mail a credenciadores cadastrados, e exige internet.
9. **Exportações existem, mas as colunas não são documentadas.** Participantes: "PDF ou XLS", com "dois tipos de exportação". Vendas: relatório "simples ou detalhado" para "planilha externa". Nenhuma fonte oficial lista nomes de colunas.
10. **A API legada (`api2.eduzz.com`) tem data de desligamento:** "Descontinuaremos esta API em 11/01/2027!". Não usar em projeto novo.
11. **Sandbox: não documentado.** Há apenas token pessoal de teste, status "em desenvolvimento" do aplicativo e envio de eventos de exemplo de webhook.
12. **Há contradições entre fontes oficiais** (prazo de backup de webhook: 2 dias no portal × 7 dias na ajuda; data de descontinuação do legado: 30/04/2026 na ajuda × 11/01/2027 no site da API legada). Ver seção 9.

Recomendação curta: lançar com **importação de planilha + QR Code próprio do nosso sistema**; planejar a **sincronização por API + webhooks do Blinket** como segunda etapa, dependente de o organizador criar um aplicativo no Console; **não prometer leitura do QR Code emitido pela Eduzz** sem confirmação.

---

## 2. Item 1 — Portal de desenvolvedores

### 2.1 URLs oficiais — **[OFICIAL]**

| Recurso | URL | Evidência |
|---|---|---|
| Portal (Developer Hub) | https://developers.eduzz.com | `<title>Eduzz Developers</title>`, descrição "Documentação da API da Eduzz". A raiz da API confirma: `curl https://api.eduzz.com/` → `{ "message": "Bem vindo à API da Eduzz", "documentation": "Acesse nossa documentação em https://developers.eduzz.com" }` |
| Guia da API | https://developers.eduzz.com/docs/api | "Bem-vindo à documentação da API da Eduzz!" |
| Guia de Webhook | https://developers.eduzz.com/docs/webhook | "O Webhook da Eduzz permite que você receba requisições HTTP em sua aplicação sempre que um novo evento acontecer em sua conta." |
| Console (apps, webhooks, chaves) | https://console.eduzz.com | `<title>Eduzz Developer Console</title>` |
| OpenAPI (JSON) | https://developers.eduzz.com/api/openapi | `"openapi":"3.2.0"`, `"title":"Eduzz Public API"`, `"version":"2.0.0"`, `"servers":[{"url":"https://api.eduzz.com","description":"Production"}]` |
| Swagger UI | https://developers.eduzz.com/swagger | link "Swagger" no rodapé do portal |
| Status da API | https://developers.eduzz.com/api-status | link "Status da API" no rodapé (conteúdo carregado por JavaScript; não extraído) |
| Termos de Uso da API | https://developers.eduzz.com/termos-uso-api | "Termos de Uso da API" |
| Central de Ajuda | https://ajuda.eduzz.com | `<title>Central de Ajuda</title>`; categoria "Integração para Desenvolvedores" |
| Loja de Apps | https://store.eduzz.com | `<title>Loja de Apps</title>` |
| Suporte | https://suporte.eduzz.com → https://support-hub.eduzz.com | redirecionamento 301 |
| Comunidade | Discord: https://discord.gg/X56MVbTnr (rodapé do portal) e https://discord.gg/VxYf5y5Ry3 (campo `contact` da OpenAPI) | — |

### 2.2 APIs públicas existentes — **[OFICIAL]**

Há **uma** API pública ("Eduzz Public API"), base `https://api.eduzz.com`, dividida por produto no caminho. Contagem obtida da OpenAPI oficial:

| Prefixo/versão | Operações | Tema |
|---|---|---|
| `/accounts/v1` | 1 | dados do usuário autenticado (`/accounts/v1/me`) |
| `/alpaclass/v1` | 10 | escola/alunos AlpaClass |
| `/blinket/v1` e `/blinket/v2` | 13 + 1 | **eventos, marcadores e participantes (ingressos)** |
| `/sun/v1` | 1 | carrinho do Checkout Sun |
| `/heycamp/v1` | 16 | comunidades |
| `/myeduzz/v1` e `/myeduzz/v2` | 27 + 1 | **vendas, clientes**, assinaturas, produtos, afiliados, financeiro |
| `/nutror/v1` | 26 | área de membros (Eduzz Membros) |
| `/safevideo/v1` | 7 | vídeos |
| `/webhook/v1` | 10 | **configuração de webhooks via API** |

Padrões de resposta (https://developers.eduzz.com/docs/api/response): listas paginadas retornam `pages`, `page`, `itemsPerPage`, `totalItems`, `items`; erros retornam `message`, `code`, `link`, `debug` e, em validação, `errors[]`.

### 2.3 Autenticação — **[OFICIAL]**

Fontes: https://developers.eduzz.com/docs/api/user-token, https://developers.eduzz.com/docs/api/app-token, https://developers.eduzz.com/docs/api/personal-token, https://developers.eduzz.com/reference/auth/get-oauth-authorize, https://developers.eduzz.com/reference/auth/post-oauth-token.

| Modo | Uso | Evidência literal |
|---|---|---|
| OAuth2 *authorization code* | agir em nome de **outra conta** Eduzz (cada produtor autoriza o aplicativo) | "A autenticação da API Eduzz é feita via OAuth2" · "URL de Autorização: https://accounts.eduzz.com/oauth/authorize" · "URL de Geração de Chave de Acesso: https://accounts-api.eduzz.com/oauth/token" |
| OAuth2 `client_credentials` | servidor-a-servidor, na **conta dona do aplicativo** | "O grant client_credentials permite que a sua aplicação se autentique diretamente na API Eduzz" · "É um fluxo server-to-server, ou seja, não há login de usuário, tela de autorização nem redirecionamento." |
| Token pessoal | somente testes | "O token pessoal serve apenas como um atalho para testes do seu aplicativo e não deve ser utilizado em produção" · "essa chave contém os dados da conta logada atualmente na Eduzz e não expira" |

Detalhes confirmados:

- **Cabeçalho:** `authorization: bearer <access_token>` (exemplos do portal). Sem token, a API responde 401: `curl https://api.eduzz.com/blinket/v1/events` → `http=401`; `curl https://api.eduzz.com/webhook/v1/origin` → `http=401`, cabeçalho `WWW-Authenticate: Bearer`, corpo `{"error_description":"The access token is missing","error":"invalid_request"}`.
- **Parâmetros do authorize:** `client_id`, `response_type=code` (a referência usa `response_type`; o guia mostra `responseType=code` no exemplo), `redirectTo` (URL de retorno que precisa estar cadastrada no Console).
- **Troca do código:** `POST https://accounts-api.eduzz.com/oauth/token` com `client_id`, `client_secret`, `code`, `redirect_uri`, `grant_type=authorization_code`.
- **Escopos:** definidos no cadastro do aplicativo e exigidos por endpoint ("Para determinar os escopos necessários, consulte a documentação de cada endpoint que seu aplicativo irá utilizar."). Há 33 escopos distintos na OpenAPI; os relevantes aqui: `blinket_read`, `blinket_write`, `myeduzz_sales_read`, `myeduzz_customers_read`, `webhook_read`, `webhook_write`.
- **Um token ativo por vez:** "Cada usuário/aplicação pode ter apenas um token ativo por vez. Ao gerar um novo token, todos os tokens anteriores são automaticamente invalidados." (guia de `client_credentials`).
- **Diferença entre os fluxos (central de ajuda):** "Enquanto o Oauth2 é utilizado para conseguir permissões para requisição na API de outras contas, o Access token é utilizado para requisições na conta onde o aplicativo foi configurado." — https://ajuda.eduzz.com/hc/pt-br/articles/30130496111771-como-funciona-o-processo-de-autentica%C3%A7%C3%A3o-com-a-api-developer-hub-da-eduzz

**[PARCIAL] Expiração e renovação do token:** o exemplo oficial de resposta traz `"expires_in": 0`, `"ttl": null`, `"refresh_token": null`, e a referência descreve `refresh_token` como "Token de atualização (não utilizado)". Não há texto dizendo quanto tempo um access token OAuth vale nem como renová-lo. (O guia do servidor MCP fala em renovação automática, mas só para aquele cliente PKCE.)

### 2.4 Como registrar um aplicativo — **[OFICIAL]**

Fontes: https://developers.eduzz.com/docs/api/create-app e https://ajuda.eduzz.com/hc/pt-br/articles/26660960920347-como-criar-um-aplicativo-na-developer-hub

1. "Para acessar a API Pública, é necessário criar um aplicativo na conta do desenvolvedor principal do projeto." Em https://console.eduzz.com: "No menu principal, selecione a opção Meus Aplicativos e clique no botão Novo Aplicativo".
2. Campos (ajuda): nome, website, descrição e escopos.
3. Ao criar, o Console exibe `clientId` e `clientSecret` ("Copie e salve as credenciais. Caso perca a secret, será necessário gerar uma nova.").
4. **Status do aplicativo:** em desenvolvimento, só o dono e desenvolvedores convidados usam ("você pode adicionar até 5 desenvolvedores", segundo a ajuda). Para atender outras contas é preciso "Enviar para produção", o que exige URL de retorno: "Para enviar um aplicativo para produção primeiro é necessário cadastrar uma URL válida de retorno para o login".
5. **Moderação (ajuda):** "Se escopos restritos estiverem selecionados, os aplicativos precisam passar por um processo de moderação antes de se tornarem ativos ou de terem acesso a certas funcionalidades;". **[NÃO ENCONTRADO]** quais escopos são "restritos" e o prazo da moderação.

### 2.5 Limites de taxa — **[PARCIAL]**

- As páginas de referência exibem o limite por endpoint. Exemplo: https://developers.eduzz.com/reference/api/get-blinket-v1-attendance-list-by-event-id → "Rate limit:30 requests/minute".
- Levantamento nas 113 páginas de endpoint: **30 requests/minute** em 21 páginas (as 14 do Blinket, 4 de vendas, 2 de clientes e 1 de cupons de produto); **200 requests/minute** nas 26 do Nutror; **nenhum limite exibido** nas outras 66 (incluindo `/webhook/v1/*` e `/accounts/v1/me`).
- **[NÃO ENCONTRADO]** política geral de limites, resposta ao exceder (não há `429` na OpenAPI), cabeçalhos de cota, se o limite é por aplicativo, por conta ou por IP.
- Os Termos de Uso da API permitem bloqueio por abuso (ver seção 8).

### 2.6 Sandbox — **[NÃO ENCONTRADO]**

O portal não documenta ambiente de sandbox nem URL de homologação. O que existe para testes:

- token pessoal ("atalho para testes");
- aplicativo com status "em desenvolvimento";
- webhooks de teste: botão "Verificar URL", "Testar eventos selecionados", o endpoint `POST /webhook/v1/subscription/sample` ("Requisita o envio do teste de um WebHook") e `GET /webhook/v1/origin/sample/:event` ("Lista de exemplos dos eventos de webhooks disponíveis em cada origem").

A central de ajuda diz "recomendamos testar endpoints em ambiente de homologação antes de colocar em produção. Consulte a documentação técnica para exemplos e boas práticas.", mas a documentação técnica não descreve tal ambiente. Tratar como homologação **nossa**, não da Eduzz.

### 2.7 Ferramentas oficiais de integração — **[OFICIAL]**

| Ferramenta | Fonte | Observação |
|---|---|---|
| Nó n8n `@eduzz/n8n-nodes-eduzz` | https://developers.eduzz.com/docs/integrations/n8n | `npm view @eduzz/n8n-nodes-eduzz` → versão `2.0.5`, homepage `https://developers.eduzz.com`. Exige escopos `webhook_read` e `webhook_write`. |
| Zapier | https://developers.eduzz.com/docs/integrations/zapier | aplicativo Eduzz no Zapier com gatilhos |
| Servidor MCP | https://developers.eduzz.com/docs/integrations/mcp | `https://mcp.eduzz.com/mcp`, OAuth 2.0 + PKCE; gera uma ferramenta por endpoint ativo |
| Pluga (parceiro) | https://ajuda.eduzz.com/como-integrar-a-eduzz-com-o-google-sheets-pela-pluga | gatilhos de fatura (aberta, paga, aguardando pagamento, expirada, cancelada, reembolsada) |

---

## 3. Item 2 — Vendas, faturas e compradores

### 3.1 Endpoints — **[OFICIAL]**

Todos exigem `myeduzz_sales_read` ou `myeduzz_customers_read` e exibem 30 requests/minute. Tabelas completas nos apêndices A.2 e C.

| Endpoint | Finalidade | Filtros documentados |
|---|---|---|
| `GET /myeduzz/v1/sales` | "Obtém uma lista detalhada de vendas com base nos filtros fornecidos" | `startDate` e `endDate` (obrigatórios), `referenceDate` (`dueDate`, `paidAt`, `createdAt`, `updatedAt`), `contractId`, `status`, `productId`, `affiliateId`, `buyerEmail`, `buyerDocument` ("CPF ou CNPJ do comprador"), `page`, `itemsPerPage` |
| `GET /myeduzz/v1/sales/:id` | "Obtém detalhes de uma venda específica" | — |
| `GET /myeduzz/v1/sales/chargebacks` | lista de chargebacks | `startDate`, `endDate`, `id` (da venda), `chargebackStatus`, `buyerEmail` |
| `GET /myeduzz/v1/sales/summary` | relatório sumarizado | datas e filtros |
| `GET /myeduzz/v1/customers` | "Listagem de todos os compradores" | `startDate`, `endDate`, `order`, paginação |
| `GET /myeduzz/v1/customers/:email` | "Obtém detalhes de um comprador" | e-mail no caminho |

### 3.2 Identificadores existentes — **[OFICIAL]**

| Identificador | Onde aparece | Descrição oficial |
|---|---|---|
| Id da venda/fatura | `items[].id` (API de vendas); `data.id` (webhooks `myeduzz.invoice_*`); `invoiceId` (participante do Blinket) | "Id da venda"; "Id da fatura vinculada ao participante". A própria API usa os dois termos para o mesmo objeto: `orderBump.mainSaleId` é descrito como "ID da fatura principal, caso a atual seja um OrderBump". |
| Id do contrato | `contractId`; `data.contract.id` | "Id do contrato da venda" (assinaturas) |
| Id/chave da transação | `data.transaction.id`, `data.transaction.key` (somente webhooks de fatura) | "Id da transação", "Chave da transação" |
| Id do comprador | `buyer.id` | "Id do comprador" |
| Id do produto | `product.id`; `items[].productId` | "Id do produto" |
| Id do evento de webhook | `id` (envelope) | "Id do evento" |

### 3.3 Dados do comprador retornados — **[OFICIAL]**

| Fonte | Campos do comprador |
|---|---|
| `GET /myeduzz/v1/sales` (lista) | `buyer.id`, `buyer.name`, `buyer.email`, `buyer.document` ("Documento do comprador"), `buyer.phone` |
| `GET /myeduzz/v1/sales/:id` (detalhe) | os anteriores + `phone2`, `phone3`, `address` (CEP, rua, número, complemento, bairro, cidade, estado) |
| Webhooks `myeduzz.invoice_*` | `data.buyer.id`, `name`, `document`, `email`, `phone`, `phone2`, `cellphone`, `address` |
| `GET /myeduzz/v1/customers[/:email]` | `id`, `name`, `email`, `phone` (`countryCode`, `areaCode`, `number`), `address` — **sem documento** |

Status de venda documentados: `open`, `processing`, `paid`, `canceled`, `waitingRefund`, `refunded`, `duplicated`, `expired`, `recovering`, `waitingPayment`, `scheduled`, `negotiated`. Tipos de produto: `digital`, `physical`, `service`, `ticket`, `ecommerce`, `package`, `project` — ou seja, vendas de ingresso aparecem com `product.type = "ticket"`.

**[PARCIAL]** O formato do documento (com ou sem máscara) não é descrito; o exemplo oficial traz `"document": "12345678900"` (somente dígitos). **[NÃO ENCONTRADO]** intervalo máximo entre `startDate` e `endDate` e valor máximo de `itemsPerPage`.

---

## 4. Item 3 — Ingressos e eventos

### 4.1 Qual produto vende ingressos — **[OFICIAL]**

- Nome comercial atual: **Eduzz Eventos**. Página oficial: https://www.eduzz.com/produtos/eventos — título "Eduzz Eventos — venda ingressos e gerencie seus eventos"; "Venda ingressos, organize participantes e credencie tudo no dia".
- Nome técnico/antigo: **Blinket**. Evidências: `curl -I -L https://blinket.com.br/` → `302 https://www.eduzz.com:443/produtos/blinket` → `301 /produtos/eventos` → `200`; os artigos da ajuda têm "blinket" no endereço e "Eduzz Eventos" no título; a API e os webhooks usam o prefixo `blinket`; a Política de Privacidade ainda diz "2.2.8. Blinket: Área que permite que os Produtores criem e gerenciem Eventos, sejam eles online ou presenciais."
- **[NÃO ENCONTRADO]** comunicado oficial explícito da renomeação (a equivalência é sustentada pelos redirecionamentos e títulos acima).
- Tipos de evento: presencial, online e live (`type`: `presential`, `online`, `live`). Um evento tem ingressos (`tickets[]`) e cada ingresso tem lotes (`lots[]`, com `eduzzProductId` = "Id do lote na Eduzz").
- "uma venda pode ter mais de um ingresso comprado" — https://ajuda.eduzz.com/hc/pt-br/articles/9617692092699-como-funciona-o-painel-de-eventos-da-blinket. Logo, **fatura ≠ ingresso**: uma fatura pode gerar vários participantes.

### 4.2 Como o ingresso chega ao comprador — **[OFICIAL]**

Fonte: https://ajuda.eduzz.com/hc/pt-br/articles/4408673514651-como-localizar-o-ingresso-do-evento-que-adquiri-blinket

- **E-mail de pagamento:** "Ao concluir sua compra, você recebe uma confirmação via e-mail:" e "Clique em "Acessar meus ingressos" para visualizar o QR Code:".
- **Página de obrigado:** botão "Ir para meus ingressos" após o pagamento aprovado.
- **Conta Eduzz Eventos:** "Eventos que comprei" → "Ver Ingressos"; "Ao clicar em "Imprimir ingresso", você é redirecionado a outra página onde tem o acesso ao QR Code do ingresso".
- **Reenvio:** o produtor pode "Reenviar ticket" pela lista de participantes; pela API, `POST /blinket/v1/attendance-list/resend-ticket-email` ("Reenvia o ingresso para o e-mail do participante").
- **Código do ingresso:** o campo `inviteKey` é descrito como "Número do ingresso (inviteKey)", "Chave do ingresso do participante" e "Id do ingresso (visível ao participante)".
- **Titularidade:** o comprador pode transferir o ingresso informando "nome, e-mail e CPF" do novo titular (https://ajuda.eduzz.com/hc/pt-br/articles/4403015079835-como-transferir-meu-ingresso-para-algu%C3%A9m-blinket). Enquanto não transfere, o ingresso fica no nome do titular da fatura.

### 4.3 API oficial de eventos, participantes e check-in — **[OFICIAL]**

Tabela completa no apêndice A.1; campos no apêndice B.

- `GET /blinket/v1/events` e `GET /blinket/v1/events/:id` — eventos, ingressos e lotes.
- `GET /blinket/v1/attendance-list/by-event/:id` — "Lista as informações dos participantes cadastrados no evento". Filtros: `search`, `tickets`, `tags`, `attendanceSituation`, `status`, `modifiedAtGte`, `modifiedAtLte`, paginação. Campos por participante: `id`, `name`, `email`, `document`, `documentType` (`cpf` ou `passport`), `phone`, `inviteKey`, `status` (`confirmed`, `locked`, `presence_confirmed`, `paid`, `refunded`), `ticketId`, `ticketName`, `checkinDate`, `manuallyCreated`, `invoiceId`, `invoiceCustomerName`, `invoiceCustomerEmail`, `invoiceCustomerDocument`, `invoicePaidAt`, `invoiceAmount`, `customFields`, `statusDescription`, `tags`, `createdAt`, `modifiedAt`.
- `PUT /blinket/v1/attendance-list/check-in` — "Realiza o check-in de um ou mais ingressos do evento. Também é possível desfazer o check-in." Corpo: `checkin` (boolean), `day` (AAAA-MM-DD, opcional), `attendances[].inviteKey`. Respostas: 204; 400 "O dia informado não é um dia do evento"; 404 "Ingresso não encontrado ou não existe".
- `POST /blinket/v1/attendance-list/add-manually` — adiciona participante (nome, documento, tipo de documento, e-mail, telefone, `useStock`).
- `PUT /blinket/v1/attendance-list/update-by-invitekey/:id` — "Modifica os dados de titularidade do ingresso, como Nome, E-mail, Telefone e Documento".
- `POST /blinket/v1/attendance-list/resend-ticket-email` — reenvio do ingresso.
- Marcadores (tags): sete endpoints em `/blinket/v1/attendance-tags` e `/blinket/v2/attendance-tags`.

**[NÃO ENCONTRADO]** resposta da API quando o ingresso **já** tem check-in (não há 409 documentado). A tela oficial bloqueia ("Entrada não autorizada – Check-in já realizado"), mas o comportamento do endpoint nesse caso não está descrito. **O controle de "validar uma única vez" deve continuar sendo nosso, no PostgreSQL.**

### 4.4 Webhooks oficiais de ingresso — **[OFICIAL]**

Detalhes e exemplos no apêndice D.

| Evento | Descrição oficial | Filtros por metadado |
|---|---|---|
| `blinket.attendance_added` | "Notifica quando é realizada uma compra de ingresso ou ingresso é gerado manualmente" | `eventId`, `email`, `name`, `batchId` |
| `blinket.attendance_assigned` | "Notifica quando um ingresso é atribuído a uma pessoa" | `eventId`, `email`, `name` |
| `blinket.attendance_edited` | "Notifica quando as informações do participante são alteradas" | `eventId`, `email` |
| `blinket.attendance_canceled` | "Notifica quando um ingresso é cancelado" | `eventId`, `email`, `name` |
| `blinket.attendance_checkin` | "Notifica quando é feito ou desfeito o check-in de um participante" | `eventId`, `email`, `name` |
| `blinket.attendances_printed` | "Notifica quando o participante faz a impressão ou download de um ou mais ingressos" | `eventId`, `email`, `name` |
| `blinket.attendance_tag_changed` | marcador adicionado/removido | `eventId`, `email`, `name` |
| `blinket.ticket_edited` | alteração no ingresso/lote **do evento** (não do participante) | `eventId` |

Campos úteis do participante nos webhooks: `data.participant.id` ("Id único deste ingresso"), `inviteKey` ("Número do ingresso"), `name`, `email`, `phone`, `document.type`, `document.number`, `status`, `assigned`, `manuallyCreated`, `checkInAt`, `tags`, `customFields`; e `data.event.id`. Em `attendance_added` há também `data.buyer` (`name`, `email`, `phone`, `id`) e `data.batch` (`contentId`, `name`, `price`). **O payload de `attendance_added` não traz o número da fatura nem o documento do comprador** — para isso é preciso consultar a lista de participantes (`invoiceId`, `invoiceCustomerDocument`).

### 4.5 Check-in oficial e aplicativo — **[OFICIAL] para a tela web; [NÃO ENCONTRADO] para app nativo**

Fonte: https://ajuda.eduzz.com/hc/pt-br/articles/39074018220955-como-gerenciar-credenciadores-e-realizar-check-ins-no-seu-evento-blinket

- "Com o Check-in de eventos da Eduzz Eventos, você organiza a entrada dos participantes e evita fraudes, podendo delegar o credenciamento para outras pessoas da sua equipe."
- O produtor cadastra credenciadores em "Equipe de Check-in"; "Você recebe o link da tela de Check-in por e-mail assim que é cadastrado na equipe." O acesso abre às 00h do dia anterior ao evento e fecha às 00h do dia seguinte ao encerramento.
- "Você pode fazer o check-in pela leitura do QR Code ou manualmente."
- Resultados da leitura: "Entrada autorizada" (mostra "nome do ingresso, código, nome e CPF do participante, data e hora do check-in"); "Entrada não autorizada – Check-in já realizado: esse ingresso já foi utilizado."; "Entrada não autorizada – QR Code inválido".
- Manual: "Busque pelo código do ingresso, número da fatura ou CPF/CNPJ;" — "Ao buscar por CPF ou por número da fatura, todos os ingressos vinculados aparecem".
- "O sistema requer conexão com a internet."
- Eventos de vários dias têm check-in por dia: https://ajuda.eduzz.com/como-funciona-o-check-in-por-dia-em-eventos-com-m%C3%BAltiplos-dias

Sobre aplicativo:

- A OpenAPI cita três origens de check-in: "`attendance_list` (lista de participantes do evento), `devhub` (API pública de check-in) ou `checkin-worker` (aplicativo de credenciamento)". Isso indica que existe um "aplicativo de credenciamento" oficial. A ajuda descreve o credenciamento como uma tela web acessada por link; que os dois sejam a mesma coisa é inferência minha, não afirmação da Eduzz.
- **Não encontrei app nativo dedicado a check-in.** Verificações: (a) a conta de desenvolvedor "Eduzz" no Google Play lista só `com.eduzzmobile.mobile`, `br.com.nutror.app` e `com.alpaclass.app.academia360`; (b) a busca pública da App Store (`itunes.apple.com/search?term=eduzz&country=br`) retorna, do vendedor "Eduzz Ensino a Distancia Ltda", só "Eduzz - Negócios Digitais", "Nutror" e "Academia 360"; (c) a descrição do app "Eduzz - Negócios Digitais" não contém "check-in", "credenci", "ingresso" nem "evento". Lojas de aplicativos são fontes de terceiros; registro como indício, não como prova de inexistência.

### 4.6 Formato/conteúdo do QR Code do ingresso — **[NÃO ENCONTRADO]**

**A Eduzz não documenta publicamente o conteúdo nem o formato do QR Code do ingresso.** O que foi verificado:

- Busca por "QR" nas 201 páginas do portal e na OpenAPI: as únicas ocorrências são do QR Code de **Pix** (`data.invoice.payment.pix.qrCode`, "Código do QR Code") no evento `myeduzz.contract_pix_attempted`.
- Nos 16 artigos da categoria de eventos da ajuda, "QR Code" aparece em 4: localizar o ingresso (onde ver o QR), check-in (ler o QR), check-in por dia, e QR Code de **checkout de produtos do pitch** (não é o do ingresso). Nenhum descreve o que o código contém.
- Não há texto oficial dizendo que o QR codifica o `inviteKey`, uma URL, um token assinado ou qualquer outra coisa.

Consequência: **não é possível afirmar que nosso leitor conseguirá validar o QR Code emitido pela Eduzz.** Os identificadores oficialmente utilizáveis para localizar um ingresso da Eduzz são `inviteKey` (código do ingresso), número da fatura e CPF/CNPJ.

---

## 5. Item 4 — Webhooks

### 5.1 Como configurar — **[OFICIAL]**

- **Pelo Console** (https://developers.eduzz.com/docs/webhook/create): menu "Configurações" → "+ Nova configuração" → nome, chave de acesso (secret), "URL para envio dos dados", "Máximo de eventos enviados em paralelo para a URL" (controle deslizante de 1 a 20 na captura de tela oficial) e os eventos desejados. Depois é preciso ativar: "Ao ativar, será enviado um evento teste, para verificar se sua API responde corretamente." (https://developers.eduzz.com/docs/webhook/activate)
- **Pela API:** `POST /webhook/v1/subscription` (corpo: `name`, `url`, `events[].name`, `filters[].metadata` + `values[]`), `PUT /webhook/v1/subscription/:subscriptionId`, `POST /webhook/v1/subscription/:id/status`, `DELETE /webhook/v1/subscription[/:id]`, `GET /webhook/v1/subscription`, `GET /webhook/v1/origin` (catálogo de eventos e metadados), `GET /webhook/v1/secret` ("Retorna a secret de validação de webhooks criados pelo App").
- **Escopo de dados:** "O webhook enviará eventos apenas dos produtos pertencentes a esta conta."
- **Filtros:** cada evento declara metadados filtráveis (ex.: `eventId` nos eventos do Blinket; `productId`, `userId`, `email`, `invoiceId` nos de fatura).

### 5.2 Lista de eventos — **[OFICIAL]**

69 eventos na OpenAPI: 18 `myeduzz.*`, 17 `alpaclass.*`, 17 `nutror.*`, 8 `blinket.*`, 8 `safevideo.*`, 1 `sun.cart_abandonment`, mais o `ping`. Lista completa no apêndice D.1. Os que interessam ao credenciamento:

| Necessidade | Evento oficial | Descrição oficial |
|---|---|---|
| Pagamento aprovado | `myeduzz.invoice_paid` | "Notifica quando o status da fatura muda para paga" |
| Reembolso solicitado | `myeduzz.invoice_waiting_refund` | "Notifica quando o status da fatura muda para aguardando reembolso" |
| Reembolso concluído | `myeduzz.invoice_refunded` | "Notifica quando o status da fatura muda para reembolsada" |
| Chargeback | `myeduzz.invoice_chargeback` | "Notifica quando o status do chargeback da fatura muda" |
| Cancelamento da fatura | `myeduzz.invoice_canceled` | "Notifica quando o status da fatura muda para cancelada" |
| Fatura expirada | `myeduzz.invoice_expired` | "Notifica quando o status da fatura muda para expirada" |
| Ingresso emitido | `blinket.attendance_added` | compra de ingresso ou geração manual |
| Ingresso atribuído/transferido | `blinket.attendance_assigned`, `blinket.attendance_edited` | atribuição e alteração de dados do participante |
| Ingresso cancelado | `blinket.attendance_canceled` | "Notifica quando um ingresso é cancelado" |
| Check-in | `blinket.attendance_checkin` | check-in feito ou desfeito |

**[NÃO ENCONTRADO]** se o reembolso/chargeback de uma fatura dispara automaticamente `blinket.attendance_canceled` para os ingressos dela. Para segurança, assinar os dois grupos (fatura e ingresso).

### 5.3 Estrutura do payload — **[OFICIAL]**

Envelope padrão (https://developers.eduzz.com/docs/webhook):

```json
{
  "id": "z154l2pvk6jltotg0xy86glx",
  "event": "nutror.lesson_started",
  "data": {},
  "sentDate": "2023-08-31T18:34:23.023Z"
}
```

- `id` = id do evento; `event` = nome; `data` = dados; `sentDate` = data do envio.
- Campos de comprador e identificadores dos eventos de fatura e de ingresso: apêndices D.2 a D.6.
- Os eventos `myeduzz.invoice_*` trazem `data.producer.originSecret` ("Token de segurança do webhook") e, em alguns status, `data.postback` ("Url de postback configurada").

### 5.4 Verificação de autenticidade — **[OFICIAL] para o algoritmo; [PARCIAL] para a codificação**

Fonte: https://developers.eduzz.com/docs/webhook/security

- "Quando a Eduzz envia uma mensagem, ela gera uma assinatura com base no conteúdo da mensagem e envia essa assinatura pelo cabeçalho HTTP."
- "O cabeçalho x-signature é gerado usando a seguinte função (disponível em todas as linguagens de programação):" `hmac('sha256', chave_secreta, corpo_da_requisição)`
- "Se o valor resultante dessa função for idêntico ao valor no cabeçalho x-signature, a mensagem recebida é legítima."
- As chaves ficam em "Chaves de acesso" no Console; é possível ter várias ("Você também pode cadastrar quantas chaves desejar.") e definir uma padrão. Para webhooks criados por aplicativo há o endpoint `GET /webhook/v1/secret` ("Retorna a secret de validação de webhooks criados pelo App").

**[PARCIAL]** O texto não diz se a assinatura vem em hexadecimal ou base64, nem se há prefixo. A captura de tela oficial `https://developers.eduzz.com/docs/images/webhook/integrations_signature.png` mostra os cabeçalhos de uma entrega: `user-agent: Eduzz Webhook`, `x-subscription: <id>:<evento>`, `x-delivery-attempt: 1`, `content-type: application/json` e `x-signature` com **64 caracteres hexadecimais minúsculos, sem prefixo** — compatível com HMAC-SHA256 em hexadecimal (conferido: um digest hex tem 64 caracteres; em base64 teria 44). Os cabeçalhos `x-subscription` e `x-delivery-attempt` só aparecem nessa imagem.

**[NÃO ENCONTRADO]** proteção contra repetição (timestamp assinado), lista de IPs de origem e tempo limite de resposta.

### 5.5 Retentativas — **[PARCIAL] (duas fontes oficiais divergem)**

| Regra | Portal de desenvolvedores | Central de ajuda |
|---|---|---|
| Fonte | https://developers.eduzz.com/docs/webhook/backup | https://ajuda.eduzz.com/hc/pt-br/articles/30160348554395-regras-de-ativa%C3%A7%C3%A3o-desativa%C3%A7%C3%A3o-e-backup-de-um-webhook-developer-hub |
| Tentativas iniciais | "Caso uma configuração retorne erro 3 vezes seguidas para um evento, a configuração será marcada como backup." | "tentamos novamente até 3 vezes consecutivas, com intervalo de 1 minuto entre cada tentativa" |
| Com backup ativo | "Serão realizadas tentativas de disparo a cada 1 minuto." "Serão enviadas tentativas de disparo por **2 dias**. Caso a configuração não retorne sucesso durante esses 2 dias de tentativas, a mesma será inativada e os eventos em backup serão apagados." | "Nesse estado, os eventos serão armazenados por até **7 dias**." Após 7 dias sem sucesso, o webhook é desativado e os eventos em backup são excluídos. |
| Sem backup ativo | (não descrito) | "Se o backup não estiver configurado, após as 3 tentativas iniciais sem sucesso, a URL será desativada imediatamente e todos os eventos serão descartados." |
| Ordem | — | "não garantimos a ordem exata de envio dos eventos" após a recuperação |

- O backup é **opcional** e aparece como "Backup de Eventos — BETA" na captura de tela oficial do formulário.
- Há reenvio manual pelo histórico: "você poderá reenviar ou visualizar os detalhes do evento". Portanto **o mesmo evento pode chegar mais de uma vez**.

### 5.6 Requisitos de resposta — **[PARCIAL]**

- Portal: "É importante realizar um teste para garantir que a URL esteja retornando um status HTTP válido (códigos 200 a 299)." e, para o `ping`, "sua aplicação deve retornar um status HTTP 2xx".
- Central de ajuda: fala em "status 200" / "diferente de 200" como critério de sucesso.
- **[NÃO ENCONTRADO]** tempo limite, tamanho máximo do corpo e se o corpo da resposta é interpretado.

Regra prática segura: responder **exatamente 200** em poucos milissegundos, depois de validar a assinatura e persistir o evento; processar de forma assíncrona.

---

## 6. Item 5 — Exportações

### 6.1 Participantes/ingressos (Eduzz Eventos) — **[OFICIAL] que existe; [NÃO ENCONTRADO] para as colunas**

Fonte: https://ajuda.eduzz.com/hc/pt-br/articles/7928213190683-como-fa%C3%A7o-para-gerenciar-os-participantes-do-meu-evento-blinket

- Caminho: MyEduzz → "Eduzz Eventos" → "Detalhes" do evento → aba "Participantes".
- "Exportar: baixa uma lista em PDF ou XLS dos participantes do seu evento;"
- É possível exportar com filtros aplicados e "Por último, escolha entre os dois tipos de exportação e depois clique em "Exportar":" (o artigo não nomeia os dois tipos).
- Filtros da lista: marcadores; "Status: escolha entre Atribuídos, Não Atribuídos e Cancelado;"; tickets; participantes ("Adicionado pelo Participante, Adicionado Manualmente ou Check-in").
- "Ordem de visualização da lista: por nº do ingresso, nome do participante ou do comprador;"

**As colunas do arquivo exportado não são listadas em nenhuma fonte oficial.** Os artigos perderam as capturas de tela (restaram só os ícones de passo), então nem por imagem é possível ler os cabeçalhos. Também não está documentado se "XLS" significa `.xls` (formato antigo) ou `.xlsx`.

### 6.2 Vendas (MyEduzz) — **[OFICIAL] que existe; [NÃO ENCONTRADO] para as colunas**

Fonte: https://ajuda.eduzz.com/hc/pt-br/articles/4402996768283-como-configurar-filtro-de-vendas-myeduzz

- Caminho: "Vendas" > "Minhas Vendas".
- Resultado do filtro traz "o botão de exportar o relatório (simples ou detalhado) para uma planilha externa".
- Filtros: tipo de data (criação, clique, crédito, pagamento, vencimento), período, cliente (CPF/CNPJ, e-mail, nome), produtos, fatura, status da fatura, tipo de pagamento, afiliado, cupom, contratos, UTM.
- A listagem na tela mostra "o número da fatura, nome e e-mail do cliente, nome do produto, nome do afiliado, UTM e o ganho da fatura" — isso descreve a **tela**, não as colunas do arquivo.

Outros relatórios citados, sem colunas: relatórios contextualizados (comissões, reembolsos, motivos de cancelamento, chargebacks) e exportação de leads.

### 6.3 Modelos de importação da própria Eduzz — **[PARCIAL]**

A Eduzz Eventos importa participantes por planilha ".CSV ou .XLSX" e oferece "dois modelos" para download, mas só dentro da plataforma (https://ajuda.eduzz.com/hc/pt-br/articles/4408565955867-como-fa%C3%A7o-para-adicionar-os-participantes-do-meu-evento-blinket). Os modelos não estão publicados na ajuda.

### 6.4 O que usar no auto-mapeamento enquanto não houver arquivo real

Como os cabeçalhos reais não são documentados, **não fixar nomes de coluna "da Eduzz" no código**. O que é oficial e pode alimentar a lista de sinônimos do importador (sem garantia de coincidir com o arquivo):

| Nosso campo | Termos oficiais vistos (interface/ajuda) | Campo equivalente na API oficial |
|---|---|---|
| Código do ingresso | "nº do ingresso", "código do ingresso", "Número do ingresso" | `inviteKey` |
| Nome do participante | "nome do participante" | `name` |
| E-mail do participante | "E-mail do participante" | `email` |
| Documento | "CPF", "CPF/CNPJ", "Documento do participante" | `document` + `documentType` |
| Telefone | "Telefone do participante" | `phone` |
| Tipo de ingresso | "Nome do ingresso", "ticket" | `ticketName` |
| Status | "Atribuídos", "Não Atribuídos", "Cancelado"; "Status do ingresso" | `status`, `statusDescription` |
| Fatura | "número da fatura", "Fatura" | `invoiceId` |
| Comprador | "comprador", "Nome do cliente da fatura" | `invoiceCustomerName`, `invoiceCustomerEmail`, `invoiceCustomerDocument` |
| Check-in | "Check-in", "Data de Checkin" | `checkinDate` |
| Marcadores | "Marcadores" | `tags` |

---

## 7. Item 6 — Legado

| Item | Status | Evidência |
|---|---|---|
| API MyEduzz legada (`https://api2.eduzz.com`, "API MyEduzz Documentation", versão 2.4.001) | **Ativa, com data de desligamento** — **[OFICIAL]** | Aviso no topo da documentação: "⚠️ Descontinuaremos esta API em 11/01/2027!". Autenticação por `email` + `publickey` + `apikey` em `/credential/generate_token` → JWT ("Your JWT Token is valid for 15 minutes, and its renewed automatcly after 10 minutes."). Ainda responde: `curl https://api2.eduzz.com/user/get_me` → `http=401`, `{"success":false,"code":"#0031","details":"Missing Jwt Token",...}`. Tem `/sale/get_sale_list`, `/sale/get_sale/{id}` e `/content/create_ticket`, mas **nenhum** endpoint de participantes ou check-in. |
| Webhook antigo do MyEduzz (tipos "Abandono de Carrinho" e "Fatura") | **Em descontinuação** — **[PARCIAL]** | https://ajuda.eduzz.com/como-migrar-minhas-integra%C3%A7%C3%B5es-para-a-developer-hub- : "O sistema antigo de Webhooks e API Pública do MyEduzz será descontinuado em 30 de abril de 2026." O artigo do webhook antigo (https://ajuda.eduzz.com/hc/pt-br/articles/4403004815643-o-que-%C3%A9-e-como-usar-o-webhook) diz que o acesso depende de solicitação ao suporte e descreve outra política de retentativa ("iremos tentar novamente mais 10 vezes seguidas a cada 2 minutos"). O formato do payload antigo **não** está documentado em nenhuma das fontes. |
| "Entrega customizada" | **Ativa, documentada** — **[PARCIAL]** | https://ajuda.eduzz.com/hc/pt-br/articles/4410578011547-como-cadastrar-a-entrega-de-um-conte%C3%BAdo-customizado : "A entrega customizada permite que, após a compra de um produto na Eduzz, o cliente seja direcionado automaticamente para uma área de membros externa, definida por você." É um tipo de entrega de produto (Produtos → Editar → Entrega → "Outros" → "Customizado" + URL). O artigo menciona "integração via API" sem descrever formato. Não é mecanismo de ingresso. |
| "Postback" | **Sem documentação própria** — **[NÃO ENCONTRADO]** | O termo só aparece como campo de payload (`data.postback`, "Url de postback configurada") em alguns eventos `myeduzz.invoice_*` e como `postbackUrl` no endpoint de carrinho do Sun. Não há guia oficial de "postback" nem lista de campos. |
| Chave de API do MyEduzz (`API KEY`/`PublicKey`) | **Ligada à API legada** — **[OFICIAL]** | https://ajuda.eduzz.com/hc/pt-br/articles/4403004888347-como-integrar-a-eduzz-com-outras-plataformas-via-api (tela `https://orbita.eduzz.com/producer/config-api`). |

Conclusão: **integração nova deve usar somente a Developer Hub** (`api.eduzz.com` + webhooks do Console).

---

## 8. Item 7 — Termos de uso e políticas

### 8.1 Termos de Uso da API — **[OFICIAL]** — https://developers.eduzz.com/termos-uso-api

- A DEVHUB é "uma API – Application Programming Interface (Interface de Programação de Aplicação) aberta ao público em geral e regulamentada por esses termos de uso".
- "3.1. As API podem ser alteradas, substituídas ou indisponibilizadas a qualquer momento, mesmo após o licenciamento, independente de aviso prévio."
- "3.2. A DEVHUB pode ajustar os planos e os valores de consumo a qualquer momento, avisando com 30 (trinta) dias de antecedência, através do e-mail cadastrado." (**[NÃO ENCONTRADO]** tabela de planos ou preços da API.)
- "3.3. Se for detectado algum tipo de abuso da API, como excesso de chamadas, abuso de falhas, exploits de segurança, ataques e outros motivos que podem afetar a segurança e estabilidade da EDUZZ, de seus parceiros e clientes, o Aplicativo poderá ser bloqueado, sem aviso prévio" e o usuário pode ser banido de criar novos aplicativos.
- "3.4. Enquanto a API estiver em estado Beta, problemas e downtimes podem acontecer, assim como mudanças não divulgadas."
- Alterações dos termos são avisadas por e-mail e devem ser aceitas em 30 dias, "sob pena do aplicativo ser desabilitado" (cláusula 1.3).
- Suporte da DEVHUB: e-mail e/ou WhatsApp, segunda a sexta, 9h às 17h (cláusula 7.1). Foro: Sorocaba/SP.

### 8.2 Termos de Uso gerais — **[OFICIAL]** — https://www.eduzz.com/termos

- É vedado "copiar, modificar, reproduzir, distribuir, fazer download, armazenar, transmitir, vender, revender, fazer engenharia reversa ou criar produtos derivados de qualquer conteúdo disponível na PLATAFORMA;" e "violar ou tentar violar quaisquer medidas de segurança da PLATAFORMA". Reforça: **nada de raspagem do painel nem de endpoints privados**; usar só API e webhooks oficiais ou arquivos exportados pelo produtor.
- Regras de reembolso de eventos (impactam invalidação de ingressos): desistência em 7 dias; "Compra próxima do evento: Se a compra for realizada nos 7 dias anteriores ao evento ou menos, a solicitação de reembolso deve ser feita até 48 horas antes do início do evento."

### 8.3 Política de Privacidade — **[OFICIAL]** — https://www.eduzz.com/privacidade

- "6.2. Dados de Cadastro e Dados Adicionais de Compradores, podem ser compartilhados com os produtores para prestação dos serviços especificados em cada produto negociado".
- Em eventos, o produtor aparece como controlador: "Adequar a estrutura de eventos conforme necessidades especiais do Comprador, atividade esta realizada pelo Produtor (Controlador) ou em nome dele;".
- Implicação para nós: os dados de participantes (nome, CPF, e-mail, telefone) chegam ao organizador para prestar o serviço do evento; nosso sistema trata esses dados **em nome do organizador** e deve limitar o uso ao credenciamento, com retenção e acesso controlados (LGPD). Isto é leitura nossa da política, não parecer jurídico.

---

## 9. Inconsistências e armadilhas encontradas nas próprias fontes oficiais

| # | Ponto | Fonte A | Fonte B | Como tratar |
|---|---|---|---|---|
| 1 | Prazo de retentativa com backup | Portal: 2 dias | Ajuda: 7 dias | Assumir o pior caso (2 dias) e ter reconciliação por API |
| 2 | Data de descontinuação do legado | Ajuda: 30/04/2026 | `api2.eduzz.com`: 11/01/2027 (e a API ainda responde em 16/11/2026) | Não usar legado |
| 3 | Critério de sucesso do webhook | Portal: 200 a 299 | Ajuda: 200 | Responder exatamente 200 |
| 4 | Tipo de `inviteKey` | Webhooks: declarado `number` | Exemplos: strings (`"99999999"`); exemplo do check-in: `"2605PTVIPJ"` (alfanumérico) | Tratar como **texto opaco**, nunca como número |
| 5 | Tipo de `document.number` | Webhooks: declarado `number` | Exemplo: `"99999999999"` | Tratar como texto (CPF pode começar com zero) |
| 6 | Status do ingresso | API: `confirmed`, `locked`, `presence_confirmed`, `paid`, `refunded` | Exemplo de webhook: `"canceled"`; filtros da tela: Atribuídos/Não Atribuídos/Cancelado | Guardar o status original como texto e mapear com valor padrão "desconhecido" |
| 7 | Campos "obrigatórios" | OpenAPI marca quase tudo como obrigatório | Exemplos oficiais trazem `null` (`streamUrl`, `reserveTime`, `name` do lote) | Validar com Zod de forma tolerante (`nullable`/`optional`) |
| 8 | Nome do evento no exemplo | `blinket.attendance_assigned` | Exemplo traz `"event": "attendance_assigned"` (sem prefixo) | Normalizar aceitando com e sem prefixo, ou rotear pelo cabeçalho `x-subscription` só se confirmado |
| 9 | Criação de webhook via API | OpenAPI: corpo sem `status`; resposta de exemplo `"status": "disabled"` | Código do nó n8n oficial envia `status: 'active'` na criação | Não depender de campo não documentado; ativar com `POST /webhook/v1/subscription/:id/status` |
| 10 | Escopos trocados | `GET /blinket/v1/attendance-tags/:id/attendance-list` exige `blinket_write`; `POST /blinket/v2/attendance-tags/:id/attendance-list` exige `blinket_read` | — | Pedir os dois escopos se for usar marcadores |
| 11 | Data exibida nos artigos da ajuda | Quase todos mostram "18 de agosto de 2026" | Conteúdo cita prazo já vencido (30/04/2026) | A data parece ser de migração da base de ajuda; não usar como data de redação |

---

## 10. Recomendação de integração em 3 níveis

### (a) O que dá para fazer HOJE, só com importação de planilha

1. **Fluxo:** o organizador exporta a lista de participantes do evento (aba "Participantes" → "Exportar" → XLS) e/ou o relatório de "Minhas Vendas"; o admin importa no nosso sistema.
2. **Importador tolerante:** aceitar `.xlsx` e `.csv` (já previstos) e **também `.xls`**, porque a ajuda diz "XLS" sem esclarecer o formato; se não suportarmos `.xls`, exibir instrução clara de "Salvar como .xlsx".
3. **Mapeamento:** auto-mapeamento por sinônimos (tabela da seção 6.4) + tela de mapeamento manual obrigatória quando faltar campo essencial + salvar o mapeamento como "perfil" reutilizável. Calibrar o perfil "Eduzz" somente depois de receber um arquivo real do organizador.
4. **Campos mínimos por ingresso:** nome, CPF/CNPJ, e-mail, telefone, tipo de ingresso, código do ingresso de origem, número da fatura de origem, status de origem.
5. **Chave de idempotência da importação:** (origem, evento, código do ingresso) quando a planilha trouxer o código; caso contrário (origem, evento, fatura, documento, tipo de ingresso, ordem na fatura). Reimportar deve atualizar, nunca duplicar.
6. **QR Code próprio:** nosso sistema emite o seu QR Code (token nosso, assinado) após o primeiro acesso por CPF/CNPJ. Não dependemos do QR da Eduzz.
7. **Busca manual do credenciador:** por CPF/CNPJ, código do ingresso de origem e número da fatura — os mesmos três critérios da tela oficial de check-in.
8. **Limitações a comunicar ao organizador:** a planilha é uma fotografia; reembolsos, cancelamentos e transferências feitos depois não chegam. Mitigação: reimportar pouco antes da abertura dos portões e mostrar "última importação em …". Ingressos com status de cancelado/reembolsado na planilha entram bloqueados.

### (b) O que dá para automatizar com APIs e webhooks oficiais confirmados

Pré-requisito: o organizador (dono dos eventos na Eduzz) cria um aplicativo em `console.eduzz.com` e nos fornece `client_id`/`client_secret`, ou autoriza nosso aplicativo por OAuth2.

1. **Autenticação:** `client_credentials` quando houver um único organizador dono do aplicativo; *authorization code* se o sistema atender vários produtores. Guardar segredos cifrados; lembrar que só existe um token ativo por vez (não gerar token em paralelo em vários processos).
2. **Escopos:** `blinket_read` (eventos e participantes), `webhook_read` + `webhook_write` (assinaturas via API); opcionais: `blinket_write` (devolver check-in), `myeduzz_sales_read` (conciliar pagamentos).
3. **Carga inicial e reconciliação:** `GET /blinket/v1/events` → `GET /blinket/v1/attendance-list/by-event/:id` paginado; incremental com `modifiedAtGte`. Fila com limite de 30 requisições/minuto e recuo em erro.
4. **Tempo quase real:** assinar `blinket.attendance_added`, `_assigned`, `_edited`, `_canceled`, `_checkin` (filtrando por `eventId`) e `myeduzz.invoice_refunded`, `_chargeback`, `_canceled`, `_waiting_refund`.
5. **Receptor de webhook:** ler o corpo **bruto**; calcular HMAC-SHA256 com a secret; comparar em tempo constante com `x-signature`; rejeitar se inválido; gravar o evento com `id` único (idempotência); responder 200 imediatamente; processar em segundo plano; tolerar duplicatas e fora de ordem (usar `modifiedAt`/`sentDate`); tratar `event = "ping"` respondendo 200.
6. **Modelo de dados sugerido:** `origem = 'eduzz'`, `origem_evento_id` (uuid do evento), `origem_participante_id` (`participant.id`, "Id único deste ingresso"), `origem_codigo_ingresso` (`inviteKey`, texto), `origem_fatura_id` (`invoiceId`), `origem_status` (texto original), `origem_atualizado_em`. Índice único em (`origem`, `origem_participante_id`).
7. **Bloqueio automático:** ingresso com status `refunded`/cancelado, ou fatura reembolsada/chargeback, fica inválido para check-in no nosso sistema.
8. **Devolver o check-in à Eduzz (opcional):** `PUT /blinket/v1/attendance-list/check-in` com o `inviteKey`, em fila assíncrona, **depois** da validação transacional local. Em eventos de vários dias, informar `day`.
9. **Testes sem sandbox:** usar "Testar eventos selecionados"/`POST /webhook/v1/subscription/sample` contra uma URL de desenvolvimento e um evento de teste criado pelo organizador.

### (c) O que NÃO é possível afirmar ou fazer sem confirmação da Eduzz

1. **Ler/validar o QR Code emitido pela Eduzz** — formato não documentado. No máximo, como tentativa sem garantia: se o texto lido não for um QR nosso, procurar correspondência exata com o código de ingresso de origem importado. Não prometer ao cliente.
2. **Nomes das colunas** dos arquivos exportados (participantes e vendas) e se "XLS" é `.xls` ou `.xlsx`.
3. **Sandbox/homologação** oficial.
4. **Comportamento ao exceder o limite de taxa** e escopo do limite.
5. **Validade e renovação do access token** OAuth.
6. **Codificação da assinatura** do webhook em texto oficial (hex é inferência de captura de tela) e **tempo limite** de resposta.
7. **Resposta do endpoint de check-in para ingresso já validado.**
8. **Unicidade do `inviteKey`** (global ou por evento) e seu formato.
9. **Se reembolso/chargeback cancela automaticamente os ingressos** e dispara `blinket.attendance_canceled`.
10. **Relação entre `items[].productId` da fatura e `lots[].eduzzProductId`/`batch.contentId`** do evento (parece ser o mesmo identificador, mas não está escrito).
11. **Quais escopos são "restritos"** e como é a moderação do aplicativo.
12. **Planos/preços** de consumo da API citados nos termos.
13. **Compradores com CNPJ como participantes:** o tipo de documento do participante só admite `cpf` e `passport`; CNPJ só é citado para comprador e para a busca manual.

---

## 11. Perguntas objetivas para enviar à Eduzz (suporte DevHub/Discord)

1. Qual é o conteúdo do QR Code do ingresso do Eduzz Eventos? Ele equivale ao `inviteKey`? É permitido que sistemas de terceiros o leiam para credenciamento?
2. Quais são as colunas dos dois tipos de exportação da lista de participantes e do relatório de vendas (simples e detalhado)? O arquivo é `.xls` ou `.xlsx`?
3. Existe ambiente de sandbox/homologação para a API e para o Eduzz Eventos?
4. Qual a validade do access token e como renová-lo? O que a API retorna ao exceder o limite de taxa?
5. O `x-signature` é hexadecimal do HMAC-SHA256 do corpo bruto? Qual o tempo limite de resposta do webhook? O backup dura 2 ou 7 dias?
6. `PUT /blinket/v1/attendance-list/check-in` é idempotente? O que retorna se o ingresso já tiver check-in no dia?
7. Reembolso/chargeback da fatura dispara `blinket.attendance_canceled`? O status do participante muda para `refunded`?
8. O `inviteKey` é único globalmente? Pode ser alfanumérico?

---

## 12. Fontes oficiais consultadas (todas acessadas em 16/11/2026)

Portal de desenvolvedores:

- https://developers.eduzz.com/ · https://developers.eduzz.com/sitemap.xml · https://developers.eduzz.com/api/openapi · https://developers.eduzz.com/swagger · https://developers.eduzz.com/api-status · https://developers.eduzz.com/termos-uso-api
- https://developers.eduzz.com/docs/api · /docs/api/create-app · /docs/api/personal-token · /docs/api/user-token · /docs/api/app-token · /docs/api/response
- https://developers.eduzz.com/docs/webhook · /docs/webhook/create · /docs/webhook/backup · /docs/webhook/activate · /docs/webhook/history · /docs/webhook/security · /docs/webhook/ping
- https://developers.eduzz.com/docs/integrations · /docs/integrations/n8n · /docs/integrations/zapier · /docs/integrations/mcp
- https://developers.eduzz.com/reference/auth/get-oauth-authorize · https://developers.eduzz.com/reference/auth/post-oauth-token
- Páginas de referência de API e de webhook: ver colunas "Página de referência" dos apêndices A e D.
- Imagens oficiais: https://developers.eduzz.com/docs/images/webhook/integrations_signature.png · https://developers.eduzz.com/docs/images/webhook/form-beta-backup.png · https://developers.eduzz.com/docs/images/webhook/form-new-filled.png · https://developers.eduzz.com/docs/images/webhook/secret.png

API e contas:

- https://api.eduzz.com/ (mensagem de boas-vindas) · https://accounts.eduzz.com/oauth/authorize · https://accounts-api.eduzz.com/oauth/token · https://console.eduzz.com/ · https://mcp.eduzz.com/mcp
- Legado: https://api2.eduzz.com/

Central de ajuda:

- https://ajuda.eduzz.com/ · https://ajuda.eduzz.com/sitemap.xml · https://ajuda.eduzz.com/vendi-pela-eduzz · https://ajuda.eduzz.com/comprei-pela-eduzz · https://ajuda.eduzz.com/integra%C3%A7%C3%A3o-para-desenvolvedores
- Eventos: https://ajuda.eduzz.com/hc/pt-br/articles/1260807646429-como-funciona-a-plataforma-blinket · https://ajuda.eduzz.com/hc/pt-br/articles/39074018220955-como-gerenciar-credenciadores-e-realizar-check-ins-no-seu-evento-blinket · https://ajuda.eduzz.com/como-funciona-o-check-in-por-dia-em-eventos-com-m%C3%BAltiplos-dias · https://ajuda.eduzz.com/hc/pt-br/articles/7928213190683-como-fa%C3%A7o-para-gerenciar-os-participantes-do-meu-evento-blinket · https://ajuda.eduzz.com/hc/pt-br/articles/4408565955867-como-fa%C3%A7o-para-adicionar-os-participantes-do-meu-evento-blinket · https://ajuda.eduzz.com/hc/pt-br/articles/4408673514651-como-localizar-o-ingresso-do-evento-que-adquiri-blinket · https://ajuda.eduzz.com/hc/pt-br/articles/4403015079835-como-transferir-meu-ingresso-para-algu%C3%A9m-blinket · https://ajuda.eduzz.com/hc/pt-br/articles/7762902582299-como-funciona-a-transfer%C3%AAncia-de-ingresso-durante-a-compra-blinket · https://ajuda.eduzz.com/hc/pt-br/articles/9161993318427-como-corrigir-os-dados-de-um-ingresso-j%C3%A1-atribu%C3%ADdo-blinket · https://ajuda.eduzz.com/hc/pt-br/articles/9617692092699-como-funciona-o-painel-de-eventos-da-blinket · https://ajuda.eduzz.com/hc/pt-br/articles/4402880379163-como-cadastrar-um-evento-na-blinket · https://ajuda.eduzz.com/hc/pt-br/articles/41655936648347-como-vincular-produtos-do-pitch-ao-evento-e-gerar-qr-code-na-blinket · https://ajuda.eduzz.com/como-remover-um-participante-com-ingresso-gratuito-meu-evento · https://ajuda.eduzz.com/hc/pt-br/articles/11225865982619-como-configurar-o-controle-de-acesso-blinket
- Developer Hub e webhooks: https://ajuda.eduzz.com/hc/pt-br/articles/26660960920347-como-criar-um-aplicativo-na-developer-hub · https://ajuda.eduzz.com/hc/pt-br/articles/30130496111771-como-funciona-o-processo-de-autentica%C3%A7%C3%A3o-com-a-api-developer-hub-da-eduzz · https://ajuda.eduzz.com/hc/pt-br/articles/30160348554395-regras-de-ativa%C3%A7%C3%A3o-desativa%C3%A7%C3%A3o-e-backup-de-um-webhook-developer-hub · https://ajuda.eduzz.com/hc/pt-br/articles/19354660157083-o-que-%C3%A9-o-webhook-global · https://ajuda.eduzz.com/hc/pt-br/articles/19433191525403-como-funciona-o-hist%C3%B3rico-de-envio-e-chaves-de-acesso-no-webhook-global · https://ajuda.eduzz.com/hc/pt-br/articles/19376467213851-como-funciona-a-lista-de-configura%C3%A7%C3%B5es-no-webhook-global · https://ajuda.eduzz.com/como-migrar-minhas-integra%C3%A7%C3%B5es-para-a-developer-hub-
- Legado e entregas: https://ajuda.eduzz.com/hc/pt-br/articles/4403004815643-o-que-%C3%A9-e-como-usar-o-webhook · https://ajuda.eduzz.com/hc/pt-br/articles/4403004888347-como-integrar-a-eduzz-com-outras-plataformas-via-api · https://ajuda.eduzz.com/hc/pt-br/articles/4410578011547-como-cadastrar-a-entrega-de-um-conte%C3%BAdo-customizado
- Relatórios: https://ajuda.eduzz.com/hc/pt-br/articles/4402996768283-como-configurar-filtro-de-vendas-myeduzz · https://ajuda.eduzz.com/hc/pt-br/articles/4402912553115-como-acesso-o-relat%C3%B3rio-das-minhas-vendas-myeduzz · https://ajuda.eduzz.com/hc/pt-br/articles/4409519601819-como-gerar-um-relat%C3%B3rio-contextualizado-myeduzz · https://ajuda.eduzz.com/hc/pt-br/articles/8777803431835-como-localizar-e-exportar-os-meus-leads-myeduzz · https://ajuda.eduzz.com/hc/pt-br/articles/38496987941275-quais-status-de-fatura-minha-venda-pode-ter-myeduzz · https://ajuda.eduzz.com/como-integrar-a-eduzz-com-o-google-sheets-pela-pluga

Site institucional:

- https://www.eduzz.com/produtos/eventos (destino de https://blinket.com.br/) · https://www.eduzz.com/legal · https://www.eduzz.com/termos · https://www.eduzz.com/privacidade · https://store.eduzz.com/ · https://suporte.eduzz.com/ (→ https://support-hub.eduzz.com/)

Pacote oficial: `@eduzz/n8n-nodes-eduzz` no registro npm (repositório `github.com/eduzz/n8n-nodes-eduzz`).

Fontes **não oficiais** usadas só como pista ou indício: resultados de busca de agregadores de API (apontaram para `developers.eduzz.com`); página do aplicativo Eduzz no Zapier (lista gatilhos como "Blinket - Novo Participante"); Google Play e App Store (ausência de app de check-in).

## 13. Comandos executados e resultados (evidência reproduzível)

| # | Comando (resumido) | Resultado |
|---|---|---|
| 1 | `curl https://api.eduzz.com/` | `{ "message": "Bem vindo à API da Eduzz", "documentation": "Acesse nossa documentação em https://developers.eduzz.com" }` |
| 2 | `curl https://developers.eduzz.com/sitemap.xml` + contagem de `<loc>` | 201 URLs; 201 páginas baixadas com HTTP 200 |
| 3 | `curl https://developers.eduzz.com/api/openapi` | HTTP 200, `application/json`, 814.722 bytes, `openapi 3.2.0`, `Eduzz Public API` versão `2.0.0` |
| 4 | Script de análise da OpenAPI | 95 caminhos, 113 operações, 69 webhooks (myeduzz 18, alpaclass 17, nutror 17, blinket 8, safevideo 8, sun 1) |
| 5 | `grep "Rate limit:"` nas 113 páginas de endpoint | 21 × "30 requests/minute", 26 × "200 requests/minute", 66 sem limite exibido |
| 6 | `curl https://api.eduzz.com/webhook/v1/origin` e `curl https://api.eduzz.com/blinket/v1/events` (sem credencial) | ambos `http=401`; no primeiro: `WWW-Authenticate: Bearer` e `{"error_description":"The access token is missing","error":"invalid_request"}` |
| 7 | `curl -I -L https://blinket.com.br/` | `302 → https://www.eduzz.com:443/produtos/blinket` → `301 → /produtos/eventos` → `200` |
| 8 | `curl https://api2.eduzz.com/` + `grep` | "Descontinuaremos esta API em 11/01/2027" (1 ocorrência) |
| 9 | `curl https://api2.eduzz.com/user/get_me` (sem credencial) | `http=401`, `{"success":false,"code":"#0031","details":"Missing Jwt Token",...}` |
| 10 | `npm view @eduzz/n8n-nodes-eduzz version homepage` | `2.0.5`, `https://developers.eduzz.com` |
| 11 | `grep -i "qr"` no portal e na OpenAPI | só `pix.qrCode`/`base64Code` do evento `myeduzz.contract_pix_attempted` |
| 12 | `grep -i "qr"` nos 16 artigos de eventos da ajuda | 4 artigos mencionam QR Code; nenhum descreve o conteúdo |
| 13 | Página de desenvolvedor "Eduzz" no Google Play | 3 apps: `com.eduzzmobile.mobile`, `br.com.nutror.app`, `com.alpaclass.app.academia360` |
| 14 | `curl "https://itunes.apple.com/search?term=eduzz&country=br&entity=software"` | vendedor "Eduzz Ensino a Distancia Ltda": "Eduzz - Negócios Digitais", "Nutror", "Academia 360" |
| 15 | Node: comprimento de HMAC-SHA256 em hex e base64 | hex = 64 caracteres; base64 = 44; a assinatura da captura oficial tem 64 caracteres hexadecimais |
| 16 | Script de conferência de citações | 82 citações de páginas + 39 da OpenAPI: 0 falhas |

---

## 14. Artefatos locais desta pesquisa (rascunho; podem ser apagados)

| Conteúdo | Caminho |
|---|---|
| Especificação OpenAPI oficial baixada | `(artefato local da pesquisa, não versionado)` |
| 201 páginas do portal (HTML e texto) | `(artefato local da pesquisa, não versionado)` e `(artefato local da pesquisa, não versionado)` |
| 56 artigos da central de ajuda (HTML e texto) | `(artefato local da pesquisa, não versionado)` e `(artefato local da pesquisa, não versionado)` |
| Documentação da API legada (texto) | `(artefato local da pesquisa, não versionado)` |
| Termos e política (texto) | `(artefato local da pesquisa, não versionado)` e `(artefato local da pesquisa, não versionado)` |
| Capturas de tela oficiais baixadas | `(artefato local da pesquisa, não versionado)` |
| Scripts de extração, análise e conferência de citações | `(artefato local da pesquisa, não versionado)` |

Nenhum container, rede, volume ou porta foi criado para esta pesquisa. Nada foi escrito no diretório do projeto além dos registros de progresso.

---

## Apêndice A — Endpoints oficiais relevantes (extraídos da especificação OpenAPI oficial)

Fonte: https://developers.eduzz.com/api/openapi (OpenAPI 3.2.0, título "Eduzz Public API", versão 2.0.0, servidor https://api.eduzz.com). Coluna "Limite" vem das páginas renderizadas em https://developers.eduzz.com/reference/api/... (campo "Rate limit").

### A.1 Blinket (Eduzz Eventos)

| Método | Caminho | Escopos exigidos | Limite | Resumo oficial | Página de referência |
|---|---|---|---|---|---|
| GET | `/blinket/v1/events/:id` | `blinket_read` | 30 requests/minute | Detalhes do evento | https://developers.eduzz.com/reference/api/get-blinket-v1-events-id |
| GET | `/blinket/v1/events` | `blinket_read` | 30 requests/minute | Uma lista completa dos seus eventos | https://developers.eduzz.com/reference/api/get-blinket-v1-events |
| PUT | `/blinket/v1/attendance-tags/:id` | `blinket_write` | 30 requests/minute | Altera um marcador existente | https://developers.eduzz.com/reference/api/put-blinket-v1-attendance-tags-id |
| DELETE | `/blinket/v1/attendance-tags/:id` | `blinket_write` | 30 requests/minute | Remove um marcador e o desvincula de todos os participantes que o possuem | https://developers.eduzz.com/reference/api/delete-blinket-v1-attendance-tags-id |
| POST | `/blinket/v1/attendance-tags` | `blinket_write` | 30 requests/minute | Cria um novo marcador que poderá ser usado em diferentes eventos | https://developers.eduzz.com/reference/api/post-blinket-v1-attendance-tags |
| GET | `/blinket/v1/attendance-tags` | `blinket_read` | 30 requests/minute | Obtém uma lista de todos os marcadores cadastrados | https://developers.eduzz.com/reference/api/get-blinket-v1-attendance-tags |
| DELETE | `/blinket/v1/attendance-tags/:id/attendance-list` | `blinket_write` | 30 requests/minute | Remove um marcador de um ou mais participantes | https://developers.eduzz.com/reference/api/delete-blinket-v1-attendance-tags-id-attendance-list |
| GET | `/blinket/v1/attendance-tags/:id/attendance-list` | `blinket_write` | 30 requests/minute | Obtém todos os ids de participantes vinculados a um marcador | https://developers.eduzz.com/reference/api/get-blinket-v1-attendance-tags-id-attendance-list |
| POST | `/blinket/v2/attendance-tags/:id/attendance-list` | `blinket_read` | 30 requests/minute | Atribui um marcador a um ou mais participantes | https://developers.eduzz.com/reference/api/post-blinket-v2-attendance-tags-id-attendance-list |
| POST | `/blinket/v1/attendance-list/add-manually` | `blinket_read`, `blinket_write` | 30 requests/minute | Adicionar participante | https://developers.eduzz.com/reference/api/post-blinket-v1-attendance-list-add-manually |
| PUT | `/blinket/v1/attendance-list/update-by-invitekey/:id` | `blinket_read`, `blinket_write` | 30 requests/minute | Modifica os dados de titularidade do ingresso, como Nome, E-mail, Telefone e Documento | https://developers.eduzz.com/reference/api/put-blinket-v1-attendance-list-update-by-invitekey-id |
| PUT | `/blinket/v1/attendance-list/check-in` | `blinket_write` | 30 requests/minute | Alterar check-in | https://developers.eduzz.com/reference/api/put-blinket-v1-attendance-list-check-in |
| GET | `/blinket/v1/attendance-list/by-event/:id` | `blinket_read` | 30 requests/minute | Lista os participantes do evento | https://developers.eduzz.com/reference/api/get-blinket-v1-attendance-list-by-event-id |
| POST | `/blinket/v1/attendance-list/resend-ticket-email` | `blinket_write` | 30 requests/minute | Reenviar ingresso por e-mail | https://developers.eduzz.com/reference/api/post-blinket-v1-attendance-list-resend-ticket-email |

### A.2 MyEduzz — vendas e clientes

| Método | Caminho | Escopos exigidos | Limite | Resumo oficial | Página de referência |
|---|---|---|---|---|---|
| GET | `/myeduzz/v1/customers/:email` | `myeduzz_customers_read` | 30 requests/minute | Obtém detalhes de um comprador | https://developers.eduzz.com/reference/api/get-myeduzz-v1-customers-email |
| GET | `/myeduzz/v1/customers` | `myeduzz_customers_read` | 30 requests/minute | Listagem de todos os compradores com base nos filtros fornecidos. | https://developers.eduzz.com/reference/api/get-myeduzz-v1-customers |
| GET | `/myeduzz/v1/sales/:id` | `myeduzz_sales_read` | 30 requests/minute | Obtém detalhes de uma venda específica | https://developers.eduzz.com/reference/api/get-myeduzz-v1-sales-id |
| GET | `/myeduzz/v1/sales` | `myeduzz_sales_read` | 30 requests/minute | Obtém uma lista detalhada de vendas com base nos filtros fornecidos | https://developers.eduzz.com/reference/api/get-myeduzz-v1-sales |
| GET | `/myeduzz/v1/sales/chargebacks` | `myeduzz_sales_read` | 30 requests/minute | Obtém uma lista detalhada de chargebacks com base nos filtros fornecidos | https://developers.eduzz.com/reference/api/get-myeduzz-v1-sales-chargebacks |
| GET | `/myeduzz/v1/sales/summary` | `myeduzz_sales_read` | 30 requests/minute | Retorna um relatório sumarizado com o total realizado em vendas com base nos filtros fornecidos. | https://developers.eduzz.com/reference/api/get-myeduzz-v1-sales-summary |

### A.3 Webhook (configuração via API)

| Método | Caminho | Escopos exigidos | Limite | Resumo oficial | Página de referência |
|---|---|---|---|---|---|
| PUT | `/webhook/v1/subscription/:subscriptionId` | `webhook_write` | (não exibido) | Alterar uma configuração (url que receberá os eventos) de webhook | https://developers.eduzz.com/reference/api/put-webhook-v1-subscription-subscriptionId |
| POST | `/webhook/v1/subscription` | `webhook_write` | (não exibido) | Criar uma configuração (url que receberá os eventos) de webhook | https://developers.eduzz.com/reference/api/post-webhook-v1-subscription |
| DELETE | `/webhook/v1/subscription` | `webhook_write` | (não exibido) | Deleta uma inscrição de WebHook por URL | https://developers.eduzz.com/reference/api/delete-webhook-v1-subscription |
| GET | `/webhook/v1/subscription` | `webhook_read` | (não exibido) | Lista Inscrições de Webhook | https://developers.eduzz.com/reference/api/get-webhook-v1-subscription |
| DELETE | `/webhook/v1/subscription/:id` | `webhook_write` | (não exibido) | Deleta uma inscrição de WebHook por ID | https://developers.eduzz.com/reference/api/delete-webhook-v1-subscription-id |
| POST | `/webhook/v1/subscription/:id/status` | `webhook_write` | (não exibido) | Habilita ou desabilita uma inscrição de webhook | https://developers.eduzz.com/reference/api/post-webhook-v1-subscription-id-status |
| POST | `/webhook/v1/subscription/sample` | `webhook_read` | (não exibido) | Requisita o envio do teste de um WebHook | https://developers.eduzz.com/reference/api/post-webhook-v1-subscription-sample |
| GET | `/webhook/v1/origin/sample/:event` | (nenhum listado) | (não exibido) | Lista de exemplos dos eventos de webhooks disponíveis em cada origem | https://developers.eduzz.com/reference/api/get-webhook-v1-origin-sample-event |
| GET | `/webhook/v1/origin` | (nenhum listado) | (não exibido) | Listar origens de webhook | https://developers.eduzz.com/reference/api/get-webhook-v1-origin |
| GET | `/webhook/v1/secret` | `webhook_read` | (não exibido) | Retorna a secret de validação de webhooks criados pelo App | https://developers.eduzz.com/reference/api/get-webhook-v1-secret |

### A.4 Accounts

| Método | Caminho | Escopos exigidos | Limite | Resumo oficial | Página de referência |
|---|---|---|---|---|---|
| GET | `/accounts/v1/me` | `none` | (não exibido) | Retorna dados do usuário logado. | https://developers.eduzz.com/reference/api/get-accounts-v1-me |

## Apêndice B — Participantes do evento (Blinket)

### B.1 `GET /blinket/v1/attendance-list/by-event/:id` — parâmetros

| Parâmetro | Em | Obrig. | Tipo | Descrição oficial |
|---|---|---|---|---|
| `id` | path | sim | string | Id do evento |
| `id` | query | não | string (uuid) | Id do evento |
| `page` | query | não | number | Página atual |
| `itemsPerPage` | query | não | number | Número de itens por página |
| `search` | query | não | string | Termo de busca |
| `order` | query | não | string | Ordenação dos resultados (ascendente ou descendente) — enum: `asc`, `desc` |
| `tickets` | query | não | string (uuid) | Filtra por ID de ingressos |
| `tags` | query | não | string (uuid) | Filtra por ID de tags |
| `attendanceSituation` | query | não | string | Filtra por situação de presença |
| `status` | query | não | string | Filtra por status do participante |
| `modifiedAtGte` | query | não | string (date-time) | Filtra por data de modificação, filtrando os participantes que foram modificados após este timestamp |
| `modifiedAtLte` | query | não | string (date-time) | Filtra por data de modificação, filtrando os participantes que foram modificados antes este timestamp |

### B.2 `GET /blinket/v1/attendance-list/by-event/:id` — campos da resposta (200)

| Campo | Tipo | Obrig. | Descrição oficial |
|---|---|---|---|
| `pages` | number | sim | Número de páginas |
| `page` | number | sim | Página atual |
| `itemsPerPage` | number | sim | Número máximo de itens por página |
| `totalItems` | number | sim | Número total de items |
| `items` | array | sim | Participantes do evento |
| `items[].id` | string (uuid) | sim | Id do participante |
| `items[].name` | string | sim | Nome do participante |
| `items[].email` | string | sim | Email do participante |
| `items[].document` | string | sim | Documento do participante |
| `items[].documentType` | string | sim | Tipo de documento do participante — enum: `cpf`, `passport` |
| `items[].phone` | string | sim | Telefone do participante |
| `items[].inviteKey` | string | sim | Chave do ingresso do participante |
| `items[].status` | string | sim | Status do ingresso — enum: `confirmed`, `locked`, `presence_confirmed`, `paid`, `refunded` |
| `items[].ticketId` | string (uuid) | sim | Id do ingresso |
| `items[].ticketName` | string | sim | Nome do ingresso |
| `items[].checkinDate` | string (date-time) | sim | Data de Checkin |
| `items[].manuallyCreated` | boolean | sim | Participante criado manualmente |
| `items[].fromSqueeze` | boolean | sim | Indica se participante veio da página de live |
| `items[].eduzzId` | string | sim | Id do participante na plataforma Eduzz |
| `items[].firstEduzzId` | string | sim | Primeiro id da Eduzz vinculado ao participante |
| `items[].invoiceId` | string | sim | Id da fatura vinculada ao participante |
| `items[].eventId` | string (uuid) | sim | Id do evento |
| `items[].createdAt` | string (date-time) | sim | Data de criação do participante |
| `items[].modifiedAt` | string (date-time) | sim | Data da última modificação do participante |
| `items[].invoiceCustomerName` | string | sim | Nome do cliente da fatura |
| `items[].invoiceCustomerEmail` | string | sim | Email do cliente da fatura |
| `items[].invoiceCustomerEduzzId` | string | sim | Id da Eduzz do cliente da fatura |
| `items[].invoiceCustomerDocument` | string | sim | Documento do cliente da fatura |
| `items[].invoiceCreatedAt` | string | sim | Data de criação da fatura |
| `items[].invoicePaidAt` | string | sim | Data de pagamento da fatura |
| `items[].invoiceAmount` | number | sim | Valor da fatura |
| `items[].customFields` | object | sim | Campos customizados do participante (chave-valor dinâmico) |
| `items[].statusDescription` | string | sim | Descrição do estado do ingresso |
| `items[].tags` | array | sim | Tags atribuídas ao participante |

### B.3 `PUT /blinket/v1/attendance-list/check-in` — corpo da requisição

| Campo | Tipo | Obrig. | Descrição oficial |
|---|---|---|---|
| `checkin` | boolean | não | Passe `true` para fazer check-in, e `false` para desfazer o check-in |
| `day` | string | não | Dia em que o check-in será feito ou desfeito, no formato AAAA-MM-DD. Ao fazer o check-in, quando não informado, o dia atual é utilizado. Ao desfazer, quando não informado, é desfeito o check-in ativo mais recente do participante |
| `attendances` | array | sim | Participantes que terão o check-in feito ou desfeito |
| `attendances[].inviteKey` | string | sim | Número do ingresso do participante que está fazendo/desfazendo o check-in |

Códigos de status exibidos na página de referência: 204 (Success), 400 ("O dia informado não é um dia do evento"), 404 ("Ingresso não encontrado ou não existe").

### B.4 `POST /blinket/v1/attendance-list/add-manually` — corpo e resposta (201)

| Campo | Tipo | Obrig. | Descrição oficial |
|---|---|---|---|
| `eventId` | string (uuid) | sim | Id do evento |
| `ticketId` | string (uuid) | sim | Id do ingresso |
| `name` | string | sim | Nome do participante |
| `document` | string | sim | Documento do participante |
| `documentType` | string | sim | Tipo de documento do participante — enum: `cpf`, `passport` |
| `email` | string | sim | E-mail do participante |
| `phone` | string | sim | Telefone do participante |
| `useStock` | boolean | sim | Debitar ingresso da quantidade em estoque |

| Campo | Tipo | Obrig. | Descrição oficial |
|---|---|---|---|
| `id` | string (uuid) | sim | Id do participante no evento |
| `inviteKey` | string | sim | Id do ingresso |
| `name` | string | sim | Nome do participante |
| `document` | string | sim | Documento do participante |
| `documentType` | string | sim | Tipo de documento do participante — enum: `cpf`, `passport` |
| `phoneNumber` | string | sim | Telefone do participante |
| `email` | string | sim | E-mail do participante |
| `status` | string | sim | Status do ingresso |
| `manuallyCreated` | boolean | sim | Ingresso foi criado manualmente |
| `modifiedAt` | string (date-time) | sim | Data da última modificação do participante |
| `eduzzId` | string | sim | Id do participante na plataforma Eduzz |
| `invoiceId` | string | sim | Id da fatura vinculada ao participante |

### B.5 `GET /blinket/v1/events/:id` — campos de ingressos e lotes do evento

| Campo | Tipo | Obrig. | Descrição oficial |
|---|---|---|---|
| `id` | string (uuid) | sim | Id do evento |
| `type` | string | sim | Tipo do evento — enum: `presential`, `online`, `live` |
| `title` | string | sim | Nome do evento |
| `startAt` | string (date-time) | sim | Data de início do evento |
| `endAt` | string (date-time) | sim | Data do final do evento |
| `tickets` | array | sim | Ingressos do evento |
| `tickets[].id` | string (uuid) | sim | Id do ingresso |
| `tickets[].eventId` | string (uuid) | sim | Id do evento |
| `tickets[].name` | string | sim | Nome do ingresso |
| `tickets[].isPaid` | boolean | sim | Ingresso é pago |
| `tickets[].showOnPage` | boolean | sim | Ingresso é mostrado |
| `tickets[].buyLimit` | boolean | sim | Ingresso tem limite de compra por usuário |
| `tickets[].buyMinimum` | number | sim | Limite mínimo de compra de ingresso por usuário |
| `tickets[].isUnlimited` | boolean | sim | Ingresso tem quantidade ilimitada |
| `tickets[].isActive` | boolean | sim | Ingresso está ativo |
| `tickets[].createdAt` | string (date-time) | sim | Data de criação do ingresso |
| `tickets[].modifiedAt` | string (date-time) | sim | Data da última modificação do ingresso |
| `tickets[].lots` | array | sim | Lotes do ingresso |
| `tickets[].lots[].id` | string (uuid) | sim | Id do lote |
| `tickets[].lots[].ticketId` | string (uuid) | sim | Id do ingresso |
| `tickets[].lots[].name` | string | sim | Nome do lote |
| `tickets[].lots[].quantity` | number | sim | Quantidade de ingressos do lote |
| `tickets[].lots[].value` | number | sim | Valor do ingresso do lote |
| `tickets[].lots[].isActive` | boolean | sim | Lote está ativo |
| `tickets[].lots[].startSaleAt` | string (date-time) | sim | Data de início das vendas do lote |
| `tickets[].lots[].endSaleAt` | string (date-time) | sim | Data final das vendas do lote |
| `tickets[].lots[].createdAt` | string (date-time) | sim | Data de criação do lote |
| `tickets[].lots[].modifiedAt` | string (date-time) | sim | Data da última modificação do lote |
| `tickets[].lots[].eduzzProductId` | number | sim | Id do lote na Eduzz |

## Apêndice C — Vendas (MyEduzz)

### C.1 `GET /myeduzz/v1/sales` — parâmetros

| Parâmetro | Em | Obrig. | Tipo | Descrição oficial |
|---|---|---|---|---|
| `page` | query | não | number | Página atual |
| `itemsPerPage` | query | não | number | Número de itens por página |
| `startDate` | query | sim | string (date-time) | Data de início das vendas |
| `endDate` | query | sim | string (date-time) | Data de término das vendas |
| `referenceDate` | query | não | string | Campo de data de referência para consultar as vendas — enum: `dueDate`, `paidAt`, `createdAt`, `updatedAt` |
| `contractId` | query | não | number | Id do contrato |
| `status` | query | não | string | Status da venda — enum: `open`, `processing`, `paid`, `canceled`, `waitingRefund`, `refunded`, `duplicated`, `expired`, `recovering`, `waitingPayment`, `scheduled`, `negotiated` |
| `productId` | query | não | number | Id do produto |
| `affiliateId` | query | não | number | Id do afiliado |
| `buyerEmail` | query | não | string | Email do comprador |
| `buyerDocument` | query | não | string | CPF ou CNPJ do comprador |

### C.2 `GET /myeduzz/v1/sales` — identificadores, status, produto, reembolso e comprador (resposta 200)

| Campo | Tipo | Obrig. | Descrição oficial |
|---|---|---|---|
| `pages` | number | sim | Número de páginas |
| `page` | number | sim | Página atual |
| `itemsPerPage` | number | sim | Número máximo de itens por página |
| `totalItems` | number | sim | Número total de items |
| `items[].id` | string | sim | Id da venda |
| `items[].contractId` | string | sim | Id do contrato da venda (nullable) |
| `items[].status` | string | sim | Status da venda — enum: `open`, `processing`, `paid`, `canceled`, `waitingRefund`, `refunded`, `duplicated`, `expired`, `recovering`, `waitingPayment`, `scheduled`, `negotiated` |
| `items[].total` | object | sim | Total da venda |
| `items[].total.currency` | string | sim | Moeda |
| `items[].total.value` | number | sim | Valor |
| `items[].paidAt` | string (date-time) | sim | Data de pagamento da venda (nullable) |
| `items[].createdAt` | string (date-time) | sim | Data de criação da venda |
| `items[].updatedAt` | string (date-time) | sim | Data da última atualização da venda |
| `items[].product` | object | sim | Dados do produto |
| `items[].product.id` | string | sim | Id do produto |
| `items[].product.name` | string | sim | Nome do produto |
| `items[].product.type` | string | sim | Tipo do produto — enum: `digital`, `physical`, `service`, `ticket`, `ecommerce`, `package`, `project` |
| `items[].product.billingType` | string | sim | Tipo de cobrança — enum: `recurrence`, `single`, `free`, `other`, `unknown` |
| `items[].product.sku` | string | sim | Sku do produto (nullable) |
| `items[].refund` | object | sim | Dados do reembolso (nullable) |
| `items[].refund.type` | string | sim | Tipo do reembolso — enum: `common`, `partial` |
| `items[].refund.value` | object | sim | Valor do reembolso |
| `items[].refund.value.currency` | string | sim | Moeda |
| `items[].refund.value.value` | number | sim | Valor |
| `items[].refund.partialValue` | object | sim | Valor parcial do reembolso |
| `items[].refund.partialValue.currency` | string | sim | Moeda |
| `items[].refund.partialValue.value` | number | sim | Valor |
| `items[].refund.refundedAt` | string (date-time) | sim | Data do reembolso (nullable) |
| `items[].buyer` | object | sim | Dados do comprador |
| `items[].buyer.id` | string | sim | Id do comprador |
| `items[].buyer.name` | string | sim | Nome do comprador |
| `items[].buyer.email` | string | sim | Email do comprador |
| `items[].buyer.document` | string | sim | Documento do comprador |
| `items[].buyer.phone` | string | sim | Telefone do comprador |
| `items[].orderBump` | object | sim | Dados relacionados à OrderBump |
| `items[].orderBump.has` | boolean | sim | Indica se a fatura é parte de uma venda com OrderBump |
| `items[].orderBump.isMainSale` | boolean | sim | Indica se a fatura é a principal (não é um OrderBump) |
| `items[].orderBump.mainSaleId` | number | sim | ID da fatura principal, caso a atual seja um OrderBump (nullable) |

### C.3 `GET /myeduzz/v1/sales/:id` — campos adicionais do comprador e itens (resposta 200)

| Campo | Tipo | Obrig. | Descrição oficial |
|---|---|---|---|
| `refund` | object | sim | Dados do reembolso (nullable) |
| `refund.type` | string | sim | Tipo do reembolso — enum: `common`, `partial` |
| `refund.value` | object | sim | Valor do reembolso |
| `refund.value.currency` | string | sim | Moeda |
| `refund.value.value` | number | sim | Valor |
| `refund.partialValue` | object | sim | Valor parcial do reembolso |
| `refund.partialValue.currency` | string | sim | Moeda |
| `refund.partialValue.value` | number | sim | Valor |
| `refund.refundedAt` | string (date-time) | sim | Data do reembolso (nullable) |
| `refund.requestedAt` | string (date-time) | sim | Data de solicitação do reembolso (nullable) |
| `refund.motive` | string | sim | Motivo da solicitação do reembolso (nullable) |
| `refund.requesterName` | string | sim | Nome do solicitante do reembolso (nullable) |
| `buyer` | object | sim | Dados do comprador |
| `buyer.id` | string | sim | Id do comprador |
| `buyer.name` | string | sim | Nome do comprador |
| `buyer.email` | string | sim | Email do comprador |
| `buyer.document` | string | sim | Documento do comprador |
| `buyer.phone` | string | sim | Telefone do comprador |
| `buyer.phone2` | string | sim | Telefone 2 do comprador (nullable) |
| `buyer.phone3` | string | sim | Telefone 3 do comprador (nullable) |
| `buyer.address` | object | sim | Dados do endereço |
| `buyer.address.zipCode` | string | sim | Cep do endereço |
| `buyer.address.street` | string | sim | Rua do endereço |
| `buyer.address.number` | string | sim | Número do endereço (nullable) |
| `buyer.address.complement` | string | sim | Complemeto do endereço (nullable) |
| `buyer.address.neighborhood` | string | sim | Bairro do endereço |
| `buyer.address.city` | string | sim | Cidade do endereço |
| `buyer.address.state` | string | sim | Estado do endereço |
| `items` | array | sim | Itens da venda |
| `items[].id` | string | sim | Id do item |
| `items[].productId` | string | sim | Id do produto do item |
| `items[].description` | string | sim | Descrição do item |
| `items[].unitValue` | object | sim | Valor unitário do item |
| `items[].unitValue.currency` | string | sim | Moeda |
| `items[].unitValue.value` | number | sim | Valor |
| `items[].quantity` | number | sim | Quantidade do item |
| `items[].value` | object | sim | Valor total do item |
| `items[].value.currency` | string | sim | Moeda |
| `items[].value.value` | number | sim | Valor |
| `items[].discount` | object | sim | Desconto do item (nullable) |
| `items[].discount.currency` | string | sim | Moeda |
| `items[].discount.value` | number | sim | Valor |
| `items[].freightType` | string | sim | Tipo de frete do item (nullable) |
| `items[].freightDeadline` | string | sim | Prazo de entrega do item (nullable) |
| `items[].trackingCode` | string | sim | Código de rastreamento do item (nullable) |

### C.4 `GET /myeduzz/v1/customers` e `GET /myeduzz/v1/customers/:email` — campos (resposta 200)

| Campo | Tipo | Obrig. | Descrição oficial |
|---|---|---|---|
| `id` | string | sim | Id do comprador |
| `name` | string | sim | Nome do comprador |
| `email` | string | sim | E-mail do comprador |
| `phone` | object | sim | Informações de telefone do comprador |
| `phone.countryCode` | string | sim | Código do país |
| `phone.areaCode` | string | sim | Código de área |
| `phone.number` | string | sim | Número do telefone |
| `address` | object | sim | Informações de endereço do comprador |
| `address.street` | string | sim | Rua (nullable) |
| `address.number` | string | sim | Número (nullable) |
| `address.supplement` | string | sim | Complemento (nullable) |
| `address.cep` | string | sim | CEP (nullable) |
| `address.state` | string | sim | Estado (nullable) |
| `address.country` | string | sim | País (nullable) |

## Apêndice D — Webhooks oficiais

### D.1 Lista completa de eventos (69) da especificação oficial

| Evento | Descrição oficial | Página de referência |
|---|---|---|
| `alpaclass.student_certificate_accessed` | Notifica o quando o aluno acessou o certificado | https://developers.eduzz.com/reference/webhook/alpaclass-student-certificate-accessed |
| `alpaclass.student_comment_created` | Notifica o quando o aluno comentou em uma aula | https://developers.eduzz.com/reference/webhook/alpaclass-student-comment-created |
| `alpaclass.student_lesson_unmarked_as_favorite` | Notifica o quando o aluno desfavoritou a aula | https://developers.eduzz.com/reference/webhook/alpaclass-student-lesson-unmarked-as-favorite |
| `alpaclass.student_lesson_unfinished` | Notifica quando o aluno desmarcou a aula como concluída | https://developers.eduzz.com/reference/webhook/alpaclass-student-lesson-unfinished |
| `alpaclass.student_course_unfinished` | Notifica o quando o aluno desmarcou a finalização do curso | https://developers.eduzz.com/reference/webhook/alpaclass-student-course-unfinished |
| `alpaclass.student_module_unfinished` | Notifica quando o aluno desmarcou um módulo como finalizado | https://developers.eduzz.com/reference/webhook/alpaclass-student-module-unfinished |
| `alpaclass.student_lesson_marked_as_favorite` | Notifica o quando o aluno favoritou a aula | https://developers.eduzz.com/reference/webhook/alpaclass-student-lesson-marked-as-favorite |
| `alpaclass.student_course_finished` | Notifica o quando o aluno finalizou o curso | https://developers.eduzz.com/reference/webhook/alpaclass-student-course-finished |
| `alpaclass.student_module_finished` | Notifica quando o aluno finalizou um módulo | https://developers.eduzz.com/reference/webhook/alpaclass-student-module-finished |
| `alpaclass.student_created` | Notifica quando um aluno foi cadastrado na escola | https://developers.eduzz.com/reference/webhook/alpaclass-student-created |
| `alpaclass.student_lesson_finished` | Notifica quando o aluno marcou a aula como concluída | https://developers.eduzz.com/reference/webhook/alpaclass-student-lesson-finished |
| `alpaclass.student_nps_answered` | Notifica quando o aluno responde uma pesquisa NPS | https://developers.eduzz.com/reference/webhook/alpaclass-student-nps-answered |
| `alpaclass.student_email_updated` | Notifica quando o e-mail de um aluno da escola é alterado | https://developers.eduzz.com/reference/webhook/alpaclass-student-email-updated |
| `alpaclass.student_whatsapp_status_updated` | Disparado quando reporta um novo status de entrega da mensagem de WhatsApp enviada ao aluno (primeiro acesso ou reenvio no perfil) | https://developers.eduzz.com/reference/webhook/alpaclass-student-whatsapp-status-updated |
| `alpaclass.student_lesson_last_seen` | Notifica o último acesso do aluno na aula | https://developers.eduzz.com/reference/webhook/alpaclass-student-lesson-last-seen |
| `alpaclass.student_course_last_seen` | Notifica o último acesso do aluno no curso | https://developers.eduzz.com/reference/webhook/alpaclass-student-course-last-seen |
| `alpaclass.certificate_import_failed` | Notifica quando ocorre uma falha ao importar um certificado externo | https://developers.eduzz.com/reference/webhook/alpaclass-certificate-import-failed |
| `blinket.ticket_edited` | Notifica quando é realizada uma alteração em um ingresso ou lote do ingresso. Este evento em questão não se trata do ingresso do participante, e sim do ingresso do evento. Por exemplo, quando é alterado o nome do ingresso ou valor do lote. | https://developers.eduzz.com/reference/webhook/blinket-ticket-edited |
| `blinket.attendance_checkin` | Notifica quando é feito ou desfeito o check-in de um participante | https://developers.eduzz.com/reference/webhook/blinket-attendance-checkin |
| `blinket.attendance_canceled` | Notifica quando um ingresso é cancelado | https://developers.eduzz.com/reference/webhook/blinket-attendance-canceled |
| `blinket.attendances_printed` | Notifica quando o participante faz a impressão ou download de um ou mais ingressos | https://developers.eduzz.com/reference/webhook/blinket-attendances-printed |
| `blinket.attendance_tag_changed` | Notifica quando  um marcador é adicionado ou removido em um participante | https://developers.eduzz.com/reference/webhook/blinket-attendance-tag-changed |
| `blinket.attendance_added` | Notifica quando é realizada uma compra de ingresso ou ingresso é gerado manualmente | https://developers.eduzz.com/reference/webhook/blinket-attendance-added |
| `blinket.attendance_assigned` | Notifica quando um ingresso é atribuído a uma pessoa | https://developers.eduzz.com/reference/webhook/blinket-attendance-assigned |
| `blinket.attendance_edited` | Notifica quando as informações do participante são alteradas | https://developers.eduzz.com/reference/webhook/blinket-attendance-edited |
| `myeduzz.contract_updated` | Notifica quando um contrato é atualizado. | https://developers.eduzz.com/reference/webhook/myeduzz-contract-updated |
| `myeduzz.contract_created` | Notifica quando um contrato é criado. | https://developers.eduzz.com/reference/webhook/myeduzz-contract-created |
| `myeduzz.contract_bankslip_attempted` | Notifica quando uma tentativa de cobrança de fatura de assinatura via Boleto Bancário é realizada. | https://developers.eduzz.com/reference/webhook/myeduzz-contract-bankslip-attempted |
| `myeduzz.contract_card_attempted` | Notifica quando uma tentativa de cobrança de fatura de assinatura via Cartão (Débito ou Crédito) é realizada. | https://developers.eduzz.com/reference/webhook/myeduzz-contract-card-attempted |
| `myeduzz.contract_pix_attempted` | Notifica quando uma tentativa de cobrança de fatura de assinatura via Pix é realizada. | https://developers.eduzz.com/reference/webhook/myeduzz-contract-pix-attempted |
| `myeduzz.contract_eduzz_balance_attempted` | Notifica quando uma tentativa de cobrança de fatura de assinatura via Saldo Eduzz é realizada. | https://developers.eduzz.com/reference/webhook/myeduzz-contract-eduzz-balance-attempted |
| `myeduzz.commission_processed` | Notifica quando uma fatura é paga e as comissões são processadas | https://developers.eduzz.com/reference/webhook/myeduzz-commission-processed |
| `myeduzz.invoice_opened` | Notifica quando o status da fatura muda para aberta | https://developers.eduzz.com/reference/webhook/myeduzz-invoice-opened |
| `myeduzz.invoice_scheduled` | Notifica quando o status da fatura muda para agendada | https://developers.eduzz.com/reference/webhook/myeduzz-invoice-scheduled |
| `myeduzz.invoice_waiting_payment` | Notifica quando o status da fatura muda para aguardando pagamento | https://developers.eduzz.com/reference/webhook/myeduzz-invoice-waiting-payment |
| `myeduzz.invoice_waiting_refund` | Notifica quando o status da fatura muda para aguardando reembolso | https://developers.eduzz.com/reference/webhook/myeduzz-invoice-waiting-refund |
| `myeduzz.invoice_canceled` | Notifica quando o status da fatura muda para cancelada | https://developers.eduzz.com/reference/webhook/myeduzz-invoice-canceled |
| `myeduzz.invoice_chargeback` | Notifica quando o status do chargeback da fatura muda | https://developers.eduzz.com/reference/webhook/myeduzz-invoice-chargeback |
| `myeduzz.invoice_recovering` | Notifica quando o status da fatura muda para em recuperação | https://developers.eduzz.com/reference/webhook/myeduzz-invoice-recovering |
| `myeduzz.invoice_expired` | Notifica quando o status da fatura muda para expirada | https://developers.eduzz.com/reference/webhook/myeduzz-invoice-expired |
| `myeduzz.invoice_negotiated` | Notifica quando o status da fatura muda para em negociada | https://developers.eduzz.com/reference/webhook/myeduzz-invoice-negotiated |
| `myeduzz.invoice_paid` | Notifica quando o status da fatura muda para paga | https://developers.eduzz.com/reference/webhook/myeduzz-invoice-paid |
| `myeduzz.invoice_refunded` | Notifica quando o status da fatura muda para reembolsada | https://developers.eduzz.com/reference/webhook/myeduzz-invoice-refunded |
| `nutror.inactive_student` | Notifica quando um Aluno fica Inativo no Curso | https://developers.eduzz.com/reference/webhook/nutror-inactive-student |
| `nutror.learner_help` | Notifica quando um Aluno pede Ajuda | https://developers.eduzz.com/reference/webhook/nutror-learner-help |
| `nutror.community_viewed` | Notifica quando um Aluno acessa o link de uma Comunidade | https://developers.eduzz.com/reference/webhook/nutror-community-viewed |
| `nutror.enrollment_created` | Notifica quando um Aluno é matriculado em um Curso | https://developers.eduzz.com/reference/webhook/nutror-enrollment-created |
| `nutror.notation_created` | Notifica quando um Aluno cria uma Anotação | https://developers.eduzz.com/reference/webhook/nutror-notation-created |
| `nutror.file_downloaded` | Notifica quando um Aluno faz download de um Arquivo da Aula | https://developers.eduzz.com/reference/webhook/nutror-file-downloaded |
| `nutror.lesson_rated` | Notifica quando um Aluno Avalia a Aula | https://developers.eduzz.com/reference/webhook/nutror-lesson-rated |
| `nutror.lesson_watched` | Notifica quando um Aluno finaliza uma Aula | https://developers.eduzz.com/reference/webhook/nutror-lesson-watched |
| `nutror.lesson_started` | Notifica quando um Aluno inicia a Aula | https://developers.eduzz.com/reference/webhook/nutror-lesson-started |
| `nutror.lesson_saved` | Notifica quando um Aluno salva a Aula | https://developers.eduzz.com/reference/webhook/nutror-lesson-saved |
| `nutror.module_completed` | Notifica quando um Aluno finaliza um Módulo | https://developers.eduzz.com/reference/webhook/nutror-module-completed |
| `nutror.certificate_viewed` | Notifica quando um Aluno acessa um Certificado | https://developers.eduzz.com/reference/webhook/nutror-certificate-viewed |
| `nutror.comment_created` | Notifica quando um Aluno comenta em uma Aula | https://developers.eduzz.com/reference/webhook/nutror-comment-created |
| `nutror.comment_deleted` | Notifica quando um aluno exclui seu comentário | https://developers.eduzz.com/reference/webhook/nutror-comment-deleted |
| `nutror.comment_replied` | Notifica quando um aluno responde um comentário em uma aula | https://developers.eduzz.com/reference/webhook/nutror-comment-replied |
| `nutror.course_completed` | Notifica quando um Aluno assiste 100% das aulas de um Curso | https://developers.eduzz.com/reference/webhook/nutror-course-completed |
| `nutror.certificate_generated` | Notifica quando um Aluno atinge o progresso mínimo para emissão do Certificado do Curso | https://developers.eduzz.com/reference/webhook/nutror-certificate-generated |
| `safevideo.encoder_error` | Notifica que o processamento do arquivo enfrentou um erro | https://developers.eduzz.com/reference/webhook/safevideo-encoder-error |
| `safevideo.encoder_waiting` | Notifica que o processamento do arquivo está esperando ser iniciado | https://developers.eduzz.com/reference/webhook/safevideo-encoder-waiting |
| `safevideo.encoder_finished` | Notifica que o processamento do arquivo foi finalizado | https://developers.eduzz.com/reference/webhook/safevideo-encoder-finished |
| `safevideo.encoder_started` | Notifica que o processamento do arquivo foi iniciado | https://developers.eduzz.com/reference/webhook/safevideo-encoder-started |
| `safevideo.upload_error` | Notifica que ocorreu um erro durante o upload do arquivo | https://developers.eduzz.com/reference/webhook/safevideo-upload-error |
| `safevideo.upload_canceled` | Notifica que o upload do arquivo foi cancelado | https://developers.eduzz.com/reference/webhook/safevideo-upload-canceled |
| `safevideo.upload_finished` | Notifica que o upload do arquivo foi finalizado com sucesso | https://developers.eduzz.com/reference/webhook/safevideo-upload-finished |
| `safevideo.upload_started` | Notifica que o upload do arquivo foi iniciado | https://developers.eduzz.com/reference/webhook/safevideo-upload-started |
| `sun.cart_abandonment` | O evento é enviado quando o usuário abandona um carrinho no checkout sem finalizar a compra (pagamento não concluído com sucesso). | https://developers.eduzz.com/reference/webhook/sun-cart-abandonment |
| `ping` | Evento de verificação de conectividade (não consta na lista acima; documentado em guia próprio) | https://developers.eduzz.com/docs/webhook/ping |

### D.2 `blinket.attendance_added` — campos do payload

Notifica quando é realizada uma compra de ingresso ou ingresso é gerado manualmente

| Campo | Tipo | Obrig. | Descrição oficial |
|---|---|---|---|
| `id` | string | sim | Id do evento |
| `event` | string | sim | Nome do evento (attendance_added) |
| `sentDate` | string | sim | Data do envio do evento |
| `data` | object | sim | Dados do evento, produtor, comprador, participante e ticket |
| `data.producer` | object | sim | Dados do produtor |
| `data.producer.id` | number | sim | Id do produtor do evento |
| `data.producer.name` | string | sim | Nome do produtor do evento |
| `data.producer.email` | string | sim | Email do produtor do evento |
| `data.event` | object | sim | Dados do evento |
| `data.event.id` | string | sim | Id do evento |
| `data.event.name` | string | sim | Nome do evento |
| `data.event.type` | string | sim | Tipo do evento |
| `data.ticket` | object | sim | Dados do ingresso |
| `data.ticket.name` | string | sim | Nome do ingresso |
| `data.ticket.isPaid` | boolean | sim | Ingresso é pago |
| `data.batch` | object | sim | Dados do Lote |
| `data.batch.contentId` | number | sim | Id do conteúdo referente ao lote |
| `data.batch.name` | string | sim | Nome do lote |
| `data.batch.price` | object | sim | Preço e moeda do lote |
| `data.batch.price.currency` | string | sim | Moeda do lote |
| `data.batch.price.value` | number | sim | Preço do lote |
| `data.buyer` | object | sim | Dados do comprador |
| `data.buyer.name` | string | sim | Nome do comprador |
| `data.buyer.email` | string | sim | Email do comprador |
| `data.buyer.phone` | string | sim | Celular do comprador |
| `data.buyer.id` | number | sim | Id do comprador na Eduzz |
| `data.participant` | object | sim | Dados do participante |
| `data.participant.id` | string | sim | Id único deste ingresso |
| `data.participant.inviteKey` | number | sim | Número do ingresso |
| `data.participant.name` | string | sim | Nome do participante |
| `data.participant.email` | string | sim | Email do participante |
| `data.participant.phone` | string | sim | Telefone do participante |
| `data.participant.document` | object | sim | Documento do participante |
| `data.participant.document.type` | string | sim | Tipo de documento do participante |
| `data.participant.document.number` | number | sim | Número do documento do participante |
| `data.participant.status` | string | sim | Status do ingresso |
| `data.participant.assigned` | boolean | sim | Ingresso está atribuido |
| `data.participant.manuallyCreated` | boolean | sim | Ingresso foi criado manualmente |
| `data.participant.checkInAt` | string | sim | Data que o checkin foi realizado (nullable) |
| `data.participant.tags` | array | sim | Marcadores do participante |
| `data.participant.tags[].id` | string | sim | Id da tag |
| `data.participant.tags[].title` | string | sim | Nome da tag |
| `data.participant.tags[].color` | string | sim | Cor da tag |
| `data.participant.customFields` | object | sim | Campos customizados do participante |
| `data.participant.customFields.key` | string | sim | Chave do campo customizado |
| `data.participant.customFields.value` | string | sim | Valor do campo customizado |
| `data.createdAt` | string | sim | Data de criação do webhook |

Exemplo oficial (dados fictícios da própria documentação):

```json
{
  "id": "33cad82ae0d84a66b139f521e1c62e29",
  "event": "blinket.attendance_added",
  "sentDate": "2024-01-20T15:00:00.000Z",
  "data": {
    "producer": {
      "id": "1234",
      "name": "João Silva",
      "email": "joaosilva@teste.com"
    },
    "event": {
      "id": "9b056848-beb0-44ff-9e76-d3ac131b6f50",
      "name": "Teste evento",
      "type": "online"
    },
    "ticket": {
      "name": "Padrão",
      "isPaid": true
    },
    "batch": {
      "contentId": "1733797",
      "name": "Lote 1",
      "price": {
        "currency": "BRL",
        "value": 10
      }
    },
    "buyer": {
      "name": "Maria Silva",
      "email": "mariasilva@teste.com",
      "phone": "+5515999999999",
      "id": "123123"
    },
    "participant": {
      "id": "1a31099e-6c47-40e9-8cf8-44fb05eeb4ee",
      "inviteKey": "99999999",
      "name": "Maria Silva",
      "email": "mariasilva@teste.com",
      "phone": "+5515999999999",
      "document": {
        "type": "cpf",
        "number": "99999999999"
      },
      "status": "paid",
      "assigned": false,
      "manuallyCreated": false,
      "checkInAt": null,
      "tags": [
        {
          "id": "9e221e57-fb80-4bd9-845e-2a9684a93d37",
          "title": "teste ",
          "color": "#000dffb3"
        }
      ],
      "customFields": {
        "company": "Eduzz",
        "occupation": "3",
        "birthdate": "2025-07-09T03:00:00.000Z",
        "jobTitle": "2"
      }
    },
    "createdAt": "2024-01-20T15:00:00.000Z"
  }
}
```

### D.2 `blinket.attendance_assigned` — campos do payload

Notifica quando um ingresso é atribuído a uma pessoa

| Campo | Tipo | Obrig. | Descrição oficial |
|---|---|---|---|
| `id` | string | sim | Id do evento |
| `event` | string | sim | Nome do evento (attendance_assigned) |
| `sentDate` | string | sim | Data do envio do evento |
| `data` | object | sim | Dados do evento, produtor, participante e ingresso |
| `data.producer` | object | sim | Dados do produtor |
| `data.producer.id` | number | sim | Id do produtor do evento |
| `data.producer.name` | string | sim | Nome do produtor do evento |
| `data.producer.email` | string | sim | Email do produtor do evento |
| `data.event` | object | sim | Dados do evento |
| `data.event.id` | string | sim | Id do evento |
| `data.event.name` | string | sim | Nome do evento |
| `data.event.type` | string | sim | Tipo do evento |
| `data.participant` | object | sim | Dados do participante |
| `data.participant.id` | string | sim | Id único deste ingresso |
| `data.participant.inviteKey` | number | sim | Número do ingresso |
| `data.participant.name` | string | sim | Nome do participante |
| `data.participant.email` | string | sim | Email do participante |
| `data.participant.phone` | string | sim | Telefone do participante |
| `data.participant.document` | object | sim | Documento do participante |
| `data.participant.document.type` | string | sim | Tipo de documento do participante |
| `data.participant.document.number` | number | sim | Número do documento do participante |
| `data.participant.status` | string | sim | Status do ingresso |
| `data.participant.assigned` | boolean | sim | Ingresso está atribuido |
| `data.participant.manuallyCreated` | boolean | sim | Ingresso foi criado manualmente |
| `data.participant.checkInAt` | string | sim | Data que o checkin foi realizado (nullable) |
| `data.participant.tags` | array | sim | Marcadores do participante |
| `data.participant.tags[].id` | string | sim | Id da tag |
| `data.participant.tags[].title` | string | sim | Nome da tag |
| `data.participant.tags[].color` | string | sim | Cor da tag |
| `data.participant.customFields` | object | sim | Campos customizados do participante |
| `data.participant.customFields.key` | string | sim | Chave do campo customizado |
| `data.participant.customFields.value` | string | sim | Valor do campo customizado |
| `data.createdAt` | string | sim | Data de criação do webhook |

### D.2 `blinket.attendance_edited` — campos do payload

Notifica quando as informações do participante são alteradas

| Campo | Tipo | Obrig. | Descrição oficial |
|---|---|---|---|
| `id` | string | sim | Id do evento |
| `event` | string | sim | Nome do evento (attendance_canceled) |
| `sentDate` | string | sim | Data do envio do evento |
| `data` | object | sim | Dados do evento, produtor, participante e ingresso |
| `data.producer` | object | sim | Dados do produtor |
| `data.producer.id` | number | sim | Id do produtor do evento |
| `data.producer.name` | string | sim | Nome do produtor do evento |
| `data.producer.email` | string | sim | Email do produtor do evento |
| `data.event` | object | sim | Dados do evento |
| `data.event.id` | string | sim | Id do evento |
| `data.event.name` | string | sim | Nome do evento |
| `data.event.type` | string | sim | Tipo do evento |
| `data.participant` | object | sim | Dados do participante |
| `data.participant.id` | string | sim | Id único deste ingresso |
| `data.participant.inviteKey` | number | sim | Número do ingresso |
| `data.participant.name` | string | sim | Nome do participante |
| `data.participant.email` | string | sim | Email do participante |
| `data.participant.phone` | string | sim | Telefone do participante |
| `data.participant.document` | object | sim | Documento do participante |
| `data.participant.document.type` | string | sim | Tipo de documento do participante |
| `data.participant.document.number` | number | sim | Número do documento do participante |
| `data.participant.status` | string | sim | Status do ingresso |
| `data.participant.manuallyCreated` | boolean | sim | Ingresso foi criado manualmente |
| `data.participant.checkInAt` | string | sim | Data que o checkin foi realizado (nullable) |
| `data.participant.tags` | array | sim | Marcadores do participante |
| `data.participant.tags[].id` | string | sim | Id da tag |
| `data.participant.tags[].title` | string | sim | Nome da tag |
| `data.participant.tags[].color` | string | sim | Cor da tag |
| `data.participant.customFields` | object | sim | Campos customizados do participante |
| `data.participant.customFields.key` | string | sim | Chave do campo customizado |
| `data.participant.customFields.value` | string | sim | Valor do campo customizado |
| `data.createdAt` | string | sim | Data de criação do webhook |

### D.2 `blinket.attendance_canceled` — campos do payload

Notifica quando um ingresso é cancelado

| Campo | Tipo | Obrig. | Descrição oficial |
|---|---|---|---|
| `id` | string | sim | Id do evento |
| `event` | string | sim | Nome do evento (attendance_canceled) |
| `sentDate` | string | sim | Data do envio do evento |
| `data` | object | sim | Dados do evento, produtor, participante e ingresso |
| `data.producer` | object | sim | Dados do produtor |
| `data.producer.id` | number | sim | Id do produtor do evento |
| `data.producer.name` | string | sim | Nome do produtor do evento |
| `data.producer.email` | string | sim | Email do produtor do evento |
| `data.event` | object | sim | Dados do evento |
| `data.event.id` | string | sim | Id do evento |
| `data.event.name` | string | sim | Nome do evento |
| `data.event.type` | string | sim | Tipo do evento |
| `data.participant` | object | sim | Dados do participante |
| `data.participant.id` | string | sim | Id único deste ingresso |
| `data.participant.inviteKey` | number | sim | Número do ingresso |
| `data.participant.name` | string | sim | Nome do participante |
| `data.participant.email` | string | sim | Email do participante |
| `data.participant.phone` | string | sim | Telefone do participante |
| `data.participant.status` | string | sim | Status do ingresso |
| `data.participant.manuallyCreated` | boolean | sim | Ingresso foi criado manualmente |
| `data.participant.tags` | array | sim | Marcadores do participante |
| `data.participant.tags[].id` | string | sim | Id da tag |
| `data.participant.tags[].title` | string | sim | Nome da tag |
| `data.participant.tags[].color` | string | sim | Cor da tag |
| `data.participant.customFields` | object | sim | Campos customizados do participante |
| `data.participant.customFields.key` | string | sim | Chave do campo customizado |
| `data.participant.customFields.value` | string | sim | Valor do campo customizado |
| `data.createdAt` | string | sim | Data de criação do webhook |

Exemplo oficial (dados fictícios da própria documentação):

```json
{
  "id": "6935513134164a7fac29eb686aec9da7",
  "event": "blinket.attendance_canceled",
  "sentDate": "2024-01-20T15:00:00.000Z",
  "data": {
    "producer": {
      "id": "1234",
      "name": "João Silva",
      "email": "joaosilva@teste.com"
    },
    "event": {
      "id": "9b056848-beb0-44ff-9e76-d3ac131b6f50",
      "name": "Teste evento",
      "type": "online"
    },
    "participant": {
      "id": "1a31099e-6c47-40e9-8cf8-44fb05eeb4ee",
      "inviteKey": "99999999",
      "name": "Maria Silva",
      "email": "mariasilva@test.com",
      "phone": "+5599999999999",
      "status": "canceled",
      "manuallyCreated": false,
      "tags": [
        {
          "id": "9e221e57-fb80-4bd9-845e-2a9684a93d37",
          "title": "teste ",
          "color": "#000dffb3"
        }
      ],
      "customFields": {
        "company": "Eduzz",
        "occupation": "3",
        "birthdate": "2025-07-09T03:00:00.000Z",
        "jobTitle": "2"
      }
    },
    "createdAt": "2024-01-20T15:00:00.000Z"
  }
}
```

### D.2 `blinket.attendance_checkin` — campos do payload

Notifica quando é feito ou desfeito o check-in de um participante

| Campo | Tipo | Obrig. | Descrição oficial |
|---|---|---|---|
| `id` | string | sim | Id do evento |
| `event` | string | sim | Nome do evento (attendance_checkin) |
| `sentDate` | string | sim | Data do envio do evento |
| `data` | object | sim | Dados do evento, produtor, participante e ingresso |
| `data.producer` | object | sim | Dados do produtor |
| `data.producer.id` | number | sim | Id do produtor do evento |
| `data.producer.name` | string | sim | Nome do produtor do evento |
| `data.producer.email` | string | sim | Email do produtor do evento |
| `data.event` | object | sim | Dados do evento |
| `data.event.id` | string | sim | Id do evento |
| `data.event.name` | string | sim | Nome do evento |
| `data.event.type` | string | sim | Tipo do evento |
| `data.participant` | object | sim | Dados do participante |
| `data.participant.id` | string | sim | Id único deste ingresso |
| `data.participant.inviteKey` | number | sim | Número do ingresso |
| `data.participant.name` | string | sim | Nome do participante |
| `data.participant.email` | string | sim | Email do participante |
| `data.participant.phone` | string | sim | Telefone do participante |
| `data.participant.document` | object | sim | Documento do participante |
| `data.participant.document.type` | string | sim | Tipo de documento do participante |
| `data.participant.document.number` | number | sim | Número do documento do participante |
| `data.participant.status` | string | sim | Status do ingresso |
| `data.participant.assigned` | boolean | sim | Ingresso está atribuido |
| `data.participant.manuallyCreated` | boolean | sim | Ingresso foi criado manualmente |
| `data.participant.checkInAt` | string | sim | Data que o checkin foi realizado. Se o check-in foi desfeito, este campo virá nulo (nullable) |
| `data.participant.tags` | array | sim | Marcadores do participante |
| `data.participant.tags[].id` | string | sim | Id da tag |
| `data.participant.tags[].title` | string | sim | Nome da tag |
| `data.participant.tags[].color` | string | sim | Cor da tag |
| `data.participant.customFields` | object | sim | Campos customizados do participante |
| `data.participant.customFields.key` | string | sim | Chave do campo customizado |
| `data.participant.customFields.value` | string | sim | Valor do campo customizado |
| `data.checkins` | array | sim | Check-ins ativos do participante, ordenados do dia mais antigo para o mais recente |
| `data.checkins[].day` | string | sim | Dia em que o check-in foi realizado, no formato AAAA-MM-DD |
| `data.checkins[].checkinAt` | string | sim | Data e hora em que o check-in foi realizado, em UTC |
| `data.checkins[].origin` | string | sim | Origem do check-in: `attendance_list` (lista de participantes do evento), `devhub` (API pública de check-in) ou `checkin-worker` (aplicativo de credenciamento) |
| `data.checkins[].staffEmail` | string | sim | Email do credenciador que realizou o check-in. Nulo quando não houve credenciador (nullable) |
| `data.checkins[].staffName` | string | sim | Nome do credenciador que realizou o check-in. Nulo quando não houve credenciador (nullable) |
| `data.createdAt` | string | sim | Data de criação do webhook |

Exemplo oficial (dados fictícios da própria documentação):

```json
{
  "id": "a11f2a56ccbe4f5d9e452ad8a74bd52b",
  "event": "blinket.attendance_checkin",
  "sentDate": "2024-01-20T15:00:00.000Z",
  "data": {
    "producer": {
      "id": "1234",
      "name": "João Silva",
      "email": "joaosilva@teste.com"
    },
    "event": {
      "id": "9b056848-beb0-44ff-9e76-d3ac131b6f50",
      "name": "Teste evento",
      "type": "online"
    },
    "participant": {
      "id": "1a31099e-6c47-40e9-8cf8-44fb05eeb4ee",
      "inviteKey": "99999999",
      "name": "Maria Silva",
      "email": "mariasilva@teste.com",
      "phone": "+5515999999999",
      "document": {
        "type": "cpf",
        "number": "99999999999"
      },
      "status": "paid",
      "assigned": true,
      "manuallyCreated": false,
      "checkInAt": "2024-01-10T12:03:47.512Z",
      "tags": [
        {
          "id": "9e221e57-fb80-4bd9-845e-2a9684a93d37",
          "title": "teste ",
          "color": "#000dffb3"
        }
      ],
      "customFields": {
        "company": "Eduzz",
        "occupation": "3",
        "birthdate": "2025-07-09T03:00:00.000Z",
        "jobTitle": "2"
      }
    },
    "checkins": [
      {
        "day": "2024-01-09",
        "checkinAt": "2024-01-09T14:25:31.098Z",
        "origin": "devhub",
        "staffEmail": null,
        "staffName": null
      },
      {
        "day": "2024-01-10",
        "checkinAt": "2024-01-10T12:03:47.512Z",
        "origin": "checkin-worker",
        "staffEmail": "credenciador@teste.com",
        "staffName": "Carlos Souza"
      }
    ],
    "createdAt": "2024-01-20T15:00:00.000Z"
  }
}
```

### D.2 `blinket.attendances_printed` — campos do payload

Notifica quando o participante faz a impressão ou download de um ou mais ingressos

| Campo | Tipo | Obrig. | Descrição oficial |
|---|---|---|---|
| `id` | string | sim | Id do evento |
| `event` | string | sim | Nome do evento (attendances_printed) |
| `sentDate` | string | sim | Data do envio do evento |
| `data` | object | sim | Dados do evento, produtor, participante e ingresso |
| `data.producer` | object | sim | Dados do produtor |
| `data.producer.id` | number | sim | Id do produtor do evento |
| `data.producer.name` | string | sim | Nome do produtor do evento |
| `data.producer.email` | string | sim | Email do produtor do evento |
| `data.event` | object | sim | Dados do evento |
| `data.event.id` | string | sim | Id do evento |
| `data.event.name` | string | sim | Nome do evento |
| `data.event.type` | string | sim | Tipo do evento |
| `data.participants` | array | sim | Dados dos participantes |
| `data.participants[].id` | string | sim | Id único deste ingresso |
| `data.participants[].inviteKey` | number | sim | Número do ingresso |
| `data.participants[].name` | string | sim | Nome do participante |
| `data.participants[].email` | string | sim | Email do participante |
| `data.participants[].phone` | string | sim | Telefone do participante |
| `data.participants[].document` | object | sim | Documento do participante |
| `data.participants[].document.type` | string | sim | Tipo de documento do participante |
| `data.participants[].document.number` | number | sim | Número do documento do participante |
| `data.participants[].status` | string | sim | Status do ingresso |
| `data.participants[].manuallyCreated` | boolean | sim | Ingresso foi criado manualmente |
| `data.participants[].checkInAt` | string | sim | Data que o checkin foi realizado (nullable) |
| `data.participants[].tags` | array | sim | Marcadores do participante |
| `data.participants[].tags[].id` | string | sim | Id da tag |
| `data.participants[].tags[].title` | string | sim | Nome da tag |
| `data.participants[].tags[].color` | string | sim | Cor da tag |
| `data.participants[].customFields` | object | sim | Campos customizados do participante |
| `data.participants[].customFields.key` | string | sim | Chave do campo customizado |
| `data.participants[].customFields.value` | string | sim | Valor do campo customizado |
| `data.createdAt` | string | sim | Data de criação do webhook |

### D.2 `blinket.attendance_tag_changed` — campos do payload

Notifica quando  um marcador é adicionado ou removido em um participante

| Campo | Tipo | Obrig. | Descrição oficial |
|---|---|---|---|
| `id` | string | sim | Id do evento |
| `event` | string | sim | Nome do evento (attendance_canceled) |
| `sentDate` | string | sim | Data do envio do evento |
| `data` | object | sim | Dados do evento, produtor, participante e ingresso |
| `data.producer` | object | sim | Dados do produtor |
| `data.producer.id` | number | sim | Id do produtor do evento |
| `data.producer.name` | string | sim | Nome do produtor do evento |
| `data.producer.email` | string | sim | Email do produtor do evento |
| `data.event` | object | sim | Dados do evento |
| `data.event.id` | string | sim | Id do evento |
| `data.event.name` | string | sim | Nome do evento |
| `data.event.type` | string | sim | Tipo do evento |
| `data.participant` | object | sim | Dados do participante |
| `data.participant.id` | string | sim | Id único deste ingresso |
| `data.participant.inviteKey` | number | sim | Número do ingresso |
| `data.participant.name` | string | sim | Nome do participante |
| `data.participant.email` | string | sim | Email do participante |
| `data.participant.phone` | string | sim | Telefone do participante |
| `data.participant.document` | object | sim | Documento do participante |
| `data.participant.document.type` | string | sim | Tipo de documento do participante |
| `data.participant.document.number` | number | sim | Número do documento do participante |
| `data.participant.status` | string | sim | Status do ingresso |
| `data.participant.manuallyCreated` | boolean | sim | Ingresso foi criado manualmente |
| `data.participant.checkInAt` | string | sim | Data que o checkin foi realizado (nullable) |
| `data.participant.tags` | array | sim | Marcadores do participante |
| `data.participant.tags[].id` | string | sim | Id da tag |
| `data.participant.tags[].title` | string | sim | Nome da tag |
| `data.participant.tags[].color` | string | sim | Cor da tag |
| `data.participant.customFields` | object | sim | Campos customizados do participante |
| `data.participant.customFields.key` | string | sim | Chave do campo customizado |
| `data.participant.customFields.value` | string | sim | Valor do campo customizado |
| `data.createdAt` | string | sim | Data de criação do webhook |

### D.2 `blinket.ticket_edited` — campos do payload

Notifica quando é realizada uma alteração em um ingresso ou lote do ingresso. Este evento em questão não se trata do ingresso do participante, e sim do ingresso do evento. Por exemplo, quando é alterado o nome do ingresso ou valor do lote.

| Campo | Tipo | Obrig. | Descrição oficial |
|---|---|---|---|
| `id` | string | sim | Id do evento |
| `event` | string | sim | Nome do evento (ticket_edited) |
| `sentDate` | string | sim | Data do envio do evento |
| `data` | object | sim | Dados do evento, produtor e ticket |
| `data.producer` | object | sim | Dados do produtor |
| `data.producer.id` | number | sim | Id do produtor do evento |
| `data.producer.name` | string | sim | Nome do produtor do evento |
| `data.producer.email` | string | sim | Email do produtor do evento |
| `data.event` | object | sim | Dados do evento |
| `data.event.id` | string | sim | Id do evento |
| `data.event.name` | string | sim | Nome do evento |
| `data.event.type` | string | sim | Tipo do evento |
| `data.tickets` | array | sim | Dados dos ingressos |
| `data.tickets[].name` | string | sim | Nome do ingresso |
| `data.tickets[].showOnEventPage` | boolean | sim | Mostrar ingresso na página do evento |
| `data.tickets[].isPaid` | boolean | sim | Ingresso é pago |
| `data.tickets[].isUnlimited` | boolean | sim | Ingresso é ilimitado |
| `data.tickets[].buyLimit` | number | sim | Limite de ingressos por compra |
| `data.tickets[].buyMinimum` | number | sim | Compra mínima de ingressos por compra |
| `data.tickets[].batches` | array | sim | Dados dos lotes |
| `data.tickets[].batches[].name` | string | sim | Nome do lote |
| `data.tickets[].batches[].quantity` | number | sim | Quantidade de ingressos do lote |
| `data.tickets[].batches[].startSalesAt` | string | sim | Data de início de vendas do lote |
| `data.tickets[].batches[].endSalesAt` | string | sim | Data de final de vendas do lote |
| `data.tickets[].batches[].price` | object | sim | Informações do valor e moeda do lote |
| `data.tickets[].batches[].price.currency` | string | sim | Moeda do lote |
| `data.tickets[].batches[].price.value` | number | sim | Preço do lote |
| `data.createdAt` | string | sim | Data de criação do webhook |

### D.3 `myeduzz.invoice_paid` — identificadores e dados do comprador

| Campo | Tipo | Obrig. | Descrição oficial |
|---|---|---|---|
| `id` | string | sim | Id do evento |
| `event` | string | sim | Nome do evento |
| `data.id` | string | sim |  |
| `data.status` | string | sim |  |
| `data.buyer` | object | sim | Dados do comprador |
| `data.buyer.id` | string | sim | Id do comprador |
| `data.buyer.name` | string | sim | Nome do comprador |
| `data.buyer.document` | string | sim | Documento do comprador |
| `data.buyer.email` | string | sim | Email do comprador |
| `data.buyer.phone` | string | não | Telefone do comprador (nullable) |
| `data.buyer.phone2` | string | não | Telefone do comprador (nullable) |
| `data.buyer.cellphone` | string | não | Celular do comprador (nullable) |
| `data.buyer.address` | object | sim | Endereço do comprador |
| `data.buyer.address.street` | string | não | Nome da rua (nullable) |
| `data.buyer.address.number` | string | não | Número do logradouro (nullable) |
| `data.buyer.address.neighborhood` | string | não | Nome do bairro (nullable) |
| `data.buyer.address.complement` | string | não | Complemento do endereço (nullable) |
| `data.buyer.address.city` | string | não | Nome da cidade (nullable) |
| `data.buyer.address.state` | string | não | Estado de residência (nullable) |
| `data.buyer.address.country` | string | não | País de residência (nullable) |
| `data.buyer.address.zipCode` | string | não | Código postal (nullable) |
| `data.producer` | object | sim | Dados do produtor |
| `data.producer.id` | string | sim | Id do produtor |
| `data.producer.name` | string | sim | Nome do produtor |
| `data.producer.email` | string | sim | Email do produtor |
| `data.producer.originSecret` | string | sim | Token de segurança do webhook |
| `data.createdAt` | string | sim | Data de criação da fatura |
| `data.price` | object | sim | Preço da fatura |
| `data.price.currency` | string | sim | Moeda da fatura |
| `data.price.value` | number | sim | Valor total da fatura |
| `data.orderBump` | object | sim | Dados relacionados à OrderBump |
| `data.orderBump.has` | boolean | sim | Indica se a fatura é parte de uma venda com OrderBump |
| `data.orderBump.isMainSale` | boolean | sim | Indica se a fatura é a principal (não é um OrderBump) |
| `data.orderBump.mainSaleId` | number | sim | ID da fatura principal, caso a atual seja um OrderBump (nullable) |
| `data.paid` | object | não | Valor pago da fatura |
| `data.paid.currency` | string | não | Moeda do pagamento |
| `data.paid.value` | number | não | Valor total pago |
| `data.items` | array | sim | Itens da fatura |
| `data.items[].productId` | string | sim | Id do produto |
| `data.items[].name` | string | sim | Nome do produto |
| `data.items[].parentId` | string | não | Id do produto pai (nullable) |
| `data.items[].refundPeriod` | object | sim | Periodo de reembolso |
| `data.items[].refundPeriod.durationType` | string | sim | Tipo de duração |
| `data.items[].refundPeriod.value` | number | sim | Tempo de duração |
| `data.items[].price` | object | sim | Preço do item |
| `data.items[].price.currency` | string | sim | Moeda que o item foi oferecido |
| `data.items[].price.value` | number | sim | Valor do item |
| `data.items[].coupon` | object | não | Cupom aplicado (nullable) |
| `data.items[].coupon.id` | string | não | Id do cupom (nullable) |
| `data.items[].coupon.key` | string | não | Chave do cupom (nullable) |
| `data.items[].coupon.discount` | object | não | Desconto do cupom |
| `data.items[].coupon.discount.currency` | string | não | Moeda do desconto aplicado |
| `data.items[].coupon.discount.value` | number | não | Valor do desconto aplicado |
| `data.items[].partnerId` | string | não | Id do parceiro (nullable) |
| `data.items[].billingType` | string | sim | Tipo de cobrança — enum: `recurrence`, `single`, `free`, `other`, `unknown` |
| `data.items[].skuReference` | string | não | Referência externa (nullable) |
| `data.items[].isBump` | boolean | sim | Se o item é bump |
| `data.totalItems` | number | sim | Total de itens da fatura |
| `data.paidAt` | string | não | Data de pagamento da fatura (nullable) |
| `data.paymentMethod` | string | não | Método de pagamento — enum: `bankslip`, `pix`, `creditCard`, `combinedPayment`, `installmentBankslip`, `unknown` |
| `data.transaction` | object | não | Detalhes da transação (nullable) |
| `data.transaction.id` | string | não | Id da transação |
| `data.transaction.key` | string | não | Chave da transação |
| `data.student` | object | sim | Dados do estudante (nullable) |
| `data.student.id` | string | sim | Id do estudante |
| `data.student.name` | string | sim | Nome do estudante |
| `data.student.document` | string | não | Documento do estudante (nullable) |
| `data.student.email` | string | sim | Email do estudante |
| `data.student.phone` | string | não | Telefone do estudante (nullable) |
| `data.student.phone2` | string | não | Telefone do estudante (nullable) |
| `data.student.cellphone` | string | não | Celular do estudante (nullable) |
| `data.contract` | object | não | Contrato da fatura (nullable) |
| `data.contract.id` | string | não | Id do contrato |
| `data.contract.isUnlimitedInstallments` | boolean | não | Indica se o contrato é PSL (parcelamento sem limite) |
| `sentDate` | string | sim | Data do envio do evento |

### D.4 `myeduzz.invoice_refunded` — campos adicionais de reembolso

| Campo | Tipo | Obrig. | Descrição oficial |
|---|---|---|---|
| `data.status` | string | sim |  |
| `data.refundedAt` | string | não | Data de reembolso da fatura |
| `data.refund` | object | sim | Informações do reembolso |
| `data.refund.type` | string | sim | Tipo de reembolso — enum: `partial`, `common` |
| `data.refund.createdAt` | string | sim | Data da solicitação do reembolso |
| `data.refund.refundedAt` | string | sim | Data da realização do reembolso |
| `data.refund.currency` | string | sim | Moeda do reembolso |
| `data.refund.value` | number | sim | Valor do reembolso |
| `data.refund.reason` | string | sim | Motivo do reembolso |
| `data.refund.refundBy` | string | sim | Nome de quem solicitou reembolso |

### D.5 `myeduzz.invoice_chargeback` — campos de status e chargeback

| Campo | Tipo | Obrig. | Descrição oficial |
|---|---|---|---|
| `data.status` | string | sim | Status da fatura — enum: `paid`, `waitingRefund`, `refunded` |
| `data.chargeback` | object | não | Detalhes sobre o chargeback (nullable) |
| `data.chargeback.status` | string | não | Status do chargeback — enum: `pendingDocuments`, `underReview`, `rejected`, `refunded`, `unknown` |
| `data.chargeback.createdAt` | string | não | Data de início |
| `data.chargeback.limitDate` | string | não | Data limite para envio de documentação (nullable) |
| `data.chargeback.finishedAt` | string | não | Data de finalização (nullable) |

### D.6 `myeduzz.invoice_canceled` — campos de identificação

| Campo | Tipo | Obrig. | Descrição oficial |
|---|---|---|---|
| `data.id` | string | sim |  |
| `data.status` | string | sim |  |
| `data.transaction` | object | não | Detalhes da transação (nullable) |
| `data.transaction.id` | string | não | Id da transação |
| `data.transaction.key` | string | não | Chave da transação |
| `data.postback` | string | não | Url de postback configurada (nullable) |
| `data.contract` | object | não | Contrato da fatura (nullable) |
| `data.contract.id` | string | não | Id do contrato |
| `data.contract.isUnlimitedInstallments` | boolean | não | Indica se o contrato é PSL (parcelamento sem limite) |
