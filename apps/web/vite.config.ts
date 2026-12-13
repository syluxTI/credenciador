import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { defineConfig } from 'vitest/config';

// Desenvolvimento: a PWA roda em 5173 e repassa /api para a API local (3333) — mesma origem, como em produção.
const API_TARGET = process.env['API_PROXY_TARGET'] ?? 'http://127.0.0.1:3333';
const proxy = { '/api': { target: API_TARGET, changeOrigin: false } };

const allowedHosts = [
  '.local',
  '.sylux.com.br',
  ...(process.env['WEB_DEV_ALLOWED_HOSTS'] ?? '')
    .split(',')
    .map((host) => host.trim())
    .filter(Boolean),
];

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      // 'prompt': o service worker novo espera o usuário aceitar (UpdatePrompt em src/features/pwa).
      registerType: 'prompt',
      injectRegister: false,
      strategies: 'generateSW',
      // Ícones (favicon, maskable, apple-touch) e splash do iOS gerados da coruja: public/icone-coruja.png (pwa-assets.config.ts).
      pwaAssets: { config: true, overrideManifestIcons: true, injectThemeColor: false },
      manifest: {
        id: '/',
        name: 'HorsePass',
        short_name: 'HorsePass',
        description: 'HorsePass: credenciamento, vendas e metas da equipe, ao vivo.',
        lang: 'pt-BR',
        dir: 'ltr',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#08080a',
        theme_color: '#08080a',
        categories: ['events', 'productivity'],
      },
      workbox: {
        // App shell: JS/CSS/HTML + wasm do leitor de QR + fontes latinas + ícones. Splash do iOS fica fora do precache.
        // (push-sw.js entra por importScripts; a coruja e os logos de /brand entram no precache pelas extensões abaixo.)
        globPatterns: ['**/*.{js,css,html,wasm,woff2,svg,png,ico}'],
        globIgnores: [
          '**/apple-splash-*.png',
          '**/*cyrillic*',
          '**/*vietnamese*',
          '**/*latin-ext*',
          '**/*symbols2*',
        ],
        // Web Push: o handler `push`/`notificationclick` fica em public/push-sw.js (notificação com a coruja).
        importScripts: ['/push-sw.js'],
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        navigateFallback: '/index.html',
        // /api/* nunca recebe o HTML do app.
        navigateFallbackDenylist: [/^\/api\//],
        // NENHUM runtimeCaching: /api/* vai direto para a rede.
        runtimeCaching: [],
        cleanupOutdatedCaches: true,
        skipWaiting: false,
        clientsClaim: false,
      },
      devOptions: { enabled: false },
    }),
  ],
  resolve: { tsconfigPaths: true },
  // Modo "rede": o servidor de desenvolvimento aceita conexões de outros aparelhos da rede local
  // (celulares da equipe testando). Para restringir à própria máquina: WEB_DEV_HOST=127.0.0.1.
  server: {
    host: process.env['WEB_DEV_HOST'] ?? '0.0.0.0',
    port: Number(process.env['WEB_DEV_PORT'] ?? 5173),
    strictPort: true,
    allowedHosts,
    proxy,
  },
  preview: {
    host: '127.0.0.1',
    port: Number(process.env['WEB_PREVIEW_PORT'] ?? 4173),
    strictPort: true,
    allowedHosts,
    proxy,
  },
  test: {
    name: 'web',
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
    globals: false,
    restoreMocks: true,
    testTimeout: 20_000,
  },
  build: {
    target: 'baseline-widely-available',
    sourcemap: false,
    rolldownOptions: {
      output: {
        // Vite 8/Rolldown: chunks de fornecedores com nome estável (cache longo entre deploys).
        codeSplitting: {
          groups: [
            { name: 'react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/, priority: 30 },
            { name: 'vendor', test: /node_modules/, tags: ['$initial'], priority: 20 },
            // Gráficos: só a área admin importa => chunk próprio, sob demanda.
            {
              name: 'graficos',
              test: /node_modules[\\/](recharts|d3-[^\\/]+|victory-vendor|@reduxjs|react-redux|redux|redux-thunk|immer|reselect|es-toolkit|decimal\.js-light|eventemitter3|internmap)[\\/]/,
              priority: 10,
            },
          ],
        },
      },
    },
  },
});
