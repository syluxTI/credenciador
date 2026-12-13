import { Tabs as TabsPrimitive } from 'radix-ui';
import type { ComponentPropsWithoutRef } from 'react';
import { cn } from '../utils/cn';

export const Tabs = TabsPrimitive.Root;

export interface TabsListProps extends ComponentPropsWithoutRef<typeof TabsPrimitive.List> {
  /** "segmented" (trilho com aba ativa ouro, padrão) ou "underline" (texto com sublinhado ouro de 2 px). */
  variant?: 'segmented' | 'underline';
}

export function TabsList({ className, variant = 'segmented', ...rest }: TabsListProps) {
  return (
    <TabsPrimitive.List
      data-variant={variant}
      className={cn(
        'group/tabs inline-flex w-full',
        variant === 'segmented' ? 'gap-1 rounded-full border border-line bg-transparent p-1' : 'gap-5 border-b border-line',
        className,
      )}
      {...rest}
    />
  );
}

export function TabsTrigger({ className, ...rest }: ComponentPropsWithoutRef<typeof TabsPrimitive.Trigger>) {
  return (
    <TabsPrimitive.Trigger
      className={cn(
        'min-h-11 text-label text-fg-muted transition-colors duration-(--duration-fast) hover:text-fg ' +
          // segmentada
          'group-data-[variant=segmented]/tabs:flex-1 group-data-[variant=segmented]/tabs:rounded-full group-data-[variant=segmented]/tabs:px-4 ' +
          'group-data-[variant=segmented]/tabs:data-[state=active]:bg-brand group-data-[variant=segmented]/tabs:data-[state=active]:font-bold group-data-[variant=segmented]/tabs:data-[state=active]:text-on-brand ' +
          // sublinhada
          'group-data-[variant=underline]/tabs:-mb-px group-data-[variant=underline]/tabs:border-b-2 group-data-[variant=underline]/tabs:border-transparent group-data-[variant=underline]/tabs:px-1 ' +
          'group-data-[variant=underline]/tabs:data-[state=active]:border-brand group-data-[variant=underline]/tabs:data-[state=active]:font-semibold group-data-[variant=underline]/tabs:data-[state=active]:text-fg',
        className,
      )}
      {...rest}
    />
  );
}

export function TabsContent({ className, ...rest }: ComponentPropsWithoutRef<typeof TabsPrimitive.Content>) {
  return <TabsPrimitive.Content className={cn('mt-4 outline-none', className)} {...rest} />;
}
