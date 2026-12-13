import { buildEnergySegments, ENERGY_SEGMENTS, milestoneSegmentIndex } from '@credenciador/shared';
import { cn } from '../utils/cn';

export interface EnergyMilestone {
  /** Valor (mesma unidade de paid/goal) em que o marco fica. */
  value: number;
  /** Texto do marco (ex.: nome do prêmio), vindo dos dados, nunca fixo no componente. */
  label: string;
  reached?: boolean;
  /** Texto do valor (ex.: "2,5 mi"); por padrão é formatado de forma compacta. */
  valueLabel?: string;
}

const mi = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 });
function compact(value: number): string {
  if (value >= 1_000_000) return `${mi.format(value / 1_000_000)} mi`;
  if (value >= 1_000) return `${mi.format(value / 1_000)} mil`;
  return mi.format(value);
}

export interface EnergyBarProps {
  /** Valor pago (mesma unidade dos marcos; na API, centavos). */
  paid: number;
  /** Ignorado: a barra termina no último marco (regra de `buildEnergySegments`). Mantido por compatibilidade. */
  goal?: number;
  milestones?: EnergyMilestone[];
  /** "phone": segmentos de 22/34 px; "tv": 60/90 px (telão). */
  size?: 'phone' | 'tv';
  /** Mostra valor e nome de cada marco sob a barra. */
  showLabels?: boolean;
  className?: string;
}

/**
 * Barra de energia: 40 segmentos na tinta cheia que pulsam em onda (esquerda para a direita); a ponta respira e
 * os marcos são segmentos mais altos, na escada de opacidade enquanto não atingidos (DS §02).
 * A animação é funcional (carga), não decorativa.
 */
export function EnergyBar({ paid, milestones = [], size = 'phone', showLabels = true, className }: EnergyBarProps) {
  const values = milestones.map((m) => m.value);
  const segs = buildEnergySegments(paid, values, ENERGY_SEGMENTS);
  const max = values.length > 0 ? Math.max(...values) : 0;
  const pct = max > 0 ? Math.min(100, Math.round((Math.max(0, paid) / max) * 100)) : 0;
  const tv = size === 'tv';
  return (
    <div className={cn('flex flex-col', tv ? 'gap-4' : 'gap-2', className)}>
      <div
        role="img"
        aria-label={`Meta em ${pct} por cento`}
        data-testid="energy-bar"
        className={cn('flex items-end', tv ? 'gap-1.5' : 'gap-[3px]')}
        style={{ height: tv ? 90 : 34 }}
      >
        {segs.map((s, i) => (
          <span
            key={i}
            data-segment={s.filled ? 'cheio' : s.tip ? 'ponta' : s.milestone ? 'marco' : 'vazio'}
            className={cn(
              'flex-1 rounded-[2px]',
              s.filled && 'animate-carga',
              s.tip && 'origin-bottom animate-ponta',
            )}
            style={{
              height: s.milestone ? (tv ? 90 : 34) : tv ? 60 : 22,
              backgroundColor: s.filled || s.tip ? 'var(--fg)' : s.milestone ? 'var(--t30)' : 'var(--t13)',
              animationDelay: `${s.delaySeconds}s`,
            }}
          />
        ))}
      </div>
      {showLabels && milestones.length > 0 ? (
        // Mesma grade da barra (40 colunas, mesmo espaçamento): cada marco fica embaixo do SEU segmento alto.
        <div
          className={cn('grid', tv ? 'gap-1.5 text-label' : 'gap-[3px] text-[10px] leading-[14px]')}
          style={{ gridTemplateColumns: `repeat(${ENERGY_SEGMENTS}, minmax(0, 1fr))`, color: 'var(--fg-muted)' }}
        >
          {milestones.map((m, _i, all) => {
            const index = milestoneSegmentIndex(m.value, max, ENERGY_SEGMENTS);
            // Largura do rótulo = distância (em segmentos) até o marco vizinho mais próximo: o prêmio quebra linha
            // em vez de encostar no rótulo ao lado. Em item de grade, 100% é a largura de UMA coluna.
            const indexes = all.map((o) => milestoneSegmentIndex(o.value, max, ENERGY_SEGMENTS)).sort((a, b) => a - b);
            const nearest = Math.min(
              ENERGY_SEGMENTS,
              ...indexes.filter((o) => o !== index).map((o) => Math.abs(o - index)),
            );
            const gapPx = tv ? 6 : 3;
            // Centralizado no segmento; nas pontas encosta na borda para não sair da barra.
            const align = index >= ENERGY_SEGMENTS - 3 ? 'end' : index <= 2 ? 'start' : 'center';
            return (
              <span
                key={`${m.value}-${m.label}`}
                data-reached={m.reached ? 'true' : undefined}
                data-segment-index={index}
                style={{
                  gridColumn: `${index + 1} / span 1`,
                  gridRow: 1,
                  justifySelf: align,
                  textAlign: align === 'center' ? 'center' : align === 'end' ? 'right' : 'left',
                  width: `calc(${nearest} * 100% + ${(nearest - 1) * gapPx}px - ${gapPx * 2}px)`,
                }}
              >
                <span className="whitespace-nowrap">{m.valueLabel ?? compact(m.value)}</span>
                <br />
                <b className="font-medium" style={{ color: 'var(--fg)' }}>{m.label}</b>
              </span>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
