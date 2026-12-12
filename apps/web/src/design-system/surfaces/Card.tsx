import { cva, type VariantProps } from 'class-variance-authority';
import type { HTMLAttributes } from 'react';
import { cn } from '../utils/cn';

const cardStyles = cva('rounded-xl', {
  variants: {
    variant: {
      solid: 'border border-line bg-surface',
      glass: 'glass',
      highlight: 'bg-brand text-on-brand',
      outline: 'border border-line-strong bg-transparent',
    },
    padding: { none: 'p-0', sm: 'p-3', md: 'p-4 md:p-5', lg: 'p-5 md:p-6' },
  },
  defaultVariants: { variant: 'solid', padding: 'md' },
});

export interface CardProps extends HTMLAttributes<HTMLDivElement>, VariantProps<typeof cardStyles> {}

/** Cartão. "highlight" (ouro BRL sólido) é de uso raro: um por tela. */
export function Card({ variant, padding, className, ...rest }: CardProps) {
  return <div className={cn(cardStyles({ variant, padding }), className)} {...rest} />;
}

export function CardHeader({ className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('flex flex-col gap-1 pb-3', className)} {...rest} />;
}

export function CardTitle({ className, ...rest }: HTMLAttributes<HTMLHeadingElement>) {
  return <h3 className={cn('text-h3', className)} {...rest} />;
}

export function CardDescription({ className, ...rest }: HTMLAttributes<HTMLParagraphElement>) {
  return <p className={cn('text-body opacity-80', className)} {...rest} />;
}

export function CardContent({ className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('', className)} {...rest} />;
}

export function CardFooter({ className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('flex flex-wrap items-center gap-2 pt-4', className)} {...rest} />;
}
