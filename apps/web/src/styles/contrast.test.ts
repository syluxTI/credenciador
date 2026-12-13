/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * Contraste WCAG 2.2 AA calculado de verdade a partir de tokens.css, nos dois temas:
 * texto normal >= 4,5:1; texto grande, ícones e componentes >= 3:1. 
 */
type Rgba = [number, number, number, number];

// O Vite processa CSS importado; o arquivo cru é lido do disco (o teste roda sempre a partir de apps/web).
const css = readFileSync('src/styles/tokens.css', 'utf8').split('\r\n').join('\n');

// Escuro é o padrão (:root, .t-escuro); o claro entra com data-theme="light" (.t-claro).
const darkBlock = /:root,\n\.t-escuro \{([\s\S]*?)\n\}/.exec(css)?.[1] ?? '';
const lightBlock = /:root\[data-theme='light'\],\n\.t-claro \{([\s\S]*?)\n\}/.exec(css)?.[1] ?? '';

function readVars(block: string): Record<string, string> {
  const vars: Record<string, string> = {};
  for (const match of block.matchAll(/--([\w-]+):\s*([^;]+);/g)) vars[match[1]!] = match[2]!.trim();
  return vars;
}
const DARK = readVars(darkBlock);
const LIGHT = { ...DARK, ...readVars(lightBlock) };

function parseColor(value: string): Rgba {
  const hex = /^#([0-9a-f]{6})$/i.exec(value.trim());
  if (hex) {
    const h = hex[1]!;
    return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)).concat(1) as Rgba;
  }
  const rgba = /^rgba?\(([^)]+)\)/.exec(value.trim());
  if (rgba) {
    const p = rgba[1]!.split(',').map(Number);
    return [p[0]!, p[1]!, p[2]!, p[3] ?? 1];
  }
  throw new Error(`cor não suportada: ${value}`);
}
const gradientStops = (value: string): Rgba[] => [...value.matchAll(/#[0-9a-f]{6}/gi)].map((m) => parseColor(m[0]));
const over = (fg: Rgba, bg: Rgba): Rgba =>
  [0, 1, 2].map((i) => fg[i]! * fg[3] + bg[i]! * (1 - fg[3])).concat(1) as Rgba;
function luminance(c: Rgba): number {
  const [r, g, b] = c.slice(0, 3).map((v) => {
    const x = v / 255;
    return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function ratio(a: Rgba, b: Rgba): number {
  const x = luminance(a);
  const y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

describe.each([
  ['claro', LIGHT],
  ['escuro', DARK],
] as const)('contraste AA — tema %s', (_name, vars) => {
  const resolve = (value: string): string => {
    const ref = /^var\(--([\w-]+)\)$/.exec(value.trim());
    return ref ? resolve(vars[ref[1]!]!) : value;
  };
  const color = (key: string): Rgba => parseColor(resolve(vars[key]!));
  const canvas = color('canvas');
  const surface = color('surface');
  const solid = (key: string, base: Rgba = surface): Rgba => over(color(key), base);
  const check = (label: string, fg: Rgba, bg: Rgba, min: number) => {
    expect(ratio(fg, bg), label).toBeGreaterThanOrEqual(min);
  };

  it('texto sobre as superfícies (>= 4,5:1)', () => {
    for (const bg of [canvas, surface, solid('surface-muted'), solid('surface-raised')]) {
      for (const text of ['fg', 'fg-muted', 'fg-subtle', 'brand-text']) check(text, over(color(text), bg), bg, 4.5);
    }
  });

  it('botões: texto sobre marca e sobre o CTA', () => {
    check('on-brand/brand', solid('text-on-brand'), solid('brand'), 4.5);
    check('on-brand/brand-hover', solid('text-on-brand'), solid('brand-hover'), 4.5);
    for (const stop of gradientStops(vars['cta']!)) check('cta', solid('cta-text'), stop, 4.5);
    for (const stop of gradientStops(vars['cta-hover']!)) check('cta-hover', solid('cta-text'), stop, 4.5);
  });

  it('estados: texto sobre o fundo suave e sobre a superfície', () => {
    for (const tone of ['success', 'warning', 'danger', 'info']) {
      check(`${tone}-text/soft`, solid(`${tone}-text`), solid(`${tone}-soft`), 4.5);
      check(`${tone}-text/surface`, solid(`${tone}-text`), surface, 4.5);
      check(`${tone}/surface`, solid(tone), surface, 4.5);
      check(`${tone}/soft (ícone)`, solid(tone), solid(`${tone}-soft`), 3);
    }
  });

  it('campos de resultado da validação (4 variantes) em todos os pontos do degradê', () => {
    for (const kind of ['valid', 'used', 'invalid', 'unverified']) {
      expect(vars[`result-${kind}-bg`], `result-${kind}-bg`).toBeDefined();
      for (const stop of gradientStops(vars[`result-${kind}-bg`]!)) {
        check(`result-${kind}`, solid(`result-${kind}-fg`), stop, 4.5);
      }
    }
  });

  it('componentes e foco (>= 3:1)', () => {
    for (const bg of [surface, canvas, solid('surface-muted')]) {
      check('line-control', solid('line-control'), bg, 3);
    }
    check('focus/surface', solid('focus-ring'), surface, 3);
    check('focus/canvas', solid('focus-ring'), canvas, 3);
    // Ouro sobre superfície clara não tem contraste (doc 06): no tema claro o texto de destaque é #1D1D1B (--act).
    if (_name === 'escuro') check('brand/surface', solid('brand'), surface, 3);
    check('act/surface', solid('act'), surface, 4.5);
  });
});
