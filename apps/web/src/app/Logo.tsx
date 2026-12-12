import { ASTERISK_POINTS } from '@/design-system';

/** Marca do Mirante no app: asterisco do Experience (laranja oficial). */
export function Logo({ size = 40, className }: { size?: number; className?: string }) {
  return (
    <svg
      viewBox="0 0 332.7 330.96"
      width={size}
      height={size}
      role="img"
      aria-label="Mirante"
      className={className}
    >
      <polygon points={ASTERISK_POINTS} fill="#ef8219" />
    </svg>
  );
}
