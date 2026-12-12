import { describe, expect, it } from 'vitest';
import { toLightThemePixels } from './logo-light-variant';

const px = (...rgba: number[][]) => new Uint8ClampedArray(rgba.flat());

describe('versão do logo para o tema claro', () => {
  it('branco vira quase-preto, cinza escurece, cores da marca e transparência ficam', () => {
    const data = px([255, 255, 255, 255], [128, 128, 128, 255], [232, 54, 52, 255], [255, 255, 255, 0]);
    expect(toLightThemePixels(data)).toBe(true);
    expect([...data.slice(0, 4)]).toEqual([29, 29, 29, 255]);
    expect(data[4]).toBeGreaterThan(100);
    expect(data[4]).toBeLessThan(160);
    expect([...data.slice(8, 12)]).toEqual([232, 54, 52, 255]);
    expect([...data.slice(12, 16)]).toEqual([255, 255, 255, 0]);
  });

  it('logo que já é escuro ou colorido não muda', () => {
    const data = px([20, 20, 20, 255], [232, 54, 52, 255], [255, 205, 1, 255]);
    const before = [...data];
    expect(toLightThemePixels(data)).toBe(false);
    expect([...data]).toEqual(before);
  });
});
