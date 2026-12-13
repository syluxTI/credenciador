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
import { Plus, X } from 'lucide-react';
import { useState, type FormEvent, type ReactNode } from 'react';
import {
  Button,
  EmptyState,
  ErrorState,
  Field,
  IconButton,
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

/** Caixa de vidro com um rótulo técnico no topo: ocupa bem menos altura que um Card com cabeçalho. */
function Bloco({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <section className="glass flex flex-col gap-3 rounded-xl p-5">
      <h2 className="eyebrow">{titulo}</h2>
      {children}
    </section>
  );
}

/**
 * Rótulo único para dois controles irmãos (um intervalo de datas, um par de números).
 * Cada input carrega o próprio aria-label, então a leitura de tela não perde nada.
 */
function Grupo({ titulo, erro, children }: { titulo: string; erro?: string | undefined; children: ReactNode }) {
  return (
    <div role="group" aria-label={titulo} className="flex flex-col gap-1.5">
      <span className="text-label text-fg">{titulo}</span>
      {children}
      <div aria-live="polite">{erro ? <p className="text-caption text-danger-text">{erro}</p> : null}</div>
    </div>
  );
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
      <div className="grid gap-4 xl:grid-cols-2">
        <Bloco titulo="Identificação">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field className="sm:col-span-2" label="Nome do evento" required error={errors.name}>
              <Input value={form.name} onChange={(e) => set('name', e.target.value)} maxLength={160} />
            </Field>
            <Field label="Situação">
              <Select
                aria-label="Situação do evento"
                value={form.status}
                onValueChange={(v) => set('status', v as EventStatus)}
                options={STATUS_OPTIONS}
              />
            </Field>
            <Field label="Local" error={errors.venue}>
              <Input value={form.venue} onChange={(e) => set('venue', e.target.value)} maxLength={200} />
            </Field>
            <Field className="sm:col-span-2" label="Descrição" error={errors.description}>
              <Textarea value={form.description} onChange={(e) => set('description', e.target.value)} rows={2} />
            </Field>
          </div>
        </Bloco>

        <Bloco titulo="Datas">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              className="sm:col-span-2"
              label="Fuso horário"
              hint="Todas as datas do sistema são exibidas neste fuso."
            >
              <Select
                aria-label="Fuso horário"
                value={form.timezone}
                onValueChange={(v) => set('timezone', v)}
                options={zones}
              />
            </Field>
            <Field label="Início" error={errors.startsAt}>
              <Input type="datetime-local" value={form.startsAt} onChange={(e) => set('startsAt', e.target.value)} />
            </Field>
            <Field label="Término" error={errors.endsAt}>
              <Input type="datetime-local" value={form.endsAt} onChange={(e) => set('endsAt', e.target.value)} />
            </Field>
          </div>

          {/*
            Dias do evento: antes era um campo rotulado por dia, empilhado. Agora é uma linha que
            quebra sozinha — mesma coleta, uma fração da altura. Cada data mantém o próprio nome
            acessível e o botão ao lado remove aquele dia.
          */}
          <Grupo titulo="Dias do evento" erro={errors.days}>
            <div className="flex flex-wrap items-center gap-2">
              {form.days.map((day, index) => (
                <span key={index} className="flex items-center gap-1">
                  <Input
                    type="date"
                    aria-label={`Dia ${String(index + 1)} do evento`}
                    className="w-auto"
                    value={day}
                    onChange={(e) => setDay(index, e.target.value)}
                  />
                  {form.days.length > 1 ? (
                    <IconButton
                      size="sm"
                      variant="ghost"
                      label={`Remover o dia ${String(index + 1)}`}
                      icon={<X />}
                      onClick={() => {
                        set(
                          'days',
                          form.days.filter((_, i) => i !== index),
                        );
                      }}
                    />
                  ) : null}
                </span>
              ))}
              <Button
                type="button"
                size="sm"
                variant="secondary"
                leftIcon={<Plus />}
                onClick={() => set('days', [...form.days, ''])}
              >
                Adicionar dia
              </Button>
            </div>
          </Grupo>
        </Bloco>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Bloco titulo="Meta e operação">
          <div className="grid gap-3 sm:grid-cols-2">
            {/* Dois campos viraram um: a janela é um intervalo, e é assim que se pensa nela. */}
            <Grupo titulo="Janela da meta" erro={errors.goalWindowStart ?? errors.goalWindowEnd}>
              <div className="grid grid-cols-2 gap-2">
                <Input
                  type="date"
                  aria-label="Início da janela da meta"
                  value={form.goalWindowStart}
                  onChange={(e) => set('goalWindowStart', e.target.value)}
                />
                <Input
                  type="date"
                  aria-label="Fim da janela da meta"
                  value={form.goalWindowEnd}
                  onChange={(e) => set('goalWindowEnd', e.target.value)}
                />
              </div>
            </Grupo>
            <Grupo titulo="Lugares e público" erro={errors.capacity ?? errors.expectedAttendance}>
              <div className="grid grid-cols-2 gap-2">
                <Input
                  type="number"
                  min={0}
                  aria-label="Capacidade (lugares)"
                  placeholder="Capacidade"
                  value={form.capacity}
                  onChange={(e) => set('capacity', e.target.value)}
                />
                <Input
                  type="number"
                  min={0}
                  aria-label="Público esperado"
                  placeholder="Esperado"
                  value={form.expectedAttendance}
                  onChange={(e) => set('expectedAttendance', e.target.value)}
                />
              </div>
            </Grupo>
            <Field label="Produto de referência" hint={'Usado em "faltam cerca de N unidades".'}>
              <Select
                aria-label="Produto de referência"
                value={form.referenceProductId}
                onValueChange={(v) => set('referenceProductId', v)}
                options={productOptions}
              />
            </Field>
            <Field label="Local do caixa" error={errors.cashierLocation}>
              <Input
                value={form.cashierLocation}
                maxLength={200}
                onChange={(e) => set('cashierLocation', e.target.value)}
              />
            </Field>
          </div>
        </Bloco>

        <Bloco titulo="Credenciamento">
          <Switch
            checked={form.externalQr}
            onCheckedChange={(v) => set('externalQr', v)}
            label="QR externo exige conferência do documento"
          />
          <p className="corpo text-caption text-fg-subtle">
            Ingressos vindos da Eduzz têm QR Code de outro sistema. Com esta opção ligada, o credenciador precisa
            conferir o documento do titular antes de confirmar a entrada. Desligue apenas se confiar plenamente no QR
            Code externo.
          </p>
        </Bloco>
      </div>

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
      <div className="grid gap-4 xl:grid-cols-2" aria-busy="true" aria-label="Carregando evento">
        <Skeleton className="h-56 w-full rounded-xl" />
        <Skeleton className="h-56 w-full rounded-xl" />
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
      <PageHeader
        title="Evento"
        description="Dados do evento, dias, janela da meta, produto de referência e local do caixa."
      />
      {body}
    </div>
  );
}
