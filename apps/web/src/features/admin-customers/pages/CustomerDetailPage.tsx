import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  customerDetailSchema,
  formatPhone,
  revealDocumentResponseSchema,
  updateCustomerRequestSchema,
  VALIDATION_METHOD_LABELS,
  type CustomerDetail,
  type UpdateCustomerInput,
} from '@credenciador/shared';
import { Eye, EyeOff, Pencil, Ticket as TicketIcon } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Field,
  Input,
  InlineAlert,
  KeyValue,
  Modal,
  notify,
  PageHeader,
  Skeleton,
  StatusBadge,
} from '@/design-system';
import { apiFetch, isApiError } from '@/lib/api';
import { formatDateTime, NOT_INFORMED } from '@/lib/format';
import { queryKeys } from '@/lib/query-keys';
import { SOURCE_LABELS } from '../labels';

function DetailSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-busy="true" aria-label="Carregando participante">
      <Skeleton className="h-10 w-2/3" />
      <Skeleton className="h-48 w-full" />
      <Skeleton className="h-40 w-full" />
    </div>
  );
}

/** Edição de contato (nome, e-mail, telefone). O documento nunca é editável. */
function EditContactModal({
  customer,
  open,
  onOpenChange,
}: {
  customer: CustomerDetail;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const client = useQueryClient();
  const [name, setName] = useState(customer.nameMissing ? '' : customer.name);
  const [email, setEmail] = useState(customer.email ?? '');
  const [phone, setPhone] = useState(customer.phone ?? '');
  const [company, setCompany] = useState(customer.company ?? '');
  const [jobTitle, setJobTitle] = useState(customer.jobTitle ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});

  const mutation = useMutation({
    mutationFn: (body: UpdateCustomerInput) =>
      apiFetch(`/customers/${customer.id}`, { method: 'PATCH', body, schema: customerDetailSchema }),
    onSuccess: (data) => {
      client.setQueryData(queryKeys.customers.detail(customer.id), data);
      void client.invalidateQueries({ queryKey: queryKeys.customers.all });
      notify.success('Cadastro atualizado');
      onOpenChange(false);
    },
    onError: (error) => {
      notify.error('Não foi possível salvar', isApiError(error) ? error.message : undefined);
    },
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    // Só envia o que mudou; campo vazio de e-mail/telefone limpa o dado.
    const body: UpdateCustomerInput = {};
    if (name.trim() && name.trim() !== (customer.nameMissing ? '' : customer.name)) body.name = name;
    if (email.trim() !== (customer.email ?? '')) body.email = email.trim() === '' ? null : email;
    if (phone.trim() !== (customer.phone ?? '')) body.phone = phone.trim() === '' ? null : phone;
    if (company.trim() !== (customer.company ?? '')) body.company = company.trim();
    if (jobTitle.trim() !== (customer.jobTitle ?? '')) body.jobTitle = jobTitle.trim();
    const parsed = updateCustomerRequestSchema.safeParse(body);
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) next[String(issue.path[0] ?? 'form')] = issue.message;
      setErrors(next);
      return;
    }
    setErrors({});
    mutation.mutate(body);
  };

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="Editar cadastro"
      description="O documento não pode ser alterado. A alteração fica registrada na auditoria."
    >
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        <Field label="Nome" error={errors.name ?? errors.form}>
          <Input value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" />
        </Field>
        <Field label="E-mail" error={errors.email}>
          <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" />
        </Field>
        <Field label="Telefone" error={errors.phone}>
          <Input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} autoComplete="off" />
        </Field>
        <Field label="Empresa" error={errors.company}>
          <Input value={company} onChange={(e) => setCompany(e.target.value)} autoComplete="off" />
        </Field>
        <Field label="Cargo" error={errors.jobTitle}>
          <Input value={jobTitle} onChange={(e) => setJobTitle(e.target.value)} autoComplete="off" />
        </Field>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button type="submit" variant="primary" loading={mutation.isPending}>
            Salvar
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export default function CustomerDetailPage() {
  const { customerId = '' } = useParams();
  const [editing, setEditing] = useState(false);
  const [confirmReveal, setConfirmReveal] = useState(false);
  const [revealed, setRevealed] = useState<string | null>(null);
  const client = useQueryClient();

  const query = useQuery({
    queryKey: queryKeys.customers.detail(customerId),
    queryFn: ({ signal }) => apiFetch(`/customers/${customerId}`, { schema: customerDetailSchema, signal }),
    enabled: customerId !== '',
  });

  const reveal = useMutation({
    mutationFn: () =>
      apiFetch(`/customers/${customerId}/reveal-document`, {
        method: 'POST',
        schema: revealDocumentResponseSchema,
      }),
    onSuccess: (data) => {
      setRevealed(data.document);
      setConfirmReveal(false);
    },
    onError: (error) => {
      setConfirmReveal(false);
      notify.error('Não foi possível revelar o documento', isApiError(error) ? error.message : undefined);
    },
  });

  // Encerra a revisão de um cruzamento duvidoso da importação (nome sem CPF/e-mail correspondente).
  const markReviewed = useMutation({
    mutationFn: () =>
      apiFetch(`/customers/${customerId}`, {
        method: 'PATCH',
        body: { needsReview: false },
        schema: customerDetailSchema,
      }),
    onSuccess: (data) => {
      client.setQueryData(queryKeys.customers.detail(customerId), data);
      void client.invalidateQueries({ queryKey: queryKeys.customers.all });
      notify.success('Revisão concluída');
    },
    onError: (error) => {
      notify.error('Não foi possível concluir a revisão', isApiError(error) ? error.message : undefined);
    },
  });

  if (query.isPending) return <DetailSkeleton />;
  if (query.isError) {
    const notFound = isApiError(query.error) && query.error.status === 404;
    return notFound ? (
      <EmptyState title="Participante não encontrado" description="Ele pode ter sido removido." />
    ) : (
      <ErrorState onRetry={() => void query.refetch()} />
    );
  }
  const customer = query.data;

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        back="/painel/participantes"
        title={
          customer.nameMissing ? (
            <>
              <Badge tone="warning">{customer.name}</Badge>
            </>
          ) : (
            customer.name
          )
        }
        description={`${customer.documentType === 'CPF' ? 'Pessoa física' : 'Pessoa jurídica'} · cadastrado em ${formatDateTime(customer.createdAt)}`}
        actions={
          <Button variant="secondary" leftIcon={<Pencil />} onClick={() => setEditing(true)}>
            Editar cadastro
          </Button>
        }
      />

      {customer.nameMissing ? (
        <InlineAlert tone="warning" title="Nome não informado">
          A planilha importada não trouxe o nome deste participante. Use &quot;Editar cadastro&quot; para preenchê-lo.
        </InlineAlert>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Dados</CardTitle>
        </CardHeader>
        <CardContent>
          <KeyValue
            columns={2}
            items={[
              {
                label: customer.documentType,
                value: (
                  <span className="flex flex-wrap items-center gap-3">
                    <span className="font-mono" aria-live="polite">
                      {revealed ?? customer.documentMasked}
                    </span>
                    {revealed ? (
                      <Button size="sm" variant="ghost" leftIcon={<EyeOff />} onClick={() => setRevealed(null)}>
                        Ocultar
                      </Button>
                    ) : (
                      <Button size="sm" variant="secondary" leftIcon={<Eye />} onClick={() => setConfirmReveal(true)}>
                        Revelar documento
                      </Button>
                    )}
                  </span>
                ),
              },
              { label: 'E-mail', value: customer.email ?? <span className="text-fg-subtle">Não informado</span> },
              {
                label: 'Telefone',
                value: customer.phone ? formatPhone(customer.phone) : <span className="text-fg-subtle">Não informado</span>,
              },
              { label: 'Atualizado em', value: formatDateTime(customer.updatedAt) },
            ]}
          />
        </CardContent>
      </Card>

      {customer.needsReview ? (
        <InlineAlert tone="warning" title="Cadastro para revisar">
          <span className="grid gap-2">
            {customer.reviewReason ?? 'A importação cruzou este participante por nome. Confira os dados.'}
            <Button variant="secondary" size="sm" loading={markReviewed.isPending} onClick={() => markReviewed.mutate()}>
              Marcar como revisado
            </Button>
          </span>
        </InlineAlert>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Empresa e perfil</CardTitle>
        </CardHeader>
        <CardContent>
          <KeyValue
            columns={2}
            items={[
              { label: 'Empresa', value: customer.company ?? <span className="text-fg-subtle">Não informada</span> },
              { label: 'Cargo', value: customer.jobTitle ?? <span className="text-fg-subtle">Não informado</span> },
              { label: 'CNPJ da empresa', value: customer.companyDocument ?? <span className="text-fg-subtle">Não informado</span> },
              { label: 'Faturamento', value: customer.revenueRange ?? <span className="text-fg-subtle">Não informado</span> },
              { label: 'Colaboradores', value: customer.employeeCount ?? <span className="text-fg-subtle">Não informado</span> },
              {
                label: 'Telefone original',
                value: customer.phoneOriginal ? formatPhone(customer.phoneOriginal) : <span className="text-fg-subtle">Não informado</span>,
              },
              {
                label: 'Dados do formulário',
                value: customer.enrichedAt ? formatDateTime(customer.enrichedAt) : <span className="text-fg-subtle">Não recebidos</span>,
              },
            ]}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Ingressos</CardTitle>
        </CardHeader>
        <CardContent>
          {customer.tickets.length === 0 ? (
            <EmptyState icon={<TicketIcon />} title="Sem ingressos" description="Este participante não possui ingressos." />
          ) : (
            <ul className="flex flex-col gap-3">
              {customer.tickets.map((t) => (
                <li key={t.id} className="rounded-xl border border-line p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusBadge kind="ticket" status={t.status} />
                      <Badge tone="neutral">{SOURCE_LABELS[t.source]}</Badge>
                      {t.category ? <Badge tone="info">{t.category}</Badge> : null}
                    </div>
                    <Link className="text-label text-brand-text underline" to={`/painel/ingressos/${t.id}`}>
                      Ver ingresso
                    </Link>
                  </div>
                  <p className="mt-2 text-label text-fg-muted">{t.event.name}</p>
                  <KeyValue
                    className="mt-3"
                    columns={2}
                    items={[
                      { label: 'Pedido', value: t.externalOrderId ?? NOT_INFORMED },
                      { label: 'Código externo', value: <span className="font-mono">{t.externalTicketId ?? NOT_INFORMED}</span> },
                      {
                        label: 'Credenciado',
                        value: t.validatedAt
                          ? `${formatDateTime(t.validatedAt)}${t.validatedByName ? ` por ${t.validatedByName}` : ''}`
                          : NOT_INFORMED,
                      },
                      ...(t.status === 'REVOKED'
                        ? [{ label: 'Motivo da revogação', value: t.revokedReason ?? NOT_INFORMED }]
                        : []),
                    ]}
                  />
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Tentativas de credenciamento</CardTitle>
        </CardHeader>
        <CardContent>
          {customer.validations.length === 0 ? (
            <p className="text-body text-fg-muted">Nenhuma tentativa de credenciamento registrada.</p>
          ) : (
            <ol className="flex flex-col gap-3">
              {customer.validations.map((v) => (
                <li key={v.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3 last:border-0">
                  <div className="flex flex-col gap-1">
                    <StatusBadge kind="validation" status={v.outcome} />
                    <span className="text-label text-fg-muted">
                      {VALIDATION_METHOD_LABELS[v.method]} · por {v.validatedBy.name}
                    </span>
                  </div>
                  <time className="text-label text-fg-muted" dateTime={v.createdAt}>
                    {formatDateTime(v.createdAt)}
                    {v.entryPoint ? ` · ${v.entryPoint}` : ''}
                  </time>
                </li>
              ))}
            </ol>
          )}
        </CardContent>
      </Card>

      <ConfirmDialog
        open={confirmReveal}
        onOpenChange={setConfirmReveal}
        title="Revelar documento completo?"
        description="O documento é um dado pessoal protegido. Esta ação fica registrada na auditoria com o seu nome."
        confirmLabel="Revelar documento"
        loading={reveal.isPending}
        onConfirm={() => reveal.mutate()}
      />
      {editing ? <EditContactModal customer={customer} open onOpenChange={setEditing} /> : null}
    </div>
  );
}
