import {
  storedFileMetaSchema,
  productListResponseSchema,
  productSchema,
  type CreateProductInput,
  type Product,
  type UpdateProductInput,
} from '@credenciador/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch, apiUpload } from '@/lib/api';

/** Raiz 'products' das chaves; salvar um produto invalida cardápio, painel e pedidos em montagem. */
export const productKeys = {
  all: ['products'] as const,
  list: (includeInactive: boolean) => ['products', 'list', { includeInactive }] as const,
};

/** Cardápio (ativos). `includeInactive` só vale para ADMIN (painel). */
export function useProducts(includeInactive = false) {
  return useQuery({
    queryKey: productKeys.list(includeInactive),
    queryFn: ({ signal }) =>
      apiFetch('/products', {
        schema: productListResponseSchema,
        query: includeInactive ? { includeInactive: true } : {},
        signal,
      }),
    staleTime: 30_000,
  });
}

/** Envia o logo oficial (POST /files, purpose PRODUCT_LOGO, só ADMIN). Devolve o arquivo; o id vai no salvar do produto. */
export function useUploadProductLogo() {
  return useMutation({
    mutationFn: (file: File) => {
      const form = new FormData();
      form.append('purpose', 'PRODUCT_LOGO');
      form.append('file', file);
      return apiUpload('/files', form, { schema: storedFileMetaSchema });
    },
  });
}

export function useCreateProduct() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateProductInput) => apiFetch('/products', { method: 'POST', body, schema: productSchema }),
    onSuccess: () => client.invalidateQueries({ queryKey: productKeys.all }),
  });
}

export function useUpdateProduct() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: UpdateProductInput }): Promise<Product> =>
      apiFetch(`/products/${id}`, { method: 'PATCH', body, schema: productSchema }),
    onSuccess: () => client.invalidateQueries({ queryKey: productKeys.all }),
  });
}

/** "2026-11-20" ou ISO completo em "20/11". */
export function shortDate(value: string | null | undefined): string | null {
  if (!value) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!match) return null;
  if (value.length > 10) {
    const date = new Date(value);
    if (!Number.isNaN(date.getTime())) {
      return new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', timeZone: 'America/Sao_Paulo' }).format(date);
    }
  }
  return `${match[3]}/${match[2]}`;
}

/** Rótulo de vagas: "23 vagas", "1 vaga", "Esgotado"; null quando sem limite. */
export function seatsLabel(product: Pick<Product, 'seatsRemaining'>, prefix = ''): string | null {
  const left = product.seatsRemaining;
  if (left === null) return null;
  if (left <= 0) return 'Esgotado';
  return `${prefix}${left} ${left === 1 ? 'vaga' : 'vagas'}`;
}
