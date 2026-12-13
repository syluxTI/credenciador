import type {
  Announcement,
  ApprovalKind,
  ApprovalStatus,
  AssistantRole,
  AuditOutcome,
  Event,
  ImportMode,
  ImportStatus,
  Milestone,
  NoticeItem,
  OrderChannel,
  OrderStatus,
  PaymentMethod,
  Product,
  ReconciliationStatus,
  Role,
  ScheduleItem,
  TicketCategory,
  TicketOrigin,
  TicketSource,
  TicketStatus,
  UserStatus,
  ValidationMethod,
  ValidationOutcome,
} from '@credenciador/shared';

/**
 * Banco local do HorsePass: tudo mora no localStorage do aparelho.
 *
 * Esta é a troca pedida para a vitrine: nenhuma chamada a API, Postgres, Docker ou serviço
 * externo. O estado é um único JSON versionado; cada gravação regrava o blob inteiro, o que é
 * barato no volume de uma demonstração e evita qualquer desencontro entre tabelas.
 */

export const CHAVE_BANCO = 'horsepass:banco';
export const VERSAO_BANCO = 2;

export interface UsuarioLocal {
  id: string;
  name: string;
  displayName: string;
  firstName: string;
  roles: Role[];
  status: UserStatus;
  cpf: string | null;
  whatsapp: string | null;
  email: string | null;
  leaderId: string | null;
  teamName: string | null;
  photoUrl: string | null;
  senha: string;
  mustChangePassword: boolean;
  passwordChangedAt: string | null;
  lastLoginAt: string | null;
  createdAt: string;
  preferences: { notifyEachSale: boolean; notifyMilestone: boolean };
}

export interface ClienteLocal {
  id: string;
  name: string;
  document: string | null;
  email: string | null;
  phone: string | null;
  phoneOriginal: string | null;
  phoneUpdatedAt: string | null;
  phoneUpdatedBy: string | null;
  company: string | null;
  role: string | null;
  revenue: string | null;
  employees: string | null;
  cnpj: string | null;
  needsReview: boolean;
  createdAt: string;
}

export interface IngressoLocal {
  id: string;
  code: string;
  customerId: string;
  categoryId: string;
  status: TicketStatus;
  origin: TicketOrigin;
  source: TicketSource;
  createdAt: string;
}

export interface ItemPedidoLocal {
  productId: string;
  quantity: number;
  unitCents: number;
}

export interface PagamentoLocal {
  id: string;
  orderId: string;
  method: PaymentMethod;
  amountCents: number;
  installments: number | null;
  receiptFileId: string | null;
  reconciliation: ReconciliationStatus;
  registeredBy: string;
  registeredAt: string;
  note: string | null;
}

export interface PedidoLocal {
  id: string;
  number: number;
  status: OrderStatus;
  channel: OrderChannel;
  customerId: string;
  sellerId: string | null;
  items: ItemPedidoLocal[];
  discountBasisPoints: number;
  totalCents: number;
  refundedCents: number;
  partnerName: string | null;
  secondSeatName: string | null;
  formToken: string | null;
  formFilledAt: string | null;
  createdAt: string;
  closedAt: string | null;
  paidAt: string | null;
  canceledAt: string | null;
}

export interface ValidacaoLocal {
  id: string;
  ticketId: string | null;
  customerName: string;
  outcome: ValidationOutcome;
  method: ValidationMethod;
  eventDay: string;
  operatorId: string;
  createdAt: string;
}

export interface AprovacaoLocal {
  id: string;
  kind: ApprovalKind;
  orderId: string;
  requestedBy: string;
  status: ApprovalStatus;
  basisPoints: number | null;
  reason: string;
  decidedBy: string | null;
  decidedAt: string | null;
  createdAt: string;
}

export interface ModeloMensagemLocal {
  id: string;
  name: string;
  body: string;
  suggestion: string | null;
  isActive: boolean;
  updatedAt: string;
}

export interface MensagemAtenaLocal {
  id: string;
  userId: string;
  role: AssistantRole;
  content: string;
  createdAt: string;
}

export interface RegistroAuditoriaLocal {
  id: string;
  action: string;
  actorId: string | null;
  actorName: string | null;
  outcome: AuditOutcome;
  targetType: string | null;
  targetId: string | null;
  metadata: Record<string, string>;
  createdAt: string;
}

export interface ImportacaoLocal {
  id: string;
  fileName: string;
  mode: ImportMode;
  status: ImportStatus;
  totalRows: number;
  okRows: number;
  warnRows: number;
  errorRows: number;
  createdBy: string;
  createdAt: string;
  finishedAt: string | null;
}

export interface SessaoLocal {
  id: string;
  userId: string;
  device: string;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
  current: boolean;
}

export interface BancoLocal {
  versao: number;
  usuarioAtual: string | null;
  csrfToken: string;
  sessoes: SessaoLocal[];
  evento: Event;
  categorias: TicketCategory[];
  usuarios: UsuarioLocal[];
  clientes: ClienteLocal[];
  ingressos: IngressoLocal[];
  produtos: Product[];
  pedidos: PedidoLocal[];
  pagamentos: PagamentoLocal[];
  marcos: Milestone[];
  avisos: (NoticeItem & { targetUserIds: string[] })[];
  comunicados: Announcement[];
  cronograma: ScheduleItem[];
  validacoes: ValidacaoLocal[];
  aprovacoes: AprovacaoLocal[];
  modelosMensagem: ModeloMensagemLocal[];
  mensagensAtena: MensagemAtenaLocal[];
  baseAtena: { content: string; updatedAt: string; updatedBy: string | null };
  auditoria: RegistroAuditoriaLocal[];
  importacoes: ImportacaoLocal[];
  contatosWhatsapp: { id: string; customerId: string; createdAt: string }[];
  arquivos: { id: string; name: string; type: string; dataUrl: string; purpose: string; createdAt: string }[];
  proximoPedido: number;
}

let banco: BancoLocal | null = null;
const ouvintes = new Set<() => void>();

function armazenamento(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** Lê o banco do localStorage; semeia na primeira vez ou quando a versão muda. */
export function lerBanco(): BancoLocal {
  if (banco) return banco;
  const store = armazenamento();
  const cru = store?.getItem(CHAVE_BANCO);
  if (cru) {
    try {
      const salvo = JSON.parse(cru) as BancoLocal;
      if (salvo.versao === VERSAO_BANCO) {
        banco = salvo;
        return banco;
      }
    } catch {
      // Banco corrompido: cai na semente.
    }
  }
  // Importação tardia evita ciclo entre db e semente.
  banco = criarSemente();
  gravar();
  return banco;
}

/** Aplica uma mudança e persiste. O retorno da função é repassado ao chamador. */
export function mutar<T>(fn: (b: BancoLocal) => T): T {
  const b = lerBanco();
  const saida = fn(b);
  gravar();
  for (const ouvinte of ouvintes) ouvinte();
  return saida;
}

function gravar(): void {
  const store = armazenamento();
  if (!store || !banco) return;
  try {
    store.setItem(CHAVE_BANCO, JSON.stringify(banco));
  } catch {
    // Cota cheia: o app segue com o estado em memória.
  }
}

/** Avisa quando o banco muda (usado pelo barramento que simula o SSE). */
export function ouvirBanco(fn: () => void): () => void {
  ouvintes.add(fn);
  return () => ouvintes.delete(fn);
}

/** Zera o banco e volta à semente (usado pelo reset do evento e pela tela de ajustes). */
export function reiniciarBanco(): void {
  banco = criarSemente();
  gravar();
  for (const ouvinte of ouvintes) ouvinte();
}

let criarSemente: () => BancoLocal = () => {
  throw new Error('semente não registrada');
};

/** A semente se registra aqui para que db.ts não dependa dela em tempo de carga. */
export function registrarSemente(fn: () => BancoLocal): void {
  criarSemente = fn;
}
