import { useState } from 'react';
import { useParams } from 'react-router';
import { EmptyState, ErrorState, PageHeader, Skeleton, StatusBadge } from '@/design-system';
import { isApiError } from '@/lib/api';
import { ImportStepper } from '../components/ImportSteps';
import { MappingStep } from '../components/MappingStep';
import { ProgressStep } from '../components/ProgressStep';
import { ReviewStep } from '../components/ReviewStep';
import { useImport } from '../queries';
import { stepForStatus } from '../steps';

/** Reabre a importação no passo correto conforme a situação (inclusive cancelar antes de confirmar). */
export default function ImportDetailPage() {
  const { importId = '' } = useParams();
  const query = useImport(importId);
  const [adjusting, setAdjusting] = useState(false);
  const imp = query.data;

  if (query.isPending) {
    return (
      <div className="flex flex-col gap-4" aria-busy="true" aria-label="Carregando importação">
        <Skeleton className="h-10 w-1/2" />
        <Skeleton className="h-2 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }
  if (query.isError || !imp) {
    const notFound = isApiError(query.error) && query.error.status === 404;
    return notFound ? (
      <EmptyState title="Importação não encontrada" description="Ela pode ter sido removida." />
    ) : (
      <ErrorState
        title="Não foi possível carregar a importação"
        description={query.error?.message}
        onRetry={() => void query.refetch()}
      />
    );
  }

  const step = stepForStatus(imp.status, adjusting);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={imp.fileName}
        description={<StatusBadge kind="import" status={imp.status} />}
        back="/painel/importacoes"
      />
      <ImportStepper current={step} />
      {step === 1 ? (
        <MappingStep imp={imp} onAnalyzed={() => setAdjusting(false)} />
      ) : step === 2 ? (
        <ReviewStep imp={imp} onAdjust={() => setAdjusting(true)} />
      ) : (
        <ProgressStep imp={imp} />
      )}
    </div>
  );
}
