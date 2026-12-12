# 04 · Regras de negócio e fluxos dos três perfis

> **O produto virou o Mirante (17/11/2026).** O app agora é só da equipe (credenciamento + vendas do BRL Experience);
> a área do cliente foi removida, os perfis passaram a ser vários por pessoa e o check-in é por dia. Onde houver
> conflito, **[docs/mirante/README.md](mirante/README.md) prevalece** sobre este documento.

## 1. Perfis e permissões (RBAC)

Código: `ADMIN`, `CREDENTIALER`, `CUSTOMER` — na interface: Administrador, Credenciador, Cliente.
A autorização é **sempre** decidida no backend (guardas globais); o frontend apenas esconde o que o
perfil não pode usar. Toda rota exige sessão, salvo as marcadas `@Public()`; toda rota autenticada
declara explicitamente os perfis aceitos (`@Roles(...)`) — um teste automatizado percorre os
controladores e falha se alguma rota ficar sem declaração.

| Recurso | Administrador | Credenciador | Cliente |
|---|:-:|:-:|:-:|
| Dashboard administrativo | ✔ | — | — |
| Usuários (criar, editar, ativar/desativar, redefinir acesso, excluir) | ✔ | — | — |
| Clientes (listar, detalhar, editar contato, revelar documento, redefinir acesso) | ✔ | — | — |
| Busca de clientes para credenciamento | ✔ | ✔ | — |
| Ingressos (listar, detalhar, revogar/restaurar, reemitir QR) | ✔ | — | — |
| **Validar ingresso** (QR, código, busca manual) | ✔ | ✔ | — |
| Histórico de credenciamentos | todos | só os próprios | — |
| Dashboard do credenciador | ✔ | ✔ | — |
| Importação de planilhas | ✔ | — | — |
| Auditoria | ✔ | — | — |
| Configuração do evento | ✔ | leitura básica | leitura básica |
| Meu ingresso / QR Code | — | — | ✔ (apenas os seus) |
| Perfil (dados, senha, sessões, sair) | ✔ | ✔ | ✔ |

Regras de objeto: as rotas do cliente **não recebem identificadores** — tudo é derivado da sessão
(`/tickets/mine`, `/profile`), o que elimina por construção o acesso a dados de outro cliente.
O credenciador nunca recebe documento completo, e-mail ou telefone: só nome, documento mascarado,
categoria e situação do ingresso.

## 2. Fluxos do cliente

### 2.1 Primeiro acesso

Nenhum e-mail é enviado: o cliente prova a titularidade com o **CPF/CNPJ + um dado da compra** (o e-mail, o
telefone ou o número do pedido que vieram na planilha importada).

```mermaid
sequenceDiagram
  actor C as Cliente
  participant W as PWA
  participant A as API
  C->>W: CPF/CNPJ + "dado da compra"
  W->>A: POST /auth/first-access {document, proof}
  alt documento autorizado E a prova confere
    A-->>W: 200 flowToken (15 min, uso único) + nome (pode ser null) + documento mascarado + ticketCount
    C->>W: confere os dados, informa o nome se faltar, cria senha + aceita termos
    W->>A: POST /auth/first-access/complete {flowToken, name?, password, ...}
    A-->>W: 201 sessão criada · conta criada · ingresso digital emitido
  else qualquer outro caso
    A-->>W: 404 "Não encontramos uma autorização de ingresso vinculada aos dados informados…"
  end
```

Decisões (e por quê):

- **A prova é o fator secreto.** O CPF/CNPJ sozinho não é segredo no Brasil; quem o conhecesse poderia tomar o
  ingresso de outra pessoa. O campo único "Dado da compra" (ajuda: *"o e-mail, o telefone ou o número do pedido
  informados na compra"*) é conferido, em tempo constante e **sem revelar qual campo bateu**, contra:
  e-mail do cadastro (sem caixa, `trim`); telefone (só dígitos; aceita com ou sem DDI 55, comparando os últimos 10-11
  dígitos); ou o `external_order_id` de qualquer ingresso autorizado do cliente (exato após `trim`, sem caixa).
  Os dados do titular (nome, documento mascarado) só aparecem **depois** da prova conferida.
- **Sem oráculo de CPF.** Documento inexistente, sem ingresso autorizado (`PENDING`/`VALIDATED` em evento `ACTIVE`),
  prova que não confere e cadastro sem nenhum dado de prova devolvem a **mesma** resposta (`404
  FIRST_ACCESS_NOT_AUTHORIZED`, mesma mensagem, mesmo trabalho criptográfico e de banco). Ninguém descobre se um
  CPF/CNPJ está na base sem conhecer também um dado da compra.
- A mensagem exibida é a especificada: *"Não encontramos uma autorização de ingresso vinculada aos dados informados.
  Verifique as informações ou entre em contato com a organização do evento."*
- Cadastro importado **sem e-mail, telefone nem pedido**: política `FIRST_ACCESS_NO_PROOF_POLICY` — `DENY` (padrão:
  o cliente é orientado a procurar a organização; continua podendo ser credenciado na porta pela busca manual) ou
  `ALLOW` (aceita só o documento). **Risco do `ALLOW`:** qualquer pessoa que saiba o CPF/CNPJ desse cliente assume a
  conta e o ingresso digital; a organização só deve ativá-lo conscientemente.
- Conta já existente: `409 ACCOUNT_ALREADY_EXISTS` **somente** quando documento **e** prova conferem (orienta a entrar
  ou procurar a organização para redefinir a senha).
- Força bruta: só tentativas que **falharam** contam. Por documento (hash): 5 provas erradas por hora com bloqueio de
  1 h; teto de 10 falhas por cliente em 24 h (chave pelo hash do documento, igual para quem não existe); por IP: 60
  falhas por hora com bloqueio de 1 h. As tentativas por documento e por IP são reservadas antes da comparação (tentativas
  paralelas não multiplicam os palpites); um acerto zera o contador do documento e devolve a reserva do IP.
- Número do pedido como prova: o credenciador **não** recebe `externalOrderId` na busca da porta (só ADMIN), e pedido
  presente em ingressos de mais de um cliente (fatura compartilhada) não vale como prova. Risco residual: quem fez a compra conhece o pedido (e o e-mail/telefone informados) e, se for titular
  de um ingresso sozinho na fatura, pode ativar a conta de quem consta como titular; o admin pode redefinir o acesso se houver abuso.
- `first_access_flows` é só o token de curta duração entre os dois passos: 15 min, uso único, consumo atômico no
  `complete`; um novo passo 1 invalida o token anterior do mesmo cadastro. O token inválido/expirado/usado responde
  `410 FIRST_ACCESS_FLOW_EXPIRED`.
- Ao concluir: cria `users` (perfil `CUSTOMER`, vinculado ao `customer`; copia o e-mail do cadastro quando existir,
  senão `users.email` fica nulo), registra aceite dos termos, **emite o ingresso digital** (token/QR) de cada ingresso
  autorizado do cliente e abre a sessão. Tudo em uma transação.

### 2.2 Login e recuperação de senha

- Campo único "CPF, CNPJ ou e-mail" + senha. Com `@` → equipe (e-mail); caso contrário → cliente (documento).
- Erro sempre genérico ("Dados de acesso inválidos"). Conta desativada só é informada a quem acertou a senha.
- **Recuperação de senha somente pelo administrador** (não há envio de e-mail nem "esqueci minha senha" automático).
  `/recuperar-senha` é uma página informativa: o cliente procura a organização (contato de `GET /public/config`
  `supportContact`); a equipe pede a um administrador.
  - Equipe: "Redefinir acesso" em `/admin/usuarios` (`POST /users/:id/reset-access`).
  - Cliente: "Redefinir acesso do cliente" no detalhe do cliente (`POST /customers/:id/reset-access`, só `ADMIN`,
    exige conta existente). Nos dois casos: senha temporária `XXXX-XXXX-XXXX` válida por 72 h, troca obrigatória no
    próximo login, encerra as sessões, limpa os bloqueios de login, auditoria `user.access_reset` (para o cliente, a
    entidade é o cliente). A senha é exibida uma única vez ao administrador.

### 2.3 Meu ingresso

- Lista os ingressos do cliente (normalmente um). Cada cartão mostra nome/razão social, evento,
  categoria, situação, o **QR Code** (preto no branco, nível Q), o **código digitável**
  (`XXXXX-XXXXX`) e as instruções de apresentação.
- Modo apresentação: QR em tela cheia sobre branco, *wake lock* para a tela não apagar e aviso para
  aumentar o brilho (a web não controla o brilho do aparelho).
- O ingresso do próprio cliente fica em cache local para abrir sem internet **apenas para exibição**
  — quem decide a validade é sempre o servidor, no aparelho do credenciador.
- Ingresso `VALIDATED` mostra "Utilizado em dd/mm às hh:mm"; `REVOKED` mostra "Sem autorização" e não exibe QR.
- Perfil: vê dados, altera telefone e senha, encerra sessões, sai. **Nome, documento e e-mail não
  são alteráveis pelo cliente** (definem a titularidade); a correção é
  feita pela organização, com registro em auditoria.

## 3. Fluxos do credenciador

### 3.1 Validar por QR Code (fluxo principal: 1 toque + 1 leitura)

1. Toca em **VALIDAR INGRESSO** (botão central, sempre visível). O toque destrava o áudio e pede a câmera.
2. Aponta para o QR. Ao decodificar: pausa o leitor, vibra, mostra "Verificando…".
3. `POST /tickets/validate` com o conteúdo lido e um `requestId` novo.
4. Resultado em tela cheia (verde / âmbar / vermelho) com som distinto. "Próximo ingresso" volta ao leitor (no estado VÁLIDO volta sozinho em 4s).

Proteções da interface: o mesmo conteúdo é ignorado por 3s após uma leitura; nenhuma leitura é
aceita enquanto há requisição em andamento; **sem conexão o leitor não valida** e exibe "Sem conexão
— a validação exige o servidor" (nunca há validação offline nem fila local).

Alternativas no próprio leitor: trocar câmera, lanterna (quando o aparelho permite), **digitar código**
(o `XXXXX-XXXXX` exibido sob o QR do cliente) e **buscar cliente**.

### 3.2 Busca manual

`GET /customers/search?q=` com *debounce* de 250ms: dígitos → prefixo do documento; texto → nome
(sem acento, "contém"). Resultado: nome, documento mascarado e os ingressos do evento com situação.
Ao selecionar, mostra os dados e, se houver ingresso `PENDING`, o botão **CONFIRMAR CREDENCIAMENTO**
(que chama o mesmo motor com `method: MANUAL`). Vale para cliente que nunca fez primeiro acesso
(Regra 6) e para ingresso sem QR disponível (Regra 7).

### 3.3 Início e histórico

Contador de ingressos validados por ele (total e hoje), progresso do evento, últimas validações
(nome, documento mascarado, horário, situação) e histórico paginado com filtro.

## 4. Fluxos do administrador

Dashboard (indicadores e gráficos ao vivo, atualização a cada 5s), usuários, clientes, ingressos,
importações, histórico geral, auditoria, configuração do evento — e o **mesmo** fluxo de validação
do credenciador.

### 4.1 Usuários

- Perfis criáveis: `ADMIN` e `CREDENTIALER` (contas de cliente nascem só no primeiro acesso).
- Criar e "redefinir acesso" geram uma **senha temporária forte exibida uma única vez**; o usuário
  é obrigado a trocá-la no primeiro login (bloqueio no backend). Redefinir encerra as sessões.
- Desativar encerra as sessões imediatamente. Não é possível desativar/rebaixar/excluir a si mesmo
  nem o **último administrador ativo**.
- Excluir só é permitido para quem não tem histórico (validações, importações); caso contrário → desativar.

### 4.2 Importação de planilhas

```mermaid
stateDiagram-v2
  [*] --> UPLOADED: envio + leitura do arquivo
  UPLOADED --> VALIDATED: mapeamento de colunas + análise (simulação)
  VALIDATED --> VALIDATED: ajustar mapeamento e reanalisar
  VALIDATED --> PROCESSING: confirmar
  PROCESSING --> COMPLETED
  PROCESSING --> FAILED
  UPLOADED --> CANCELED
  VALIDATED --> CANCELED
```

1. **Envio** (`POST /imports`, XLSX ou CSV, até 10 MB / 50.000 linhas): valida extensão **e**
   conteúdo real, lê cabeçalhos e linhas para a área de preparo e sugere o mapeamento.
2. **Mapeamento** (`PUT /imports/:id/mapping`): o admin confirma/ajusta, referenciando as colunas
   pelo índice. O único campo indispensável é o *documento* — a planilha não é obrigada a ter os
   demais. Opcionais: nome, e-mail, telefone, nº do pedido, identificador do ingresso (Eduzz),
   categoria, situação de autorização. Sem nome, o cliente entra com aviso (`NAME_MISSING`), aparece
   como "Nome não informado" e informa o nome ao concluir o primeiro acesso. Se houver coluna de
   situação, cada valor distinto é classificado como "autorizado" ou "não autorizado"
   (pré-sugerido). Sem a coluna, todas as linhas são autorizadas.
3. **Análise** (simulação, nada é gravado nas tabelas de negócio): cada linha recebe
   `NEW` · `NEW_TICKET` · `UPDATE` · `UNCHANGED` · `DUPLICATE_IN_FILE` · `INVALID`, com erros e avisos.
4. **Prévia e relatório**: contadores, linhas paginadas por situação, relatório de erros baixável (CSV).
5. **Confirmação** (`POST /imports/:id/confirm`): processamento em lotes transacionais, com progresso.
6. **Resumo**: criados, atualizados, ignorados, com erro.

Regras de duplicidade e preservação:

| Situação | Tratamento |
|---|---|
| Documento inválido ou ausente | linha `INVALID`, não importada |
| Nome ausente | linha importada com aviso; nome fica em branco até o primeiro acesso ou correção pelo admin |
| Mesmo documento repetido no arquivo, **sem** nº de pedido/ingresso que diferencie | primeira ocorrência vale; demais `DUPLICATE_IN_FILE` |
| Mesmo documento com identificadores de ingresso (ou pedidos) diferentes | ingressos distintos do mesmo cliente |
| Mesmo identificador de ingresso para documentos diferentes | `INVALID` (conflito) |
| Cliente já cadastrado, ingresso novo no evento | `NEW_TICKET`; dados do cliente **não são sobrescritos** — só campos vazios são preenchidos |
| Ingresso já existente | `UNCHANGED`, ou `UPDATE` se a situação de autorização mudou ou há campo vazio a preencher |
| Planilha revoga ingresso **já validado** | nada muda; aviso no relatório |
| Nome diferente do cadastrado | mantém o cadastrado; aviso |
| E-mail/telefone inválido | campo ignorado; aviso (a linha é importada) |

Toda alteração feita por uma reimportação fica registrada na linha da importação e na auditoria;
nada é apagado.

## 5. Ingressos e QR Code

### 5.1 Origens (Regra 1)

- **A — autorização importada:** o ingresso nasce na importação (`source` = `SPREADSHEET` ou `EDUZZ`),
  já credenciável pela busca manual.
- **B — ingresso digital:** quando o cliente conclui o primeiro acesso, o mesmo ingresso ganha a
  credencial digital (QR nativo + código curto; `digital_issued_at`).

As duas formas passam pelo **mesmo motor de validação**.

### 5.2 QR nativo

- Conteúdo: `CRD1:` + 32 caracteres Base32 Crockford (160 bits). Ex.: `CRD1:7K2M9QXD4T8VB3NW6HJ5RZ0YPA1CE2GF`.
  Só maiúsculas e dígitos → o QR usa o modo alfanumérico (símbolo menor, módulos maiores, leitura mais rápida).
- Nenhum dado pessoal, nenhum identificador sequencial, nada derivável do CPF/CNPJ.
- Token = `Base32(HMAC-SHA256(QR_TOKEN_SECRET, "qr:v1" ‖ ticket.id ‖ nonce ‖ versão))[0..160 bits]`.
  O banco guarda apenas `SHA-256(token)`.
- Código curto digitável: 10 caracteres (50 bits), derivado com outro rótulo de domínio
  (`"code:v1"`), exibido como `XXXXX-XXXXX`; na digitação `O→0`, `I/L→1`, hífens e espaços são ignorados.
- Reemissão (admin, só para `PENDING`): incrementa a versão → o QR antigo deixa de valer.

### 5.3 QR externo (Eduzz)

Um QR que não começa com `CRD1:` é tratado como **externo** e nunca é presumido válido: o conteúdo
lido é comparado, de forma exata, com os identificadores de ingresso importados para o evento.
Se localizar um ingresso, o padrão do evento (`external_qr_requires_confirmation`) é devolver
`NEEDS_CONFIRMATION`: o credenciador confere o documento do titular e toca em CONFIRMAR
CREDENCIAMENTO. Detalhes e limites em `06-integracao-eduzz.md`.

## 6. Motor de validação (Regras 2 a 7)

Entrada `POST /tickets/validate`:
`{ method: 'QR', payload, confirm?, requestId }` · `{ method: 'CODE', code, requestId }` · `{ method: 'MANUAL', ticketId, requestId }`

```text
1. Autenticação + perfil (ADMIN | CREDENTIALER) + usuário ativo.
2. Idempotência: se já existe tentativa deste usuário com este requestId → devolve o mesmo resultado.
3. Resolução do ingresso
   QR nativo  → SHA-256(token) → tickets.token_hash
   QR externo → identificador importado (external_ticket_id) do evento
   CODE       → SHA-256(código normalizado) → tickets.short_code_hash
   MANUAL     → tickets.id
   não achou / malformado / de outro evento → INVALID (só auditoria)
4. Ingresso REVOKED → registra tentativa (outcome REVOKED) → INVALID / NOT_AUTHORIZED
5. QR externo sem confirm=true (quando o evento exige) → NEEDS_CONFIRMATION (nada muda)
6. Transação:
     UPDATE tickets SET status='VALIDATED', validated_at=now()
      WHERE id=$1 AND status='PENDING' RETURNING …
     1 linha  → INSERT ticket_validations (APPROVED) + auditoria → VALID
     0 linhas → relê o ingresso: VALIDATED → INSERT (DUPLICATE) → ALREADY_USED
                                 REVOKED   → INSERT (REVOKED)   → INVALID
```

- **Concorrência (Regra 4):** o `UPDATE` condicional é atômico; sob READ COMMITTED a segunda
  transação espera o bloqueio da linha, reavalia `status='PENDING'` e não altera nada. O índice
  único parcial em `ticket_validations` é a segunda barreira.
- **Sem confiança no cliente:** o conteúdo do QR só serve para localizar o ingresso; nome, situação e
  autorização vêm do banco.
- **Resultados:**

| `outcome` | Tela | Dados exibidos |
|---|---|---|
| `VALID` | verde — INGRESSO VÁLIDO | nome/razão social, documento mascarado, categoria, situação de autorização, data e hora da validação |
| `ALREADY_USED` | âmbar — INGRESSO JÁ UTILIZADO | data e hora da **primeira** validação, nome do credenciador responsável ("por você", quando for o caso); não há segunda validação |
| `INVALID` | vermelho — INGRESSO INVÁLIDO | mensagem explicativa (não encontrado · sem autorização · de outro evento · código ilegível) |
| `NEEDS_CONFIRMATION` | folha neutra | dados do titular + CONFIRMAR CREDENCIAMENTO |

- **Histórico (Regra 5):** `ticket_validations` e `audit_logs` são *append-only* por *trigger*; não
  existe rota de edição ou exclusão de validação para nenhum perfil.
- **Estorno de validação** não existe na v1 (decisão consciente: mantém a invariante simples e
  auditável). Fica registrado como evolução possível.

## 7. Máscara de documentos

| Tipo | Completo | Mascarado |
|---|---|---|
| CPF | `123.456.789-09` | `***.456.789-**` |
| CNPJ | `12.345.678/0001-95` | `**.345.678/0001-**` |

A API devolve sempre o campo `documentMasked`. O documento completo só é devolvido ao próprio
titular (perfil) e ao administrador por ação explícita "revelar documento", que gera auditoria.

## 8. Ajustes da revisão do desenho (16/11/2026) — PREVALECEM sobre as seções anteriores

Resultado da revisão adversarial (segurança, integridade/concorrência, cobertura da especificação, UX de porta).

### 8.1 Credencial digital (QR) nasce com o ingresso
Todo ingresso recebe nonce, `token_hash` e `short_code_hash` **no momento da criação** (importação, seed,
transferência), via `TicketTokenService.issue` na mesma transação — a Regra 2 vale para todos os ingressos.
`GET /tickets/mine` é rede de segurança: emite o que faltar antes de responder. Reemitir troca a credencial.
`short_code_hash` = **HMAC** (chave derivada de `QR_TOKEN_SECRET`) do código normalizado — nunca SHA-256 puro
(50 bits seriam recuperáveis por força bruta a partir de um vazamento do banco). `token_hash` segue SHA-256 (160 bits).

### 8.2 Chave de reconciliação da importação (evita ingresso duplicado)
Índice único `(event_id, external_ticket_id) WHERE external_ticket_id IS NOT NULL` — **a origem não faz parte da
identidade**. Casamento de uma linha, avaliado na CONFIRMAÇÃO contra o estado atual do banco:
1. linha com código de ingresso → ingresso do evento com esse código; se não houver, ingresso do mesmo cliente
   SEM código e com o mesmo pedido (ou sem pedido) é **adotado** (preenche o código) em vez de criar outro;
2. linha sem código e com pedido → qualquer ingresso do cliente no evento com esse pedido;
3. linha sem código e sem pedido → qualquer ingresso do cliente no evento; só cria se não houver nenhum.
Linha que cria mais um ingresso para cliente que já tem ingresso no evento → aviso `ADDITIONAL_TICKET`.
Todo lote que cria ingressos começa com `pg_advisory_xact_lock` por evento; uma importação em `PROCESSING` por
evento (índice único parcial). Confirmar é compare-and-set (`UPDATE … WHERE status='VALIDATED'`).

### 8.3 Situação de autorização na reimportação
- Sem coluna de situação mapeada, a importação **não altera** a situação de ingressos existentes.
- Revogação registra a origem (`revoked_by_id` = usuário ou `revoked_import_id` = importação). A importação só
  restaura `REVOKED → PENDING` se a revogação veio de importação; revogação manual é mantida (aviso `REVOKED_MANUALLY`).
- A análise conta `revocations`, `restorations`, `holderChanges` e `withoutProof`; a confirmação com revogações
  usa diálogo de perigo mostrando o número. Clientes sem e-mail, telefone nem número do pedido → alerta "N clientes não poderão fazer o primeiro
  acesso; continuam credenciáveis pela busca manual" (aviso `PROOF_MISSING` por linha).
- **Transferência de titular** (mesmo código externo, outro CPF/CNPJ): só com `allowHolderChange=true`; ingresso
  PENDENTE muda de cliente por compare-and-set, recebe credencial nova (a antiga deixa de valer), aviso `HOLDER_CHANGED`,
  auditoria `ticket.transferred`. Ingresso VALIDATED nunca muda. Com a opção desligada → `EXTERNAL_TICKET_CONFLICT`.
- Opção `headerRow` (linha do cabeçalho; `null` = sem cabeçalho).

### 8.4 Integridade de estado do ingresso
Toda transição é compare-and-set (`updateMany({ where: { id, status } })` / `UPDATE … WHERE status = …`), nunca
"ler e depois gravar". **VALIDATED é terminal** (trigger no banco). `CHECK ((status='REVOKED') = (revoked_at IS NOT NULL))`.
`ticket_validations` ganha `event_id` (NOT NULL). Não há estorno de validação na v1 (decisão D14 mantida; procedimento
de incidente em docs/05).

### 8.5 Motor de validação — ordem definitiva (substitui o passo 2 de §6)
1. Resolver o ingresso **sem trava** (QR nativo → `token_hash`; CODE → HMAC do código; MANUAL → id; QR externo →
   `external_ticket_id` exato no evento). Evento precisa estar `ACTIVE` (senão 409 `EVENT_NOT_ACTIVE`).
2. Não localizado: QR nativo/código → `INVALID NOT_FOUND`; **QR externo → `INVALID UNRECOGNIZED` (tela NEUTRA
   "QR não reconhecido" com ação principal "Buscar cliente")**.
3. Transação READ COMMITTED com `SET LOCAL lock_timeout = '3s'`: `SELECT … FROM tickets WHERE id=$1 FOR NO KEY UPDATE`;
   procura `(validated_by_id, request_id)`: mesma linha de ingresso → devolve o resultado gravado (`replayed=true`);
   outro ingresso → **409 `REQUEST_ID_REUSED`**; credencial apresentada diferente da atual (reemitida) → `INVALID NOT_FOUND`.
4. `REVOKED` → INSERT `REVOKED` → `INVALID NOT_AUTHORIZED`; `VALIDATED` → INSERT `DUPLICATE` → `ALREADY_USED`
   (**sem pedir conferência**, mesmo para QR externo); `PENDING` + QR externo sem `confirm` (evento exige) →
   `NEEDS_CONFIRMATION`; senão `UPDATE … WHERE status='PENDING'` + INSERT `APPROVED` + auditoria.
5. Violação de unicidade tratada pelo nome da restrição: idempotência → reler e devolver o replay; um-aprovado → `ALREADY_USED`.
6. `ALREADY_USED` traz `secondsSinceFirstValidation` (tela: "Validado por você há N s" quando for o caso).
Limites por usuário: QR/código 120/min, MANUAL 30/min; busca da porta 60/min.

### 8.6 Leitor da porta (UX operacional)
- Uma tela de validação com modos **Câmera | Código** e atalho **Buscar**; a câmera fica ligada entre leituras
  (pausar = parar de decodificar); verificando/resultado/confirmação são camadas sobre o vídeo; wake lock enquanto aberto.
- Anti-releitura por **continuidade**: o último conteúdo lido fica bloqueado enquanto continuar visível e só volta a ser
  aceito após ≥ 1 s sem ser visto (ou outro código lido) — não por janela fixa de tempo.
- `requestId` nasce na leitura e é **reutilizado** nas repetições daquela leitura. Tempo limite de 6 s por tentativa;
  até 2 repetições automáticas ("Rede lenta, tentando de novo…"); esgotado → estado **"NÃO VERIFICADO"** (cor neutra,
  ações "Tentar de novo" com o mesmo requestId e "Buscar cliente"). 429/5xx também caem nesse estado.
- Estados do leitor com texto e ação: pedindo permissão · permissão negada (como liberar no iOS/Android + atalhos para
  Código e Buscar) · câmera em uso · sem câmera · iniciando · decodificador indisponível · ativo. Ao voltar do segundo
  plano religa câmera/áudio/wake lock; nunca reenvia leitura sozinho. Câmera escolhida lembrada no aparelho.
- Faixa "Último: Nome · categoria · hh:mm:ss · resultado" no leitor.
- **Sessão expirando na porta**: aviso com menos de 60 min para `expiresAt`; 401 durante a validação abre folha de
  reautenticação sobre o leitor (sem perder a leitura pendente) em vez de redirecionar ao login.

### 8.7 Busca da porta (substitui §3.2)
`classifySearchTerm` (packages/shared): CPF/CNPJ **completo e válido** → igualdade exata (nunca prefixo — prefixo
permitiria reconstruir documentos a partir da máscara); termo sem espaço com dígito (≥ 3) → igualdade exata com
`external_ticket_id` ou `external_order_id`; texto com ≥ 3 letras → nome sem acento "contém" (escapar `%` e `_`).
Resultado mostra também código de origem e pedido (não são dados pessoais). Na administração (`/customers`, `/tickets`)
o administrador pode usar prefixo de documento.

### 8.8 Sessões, login e conta
- Equipe: inatividade 12 h, limite absoluto **72 h** (cobre o evento). Cliente: até o fim do evento + 7 dias, nunca
  menos que 30/90 dias.
- Bloqueio de login por **(identificador + IP)** (5 falhas/15 min) e por identificador global com limite alto
  (50 falhas/15 min); por IP conta só falhas (1.000/15 min, pensado para NAT de evento). "Redefinir acesso" limpa os
  bloqueios do usuário. Primeiro acesso: ver §2.1 (a prova é o fator secreto; só falhas contam; 5/h por documento,
  10/24 h por cliente, 60/h por IP).
- Tela de login com seletor **Cliente (CPF/CNPJ) | Equipe (e-mail)** — o campo e a máscara seguem a escolha (lembrada no aparelho).
- Senha temporária da equipe: 12 caracteres sem ambiguidade em grupos `XXXX-XXXX-XXXX`, válida por 72 h.
- "Documento autorizado" no primeiro acesso = cliente com ao menos um ingresso `PENDING` ou `VALIDATED` em evento `ACTIVE`.
- Usuário CUSTOMER: nome/e-mail (pode ser nulo) têm como fonte o `customer`; alterações feitas pelo admin no cliente propagam para a conta.
- O passo 2 do primeiro acesso guarda o `flowToken` em `sessionStorage` (válido até expirar) para a página poder ser recarregada sem repetir a conferência.
- Logs: termos de busca (`q`, `search`) e corpos de autenticação nunca são registrados.

### 8.9 Ingresso do cliente sem internet
A última `MyTicketsResponse` fica salva por usuário no aparelho; a tela desenha a partir dela antes da rede. Falha de
rede ou 401 **não apagam** o cartão ("atualizado às …" / "Entre para atualizar"); só "Sair" apaga. Selo "Disponível sem
internet neste aparelho". Instalação da PWA oferecida após o primeiro acesso (nunca nas telas de porta); no iOS orientar
"abra pelo ícone e entre uma vez antes do evento"; navegador embutido de outro app → orientar abrir no Safari/Chrome.

### 8.10 Eventos e evento de vários dias
Só evento `ACTIVE` aceita credenciamento. A validação é única **por evento** (evento de vários dias não tem entrada por
dia na v1 — confirmar com o cliente). O administrador não pode arquivar/desativar o evento padrão sem antes definir outro.
