# PROJETO: PWA DE CREDENCIAMENTO E VALIDAÇÃO DE INGRESSOS

> Especificação original do produto, preservada na íntegra como linha de base de requisitos.

## 1. PAPEL E OBJETIVO

Atue como um Arquiteto de Software Sênior, Engenheiro Full Stack e Especialista em UI/UX Design, com experiência em aplicações SaaS, Progressive Web Apps, segurança de aplicações web, sistemas de eventos e processamento de QR Codes.

Sua missão é projetar e desenvolver uma plataforma completa de credenciamento e validação de ingressos para eventos.

O sistema deverá permitir:
- Importação de clientes previamente autorizados por meio de planilhas.
- Cadastro e gerenciamento de usuários.
- Primeiro acesso dos clientes por CPF/CNPJ.
- Criação de credenciais de acesso pelos clientes.
- Geração de ingressos digitais com QR Code.
- Validação de ingressos por leitura de QR Code.
- Busca manual de clientes para credenciamento.
- Controle de ingressos já utilizados.
- Dashboard administrativo com indicadores em tempo real.

**IMPORTANTE:** Não desenvolva apenas um protótipo visual. Desenvolva uma aplicação funcional, com frontend, backend, banco de dados, autenticação, regras de negócio, persistência e infraestrutura de produção.

---

# 2. TECNOLOGIAS OBRIGATÓRIAS

Utilize a seguinte stack:

### Frontend
- React.
- TypeScript.
- Vite.
- Tailwind CSS.
- Biblioteca de componentes moderna e reutilizável.
- React Router.
- TanStack Query para gerenciamento de requisições e cache.
- React Hook Form + Zod para formulários e validações.
- Biblioteca de leitura de QR Code compatível com câmeras de dispositivos móveis.
- PWA com instalação em Android, iOS e desktop.

### Backend
- Node.js.
- TypeScript.
- NestJS ou Express com arquitetura modular e organizada. Escolha a opção mais adequada e justifique.
- API REST.
- Prisma ORM.
- PostgreSQL.
- Validação de dados com Zod ou class-validator.
- Autenticação segura baseada em sessão ou JWT com estratégia adequada de renovação e revogação.

### Infraestrutura
Desde o primeiro momento, o projeto deverá possuir:
- Dockerfile para frontend e backend, conforme a arquitetura adotada.
- docker-compose.yml.
- PostgreSQL em container para desenvolvimento local.
- Arquivo .env.example.
- Scripts de migrations e seed.
- Configuração para deploy no Railway.
- Health checks.
- Configuração de produção separada da configuração de desenvolvimento.

O projeto deverá funcionar localmente com Docker Compose e estar preparado para publicação no Railway.

Não deixe a configuração Docker ou a infraestrutura para uma etapa futura.

---

# 3. DESIGN SYSTEM E EXPERIÊNCIA VISUAL

Antes de iniciar o desenvolvimento das telas, analise cuidadosamente a imagem de referência anexada.

Utilize a imagem como referência de inspiração, mas desenvolva uma identidade visual própria e consistente.

Quero um design system moderno, sofisticado, tecnológico e extremamente intuitivo.

### Direção visual

Utilize como referências de linguagem visual:
- Liquid Glass.
- Glassmorphism refinado.
- Interfaces modernas de produtos Apple.
- SaaS premium.
- Microinterações e transições fluidas.
- Gradientes discretos.
- Transparências e profundidade.
- Cards com bordas suaves.
- Sombras sutis.
- Elementos visuais com excelente hierarquia.

Evite exageros. O Liquid Glass deverá ser utilizado de forma estratégica, sem comprometer a legibilidade ou a performance.

### Requisitos de UX/UI

- Mobile first.
- Interface responsiva.
- Navegação extremamente intuitiva.
- Poucos cliques para executar o credenciamento.
- Botões grandes e acessíveis.
- Feedback visual imediato.
- Animações suaves entre telas.
- Estados de carregamento elegantes.
- Skeleton loading.
- Toasts para notificações.
- Confirmações para ações críticas.
- Estados vazios bem elaborados.
- Mensagens de erro amigáveis.
- Acessibilidade seguindo boas práticas WCAG.
- Contraste adequado.
- Suporte a temas claro e escuro, se fizer sentido para a identidade visual.

### Design system

Crie uma estrutura centralizada de design tokens, incluindo:

- Paleta de cores.
- Tipografia.
- Espaçamentos.
- Border radius.
- Sombras.
- Transparências.
- Gradientes.
- Breakpoints.
- Animações.
- Estados de interação.

Crie componentes reutilizáveis para:
- Botões.
- Inputs.
- Cards.
- Modais.
- Dropdowns.
- Badges de status.
- Tabelas.
- Navegação inferior mobile.
- Sidebar desktop.
- Toasts.
- Loading.
- Componentes de QR Code.
- Componentes de leitura de QR Code.

Crie uma biblioteca visual consistente para toda a aplicação.

---

# 4. PERFIS E PERMISSÕES

O sistema terá três tipos de usuários:

1. ADMIN
2. CREDENCIADOR
3. CLIENTE

Implemente RBAC (Role-Based Access Control), com autorização validada no backend.

Todos os perfis deverão possuir uma aba ou seção chamada PERFIL.

## 4.1 ADMINISTRADOR

O administrador terá acesso completo à plataforma.

### Dashboard administrativo

Criar dashboard com indicadores:

- Total de clientes importados.
- Total de ingressos disponíveis.
- Total de ingressos validados.
- Total de ingressos pendentes.
- Percentual de credenciamento.
- Quantidade de credenciamentos por usuário.
- Credenciamentos por período.
- Últimas validações realizadas.

Utilize gráficos modernos e indicadores visuais.

Os dados deverão ser carregados dinamicamente do backend.

### Gerenciamento de usuários

Implementar CRUD completo de usuários.

Funcionalidades:
- Listar usuários.
- Criar usuário.
- Editar usuário.
- Ativar e desativar usuário.
- Redefinir acesso, quando autorizado.
- Excluir ou desativar usuários conforme regras de integridade.
- Definir perfil: ADMIN ou CREDENCIADOR.

Os clientes deverão ser gerenciados pelo fluxo de primeiro acesso, sem necessidade de cadastro manual pelo administrador.

### Gerenciamento de clientes e ingressos

- Visualizar clientes importados.
- Pesquisar por nome.
- Pesquisar por CPF.
- Pesquisar por CNPJ.
- Visualizar situação do ingresso.
- Visualizar histórico de validações.
- Consultar ingressos utilizados e pendentes.
- Consultar origem do ingresso.

### Importação de planilhas

O administrador deverá conseguir importar uma planilha contendo clientes previamente autorizados a participar do evento.

Formatos:
- XLSX.
- CSV.

A interface deverá permitir:

1. Selecionar arquivo.
2. Fazer upload.
3. Identificar automaticamente as colunas.
4. Permitir mapeamento manual das colunas.
5. Apresentar prévia dos registros.
6. Validar os dados.
7. Identificar CPFs/CNPJs inválidos.
8. Identificar duplicidades.
9. Identificar clientes já cadastrados.
10. Apresentar relatório de erros.
11. Confirmar importação.
12. Exibir resumo da importação concluída.

Campos previstos:

- Nome completo ou razão social.
- CPF/CNPJ.
- E-mail.
- Telefone.
- Número do pedido, quando disponível.
- Identificador do ingresso na Eduzz, quando disponível.
- Tipo ou categoria do ingresso.
- Situação de autorização.

Não obrigue a planilha a possuir todos os campos. Permita configurar o mapeamento de acordo com o arquivo recebido.

A importação deverá possuir tratamento de duplicidades, preservando o histórico e evitando sobrescrever informações de forma indevida.

### Credenciamento administrativo

O administrador também poderá realizar credenciamentos manualmente.

Deverá ter acesso à mesma funcionalidade de validação disponibilizada ao credenciador.

---

## 4.2 CREDENCIADOR

O credenciador terá uma interface simplificada, priorizando velocidade e facilidade de uso durante o evento.

### Navegação

Disponibilizar três áreas principais:

1. Início / Validações.
2. Validar ingresso.
3. Perfil.

### Tela inicial

Exibir:

- Total de ingressos validados pelo credenciador.
- Últimas validações.
- Nome do cliente.
- CPF/CNPJ mascarado.
- Horário da validação.
- Status da validação.

Criar uma listagem de validações realizadas.

### Validar novo ingresso

Criar um botão principal e destacado:

"VALIDAR INGRESSO"

Ao clicar, abrir uma interface de leitura de QR Code.

Requisitos:

- Solicitar permissão para utilizar a câmera.
- Priorizar câmera traseira em smartphones.
- Possibilitar alternar câmeras.
- Ter opção de inserir código manualmente.
- Ter feedback visual e sonoro após leitura.
- Evitar leituras duplicadas acidentais.
- Exibir animação de processamento.

Após a leitura, consultar o backend para verificar a validade do ingresso.

### Resultado da validação

Criar três estados visuais distintos:

**INGRESSO VÁLIDO**

- Exibir identificação do cliente.
- Nome completo ou razão social.
- CPF/CNPJ parcialmente mascarado.
- Categoria do ingresso.
- Status de autorização.
- Data e horário da validação.

Apresentar confirmação visual verde e clara.

**INGRESSO JÁ UTILIZADO**

- Informar que o ingresso já foi validado.
- Exibir data e horário da primeira validação.
- Exibir nome do credenciador responsável pela validação.
- Impedir uma segunda validação.

**INGRESSO INVÁLIDO**

- Informar que o ingresso não foi encontrado ou não possui autorização.
- Não permitir o credenciamento.
- Apresentar mensagem explicativa.

### Busca manual

Além da leitura do QR Code, o credenciador poderá pesquisar clientes já autorizados.

Permitir pesquisa por:

- Nome.
- CPF.
- CNPJ.

A busca deverá ser rápida, com resultados em tempo real ou mediante confirmação.

Ao selecionar o cliente, exibir seus dados e a situação do ingresso.

Se estiver autorizado e ainda não tiver sido utilizado, disponibilizar o botão:

"CONFIRMAR CREDENCIAMENTO"

A validação manual deverá obedecer às mesmas regras de segurança e prevenção de duplicidade da leitura por QR Code.

---

## 4.3 CLIENTE

O cliente terá uma interface independente, simples e elegante.

O cliente poderá acessar seu ingresso digital e apresentar seu QR Code na entrada do evento.

### Primeiro acesso

Na tela de autenticação deverá existir a opção:

"PRIMEIRO ACESSO"

Ao clicar, solicitar:

- CPF ou CNPJ.

O backend deverá consultar a base de clientes previamente importada pelo administrador.

#### Caso o CPF/CNPJ esteja autorizado:

Permitir que o cliente prossiga com a criação de sua conta.

Solicitar:
- Nome ou razão social, preenchido a partir do cadastro existente.
- E-mail, quando necessário.
- Criação de senha.
- Confirmação de senha.
- Aceite dos termos de uso e política de privacidade.

O cliente deverá criar sua própria senha.

A identidade do cliente deverá ser vinculada ao cadastro previamente importado.

Implemente mecanismos de proteção contra tentativas automatizadas de descoberta de CPFs/CNPJs cadastrados.

Não revele publicamente se determinado CPF/CNPJ está ou não presente na base.

Considere validação adicional de identidade por e-mail ou outro mecanismo seguro antes de liberar o primeiro acesso, especialmente quando o contato estiver disponível na planilha.

#### Caso o CPF/CNPJ não esteja autorizado:

Exibir mensagem amigável:

"Não encontramos uma autorização de ingresso vinculada aos dados informados. Verifique as informações ou entre em contato com a organização do evento."

Não permitir a criação da conta.

### Login

O cliente poderá acessar a plataforma utilizando:

- CPF/CNPJ.
- Senha.

Disponibilizar recuperação de senha com mecanismo seguro.

### Ingresso digital

Após autenticação, o cliente terá acesso à tela principal do seu ingresso.

Exibir:

- Nome ou razão social.
- Identificação do evento.
- Categoria do ingresso.
- Status do ingresso.
- QR Code exclusivo.
- Instruções para apresentação na entrada.

O QR Code deverá ser gerado automaticamente após a criação da conta, desde que o ingresso esteja autorizado.

O QR Code deverá conter apenas um identificador/token aleatório e seguro, sem expor CPF, CNPJ, nome, e-mail ou outras informações pessoais.

O QR Code poderá ser apresentado diretamente pela tela do celular.

A interface deverá ser otimizada para brilho, leitura e apresentação rápida na entrada.

Disponibilizar também opção de adicionar o ingresso à tela inicial por meio da PWA.

### Perfil

Permitir:
- Visualizar dados cadastrais.
- Alterar informações permitidas.
- Alterar senha.
- Sair da conta.

Não permitir alterações de CPF/CNPJ ou de informações que possam modificar a titularidade do ingresso sem procedimento de verificação e autorização.

---

# 5. REGRAS DE NEGÓCIO DO CREDENCIAMENTO

Estas regras são fundamentais e devem ser respeitadas em todo o sistema.

### Regra 1 — Origem dos ingressos

Existirão duas origens de ingresso:

A. Ingressos de clientes previamente autorizados, importados pelo administrador por planilha.

B. Ingressos digitais disponibilizados aos clientes após a realização do primeiro acesso e criação da conta.

Ambos deverão utilizar o mesmo mecanismo de validação.

### Regra 2 — Geração de QR Code

Cada ingresso deverá possuir um identificador único e um token criptograficamente seguro.

Não utilize CPF, CNPJ, ID sequencial ou qualquer dado previsível como conteúdo do QR Code.

O token deverá ser armazenado de maneira segura, preferencialmente utilizando hash no banco de dados.

### Regra 3 — Validação única

Cada ingresso somente poderá ser validado uma vez.

Após a validação:
- Alterar status para VALIDADO.
- Registrar data e horário.
- Registrar usuário responsável.
- Registrar origem da validação: QR Code ou busca manual.
- Registrar informações técnicas relevantes para auditoria.

Uma segunda tentativa deverá ser recusada.

### Regra 4 — Concorrência

O sistema deverá impedir que dois credenciadores validem simultaneamente o mesmo ingresso.

Implemente controle transacional no PostgreSQL, utilizando operações atômicas e mecanismos de concorrência adequados.

Não confie apenas na validação do frontend.

### Regra 5 — Histórico

Toda validação deverá gerar um registro de auditoria imutável.

Não permitir que credenciadores alterem ou excluam registros de validação.

### Regra 6 — Cliente sem primeiro acesso

O cliente importado poderá ser credenciado pelo credenciador mesmo sem ter criado uma conta na plataforma, desde que possua autorização e ingresso válido.

O primeiro acesso é uma facilidade para o cliente visualizar e apresentar seu próprio ingresso, não uma condição obrigatória para o credenciamento.

### Regra 7 — Ingresso sem QR Code disponível

O credenciador deverá conseguir localizar o cliente por CPF/CNPJ ou nome e realizar a validação manual, seguindo as mesmas regras de segurança.

---

# 6. INTEGRAÇÃO COM A EDUZZ

O sistema deverá ser preparado para trabalhar com ingressos originados da Eduzz.

Investigue a documentação oficial da Eduzz e identifique quais APIs, webhooks ou mecanismos oficiais estão disponíveis para consulta e identificação de pedidos e ingressos.

Não invente endpoints ou funcionalidades da Eduzz.

A arquitetura deverá permitir:

- Identificação da origem Eduzz.
- Armazenamento do identificador original do pedido.
- Armazenamento do identificador original do ingresso, quando disponível.
- Associação entre ingresso Eduzz e cliente importado.
- Reconciliação dos dados importados.
- Futura integração por API ou webhook.

IMPORTANTE:

Não considere automaticamente que qualquer QR Code da Eduzz será compatível com o QR Code gerado pela nossa plataforma.

Implemente uma estratégia de identificação dos ingressos externos, baseada nos dados oficiais disponíveis ou nos dados importados pelo administrador.

Caso não exista uma integração oficial disponível para o formato específico do ingresso, permita importar os dados necessários e fazer o vínculo seguro entre o ingresso original e o cliente.

A plataforma deverá distinguir internamente:

- QR Code nativo da plataforma.
- QR Code externo da Eduzz.

Ambos deverão passar por um processo seguro de validação.

Não utilize scraping ou engenharia reversa de endpoints privados da Eduzz.

---

# 7. SEGURANÇA CIBERNÉTICA

A segurança deverá ser tratada como requisito estrutural desde o início.

Implemente boas práticas baseadas no OWASP Top 10 e OWASP ASVS.

### Autenticação e autorização

- Hash de senhas utilizando Argon2id ou bcrypt com configuração adequada.
- Controle de acesso por perfil no backend.
- Proteção contra escalonamento de privilégios.
- Sessões seguras.
- Cookies HttpOnly, Secure e SameSite quando aplicável.
- Rotação e revogação de tokens.
- Proteção contra brute force.
- Rate limiting.
- Bloqueio temporário após tentativas suspeitas.
- Recuperação segura de senha.
- Encerramento de sessões.

### Proteção da API

- Validação de todos os dados recebidos.
- Proteção contra SQL Injection.
- Proteção contra XSS.
- Proteção contra CSRF, conforme estratégia de autenticação.
- Configuração restritiva de CORS.
- Helmet e cabeçalhos de segurança.
- Limitação de tamanho de requisições.
- Tratamento centralizado de erros.
- Nunca expor stack traces em produção.

### Proteção de dados

- Criptografia em trânsito via HTTPS.
- Proteção de dados sensíveis.
- CPF/CNPJ mascarados nas interfaces.
- Não armazenar dados pessoais no conteúdo do QR Code.
- Logs sem senhas, tokens ou informações pessoais desnecessárias.
- Política de retenção de dados.
- Conformidade com a LGPD.

### Segurança da importação

- Validar extensão e conteúdo real dos arquivos.
- Limitar tamanho do upload.
- Sanitizar os dados.
- Prevenir fórmulas maliciosas em arquivos CSV/XLSX.
- Validar os campos antes da persistência.
- Gerar relatório de importação.
- Restringir a importação exclusivamente ao administrador.

### Segurança do QR Code

- Tokens imprevisíveis.
- Tokens únicos.
- Validação exclusivamente pelo backend.
- Prevenção contra replay.
- Controle transacional de utilização.
- Proteção contra falsificação.
- Não confiar em informações fornecidas pelo próprio QR Code sem validação no banco.

### Auditoria

Registrar eventos importantes:

- Login.
- Logout.
- Falhas de autenticação.
- Criação e alteração de usuários.
- Importações de planilhas.
- Criação de contas.
- Tentativas de validação.
- Validações aprovadas.
- Tentativas de utilização duplicada.

---

# 8. MODELAGEM DO BANCO DE DADOS

Projete um banco PostgreSQL normalizado, com migrations utilizando Prisma.

Considere pelo menos as seguintes entidades:

- users
- customers
- events
- tickets
- ticket_validations
- imports
- import_errors
- audit_logs
- refresh_tokens ou sessions
- password_reset_tokens

Considere a possibilidade de administrar mais de um evento futuramente, mesmo que a primeira versão opere com um único evento.

### Relacionamentos importantes

- Um usuário pode realizar várias validações.
- Um cliente pode possuir uma ou mais credenciais, conforme a regra de negócio definida.
- Um ingresso pertence a um evento.
- Um ingresso pode possuir no máximo uma validação aprovada.
- Uma importação pode conter vários clientes.
- Toda validação deve estar vinculada ao ingresso e ao responsável pela operação.

Defina constraints, índices, chaves estrangeiras e regras de integridade.

Não dependa apenas das validações do frontend para garantir integridade.

---

# 9. ARQUITETURA DE TELAS

Crie as seguintes telas:

### Autenticação
- Login.
- Primeiro acesso.
- Recuperação de senha.

### Administrador
- Dashboard.
- Usuários.
- Cadastro de usuário.
- Clientes.
- Detalhes do cliente.
- Ingressos.
- Importação de planilhas.
- Histórico geral de credenciamentos.
- Validação manual ou por QR Code.
- Perfil.

### Credenciador
- Dashboard simplificado.
- Histórico de validações.
- Leitor de QR Code.
- Busca de clientes.
- Resultado da validação.
- Perfil.

### Cliente
- Login.
- Primeiro acesso.
- Recuperação de senha.
- Meu ingresso.
- QR Code.
- Perfil.

A navegação deverá ser diferente para cada perfil, respeitando suas permissões.

---

# 10. PWA E EXPERIÊNCIA MOBILE

A aplicação deverá ser uma PWA real, instalável.

Implemente:

- Web App Manifest.
- Service Worker.
- Ícones nos tamanhos necessários.
- Splash screen quando suportado.
- Estratégia de cache.
- Atualização controlada da aplicação.
- Layout adaptável para smartphones.
- Compatibilidade com Safari iOS e Chrome Android.
- Instruções de instalação para iOS e Android.

O leitor de QR Code deverá funcionar em dispositivos móveis utilizando a câmera.

ATENÇÃO: A validação de ingresso deverá exigir conexão com o servidor. Não autorize credenciamentos offline sem uma estratégia formal de sincronização e prevenção de duplicidades.

A interface poderá disponibilizar cache de recursos estáticos, mas nunca deverá assumir que um ingresso é válido apenas por informações armazenadas localmente.

---

# 11. API E ORGANIZAÇÃO DO CÓDIGO

Organize o projeto por módulos e responsabilidades.

Exemplo de módulos:

- Auth
- Users
- Customers
- Events
- Tickets
- Validations
- Imports
- Dashboard
- Audit
- Profile

Crie endpoints REST documentados com Swagger/OpenAPI.

Exemplos de rotas esperadas:

POST /auth/login

POST /auth/first-access

POST /auth/forgot-password

POST /auth/reset-password

GET /customers/search

POST /imports

GET /imports/:id

GET /tickets

GET /tickets/:id

POST /tickets/validate

GET /validations

GET /dashboard/admin

GET /dashboard/credentialer

GET /profile

PATCH /profile

As rotas são referências. Ajuste a nomenclatura conforme as convenções adotadas no projeto.

Implemente paginação, filtros e ordenação no backend.

---

# 12. TESTES E QUALIDADE

Implemente testes desde o início.

### Backend
- Testes unitários.
- Testes de integração.
- Testes de autenticação.
- Testes de permissões.
- Testes de importação.
- Testes de validação de ingresso.
- Testes de concorrência.
- Testes de prevenção de validação duplicada.

### Frontend
- Testes de componentes.
- Testes de formulários.
- Testes de fluxos de autenticação.
- Testes de navegação por perfil.
- Testes do fluxo de credenciamento.

### Cenários críticos

1. Cliente autorizado realiza primeiro acesso.
2. Cliente não autorizado tenta realizar primeiro acesso.
3. Cliente apresenta ingresso válido.
4. Credenciador tenta validar ingresso já utilizado.
5. Dois credenciadores tentam validar o mesmo ingresso simultaneamente.
6. Administrador importa planilha com CPFs duplicados.
7. Credenciador tenta acessar funcionalidade administrativa.
8. Cliente tenta acessar dados de outro cliente.
9. QR Code adulterado é apresentado.
10. Usuário desativado tenta acessar o sistema.

---

# 13. DEPLOY E INFRAESTRUTURA RAILWAY

O projeto deverá estar preparado para deploy no Railway.

Entregar:

- Dockerfile(s).
- docker-compose.yml.
- .dockerignore.
- .env.example.
- Configuração de produção.
- Configuração de banco PostgreSQL.
- Migrations.
- Seed inicial.
- Health checks.
- Build otimizado.
- Configuração de variáveis de ambiente.
- Instruções de deploy.

Utilize variáveis de ambiente para segredos e credenciais.

Nunca coloque senhas, tokens, chaves ou credenciais diretamente no código.

Garanta que o projeto possa ser executado localmente com um comando:

docker compose up --build

E que seja possível realizar o deploy no Railway sem depender de ajustes manuais no código-fonte.

---

# 14. ESTRATÉGIA DE DESENVOLVIMENTO

Não tente desenvolver tudo de uma vez sem planejamento.

Siga obrigatoriamente estas etapas:

### ETAPA 1 — Arquitetura e planejamento

Antes de programar:

- Analise a imagem de referência.
- Defina a arquitetura.
- Defina a estrutura de diretórios.
- Defina o design system.
- Desenhe o fluxo dos três perfis.
- Modele o banco.
- Defina as regras de negócio.
- Identifique os pontos de integração com a Eduzz.
- Documente as decisões técnicas.

### ETAPA 2 — Fundação do projeto

- Criar frontend React.
- Criar backend Node.js.
- Configurar PostgreSQL.
- Criar Prisma.
- Criar migrations.
- Criar Dockerfiles.
- Criar Docker Compose.
- Criar configurações de ambiente.
- Criar seed de desenvolvimento.

### ETAPA 3 — Autenticação e permissões

Implementar autenticação, primeiro acesso, recuperação de senha e controle RBAC.

### ETAPA 4 — Design system e interfaces

Implementar o sistema visual e as telas responsivas dos três perfis.

### ETAPA 5 — Gestão administrativa

Implementar CRUD de usuários, clientes, importação de planilhas e dashboard.

### ETAPA 6 — Ingressos e QR Code

Implementar geração de ingressos, QR Codes, busca manual e leitura pela câmera.

### ETAPA 7 — Motor de validação

Implementar as regras transacionais, auditoria, bloqueio de duplicidades e prevenção de fraude.

### ETAPA 8 — PWA

Implementar instalação, manifest, service worker e compatibilidade mobile.

### ETAPA 9 — Testes e segurança

Executar testes automatizados, revisar permissões e realizar análise de segurança.

### ETAPA 10 — Deploy

Preparar e validar a publicação no Railway.

---

# 15. REGRAS DE EXECUÇÃO PARA O CLAUDE

Siga estas orientações durante todo o desenvolvimento:

1. Trabalhe como responsável técnico pelo produto.
2. Não entregue apenas telas estáticas.
3. Não utilize dados fictícios como substitutos permanentes do backend.
4. Não simule validações de ingressos.
5. Não deixe funcionalidades principais com botões sem ação.
6. Não implemente regras de segurança exclusivamente no frontend.
7. Não utilize informações pessoais nos QR Codes.
8. Não deixe configurações essenciais para depois.
9. Mantenha o código limpo, modular e tipado.
10. Utilize componentes reutilizáveis.
11. Documente as decisões técnicas importantes.
12. Não remova funcionalidades já implementadas sem justificativa.
13. Preserve a compatibilidade com Docker e Railway durante toda a implementação.
14. Priorize a velocidade operacional da tela de credenciamento.
15. Mantenha a consistência visual em todas as telas.

Ao finalizar cada etapa, informe:

- O que foi desenvolvido.
- Arquivos criados ou modificados.
- Funcionalidades concluídas.
- Testes executados.
- Problemas encontrados.
- Próximas atividades.

Não declare uma etapa concluída se a funcionalidade não estiver implementada e testada.

---

# 16. RESULTADO ESPERADO

Quero uma plataforma profissional, moderna e pronta para uso em eventos reais.

A experiência do credenciador deverá ser extremamente simples: abrir a PWA, clicar em validar, apontar a câmera para o QR Code e receber imediatamente o resultado.

A experiência do cliente deverá ser igualmente simples: acessar, informar CPF/CNPJ no primeiro acesso, criar sua senha e visualizar seu ingresso digital.

O administrador deverá ter controle total sobre os usuários, clientes, importações, ingressos e credenciamentos.

**PRINCIPAL OBJETIVO DE UX:** A operação de entrada do evento precisa ser rápida, intuitiva e segura, minimizando filas e erros humanos.

**PRINCIPAL OBJETIVO TÉCNICO:** Construir uma aplicação escalável, segura, modular, com persistência real em PostgreSQL e pronta para produção no Railway.

Comece pela análise da referência visual, arquitetura e modelagem do banco. Depois apresente o plano técnico e inicie a implementação por etapas, sem perder o contexto do projeto.
