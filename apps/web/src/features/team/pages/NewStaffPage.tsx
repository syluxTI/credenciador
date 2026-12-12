import { USER_BATCH_COLUMNS, USER_BATCH_MAX_ROWS, type BatchCreateUsersResponse, type InviteLink } from '@credenciador/shared';
import { useState } from 'react';
import { Link } from 'react-router';
import { Button, FileDropzone, InlineAlert, PageHeader, SegmentedControl, notify } from '@/design-system';
import { isApiError } from '@/lib/api';
import { InviteSheet } from '../components/InviteSheet';
import { StaffForm } from '../components/StaffForm';
import { EMPTY_STAFF_FORM } from '../form-values';
import { useBatchCreate, useCreateUser } from '../queries';

type Mode = 'single' | 'batch';

export default function NewStaffPage() {
  const [mode, setMode] = useState<Mode>('single');
  return (
    <div className="flex max-w-xl flex-col gap-6">
      <PageHeader title="Cadastrar equipe" back="/painel/equipe" description="Depois do cadastro, o convite sai pelo WhatsApp, um a um." />
      <SegmentedControl
        value={mode}
        onChange={setMode}
        aria-label="Forma de cadastro"
        options={[
          { value: 'single', label: 'Um a um' },
          { value: 'batch', label: 'Em lote (planilha)' },
        ]}
      />
      {mode === 'single' ? <SingleForm /> : <BatchForm />}
    </div>
  );
}

function SingleForm() {
  const create = useCreateUser();
  const [formKey, setFormKey] = useState(0);
  const [created, setCreated] = useState<{ name: string; invite: InviteLink } | null>(null);
  return (
    <>
      <StaffForm
        key={formKey}
        initial={EMPTY_STAFF_FORM}
        submitLabel="Cadastrar e gerar convite"
        pending={create.isPending}
        error={create.error}
        onSubmit={(body) =>
          create.mutate(body, {
            onSuccess: (res) => {
              setCreated({ name: res.user.displayName, invite: res.invite });
              notify.success('Pessoa cadastrada');
            },
          })
        }
      />
      <InviteSheet
        open={created !== null}
        onOpenChange={(open) => {
          if (!open) {
            setCreated(null);
            setFormKey((k) => k + 1);
            create.reset();
          }
        }}
        personName={created?.name ?? ''}
        invite={created?.invite ?? null}
      />
    </>
  );
}

function BatchForm() {
  const batch = useBatchCreate();
  const [result, setResult] = useState<BatchCreateUsersResponse | null>(null);
  const send = (file: File) =>
    batch.mutate(file, {
      onSuccess: (res) => {
        setResult(res);
        notify.success(`${res.created} ${res.created === 1 ? 'pessoa cadastrada' : 'pessoas cadastradas'}`);
      },
    });
  return (
    <div className="flex flex-col gap-4">
      <InlineAlert tone="info" title="Colunas da planilha">
        {USER_BATCH_COLUMNS.join(', ')}. Perfis separados por vírgula (ex.: vendedor, caixa). Até {USER_BATCH_MAX_ROWS} linhas. Quem já existe (mesmo CPF) é
        ignorado.
      </InlineAlert>
      <FileDropzone accept=".csv,.xlsx" maxSizeBytes={2 * 1024 * 1024} onFile={send} disabled={batch.isPending} hint="CSV ou XLSX com cabeçalho na primeira linha." />
      {batch.isPending ? <p role="status" className="text-body text-fg-muted">Cadastrando...</p> : null}
      {batch.isError ? (
        <InlineAlert tone="danger">{isApiError(batch.error) ? batch.error.message : 'Não foi possível ler a planilha.'}</InlineAlert>
      ) : null}
      {result ? (
        <div className="flex flex-col gap-3" aria-live="polite">
          <InlineAlert tone={result.errors.length > 0 ? 'warning' : 'success'} title="Resultado do lote">
            {result.created} cadastrados · {result.skipped} já existiam · {result.errors.length} com erro.
          </InlineAlert>
          {result.errors.length > 0 ? (
            <ul className="flex flex-col text-label text-fg-muted">
              {result.errors.map((e) => (
                <li key={e.rowNumber} className="border-t border-line py-2">
                  Linha {e.rowNumber}: {e.message}
                </li>
              ))}
            </ul>
          ) : null}
          <p className="text-label text-fg-muted">As pessoas cadastradas ficam como convidadas. Gere o convite de cada uma na lista da equipe.</p>
          <Button variant="primary" asChild>
            <Link to="/painel/equipe">Ver a equipe</Link>
          </Button>
        </div>
      ) : null}
    </div>
  );
}
