import {
  AREA_MAX_LENGTH,
  checkinCorrectionRequestSchema,
  doorTicketViewSchema,
  ticketCategoryListResponseSchema,
} from '@credenciador/shared';
import { useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import {
  Button,
  Field,
  InlineAlert,
  Input,
  Select,
  Sheet,
  Skeleton,
  notify,
  type SelectOption,
} from '@/design-system';
import { useCurrentEvent } from '@/features/events/queries';
import { apiFetch, isApiError } from '@/lib/api';
import { queryKeys } from '@/lib/query-keys';
import { useCorrectData } from '../api';

const NO_CATEGORY = 'none';

export interface CorrectionSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  ticketId: string;
  name: string;
  company: string | null;
  canEditTicket?: boolean;
  onCorrected: (next: { name: string; company: string | null }) => void;
}

interface TicketFields {
  categoryId: string | null;
  area: string | null;
  options: SelectOption[];
}

type FormProps = Omit<CorrectionSheetProps, 'open' | 'onOpenChange' | 'canEditTicket'> & {
  onDone: () => void;
};

export function CorrectionSheet({
  open,
  onOpenChange,
  canEditTicket = false,
  ...form
}: CorrectionSheetProps) {
  const done = () => onOpenChange(false);
  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title="Corrigir dados"
      description="Só o que estiver errado no cadastro."
    >
      {open ? (
        canEditTicket ? (
          <TicketCorrection {...form} onDone={done} />
        ) : (
          <CorrectionForm {...form} ticket={null} onDone={done} />
        )
      ) : null}
    </Sheet>
  );
}

function TicketCorrection(props: FormProps) {
  const event = useCurrentEvent();
  const eventId = event.data?.id;
  const view = useQuery({
    queryKey: ['door', 'ticket', props.ticketId],
    queryFn: ({ signal }) =>
      apiFetch(`/badge-labels/tickets/${props.ticketId}/view`, { schema: doorTicketViewSchema, signal }),
    retry: false,
  });
  const categories = useQuery({
    queryKey: queryKeys.events.categories(eventId ?? ''),
    queryFn: ({ signal }) =>
      apiFetch(`/events/${eventId}/categories`, { schema: ticketCategoryListResponseSchema, signal }),
    enabled: eventId !== undefined,
    retry: false,
  });

  if (view.isPending || event.isPending || (eventId !== undefined && categories.isPending)) {
    return (
      <div className="grid gap-3" role="status" aria-label="Carregando os dados do ingresso">
        <Skeleton className="h-12" />
        <Skeleton className="h-12" />
        <Skeleton className="h-12" />
      </div>
    );
  }
  if (view.isError) {
    return (
      <div className="grid gap-4">
        <InlineAlert tone="warning">
          Não foi possível carregar o tipo e a área do ingresso. Os demais dados podem ser corrigidos.
        </InlineAlert>
        <CorrectionForm {...props} ticket={null} />
      </div>
    );
  }

  const ticket = view.data.ticket;
  const options: SelectOption[] = [
    { value: NO_CATEGORY, label: 'Sem tipo' },
    ...(categories.data?.items ?? []).map((category) => ({ value: category.id, label: category.name })),
  ];
  if (ticket.categoryId && !options.some((option) => option.value === ticket.categoryId)) {
    options.push({ value: ticket.categoryId, label: ticket.category ?? 'Tipo atual' });
  }
  return (
    <CorrectionForm
      {...props}
      ticket={{ categoryId: ticket.categoryId ?? null, area: ticket.area ?? null, options }}
    />
  );
}

function CorrectionForm({
  ticketId,
  name,
  company,
  onCorrected,
  onDone,
  ticket,
}: FormProps & { ticket: TicketFields | null }) {
  const mutation = useCorrectData();
  const [form, setForm] = useState({
    name,
    email: '',
    phone: '',
    company: company ?? '',
    jobTitle: '',
    area: ticket?.area ?? '',
    categoryId: ticket?.categoryId ?? NO_CATEGORY,
  });
  const [error, setError] = useState<string | null>(null);

  const set = (key: keyof typeof form) => (value: string) =>
    setForm((previous) => ({ ...previous, [key]: value }));

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const body = {
      ticketId,
      ...(form.name.trim() && form.name.trim() !== name ? { name: form.name.trim() } : {}),
      ...(form.email.trim() ? { email: form.email.trim() } : {}),
      ...(form.phone.trim() ? { phone: form.phone.trim() } : {}),
      ...(form.company.trim() !== (company ?? '') ? { company: form.company.trim() } : {}),
      ...(form.jobTitle.trim() ? { jobTitle: form.jobTitle.trim() } : {}),
      ...(ticket && form.area.trim() !== (ticket.area ?? '') ? { area: form.area.trim() } : {}),
      ...(ticket && form.categoryId !== (ticket.categoryId ?? NO_CATEGORY)
        ? { categoryId: form.categoryId === NO_CATEGORY ? null : form.categoryId }
        : {}),
    };
    const parsed = checkinCorrectionRequestSchema.safeParse(body);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Confira os dados informados.');
      return;
    }
    setError(null);
    mutation.mutate(parsed.data, {
      onSuccess: (response) => {
        onCorrected({ name: response.name, company: response.company });
        notify.success('Dados corrigidos.');
        onDone();
      },
      onError: (failure) => {
        setError(isApiError(failure) ? failure.message : 'Não foi possível salvar. Tente novamente.');
      },
    });
  };

  return (
    <form className="grid gap-4" onSubmit={submit} noValidate>
      {error ? <InlineAlert tone="danger">{error}</InlineAlert> : null}
      <Field label="Nome">
        <Input value={form.name} onChange={(event) => set('name')(event.target.value)} autoComplete="off" />
      </Field>
      {ticket ? (
        <>
          <Field label="Tipo do ingresso">
            <Select value={form.categoryId} onValueChange={set('categoryId')} options={ticket.options} />
          </Field>
          <Field label="Área" hint="Sai impressa na etiqueta. Deixe em branco para não imprimir área.">
            <Input
              value={form.area}
              onChange={(event) => set('area')(event.target.value)}
              maxLength={AREA_MAX_LENGTH}
              autoComplete="off"
              data-testid="correction-area"
            />
          </Field>
        </>
      ) : null}
      <Field label="Empresa">
        <Input
          value={form.company}
          onChange={(event) => set('company')(event.target.value)}
          autoComplete="off"
        />
      </Field>
      <Field label="Cargo" hint="Deixe em branco para não alterar.">
        <Input
          value={form.jobTitle}
          onChange={(event) => set('jobTitle')(event.target.value)}
          autoComplete="off"
        />
      </Field>
      <Field label="E-mail" hint="Deixe em branco para não alterar.">
        <Input
          type="email"
          inputMode="email"
          value={form.email}
          onChange={(event) => set('email')(event.target.value)}
          autoComplete="off"
        />
      </Field>
      <Field label="Telefone" hint="Deixe em branco para não alterar.">
        <Input
          type="tel"
          inputMode="tel"
          value={form.phone}
          onChange={(event) => set('phone')(event.target.value)}
          autoComplete="off"
        />
      </Field>
      <Button type="submit" variant="primary" size="xl" fullWidth loading={mutation.isPending}>
        Salvar correção
      </Button>
    </form>
  );
}
