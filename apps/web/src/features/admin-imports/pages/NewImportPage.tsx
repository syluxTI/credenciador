import { useNavigate } from 'react-router';
import { PageHeader } from '@/design-system';
import { ImportStepper } from '../components/ImportSteps';
import { UploadStep } from '../components/UploadStep';

/** Nova importação: passo "Arquivo". Depois do envio, o assistente continua na página da importação. */
export default function NewImportPage() {
  const navigate = useNavigate();
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Nova importação"
        description="Importe a lista de ingressos autorizados a partir de uma planilha."
        back="/painel/importacoes"
      />
      <ImportStepper current={0} />
      <UploadStep onUploaded={(imp) => void navigate(`/painel/importacoes/${imp.id}`)} />
    </div>
  );
}
