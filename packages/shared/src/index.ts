/**
 * @credenciador/shared — contrato único entre API e PWA do Mirante.
 * Schemas Zod (validação nos dois lados), tipos inferidos, enums, rótulos pt-BR e utilidades puras.
 * Nada aqui depende de Node ou de navegador. Mapa completo: docs/mirante/README.md.
 */
export * from './enums.js';
export * from './document.js';
export * from './qr.js';
export * from './text.js';
export * from './phone.js';
export * from './money.js';
export * from './energy.js';
export * from './tiers.js';
export * from './templates.js';
export * from './periods.js';
export * from './fields.js';
export * from './pagination.js';
export * from './errors.js';
export * from './contracts/auth.js';
export * from './contracts/profile.js';
export * from './contracts/users.js';
export * from './contracts/whatsapp.js';
export * from './contracts/events.js';
export * from './contracts/event-reset.js';
export * from './contracts/files.js';
export * from './contracts/validations.js';
export * from './contracts/tickets.js';
export * from './contracts/checkin.js';
export * from './contracts/badge-labels.js';
export * from './contracts/customers.js';
export * from './contracts/participants.js';
export * from './contracts/imports.js';
export * from './contracts/products.js';
export * from './contracts/payments.js';
export * from './contracts/approvals.js';
export * from './contracts/orders.js';
export * from './contracts/order-form.js';
export * from './contracts/goal.js';
export * from './contracts/ranking.js';
export * from './contracts/messaging.js';
export * from './contracts/notices.js';
export * from './contracts/push.js';
export * from './contracts/schedule.js';
export * from './contracts/assistant.js';
export * from './contracts/reports.js';
export * from './contracts/contracts.js';
export * from './contracts/realtime.js';
export * from './contracts/audit.js';
