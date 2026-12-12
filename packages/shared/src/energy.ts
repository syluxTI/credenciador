/**
 * Barra de energia da meta (doc 06 do Mirante): 40 segmentos; o último marco é o fim da barra.
 * Segmentos cheios = floor(pago / último marco × 40); o seguinte é a "ponta" (pisca); os marcos ficam nos índices
 * round(marco / último marco × 40) − 1 (marcos a 45%, 60%, 75% e 100% → 17, 23, 29, 39). Usado no Início, Painel e Telão.
 */
export const ENERGY_SEGMENTS = 40;

export interface EnergySegment {
  index: number;
  /** Aceso (ouro, animação "carga" com atraso). */
  filled: boolean;
  /** Próximo segmento a acender (animação "ponta"). */
  tip: boolean;
  /** Segmento de marco (mais alto). */
  milestone: boolean;
  /** Atraso da animação em segundos (i × 0,06 quando aceso). */
  delaySeconds: number;
}

export function milestoneSegmentIndex(milestoneCents: number, maxCents: number, total = ENERGY_SEGMENTS): number {
  if (maxCents <= 0) return total - 1;
  return Math.min(total - 1, Math.max(0, Math.round((milestoneCents / maxCents) * total) - 1));
}

export function buildEnergySegments(
  paidCents: number,
  milestonesCents: readonly number[],
  total = ENERGY_SEGMENTS,
): EnergySegment[] {
  const max = milestonesCents.length > 0 ? Math.max(...milestonesCents) : 0;
  const filledCount = max > 0 ? Math.min(total, Math.floor((Math.max(0, paidCents) / max) * total)) : 0;
  const markers = new Set(milestonesCents.map((value) => milestoneSegmentIndex(value, max, total)));
  return Array.from({ length: total }, (_, index) => ({
    index,
    filled: index < filledCount,
    tip: index === filledCount,
    milestone: markers.has(index),
    delaySeconds: index < filledCount ? Number((index * 0.06).toFixed(2)) : 0,
  }));
}
