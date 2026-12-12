import { SearchX } from 'lucide-react';
import { Link, isRouteErrorResponse, useRouteError } from 'react-router';
import { Button, EmptyState, ErrorState } from '@/design-system';

export function NotFoundPage() {
  return (
    <main className="grid min-h-dvh place-items-center px-(--page-gutter)">
      <EmptyState
        icon={<SearchX />}
        title="Página não encontrada"
        description="O endereço não existe ou foi movido."
        action={
          <Button variant="primary" asChild>
            <Link to="/">Ir para o início</Link>
          </Button>
        }
      />
    </main>
  );
}

/** errorElement do roteador: 404 amigável ou falha inesperada com "tentar de novo". */
export function ErrorPage() {
  const error = useRouteError();
  if (isRouteErrorResponse(error) && error.status === 404) return <NotFoundPage />;
  return (
    <main className="grid min-h-dvh place-items-center px-(--page-gutter)">
      <ErrorState
        title="Algo deu errado"
        description="Ocorreu um erro inesperado ao abrir esta tela."
        onRetry={() => window.location.reload()}
      />
    </main>
  );
}
