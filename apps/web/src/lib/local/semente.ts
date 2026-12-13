import { ENERGY_SEGMENTS, milestoneSegmentIndex } from '@credenciador/shared';
import { registrarSemente, VERSAO_BANCO, type BancoLocal, type ClienteLocal, type UsuarioLocal } from './db';

/**
 * Semente da vitrine: dados coerentes para o app abrir cheio, sem API e sem banco.
 * Tudo aqui é demonstração — nada vem de um ambiente real.
 */

/** Senha aceita para qualquer pessoa da equipe na vitrine. */
export const SENHA_VITRINE = 'horsepass';

/** UUID estável a partir de um número: o mesmo índice dá sempre o mesmo id. */
export function id(n: number): string {
  const h = n.toString(16).padStart(12, '0');
  return `0000${h.slice(0, 4)}-${h.slice(4, 8)}-4000-8000-${h.slice(0, 12).padStart(12, '0')}`;
}

const AGORA = () => new Date();

function dia(offset: number): string {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return d.toISOString().slice(0, 10);
}

function hora(offsetHoras: number): string {
  const d = new Date();
  d.setHours(d.getHours() + offsetHoras, 0, 0, 0);
  return d.toISOString();
}

const DIA_1 = dia(0);
const DIA_2 = dia(1);

/**
 * Horário dentro de um dia do evento, em UTC a partir da própria string do dia.
 * Assim o recorte por período (que compara os 10 primeiros caracteres do ISO) sempre bate.
 */
function noDia(dia: string, hora: number, minuto = 0): string {
  const hh = String(Math.max(0, Math.min(23, hora))).padStart(2, '0');
  const mm = String(minuto).padStart(2, '0');
  return `${dia}T${hh}:${mm}:00.000Z`;
}

const NOMES_EQUIPE: [string, string, UsuarioLocal['roles'], string | null][] = [
  ['Helena Prado', 'Helena P.', ['ADMIN'], null],
  ['Rafael Siqueira', 'Rafael S.', ['LEADER', 'SELLER'], 'Time Norte'],
  ['Mariana Costa', 'Mariana C.', ['SELLER'], 'Time Norte'],
  ['Tiago Álvares', 'Tiago Á.', ['SELLER'], 'Time Norte'],
  ['Beatriz Nunes', 'Beatriz N.', ['LEADER', 'SELLER'], 'Time Sul'],
  ['Caio Esteves', 'Caio E.', ['SELLER'], 'Time Sul'],
  ['Luana Ferraz', 'Luana F.', ['SELLER'], 'Time Sul'],
  ['Pedro Macedo', 'Pedro M.', ['CASHIER'], null],
  ['Sofia Rangel', 'Sofia R.', ['CREDENTIALER'], null],
  ['Vitor Camargo', 'Vitor C.', ['CREDENTIALER', 'CASHIER'], null],
];

const NOMES_CLIENTES = [
  'Ana Ribeiro', 'Bruno Teixeira', 'Carla Monteiro', 'Diego Fontes', 'Elisa Cardoso',
  'Fábio Moraes', 'Gabriela Lins', 'Henrique Bastos', 'Isabel Queiroz', 'João Petrucci',
  'Karina Sales', 'Leonardo Vidal', 'Marta Andrade', 'Nelson Arruda', 'Olívia Peçanha',
  'Paulo Rezende', 'Queila Martins', 'Ricardo Dantas', 'Simone Vaz', 'Tomás Guerra',
  'Úrsula Brandão', 'Valter Pires', 'Wanda Coelho', 'Yuri Sampaio',
];

const EMPRESAS = [
  'Alvorada Log', 'Beta Clínicas', 'Cedro Agro', 'Dunas Turismo', 'Estação Doce',
  'Fluxo Contábil', 'Granito Obras', 'Horizonte Pet', 'Íris Estética', 'Jade Moda',
];

const CARGOS = ['Sócio-fundador', 'Diretora', 'Gerente comercial', 'CEO', 'Coordenador'];
const FATURAMENTOS = ['Até 30 mil', '30 a 100 mil', '100 a 300 mil', 'Acima de 300 mil'];
const COLABORADORES = ['1 a 5', '6 a 15', '16 a 40', 'Mais de 40'];

function cpfFalso(n: number): string {
  return String(10000000000 + n * 1234567).slice(0, 11);
}

function telefoneFalso(n: number): string {
  return `5511${String(900000000 + n * 1111).slice(0, 9)}`;
}

function criarSemente(): BancoLocal {
  const agora = AGORA().toISOString();

  // ── Equipe ────────────────────────────────────────────────────────────────
  const usuarios: UsuarioLocal[] = NOMES_EQUIPE.map(([name, displayName, roles, teamName], i) => ({
    id: id(100 + i),
    name,
    displayName,
    firstName: name.split(' ')[0]!,
    roles,
    status: i === NOMES_EQUIPE.length - 1 ? 'INVITED' : 'ACTIVE',
    cpf: cpfFalso(i + 1),
    whatsapp: telefoneFalso(i + 1),
    email: `${name.split(' ')[0]!.toLowerCase()}@horsepass.app`,
    leaderId: null,
    teamName,
    photoUrl: null,
    senha: SENHA_VITRINE,
    mustChangePassword: false,
    passwordChangedAt: agora,
    lastLoginAt: i === 0 ? agora : hora(-3),
    createdAt: hora(-720),
    preferences: { notifyEachSale: true, notifyMilestone: true },
  }));
  const norte = usuarios[1]!;
  const sul = usuarios[4]!;
  for (const u of usuarios) {
    if (u.teamName === 'Time Norte' && u.id !== norte.id) u.leaderId = norte.id;
    if (u.teamName === 'Time Sul' && u.id !== sul.id) u.leaderId = sul.id;
  }

  // ── Produtos ──────────────────────────────────────────────────────────────
  const produtos: BancoLocal['produtos'] = [
    {
      id: id(200),
      name: 'Vanguard',
      logoKey: null,
      logoFileId: null,
      logoUrl: null,
      logoLightFileId: null,
      logoLightUrl: null,
      description: 'Programa anual de aceleração para donos de negócio.',
      cashPriceCents: 1_200_000,
      installmentPriceCents: 1_440_000,
      maxInstallments: 12,
      listCashPriceCents: 1_500_000,
      listInstallmentPriceCents: 1_800_000,
      deliverables: ['12 encontros mensais', 'Mentoria individual', 'Comunidade fechada'],
      seats: 120,
      seatsRemaining: 41,
      validUntil: null,
      isActive: true,
      isAvailable: true,
      secondSeatEnabled: true,
      sortOrder: 0,
      updatedAt: agora,
    },
    {
      id: id(201),
      name: 'Iron Business',
      logoKey: null,
      logoFileId: null,
      logoUrl: null,
      logoLightFileId: null,
      logoLightUrl: null,
      description: 'Imersão de três dias em gestão e operação.',
      cashPriceCents: 480_000,
      installmentPriceCents: 576_000,
      maxInstallments: 10,
      listCashPriceCents: 600_000,
      listInstallmentPriceCents: 720_000,
      deliverables: ['3 dias de imersão', 'Material impresso', 'Acesso à gravação'],
      seats: 200,
      seatsRemaining: 96,
      validUntil: null,
      isActive: true,
      isAvailable: true,
      secondSeatEnabled: false,
      sortOrder: 1,
      updatedAt: agora,
    },
  ];

  // ── Evento e categorias ───────────────────────────────────────────────────
  const evento: BancoLocal['evento'] = {
    id: id(1),
    name: 'HorsePass Experience 2026',
    slug: 'horsepass-experience-2026',
    description: 'Dois dias de conteúdo, negócios e credenciamento ao vivo.',
    venue: 'Pavilhão Echo — São Paulo',
    startsAt: `${DIA_1}T12:00:00.000Z`,
    endsAt: `${DIA_2}T23:00:00.000Z`,
    timezone: 'America/Sao_Paulo',
    days: [DIA_1, DIA_2],
    status: 'ACTIVE',
    isDefault: true,
    externalQrRequiresConfirmation: true,
    goalWindowStart: DIA_1,
    goalWindowEnd: DIA_2,
    capacity: 1200,
    expectedAttendance: 980,
    cashierLocation: 'Foyer, ao lado do credenciamento',
    goalReferenceProductId: produtos[0]!.id,
    today: { date: DIA_1, dayIndex: 1, isLive: true },
    createdAt: hora(-2000),
    updatedAt: agora,
  };

  const categorias: BancoLocal['categorias'] = [
    { id: id(300), name: 'VIP', tier: 'VIP', ticketCount: 6, activeTodayCount: 4 },
    { id: id(301), name: 'Gold', tier: 'GOLD', ticketCount: 9, activeTodayCount: 5 },
    { id: id(302), name: 'Silver', tier: 'SILVER', ticketCount: 9, activeTodayCount: 3 },
  ];

  // ── Participantes e ingressos ─────────────────────────────────────────────
  const clientes: ClienteLocal[] = NOMES_CLIENTES.map((name, i) => ({
    id: id(400 + i),
    name,
    document: cpfFalso(50 + i),
    email: `${name.split(' ')[0]!.toLowerCase()}@${EMPRESAS[i % EMPRESAS.length]!.split(' ')[0]!.toLowerCase()}.com.br`,
    phone: telefoneFalso(50 + i),
    phoneOriginal: telefoneFalso(50 + i),
    phoneUpdatedAt: null,
    phoneUpdatedBy: null,
    company: EMPRESAS[i % EMPRESAS.length]!,
    role: CARGOS[i % CARGOS.length]!,
    revenue: FATURAMENTOS[i % FATURAMENTOS.length]!,
    employees: COLABORADORES[i % COLABORADORES.length]!,
    cnpj: `${String(10000000 + i * 1111).slice(0, 8)}000190`,
    needsReview: i % 7 === 3,
    createdAt: hora(-500 + i),
  }));

  const ingressos: BancoLocal['ingressos'] = clientes.map((c, i) => ({
    id: id(500 + i),
    code: `HP${String(100000 + i * 37)}`,
    customerId: c.id,
    categoryId: categorias[i % 3]!.id,
    status: i % 3 === 0 ? 'VALIDATED' : 'PENDING',
    origin: i % 11 === 5 ? 'COURTESY' : 'SALE',
    source: 'EDUZZ',
    createdAt: hora(-480 + i),
  }));

  // ── Pedidos, pagamentos e validações ──────────────────────────────────────
  const vendedores = usuarios.filter((u) => u.roles.includes('SELLER'));
  const pedidos: BancoLocal['pedidos'] = [];
  const pagamentos: BancoLocal['pagamentos'] = [];

  const PLANO: { status: BancoLocal['pedidos'][number]['status']; produto: 0 | 1; qtd: number }[] = [
    { status: 'PAID', produto: 0, qtd: 1 },
    { status: 'PAID', produto: 0, qtd: 1 },
    { status: 'PAID', produto: 1, qtd: 2 },
    { status: 'PAID', produto: 0, qtd: 1 },
    { status: 'CONTRACT_SIGNED', produto: 0, qtd: 1 },
    { status: 'PAID', produto: 1, qtd: 1 },
    { status: 'PAYMENT_REVIEW', produto: 0, qtd: 1 },
    { status: 'FORM_FILLED', produto: 1, qtd: 1 },
    { status: 'CLOSED', produto: 0, qtd: 1 },
    { status: 'CLOSED', produto: 1, qtd: 1 },
    { status: 'OPEN', produto: 0, qtd: 1 },
    { status: 'CANCELED', produto: 1, qtd: 1 },
  ];

  PLANO.forEach((p, i) => {
    const produto = produtos[p.produto]!;
    const vendedor = vendedores[i % vendedores.length]!;
    const cliente = clientes[i]!;
    const unit = produto.installmentPriceCents ?? produto.cashPriceCents;
    const total = unit * p.qtd;
    const pago = p.status === 'PAID' || p.status === 'CONTRACT_SIGNED';
    const pedidoId = id(600 + i);
    pedidos.push({
      id: pedidoId,
      number: 1001 + i,
      status: p.status,
      channel: i === 2 ? 'CASHIER' : 'SELLER',
      customerId: cliente.id,
      sellerId: i === 2 ? null : vendedor.id,
      items: [{ productId: produto.id, quantity: p.qtd, unitCents: unit }],
      discountBasisPoints: i === 4 ? 500 : 0,
      totalCents: i === 4 ? Math.round(total * 0.95) : total,
      refundedCents: p.status === 'CANCELED' ? total : 0,
      partnerName: produto.secondSeatEnabled && i % 4 === 0 ? 'Sócio convidado' : null,
      secondSeatName: null,
      formToken: `tok${String(900000 + i * 13)}formulario`,
      formFilledAt: ['FORM_FILLED', 'PAYMENT_REVIEW', 'PAID', 'CONTRACT_SIGNED'].includes(p.status)
        ? noDia(DIA_1, 10 + (i % 7), 20)
        : null,
      createdAt: noDia(DIA_1, 9 + (i % 7)),
      closedAt: p.status === 'OPEN' ? null : noDia(DIA_1, 9 + (i % 7), 40),
      paidAt: pago ? noDia(DIA_1, 10 + (i % 7), 50) : null,
      canceledAt: p.status === 'CANCELED' ? noDia(DIA_1, 16) : null,
    });
    if (pago || p.status === 'PAYMENT_REVIEW') {
      pagamentos.push({
        id: id(700 + i),
        orderId: pedidoId,
        method: (['PIX', 'CREDIT', 'DEBIT', 'TRANSFER', 'CASH'] as const)[i % 5]!,
        amountCents: i === 4 ? Math.round(total * 0.95) : total,
        installments: i % 2 === 0 ? 12 : null,
        receiptFileId: null,
        reconciliation: i % 3 === 0 ? 'CHECKED' : 'REGISTERED',
        registeredBy: i === 2 ? usuarios[7]!.id : vendedor.id,
        registeredAt: noDia(DIA_1, 10 + (i % 7), 55),
        note: null,
      });
    }
  });

  const pagoCents = pedidos
    .filter((p) => p.status === 'PAID' || p.status === 'CONTRACT_SIGNED')
    .reduce((soma, p) => soma + p.totalCents - p.refundedCents, 0);

  // ── Marcos da meta ────────────────────────────────────────────────────────
  const VALORES_MARCO = [3_000_000, 6_000_000, 9_000_000, 12_000_000, 15_000_000];
  const PREMIOS = [
    'Jantar da equipe',
    'Day off coletivo',
    'Bônus de time',
    'Viagem de imersão',
    'Prêmio máximo',
  ];
  const maxMarco = Math.max(...VALORES_MARCO);
  const marcos: BancoLocal['marcos'] = VALORES_MARCO.map((amountCents, i) => ({
    id: id(800 + i),
    amountCents,
    prize: PREMIOS[i]!,
    sortOrder: i,
    reachedAt: pagoCents >= amountCents ? hora(-8 + i) : null,
    segmentIndex: milestoneSegmentIndex(amountCents, maxMarco, ENERGY_SEGMENTS),
  }));

  // ── Avisos ────────────────────────────────────────────────────────────────
  const avisos: BancoLocal['avisos'] = [
    {
      id: id(900),
      kind: 'SALE',
      title: null,
      body: 'Nova venda de Vanguard com a tag de Mariana C.',
      author: null,
      sentAt: hora(-1),
      read: false,
      metadata: { orderId: pedidos[0]!.id },
      targetUserIds: [],
    },
    {
      id: id(901),
      kind: 'MILESTONE',
      title: 'Marco batido',
      body: 'Batemos R$ 30.000! Jantar da equipe desbloqueado.',
      author: null,
      sentAt: hora(-5),
      read: false,
      metadata: { milestoneId: marcos[0]!.id },
      targetUserIds: [],
    },
    {
      id: id(902),
      kind: 'ANNOUNCEMENT',
      title: 'Aviso da coordenação',
      body: 'Troca de turno do credenciamento às 14h. Confiram a escala.',
      author: { id: usuarios[0]!.id, displayName: usuarios[0]!.displayName, photoUrl: null },
      sentAt: hora(-9),
      read: true,
      metadata: {},
      targetUserIds: [],
    },
    {
      id: id(903),
      kind: 'FORM_FILLED',
      title: null,
      body: 'Formulário do pedido 1008 foi preenchido.',
      author: null,
      sentAt: hora(-2),
      read: false,
      metadata: { orderId: pedidos[7]!.id },
      targetUserIds: [],
    },
    {
      id: id(904),
      kind: 'APPROVAL_REQUESTED',
      title: null,
      body: 'Pedido de desconto de 5% aguardando aprovação.',
      author: null,
      sentAt: hora(-3),
      read: true,
      metadata: { approvalKind: 'DISCOUNT', approvalId: id(1000) },
      targetUserIds: [],
    },
  ];

  // ── Comunicados ───────────────────────────────────────────────────────────
  const comunicados: BancoLocal['comunicados'] = [
    {
      id: id(950),
      body: 'Troca de turno do credenciamento às 14h. Confiram a escala.',
      audienceRoles: [],
      author: { id: usuarios[0]!.id, displayName: usuarios[0]!.displayName },
      scheduledFor: null,
      sentAt: hora(-9),
      canceledAt: null,
      recipientCount: usuarios.filter((u) => u.status === 'ACTIVE').length,
      readCount: 6,
      createdAt: hora(-9),
    },
    {
      id: id(951),
      body: 'Reunião rápida de vendas no palco 2, 18h30.',
      audienceRoles: ['SELLER', 'LEADER'],
      author: { id: usuarios[0]!.id, displayName: usuarios[0]!.displayName },
      scheduledFor: hora(4),
      sentAt: null,
      canceledAt: null,
      recipientCount: 6,
      readCount: 0,
      createdAt: hora(-1),
    },
  ];

  // ── Cronograma ────────────────────────────────────────────────────────────
  const GRADE: [string, string, string | null, string, string | null, boolean][] = [
    [DIA_1, '08:00', '09:00', 'Credenciamento', null, false],
    [DIA_1, '09:00', '10:30', 'Abertura', 'Helena Prado', true],
    [DIA_1, '10:45', '12:00', 'Gestão que cabe no dia', 'Rafael Siqueira', false],
    [DIA_1, '13:30', '15:00', 'Vendas sem desconto', 'Beatriz Nunes', false],
    [DIA_1, '15:30', '17:00', 'Painel de casos', null, false],
    [DIA_1, '19:00', null, 'Jantar de relacionamento', null, true],
    [DIA_2, '08:30', '09:30', 'Credenciamento dia 2', null, false],
    [DIA_2, '09:30', '11:00', 'Operação enxuta', 'Mariana Costa', false],
    [DIA_2, '11:15', '12:30', 'Oficina de processos', 'Caio Esteves', false],
    [DIA_2, '14:00', '16:00', 'Encerramento e premiação', 'Helena Prado', true],
  ];
  const cronograma: BancoLocal['cronograma'] = GRADE.map(
    ([day, startTime, endTime, title, speaker, isHighlight], i) => ({
      id: id(1100 + i),
      day,
      startTime,
      endTime,
      title,
      speaker,
      location: isHighlight ? 'Palco principal' : 'Sala 2',
      isHighlight,
      sortOrder: i,
      isNow: false,
      updatedAt: agora,
    }),
  );

  // ── Validações do credenciamento ──────────────────────────────────────────
  const credenciadores = usuarios.filter((u) => u.roles.includes('CREDENTIALER'));
  const validacoes: BancoLocal['validacoes'] = ingressos
    .filter((t) => t.status === 'VALIDATED')
    .map((t, i) => ({
      id: id(1200 + i),
      ticketId: t.id,
      customerName: clientes.find((c) => c.id === t.customerId)?.name ?? 'Participante',
      outcome: i === 2 ? 'DUPLICATE' : 'APPROVED',
      method: i % 2 === 0 ? 'QR_EXTERNAL' : 'MANUAL_SEARCH',
      eventDay: DIA_1,
      operatorId: credenciadores[i % credenciadores.length]!.id,
      createdAt: noDia(DIA_1, 8 + (i % 6), (i * 7) % 60),
    }));

  // ── Aprovações pendentes ──────────────────────────────────────────────────
  const aprovacoes: BancoLocal['aprovacoes'] = [
    {
      id: id(1000),
      kind: 'DISCOUNT',
      orderId: pedidos[8]!.id,
      requestedBy: vendedores[0]!.id,
      status: 'PENDING',
      basisPoints: 500,
      reason: 'Cliente fechando dois lugares.',
      decidedBy: null,
      decidedAt: null,
      createdAt: hora(-3),
    },
    {
      id: id(1001),
      kind: 'CANCELLATION',
      orderId: pedidos[11]!.id,
      requestedBy: vendedores[1]!.id,
      status: 'PENDING',
      basisPoints: null,
      reason: 'Desistência por motivo de saúde.',
      decidedBy: null,
      decidedAt: null,
      createdAt: hora(-4),
    },
    {
      id: id(1002),
      kind: 'PAYMENT',
      orderId: pedidos[6]!.id,
      requestedBy: usuarios[7]!.id,
      status: 'PENDING',
      basisPoints: null,
      reason: 'Comprovante de transferência para conferir.',
      decidedBy: null,
      decidedAt: null,
      createdAt: hora(-2),
    },
  ];

  // ── Modelos de mensagem ───────────────────────────────────────────────────
  const modelosMensagem: BancoLocal['modelosMensagem'] = [
    {
      id: id(1300),
      name: 'Primeiro contato',
      body: 'Olá, {{nome}}! Aqui é {{vendedor}}, do HorsePass Experience. Posso te mostrar as opções?',
      suggestion: 'NO_ORDER',
      isActive: true,
      updatedAt: agora,
    },
    {
      id: id(1301),
      name: 'Lembrete de formulário',
      body: 'Oi, {{nome}}! Falta só preencher o formulário para fecharmos: {{link}}',
      suggestion: 'FORM_REMINDER',
      isActive: true,
      updatedAt: agora,
    },
    {
      id: id(1302),
      name: 'Pagamento confirmado',
      body: '{{nome}}, pagamento confirmado! Seja bem-vindo ao {{produto}}.',
      suggestion: 'PAID',
      isActive: true,
      updatedAt: agora,
    },
    {
      id: id(1303),
      name: 'Últimas vagas',
      body: '{{nome}}, restam poucas vagas do {{produto}}. Quer garantir a sua?',
      suggestion: 'SCARCITY',
      isActive: true,
      updatedAt: agora,
    },
  ];

  // ── Importações ───────────────────────────────────────────────────────────
  const importacoes: BancoLocal['importacoes'] = [
    {
      id: id(1400),
      fileName: 'eduzz-pedidos-dia1.xlsx',
      mode: 'TICKETS',
      status: 'COMPLETED',
      totalRows: 24,
      okRows: 22,
      warnRows: 2,
      errorRows: 0,
      createdBy: usuarios[0]!.id,
      createdAt: hora(-48),
      finishedAt: hora(-47),
    },
    {
      id: id(1401),
      fileName: 'typeform-complemento.csv',
      mode: 'ENRICH',
      status: 'VALIDATED',
      totalRows: 18,
      okRows: 15,
      warnRows: 2,
      errorRows: 1,
      createdBy: usuarios[0]!.id,
      createdAt: hora(-6),
      finishedAt: null,
    },
  ];

  // ── Auditoria ─────────────────────────────────────────────────────────────
  const auditoria: BancoLocal['auditoria'] = [
    {
      id: id(1500),
      action: 'auth.login.success',
      actorId: usuarios[0]!.id,
      actorName: usuarios[0]!.displayName,
      outcome: 'SUCCESS',
      targetType: 'user',
      targetId: usuarios[0]!.id,
      metadata: {},
      createdAt: hora(-1),
    },
    {
      id: id(1501),
      action: 'order.closed',
      actorId: vendedores[0]!.id,
      actorName: vendedores[0]!.displayName,
      outcome: 'SUCCESS',
      targetType: 'order',
      targetId: pedidos[0]!.id,
      metadata: { number: '1001' },
      createdAt: hora(-24),
    },
    {
      id: id(1502),
      action: 'customer.document_revealed',
      actorId: usuarios[0]!.id,
      actorName: usuarios[0]!.displayName,
      outcome: 'SUCCESS',
      targetType: 'customer',
      targetId: clientes[0]!.id,
      metadata: {},
      createdAt: hora(-20),
    },
  ];

  return {
    versao: VERSAO_BANCO,
    usuarioAtual: null,
    csrfToken: 'vitrine-csrf',
    sessoes: [],
    evento,
    categorias,
    usuarios,
    clientes,
    ingressos,
    produtos,
    pedidos,
    pagamentos,
    marcos,
    avisos,
    comunicados,
    cronograma,
    validacoes,
    aprovacoes,
    modelosMensagem,
    mensagensAtena: [],
    baseAtena: {
      content:
        'HorsePass Experience 2026. Credenciamento no foyer a partir das 8h. ' +
        'Caixa ao lado do credenciamento. Vanguard e Iron Business são os produtos do evento.',
      updatedAt: agora,
      updatedBy: null,
    },
    auditoria,
    importacoes,
    contatosWhatsapp: [],
    arquivos: [],
    proximoPedido: 1001 + PLANO.length,
  };
}

registrarSemente(criarSemente);

export { criarSemente };
