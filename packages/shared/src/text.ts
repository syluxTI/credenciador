/** Utilidades puras de texto usadas dos dois lados (API e PWA). */

/**
 * Texto exibido no lugar do nome quando a planilha importada não trouxe o nome do cliente.
 * No banco o nome fica NULL; a API devolve este rótulo nos campos de exibição (`name`, `holderName`).
 */
export const UNNAMED_CUSTOMER_LABEL = 'Nome não informado';

/**
 * Forma de busca de um nome: sem acentos, minúsculas, espaços colapsados.
 * É exatamente o que a API grava em customers.name_search.
 */
export function normalizeSearchText(input: string): string {
  return input
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** Chave de comparação para cabeçalhos de planilha e nomes de categoria (sem acento/pontuação). */
export function normalizeKey(input: string): string {
  return normalizeSearchText(input)
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function onlyDigits(input: string): string {
  return input.replace(/\D/g, '');
}

/** maria.silva@exemplo.com.br → m***a@e***.com.br (nunca devolve o endereço completo). */
export function maskEmail(email: string): string {
  const [local = '', domain = ''] = email.split('@');
  const maskPart = (part: string): string => {
    if (part.length <= 1) return '*';
    if (part.length === 2) return `${part[0]}*`;
    return `${part[0]}***${part[part.length - 1]}`;
  };
  const dot = domain.indexOf('.');
  const host = dot === -1 ? domain : domain.slice(0, dot);
  const tld = dot === -1 ? '' : domain.slice(dot);
  const maskedHost = host.length <= 1 ? '*' : `${host[0]}***`;
  return `${maskPart(local)}@${maskedHost}${tld}`;
}

/** Telefone brasileiro só com dígitos → (11) 91234-5678; outros formatos são devolvidos como vieram. */
export function formatPhone(input: string): string {
  let digits = onlyDigits(input);
  if (digits.length > 11 && digits.startsWith('55')) digits = digits.slice(2);
  if (digits.length === 11) return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
  if (digits.length === 10) return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  return input;
}

/** Iniciais para avatar: "Maria da Silva" → "MS". */
export function initials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter((part) => part.length > 2 || /^[A-ZÀ-Ý]/.test(part));
  if (parts.length === 0) return '?';
  const first = parts[0] as string;
  const last = parts.length > 1 ? (parts[parts.length - 1] as string) : '';
  return (first.charAt(0) + last.charAt(0)).toUpperCase();
}

/** Primeiro nome para saudações ("Olá, Mariana!"): "mariana costa" → "Mariana". */
export function firstName(name: string): string {
  const first = name.trim().split(/\s+/)[0] ?? '';
  if (first === '') return '';
  return first.charAt(0).toLocaleUpperCase('pt-BR') + first.slice(1);
}

/**
 * Nome de exibição sugerido (tag, ranking, telão): primeiro nome + inicial do último sobrenome.
 * "Mariana Costa Silva" → "Mariana S."; nome único fica como está. Limite de 40 caracteres.
 * Mesma regra usada na migração dos usuários existentes.
 */
export function deriveDisplayName(name: string): string {
  const words = name
    .replace(/[^\p{L}\s]/gu, '')
    .trim()
    .split(/\s+/)
    .filter((word) => word !== '');
  if (words.length === 0) return name.trim().slice(0, 40);
  const first = words[0] as string;
  if (words.length === 1) return first.slice(0, 40);
  const last = words[words.length - 1] as string;
  return `${first} ${last.charAt(0).toLocaleUpperCase('pt-BR')}.`.slice(0, 40);
}
