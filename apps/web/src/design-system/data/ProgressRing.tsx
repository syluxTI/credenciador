import type { ReactNode } from 'react';

export interface ProgressRingProps {
  /** Progresso de 0 a 1. */
  value: number;
  size?: number;
  label?: ReactNode;
  /** Nome acessível; por padrão, "NN%". */
  'aria-label'?: string;
}

/** Anel de progresso (role=progressbar) com texto central opcional. */
export function ProgressRing({ value, size = 96, label, 'aria-label': ariaLabel }: ProgressRingProps) {
  const clamped = Math.min(1, Math.max(0, Number.isFinite(value) ? value : 0));
  const stroke = Math.max(6, Math.round(size / 10));
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const percent = Math.round(clamped * 100);
  return (
    <div
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      aria-label={ariaLabel ?? `${percent}%`}
      className="relative inline-grid place-items-center"
      style={{ width: size, height: size }}
    >
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        className="-rotate-90"
        aria-hidden="true"
      >
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          strokeWidth={stroke}
          className="stroke-line-strong"
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - clamped)}
          className="stroke-brand transition-[stroke-dashoffset] duration-(--duration-slow) ease-emphasized"
        />
      </svg>
      <div
        className="absolute inset-0 grid place-items-center font-mono text-title tabular-nums text-fg"
        aria-hidden="true"
      >
        {label ?? `${percent}%`}
      </div>
    </div>
  );
}
