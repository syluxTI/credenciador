import { formatDocument } from '@credenciador/shared';

/** Pessoa que assina (representante ou sócio), lida de forma tolerante das respostas do formulário. */
export interface ReadSigner {
  fullName: string;
  /** CPF só com dígitos; null se não informado. */
  document: string | null;
  jobTitle: string;
  email: string;
  phone: string;
}

export interface ReadContractAnswers {
  legalName: string;
  /** CNPJ normalizado ('' se ausente). */
  companyDocument: string;
  zipCode: string;
  street: string;
  number: string;
  complement: string | null;
  district: string;
  city: string;
  state: string;
  representative: ReadSigner;
  partner: ReadSigner | null;
}

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
const str = (value: unknown): string => (typeof value === 'string' ? value : '');
const orNull = (value: unknown): string | null => {
  const text = str(value);
  return text === '' ? null : text;
};

function signer(raw: unknown): ReadSigner {
  const data = record(raw);
  return {
    fullName: str(data['fullName']),
    document: orNull(data['document']),
    jobTitle: str(data['jobTitle']),
    email: str(data['email']),
    phone: str(data['phone']),
  };
}

/**
 * Lê as respostas do formulário (ContractFormAnswers) sem falhar em envio antigo ou incompleto: o que falta vira
 * texto vazio (ou null para CPF e complemento). Sócio vem das respostas; `fallbackPartner` (OrderPartner) cobre a falta.
 */
export function readContractAnswers(answers: unknown, fallbackPartner?: ReadSigner | null): ReadContractAnswers {
  const root = record(answers);
  const company = record(root['company']);
  // Formato antigo (antes do formulário B2B): nome, e-mail, telefone e endereço soltos na raiz, sem empresa.
  const legacy = !root['company'] && !root['representative'];
  const address = legacy ? root : record(company['address']);
  const partnerRaw = root['partner'];
  const includesPartner = root['includesPartner'] === true || Boolean(partnerRaw);
  const partner = partnerRaw && typeof partnerRaw === 'object' ? signer(partnerRaw) : includesPartner ? (fallbackPartner ?? null) : null;
  return {
    legalName: str(company['legalName']),
    companyDocument: str(company['document']),
    zipCode: str(address['zipCode']),
    street: str(address['street']),
    number: str(address['number']),
    complement: orNull(address['complement']),
    district: str(address['district']),
    city: str(address['city']),
    state: str(address['state']),
    representative: signer(legacy ? root : root['representative']),
    partner,
  };
}

/** Documento completo formatado ('' se ausente). */
export const formatOrEmpty = (document: string | null): string => (document ? formatDocument(document) : '');
