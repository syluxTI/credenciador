import { AppException } from '../../common/app-exception.js';

/** Consultas públicas do formulário (CEP e CNPJ). Timeout curto; nenhum dado do pedido sai da API. */
const TIMEOUT_MS = 4_000;

export interface LookupAddress {
  zipCode: string;
  street: string | null;
  number: string | null;
  complement: string | null;
  district: string | null;
  city: string | null;
  state: string | null;
}

export interface LookupCompany {
  document: string;
  legalName: string;
  tradeName: string | null;
  registrationStatus: string | null;
  address: LookupAddress | null;
}

const NOT_FOUND = (what: string): AppException => new AppException('NOT_FOUND', 404, `${what} não encontrado.`);
const UNAVAILABLE = (): AppException =>
  new AppException('SERVICE_UNAVAILABLE', 503, 'A consulta está fora do ar agora. Preencha os dados manualmente.');

const text = (value: unknown): string | null => {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
};

async function getJson(url: string): Promise<{ status: number; body: Record<string, unknown> | null }> {
  let response: Response;
  try {
    response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS), headers: { accept: 'application/json' } });
  } catch {
    throw UNAVAILABLE();
  }
  if (response.status === 404) return { status: 404, body: null };
  if (response.status === 400) return { status: 400, body: null };
  if (!response.ok) throw UNAVAILABLE();
  try {
    return { status: response.status, body: (await response.json()) as Record<string, unknown> };
  } catch {
    throw UNAVAILABLE();
  }
}

export async function lookupCep(zipCode: string): Promise<LookupAddress> {
  const { body } = await getJson(`https://viacep.com.br/ws/${zipCode}/json/`);
  if (!body || body.erro === true || body.erro === 'true') throw NOT_FOUND('CEP');
  return {
    zipCode,
    street: text(body.logradouro),
    number: null,
    complement: text(body.complemento),
    district: text(body.bairro),
    city: text(body.localidade),
    state: text(body.uf),
  };
}

export async function lookupCnpj(document: string): Promise<LookupCompany> {
  const { body } = await getJson(`https://brasilapi.com.br/api/cnpj/v1/${document}`);
  const legalName = body ? text(body.razao_social) : null;
  if (!body || !legalName) throw NOT_FOUND('CNPJ');
  const zip = text(body.cep)?.replace(/\D/g, '') ?? '';
  return {
    document,
    legalName,
    tradeName: text(body.nome_fantasia),
    registrationStatus: text(body.descricao_situacao_cadastral),
    address:
      zip.length === 8
        ? {
            zipCode: zip,
            street: text(body.logradouro),
            number: text(body.numero),
            complement: text(body.complemento),
            district: text(body.bairro),
            city: text(body.municipio),
            state: text(body.uf),
          }
        : null,
  };
}
