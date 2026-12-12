// Web Push do Mirante. Carregado pelo service worker gerado pelo Workbox (importScripts('/push-sw.js')).
// O corpo do push segue contracts/push.ts (PushPayload): { title, body, kind, url, tag?, noticeId? }.
// Nada de segredo aqui: o servidor só envia texto de aviso.
/* eslint-disable no-restricted-globals */
const ICON = '/brand/coruja_laranja.png';

self.addEventListener('push', (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch (e) {
    payload = { body: event.data ? event.data.text() : '' };
  }
  const title = typeof payload.title === 'string' && payload.title ? payload.title : 'Mirante';
  const options = {
    body: typeof payload.body === 'string' ? payload.body : '',
    icon: ICON,
    badge: ICON,
    // Mesmo `tag` substitui a notificação anterior do tipo (ex.: várias vendas seguidas).
    tag: typeof payload.tag === 'string' ? payload.tag : undefined,
    renotify: typeof payload.tag === 'string',
    data: { url: typeof payload.url === 'string' ? payload.url : '/avisos' },
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const raw = event.notification.data && event.notification.data.url;
  // Só caminhos internos da PWA.
  const path = typeof raw === 'string' && raw.startsWith('/') && !raw.startsWith('//') ? raw : '/avisos';
  event.waitUntil(
    (async () => {
      const target = new URL(path, self.location.origin).href;
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const client of windows) {
        if ('focus' in client) {
          await client.focus();
          if ('navigate' in client) {
            try {
              await client.navigate(target);
            } catch (e) {
              /* navegação não permitida: a janela já está em foco */
            }
          }
          return;
        }
      }
      await self.clients.openWindow(target);
    })(),
  );
});
