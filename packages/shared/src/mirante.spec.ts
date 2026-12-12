import { describe, expect, it } from 'vitest';
import {
  AUDIT_ACTIONS,
  AUDIT_ACTION_LABELS,
  ROLE_GROUPS,
  SSE_EVENTS,
  SSE_PAYLOAD_SCHEMAS,
  applyDiscount,
  orderTotalCents,
  partnerSurchargeCents,
  secondSeatSurchargeCents,
  buildEnergySegments,
  buildWhatsappUrl,
  createAnnouncementRequestSchema,
  createOrderRequestSchema,
  createStaffUserRequestSchema,
  deriveDisplayName,
  firstName,
  formatBRL,
  formatBRLCompact,
  formatPercentBps,
  formatWhatsapp,
  hasAnyRole,
  milestoneSegmentIndex,
  missingTemplateVariables,
  normalizeWhatsapp,
  parseBRLToCents,
  periodLabel,
  registerPaymentRequestSchema,
  renderTemplate,
  requestCancellationRequestSchema,
  resolvePeriodRange,
  rolesSchema,
  splitInvoice,
  ticketTierFromCategory,
  unknownTemplateVariables,
  createMessageTemplateRequestSchema,
  audienceCountQuerySchema,
  contractFormAnswersSchema,
  reconcilePaymentRequestSchema,
} from './index.js';

const UUID = '01900000-0000-7000-8000-000000000001';

describe('perfis', () => {
  it('autoriza por "qualquer um destes perfis"', () => {
    expect(hasAnyRole(['SELLER', 'CASHIER'], ROLE_GROUPS.CASHIER_DESK)).toBe(true);
    expect(hasAnyRole(['SELLER'], ROLE_GROUPS.APPROVERS)).toBe(false);
    expect(hasAnyRole(['CREDENTIALER'], ROLE_GROUPS.CHECKIN)).toBe(true);
  });

  it('lista de perfis não pode ser vazia nem repetida', () => {
    expect(rolesSchema.safeParse(['SELLER', 'CASHIER']).success).toBe(true);
    expect(rolesSchema.safeParse([]).success).toBe(false);
    expect(rolesSchema.safeParse(['SELLER', 'SELLER']).success).toBe(false);
    expect(rolesSchema.safeParse(['CUSTOMER']).success).toBe(false);
  });
});

describe('nomes e WhatsApp', () => {
  it('primeiro nome e nome de exibição', () => {
    expect(firstName('mariana costa')).toBe('Mariana');
    expect(deriveDisplayName('Mariana Costa Silva')).toBe('Mariana S.');
    expect(deriveDisplayName('Rafael Tavares (demo)')).toBe('Rafael D.');
    expect(deriveDisplayName('Thiago')).toBe('Thiago');
  });

  it('normaliza WhatsApp com DDI 55 e monta o link wa.me', () => {
    expect(normalizeWhatsapp('(61) 99812-3344')).toBe('5561998123344');
    expect(normalizeWhatsapp('+55 61 99812-3344')).toBe('5561998123344');
    expect(normalizeWhatsapp('6132345678')).toBe('556132345678');
    expect(normalizeWhatsapp('(61) 89812-3344')).toBeNull();
    expect(normalizeWhatsapp('123')).toBeNull();
    expect(formatWhatsapp('5561998123344')).toBe('(61) 99812-3344');
    expect(buildWhatsappUrl('61998123344', 'Oi, Rafael!')).toBe('https://wa.me/5561998123344?text=Oi%2C%20Rafael!');
  });

  it('cadastro da equipe valida CPF e WhatsApp', () => {
    const base = { name: 'Mariana Costa', cpf: '529.982.247-25', whatsapp: '(61) 99812-3344', roles: ['SELLER'] };
    const parsed = createStaffUserRequestSchema.parse(base);
    expect(parsed.cpf).toBe('52998224725');
    expect(parsed.whatsapp).toBe('5561998123344');
    expect(createStaffUserRequestSchema.safeParse({ ...base, cpf: '529.982.247-26' }).success).toBe(false);
    expect(createStaffUserRequestSchema.safeParse({ ...base, roles: [] }).success).toBe(false);
  });
});

describe('dinheiro', () => {
  it('formata em reais (cheio e compacto)', () => {
    expect(formatBRL(4_200_000)).toBe('R$ 42.000');
    expect(formatBRL(4_200_050)).toBe('R$ 42.000,50');
    expect(formatBRLCompact(284_000_000)).toBe('R$ 2,84 mi');
    expect(formatBRLCompact(76_000_000)).toBe('R$ 760 mil');
    expect(formatBRLCompact(98_000)).toBe('R$ 980');
    expect(parseBRLToCents('42.000,50')).toBe(4_200_050);
    expect(parseBRLToCents('abc')).toBeNull();
  });

  it('desconto em pontos-base e split da nota', () => {
    expect(applyDiscount(4_200_000, 500)).toBe(3_990_000);
    expect(formatPercentBps(500)).toBe('5%');
    expect(splitInvoice(4_800_000)).toEqual({ productCents: 3_840_000, serviceCents: 960_000 });
  });
});

describe('barra de energia', () => {
  it('posiciona os marcos e acende os segmentos pagos', () => {
    // Valores fictícios (os marcos reais são dados internos e ficam só no banco).
    const marcos = [45_000_000, 60_000_000, 75_000_000, 100_000_000];
    expect(marcos.map((value) => milestoneSegmentIndex(value, 100_000_000))).toEqual([17, 23, 29, 39]);
    const segments = buildEnergySegments(35_500_000, marcos);
    expect(segments).toHaveLength(40);
    expect(segments.filter((segment) => segment.filled)).toHaveLength(14);
    expect(segments[14]?.tip).toBe(true);
    expect(segments[13]?.delaySeconds).toBe(0.78);
    expect(buildEnergySegments(0, []).every((segment) => !segment.filled)).toBe(true);
  });
});

describe('modelos de WhatsApp', () => {
  it('substitui variáveis e aponta as que faltam', () => {
    const text = renderTemplate('Oi, {primeiro_nome}! Aqui é {vendedor}. {link_formulario}', {
      primeiro_nome: 'Rafael',
      vendedor: 'Mariana C.',
    });
    expect(text).toBe('Oi, Rafael! Aqui é Mariana C.. {link_formulario}');
    expect(missingTemplateVariables(text)).toEqual(['link_formulario']);
    expect(unknownTemplateVariables('Oi {nome}')).toEqual(['nome']);
    expect(createMessageTemplateRequestSchema.safeParse({ name: 'X1', body: 'Oi, {nome_errado}!' }).success).toBe(false);
  });
});

describe('ingressos e períodos', () => {
  it('deriva a faixa do selo pela categoria', () => {
    expect(ticketTierFromCategory('Ingresso VIP')).toBe('VIP');
    expect(ticketTierFromCategory('gold')).toBe('GOLD');
    expect(ticketTierFromCategory('Prata')).toBe('SILVER');
    expect(ticketTierFromCategory('Geral')).toBeNull();
    expect(ticketTierFromCategory(null)).toBeNull();
  });

  it('resolve Dia 1, Dia 2, Pós-evento e Consolidado', () => {
    const days = ['2026-11-20', '2026-11-21'];
    expect(resolvePeriodRange('DAY1', days, '2026-11-26')).toEqual({ from: '2026-11-20', to: '2026-11-20' });
    expect(resolvePeriodRange('POST', days, '2026-11-26')).toEqual({ from: '2026-11-22', to: '2026-11-26' });
    expect(resolvePeriodRange('ALL', days, null)).toEqual({ from: null, to: null });
    expect(periodLabel('DAY2', days)).toBe('Dia 21');
    expect(periodLabel('POST', days)).toBe('Pós-evento');
  });
});

describe('contratos de vendas', () => {
  it('pedido exige participante OU cadastro na hora (só venda sem credenciamento)', () => {
    const items = [{ productId: UUID, condition: 'INSTALLMENTS' }];
    expect(createOrderRequestSchema.safeParse({ customerId: UUID, items }).success).toBe(true);
    expect(createOrderRequestSchema.safeParse({ items }).success).toBe(false);
    const newCustomer = { name: 'Juliana Prado', document: '529.982.247-25' };
    expect(createOrderRequestSchema.safeParse({ newCustomer, items }).success).toBe(false);
    expect(createOrderRequestSchema.safeParse({ newCustomer, items, direct: true }).success).toBe(true);
    expect(createOrderRequestSchema.safeParse({ customerId: UUID, items: [] }).success).toBe(false);
  });

  it('pagamento exige comprovante e chave de idempotência', () => {
    const base = { method: 'PIX', amountCents: 4_200_000, receiptFileId: UUID, clientRequestId: UUID };
    expect(registerPaymentRequestSchema.parse(base).installments).toBe(1);
    expect(registerPaymentRequestSchema.safeParse({ ...base, receiptFileId: undefined }).success).toBe(false);
    expect(registerPaymentRequestSchema.safeParse({ ...base, amountCents: 0 }).success).toBe(false);
  });

  it('cancelamento parcial exige valor; divergência exige explicação', () => {
    expect(requestCancellationRequestSchema.safeParse({ kind: 'PARTIAL', reason: 'Cliente desistiu' }).success).toBe(false);
    expect(
      requestCancellationRequestSchema.safeParse({ kind: 'PARTIAL', reason: 'Cliente desistiu', refundCents: 100 }).success,
    ).toBe(true);
    expect(reconcilePaymentRequestSchema.safeParse({ status: 'DIVERGENT' }).success).toBe(false);
    expect(reconcilePaymentRequestSchema.safeParse({ status: 'CHECKED' }).success).toBe(true);
  });

  it('formulário de fechamento é sempre B2B; CPF de quem assina pode vir da base', () => {
    const base = {
      company: {
        document: '11.222.333/0001-81',
        legalName: 'Monteiro Engenharia Ltda',
        address: { zipCode: '70000-000', street: 'Rua A', number: '10', district: 'Centro', city: 'Brasília', state: 'DF' },
      },
      representative: {
        fullName: 'Rafael Monteiro',
        document: '',
        jobTitle: 'Diretor',
        email: 'rafael@exemplo.com.br',
        phone: '(61) 99812-3344',
      },
      includesPartner: false,
      acceptsTerms: true,
    };
    const ok = contractFormAnswersSchema.parse(base);
    expect(ok.company.document).toBe('11222333000181');
    expect(ok.representative.document).toBeUndefined(); // vazio = usar o CPF da base
    expect(contractFormAnswersSchema.safeParse({ ...base, company: { ...base.company, document: '11.222.333/0001-00' } }).success).toBe(false);
    expect(contractFormAnswersSchema.safeParse({ ...base, representative: { ...base.representative, jobTitle: '' } }).success).toBe(false);
    // sócio: dados obrigatórios quando marcado e CPF diferente do de quem assina
    expect(contractFormAnswersSchema.safeParse({ ...base, includesPartner: true }).success).toBe(false);
    const partner = { fullName: 'Ana Monteiro', document: '529.982.247-25', jobTitle: 'Sócia', email: 'ana@exemplo.com.br', phone: '61998123345' };
    expect(contractFormAnswersSchema.safeParse({ ...base, includesPartner: true, partner }).success).toBe(true);
    const same = { ...base, includesPartner: true, partner, representative: { ...base.representative, document: '529.982.247-25' } };
    expect(contractFormAnswersSchema.safeParse(same).success).toBe(false);
  });

  it('sócio acrescenta 30% sobre a condição; desconto vale sobre o contrato inteiro', () => {
    expect(partnerSurchargeCents(4_800_000)).toBe(1_440_000);
    expect(orderTotalCents(4_800_000, 0, true)).toBe(6_240_000); // Vanguard parcelado 48.000 → 62.400
    expect(orderTotalCents(4_200_000, 0, true)).toBe(5_460_000); // à vista 42.000 → 54.600
    expect(secondSeatSurchargeCents(4_000_000)).toBe(2_000_000);
    expect(orderTotalCents(4_000_000, 0, false, true)).toBe(6_000_000);
    expect(orderTotalCents(4_000_000, 0, true, true)).toBe(7_200_000);
    expect(orderTotalCents(4_000_000, 1_000, true, true)).toBe(6_480_000);
    expect(orderTotalCents(4_200_000, 0, false)).toBe(4_200_000);
    expect(orderTotalCents(4_200_000, 1_000, true)).toBe(4_914_000); // 10% sobre 54.600
  });
});

describe('comunicação e tempo real', () => {
  it('comunicado sem público vai para toda a equipe; contagem aceita lista separada por vírgula', () => {
    expect(createAnnouncementRequestSchema.parse({ body: 'Caixa aberto no lounge' }).audienceRoles).toEqual([]);
    expect(audienceCountQuerySchema.parse({ roles: 'SELLER,CASHIER' }).roles).toEqual(['SELLER', 'CASHIER']);
    expect(audienceCountQuerySchema.safeParse({ roles: 'CUSTOMER' }).success).toBe(false);
  });

  it('todo evento SSE tem schema de payload', () => {
    expect(Object.keys(SSE_PAYLOAD_SCHEMAS).sort()).toEqual([...SSE_EVENTS].sort());
  });

  it('toda ação auditada tem rótulo e nenhum rótulo usa travessão', () => {
    for (const action of AUDIT_ACTIONS) expect(AUDIT_ACTION_LABELS[action]).toBeTruthy();
    expect(Object.values(AUDIT_ACTION_LABELS).some((label) => label.includes('—'))).toBe(false);
  });
});
