import type { Import } from '@credenciador/shared';
import { Download } from 'lucide-react';
import { Link } from 'react-router';
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle, InlineAlert, ProgressRing, StatCard } from '@/design-system';
import { formatDateTime, formatNumber } from '@/lib/format';
import { reportUrl } from '../labels';
import { RowsPreview } from './ReviewStep';

/** Passo 4: progresso ao vivo (consulta a cada 1 s no PROCESSING) e resumo final. */
export function ProgressStep({ imp }: { imp: Import }) {
  const { processed, total } = imp.progress;
  const ratio = total > 0 ? processed / total : 0;

  if (imp.status === 'PROCESSING') {
    return (
      <Card>
        <CardContent className="flex flex-col items-center gap-4 py-8 text-center" aria-live="polite">
          <ProgressRing value={ratio} size={120} aria-label="Progresso da importação" />
          <p className="text-h3 text-fg">Importando…</p>
          <p className="text-body text-fg-muted">
            {formatNumber(processed)} de {formatNumber(total)} linhas processadas. Você pode sair desta página: a importação
            continua em segundo plano.
          </p>
        </CardContent>
      </Card>
    );
  }

  if (imp.status === 'CANCELED') {
    return (
      <InlineAlert tone="info" title="Importação cancelada">
        Nada foi gravado nos cadastros.{' '}
        <Link to="/painel/importacoes/nova" className="underline">
          Enviar outra planilha
        </Link>
      </InlineAlert>
    );
  }

  const result = imp.result;
  const failed = imp.status === 'FAILED';
  return (
    <div className="flex flex-col gap-4">
      {failed ? (
        <InlineAlert tone="danger" title="A importação foi interrompida">
          {imp.errorMessage ?? 'Ocorreu um erro inesperado.'}
        </InlineAlert>
      ) : (
        <InlineAlert tone="success" title="Importação concluída">
          Finalizada em {formatDateTime(imp.finishedAt)}.
        </InlineAlert>
      )}
      {result ? (
        <Card>
          <CardHeader>
            <CardTitle>Resumo</CardTitle>
            <CardDescription>O que foi gravado nos cadastros.</CardDescription>
          </CardHeader>
          <CardContent className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {imp.mode === 'ENRICH' ? (
              <StatCard label="Participantes completados" value={formatNumber(result.enrichedCustomers)} tone="brand" />
            ) : null}
            <StatCard label="Clientes criados" value={formatNumber(result.createdCustomers)} tone="success" />
            <StatCard label="Ingressos criados" value={formatNumber(result.createdTickets)} tone="success" />
            <StatCard label="Clientes atualizados" value={formatNumber(result.updatedCustomers)} tone="brand" />
            <StatCard label="Ingressos atualizados" value={formatNumber(result.updatedTickets)} tone="brand" />
            <StatCard label="Bloqueados" value={formatNumber(result.revokedTickets)} tone="warning" />
            <StatCard label="Reativados" value={formatNumber(result.restoredTickets)} />
            <StatCard label="Linhas ignoradas" value={formatNumber(result.skippedRows)} />
            <StatCard label="Linhas com falha" value={formatNumber(result.failedRows)} tone={result.failedRows > 0 ? 'danger' : 'neutral'} />
          </CardContent>
        </Card>
      ) : null}
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
        <Button asChild>
          <Link to={`/painel/ingressos?aba=participantes&importId=${imp.id}`}>Ver clientes da importação</Link>
        </Button>
        <Button variant="secondary" asChild>
          <Link to={`/painel/ingressos?importId=${imp.id}`}>Ver ingressos da importação</Link>
        </Button>
        <Button variant="secondary" asChild>
          <a href={reportUrl(imp.id)} download>
            <Download aria-hidden="true" /> Baixar relatório CSV
          </a>
        </Button>
        <Button variant="ghost" asChild>
          <Link to="/painel/importacoes/nova">Nova importação</Link>
        </Button>
      </div>
      <RowsPreview importId={imp.id} showResult />
    </div>
  );
}
