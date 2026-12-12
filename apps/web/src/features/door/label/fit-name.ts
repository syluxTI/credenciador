/** Mede só o necessário para o ajuste: o quadro do nome (com a linha do tier) e o texto do nome. */
type Box = Pick<HTMLElement, 'scrollHeight' | 'clientHeight'>;
type Text = Pick<HTMLElement, 'getBoundingClientRect'> & { style: Pick<CSSStyleDeclaration, 'fontSize'> };
type WritableText = Text & { textContent: string | null };

export const NAME_MAX_PT = 13;
export const NAME_MIN_PT = 6.5;
const LINE_HEIGHT = 1.12;

/** Tenta de 13 pt até 6,5 pt (passo de 0,5) e devolve o maior tamanho em que cabe em até 3 linhas; null se não couber. */
function largestFit(box: Box, text: Text): number | null {
  for (let pt = NAME_MAX_PT; pt >= NAME_MIN_PT; pt -= 0.5) {
    text.style.fontSize = `${pt}pt`;
    const lines = Math.round(text.getBoundingClientRect().height / ((pt * LINE_HEIGHT * 96) / 72));
    if (box.scrollHeight <= box.clientHeight + 1 && lines <= 3) return pt;
  }
  return null;
}

/** Começa em 13 pt e diminui de 0,5 em 0,5 até 6,5 pt, até caber em no máximo 3 linhas. Devolve o tamanho final. */
export function fitName(box: Box, text: Text): number {
  const pt = largestFit(box, text);
  if (pt !== null) return pt;
  text.style.fontSize = `${NAME_MIN_PT}pt`;
  return NAME_MIN_PT;
}

/** Partículas que somem quando o nome precisa ser abreviado. */
const PARTICLES = new Set(['DE', 'DA', 'DO', 'DAS', 'DOS', 'E', 'D']);

/**
 * Nome em maiúsculas e versões cada vez mais curtas, para nomes que não cabem em 3 linhas nem a 6,5 pt:
 * sem partículas e com os nomes do meio abreviados do último para o primeiro ("MARIA A. S. O. P. A. CAVALCANTI");
 * por último, só o primeiro e o último nome. O primeiro e o último nome nunca são abreviados.
 */
export function nameVariants(fullName: string): string[] {
  const words = fullName.trim().toLocaleUpperCase('pt-BR').split(/\s+/).filter(Boolean);
  const variants = [words.join(' ')];
  if (words.length > 2) {
    const first = words[0] as string;
    const last = words[words.length - 1] as string;
    const middle = words.slice(1, -1).filter((word) => !PARTICLES.has(word));
    variants.push([first, ...middle, last].join(' '));
    for (let i = middle.length - 1; i >= 0; i--) {
      middle[i] = `${(middle[i] as string).charAt(0)}.`;
      variants.push([first, ...middle, last].join(' '));
    }
    variants.push(`${first} ${last}`);
  }
  return [...new Set(variants)];
}

/**
 * Escreve o nome no texto e ajusta o tamanho: usa o nome completo sempre que ele couber em até 3 linhas (13 → 6,5 pt);
 * só abrevia (nameVariants) quando nem a 6,5 pt cabe. Devolve o texto e o tamanho usados.
 */
export function fitNameText(box: Box, text: WritableText, fullName: string): { text: string; pt: number } {
  const variants = nameVariants(fullName);
  for (const variant of variants) {
    text.textContent = variant;
    const pt = largestFit(box, text);
    if (pt !== null) return { text: variant, pt };
  }
  const shortest = variants[variants.length - 1] ?? '';
  text.textContent = shortest;
  text.style.fontSize = `${NAME_MIN_PT}pt`;
  return { text: shortest, pt: NAME_MIN_PT };
}
