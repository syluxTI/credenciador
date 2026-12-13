import { forwardRef, useId, type InputHTMLAttributes, type ReactNode } from 'react';
import { cn } from '../utils/cn';
import { useFieldControl } from './field-context';

export interface RangeProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {
  /** Rótulo do valor à direita do trilho (ex.: "5%"). Use para dar leitura numérica ao arrasto. */
  valueLabel?: ReactNode;
  /** Ícones nas pontas do trilho (mínimo e máximo), no estilo do exemplo. */
  minIcon?: ReactNode;
  maxIcon?: ReactNode;
}

/**
 * Controle de faixa líquido (exemplos/range), em Ink/Paper.
 *
 * O trilho preenchido e a gota do indicador ficam dentro de uma camada com o filtro #hp-goo:
 * ao se aproximarem, as duas formas se fundem como líquido e se separam ao afastar. O <input>
 * nativo continua por cima, invisível, levando teclado, leitores de tela e arrasto.
 */
export const Range = forwardRef<HTMLInputElement, RangeProps>(function Range(
  {
    className,
    valueLabel,
    minIcon,
    maxIcon,
    min = 0,
    max = 100,
    value,
    defaultValue,
    disabled,
    id: idProp,
    ...rest
  },
  ref,
) {
  const field = useFieldControl();
  const reactId = useId();
  const id = idProp ?? field.id ?? reactId;

  const lo = Number(min);
  const hi = Number(max);
  const current = Number(value ?? defaultValue ?? lo);
  const pct = hi > lo ? Math.min(100, Math.max(0, ((current - lo) / (hi - lo)) * 100)) : 0;

  return (
    <div
      className={cn('flex items-center gap-4', disabled && 'opacity-(--opacity-disabled)', className)}
      data-faixa
      style={{ '--faixa': `${pct}` } as React.CSSProperties}
    >
      {minIcon ? (
        <span aria-hidden="true" className="shrink-0 text-fg-subtle [&_svg]:size-4">
          {minIcon}
        </span>
      ) : null}

      <div className="relative h-11 flex-1 [container-type:inline-size]">
        {/*
          Trilho: fica FORA do filtro. No exemplo original só a camada do indicador é "goo";
          filtrar a barra inteira faria o limiar de alfa apagá-la.
        */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-0 h-[30%] w-full -translate-y-1/2 rounded-full bg-[color-mix(in_srgb,var(--fg)_13%,transparent)]"
        />

        {/* Camada líquida: o preenchimento e a gota se fundem pelo filtro #hp-goo. */}
        <div aria-hidden="true" className="liquido pointer-events-none absolute inset-0">
          {/* Preenchimento: cresce por scaleX a partir da esquerda (DS §05). */}
          <span
            className="absolute top-1/2 left-0 h-[30%] w-full origin-left rounded-full bg-(--fg) transition-transform duration-(--duration-instant) ease-standard"
            style={{ transform: `translateY(-50%) scaleX(calc(var(--faixa) / 100))` }}
          />
          {/* Gota do indicador: círculo cheio que se desprende do trilho ao avançar. */}
          <span
            className="absolute top-1/2 left-0 aspect-square h-full rounded-full bg-(--fg) transition-[translate] duration-(--duration-instant) ease-standard"
            style={{ translate: `calc((100cqi - 100%) * (var(--faixa) / 100)) -50%` }}
          />
        </div>

        {/* Miolo da gota: marca central do indicador, por cima da camada líquida. */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-0 grid aspect-square h-full place-items-center transition-[translate] duration-(--duration-instant) ease-standard"
          style={{ translate: `calc((100cqi - 100%) * (var(--faixa) / 100)) -50%` }}
        >
          <span className="h-1/3 w-[3px] rounded-full bg-(--canvas)" />
        </span>

        <input
          ref={ref}
          type="range"
          min={min}
          max={max}
          disabled={disabled}
          {...(value !== undefined ? { value } : {})}
          {...(defaultValue !== undefined ? { defaultValue } : {})}
          {...field}
          {...rest}
          id={id}
          className="absolute inset-0 m-0 h-full w-full cursor-grab appearance-none bg-transparent opacity-0 active:cursor-grabbing disabled:cursor-not-allowed"
        />
      </div>

      {maxIcon ? (
        <span aria-hidden="true" className="shrink-0 text-fg-subtle [&_svg]:size-5">
          {maxIcon}
        </span>
      ) : null}

      {valueLabel !== undefined ? (
        <span className="w-14 shrink-0 text-right text-label font-tabular text-fg">{valueLabel}</span>
      ) : null}
    </div>
  );
});
