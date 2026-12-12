import {
  TEMPLATE_SUGGESTION_LABELS,
  TEMPLATE_SUGGESTIONS,
  TEMPLATE_VARIABLES,
  TEMPLATE_VARIABLE_LABELS,
  renderTemplate,
  unknownTemplateVariables,
  type MessageTemplate,
  type TemplateSuggestion,
} from '@credenciador/shared';
import { useState } from 'react';
import {
  Badge,
  Button,
  EmptyState,
  ErrorState,
  Field,
  Input,
  InlineAlert,
  PageHeader,
  Select,
  Sheet,
  Skeleton,
  Switch,
  Textarea,
  notify,
} from '@/design-system';
import { isApiError } from '@/lib/api';
import { useCreateTemplate, useMessageTemplates, useUpdateTemplate } from '../queries';

/** Valores de exemplo para a prévia do editor (nada real: só mostram o formato). */
const SAMPLE: Record<string, string> = {
  primeiro_nome: 'Maria',
  vendedor: 'Pedro L.',
  evento: 'o evento',
  produto: 'Produto exemplo',
  condicao: 'à vista',
  valor: 'R$ 1.000',
  validade: '26/11 às 18h',
  vagas: '10',
  link_formulario: 'https://exemplo.test/formulario#abc',
  local_caixa: 'Balcão do caixa',
  numero_pedido: '1234',
};

const NO_SUGGESTION = 'NONE';

interface Draft {
  name: string;
  body: string;
  suggestion: string;
  isLocked: boolean;
  isActive: boolean;
  sortOrder: string;
}

const emptyDraft = (sortOrder: number): Draft => ({
  name: '',
  body: '',
  suggestion: NO_SUGGESTION,
  isLocked: false,
  isActive: true,
  sortOrder: String(sortOrder),
});

const draftOf = (template: MessageTemplate): Draft => ({
  name: template.name,
  body: template.body,
  suggestion: template.suggestion ?? NO_SUGGESTION,
  isLocked: template.isLocked,
  isActive: template.isActive,
  sortOrder: String(template.sortOrder),
});

function TemplateEditor({
  template,
  nextOrder,
  onClose,
}: {
  template: MessageTemplate | null;
  nextOrder: number;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<Draft>(() => (template ? draftOf(template) : emptyDraft(nextOrder)));
  const [error, setError] = useState<string | null>(null);
  const create = useCreateTemplate();
  const update = useUpdateTemplate(template?.id ?? '');
  const saving = create.isPending || update.isPending;

  const unknown = unknownTemplateVariables(draft.body);
  const sortOrder = Number(draft.sortOrder);
  const valid =
    draft.name.trim().length >= 2 &&
    draft.body.trim().length >= 5 &&
    unknown.length === 0 &&
    Number.isInteger(sortOrder) &&
    sortOrder >= 0;

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((current) => ({ ...current, [key]: value }));

  const save = () => {
    setError(null);
    const payload = {
      name: draft.name.trim(),
      body: draft.body.trim(),
      suggestion: draft.suggestion === NO_SUGGESTION ? null : (draft.suggestion as TemplateSuggestion),
      isLocked: draft.isLocked,
      isActive: draft.isActive,
      sortOrder,
    };
    const options = {
      onSuccess: () => {
        notify.success(template ? 'Modelo atualizado' : 'Modelo criado');
        onClose();
      },
      onError: (cause: unknown) =>
        setError(
          isApiError(cause) && cause.status === 409
            ? 'Já existe um modelo com esse nome.'
            : 'Não foi possível salvar o modelo. Confira os campos e tente de novo.',
        ),
    };
    if (template) update.mutate(payload, options);
    else create.mutate(payload, options);
  };

  return (
    <div className="flex flex-col gap-4">
      <Field label="Nome do modelo">
        <Input value={draft.name} maxLength={80} onChange={(event) => set('name', event.target.value)} />
      </Field>
      <Field
        label="Texto"
        hint="Use as variáveis entre chaves. Elas são preenchidas com os dados do cliente e do pedido."
        error={unknown.length ? `Variável desconhecida: ${unknown.map((n) => `{${n}}`).join(', ')}` : undefined}
      >
        <Textarea rows={6} value={draft.body} maxLength={1000} onChange={(event) => set('body', event.target.value)} />
      </Field>
      <div className="flex flex-wrap gap-1.5" aria-label="Variáveis disponíveis">
        {TEMPLATE_VARIABLES.map((name) => (
          <button
            key={name}
            type="button"
            title={TEMPLATE_VARIABLE_LABELS[name]}
            onClick={() => set('body', `${draft.body}${draft.body && !draft.body.endsWith(' ') ? ' ' : ''}{${name}}`)}
            className="rounded-full bg-(--sf2) px-2.5 py-1 text-caption font-semibold text-fg active:opacity-70"
          >
            {`{${name}}`}
          </button>
        ))}
      </div>
      <div>
        <p className="mb-1.5 text-label text-fg">Prévia (com dados de exemplo)</p>
        <p data-testid="template-preview" className="whitespace-pre-wrap rounded-[14px] bg-surface p-3.5 text-body text-fg">
          {renderTemplate(draft.body, SAMPLE) || 'Escreva o texto acima.'}
        </p>
      </div>
      <Field label="Sugerir quando" hint="O modelo aparece no topo da lista nesta situação do cliente.">
        <Select
          value={draft.suggestion}
          onValueChange={(value) => set('suggestion', value)}
          aria-label="Sugerir quando"
          options={[
            { value: NO_SUGGESTION, label: 'Nunca (só escolha manual)' },
            ...TEMPLATE_SUGGESTIONS.map((value) => ({ value, label: TEMPLATE_SUGGESTION_LABELS[value] })),
          ]}
        />
      </Field>
      <Field label="Ordem na lista">
        <Input type="number" inputMode="numeric" min={0} max={1000} value={draft.sortOrder} onChange={(event) => set('sortOrder', event.target.value)} />
      </Field>
      <Switch checked={draft.isLocked} onCheckedChange={(value) => set('isLocked', value)} label="Texto travado (o vendedor não altera)" />
      <Switch checked={draft.isActive} onCheckedChange={(value) => set('isActive', value)} label="Ativo (aparece para a equipe)" />
      {error ? <InlineAlert tone="danger">{error}</InlineAlert> : null}
      <Button variant="primary" size="xl" fullWidth loading={saving} disabled={!valid} onClick={save}>
        {template ? 'Salvar modelo' : 'Criar modelo'}
      </Button>
    </div>
  );
}

/** Modelos de mensagem do WhatsApp (painel do administrador). */
export default function TemplatesAdminPage() {
  const templates = useMessageTemplates(true);
  const [editing, setEditing] = useState<MessageTemplate | 'new' | null>(null);
  const items = templates.data?.items ?? [];
  const nextOrder = items.reduce((max, item) => Math.max(max, item.sortOrder), 0) + 1;

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Mensagens do WhatsApp"
        description="Modelos que a equipe usa para falar com os clientes. Os travados não podem ser alterados no envio."
        actions={
          <Button variant="primary" onClick={() => setEditing('new')}>
            Novo modelo
          </Button>
        }
      />

      {templates.isPending ? (
        <div className="flex flex-col gap-2" aria-busy="true" aria-label="Carregando modelos">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-20 w-full rounded-2xl" />
          ))}
        </div>
      ) : templates.isError ? (
        <ErrorState title="Não foi possível carregar os modelos" onRetry={() => void templates.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState title="Nenhum modelo cadastrado" description="Crie o primeiro modelo de mensagem." />
      ) : (
        <ul className="flex flex-col gap-2" aria-label="Modelos">
          {items.map((template) => (
            <li key={template.id}>
              <button
                type="button"
                onClick={() => setEditing(template)}
                className="flex w-full flex-col gap-1.5 rounded-2xl border border-line bg-surface p-4 text-left text-fg active:opacity-80"
              >
                <span className="flex flex-wrap items-center gap-2">
                  <span className="text-title font-semibold">{template.name}</span>
                  {template.isLocked ? <Badge tone="warning">Travado</Badge> : null}
                  {!template.isActive ? <Badge tone="neutral">Inativo</Badge> : null}
                  {template.suggestion ? <Badge tone="info">{TEMPLATE_SUGGESTION_LABELS[template.suggestion]}</Badge> : null}
                </span>
                <span className="line-clamp-2 text-body text-fg-muted">{template.body}</span>
              </button>
            </li>
          ))}
        </ul>
      )}

      <Sheet
        open={editing !== null}
        onOpenChange={(open) => {
          if (!open) setEditing(null);
        }}
        title={editing === 'new' ? 'Novo modelo' : 'Editar modelo'}
      >
        {editing !== null ? (
          <TemplateEditor
            key={editing === 'new' ? 'new' : editing.id}
            template={editing === 'new' ? null : editing}
            nextOrder={nextOrder}
            onClose={() => setEditing(null)}
          />
        ) : null}
      </Sheet>
    </div>
  );
}
