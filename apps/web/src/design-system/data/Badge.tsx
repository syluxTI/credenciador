import { cva, type VariantProps } from 'class-variance-authority';
import type { ReactNode } from 'react';
import { cn } from '../utils/cn';

/* Tag do DS §06: Chakra Petch em caixa alta, padding 4px 9px, pílula com linha de 1px. */
const badgeStyles = cva(
  'inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-[9px] py-[4px] ' +
    'font-(family-name:--font-tech) text-overline [&_svg]:size-3 [&_svg]:stroke-[1.5]',
  {
    variants: {
      tone: {
        neutral: 'border-line bg-transparent text-fg-subtle',
        brand: 'border-transparent bg-brand-soft text-brand-text',
        success: 'border-transparent bg-success-soft text-success-text',
        warning: 'border-transparent bg-warning-soft text-warning-text',
        danger: 'border-transparent bg-danger-soft text-danger-text',
        info: 'border-transparent bg-info-soft text-info-text',
      },
    },
    defaultVariants: { tone: 'neutral' },
  },
);

export type BadgeTone = NonNullable<VariantProps<typeof badgeStyles>['tone']>;

export interface BadgeProps {
  tone?: BadgeTone;
  children: ReactNode;
  icon?: ReactNode;
  className?: string;
}

/** Selo compacto. Quando o significado é de estado, sempre acompanhe a cor de ícone + texto. */
export function Badge({ tone, children, icon, className }: BadgeProps) {
  return (
    <span className={cn(badgeStyles({ tone }), className)}>
      {icon ? (
        <span aria-hidden="true" className="contents">
          {icon}
        </span>
      ) : null}
      {children}
    </span>
  );
}
