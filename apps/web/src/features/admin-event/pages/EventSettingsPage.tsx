import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  eventListResponseSchema,
  eventSchema,
  productListResponseSchema,
  updateEventRequestSchema,
  type Event,
  type EventStatus,
  type UpdateEventInput,
} from '@credenciador/shared';
import { useState, type FormEvent } from 'react';
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  EmptyState,
  ErrorState,
  Field,
  Input,
  notify,
  PageHeader,
  Select,
  Skeleton,
  Switch,
  Textarea,
} from '@/design-system';
import { apiFetch, isApiError } from '@/lib/api';
import { queryKeys } from '@/lib/query-keys';
import { BRAZIL_TIME_ZONES, isoToZonedInput, zonedInputToIso } from '../zoned-time';

const STATUS_OPTIONS: { value: EventStatus; label: string }[] = [
  { value: 'DRAFT', label: 'Rascunho' },
  { value: 'ACTIVE', label: 'Ativo' },
  { value: 'ARCHIVED', label: 'Arquivado' },
];

interface FormState {
  name: string;
  description: string;
  venue: string;
  startsAt: string;
  endsAt: string;
  timezone: string;
  status: EventStatus;
  externalQr: boolean;
  days: string[];
  goalWindowStart: string;
  goalWindowEnd: string;
  capacity: string;
  expectedAttendance: string;
  cashierLocation: string;
  referenceProductId: string;
}

const NO_PRODUCT = '__none';
const toNumberOrNull = (value: string): number | null => (value.trim() === '' ? null : Number(value));

function toForm(event: Event): FormState {
  return {
    name: event.name,
    description: event.description ?? '',
    venue: event.venue ?? '',
    startsAt: isoToZonedInput(event.startsAt, event.timezone),
    endsAt: isoToZonedInput(event.endsAt, event.timezone),
    timezone: event.timezone,
    status: event.status,
    externalQr: event.externalQrRequiresConfirmation,
    days: event.days.length > 0 ? [...event.days] : [''],
    goalWindowStart: event.goalWindowStart ?? '',
    goalWindowEnd: event.goalWindowEnd ?? '',
    capacity: event.capacity === null ? '' : String(event.capacity),
    expectedAttendance: event.expectedAttendance === null ? '' : String(event.expectedAttendance),
    cashierLocation: event.cashierLocation ?? '',
    referenceProductId: event.goalReferenceProductId ?? NO_PRODUCT,
  };
}

function EventForm({ event }: { event: Event }) {
  const client = useQueryClient();
  const [form, setForm] = useState<FormState>(() => toForm(event));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setForm((f) => ({ ...f, [key]: value }));

  // Se o fuso salvo não estiver na lista das principais, ele continua selecionável.
  const zones = BRAZIL_TIME_ZONES.some((z) => z.value === form.timezone)
    ? [...BRAZIL_TIME_ZONES]
    : [...BRAZIL_TIME_ZONES, { value: form.timezone, label: form.timezone }];

  const products = useQuery({
    queryKey: ['products', 'reference'],
    queryFn: ({ signal }) => apiFetch('/products', { schema: productListResponseSchema, signal }),
  });
  const productOptions = [
    { value: NO_PRODUCT, label: 'Nenhum' },
    ...(products.data?.items.map((p) => ({ value: p.id, label: p.name })) ?? []),
  ];
  if (form.referenceProductId !== NO_PRODUCT && !productOptions.some((o) => o.value === form.referenceProductId)) {
    productOptions.push({ value: form.referenceProductId, label: 'Produto atual' });
  }
  const setDay = (index: number, value: string) =>
    setForm((f) => ({ ...f, days: f.days.map((d, i) => (i === index ? value : d)) }));

  const mutation = useMutation({
    mutationFn: (body: UpdateEventInput) =>
      apiFetch(`/events/${event.id}`, { method: 'PATCH', body, schema: eventSchema }),
    onSuccess: (data) => {
      setForm(toForm(data));
      void client.invalidateQueries({ queryKey: queryKeys.events.all });
      void client.invalidateQueries({ queryKey: queryKeys.publicConfig() });
      notify.success('Evento salvo');
    },
    onError: (error) => notify.error('Não foi possível salvar', isApiError(error) ? error.message : undefined),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const body: UpdateEventInput = {
      name: form.name,
      description: form.description,
      venue: form.venue,
      startsAt: zonedInputToIso(form.startsAt, form.timezone),
      endsAt: zonedInputToIso(form.endsAt, form.timezone),
      timezone: form.timezone,
      status: form.status,
      externalQrRequiresConfirmation: form.externalQr,
      days: form.days.filter((d) => d !== ''),
      goalWindowStart: form.goalWindowStart === '' ? null : form.goalWindowStart,
      goalWindowEnd: form.goalWindowEnd === '' ? null : form.goalWindowEnd,
      capacity: toNumberOrNull(form.capacity),
      expectedAttendance: toNumberOrNull(form.expectedAttendance),
      cashierLocation: form.cashierLocation,
      goalReferenceProductId: form.referenceProductId === NO_PRODUCT ? null : form.referenceProductId,
    };
    const parsed = updateEventRequestSchema.safeParse(body);
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) next[String(issue.path[0] ?? 'form')] ??= issue.message;
      setErrors(next);
      return;
    }
    setErrors({});
    mutation.mutate(body);
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
      <Card>
        <CardHeader>
          <CardTitle>Dados do evento</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <Field label="Nome do evento" required error={errors.name}>
            <Input value={form.name} onChange={(e) => set('name', e.target.value)} maxLength={160} />
          </Field>
          <Field label="Descrição" error={errors.description}>
            <Textarea value={form.description} onChange={(e) => set('description', e.target.value)} rows={3} />
          </Field>
          <Field label="Local" error={errors.venue}>
            <Input value={form.venue} onChange={(e) => set('venue', e.target.value)} maxLength={200} />
          </Field>
          <Field label="Situação">
            <Select
              aria-label="Situação do evento"
              value={form.status}
              onValueChange={(v) => set('status', v as EventStatus)}
              options={STATUS_OPTIONS}
            />
          </Field>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Data e horário</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <Field label="Fuso horário" hint="Todas as datas do sistema são exibidas neste fuso.">
            <Select
              aria-label="Fuso horário"
              value={form.timezone}
              onValueChange={(v) => set('timezone', v)}
              options={zones}
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Início" error={errors.startsAt}>
              <Input type="datetime-local" value={form.startsAt} onChange={(e) => set('startsAt', e.target.value)} />
            </Field>
            <Field label="Término" error={errors.endsAt}>
              <Input type="datetime-local" value={form.endsAt} onChange={(e) => set('endsAt', e.target.value)} />
            </Field>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Dias do evento</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {form.days.map((day, index) => (
            <div key={index} className="flex items-end gap-2">
              <div className="flex-1">
                <Field label={`Dia ${String(index + 1)}`} error={index === 0 ? errors.days : undefined}>
                  <Input type="date" value={day} onChange={(e) => setDay(index, e.target.value)} />
                </Field>
              </div>
              {form.days.length > 1 ? (
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => set('days', form.days.filter((_, i) => i !== index))}
                >
                  Remover
                </Button>
              ) : null}
            </div>
          ))}
          <div>
            <Button type="button" variant="secondary" onClick={() => set('days', [...form.days, ''])}>
              Adicionar dia
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Meta e operação</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Início da janela da meta" error={errors.goalWindowStart}>
              <Input type="date" value={form.goalWindowStart} onChange={(e) => set('goalWindowStart', e.target.value)} />
            </Field>
            <Field label="Fim da janela da meta" error={errors.goalWindowEnd}>
              <Input type="date" value={form.goalWindowEnd} onChange={(e) => set('goalWindowEnd', e.target.value)} />
            </Field>
          </div>
          <Field label="Produto de referência da meta" hint='Usado em "faltam cerca de N unidades".'>
            <Select
              aria-label="Produto de referência"
              value={form.referenceProductId}
              onValueChange={(v) => set('referenceProductId', v)}
              options={productOptions}
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Capacidade (lugares)" error={errors.capacity}>
              <Input type="number" min={0} value={form.capacity} onChange={(e) => set('capacity', e.target.value)} />
            </Field>
            <Field label="Público esperado" error={errors.expectedAttendance}>
              <Input
                type="number"
                min={0}
                value={form.expectedAttendance}
                onChange={(e) => set('expectedAttendance', e.target.value)}
              />
            </Field>
          </div>
          <Field label="Local do caixa" error={errors.cashierLocation}>
            <Input value={form.cashierLocation} maxLength={200} onChange={(e) => set('cashierLocation', e.target.value)} />
          </Field>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Credenciamento</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          <Switch
            checked={form.externalQr}
            onCheckedChange={(v) => set('externalQr', v)}
            label="QR externo exige conferência do documento"
          />
          <p className="text-caption text-fg-subtle">
            Ingressos vindos da Eduzz têm QR Code de outro sistema. Com esta opção ligada, o credenciador precisa
            conferir o documento do titular antes de confirmar a entrada. Desligue apenas se confiar plenamente no QR
            Code externo.
          </p>
        </CardContent>
      </Card>

      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={() => setForm(toForm(event))}>
          Descartar alterações
        </Button>
        <Button type="submit" variant="primary" loading={mutation.isPending}>
          Salvar evento
        </Button>
      </div>
    </form>
  );
}

export default function EventSettingsPage() {
  const query = useQuery({
    queryKey: queryKeys.events.all,
    queryFn: ({ signal }) => apiFetch('/events', { schema: eventListResponseSchema, signal }),
  });

  let body;
  if (query.isPending) {
    body = (
      <div className="flex flex-col gap-4" aria-busy="true" aria-label="Carregando evento">
        <Skeleton className="h-56 w-full" />
        <Skeleton className="h-40 w-full" />
      </div>
    );
  } else if (query.isError) {
    body = <ErrorState onRetry={() => void query.refetch()} />;
  } else {
    const event = query.data.items.find((e) => e.isDefault) ?? query.data.items[0];
    // `key` remonta o formulário quando o servidor devolve uma versão nova.
    body = event ? (
      <EventForm key={event.updatedAt} event={event} />
    ) : (
      <EmptyState title="Nenhum evento configurado" description="Procure o suporte para criar o evento." />
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Evento" description="Dados do evento, dias, janela da meta, produto de referência e local do caixa." />
      {body}
    </div>
  );
}
