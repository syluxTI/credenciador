import { Injectable } from '@nestjs/common';
import { formatDocument, resolvePeriodRange, splitInvoice, type ReportPeriod } from '@credenciador/shared';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { EventsService } from '../events/events.service.js';
import { rangeToInstants, readInvoiceParty } from '../orders/order-support.js';

const HEADER = [
  'pedido',
  'pago_em',
  'cliente',
  'documento_contrato',
  'e_mail_contrato',
  'produtos',
  'vendedor',
  'total_centavos',
  'produto_80_centavos',
  'servico_iss_20_centavos',
  'total_reais',
  'produto_80_reais',
  'servico_iss_20_reais',
];

function csvCell(value: string | number): string {
  const text = String(value);
  // Neutraliza fórmulas de planilha (=, +, -, @) vindas de campos de texto livre.
  const safe = typeof value === 'string' && /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return /[";\n\r,]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

const BOM = String.fromCharCode(0xfeff);

const reais = (cents: number): string => (cents / 100).toFixed(2).replace('.', ',');

/**
 * Exportação para nota fiscal: uma linha por pedido pago, com a divisão 80% produto / 20% ISS. Usada pela rota
 * `/reports/export/invoices` (fatia de relatórios). O documento e o e-mail saem do formulário de fechamento (dados do
 * contrato); sem formulário, ficam em branco. Separador ";" (Excel pt-BR) e BOM UTF-8.
 */
@Injectable()
export class InvoiceExportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: EventsService,
  ) {}

  async csv(period: ReportPeriod = 'ALL', eventId?: string): Promise<{ filename: string; content: string; rows: number }> {
    const event = await this.events.resolve(eventId);
    const days = event.days.map((day) => day.toISOString().slice(0, 10));
    const windowEnd = event.goalWindowEnd ? event.goalWindowEnd.toISOString().slice(0, 10) : null;
    const range = rangeToInstants(resolvePeriodRange(period, days, windowEnd), event.timezone);
    const orders = await this.prisma.order.findMany({
      where: {
        eventId: event.id,
        status: { in: ['PAID', 'CONTRACT_SIGNED'] },
        ...(range.gte || range.lt ? { paidAt: range } : {}),
      },
      orderBy: { paidAt: 'asc' },
      include: {
        customer: { select: { name: true } },
        seller: { select: { displayName: true } },
        contractForm: { select: { answers: true } },
        items: { select: { product: { select: { name: true } } } },
      },
    });
    const lines = [HEADER.join(';')];
    for (const order of orders) {
      const net = order.totalCents - order.refundedCents;
      const split = splitInvoice(net);
      const party = readInvoiceParty(order.contractForm?.answers);
      const documento = party?.document ? formatDocument(party.document) : '';
      const cliente = party?.company && party.name ? party.name : (order.customer.name ?? '');
      const produtos = [...new Set(order.items.map((item) => item.product.name))].join(' + ');
      const cells: (string | number)[] = [
        order.number,
        order.paidAt ? order.paidAt.toISOString() : '',
        cliente,
        documento,
        party?.email ?? '',
        produtos,
        order.seller?.displayName ?? 'Sem credenciamento',
        net,
        split.productCents,
        split.serviceCents,
        reais(net),
        reais(split.productCents),
        reais(split.serviceCents),
      ];
      lines.push(cells.map(csvCell).join(';'));
    }
    return { filename: 'notas-fiscais.csv', content: `${BOM}${lines.join('\r\n')}\r\n`, rows: orders.length };
  }
}
