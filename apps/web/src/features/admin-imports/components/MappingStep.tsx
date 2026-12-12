import {
  IMPORT_ENRICH_MATCH_FIELDS,
  IMPORT_FIELD_LABELS,
  IMPORT_REQUIRED_FIELDS,
  IMPORT_TARGET_FIELDS,
  normalizeKey,
  type AuthorizationValue,
  type Import,
  type ImportMode,
  type ImportTargetField,
  type TicketOrigin,
} from '@credenciador/shared';
import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  ConfirmDialog,
  Field,
  Input,
  InlineAlert,
  SegmentedControl,
  Select,
  Switch,
  notify,
} from '@/design-system';
import { isApiError } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { useCancelImport, useSetMapping, useUploadImport } from '../queries';
import { recallUpload, rememberUpload } from '../upload';

const NONE = '__none__';
type Selection = Record<ImportTargetField, string>;

/** Campos que só fazem sentido na base de ingressos (Eduzz). */
const TICKETS_ONLY: readonly ImportTargetField[] = ['externalTicketId', 'externalQrId', 'orderId', 'authorization'];

const FIELD_HINTS: Partial<Record<ImportTargetField, string>> = {
  document: 'Obrigatório na base de ingressos. CPF ou CNPJ, com ou sem pontuação.',
  origin: 'Venda ou cortesia. Sem esta coluna vale a origem padrão abaixo.',
  companyDocument: 'CNPJ da empresa do participante (não é o documento dele).',
  authorization: 'Ex.: Pago, Aprovado, Cancelado, Reembolsado. Sem esta coluna, todos os ingressos ficam autorizados.',
  externalTicketId: 'Identifica cada ingresso na origem; permite reimportar sem duplicar.',
  orderId: 'Usado para diferenciar ingressos do mesmo CPF/CNPJ quando não há identificador do ingresso.',
};

function initialSelection(imp: Import): Selection {
  const source = imp.mapping ?? imp.suggestedMapping;
  const record = source as Record<string, number | null | undefined>;
  return Object.fromEntries(
    IMPORT_TARGET_FIELDS.map((field) => {
      const value = record[field];
      return [field, typeof value === 'number' ? String(value) : NONE];
    }),
  ) as Selection;
}

/** Passo 2: mapeamento das colunas, classificação da situação e opções; "Analisar" grava e simula. */
export function MappingStep({ imp, onAnalyzed }: { imp: Import; onAnalyzed: () => void }) {
  const navigate = useNavigate();
  const setMapping = useSetMapping(imp.id);
  const cancel = useCancelImport(imp.id);
  const reupload = useUploadImport();
  const [selection, setSelection] = useState<Selection>(() => initialSelection(imp));
  const [touched, setTouched] = useState<Set<ImportTargetField>>(new Set());
  const [mode, setMode] = useState<ImportMode>(imp.options?.mode ?? imp.mode);
  const [source, setSource] = useState<'SPREADSHEET' | 'EDUZZ'>(
    (imp.options?.source ?? imp.source) === 'EDUZZ' ? 'EDUZZ' : 'SPREADSHEET',
  );
  const [defaultOrigin, setDefaultOrigin] = useState<TicketOrigin>(imp.options?.defaultOrigin ?? 'SALE');
  const [createMissing, setCreateMissing] = useState(imp.options?.createMissing ?? false);
  const [defaultCategory, setDefaultCategory] = useState(imp.options?.defaultCategory ?? '');
  const [updateExisting, setUpdateExisting] = useState(imp.options?.updateExisting ?? true);
  const [allowHolderChange, setAllowHolderChange] = useState(imp.options?.allowHolderChange ?? false);
  const [hasHeader, setHasHeader] = useState(imp.options ? imp.options.headerRow !== null : true);
  const [confirmCancel, setConfirmCancel] = useState(false);

  const authColumn = mode !== 'ENRICH' && selection.authorization !== NONE ? imp.columns[Number(selection.authorization)] : undefined;
  const [classes, setClasses] = useState<Record<string, AuthorizationValue | ''>>(() => {
    const saved = imp.options?.authorizationValues ?? {};
    const initial: Record<string, AuthorizationValue | ''> = {};
    for (const column of imp.columns) {
      for (const item of column.distinctValues ?? []) {
        const key = normalizeKey(item.value);
        initial[key] = saved[key] ?? item.suggestion ?? '';
      }
    }
    return initial;
  });

  const columnOptions = useMemo(
    () => [
      { value: NONE, label: 'Não usar' },
      ...imp.columns.map((column) => ({
        value: String(column.index),
        label: `${column.header}${column.samples.length ? ` (ex.: ${column.samples.slice(0, 2).join(', ').slice(0, 40)})` : ''}`,
      })),
    ],
    [imp.columns],
  );

  // Uma coluna só pode alimentar um campo.
  const duplicates = useMemo(() => {
    const seen = new Map<string, ImportTargetField>();
    const dup = new Set<ImportTargetField>();
    for (const field of IMPORT_TARGET_FIELDS) {
      const value = selection[field];
      if (value === NONE) continue;
      if (seen.has(value)) dup.add(field);
      else seen.set(value, field);
    }
    return dup;
  }, [selection]);

  const enrich = mode === 'ENRICH';
  const visibleFields = IMPORT_TARGET_FIELDS.filter((field) => !(enrich && TICKETS_ONLY.includes(field)));
  const missingRequired = enrich
    ? IMPORT_ENRICH_MATCH_FIELDS.every((field) => selection[field] === NONE)
    : IMPORT_REQUIRED_FIELDS.some((field) => selection[field] === NONE);
  const unclassified = authColumn?.distinctValues?.filter((item) => !classes[normalizeKey(item.value)]).length ?? 0;
  const previous = imp.duplicateOfImportId;

  const change = (field: ImportTargetField, value: string) => {
    setSelection((current) => ({ ...current, [field]: value }));
    setTouched((current) => new Set(current).add(field));
  };

  const analyze = () => {
    const mapping: Record<string, number | null> = {};
    for (const field of IMPORT_TARGET_FIELDS) {
      mapping[field] = selection[field] === NONE || (enrich && TICKETS_ONLY.includes(field)) ? null : Number(selection[field]);
    }
    const authorizationValues: Record<string, AuthorizationValue> = {};
    if (authColumn?.distinctValues) {
      for (const item of authColumn.distinctValues) {
        const value = classes[normalizeKey(item.value)];
        if (value) authorizationValues[normalizeKey(item.value)] = value;
      }
    }
    setMapping.mutate(
      {
        mapping,
        options: {
          mode,
          source: enrich ? 'TYPEFORM' : source,
          defaultOrigin,
          createMissing: enrich && createMissing,
          defaultCategory: defaultCategory.trim() === '' ? null : defaultCategory.trim(),
          authorizationValues,
          updateExisting,
          allowHolderChange: updateExisting && allowHolderChange,
          headerRow: hasHeader ? 1 : null,
        },
      },
      {
        onSuccess: onAnalyzed,
        onError: (error) => notify.error('Não foi possível analisar a planilha', isApiError(error) ? error.message : undefined),
      },
    );
  };

  const remembered = recallUpload(imp.id);
  const changeSheet = (sheetName: string) => {
    if (!remembered) return;
    reupload.mutate(
      { file: remembered, sheetName },
      {
        onSuccess: (next) => {
          rememberUpload(next.id, remembered);
          // A importação anterior (outra aba) não serve mais: é cancelada para não ficar pendente.
          void cancel.mutateAsync().catch(() => undefined);
          void navigate(`/painel/importacoes/${next.id}`, { replace: true });
        },
        onError: (error) => notify.error('Não foi possível trocar de aba', isApiError(error) ? error.message : undefined),
      },
    );
  };

  return (
    <div className="flex flex-col gap-4">
      {previous ? (
        <InlineAlert tone="warning" title="Este arquivo já foi enviado antes">
          Uma importação com exatamente o mesmo arquivo já existe neste evento.{' '}
          <Link to={`/painel/importacoes/${previous}`} className="underline">
            Ver importação anterior
          </Link>
          . Reimportar não duplica ingressos: o que já está cadastrado aparece como “sem alteração”.
        </InlineAlert>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>{imp.fileName}</CardTitle>
          <CardDescription>
            {imp.totalRows.toLocaleString('pt-BR')} linhas · {imp.columns.length} colunas · enviado em {formatDateTime(imp.createdAt)}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {imp.sheetNames.length > 1 ? (
            <Field
              label="Aba da planilha"
              hint={remembered ? 'Ao trocar de aba, o arquivo é lido de novo.' : 'Para trocar de aba, envie o arquivo novamente.'}
            >
              <Select
                value={imp.sheetName ?? undefined}
                onValueChange={changeSheet}
                disabled={!remembered || reupload.isPending}
                options={imp.sheetNames.map((name) => ({ value: name, label: name }))}
              />
            </Field>
          ) : null}
          <Switch checked={hasHeader} onCheckedChange={setHasHeader} label="A primeira linha da planilha é o cabeçalho" />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Tipo de planilha</CardTitle>
          <CardDescription>
            {enrich
              ? 'Dados complementares (Typeform): completam participantes que já estão na base, cruzando por CPF, depois e-mail, depois nome.'
              : 'Base de ingressos (Eduzz): cria participantes e ingressos. Reimportar não duplica.'}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <SegmentedControl
            aria-label="Tipo de planilha"
            value={mode}
            onChange={setMode}
            options={[
              { value: 'TICKETS', label: 'Ingressos (Eduzz)' },
              { value: 'ENRICH', label: 'Complementar (Typeform)' },
            ]}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Colunas da planilha</CardTitle>
          <CardDescription>
            {enrich
              ? 'Indique qual coluna alimenta cada informação. Escolha ao menos CPF, e-mail ou nome para cruzar com a base.'
              : 'Indique qual coluna alimenta cada informação. Só o CPF/CNPJ é obrigatório.'}
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-2">
          {visibleFields.map((field) => {
            const auto =
              !touched.has(field) && imp.suggestedMapping[field] !== null && selection[field] === String(imp.suggestedMapping[field]);
            return (
              <Field
                key={field}
                label={IMPORT_FIELD_LABELS[field]}
                required={!enrich && IMPORT_REQUIRED_FIELDS.includes(field)}
                hint={
                  <span className="flex flex-wrap items-center gap-2">
                    {auto ? <Badge tone="info">detectado automaticamente</Badge> : null}
                    {FIELD_HINTS[field]}
                  </span>
                }
                error={duplicates.has(field) ? 'Esta coluna já está em uso em outro campo.' : undefined}
              >
                <Select value={selection[field]} onValueChange={(value) => change(field, value)} options={columnOptions} />
              </Field>
            );
          })}
        </CardContent>
      </Card>

      {authColumn ? (
        <Card>
          <CardHeader>
            <CardTitle>Situação de autorização</CardTitle>
            <CardDescription>
              Classifique cada valor da coluna “{authColumn.header}”: ingressos não autorizados entram bloqueados.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            {authColumn.distinctValues === null ? (
              <InlineAlert tone="warning" title="Muitos valores diferentes">
                Esta coluna tem valores demais para classificar. Escolha a coluna de situação correta ou desfaça esta seleção.
              </InlineAlert>
            ) : (
              <>
                <ul className="divide-y divide-line" aria-label="Valores da situação">
                  {authColumn.distinctValues.map((item) => {
                    const key = normalizeKey(item.value);
                    return (
                      <li key={key} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
                        <span className="text-body text-fg">
                          <span className="font-medium">{item.value}</span>{' '}
                          <span className="text-caption text-fg-muted">({item.count.toLocaleString('pt-BR')} linhas)</span>
                        </span>
                        <Select
                          aria-label={`Classificar “${item.value}”`}
                          className="sm:w-56"
                          value={classes[key] ?? ''}
                          placeholder="Escolha…"
                          onValueChange={(value) => setClasses((current) => ({ ...current, [key]: value as AuthorizationValue }))}
                          options={[
                            { value: 'AUTHORIZED', label: 'Autorizado' },
                            { value: 'REVOKED', label: 'Não autorizado' },
                          ]}
                        />
                      </li>
                    );
                  })}
                </ul>
                {unclassified > 0 ? (
                  <InlineAlert tone="warning">
                    {unclassified} valor(es) sem classificação: as linhas com eles serão marcadas como inválidas.
                  </InlineAlert>
                ) : null}
              </>
            )}
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Opções</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {enrich ? null : (
            <Field label="Origem dos ingressos">
              <SegmentedControl
                aria-label="Origem dos ingressos"
                value={source}
                onChange={setSource}
                options={[
                  { value: 'SPREADSHEET', label: 'Planilha' },
                  { value: 'EDUZZ', label: 'Eduzz' },
                ]}
              />
            </Field>
          )}
          {!enrich || createMissing ? (
            <Field label="Venda ou cortesia (padrão)" hint="Usada quando a planilha não informa a origem do ingresso.">
              <SegmentedControl
                aria-label="Venda ou cortesia"
                value={defaultOrigin}
                onChange={setDefaultOrigin}
                options={[
                  { value: 'SALE', label: 'Venda' },
                  { value: 'COURTESY', label: 'Cortesia' },
                ]}
              />
            </Field>
          ) : null}
          {enrich ? (
            <Switch
              checked={createMissing}
              onCheckedChange={setCreateMissing}
              label="Criar participante e ingresso quando não houver correspondência (exige CPF na linha)"
            />
          ) : null}
          {!enrich || createMissing ? (
          <Field
            label="Categoria padrão"
            hint={
              selection.category === NONE
                ? 'Usada em todos os ingressos, pois a planilha não tem coluna de categoria.'
                : 'Usada quando a célula de categoria estiver vazia.'
            }
          >
            <Input value={defaultCategory} onChange={(event) => setDefaultCategory(event.target.value)} maxLength={80} />
          </Field>
          ) : null}
          {enrich ? null : (
            <>
              <Switch
                checked={updateExisting}
                onCheckedChange={setUpdateExisting}
                label="Atualizar ingressos já cadastrados (preenche só campos vazios e aplica mudanças de situação)"
              />
              <Switch
                checked={allowHolderChange}
                onCheckedChange={setAllowHolderChange}
                disabled={!updateExisting}
                label="Permitir troca de titular (exige atualizar existentes) quando o mesmo código de ingresso vier com outro CPF/CNPJ"
              />
            </>
          )}
        </CardContent>
      </Card>

      {setMapping.isError ? (
        <InlineAlert tone="danger" title="Não foi possível analisar">
          {isApiError(setMapping.error) ? setMapping.error.message : 'Tente novamente.'}
        </InlineAlert>
      ) : null}
      {missingRequired ? (
        <InlineAlert tone="info">
          {enrich ? 'Escolha ao menos a coluna do CPF, do e-mail ou do nome para continuar.' : 'Escolha a coluna do CPF/CNPJ para continuar.'}
        </InlineAlert>
      ) : null}

      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-between">
        <Button variant="ghost" onClick={() => setConfirmCancel(true)}>
          Cancelar importação
        </Button>
        <Button onClick={analyze} loading={setMapping.isPending} disabled={missingRequired || duplicates.size > 0}>
          Analisar planilha
        </Button>
      </div>

      <ConfirmDialog
        open={confirmCancel}
        onOpenChange={setConfirmCancel}
        title="Cancelar esta importação?"
        description="Nada foi gravado nos cadastros. A planilha enviada será descartada."
        confirmLabel="Cancelar importação"
        cancelLabel="Voltar"
        tone="danger"
        loading={cancel.isPending}
        onConfirm={() =>
          cancel.mutateAsync().then(
            () => setConfirmCancel(false),
            (error: unknown) => {
              notify.error('Não foi possível cancelar', isApiError(error) ? error.message : undefined);
            },
          )
        }
      />
    </div>
  );
}
