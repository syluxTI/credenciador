// .railway/railway.ts — Infrastructure as Code do Railway (substitui railway.json/railway.toml).
//
// POR QUE ESTE FORMATO: o "Config as Code" (railway.json/toml) foi DEPRECIADO pela Railway: projetos novos
// já não o usam e a leitura termina em 01/12/2026. O formato atual é este arquivo único por projeto
// (docs.railway.com/infrastructure-as-code). A Railway NÃO lê este arquivo durante o deploy: ele é aplicado
// pela CLI, com revisão humana do diff:
//
//   npm install -D railway            (SDK; versão testada: 3.17.0)  — nunca é necessário na imagem
//   railway login && railway link     (ou RAILWAY_API_TOKEN)
//   railway config plan               (mostra o que mudaria; não altera nada)
//   railway config apply              (aplica após confirmação)
//
// Passo a passo completo: docs/07-deploy.md. Nenhum segredo fica aqui: segredos são definidos no painel
// (ou `railway variables`) e preservados com preserve().
//
// Legenda: [DOC] conferido na documentação oficial; [SUP] suposição a validar no primeiro `railway config plan`.
import { defineRailway, github, postgres, preserve, project, service } from 'railway/iac';

// [SUP] Repositório GitHub conectado ao Railway. Ajuste "ORGANIZACAO/REPOSITORIO" ao seu (único ponto a editar).
const REPOSITORIO = 'GitBRL/credenciador';

// Sem rootDirectory: o contexto do docker build é a RAIZ do monorepo (os Dockerfiles copiam packages/shared).
const fonte = () => github(REPOSITORIO, { branch: 'main' });

export default defineRailway(() => {
  // [DOC] PostgreSQL gerenciado (template atual = PostgreSQL 18), com volume e DATABASE_URL na rede privada.
  const db = postgres('Postgres');

  const api = service('api', {
    source: fonte(),
    build: {
      builder: 'DOCKERFILE',
      dockerfilePath: 'apps/api/Dockerfile',
      // Só rebuilda quando algo que a API usa muda.
      watchPatterns: [
        '/apps/api/**',
        '/packages/shared/**',
        '/package.json',
        '/package-lock.json',
        '/tsconfig.base.json',
      ],
    },
    deploy: {
      // [DOC] Roda entre o build e o deploy, na rede privada e com as variáveis do serviço. Se falhar, o deploy
      // NÃO prossegue (a versão anterior continua no ar). Migrations + bootstrap (idempotente: cria o evento
      // padrão e o 1º admin só se não existirem). Diretório de trabalho da imagem: /app/apps/api.
      preDeployCommand: ['npm run db:migrate:deploy && npm run bootstrap'], // [SUP] shell no pré-deploy
      preDeployTimeoutSeconds: 300,
      // Inicia o Node direto (sem npm no meio) para receber o SIGTERM. As migrations já rodaram no pré-deploy.
      startCommand: 'node dist/main.js', // [SUP] campo existe nos tipos do SDK
      healthcheckPath: '/api/v1/health', // [DOC]
      healthcheckTimeout: 120,
      restartPolicyType: 'ON_FAILURE', // [DOC] padrão da plataforma, explicitado
      restartPolicyMaxRetries: 10,
      drainingSeconds: 30, // [DOC] padrão é 0: sem isso requisições em andamento seriam cortadas no deploy
      overlapSeconds: 5,
    },
    env: {
      APP_ENV: 'production',
      NODE_ENV: 'production',
      PORT: '3333', // fixo: o healthcheck e o serviço web usam esta porta
      HOST: '::', // IPv4 + IPv6 (rede privada do Railway)
      TRUST_PROXY: '1', // o Caddy do serviço web é o único proxy à frente da API
      COOKIE_SECURE: 'true',
      DATABASE_URL: db.env.DATABASE_URL, // [DOC] referência tipada entre serviços
      // Segredos e dados do ambiente: definidos no painel, nunca no código. preserve() = não apagar o valor já definido.
      APP_URL: preserve(), // https://<domínio público do web>
      APP_SECRET: preserve(),
      QR_TOKEN_SECRET: preserve(),
      ADMIN_EMAIL: preserve(),
      ADMIN_NAME: preserve(),
      ADMIN_INITIAL_PASSWORD: preserve(),
      EVENT_NAME: preserve(),
    },
  });

  const web = service('web', {
    source: fonte(),
    build: {
      builder: 'DOCKERFILE',
      dockerfilePath: 'apps/web/Dockerfile',
      watchPatterns: [
        '/apps/web/**',
        '/packages/shared/**',
        '/package.json',
        '/package-lock.json',
        '/tsconfig.base.json',
      ],
    },
    deploy: {
      healthcheckPath: '/healthz', // responde o próprio Caddy, sem depender da API
      healthcheckTimeout: 60,
      restartPolicyType: 'ON_FAILURE',
      restartPolicyMaxRetries: 10,
      drainingSeconds: 15, // > grace_period (10 s) do Caddyfile
      overlapSeconds: 5,
    },
    env: {
      PORT: '8080',
      // [DOC] API pela rede privada, porta fixa do serviço api.
      API_UPSTREAM: `${api.env.RAILWAY_PRIVATE_DOMAIN}:3333`, // [SUP] interpolação com referência
      // A borda do Railway sobrescreve X-Real-IP; o contêiner só recebe tráfego da borda ou da rede privada.
      TRUSTED_PROXIES: '0.0.0.0/0 ::/0',
    },
    // O domínio público (*.up.railway.app ou próprio) é criado no painel/`railway domain`, apontando para a porta 8080.
    // A API NÃO tem domínio público: só é alcançável pelo web (mesma origem, cookies sem CORS).
  });

  return project('credenciador', { resources: [db, api, web] }); // [SUP] nome do projeto já criado
});
