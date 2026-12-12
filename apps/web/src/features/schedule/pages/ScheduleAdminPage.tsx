import { createScheduleItemRequestSchema, type ScheduleItem } from '@credenciador/shared';
import { useState } from 'react';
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
  IconButton,
  Modal,
  notify,
  PageHeader,
  Select,
  Skeleton,
  Switch,
} from '@/design-system';
import { isApiError } from '@/lib/api';
import { useDeleteScheduleItem, useSaveScheduleItem, useSchedule } from '../api';
import { Pencil, Trash2 } from 'lucide-react';

interface Draft {
  id?: string;
  day: string;
  startTime: string;
  endTime: string;
  title: string;
  speaker: string;
  location: string;
  isHighlight: boolean;
  sortOrder: string;
}

const emptyDraft = (day: string): Draft => ({
  day,
  startTime: '',
  endTime: '',
  title: '',
  speaker: '',
  location: '',
  isHighlight: false,
  sortOrder: '0',
});

const fromItem = (item: ScheduleItem): Draft => ({
  id: item.id,
  day: item.day,
  startTime: item.startTime,
  endTime: item.endTime ?? '',
  title: item.title,
  speaker: item.speaker ?? '',
  location: item.location ?? '',
  isHighlight: item.isHighlight,
  sortOrder: String(item.sortOrder),
});

function ItemForm({
  draft,
  days,
  onClose,
}: {
  draft: Draft;
  days: Array<{ value: string; label: string }>;
  onClose: () => void;
}) {
  const [form, setForm] = useState(draft);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = useSaveScheduleItem();
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setForm((f) => ({ ...f, [key]: value }));

  const submit = () => {
    const body = {
      day: form.day,
      startTime: form.startTime,
      endTime: form.endTime === '' ? null : form.endTime,
      title: form.title,
      speaker: form.speaker,
      location: form.location,
      isHighlight: form.isHighlight,
      sortOrder: Number(form.sortOrder) || 0,
    };
    const parsed = createScheduleItemRequestSchema.safeParse(body);
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) next[String(issue.path[0] ?? 'form')] ??= issue.message;
      setErrors(next);
      return;
    }
    setErrors({});
    save.mutate(
      { ...(form.id ? { id: form.id } : {}), body },
      {
        onSuccess: () => {
          notify.success(form.id ? 'Item atualizado' : 'Item criado');
          onClose();
        },
        onError: (error) => notify.error('Não foi possível salvar', isApiError(error) ? error.message : undefined),
      },
    );
  };

  return (
    <Modal
      open
      onOpenChange={(open) => !open && onClose()}
      title={form.id ? 'Editar atividade' : 'Nova atividade'}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="primary" loading={save.isPending} onClick={submit}>
            Salvar
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Field label="Dia" error={errors.day}>
          <Select aria-label="Dia" value={form.day} onValueChange={(v) => set('day', v)} options={days} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Início" error={errors.startTime}>
            <Input type="time" value={form.startTime} onChange={(e) => set('startTime', e.target.value)} />
          </Field>
          <Field label="Fim (opcional)" error={errors.endTime}>
            <Input type="time" value={form.endTime} onChange={(e) => set('endTime', e.target.value)} />
          </Field>
        </div>
        <Field label="Atividade" required error={errors.title}>
          <Input value={form.title} maxLength={160} onChange={(e) => set('title', e.target.value)} />
        </Field>
        <Field label="Palestrante" error={errors.speaker}>
          <Input value={form.speaker} maxLength={160} onChange={(e) => set('speaker', e.target.value)} />
        </Field>
        <Field label="Local" error={errors.location}>
          <Input value={form.location} maxLength={160} onChange={(e) => set('location', e.target.value)} />
        </Field>
        <Field label="Ordem no mesmo horário" error={errors.sortOrder}>
          <Input type="number" min={0} max={1000} value={form.sortOrder} onChange={(e) => set('sortOrder', e.target.value)} />
        </Field>
        <Switch checked={form.isHighlight} onCheckedChange={(v) => set('isHighlight', v)} label="Destacar na lista" />
      </div>
    </Modal>
  );
}

export default function ScheduleAdminPage() {
  const query = useSchedule();
  const remove = useDeleteScheduleItem();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [deleting, setDeleting] = useState<ScheduleItem | null>(null);

  const dayOptions = (query.data?.days ?? []).map((d) => ({ value: d.date, label: `${d.label} (${d.weekdayLabel})` }));

  let body;
  if (query.isPending) {
    body = <Skeleton className="h-40 w-full" aria-label="Carregando cronograma" />;
  } else if (query.isError) {
    body = <ErrorState onRetry={() => void query.refetch()} />;
  } else if (query.data.days.length === 0) {
    body = (
      <EmptyState
        title="O evento ainda não tem dias"
        description="Cadastre os dias em Evento para montar o cronograma."
      />
    );
  } else {
    body = (
      <div className="flex flex-col gap-4">
        {query.data.days.map((day) => (
          <Card key={day.date}>
            <CardHeader>
              <CardTitle>
                {day.label} · {day.weekdayLabel}
              </CardTitle>
            </CardHeader>
            <CardContent>
              {day.items.length === 0 ? (
                <p className="text-body text-fg-muted">Nenhuma atividade neste dia.</p>
              ) : (
                <ul>
                  {day.items.map((item) => (
                    <li key={item.id} className="flex items-center gap-3 border-b border-line py-3 last:border-b-0">
                      <span className="w-24 shrink-0 text-label font-bold text-fg-muted">
                        {item.startTime}
                        {item.endTime ? `–${item.endTime}` : ''}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-body font-semibold text-fg">{item.title}</span>
                        <span className="block text-caption text-fg-muted">
                          {[item.speaker, item.location].filter(Boolean).join(' · ')}
                        </span>
                      </span>
                      {item.isHighlight ? <Badge tone="brand">Destaque</Badge> : null}
                      <IconButton label={`Editar ${item.title}`} icon={<Pencil />} onClick={() => setDraft(fromItem(item))} />
                      <IconButton label={`Excluir ${item.title}`} icon={<Trash2 />} onClick={() => setDeleting(item)} />
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        ))}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Cronograma"
        description="Atividades de cada dia. O item em andamento aparece destacado para a equipe."
        actions={
          <Button
            variant="primary"
            disabled={dayOptions.length === 0}
            onClick={() => setDraft(emptyDraft(dayOptions[0]?.value ?? ''))}
          >
            Nova atividade
          </Button>
        }
      />
      {body}
      {draft ? <ItemForm key={draft.id ?? 'new'} draft={draft} days={dayOptions} onClose={() => setDraft(null)} /> : null}
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title="Excluir atividade?"
        description={deleting ? `"${deleting.title}" sai do cronograma de todos.` : ''}
        confirmLabel="Excluir"
        tone="danger"
        onConfirm={async () => {
          if (!deleting) return;
          try {
            await remove.mutateAsync(deleting.id);
            notify.success('Atividade excluída');
          } catch (e) {
            notify.error('Não foi possível excluir', isApiError(e) ? e.message : undefined);
          }
          setDeleting(null);
        }}
      />
    </div>
  );
}
