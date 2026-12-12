import {
  IMPORT_ROW_ANALYSES,
  IMPORT_ROW_ANALYSIS_LABELS,
  IMPORT_ROW_RESULT_LABELS,
  type Import,
  type ImportAnalysisSummary,
  type ImportMode,
  type ImportRow,
  type ImportRowAnalysis,
  type ImportRowResult,
} from '@credenciador/shared';
import { CircleAlert, Download, TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import {
  Badge,
  type BadgeTone,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  ConfirmDialog,
  DataTable,
  ErrorState,
  Field,
  FilterBar,
  InlineAlert,
  Pagination,
  Select,
  StatCard,
  notify,
} from '@/design-system';
import { isApiError } from '@/lib/api';
import { EMPTY_VALUE, formatNumber } from '@/lib/format';
import { ISSUE_CODE_LABELS, reportUrl } from '../labels';
import { useCancelImport, useConfirmImport, useImportRows } from '../queries';

const ALL = 'all';
const PAGE_SIZE = 20;

const ANALYSIS_TONE: Record<ImportRowAnalysis, BadgeTone> = {
  NEW: 'success',
  NEW_TICKET: 'success',
  UPDATE: 'info',
  UNCHANGED: 'neutral',
  DUPLICATE_IN_FILE: 'warning',
  NOT_MATCHED: 'warning',
  INVALID: 'danger',
};

const RESULT_TONE: Record<ImportRowResult, BadgeTone> = {
  CREATED: 'success',
  UPDATED: 'info',
  SKIPPED: 'neutral',
  FAILED: 'danger',
};

export function IssueList({ row }: { row: ImportRow }) {
  if (row.issues.length === 0) return <span className="text-fg-subtle">{EMPTY_VALUE}</span>;
  return (
    <ul className="flex flex-col gap-1">
      {row.issues.map((issue, index) => (
        <li key={`${issue.code}-${index}`} className="flex items-start gap-1.5 text-caption text-fg">
          {issue.severity === 'ERROR' ? (
            <CircleAlert className="mt-0.5 size-3.5 shrink-0 text-danger-text" aria-label="Erro" />
          ) : (
            <TriangleAlert className="mt-0.5 size-3.5 shrink-0 text-warning-text" aria-label="Aviso" />
          )}
          <span>
            <span className="font-medium">{ISSUE_CODE_LABELS[issue.code]}.</span> {issue.message}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** Prévia paginada e filtrável das linhas (classificação, severidade e ocorrências). */
export function RowsPreview({ importId, showResult = false }: { importId: string; showResult?: boolean }) {
  const [analysis, setAnalysis] = useState(ALL);
  const [severity, setSeverity] = useState(ALL);
  const [page, setPage] = useState(1);
  const query = useImportRows(importId, {
    page,
    pageSize: PAGE_SIZE,
    ...(analysis !== ALL ? { analysis: analysis as ImportRowAnalysis } : {}),
    ...(severity !== ALL ? { severity: severity as 'ERROR' | 'WARNING' } : {}),
  });
  return (
    <Card>
      <CardHeader>
        <CardTitle>Prévia das linhas</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <FilterBar>
          <Field label="Classificação">
            <Select
              value={analysis}
              onValueChange={(value) => {
                setAnalysis(value);
                setPage(1);
              }}
              options={[
                { value: ALL, label: 'Todas' },
                ...IMPORT_ROW_ANALYSES.map((value) => ({ value, label: IMPORT_ROW_ANALYSIS_LABELS[value] })),
              ]}
            />
          </Field>
          <Field label="Ocorrências">
            <Select
              value={severity}
              onValueChange={(value) => {
                setSeverity(value);
                setPage(1);
              }}
              options={[
                { value: ALL, label: 'Todas as linhas' },
                { value: 'ERROR', label: 'Só com erros' },
                { value: 'WARNING', label: 'Só com avisos' },
              ]}
            />
          </Field>
        </FilterBar>
        {query.isError && !query.data ? (
          <ErrorState title="Não foi possível carregar as linhas" description={query.error.message} onRetry={() => void query.refetch()} />
        ) : (
          <>
            <DataTable<ImportRow>
              caption="Linhas da planilha"
              loading={query.isPending}
              rows={query.data?.items ?? []}
              rowKey={(row) => row.id}
              empty={<p className="p-6 text-center text-body text-fg-muted">Nenhuma linha com esses filtros.</p>}
              columns={[
                { key: 'row', header: 'Linha', cell: (row) => <span className="font-mono">{row.rowNumber}</span> },
                { key: 'name', header: 'Nome', cell: (row) => row.data?.name ?? <span className="text-fg-subtle">Sem nome</span> },
                {
                  key: 'doc',
                  header: 'CPF/CNPJ',
                  cell: (row) => <span className="font-mono">{row.data?.documentMasked ?? EMPTY_VALUE}</span>,
                },
                {
                  key: 'analysis',
                  header: showResult ? 'Resultado' : 'Classificação',
                  cell: (row) =>
                    showResult ? (
                      row.result ? (
                        <Badge tone={RESULT_TONE[row.result]}>{IMPORT_ROW_RESULT_LABELS[row.result]}</Badge>
                      ) : (
                        EMPTY_VALUE
                      )
                    ) : row.analysis ? (
                      <Badge tone={ANALYSIS_TONE[row.analysis]}>{IMPORT_ROW_ANALYSIS_LABELS[row.analysis]}</Badge>
                    ) : (
                      EMPTY_VALUE
                    ),
                },
                { key: 'issues', header: 'Ocorrências', cell: (row) => <IssueList row={row} /> },
              ]}
            />
            {query.data ? (
              <Pagination page={query.data.page} totalPages={query.data.totalPages} total={query.data.total} onPageChange={setPage} />
            ) : null}
          </>
        )}
      </CardContent>
    </Card>
  );
}

export function SummaryCards({ analysis, mode = 'TICKETS' }: { analysis: ImportAnalysisSummary; mode?: ImportMode }) {
  const item = (label: string, value: number, tone?: 'success' | 'brand' | 'warning' | 'danger', hint?: string) => (
    <div role="listitem" key={label}>
      <StatCard label={label} value={formatNumber(value)} {...(tone ? { tone } : {})} {...(hint ? { hint } : {})} />
    </div>
  );
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" role="list" aria-label="Resumo da análise">
      {mode === 'ENRICH' ? (
        <>
          {item('Cruzados por CPF', analysis.matchedByDocument, 'success')}
          {item('Cruzados por e-mail', analysis.matchedByEmail, 'success')}
          {item('Cruzados por nome', analysis.matchedByName, 'warning', 'Ficam marcados para revisão')}
          {item('Sem correspondência', analysis.notMatched, 'warning')}
          {item('Atualizações', analysis.updates, 'brand')}
          {item('Sem alteração', analysis.unchanged)}
          {analysis.newCustomers > 0 ? item('Novos participantes', analysis.newCustomers, 'success') : null}
          {item('Duplicados', analysis.duplicatesInFile, 'warning')}
          {item('Inválidos', analysis.invalid, 'danger')}
          {item('Linhas com avisos', analysis.rowsWithWarnings, 'warning')}
        </>
      ) : (
        <>
          {item('Novos clientes', analysis.newCustomers, 'success')}
          {item('Novos ingressos', analysis.newTickets, 'success')}
          {item('Atualizações', analysis.updates, 'brand')}
          {item('Sem alteração', analysis.unchanged)}
          {item('Duplicados', analysis.duplicatesInFile, 'warning')}
          {item('Inválidos', analysis.invalid, 'danger')}
          {item('Linhas com avisos', analysis.rowsWithWarnings, 'warning')}
        </>
      )}
    </div>
  );
}

/** Passo 3: resultado da análise (simulação), prévia, relatório e confirmação. */
export function ReviewStep({ imp, onAdjust }: { imp: Import; onAdjust: () => void }) {
  const confirm = useConfirmImport(imp.id);
  const cancel = useCancelImport(imp.id);
  const [confirming, setConfirming] = useState(false);
  const [canceling, setCanceling] = useState(false);
  const analysis = imp.analysis;
  if (!analysis) return <ErrorState title="Análise indisponível" description="Volte e analise a planilha novamente." onRetry={onAdjust} />;
  const enrich = imp.mode === 'ENRICH';
  const applicable = analysis.newTickets + analysis.updates;
  const hasIssues = analysis.invalid + analysis.rowsWithWarnings + analysis.duplicatesInFile > 0;

  return (
    <div className="flex flex-col gap-4">
      <SummaryCards analysis={analysis} mode={imp.mode} />
      {analysis.revocations > 0 ? (
        <InlineAlert tone="warning" title={`${formatNumber(analysis.revocations)} ingresso(s) serão bloqueados`}>
          A planilha marca como não autorizados ingressos que hoje estão liberados.
        </InlineAlert>
      ) : null}
      {analysis.restorations > 0 ? (
        <InlineAlert tone="info">{formatNumber(analysis.restorations)} ingresso(s) bloqueados por importação voltarão a ser autorizados.</InlineAlert>
      ) : null}
      {analysis.holderChanges > 0 ? (
        <InlineAlert tone="warning">
          {formatNumber(analysis.holderChanges)} ingresso(s) mudarão de titular e a credencial digital anterior deixará de valer.
        </InlineAlert>
      ) : null}
      {applicable === 0 ? (
        <InlineAlert tone="info" title="Nada a importar">
          Nenhuma linha cria ou altera cadastros. Ajuste as colunas ou cancele a importação.
        </InlineAlert>
      ) : null}

      <RowsPreview importId={imp.id} />

      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={onAdjust}>
            Ajustar colunas
          </Button>
          {hasIssues ? (
            <Button variant="secondary" asChild>
              <a href={reportUrl(imp.id)} download>
                <Download aria-hidden="true" /> Baixar relatório CSV
              </a>
            </Button>
          ) : null}
          <Button variant="ghost" onClick={() => setCanceling(true)}>
            Cancelar importação
          </Button>
        </div>
        <Button onClick={() => setConfirming(true)} disabled={applicable === 0}>
          Confirmar importação
        </Button>
      </div>

      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title="Confirmar importação?"
        tone={analysis.revocations > 0 || analysis.holderChanges > 0 ? 'danger' : undefined}
        description={
          <span className="flex flex-col gap-2">
            <span>Ao confirmar, os cadastros serão gravados. Será criado ou atualizado:</span>
            <ul className="list-disc pl-5">
              {enrich ? (
                <li>{formatNumber(analysis.updates)} participante(s) completado(s) com os dados da planilha</li>
              ) : (
                <>
                  <li>{formatNumber(analysis.newCustomers)} novo(s) cliente(s)</li>
                  <li>{formatNumber(analysis.newTickets)} novo(s) ingresso(s)</li>
                  <li>{formatNumber(analysis.updates)} atualização(ões)</li>
                </>
              )}
              {enrich && analysis.matchedByName > 0 ? (
                <li>{formatNumber(analysis.matchedByName)} cruzado(s) só pelo nome, marcado(s) para revisão</li>
              ) : null}
              {enrich && analysis.notMatched > 0 ? (
                <li>{formatNumber(analysis.notMatched)} linha(s) sem correspondência na base (constam no relatório)</li>
              ) : null}
              {analysis.revocations > 0 ? <li>{formatNumber(analysis.revocations)} ingresso(s) bloqueado(s)</li> : null}
              {analysis.holderChanges > 0 ? <li>{formatNumber(analysis.holderChanges)} ingresso(s) mudarão de titular</li> : null}
            </ul>
            <span>
              {formatNumber(analysis.unchanged + analysis.duplicatesInFile + analysis.invalid)} linha(s) serão ignoradas.
            </span>
          </span>
        }
        confirmLabel="Confirmar e importar"
        loading={confirm.isPending}
        onConfirm={() =>
          confirm.mutateAsync().then(
            () => setConfirming(false),
            (error: unknown) => {
              setConfirming(false);
              notify.error('Não foi possível confirmar', isApiError(error) ? error.message : undefined);
            },
          )
        }
      />
      <ConfirmDialog
        open={canceling}
        onOpenChange={setCanceling}
        title="Cancelar esta importação?"
        description="Nada foi gravado nos cadastros. A planilha enviada será descartada."
        confirmLabel="Cancelar importação"
        cancelLabel="Voltar"
        tone="danger"
        loading={cancel.isPending}
        onConfirm={() =>
          cancel.mutateAsync().then(
            () => setCanceling(false),
            (error: unknown) => {
              notify.error('Não foi possível cancelar', isApiError(error) ? error.message : undefined);
            },
          )
        }
      />
    </div>
  );
}
