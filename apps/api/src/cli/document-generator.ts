/**
 * Geração de CPF/CNPJ VÁLIDOS por algoritmo (dados de demonstração e testes). Nunca usada em produção.
 * O CNPJ alfanumérico (desde jul/2026) usa o valor (ASCII - 48) de cada caractere nos dígitos verificadores.
 */

const CNPJ_WEIGHTS_1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
const CNPJ_WEIGHTS_2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
const CNPJ_ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';

export type RandomFn = () => number;

function cpfDigit(digits: number[]): number {
  const length = digits.length;
  let sum = 0;
  for (let i = 0; i < length; i++) sum += (digits[i] as number) * (length + 1 - i);
  const rest = (sum * 10) % 11;
  return rest === 10 ? 0 : rest;
}

/** CPF válido (11 dígitos, sem máscara). */
export function generateCpf(random: RandomFn = Math.random): string {
  for (;;) {
    const base = Array.from({ length: 9 }, () => Math.floor(random() * 10));
    if (base.every((digit) => digit === base[0])) continue; // 111.111.111-xx é inválido
    const d1 = cpfDigit(base);
    const d2 = cpfDigit([...base, d1]);
    return [...base, d1, d2].join('');
  }
}

function cnpjDigit(chars: string, weights: number[]): number {
  let sum = 0;
  for (let i = 0; i < weights.length; i++) sum += (chars.charCodeAt(i) - 48) * (weights[i] as number);
  const rest = sum % 11;
  return rest < 2 ? 0 : 11 - rest;
}

/** CNPJ válido (14 caracteres, sem máscara). `alphanumeric` gera o formato novo com letras na raiz/ordem. */
export function generateCnpj(options: { alphanumeric?: boolean; random?: RandomFn } = {}): string {
  const random = options.random ?? Math.random;
  const alphabet = options.alphanumeric ? CNPJ_ALPHABET : '0123456789';
  for (;;) {
    let base = '';
    for (let i = 0; i < 8; i++) base += alphabet[Math.floor(random() * alphabet.length)];
    base += '0001'; // ordem (filial) padrão
    if (options.alphanumeric && !/[A-Z]/.test(base)) continue; // garante pelo menos uma letra
    const d1 = cnpjDigit(base, CNPJ_WEIGHTS_1);
    const d2 = cnpjDigit(base + String(d1), CNPJ_WEIGHTS_2);
    return `${base}${d1}${d2}`;
  }
}

/** PRNG determinístico (mulberry32): o seed de demonstração gera sempre os mesmos dados. */
export function seededRandom(seed: number): RandomFn {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
