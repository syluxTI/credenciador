# 05 · Segurança e LGPD

Referências: OWASP Top 10 (2021), OWASP ASVS 4.0 nível 2, OWASP Cheat Sheets (Session Management,
CSRF, Authentication, File Upload, CSV Injection), LGPD (Lei 13.709/2018).

## 1. Modelo de ameaças (resumo)

| Ameaça | Controle principal |
|---|---|
| Reuso do mesmo ingresso (duas pessoas, mesmo QR; captura de tela) | validação única atômica no banco; segunda leitura mostra quem e quando validou |
| Falsificação de QR | token de 160 bits derivado por HMAC com segredo fora do banco; nada no QR é confiado |
| Tomada do ingresso de terceiros conhecendo o CPF | primeiro acesso exige CPF/CNPJ + um dado da compra (e-mail, telefone ou nº do pedido); a prova é o fator secreto, com limites só sobre falhas |
| Descoberta de CPFs/CNPJs cadastrados | resposta uniforme, limites por IP/documento, par documento + dado da compra obrigatório |
| Força bruta de senha / *credential stuffing* | Argon2id, bloqueio temporário por identificador, limites por IP, mensagens genéricas |
| Sequestro de sessão / CSRF / XSS | cookie `HttpOnly` + `Secure` + `SameSite=Strict`, token CSRF, CSP restritiva, React (escape por padrão) |
| Escalonamento de privilégio (credenciador → admin; cliente → outro cliente) | RBAC no backend com negação por padrão; rotas do cliente sem identificadores |
| Planilha maliciosa (fórmulas, *zip bomb*, arquivo disfarçado) | validação de assinatura, limites, leitura só de valores, saneamento, escape na exportação |
| Dois credenciadores no mesmo ingresso | `UPDATE … WHERE status='PENDING'` + índice único parcial |
| Credenciador adulterando histórico | tabelas *append-only* por *trigger*; não há rota de alteração |
| Vazamento do banco | senhas em Argon2id; tokens só em *hash*; QR não derivável sem `QR_TOKEN_SECRET` |
| Operação da porta derrubada por limite de taxa (todos atrás do mesmo IP do local) | limites por IP contam **falhas** e são folgados; os limites estritos são por identificador/usuário |

## 2. Autenticação e sessão

**Estratégia: sessão no servidor com token opaco em cookie** (em vez de JWT com *refresh*).
Motivos: revogação imediata (usuário desativado perde o acesso na requisição seguinte), nenhuma
credencial acessível a JavaScript, e nenhuma "dança de renovação" que possa deslogar um credenciador
no meio da fila quando a rede do evento oscila. A PWA e a API são servidas na **mesma origem**
(o contêiner web faz *proxy* de `/api`), então o cookie é sempre *first-party*.

| Item | Decisão |
|---|---|
| Token de sessão | 256 bits aleatórios (CSPRNG), Base64URL; no banco só o SHA-256 |
| Cookie | `__Host-crd_session` em produção (`Secure`, `HttpOnly`, `SameSite=Strict`, `Path=/`, sem `Domain`); `crd_session` sem `Secure` apenas em ambiente local HTTP |
| Validade | equipe: 12h de inatividade / 24h absoluto · cliente: 30 dias de inatividade / 90 dias absoluto (configurável) |
| Renovação/rotação | novo token a cada login, primeiro acesso e troca de senha (previne fixação); troca de senha encerra as demais sessões |
| Revogação | logout, desativação do usuário, "redefinir acesso" pelo admin (equipe ou cliente), "encerrar outras sessões" no perfil |
| CSRF | cabeçalho `X-CSRF-Token` obrigatório em `POST/PUT/PATCH/DELETE` autenticados (HMAC do id da sessão, entregue por `/auth/session`); checagem de `Origin`/`Sec-Fetch-Site` em toda requisição não segura, inclusive as públicas |
| Senhas | Argon2id (m=19 MiB, t=2, p=1 — mínimo OWASP, ajustável), *rehash* transparente; verificação "fantasma" quando o usuário não existe (tempo uniforme) |
| Política de senha | 8 a 128 caracteres, sem regras de composição; bloqueio de senhas comuns e de senhas que contenham e-mail/documento; medidor de força na interface |
| Senha temporária (equipe) | gerada pelo sistema, exibida uma vez, troca obrigatória no primeiro login (imposta no backend) |
| Recuperação | token de 256 bits, uso único, 30 min, só o *hash* no banco, resposta sempre igual, token no fragmento da URL |

### Limites e bloqueios (padrões; todos configuráveis)

| Fluxo | Chave | Limite | Efeito |
|---|---|---|---|
| Login | identificador (hash) | 5 falhas em 15 min | bloqueio de 15 min para aquele identificador (exista ou não) |
| Login | IP | 100 falhas em 15 min | bloqueio de 5 min |
| Primeiro acesso (passo 1) | documento (hash) | 5 tentativas com prova errada por hora (reservadas antes de comparar; um acerto zera) | bloqueio de 1h |
| Primeiro acesso (passo 1) | documento (hash) | 10 falhas em 24 h (teto por cliente) | bloqueio de 24 h |
| Primeiro acesso (passo 1) | IP | 60 **falhas** por hora (reservado antes da comparação; acerto devolve) | bloqueio de 1 h |
| Primeiro acesso (passo 2) | token | 15 min, uso único (consumo atômico) | 410 |
| Validação de ingresso | usuário | 240 por minuto | 429 |
| Envio de planilha | usuário | 20 por hora | 429 |
| API em geral | IP (anônimo) / sessão | 300 / 900 por minuto | 429 |

Nota: o nº do pedido é um "dado da compra" e não é segredo forte: é oculto ao credenciador e ignorado quando a fatura é compartilhada entre clientes, mas quem fez a compra o conhece (risco residual aceito; recuperação pelo admin).

Os contadores sensíveis ficam no PostgreSQL (`rate_limits`) — valem entre réplicas e sobrevivem a reinícios.

## 3. Proteção da API

- **Validação de entrada:** todo corpo, *query* e parâmetro passa por *schema* Zod (os mesmos do frontend); campos desconhecidos são rejeitados; tamanhos máximos em todos os textos.
- **Injeção de SQL:** Prisma com consultas parametrizadas; SQL bruto apenas com *tagged templates* (`$queryRaw\`…\``), nunca concatenação.
- **XSS:** React escapa por padrão; proibido `dangerouslySetInnerHTML`; CSP sem `unsafe-inline` para *scripts*.
- **CORS:** desligado em produção (mesma origem). Em desenvolvimento, lista explícita de origens, com credenciais.
- **Cabeçalhos** (Helmet na API + Caddy no web): `Content-Security-Policy` (`default-src 'self'`; `script-src 'self' 'wasm-unsafe-eval'`; `style-src 'self' 'unsafe-inline'`; `img-src 'self' data: blob:`; `media-src 'self' blob:`; `connect-src 'self' http://127.0.0.1:17365` (programa local de impressão do computador do portão, que só aceita a origem do Mirante); `worker-src 'self' blob:`; `frame-ancestors 'none'`; `base-uri 'self'`; `form-action 'self'`; `object-src 'none'`), `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Permissions-Policy: camera=(self), microphone=(), geolocation=()`, `Cross-Origin-Opener-Policy: same-origin`.
- **Tamanho de requisição:** JSON até 100 kB; *upload* de planilha até 10 MB (limite também no *proxy*).
- **Erros:** filtro global devolve `{ code, message, details?, requestId }`; *stack trace* nunca sai em produção; erros inesperados viram `500` genérico e são registrados com o `requestId`.
- **Documentação:** Swagger em `/api/docs`, desligado em produção por padrão (`SWAGGER_ENABLED`).

## 4. Proteção de dados

- HTTPS obrigatório em produção (TLS na borda do Railway + HSTS).
- CPF/CNPJ **mascarados** em todas as respostas (`documentMasked`); o completo só para o titular e, para o admin, por ação auditada.
- O credenciador nunca recebe e-mail, telefone ou documento completo.
- QR Code sem dado pessoal.
- *Logs* estruturados com supressão de `authorization`, `cookie`, `set-cookie`, senhas, tokens, códigos e conteúdo de QR; documentos e e-mails aparecem mascarados; nunca se registra o corpo das requisições de autenticação.
- Segredos só por variável de ambiente; em produção a API **recusa-se a subir** com segredo ausente, curto (< 32 caracteres) ou igual aos valores de exemplo.

## 5. Segurança da importação

1. Só administradores; limite de taxa; auditoria do envio e da confirmação.
2. Extensão permitida (`.xlsx`, `.csv`) **e** conteúdo conferido: XLSX precisa ser um ZIP válido com a estrutura OOXML; CSV precisa decodificar como texto (UTF-8 ou Windows-1252) e não conter bytes nulos.
3. Limites: 10 MB, 50.000 linhas, 60 colunas, 2.000 caracteres por célula; XLSX com tamanho descomprimido limitado (anti *zip bomb*) e número máximo de entradas.
4. Leitura **somente de valores**: fórmulas nunca são avaliadas; macros e vínculos externos são ignorados.
5. Saneamento: remoção de caracteres de controle; textos que começam com `=`, `+`, `-`, `@`, tabulação ou retorno de carro têm o prefixo removido (com aviso no relatório).
6. Exportações em CSV (relatório de erros) neutralizam células iniciadas por esses caracteres (prefixo `'`), seguindo a recomendação OWASP para *CSV injection*.
7. Validação completa antes de qualquer gravação nas tabelas de negócio; o arquivo original não é armazenado.

## 6. Segurança do QR Code

Token imprevisível (HMAC-SHA256 truncado em 160 bits sobre *nonce* aleatório) · único (índice único
do *hash*) · validado só no backend · reuso bloqueado transacionalmente · *replay* de rede tratado por
idempotência (`requestId`) · reemissão invalida o anterior · QR externo exige correspondência exata
com dado importado e, por padrão, conferência humana do documento.

## 7. Auditoria

Eventos registrados em `audit_logs` (imutável): `auth.login.success|failure`, `auth.logout`,
`auth.session.revoked`, `auth.password.changed`,
`auth.first_access.started|completed|rejected`, `user.created|updated|activated|deactivated|access_reset|deleted` (`access_reset` também para a conta de cliente, com a entidade `customer`),
`customer.updated`, `customer.document_revealed`, `ticket.revoked|restored|reissued`,
`ticket.validation.approved|duplicate|rejected|invalid|lookup`, `import.uploaded|mapped|confirmed|completed|failed|canceled`,
`event.updated`. Cada registro leva ator, perfil, IP, agente do usuário, `requestId`, entidade e
metadados **sem** segredos.

## 8. OWASP Top 10 — onde cada item é tratado

| Item | Tratamento |
|---|---|
| A01 Quebra de controle de acesso | RBAC global com negação por padrão; teste que varre as rotas; rotas do cliente sem ids |
| A02 Falhas criptográficas | Argon2id; tokens só em *hash*; HMAC para QR/CSRF; TLS + HSTS |
| A03 Injeção | Zod em toda entrada; Prisma parametrizado; saneamento de planilhas |
| A04 Design inseguro | validação única no banco; primeiro acesso com prova do dado da compra (sem envio de e-mail); sem validação offline |
| A05 Configuração insegura | cabeçalhos, CORS fechado, Swagger desligado em produção, validação de variáveis no *boot* |
| A06 Componentes vulneráveis | versões fixadas, `npm audit` no fluxo de qualidade, leitor de XLSX escolhido por manutenção/segurança |
| A07 Falhas de autenticação | sessões no servidor, bloqueios, mensagens genéricas, senha temporária com troca forçada |
| A08 Integridade de software e dados | *lockfile*, imagens com usuário não-root, histórico *append-only* |
| A09 Falhas de registro e monitoramento | auditoria imutável, *logs* estruturados com `requestId`, *health checks* |
| A10 SSRF | a API não busca URLs fornecidas por usuários |

## 9. LGPD

> Orientação técnica. O enquadramento jurídico final (bases legais, textos de termos e política,
> prazos) deve ser validado pelo encarregado/DPO da organização do evento.

**Papéis.** A organização do evento é a controladora; quem opera a plataforma, o operador.

**Inventário de dados pessoais**

| Dado | Onde | Finalidade | Base legal sugerida |
|---|---|---|---|
| Nome, CPF/CNPJ, e-mail, telefone | `customers` | identificar o titular do ingresso e controlar o acesso ao evento | execução de contrato (art. 7º, V) |
| Credenciais (hash), e-mail (opcional, copiado do cadastro) | `users` | autenticar; a recuperação é feita pelo administrador | execução de contrato |
| Aceite de termos (data, versão) | `users` | comprovar ciência | cumprimento de obrigação/legítimo interesse |
| Registro de validações | `ticket_validations` | comprovar o uso do ingresso, prevenir fraude | legítimo interesse (art. 7º, IX) |
| IP, agente do usuário, ações | `sessions`, `audit_logs` | segurança e guarda de registros de acesso | obrigação legal (Marco Civil, art. 15) e legítimo interesse |
| Linhas de planilha | `import_rows` | preparar e auditar a importação | execução de contrato |

**Princípios aplicados.** Minimização (QR sem dados; credenciador vê só o necessário; o arquivo
importado não é guardado), necessidade (campos opcionais continuam opcionais), segurança (seções
acima), transparência (páginas de Termos e de Privacidade; aceite registrado no primeiro acesso).

**Direitos do titular.** Acesso e confirmação: tela de Perfil. Correção: telefone pelo próprio
titular; nome, documento e e-mail pela organização (com auditoria). Eliminação, portabilidade e
oposição: canal da organização indicado na Política de Privacidade.

**Retenção (padrões configuráveis; rotina `retention`)**

| Dado | Prazo padrão |
|---|---|
| Sessões e tokens expirados, fluxos de primeiro acesso, contadores de limite | 7 dias após expirar |
| Linhas de preparo de importação (`import_rows.raw`) | 90 dias após a conclusão |
| Auditoria e registros de acesso | 365 dias (mínimo legal de 6 meses) |
| Cadastro de clientes, ingressos e validações | enquanto durar a finalidade; eliminação/anonimização após o evento conforme decisão da controladora (`RETENTION_AFTER_EVENT_DAYS`, desligado por padrão) |
