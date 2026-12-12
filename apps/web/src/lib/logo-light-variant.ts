import { useEffect, useState } from 'react';

/** Cor do texto escuro do tema claro: o branco do logo vira este quase-preto. */
const DARK = 29;
/** Abaixo desta saturação o pixel é "neutro" (branco, cinza, preto) e tem a luz invertida; cores ficam como estão. */
const NEUTRAL_SATURATION = 0.25;
/** Fração mínima de pixels claros e neutros para considerar o logo "feito para fundo escuro". */
const LIGHT_SHARE = 0.15;
/** Largura máxima processada (logos chegam com 4000 px; a tela mostra no máximo algumas centenas). */
const MAX_WIDTH = 1200;

/**
 * Versão para o TEMA CLARO de um logo feito para fundo escuro: pixels neutros têm a luz invertida (branco → quase
 * preto, cinza claro → cinza escuro), pixels coloridos ficam iguais (vermelho, verde, amarelo da marca). Altera
 * `data` no lugar. Devolve false (sem mudar nada) quando o logo não é predominantemente claro.
 */
export function toLightThemePixels(data: Uint8ClampedArray): boolean {
  let opaque = 0;
  let lightNeutral = 0;
  for (let i = 0; i < data.length; i += 4) {
    if ((data[i + 3] ?? 0) < 16) continue;
    opaque++;
    const r = data[i] ?? 0;
    const g = data[i + 1] ?? 0;
    const b = data[i + 2] ?? 0;
    const max = Math.max(r, g, b);
    const saturation = max === 0 ? 0 : (max - Math.min(r, g, b)) / max;
    if (saturation < NEUTRAL_SATURATION && max > 200) lightNeutral++;
  }
  if (opaque === 0 || lightNeutral / opaque < LIGHT_SHARE) return false;
  for (let i = 0; i < data.length; i += 4) {
    if ((data[i + 3] ?? 0) === 0) continue;
    const r = data[i] ?? 0;
    const g = data[i + 1] ?? 0;
    const b = data[i + 2] ?? 0;
    const max = Math.max(r, g, b);
    const saturation = max === 0 ? 0 : (max - Math.min(r, g, b)) / max;
    if (saturation >= NEUTRAL_SATURATION) continue;
    const light = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
    const value = Math.round(DARK + ((255 - light) * (255 - DARK)) / 255);
    data[i] = value;
    data[i + 1] = value;
    data[i + 2] = value;
  }
  return true;
}

const cache = new Map<string, Promise<string | null>>();

function buildLightVariant(url: string): Promise<string | null> {
  return new Promise((resolve) => {
    if (typeof document === 'undefined' || typeof Image === 'undefined') return resolve(null);
    const image = new Image();
    image.decoding = 'async';
    image.onload = () => {
      try {
        const scale = Math.min(1, MAX_WIDTH / (image.naturalWidth || 1));
        const width = Math.max(1, Math.round(image.naturalWidth * scale));
        const height = Math.max(1, Math.round(image.naturalHeight * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext('2d');
        if (!context) return resolve(null);
        context.drawImage(image, 0, 0, width, height);
        const pixels = context.getImageData(0, 0, width, height);
        if (!toLightThemePixels(pixels.data)) return resolve(null);
        context.putImageData(pixels, 0, 0);
        resolve(canvas.toDataURL('image/png'));
      } catch {
        resolve(null);
      }
    };
    image.onerror = () => resolve(null);
    image.src = url;
  });
}

/**
 * URL da versão para o tema claro de um logo enviado (mesma origem: /api/v1/product-logos/...). Enquanto prepara,
 * ou se o logo já é escuro / o aparelho não consegue processar, devolve null (use o original).
 */
export function useLightThemeLogo(url: string | null): string | null {
  const [variant, setVariant] = useState<{ url: string; light: string | null } | null>(null);
  useEffect(() => {
    if (!url) return;
    let alive = true;
    let pending = cache.get(url);
    if (!pending) {
      pending = buildLightVariant(url);
      cache.set(url, pending);
    }
    void pending.then((light) => {
      if (alive) setVariant({ url, light });
    });
    return () => {
      alive = false;
    };
  }, [url]);
  return variant && variant.url === url ? variant.light : null;
}
