import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { renderApp } from '@/test/render';
import { API, errorBody, server } from '@/test/server';

const user = userEvent.setup();
const iso = '2026-11-01T12:00:00.000Z';
const ID = (n: number) => `44444444-4444-4444-8444-44444444444${n}`;

const person = (n: number, over: Record<string, unknown> = {}) => ({
  id: ID(n),
  roles: ['SELLER'],
  status: 'ACTIVE',
  name: `Pessoa Número ${n}`,
  displayName: `Pessoa ${n}.`,
  cpf: '52998224725',
  whatsapp: '5521999990001',
  email: null,
  photoUrl: null,
  teamName: 'Time Teste',
  leader: null,
  pendingInviteExpiresAt: null,
  lastLoginAt: null,
  lastAccessMessage: null,
  createdAt: iso,
  updatedAt: iso,
  ...over,
});

const list = (items: unknown[], counts = { active: 1, invited: 1, blocked: 0, deactivated: 0 }) => ({
  items,
  page: 1,
  pageSize: 25,
  total: items.length,
  totalPages: 1,
  counts,
});

const invite = { url: 'https://app.test/convite#abc', whatsappUrl: 'https://wa.me/5521999990001?text=ola', expiresAt: iso };

describe('Equipe', () => {
  it('lista com contagens e reenvia convite abrindo o link do WhatsApp', async () => {
    server.use(
      http.get(`*${API}/users`, () =>
        HttpResponse.json(list([person(1), person(2, { status: 'INVITED', roles: ['SELLER', 'CASHIER'], pendingInviteExpiresAt: iso })])),
      ),
      http.get(`*${API}/users/leaders`, () => HttpResponse.json({ items: [] })),
      http.post(`*${API}/users/${ID(2)}/invite`, () => HttpResponse.json(invite)),
    );
    renderApp({ route: '/painel/equipe', session: 'ADMIN' });
    expect(await screen.findByText('1 ativo · 1 convidado')).toBeInTheDocument();
    expect(screen.getByText('Vendedor, Caixa · Time Teste')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Reenviar convite' }));
    const link = await screen.findByRole('link', { name: /enviar pelo whatsapp/i });
    expect(link).toHaveAttribute('href', invite.whatsappUrl);
    expect(link).toHaveAttribute('target', '_blank');
  });

  it('busca envia o termo à API e mostra vazio com a explicação', async () => {
    const terms: (string | null)[] = [];
    server.use(
      http.get(`*${API}/users`, ({ request }) => {
        const term = new URL(request.url).searchParams.get('search');
        terms.push(term);
        return HttpResponse.json(term ? list([], { active: 0, invited: 0, blocked: 0, deactivated: 0 }) : list([person(1)]));
      }),
    );
    renderApp({ route: '/painel/equipe', session: 'ADMIN' });
    await screen.findByText('Pessoa 1.');
    await user.type(screen.getByRole('searchbox', { name: 'Buscar pessoa' }), 'zzz');
    expect(await screen.findByText('Ninguém encontrado')).toBeInTheDocument();
    expect(terms).toContain('zzz');
  });

  it('cadastro valida o CPF no cliente e, ao salvar, mostra o convite', async () => {
    let body: Record<string, unknown> | null = null;
    server.use(
      http.get(`*${API}/users/leaders`, () => HttpResponse.json({ items: [] })),
      http.post(`*${API}/users`, async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json({ user: person(3), invite }, { status: 201 });
      }),
    );
    renderApp({ route: '/painel/equipe/nova', session: 'ADMIN' });
    await user.type(await screen.findByLabelText(/nome completo/i), 'Maria da Silva');
    await user.type(screen.getByLabelText(/^cpf/i), '111.111.111-11');
    await user.type(screen.getByLabelText(/whatsapp/i), '21999990001');
    await user.click(screen.getByRole('button', { name: /cadastrar e gerar convite/i }));
    expect(await screen.findByText('CPF inválido')).toBeInTheDocument();
    expect(body).toBeNull();
    const cpf = screen.getByLabelText(/^cpf/i);
    await user.clear(cpf);
    await user.type(cpf, '529.982.247-25');
    await user.click(screen.getByRole('button', { name: /cadastrar e gerar convite/i }));
    expect(await screen.findByRole('link', { name: /enviar pelo whatsapp/i })).toBeInTheDocument();
    expect(body).toMatchObject({ name: 'Maria da Silva', cpf: '52998224725', roles: ['SELLER'] });
  });

  it('erro da API no cadastro aparece no formulário', async () => {
    server.use(
      http.get(`*${API}/users/leaders`, () => HttpResponse.json({ items: [] })),
      http.post(`*${API}/users`, () => HttpResponse.json(errorBody(409, 'CPF_IN_USE', 'Este CPF já está cadastrado.'), { status: 409 })),
    );
    renderApp({ route: '/painel/equipe/nova', session: 'ADMIN' });
    await user.type(await screen.findByLabelText(/nome completo/i), 'Maria da Silva');
    await user.type(screen.getByLabelText(/^cpf/i), '529.982.247-25');
    await user.type(screen.getByLabelText(/whatsapp/i), '21999990001');
    await user.click(screen.getByRole('button', { name: /cadastrar e gerar convite/i }));
    expect(await screen.findByText('Este CPF já está cadastrado.')).toBeInTheDocument();
  });

  it('lote: envia a planilha e mostra criados, ignorados e erros por linha', async () => {
    server.use(
      http.post(`*${API}/users/batch`, () =>
        HttpResponse.json({ created: 2, skipped: 1, errors: [{ rowNumber: 4, message: 'CPF inválido' }], users: [person(1), person(2)] }),
      ),
    );
    renderApp({ route: '/painel/equipe/nova', session: 'ADMIN' });
    await user.click(await screen.findByRole('radio', { name: /em lote/i }));
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    await user.upload(input, new File(['nome;cpf'], 'equipe.csv', { type: 'text/csv' }));
    expect(await screen.findByText(/2 cadastrados · 1 já existiam · 1 com erro/)).toBeInTheDocument();
    expect(screen.getByText('Linha 4: CPF inválido')).toBeInTheDocument();
  });

  it('detalhe: bloquear pede confirmação e chama a API', async () => {
    let blocked = false;
    server.use(
      http.get(`*${API}/users/${ID(1)}`, () =>
        HttpResponse.json({
          ...person(1, { status: blocked ? 'BLOCKED' : 'ACTIVE' }),
          accessDays: [{ day: '2026-11-20', firstSeenAt: '2026-11-20T11:00:00.000Z', lastSeenAt: '2026-11-20T20:00:00.000Z', device: 'Android' }],
          stats: { checkins: 0, paidOrders: 2, paidCents: 150_000 },
        }),
      ),
      http.get(`*${API}/users/leaders`, () => HttpResponse.json({ items: [] })),
      http.post(`*${API}/users/${ID(1)}/block`, () => {
        blocked = true;
        return HttpResponse.json(person(1, { status: 'BLOCKED' }));
      }),
    );
    renderApp({ route: `/painel/equipe/${ID(1)}`, session: 'ADMIN' });
    expect(await screen.findByText('Pessoa Número 1')).toBeInTheDocument();
    expect(screen.getByText('20/11')).toBeInTheDocument();
    expect(screen.getByText("R$ 1.500")).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Bloquear' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(blocked).toBe(false);
    await user.click(within(dialog).getByRole('button', { name: 'Bloquear' }));
    await waitFor(() => expect(blocked).toBe(true));
    expect(await screen.findByRole('button', { name: 'Desbloquear' })).toBeInTheDocument();
  });

  it('pessoa sem perfil e bloqueada: lista e ficha mostram "Sem perfil"; admin define perfil (sem CPF/WhatsApp) e desbloqueia', async () => {
    let current: Record<string, unknown> = person(5, { roles: [], status: 'BLOCKED', cpf: null, whatsapp: null, email: 'p@x.com', teamName: null });
    let patch: Record<string, unknown> | null = null;
    server.use(
      http.get(`*${API}/users`, () => HttpResponse.json(list([current], { active: 0, invited: 0, blocked: 1, deactivated: 0 }))),
      http.get(`*${API}/users/${ID(5)}`, () => HttpResponse.json({ ...current, accessDays: [], stats: { checkins: 0, paidOrders: 0, paidCents: 0 } })),
      http.get(`*${API}/users/leaders`, () => HttpResponse.json({ items: [] })),
      http.patch(`*${API}/users/${ID(5)}`, async ({ request }) => {
        patch = (await request.json()) as Record<string, unknown>;
        current = { ...current, roles: patch['roles'] };
        return HttpResponse.json(current);
      }),
      http.post(`*${API}/users/${ID(5)}/unblock`, () => {
        current = { ...current, status: 'ACTIVE' };
        return HttpResponse.json(current);
      }),
    );
    const view = renderApp({ route: '/painel/equipe', session: 'ADMIN' });
    expect(await screen.findByText('Sem perfil')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Abrir Pessoa 5/ }));
    expect(await screen.findByText('Pessoa Número 5')).toBeInTheDocument();
    expect(screen.getByText('Sem perfil')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Desbloquear' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: /Editar/ }));
    const sheet = await screen.findByRole('dialog');
    await user.click(within(sheet).getByRole('button', { name: 'Salvar' }));
    expect(await within(sheet).findByRole('alert')).toBeInTheDocument(); // sem perfil não salva
    expect(patch).toBeNull();
    await user.click(within(sheet).getByRole('checkbox', { name: 'Vendedor' }));
    await user.click(within(sheet).getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(patch).not.toBeNull());
    expect(patch).toMatchObject({ roles: ['SELLER'] });
    expect(patch).not.toHaveProperty('cpf');
    expect(patch).not.toHaveProperty('whatsapp');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Desbloquear' })).toBeEnabled());
    await user.click(screen.getByRole('button', { name: 'Desbloquear' }));
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Desbloquear' }));
    expect(await screen.findByRole('button', { name: 'Bloquear' })).toBeInTheDocument();
    void view;
  });

  it('só o admin abre a equipe', async () => {
    renderApp({ route: '/painel/equipe', session: 'LEADER' });
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Equipe' })).not.toBeInTheDocument());
  });
});
