import {
  BRAZIL_STATES,
  PAYMENT_CONDITION_LABELS,
  contractFormAnswersSchema,
  formatBRL,
  formatPercentBps,
  formatWhatsapp,
  isValidCnpj,
  normalizeDocument,
  partnerSurchargeCents,
  type ContractFormAnswers,
  type ContractFormInput,
  type OrderFormPrefill,
  type OrderFormSubmitResponse,
} from '@credenciador/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { MapPin } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useForm, type Resolver } from 'react-hook-form';
import {
  BrandLogo,
  Button,
  Checkbox,
  DocumentInput,
  ErrorState,
  Field,
  IconCheck,
  InlineAlert,
  Input,
  SegmentedControl,
  Select,
  Skeleton,
  Switch,
} from '@/design-system';
import { ProductLogoMark } from '@/features/catalog/components/ProductMark';
import { isApiError } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { applyTheme, readStoredTheme, setThemePreference } from '@/lib/theme';
import { inspectOrderForm, lookupOrderForm, readFormToken, submitOrderForm, type LookupKind } from '../queries';

const INVALID_LINK = 'Link inválido. Peça um novo link ao seu consultor.';

type Load =
  | { kind: 'loading' }
  | { kind: 'invalid'; message: string }
  | { kind: 'error' }
  | { kind: 'ready'; data: OrderFormPrefill };

function maskZip(value: string): string {
  const digits = value.replace(/\D/g, '').slice(0, 8);
  return digits.length > 5 ? `${digits.slice(0, 5)}-${digits.slice(5)}` : digits;
}

function initialValues(data: OrderFormPrefill): ContractFormInput {
  const { company, representative, partner } = data.prefill;
  const address = company.address;
  return {
    company: {
      document: company.document ?? '',
      legalName: company.legalName ?? '',
      address: {
        zipCode: address?.zipCode ? maskZip(address.zipCode) : '',
        street: address?.street ?? '',
        number: address?.number ?? '',
        complement: address?.complement ?? '',
        district: address?.district ?? '',
        city: address?.city ?? '',
        state: (address?.state ?? '') as never,
      },
    },
    representative: {
      fullName: representative.fullName ?? '',
      document: '',
      jobTitle: representative.jobTitle ?? '',
      email: representative.email ?? '',
      phone: representative.phone ? formatWhatsapp(representative.phone) : '',
    },
    includesPartner: data.includesPartner,
    partner: {
      fullName: partner?.fullName ?? '',
      document: '',
      jobTitle: partner?.jobTitle ?? '',
      email: partner?.email ?? '',
      phone: partner?.phone ? formatWhatsapp(partner.phone) : '',
    },
    acceptsTerms: false as never,
  };
}

/** Tema da página do cliente: claro por padrão (sem preferência salva), com opção de escuro. Restaura ao sair. */
function usePublicTheme() {
  const [dark, setDark] = useState(() => readStoredTheme() === 'dark');
  useEffect(() => {
    applyTheme(dark ? 'dark' : 'light');
    return () => applyTheme(readStoredTheme());
  }, [dark]);
  return {
    dark,
    toggle: (next: boolean) => {
      setDark(next);
      // O cliente que escolhe o escuro mantém a escolha; o claro é o padrão e não precisa ser guardado.
      setThemePreference(next ? 'dark' : 'light');
    },
  };
}

/** Formulário público de fechamento: sem login, chega preenchido; o cliente confere e completa. Token no fragmento. */
export default function OrderFormPage() {
  const [token] = useState(() => readFormToken(window.location.hash));
  const [load, setLoad] = useState<Load>(token ? { kind: 'loading' } : { kind: 'invalid', message: INVALID_LINK });
  const [attempt, setAttempt] = useState(0);
  const [done, setDone] = useState<OrderFormSubmitResponse | null>(null);
  const theme = usePublicTheme();

  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    inspectOrderForm(token, controller.signal)
      .then((data) => setLoad({ kind: 'ready', data }))
      .catch((caught: unknown) => {
        if (controller.signal.aborted) return;
        if (isApiError(caught) && !caught.isNetwork && caught.status < 500 && caught.status !== 429) {
          setLoad({ kind: 'invalid', message: caught.message });
        } else {
          setLoad({ kind: 'error' });
        }
      });
    return () => controller.abort();
  }, [token, attempt]);

  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-5 px-4 py-8">
      <div className="flex items-center justify-between gap-3">
        <BrandLogo brand="brl" height={24} />
        {load.kind === 'ready' ? <span className="text-label text-fg-muted">Pedido {load.data.orderNumber}</span> : null}
      </div>

      {load.kind === 'loading' ? (
        <div className="flex flex-col gap-3" aria-busy="true" aria-label="Carregando o formulário">
          <Skeleton className="h-8 w-2/3" />
          <Skeleton className="h-32 w-full rounded-lg" />
          <Skeleton className="h-64 w-full rounded-lg" />
        </div>
      ) : load.kind === 'invalid' ? (
        <InlineAlert tone="danger" title="Link indisponível">
          {load.message}
        </InlineAlert>
      ) : load.kind === 'error' ? (
        <ErrorState
          title="Não foi possível abrir o formulário"
          onRetry={() => {
            setLoad({ kind: 'loading' });
            setAttempt((n) => n + 1);
          }}
        />
      ) : done ? (
        <ReceivedScreen data={load.data} result={done} />
      ) : token ? (
        <ClosingForm
          token={token}
          data={load.data}
          onDone={setDone}
          onInvalid={(message) => setLoad({ kind: 'invalid', message })}
        />
      ) : null}

      <footer className="flex flex-col items-center gap-3 pt-2 text-center">
        <p className="text-caption text-fg-subtle">
          BRL Desenvolvimento e Treinamento Ltda · CNPJ 42.325.592/0001-61
          <br />
          Seus dados são usados apenas para emitir o contrato.
        </p>
        <Switch label="Tema escuro" checked={theme.dark} onCheckedChange={theme.toggle} />
      </footer>
    </div>
  );
}

// ── Dados recebidos (tela 23) ───────────────────────────────────────────────

function ReceivedScreen({ data, result }: { data: OrderFormPrefill; result: OrderFormSubmitResponse }) {
  const first = (data.prefill.representative.fullName ?? '').split(' ')[0] ?? '';
  const product = data.items.map((item) => item.productName).join(' + ');
  const condition = data.items[0] ? PAYMENT_CONDITION_LABELS[data.items[0].condition] : '';
  const signers = result.includesPartner ? 'no seu e-mail e no do seu sócio para os dois assinarem' : 'no seu e-mail para você assinar';
  return (
    <section className="flex flex-col gap-5" role="status">
      <span className="grid size-16 place-items-center rounded-full bg-success-soft text-success-text">
        <IconCheck size={32} />
      </span>
      <h1 className="text-h1 text-fg">{first ? `Dados recebidos, ${first}!` : 'Dados recebidos!'}</h1>
      <p className="text-body-lg text-fg-muted">
        {result.paid
          ? `Pagamento confirmado. O contrato chega ${signers}.`
          : `Agora é só concluir o pagamento. Depois disso, o contrato chega ${signers}.`}
      </p>
      <div className="flex flex-col gap-3 rounded-xl border border-line bg-surface p-4">
        <div className="flex justify-between gap-3 text-body">
          <span className="text-fg-muted">
            {product}
            {result.includesPartner ? ' + sócio' : ''}
          </span>
          <span className="text-fg">{condition}</span>
        </div>
        <div className="flex items-baseline justify-between gap-3">
          <span className="text-body text-fg-muted">Total</span>
          <span className="text-h1 tabular-nums text-fg" style={{ fontWeight: 800 }}>
            {formatBRL(result.totalCents)}
          </span>
        </div>
      </div>
      {result.paid ? (
        <InlineAlert tone="success" title="Pagamento confirmado">
          Não precisa fazer mais nada por aqui.
        </InlineAlert>
      ) : result.paymentOptions.includes('CASHIER') ? (
        <>
          <h2 className="text-overline text-fg">PRÓXIMO PASSO</h2>
          <div className="flex items-start gap-3 rounded-xl border border-line bg-surface p-4">
            <MapPin aria-hidden className="mt-1 size-6 shrink-0 text-fg" />
            <div className="flex flex-col gap-0.5">
              <p className="text-title text-fg">Pagar no caixa do evento</p>
              <p className="text-body text-fg-muted">Informe o pedido {result.orderNumber}. Seus dados já estarão lá.</p>
            </div>
          </div>
        </>
      ) : null}
      {data.sellerDisplayName ? (
        <p className="text-center text-caption text-fg-muted">
          Dúvidas? Fale com {data.sellerDisplayName.replace(/\.$/, '')}.
        </p>
      ) : null}
      <p className="text-center text-caption text-fg-subtle">Enviado em {formatDateTime(result.submittedAt)}</p>
    </section>
  );
}

// ── Formulário (tela 22) ────────────────────────────────────────────────────

function ClosingForm({
  token,
  data,
  onDone,
  onInvalid,
}: {
  token: string;
  data: OrderFormPrefill;
  onDone: (result: OrderFormSubmitResponse) => void;
  onInvalid: (message: string) => void;
}) {
  const { representative, partner: partnerPrefill, company } = data.prefill;

  // O CPF só pode ficar em branco quando a base já tem o de quem assina.
  const schema = useMemo(
    () =>
      contractFormAnswersSchema.superRefine((answers, ctx) => {
        if (!answers.representative.document && !representative.hasDocumentOnFile) {
          ctx.addIssue({ code: 'custom', path: ['representative', 'document'], message: 'Informe o CPF' });
        }
        if (answers.includesPartner && answers.partner && !answers.partner.document && !partnerPrefill?.hasDocumentOnFile) {
          ctx.addIssue({ code: 'custom', path: ['partner', 'document'], message: 'Informe o CPF do sócio' });
        }
      }),
    [representative.hasDocumentOnFile, partnerPrefill?.hasDocumentOnFile],
  );

  // Sem sócio, os campos do sócio não entram na validação nem no envio.
  const resolver: Resolver<ContractFormInput, unknown, ContractFormAnswers> = (values, context, options) =>
    (zodResolver(schema) as unknown as Resolver<ContractFormInput, unknown, ContractFormAnswers>)(
      { ...values, partner: values.includesPartner ? values.partner : null },
      context,
      options,
    );

  const form = useForm<ContractFormInput, unknown, ContractFormAnswers>({
    resolver,
    defaultValues: initialValues(data),
  });
  const { register, handleSubmit, setValue, setError, watch, formState } = form;
  const errors = formState.errors;

  const includesPartner = watch('includesPartner');
  const cnpj = String(watch('company.document') ?? '');
  const zip = String(watch('company.address.zipCode') ?? '');
  const repDocument = String(watch('representative.document') ?? '');
  const partnerDocument = String(watch('partner.document') ?? '');
  const stateValue = String(watch('company.address.state') ?? '');
  const accepted = watch('acceptsTerms');

  const [notice, setNotice] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const fill = (path: Parameters<typeof setValue>[0], value: string | null | undefined) => {
    if (value) setValue(path, value as never, { shouldDirty: true });
  };

  // Consulta o CNPJ ao completar um CNPJ válido (e, ao abrir, se faltar razão social ou endereço).
  const lastCnpj = useRef<string | null>(company.legalName && company.address ? normalizeDocument(company.document ?? '') : null);
  const lastZip = useRef<string | null>(company.address ? company.address.zipCode.replace(/\D/g, '') : null);
  useEffect(() => {
    const digits = normalizeDocument(cnpj);
    if (!isValidCnpj(digits) || lastCnpj.current === digits) return;
    lastCnpj.current = digits;
    const controller = new AbortController();
    lookupOrderForm(token, 'CNPJ', digits, controller.signal)
      .then((result) => {
        if (result.kind !== 'CNPJ') return;
        setNotice(null);
        fill('company.legalName', result.company.legalName);
        const address = result.company.address;
        if (address) {
          if (address.zipCode) {
            lastZip.current = address.zipCode.replace(/\D/g, '');
            fill('company.address.zipCode', maskZip(address.zipCode));
          }
          fill('company.address.street', address.street);
          fill('company.address.number', address.number);
          fill('company.address.complement', address.complement);
          fill('company.address.district', address.district);
          fill('company.address.city', address.city);
          fill('company.address.state', address.state);
        }
      })
      .catch((caught: unknown) => {
        if (controller.signal.aborted) return;
        setNotice(lookupNotice('CNPJ', caught));
      });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cnpj, token]);

  useEffect(() => {
    const digits = zip.replace(/\D/g, '');
    if (digits.length !== 8 || lastZip.current === digits) return;
    lastZip.current = digits;
    const controller = new AbortController();
    lookupOrderForm(token, 'CEP', digits, controller.signal)
      .then((result) => {
        if (result.kind !== 'CEP') return;
        setNotice(null);
        const address = result.address;
        fill('company.address.street', address.street);
        fill('company.address.district', address.district);
        fill('company.address.city', address.city);
        fill('company.address.state', address.state);
      })
      .catch((caught: unknown) => {
        if (controller.signal.aborted) return;
        setNotice(lookupNotice('CEP', caught));
      });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zip, token]);

  const onSubmit = handleSubmit(
    async (answers) => {
      setSubmitError(null);
      try {
        onDone(await submitOrderForm(token, answers));
      } catch (caught) {
        if (isApiError(caught) && caught.status === 410) {
          onInvalid(caught.message);
          return;
        }
        if (isApiError(caught) && caught.details?.length) {
          let unmatched = false;
          for (const detail of caught.details) {
            const path = detail.path.replace(/^answers\./, '');
            if (isFieldPath(path)) setError(path as never, { type: 'server', message: detail.message });
            else unmatched = true;
          }
          setSubmitError(unmatched ? caught.message : 'Confira os campos destacados.');
          return;
        }
        setSubmitError(
          isApiError(caught) && caught.message ? caught.message : 'Não foi possível enviar agora. Tente novamente em instantes.',
        );
      }
    },
    () => setSubmitError('Confira os campos destacados.'),
  );

  const total = includesPartner ? data.totalWithPartnerCents : data.totalWithoutPartnerCents;
  const first = (representative.fullName ?? '').split(' ')[0] ?? '';
  const err = (path: string) => fieldMessage(errors, path);

  if (!data.editable) {
    return (
      <>
        <Summary data={data} includesPartner={data.includesPartner} total={data.totalCents} greeting={first} />
        <InlineAlert tone="info" title="Contrato já assinado">
          Os dados não podem mais ser alterados por aqui. Fale com o seu consultor se precisar de ajuda.
        </InlineAlert>
      </>
    );
  }

  return (
    <>
      <Summary data={data} includesPartner={includesPartner} total={total} greeting={first} />

      <form onSubmit={(event) => void onSubmit(event)} className="flex flex-col gap-4" noValidate>
        {data.submittedAt ? (
          <InlineAlert tone="info" title="Você já enviou este formulário">
            Enviar de novo substitui as respostas anteriores.
          </InlineAlert>
        ) : null}
        {notice ? <p role="status" className="text-caption text-fg-muted">{notice}</p> : null}

        <h2 className="text-overline text-fg-muted">1 · EMPRESA CONTRATANTE</h2>
        <Field label="CNPJ" required error={err('company.document')}>
          <DocumentInput
            value={cnpj}
            onChange={(value) => setValue('company.document', value, { shouldDirty: true })}
            placeholder="00.000.000/0000-00"
          />
        </Field>
        <Field label="Razão social" required error={err('company.legalName')}>
          <Input autoComplete="organization" {...register('company.legalName')} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="CEP" required error={err('company.address.zipCode')}>
            <Input
              inputMode="numeric"
              autoComplete="postal-code"
              placeholder="00000-000"
              value={zip}
              onChange={(event) => setValue('company.address.zipCode', maskZip(event.target.value), { shouldDirty: true })}
            />
          </Field>
          <Field label="Número" required error={err('company.address.number')}>
            <Input placeholder="Nº" {...register('company.address.number')} />
          </Field>
        </div>
        <Field label="Rua" required error={err('company.address.street')}>
          <Input autoComplete="address-line1" {...register('company.address.street')} />
        </Field>
        <Field label="Bairro" required error={err('company.address.district')}>
          <Input {...register('company.address.district')} />
        </Field>
        <div className="grid grid-cols-[1fr_7rem] gap-3">
          <Field label="Cidade" required error={err('company.address.city')}>
            <Input autoComplete="address-level2" {...register('company.address.city')} />
          </Field>
          <Field label="Estado" required error={err('company.address.state')}>
            <Select
              value={stateValue || undefined}
              onValueChange={(value) => setValue('company.address.state', value as never, { shouldDirty: true })}
              options={BRAZIL_STATES.map((uf) => ({ value: uf, label: uf }))}
              placeholder="UF"
            />
          </Field>
        </div>
        <Field label="Complemento" error={err('company.address.complement')}>
          <Input placeholder="Sala, bloco (opcional)" {...register('company.address.complement')} />
        </Field>

        <h2 className="pt-2 text-overline text-fg-muted">2 · QUEM ASSINA PELA EMPRESA</h2>
        <Field label="Nome completo" required error={err('representative.fullName')}>
          <Input autoComplete="name" {...register('representative.fullName')} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field
            label="CPF"
            required={!representative.hasDocumentOnFile}
            error={err('representative.document')}
            hint={representative.hasDocumentOnFile ? 'Já temos o seu CPF. Preencha só para trocar.' : undefined}
          >
            <DocumentInput
              value={repDocument}
              onChange={(value) => setValue('representative.document', value, { shouldDirty: true })}
              placeholder={representative.documentMasked ?? '000.000.000-00'}
            />
          </Field>
          <Field label="Cargo" required error={err('representative.jobTitle')}>
            <Input autoComplete="organization-title" {...register('representative.jobTitle')} />
          </Field>
        </div>
        <Field label="E-mail (o contrato chega aqui)" required error={err('representative.email')}>
          <Input type="email" autoComplete="email" {...register('representative.email')} />
        </Field>
        <Field label="WhatsApp" required error={err('representative.phone')}>
          <Input type="tel" inputMode="tel" autoComplete="tel" placeholder="(DDD) 00000-0000" {...register('representative.phone')} />
        </Field>

        <h2 className="pt-2 text-overline text-fg-muted">3 · SÓCIO NO PROGRAMA</h2>
        {data.pendingPartnerData ? (
          <InlineAlert tone="warning" title="Faltam os dados do sócio">
            Seu consultor incluiu um sócio no contrato depois do envio. Preencha os dados dele abaixo e envie de novo.
          </InlineAlert>
        ) : null}
        <div className="flex flex-col gap-3 rounded-xl border border-line bg-surface p-4">
          <p className="text-body text-fg">
            Quer incluir um sócio da empresa no programa? O sócio entra no mesmo contrato, com acréscimo de <b>30%</b> sobre o
            valor, e também assina.
          </p>
          {data.partnerLocked ? (
            <p role="note" className="text-caption text-fg-muted">
              <span className="font-semibold text-fg">{includesPartner ? 'Com sócio.' : 'Sem sócio.'}</span> Esta escolha não pode
              mais ser alterada porque já há pagamento registrado. Fale com o seu consultor se precisar.
            </p>
          ) : (
            <>
              <SegmentedControl
                aria-label="Incluir sócio"
                value={includesPartner ? 'YES' : 'NO'}
                onChange={(value) => setValue('includesPartner', value === 'YES', { shouldDirty: true })}
                options={[
                  { value: 'NO', label: 'Não' },
                  { value: 'YES', label: 'Sim, incluir sócio' },
                ]}
              />
              <p className="text-label text-fg-muted">
                Total do contrato: <span className="font-semibold text-fg tabular-nums">{formatBRL(total)}</span>
              </p>
            </>
          )}
        </div>
        {includesPartner ? (
          <>
            <Field label="Nome completo do sócio" required error={err('partner.fullName')}>
              <Input placeholder="Nome e sobrenome" {...register('partner.fullName')} />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field
                label="CPF do sócio"
                required={!partnerPrefill?.hasDocumentOnFile}
                error={err('partner.document')}
                hint={partnerPrefill?.hasDocumentOnFile ? 'Já recebemos o CPF. Preencha só para trocar.' : undefined}
              >
                <DocumentInput
                  value={partnerDocument}
                  onChange={(value) => setValue('partner.document', value, { shouldDirty: true })}
                  placeholder={partnerPrefill?.documentMasked ?? '000.000.000-00'}
                />
              </Field>
              <Field label="Cargo do sócio" required error={err('partner.jobTitle')}>
                <Input placeholder="Ex.: sócio-diretor" {...register('partner.jobTitle')} />
              </Field>
            </div>
            <Field label="E-mail do sócio (ele também assina o contrato)" required error={err('partner.email')}>
              <Input type="email" placeholder="email@empresa.com.br" {...register('partner.email')} />
            </Field>
            <Field label="WhatsApp do sócio" required error={err('partner.phone')}>
              <Input type="tel" inputMode="tel" placeholder="(DDD) 00000-0000" {...register('partner.phone')} />
            </Field>
            {err('partner') ? <p role="alert" className="text-caption text-danger-text">{err('partner')}</p> : null}
          </>
        ) : null}

        <div>
          <Checkbox
            checked={accepted === true}
            onCheckedChange={(value) => setValue('acceptsTerms', value as never, { shouldDirty: true })}
            label="Confirmo que os dados estão corretos e que vou receber o contrato por e-mail para assinar"
          />
          {err('acceptsTerms') ? (
            <p role="alert" className="mt-1 text-caption text-danger-text">
              {err('acceptsTerms')}
            </p>
          ) : null}
        </div>

        {submitError ? <InlineAlert tone="danger">{submitError}</InlineAlert> : null}
        <Button type="submit" variant="primary" size="xl" fullWidth loading={formState.isSubmitting}>
          Enviar dados
        </Button>
        {data.expiresAt ? <p className="text-caption text-fg-subtle">Este link vale até {formatDateTime(data.expiresAt)}.</p> : null}
      </form>
    </>
  );
}

function Summary({
  data,
  includesPartner,
  total,
  greeting,
}: {
  data: OrderFormPrefill;
  includesPartner: boolean;
  total: number;
  greeting: string;
}) {
  const surcharge = includesPartner ? partnerSurchargeCents(data.subtotalCents) : 0;
  // Desconto aprovado: vale sobre o contrato inteiro (com o sócio); o total vem da API (orderTotalCents).
  const discount = data.subtotalCents + surcharge + data.secondSeatSurchargeCents - total;
  return (
    <>
      <header className="flex flex-col gap-2">
        <h1 className="text-h1 text-fg">{greeting ? `${greeting}, falta pouco para o seu contrato.` : 'Falta pouco para o seu contrato.'}</h1>
        <p className="text-body-lg text-fg-muted">Já preenchemos o que temos. Confira e complete o que faltar.</p>
      </header>
      <section aria-label="Resumo do pedido" className="flex flex-col gap-2 rounded-xl border border-line bg-surface p-4">
        {data.items.map((item) => (
          <div key={`${item.productName}-${item.condition}`} className="flex justify-between gap-3 text-body">
            <span className="text-fg-muted">
              <ProductLogoMark name={item.productName} logoKey={item.logoKey} logoUrl={item.logoUrl} logoLightUrl={item.logoLightUrl} height={22} fallback={item.productName} />{' '}
              <span className="text-caption">({PAYMENT_CONDITION_LABELS[item.condition]})</span>
            </span>
            <span className="tabular-nums text-fg">{formatBRL(item.unitPriceCents)}</span>
          </div>
        ))}
        {includesPartner ? (
          <div className="flex justify-between gap-3 text-body">
            <span className="text-fg-muted">Sócio adicional (+30%)</span>
            <span className="tabular-nums text-fg">{formatBRL(surcharge)}</span>
          </div>
        ) : null}
        {data.includesSecondSeat ? (
          <div className="flex justify-between gap-3 text-body">
            <span className="text-fg-muted">Segunda cadeira (+50%)</span>
            <span className="tabular-nums text-fg">{formatBRL(data.secondSeatSurchargeCents)}</span>
          </div>
        ) : null}
        {data.discountBps > 0 && discount > 0 ? (
          <div className="flex justify-between gap-3 text-body">
            <span className="text-fg-muted">Desconto ({formatPercentBps(data.discountBps)})</span>
            <span className="tabular-nums text-fg">− {formatBRL(discount)}</span>
          </div>
        ) : null}
        <div className="flex items-baseline justify-between gap-3 border-t border-line pt-3">
          <span className="text-body text-fg-muted">Total do contrato</span>
          <span className="text-h1 tabular-nums text-fg" style={{ fontWeight: 800 }}>
            {formatBRL(total)}
          </span>
        </div>
        {data.sellerDisplayName ? <span className="text-caption text-fg-muted">Atendimento: {data.sellerDisplayName}</span> : null}
      </section>
    </>
  );
}

function lookupNotice(kind: LookupKind, caught: unknown): string {
  const what = kind === 'CNPJ' ? 'o CNPJ' : 'o CEP';
  if (isApiError(caught) && caught.status === 404) return `Não encontramos ${what}. Preencha os dados à mão.`;
  return `Não foi possível consultar ${what} agora. Preencha os dados à mão.`;
}

const FIELD_PATHS = [
  'company.document',
  'company.legalName',
  'company.address.zipCode',
  'company.address.street',
  'company.address.number',
  'company.address.complement',
  'company.address.district',
  'company.address.city',
  'company.address.state',
  'representative.fullName',
  'representative.document',
  'representative.jobTitle',
  'representative.email',
  'representative.phone',
  'includesPartner',
  'partner',
  'partner.fullName',
  'partner.document',
  'partner.jobTitle',
  'partner.email',
  'partner.phone',
  'acceptsTerms',
];

function isFieldPath(path: string): boolean {
  return FIELD_PATHS.includes(path);
}

function fieldMessage(errors: unknown, path: string): string | undefined {
  let node = errors as Record<string, unknown> | undefined;
  for (const part of path.split('.')) {
    node = node?.[part] as Record<string, unknown> | undefined;
  }
  return typeof node?.message === 'string' ? node.message : undefined;
}
