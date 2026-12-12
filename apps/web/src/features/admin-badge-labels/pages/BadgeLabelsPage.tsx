import { BADGE_LABEL_BATCH_MAX, ticketCategoryListResponseSchema, type BatchBadgeLabelsResponse } from '@credenciador/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Printer } from 'lucide-react';
import { useState } from 'react';
import { Button, Checkbox, ErrorState, Field, InlineAlert, PageHeader, Select } from '@/design-system';
import { useCurrentEvent } from '@/features/events/queries';
import { fetchBatch, recordPrints } from '@/features/door/label/api';
import { printLabels } from '@/features/door/label/print';
import { apiFetch } from '@/lib/api';
import { formatNumber } from '@/lib/format';
import { queryKeys } from '@/lib/query-keys';

/** "1 etiqueta" / "3 etiquetas". */
function labelsText(count: number): string {
  return `${formatNumber(count)} ${count === 1 ? 'etiqueta' : 'etiquetas'}`;
}

/** Lote de etiquetas (ADMIN): imprime os crachás de uma categoria antes do evento. */
export default function BadgeLabelsPage() {
  const eventId = useCurrentEvent().data?.id;
  const categories = useQuery({
    queryKey: queryKeys.events.categories(eventId ?? ''),
    queryFn: ({ signal }) =>
      apiFetch(`/events/${eventId}/categories`, { schema: ticketCategoryListResponseSchema, signal }),
    enabled: Boolean(eventId),
  });
  const [categoryId, setCategoryId] = useState('');
  const [onlyNotPrinted, setOnlyNotPrinted] = useState(true);
  const [batch, setBatch] = useState<BatchBadgeLabelsResponse | null>(null);
  const [printed, setPrinted] = useState<string | null>(null);
  const [printError, setPrintError] = useState<string | null>(null);
  const [printing, setPrinting] = useState(false);

  const search = useMutation({
    mutationFn: () => fetchBatch({ categoryId, onlyNotPrinted }),
    onSuccess: (data) => {
      setBatch(data);
      setPrinted(null);
      setPrintError(null);
    },
  });

  const print = async () => {
    if (!batch || batch.items.length === 0) return;
    setPrinting(true);
    setPrintError(null);
    setPrinted(null);
    try {
      await printLabels(batch.items);
    } catch {
      setPrintError('Não foi possível enviar as etiquetas para a impressora.');
      setPrinting(false);
      return;
    }
    try {
      await recordPrints('BATCH', batch.items.map((item) => item.ticketId));
      setPrinted(`${labelsText(batch.items.length)} ${batch.items.length === 1 ? 'enviada' : 'enviadas'} para impressão.`);
    } catch {
      setPrintError('As etiquetas foram enviadas, mas o registro da impressão falhou. Não imprima de novo sem conferir.');
    }
    setPrinting(false);
  };

  const options = (categories.data?.items ?? []).map((c) => ({
    value: c.id,
    label: `${c.name} (${formatNumber(c.ticketCount)})`,
  }));
  const cut = batch !== null && batch.total > batch.items.length;

  return (
    <div className="grid max-w-2xl gap-6">
      <PageHeader
        title="Etiquetas"
        description="Imprima os crachás de uma categoria antes do evento. Use o computador com a Brother QL (fita 29 x 90 mm)."
      />
      {categories.isError ? (
        <ErrorState title="Não foi possível carregar as categorias" onRetry={() => void categories.refetch()} />
      ) : (
        <div className="grid gap-4">
          <Field label="Categoria">
            <Select
              value={categoryId || undefined}
              onValueChange={(value) => {
                setCategoryId(value);
                setBatch(null);
              }}
              options={options}
              placeholder="Escolha a categoria"
            />
          </Field>
          <Checkbox
            checked={onlyNotPrinted}
            onCheckedChange={(value) => {
              setOnlyNotPrinted(value);
              setBatch(null);
            }}
            label="Só quem ainda não tem etiqueta"
          />
          <Button
            variant="secondary"
            size="lg"
            disabled={!categoryId}
            loading={search.isPending}
            onClick={() => search.mutate()}
          >
            Buscar etiquetas
          </Button>
          {search.isError ? (
            <InlineAlert tone="danger" title="Não foi possível montar o lote">
              Tente de novo em instantes.
            </InlineAlert>
          ) : null}
        </div>
      )}

      {batch ? (
        <div className="grid gap-3" data-testid="batch-result">
          <p className="text-title" data-testid="batch-count">
            {batch.items.length === 0
              ? 'Nenhuma etiqueta para imprimir nesta categoria.'
              : `${labelsText(batch.items.length)} ${batch.items.length === 1 ? 'pronta' : 'prontas'}.`}
          </p>
          {cut ? (
            <InlineAlert tone="warning" title="O lote foi limitado">
              Foram encontrados {formatNumber(batch.total)} ingressos, mas cada lote tem no máximo{' '}
              {formatNumber(BADGE_LABEL_BATCH_MAX)}. Imprima este e busque de novo com "Só quem ainda não tem etiqueta".
            </InlineAlert>
          ) : null}
          {batch.items.length > 0 ? (
            <Button
              variant="primary"
              size="xl"
              leftIcon={<Printer aria-hidden="true" />}
              loading={printing}
              onClick={() => void print()}
            >
              Imprimir {labelsText(batch.items.length)}
            </Button>
          ) : null}
          {printed ? <InlineAlert tone="success" title={printed} /> : null}
          {printError ? (
            <InlineAlert tone="danger" title="Impressão não concluída">
              {printError}
            </InlineAlert>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
