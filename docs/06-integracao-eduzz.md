# 06 · Integração com a Eduzz

> Baseado **somente em fontes oficiais** da Eduzz, consultadas em 16/11/2026 (portal de
> desenvolvedores, especificação OpenAPI oficial e central de ajuda). O relatório completo, com
> todas as URLs e citações literais, está em [`anexos/eduzz-pesquisa-oficial.md`](anexos/eduzz-pesquisa-oficial.md).
> Nada aqui foi obtido por *scraping* ou engenharia reversa de endpoints privados.

## 1. O que a Eduzz oferece oficialmente

| Tema | Situação | Fonte |
|---|---|---|
| Portal e API pública | `https://developers.eduzz.com` · base `https://api.eduzz.com` · aplicativos e webhooks em `https://console.eduzz.com` · OpenAPI em `https://developers.eduzz.com/api/openapi` | documentado |
| Produto de ingressos | **Eduzz Eventos** (na API e nos webhooks ainda se chama **Blinket**) | documentado |
| Autenticação | OAuth2 (*authorization code* para contas de terceiros; `client_credentials` para a própria conta); token pessoal só para testes; escopos por rota (`blinket_read`, `blinket_write`, `myeduzz_sales_read`, `webhook_read`, `webhook_write`…) | documentado |
| Participantes | `GET /blinket/v1/attendance-list/by-event/:id` — nome, e-mail, documento (`cpf` ou `passport`), telefone, `inviteKey`, status, ingresso, fatura e dados do comprador; filtro incremental `modifiedAtGte`; limite de 30 requisições/minuto | documentado |
| Check-in por API | `PUT /blinket/v1/attendance-list/check-in` (faz/desfaz por `inviteKey`) | documentado — resposta para ingresso **já** com check-in não é descrita |
| Webhooks de ingresso | `blinket.attendance_added`, `_assigned`, `_edited`, `_canceled`, `_checkin`, `blinket.attendances_printed`, `blinket.attendance_tag_changed`, `blinket.ticket_edited` | documentado |
| Webhooks de fatura | `myeduzz.invoice_paid`, `_refunded`, `_chargeback`, `_canceled`, `_waiting_refund`… | documentado |
| Autenticidade do webhook | cabeçalho `x-signature` = HMAC-SHA256 do corpo com a chave secreta | documentado (codificação hexadecimal aparece só em captura de tela) |
| Exportações do produtor | participantes em "PDF ou XLS"; vendas em relatório "simples ou detalhado" | existem, mas **os nomes das colunas não são documentados** |
| **Conteúdo do QR Code do ingresso** | — | **não documentado publicamente** |
| *Sandbox* | — | não documentado |
| API legada (`api2.eduzz.com`) | aviso oficial de descontinuação em 11/01/2027 | **não usar** |

Identificadores oficiais de um ingresso da Eduzz: **`inviteKey`** ("número/código do ingresso",
visível ao participante), **`participant.id`** (UUID único do ingresso) e **`invoiceId`** (fatura).
Uma fatura pode conter vários ingressos; o titular do ingresso (participante) pode ser diferente do comprador.

## 2. O que a plataforma faz hoje (v1)

1. **Origem identificada.** Todo ingresso tem `source` (`SPREADSHEET` ou `EDUZZ`). Ao importar, o
   administrador indica que o arquivo veio da Eduzz.
2. **Identificadores originais guardados.** `tickets.external_order_id` (fatura/pedido) e
   `tickets.external_ticket_id` (código do ingresso — `inviteKey`). Índice único por
   `(evento, origem, identificador do ingresso)`: o mesmo ingresso externo nunca entra duas vezes.
3. **Vínculo seguro ingresso ↔ cliente.** O ingresso externo é ligado ao cliente pelo CPF/CNPJ da
   linha importada; a titularidade só muda por nova importação ou correção do administrador, com auditoria.
4. **Reconciliação por reimportação.** Reenviar a exportação atualizada cria só o que é novo,
   preenche campos vazios e aplica mudanças de situação (ex.: ingresso reembolsado passa a "não
   autorizado"), sem tocar em ingresso já validado. Tudo fica registrado linha a linha.
5. **Mapeamento tolerante.** Como a Eduzz não documenta as colunas das exportações, nada é fixo: a
   detecção usa sinônimos dos termos oficiais ("código/nº do ingresso", "nome do participante",
   "CPF/CNPJ", "número da fatura", "nome do ingresso", "status do ingresso"…) e o administrador
   confirma na tela de mapeamento. Arquivo `.xls` antigo é recusado com a instrução "salve como .xlsx".
   Cabeçalhos reconhecidos (sem acento, caixa ou pontuação; CSV com BOM e `;`):
   - código do ingresso: "Nº/N°/Número do ingresso", "Código do ingresso", "Chave do ingresso", "ID do ingresso",
     "inviteKey", "Ingresso nº"; "Código" sozinho só vale se não houver coluna mais específica;
     "ID do participante" (UUID) só como último recurso;
   - nome ("Nome", "Nome do participante", "Participante"), e-mail, CPF/CNPJ/"Documento", telefone/"Celular"
     (com ou sem "do participante"); tipo de ingresso ("Ingresso", "Tipo de ingresso", "Nome do ingresso",
     "Ticket", "Lote"), nunca confundido com o código; situação ("Status", "Situação", "Status do ingresso");
   - fatura ("Fatura", "Nº/Número da fatura", "invoiceId"). Colunas do **comprador** ("Nome/E-mail/CPF do
     comprador", "Buyer …") não substituem as do participante: o titular é sempre o participante.
   - Situação: confirmed/presence_confirmed/paid/Atribuído → autorizado; cancelado/reembolsado/refunded/
     locked/Não atribuído → não autorizado. CPF com zero à esquerda perdido pelo Excel é recomposto e validado;
     telefone com +55/parênteses é normalizado. O UUID do participante não é guardado (não há campo no schema).
6. **Dois tipos de QR, distinguidos internamente.**
   - **Nativo** (`CRD1:…`): emitido por nós após o primeiro acesso; validação direta.
   - **Externo**: qualquer outro conteúdo. Nunca é presumido válido. O texto lido gera, nesta ordem, até 20
     candidatos a código: (1) o texto inteiro aparado; (2) se for URL, parâmetros `inviteKey`, `invite_key`,
     `invite`, `code`, `codigo`, `ticket`, `ingresso`, `key` e os segmentos do caminho (do fim para o começo);
     (3) se for JSON, campos `inviteKey`/`code`/`ticket`; (4) partes separadas por `|`, `:`, `;`, `,`;
     (5) tokens `4 dígitos + 6 letras`, `6 a 9 dígitos` ou UUID. Cada candidato é comparado de forma **exata**
     (maiúsculas e minúsculas aceitas; sem busca parcial) com os códigos importados do evento
     (`external_ticket_id`). O primeiro que casa com **um único** ingresso vence; nenhum ou mais de um
     (ambíguo) → inválido, sem revelar dados. Achou → por padrão o operador confere o documento do titular e
     confirma o credenciamento (`events.external_qr_requires_confirmation`). O conteúdo lido nunca é gravado.
   - Os dois caminhos terminam no mesmo motor transacional de validação única.
7. **Busca da porta com os critérios do check-in oficial.** Além de nome e CPF/CNPJ, a busca manual
   aceita o código do ingresso de origem e o número da fatura/pedido.

**Limite que precisa ser dito ao organizador:** como o formato do QR emitido pela Eduzz não é
público, **não garantimos que ele seja lido pela plataforma**. A leitura só funciona se o QR da
Eduzz contiver o código do ingresso importado, puro ou dentro de URL, JSON ou texto composto como acima.
QR com **token assinado/JWT** (sem o código visível) continua sem leitura: use a busca manual. O caminho garantido é o QR nativo (após o
primeiro acesso) ou a busca manual por CPF/CNPJ, código do ingresso ou fatura.

Outros limites da v1: a planilha é uma fotografia (reembolsos e transferências posteriores só chegam
com nova importação — reimportar pouco antes da abertura dos portões); participantes identificados
por passaporte não têm CPF/CNPJ e não são importados.

## 3. Próxima etapa prevista — sincronização por API e webhooks oficiais

Pré-requisito: o organizador cria um aplicativo em `console.eduzz.com` (ou autoriza o nosso por OAuth2).

| Passo | Mecanismo oficial |
|---|---|
| Carga inicial e reconciliação periódica | `GET /blinket/v1/events` → `GET /blinket/v1/attendance-list/by-event/:id` paginado, incremental por `modifiedAtGte`, respeitando 30 req/min |
| Atualização quase em tempo real | webhooks `blinket.attendance_added/_assigned/_edited/_canceled` e `myeduzz.invoice_refunded/_chargeback/_canceled` |
| Receptor de webhook | ler o corpo bruto, validar `x-signature` (HMAC-SHA256) em tempo constante, gravar o evento com id único (idempotência), responder 200 e processar em segundo plano; tolerar duplicatas e fora de ordem |
| Bloqueio automático | participante `refunded`/cancelado ou fatura estornada → ingresso `REVOKED` |
| Devolver o check-in à Eduzz (opcional) | `PUT /blinket/v1/attendance-list/check-in` com o `inviteKey`, em fila, **depois** da validação local |

O que o desenho atual já deixa pronto para isso: `source = EDUZZ`, identificadores externos com
unicidade, situação `REVOKED` reversível, motor de validação independente da origem e módulo
`apps/api/src/modules/integrations/eduzz` reservado. O que será acrescentado: colunas
`external_participant_id` e `events.eduzz_event_id`, tabela de eventos de webhook recebidos e
armazenamento cifrado das credenciais OAuth. **A validação única continua sendo nossa, no
PostgreSQL** — a API da Eduzz não documenta o que responde para ingresso já utilizado.

## 4. Perguntas a confirmar com a Eduzz antes da etapa de API

1. Qual é o conteúdo do QR Code do ingresso? Equivale ao `inviteKey`? Sistemas de terceiros podem lê-lo?
2. Quais são as colunas das exportações de participantes e de vendas? O arquivo é `.xls` ou `.xlsx`?
3. Existe ambiente de homologação?
4. Qual a validade do *access token* e o comportamento ao exceder o limite de taxa?
5. O `x-signature` é o hexadecimal do HMAC-SHA256 do corpo bruto? Qual o tempo limite de resposta?
6. O endpoint de check-in é idempotente? O que devolve para ingresso já validado?
7. Reembolso/estorno dispara `blinket.attendance_canceled`?
8. O `inviteKey` é único globalmente ou por evento?
