import type { ReactNode } from 'react';
import { Logo } from '@/app/Logo';
import { Card } from '@/design-system';

/** Moldura das telas de conta (primeiro acesso, recuperação, troca de senha): marca, título e cartão. */
export function AccountShell({
  title,
  description,
  children,
  footer,
  wide = false,
}: {
  title: string;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  return (
    <main
      className={`mx-auto flex min-h-dvh w-full flex-col justify-center gap-6 px-(--page-gutter) py-10 ${wide ? 'max-w-xl' : 'max-w-md'}`}
    >
      <header className="flex flex-col items-center gap-3 text-center">
        <Logo size={48} />
        <h1 className="text-h1 text-fg">{title}</h1>
        {description ? <p className="text-body-lg text-fg-muted">{description}</p> : null}
      </header>
      <Card variant="glass" padding="lg">
        {children}
      </Card>
      {footer ? <div className="text-center text-body text-fg-muted">{footer}</div> : null}
    </main>
  );
}
