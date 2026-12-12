import { formatBRL, parseBRLToCents, type Milestone } from '@credenciador/shared';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import {
  Badge,
  Button,
  Card,
  CardContent,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Field,
  Input,
  Modal,
  PageHeader,
  Skeleton,
  notify,
} from '@/design-system';
import { isApiError } from '@/lib/api';
import { useCreateMilestone, useDeleteMilestone, useGoal, useUpdateMilestone } from '../queries';

interface FormState {
  id: string | null;
  amount: string;
  prize: string;
  reached: boolean;
}

const EMPTY: FormState = { id: null, amount: '', prize: '', reached: false };

function errorText(error: unknown): string {
  return isApiError(error) ? error.message : 'Não foi possível salvar. Tente novamente.';
}

export default function MilestonesAdminPage() {
  const goal = useGoal();
  const create = useCreateMilestone();
  const update = useUpdateMilestone();
  const remove = useDeleteMilestone();
  const [form, setForm] = useState<FormState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toDelete, setToDelete] = useState<Milestone | null>(null);

  const saving = create.isPending || update.isPending;

  function openNew() {
    setError(null);
    setForm(EMPTY);
  }

  function openEdit(milestone: Milestone) {
    setError(null);
    setForm({
      id: milestone.id,
      amount: String(milestone.amountCents / 100).replace('.', ','),
      prize: milestone.prize,
      reached: milestone.reachedAt !== null,
    });
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!form) return;
    const prize = form.prize.trim();
    if (prize.length < 2) return setError('Informe o prêmio.');
    const onError = (err: unknown) => setError(errorText(err));
    const onSuccess = () => {
      notify.success('Marco salvo');
      setForm(null);
    };
    if (form.id) {
      const cents = parseBRLToCents(form.amount);
      if (!form.reached && (cents === null || cents <= 0)) return setError('Informe um valor válido em reais.');
      update.mutate(
        { id: form.id, body: form.reached ? { prize } : { amountCents: cents as number, prize } },
        { onSuccess, onError },
      );
      return;
    }
    const cents = parseBRLToCents(form.amount);
    if (cents === null || cents <= 0) return setError('Informe um valor válido em reais.');
    create.mutate({ amountCents: cents, prize }, { onSuccess, onError });
  }

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Marcos da meta"
        description="Valores e prêmios da barra de energia. Um marco já atingido só pode mudar de prêmio."
        actions={
          <Button leftIcon={<Plus />} onClick={openNew}>
            Novo marco
          </Button>
        }
      />

      {goal.isPending ? (
        <Skeleton className="h-40 w-full rounded-2xl" aria-label="Carregando os marcos" />
      ) : goal.isError ? (
        <ErrorState title="Não foi possível carregar os marcos" onRetry={() => void goal.refetch()} />
      ) : goal.data.milestones.length === 0 ? (
        <EmptyState
          title="Nenhum marco cadastrado"
          description="Sem marcos, a barra de energia do Início e do Telão fica vazia. O último marco é o fim da barra."
          action={<Button onClick={openNew}>Cadastrar o primeiro marco</Button>}
        />
      ) : (
        <Card>
          <CardContent className="p-0">
            <ul className="divide-y divide-line">
              {goal.data.milestones.map((milestone) => (
                <li key={milestone.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="text-body-lg font-bold tabular-nums text-fg">{formatBRL(milestone.amountCents)}</span>
                    <span className="truncate text-body text-fg-muted">{milestone.prize}</span>
                  </span>
                  {milestone.reachedAt ? <Badge tone="success">Atingido</Badge> : <Badge tone="neutral">Pendente</Badge>}
                  <Button
                    variant="ghost"
                    size="sm"
                    leftIcon={<Pencil />}
                    aria-label={`Editar o marco de ${formatBRL(milestone.amountCents)}`}
                    onClick={() => openEdit(milestone)}
                  >
                    Editar
                  </Button>
                  {!milestone.reachedAt ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      leftIcon={<Trash2 />}
                      aria-label={`Remover o marco de ${formatBRL(milestone.amountCents)}`}
                      onClick={() => setToDelete(milestone)}
                    >
                      Remover
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      <Modal
        open={form !== null}
        onOpenChange={(open) => {
          if (!open) setForm(null);
        }}
        title={form?.id ? 'Editar marco' : 'Novo marco'}
      >
        <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
          <Field label="Valor do marco (R$)" {...(form?.reached ? { hint: 'Marco atingido: o valor não muda.' } : {})}>
            <Input
              inputMode="decimal"
              value={form?.amount ?? ''}
              disabled={form?.reached ?? false}
              placeholder="0,00"
              onChange={(e) => setForm((prev) => (prev ? { ...prev, amount: e.target.value } : prev))}
            />
          </Field>
          <Field label="Prêmio">
            <Input
              value={form?.prize ?? ''}
              maxLength={200}
              onChange={(e) => setForm((prev) => (prev ? { ...prev, prize: e.target.value } : prev))}
            />
          </Field>
          {error ? (
            <p role="alert" className="text-body text-danger">
              {error}
            </p>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setForm(null)}>
              Cancelar
            </Button>
            <Button type="submit" loading={saving}>
              Salvar
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(open) => {
          if (!open) setToDelete(null);
        }}
        title="Remover este marco?"
        description={toDelete ? `O marco de ${formatBRL(toDelete.amountCents)} (${toDelete.prize}) sai da barra de energia.` : ''}
        confirmLabel="Remover"
        tone="danger"
        loading={remove.isPending}
        onConfirm={async () => {
          if (!toDelete) return;
          try {
            await remove.mutateAsync(toDelete.id);
            notify.success('Marco removido');
          } catch (err) {
            notify.error(errorText(err));
          }
          setToDelete(null);
        }}
      />
    </div>
  );
}
