import { FILE_MAX_BYTES, formatBRL, type Product } from '@credenciador/shared';
import { Plus, Upload } from 'lucide-react';
import { useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Badge,
  Button,
  EmptyState,
  ErrorState,
  Field,
  InlineAlert,
  Input,
  PageHeader,
  Select,
  Sheet,
  Skeleton,
  Switch,
  Textarea,
  notify,
} from '@/design-system';
import { isApiError } from '@/lib/api';
import { ProductMark } from '../components/ProductMark';
import {
  EMPTY_PRODUCT_FORM,
  LOGO_OPTIONS,
  PRODUCT_LOGO_ACCEPT,
  formToProductBody,
  productLogoUrl,
  productToForm,
  type ProductFormState,
} from '../product-form';
import { seatsLabel, shortDate, useCreateProduct, useProducts, useUpdateProduct, useUploadProductLogo } from '../queries';

/** Painel do cardápio (ADMIN): cria, edita e desativa produtos. Alterar preço não muda pedidos existentes. */
export default function ProductsAdminPage() {
  const products = useProducts(true);
  const [editing, setEditing] = useState<Product | 'new' | null>(null);
  const update = useUpdateProduct();

  const toggleActive = (product: Product) =>
    update.mutate(
      { id: product.id, body: { isActive: !product.isActive } },
      {
        onSuccess: () => notify.success(product.isActive ? `${product.name} desativado` : `${product.name} reativado`),
        onError: (error) => notify.error(isApiError(error) ? error.message : 'Não foi possível alterar o produto'),
      },
    );

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col">
      <PageHeader
        title="Cardápio"
        description="Preços, vagas e entregáveis do evento. O vendedor nunca digita preço: tudo vem daqui."
        actions={
          <Button variant="primary" leftIcon={<Plus />} onClick={() => setEditing('new')}>
            Novo produto
          </Button>
        }
      />

      {products.isPending ? (
        <div className="flex flex-col gap-3" aria-busy="true" aria-label="Carregando produtos">
          <Skeleton className="h-28 w-full rounded-lg" />
          <Skeleton className="h-28 w-full rounded-lg" />
        </div>
      ) : products.isError ? (
        <ErrorState onRetry={() => void products.refetch()} />
      ) : products.data.items.length === 0 ? (
        <EmptyState
          title="Nenhum produto cadastrado"
          description="Cadastre o primeiro produto para a equipe montar pedidos."
          action={<Button variant="primary" onClick={() => setEditing('new')}>Novo produto</Button>}
        />
      ) : (
        <ul className="flex flex-col gap-3">
          {products.data.items.map((product) => (
            <li
              key={product.id}
              className="flex flex-col gap-3 rounded-lg border border-line bg-surface p-4 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="flex min-w-0 flex-col gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <ProductMark name={product.name} logoKey={product.logoKey} logoUrl={product.logoUrl} logoLightUrl={product.logoLightUrl} height={28} />
                  {product.logoKey || product.logoUrl ? <span className="text-label text-fg-muted">{product.name}</span> : null}
                  <Badge tone={product.isActive ? 'success' : 'neutral'}>{product.isActive ? 'Ativo' : 'Desativado'}</Badge>
                  {product.isActive && !product.isAvailable ? <Badge tone="warning">Indisponível</Badge> : null}
                </div>
                <p className="text-body text-fg">
                  À vista {formatBRL(product.cashPriceCents)}
                  {product.installmentPriceCents !== null ? ` · Parcelado ${formatBRL(product.installmentPriceCents)}` : ''}
                </p>
                <p className="text-caption text-fg-muted">
                  {[
                    seatsLabel(product) ?? 'Sem limite de vagas',
                    product.validUntil ? `válido até ${shortDate(product.validUntil)}` : null,
                    `${product.deliverables.length} entregáveis`,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              </div>
              <div className="flex shrink-0 gap-2">
                <Button size="sm" onClick={() => setEditing(product)}>
                  Editar
                </Button>
                <Button size="sm" variant="ghost" loading={update.isPending && update.variables?.id === product.id} onClick={() => toggleActive(product)}>
                  {product.isActive ? 'Desativar' : 'Reativar'}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {editing ? <ProductSheet key={editing === 'new' ? 'new' : editing.id} product={editing === 'new' ? null : editing} onClose={() => setEditing(null)} /> : null}
    </div>
  );
}

function ProductSheet({ product, onClose }: { product: Product | null; onClose: () => void }) {
  const [form, setForm] = useState<ProductFormState>(() => (product ? productToForm(product) : EMPTY_PRODUCT_FORM));
  const [errors, setErrors] = useState<Partial<Record<keyof ProductFormState, string>>>({});
  const create = useCreateProduct();
  const update = useUpdateProduct();
  const upload = useUploadProductLogo();
  const [logoError, setLogoError] = useState<string | null>(null);
  const logoInput = useRef<HTMLInputElement>(null);
  const logoLightInput = useRef<HTMLInputElement>(null);
  const busy = create.isPending || update.isPending;

  const set = <K extends keyof ProductFormState>(key: K, value: ProductFormState[K]) =>
    setForm((current) => ({ ...current, [key]: value }));
  const text = (key: keyof ProductFormState) => (event: { target: { value: string } }) =>
    set(key, event.target.value as never);

  const pickLogo = (field: 'logoFileId' | 'logoLightFileId') => (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setLogoError(null);
    if (!PRODUCT_LOGO_ACCEPT.split(',').includes(file.type)) {
      setLogoError('Envie o logo em PNG, JPEG ou WebP.');
      return;
    }
    if (file.size > FILE_MAX_BYTES) {
      setLogoError('O logo passa de 5 MB. Use uma imagem menor.');
      return;
    }
    upload.mutate(file, {
      onSuccess: (stored) => set(field, stored.id),
      onError: (error) => setLogoError(isApiError(error) ? error.message : 'Não foi possível enviar o logo'),
    });
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const result = formToProductBody(form);
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }
    setErrors({});
    const done = () => {
      notify.success(product ? 'Produto atualizado' : 'Produto criado');
      onClose();
    };
    const fail = (error: unknown) => notify.error(isApiError(error) ? error.message : 'Não foi possível salvar o produto');
    if (product) update.mutate({ id: product.id, body: result.body }, { onSuccess: done, onError: fail });
    else create.mutate(result.body, { onSuccess: done, onError: fail });
  };

  return (
    <Sheet
      open
      onOpenChange={(open) => !open && !busy && onClose()}
      title={product ? `Editar ${product.name}` : 'Novo produto'}
      description="Alterar o preço não muda pedidos já montados."
    >
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        <Field label="Nome" required error={errors.name}>
          <Input value={form.name} onChange={text('name')} maxLength={80} />
        </Field>
        <section aria-label="Logo para tema escuro" className="flex flex-col gap-3 rounded-lg border border-line p-3">
          <p className="text-label text-fg">Logo para tema escuro</p>
          {form.logoFileId ? (
            <div className="t-escuro rounded-md bg-bg p-3">
              <img
                src={productLogoUrl(form.logoFileId)}
                alt={`Prévia do logo de ${form.name || 'produto'} no tema escuro`}
                className="h-12 w-auto max-w-full object-contain object-left"
              />
            </div>
          ) : (
            <p className="text-caption text-fg-muted">Nenhum logo enviado. Vale o logo da lista abaixo ou o nome.</p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" leftIcon={<Upload />} loading={upload.isPending} disabled={busy} onClick={() => logoInput.current?.click()}>
              {form.logoFileId ? 'Trocar' : 'Enviar logo'}
            </Button>
            {form.logoFileId ? (
              <Button size="sm" variant="ghost" disabled={upload.isPending || busy} onClick={() => set('logoFileId', null)}>
                Remover logo
              </Button>
            ) : null}
          </div>
          <input
            ref={logoInput}
            type="file"
            accept={PRODUCT_LOGO_ACCEPT}
            className="sr-only"
            tabIndex={-1}
            aria-label="Arquivo do logo oficial"
            onChange={pickLogo('logoFileId')}
          />
          <p className="text-caption text-fg-muted">PNG, JPEG ou WebP, até 5 MB. O logo enviado tem prioridade sobre o da lista.</p>
        </section>
        <section aria-label="Logo para tema claro" className="flex flex-col gap-3 rounded-lg border border-line p-3">
          <p className="text-label text-fg">Logo para tema claro</p>
          {form.logoLightFileId ? (
            <div className="t-claro rounded-md bg-bg p-3">
              <img
                src={productLogoUrl(form.logoLightFileId)}
                alt={`Prévia do logo de ${form.name || 'produto'} no tema claro`}
                className="h-12 w-auto max-w-full object-contain object-left"
              />
            </div>
          ) : (
            <p className="text-caption text-fg-muted">Opcional. Sem ele, o app gera a versão clara a partir do logo escuro.</p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" leftIcon={<Upload />} loading={upload.isPending} disabled={busy} onClick={() => logoLightInput.current?.click()}>
              {form.logoLightFileId ? 'Trocar logo claro' : 'Enviar logo claro'}
            </Button>
            {form.logoLightFileId ? (
              <Button size="sm" variant="ghost" disabled={upload.isPending || busy} onClick={() => set('logoLightFileId', null)}>
                Remover logo claro
              </Button>
            ) : null}
          </div>
          <input
            ref={logoLightInput}
            type="file"
            accept={PRODUCT_LOGO_ACCEPT}
            className="sr-only"
            tabIndex={-1}
            aria-label="Arquivo do logo para tema claro"
            onChange={pickLogo('logoLightFileId')}
          />
          <p className="text-caption text-fg-muted">PNG, JPEG ou WebP, até 5 MB.</p>
          {logoError ? <InlineAlert tone="danger">{logoError}</InlineAlert> : null}
        </section>
        <Field label="Logo da lista" hint="Usado só quando não há logo enviado. Só os logos oficiais da BRL.">
          <Select
            value={form.logoKey === '' ? 'none' : form.logoKey}
            onValueChange={(value) => set('logoKey', value === 'none' ? '' : (value as ProductFormState['logoKey']))}
            options={LOGO_OPTIONS}
          />
        </Field>
        <Field label="Descrição" error={errors.description}>
          <Textarea rows={2} value={form.description} onChange={text('description')} maxLength={500} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Preço à vista (R$)" required error={errors.cash}>
            <Input inputMode="decimal" value={form.cash} onChange={text('cash')} />
          </Field>
          <Field label="Preço parcelado (R$)" error={errors.installment}>
            <Input inputMode="decimal" value={form.installment} onChange={text('installment')} />
          </Field>
          <Field label="Máximo de parcelas" error={errors.maxInstallments}>
            <Input inputMode="numeric" value={form.maxInstallments} onChange={text('maxInstallments')} />
          </Field>
          <Field label="Vagas" hint="Vazio = sem limite" error={errors.seats}>
            <Input inputMode="numeric" value={form.seats} onChange={text('seats')} />
          </Field>
          <Field label="Preço de tabela à vista (R$)" error={errors.listCash}>
            <Input inputMode="decimal" value={form.listCash} onChange={text('listCash')} />
          </Field>
          <Field label="Preço de tabela parcelado (R$)" error={errors.listInstallment}>
            <Input inputMode="decimal" value={form.listInstallment} onChange={text('listInstallment')} />
          </Field>
        </div>
        <Field label="Válido até" hint="Horário de Brasília. Vazio = sem validade." error={errors.validUntil}>
          <Input type="datetime-local" value={form.validUntil} onChange={text('validUntil')} />
        </Field>
        <Field label="O que entrega" hint="Um item por linha." error={errors.deliverables}>
          <Textarea rows={6} value={form.deliverables} onChange={text('deliverables')} />
        </Field>
        <Field label="Ordem no cardápio" error={errors.sortOrder}>
          <Input inputMode="numeric" value={form.sortOrder} onChange={text('sortOrder')} />
        </Field>
        <Switch checked={form.isActive} onCheckedChange={(value) => set('isActive', value)} label="Produto ativo" />
        <Switch
          checked={form.secondSeatEnabled}
          onCheckedChange={(value) => set('secondSeatEnabled', value)}
          label="Permite segunda cadeira (+50%)"
        />
        <div className="flex gap-3 pt-2">
          <Button type="button" variant="secondary" fullWidth onClick={onClose} disabled={busy}>
            Cancelar
          </Button>
          <Button type="submit" variant="primary" fullWidth loading={busy} disabled={upload.isPending}>
            {product ? 'Salvar produto' : 'Criar produto'}
          </Button>
        </div>
      </form>
    </Sheet>
  );
}
