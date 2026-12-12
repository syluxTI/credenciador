import { formatWhatsapp, type ContractData, type ContractDataDocuments, type ContractSigner } from '@credenciador/shared';
import { Copy } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { Button, InlineAlert, Skeleton, notify } from '@/design-system';
import { useSession } from '@/features/auth/session';
import { useContractData, useRevealContractDocuments } from '@/features/contracts/queries';
import { isApiError } from '@/lib/api';

const REVEAL_MS = 30_000;

/** Campo vazio (envio antigo ou incompleto) aparece como "Não informado". */
const orNotInformed = (value: string | null | undefined): string => (value && value.trim() ? value : 'não informado');

/** CEP com traço (01001-000). */
const formatZip = (value: string): string => (/^\d{8}$/.test(value) ? `${value.slice(0, 5)}-${value.slice(5)}` : value);

function Line({ label, children }: { label: string; children: ReactNode }) {
  const empty = children === null || children === undefined || (typeof children === 'string' && children.trim() === '');
  return (
    <div className="flex items-start justify-between gap-3 border-b border-line py-2 last:border-b-0">
      <dt className="shrink-0 text-label text-fg-muted">{label}</dt>
      <dd className="min-w-0 break-words text-right text-label font-semibold text-fg">
        {empty ? <span className="font-normal text-fg-muted">Não informado</span> : children}
      </dd>
    </div>
  );
}

function SignerLines({ signer, document }: { signer: ContractSigner; document: string | null | undefined }) {
  return (
    <>
      <Line label="Nome">{signer.fullName}</Line>
      <Line label="CPF">
        {(document ?? signer.documentMasked) ? <span data-testid="signer-document">{document ?? signer.documentMasked}</span> : null}
      </Line>
      <Line label="Cargo">{signer.jobTitle}</Line>
      <Line label="E-mail">{signer.email}</Line>
      <Line label="Telefone">{formatWhatsapp(signer.phone)}</Line>
    </>
  );
}

function addressText(address: ContractData['company']['address']): string {
  const street = [address.street, address.number].filter(Boolean).join(', ');
  const complement = address.complement ? ` - ${address.complement}` : '';
  const city = [address.city, address.state].filter(Boolean).join('/');
  const parts = [`${street}${complement}`, address.district, city, address.zipCode ? `CEP ${formatZip(address.zipCode)}` : '']
    .map((part) => part.trim())
    .filter(Boolean);
  return parts.join(', ');
}

function signerText(title: string, signer: ContractSigner, document: string | null | undefined): string[] {
  return [
    title,
    `Nome: ${orNotInformed(signer.fullName)}`,
    `CPF: ${document ?? signer.documentMasked ?? 'não informado'}`,
    `Cargo: ${orNotInformed(signer.jobTitle)}`,
    `E-mail: ${orNotInformed(signer.email)}`,
    `Telefone: ${orNotInformed(formatWhatsapp(signer.phone))}`,
  ];
}

/** Texto organizado dos dados do contrato (documentos mascarados, ou completos quando revelados). */
function contractDataText(data: ContractData, docs: ContractDataDocuments | null): string {
  const lines = [
    `Pedido ${data.orderNumber}`,
    '',
    'EMPRESA',
    `Razão social: ${orNotInformed(data.company.legalName)}`,
    `CNPJ: ${orNotInformed(docs?.companyDocument ?? data.company.documentMasked)}`,
    `Endereço: ${orNotInformed(addressText(data.company.address))}`,
    '',
    ...signerText('QUEM ASSINA', data.representative, docs?.representativeDocument),
  ];
  if (data.partner) lines.push('', ...signerText('SÓCIO', data.partner, docs?.partnerDocument));
  if (data.includesSecondSeat) lines.push('', 'Segunda cadeira: sim');
  return lines.join('\n');
}

/** Dados do contrato enviados no formulário (pedido com formulário preenchido). Documentos completos só para ADMIN, sob toque. */
export function ContractDataSection({ orderId }: { orderId: string }) {
  const { roles } = useSession();
  const isAdmin = roles.includes('ADMIN');
  const query = useContractData(orderId);
  const reveal = useRevealContractDocuments(orderId);
  const [revealed, setRevealed] = useState<ContractDataDocuments | null>(null);

  // Os documentos completos somem sozinhos e nunca ficam guardados além da tela.
  useEffect(() => {
    if (!revealed) return;
    const timer = setTimeout(() => setRevealed(null), REVEAL_MS);
    return () => clearTimeout(timer);
  }, [revealed]);

  if (query.isPending) return <Skeleton className="h-40 w-full rounded-xl" aria-label="Carregando os dados do contrato" />;
  if (query.isError) {
    if (isApiError(query.error) && query.error.status === 404) return null;
    return (
      <InlineAlert tone="danger" title="Não foi possível carregar os dados do contrato">
        <Button size="sm" variant="secondary" onClick={() => void query.refetch()}>
          Tentar de novo
        </Button>
      </InlineAlert>
    );
  }
  const data = query.data;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(contractDataText(data, revealed));
      notify.success('Dados do contrato copiados');
    } catch {
      notify.error('Não foi possível copiar', 'Selecione o texto e copie manualmente.');
    }
  };
  const showDocuments = () =>
    reveal.mutate(undefined, {
      onSuccess: setRevealed,
      onError: () => notify.error('Não foi possível mostrar os documentos agora.'),
    });

  return (
    <section aria-label="Dados do contrato" className="flex flex-col gap-3 rounded-xl border border-line bg-surface p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-title text-fg">Dados do contrato</h2>
        <div className="flex flex-wrap gap-2">
          {isAdmin ? (
            revealed ? (
              <Button size="sm" variant="ghost" onClick={() => setRevealed(null)}>
                Ocultar documentos
              </Button>
            ) : (
              <Button size="sm" variant="secondary" loading={reveal.isPending} onClick={showDocuments}>
                Mostrar documentos
              </Button>
            )
          ) : null}
          <Button size="sm" variant="secondary" leftIcon={<Copy />} onClick={() => void copy()}>
            Copiar dados
          </Button>
        </div>
      </div>

      <dl aria-label="Empresa" className="flex flex-col">
        <Line label="Razão social">{data.company.legalName}</Line>
        <Line label="CNPJ">
          {(revealed?.companyDocument ?? data.company.documentMasked) ? (
            <span data-testid="company-document">{revealed?.companyDocument ?? data.company.documentMasked}</span>
          ) : null}
        </Line>
        <Line label="Endereço">{addressText(data.company.address)}</Line>
      </dl>

      <h3 className="text-label font-bold text-fg">Quem assina</h3>
      <dl aria-label="Quem assina" className="flex flex-col">
        <SignerLines signer={data.representative} document={revealed?.representativeDocument} />
      </dl>

      {data.partner ? (
        <>
          <h3 className="text-label font-bold text-fg">Sócio</h3>
          <dl aria-label="Sócio" className="flex flex-col">
            <SignerLines signer={data.partner} document={revealed?.partnerDocument} />
          </dl>
        </>
      ) : null}

      {data.includesSecondSeat ? <p className="text-label font-semibold text-fg">Segunda cadeira incluída</p> : null}

      {revealed ? (
        <InlineAlert tone="info">Os documentos completos somem sozinhos em 30 segundos. Cada consulta fica registrada.</InlineAlert>
      ) : null}
    </section>
  );
}
