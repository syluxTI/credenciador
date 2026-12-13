import { cva, type VariantProps } from 'class-variance-authority';
import type { HTMLAttributes } from 'react';
import { cn } from '../utils/cn';

/*
 * Cartão do DS §05: raio 20-24px (--radius-xl), padding interno 24-30px, linha de 1px em alfa.
 * "glass" é a matéria padrão (gradiente 170°, blur com saturação, brilho interno de 1px).
 */
const cardStyles = cva('rounded-xl', {
  variants: {
    variant: {
      solid: 'border border-line bg-surface',
      glass: 'glass',
      float: 'glass-float',
      highlight: 'bg-brand text-on-brand',
      outline: 'border border-line-strong bg-transparent',
    },
    padding: { none: 'p-0', sm: 'p-4', md: 'p-5 md:p-(--card-pad)', lg: 'p-(--card-pad) md:p-8' },
  },
  defaultVariants: { variant: 'glass', padding: 'md' },
});

export interface CardProps extends HTMLAttributes<HTMLDivElement>, VariantProps<typeof cardStyles> {}

/** Cartão. "highlight" (tinta cheia invertida) é de uso raro: um por tela. */
export function Card({ variant, padding, className, ...rest }: CardProps) {
  return <div className={cn(cardStyles({ variant, padding }), className)} {...rest} />;
}

export function CardHeader({ className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('flex flex-col gap-2 pb-4', className)} {...rest} />;
}

export function CardTitle({ className, ...rest }: HTMLAttributes<HTMLHeadingElement>) {
  return <h3 className={cn('text-h3', className)} {...rest} />;
}

export function CardDescription({ className, ...rest }: HTMLAttributes<HTMLParagraphElement>) {
  return <p className={cn('corpo text-body text-fg-muted', className)} {...rest} />;
}

export function CardContent({ className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('', className)} {...rest} />;
}

export function CardFooter({ className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('flex flex-wrap items-center gap-3 pt-5', className)} {...rest} />;
}
