import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { queryKeys } from '@/lib/query-keys';
import { sessionFixture } from '@/test/fixtures';
import { clearSession, useSession } from './session';

function WhoAmI() {
  const { user, roles } = useSession();
  return <p>{user ? `logado:${roles.join('+')}` : 'deslogado'}</p>;
}

describe('clearSession ("Sair")', () => {
  it('notifica quem observa a sessão (guardas e layouts) e apaga os demais dados do cache', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    client.setQueryData(queryKeys.session(), sessionFixture(['ADMIN', 'SELLER']));
    client.setQueryData(['participants', 'list'], { items: [1, 2, 3] });

    render(
      <QueryClientProvider client={client}>
        <WhoAmI />
      </QueryClientProvider>,
    );
    expect(screen.getByText('logado:ADMIN+SELLER')).toBeInTheDocument();

    act(() => clearSession(client));

    // Regressão: antes, client.clear() removia a consulta de sessão e o componente ficava "logado".
    expect(await screen.findByText('deslogado')).toBeInTheDocument();
    expect(client.getQueryData(['participants', 'list'])).toBeUndefined();
  });
});
