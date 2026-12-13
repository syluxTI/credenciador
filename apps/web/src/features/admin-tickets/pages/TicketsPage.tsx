import { useQuery } from '@tanstack/react-query';
import {
  CONTRACT_STAGES,
  CONTRACT_STAGE_LABELS,
  ticketCategoryListResponseSchema,
} from '@credenciador/shared';
import { Download, Tag, UserPlus } from 'lucide-react';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import {
  Badge,
  Button,
  FilterBar,
  PageHeader,
  SearchField,
  Select,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/design-system';
import { apiFetch } from '@/lib/api';
import { queryKeys } from '@/lib/query-keys';
import { CustomersPanel } from '@/features/admin-customers/components/CustomersPanel';
import { REVIEW_OPTIONS } from '@/features/admin-customers/labels';
import { ContractsPanel } from '@/features/contracts/components/ContractsPanel';
import { newCustomerPath } from '@/features/customers/paths';
import { downloadExport } from '@/features/panel/use-period';
import { TicketsPanel } from '../components/TicketsPanel';
import { DIGITAL_OPTIONS, SOURCE_OPTIONS, TICKET_STATUS_OPTIONS } from '../labels';
import { useDebouncedValue } from '../use-debounced-value';

const ALL = 'all';
const ABAS = ['participantes', 'ingressos', 'contratos'] as const;
type Aba = (typeof ABAS)[number];

const BUSCA: Record<Aba, { label: string; placeholder: string }> = {
  participantes: { label: 'Buscar participantes', placeholder: 'Nome, CPF/CNPJ ou e-mail' },
  ingressos: { label: 'Buscar ingressos', placeholder: 'Nome, documento, pedido ou código' },
  contratos: { label: 'Buscar contratos', placeholder: 'Nº do pedido, cliente ou razão social' },
};

export default function TicketsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const importId = searchParams.get('importId') ?? undefined;
  const abaUrl = searchParams.get('aba');
  const aba: Aba = ABAS.includes(abaUrl as Aba) ? (abaUrl as Aba) : 'ingressos';

  const [search, setSearch] = useState('');
  const [status, setStatus] = useState(ALL);
  const [review, setReview] = useState(ALL);
  const [source, setSource] = useState(ALL);
  const [category, setCategory] = useState(ALL);
  const [digital, setDigital] = useState(ALL);
  const [stage, setStage] = useState(ALL);
  const termo = useDebouncedValue(search.trim());

  const event = useQuery({
    queryKey: queryKeys.events.current(),
    queryFn: ({ signal }) => apiFetch<{ id: string }>('/events/current', { signal }),
  });
  const eventId = event.data?.id;
  const categories = useQuery({
    queryKey: queryKeys.events.categories(eventId ?? ''),
    queryFn: ({ signal }) =>
      apiFetch(`/events/${eventId}/categories`, { schema: ticketCategoryListResponseSchema, signal }),
    enabled: Boolean(eventId) && aba === 'ingressos',
  });

  const trocarAba = (valor: string) => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (valor === 'ingressos') next.delete('aba');
        else next.set('aba', valor);
        return next;
      },
      { replace: true },
    );
  };

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Ingressos"
        description="Participantes, ingressos e contratos do evento em um lugar só."
        actions={
          aba === 'contratos' ? (
            <Button variant="secondary" leftIcon={<Download />} onClick={() => downloadExport('contract-data', 'ALL')}>
              Exportar dados de contrato
            </Button>
          ) : aba === 'participantes' ? (
            <div className="flex flex-wrap gap-2">
              <Button asChild variant="secondary" size="md" leftIcon={<Tag aria-hidden="true" />}>
                <Link to="/painel/participantes/novo-por-area" data-testid="new-area-participant">
                  Adicionar por nome e área
                </Link>
              </Button>
              <Button asChild variant="primary" size="md" leftIcon={<UserPlus aria-hidden="true" />}>
                <Link
                  to={newCustomerPath({ back: '/painel/ingressos?aba=participantes', next: '/painel/participantes/:customerId' })}
                  data-testid="new-customer"
                >
                  Novo participante
                </Link>
              </Button>
            </div>
          ) : undefined
        }
      />

      <Tabs value={aba} onValueChange={trocarAba}>
        <TabsList aria-label="O que mostrar">
          <TabsTrigger value="participantes">Participantes</TabsTrigger>
          <TabsTrigger value="ingressos">Ingressos</TabsTrigger>
          <TabsTrigger value="contratos">Contratos</TabsTrigger>
        </TabsList>

        <FilterBar>
          <SearchField
            value={search}
            onChange={setSearch}
            placeholder={BUSCA[aba].placeholder}
            label={BUSCA[aba].label}
          />
          {aba === 'contratos' ? (
            <Select
              aria-label="Etapa do contrato"
              value={stage}
              onValueChange={setStage}
              options={[
                { value: ALL, label: 'Todas as etapas' },
                ...CONTRACT_STAGES.map((value) => ({ value, label: CONTRACT_STAGE_LABELS[value] })),
              ]}
            />
          ) : (
            <Select
              aria-label="Situação do ingresso"
              value={status}
              onValueChange={setStatus}
              options={TICKET_STATUS_OPTIONS}
            />
          )}
          {aba === 'participantes' ? (
            <Select
              aria-label="Situação do cadastro"
              value={review}
              onValueChange={setReview}
              options={REVIEW_OPTIONS}
            />
          ) : null}
          {aba === 'ingressos' ? (
            <>
              <Select aria-label="Origem" value={source} onValueChange={setSource} options={SOURCE_OPTIONS} />
              <Select
                aria-label="Categoria"
                value={category}
                onValueChange={setCategory}
                options={[
                  { value: ALL, label: 'Todas as categorias' },
                  ...(categories.data?.items ?? []).map((c) => ({
                    value: c.id,
                    label: `${c.name} (${c.ticketCount})`,
                  })),
                ]}
              />
              <Select
                aria-label="Ingresso digital"
                value={digital}
                onValueChange={setDigital}
                options={DIGITAL_OPTIONS}
              />
            </>
          ) : null}
        </FilterBar>

        {importId ? (
          <div className="mt-3 flex items-center gap-2 text-label text-fg-muted">
            <Badge tone="info">Filtrando por uma importação</Badge>
            <Button
              variant="ghost"
              size="sm"
              onClick={() =>
                setSearchParams((prev) => {
                  const next = new URLSearchParams(prev);
                  next.delete('importId');
                  return next;
                })
              }
            >
              Remover filtro
            </Button>
          </div>
        ) : null}

        <TabsContent value="participantes">
          <CustomersPanel search={termo} status={status} review={review} importId={importId} />
        </TabsContent>
        <TabsContent value="ingressos">
          <TicketsPanel
            search={termo}
            status={status}
            source={source}
            category={category}
            digital={digital}
            importId={importId}
          />
        </TabsContent>
        <TabsContent value="contratos">
          <ContractsPanel search={termo} stage={stage} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
