import { cn } from '../utils/cn';

/** Polígono oficial do asterisco do Experience (10 pontas), viewBox 332.7 x 330.96. */
export const ASTERISK_POINTS =
  '332.7026451 184.1582281 249.4519596 161.8515066 330.4475574 132.3714687 313.3385514 85.3627038 232.3429536 114.8427416 281.7594718 44.2686371 240.7805585 15.5744995 191.3640403 86.1487131 191.3640403 0 141.3386048 0 141.3386048 86.1487131 91.9220866 15.5744995 50.9431733 44.2686371 100.3596915 114.8427416 19.3640937 85.3627038 2.2550877 132.3714687 83.2506855 161.8515066 0 184.1582281 12.9477803 232.479044 96.1984658 210.1722135 40.8218859 276.1675521 79.143547 308.3232712 141.3386048 234.2018744 141.3386048 330.9596411 191.3640403 330.9596411 191.3640403 234.2018744 253.5590981 308.3232712 291.8807592 276.1675521 236.5041794 210.1722135 319.7548648 232.479044 332.7026451 184.1582281';

export interface ExperienceLoaderProps {
  size?: number;
  label?: string;
  className?: string;
}

/** Carregamento: asterisco do Experience (laranja) pulsando, com anel de onda que expande e some. */
export function ExperienceLoader({ size = 72, label = 'Carregando', className }: ExperienceLoaderProps) {
  return (
    <div role="status" aria-label={label} className={cn('inline-grid place-items-center', className)} style={{ width: size * 1.6, height: size * 1.6 }}>
      <svg
        viewBox="0 0 332.7 330.96"
        width={size}
        height={size}
        aria-hidden="true"
        focusable="false"
        className="col-start-1 row-start-1 animate-onda"
        style={{ transformOrigin: '50% 50%' }}
        data-loader="onda"
      >
        <polygon points={ASTERISK_POINTS} fill="none" stroke="#ef8219" strokeWidth={6} />
      </svg>
      <svg
        viewBox="0 0 332.7 330.96"
        width={size}
        height={size}
        aria-hidden="true"
        focusable="false"
        className="col-start-1 row-start-1 animate-pulso"
        style={{ transformOrigin: '50% 50%' }}
        data-loader="pulso"
      >
        <polygon points={ASTERISK_POINTS} fill="#ef8219" />
      </svg>
    </div>
  );
}
