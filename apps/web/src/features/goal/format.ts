import { formatBRL, formatBRLCompact, type GoalStatus, type Milestone, type RankingEntry, type RankingSort } from '@credenciador/shared';
import type { EnergyMilestone } from '@/design-system';

/** Marcos da API no formato da barra de energia (valor em centavos; o texto do marco é o prêmio do banco). */
export function toEnergyMilestones(goal: GoalStatus): EnergyMilestone[] {
  return goal.milestones.map((milestone) => ({
    value: milestone.amountCents,
    label: milestone.prize,
    reached: milestone.reachedAt !== null,
    valueLabel: formatBRLCompact(milestone.amountCents),
  }));
}

/** "Meta de 20 a 26/11" / "20/11 a 02/12" (null sem janela). */
export function windowLabel(start: string | null, end: string | null): string | null {
  if (!start || !end) return null;
  const [, sm, sd] = start.split('-');
  const [, em, ed] = end.split('-');
  if (!sd || !ed) return null;
  return sm === em ? `${Number(sd)} a ${Number(ed)}/${em}` : `${sd}/${sm} a ${ed}/${em}`;
}

/** Texto longo para o telão: "20 a 26 de novembro". */
export function windowLabelLong(start: string | null, end: string | null): string | null {
  if (!start || !end) return null;
  const month = (value: string): string =>
    new Intl.DateTimeFormat('pt-BR', { month: 'long', timeZone: 'UTC' }).format(new Date(`${value}T12:00:00Z`));
  const sameMonth = start.slice(5, 7) === end.slice(5, 7);
  const sd = Number(start.slice(8, 10));
  const ed = Number(end.slice(8, 10));
  return sameMonth ? `${sd} a ${ed} de ${month(end)}` : `${sd} de ${month(start)} a ${ed} de ${month(end)}`;
}

export function pluralize(name: string, count: number): string {
  if (count === 1) return name;
  return /s$/i.test(name) ? name : `${name}s`;
}

export function productsLabel(count: number): string {
  return `${count} ${count === 1 ? 'produto' : 'produtos'}`;
}

/** Folga para o líder: centavos (valor) ou itens (quantidade). */
export function gapLabel(gap: number, sort: RankingSort): string {
  return sort === 'VALUE' ? formatBRLCompact(gap) : productsLabel(gap);
}

/** Ex.: "Faltam R$ 160 mil para o prêmio" (o prêmio vem do banco). */
export function nextMilestoneText(goal: GoalStatus): { remaining: string; prize: string; units: string | null } | null {
  const next = goal.nextMilestone;
  if (!next) return null;
  const ref = goal.referenceProduct;
  const units =
    ref && goal.remainingInReferenceUnits !== null && goal.remainingInReferenceUnits > 0
      ? `cerca de ${goal.remainingInReferenceUnits} ${pluralize(ref.name, goal.remainingInReferenceUnits)}`
      : null;
  return { remaining: formatBRLCompact(next.remainingCents), prize: next.prize, units };
}

/** Valor da linha conforme a ordenação: dinheiro (por valor) ou itens (por quantidade). */
export function entryValue(entry: RankingEntry, sort: RankingSort, compact = false): string {
  if (sort === 'QUANTITY') return productsLabel(entry.itemCount);
  return compact ? formatBRLCompact(entry.paidCents) : formatBRL(entry.paidCents);
}


export type SituacaoMarco = 'sucesso' | 'falha' | 'andamento';

/**
 * Situação de um marco, que é o que dá cor à pílula:
 *  sucesso    (verde) — já foi atingido;
 *  falha      (vermelho) — a janela da meta terminou e ele não foi atingido;
 *  andamento  (cinza) — ainda dá tempo.
 */
export function situacaoDoMarco(marco: Milestone, goal: GoalStatus, agora = new Date()): SituacaoMarco {
  if (marco.reachedAt !== null || goal.paidCents >= marco.amountCents) return 'sucesso';
  const fim = goal.windowEnd;
  if (fim && agora.toISOString().slice(0, 10) > fim) return 'falha';
  return 'andamento';
}
