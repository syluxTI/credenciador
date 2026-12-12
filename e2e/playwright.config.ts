import { defineConfig } from '@playwright/test';

export const WEB = 'http://127.0.0.1:49173';

export default defineConfig({
  testDir: './tests',
  outputDir: './test-results',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: [['list'], ['html', { outputFolder: 'playwright-report', open: 'never' }]],
  use: {
    baseURL: WEB,
    channel: 'chrome', // Google Chrome do sistema (nenhum navegador baixado)
    headless: process.env['HEADED'] ? false : true,
    launchOptions: { slowMo: process.env['SLOWMO'] ? Number(process.env['SLOWMO']) : process.env['HEADED'] ? 400 : 0 },
    locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo',
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'mobile' }],
});
