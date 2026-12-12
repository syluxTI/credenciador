/* global document, getComputedStyle, location */
// Audita ROLAGEM LATERAL em todas as rotas da PWA, por perfil, em larguras de celular.
// Uso (com o ambiente de desenvolvimento e os dados de demonstração no ar):
//   DEMO_PASS=<SEED_DEMO_PASSWORD> node e2e/scripts/auditar-rolagem-lateral.mjs
// Variáveis: BASE (padrão http://localhost:5173), WIDTHS (padrão 393,375,360,320).
// Sai com código 1 se alguma página tiver rolagem lateral, listando os elementos que estouram a largura.
import { chromium } from '@playwright/test';

const BASE = process.env.BASE ?? 'http://localhost:5173';
const PASS = process.env.DEMO_PASS;
if (!PASS) {
  console.error('Defina DEMO_PASS com a senha dos usuários de demonstração (SEED_DEMO_PASSWORD).');
  process.exit(2);
}
const widths = (process.env.WIDTHS ?? '393,375,360,320').split(',').map(Number);

/** Descobre ids reais (usuário, cliente, ingresso, importação, ingresso do cliente) pela própria API. */
async function descobrirIds(browser) {
  const ctx = await browser.newContext();
  const login = (identifier) =>
    ctx.request.post(`${BASE}/api/v1/auth/login`, { headers: { Origin: BASE }, data: { identifier, password: PASS } });
  const primeiro = async (url) => ((await (await ctx.request.get(`${BASE}/api/v1${url}`)).json()).items ?? [])[0]?.id;
  await login('admin.demo@demo.credenciador.local');
  const ids = {
    staffId: await primeiro('/users?pageSize=1&role=CREDENTIALER'),
    customerId: await primeiro('/customers?pageSize=1'),
    ticketId: await primeiro('/tickets?pageSize=1'),
    importId: await primeiro('/imports?pageSize=1'),
  };
  await ctx.clearCookies();
  await login('97329464074');
  ids.myTicketId = await primeiro('/tickets/mine');
  await ctx.close();
  return ids;
}

const b0 = await chromium.launch({ channel: 'chrome', headless: true });
const { staffId, customerId, ticketId, importId, myTicketId } = await descobrirIds(b0);
await b0.close();
const perfis = {
  publico: { login: null, rotas: ['/entrar', '/primeiro-acesso', '/recuperar-senha', '/redefinir-senha', '/termos', '/privacidade', '/instalar', '/rota-inexistente'] },
  admin: { login: 'admin.demo@demo.credenciador.local', rotas: ['/admin', '/admin/mais', '/admin/usuarios', '/admin/usuarios/novo', `/admin/usuarios/${staffId}`, '/admin/clientes', `/admin/clientes/${customerId}`, '/admin/ingressos', `/admin/ingressos/${ticketId}`, '/admin/importacoes', '/admin/importacoes/nova', ...(importId ? [`/admin/importacoes/${importId}`] : []), '/admin/credenciamentos', '/admin/auditoria', '/admin/evento', '/admin/validar', '/admin/buscar', '/admin/perfil'] },
  credenciador: { login: 'credenciador2@demo.credenciador.local', rotas: ['/credenciador', '/credenciador/validar', '/credenciador/buscar', '/credenciador/historico', '/credenciador/perfil'] },
  cliente: { login: '97329464074', rotas: ['/cliente', '/cliente/perfil', ...(myTicketId ? [`/cliente/ingresso/${myTicketId}`] : [])] },
};
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
let problemas = 0;
for (const [perfil, cfg] of Object.entries(perfis)) {
  for (const w of widths) {
    const ctx = await b.newContext({ viewport: { width: w, height: 800 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, colorScheme: 'dark' });
    if (cfg.login) {
      const r = await ctx.request.post(`${BASE}/api/v1/auth/login`, { headers: { Origin: BASE }, data: { identifier: cfg.login, password: PASS } });
      if (r.status() !== 200) { console.log(`!! login ${perfil} falhou: ${r.status()}`); continue; }
    }
    const page = await ctx.newPage();
    for (const rota of cfg.rotas) {
      await page.goto(BASE + rota, { waitUntil: 'networkidle' }).catch(() => {});
      await page.waitForTimeout(700);
      const res = await page.evaluate((vw) => {
        const de = document.documentElement;
        const over = Math.max(de.scrollWidth, document.body.scrollWidth) - vw;
        if (over <= 0) return null;
        const culpados = [];
        for (const el of document.querySelectorAll('body *')) {
          const r = el.getBoundingClientRect();
          if (r.width === 0 || r.right <= vw + 1) continue;
          const st = getComputedStyle(el);
          if (st.position === 'fixed') continue;
          // só o elemento mais externo que estoura (o pai não estoura)
          const p = el.parentElement; const pr = p ? p.getBoundingClientRect() : null;
          if (pr && pr.right > vw + 1) continue;
          culpados.push(`${el.tagName.toLowerCase()}.${String(el.className).slice(0, 140)} right=${Math.round(r.right)} w=${Math.round(r.width)} texto="${(el.textContent || '').trim().slice(0, 40)}"`);
          if (culpados.length >= 4) break;
        }
        return { over, culpados, url: location.pathname };
      }, w);
      if (res) { problemas++; console.log(`\n[${perfil} @${w}px] ${rota} -> ${res.url} estoura ${res.over}px`); for (const c of res.culpados) console.log('   ', c); }
    }
    await ctx.close();
  }
}
await b.close();
console.log(`\nTOTAL de páginas com rolagem lateral: ${problemas}`);
process.exit(problemas > 0 ? 1 : 0);
