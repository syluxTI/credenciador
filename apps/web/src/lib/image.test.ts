import { afterEach, describe, expect, it, vi } from 'vitest';
import { compressImage, DEFAULT_MAX_DIMENSION, fitWithin, ImageCompressionError, parseImageSize } from './image';

describe('fitWithin', () => {
  it('mantém imagens pequenas e reduz o maior lado a ~1600 px mantendo a proporção', () => {
    expect(fitWithin(800, 600, DEFAULT_MAX_DIMENSION)).toEqual({ width: 800, height: 600 });
    expect(fitWithin(4000, 3000, 1600)).toEqual({ width: 1600, height: 1200 });
    expect(fitWithin(3000, 4000, 1600)).toEqual({ width: 1200, height: 1600 });
    expect(fitWithin(1600, 1600, 1600)).toEqual({ width: 1600, height: 1600 });
  });
  it('nunca devolve dimensão zero', () => {
    expect(fitWithin(10000, 1, 1600).height).toBe(1);
  });
});

function stubCanvas(width: number, height: number) {
  const drawImage = vi.fn();
  const close = vi.fn();
  vi.stubGlobal('createImageBitmap', vi.fn(() => Promise.resolve({ width, height, close })));
  vi.stubGlobal('OffscreenCanvas', undefined);
  const canvas = {
    width: 0,
    height: 0,
    getContext: () => ({ fillRect: vi.fn(), drawImage, fillStyle: '' }),
    toBlob: (cb: (blob: Blob | null) => void, type: string) => cb(new Blob(['jpg'], { type })),
  };
  vi.spyOn(document, 'createElement').mockImplementation(((tag: string) =>
    tag === 'canvas' ? canvas : Document.prototype.createElement.call(document, tag)) as typeof document.createElement);
  return { canvas, drawImage, close };
}

afterEach(() => vi.unstubAllGlobals());

describe('compressImage', () => {
  it('reduz foto grande para ~1600 px e converte em JPEG', async () => {
    const { canvas, drawImage, close } = stubCanvas(4000, 3000);
    const input = new File([new Uint8Array(10)], 'foto.png', { type: 'image/png' });
    const out = await compressImage(input);
    expect(canvas.width).toBe(1600);
    expect(canvas.height).toBe(1200);
    expect(drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0, 1600, 1200);
    expect(out.type).toBe('image/jpeg');
    expect(out.name).toBe('foto.jpg');
    expect(close).toHaveBeenCalled();
  });

  it('JPEG que já cabe no limite passa sem recompressão', async () => {
    stubCanvas(800, 600);
    const input = new File([new Uint8Array(10)], 'p.jpg', { type: 'image/jpeg' });
    expect(await compressImage(input)).toBe(input);
  });

  it('PNG pequeno é convertido para JPEG sem ampliar', async () => {
    const { canvas } = stubCanvas(800, 600);
    const out = await compressImage(new File([new Uint8Array(10)], 'p.png', { type: 'image/png' }));
    expect(canvas.width).toBe(800);
    expect(out.type).toBe('image/jpeg');
  });

  it('PDF (comprovante) passa direto', async () => {
    const pdf = new File([new Uint8Array(10)], 'c.pdf', { type: 'application/pdf' });
    expect(await compressImage(pdf)).toBe(pdf);
  });

  it('arquivo que não decodifica vira ImageCompressionError amigável', async () => {
    vi.stubGlobal('createImageBitmap', vi.fn(() => Promise.reject(new Error('bad'))));
    await expect(compressImage(new File(['x'], 'x.jpg', { type: 'image/jpeg' }))).rejects.toBeInstanceOf(
      ImageCompressionError,
    );
  });
});

/** JPEG mínimo: SOI + APP0 (JFIF) + SOF0 com a altura e a largura dadas. */
function jpegHeader(width: number, height: number): Uint8Array<ArrayBuffer> {
  const app0 = [0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 1, 1, 0, 0, 1, 0, 1, 0, 0];
  const sof0 = [0xff, 0xc0, 0x00, 0x11, 0x08, height >> 8, height & 0xff, width >> 8, width & 0xff, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1];
  return new Uint8Array([0xff, 0xd8, ...app0, ...sof0, 0xff, 0xd9]);
}

describe('parseImageSize (cabeçalho, sem decodificar)', () => {
  it('lê JPEG, PNG e WebP; formato desconhecido dá null', () => {
    expect(parseImageSize(jpegHeader(4000, 3000))).toEqual({ width: 4000, height: 3000 });
    const png = new Uint8Array(24);
    png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
    png.set([0, 0, 0x0f, 0xa0, 0, 0, 0x0b, 0xb8], 16); // 4000 x 3000
    expect(parseImageSize(png)).toEqual({ width: 4000, height: 3000 });
    const webp = new Uint8Array(30);
    webp.set([...'RIFF'].map((c) => c.charCodeAt(0)), 0);
    webp.set([...'WEBPVP8X'].map((c) => c.charCodeAt(0)), 8);
    webp.set([0x9f, 0x0f, 0x00, 0xb7, 0x0b, 0x00], 24); // (4000 - 1) e (3000 - 1), 24 bits
    expect(parseImageSize(webp)).toEqual({ width: 4000, height: 3000 });
    expect(parseImageSize(new Uint8Array([1, 2, 3, 4]))).toBeNull();
  });
});

describe('compressImage sem estourar a memória do celular', () => {
  function stubBitmap(options: { failResize?: boolean } = {}) {
    const calls: (ImageBitmapOptions | undefined)[] = [];
    vi.stubGlobal(
      'createImageBitmap',
      vi.fn((_file: Blob, opts?: ImageBitmapOptions) => {
        calls.push(opts);
        if (opts?.resizeWidth && options.failResize) return Promise.reject(new Error('sem resize'));
        const width = opts?.resizeWidth ?? 4000;
        return Promise.resolve({ width, height: Math.round((width * 3) / 4), close: vi.fn() });
      }),
    );
    return calls;
  }

  it('foto grande é decodificada JÁ reduzida e nunca volta o JPEG original', async () => {
    const { canvas } = stubCanvas(0, 0);
    const calls = stubBitmap();
    const input = new File([jpegHeader(4000, 3000)], 'grande.jpg', { type: 'image/jpeg' });
    const out = await compressImage(input);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ resizeWidth: 1600, imageOrientation: 'from-image' });
    expect(canvas.width).toBe(1600);
    expect(canvas.height).toBe(1200);
    expect(out).not.toBe(input);
    expect(out.type).toBe('image/jpeg');
  });

  it('navegador sem redimensionamento na decodificação: cai no caminho normal', async () => {
    const { canvas } = stubCanvas(0, 0);
    const calls = stubBitmap({ failResize: true });
    const out = await compressImage(new File([jpegHeader(4000, 3000)], 'g.jpg', { type: 'image/jpeg' }));
    expect(calls).toHaveLength(2);
    expect(calls[1]?.resizeWidth).toBeUndefined();
    expect(canvas.width).toBe(1600);
    expect(out.type).toBe('image/jpeg');
  });
});
