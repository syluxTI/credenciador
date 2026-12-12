/** Dimensão máxima padrão (maior lado) das imagens enviadas: foto de perfil e comprovantes (~1600 px). */
export const DEFAULT_MAX_DIMENSION = 1600;
/** Qualidade JPEG padrão (0 a 1). */
export const DEFAULT_JPEG_QUALITY = 0.82;

/** Tamanho final mantendo a proporção: o maior lado não passa de `maxDim` (nunca amplia). */
export function fitWithin(width: number, height: number, maxDim: number): { width: number; height: number } {
  const largest = Math.max(width, height);
  if (largest <= maxDim) return { width, height };
  const scale = maxDim / largest;
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** Falha ao ler ou comprimir a imagem (formato não suportado, arquivo corrompido). */
export class ImageCompressionError extends Error {
  constructor(message = 'Não foi possível ler esta imagem. Tente outra foto.') {
    super(message);
    this.name = 'ImageCompressionError';
  }
}

/** Largura e altura lidas do cabeçalho (JPEG, PNG ou WebP), sem decodificar a imagem; null se não reconhecer. */
export function parseImageSize(b: Uint8Array): { width: number; height: number } | null {
  const be16 = (i: number) => ((b[i] ?? 0) << 8) | (b[i + 1] ?? 0);
  const le16 = (i: number) => (b[i] ?? 0) | ((b[i + 1] ?? 0) << 8);
  const le24 = (i: number) => le16(i) | ((b[i + 2] ?? 0) << 16);
  const ascii = (i: number, text: string) => [...text].every((c, k) => b[i + k] === c.charCodeAt(0));
  const ok = (width: number, height: number) => (width > 0 && height > 0 ? { width, height } : null);
  // PNG: IHDR logo depois da assinatura.
  if (b.length >= 24 && b[0] === 0x89 && ascii(1, 'PNG')) {
    return ok(be16(16) * 65536 + be16(18), be16(20) * 65536 + be16(22));
  }
  // JPEG: percorre os segmentos até o SOF (início do quadro), que traz altura e largura.
  if (b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) return null;
      const marker = b[i + 1] ?? 0;
      if (marker === 0xff) { i += 1; continue; }
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) { i += 2; continue; }
      const isSof = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
      if (isSof) return ok(be16(i + 7), be16(i + 5));
      i += 2 + be16(i + 2);
    }
    return null;
  }
  // WebP: RIFF....WEBP + VP8 (com perdas), VP8L (sem perdas) ou VP8X (estendido).
  if (b.length >= 30 && ascii(0, 'RIFF') && ascii(8, 'WEBP')) {
    if (ascii(12, 'VP8 ')) return ok(le16(26) & 0x3fff, le16(28) & 0x3fff);
    if (ascii(12, 'VP8L')) {
      const b21 = b[21] ?? 0, b22 = b[22] ?? 0, b23 = b[23] ?? 0, b24 = b[24] ?? 0;
      return ok(1 + (b21 | ((b22 & 0x3f) << 8)), 1 + ((b22 >> 6) | (b23 << 2) | ((b24 & 0x0f) << 10)));
    }
    if (ascii(12, 'VP8X')) return ok(1 + le24(24), 1 + le24(27));
  }
  return null;
}

async function readImageSize(file: Blob): Promise<{ width: number; height: number } | null> {
  try {
    return parseImageSize(new Uint8Array(await file.slice(0, 512 * 1024).arrayBuffer()));
  } catch {
    return null;
  }
}

interface Decoded {
  source: CanvasImageSource;
  width: number;
  height: number;
  /** true quando o navegador já decodificou reduzida (a foto original nunca é a saída). */
  reduced: boolean;
  close: () => void;
}

async function decode(file: Blob, maxDim: number): Promise<Decoded> {
  if (typeof createImageBitmap === 'function') {
    // Foto grande de celular (12 a 48 MP) aberta inteira ocupa 50 a 200 MB e derrubava a aba ("memória
    // insuficiente"). Com o tamanho lido do cabeçalho, o navegador decodifica JÁ reduzida (~1600 px).
    // Só a largura: a altura segue a proporção, inclusive quando a rotação EXIF deita a foto.
    const size = await readImageSize(file);
    if (size) {
      const target = fitWithin(size.width, size.height, maxDim);
      if (target.width < size.width) {
        try {
          const bitmap = await createImageBitmap(file, {
            imageOrientation: 'from-image',
            resizeWidth: target.width,
            resizeQuality: 'high',
          });
          return { source: bitmap, width: bitmap.width, height: bitmap.height, reduced: true, close: () => bitmap.close() };
        } catch {
          /* navegador sem redimensionamento na decodificação: segue o caminho normal */
        }
      }
    }
    // "from-image" aplica a rotação EXIF (foto de celular não sai deitada).
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    return { source: bitmap, width: bitmap.width, height: bitmap.height, reduced: false, close: () => bitmap.close() };
  }
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.decoding = 'async';
    image.src = url;
    await image.decode();
    return { source: image, width: image.naturalWidth, height: image.naturalHeight, reduced: false, close: () => undefined };
  } finally {
    URL.revokeObjectURL(url);
  }
}

function toJpegBlob(canvas: HTMLCanvasElement | OffscreenCanvas, quality: number): Promise<Blob | null> {
  if ('convertToBlob' in canvas) return canvas.convertToBlob({ type: 'image/jpeg', quality }).catch(() => null);
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
}

/**
 * Reduz a imagem para o maior lado ficar em `maxDim` px e a converte para JPEG (foto de perfil e comprovante:
 * o servidor aceita até 5 MiB, e o envio pelo celular precisa ser leve). PDFs passam sem alteração.
 * Imagem já pequena e já em JPEG é devolvida como está. Lança ImageCompressionError se não der para decodificar.
 */
export async function compressImage(
  file: File,
  maxDim: number = DEFAULT_MAX_DIMENSION,
  quality: number = DEFAULT_JPEG_QUALITY,
): Promise<File> {
  if (file.type === 'application/pdf') return file;
  let decoded: Decoded;
  try {
    decoded = await decode(file, maxDim);
  } catch {
    throw new ImageCompressionError();
  }
  try {
    const { width, height } = fitWithin(decoded.width, decoded.height, maxDim);
    const resized = width !== decoded.width || height !== decoded.height;
    if (!resized && !decoded.reduced && file.type === 'image/jpeg') return file;

    const canvas: HTMLCanvasElement | OffscreenCanvas =
      typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(width, height) : document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    // O tsc exige o estreitamento; o ESLint o considera redundante (união de lib.dom).
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-assertion
    const context = canvas.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
    if (!context) throw new ImageCompressionError();
    // PNG/WebP com transparência: fundo branco (JPEG não tem alfa).
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, width, height);
    context.drawImage(decoded.source, 0, 0, width, height);
    const blob = await toJpegBlob(canvas, quality);
    if (!blob) throw new ImageCompressionError();
    const name = file.name.replace(/\.[^.]+$/, '') || 'foto';
    return new File([blob], `${name}.jpg`, { type: 'image/jpeg', lastModified: Date.now() });
  } finally {
    decoded.close();
  }
}
