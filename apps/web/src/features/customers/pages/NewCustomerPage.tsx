import {
  BRAZIL_STATES,
  createCustomerRequestSchema,
  hasAnyRole,
  ROLE_GROUPS,
  TICKET_TIERS,
  type TicketTier,
} from '@credenciador/shared';
import { useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import {
  Button,
  DocumentInput,
  Field,
  InlineAlert,
  Input,
  PageHeader,
  Select,
  Switch,
  notify,
} from '@/design-system';
import { useSession } from '@/features/auth/session';
import { DOOR_PATHS } from '@/features/door/use-door-paths';
import { isApiError } from '@/lib/api';
import { useCreateCustomer } from '../api';
import { resolveNextPath, safeInternalPath } from '../paths';

const TIER_LABELS: Record<TicketTier, string> = { VIP: 'VIP', GOLD: 'Gold', SILVER: 'Silver' };
const TIER_OPTIONS = TICKET_TIERS.map((tier) => ({ value: tier, label: TIER_LABELS[tier] }));
const STATE_OPTIONS = BRAZIL_STATES.map((state) => ({ value: state, label: state }));

const EMPTY_FORM = {
  name: '',
  document: '',
  phone: '',
  email: '',
  tier: '',
  company: '',
  companyDocument: '',
  jobTitle: '',
  revenueRange: '',
  employeeCount: '',
  zipCode: '',
  street: '',
  number: '',
  complement: '',
  district: '',
  city: '',
  state: '',
};
type FormState = typeof EMPTY_FORM;

const ADDRESS_KEYS = ['zipCode', 'street', 'number', 'complement', 'district', 'city', 'state'] as const;

/** Cadastro rápido de cliente (qualquer perfil): só nome e CPF/CNPJ são obrigatórios. */
export default function NewCustomerPage() {
  const { roles } = useSession();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const mutation = useCreateCustomer();
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [checkIn, setCheckIn] = useState(true);
  const [showMore, setShowMore] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState<string | null>(null);

  const clientDesk = hasAnyRole(roles, ROLE_GROUPS.CLIENT_DESK);
  const back = safeInternalPath(params.get('voltar')) ?? (clientDesk ? '/clientes' : DOOR_PATHS.customers);
  const nextTemplate =
    safeInternalPath(params.get('proximo')) ??
    (clientDesk ? '/clientes/:customerId' : DOOR_PATHS.ticket(':ticketId'));

  const set = (key: keyof FormState) => (value: string) =>
    setForm((previous) => ({ ...previous, [key]: value }));
  const text = (key: keyof FormState) => ({
    value: form[key],
    onChange: (event: { target: { value: string } }) => set(key)(event.target.value),
    autoComplete: 'off' as const,
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const address = Object.fromEntries(ADDRESS_KEYS.map((key) => [key, form[key]]));
    const parsed = createCustomerRequestSchema.safeParse({
      name: form.name,
      document: form.document,
      phone: form.phone,
      email: form.email.trim() ? form.email : null,
      tier: form.tier || null,
      company: form.company,
      companyDocument: form.companyDocument,
      jobTitle: form.jobTitle,
      revenueRange: form.revenueRange,
      employeeCount: form.employeeCount,
      address,
      checkIn,
    });
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path.map(String).join('.') || 'form';
        next[key] ??= issue.message;
      }
      setErrors(next);
      if (Object.keys(next).some((key) => key.startsWith('address.') || key === 'companyDocument'))
        setShowMore(true);
      return;
    }
    setErrors({});
    setFailure(null);
    mutation.mutate(parsed.data, {
      onSuccess: (created) => {
        notify.success(
          created.existingCustomer
            ? 'Este CPF/CNPJ já estava na base: cadastro reaproveitado.'
            : created.checkedIn
              ? 'Cliente cadastrado e já ativo no evento.'
              : 'Cliente cadastrado.',
        );
        void navigate(resolveNextPath(nextTemplate, created), { replace: true });
      },
      onError: (error) =>
        setFailure(isApiError(error) ? error.message : 'Não foi possível cadastrar. Tente novamente.'),
    });
  };

  return (
    <div className="mx-auto grid w-full max-w-md gap-4 pb-6" data-testid="new-customer-page">
      <PageHeader
        title="Novo cliente"
        description="Só nome e CPF/CNPJ são obrigatórios. A pessoa entra na hora na lista de clientes ativos."
        back={back}
      />
      <form className="grid gap-4" onSubmit={submit} noValidate>
        {failure ? <InlineAlert tone="danger">{failure}</InlineAlert> : null}

        <Field label="Nome completo" required error={errors['name']}>
          <Input {...text('name')} autoFocus />
        </Field>
        <Field label="CPF ou CNPJ" required error={errors['document']}>
          <DocumentInput value={form.document} onChange={set('document')} autoComplete="off" />
        </Field>
        <Field label="WhatsApp (com DDD)" error={errors['phone']}>
          <Input type="tel" inputMode="tel" {...text('phone')} />
        </Field>
        <Field label="E-mail" error={errors['email']}>
          <Input type="email" inputMode="email" {...text('email')} />
        </Field>
        <Field label="Tipo do ingresso" error={errors['tier']} hint="Opcional.">
          <Select
            aria-label="Tipo do ingresso"
            value={form.tier || undefined}
            onValueChange={set('tier')}
            placeholder="VIP, Gold ou Silver"
            options={TIER_OPTIONS}
          />
        </Field>
        <Field label="Empresa" error={errors['company']}>
          <Input {...text('company')} />
        </Field>
        <Field label="Cargo" error={errors['jobTitle']}>
          <Input {...text('jobTitle')} />
        </Field>

        <Switch
          checked={checkIn}
          onCheckedChange={setCheckIn}
          label="Registrar o check-in de hoje (aparece em Clientes ativos)"
        />

        <Button
          type="button"
          variant="ghost"
          size="md"
          aria-expanded={showMore}
          onClick={() => setShowMore((previous) => !previous)}
          data-testid="toggle-more"
        >
          {showMore ? 'Ocultar dados da empresa e endereço' : 'Mais dados: empresa e endereço'}
        </Button>

        {showMore ? (
          <div className="grid gap-4" data-testid="more-fields">
            <Field label="CNPJ da empresa" error={errors['companyDocument']}>
              <Input inputMode="numeric" {...text('companyDocument')} />
            </Field>
            <Field label="Faixa de faturamento" error={errors['revenueRange']}>
              <Input {...text('revenueRange')} />
            </Field>
            <Field label="Número de colaboradores" error={errors['employeeCount']}>
              <Input {...text('employeeCount')} />
            </Field>
            <fieldset className="grid gap-4">
              <legend className="text-label font-bold text-fg">Endereço da empresa</legend>
              <Field label="CEP" error={errors['address.zipCode']}>
                <Input inputMode="numeric" {...text('zipCode')} />
              </Field>
              <Field label="Rua" error={errors['address.street']}>
                <Input {...text('street')} />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Número" error={errors['address.number']}>
                  <Input {...text('number')} />
                </Field>
                <Field label="Complemento" error={errors['address.complement']}>
                  <Input {...text('complement')} />
                </Field>
              </div>
              <Field label="Bairro" error={errors['address.district']}>
                <Input {...text('district')} />
              </Field>
              <div className="grid grid-cols-[1fr_auto] gap-3">
                <Field label="Cidade" error={errors['address.city']}>
                  <Input {...text('city')} />
                </Field>
                <Field label="UF" error={errors['address.state']}>
                  <Select
                    aria-label="Estado"
                    value={form.state || undefined}
                    onValueChange={set('state')}
                    placeholder="UF"
                    options={STATE_OPTIONS}
                  />
                </Field>
              </div>
            </fieldset>
          </div>
        ) : null}

        <Button
          type="submit"
          variant="primary"
          size="xl"
          fullWidth
          loading={mutation.isPending}
          data-testid="new-customer-submit"
        >
          Cadastrar cliente
        </Button>
      </form>
    </div>
  );
}
